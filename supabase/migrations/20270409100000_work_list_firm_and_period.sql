-- My work, Work Queue and Approvals can be narrowed to one handling firm and to a period (specification of 30 Dec 2026).
-- The list keeps every rule it has on the day this runs: its own text is copied with two more conditions, and the earlier form
-- becomes a call to it, so there is one list, not two. Who may see a task does not change.
DO $patch$
DECLARE d text:=pg_get_functiondef('erp_private.work_cards(text,text,uuid,date,text,integer,uuid)'::regprocedure);
 args text:='p_task uuid DEFAULT NULL::uuid)';body text;
 cond text:=$q$AND (p_staff IS NULL OR t.assigned_to=p_staff)$q$;
BEGIN
 IF length(d)-length(replace(d,args,''))<>length(args) OR length(d)-length(replace(d,cond,''))<>length(cond) THEN
  RAISE EXCEPTION 'work_cards has an unexpected shape; the firm and period filters were not added.'; END IF;
 -- A task belongs to a period when any day of its own period falls inside it. Work without a period shows only when no period is asked for.
 body:=replace(replace(d,args,'p_task uuid, p_firm uuid, p_from date, p_to date)'),cond,cond||$q$ AND (p_firm IS NULL OR p.handling_firm_id=p_firm)
   AND (p_from IS NULL OR (t.period_start<=p_to AND coalesce(t.period_end,t.period_start)>=p_from))$q$);
 EXECUTE body;
END $patch$;
REVOKE ALL ON FUNCTION erp_private.work_cards(text,text,uuid,date,text,integer,uuid,uuid,date,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.work_cards(text,text,uuid,date,text,integer,uuid,uuid,date,date) TO erp_api;

CREATE OR REPLACE FUNCTION erp_private.work_cards(p_tab text,p_search text,p_staff uuid,p_due date,p_service text,p_offset integer,p_task uuid DEFAULT NULL)
RETURNS TABLE(task_id uuid,task_name text,description text,client_id uuid,client_name text,kra_pin text,project_id uuid,project_name text,service_name text,period_start date,period_end date,
 status text,stage text,due_at timestamptz,overdue boolean,assigned_to uuid,assignee_name text,reviewer_id uuid,reviewer_name text,revision bigint,held_reason text,can_reassign boolean,my_request uuid,total_count bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT * FROM erp_private.work_cards(p_tab,p_search,p_staff,p_due,p_service,p_offset,p_task,NULL::uuid,NULL::date,NULL::date)
$$;

-- The review stages and the escalation register follow the firm chosen at the top of the page. Their own text gets one more condition,
-- on the day this runs, so every rule about who sees a row stays as it is. Without a firm they answer as before.
DO $patch$
DECLARE s text:=pg_get_functiondef('erp_private.review_stage_cards(text)'::regprocedure);
 e text:=pg_get_functiondef('erp_private.escalation_case_list(boolean)'::regprocedure);
 s1 text:='(p_stage text)';s2 text:='AND erp_private.task_allowed(t.task_id)';e1 text:='(p_closed boolean)';e2 text:='WHERE cl.deleted_at IS NULL AND p.deleted_at IS NULL';
BEGIN
 IF length(s)-length(replace(s,s1,''))<>length(s1) OR length(s)-length(replace(s,s2,''))<>length(s2) OR length(e)-length(replace(e,e1,''))<>length(e1) OR length(e)-length(replace(e,e2,''))<>length(e2) THEN
  RAISE EXCEPTION 'The review stages or the escalation register have an unexpected shape; the firm filter was not added.'; END IF;
 DROP FUNCTION erp_private.review_stage_cards(text);
 DROP FUNCTION erp_private.escalation_case_list(boolean);
 EXECUTE replace(replace(s,s1,'(p_stage text, p_firm uuid DEFAULT NULL::uuid)'),s2,s2||' AND (p_firm IS NULL OR p.handling_firm_id=p_firm)');
 EXECUTE replace(replace(e,e1,'(p_closed boolean, p_firm uuid DEFAULT NULL::uuid)'),e2,e2||' AND (p_firm IS NULL OR c.handling_firm_id=p_firm)');
END $patch$;
REVOKE ALL ON FUNCTION erp_private.review_stage_cards(text,uuid),erp_private.escalation_case_list(boolean,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.review_stage_cards(text,uuid),erp_private.escalation_case_list(boolean,uuid) TO erp_api;
