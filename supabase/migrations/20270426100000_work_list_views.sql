-- The task, review stage and escalation lists stopped at their first 50 or 200 rows, so a view, a count or an Excel file could not cover the whole list.
-- Each list keeps its own text on the day this runs, so who may see a row does not change; only the row limit becomes the caller's choice.
-- The server asks for one page at a time and works out the views, the counts and the order.
DO $patch$
DECLARE d text:=pg_get_functiondef('erp_private.work_cards(text,text,uuid,date,text,integer,uuid,uuid,date,date)'::regprocedure);
 args text:='p_to date)';lim text:='LIMIT 50 OFFSET';
BEGIN
 IF length(d)-length(replace(d,args,''))<>length(args) OR length(d)-length(replace(d,lim,''))<>length(lim) THEN
  RAISE EXCEPTION 'work_cards has an unexpected shape; the row limit was not opened.'; END IF;
 EXECUTE replace(replace(d,args,'p_to date, p_limit integer)'),lim,'LIMIT p_limit OFFSET');
END $patch$;
REVOKE ALL ON FUNCTION erp_private.work_cards(text,text,uuid,date,text,integer,uuid,uuid,date,date,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.work_cards(text,text,uuid,date,text,integer,uuid,uuid,date,date,integer) TO erp_api;

-- The earlier form becomes a call to it, so there is one list and not two.
CREATE OR REPLACE FUNCTION erp_private.work_cards(p_tab text,p_search text,p_staff uuid,p_due date,p_service text,p_offset integer,p_task uuid,p_firm uuid,p_from date,p_to date)
RETURNS TABLE(task_id uuid,task_name text,description text,client_id uuid,client_name text,kra_pin text,project_id uuid,project_name text,service_name text,period_start date,period_end date,
 status text,stage text,due_at timestamptz,overdue boolean,assigned_to uuid,assignee_name text,reviewer_id uuid,reviewer_name text,revision bigint,held_reason text,can_reassign boolean,my_request uuid,total_count bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT * FROM erp_private.work_cards(p_tab,p_search,p_staff,p_due,p_service,p_offset,p_task,p_firm,p_from,p_to,50)
$$;

DO $patch$
DECLARE f regprocedure;d text;
BEGIN
 FOREACH f IN ARRAY ARRAY['erp_private.review_stage_cards(text,uuid)','erp_private.escalation_case_list(boolean,uuid)']::regprocedure[] LOOP
  d:=pg_get_functiondef(f);
  IF length(d)-length(replace(d,'LIMIT 200',''))<>length('LIMIT 200') THEN RAISE EXCEPTION '% has an unexpected shape; the row limit was not opened.',f; END IF;
  EXECUTE replace(d,'LIMIT 200','LIMIT 20000');
 END LOOP;
END $patch$;

-- The client register answered at most 100 clients at a time, so its views, counts and Excel file could not cover all of them. Row access is unchanged.
DO $patch$
DECLARE d text:=pg_get_functiondef('erp_private.client_register(text,uuid,text,text,boolean,uuid,text,text,text,text,integer,text,integer,integer)'::regprocedure);
 lim text:='LEAST(COALESCE(p_limit,25),100)';
BEGIN
 IF length(d)-length(replace(d,lim,''))<>length(lim) THEN RAISE EXCEPTION 'client_register has an unexpected shape; the row limit was not opened.'; END IF;
 EXECUTE replace(d,lim,'LEAST(COALESCE(p_limit,25),20000)');
END $patch$;
