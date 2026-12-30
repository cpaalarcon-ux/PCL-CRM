-- Operational controls review of 30 December 2026, part 2.
-- 1. One register of escalations. The two existing routes (to a Manager, to the Partners) keep working; every escalation also gets one case with a
--    number, a category, a severity, a time to answer by in working hours, and a follow-up until somebody confirms the decision was carried out.
--    The work never moves and its due date never changes because it was escalated.
-- 2. Work is closed by someone who neither prepared nor reviewed it, and not while a journal or report of its period still waits.
-- Working days a review may wait, and the days before the due date when a reminder starts, by the length of the period. They set reminders only, never who approves.
CREATE FUNCTION erp_private.review_days(p_from date,p_to date) RETURNS integer LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE WHEN p_from IS NULL OR p_to IS NULL THEN 2 WHEN p_to-p_from<=7 THEN 1 WHEN p_to-p_from<=95 THEN 2 ELSE 3 END
$$;
CREATE FUNCTION erp_private.reminder_days(p_from date,p_to date) RETURNS integer LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE WHEN p_from IS NOT NULL AND p_to IS NOT NULL AND p_to-p_from<=7 THEN 1 ELSE 3 END
$$;

-- 3. The review stages of the Work page, and the control items of the weekday morning message.

-- Working time. Weekdays 08:00 to 17:00 Nairobi time, minus public holidays, as in working_seconds.
CREATE FUNCTION erp_private.is_working_day(p_day date) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT extract(isodow FROM p_day)<6 AND NOT EXISTS(SELECT 1 FROM erp_private.public_holidays h WHERE h.holiday_date=p_day)
$$;
CREATE FUNCTION erp_private.add_working_days(p_day date,p_days integer) RETURNS date LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE d date:=p_day;n integer:=abs(p_days);s integer:=sign(p_days);
BEGIN
 WHILE n>0 LOOP d:=d+s;IF erp_private.is_working_day(d) THEN n:=n-1; END IF; END LOOP;
 RETURN d;
END $$;
CREATE FUNCTION erp_private.add_working_hours(p_from timestamptz,p_hours numeric) RETURNS timestamptz LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE d date:=(p_from AT TIME ZONE 'Africa/Nairobi')::date;need interval:=make_interval(secs=>p_hours*3600);a timestamptz;b timestamptz;
BEGIN
 FOR i IN 0..366 LOOP
  IF erp_private.is_working_day(d) THEN
   a:=greatest(p_from,(d+time '08:00') AT TIME ZONE 'Africa/Nairobi');b:=(d+time '17:00') AT TIME ZONE 'Africa/Nairobi';
   IF b>a THEN IF b-a>=need THEN RETURN a+need; END IF;need:=need-(b-a); END IF;
  END IF;
  d:=d+1;
 END LOOP;
 RETURN p_from+make_interval(days=>366);
END $$;
-- How long a person has to answer, by severity (working hours): Urgent 2, High 4, Normal 9 (one working day).
CREATE FUNCTION erp_private.escalation_hours(p_severity text) RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE p_severity WHEN 'Urgent' THEN 2 WHEN 'High' THEN 4 ELSE 9 END::numeric
$$;
REVOKE ALL ON FUNCTION erp_private.is_working_day(date),erp_private.add_working_days(date,integer),erp_private.add_working_hours(timestamptz,numeric),erp_private.escalation_hours(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.is_working_day(date),erp_private.add_working_days(date,integer),erp_private.add_working_hours(timestamptz,numeric),erp_private.escalation_hours(text) TO erp_api;

-- A person as the pages show them: the name on record and the staff number (the sign-in number), never a category.
CREATE FUNCTION erp_private.staff_tag(p_staff uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('full_name',s.full_name,'staff_number',upper(s.login_id)) FROM erp_private.staff_members s WHERE s.staff_id=p_staff AND (erp_private.actor()).staff_id IS NOT NULL
$$;
REVOKE ALL ON FUNCTION erp_private.staff_tag(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.staff_tag(uuid) TO erp_api;

CREATE TABLE erp_private.escalation_cases(
 case_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 case_no bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
 route text NOT NULL CHECK(route IN ('Manager','Partner')),
 escalation_id uuid NOT NULL,
 client_id uuid NOT NULL REFERENCES erp_private.clients,
 project_id uuid NOT NULL REFERENCES erp_private.projects,
 task_id uuid REFERENCES erp_private.tasks,
 handling_firm_id uuid NOT NULL REFERENCES erp_private.firms,
 raised_by uuid NOT NULL REFERENCES erp_private.staff_members,
 sent_to uuid REFERENCES erp_private.staff_members,
 category text NOT NULL DEFAULT 'Other' CHECK(category IN ('Client records missing','Deadline at risk','Accounting or tax treatment','Fee or scope dispute','Staffing or workload','System problem','Other')),
 severity text NOT NULL DEFAULT 'Normal' CHECK(severity IN ('Normal','High','Urgent')),
 original_due_at timestamptz,
 status text NOT NULL DEFAULT 'Raised' CHECK(status IN ('Raised','Acknowledged','Decision recorded','Action assigned','Resolved','Reopened','Duplicate')),
 answer_by timestamptz NOT NULL,
 acknowledged_by uuid REFERENCES erp_private.staff_members,acknowledged_at timestamptz,
 decision text,decided_by uuid REFERENCES erp_private.staff_members,decided_at timestamptz,
 action_text text,action_owner_id uuid REFERENCES erp_private.staff_members,action_due date,
 closed_by uuid REFERENCES erp_private.staff_members,closed_at timestamptz,closing_note text,
 duplicate_of uuid REFERENCES erp_private.escalation_cases,
 reopened integer NOT NULL DEFAULT 0,late_alerted_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1,
 UNIQUE(route,escalation_id),
 CHECK(decided_by IS NULL OR decided_by<>raised_by),
 CHECK(status NOT IN ('Decision recorded','Action assigned','Resolved') OR (decided_by IS NOT NULL AND decided_at IS NOT NULL AND length(btrim(coalesce(decision,'')))>=10)),
 CHECK(status<>'Action assigned' OR (action_text IS NOT NULL AND action_owner_id IS NOT NULL AND action_due IS NOT NULL)),
 CHECK(status<>'Resolved' OR (closed_by IS NOT NULL AND closed_at IS NOT NULL AND closed_by IS DISTINCT FROM action_owner_id)),
 CHECK((status='Duplicate')=(duplicate_of IS NOT NULL))
);
CREATE INDEX escalation_cases_open_idx ON erp_private.escalation_cases(answer_by) WHERE status NOT IN ('Resolved','Duplicate');
CREATE INDEX escalation_cases_client_idx ON erp_private.escalation_cases(client_id);
CREATE INDEX escalation_cases_project_idx ON erp_private.escalation_cases(project_id);
CREATE INDEX escalation_cases_task_idx ON erp_private.escalation_cases(task_id);
CREATE INDEX escalation_cases_firm_idx ON erp_private.escalation_cases(handling_firm_id);
CREATE INDEX escalation_cases_raised_idx ON erp_private.escalation_cases(raised_by);
CREATE INDEX escalation_cases_sent_idx ON erp_private.escalation_cases(sent_to);
CREATE INDEX escalation_cases_ack_idx ON erp_private.escalation_cases(acknowledged_by);
CREATE INDEX escalation_cases_decided_idx ON erp_private.escalation_cases(decided_by);
CREATE INDEX escalation_cases_action_idx ON erp_private.escalation_cases(action_owner_id);
CREATE INDEX escalation_cases_closed_idx ON erp_private.escalation_cases(closed_by);
CREATE INDEX escalation_cases_duplicate_idx ON erp_private.escalation_cases(duplicate_of);
CREATE TABLE erp_private.escalation_case_events(
 event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),case_id uuid NOT NULL REFERENCES erp_private.escalation_cases,
 actor_id uuid REFERENCES erp_private.staff_members,step text NOT NULL,note text,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX escalation_case_events_case_idx ON erp_private.escalation_case_events(case_id,created_at);
CREATE INDEX escalation_case_events_actor_idx ON erp_private.escalation_case_events(actor_id);

-- Who sees a case: the person who raised it, the person asked, the person carrying out the action, Partners, and for the Manager route the Managers of the firm.
CREATE FUNCTION erp_private.escalation_case_seen(p_route text,p_raised uuid,p_sent uuid,p_owner uuid,p_firm uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor();
BEGIN
 IF a.staff_id IS NULL OR a.category_code NOT IN ('PARTNER','MANAGER','SUPERVISOR','ASSISTANT') THEN RETURN false; END IF;
 IF a.category_code='PARTNER' OR a.staff_id IN (p_raised,p_sent,p_owner) THEN RETURN true; END IF;
 RETURN p_route='Manager' AND a.category_code='MANAGER' AND erp_private.firm_allowed(p_firm);
END $$;
-- Who may answer: never the person who raised it. A Partner answers any case. On the Manager route the named person answers; any Manager of the firm answers
-- when nobody was named, or when the named person is away, no longer active, or has not answered in time.
CREATE FUNCTION erp_private.escalation_case_decider(p_route text,p_raised uuid,p_sent uuid,p_firm uuid,p_answer_by timestamptz,p_acknowledged uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor();
BEGIN
 IF a.staff_id IS NULL OR a.staff_id=p_raised THEN RETURN false; END IF;
 IF a.category_code='PARTNER' THEN RETURN true; END IF;
 IF p_route<>'Manager' THEN RETURN false; END IF;
 IF p_sent=a.staff_id THEN RETURN a.category_code IN ('MANAGER','SUPERVISOR'); END IF;
 IF a.category_code<>'MANAGER' OR NOT erp_private.firm_allowed(p_firm) THEN RETURN false; END IF;
 RETURN p_sent IS NULL OR (p_acknowledged IS NULL AND p_answer_by<now()) OR erp_private.workload_on_leave(p_sent)
  OR NOT EXISTS(SELECT 1 FROM erp_private.staff_members s WHERE s.staff_id=p_sent AND s.access_status='Active' AND s.deleted_at IS NULL);
END $$;
REVOKE ALL ON FUNCTION erp_private.escalation_case_seen(text,uuid,uuid,uuid,uuid),erp_private.escalation_case_decider(text,uuid,uuid,uuid,timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.escalation_case_seen(text,uuid,uuid,uuid,uuid),erp_private.escalation_case_decider(text,uuid,uuid,uuid,timestamptz,uuid) TO erp_api;
ALTER TABLE erp_private.escalation_cases ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.escalation_cases FORCE ROW LEVEL SECURITY;
ALTER TABLE erp_private.escalation_case_events ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.escalation_case_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.escalation_cases,erp_private.escalation_case_events FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON erp_private.escalation_cases,erp_private.escalation_case_events TO erp_api;
CREATE POLICY escalation_cases_read ON erp_private.escalation_cases FOR SELECT TO erp_api USING(erp_private.escalation_case_seen(route,raised_by,sent_to,action_owner_id,handling_firm_id));
CREATE POLICY escalation_case_events_read ON erp_private.escalation_case_events FOR SELECT TO erp_api USING(EXISTS(SELECT 1 FROM erp_private.escalation_cases c WHERE c.case_id=escalation_case_events.case_id));
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.escalation_cases FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.escalation_cases FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('case_id');
CREATE TRIGGER update_revision BEFORE UPDATE ON erp_private.escalation_cases FOR EACH ROW EXECUTE FUNCTION erp_private.touch_revision();
CREATE TRIGGER events_fixed BEFORE UPDATE OR DELETE ON erp_private.escalation_case_events FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();

-- Every escalation, whichever button or route raised it, opens its case; answering it on Home records the decision on the case.
CREATE FUNCTION erp_private.escalation_case_sync() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=CASE TG_TABLE_NAME WHEN 'escalations' THEN 'Manager' ELSE 'Partner' END;j jsonb:=to_jsonb(NEW);cid uuid;who uuid;why text;
 sev text:=coalesce(nullif(current_setting('erp.case_severity',true),''),CASE TG_TABLE_NAME WHEN 'escalations' THEN 'Normal' ELSE 'Urgent' END);
 cat text:=coalesce(nullif(current_setting('erp.case_category',true),''),'Other');
BEGIN
 IF TG_OP='INSERT' THEN
  INSERT INTO erp_private.escalation_cases(route,escalation_id,client_id,project_id,task_id,handling_firm_id,raised_by,sent_to,category,severity,original_due_at,answer_by,created_at)
  VALUES(r,NEW.escalation_id,NEW.client_id,NEW.project_id,NEW.task_id,NEW.handling_firm_id,NEW.raised_by,(j->>'requested_manager_id')::uuid,cat,sev,
   (SELECT due_at FROM erp_private.tasks WHERE task_id=NEW.task_id),erp_private.add_working_hours(NEW.created_at,erp_private.escalation_hours(sev)),NEW.created_at) RETURNING case_id INTO cid;
  INSERT INTO erp_private.escalation_case_events(case_id,actor_id,step,note) VALUES(cid,NEW.raised_by,'Raised',NEW.reason);
 ELSIF OLD.status='Open' AND NEW.status<>'Open' AND coalesce(current_setting('erp.case_quiet',true),'')<>'1' THEN
  who:=coalesce(j->>'resolved_by',j->>'answered_by')::uuid;why:=coalesce(j->>'resolution_note',j->>'answer_note');
  UPDATE erp_private.escalation_cases SET status='Decision recorded',decision=why,decided_by=who,decided_at=now(),acknowledged_by=coalesce(acknowledged_by,who),acknowledged_at=coalesce(acknowledged_at,now())
   WHERE route=r AND escalation_id=NEW.escalation_id AND status IN ('Raised','Acknowledged') RETURNING case_id INTO cid;
  IF cid IS NOT NULL THEN INSERT INTO erp_private.escalation_case_events(case_id,actor_id,step,note) VALUES(cid,who,'Decision recorded',why); END IF;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION erp_private.escalation_case_sync() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER escalation_case AFTER INSERT OR UPDATE OF status ON erp_private.escalations FOR EACH ROW EXECUTE FUNCTION erp_private.escalation_case_sync();
CREATE TRIGGER escalation_case AFTER INSERT OR UPDATE OF status ON erp_private.partner_escalations FOR EACH ROW EXECUTE FUNCTION erp_private.escalation_case_sync();
-- Escalations raised before today get their case too, with the answer they already have.
INSERT INTO erp_private.escalation_cases(route,escalation_id,client_id,project_id,task_id,handling_firm_id,raised_by,sent_to,severity,original_due_at,answer_by,created_at,status,acknowledged_by,acknowledged_at,decision,decided_by,decided_at,late_alerted_at)
SELECT 'Manager',e.escalation_id,e.client_id,e.project_id,e.task_id,e.handling_firm_id,e.raised_by,e.requested_manager_id,'Normal',t.due_at,erp_private.add_working_hours(e.created_at,9),e.created_at,
 CASE WHEN e.status='Open' THEN 'Raised' ELSE 'Decision recorded' END,e.resolved_by,e.resolved_at,e.resolution_note,e.resolved_by,e.resolved_at,CASE WHEN e.status='Open' THEN NULL ELSE now() END
 FROM erp_private.escalations e LEFT JOIN erp_private.tasks t ON t.task_id=e.task_id
UNION ALL
SELECT 'Partner',e.escalation_id,e.client_id,e.project_id,e.task_id,e.handling_firm_id,e.raised_by,NULL,'Urgent',t.due_at,erp_private.add_working_hours(e.created_at,2),e.created_at,
 CASE WHEN e.status='Open' THEN 'Raised' ELSE 'Decision recorded' END,e.answered_by,e.answered_at,e.answer_note,e.answered_by,e.answered_at,CASE WHEN e.status='Open' THEN NULL ELSE now() END
 FROM erp_private.partner_escalations e LEFT JOIN erp_private.tasks t ON t.task_id=e.task_id;
INSERT INTO erp_private.escalation_case_events(case_id,actor_id,step,note,created_at)
SELECT c.case_id,c.raised_by,'Raised',coalesce(m.reason,p.reason),c.created_at FROM erp_private.escalation_cases c LEFT JOIN erp_private.escalations m ON c.route='Manager' AND m.escalation_id=c.escalation_id LEFT JOIN erp_private.partner_escalations p ON c.route='Partner' AND p.escalation_id=c.escalation_id;

-- The Manager route: the only active Partner may ask a Manager for an independent view, and an Assistant may ask a Supervisor of the project.
-- The person asked, and who may answer, follow escalation_case_decider.
DO $patch$ DECLARE d text;o text;n text; BEGIN
 d:=pg_get_functiondef('erp_private.escalation_raise(uuid,uuid,text,uuid)'::regprocedure);
 o:=$q$a.category_code NOT IN('SUPERVISOR','ASSISTANT') THEN$q$;n:=$q$NOT (a.category_code IN('SUPERVISOR','ASSISTANT') OR a.category_code='PARTNER' AND erp_private.sole_active_partner()) THEN$q$;
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'escalation_raise changed: role rule not found'; END IF;d:=replace(d,o,n);
 o:=$q$IF p_manager IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.review_candidates(proj.client_id) r WHERE r.staff_id=p_manager) THEN$q$;
 n:=$q$IF p_manager IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.escalation_people(p_project) r WHERE r.staff_id=p_manager) THEN$q$;
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'escalation_raise changed: recipient rule not found'; END IF;d:=replace(d,o,n);
 o:=$q$FROM erp_private.review_candidates(proj.client_id) r
 WHERE p_manager IS NULL OR r.staff_id=p_manager OR r.category_code='PARTNER'$q$;
 n:=$q$FROM erp_private.escalation_people(p_project) r
 WHERE r.staff_id=p_manager OR (r.category_code='PARTNER') OR (p_manager IS NULL AND r.category_code='MANAGER')$q$;
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'escalation_raise changed: alert rule not found'; END IF;d:=replace(d,o,n);
 EXECUTE d;
 d:=pg_get_functiondef('erp_private.escalation_resolve(uuid,text)'::regprocedure);
 o:=$q$OR NOT erp_private.is_leader() THEN$q$;n:=$q$OR NOT (erp_private.is_leader() OR a.category_code='SUPERVISOR' AND EXISTS(SELECT 1 FROM erp_private.escalations x WHERE x.escalation_id=p_escalation AND x.requested_manager_id=a.staff_id)) THEN$q$;
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'escalation_resolve changed: role rule not found'; END IF;d:=replace(d,o,n);
 o:=$q$e.requested_manager_id<>a.staff_id AND a.category_code<>'PARTNER' THEN$q$;
 n:=$q$e.requested_manager_id<>a.staff_id AND a.category_code<>'PARTNER' AND NOT EXISTS(SELECT 1 FROM erp_private.escalation_cases x WHERE x.route='Manager' AND x.escalation_id=e.escalation_id AND erp_private.escalation_case_decider(x.route,x.raised_by,x.sent_to,x.handling_firm_id,x.answer_by,x.acknowledged_by)) THEN$q$;
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'escalation_resolve changed: named Manager rule not found'; END IF;d:=replace(d,o,n);
 EXECUTE d;
 -- A Partner with no other active Partner cannot leave an escalation nobody can answer.
 d:=pg_get_functiondef('erp_private.partner_escalation_raise(uuid,uuid,text)'::regprocedure);
 o:=$q$ IF length(why)<10 OR length(why)>1000 THEN$q$;
 n:=$q$ IF NOT EXISTS(SELECT 1 FROM erp_private.staff_members s WHERE s.category_code='PARTNER' AND s.access_status='Active' AND s.deleted_at IS NULL AND s.staff_id<>a.staff_id) THEN
  RAISE EXCEPTION 'There is no other active Partner to answer this. Ask a Manager for an independent view instead.' USING ERRCODE='42501'; END IF;
 IF length(why)<10 OR length(why)>1000 THEN$q$;
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'partner_escalation_raise changed: reason rule not found'; END IF;
 EXECUTE replace(d,o,n);
 -- Asking somebody to look at a task no longer overwrites the reason the task is blocked.
 d:=pg_get_functiondef('erp_private.route_task(uuid,uuid,text,text,bigint)'::regprocedure);
 o:=$q$ ELSE
  UPDATE erp_private.tasks SET blocked_reason=message WHERE task_id=target_task;
 END IF;$q$;
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'route_task changed: escalate update not found'; END IF;
 EXECUTE replace(d,o,' END IF;');
END $patch$;

-- Who can be asked about a project: its Managers and Partners, and for an Assistant also the project's Supervisors.
CREATE FUNCTION erp_private.escalation_people(p_project uuid) RETURNS TABLE(staff_id uuid,full_name text,category_code text,on_leave boolean) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor();cl uuid;firm uuid;
BEGIN
 IF a.staff_id IS NULL OR NOT erp_private.project_allowed(p_project) THEN RETURN; END IF;
 SELECT p.client_id,p.handling_firm_id INTO cl,firm FROM erp_private.projects p WHERE p.project_id=p_project;
 RETURN QUERY SELECT q.staff_id,q.full_name,q.category_code,erp_private.workload_on_leave(q.staff_id) FROM (
  SELECT r.staff_id,r.full_name,r.category_code FROM erp_private.review_candidates(cl) r
  UNION SELECT s.staff_id,s.full_name,s.category_code FROM erp_private.project_assignments x JOIN erp_private.staff_members s ON s.staff_id=x.staff_id
   WHERE a.category_code='ASSISTANT' AND x.project_id=p_project AND x.deleted_at IS NULL AND s.category_code='SUPERVISOR' AND s.access_status='Active' AND s.deleted_at IS NULL) q
  ORDER BY CASE q.category_code WHEN 'SUPERVISOR' THEN 1 WHEN 'MANAGER' THEN 2 ELSE 3 END,q.full_name;
END $$;

CREATE FUNCTION erp_private.escalation_open(p_project uuid,p_task uuid,p_route text,p_to uuid,p_category text,p_severity text,p_reason text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e uuid;c uuid;
BEGIN
 IF p_route NOT IN ('Manager','Partner') OR p_severity NOT IN ('Normal','High','Urgent') THEN RAISE EXCEPTION 'Choose who decides and how urgent it is' USING ERRCODE='23514'; END IF;
 IF p_task IS NOT NULL AND EXISTS(SELECT 1 FROM erp_private.tasks WHERE task_id=p_task AND status IN ('Completed','Cancelled')) THEN RAISE EXCEPTION 'This task is finished. Record a correction instead of an escalation.' USING ERRCODE='23514'; END IF;
 PERFORM set_config('erp.case_severity',p_severity,true),set_config('erp.case_category',p_category,true);
 IF p_route='Manager' THEN e:=erp_private.escalation_raise(p_project,p_task,p_reason,p_to); ELSE e:=erp_private.partner_escalation_raise(p_project,p_task,p_reason); END IF;
 PERFORM set_config('erp.case_severity','',true),set_config('erp.case_category','',true);
 SELECT case_id INTO c FROM erp_private.escalation_cases WHERE route=p_route AND escalation_id=e;
 RETURN c;
END $$;

CREATE FUNCTION erp_private.escalation_case_act(p_case uuid,p_step text,p_revision bigint,p_note text,p_owner uuid DEFAULT NULL,p_due date DEFAULT NULL,p_same_as bigint DEFAULT NULL) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor();c erp_private.escalation_cases;can boolean;why text:=btrim(coalesce(p_note,''));other uuid;target text;nm text;today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;
BEGIN
 SELECT * INTO c FROM erp_private.escalation_cases WHERE case_id=p_case FOR UPDATE;
 IF auth.uid() IS NULL OR a.staff_id IS NULL OR c.case_id IS NULL OR NOT erp_private.escalation_case_seen(c.route,c.raised_by,c.sent_to,c.action_owner_id,c.handling_firm_id) THEN RAISE EXCEPTION 'This escalation is not available to you' USING ERRCODE='42501'; END IF;
 IF c.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'This escalation changed. Refresh and try again.' USING ERRCODE='40001'; END IF;
 can:=erp_private.escalation_case_decider(c.route,c.raised_by,c.sent_to,c.handling_firm_id,c.answer_by,c.acknowledged_by);
 IF p_step NOT IN ('acknowledge') AND length(why) NOT BETWEEN 10 AND 1000 THEN RAISE EXCEPTION 'Write a note of 10 to 1,000 characters' USING ERRCODE='23514'; END IF;
 IF p_step IN ('acknowledge','decide','assign','duplicate') AND NOT can THEN
  RAISE EXCEPTION '%',CASE WHEN a.staff_id=c.raised_by THEN 'You raised this, so someone else must decide it' ELSE 'This was sent to someone else, who still has time to answer' END USING ERRCODE='42501'; END IF;
 CASE p_step
 WHEN 'acknowledge' THEN
  IF c.status NOT IN ('Raised','Reopened') OR c.acknowledged_by IS NOT NULL THEN RAISE EXCEPTION 'This was already acknowledged' USING ERRCODE='23514'; END IF;
  target:=CASE c.status WHEN 'Raised' THEN 'Acknowledged' ELSE 'Reopened' END;
  UPDATE erp_private.escalation_cases SET status=target,acknowledged_by=a.staff_id,acknowledged_at=now() WHERE case_id=p_case;
 WHEN 'decide' THEN
  IF c.status='Reopened' THEN
   UPDATE erp_private.escalation_cases SET status='Decision recorded',decision=why,decided_by=a.staff_id,decided_at=now(),acknowledged_by=coalesce(acknowledged_by,a.staff_id),acknowledged_at=coalesce(acknowledged_at,now()) WHERE case_id=p_case;
   INSERT INTO erp_private.notifications(recipient_id,task_id,message,event_key) VALUES(c.raised_by,c.task_id,a.full_name||' answered escalation '||c.case_no||' again: '||left(why,300),'case-answer:'||p_case::text||':'||c.reopened::text) ON CONFLICT DO NOTHING;
   target:='Decision recorded';
  ELSIF c.status IN ('Raised','Acknowledged') THEN
   IF c.route='Manager' THEN PERFORM erp_private.escalation_resolve(c.escalation_id,why); ELSE PERFORM erp_private.partner_escalation_answer(c.escalation_id,why); END IF;
   RETURN 'Decision recorded';
  ELSE RAISE EXCEPTION 'A decision is already recorded. Reopen the escalation to change it.' USING ERRCODE='23514'; END IF;
 WHEN 'assign' THEN
  IF c.status NOT IN ('Decision recorded','Action assigned') THEN RAISE EXCEPTION 'Record the decision first' USING ERRCODE='23514'; END IF;
  IF p_due IS NULL OR p_due<today THEN RAISE EXCEPTION 'Choose a date from today for the action' USING ERRCODE='23514'; END IF;
  SELECT s.full_name INTO nm FROM erp_private.staff_members s WHERE s.staff_id=p_owner AND s.access_status='Active' AND s.deleted_at IS NULL AND s.category_code IN ('PARTNER','MANAGER','SUPERVISOR','ASSISTANT')
   AND (s.category_code='PARTNER' OR EXISTS(SELECT 1 FROM erp_private.staff_firm_access f WHERE f.staff_id=s.staff_id AND f.firm_id=c.handling_firm_id AND f.deleted_at IS NULL));
  IF nm IS NULL THEN RAISE EXCEPTION 'Choose an active member of staff of this firm for the action' USING ERRCODE='23514'; END IF;
  UPDATE erp_private.escalation_cases SET status='Action assigned',action_text=why,action_owner_id=p_owner,action_due=p_due WHERE case_id=p_case;target:='Action assigned';
  INSERT INTO erp_private.notifications(recipient_id,task_id,message,event_key) VALUES(p_owner,NULL,a.full_name||' asked you to act on escalation '||c.case_no||' by '||to_char(p_due,'DD Mon YYYY')||': '||left(why,300)||' Open Projects & Tasks, Escalations.','case-action:'||p_case::text||':'||(c.revision+1)::text) ON CONFLICT DO NOTHING;
 WHEN 'resolve' THEN
  IF c.status NOT IN ('Decision recorded','Action assigned') THEN RAISE EXCEPTION 'Someone else must record a decision before this can be closed' USING ERRCODE='23514'; END IF;
  IF NOT (can OR a.staff_id=c.raised_by) THEN RAISE EXCEPTION 'The person who raised it, or a person who can decide it, confirms the result' USING ERRCODE='42501'; END IF;
  IF a.staff_id=c.action_owner_id THEN RAISE EXCEPTION 'You carried out the action, so someone else confirms the result' USING ERRCODE='42501'; END IF;
  UPDATE erp_private.escalation_cases SET status='Resolved',closed_by=a.staff_id,closed_at=now(),closing_note=why WHERE case_id=p_case;target:='Resolved';
 WHEN 'reopen' THEN
  IF c.status NOT IN ('Decision recorded','Action assigned','Resolved') THEN RAISE EXCEPTION 'Only an answered escalation can be reopened' USING ERRCODE='23514'; END IF;
  IF NOT (can OR a.staff_id=c.raised_by) THEN RAISE EXCEPTION 'The person who raised it, or a person who can decide it, reopens it' USING ERRCODE='42501'; END IF;
  UPDATE erp_private.escalation_cases SET status='Reopened',reopened=reopened+1,acknowledged_by=NULL,acknowledged_at=NULL,action_text=NULL,action_owner_id=NULL,action_due=NULL,closed_by=NULL,closed_at=NULL,closing_note=NULL,late_alerted_at=NULL,
   answer_by=erp_private.add_working_hours(now(),erp_private.escalation_hours(severity)) WHERE case_id=p_case;target:='Reopened';
  INSERT INTO erp_private.notifications(recipient_id,task_id,message,event_key) SELECT c.decided_by,NULL,'Escalation '||c.case_no||' was reopened by '||a.full_name||': '||left(why,300),'case-reopen:'||p_case::text||':'||(c.reopened+1)::text WHERE c.decided_by<>a.staff_id ON CONFLICT DO NOTHING;
 WHEN 'duplicate' THEN
  IF c.status NOT IN ('Raised','Acknowledged') THEN RAISE EXCEPTION 'Only an unanswered escalation can be marked as a duplicate' USING ERRCODE='23514'; END IF;
  SELECT x.case_id INTO other FROM erp_private.escalation_cases x WHERE x.case_no=p_same_as AND x.client_id=c.client_id AND x.case_id<>p_case AND x.status<>'Duplicate' AND erp_private.escalation_case_seen(x.route,x.raised_by,x.sent_to,x.action_owner_id,x.handling_firm_id);
  IF other IS NULL THEN RAISE EXCEPTION 'Enter the number of another escalation of the same client' USING ERRCODE='23514'; END IF;
  UPDATE erp_private.escalation_cases SET status='Duplicate',duplicate_of=other,closed_by=a.staff_id,closed_at=now(),closing_note=why WHERE case_id=p_case;target:='Duplicate';
  PERFORM set_config('erp.case_quiet','1',true);
  IF c.route='Manager' THEN PERFORM erp_private.escalation_resolve(c.escalation_id,'Same matter as escalation '||p_same_as||'. '||left(why,900)); ELSE PERFORM erp_private.partner_escalation_answer(c.escalation_id,'Same matter as escalation '||p_same_as||'. '||left(why,900)); END IF;
  PERFORM set_config('erp.case_quiet','',true);
 ELSE RAISE EXCEPTION 'Unknown step' USING ERRCODE='23514';
 END CASE;
 INSERT INTO erp_private.escalation_case_events(case_id,actor_id,step,note) VALUES(p_case,a.staff_id,CASE p_step WHEN 'acknowledge' THEN 'Acknowledged' ELSE target END,nullif(why,''));
 RETURN target;
END $$;

CREATE FUNCTION erp_private.escalation_case_list(p_closed boolean) RETURNS TABLE(case_id uuid,case_no bigint,route text,firm_name text,client_id uuid,client_name text,project_id uuid,project_name text,task_id uuid,task_name text,period_start date,period_end date,
 category text,severity text,status text,reason text,raised_by uuid,raiser_name jsonb,sent_to_name jsonb,original_due_at timestamptz,created_at timestamptz,answer_by timestamptz,late boolean,working_hours numeric,acknowledged_name jsonb,acknowledged_at timestamptz,
 decision text,decided_name jsonb,decided_at timestamptz,action_text text,action_owner_id uuid,action_owner_name jsonb,action_due date,closed_name jsonb,closed_at timestamptz,closing_note text,duplicate_no bigint,reopened integer,can_decide boolean,can_close boolean,revision bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor();
BEGIN
 IF a.staff_id IS NULL THEN RETURN; END IF;
 RETURN QUERY SELECT c.case_id,c.case_no,c.route,f.legal_name,c.client_id,cl.company_name,c.project_id,p.project_name,c.task_id,t.task_name,t.period_start,t.period_end,c.category,c.severity,c.status,coalesce(m.reason,q.reason),c.raised_by,erp_private.staff_tag(c.raised_by),erp_private.staff_tag(c.sent_to),
  c.original_due_at,c.created_at,c.answer_by,c.acknowledged_by IS NULL AND c.status IN ('Raised','Reopened') AND c.answer_by<now(),round(erp_private.working_seconds(c.created_at,coalesce(c.closed_at,now()))/3600,1),erp_private.staff_tag(c.acknowledged_by),c.acknowledged_at,
  c.decision,erp_private.staff_tag(c.decided_by),c.decided_at,c.action_text,c.action_owner_id,erp_private.staff_tag(c.action_owner_id),c.action_due,erp_private.staff_tag(c.closed_by),c.closed_at,c.closing_note,dup.case_no,c.reopened,d.can,
  c.status IN ('Decision recorded','Action assigned') AND (d.can OR c.raised_by=a.staff_id) AND c.action_owner_id IS DISTINCT FROM a.staff_id,c.revision
 FROM erp_private.escalation_cases c JOIN erp_private.clients cl ON cl.client_id=c.client_id JOIN erp_private.projects p ON p.project_id=c.project_id JOIN erp_private.firms f ON f.firm_id=c.handling_firm_id
 LEFT JOIN erp_private.tasks t ON t.task_id=c.task_id 
 
 LEFT JOIN erp_private.escalation_cases dup ON dup.case_id=c.duplicate_of LEFT JOIN erp_private.escalations m ON c.route='Manager' AND m.escalation_id=c.escalation_id LEFT JOIN erp_private.partner_escalations q ON c.route='Partner' AND q.escalation_id=c.escalation_id
 CROSS JOIN LATERAL(SELECT erp_private.escalation_case_decider(c.route,c.raised_by,c.sent_to,c.handling_firm_id,c.answer_by,c.acknowledged_by) can) d
 WHERE cl.deleted_at IS NULL AND p.deleted_at IS NULL AND (NOT erp_private.uat_scope_enabled() OR cl.is_uat_fixture)
  AND erp_private.escalation_case_seen(c.route,c.raised_by,c.sent_to,c.action_owner_id,c.handling_firm_id) AND (c.status IN ('Resolved','Duplicate'))=p_closed
 ORDER BY CASE WHEN p_closed THEN c.closed_at END DESC,c.status IN ('Decision recorded','Action assigned'),c.answer_by LIMIT 200;
END $$;

-- An escalation nobody acknowledged in time is told once to the Partners and the firm's Managers, who may then all answer it.
CREATE FUNCTION erp_private.escalation_late_scan() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c record;n integer:=0;
BEGIN
 FOR c IN SELECT x.*,cl.company_name FROM erp_private.escalation_cases x JOIN erp_private.clients cl ON cl.client_id=x.client_id WHERE x.status IN ('Raised','Reopened') AND x.acknowledged_by IS NULL AND x.late_alerted_at IS NULL AND x.answer_by<now() FOR UPDATE OF x SKIP LOCKED LOOP
  INSERT INTO erp_private.notifications(recipient_id,task_id,message,event_key)
  SELECT s.staff_id,NULL,'Escalation '||c.case_no||' for '||c.company_name||' ('||c.severity||') was not answered in time. Open Projects & Tasks, Escalations.','case-late:'||c.case_id::text||':'||c.reopened::text||':'||s.staff_id::text
  FROM erp_private.staff_members s WHERE s.access_status='Active' AND s.deleted_at IS NULL AND s.staff_id<>c.raised_by
   AND (s.category_code='PARTNER' OR c.route='Manager' AND s.category_code='MANAGER' AND EXISTS(SELECT 1 FROM erp_private.staff_firm_access f WHERE f.staff_id=s.staff_id AND f.firm_id=c.handling_firm_id AND f.deleted_at IS NULL))
  ON CONFLICT DO NOTHING;
  UPDATE erp_private.escalation_cases SET late_alerted_at=now() WHERE case_id=c.case_id;n:=n+1;
 END LOOP;
 RETURN n;
END $$;
REVOKE ALL ON FUNCTION erp_private.escalation_people(uuid),erp_private.escalation_open(uuid,uuid,text,uuid,text,text,text),erp_private.escalation_case_act(uuid,text,bigint,text,uuid,date,bigint),erp_private.escalation_case_list(boolean),erp_private.escalation_late_scan() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.escalation_people(uuid),erp_private.escalation_open(uuid,uuid,text,uuid,text,text,text),erp_private.escalation_case_act(uuid,text,bigint,text,uuid,date,bigint),erp_private.escalation_case_list(boolean) TO erp_api;
SELECT cron.schedule('pcl-escalation-late-scan','10,40 5-14 * * 1-5','select erp_private.escalation_late_scan();');

-- 2. Closing. What of the same project and period still waits, and the rule that a third person closes.
CREATE FUNCTION erp_private.task_linked_waiting(p_task uuid) RETURNS TABLE(journals integer,reports integer) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT (SELECT count(*)::integer FROM erp_private.ledger_journals j WHERE j.project_id=t.project_id AND j.status IN ('Submitted','Returned') AND j.journal_date BETWEEN t.period_start AND t.period_end),
  (SELECT count(*)::integer FROM erp_private.ledger_report_reviews r WHERE r.project_id=t.project_id AND r.status='Submitted' AND r.as_of BETWEEN t.period_start AND t.period_end)
 FROM erp_private.tasks t WHERE t.task_id=p_task
$$;
CREATE FUNCTION erp_private.procedure_closing_gate() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE w record;
BEGIN
 IF NEW.stage<>'Closed' OR OLD.stage='Closed' OR NEW.profile='Supporting task' THEN RETURN NEW; END IF;
 IF NEW.closed_by::text=NEW.details->'internal_review'->>'reviewer_id' THEN RAISE EXCEPTION 'You reviewed this work, so another Manager or Partner must close it.' USING ERRCODE='42501'; END IF;
 IF NEW.profile<>'Tax filing' THEN
  SELECT * INTO w FROM erp_private.task_linked_waiting(NEW.task_id);
  IF w.journals>0 OR w.reports>0 THEN RAISE EXCEPTION 'This work cannot be closed yet: % journal(s) and % report(s) of the same period still wait for approval.',w.journals,w.reports USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.task_linked_waiting(uuid),erp_private.procedure_closing_gate() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.task_linked_waiting(uuid) TO erp_api;
CREATE TRIGGER procedure_closing_gate BEFORE UPDATE OF stage ON erp_private.task_procedures FOR EACH ROW EXECUTE FUNCTION erp_private.procedure_closing_gate();

-- 3. The review stages: where each piece of reviewed work stands, counted from the same rows the lists show. Row access is the caller's own.
CREATE FUNCTION erp_private.review_stage_cards(p_stage text) RETURNS TABLE(stage_group text,task_id uuid,task_name text,client_name text,kra_pin text,service_name text,period_start date,period_end date,stage text,assignee_name jsonb,reviewer_name jsonb,due_at timestamptz,overdue boolean,since timestamptz,waiting_days numeric,late boolean,can_act boolean,total_count bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH me AS (SELECT a.staff_id,a.category_code FROM erp_private.actor() a WHERE a.category_code IN ('PARTNER','MANAGER','SUPERVISOR')),
 x AS (SELECT t.task_id,t.task_name,c.company_name,c.kra_pin,p.service_code,t.period_start,t.period_end,w.stage,w.profile,w.details,w.prepared_by,w.reviewer_id,w.closed_at,t.assigned_to,t.due_at,me.staff_id mid,me.category_code mcat,
   CASE WHEN w.stage='Closed' THEN 'closed' WHEN w.stage='Pending supervisor review' THEN 'check' WHEN w.stage IN ('Filed - pending payment','Delivered - pending closure') THEN 'closure'
    WHEN w.stage IN ('Awaiting client approval','Pending client documents') THEN 'client' WHEN w.stage='Pending preparer' AND w.details ? 'internal_review' THEN 'returned' END grp
  FROM me CROSS JOIN erp_private.tasks t JOIN erp_private.task_procedures w ON w.task_id=t.task_id JOIN erp_private.projects p ON p.project_id=t.project_id JOIN erp_private.clients c ON c.client_id=p.client_id
  WHERE t.deleted_at IS NULL AND t.status<>'Cancelled' AND p.deleted_at IS NULL AND p.status='Active' AND c.deleted_at IS NULL AND w.profile<>'Supporting task'
   AND (w.stage<>'Closed' OR w.closed_at>now()-interval '30 days') AND (NOT erp_private.uat_scope_enabled() OR c.is_uat_fixture) AND erp_private.task_allowed(t.task_id)),
 y AS (SELECT x.*,coalesce(x.closed_at,(SELECT max(e.created_at) FROM erp_private.procedure_events e WHERE e.task_id=x.task_id AND e.action<>'comment')) since FROM x WHERE x.grp=p_stage)
 SELECT y.grp,y.task_id,y.task_name,y.company_name,y.kra_pin,coalesce(v.service_name,y.service_code),y.period_start,y.period_end,y.stage,erp_private.staff_tag(y.assigned_to),erp_private.staff_tag(y.reviewer_id),y.due_at,y.grp<>'closed' AND y.due_at<now(),y.since,
  round(erp_private.working_seconds(y.since,now())/32400,1),y.grp='check' AND erp_private.working_seconds(y.since,now())>32400*erp_private.review_days(y.period_start,y.period_end),
  CASE y.grp WHEN 'check' THEN y.mid IS DISTINCT FROM y.prepared_by AND (y.reviewer_id IS NULL OR y.reviewer_id=y.mid OR y.mcat<>'SUPERVISOR')
   WHEN 'closure' THEN y.mcat<>'SUPERVISOR' AND y.mid IS DISTINCT FROM y.prepared_by AND y.mid::text IS DISTINCT FROM y.details->'internal_review'->>'reviewer_id' ELSE false END,count(*) OVER()
 FROM y LEFT JOIN erp_private.services v ON v.service_code=y.service_code
 ORDER BY CASE WHEN y.grp='closed' THEN NULL ELSE y.since END,y.closed_at DESC,y.task_id LIMIT 200
$$;
REVOKE ALL ON FUNCTION erp_private.review_stage_cards(text),erp_private.review_days(date,date),erp_private.reminder_days(date,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.review_stage_cards(text),erp_private.review_days(date,date),erp_private.reminder_days(date,date) TO erp_api;

-- The weekday morning message also names the control items a person must act on. One message a day, never one per task, and none on a public holiday.
CREATE FUNCTION erp_private.control_items(p_staff uuid,p_today date) RETURNS TABLE(kind text,n integer) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH me AS (SELECT s.staff_id,s.category_code FROM erp_private.staff_members s WHERE s.staff_id=p_staff),
 w AS (SELECT t.task_id,t.assigned_to,t.status,(t.due_at AT TIME ZONE 'Africa/Nairobi')::date due,t.period_start,t.period_end,p.project_id,p.handling_firm_id,q.profile,q.stage,q.reviewer_id,q.prepared_by,q.details,me.category_code
  FROM me CROSS JOIN erp_private.tasks t JOIN erp_private.projects p ON p.project_id=t.project_id AND p.deleted_at IS NULL AND p.status='Active' AND p.client_hold IS NULL JOIN erp_private.clients c ON c.client_id=p.client_id AND c.deleted_at IS NULL
  LEFT JOIN erp_private.task_procedures q ON q.task_id=t.task_id
  WHERE t.deleted_at IS NULL AND t.client_hold IS NULL AND NOT t.redate_needed AND t.status NOT IN ('Completed','Cancelled')
   AND (t.assigned_to=p_staff OR q.reviewer_id=p_staff OR me.category_code='PARTNER'
    OR me.category_code='MANAGER' AND EXISTS(SELECT 1 FROM erp_private.staff_firm_access f WHERE f.staff_id=p_staff AND f.firm_id=p.handling_firm_id AND f.deleted_at IS NULL)
    OR me.category_code='SUPERVISOR' AND EXISTS(SELECT 1 FROM erp_private.project_assignments x WHERE x.project_id=p.project_id AND x.staff_id=p_staff AND x.deleted_at IS NULL)))
 SELECT 'due_soon',count(*)::integer FROM w WHERE assigned_to=p_staff AND due>p_today AND erp_private.add_working_days(due,-erp_private.reminder_days(period_start,period_end))<=p_today
 UNION ALL SELECT 'reviews_late',count(*)::integer FROM w WHERE stage='Pending supervisor review' AND prepared_by IS DISTINCT FROM p_staff AND (reviewer_id=p_staff OR reviewer_id IS NULL AND category_code IN ('PARTNER','MANAGER'))
  AND erp_private.working_seconds((SELECT max(e.created_at) FROM erp_private.procedure_events e WHERE e.task_id=w.task_id AND e.action='submit'),(p_today+time '08:00') AT TIME ZONE 'Africa/Nairobi')>32400*erp_private.review_days(period_start,period_end)
 UNION ALL SELECT 'team_overdue',count(*)::integer FROM w WHERE category_code='MANAGER' AND assigned_to IS DISTINCT FROM p_staff AND due<p_today
 UNION ALL SELECT 'no_reviewer',count(*)::integer FROM w WHERE category_code IN ('MANAGER','SUPERVISOR') AND (assigned_to IS NULL OR profile<>'Supporting task' AND reviewer_id IS NULL)
 UNION ALL SELECT 'records_late',count(*)::integer FROM w WHERE category_code IN ('MANAGER','SUPERVISOR') AND stage='Pending client documents' AND details->>'cutoff_on' ~ '^\d{4}-\d{2}-\d{2}$' AND erp_private.add_working_days((details->>'cutoff_on')::date,2)<p_today
 UNION ALL SELECT 'escalations',count(*)::integer FROM me JOIN erp_private.escalation_cases c ON c.status IN ('Raised','Acknowledged','Reopened') AND c.raised_by<>me.staff_id AND (c.sent_to=me.staff_id OR me.category_code='PARTNER'
   OR c.route='Manager' AND c.sent_to IS NULL AND me.category_code='MANAGER' AND EXISTS(SELECT 1 FROM erp_private.staff_firm_access f WHERE f.staff_id=me.staff_id AND f.firm_id=c.handling_firm_id AND f.deleted_at IS NULL))
 UNION ALL SELECT 'actions',count(*)::integer FROM erp_private.escalation_cases c WHERE c.status='Action assigned' AND c.action_owner_id=p_staff
$$;
ALTER FUNCTION erp_private.waiting_digest_text(uuid,date) RENAME TO waiting_digest_base;
CREATE FUNCTION erp_private.waiting_digest_text(p_staff uuid,p_today date) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE base text:=erp_private.waiting_digest_base(p_staff,p_today);parts text[]:='{}';r record;
BEGIN
 FOR r IN SELECT i.kind,i.n FROM erp_private.control_items(p_staff,p_today) i WHERE i.n>0 LOOP
  parts:=parts||(r.n::text||' '||CASE r.kind
   WHEN 'escalations' THEN CASE WHEN r.n=1 THEN 'escalation to answer' ELSE 'escalations to answer' END
   WHEN 'actions' THEN CASE WHEN r.n=1 THEN 'action from an escalation' ELSE 'actions from escalations' END
   WHEN 'reviews_late' THEN CASE WHEN r.n=1 THEN 'review waiting too long' ELSE 'reviews waiting too long' END
   WHEN 'due_soon' THEN CASE WHEN r.n=1 THEN 'task due soon' ELSE 'tasks due soon' END
   WHEN 'team_overdue' THEN CASE WHEN r.n=1 THEN 'overdue task in your team' ELSE 'overdue tasks in your team' END
   WHEN 'no_reviewer' THEN CASE WHEN r.n=1 THEN 'task with no preparer or no reviewer' ELSE 'tasks with no preparer or no reviewer' END
   ELSE CASE WHEN r.n=1 THEN 'client late with records' ELSE 'tasks where the client is late with records' END END);
 END LOOP;
 IF array_length(parts,1) IS NULL THEN RETURN base; END IF;
 RETURN CASE WHEN base IS NULL THEN 'Waiting on you: ' ELSE rtrim(base,'.')||', ' END||array_to_string(parts,', ')||'.';
END $$;
DO $patch$ DECLARE d text;o text:='IF extract(isodow FROM today) > 5 THEN RETURN 0; END IF;'; BEGIN
 d:=pg_get_functiondef('erp_private.waiting_digest_scan(date)'::regprocedure);
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'waiting_digest_scan changed: weekday rule not found'; END IF;
 EXECUTE replace(d,o,'IF NOT erp_private.is_working_day(today) THEN RETURN 0; END IF;');
END $patch$;
REVOKE ALL ON FUNCTION erp_private.control_items(uuid,date),erp_private.waiting_digest_base(uuid,date),erp_private.waiting_digest_text(uuid,date) FROM PUBLIC,anon,authenticated,service_role,erp_api;
