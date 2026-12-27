-- Release 3. One Work page: own work, team work, work nobody holds yet, and approvals.
-- 1. A Supervisor, Manager or Partner can leave a task unassigned. Taking one becomes a request that one of them approves; it is no longer immediate.
-- 2. Reassigning or releasing a task always carries a reason, kept in the task's event history.
-- 3. Opening the client understanding from a work card is recorded.
CREATE TABLE erp_private.task_pull_requests(
 request_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 task_id uuid NOT NULL REFERENCES erp_private.tasks,
 requested_by uuid NOT NULL REFERENCES erp_private.staff_members,
 requested_at timestamptz NOT NULL DEFAULT now(),
 note text CHECK(note IS NULL OR length(note)<=500),
 status text NOT NULL DEFAULT 'Requested' CHECK(status IN ('Requested','Approved','Declined','Withdrawn')),
 decided_by uuid REFERENCES erp_private.staff_members,
 decided_at timestamptz,
 decision_note text CHECK(decision_note IS NULL OR length(decision_note)<=500),
 CHECK((status='Requested')=(decided_at IS NULL)),
 CHECK(status<>'Approved' OR decided_by<>requested_by)
);
CREATE UNIQUE INDEX task_pull_requests_one_open ON erp_private.task_pull_requests(task_id,requested_by) WHERE status='Requested';
CREATE INDEX task_pull_requests_open_idx ON erp_private.task_pull_requests(requested_at) WHERE status='Requested';
CREATE INDEX task_pull_requests_by_idx ON erp_private.task_pull_requests(requested_by,requested_at DESC);
CREATE TABLE erp_private.client_understanding_opens(
 open_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 client_id uuid NOT NULL REFERENCES erp_private.clients,
 task_id uuid REFERENCES erp_private.tasks,
 staff_id uuid NOT NULL REFERENCES erp_private.staff_members,
 opened_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX client_understanding_opens_client_idx ON erp_private.client_understanding_opens(client_id,opened_at DESC);
CREATE INDEX client_understanding_opens_staff_idx ON erp_private.client_understanding_opens(staff_id,opened_at DESC);
CREATE INDEX client_understanding_opens_task_idx ON erp_private.client_understanding_opens(task_id);
CREATE INDEX task_pull_requests_decided_idx ON erp_private.task_pull_requests(decided_by);
CREATE INDEX IF NOT EXISTS tasks_unassigned_idx ON erp_private.tasks(due_at) WHERE assigned_to IS NULL AND deleted_at IS NULL;
ALTER TABLE erp_private.task_pull_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.client_understanding_opens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.task_pull_requests,erp_private.client_understanding_opens FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON erp_private.task_pull_requests,erp_private.client_understanding_opens TO erp_api;
CREATE POLICY task_pull_requests_read ON erp_private.task_pull_requests FOR SELECT TO erp_api USING(requested_by=(SELECT (erp_private.actor()).staff_id) OR erp_private.task_allowed(task_id));
CREATE POLICY client_understanding_opens_read ON erp_private.client_understanding_opens FOR SELECT TO erp_api USING((SELECT erp_private.is_leader()) AND erp_private.client_allowed(client_id));
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.task_pull_requests FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.task_pull_requests FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('request_id');
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON erp_private.client_understanding_opens FOR EACH ROW EXECUTE FUNCTION erp_private.reject_audit_change();

-- A task without an Assistant is refused everywhere except through task_release below, or when a Supervisor, Manager or Partner creates it that way. The rest of the guard is unchanged.
DO $$
DECLARE body text:=pg_get_functiondef('erp_private.task_assignee_guard()'::regprocedure);
 old_line text:='IF NEW.assigned_to IS NULL THEN RAISE EXCEPTION';
BEGIN
 IF position(old_line IN body)=0 THEN RAISE EXCEPTION 'task_assignee_guard changed; review the Work page migration'; END IF;
 EXECUTE replace(body,old_line,'IF NEW.assigned_to IS NULL AND current_setting(''erp.task_release'',true)=NEW.task_id::text AND coalesce((erp_private.actor()).category_code IN (''PARTNER'',''MANAGER'',''SUPERVISOR''),false) THEN RETURN NEW; END IF;'||chr(10)||' '||old_line);
END $$;
-- Taking unassigned work used to be immediate. It now goes through a request.
DO $$
DECLARE body text:=pg_get_functiondef('erp_private.workload_apply(jsonb,text,uuid,text,text,date,boolean)'::regprocedure);
 old_line text:='expected:=jsonb_array_length(items);';
BEGIN
 IF position(old_line IN body)=0 THEN RAISE EXCEPTION 'workload_apply changed; review the Work page migration'; END IF;
 EXECUTE regexp_replace(body,'expected:=jsonb_array_length\(items\);','IF operation=''claim'' THEN RAISE EXCEPTION ''Ask for this work on the Work page. A Supervisor, Manager or Partner approves the request.'' USING ERRCODE=''42501''; END IF;'||chr(10)||' '||old_line);
END $$;

-- The people who may give, take back or approve work, for one task's firm.
CREATE FUNCTION erp_private.work_lead(p_task uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT erp_private.workload_right(true) AND EXISTS(SELECT 1 FROM erp_private.actor() a WHERE a.category_code IN ('PARTNER','MANAGER','SUPERVISOR')) AND erp_private.task_allowed(p_task)
$$;
-- Work nobody holds is offered to every Supervisor, Manager, Partner and Assistant who can use the handling firm.
CREATE FUNCTION erp_private.task_open_to_pull(p_task uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT erp_private.workload_right(false) AND EXISTS(SELECT 1 FROM erp_private.tasks t JOIN erp_private.projects p ON p.project_id=t.project_id JOIN erp_private.clients c ON c.client_id=p.client_id
  LEFT JOIN erp_private.task_procedures w ON w.task_id=t.task_id
  WHERE t.task_id=p_task AND t.assigned_to IS NULL AND t.deleted_at IS NULL AND t.client_hold IS NULL AND t.status IN ('Pending','In Progress','Waiting on client','Paused','Blocked')
   AND coalesce(w.stage,'Pending preparer') IN ('Pending preparer','Pending client documents') AND p.deleted_at IS NULL AND p.status='Active' AND p.client_hold IS NULL AND c.deleted_at IS NULL
   AND erp_private.firm_allowed(p.handling_firm_id) AND (NOT erp_private.uat_scope_enabled() OR c.is_uat_fixture) AND NOT erp_private.task_is_archived(t.task_id))
$$;

CREATE FUNCTION erp_private.work_cards(p_tab text,p_search text,p_staff uuid,p_due date,p_service text,p_offset integer,p_task uuid DEFAULT NULL)
RETURNS TABLE(task_id uuid,task_name text,description text,client_id uuid,client_name text,kra_pin text,project_id uuid,project_name text,service_name text,period_start date,period_end date,
 status text,stage text,due_at timestamptz,overdue boolean,assigned_to uuid,assignee_name text,reviewer_id uuid,reviewer_name text,revision bigint,held_reason text,can_reassign boolean,my_request uuid,total_count bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH me AS (SELECT a.staff_id,a.category_code,a.category_code IN ('PARTNER','MANAGER','SUPERVISOR') lead FROM erp_private.actor() a WHERE erp_private.workload_right(false)),
 x AS (SELECT t.*,p.project_name,p.handling_firm_id,p.service_code,c.client_id cid,c.company_name,c.kra_pin,w.stage,w.prepared_by,coalesce(w.reviewer_id,s.reviewer_id) rev,me.staff_id mid,me.lead
  FROM me CROSS JOIN erp_private.tasks t
  JOIN erp_private.projects p ON p.project_id=t.project_id AND p.deleted_at IS NULL AND p.status='Active' AND p.client_hold IS NULL
  JOIN erp_private.clients c ON c.client_id=p.client_id AND c.deleted_at IS NULL
  LEFT JOIN erp_private.task_procedures w ON w.task_id=t.task_id
  LEFT JOIN erp_private.project_schedules s ON s.project_id=p.project_id AND s.deleted_at IS NULL
  WHERE t.deleted_at IS NULL AND t.client_hold IS NULL AND t.status NOT IN ('Completed','Cancelled') AND (p_task IS NULL OR t.task_id=p_task)
   AND erp_private.firm_allowed(p.handling_firm_id) AND (NOT erp_private.uat_scope_enabled() OR c.is_uat_fixture)
   AND CASE p_tab
    WHEN 'mine' THEN t.assigned_to=me.staff_id OR (me.lead AND coalesce(w.reviewer_id,s.reviewer_id)=me.staff_id)
    WHEN 'team' THEN me.lead AND t.assigned_to IS NOT NULL
    WHEN 'unassigned' THEN t.assigned_to IS NULL AND t.status<>'In Review' AND coalesce(w.stage,'Pending preparer') IN ('Pending preparer','Pending client documents')
    WHEN 'approvals' THEN me.lead AND t.status='In Review' AND t.assigned_to IS DISTINCT FROM me.staff_id AND coalesce(w.prepared_by,t.assigned_to) IS DISTINCT FROM me.staff_id
    ELSE false END
   AND (p_staff IS NULL OR t.assigned_to=p_staff) AND (p_due IS NULL OR (t.due_at AT TIME ZONE 'Africa/Nairobi')::date<=p_due)
   AND (coalesce(p_service,'')='' OR p.service_code=p_service)
   AND (coalesce(p_search,'')='' OR strpos(lower(concat_ws(' ',c.company_name,c.kra_pin,p.project_name,t.task_name)),lower(p_search))>0)
   AND NOT erp_private.task_is_archived(t.task_id))
 SELECT x.task_id,x.task_name,x.description,x.cid,x.company_name,x.kra_pin,x.project_id,x.project_name,coalesce(v.service_name,x.service_code),x.period_start,x.period_end,x.status,coalesce(x.stage,'Pending preparer'),
  x.due_at,x.due_at IS NOT NULL AND (x.due_at AT TIME ZONE 'Africa/Nairobi')::date<(now() AT TIME ZONE 'Africa/Nairobi')::date,x.assigned_to,h.full_name,x.rev,r.full_name,x.revision,x.blocked_reason,
  x.lead AND x.status<>'In Review' AND coalesce(x.stage,'Pending preparer') IN ('Pending preparer','Pending client documents'),
  (SELECT q.request_id FROM erp_private.task_pull_requests q WHERE q.task_id=x.task_id AND q.requested_by=x.mid AND q.status='Requested'),count(*) OVER()
 FROM x LEFT JOIN erp_private.staff_members h ON h.staff_id=x.assigned_to LEFT JOIN erp_private.staff_members r ON r.staff_id=x.rev LEFT JOIN erp_private.services v ON v.service_code=x.service_code
 ORDER BY (p_tab='approvals' AND x.rev IS NOT DISTINCT FROM x.mid) DESC,x.due_at NULLS LAST,x.task_id LIMIT 50 OFFSET greatest(coalesce(p_offset,0),0)
$$;

-- Requests waiting for a decision, and a person's own requests with their answers.
CREATE FUNCTION erp_private.work_pull_requests(p_mine boolean)
RETURNS TABLE(request_id uuid,task_id uuid,task_name text,client_name text,kra_pin text,due_at timestamptz,requested_by uuid,requester_name text,requested_at timestamptz,note text,status text,decided_name text,decided_at timestamptz,decision_note text,open_tasks bigint,on_leave boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT q.request_id,q.task_id,t.task_name,c.company_name,c.kra_pin,t.due_at,q.requested_by,s.full_name,q.requested_at,q.note,q.status,d.full_name,q.decided_at,q.decision_note,
  (SELECT count(*) FROM erp_private.tasks o WHERE o.assigned_to=q.requested_by AND o.deleted_at IS NULL AND o.status NOT IN ('Completed','Cancelled')),erp_private.workload_on_leave(q.requested_by)
 FROM erp_private.actor() a JOIN erp_private.task_pull_requests q ON true JOIN erp_private.tasks t ON t.task_id=q.task_id JOIN erp_private.projects p ON p.project_id=t.project_id JOIN erp_private.clients c ON c.client_id=p.client_id
 JOIN erp_private.staff_members s ON s.staff_id=q.requested_by LEFT JOIN erp_private.staff_members d ON d.staff_id=q.decided_by
 WHERE CASE WHEN p_mine THEN q.requested_by=a.staff_id AND q.requested_at>now()-interval '30 days'
  ELSE q.status='Requested' AND q.requested_by<>a.staff_id AND a.category_code IN ('PARTNER','MANAGER','SUPERVISOR') AND erp_private.task_allowed(q.task_id) END
 ORDER BY q.requested_at DESC LIMIT 100
$$;

CREATE FUNCTION erp_private.task_release(p_task uuid,p_reason text,p_revision bigint) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor();t erp_private.tasks;why text:=btrim(coalesce(p_reason,''));
BEGIN
 IF NOT erp_private.work_lead(p_task) THEN RAISE EXCEPTION 'A Supervisor, Manager or Partner can leave work unassigned.' USING ERRCODE='42501'; END IF;
 IF length(why) NOT BETWEEN 10 AND 500 THEN RAISE EXCEPTION 'Give a reason of 10 to 500 characters.' USING ERRCODE='23514'; END IF;
 SELECT * INTO t FROM erp_private.tasks WHERE task_id=p_task FOR UPDATE;
 IF t.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'This task changed. Refresh and try again.' USING ERRCODE='40001'; END IF;
 IF t.assigned_to IS NULL THEN RAISE EXCEPTION 'This task is already unassigned.' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.staff_members s WHERE s.staff_id=t.assigned_to AND s.category_code='INTERN') THEN RAISE EXCEPTION 'Reassign an Intern''s task to an Assistant instead.' USING ERRCODE='23514'; END IF;
 PERFORM set_config('erp.task_release',p_task::text,true);
 UPDATE erp_private.tasks SET assigned_to=NULL,status=CASE WHEN status='In Progress' THEN 'Pending' ELSE status END WHERE task_id=p_task;
 PERFORM set_config('erp.task_release','',true);
 INSERT INTO erp_private.task_events(task_id,task_title,event_type,from_staff_id,to_staff_id,reason,created_by) VALUES(p_task,t.task_name,'Left unassigned',t.assigned_to,NULL,why,a.staff_id);
 INSERT INTO erp_private.notifications(recipient_id,task_id,message,event_key) VALUES(t.assigned_to,p_task,a.full_name||' took back "'||t.task_name||'": '||why,'task-released:'||p_task||':'||t.revision) ON CONFLICT DO NOTHING;
END $$;

CREATE FUNCTION erp_private.task_pull_request(p_task uuid,p_note text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor();rid uuid;t record;
BEGIN
 IF a.staff_id IS NULL OR a.category_code<>'ASSISTANT' OR NOT erp_private.workload_right(true) THEN RAISE EXCEPTION 'Assistants ask for unassigned work. A Supervisor, Manager or Partner gives it out.' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM erp_private.tasks WHERE task_id=p_task FOR UPDATE;
 IF NOT erp_private.task_open_to_pull(p_task) THEN RAISE EXCEPTION 'This task is no longer available. Refresh the list.' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.task_pull_requests WHERE task_id=p_task AND requested_by=a.staff_id AND status='Requested') THEN RAISE EXCEPTION 'You have already asked for this task.' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.task_pull_requests(task_id,requested_by,note) VALUES(p_task,a.staff_id,nullif(left(btrim(coalesce(p_note,'')),500),'')) RETURNING request_id INTO rid;
 SELECT x.task_name,x.project_id,p.owner_staff_id,coalesce(w.reviewer_id,s.reviewer_id) reviewer INTO t FROM erp_private.tasks x JOIN erp_private.projects p USING(project_id)
  LEFT JOIN erp_private.task_procedures w ON w.task_id=x.task_id LEFT JOIN erp_private.project_schedules s ON s.project_id=x.project_id WHERE x.task_id=p_task;
 INSERT INTO erp_private.notifications(recipient_id,task_id,message,event_key)
  SELECT DISTINCT r,p_task,a.full_name||' asks to take "'||t.task_name||'".','task-pull:'||rid||':'||r FROM unnest(ARRAY[t.reviewer,t.owner_staff_id,a.manager_id]) r
   JOIN erp_private.staff_members s ON s.staff_id=r AND s.access_status='Active' AND s.deleted_at IS NULL AND s.category_code IN ('PARTNER','MANAGER','SUPERVISOR') ON CONFLICT DO NOTHING;
 RETURN rid;
END $$;

-- Gives a task to an Assistant, on approval of a request or as a reassignment. The project team, the event history and the notice follow.
CREATE FUNCTION erp_private.work_give(p_task uuid,p_staff uuid,p_event text,p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor();t erp_private.tasks;f uuid;
BEGIN
 SELECT * INTO t FROM erp_private.tasks WHERE task_id=p_task;SELECT handling_firm_id INTO f FROM erp_private.projects WHERE project_id=t.project_id;
 IF NOT EXISTS(SELECT 1 FROM erp_private.staff_members s JOIN erp_private.staff_firm_access x ON x.staff_id=s.staff_id AND x.firm_id=f AND x.deleted_at IS NULL WHERE s.staff_id=p_staff AND s.category_code='ASSISTANT' AND s.access_status='Active' AND s.deleted_at IS NULL)
  THEN RAISE EXCEPTION 'Choose an active Assistant of the handling firm.' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) VALUES(t.project_id,p_staff,f,'ASSISTANT') ON CONFLICT(project_id,staff_id) DO UPDATE SET deleted_at=NULL,end_date=NULL WHERE erp_private.project_assignments.deleted_at IS NOT NULL OR erp_private.project_assignments.end_date IS NOT NULL;
 IF NOT erp_private.workload_eligible(t.project_id,p_staff) OR EXISTS(SELECT 1 FROM erp_private.task_procedures w WHERE w.task_id=p_task AND w.reviewer_id=p_staff) THEN RAISE EXCEPTION 'This person cannot take the task.' USING ERRCODE='42501'; END IF;
 UPDATE erp_private.tasks SET assigned_to=p_staff WHERE task_id=p_task;
 UPDATE erp_private.task_procedures SET prepared_by=p_staff WHERE task_id=p_task AND prepared_by IS DISTINCT FROM p_staff;
 IF t.assigned_to IS NOT NULL THEN
  UPDATE erp_private.document_access_grants g SET revoked_at=now(),revoked_by=a.staff_id,revoke_reason='Task reassigned: '||p_reason WHERE g.grantee_id=t.assigned_to AND g.revoked_at IS NULL AND g.expires_at>now()
   AND EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=g.document_id AND d.task_id=p_task);
 END IF;
 UPDATE erp_private.task_pull_requests SET status='Declined',decided_by=a.staff_id,decided_at=now(),decision_note='The task was given to someone else.' WHERE task_id=p_task AND status='Requested' AND requested_by<>p_staff;
 UPDATE erp_private.task_pull_requests SET status='Approved',decided_by=a.staff_id,decided_at=now(),decision_note=nullif(p_reason,'') WHERE task_id=p_task AND status='Requested' AND requested_by=p_staff;
 INSERT INTO erp_private.task_events(task_id,task_title,event_type,from_staff_id,to_staff_id,reason,created_by) VALUES(p_task,t.task_name,p_event,t.assigned_to,p_staff,p_reason,a.staff_id);
 INSERT INTO erp_private.notifications(recipient_id,task_id,message,event_key) VALUES(p_staff,p_task,'Task assigned: '||t.task_name,'task-dispatch:'||p_task||':'||t.revision) ON CONFLICT DO NOTHING;
END $$;

CREATE FUNCTION erp_private.task_pull_decide(p_request uuid,p_approve boolean,p_note text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor();q erp_private.task_pull_requests;n text:=left(btrim(coalesce(p_note,'')),500);tn text;
BEGIN
 SELECT * INTO q FROM erp_private.task_pull_requests WHERE request_id=p_request;
 IF q.request_id IS NULL OR NOT erp_private.work_lead(q.task_id) OR q.requested_by=a.staff_id THEN RAISE EXCEPTION 'A Supervisor, Manager or Partner of this work decides the request.' USING ERRCODE='42501'; END IF;
 SELECT task_name INTO tn FROM erp_private.tasks WHERE task_id=q.task_id FOR UPDATE;
 SELECT * INTO q FROM erp_private.task_pull_requests WHERE request_id=p_request FOR UPDATE;
 IF q.status<>'Requested' THEN RAISE EXCEPTION 'This request was already answered.' USING ERRCODE='40001'; END IF;
 IF p_approve THEN
  IF NOT erp_private.task_open_to_pull(q.task_id) THEN RAISE EXCEPTION 'This task is no longer unassigned. Refresh the list.' USING ERRCODE='40001'; END IF;
  PERFORM erp_private.work_give(q.task_id,q.requested_by,'Pull approved',coalesce(nullif(n,''),'Request to take this unassigned work approved.'));
  RETURN 'Approved';
 END IF;
 IF length(n)<10 THEN RAISE EXCEPTION 'Say why, in at least 10 characters.' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.task_pull_requests SET status='Declined',decided_by=a.staff_id,decided_at=now(),decision_note=n WHERE request_id=p_request;
 INSERT INTO erp_private.task_events(task_id,task_title,event_type,from_staff_id,to_staff_id,reason,created_by) VALUES(q.task_id,tn,'Pull declined',q.requested_by,NULL,n,a.staff_id);
 INSERT INTO erp_private.notifications(recipient_id,message,event_key) VALUES(q.requested_by,'Your request for "'||tn||'" was declined: '||n,'task-pull-answer:'||p_request) ON CONFLICT DO NOTHING;
 RETURN 'Declined';
END $$;

CREATE FUNCTION erp_private.task_pull_withdraw(p_request uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor();
BEGIN
 UPDATE erp_private.task_pull_requests SET status='Withdrawn',decided_by=a.staff_id,decided_at=now() WHERE request_id=p_request AND requested_by=a.staff_id AND status='Requested';
 IF NOT FOUND THEN RAISE EXCEPTION 'This request was already answered.' USING ERRCODE='40001'; END IF;
END $$;

CREATE FUNCTION erp_private.task_reassign(p_task uuid,p_staff uuid,p_reason text,p_revision bigint,p_leave boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t erp_private.tasks;why text:=btrim(coalesce(p_reason,''));
BEGIN
 IF NOT erp_private.work_lead(p_task) THEN RAISE EXCEPTION 'A Supervisor, Manager or Partner reassigns work.' USING ERRCODE='42501'; END IF;
 IF length(why) NOT BETWEEN 10 AND 500 THEN RAISE EXCEPTION 'Give a reason of 10 to 500 characters.' USING ERRCODE='23514'; END IF;
 SELECT * INTO t FROM erp_private.tasks WHERE task_id=p_task FOR UPDATE;
 IF t.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'This task changed. Refresh and try again.' USING ERRCODE='40001'; END IF;
 IF t.assigned_to=p_staff THEN RAISE EXCEPTION 'This person already has the task.' USING ERRCODE='23514'; END IF;
 IF erp_private.workload_on_leave(p_staff) AND p_leave IS NOT TRUE THEN RAISE EXCEPTION 'This person is on approved leave. Choose someone else, or confirm.' USING ERRCODE='23514'; END IF;
 PERFORM erp_private.work_give(p_task,p_staff,CASE WHEN t.assigned_to IS NULL THEN 'Assigned' ELSE 'Reassigned' END,why);
END $$;

-- What a person needs to know about the client before starting. No identity documents, contacts or money. Every opening is recorded.
CREATE FUNCTION erp_private.work_understanding(p_task uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor();c erp_private.clients;out jsonb;d date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;
BEGIN
 IF a.staff_id IS NULL OR NOT (erp_private.task_allowed(p_task) OR erp_private.task_open_to_pull(p_task)) THEN RAISE EXCEPTION 'This task is not available to your account.' USING ERRCODE='42501'; END IF;
 SELECT x.* INTO c FROM erp_private.tasks t JOIN erp_private.projects p USING(project_id) JOIN erp_private.clients x ON x.client_id=p.client_id WHERE t.task_id=p_task;
 INSERT INTO erp_private.client_understanding_opens(client_id,task_id,staff_id) VALUES(c.client_id,p_task,a.staff_id);
 out:=jsonb_build_object('client_id',c.client_id,'client_name',c.company_name,'kra_pin',c.kra_pin,'sector',c.primary_sector,'category',c.client_category,'year_end_month',c.year_end_month,'year_end_day',c.year_end_day,'opening_balances',c.opening_balance_status,
  'activities',(SELECT coalesce(jsonb_agg(v.activity_name ORDER BY v.turnover_share DESC NULLS LAST,v.activity_name),'[]') FROM erp_private.client_activities v WHERE v.client_id=c.client_id AND v.effective_from<=d AND (v.effective_to IS NULL OR v.effective_to>=d)),
  'can_open_file',erp_private.client_allowed(c.client_id));
 RETURN out;
END $$;
-- The Assistants who can take one task, with their open tasks and leave, for the reassign form.
CREATE FUNCTION erp_private.work_people(p_task uuid) RETURNS TABLE(staff_id uuid,full_name text,open_tasks bigint,on_leave boolean) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT s.staff_id,s.full_name,(SELECT count(*) FROM erp_private.tasks o WHERE o.assigned_to=s.staff_id AND o.deleted_at IS NULL AND o.status NOT IN ('Completed','Cancelled')),erp_private.workload_on_leave(s.staff_id)
 FROM erp_private.tasks t JOIN erp_private.projects p USING(project_id) JOIN erp_private.staff_firm_access f ON f.firm_id=p.handling_firm_id AND f.deleted_at IS NULL
 JOIN erp_private.staff_members s ON s.staff_id=f.staff_id AND s.category_code='ASSISTANT' AND s.access_status='Active' AND s.deleted_at IS NULL AND coalesce(s.contract_end_date,'infinity'::date)>=(now() AT TIME ZONE 'Africa/Nairobi')::date
 WHERE t.task_id=p_task AND erp_private.work_lead(p_task) AND s.staff_id IS DISTINCT FROM t.assigned_to ORDER BY 3,2 LIMIT 200
$$;
DO $$ DECLARE f text; BEGIN
 FOREACH f IN ARRAY ARRAY['work_lead(uuid)','task_open_to_pull(uuid)','work_cards(text,text,uuid,date,text,integer,uuid)','work_pull_requests(boolean)','task_release(uuid,text,bigint)','task_pull_request(uuid,text)','task_pull_decide(uuid,boolean,text)','task_pull_withdraw(uuid)','task_reassign(uuid,uuid,text,bigint,boolean)','work_understanding(uuid)','work_people(uuid)','work_give(uuid,uuid,text,text)'] LOOP
  EXECUTE 'REVOKE ALL ON FUNCTION erp_private.'||f||' FROM PUBLIC,anon,authenticated,service_role';
  IF f NOT LIKE 'work_give%' THEN EXECUTE 'GRANT EXECUTE ON FUNCTION erp_private.'||f||' TO erp_api'; END IF;
 END LOOP;
END $$;
