-- Person's decision, 27 Dec 2026, 23:39 EAT: more Supervisors come later, and for now a Manager may act as the Lead and clear or return a week.
-- Everything else about a week is unchanged: never the preparer, proved or explained ticks, no unmapped lines or unconfirmed VAT, nothing sent to the client.
-- This replaces only the role test of month_week_clear (20270201110000). To end the arrangement, re-create the function with SUPERVISOR alone.
CREATE OR REPLACE FUNCTION erp_private.month_week_clear(p_task uuid,p_clear boolean,p_note text DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); x erp_private.work_period_weeks; w erp_private.project_work_periods; alone boolean; items jsonb; gaps text[]; stops text; note text:=NULLIF(btrim(coalesce(p_note,'')),'');
BEGIN
 SELECT * INTO x FROM erp_private.work_period_weeks WHERE task_id=p_task FOR UPDATE;
 SELECT * INTO w FROM erp_private.project_work_periods WHERE work_period_id=x.work_period_id;
 IF x.task_id IS NULL OR a.staff_id IS NULL OR NOT erp_private.project_allowed(w.project_id) THEN RAISE EXCEPTION 'Choose a weekly task you can review.' USING ERRCODE='42501'; END IF;
 alone:=erp_private.month_alone(a.staff_id,(SELECT p.handling_firm_id FROM erp_private.projects p WHERE p.project_id=w.project_id));
 IF a.category_code NOT IN('SUPERVISOR','MANAGER') AND NOT alone THEN RAISE EXCEPTION 'A Supervisor or a Manager clears or returns a week.' USING ERRCODE='42501'; END IF;
 IF x.status<>'Submitted' THEN RAISE EXCEPTION 'The preparer has not submitted this week.' USING ERRCODE='23514'; END IF;
 IF x.submitted_by=a.staff_id AND NOT alone THEN RAISE EXCEPTION 'The preparer cannot clear or return their own week.' USING ERRCODE='42501'; END IF;
 IF length(coalesce(note,''))<10 AND (NOT p_clear OR alone) THEN
  RAISE EXCEPTION '%',CASE WHEN p_clear THEN 'Give the reason for clearing the week yourself (at least 10 characters).' ELSE 'Say what must be corrected (at least 10 characters).' END USING ERRCODE='23514'; END IF;
 IF p_clear THEN
  items:=erp_private.month_week_items(p_task);
  SELECT string_agg(i->>'detail','; ' ORDER BY n) INTO stops FROM jsonb_array_elements(items) WITH ORDINALITY q(i,n) WHERE (i->>'stop')::boolean;
  IF stops IS NOT NULL THEN RAISE EXCEPTION 'This week cannot be cleared until these are resolved: %.',stops USING ERRCODE='23514'; END IF;
  gaps:=erp_private.month_unexplained(items,x.explanations);
  IF cardinality(gaps)>0 THEN RAISE EXCEPTION 'The records no longer support this week: %. Return it to the preparer.',array_to_string(gaps,'; ') USING ERRCODE='23514'; END IF;
  UPDATE erp_private.work_period_weeks SET status='Cleared',cleared_by=a.staff_id,cleared_at=now(),self_clear_reason=CASE WHEN alone THEN left(note,1000) END WHERE task_id=p_task;
  UPDATE erp_private.tasks SET status='Completed' WHERE task_id=p_task;
  PERFORM erp_private.month_event('WEEKLY_CLEARED',p_task,note);
  IF alone THEN PERFORM erp_private.month_event('SOLE_PRACTITIONER_SELF_CLEARANCE',p_task,note); END IF;
 ELSE
  UPDATE erp_private.work_period_weeks SET status='Returned',return_note=left(note,1000),returned_by=a.staff_id,returned_at=now() WHERE task_id=p_task;
  UPDATE erp_private.tasks SET status='In Progress' WHERE task_id=p_task;
  PERFORM erp_private.month_event('WEEKLY_RETURNED',p_task,note);
 END IF;
END $$;
