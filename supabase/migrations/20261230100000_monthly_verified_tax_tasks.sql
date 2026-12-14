-- Verify each VAT and PAYE reporting month independently of the engagement dates.
-- Both release paths call this check, including the background scheduler.
CREATE FUNCTION erp_private.monthly_tax_task_block(cid uuid, firm uuid, code text, month_start date, month_end date, scheduled_project uuid DEFAULT NULL)
RETURNS text LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE p record; o record; detail jsonb; profile_count integer;
BEGIN
 IF code NOT IN ('VAT','PAYE') THEN RETURN NULL; END IF;
 IF month_start IS NULL OR month_end IS NULL OR extract(day FROM month_start)<>1
    OR month_end<>(month_start+interval '1 month -1 day')::date THEN
  RETURN 'The engagement must cover the complete reporting month.';
 END IF;
 IF scheduled_project IS NOT NULL AND EXISTS (
  SELECT 1 FROM erp_private.tasks t
  JOIN erp_private.engagement_setups e ON e.project_id=t.project_id
  JOIN erp_private.service_template_tasks st ON st.template_id=e.template_id AND t.template_key='tpl:'||st.task_key
  WHERE t.project_id=scheduled_project AND st.requires_obligation=code
   AND t.period_start<=month_end AND t.period_end>=month_start
   AND e.period_start<=month_end AND e.period_end>=month_start
 ) THEN RETURN 'This obligation month already has work on the engagement set-up for this project.'; END IF;
 SELECT count(*) INTO profile_count FROM erp_private.client_tax_profiles
  WHERE client_id=cid AND status='Verified' AND deleted_at IS NULL
   AND effective_from<=month_end AND effective_to>=month_start;
 IF profile_count>1 THEN RETURN 'More than one verified tax profile overlaps this month.'; END IF;
 SELECT * INTO p FROM erp_private.client_tax_profiles
  WHERE client_id=cid AND status='Verified' AND deleted_at IS NULL
   AND effective_from<=month_start AND effective_to>=month_end;
 IF NOT FOUND THEN RETURN 'A verified tax profile must cover the whole reporting month.'; END IF;
 IF NOT code=ANY(p.obligations) THEN RETURN code||' is not listed on the verified tax profile.'; END IF;
 IF p.obligations_reviewed_at IS NULL THEN RETURN 'Registration and applicability await independent review.'; END IF;
 detail:=p.obligation_statuses->code;
 IF coalesce(detail->>'registered','UNKNOWN')<>'YES' OR coalesce(detail->>'applicable','TO_CONFIRM')<>'YES'
  OR coalesce(detail->>'client_status','UNKNOWN') NOT IN ('ACTIVE','DORMANT','NIL_FILER')
  OR length(trim(coalesce(detail->>'evidence_reference','')))=0 THEN
  RETURN 'The verified profile needs registration, applicability, status and supporting evidence for this obligation.';
 END IF;
 SELECT * INTO o FROM erp_private.client_tax_obligations
  WHERE profile_id=p.profile_id AND client_id=cid AND obligation_code=code AND is_selected;
 IF NOT FOUND THEN RETURN 'Verified obligation details are missing.'; END IF;
 IF o.registered<>'YES' THEN RETURN 'iTax registration is '||lower(o.registered)||'.'; END IF;
 IF o.applicable<>'YES' THEN RETURN 'Applicability is '||lower(replace(o.applicable,'_',' '))||'.'; END IF;
 IF o.client_status NOT IN ('ACTIVE','DORMANT','NIL_FILER') THEN RETURN 'The recorded taxpayer status does not support this task.'; END IF;
 IF length(trim(o.evidence_reference))=0 THEN RETURN 'Registration evidence is missing.'; END IF;
 IF o.effective_from>month_start OR o.effective_to<month_end THEN
  RETURN 'The obligation dates ('||o.effective_from||' to '||o.effective_to||') do not cover the whole month.';
 END IF;
 IF firm IS NULL OR NOT firm=ANY(o.handling_firm_ids) THEN
  RETURN 'The handling firm is not confirmed for this obligation.';
 END IF;
 IF code='VAT' AND p.regime='TOT' AND (
  p.vat_taxable_supplies_status IS DISTINCT FROM 'CONFIRMED' OR p.vat_taxable_supplies_12m IS NULL
  OR p.vat_threshold_checked_on IS NULL OR length(trim(coalesce(p.vat_threshold_evidence_reference,'')))=0
 ) THEN RETURN 'The rolling 12-month VAT threshold check needs dated evidence.'; END IF;
 RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION erp_private.monthly_tax_task_block(uuid,uuid,text,date,date,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.monthly_tax_task_block(uuid,uuid,text,date,date,uuid) TO erp_api;

CREATE OR REPLACE FUNCTION erp_private.generate_project_tasks(pid uuid,through_at timestamptz DEFAULT now())
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE s record; current_s record; o record; n integer; total integer:=0; fy_month integer; fy_day integer; made_task uuid;
 is_tax boolean; client uuid; firm uuid; work_kind text; work_start date; work_end date; work_period uuid;
BEGIN
 IF current_user='erp_api' AND (NOT erp_private.project_editor() OR NOT erp_private.project_allowed(pid) OR through_at>now()+interval '1 second') THEN
  RAISE EXCEPTION 'Schedule operation not permitted' USING ERRCODE='42501';
 END IF;
 SELECT c.year_end_month,c.year_end_day,p.tax_master,p.client_id,p.handling_firm_id INTO fy_month,fy_day,is_tax,client,firm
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
   IF o.template_key IN ('monthly-vat','monthly-paye') AND (
    o.period_start<s.starts_on OR o.period_end>s.ends_on
    OR erp_private.monthly_tax_task_block(client,firm,
     CASE o.template_key WHEN 'monthly-vat' THEN 'VAT' ELSE 'PAYE' END,o.period_start,o.period_end,pid) IS NOT NULL
   ) THEN CONTINUE; END IF;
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
