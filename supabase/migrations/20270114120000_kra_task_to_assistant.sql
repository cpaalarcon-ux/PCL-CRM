-- KRA notices: give the verification task to an Assistant.
-- The notice log gave the task to the client's Manager. Since 20261214100000 only Assistants may hold tasks, so creating the task failed. That
-- stopped the whole nightly check (pcl-kra-checks) and refused any new notice for a client with a tax project.
-- Now the Assistant on the project does the task, and the Manager (or client owner) stays responsible: task_owner_id still names them, they are
-- told about the task and they still get the flags. When no task can be created (no project, client on hold, nobody to oversee it, or no active
-- Assistant) the Partners are told why, and the check carries on with the other notices.
CREATE OR REPLACE FUNCTION erp_private.kra_ensure_task(p_case uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE c erp_private.kra_cases;v_today date;v_master uuid;v_host uuid;v_firm uuid;v_owner uuid;v_basis text;v_task uuid;v_plan record;v_name text;v_title text;r record;v_reason text;v_cat text;v_assistant uuid;v_held boolean:=false;
BEGIN
 SELECT * INTO c FROM erp_private.kra_cases WHERE case_id=p_case FOR UPDATE;
 IF NOT FOUND OR c.status<>'Open' OR c.verification_task_id IS NOT NULL THEN RETURN c.verification_task_id; END IF;
 v_today:=(now() AT TIME ZONE 'Africa/Nairobi')::date;
 SELECT p.project_id INTO v_master FROM erp_private.projects p WHERE p.client_id=c.client_id AND p.handling_firm_id=c.handling_firm_id AND p.tax_master AND p.deleted_at IS NULL AND p.status<>'Archived' ORDER BY p.created_at LIMIT 1;
 SELECT p.project_id INTO v_host FROM erp_private.projects p WHERE p.project_id=c.project_id AND p.deleted_at IS NULL AND p.status<>'Archived';
 v_host:=COALESCE(v_host,v_master);
 SELECT p.handling_firm_id INTO v_firm FROM erp_private.projects p WHERE p.project_id=v_host;
 SELECT p.client_hold IS NOT NULL OR NOT erp_private.client_is_active(p.client_id) INTO v_held FROM erp_private.projects p WHERE p.project_id=v_host;
 -- The Assistant who does the work: the one on the project's schedule, else the first one assigned to the project. The project that holds the
 -- task is tried first, then the client's tax project.
 SELECT s.staff_id INTO v_assistant FROM (
   SELECT ps.project_id,ps.assigned_to staff_id,1 pick,ps.updated_at since FROM erp_private.project_schedules ps WHERE ps.project_id IN(v_host,v_master) AND ps.enabled AND ps.deleted_at IS NULL
   UNION ALL SELECT a.project_id,a.staff_id,2,a.created_at FROM erp_private.project_assignments a WHERE a.project_id IN(v_host,v_master) AND a.deleted_at IS NULL) x
  JOIN erp_private.staff_members s ON s.staff_id=x.staff_id
  WHERE s.category_code='ASSISTANT' AND s.deleted_at IS NULL AND s.access_status='Active' AND (s.contract_end_date IS NULL OR s.contract_end_date>=v_today)
   AND EXISTS(SELECT 1 FROM erp_private.staff_firm_access f WHERE f.staff_id=s.staff_id AND f.firm_id=v_firm AND f.deleted_at IS NULL)
  ORDER BY (x.project_id=v_host) DESC,x.pick,x.since,s.staff_id LIMIT 1;
 -- Owner: the Manager who owns the client's tax project, else a Manager assigned to it, else the client owner.
 -- The person must be active and have access to the firm that holds the project, because a task is assigned within a project.
 SELECT m.staff_id INTO v_owner FROM erp_private.projects p JOIN erp_private.staff_members m ON m.staff_id=p.owner_staff_id
  WHERE p.project_id=v_master AND m.category_code='MANAGER' AND m.deleted_at IS NULL AND m.access_status='Active'
   AND EXISTS(SELECT 1 FROM erp_private.staff_firm_access f WHERE f.staff_id=m.staff_id AND f.firm_id=v_firm AND f.deleted_at IS NULL);
 v_basis:='Manager who owns the client''s tax project';
 IF v_owner IS NULL THEN
  SELECT m.staff_id INTO v_owner FROM erp_private.project_assignments a JOIN erp_private.staff_members m ON m.staff_id=a.staff_id
   WHERE a.project_id=v_master AND a.role_on_job='MANAGER' AND a.deleted_at IS NULL AND m.deleted_at IS NULL AND m.access_status='Active'
    AND EXISTS(SELECT 1 FROM erp_private.staff_firm_access f WHERE f.staff_id=m.staff_id AND f.firm_id=v_firm AND f.deleted_at IS NULL) ORDER BY a.created_at LIMIT 1;
  v_basis:='Manager assigned to the client''s tax project';
 END IF;
 IF v_owner IS NULL THEN
  SELECT m.staff_id INTO v_owner FROM erp_private.clients cl JOIN erp_private.staff_members m ON m.staff_id=cl.owner_staff_id
   WHERE cl.client_id=c.client_id AND m.deleted_at IS NULL AND m.access_status='Active' AND m.category_code<>'INTERN'
    AND EXISTS(SELECT 1 FROM erp_private.staff_firm_access f WHERE f.staff_id=m.staff_id AND f.firm_id=v_firm AND f.deleted_at IS NULL);
  v_basis:='Client owner';
 END IF;
 IF v_host IS NULL OR v_held OR v_owner IS NULL OR v_assistant IS NULL THEN
  v_reason:=CASE WHEN v_host IS NULL THEN 'nohost' WHEN v_held THEN 'held' WHEN v_owner IS NULL THEN 'noowner' ELSE 'noassistant' END;
  SELECT company_name INTO v_name FROM erp_private.clients WHERE client_id=c.client_id;
  FOR r IN SELECT m.staff_id FROM erp_private.staff_members m WHERE m.deleted_at IS NULL AND m.access_status='Active' AND m.category_code='PARTNER' LOOP
   INSERT INTO erp_private.notifications(recipient_id,message,event_key)
    VALUES(r.staff_id,left('KRA notice '||c.notice_reference||' for '||COALESCE(v_name,'a client')||': no verification task yet. '||
     CASE WHEN v_host IS NULL THEN 'The client has no project to hold it. Create the project from the KRA template and link it to the case.' 
      WHEN v_held THEN 'The client or its project is on hold. Take it off hold and the task is created overnight.'
      WHEN v_owner IS NULL THEN 'No Manager or client owner could be found to oversee it.'
      ELSE 'The project has no active Assistant to do it. Assign one and the task is created overnight.' END,300),
     'kra-notask:'||c.case_id||':'||v_reason||':'||r.staff_id) ON CONFLICT DO NOTHING;
  END LOOP;
  RETURN NULL;
 END IF;
 SELECT category_code INTO v_cat FROM erp_private.staff_members WHERE staff_id=v_owner;
 INSERT INTO erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) VALUES(v_host,v_owner,v_firm,v_cat)
  ON CONFLICT(project_id,staff_id) DO UPDATE SET deleted_at=NULL;
 INSERT INTO erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) VALUES(v_host,v_assistant,v_firm,'ASSISTANT')
  ON CONFLICT(project_id,staff_id) DO UPDATE SET deleted_at=NULL;
 SELECT * INTO v_plan FROM erp_private.kra_task_plan(c.received_on,c.deadline_date,v_today);
 v_title:=(CASE WHEN v_plan.urgent THEN 'URGENT: ' ELSE '' END)||'Verify KRA notice '||c.notice_reference||' and tell the client';
 INSERT INTO erp_private.tasks(project_id,assigned_to,task_name,description,due_at,status)
  VALUES(v_host,v_assistant,left(v_title,200),
   'Check the '||c.notice_type||' ('||c.tax_head||', '||to_char(c.period_start,'DD Mon YYYY')||' to '||to_char(c.period_end,'DD Mon YYYY')||') against the client''s records, then tell the client what KRA is asking for. The response is due to KRA by '||to_char(c.deadline_date,'DD Mon YYYY')||
   CASE WHEN v_plan.urgent THEN '. The notice gave only '||v_plan.days_given||' day(s), so this task is urgent.' ELSE '.' END,
   (v_plan.due_on::text||'T17:00:00+03:00')::timestamptz,'Pending') RETURNING task_id INTO v_task;
 IF v_owner<>v_assistant THEN
  INSERT INTO erp_private.notifications(recipient_id,task_id,message,event_key)
   VALUES(v_owner,v_task,left('KRA notice to oversee: '||v_title,300),'kra-oversee:'||c.case_id||':'||v_owner) ON CONFLICT DO NOTHING;
 END IF;
 PERFORM set_config('kra.system','1',true);
 UPDATE erp_private.kra_cases SET verification_task_id=v_task,task_owner_id=v_owner,task_due_on=v_plan.due_on,task_urgent=v_plan.urgent,task_basis=v_basis WHERE case_id=c.case_id;
 PERFORM set_config('kra.system','',true);
 RETURN v_task;
END $$;
REVOKE ALL ON FUNCTION erp_private.kra_ensure_task(uuid) FROM PUBLIC,anon,authenticated;
