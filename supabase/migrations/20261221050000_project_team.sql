-- Project team rule (Partner decision 3 Dec 2026): any number of staff on a project, but at least one Assistant, Supervisor, Manager and Partner.
-- Checked when a project is activated; existing active projects are not blocked, they show what is missing. The project chat is for the assigned staff.

-- Which of the four roles have nobody on the project? Counts assignments that are not removed and whose person is active.
CREATE FUNCTION erp_private.project_team_gaps(p_project uuid) RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,erp_private AS $$
 SELECT coalesce(array_agg(c.code ORDER BY c.ord),'{}') FROM (VALUES('PARTNER',1),('MANAGER',2),('SUPERVISOR',3),('ASSISTANT',4)) AS c(code,ord)
 WHERE NOT EXISTS(SELECT 1 FROM erp_private.project_assignments a JOIN erp_private.staff_members s ON s.staff_id=a.staff_id
  WHERE a.project_id=p_project AND a.deleted_at IS NULL AND s.deleted_at IS NULL AND s.access_status='Active' AND s.category_code=c.code
  AND (a.end_date IS NULL OR a.end_date>=(now() AT TIME ZONE 'Africa/Nairobi')::date));
$$;

-- The team of one project, for the Project team card. Only someone who can open the project sees it.
CREATE FUNCTION erp_private.project_team_view(p_project uuid) RETURNS TABLE(staff_id uuid,full_name text,category_code text,is_owner boolean,open_tasks integer) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,erp_private AS $$
 SELECT s.staff_id,s.full_name,s.category_code,(p.owner_staff_id=s.staff_id),
  (SELECT count(*)::int FROM erp_private.tasks t WHERE t.project_id=p_project AND t.assigned_to=s.staff_id AND t.deleted_at IS NULL AND t.status NOT IN('Completed','Cancelled'))
 FROM erp_private.project_assignments a JOIN erp_private.staff_members s ON s.staff_id=a.staff_id JOIN erp_private.projects p ON p.project_id=a.project_id
 WHERE a.project_id=p_project AND a.deleted_at IS NULL AND s.deleted_at IS NULL AND erp_private.project_allowed(p_project)
 ORDER BY CASE s.category_code WHEN 'PARTNER' THEN 1 WHEN 'MANAGER' THEN 2 WHEN 'SUPERVISOR' THEN 3 ELSE 4 END,s.full_name;
$$;

-- Take someone off a project. Not the project owner, not someone holding open tasks, and never the last person of a role on an active project.
CREATE FUNCTION erp_private.project_team_remove(p_project uuid,p_staff uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,erp_private AS $$
DECLARE a erp_private.staff_members;pr erp_private.projects;t erp_private.staff_members;n integer;
BEGIN
 a:=erp_private.actor();
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER','SUPERVISOR') OR NOT erp_private.project_allowed(p_project) THEN RAISE EXCEPTION 'You cannot change this project team' USING ERRCODE='42501'; END IF;
 SELECT * INTO pr FROM erp_private.projects WHERE project_id=p_project AND deleted_at IS NULL;
 SELECT * INTO t FROM erp_private.staff_members WHERE staff_id=p_staff;
 IF pr.project_id IS NULL OR t.staff_id IS NULL OR NOT EXISTS(SELECT 1 FROM erp_private.project_assignments WHERE project_id=p_project AND staff_id=p_staff AND deleted_at IS NULL) THEN RAISE EXCEPTION 'This person is not on the project team' USING ERRCODE='23514'; END IF;
 IF pr.owner_staff_id=p_staff THEN RAISE EXCEPTION 'The project owner cannot be removed. Hand the project over first.' USING ERRCODE='23514'; END IF;
 SELECT count(*) INTO n FROM erp_private.tasks WHERE project_id=p_project AND assigned_to=p_staff AND deleted_at IS NULL AND status NOT IN('Completed','Cancelled');
 IF n>0 THEN RAISE EXCEPTION '% has % open task(s) on this project. Reassign them first.',t.full_name,n USING ERRCODE='23514'; END IF;
 IF pr.status='Active' THEN
  SELECT count(*) INTO n FROM erp_private.project_assignments x JOIN erp_private.staff_members s ON s.staff_id=x.staff_id
   WHERE x.project_id=p_project AND x.deleted_at IS NULL AND s.category_code=t.category_code AND s.access_status='Active' AND s.deleted_at IS NULL;
  IF n<=1 THEN RAISE EXCEPTION 'An active project needs at least one %. Add another before removing this person.',lower(t.category_code) USING ERRCODE='23514'; END IF;
 END IF;
 UPDATE erp_private.project_assignments SET deleted_at=now() WHERE project_id=p_project AND staff_id=p_staff AND deleted_at IS NULL;
END $$;

-- The project chat belongs to the people assigned to the project. (Task chats are unchanged.)
CREATE OR REPLACE FUNCTION erp_private.discussion_allowed(cid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT (erp_private.actor()).staff_id IS NOT NULL AND EXISTS(SELECT 1 FROM erp_private.discussion_channels c WHERE c.channel_id=cid AND
 CASE c.kind WHEN 'Direct' THEN (erp_private.actor()).staff_id IN(c.dm_low,c.dm_high)
 WHEN 'Group' THEN EXISTS(SELECT 1 FROM erp_private.discussion_group_members m WHERE m.channel_id=c.channel_id AND m.staff_id=(erp_private.actor()).staff_id AND m.removed_at IS NULL)
 WHEN 'Task' THEN erp_private.task_allowed(c.task_id) AND EXISTS(SELECT 1 FROM erp_private.tasks t WHERE t.task_id=c.task_id AND t.project_id=c.project_id)
 ELSE (erp_private.actor()).category_code<>'INTERN' AND EXISTS(SELECT 1 FROM erp_private.project_assignments a WHERE a.project_id=c.project_id AND a.staff_id=(erp_private.actor()).staff_id AND a.deleted_at IS NULL) END)
$$;

-- When someone joins a project team the chat exists and they are told. Fires on a new assignment and on a restored one.
CREATE FUNCTION erp_private.project_team_joined() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,erp_private AS $$
DECLARE pr erp_private.projects;
BEGIN
 IF NEW.deleted_at IS NOT NULL OR (TG_OP='UPDATE' AND OLD.deleted_at IS NULL) THEN RETURN NEW; END IF;
 SELECT * INTO pr FROM erp_private.projects WHERE project_id=NEW.project_id AND deleted_at IS NULL;
 IF pr.project_id IS NULL THEN RETURN NEW; END IF;
 INSERT INTO erp_private.discussion_channels(kind,project_id,title,created_by) VALUES('Project',pr.project_id,left(pr.project_name,200),coalesce(pr.owner_staff_id,NEW.staff_id)) ON CONFLICT DO NOTHING;
 IF NEW.staff_id IS DISTINCT FROM (erp_private.actor()).staff_id THEN
  INSERT INTO erp_private.notifications(recipient_id,message,event_key) VALUES(NEW.staff_id,'You were added to the team for “'||pr.project_name||'”. Its chat is under Comms → Internal chat.','projteam:'||NEW.project_id||':'||NEW.staff_id||':'||extract(epoch FROM clock_timestamp())::bigint) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER project_team_joined AFTER INSERT OR UPDATE OF deleted_at ON erp_private.project_assignments FOR EACH ROW EXECUTE FUNCTION erp_private.project_team_joined();

-- Existing projects with a team get their chat now, without notifying anyone.
INSERT INTO erp_private.discussion_channels(kind,project_id,title,created_by)
SELECT 'Project',p.project_id,left(p.project_name,200),coalesce(p.owner_staff_id,(SELECT a.staff_id FROM erp_private.project_assignments a WHERE a.project_id=p.project_id AND a.deleted_at IS NULL LIMIT 1))
FROM erp_private.projects p WHERE p.deleted_at IS NULL AND EXISTS(SELECT 1 FROM erp_private.project_assignments a WHERE a.project_id=p.project_id AND a.deleted_at IS NULL)
 AND coalesce(p.owner_staff_id,(SELECT a.staff_id FROM erp_private.project_assignments a WHERE a.project_id=p.project_id AND a.deleted_at IS NULL LIMIT 1)) IS NOT NULL
ON CONFLICT DO NOTHING;

REVOKE ALL ON FUNCTION erp_private.project_team_gaps(uuid),erp_private.project_team_view(uuid),erp_private.project_team_remove(uuid,uuid),erp_private.project_team_joined() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION erp_private.project_team_gaps(uuid),erp_private.project_team_view(uuid),erp_private.project_team_remove(uuid,uuid) TO erp_api;
