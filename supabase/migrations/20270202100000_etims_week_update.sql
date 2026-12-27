-- Weekly eTIMS update inside each client's week (person's request, 27 Dec 2026). The eTIMS export holds the whole period to date, so Nexus compares it with what it already has,
-- keeps the file, says which weeks it covers and gives staff a template with only the invoices that are missing. A match is shown for a decision, never dropped silently and never overwritten.
-- A line leaves the active records in one way only: it moves, unchanged, to an archived batch with the reason. A line in a journal, a filed return or a split is refused here.
CREATE TABLE erp_private.etims_week_runs(
 run_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL REFERENCES erp_private.projects,task_id uuid NOT NULL REFERENCES erp_private.tasks,
 document_id uuid NOT NULL REFERENCES erp_private.documents,source_hash text NOT NULL,window_start date NOT NULL,window_end date NOT NULL CHECK(window_end>=window_start),
 file_from date,file_to date,counts jsonb NOT NULL CHECK(jsonb_typeof(counts)='object'),
 uploaded_by uuid NOT NULL REFERENCES erp_private.staff_members,uploaded_at timestamptz NOT NULL DEFAULT now(),UNIQUE(task_id,document_id));
CREATE INDEX etims_week_runs_project_idx ON erp_private.etims_week_runs(project_id,uploaded_at DESC);
CREATE INDEX etims_week_runs_document_idx ON erp_private.etims_week_runs(document_id);
CREATE INDEX etims_week_runs_staff_idx ON erp_private.etims_week_runs(uploaded_by);
CREATE TABLE erp_private.etims_week_events(
 event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,run_id uuid NOT NULL REFERENCES erp_private.etims_week_runs,
 event text NOT NULL CHECK(event IN('RAW_ETIMS_UPLOADED','COVERAGE_COMPARED','DUPLICATE_FLAGGED','DUPLICATE_IGNORED','DUPLICATE_CORRECTION_REQUESTED','DUPLICATE_CORRECTED','DUPLICATE_DELETED','DUPLICATE_KEEP_REQUESTED','DUPLICATE_KEPT','DUPLICATE_REFUSED','UNUPDATED_TEMPLATE_DOWNLOADED','FILLED_TEMPLATE_UPLOADED')),
 details jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(details)='object'),reason text,actor_id uuid NOT NULL REFERENCES erp_private.staff_members,at timestamptz NOT NULL DEFAULT now());
CREATE INDEX etims_week_events_run_idx ON erp_private.etims_week_events(run_id,event_id);
CREATE INDEX etims_week_events_actor_idx ON erp_private.etims_week_events(actor_id);
-- One decision for one line of the export against one recorded line. It holds for every later upload, because the export repeats the line each week.
CREATE TABLE erp_private.etims_duplicate_decisions(
 decision_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),run_id uuid NOT NULL REFERENCES erp_private.etims_week_runs,project_id uuid NOT NULL REFERENCES erp_private.projects,client_id uuid NOT NULL REFERENCES erp_private.clients,
 row_id uuid NOT NULL REFERENCES erp_private.workbook_rows,pair_key text NOT NULL,supplier_pin text NOT NULL,invoice_ref text NOT NULL,
 line jsonb NOT NULL CHECK(jsonb_typeof(line)='object'),recorded jsonb NOT NULL CHECK(jsonb_typeof(recorded)='object'),
 decision text NOT NULL CHECK(decision IN('Ignore','Correct','Delete earlier','Not a duplicate')),reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 1000),
 status text NOT NULL CHECK(status IN('Done','Waiting','Approved','Refused')),
 decided_by uuid NOT NULL REFERENCES erp_private.staff_members,decided_at timestamptz NOT NULL DEFAULT now(),
 reviewed_by uuid REFERENCES erp_private.staff_members,reviewed_at timestamptz,review_note text,sole_practitioner boolean NOT NULL DEFAULT false,
 from_batch_id uuid REFERENCES erp_private.workbook_batches,archived_batch_id uuid REFERENCES erp_private.workbook_batches,
 CHECK((status IN('Approved','Refused'))=(reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)),
 CHECK(reviewed_by IS NULL OR reviewed_by<>decided_by OR (sole_practitioner AND length(btrim(coalesce(review_note,'')))>=10)));
CREATE UNIQUE INDEX etims_duplicate_one_decision ON erp_private.etims_duplicate_decisions(client_id,pair_key) WHERE status<>'Refused';
CREATE INDEX etims_duplicate_project_idx ON erp_private.etims_duplicate_decisions(project_id,status);
CREATE INDEX etims_duplicate_run_idx ON erp_private.etims_duplicate_decisions(run_id);
CREATE INDEX etims_duplicate_row_idx ON erp_private.etims_duplicate_decisions(row_id);
CREATE INDEX etims_duplicate_decided_idx ON erp_private.etims_duplicate_decisions(decided_by);
CREATE INDEX etims_duplicate_reviewed_idx ON erp_private.etims_duplicate_decisions(reviewed_by) WHERE reviewed_by IS NOT NULL;
CREATE INDEX etims_duplicate_from_idx ON erp_private.etims_duplicate_decisions(from_batch_id) WHERE from_batch_id IS NOT NULL;
CREATE INDEX etims_duplicate_archived_idx ON erp_private.etims_duplicate_decisions(archived_batch_id) WHERE archived_batch_id IS NOT NULL;
DO $$ DECLARE t text; k text; BEGIN
 FOR t,k IN VALUES('etims_week_runs','run_id'),('etims_week_events','event_id'),('etims_duplicate_decisions','decision_id') LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);EXECUTE format('GRANT SELECT ON erp_private.%I TO erp_api',t);
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
  EXECUTE format('CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.log_change(%L)',t,k);
 END LOOP;
END $$;
CREATE POLICY etims_runs_read ON erp_private.etims_week_runs FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id));
CREATE POLICY etims_events_read ON erp_private.etims_week_events FOR SELECT TO erp_api USING(EXISTS(SELECT 1 FROM erp_private.etims_week_runs r WHERE r.run_id=etims_week_events.run_id));
CREATE POLICY etims_decisions_read ON erp_private.etims_duplicate_decisions FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id));

-- The week or month-end close a task stands for, and whether purchases can still be added in it.
CREATE FUNCTION erp_private.etims_window(p_task uuid) RETURNS TABLE(project_id uuid,work_period_id uuid,kind text,week_no smallint,starts date,ends date,month_start date,month_end date,open boolean,why text,alone boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT w.project_id,w.work_period_id,q.kind,q.week_no,q.starts,q.ends,w.starts_on,w.ends_on,q.why IS NULL AND NOT erp_private.month_closed(w.work_period_id),
  coalesce(q.why,CASE WHEN erp_private.month_closed(w.work_period_id) THEN 'The return is filed, so this month is locked.' END),
  erp_private.month_alone((erp_private.actor()).staff_id,(SELECT handling_firm_id FROM erp_private.projects p WHERE p.project_id=w.project_id))
 FROM (SELECT x.work_period_id,'Week'::text kind,x.week_no,x.window_start starts,x.window_end ends,
   CASE WHEN x.status IN('Submitted','Cleared') THEN 'This week is '||lower(x.status)||'. Use the week that is open now: late invoices are picked up there.'
    WHEN x.week_no>1 AND NOT EXISTS(SELECT 1 FROM erp_private.work_period_weeks y WHERE y.work_period_id=x.work_period_id AND y.week_no=x.week_no-1 AND y.status='Cleared') THEN 'This week opens after week '||(x.week_no-1)||' is cleared.' END why
   FROM erp_private.work_period_weeks x WHERE x.task_id=p_task
  UNION ALL SELECT c.work_period_id,'Close',NULL,k.starts_on,k.ends_on,CASE WHEN c.status IN('Submitted','Checked','Closed') THEN 'The month-end close is '||lower(c.status)||'.' END
   FROM erp_private.month_closes c JOIN erp_private.project_work_periods k USING(work_period_id) WHERE c.task_id=p_task) q
 JOIN erp_private.project_work_periods w USING(work_period_id)
 WHERE (erp_private.actor()).staff_id IS NOT NULL AND (erp_private.actor()).category_code<>'INTERN' AND erp_private.project_allowed(w.project_id)
$$;
CREATE FUNCTION erp_private.etims_event(p_run uuid,p_event text,p_details jsonb,p_reason text DEFAULT NULL) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 INSERT INTO erp_private.etims_week_events(run_id,event,details,reason,actor_id) VALUES(p_run,p_event,p_details,p_reason,(erp_private.actor()).staff_id)
$$;
-- Keeps the file against the week. The same file opened again keeps its first record and logs a fresh comparison only when the result changed.
CREATE FUNCTION erp_private.etims_week_record(p_task uuid,p_document uuid,p_from date,p_to date,p_counts jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE w record; d erp_private.documents; r uuid; latest jsonb; flagged int;
BEGIN
 SELECT * INTO w FROM erp_private.etims_window(p_task);
 IF w.project_id IS NULL THEN RAISE EXCEPTION 'This week is unavailable to your account.' USING ERRCODE='42501'; END IF;
 SELECT * INTO d FROM erp_private.documents WHERE document_id=p_document AND project_id=w.project_id AND deleted_at IS NULL AND archived_at IS NULL;
 IF d.document_id IS NULL THEN RAISE EXCEPTION 'Upload the eTIMS export in this client''s week first.' USING ERRCODE='42501'; END IF;
 INSERT INTO erp_private.etims_week_runs(project_id,task_id,document_id,source_hash,window_start,window_end,file_from,file_to,counts,uploaded_by)
  VALUES(w.project_id,p_task,p_document,d.sha256,w.starts,w.ends,p_from,p_to,p_counts,(erp_private.actor()).staff_id) ON CONFLICT(task_id,document_id) DO NOTHING RETURNING run_id INTO r;
 IF r IS NOT NULL THEN PERFORM erp_private.etims_event(r,'RAW_ETIMS_UPLOADED',jsonb_build_object('file',d.file_name,'sha256',d.sha256,'from',p_from,'to',p_to));
 ELSE SELECT run_id INTO STRICT r FROM erp_private.etims_week_runs WHERE task_id=p_task AND document_id=p_document; END IF;
 SELECT e.details INTO latest FROM erp_private.etims_week_events e WHERE e.run_id=r AND e.event='COVERAGE_COMPARED' ORDER BY e.event_id DESC LIMIT 1;
 IF latest IS DISTINCT FROM p_counts THEN
  PERFORM erp_private.etims_event(r,'COVERAGE_COMPARED',p_counts);
  flagged:=coalesce((p_counts->>'CHANGED')::int,0)+coalesce((p_counts->>'SAME_NUMBER')::int,0)+coalesce((p_counts->>'OTHER_CLIENT')::int,0);
  IF flagged>0 THEN PERFORM erp_private.etims_event(r,'DUPLICATE_FLAGGED',jsonb_build_object('lines',flagged)); END IF;
 END IF;
 RETURN r;
END $$;
CREATE FUNCTION erp_private.etims_week_log(p_run uuid,p_event text,p_details jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r erp_private.etims_week_runs;
BEGIN
 SELECT * INTO r FROM erp_private.etims_week_runs WHERE run_id=p_run;
 IF r.run_id IS NULL OR NOT EXISTS(SELECT 1 FROM erp_private.etims_window(r.task_id)) THEN RAISE EXCEPTION 'This week is unavailable to your account.' USING ERRCODE='42501'; END IF;
 IF p_event NOT IN('UNUPDATED_TEMPLATE_DOWNLOADED','FILLED_TEMPLATE_UPLOADED') THEN RAISE EXCEPTION 'Unknown step.' USING ERRCODE='22023'; END IF;
 IF p_event='FILLED_TEMPLATE_UPLOADED' AND NOT EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=(p_details->>'document_id')::uuid AND d.project_id=r.project_id AND d.deleted_at IS NULL) THEN RAISE EXCEPTION 'Upload the filled template in this client''s week.' USING ERRCODE='42501'; END IF;
 PERFORM erp_private.etims_event(p_run,p_event,p_details);
END $$;

-- Where a recorded line has got to. It decides what staff may still do with it.
CREATE FUNCTION erp_private.purchase_line_state(p_row uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE
  WHEN b.archived_at IS NOT NULL THEN 'Archived'
  WHEN r.is_split_parent OR r.parent_row_id IS NOT NULL THEN 'Split'
  WHEN EXISTS(SELECT 1 FROM erp_private.ledger_sources s JOIN erp_private.ledger_journals j USING(journal_id) WHERE s.source_kind='Workbook row' AND s.source_key=r.row_id::text AND j.status='Posted'
    AND NOT EXISTS(SELECT 1 FROM erp_private.ledger_journals x WHERE x.reversal_of=j.journal_id AND x.status='Posted')) THEN 'Posted'
  WHEN EXISTS(SELECT 1 FROM erp_private.ledger_sources s JOIN erp_private.ledger_journals j USING(journal_id) WHERE s.source_kind='Workbook row' AND s.source_key=r.row_id::text AND j.status<>'Posted') THEN 'In a journal'
  WHEN NOT erp_private.tax_period_open(r.project_id,b.period_start,b.period_end) THEN 'Return submitted'
  WHEN EXISTS(SELECT 1 FROM erp_private.withholding_lines h WHERE h.row_id=r.row_id AND h.status='Active') OR EXISTS(SELECT 1 FROM erp_private.ledger_assets g WHERE g.source_row_id=r.row_id)
    OR EXISTS(SELECT 1 FROM erp_private.ppe_assets g WHERE g.source_row_id=r.row_id AND g.status NOT IN('Superseded','Ended')) OR EXISTS(SELECT 1 FROM erp_private.prior_period_adjustments g WHERE g.row_id=r.row_id AND g.status<>'REJECTED') THEN 'Used elsewhere'
  WHEN EXISTS(SELECT 1 FROM erp_private.tax_row_reviews v WHERE v.row_id=r.row_id AND v.decision IN('Eligible','Excluded','Confirmed')) THEN 'Reviewed'
  WHEN EXISTS(SELECT 1 FROM erp_private.work_period_weeks x JOIN erp_private.project_work_periods k USING(work_period_id) WHERE k.project_id=r.project_id AND x.status IN('Submitted','Cleared') AND coalesce(nullif(r.normalized->>'date',''),b.period_start::text) BETWEEN x.window_start::text AND x.window_end::text)
    OR EXISTS(SELECT 1 FROM erp_private.month_closes c JOIN erp_private.project_work_periods k USING(work_period_id) WHERE k.project_id=r.project_id AND c.status IN('Submitted','Checked','Closed') AND coalesce(nullif(r.normalized->>'date',''),b.period_start::text) BETWEEN k.starts_on::text AND k.ends_on::text) THEN 'Week confirmed'
  ELSE 'Open' END
 FROM erp_private.workbook_rows r JOIN erp_private.workbook_batches b USING(batch_id) WHERE r.row_id=p_row AND erp_private.project_allowed(r.project_id)
$$;
CREATE FUNCTION erp_private.purchase_line_refusal(p_state text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE p_state WHEN 'Posted' THEN 'The earlier line is posted. A posted line is never changed: reverse its journal first, then correct the line.' WHEN 'In a journal' THEN 'The earlier line is in a journal that is not posted. Return or remove that journal first.'
  WHEN 'Return submitted' THEN 'The return for the earlier line is submitted or filed. It needs an amended return.' WHEN 'Split' THEN 'The earlier line was split. Undo the split first.' WHEN 'Used elsewhere' THEN 'The earlier line is used by an asset, a withholding tax or a prior-period record. Correct that record first.'
  WHEN 'Archived' THEN 'The earlier line was already removed. Check the file again.' ELSE 'The earlier line cannot be changed here.' END
$$;
-- Moves one line, unchanged, into an archived batch of its own. Every screen and total already leaves archived batches out.
CREATE FUNCTION erp_private.etims_archive_line(p_decision uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d erp_private.etims_duplicate_decisions; b erp_private.workbook_batches; n uuid:=gen_random_uuid(); me uuid:=(erp_private.actor()).staff_id;
BEGIN
 SELECT * INTO STRICT d FROM erp_private.etims_duplicate_decisions WHERE decision_id=p_decision;
 SELECT k.* INTO STRICT b FROM erp_private.workbook_batches k JOIN erp_private.workbook_rows r USING(batch_id) WHERE r.row_id=d.row_id;
 INSERT INTO erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by,archived_at,archived_by,archive_reason)
  VALUES(n,b.project_id,b.document_id,b.sheet_name,b.header_row,b.dataset,b.period_start,b.period_end,b.column_map,1,1,0,0,b.uploaded_by,now(),me,left('eTIMS duplicate check: '||d.reason,1000));
 UPDATE erp_private.etims_duplicate_decisions SET from_batch_id=b.batch_id,archived_batch_id=n WHERE decision_id=p_decision;
 UPDATE erp_private.workbook_rows SET batch_id=n WHERE row_id=d.row_id;
END $$;
CREATE OR REPLACE FUNCTION erp_private.workbook_row_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE permitted text[] := ARRAY['route','category_code','narration','asset_details','review_details','revision','updated_at','account_code','account_name','catalog_version','first_use_status','first_use_date','is_split_parent'];
BEGIN
 IF OLD.is_split_parent THEN RAISE EXCEPTION 'Split source is retained unchanged' USING ERRCODE='23514'; END IF;
 IF current_user='postgres' AND current_setting('pcl.purchase_credit_vat_row',true)=OLD.row_id::text
    AND OLD.normalized->>'vat' IS NULL AND NEW.normalized->>'vat' IS NOT NULL
    AND (NEW.normalized-ARRAY['vat','gross','calculated_gross','vat_basis','vat_correction']) = (OLD.normalized-ARRAY['vat','gross','calculated_gross','vat_basis','vat_correction']) THEN
   permitted:=array_append(permitted,'normalized');
 END IF;
 -- The one move allowed: into the archived batch of a recorded eTIMS duplicate decision about this line.
 IF current_user='postgres' AND NEW.batch_id<>OLD.batch_id AND EXISTS(SELECT 1 FROM erp_private.etims_duplicate_decisions d JOIN erp_private.workbook_batches b ON b.batch_id=d.archived_batch_id
    WHERE d.row_id=OLD.row_id AND d.from_batch_id=OLD.batch_id AND d.archived_batch_id=NEW.batch_id AND b.archived_at IS NOT NULL) THEN
   permitted:=array_append(permitted,'batch_id');
 END IF;
 IF (to_jsonb(NEW)-permitted) IS DISTINCT FROM (to_jsonb(OLD)-permitted) THEN
   RAISE EXCEPTION 'Imported source rows are immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;$$;

-- A reversed posting no longer holds the line in place. Its account and route still cannot change; only the move above is let through.
CREATE OR REPLACE FUNCTION erp_private.posted_source_mapping_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM erp_private.ledger_sources s JOIN erp_private.ledger_journals j USING(journal_id) WHERE s.source_kind='Workbook row' AND s.source_key=OLD.row_id::text AND j.status='Posted'
   AND NOT (NEW.batch_id<>OLD.batch_id AND (NEW.route,NEW.category_code,NEW.account_code) IS NOT DISTINCT FROM (OLD.route,OLD.category_code,OLD.account_code)
    AND EXISTS(SELECT 1 FROM erp_private.ledger_journals x WHERE x.reversal_of=j.journal_id AND x.status='Posted'))) THEN RAISE EXCEPTION 'Posted source classification is retained. Use a ledger reversal and controlled correction.';END IF;
 IF NEW.dataset='Non-eTIMS' AND NEW.account_code IS NOT NULL AND (NEW.route<>2 OR NEW.account_code<'51000' OR NEW.account_code>='67000' OR NEW.account_code BETWEEN '60000' AND '60170') THEN RAISE EXCEPTION 'Specific non-eTIMS operating expenditure cannot enter stock, PPE, payroll or depreciation';END IF;
 RETURN NEW;
END;$$;

CREATE FUNCTION erp_private.etims_duplicate_decide(p_run uuid,p_row uuid,p_key text,p_line jsonb,p_recorded jsonb,p_decision text,p_reason text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r erp_private.etims_week_runs; w record; t erp_private.workbook_rows; state text; result text; did uuid; note jsonb;
BEGIN
 SELECT * INTO r FROM erp_private.etims_week_runs WHERE run_id=p_run;
 SELECT * INTO w FROM erp_private.etims_window(r.task_id);
 IF w.project_id IS NULL THEN RAISE EXCEPTION 'This week is unavailable to your account.' USING ERRCODE='42501'; END IF;
 IF NOT w.open THEN RAISE EXCEPTION '%',w.why USING ERRCODE='23514'; END IF;
 IF length(btrim(coalesce(p_reason,'')))<10 THEN RAISE EXCEPTION 'Give the reason (at least 10 characters).' USING ERRCODE='23514'; END IF;
 SELECT * INTO t FROM erp_private.workbook_rows WHERE row_id=p_row FOR UPDATE;
 IF t.row_id IS NULL OR NOT erp_private.project_allowed(t.project_id) OR t.client_id<>(SELECT client_id FROM erp_private.projects WHERE project_id=r.project_id) THEN RAISE EXCEPTION 'The recorded line is unavailable to your account.' USING ERRCODE='42501'; END IF;
 IF p_decision IN('Correct','Delete earlier') THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(t.project_id||':tax',0));
  state:=erp_private.purchase_line_state(p_row);
  IF state NOT IN('Open','Reviewed','Week confirmed') THEN RAISE EXCEPTION '%',erp_private.purchase_line_refusal(state) USING ERRCODE='23514'; END IF;
  IF p_decision='Delete earlier' AND state<>'Open' THEN RAISE EXCEPTION 'The earlier line was already confirmed, so it cannot be deleted. Choose Correct: a reviewer approves it.' USING ERRCODE='23514'; END IF;
 END IF;
 -- The same number from another supplier needs only the reason. The same supplier and number twice needs a second person.
 result:=CASE WHEN p_decision='Correct' OR (p_decision='Not a duplicate' AND upper(btrim(coalesce(t.normalized->>'party_pin','')))=p_line->>'pin') THEN 'Waiting' ELSE 'Done' END;
 IF EXISTS(SELECT 1 FROM erp_private.etims_duplicate_decisions WHERE client_id=t.client_id AND pair_key=p_key AND status<>'Refused') THEN RAISE EXCEPTION 'This line was already decided. Check the file again.' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.etims_duplicate_decisions(run_id,project_id,client_id,row_id,pair_key,supplier_pin,invoice_ref,line,recorded,decision,reason,status,decided_by)
  VALUES(p_run,r.project_id,t.client_id,p_row,p_key,p_line->>'pin',p_line->>'invoice',p_line,p_recorded||jsonb_build_object('state',state),p_decision,btrim(p_reason),result,(erp_private.actor()).staff_id) RETURNING decision_id INTO did;
 IF p_decision='Delete earlier' THEN PERFORM erp_private.etims_archive_line(did); END IF;
 note:=jsonb_build_object('decision_id',did,'supplier_pin',p_line->>'pin','invoice',p_line->>'invoice');
 PERFORM erp_private.etims_event(p_run,CASE p_decision WHEN 'Ignore' THEN 'DUPLICATE_IGNORED' WHEN 'Delete earlier' THEN 'DUPLICATE_DELETED' WHEN 'Correct' THEN 'DUPLICATE_CORRECTION_REQUESTED' ELSE CASE result WHEN 'Waiting' THEN 'DUPLICATE_KEEP_REQUESTED' ELSE 'DUPLICATE_KEPT' END END,note,btrim(p_reason));
 RETURN result;
END $$;
CREATE FUNCTION erp_private.etims_duplicate_review(p_decision uuid,p_approve boolean,p_note text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d erp_private.etims_duplicate_decisions; a erp_private.staff_members:=erp_private.month_lead(); alone boolean:=false; state text;
BEGIN
 SELECT * INTO d FROM erp_private.etims_duplicate_decisions WHERE decision_id=p_decision FOR UPDATE;
 IF d.decision_id IS NULL OR NOT erp_private.project_allowed(d.project_id) THEN RAISE EXCEPTION 'This request is unavailable to your account.' USING ERRCODE='42501'; END IF;
 IF d.status<>'Waiting' THEN RAISE EXCEPTION 'This request was already decided.' USING ERRCODE='23514'; END IF;
 IF p_approve IS NULL THEN RAISE EXCEPTION 'Choose approve or refuse.' USING ERRCODE='23514'; END IF;
 IF a.staff_id=d.decided_by THEN
  alone:=erp_private.month_alone(a.staff_id,(SELECT handling_firm_id FROM erp_private.projects WHERE project_id=d.project_id));
  IF NOT alone THEN RAISE EXCEPTION 'A different Supervisor, Manager or Partner decides this request.' USING ERRCODE='42501'; END IF;
 END IF;
 IF (alone OR NOT p_approve) AND length(btrim(coalesce(p_note,'')))<10 THEN RAISE EXCEPTION 'Give the reason (at least 10 characters).' USING ERRCODE='23514'; END IF;
 IF p_approve AND d.decision='Correct' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended((SELECT project_id FROM erp_private.workbook_rows WHERE row_id=d.row_id)||':tax',0));
  state:=erp_private.purchase_line_state(d.row_id);
  IF state IS NULL OR state NOT IN('Open','Reviewed','Week confirmed') THEN RAISE EXCEPTION '%',erp_private.purchase_line_refusal(state) USING ERRCODE='23514'; END IF;
 END IF;
 UPDATE erp_private.etims_duplicate_decisions SET status=CASE WHEN p_approve THEN 'Approved' ELSE 'Refused' END,reviewed_by=a.staff_id,reviewed_at=now(),review_note=nullif(btrim(coalesce(p_note,'')),''),sole_practitioner=alone WHERE decision_id=p_decision;
 IF p_approve AND d.decision='Correct' THEN PERFORM erp_private.etims_archive_line(p_decision); END IF;
 PERFORM erp_private.etims_event(d.run_id,CASE WHEN NOT p_approve THEN 'DUPLICATE_REFUSED' WHEN d.decision='Correct' THEN 'DUPLICATE_CORRECTED' ELSE 'DUPLICATE_KEPT' END,jsonb_build_object('decision_id',d.decision_id,'supplier_pin',d.supplier_pin,'invoice',d.invoice_ref),nullif(btrim(coalesce(p_note,'')),''));
 RETURN CASE WHEN p_approve THEN 'Approved' ELSE 'Refused' END;
END $$;

CREATE OR REPLACE FUNCTION erp_private.month_week_items(p_task uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE x erp_private.work_period_weeks; f jsonb; g jsonb; project uuid;
BEGIN
 SELECT * INTO x FROM erp_private.work_period_weeks WHERE task_id=p_task;
 SELECT w.project_id INTO project FROM erp_private.project_work_periods w WHERE w.work_period_id=x.work_period_id;
 f:=erp_private.month_source_facts(project,x.window_start,x.window_end);
 -- Counted from the first day of the month: an invoice of an earlier week that reached eTIMS late is mapped and confirmed in the week that is open now.
 g:=erp_private.month_source_facts(project,date_trunc('month',x.window_start)::date,x.window_end);
 RETURN jsonb_build_array(
  erp_private.month_item('sales',CASE WHEN f->'declared' ? 'sales' AND (f->>'sales_rows')::int+(f->>'sales_in')::int=0 THEN 'Declared: nothing to report' ELSE 'Sales are in for this week' END,
   ARRAY[CASE WHEN (f->>'sales_rows')::int+(f->>'sales_in')::int=0 AND NOT f->'declared' ? 'sales' THEN 'no sales are in for this week' END]),
  erp_private.month_item('purchases',CASE WHEN (f->>'cost_rows')::int=0 THEN 'Declared: nothing to report' ELSE (f->>'cost_rows')||' purchase or expense line(s) in' END,
   ARRAY[CASE WHEN (f->>'cost_rows')::int=0 AND NOT f->'declared' ? 'purchases' THEN 'no purchase or expense is dated in this week' END]),
  erp_private.month_item('bank',CASE WHEN (f->>'bank_rows')::int+(f->>'bank_statements')::int=0 THEN 'Declared: nothing to report' ELSE (f->>'bank_rows')||' statement line(s) in' END,
   ARRAY[CASE WHEN (f->>'bank_rows')::int+(f->>'bank_statements')::int=0 AND NOT f->'declared' ? 'bank' THEN 'no bank statement covers this week' END]),
  erp_private.month_stopping(erp_private.month_item('mapping','Every line in has its account',
   ARRAY[CASE WHEN (g->>'unmapped')::int>0 THEN (g->>'unmapped')||' purchase or expense line(s) not mapped' END,CASE WHEN (f->>'bank_unmapped')::int>0 THEN (f->>'bank_unmapped')||' bank line(s) not mapped' END]),(g->>'unmapped')::int>0),
  erp_private.month_stopping(erp_private.month_item('review','Nothing is waiting for review or VAT confirmation',
   ARRAY[CASE WHEN (f->>'sales_open')::int>0 THEN (f->>'sales_open')||' sales summary(ies) not approved' END,CASE WHEN (f->>'payroll_open')::int>0 THEN (f->>'payroll_open')||' payroll(s) not approved' END,
    CASE WHEN (g->>'vat_open')::int>0 THEN (g->>'vat_open')||' line(s) with VAT not confirmed' END]),(g->>'vat_open')::int>0),
  erp_private.month_item('reporting','Everything in is posted, so the reports show it',
   ARRAY[CASE WHEN (f->>'cost_unposted')::int>0 THEN (f->>'cost_unposted')||' mapped line(s) not in a posted journal' END,CASE WHEN (f->>'imports_unposted')::int>0 THEN (f->>'imports_unposted')||' approved sales or payroll summary(ies) not posted' END,
    CASE WHEN (f->>'journals_waiting')::int>0 THEN (f->>'journals_waiting')||' journal(s) waiting to be posted' END]));
END $$;

REVOKE ALL ON FUNCTION erp_private.etims_window(uuid),erp_private.etims_event(uuid,text,jsonb,text),erp_private.etims_week_record(uuid,uuid,date,date,jsonb),erp_private.etims_week_log(uuid,text,jsonb),erp_private.purchase_line_state(uuid),erp_private.purchase_line_refusal(text),erp_private.etims_archive_line(uuid),erp_private.etims_duplicate_decide(uuid,uuid,text,jsonb,jsonb,text,text),erp_private.etims_duplicate_review(uuid,boolean,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.etims_window(uuid),erp_private.etims_week_record(uuid,uuid,date,date,jsonb),erp_private.etims_week_log(uuid,text,jsonb),erp_private.purchase_line_state(uuid),erp_private.etims_duplicate_decide(uuid,uuid,text,jsonb,jsonb,text,text),erp_private.etims_duplicate_review(uuid,boolean,text) TO erp_api;
