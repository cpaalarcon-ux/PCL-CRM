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
