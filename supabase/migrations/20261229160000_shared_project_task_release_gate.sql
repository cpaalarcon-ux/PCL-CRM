-- Use one readiness decision for scheduled, template and activity-dependent work.
-- The journal posting gate is separate from task release.
CREATE FUNCTION erp_private.project_task_release_block(pid uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE project record; held_on date;
BEGIN
 SELECT p.client_id,p.status,p.client_hold INTO project
 FROM erp_private.projects p JOIN erp_private.clients c ON c.client_id=p.client_id
 WHERE p.project_id=pid AND p.deleted_at IS NULL AND c.deleted_at IS NULL;
 IF NOT FOUND THEN RETURN 'This project is unavailable.'; END IF;
 IF project.status<>'Active' THEN RETURN 'Project is '||project.status||'. Complete the engagement checks and activate it.'; END IF;
 IF project.client_hold IS NOT NULL THEN RETURN 'This project is on a client hold.'; END IF;
 IF current_user='erp_api' THEN
  held_on:=erp_private.onboarding_project_hold(pid);
 ELSE
  -- The background scheduler runs without a staff session.
  held_on:=erp_private.onboarding_hold_on(project.client_id);
 END IF;
 IF held_on IS NOT NULL THEN RETURN 'Projects are on hold because client onboarding is incomplete.'; END IF;
 RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION erp_private.project_task_release_block(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.project_task_release_block(uuid) TO erp_api;

-- Task routing sees the eligible names on this project without granting access
-- to the staff records of its Managers and Partners.
CREATE FUNCTION erp_private.project_task_team(pid uuid,work_date date)
RETURNS TABLE(staff_id uuid,category_code text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT x.staff_id,s.category_code
 FROM erp_private.project_assignments x
 JOIN erp_private.assignment_candidates() s ON s.staff_id=x.staff_id AND s.firm_id=x.handling_firm_id
 JOIN erp_private.staff_members m ON m.staff_id=x.staff_id AND m.access_status='Active'
 WHERE x.project_id=pid AND erp_private.project_allowed(pid) AND x.deleted_at IS NULL
  AND (x.start_date IS NULL OR x.start_date<=work_date) AND (x.end_date IS NULL OR x.end_date>=work_date)
$$;
REVOKE ALL ON FUNCTION erp_private.project_task_team(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.project_task_team(uuid,date) TO erp_api;

-- Opening balances are enforced when journals are posted. Scheduling only creates work and review procedures.
-- An Assistant owns each task. The schedule reviewer remains on its independent procedure.
CREATE OR REPLACE FUNCTION erp_private.generate_project_tasks(pid uuid,through_at timestamptz DEFAULT now())
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE s record; current_s record; o record; n integer; total integer:=0; fy_month integer; fy_day integer; made_task uuid;
 is_tax boolean; work_kind text; work_start date; work_end date; work_period uuid;
BEGIN
 IF current_user='erp_api' AND (NOT erp_private.project_editor() OR NOT erp_private.project_allowed(pid) OR through_at>now()+interval '1 second') THEN
  RAISE EXCEPTION 'Schedule operation not permitted' USING ERRCODE='42501';
 END IF;
 SELECT c.year_end_month,c.year_end_day,p.tax_master INTO fy_month,fy_day,is_tax
 FROM erp_private.projects p JOIN erp_private.clients c ON c.client_id=p.client_id
 WHERE p.project_id=pid;
 IF NOT FOUND OR erp_private.project_task_release_block(pid) IS NOT NULL THEN RETURN 0; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(pid::text||':periods',0));
 PERFORM project_id FROM erp_private.project_schedules WHERE project_id=pid AND enabled AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN 0; END IF;

 -- Create one idempotent upload task from the current schedule only. It is a
 -- parent intake task, not a combined tax or ledger period and not evidence.
 SELECT * INTO current_s FROM erp_private.project_schedules
  WHERE project_id=pid AND enabled AND deleted_at IS NULL FOR UPDATE;
 IF FOUND AND current_s.catchup_starts_on IS NOT NULL AND EXISTS (
  SELECT 1 FROM erp_private.staff_members m WHERE m.staff_id=current_s.assigned_to AND m.deleted_at IS NULL AND m.category_code='ASSISTANT' AND m.access_status='Active'
 ) THEN
  INSERT INTO erp_private.tasks(project_id,assigned_to,task_name,description,due_at,recurring_key,requires_document,template_key,schedule_version)
  VALUES(pid,current_s.assigned_to,
   'Upload prior periods · '||to_char(current_s.catchup_starts_on,'YYYY-MM')||' to '||to_char(current_s.catchup_ends_on,'YYYY-MM'),
   'One-time catch-up upload for the selected earlier months. Use the approved import templates and retain the actual reporting month on every row. The ERP reviews and reports each month separately. Import workbooks are data sources, not supporting evidence for tax claims or audit conclusions; attach original supporting records separately where required. This task does not combine periods, post journals or file returns.',
   (((now() AT TIME ZONE 'Africa/Nairobi')::date+14)::timestamp+interval '17 hours') AT TIME ZONE 'Africa/Nairobi',
   'catchup-upload',true,'catchup-upload',current_s.version)
  ON CONFLICT(project_id,recurring_key) DO NOTHING;
  GET DIAGNOSTICS n=ROW_COUNT; total:=total+n;
 END IF;

 FOR s IN
  SELECT * FROM erp_private.project_schedule_history WHERE project_id=pid AND enabled AND deleted_at IS NULL
  UNION ALL SELECT * FROM erp_private.project_schedules WHERE project_id=pid AND enabled AND deleted_at IS NULL
  ORDER BY version
 LOOP
  IF NOT EXISTS (
   SELECT 1 FROM erp_private.staff_members m WHERE m.staff_id=s.assigned_to AND m.deleted_at IS NULL AND m.category_code='ASSISTANT' AND m.access_status='Active'
  ) THEN CONTINUE; END IF;
  FOR o IN SELECT * FROM erp_private.schedule_occurrences(s.frequency,s.pack,s.starts_on,s.ends_on,s.effective_from,s.obligations,through_at,fy_month,fy_day)
   WHERE current_s.catchup_starts_on IS NULL
    OR period_end<current_s.catchup_starts_on
    OR period_start>current_s.catchup_ends_on
  LOOP
   work_period:=null;
   IF is_tax THEN
    work_kind:=CASE WHEN o.template_key LIKE 'annual-%' THEN 'Annually' WHEN s.frequency IN('Once-off','Quarterly') THEN s.frequency ELSE 'Monthly' END;
    work_start:=CASE WHEN work_kind='Monthly' THEN date_trunc('month',o.period_start::timestamp)::date ELSE o.period_start END;
    work_end:=CASE WHEN work_kind='Monthly' THEN (work_start+interval '1 month -1 day')::date ELSE o.period_end END;
    INSERT INTO erp_private.project_work_periods(project_id,period_kind,starts_on,ends_on)
     VALUES(pid,work_kind,work_start,work_end) ON CONFLICT(project_id,period_kind,starts_on) DO NOTHING;
    SELECT work_period_id INTO work_period FROM erp_private.project_work_periods
     WHERE project_id=pid AND period_kind=work_kind AND starts_on=work_start AND status='Open';
    IF work_period IS NULL THEN CONTINUE; END IF;
   END IF;
   INSERT INTO erp_private.tasks(project_id,assigned_to,task_name,description,due_at,recurring_key,requires_document,period_start,period_end,template_key,schedule_version,iso_week_year,iso_week_number)
   VALUES(pid,s.assigned_to,o.task_name||' · '||o.period_start::text,
    'Generated from the client reporting schedule. Confirm statutory deadlines and review requirements before filing.',o.due_at,o.template_key||':'||o.period_start::text,
    o.requires_document,o.period_start,o.period_end,o.template_key,s.version,
    CASE WHEN o.template_key LIKE 'weekly-%' THEN extract(isoyear FROM o.period_start)::int END,
    CASE WHEN o.template_key LIKE 'weekly-%' THEN extract(week FROM o.period_start)::int END)
   ON CONFLICT(project_id,recurring_key) DO NOTHING
   RETURNING task_id INTO made_task;
   IF made_task IS NOT NULL THEN
    total:=total+1;
    UPDATE erp_private.task_procedures SET reviewer_id=s.reviewer_id
     WHERE task_id=made_task AND prepared_by IS DISTINCT FROM s.reviewer_id
       AND reviewer_id IS DISTINCT FROM s.reviewer_id;
   END IF;
   IF work_period IS NOT NULL THEN
    INSERT INTO erp_private.work_period_tasks(task_id,work_period_id)
     SELECT task_id,work_period FROM erp_private.tasks WHERE project_id=pid AND recurring_key=o.template_key||':'||o.period_start::text
     ON CONFLICT(task_id) DO NOTHING;
   END IF;
  END LOOP;
 END LOOP;
 RETURN total;
END; $$;
