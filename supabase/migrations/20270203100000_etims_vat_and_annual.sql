-- The eTIMS update of 20270202100000 also works in the monthly VAT task and in the annual income tax task (person's request, 27 Dec 2026).
-- The year is the client's own financial year. What is still open before the annual return is shown as a warning; nothing here stops a return from being filed.
ALTER TABLE erp_private.etims_week_runs ADD COLUMN period_type text NOT NULL DEFAULT 'WEEKLY' CHECK(period_type IN('WEEKLY','MONTH_CLOSE','MONTHLY_VAT','ANNUAL_INCOME_TAX'));
ALTER TABLE erp_private.etims_week_events DROP CONSTRAINT etims_week_events_event_check;
ALTER TABLE erp_private.etims_week_events ADD CONSTRAINT etims_week_events_event_check CHECK(event IN('RAW_ETIMS_UPLOADED','COVERAGE_COMPARED','DUPLICATE_FLAGGED','DUPLICATE_IGNORED','DUPLICATE_CORRECTION_REQUESTED','DUPLICATE_CORRECTED','DUPLICATE_DELETED','DUPLICATE_KEEP_REQUESTED','DUPLICATE_KEPT','DUPLICATE_REFUSED','UNUPDATED_TEMPLATE_DOWNLOADED','FILLED_TEMPLATE_UPLOADED','ANNUAL_GATE_CHECKED'));

-- One client, one month: may purchases still be added? Not once a return covering it is submitted, locked or filed.
CREATE FUNCTION erp_private.etims_month_open(p_project uuid,p_from date,p_to date) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT erp_private.tax_period_open(p_project,p_from,p_to) AND NOT EXISTS(SELECT 1 FROM erp_private.projects p JOIN erp_private.tax_filings f ON f.client_id=p.client_id
  WHERE p.project_id=p_project AND f.kind IN('VAT','TOT','MRI','Company','Partnership','Individual') AND f.starts_on<=p_from AND f.ends_on>=p_to)
$$;
CREATE OR REPLACE FUNCTION erp_private.etims_window(p_task uuid) RETURNS TABLE(project_id uuid,work_period_id uuid,kind text,week_no smallint,starts date,ends date,month_start date,month_end date,open boolean,why text,alone boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT q.project_id,q.work_period_id,q.kind,q.week_no,q.starts,q.ends,q.month_start,q.month_end,q.why IS NULL,q.why,
  erp_private.month_alone((erp_private.actor()).staff_id,(SELECT handling_firm_id FROM erp_private.projects p WHERE p.project_id=q.project_id))
 FROM (SELECT w.project_id,x.work_period_id,'Week'::text kind,x.week_no,x.window_start starts,x.window_end ends,w.starts_on month_start,w.ends_on month_end,
   CASE WHEN x.status IN('Submitted','Cleared') THEN 'This week is '||lower(x.status)||'. Use the week that is open now: late invoices are picked up there.'
    WHEN x.week_no>1 AND NOT EXISTS(SELECT 1 FROM erp_private.work_period_weeks y WHERE y.work_period_id=x.work_period_id AND y.week_no=x.week_no-1 AND y.status='Cleared') THEN 'This week opens after week '||(x.week_no-1)||' is cleared.'
    WHEN erp_private.month_closed(x.work_period_id) THEN 'The return is filed, so this month is locked.' END why
   FROM erp_private.work_period_weeks x JOIN erp_private.project_work_periods w USING(work_period_id) WHERE x.task_id=p_task
  UNION ALL SELECT w.project_id,c.work_period_id,'Close',NULL,w.starts_on,w.ends_on,w.starts_on,w.ends_on,
   CASE WHEN c.status IN('Submitted','Checked','Closed') THEN 'The month-end close is '||lower(c.status)||'.' WHEN erp_private.month_closed(c.work_period_id) THEN 'The return is filed, so this month is locked.' END
   FROM erp_private.month_closes c JOIN erp_private.project_work_periods w USING(work_period_id) WHERE c.task_id=p_task
  -- The VAT return task of a month, made by the schedule or added by hand for exactly that month.
  UNION ALL SELECT t.project_id,NULL,'VAT',NULL,t.period_start,t.period_end,t.period_start,t.period_end,
   CASE WHEN NOT erp_private.etims_month_open(t.project_id,t.period_start,t.period_end) THEN 'The return for this month is submitted, locked or filed. A submitted return can be sent back; a filed one needs an amendment.' END
   FROM erp_private.tasks t WHERE t.task_id=p_task AND t.deleted_at IS NULL AND (t.template_key='monthly-vat' OR t.task_name ~* '\mVAT\M')
    AND t.period_start=date_trunc('month',t.period_start)::date AND t.period_end=(t.period_start+interval '1 month -1 day')::date
    AND NOT EXISTS(SELECT 1 FROM erp_private.work_period_weeks x WHERE x.task_id=p_task) AND NOT EXISTS(SELECT 1 FROM erp_private.month_closes c WHERE c.task_id=p_task)
  -- The annual tax task. Its dates are the client's financial year.
  UNION ALL SELECT t.project_id,NULL,'Income tax',NULL,t.period_start,t.period_end,t.period_start,t.period_end,
   CASE WHEN NOT EXISTS(SELECT 1 FROM generate_series(date_trunc('month',t.period_start::timestamp),t.period_end::timestamp,interval '1 month') d WHERE erp_private.etims_month_open(t.project_id,d::date,(d+interval '1 month -1 day')::date)) THEN 'Every month of this year is in a return that is submitted, locked or filed. A missing invoice now needs an amendment.' END
   FROM erp_private.tasks t WHERE t.task_id=p_task AND t.deleted_at IS NULL AND (t.template_key='annual-compile' OR t.task_name ~* '(annual (income )?tax|income tax)') AND t.period_end-t.period_start BETWEEN 360 AND 371) q
 WHERE (erp_private.actor()).staff_id IS NOT NULL AND (erp_private.actor()).category_code<>'INTERN' AND erp_private.project_allowed(q.project_id)
$$;

-- What Nexus has for each month of a year, and the year-end records. Counts and states only. It reads; it changes nothing.
CREATE FUNCTION erp_private.etims_year(p_project uuid,p_from date,p_to date) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE c uuid; months jsonb;
BEGIN
 IF NOT coalesce(erp_private.project_allowed(p_project),false) OR (erp_private.actor()).category_code='INTERN' THEN RAISE EXCEPTION 'This year is unavailable to your account.' USING ERRCODE='42501'; END IF;
 IF p_to<p_from OR p_to-p_from>400 THEN RAISE EXCEPTION 'Choose one financial year.' USING ERRCODE='22023'; END IF;
 SELECT client_id INTO STRICT c FROM erp_private.projects WHERE project_id=p_project;
 WITH m AS (SELECT d::date s,(d+interval '1 month -1 day')::date e FROM generate_series(date_trunc('month',p_from::timestamp),p_to::timestamp,interval '1 month') d),
 b AS MATERIALIZED (SELECT r.row_id,r.revision,r.dataset,r.route,r.category_code,r.account_code,r.normalized->>'vat_category' vat,date_trunc('month',CASE WHEN r.dataset IN('Purchases','Expenditure','Non-eTIMS') THEN k.period_start ELSE coalesce(nullif(r.normalized->>'date','')::date,k.period_start) END)::date s
   FROM erp_private.workbook_rows r JOIN erp_private.workbook_batches k USING(batch_id) WHERE r.client_id=c AND k.archived_at IS NULL AND NOT r.is_split_parent AND k.period_start<=p_to AND k.period_end>=p_from),
 n AS (SELECT s,count(*) FILTER(WHERE dataset IN('Purchases','Expenditure','Non-eTIMS')) cost,count(*) FILTER(WHERE dataset IN('Sales','POS')) sales,
   count(*) FILTER(WHERE dataset IN('Purchases','Expenditure','Non-eTIMS') AND (route IS NULL OR category_code IS NULL OR account_code IS NULL)) unmapped,
   count(*) FILTER(WHERE dataset='Purchases' AND vat='Unconfirmed' AND NOT EXISTS(SELECT 1 FROM erp_private.tax_row_reviews v WHERE v.row_id=b.row_id AND v.source_revision=b.revision AND v.decision IN('Eligible','Excluded') AND coalesce(v.vat_rate_key,'')<>'')) vat_open FROM b GROUP BY s)
 SELECT jsonb_agg(jsonb_build_object('start',m.s,'end',m.e,'open',erp_private.etims_month_open(p_project,m.s,m.e),
   'vat',CASE WHEN EXISTS(SELECT 1 FROM erp_private.tax_filings f WHERE f.client_id=c AND f.kind='VAT' AND f.starts_on<=m.s AND f.ends_on>=m.e) THEN 'Filed' ELSE
    (SELECT t.status FROM erp_private.tax_cases t JOIN erp_private.projects p USING(project_id) WHERE p.client_id=c AND t.kind='VAT' AND t.deleted_at IS NULL AND t.starts_on<=m.s AND t.ends_on>=m.e ORDER BY t.amendment_no,t.created_at LIMIT 1) END,
   'duties',(SELECT coalesce(jsonb_agg(DISTINCT o),'[]') FROM erp_private.client_tax_profiles t,unnest(t.obligations) o WHERE t.client_id=c AND t.status='Verified' AND t.deleted_at IS NULL AND t.effective_from<=m.e AND coalesce(t.effective_to,'9999-12-31')>=m.s),
   'cost',coalesce(n.cost,0),'unmapped',coalesce(n.unmapped,0),'vat_open',coalesce(n.vat_open,0),
   'sales',CASE WHEN coalesce(n.sales,0)>0 OR EXISTS(SELECT 1 FROM erp_private.period_imports i WHERE i.client_id=c AND i.kind='Sales' AND i.status='Confirmed' AND i.starts_on<=m.e AND i.ends_on>=m.s) THEN 'In' WHEN EXISTS(SELECT 1 FROM erp_private.period_imports i WHERE i.client_id=c AND i.kind='Sales' AND i.status IN('Draft','Submitted','Returned') AND i.starts_on<=m.e AND i.ends_on>=m.s) THEN 'Waiting' END,
   'payroll',CASE WHEN EXISTS(SELECT 1 FROM erp_private.period_imports i WHERE i.client_id=c AND i.kind='Payroll' AND i.status='Confirmed' AND i.starts_on<=m.e AND i.ends_on>=m.s) THEN 'In' WHEN EXISTS(SELECT 1 FROM erp_private.period_imports i WHERE i.client_id=c AND i.kind='Payroll' AND i.status IN('Draft','Submitted','Returned') AND i.starts_on<=m.e AND i.ends_on>=m.s) THEN 'Waiting' END,
   'bank',CASE WHEN EXISTS(SELECT 1 FROM erp_private.workbook_batches k JOIN erp_private.projects p USING(project_id) WHERE p.client_id=c AND k.dataset='Bank' AND k.archived_at IS NULL AND k.period_start<=m.e AND k.period_end>=m.s) THEN 'In' END,
   'none',(SELECT coalesce(jsonb_agg(DISTINCT x.source_key),'[]') FROM erp_private.source_declarations x JOIN erp_private.projects p USING(project_id) WHERE p.client_id=c AND x.status='Active' AND x.period_month=m.s)) ORDER BY m.s) INTO months FROM m LEFT JOIN n ON n.s=m.s;
 RETURN jsonb_build_object('starts',p_from,'ends',p_to,'months',months,'profile',EXISTS(SELECT 1 FROM erp_private.client_tax_profiles t WHERE t.client_id=c AND t.status='Verified' AND t.deleted_at IS NULL AND t.effective_from<=p_to AND coalesce(t.effective_to,'9999-12-31')>=p_from),
  'holds_stock',NOT coalesce(erp_private.client_holds_no_stock(c,p_to),false),
  'stock_approved',EXISTS(SELECT 1 FROM erp_private.stock_controls s JOIN erp_private.projects p USING(project_id) WHERE p.client_id=c AND s.status='Approved' AND s.ends_on=p_to),
  'assets_waiting',(SELECT count(*) FROM erp_private.ppe_assets a WHERE a.client_id=c AND a.status IN('Draft','Returned')),
  'matches_waiting',(SELECT count(*) FROM erp_private.etims_duplicate_decisions d WHERE d.client_id=c AND d.status='Waiting'));
END $$;

-- Every step carries the kind of period it was done for.
CREATE OR REPLACE FUNCTION erp_private.etims_event(p_run uuid,p_event text,p_details jsonb,p_reason text DEFAULT NULL) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 INSERT INTO erp_private.etims_week_events(run_id,event,details,reason,actor_id) SELECT p_run,p_event,p_details||jsonb_build_object('period_type',r.period_type),p_reason,(erp_private.actor()).staff_id FROM erp_private.etims_week_runs r WHERE r.run_id=p_run
$$;
CREATE OR REPLACE FUNCTION erp_private.etims_week_record(p_task uuid,p_document uuid,p_from date,p_to date,p_counts jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE w record; d erp_private.documents; r uuid; latest jsonb; flagged int;
BEGIN
 SELECT * INTO w FROM erp_private.etims_window(p_task);
 IF w.project_id IS NULL THEN RAISE EXCEPTION 'This week is unavailable to your account.' USING ERRCODE='42501'; END IF;
 SELECT * INTO d FROM erp_private.documents WHERE document_id=p_document AND project_id=w.project_id AND deleted_at IS NULL AND archived_at IS NULL;
 IF d.document_id IS NULL THEN RAISE EXCEPTION 'Upload the eTIMS export in this client''s task first.' USING ERRCODE='42501'; END IF;
 INSERT INTO erp_private.etims_week_runs(project_id,task_id,document_id,source_hash,window_start,window_end,file_from,file_to,counts,uploaded_by,period_type)
  VALUES(w.project_id,p_task,p_document,d.sha256,w.starts,w.ends,p_from,p_to,p_counts,(erp_private.actor()).staff_id,CASE w.kind WHEN 'Week' THEN 'WEEKLY' WHEN 'Close' THEN 'MONTH_CLOSE' WHEN 'VAT' THEN 'MONTHLY_VAT' ELSE 'ANNUAL_INCOME_TAX' END) ON CONFLICT(task_id,document_id) DO NOTHING RETURNING run_id INTO r;
 IF r IS NOT NULL THEN PERFORM erp_private.etims_event(r,'RAW_ETIMS_UPLOADED',jsonb_build_object('file',d.file_name,'sha256',d.sha256,'from',p_from,'to',p_to));
 ELSE SELECT run_id INTO STRICT r FROM erp_private.etims_week_runs WHERE task_id=p_task AND document_id=p_document; END IF;
 SELECT e.details-'period_type' INTO latest FROM erp_private.etims_week_events e WHERE e.run_id=r AND e.event='COVERAGE_COMPARED' ORDER BY e.event_id DESC LIMIT 1;
 IF latest IS DISTINCT FROM p_counts THEN
  PERFORM erp_private.etims_event(r,'COVERAGE_COMPARED',p_counts);
  flagged:=coalesce((p_counts->>'CHANGED')::int,0)+coalesce((p_counts->>'SAME_NUMBER')::int,0)+coalesce((p_counts->>'OTHER_CLIENT')::int,0);
  IF flagged>0 THEN PERFORM erp_private.etims_event(r,'DUPLICATE_FLAGGED',jsonb_build_object('lines',flagged)); END IF;
 END IF;
 RETURN r;
END $$;
-- The check before an annual return: written down with what was still open, for the eTIMS screen (run) and for the return itself (case).
CREATE FUNCTION erp_private.etims_annual_checked(p_run uuid,p_case uuid,p_warnings jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r erp_private.etims_week_runs; t erp_private.tax_cases; latest jsonb;
BEGIN
 IF jsonb_typeof(p_warnings) IS DISTINCT FROM 'array' OR (p_run IS NULL)=(p_case IS NULL) THEN RAISE EXCEPTION 'Give one check and its result.' USING ERRCODE='22023'; END IF;
 IF p_run IS NOT NULL THEN
  SELECT * INTO r FROM erp_private.etims_week_runs WHERE run_id=p_run AND period_type='ANNUAL_INCOME_TAX';
  IF r.run_id IS NULL OR NOT erp_private.project_allowed(r.project_id) THEN RAISE EXCEPTION 'This task is unavailable to your account.' USING ERRCODE='42501'; END IF;
  SELECT e.details->'open' INTO latest FROM erp_private.etims_week_events e WHERE e.run_id=p_run AND e.event='ANNUAL_GATE_CHECKED' ORDER BY e.event_id DESC LIMIT 1;
  IF latest IS DISTINCT FROM p_warnings THEN PERFORM erp_private.etims_event(p_run,'ANNUAL_GATE_CHECKED',jsonb_build_object('open',p_warnings)); END IF;
 ELSE
  SELECT * INTO t FROM erp_private.tax_cases WHERE case_id=p_case AND kind IN('Company','Partnership','Individual') AND deleted_at IS NULL;
  IF t.case_id IS NULL OR NOT erp_private.project_allowed(t.project_id) THEN RAISE EXCEPTION 'This return is unavailable to your account.' USING ERRCODE='42501'; END IF;
  INSERT INTO erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values)
   VALUES(erp_private.request_actor_id(),current_user,'tax_cases','ANNUAL_GATE_CHECKED',p_case::text,jsonb_build_object('actor_id',(erp_private.actor()).staff_id,'period_type','ANNUAL_INCOME_TAX','open',p_warnings));
 END IF;
END $$;
REVOKE ALL ON FUNCTION erp_private.etims_month_open(uuid,date,date),erp_private.etims_year(uuid,date,date),erp_private.etims_annual_checked(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.etims_year(uuid,date,date),erp_private.etims_annual_checked(uuid,uuid,jsonb) TO erp_api;
