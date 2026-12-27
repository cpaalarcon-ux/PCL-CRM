-- Weekly and month-end ticks worked out from the records (person's decision, 27 Dec 2026). Nexus ticks an item only when the records prove it and says what is missing when they do not.
-- The preparer explains what is missing; nobody types a tick. The one personal confirmation left is that the final figures were read, with the things no record proves.
-- Corrected weekly rule (person, 27 Dec 2026, 21:54 EAT): only the Lead, a Supervisor, clears or returns a week. Manager and Partner approval starts at the month end. A Partner who is the only active person of the firm may clear their own week with a logged reason.
-- A week with unmapped purchase lines or unconfirmed VAT cannot be cleared. Clearing sends nothing to the client: sending is a separate, logged step, and only where the engagement needs the client's confirmation.
-- What was submitted is kept with the week or the close. A week or close cannot be cleared when a new gap has appeared that nobody explained.
ALTER TABLE erp_private.work_period_weeks ADD COLUMN explanations jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(explanations)='object'),ADD COLUMN facts jsonb CHECK(facts IS NULL OR jsonb_typeof(facts)='array'),
 ADD COLUMN self_clear_reason text CHECK(self_clear_reason IS NULL OR length(btrim(self_clear_reason)) BETWEEN 10 AND 1000),
 ADD COLUMN returned_by uuid REFERENCES erp_private.staff_members,ADD COLUMN returned_at timestamptz,
 ADD COLUMN sent_by uuid REFERENCES erp_private.staff_members,ADD COLUMN sent_at timestamptz,ADD COLUMN sent_channel text CHECK(sent_channel IN('Email','WhatsApp')),ADD COLUMN sent_to text CHECK(sent_to IS NULL OR length(sent_to)<=200),ADD COLUMN sent_text text CHECK(sent_text IS NULL OR length(sent_text)<=4000),
 ADD CONSTRAINT week_sent_after_clearing CHECK(sent_at IS NULL OR (status='Cleared' AND sent_by IS NOT NULL AND sent_channel IS NOT NULL AND sent_to IS NOT NULL AND sent_text IS NOT NULL));
CREATE INDEX work_period_weeks_returned_by_idx ON erp_private.work_period_weeks(returned_by) WHERE returned_by IS NOT NULL;
CREATE INDEX work_period_weeks_sent_by_idx ON erp_private.work_period_weeks(sent_by) WHERE sent_by IS NOT NULL;
DO $$ DECLARE c text; BEGIN
 SELECT conname INTO STRICT c FROM pg_catalog.pg_constraint WHERE conrelid='erp_private.work_period_weeks'::regclass AND contype='c' AND pg_catalog.pg_get_constraintdef(oid) LIKE '%cleared_by <> submitted_by%';
 EXECUTE format('ALTER TABLE erp_private.work_period_weeks DROP CONSTRAINT %I',c);
END $$;
ALTER TABLE erp_private.work_period_weeks ADD CONSTRAINT week_cleared_by_another CHECK(status<>'Cleared' OR (cleared_by IS NOT NULL AND submitted_by IS NOT NULL AND (cleared_by<>submitted_by OR self_clear_reason IS NOT NULL)));

-- Whether the engagement needs the client to confirm each week. Off unless a Supervisor, Manager or Partner turns it on.
CREATE TABLE erp_private.project_week_confirmation(
 project_id uuid PRIMARY KEY REFERENCES erp_private.projects ON DELETE RESTRICT,required boolean NOT NULL,
 set_by uuid NOT NULL REFERENCES erp_private.staff_members,set_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX project_week_confirmation_set_by_idx ON erp_private.project_week_confirmation(set_by);
ALTER TABLE erp_private.project_week_confirmation ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.project_week_confirmation FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.project_week_confirmation FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON erp_private.project_week_confirmation TO erp_api;
CREATE POLICY week_confirmation_read ON erp_private.project_week_confirmation FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id));
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.project_week_confirmation FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.project_week_confirmation FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('project_id');

-- A Partner who is the only active person with access to the firm: nobody else could prepare or clear.
CREATE FUNCTION erp_private.month_alone(p_staff uuid,p_firm uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM erp_private.staff_members s JOIN erp_private.staff_firm_access f USING(staff_id) WHERE s.staff_id=p_staff AND f.firm_id=p_firm AND f.deleted_at IS NULL AND s.category_code='PARTNER' AND s.access_status='Active' AND s.deleted_at IS NULL)
  AND NOT EXISTS(SELECT 1 FROM erp_private.staff_members s JOIN erp_private.staff_firm_access f USING(staff_id) WHERE s.staff_id<>p_staff AND f.firm_id=p_firm AND f.deleted_at IS NULL AND s.access_status='Active' AND s.deleted_at IS NULL)
$$;
CREATE FUNCTION erp_private.month_event(p_action text,p_task uuid,p_reason text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 INSERT INTO erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values)
 SELECT erp_private.request_actor_id(),current_user,'work_period_weeks',p_action,p_task::text,jsonb_build_object('actor_id',(erp_private.actor()).staff_id,'period_id',x.work_period_id,'week',x.week_no,'reason',p_reason) FROM erp_private.work_period_weeks x WHERE x.task_id=p_task
$$;

ALTER TABLE erp_private.month_closes ADD COLUMN explanations jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(explanations)='object'),ADD COLUMN facts jsonb CHECK(facts IS NULL OR jsonb_typeof(facts)='array');

CREATE OR REPLACE FUNCTION erp_private.month_make_task(p_period uuid,p_name text,p_due date,p_preparer uuid,p_kind text,p_week smallint,p_amend uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE w erp_private.project_work_periods; pr erp_private.projects; s erp_private.staff_members; tid uuid;
BEGIN
 SELECT * INTO w FROM erp_private.project_work_periods WHERE work_period_id=p_period;
 SELECT * INTO pr FROM erp_private.projects WHERE project_id=w.project_id;
 SELECT * INTO s FROM erp_private.staff_members WHERE staff_id=p_preparer AND deleted_at IS NULL AND access_status='Active';
 IF s.staff_id IS NULL OR (s.category_code<>'ASSISTANT' AND NOT erp_private.month_alone(s.staff_id,pr.handling_firm_id)) THEN RAISE EXCEPTION 'Tasks are assigned to an Assistant. Choose an active Assistant.' USING ERRCODE='23514'; END IF;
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

CREATE OR REPLACE FUNCTION erp_private.month_confirm(p_period uuid,p_preparer uuid DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.month_lead(); m erp_private.month_work_meta; w erp_private.project_work_periods; pr erp_private.projects;
BEGIN
 SELECT * INTO m FROM erp_private.month_work_meta WHERE work_period_id=p_period FOR UPDATE;
 SELECT * INTO w FROM erp_private.project_work_periods WHERE work_period_id=p_period;
 IF m.work_period_id IS NULL OR NOT erp_private.project_allowed(w.project_id) THEN RAISE EXCEPTION 'Choose a monthly work period you can manage.' USING ERRCODE='42501'; END IF;
 IF erp_private.month_closed(p_period) THEN RAISE EXCEPTION 'This month is closed: the return is filed.' USING ERRCODE='23514'; END IF;
 IF p_preparer IS NOT NULL AND p_preparer<>m.preparer_id THEN
  SELECT * INTO pr FROM erp_private.projects WHERE project_id=w.project_id;
  IF NOT EXISTS(SELECT 1 FROM erp_private.staff_members s WHERE s.staff_id=p_preparer AND s.deleted_at IS NULL AND s.access_status='Active' AND (s.category_code='ASSISTANT' OR erp_private.month_alone(s.staff_id,pr.handling_firm_id))) THEN RAISE EXCEPTION 'Choose an active Assistant.' USING ERRCODE='23514'; END IF;
  INSERT INTO erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) VALUES(w.project_id,p_preparer,pr.handling_firm_id,(SELECT s.category_code FROM erp_private.staff_members s WHERE s.staff_id=p_preparer)) ON CONFLICT(project_id,staff_id) DO UPDATE SET deleted_at=NULL;
  UPDATE erp_private.tasks t SET assigned_to=p_preparer WHERE t.assigned_to=m.preparer_id AND t.status IN('Pending','In Progress') AND (
   EXISTS(SELECT 1 FROM erp_private.work_period_weeks x WHERE x.task_id=t.task_id AND x.work_period_id=p_period AND x.status IN('Open','Returned'))
   OR EXISTS(SELECT 1 FROM erp_private.month_closes c WHERE c.task_id=t.task_id AND c.work_period_id=p_period AND c.status IN('Open','Returned','Reopened')));
 END IF;
 UPDATE erp_private.month_work_meta SET preparer_id=coalesce(p_preparer,preparer_id),confirmed_by=a.staff_id,confirmed_at=now() WHERE work_period_id=p_period;
END $$;

CREATE OR REPLACE FUNCTION erp_private.month_preparer(p_project uuid,p_client uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH wanted AS (
  (SELECT m.preparer_id AS staff_id,1 AS rank,m.month_start::timestamptz AS at FROM erp_private.month_work_meta m WHERE m.client_id=p_client)
  UNION ALL SELECT s.assigned_to,2,s.updated_at FROM erp_private.project_schedules s WHERE s.project_id=p_project AND s.deleted_at IS NULL
  UNION ALL SELECT e.responsible_staff,3,e.period_start::timestamptz FROM erp_private.engagement_setups e WHERE e.project_id=p_project
  UNION ALL SELECT x.staff_id,4,NULL FROM erp_private.project_assignments x WHERE x.project_id=p_project AND x.deleted_at IS NULL
  UNION ALL SELECT f.staff_id,5,NULL FROM erp_private.projects q JOIN erp_private.staff_firm_access f ON f.firm_id=q.handling_firm_id WHERE q.project_id=p_project AND f.deleted_at IS NULL)
 SELECT w.staff_id FROM wanted w JOIN erp_private.staff_members s ON s.staff_id=w.staff_id JOIN erp_private.projects p ON p.project_id=p_project
 WHERE s.deleted_at IS NULL AND (s.category_code='ASSISTANT' OR erp_private.month_alone(s.staff_id,p.handling_firm_id)) AND s.access_status='Active'
  AND (s.contract_end_date IS NULL OR s.contract_end_date>=(now() AT TIME ZONE 'Africa/Nairobi')::date)
  AND EXISTS(SELECT 1 FROM erp_private.staff_firm_access f WHERE f.staff_id=s.staff_id AND f.firm_id=p.handling_firm_id AND f.deleted_at IS NULL)
 ORDER BY w.rank,w.at DESC NULLS LAST,w.staff_id LIMIT 1
$$;

CREATE OR REPLACE FUNCTION erp_private.week_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members; t erp_private.tasks;
BEGIN
 IF TG_OP='INSERT' THEN
  RETURN NEW;
 END IF;
 IF (NEW.task_id,NEW.work_period_id,NEW.week_no,NEW.window_start,NEW.window_end) IS DISTINCT FROM (OLD.task_id,OLD.work_period_id,OLD.week_no,OLD.window_start,OLD.window_end) THEN RAISE EXCEPTION 'A weekly task cannot be moved.' USING ERRCODE='23514'; END IF;
 -- A cleared week changes once more only: when it is recorded as sent to the client.
 IF OLD.status='Cleared' AND OLD.sent_at IS NULL AND NEW.sent_at IS NOT NULL AND to_jsonb(NEW)-ARRAY['sent_at','sent_by','sent_channel','sent_to','sent_text']=to_jsonb(OLD)-ARRAY['sent_at','sent_by','sent_channel','sent_to','sent_text'] THEN RETURN NEW; END IF;
 IF OLD.status='Cleared' THEN RAISE EXCEPTION 'A cleared week is final.' USING ERRCODE='23514'; END IF;
 IF NEW.status IS DISTINCT FROM OLD.status AND NOT ((OLD.status,NEW.status) IN(('Open','Submitted'),('Returned','Submitted'),('Submitted','Cleared'),('Submitted','Returned'))) THEN RAISE EXCEPTION 'That change of status is not allowed.' USING ERRCODE='23514'; END IF;
 IF NEW.status='Submitted' AND OLD.status<>'Submitted' AND NEW.week_no>1 AND NOT EXISTS(SELECT 1 FROM erp_private.work_period_weeks p WHERE p.work_period_id=NEW.work_period_id AND p.week_no=NEW.week_no-1 AND p.status='Cleared') THEN
  RAISE EXCEPTION 'Week % opens after week % is cleared by a reviewer.',NEW.week_no,NEW.week_no-1 USING ERRCODE='23514'; END IF;
 IF NEW.status='Cleared' THEN
  SELECT * INTO t FROM erp_private.tasks WHERE task_id=NEW.task_id;
  IF NEW.cleared_by IS NULL OR (NEW.self_clear_reason IS NULL AND (NEW.cleared_by=NEW.submitted_by OR NEW.cleared_by=t.assigned_to)) THEN RAISE EXCEPTION 'A different reviewer must clear the week: not the preparer who submitted it.' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END $$;

-- The counts behind every item, for one project between two dates of one month.
CREATE FUNCTION erp_private.month_source_facts(p_project uuid,p_from date,p_to date) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH line AS MATERIALIZED (SELECT r.row_id,r.revision,r.dataset,r.route,r.category_code,r.account_code,r.normalized FROM erp_private.workbook_rows r JOIN erp_private.workbook_batches b USING(batch_id)
   WHERE r.project_id=p_project AND b.archived_at IS NULL AND NOT r.is_split_parent AND coalesce(nullif(r.normalized->>'date',''),b.period_start::text) BETWEEN p_from::text AND p_to::text),
 cost AS MATERIALIZED (SELECT * FROM line WHERE dataset IN('Purchases','Expenditure','Non-eTIMS')),
 imp AS MATERIALIZED (SELECT * FROM erp_private.period_imports i WHERE i.project_id=p_project AND i.starts_on<=p_to AND i.ends_on>=p_from AND i.status<>'Superseded')
 SELECT jsonb_build_object(
  'sales_rows',(SELECT count(*) FROM line WHERE dataset IN('Sales','POS')),
  'sales_last',(SELECT greatest((SELECT max(normalized->>'date') FROM line WHERE dataset IN('Sales','POS')),(SELECT max(ends_on)::text FROM imp WHERE kind='Sales'))),
  'sales_in',(SELECT count(*) FROM imp WHERE kind='Sales' AND status IN('Submitted','Confirmed')),
  'sales_open',(SELECT count(*) FROM imp WHERE kind='Sales' AND status<>'Confirmed'),
  'payroll_in',(SELECT count(*) FROM imp WHERE kind='Payroll' AND status IN('Submitted','Confirmed')),
  'payroll_open',(SELECT count(*) FROM imp WHERE kind='Payroll' AND status<>'Confirmed'),
  'imports_unposted',(SELECT count(*) FROM imp i WHERE i.status='Confirmed' AND i.ends_on<=p_to AND NOT EXISTS(SELECT 1 FROM erp_private.ledger_sources s JOIN erp_private.ledger_journals j USING(journal_id) WHERE s.source_kind='Period import' AND s.source_key=i.import_id::text AND j.status='Posted')),
  'cost_rows',(SELECT count(*) FROM cost),
  'unmapped',(SELECT count(*) FROM cost WHERE route IS NULL OR category_code IS NULL OR account_code IS NULL),
  'vat_open',(SELECT count(*) FROM cost r LEFT JOIN erp_private.tax_row_reviews v ON v.row_id=r.row_id WHERE r.dataset='Purchases' AND r.normalized->>'vat_category'='Unconfirmed'
    AND NOT (v.source_revision IS NOT DISTINCT FROM r.revision AND coalesce(v.decision,'') IN('Eligible','Excluded') AND coalesce(v.vat_rate_key,'')<>'')),
  'cost_unposted',(SELECT count(*) FROM cost r WHERE r.account_code IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.ledger_sources s JOIN erp_private.ledger_journals j USING(journal_id) WHERE s.source_kind='Workbook row' AND s.source_key=r.row_id::text AND j.status='Posted'
    AND NOT EXISTS(SELECT 1 FROM erp_private.ledger_journals x WHERE x.reversal_of=j.journal_id AND x.status='Posted'))),
  'bank_rows',(SELECT count(*) FROM line WHERE dataset='Bank'),
  'bank_unmapped',(SELECT count(*) FROM line WHERE dataset='Bank' AND account_code IS NULL),
  'bank_statements',(SELECT count(*) FROM erp_private.workbook_batches b WHERE b.project_id=p_project AND b.dataset='Bank' AND b.archived_at IS NULL AND b.period_start<=p_to AND b.period_end>=p_from),
  'bank_last',(SELECT max(b.period_end)::text FROM erp_private.workbook_batches b WHERE b.project_id=p_project AND b.dataset='Bank' AND b.archived_at IS NULL AND b.period_start<=p_to AND b.period_end>=p_from),
  'journals_waiting',(SELECT count(*) FROM erp_private.ledger_journals j JOIN erp_private.ledger_periods l USING(period_id) WHERE l.project_id=p_project AND j.kind<>'Opening' AND j.status<>'Posted' AND j.journal_date BETWEEN p_from AND p_to),
  'declared',(SELECT coalesce(jsonb_agg(DISTINCT d.source_key),'[]'::jsonb) FROM erp_private.source_declarations d WHERE d.project_id=p_project AND d.status='Active' AND d.period_month=date_trunc('month',p_from)::date))
$$;

CREATE FUNCTION erp_private.month_item(p_key text,p_proof text,p_missing text[]) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT jsonb_build_object('key',p_key,'ok',cardinality(m)=0,'detail',CASE WHEN cardinality(m)=0 THEN p_proof ELSE array_to_string(m,', ') END) FROM (SELECT array_remove(p_missing,NULL) AS m) q
$$;

-- An item that stops the clearance outright: unmapped purchase lines or unconfirmed VAT. An explanation lets the preparer submit, not the Lead clear.
CREATE FUNCTION erp_private.month_stopping(p_item jsonb,p_stop boolean) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT p_item||CASE WHEN p_stop THEN '{"stop":true}'::jsonb ELSE '{}'::jsonb END $$;

CREATE FUNCTION erp_private.month_week_items(p_task uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE x erp_private.work_period_weeks; f jsonb; project uuid;
BEGIN
 SELECT * INTO x FROM erp_private.work_period_weeks WHERE task_id=p_task;
 SELECT w.project_id INTO project FROM erp_private.project_work_periods w WHERE w.work_period_id=x.work_period_id;
 f:=erp_private.month_source_facts(project,x.window_start,x.window_end);
 RETURN jsonb_build_array(
  erp_private.month_item('sales',CASE WHEN f->'declared' ? 'sales' AND (f->>'sales_rows')::int+(f->>'sales_in')::int=0 THEN 'Declared: nothing to report' ELSE 'Sales are in for this week' END,
   ARRAY[CASE WHEN (f->>'sales_rows')::int+(f->>'sales_in')::int=0 AND NOT f->'declared' ? 'sales' THEN 'no sales are in for this week' END]),
  erp_private.month_item('purchases',CASE WHEN (f->>'cost_rows')::int=0 THEN 'Declared: nothing to report' ELSE (f->>'cost_rows')||' purchase or expense line(s) in' END,
   ARRAY[CASE WHEN (f->>'cost_rows')::int=0 AND NOT f->'declared' ? 'purchases' THEN 'no purchase or expense is dated in this week' END]),
  erp_private.month_item('bank',CASE WHEN (f->>'bank_rows')::int+(f->>'bank_statements')::int=0 THEN 'Declared: nothing to report' ELSE (f->>'bank_rows')||' statement line(s) in' END,
   ARRAY[CASE WHEN (f->>'bank_rows')::int+(f->>'bank_statements')::int=0 AND NOT f->'declared' ? 'bank' THEN 'no bank statement covers this week' END]),
  erp_private.month_stopping(erp_private.month_item('mapping','Every line in has its account',
   ARRAY[CASE WHEN (f->>'unmapped')::int>0 THEN (f->>'unmapped')||' purchase or expense line(s) not mapped' END,CASE WHEN (f->>'bank_unmapped')::int>0 THEN (f->>'bank_unmapped')||' bank line(s) not mapped' END]),(f->>'unmapped')::int>0),
  erp_private.month_stopping(erp_private.month_item('review','Nothing is waiting for review or VAT confirmation',
   ARRAY[CASE WHEN (f->>'sales_open')::int>0 THEN (f->>'sales_open')||' sales summary(ies) not approved' END,CASE WHEN (f->>'payroll_open')::int>0 THEN (f->>'payroll_open')||' payroll(s) not approved' END,
    CASE WHEN (f->>'vat_open')::int>0 THEN (f->>'vat_open')||' line(s) with VAT not confirmed' END]),(f->>'vat_open')::int>0),
  erp_private.month_item('reporting','Everything in is posted, so the reports show it',
   ARRAY[CASE WHEN (f->>'cost_unposted')::int>0 THEN (f->>'cost_unposted')||' mapped line(s) not in a posted journal' END,CASE WHEN (f->>'imports_unposted')::int>0 THEN (f->>'imports_unposted')||' approved sales or payroll summary(ies) not posted' END,
    CASE WHEN (f->>'journals_waiting')::int>0 THEN (f->>'journals_waiting')||' journal(s) waiting to be posted' END]));
END $$;

CREATE FUNCTION erp_private.month_close_items(p_period uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE w erp_private.project_work_periods; cid uuid; f jsonb; obligations text[]; profile boolean; opening text; holds boolean; bank text[]; accounts int; tax text[]; credits text; assets int; uncovered int; late date; payroll boolean;
BEGIN
 SELECT * INTO w FROM erp_private.project_work_periods WHERE work_period_id=p_period;
 SELECT p.client_id,c.opening_balance_status INTO cid,opening FROM erp_private.projects p JOIN erp_private.clients c USING(client_id) WHERE p.project_id=w.project_id;
 f:=erp_private.month_source_facts(w.project_id,w.starts_on,w.ends_on);
 SELECT count(*)>0,coalesce(array_agg(DISTINCT o) FILTER(WHERE o IS NOT NULL),'{}') INTO profile,obligations FROM erp_private.client_tax_profiles t LEFT JOIN LATERAL unnest(t.obligations) o ON true
  WHERE t.client_id=cid AND t.status='Verified' AND t.deleted_at IS NULL AND t.effective_from<=w.ends_on AND t.effective_to>=w.starts_on;
 payroll:=obligations && ARRAY['PAYE','Payroll'];
 holds:=NOT erp_private.client_holds_no_stock(cid,w.ends_on);
 -- The 29th to the 31st belong to no week, so the close asks about them.
 late:=least(w.starts_on+28,w.ends_on);
 -- Each registered bank account: is there a statement, and does its movement agree with the ledger account?
 SELECT count(*),coalesce(array_agg(q.label||CASE WHEN q.statements=0 THEN ' has no statement for the month' ELSE ' differs from the ledger by KES '||to_char(abs(q.moved-q.posted),'FM999,999,999,990.00') END ORDER BY q.label) FILTER(WHERE q.statements=0 AND q.posted<>0 OR q.statements>0 AND q.moved<>q.posted),'{}') INTO accounts,bank
  FROM (SELECT b.bank_name||CASE WHEN b.account_last4<>'' THEN ' '||b.account_last4 ELSE '' END AS label,
    (SELECT count(*) FROM erp_private.workbook_batches k WHERE k.project_id=w.project_id AND k.bank_account_id=b.bank_account_id AND k.archived_at IS NULL AND k.period_start<=w.ends_on AND k.period_end>=w.starts_on) AS statements,
    (SELECT coalesce(sum(coalesce(nullif(r.normalized->>'credit','')::numeric,0)-coalesce(nullif(r.normalized->>'debit','')::numeric,0)),0) FROM erp_private.workbook_rows r JOIN erp_private.workbook_batches k USING(batch_id)
      WHERE k.project_id=w.project_id AND k.bank_account_id=b.bank_account_id AND k.archived_at IS NULL AND r.dataset='Bank' AND NOT r.is_split_parent AND coalesce(nullif(r.normalized->>'date',''),k.period_start::text) BETWEEN w.starts_on::text AND w.ends_on::text) AS moved,
    (SELECT coalesce(sum(l.debit-l.credit),0) FROM erp_private.ledger_lines l JOIN erp_private.ledger_journals j USING(journal_id) JOIN erp_private.ledger_periods p ON p.period_id=j.period_id
      WHERE p.project_id=w.project_id AND j.status='Posted' AND j.kind NOT IN('Opening','Year close') AND j.journal_date BETWEEN w.starts_on AND w.ends_on AND l.account_code=b.gl_code) AS posted
   FROM erp_private.client_bank_accounts b WHERE b.client_id=cid AND b.status='Active' AND (b.opened_on IS NULL OR b.opened_on<=w.ends_on)) q;
 IF accounts=0 AND (f->>'bank_rows')::int>0 THEN bank:=ARRAY['no bank account is registered, so the statement cannot be compared with the ledger']; END IF;
 IF (f->>'payroll_open')::int>0 THEN bank:=bank||((f->>'payroll_open')||' payroll(s) not approved'); END IF;
 SELECT coalesce(array_agg('the '||k||' return is not prepared' ORDER BY k),'{}') INTO tax FROM unnest(ARRAY['VAT','PAYE','TOT','MRI']) k WHERE k=ANY(obligations)
  AND NOT EXISTS(SELECT 1 FROM erp_private.tax_cases c WHERE c.project_id=w.project_id AND c.kind=k AND c.deleted_at IS NULL AND c.starts_on=w.starts_on AND c.ends_on=w.ends_on AND c.status IN('Submitted','Locked','Filed'));
 SELECT g INTO credits FROM unnest(erp_private.month_outstanding(p_period)) g WHERE g LIKE '%credit note%' LIMIT 1;
 SELECT count(*),count(*) FILTER(WHERE NOT EXISTS(SELECT 1 FROM erp_private.ledger_asset_charges g JOIN erp_private.ledger_journals j USING(journal_id) WHERE g.asset_id=x.asset_id AND j.status='Posted' AND g.ends_on>=w.ends_on)) INTO assets,uncovered
  FROM erp_private.ledger_assets x JOIN erp_private.ledger_periods l USING(period_id) WHERE l.project_id=w.project_id AND l.starts_on<=w.ends_on AND l.ends_on>=w.starts_on AND x.first_use_date<=w.ends_on;
 RETURN jsonb_build_array(
  erp_private.month_item('setup','Tax profile, financial year, opening balances and chart are in place',ARRAY[
   CASE WHEN NOT profile THEN 'no verified tax profile covers the month' END,
   CASE WHEN NOT EXISTS(SELECT 1 FROM erp_private.ledger_periods l WHERE l.project_id=w.project_id AND l.starts_on<=w.ends_on AND l.ends_on>=w.starts_on) THEN 'the financial year is not set up' END,
   CASE WHEN coalesce(opening,'')<>'No opening balances' AND NOT EXISTS(SELECT 1 FROM erp_private.ledger_periods l JOIN erp_private.ledger_journals j USING(period_id) WHERE l.project_id=w.project_id AND l.starts_on<=w.ends_on AND l.ends_on>=w.starts_on AND j.kind='Opening' AND j.status='Posted') THEN 'opening balances are not posted' END,
   CASE WHEN NOT EXISTS(SELECT 1 FROM erp_private.client_chart_versions v WHERE v.client_id=cid AND v.status='Approved' AND v.effective_from<=w.ends_on) THEN 'no approved chart of accounts covers the month' END]),
  erp_private.month_item('coverage','The records reach the end of the month',ARRAY[
   CASE WHEN NOT f->'declared' ? 'sales' AND coalesce(f->>'sales_last','')<late::text THEN CASE WHEN f->>'sales_last' IS NULL THEN 'no sales are in' ELSE 'the last sales record is '||to_char((f->>'sales_last')::date,'FMDD Mon') END END,
   CASE WHEN NOT f->'declared' ? 'bank' AND coalesce(f->>'bank_last','')<w.ends_on::text THEN CASE WHEN f->>'bank_last' IS NULL THEN 'no bank statement is in' ELSE 'the bank statement stops on '||to_char((f->>'bank_last')::date,'FMDD Mon') END END]),
  erp_private.month_item('sources','Sales, purchases, bank and payroll are in or declared',ARRAY[
   CASE WHEN (f->>'sales_rows')::int+(f->>'sales_in')::int=0 AND NOT f->'declared' ? 'sales' THEN 'no sales' END,CASE WHEN (f->>'sales_open')::int>0 THEN (f->>'sales_open')||' sales summary(ies) not approved' END,
   CASE WHEN (f->>'cost_rows')::int=0 AND NOT f->'declared' ? 'purchases' THEN 'no purchases or expenses' END,CASE WHEN (f->>'bank_statements')::int+(f->>'bank_rows')::int=0 AND NOT f->'declared' ? 'bank' THEN 'no bank statement' END,
   CASE WHEN (payroll OR NOT profile) AND (f->>'payroll_in')::int=0 AND NOT f->'declared' ? 'payroll' THEN 'no payroll' END]),
  erp_private.month_item('exceptions','No unmapped line, unconfirmed VAT or waiting credit note',ARRAY[CASE WHEN (f->>'unmapped')::int>0 THEN (f->>'unmapped')||' purchase or expense line(s) not mapped' END,
   CASE WHEN (f->>'bank_unmapped')::int>0 THEN (f->>'bank_unmapped')||' bank line(s) not mapped' END,CASE WHEN (f->>'vat_open')::int>0 THEN (f->>'vat_open')||' line(s) with VAT not confirmed' END,credits]),
  erp_private.month_item('balances',CASE WHEN accounts=0 THEN 'No bank account is in use and payroll is approved' ELSE 'Each bank account agrees with the ledger and payroll is approved' END,bank),
  erp_private.month_item('stock_assets',CASE WHEN holds THEN 'Closing stock and depreciation are posted' ELSE 'The client holds no stock and depreciation is posted where it applies' END,ARRAY[
   CASE WHEN holds AND NOT EXISTS(SELECT 1 FROM erp_private.ledger_journals j JOIN erp_private.ledger_periods l USING(period_id) WHERE l.project_id=w.project_id AND j.kind='Stock' AND j.status='Posted' AND j.journal_date BETWEEN w.starts_on AND w.ends_on) THEN 'the closing stock journal is not posted' END,
   CASE WHEN uncovered>0 THEN 'depreciation is not posted for '||uncovered||' of '||assets||' asset(s)' END]),
  erp_private.month_item('journals','Every line, summary and journal of the month is posted',ARRAY[CASE WHEN (f->>'cost_unposted')::int>0 THEN (f->>'cost_unposted')||' mapped line(s) not in a posted journal' END,
   CASE WHEN (f->>'imports_unposted')::int>0 THEN (f->>'imports_unposted')||' approved sales or payroll summary(ies) not posted' END,CASE WHEN (f->>'journals_waiting')::int>0 THEN (f->>'journals_waiting')||' journal(s) waiting to be posted' END]),
  erp_private.month_item('tax','Every monthly return on the tax profile is prepared',tax||CASE WHEN NOT profile THEN ARRAY['no verified tax profile, so the returns due are not known'] ELSE '{}'::text[] END));
END $$;

-- Items the records do not prove and nobody explained (at least 10 characters).
CREATE FUNCTION erp_private.month_unexplained(p_items jsonb,p_answers jsonb) RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(array_agg((i->>'key')||': '||(i->>'detail') ORDER BY n),'{}') FROM jsonb_array_elements(p_items) WITH ORDINALITY q(i,n)
 WHERE NOT (i->>'ok')::boolean AND NOT (jsonb_typeof(p_answers->(i->>'key')) IS NOT DISTINCT FROM 'string' AND length(btrim(p_answers->>(i->>'key')))>=10)
$$;
CREATE FUNCTION erp_private.month_kept_answers(p_items jsonb,p_answers jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(jsonb_object_agg(i->>'key',left(btrim(p_answers->>(i->>'key')),1000)),'{}'::jsonb) FROM jsonb_array_elements(p_items) i WHERE NOT (i->>'ok')::boolean
$$;
CREATE FUNCTION erp_private.month_ticks(p_items jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(jsonb_object_agg(i->>'key',(i->>'ok')::boolean),'{}'::jsonb) FROM jsonb_array_elements(p_items) i
$$;

-- p_checklist now carries explanations, keyed by item. A tick sent by a screen is ignored.
CREATE OR REPLACE FUNCTION erp_private.month_week_submit(p_task uuid,p_checklist jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); x erp_private.work_period_weeks; t erp_private.tasks; items jsonb; gaps text[];
BEGIN
 SELECT * INTO x FROM erp_private.work_period_weeks WHERE task_id=p_task FOR UPDATE;
 SELECT * INTO t FROM erp_private.tasks WHERE task_id=p_task;
 IF x.task_id IS NULL OR a.staff_id IS NULL OR t.assigned_to<>a.staff_id THEN RAISE EXCEPTION 'Only the Assistant assigned to this weekly task submits it.' USING ERRCODE='42501'; END IF;
 IF x.status NOT IN('Open','Returned') THEN RAISE EXCEPTION 'This week is already submitted or cleared.' USING ERRCODE='23514'; END IF;
 IF x.week_no>1 AND NOT EXISTS(SELECT 1 FROM erp_private.work_period_weeks y WHERE y.work_period_id=x.work_period_id AND y.week_no=x.week_no-1 AND y.status='Cleared') THEN
  RAISE EXCEPTION 'Week % opens after week % is cleared.',x.week_no,x.week_no-1 USING ERRCODE='23514'; END IF;
 items:=erp_private.month_week_items(p_task);gaps:=erp_private.month_unexplained(items,p_checklist);
 IF cardinality(gaps)>0 THEN RAISE EXCEPTION 'The records do not show these yet. Finish them, or explain each one (at least 10 characters): %.',array_to_string(gaps,'; ') USING ERRCODE='23514'; END IF;
 UPDATE erp_private.work_period_weeks SET status='Submitted',checklist=erp_private.month_ticks(items),explanations=erp_private.month_kept_answers(items,p_checklist),facts=items,submitted_by=a.staff_id,submitted_at=now(),return_note=NULL WHERE task_id=p_task;
 UPDATE erp_private.tasks SET status='In Review' WHERE task_id=p_task AND status NOT IN('Completed','Cancelled');
END $$;

CREATE OR REPLACE FUNCTION erp_private.month_week_clear(p_task uuid,p_clear boolean,p_note text DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); x erp_private.work_period_weeks; w erp_private.project_work_periods; alone boolean; items jsonb; gaps text[]; stops text; note text:=NULLIF(btrim(coalesce(p_note,'')),'');
BEGIN
 SELECT * INTO x FROM erp_private.work_period_weeks WHERE task_id=p_task FOR UPDATE;
 SELECT * INTO w FROM erp_private.project_work_periods WHERE work_period_id=x.work_period_id;
 IF x.task_id IS NULL OR a.staff_id IS NULL OR NOT erp_private.project_allowed(w.project_id) THEN RAISE EXCEPTION 'Choose a weekly task you can review.' USING ERRCODE='42501'; END IF;
 alone:=erp_private.month_alone(a.staff_id,(SELECT p.handling_firm_id FROM erp_private.projects p WHERE p.project_id=w.project_id));
 IF a.category_code<>'SUPERVISOR' AND NOT alone THEN RAISE EXCEPTION 'Only the Lead (Supervisor) clears or returns a week.' USING ERRCODE='42501'; END IF;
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

CREATE FUNCTION erp_private.month_week_confirmation(p_project uuid,p_required boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.month_lead();
BEGIN
 IF p_required IS NULL OR NOT erp_private.project_allowed(p_project) THEN RAISE EXCEPTION 'Choose an engagement you can manage.' USING ERRCODE='42501'; END IF;
 INSERT INTO erp_private.project_week_confirmation(project_id,required,set_by) VALUES(p_project,p_required,a.staff_id)
  ON CONFLICT(project_id) DO UPDATE SET required=excluded.required,set_by=excluded.set_by,set_at=now();
END $$;

-- Records that a person sent the cleared week to the client from their own email or WhatsApp. Nexus itself sends nothing.
CREATE FUNCTION erp_private.month_week_sent(p_task uuid,p_channel text,p_to text,p_text text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); x erp_private.work_period_weeks; pr erp_private.projects;
BEGIN
 SELECT * INTO x FROM erp_private.work_period_weeks WHERE task_id=p_task FOR UPDATE;
 SELECT p.* INTO pr FROM erp_private.projects p JOIN erp_private.project_work_periods w USING(project_id) WHERE w.work_period_id=x.work_period_id;
 IF x.task_id IS NULL OR a.staff_id IS NULL OR NOT erp_private.project_allowed(pr.project_id) OR NOT (a.category_code IN('SUPERVISOR','MANAGER') OR erp_private.month_alone(a.staff_id,pr.handling_firm_id)) THEN RAISE EXCEPTION 'The Lead or a Manager sends a cleared week to the client.' USING ERRCODE='42501'; END IF;
 IF NOT erp_private.comm_external_allowed(pr.client_id) THEN RAISE EXCEPTION 'External client communications are locked for you on this client.' USING ERRCODE='42501'; END IF;
 IF x.status<>'Cleared' THEN RAISE EXCEPTION 'Only a cleared week can be sent to the client.' USING ERRCODE='23514'; END IF;
 IF x.sent_at IS NOT NULL THEN RAISE EXCEPTION 'This week is already recorded as sent to the client.' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM erp_private.project_week_confirmation c WHERE c.project_id=pr.project_id AND c.required) THEN RAISE EXCEPTION 'This engagement does not need the client to confirm each week.' USING ERRCODE='23514'; END IF;
 IF p_channel IS NULL OR p_channel NOT IN('Email','WhatsApp') OR length(btrim(coalesce(p_to,'')))<5 OR length(btrim(coalesce(p_text,'')))<20 THEN RAISE EXCEPTION 'Record how the week was sent, to whom, and the message.' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.work_period_weeks SET sent_at=now(),sent_by=a.staff_id,sent_channel=p_channel,sent_to=btrim(p_to),sent_text=btrim(p_text) WHERE task_id=p_task;
 PERFORM erp_private.month_event('WEEKLY_SENT_TO_CLIENT',p_task,p_channel||' to '||btrim(p_to));
END $$;

-- p_checklist carries explanations keyed by item, and "figures": true for the one personal confirmation.
CREATE OR REPLACE FUNCTION erp_private.month_close_submit(p_task uuid,p_checklist jsonb,p_note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); c erp_private.month_closes; t erp_private.tasks; w erp_private.project_work_periods; items jsonb; gaps text[];
BEGIN
 SELECT * INTO c FROM erp_private.month_closes WHERE task_id=p_task FOR UPDATE;
 SELECT * INTO t FROM erp_private.tasks WHERE task_id=p_task;
 SELECT * INTO w FROM erp_private.project_work_periods WHERE work_period_id=c.work_period_id;
 IF c.task_id IS NULL OR a.staff_id IS NULL OR NOT erp_private.project_allowed(w.project_id) OR (t.assigned_to<>a.staff_id AND NOT erp_private.sole_active_partner()) THEN
  RAISE EXCEPTION 'The Assistant assigned to the month-end close submits it. In a sole practice the Partner may submit it too.' USING ERRCODE='42501'; END IF;
 IF c.status IN('Submitted','Checked') OR (c.status='Closed' AND erp_private.month_close_state(c.work_period_id)='Closed') THEN RAISE EXCEPTION 'This month-end close is already submitted or closed.' USING ERRCODE='23514'; END IF;
 IF (now() AT TIME ZONE 'Africa/Nairobi')::date<=w.ends_on THEN RAISE EXCEPTION 'The month has not ended yet. Submit the close from the first day of the next month.' USING ERRCODE='23514'; END IF;
 gaps:=erp_private.month_outstanding(c.work_period_id);
 IF cardinality(gaps)>0 THEN RAISE EXCEPTION 'Finish these first: %.',array_to_string(gaps,'; ') USING ERRCODE='23514'; END IF;
 IF (p_checklist->'figures') IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Read the final figures, then confirm them.' USING ERRCODE='23514'; END IF;
 items:=erp_private.month_close_items(c.work_period_id);gaps:=erp_private.month_unexplained(items,p_checklist);
 IF cardinality(gaps)>0 THEN RAISE EXCEPTION 'The records do not show these yet. Finish them, or explain each one (at least 10 characters): %.',array_to_string(gaps,'; ') USING ERRCODE='23514'; END IF;
 UPDATE erp_private.month_closes SET status='Submitted',checklist=erp_private.month_ticks(items)||'{"figures":true}'::jsonb,explanations=erp_private.month_kept_answers(items,p_checklist),facts=items,prepared_note=NULLIF(btrim(coalesce(p_note,'')),''),submitted_by=a.staff_id,submitted_at=now(),return_note=NULL,checked_by=NULL,checked_at=NULL,no_check_reason=NULL,closed_by=NULL,closed_at=NULL,data_print=NULL,self_approval_reason=NULL WHERE task_id=p_task;
 UPDATE erp_private.tasks SET status='In Review' WHERE task_id=p_task AND status<>'Cancelled';
END $$;

-- What stops a close outright. A month with no bank statement needs the statement or the client's declaration; an explanation is not enough.
CREATE OR REPLACE FUNCTION erp_private.month_outstanding(p_period uuid) RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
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
     AND x.row_key=r.raw_values->'_pending_purchase'->>'key' AND coalesce(x.normalized->>'original_invoice','')<>'' AND coalesce(x.normalized->>'original_invoice_date','')<>'' AND x.normalized @> (r.raw_values->'_pending_purchase'->'match'))) AS credits,
  (SELECT count(*) FROM m WHERE NOT EXISTS(SELECT 1 FROM erp_private.workbook_batches b WHERE b.project_id=m.project_id AND b.dataset='Bank' AND b.archived_at IS NULL AND b.period_start<=m.ends_on AND b.period_end>=m.starts_on)
    AND NOT EXISTS(SELECT 1 FROM erp_private.source_declarations d WHERE d.project_id=m.project_id AND d.source_key='bank' AND d.status='Active' AND d.period_month=date_trunc('month',m.starts_on)::date)) AS no_bank)
 SELECT array_remove(ARRAY[
  CASE WHEN weeks>0 THEN weeks||' of 4 weekly tasks not cleared' END,
  CASE WHEN extras>0 THEN extras||' added task(s) not finished' END,
  CASE WHEN unmapped>0 THEN unmapped||' purchase or expenditure line(s) not mapped' END,
  CASE WHEN vat>0 THEN vat||' purchase line(s) with unconfirmed VAT' END,
  CASE WHEN credits>0 THEN credits||' credit note(s) waiting for the original invoice' END,
  CASE WHEN journals>0 THEN journals||' journal(s) not posted' END,
  CASE WHEN no_bank>0 THEN 'no bank statement is in: import it, or record that the client has no bank transactions for the month' END],NULL) FROM facts
$$;

CREATE OR REPLACE FUNCTION erp_private.month_close_decide(p_task uuid,p_approve boolean,p_note text DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
 gaps:=erp_private.month_unexplained(erp_private.month_close_items(c.work_period_id),c.explanations);
 IF cardinality(gaps)>0 THEN RAISE EXCEPTION 'The records no longer support this close: %. Return it to the preparer.',array_to_string(gaps,'; ') USING ERRCODE='23514'; END IF;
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

-- What the records prove today for one month: its open weeks and its close. Read when somebody opens the month, not for every month in a list.
CREATE FUNCTION erp_private.month_record_check(p_period uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE w erp_private.project_work_periods;
BEGIN
 SELECT * INTO w FROM erp_private.project_work_periods WHERE work_period_id=p_period;
 IF w.work_period_id IS NULL OR (erp_private.actor()).staff_id IS NULL OR NOT erp_private.project_allowed(w.project_id) THEN RAISE EXCEPTION 'This month is unavailable to your account.' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('weeks',(SELECT coalesce(jsonb_object_agg(x.task_id,erp_private.month_week_items(x.task_id)),'{}'::jsonb) FROM erp_private.work_period_weeks x WHERE x.work_period_id=p_period AND x.status<>'Cleared'
   AND (x.week_no=1 OR EXISTS(SELECT 1 FROM erp_private.work_period_weeks y WHERE y.work_period_id=p_period AND y.week_no=x.week_no-1 AND y.status='Cleared'))),
  'close',CASE WHEN EXISTS(SELECT 1 FROM erp_private.month_closes c WHERE c.work_period_id=p_period) THEN erp_private.month_close_items(p_period) END);
END $$;

CREATE OR REPLACE FUNCTION erp_private.month_overview(p_project uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(r ORDER BY (r->>'month_start') DESC,(r->>'client_name')),'[]'::jsonb) FROM (
  SELECT jsonb_build_object('work_period_id',b.work_period_id,'project_id',b.project_id,'client_id',b.client_id,'client_name',b.company_name,
   'month_start',b.month_start,'month_end',b.ends_on,'due_on',b.due_on,'cleared',b.cleared,'required',4,'alone',erp_private.month_alone((erp_private.actor()).staff_id,(SELECT p.handling_firm_id FROM erp_private.projects p WHERE p.project_id=b.project_id)),'client_confirms',coalesce((SELECT c.required FROM erp_private.project_week_confirmation c WHERE c.project_id=b.project_id),false),'closed',b.filed,'opened_automatically',b.opened_by IS NULL,'needs_confirmation',b.opened_by IS NULL AND b.confirmed_at IS NULL AND NOT b.filed,'preparer_id',b.preparer_id,
   'flag',CASE WHEN b.filed THEN 'Closed'
     WHEN b.today>b.due_on AND b.cleared<4 THEN 'Fewer than four clearances by the due date'
     WHEN b.today>b.due_on AND b.close_state IS NOT NULL AND b.close_state<>'Closed' THEN 'Month-end close overdue'
     ELSE 'On track' END,
   'weeks',(SELECT coalesce(jsonb_agg(jsonb_build_object('task_id',x.task_id,'week_no',x.week_no,'status',x.status,'window_start',x.window_start,'window_end',x.window_end,'locked',x.status='Open' AND x.week_no>1 AND NOT EXISTS(SELECT 1 FROM erp_private.work_period_weeks y WHERE y.work_period_id=x.work_period_id AND y.week_no=x.week_no-1 AND y.status='Cleared'),'checklist',x.checklist,'explanations',x.explanations,'facts',x.facts,'return_note',x.return_note,'self_cleared',x.self_clear_reason IS NOT NULL,'sent_at',x.sent_at,'sent_to',x.sent_to,'sent_channel',x.sent_channel,'assigned_to',t.assigned_to,'submitted_by',x.submitted_by) ORDER BY x.week_no),'[]'::jsonb) FROM erp_private.work_period_weeks x JOIN erp_private.tasks t USING(task_id) WHERE x.work_period_id=b.work_period_id),
   'close',(SELECT jsonb_build_object('task_id',c.task_id,'status',b.close_state,'checklist',c.checklist,'explanations',c.explanations,'facts',c.facts,'prepared_note',c.prepared_note,'return_note',c.return_note,'submitted_by',c.submitted_by,'checked_by',c.checked_by,'needs_check',erp_private.month_has_supervisor(b.project_id),'closed_at',c.closed_at,'reopened_reason',c.reopened_reason,'self_approved',c.self_approval_reason IS NOT NULL,'assigned_to',t.assigned_to,
     'outstanding',CASE WHEN b.close_state='Closed' OR b.filed THEN '[]'::jsonb ELSE to_jsonb(erp_private.month_outstanding(b.work_period_id)) END) FROM erp_private.month_closes c JOIN erp_private.tasks t USING(task_id) WHERE c.work_period_id=b.work_period_id),
   'extra_tasks',(SELECT count(*) FROM erp_private.work_period_tasks k JOIN erp_private.tasks t USING(task_id) WHERE k.work_period_id=b.work_period_id AND k.task_kind IN('Extra','Supplementary') AND t.template_key IS NULL),
   'can_add_extra',NOT b.filed) r
  FROM (SELECT m.work_period_id,w.project_id,m.client_id,c.company_name,m.month_start,w.ends_on,m.opened_by,m.confirmed_at,m.preparer_id,erp_private.monthly_due(m.month_start) AS due_on,(now() AT TIME ZONE 'Africa/Nairobi')::date AS today,
    erp_private.month_cleared(m.work_period_id) AS cleared,erp_private.month_closed(m.work_period_id) AS filed,erp_private.month_close_state(m.work_period_id) AS close_state
   FROM erp_private.month_work_meta m JOIN erp_private.project_work_periods w USING(work_period_id) JOIN erp_private.clients c ON c.client_id=m.client_id
   WHERE erp_private.project_allowed(w.project_id) AND (p_project IS NULL OR w.project_id=p_project)) b) q
$$;

REVOKE ALL ON FUNCTION erp_private.month_source_facts(uuid,date,date),erp_private.month_stopping(jsonb,boolean),erp_private.month_alone(uuid,uuid),erp_private.month_event(text,uuid,text),erp_private.month_week_confirmation(uuid,boolean),erp_private.month_week_sent(uuid,text,text,text),erp_private.month_item(text,text,text[]),erp_private.month_week_items(uuid),erp_private.month_close_items(uuid),erp_private.month_unexplained(jsonb,jsonb),erp_private.month_kept_answers(jsonb,jsonb),erp_private.month_ticks(jsonb),erp_private.month_record_check(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.month_record_check(uuid),erp_private.month_week_confirmation(uuid,boolean),erp_private.month_week_sent(uuid,text,text,text) TO erp_api;
