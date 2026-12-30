-- An Assistant or Intern could not start, pause or block a task (found 30 Dec 2026). The guard on task changes allows them only the progress
-- columns, and it was written before the task clock (20261108230000), whose trigger also sets three columns when the status changes.
-- The guard now accepts those three only when the status changes and only with the values the clock itself gives. Everything else stays refused.
CREATE OR REPLACE FUNCTION erp_private.pilot_change_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE progress text[]:=ARRAY['status','blocked_reason','filing_date','updated_at','revision'];
BEGIN
 IF current_user<>'erp_api' THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='staff_members' AND TG_OP='UPDATE' THEN
  IF (NEW.staff_id,NEW.staff_identifier,NEW.auth_user_id,NEW.login_id,NEW.sessions_invalid_before,NEW.manager_id)
   IS DISTINCT FROM (OLD.staff_id,OLD.staff_identifier,OLD.auth_user_id,OLD.login_id,OLD.sessions_invalid_before,OLD.manager_id) THEN
   RAISE EXCEPTION 'Identity and reporting-line changes require the account service' USING ERRCODE='42501'; END IF;
  IF (erp_private.actor()).category_code='MANAGER' AND (OLD.category_code IN ('PARTNER','MANAGER') OR NEW.category_code IN ('PARTNER','MANAGER')) THEN
   RAISE EXCEPTION 'Managers cannot grant elevated staff categories' USING ERRCODE='42501'; END IF;
 END IF;
 IF TG_TABLE_NAME='tasks' THEN
  IF (NEW.project_id,NEW.task_id,NEW.recurring_key,NEW.period_start,NEW.period_end,NEW.template_key,NEW.schedule_version)
   IS DISTINCT FROM (OLD.project_id,OLD.task_id,OLD.recurring_key,OLD.period_start,OLD.period_end,OLD.template_key,OLD.schedule_version) THEN
   RAISE EXCEPTION 'Task identity and generated period cannot change' USING ERRCODE='42501'; END IF;
  IF NEW.status IS DISTINCT FROM OLD.status
   AND (NEW.work_started_at IS NULL OR NEW.work_started_at IN (now(),OLD.work_started_at))
   AND (NEW.last_paused_at IS NULL OR NEW.last_paused_at IN (now(),OLD.last_paused_at))
   AND (NEW.work_seconds=OLD.work_seconds OR OLD.status='In Progress' AND OLD.work_started_at IS NOT NULL) THEN
   progress:=progress||ARRAY['work_started_at','last_paused_at','work_seconds'];
  END IF;
  IF NOT erp_private.project_editor() AND (to_jsonb(NEW)-progress) IS DISTINCT FROM (to_jsonb(OLD)-progress) THEN
   RAISE EXCEPTION 'Only task progress may be changed' USING ERRCODE='42501'; END IF;
  IF NEW.status='Completed' AND NEW.template_key IN ('monthly-paye','monthly-vat','monthly-tot') AND NEW.filing_date IS NULL THEN
   RAISE EXCEPTION 'Record the actual filing date' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END; $$;
