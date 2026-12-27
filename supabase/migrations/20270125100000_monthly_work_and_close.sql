-- Release 2, monthly work (the person's rules of 27 Dec 2026).
-- 1. Work for an ended month is due on the 15th of the next month; payroll work on the 9th; deemed interest tax keeps its earlier legal deadline.
-- 2. A month opens by itself on its first day with all four week tasks and a month-end close task. Months run in parallel: none waits for an earlier one.
-- 3. A month is not locked at month end. Tasks can be added until its return is filed; after that, late data goes through an amended return.
-- 4. The month-end close is approved by a Partner or Manager who did not prepare it. A sole practitioner may approve their own with a recorded reason.
-- Nothing here blocks a statutory filing.

-- 1. Due dates --------------------------------------------------------------------------------------------------------------------------
CREATE FUNCTION erp_private.monthly_due_day(p_key text) RETURNS integer LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 -- p_key is a task's template key or its recurring key, which adds the period after a colon.
 SELECT CASE WHEN split_part(p_key,':',1)='monthly-deemed-interest' THEN 5
  WHEN split_part(p_key,':',1) IN('monthly-payroll','monthly-paye','monthly-housing-levy','monthly-shif','monthly-nssf','monthly-nita','monthly-fringe-benefit')
   OR p_key ~* '^tpl:.*(paye|payroll)' THEN 9 ELSE 15 END
$$;
CREATE FUNCTION erp_private.monthly_due(p_on date,p_key text DEFAULT '') RETURNS date LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT (date_trunc('month',p_on::timestamp)+interval '1 month')::date+erp_private.monthly_due_day(p_key)-1
$$;
REVOKE ALL ON FUNCTION erp_private.monthly_due_day(text),erp_private.monthly_due(date,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.monthly_due_day(text),erp_private.monthly_due(date,text) TO erp_api;

DO $patch$ DECLARE d text; o text; n text; i integer; pairs text[][]:=ARRAY[
 ['(m+interval ''1 month''+(mt.day_due-1)*interval ''1 day'')::date::timestamp+interval ''23 hours 59 minutes'' due_at',
  'erp_private.monthly_due(m,mt.k)::timestamp+interval ''23 hours 59 minutes'' due_at'],
 ['least(w.sunday,ends)::timestamp+interval ''23 hours 59 minutes'' due_at',
  'erp_private.monthly_due(w.monday)::timestamp+interval ''23 hours 59 minutes'' due_at'],
 ['least(o.pe,ends)::timestamp+interval ''23 hours 59 minutes'' due_at',
  'CASE WHEN o.kind IN(''Weekly'',''Monthly'') THEN erp_private.monthly_due(o.ps) ELSE least(o.pe,ends) END::timestamp+interval ''23 hours 59 minutes'' due_at']];
BEGIN
 d:=pg_get_functiondef('erp_private.schedule_occurrences(text,text,date,date,date,text[],timestamptz,integer,integer)'::regprocedure);
 FOR i IN 1..array_length(pairs,1) LOOP
  o:=pairs[i][1];n:=pairs[i][2];
  IF position(o IN d)=0 THEN RAISE EXCEPTION 'schedule_occurrences changed: due date % not found',i; END IF;
  d:=replace(d,o,n);
 END LOOP;
 EXECUTE d;
END $patch$;

-- 2. Months that open by themselves -----------------------------------------------------------------------------------------------------
-- The first automatic month is the month after this release. Earlier months are never opened, closed or required retrospectively.
CREATE TABLE erp_private.month_auto_start(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 first_month date NOT NULL CHECK(first_month=date_trunc('month',first_month::timestamp)::date)
);
INSERT INTO erp_private.month_auto_start(first_month) VALUES((date_trunc('month',now() AT TIME ZONE 'Africa/Nairobi')+interval '1 month')::date);
ALTER TABLE erp_private.month_auto_start ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.month_auto_start FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON erp_private.month_auto_start TO erp_api;
CREATE POLICY month_auto_start_read ON erp_private.month_auto_start FOR SELECT TO erp_api USING(true);

-- A month opened by the ERP has no person as its opener.
ALTER TABLE erp_private.month_work_meta ALTER COLUMN opened_by DROP NOT NULL,
 ADD COLUMN confirmed_by uuid REFERENCES erp_private.staff_members, ADD COLUMN confirmed_at timestamptz;
CREATE INDEX month_work_meta_confirmed_by_idx ON erp_private.month_work_meta(confirmed_by) WHERE confirmed_by IS NOT NULL;
ALTER TABLE erp_private.work_period_weeks ALTER COLUMN created_by DROP NOT NULL;
ALTER TABLE erp_private.work_period_tasks DROP CONSTRAINT work_period_tasks_task_kind_check;
ALTER TABLE erp_private.work_period_tasks ADD CONSTRAINT work_period_tasks_task_kind_check CHECK(task_kind IN('Weekly','Extra','Supplementary','Close'));

CREATE TABLE erp_private.month_closes(
 work_period_id uuid PRIMARY KEY REFERENCES erp_private.month_work_meta(work_period_id),
 task_id uuid NOT NULL UNIQUE REFERENCES erp_private.tasks,
 status text NOT NULL DEFAULT 'Open' CHECK(status IN('Open','Submitted','Checked','Returned','Closed','Reopened')),
 checklist jsonb NOT NULL DEFAULT '{"setup":false,"coverage":false,"sources":false,"exceptions":false,"balances":false,"stock_assets":false,"journals":false,"tax":false,"figures":false}',
 prepared_note text, submitted_by uuid REFERENCES erp_private.staff_members, submitted_at timestamptz,
 checked_by uuid REFERENCES erp_private.staff_members, checked_at timestamptz, no_check_reason text,
 closed_by uuid REFERENCES erp_private.staff_members, closed_at timestamptz, return_note text,
 self_approval_reason text, data_print text, reopened_at timestamptz, reopened_reason text,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), revision bigint NOT NULL DEFAULT 1,
 CHECK(status NOT IN('Submitted','Checked') OR submitted_by IS NOT NULL),
 CHECK(status<>'Checked' OR (checked_by IS NOT NULL AND checked_by<>submitted_by)),
 CHECK(status<>'Closed' OR (submitted_by IS NOT NULL AND closed_by IS NOT NULL AND closed_at IS NOT NULL AND data_print IS NOT NULL
  AND (closed_by<>submitted_by OR length(btrim(coalesce(self_approval_reason,'')))>=20)))
);
CREATE INDEX month_closes_submitted_by_idx ON erp_private.month_closes(submitted_by) WHERE submitted_by IS NOT NULL;
CREATE INDEX month_closes_checked_by_idx ON erp_private.month_closes(checked_by) WHERE checked_by IS NOT NULL;
CREATE INDEX month_closes_closed_by_idx ON erp_private.month_closes(closed_by) WHERE closed_by IS NOT NULL;
ALTER TABLE erp_private.month_closes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.month_closes FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON erp_private.month_closes TO erp_api;
CREATE POLICY month_closes_read ON erp_private.month_closes FOR SELECT TO erp_api USING(EXISTS(SELECT 1 FROM erp_private.project_work_periods w WHERE w.work_period_id=month_closes.work_period_id AND erp_private.project_allowed(w.project_id)));
CREATE TRIGGER month_closes_no_delete BEFORE DELETE ON erp_private.month_closes FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE TRIGGER month_closes_revision BEFORE UPDATE ON erp_private.month_closes FOR EACH ROW EXECUTE FUNCTION erp_private.touch_revision();
CREATE TRIGGER month_closes_audit AFTER INSERT OR UPDATE ON erp_private.month_closes FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('work_period_id');

-- The return that ends a month is its VAT, turnover, rental or income tax return. A payroll return filed on the 9th does not end the month while the main return
-- is still open. A client with none of those obligations on its verified profile ends the month with whichever return it does file.
CREATE OR REPLACE FUNCTION erp_private.month_closed(p_period uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM erp_private.project_work_periods w JOIN erp_private.month_work_meta m USING(work_period_id)
  JOIN erp_private.tax_filings f ON f.client_id=m.client_id AND f.starts_on<=w.starts_on AND f.ends_on>=w.ends_on
  WHERE w.work_period_id=p_period AND (f.kind IN('VAT','TOT','MRI','Company','Partnership','Individual')
   OR NOT EXISTS(SELECT 1 FROM erp_private.client_tax_profiles p WHERE p.client_id=m.client_id AND p.status='Verified' AND p.deleted_at IS NULL
    AND p.effective_from<=w.ends_on AND p.effective_to>=w.starts_on AND p.obligations && ARRAY['VAT','TOT','MRI']::text[])))
$$;

CREATE OR REPLACE FUNCTION erp_private.month_task_link_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE m erp_private.month_work_meta; w erp_private.project_work_periods;
BEGIN
 SELECT * INTO m FROM erp_private.month_work_meta WHERE work_period_id=NEW.work_period_id;
 IF m.work_period_id IS NULL OR NEW.task_kind IN('Weekly','Close') THEN RETURN NEW; END IF;
 SELECT * INTO w FROM erp_private.project_work_periods WHERE work_period_id=NEW.work_period_id;
 IF erp_private.month_closed(NEW.work_period_id) THEN
  -- Amendment cases are looked up across the client's projects, as the filing is.
  IF NEW.task_kind<>'Supplementary' OR NEW.amendment_case_id IS NULL OR NOT EXISTS(SELECT 1 FROM erp_private.tax_cases c JOIN erp_private.projects p ON p.project_id=c.project_id WHERE c.case_id=NEW.amendment_case_id AND p.client_id=m.client_id AND c.amends_case_id IS NOT NULL AND c.status<>'Filed' AND c.starts_on<=w.starts_on AND c.ends_on>=w.ends_on) THEN
   RAISE EXCEPTION 'This month is closed: the return is filed. Further work needs an amendment started by a Manager, and the task is recorded as supplementary to it.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
 END IF;
 IF NEW.task_kind='Supplementary' THEN RAISE EXCEPTION 'A supplementary task needs a filed month and an open amendment.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

-- The four week tasks exist from the start of the month. Their order still holds: a week is submitted only after the week before it is cleared.
-- The order is inside one month. Months themselves run side by side.
DO $patch$ DECLARE d text; o text; n text; BEGIN
 d:=pg_get_functiondef('erp_private.week_guard()'::regprocedure);
 o:=$q$  IF NEW.week_no>1 AND NOT EXISTS(SELECT 1 FROM erp_private.work_period_weeks p WHERE p.work_period_id=NEW.work_period_id AND p.week_no=NEW.week_no-1 AND p.status='Cleared') THEN
   RAISE EXCEPTION 'Week % can be created only after week % is cleared by a reviewer.',NEW.week_no,NEW.week_no-1 USING ERRCODE='23514'; END IF;
$q$;
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'week_guard changed: order rule not found'; END IF;
 d:=replace(d,o,'');
 o:=$q$ IF NEW.status='Cleared' THEN$q$;
 n:=$q$ IF NEW.status='Submitted' AND OLD.status<>'Submitted' AND NEW.week_no>1 AND NOT EXISTS(SELECT 1 FROM erp_private.work_period_weeks p WHERE p.work_period_id=NEW.work_period_id AND p.week_no=NEW.week_no-1 AND p.status='Cleared') THEN
  RAISE EXCEPTION 'Week % opens after week % is cleared by a reviewer.',NEW.week_no,NEW.week_no-1 USING ERRCODE='23514'; END IF;
$q$||o;
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'week_guard changed: clearance rule not found'; END IF;
 EXECUTE replace(d,o,n);
END $patch$;

-- A task belongs to the month it covers. Work for December is due in January, so its due date alone must not tie it to January.
CREATE OR REPLACE FUNCTION erp_private.month_closed_task_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE covers date:=coalesce(NEW.period_start,(NEW.due_at AT TIME ZONE 'Africa/Nairobi')::date);
BEGIN
 IF coalesce(current_setting('erp.month_task',true),'')='1' OR covers IS NULL THEN RETURN NEW; END IF;
 -- Annual and other longer work is not work of one filed month.
 IF NEW.period_end IS NOT NULL AND NEW.period_end-NEW.period_start>31 THEN RETURN NEW; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.project_work_periods w JOIN erp_private.month_work_meta m USING(work_period_id)
   WHERE w.project_id=NEW.project_id AND covers BETWEEN w.starts_on AND w.ends_on AND erp_private.month_closed(w.work_period_id)) THEN
  RAISE EXCEPTION 'This month is closed: the return is filed. Further work needs an amendment started by a Manager.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION erp_private.month_make_task(p_period uuid,p_name text,p_due date,p_preparer uuid,p_kind text,p_week smallint,p_amend uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE w erp_private.project_work_periods; pr erp_private.projects; s erp_private.staff_members; tid uuid;
BEGIN
 SELECT * INTO w FROM erp_private.project_work_periods WHERE work_period_id=p_period;
 SELECT * INTO pr FROM erp_private.projects WHERE project_id=w.project_id;
 SELECT * INTO s FROM erp_private.staff_members WHERE staff_id=p_preparer AND deleted_at IS NULL AND access_status='Active';
 IF s.staff_id IS NULL OR s.category_code<>'ASSISTANT' THEN RAISE EXCEPTION 'Tasks are assigned to an Assistant. Choose an active Assistant.' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) VALUES(w.project_id,s.staff_id,pr.handling_firm_id,s.category_code) ON CONFLICT(project_id,staff_id) DO UPDATE SET deleted_at=NULL;
 PERFORM set_config('erp.month_task','1',true);
 INSERT INTO erp_private.tasks(project_id,assigned_to,task_name,description,due_at,period_start,period_end) VALUES(w.project_id,s.staff_id,btrim(p_name),
  CASE p_kind WHEN 'Weekly' THEN 'Weekly checklist: sales, purchases, bank, mapping, review and reporting.'
   WHEN 'Close' THEN 'Month-end close: the ten-step checklist for the whole calendar month, including the days after the 28th. A Supervisor checks it, then a Partner or Manager who did not prepare it approves it.' END,
  (p_due||'T17:00:00+03:00')::timestamptz,w.starts_on,w.ends_on) RETURNING task_id INTO tid;
 INSERT INTO erp_private.work_period_tasks(task_id,work_period_id,task_kind,amendment_case_id) VALUES(tid,p_period,p_kind,p_amend);
 PERFORM set_config('erp.month_task','',true);
 RETURN tid;
END $$;

-- Adds whichever of the four week tasks and the close task the month does not have yet. Calling it again adds nothing.
CREATE FUNCTION erp_private.month_fill(p_period uuid,p_by uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE m erp_private.month_work_meta; tid uuid; ws date; we date; due date; made integer:=0;
BEGIN
 PERFORM 1 FROM erp_private.project_work_periods WHERE work_period_id=p_period FOR UPDATE;
 SELECT * INTO m FROM erp_private.month_work_meta WHERE work_period_id=p_period;
 IF m.work_period_id IS NULL THEN RAISE EXCEPTION 'Choose a monthly work period.' USING ERRCODE='23514'; END IF;
 due:=erp_private.monthly_due(m.month_start);
 FOR n IN 1..4 LOOP
  CONTINUE WHEN EXISTS(SELECT 1 FROM erp_private.work_period_weeks WHERE work_period_id=p_period AND week_no=n);
  ws:=m.month_start+(n-1)*7;we:=ws+6;
  tid:=erp_private.month_make_task(p_period,'Week '||n||' compliance ('||to_char(ws,'DD Mon')||' to '||to_char(we,'DD Mon YYYY')||')',due,m.preparer_id,'Weekly',n::smallint,NULL);
  INSERT INTO erp_private.work_period_weeks(task_id,work_period_id,week_no,window_start,window_end,created_by) VALUES(tid,p_period,n,ws,we,p_by);
  made:=made+1;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM erp_private.month_closes WHERE work_period_id=p_period) THEN
  tid:=erp_private.month_make_task(p_period,'Month-end close '||to_char(m.month_start,'FMMonth YYYY'),due,m.preparer_id,'Close',NULL,NULL);
  INSERT INTO erp_private.month_closes(work_period_id,task_id) VALUES(p_period,tid);
  made:=made+1;
 END IF;
 RETURN made;
END $$;

CREATE FUNCTION erp_private.month_build(p_project uuid,p_client uuid,p_month date,p_preparer uuid,p_by uuid,p_reason text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE wp uuid; ms date:=date_trunc('month',p_month::timestamp)::date;
BEGIN
 INSERT INTO erp_private.project_work_periods(project_id,period_kind,starts_on,ends_on) VALUES(p_project,'Monthly',ms,(ms+interval '1 month -1 day')::date) ON CONFLICT(project_id,period_kind,starts_on) DO NOTHING;
 SELECT work_period_id INTO wp FROM erp_private.project_work_periods WHERE project_id=p_project AND period_kind='Monthly' AND starts_on=ms;
 INSERT INTO erp_private.month_work_meta(work_period_id,client_id,month_start,preparer_id,opened_by,duplicate_reason,duplicate_approved_by)
  VALUES(wp,p_client,ms,p_preparer,p_by,p_reason,CASE WHEN p_reason IS NULL THEN NULL ELSE p_by END);
 PERFORM erp_private.month_fill(wp,p_by);
 RETURN wp;
END $$;

CREATE OR REPLACE FUNCTION erp_private.month_open(p_project uuid,p_month date,p_preparer uuid,p_duplicate_reason text DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.month_lead(); pr erp_private.projects; ms date:=date_trunc('month',p_month)::date; dup text:=NULLIF(btrim(coalesce(p_duplicate_reason,'')),''); existing uuid;
BEGIN
 IF NOT erp_private.project_allowed(p_project) THEN RAISE EXCEPTION 'You cannot open months on this engagement.' USING ERRCODE='42501'; END IF;
 SELECT * INTO pr FROM erp_private.projects WHERE project_id=p_project FOR UPDATE;
 IF pr.status<>'Active' THEN RAISE EXCEPTION 'The engagement must be active.' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(pr.client_id::text||':month:'||ms::text,0));
 SELECT m.work_period_id INTO existing FROM erp_private.month_work_meta m JOIN erp_private.project_work_periods w USING(work_period_id) WHERE w.project_id=p_project AND m.month_start=ms;
 IF existing IS NOT NULL THEN RETURN existing; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.month_work_meta WHERE client_id=pr.client_id AND month_start=ms AND duplicate_reason IS NULL) THEN
  IF dup IS NULL OR length(dup)<10 THEN RAISE EXCEPTION 'This client already has a monthly record for that month. A second one needs a documented reason (at least 10 characters).' USING ERRCODE='23514'; END IF;
  IF a.category_code NOT IN('PARTNER','MANAGER') THEN RAISE EXCEPTION 'A Manager or Partner approves a second monthly record.' USING ERRCODE='42501'; END IF;
 ELSE dup:=NULL; END IF;
 RETURN erp_private.month_build(p_project,pr.client_id,ms,p_preparer,a.staff_id,dup);
END $$;

-- Kept for months opened before this release with only some of their weeks: adds what is missing and returns the first week that still needs work.
CREATE OR REPLACE FUNCTION erp_private.month_new_week(p_period uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.month_lead(); w erp_private.project_work_periods; tid uuid;
BEGIN
 SELECT * INTO w FROM erp_private.project_work_periods WHERE work_period_id=p_period;
 IF NOT EXISTS(SELECT 1 FROM erp_private.month_work_meta WHERE work_period_id=p_period) OR NOT erp_private.project_allowed(w.project_id) THEN RAISE EXCEPTION 'Choose a monthly work period you can manage.' USING ERRCODE='42501'; END IF;
 IF erp_private.month_closed(p_period) THEN RAISE EXCEPTION 'This month is closed: the return is filed.' USING ERRCODE='23514'; END IF;
 PERFORM erp_private.month_fill(p_period,a.staff_id);
 SELECT task_id INTO tid FROM erp_private.work_period_weeks WHERE work_period_id=p_period ORDER BY (status='Cleared'),week_no LIMIT 1;
 RETURN tid;
END $$;

-- Who prepares the month: last month's preparer, then the schedule's, then the engagement set-up's, then an Assistant already on the engagement.
CREATE FUNCTION erp_private.month_preparer(p_project uuid,p_client uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH wanted AS (
  (SELECT m.preparer_id AS staff_id,1 AS rank,m.month_start::timestamptz AS at FROM erp_private.month_work_meta m WHERE m.client_id=p_client)
  UNION ALL SELECT s.assigned_to,2,s.updated_at FROM erp_private.project_schedules s WHERE s.project_id=p_project AND s.deleted_at IS NULL
  UNION ALL SELECT e.responsible_staff,3,e.period_start::timestamptz FROM erp_private.engagement_setups e WHERE e.project_id=p_project
  UNION ALL SELECT x.staff_id,4,NULL FROM erp_private.project_assignments x WHERE x.project_id=p_project AND x.deleted_at IS NULL)
 SELECT w.staff_id FROM wanted w JOIN erp_private.staff_members s ON s.staff_id=w.staff_id JOIN erp_private.projects p ON p.project_id=p_project
 WHERE s.deleted_at IS NULL AND s.category_code='ASSISTANT' AND s.access_status='Active'
  AND (s.contract_end_date IS NULL OR s.contract_end_date>=(now() AT TIME ZONE 'Africa/Nairobi')::date)
  AND EXISTS(SELECT 1 FROM erp_private.staff_firm_access f WHERE f.staff_id=s.staff_id AND f.firm_id=p.handling_firm_id AND f.deleted_at IS NULL)
 ORDER BY w.rank,w.at DESC NULLS LAST,w.staff_id LIMIT 1
$$;

-- One row per client with active work: the engagement that carries the month, and why the month cannot open where it cannot.
CREATE FUNCTION erp_private.month_auto_plan(p_month date) RETURNS TABLE(client_id uuid,project_id uuid,preparer_id uuid,reason text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH live AS (
  SELECT p.client_id,p.project_id,p.service_code,p.created_at,
   (NOT EXISTS(SELECT 1 FROM erp_private.project_schedules s WHERE s.project_id=p.project_id AND s.deleted_at IS NULL)
     AND NOT EXISTS(SELECT 1 FROM erp_private.engagement_setups e WHERE e.project_id=p.project_id))
    OR EXISTS(SELECT 1 FROM erp_private.project_schedules s WHERE s.project_id=p.project_id AND s.deleted_at IS NULL AND s.starts_on<=(p_month+interval '1 month -1 day')::date AND s.ends_on>=p_month)
    OR EXISTS(SELECT 1 FROM erp_private.engagement_setups e WHERE e.project_id=p.project_id AND e.period_start<=(p_month+interval '1 month -1 day')::date AND e.period_end>=p_month) AS covers,
   EXISTS(SELECT 1 FROM erp_private.month_work_meta m JOIN erp_private.project_work_periods w USING(work_period_id) WHERE w.project_id=p.project_id) AS carried
  FROM erp_private.projects p JOIN erp_private.clients c ON c.client_id=p.client_id
  WHERE p.status='Active' AND p.deleted_at IS NULL AND p.client_hold IS NULL AND c.deleted_at IS NULL
   AND (p.tax_master OR p.service_code IN('TAX-COMP','ACC-BOOK')) AND erp_private.client_is_active(p.client_id)
   AND erp_private.onboarding_hold_on(p.client_id) IS NULL
 ), chosen AS (
  SELECT DISTINCT ON(l.client_id) l.* FROM live l ORDER BY l.client_id,l.covers DESC,l.carried DESC,(l.service_code='TAX-COMP') DESC,l.created_at,l.project_id
 ), named AS (SELECT c.*,erp_private.month_preparer(c.project_id,c.client_id) AS who FROM chosen c)
 SELECT n.client_id,n.project_id,n.who,
  CASE WHEN NOT n.covers THEN 'The engagement ends before this month. Extend it or set up the next period.'
   WHEN n.who IS NULL THEN 'No active Assistant is on this engagement. Add one, or open the month by hand.' END
 FROM named n WHERE NOT EXISTS(SELECT 1 FROM erp_private.month_work_meta m WHERE m.client_id=n.client_id AND m.month_start=p_month)
$$;

CREATE FUNCTION erp_private.month_last_working_day(p_month date) RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT max(d::date) FROM generate_series(p_month::timestamp,p_month+interval '1 month -1 day',interval '1 day') d
 WHERE extract(isodow FROM d)<6 AND NOT EXISTS(SELECT 1 FROM erp_private.public_holidays h WHERE h.holiday_date=d::date AND NOT h.is_working_day)
$$;

CREATE FUNCTION erp_private.month_first_working_day(p_month date) RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT min(d::date) FROM generate_series(p_month::timestamp,p_month+interval '1 month -1 day',interval '1 day') d
 WHERE extract(isodow FROM d)<6 AND NOT EXISTS(SELECT 1 FROM erp_private.public_holidays h WHERE h.holiday_date=d::date AND NOT h.is_working_day)
$$;

-- A leader confirms a month the ERP opened: its dates and its Assistant. Naming another Assistant moves the work that is still with the preparer.
CREATE FUNCTION erp_private.month_confirm(p_period uuid,p_preparer uuid DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.month_lead(); m erp_private.month_work_meta; w erp_private.project_work_periods; pr erp_private.projects;
BEGIN
 SELECT * INTO m FROM erp_private.month_work_meta WHERE work_period_id=p_period FOR UPDATE;
 SELECT * INTO w FROM erp_private.project_work_periods WHERE work_period_id=p_period;
 IF m.work_period_id IS NULL OR NOT erp_private.project_allowed(w.project_id) THEN RAISE EXCEPTION 'Choose a monthly work period you can manage.' USING ERRCODE='42501'; END IF;
 IF erp_private.month_closed(p_period) THEN RAISE EXCEPTION 'This month is closed: the return is filed.' USING ERRCODE='23514'; END IF;
 IF p_preparer IS NOT NULL AND p_preparer<>m.preparer_id THEN
  SELECT * INTO pr FROM erp_private.projects WHERE project_id=w.project_id;
  IF NOT EXISTS(SELECT 1 FROM erp_private.staff_members s WHERE s.staff_id=p_preparer AND s.deleted_at IS NULL AND s.access_status='Active' AND s.category_code='ASSISTANT') THEN RAISE EXCEPTION 'Choose an active Assistant.' USING ERRCODE='23514'; END IF;
  INSERT INTO erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) VALUES(w.project_id,p_preparer,pr.handling_firm_id,'ASSISTANT') ON CONFLICT(project_id,staff_id) DO UPDATE SET deleted_at=NULL;
  UPDATE erp_private.tasks t SET assigned_to=p_preparer WHERE t.assigned_to=m.preparer_id AND t.status IN('Pending','In Progress') AND (
   EXISTS(SELECT 1 FROM erp_private.work_period_weeks x WHERE x.task_id=t.task_id AND x.work_period_id=p_period AND x.status IN('Open','Returned'))
   OR EXISTS(SELECT 1 FROM erp_private.month_closes c WHERE c.task_id=t.task_id AND c.work_period_id=p_period AND c.status IN('Open','Returned','Reopened')));
 END IF;
 UPDATE erp_private.month_work_meta SET preparer_id=coalesce(p_preparer,preparer_id),confirmed_by=a.staff_id,confirmed_at=now() WHERE work_period_id=p_period;
END $$;

-- 3. The month-end close ----------------------------------------------------------------------------------------------------------------
-- What the records still show as open for the month. Read from the records, never typed.
CREATE FUNCTION erp_private.month_outstanding(p_period uuid) RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH m AS (SELECT w.work_period_id,w.project_id,w.starts_on,w.ends_on FROM erp_private.project_work_periods w WHERE w.work_period_id=p_period),
 facts AS (SELECT
  (SELECT 4-count(*) FROM erp_private.work_period_weeks x JOIN m USING(work_period_id) WHERE x.status='Cleared') AS weeks,
  (SELECT count(*) FROM erp_private.work_period_tasks k JOIN m USING(work_period_id) JOIN erp_private.tasks t ON t.task_id=k.task_id
    WHERE k.task_kind='Extra' AND t.template_key IS NULL AND t.deleted_at IS NULL AND t.status NOT IN('Completed','Cancelled')) AS extras,
  (SELECT count(*) FROM erp_private.workbook_rows r JOIN erp_private.workbook_batches b USING(batch_id),m WHERE r.project_id=m.project_id AND b.archived_at IS NULL AND NOT r.is_split_parent
    AND r.dataset IN('Purchases','Expenditure','Non-eTIMS') AND (r.route IS NULL OR r.category_code IS NULL OR r.account_code IS NULL)
    AND coalesce(nullif(r.normalized->>'date',''),b.period_start::text) BETWEEN m.starts_on::text AND m.ends_on::text) AS unmapped,
  (SELECT count(*) FROM erp_private.ledger_journals j JOIN erp_private.ledger_periods l USING(period_id),m WHERE l.project_id=m.project_id AND j.kind<>'Opening' AND j.status<>'Posted'
    AND j.journal_date BETWEEN m.starts_on AND m.ends_on) AS journals,
  (SELECT count(*) FROM erp_private.workbook_rows r JOIN erp_private.workbook_batches b USING(batch_id) CROSS JOIN m LEFT JOIN erp_private.tax_row_reviews v ON v.row_id=r.row_id
    WHERE r.project_id=m.project_id AND b.archived_at IS NULL AND NOT r.is_split_parent AND r.dataset='Purchases' AND r.normalized->>'vat_category'='Unconfirmed'
    AND NOT (v.source_revision IS NOT DISTINCT FROM r.revision AND coalesce(v.decision,'') IN('Eligible','Excluded') AND coalesce(v.vat_rate_key,'')<>'')
    AND coalesce(nullif(r.normalized->>'date',''),b.period_start::text) BETWEEN m.starts_on::text AND m.ends_on::text) AS vat,
  (SELECT count(DISTINCT r.raw_values->'_pending_purchase'->>'key') FROM erp_private.workbook_rejections r JOIN erp_private.workbook_batches b USING(batch_id) JOIN erp_private.documents d USING(document_id),m
    WHERE b.project_id=m.project_id AND b.archived_at IS NULL AND d.archived_at IS NULL AND r.raw_values ? '_pending_purchase' AND b.period_start<=m.ends_on AND b.period_end>=m.starts_on
    AND NOT EXISTS(SELECT 1 FROM erp_private.workbook_rows x JOIN erp_private.workbook_batches xb USING(batch_id) WHERE xb.archived_at IS NULL AND x.project_id=m.project_id AND x.dataset='Purchases' AND x.parent_row_id IS NULL
     AND x.row_key=r.raw_values->'_pending_purchase'->>'key' AND coalesce(x.normalized->>'original_invoice','')<>'' AND coalesce(x.normalized->>'original_invoice_date','')<>'' AND x.normalized @> (r.raw_values->'_pending_purchase'->'match'))) AS credits)
 SELECT array_remove(ARRAY[
  CASE WHEN weeks>0 THEN weeks||' of 4 weekly tasks not cleared' END,
  CASE WHEN extras>0 THEN extras||' added task(s) not finished' END,
  CASE WHEN unmapped>0 THEN unmapped||' purchase or expenditure line(s) not mapped' END,
  CASE WHEN vat>0 THEN vat||' purchase line(s) with unconfirmed VAT' END,
  CASE WHEN credits>0 THEN credits||' credit note(s) waiting for the original invoice' END,
  CASE WHEN journals>0 THEN journals||' journal(s) not posted' END],NULL) FROM facts
$$;
-- A short print of the month's records. If it differs from the print taken at the close, data came in afterwards and the close no longer holds.
CREATE FUNCTION erp_private.month_print(p_period uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH m AS (SELECT w.project_id,w.starts_on,w.ends_on FROM erp_private.project_work_periods w WHERE w.work_period_id=p_period)
 SELECT md5(concat_ws('|',
  (SELECT count(*)||':'||coalesce(sum(CASE WHEN r.normalized->>'amount' ~ '^-?[0-9]+([.][0-9]+)?$' THEN (r.normalized->>'amount')::numeric END),0) FROM erp_private.workbook_rows r JOIN erp_private.workbook_batches b USING(batch_id),m
    WHERE r.project_id=m.project_id AND b.archived_at IS NULL AND NOT r.is_split_parent AND coalesce(nullif(r.normalized->>'date',''),b.period_start::text) BETWEEN m.starts_on::text AND m.ends_on::text),
  (SELECT string_agg(i.import_id::text,',' ORDER BY i.import_id) FROM erp_private.period_imports i,m WHERE i.project_id=m.project_id AND i.status='Confirmed' AND i.starts_on<=m.ends_on AND i.ends_on>=m.starts_on),
  (SELECT count(*)||':'||coalesce(sum(l.debit),0) FROM erp_private.ledger_journals j JOIN erp_private.ledger_periods p USING(period_id) JOIN erp_private.ledger_lines l USING(journal_id),m
    WHERE p.project_id=m.project_id AND j.kind NOT IN('Opening','Year close') AND j.status='Posted' AND j.journal_date BETWEEN m.starts_on AND m.ends_on)))
$$;
CREATE FUNCTION erp_private.month_close_state(p_period uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN c.status='Closed' AND c.data_print<>erp_private.month_print(p_period) THEN 'Changed after close' ELSE c.status END FROM erp_private.month_closes c WHERE c.work_period_id=p_period
$$;

CREATE FUNCTION erp_private.month_close_submit(p_task uuid,p_checklist jsonb,p_note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); c erp_private.month_closes; t erp_private.tasks; w erp_private.project_work_periods; k text; ck jsonb; gaps text[];
BEGIN
 SELECT * INTO c FROM erp_private.month_closes WHERE task_id=p_task FOR UPDATE;
 SELECT * INTO t FROM erp_private.tasks WHERE task_id=p_task;
 SELECT * INTO w FROM erp_private.project_work_periods WHERE work_period_id=c.work_period_id;
 IF c.task_id IS NULL OR a.staff_id IS NULL OR NOT erp_private.project_allowed(w.project_id) OR (t.assigned_to<>a.staff_id AND NOT erp_private.sole_active_partner()) THEN
  RAISE EXCEPTION 'The Assistant assigned to the month-end close submits it. In a sole practice the Partner may submit it too.' USING ERRCODE='42501'; END IF;
 IF c.status IN('Submitted','Checked') OR (c.status='Closed' AND erp_private.month_close_state(c.work_period_id)='Closed') THEN RAISE EXCEPTION 'This month-end close is already submitted or closed.' USING ERRCODE='23514'; END IF;
 IF (now() AT TIME ZONE 'Africa/Nairobi')::date<=w.ends_on THEN RAISE EXCEPTION 'The month has not ended yet. Submit the close from the first day of the next month.' USING ERRCODE='23514'; END IF;
 ck:=c.checklist;
 FOR k IN SELECT jsonb_object_keys(c.checklist) LOOP ck:=jsonb_set(ck,ARRAY[k],to_jsonb(coalesce(p_checklist->>k='true',false))); END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_each(ck) WHERE value<>'true'::jsonb) THEN RAISE EXCEPTION 'Tick every item, or say in the note why it does not apply and then tick it.' USING ERRCODE='23514'; END IF;
 gaps:=erp_private.month_outstanding(c.work_period_id);
 IF cardinality(gaps)>0 THEN RAISE EXCEPTION 'Finish these first: %.',array_to_string(gaps,'; ') USING ERRCODE='23514'; END IF;
 UPDATE erp_private.month_closes SET status='Submitted',checklist=ck,prepared_note=NULLIF(btrim(coalesce(p_note,'')),''),submitted_by=a.staff_id,submitted_at=now(),return_note=NULL,checked_by=NULL,checked_at=NULL,no_check_reason=NULL,closed_by=NULL,closed_at=NULL,data_print=NULL,self_approval_reason=NULL WHERE task_id=p_task;
 UPDATE erp_private.tasks SET status='In Review' WHERE task_id=p_task AND status<>'Cancelled';
END $$;

-- Two steps: a Supervisor who did not prepare the close checks it, then a Partner or Manager who did not prepare it approves it.
-- Where the engagement has no Supervisor the check is not asked for; where there is one, going ahead without the check needs a recorded reason.
CREATE FUNCTION erp_private.month_has_supervisor(p_project uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM erp_private.project_assignments x JOIN erp_private.staff_members s USING(staff_id) WHERE x.project_id=p_project AND x.deleted_at IS NULL AND s.deleted_at IS NULL AND s.access_status='Active' AND s.category_code='SUPERVISOR')
$$;
CREATE FUNCTION erp_private.month_close_decide(p_task uuid,p_approve boolean,p_note text DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); c erp_private.month_closes; w erp_private.project_work_periods; own boolean; unchecked boolean; gaps text[]; note text:=NULLIF(btrim(coalesce(p_note,'')),'');
BEGIN
 SELECT * INTO c FROM erp_private.month_closes WHERE task_id=p_task FOR UPDATE;
 SELECT * INTO w FROM erp_private.project_work_periods WHERE work_period_id=c.work_period_id;
 IF c.task_id IS NULL OR a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER','SUPERVISOR') OR NOT erp_private.project_allowed(w.project_id) THEN RAISE EXCEPTION 'A Supervisor checks the month-end close, and a Partner or Manager approves it.' USING ERRCODE='42501'; END IF;
 IF c.status NOT IN('Submitted','Checked') THEN RAISE EXCEPTION 'The month-end close has not been submitted.' USING ERRCODE='23514'; END IF;
 own:=c.submitted_by=a.staff_id;
 IF NOT p_approve THEN
  IF note IS NULL OR length(note)<10 THEN RAISE EXCEPTION 'Say what must be corrected (at least 10 characters).' USING ERRCODE='23514'; END IF;
  UPDATE erp_private.month_closes SET status='Returned',return_note=note,checked_by=NULL,checked_at=NULL WHERE task_id=p_task;
  UPDATE erp_private.tasks SET status='In Progress' WHERE task_id=p_task;
  RETURN;
 END IF;
 gaps:=erp_private.month_outstanding(c.work_period_id);
 IF cardinality(gaps)>0 THEN RAISE EXCEPTION 'New work has come in since this was submitted: %. Return it to the preparer.',array_to_string(gaps,'; ') USING ERRCODE='23514'; END IF;
 IF a.category_code='SUPERVISOR' THEN
  IF own THEN RAISE EXCEPTION 'A Supervisor who did not prepare the close checks it.' USING ERRCODE='42501'; END IF;
  IF c.status='Checked' THEN RAISE EXCEPTION 'This close is already checked. A Partner or Manager approves it.' USING ERRCODE='23514'; END IF;
  UPDATE erp_private.month_closes SET status='Checked',checked_by=a.staff_id,checked_at=now() WHERE task_id=p_task;
  RETURN;
 END IF;
 IF own AND NOT (a.category_code='PARTNER' AND erp_private.sole_active_partner()) THEN RAISE EXCEPTION 'A Partner or Manager who did not prepare the close approves it.' USING ERRCODE='42501'; END IF;
 IF own AND (note IS NULL OR length(note)<20) THEN RAISE EXCEPTION 'Give the reason for approving your own work (at least 20 characters).' USING ERRCODE='23514'; END IF;
 unchecked:=NOT own AND c.status='Submitted' AND erp_private.month_has_supervisor(w.project_id);
 IF unchecked AND (note IS NULL OR length(note)<20) THEN RAISE EXCEPTION 'A Supervisor checks this close first. To approve without that check, give the reason (at least 20 characters).' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.month_closes SET status='Closed',closed_by=a.staff_id,closed_at=now(),data_print=erp_private.month_print(c.work_period_id),self_approval_reason=CASE WHEN own THEN note END,no_check_reason=CASE WHEN unchecked THEN note END WHERE task_id=p_task;
 UPDATE erp_private.tasks SET status='Completed' WHERE task_id=p_task;
END $$;

-- Anyone preparing work on the engagement may add a task for themselves until the return is filed. Leaders may add one for any Assistant.
CREATE OR REPLACE FUNCTION erp_private.month_add_task(p_period uuid,p_name text,p_due date,p_assignee uuid,p_amendment uuid DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); w erp_private.project_work_periods; c erp_private.month_closes; kind text; tid uuid;
BEGIN
 SELECT * INTO w FROM erp_private.project_work_periods WHERE work_period_id=p_period;
 IF a.staff_id IS NULL OR w.work_period_id IS NULL OR NOT EXISTS(SELECT 1 FROM erp_private.month_work_meta WHERE work_period_id=p_period) OR NOT erp_private.project_allowed(w.project_id) THEN RAISE EXCEPTION 'Choose a monthly work period you can work on.' USING ERRCODE='42501'; END IF;
 IF a.category_code NOT IN('PARTNER','MANAGER','SUPERVISOR') AND (a.category_code<>'ASSISTANT' OR p_assignee<>a.staff_id) THEN RAISE EXCEPTION 'You can add a task for yourself. A Supervisor, Manager or Partner adds one for someone else.' USING ERRCODE='42501'; END IF;
 IF length(btrim(coalesce(p_name,'')))<3 THEN RAISE EXCEPTION 'Name the task.' USING ERRCODE='23514'; END IF;
 kind:=CASE WHEN erp_private.month_closed(p_period) THEN 'Supplementary' ELSE 'Extra' END;
 tid:=erp_private.month_make_task(p_period,p_name,p_due,p_assignee,kind,NULL,p_amendment);
 -- Late work means the close has to be looked at again.
 SELECT * INTO c FROM erp_private.month_closes WHERE work_period_id=p_period FOR UPDATE;
 IF kind='Extra' AND c.status IN('Closed','Submitted','Checked') THEN
  UPDATE erp_private.month_closes SET status='Reopened',reopened_at=now(),reopened_reason='Task added: '||btrim(p_name) WHERE work_period_id=p_period;
  UPDATE erp_private.tasks SET status='In Progress' WHERE task_id=c.task_id;
 END IF;
 RETURN tid;
END $$;

-- Months inside a client report that still need their month-end close. Only whole months that have ended, from the first automatic month on.
CREATE FUNCTION erp_private.month_close_gaps(p_project uuid,p_from date,p_to date) RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(array_agg(to_char(g.ms,'FMMonth YYYY')||': '||g.state ORDER BY g.ms),'{}') FROM (
  SELECT d::date AS ms,coalesce((SELECT CASE erp_private.month_close_state(m.work_period_id) WHEN 'Closed' THEN 'Closed' WHEN 'Submitted' THEN 'waiting for the check' WHEN 'Checked' THEN 'waiting for approval' WHEN 'Changed after close' THEN 'data changed after the close' WHEN 'Returned' THEN 'returned to the preparer' WHEN 'Reopened' THEN 'reopened for late work' ELSE 'not closed' END
    FROM erp_private.month_work_meta m WHERE m.client_id=p.client_id AND m.month_start=d::date AND m.duplicate_reason IS NULL),'not opened') AS state
  FROM erp_private.projects p,erp_private.month_auto_start s,generate_series(date_trunc('month',greatest(p_from,s.first_month)::timestamp),p_to::timestamp,interval '1 month') d
  -- Only clients whose months open by themselves, or that already have a month, are asked for a close: an audit-only client has none.
  WHERE p.project_id=p_project AND erp_private.project_allowed(p_project)
   AND (EXISTS(SELECT 1 FROM erp_private.month_work_meta k WHERE k.client_id=p.client_id) OR EXISTS(SELECT 1 FROM erp_private.projects x WHERE x.client_id=p.client_id AND x.status='Active' AND x.deleted_at IS NULL AND (x.tax_master OR x.service_code IN('TAX-COMP','ACC-BOOK'))))
   AND (d+interval '1 month -1 day')::date<=p_to) g WHERE g.state<>'Closed'
$$;

CREATE FUNCTION erp_private.month_auto_run(p_today date DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE today date:=coalesce(p_today,(now() AT TIME ZONE 'Africa/Nairobi')::date); ms date:=date_trunc('month',today::timestamp)::date; r record; opened integer:=0; failed integer:=0; told integer:=0; k integer; gaps text[];
BEGIN
 IF ms>=(SELECT first_month FROM erp_private.month_auto_start) THEN
  FOR r IN SELECT * FROM erp_private.month_auto_plan(ms) WHERE reason IS NULL ORDER BY client_id LOOP
   -- One client that cannot be opened must not stop the others.
   BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(r.client_id::text||':month:'||ms::text,0));
    IF NOT EXISTS(SELECT 1 FROM erp_private.month_work_meta WHERE client_id=r.client_id AND month_start=ms) THEN
     PERFORM erp_private.month_build(r.project_id,r.client_id,ms,r.preparer_id,NULL,NULL);opened:=opened+1; END IF;
   EXCEPTION WHEN OTHERS THEN failed:=failed+1; RAISE WARNING 'Month % not opened for one client: %',ms,SQLERRM;
   END;
  END LOOP;
 END IF;
 -- On the first working day the leaders of each client are asked to confirm the months that opened by themselves.
 IF today>=erp_private.month_first_working_day(ms) AND today<erp_private.month_last_working_day(ms) THEN
  INSERT INTO erp_private.notifications(recipient_id,message,event_key)
   SELECT s.staff_id,count(DISTINCT m.work_period_id)||' month(s) opened automatically for '||to_char(ms,'FMMonth YYYY')||'. Confirm the dates and the Assistant of each on Monthly work.','month-opened:'||ms||':'||s.staff_id
   FROM erp_private.month_work_meta m JOIN erp_private.project_work_periods w USING(work_period_id) JOIN erp_private.projects p ON p.project_id=w.project_id AND p.deleted_at IS NULL
   JOIN LATERAL (SELECT x.staff_id FROM erp_private.project_assignments x WHERE x.project_id=p.project_id AND x.deleted_at IS NULL UNION SELECT p.owner_staff_id) ld ON true
   JOIN erp_private.staff_members s ON s.staff_id=ld.staff_id AND s.deleted_at IS NULL AND s.access_status='Active' AND s.category_code IN('SUPERVISOR','MANAGER','PARTNER')
   WHERE m.month_start=ms AND m.opened_by IS NULL AND m.confirmed_at IS NULL GROUP BY s.staff_id ON CONFLICT(event_key) DO NOTHING;
  GET DIAGNOSTICS k=ROW_COUNT;told:=told+k;
 END IF;
 IF today=erp_private.month_last_working_day(ms) THEN
  FOR r IN SELECT m.work_period_id,c.task_id,cl.company_name,m.preparer_id,
    coalesce((SELECT s.reviewer_id FROM erp_private.project_schedules s WHERE s.project_id=w.project_id AND s.deleted_at IS NULL),
     (SELECT e.reviewer_staff FROM erp_private.engagement_setups e WHERE e.project_id=w.project_id ORDER BY e.period_start DESC LIMIT 1)) AS reviewer_id
   FROM erp_private.month_work_meta m JOIN erp_private.project_work_periods w USING(work_period_id) JOIN erp_private.projects p ON p.project_id=w.project_id
   JOIN erp_private.clients cl ON cl.client_id=m.client_id JOIN erp_private.month_closes c USING(work_period_id)
   WHERE m.month_start=ms AND p.client_hold IS NULL AND p.deleted_at IS NULL AND c.status<>'Closed' LOOP
   gaps:=erp_private.month_outstanding(r.work_period_id);
   INSERT INTO erp_private.notifications(recipient_id,task_id,message,event_key)
    SELECT DISTINCT x,r.task_id,'Month-end readiness for '||r.company_name||': '||CASE WHEN cardinality(gaps)=0 THEN 'nothing outstanding in the records' ELSE array_to_string(gaps,'; ') END||'. The close is due on '||to_char(erp_private.monthly_due(ms),'FMDD FMMonth')||'.','month-ready:'||r.work_period_id||':'||x
    FROM unnest(ARRAY[r.preparer_id,r.reviewer_id]) x WHERE x IS NOT NULL ON CONFLICT(event_key) DO NOTHING;
   GET DIAGNOSTICS k=ROW_COUNT;told:=told+k;
  END LOOP;
 END IF;
 RETURN jsonb_build_object('month',ms,'opened',opened,'failed',failed,'notified',told);
END $$;

-- Clients whose current month could not open by itself, for leaders.
CREATE FUNCTION erp_private.month_auto_gaps() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('client_name',c.company_name,'project_id',g.project_id,'month_start',x.ms,'reason',coalesce(g.reason,'It opens overnight, or open it by hand now.')) ORDER BY c.company_name),'[]'::jsonb)
 FROM (SELECT date_trunc('month',now() AT TIME ZONE 'Africa/Nairobi')::date AS ms) x JOIN erp_private.month_auto_start s ON x.ms>=s.first_month
 CROSS JOIN LATERAL erp_private.month_auto_plan(x.ms) g JOIN erp_private.clients c ON c.client_id=g.client_id
 WHERE (erp_private.actor()).category_code IN('PARTNER','MANAGER','SUPERVISOR') AND erp_private.project_allowed(g.project_id)
$$;

CREATE OR REPLACE FUNCTION erp_private.month_overview(p_project uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(r ORDER BY (r->>'month_start') DESC,(r->>'client_name')),'[]'::jsonb) FROM (
  SELECT jsonb_build_object('work_period_id',b.work_period_id,'project_id',b.project_id,'client_id',b.client_id,'client_name',b.company_name,
   'month_start',b.month_start,'month_end',b.ends_on,'due_on',b.due_on,'cleared',b.cleared,'required',4,'closed',b.filed,'opened_automatically',b.opened_by IS NULL,'needs_confirmation',b.opened_by IS NULL AND b.confirmed_at IS NULL AND NOT b.filed,'preparer_id',b.preparer_id,
   'flag',CASE WHEN b.filed THEN 'Closed'
     WHEN b.today>b.due_on AND b.cleared<4 THEN 'Fewer than four clearances by the due date'
     WHEN b.today>b.due_on AND b.close_state IS NOT NULL AND b.close_state<>'Closed' THEN 'Month-end close overdue'
     ELSE 'On track' END,
   'weeks',(SELECT coalesce(jsonb_agg(jsonb_build_object('task_id',x.task_id,'week_no',x.week_no,'status',x.status,'window_start',x.window_start,'window_end',x.window_end,'locked',x.status='Open' AND x.week_no>1 AND NOT EXISTS(SELECT 1 FROM erp_private.work_period_weeks y WHERE y.work_period_id=x.work_period_id AND y.week_no=x.week_no-1 AND y.status='Cleared'),'checklist',x.checklist,'return_note',x.return_note,'assigned_to',t.assigned_to,'submitted_by',x.submitted_by) ORDER BY x.week_no),'[]'::jsonb) FROM erp_private.work_period_weeks x JOIN erp_private.tasks t USING(task_id) WHERE x.work_period_id=b.work_period_id),
   'close',(SELECT jsonb_build_object('task_id',c.task_id,'status',b.close_state,'checklist',c.checklist,'prepared_note',c.prepared_note,'return_note',c.return_note,'submitted_by',c.submitted_by,'checked_by',c.checked_by,'needs_check',erp_private.month_has_supervisor(b.project_id),'closed_at',c.closed_at,'reopened_reason',c.reopened_reason,'self_approved',c.self_approval_reason IS NOT NULL,'assigned_to',t.assigned_to,
     'outstanding',CASE WHEN b.close_state='Closed' OR b.filed THEN '[]'::jsonb ELSE to_jsonb(erp_private.month_outstanding(b.work_period_id)) END) FROM erp_private.month_closes c JOIN erp_private.tasks t USING(task_id) WHERE c.work_period_id=b.work_period_id),
   'extra_tasks',(SELECT count(*) FROM erp_private.work_period_tasks k JOIN erp_private.tasks t USING(task_id) WHERE k.work_period_id=b.work_period_id AND k.task_kind IN('Extra','Supplementary') AND t.template_key IS NULL),
   'can_add_extra',NOT b.filed) r
  FROM (SELECT m.work_period_id,w.project_id,m.client_id,c.company_name,m.month_start,w.ends_on,m.opened_by,m.confirmed_at,m.preparer_id,erp_private.monthly_due(m.month_start) AS due_on,(now() AT TIME ZONE 'Africa/Nairobi')::date AS today,
    erp_private.month_cleared(m.work_period_id) AS cleared,erp_private.month_closed(m.work_period_id) AS filed,erp_private.month_close_state(m.work_period_id) AS close_state
   FROM erp_private.month_work_meta m JOIN erp_private.project_work_periods w USING(work_period_id) JOIN erp_private.clients c ON c.client_id=m.client_id
   WHERE erp_private.project_allowed(w.project_id) AND (p_project IS NULL OR w.project_id=p_project)) b) q
$$;

REVOKE ALL ON FUNCTION erp_private.month_fill(uuid,uuid),erp_private.month_build(uuid,uuid,date,uuid,uuid,text),erp_private.month_preparer(uuid,uuid),erp_private.month_auto_plan(date),erp_private.month_first_working_day(date),erp_private.month_has_supervisor(uuid),erp_private.month_confirm(uuid,uuid),erp_private.month_last_working_day(date),erp_private.month_outstanding(uuid),erp_private.month_print(uuid),erp_private.month_close_state(uuid),erp_private.month_close_submit(uuid,jsonb,text),erp_private.month_close_decide(uuid,boolean,text),erp_private.month_close_gaps(uuid,date,date),erp_private.month_auto_run(date),erp_private.month_auto_gaps() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.month_confirm(uuid,uuid),erp_private.month_close_submit(uuid,jsonb,text),erp_private.month_close_decide(uuid,boolean,text),erp_private.month_close_gaps(uuid,date,date),erp_private.month_auto_gaps() TO erp_api;

-- 00:05 in Nairobi, every day: a client activated during the month gets its month the next night.
SELECT cron.schedule('pcl-month-auto','5 21 * * *','select erp_private.month_auto_run();');

-- 5. Tasks already created for the current and later months move to the new dates. Finished, held and already late tasks keep theirs.
UPDATE erp_private.tasks t SET due_at=(erp_private.monthly_due(t.period_start,t.recurring_key)||'T17:00:00+03:00')::timestamptz
 FROM erp_private.projects p
 WHERE p.project_id=t.project_id AND p.client_hold IS NULL AND t.client_hold IS NULL AND t.deleted_at IS NULL AND t.status NOT IN('Completed','Cancelled')
  AND erp_private.onboarding_hold_on(p.client_id) IS NULL
  AND t.due_at>now() AND t.period_start=date_trunc('month',t.period_start::timestamp)::date AND t.period_end=(t.period_start+interval '1 month -1 day')::date
  AND (t.template_key LIKE 'monthly-%' OR t.template_key LIKE 'tpl:%')
  AND NOT EXISTS(SELECT 1 FROM erp_private.excise_schedule_tasks x WHERE x.task_id=t.task_id)
  AND (t.due_at AT TIME ZONE 'Africa/Nairobi')::date IS DISTINCT FROM erp_private.monthly_due(t.period_start,t.recurring_key);
