-- Weekly work, version 2 (person, 28 Dec 2026, 13:01 to 13:28 EAT).
-- 1. A week closes by itself once its last day has passed and sales and purchases are in, or their absence is recorded. Open exceptions never hold a week.
-- 2. Each exception is one record that keeps its number, first week, age, owner, severity and history. When a week closes, its open exceptions move to the next week, and after week 4 to the month-end close.
-- 3. The month-end close is unchanged and still stops on them. A return for the month is filed only when its exceptions are closed, unless a Partner records a written reason.
-- 4. Where the client confirms each week, a Supervisor or Manager checks a week that closed by itself before it is sent.

-- 1. Weeks -------------------------------------------------------------------------------------------------------------------------------
ALTER TABLE erp_private.work_period_weeks ADD COLUMN auto_closed boolean NOT NULL DEFAULT false,ADD COLUMN checked_by uuid REFERENCES erp_private.staff_members,ADD COLUMN checked_at timestamptz,
 ADD CONSTRAINT week_check_whole CHECK((checked_by IS NULL)=(checked_at IS NULL) AND (checked_at IS NULL OR status='Cleared')),
 ADD CONSTRAINT week_auto_checked_before_sending CHECK(NOT auto_closed OR sent_at IS NULL OR checked_at IS NOT NULL);
CREATE INDEX work_period_weeks_checked_by_idx ON erp_private.work_period_weeks(checked_by) WHERE checked_by IS NOT NULL;
ALTER TABLE erp_private.work_period_weeks DROP CONSTRAINT week_cleared_by_another;
ALTER TABLE erp_private.work_period_weeks ADD CONSTRAINT week_cleared_by_another CHECK(status<>'Cleared' OR (auto_closed AND cleared_by IS NULL AND facts IS NOT NULL)
 OR (NOT auto_closed AND cleared_by IS NOT NULL AND submitted_by IS NOT NULL AND (cleared_by<>submitted_by OR self_clear_reason IS NOT NULL)));

CREATE OR REPLACE FUNCTION erp_private.week_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t erp_private.tasks; sent text[]:=ARRAY['sent_at','sent_by','sent_channel','sent_to','sent_text']; checked text[]:=ARRAY['checked_at','checked_by'];
BEGIN
 IF TG_OP='INSERT' THEN RETURN NEW; END IF;
 IF (NEW.task_id,NEW.work_period_id,NEW.week_no,NEW.window_start,NEW.window_end) IS DISTINCT FROM (OLD.task_id,OLD.work_period_id,OLD.week_no,OLD.window_start,OLD.window_end) THEN RAISE EXCEPTION 'A weekly task cannot be moved.' USING ERRCODE='23514'; END IF;
 -- A cleared week changes only to record its check, and to record that it was sent to the client. Each happens once.
 IF OLD.status='Cleared' AND OLD.sent_at IS NULL AND NEW.sent_at IS NOT NULL AND to_jsonb(NEW)-sent=to_jsonb(OLD)-sent THEN RETURN NEW; END IF;
 IF OLD.status='Cleared' AND OLD.checked_at IS NULL AND NEW.checked_at IS NOT NULL AND to_jsonb(NEW)-checked=to_jsonb(OLD)-checked THEN RETURN NEW; END IF;
 IF OLD.status='Cleared' THEN RAISE EXCEPTION 'A cleared week is final.' USING ERRCODE='23514'; END IF;
 IF NEW.status IS DISTINCT FROM OLD.status AND NOT ((OLD.status,NEW.status) IN(('Open','Submitted'),('Returned','Submitted'),('Submitted','Cleared'),('Submitted','Returned')) OR (NEW.auto_closed AND OLD.status='Open' AND NEW.status='Cleared')) THEN RAISE EXCEPTION 'That change of status is not allowed.' USING ERRCODE='23514'; END IF;
 IF NEW.status IS DISTINCT FROM OLD.status AND (NEW.status='Submitted' OR NEW.status='Cleared' AND NEW.auto_closed) AND NEW.week_no>1 AND NOT EXISTS(SELECT 1 FROM erp_private.work_period_weeks p WHERE p.work_period_id=NEW.work_period_id AND p.week_no=NEW.week_no-1 AND p.status='Cleared') THEN
  RAISE EXCEPTION 'Week % opens after week % is closed.',NEW.week_no,NEW.week_no-1 USING ERRCODE='23514'; END IF;
 IF NEW.status='Cleared' AND NOT NEW.auto_closed THEN
  SELECT * INTO t FROM erp_private.tasks WHERE task_id=NEW.task_id;
  IF NEW.cleared_by IS NULL OR (NEW.self_clear_reason IS NULL AND (NEW.cleared_by=NEW.submitted_by OR NEW.cleared_by=t.assigned_to)) THEN RAISE EXCEPTION 'A different reviewer must clear the week: not the preparer who submitted it.' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END $$;
-- The two items a week cannot close without. Everything else that is open is an exception and moves on.
CREATE FUNCTION erp_private.month_intake(p_items jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(i ORDER BY n),'[]'::jsonb) FROM jsonb_array_elements(p_items) WITH ORDINALITY q(i,n) WHERE i->>'key' IN('sales','purchases')
$$;

-- 2. The exception register -------------------------------------------------------------------------------------------------------------
-- What is open now for one project between two dates, read from the records. Nothing is typed and nothing is stored here.
-- Severity: Blocking stops posting the line, the close and the filing. Valuation pending stops stock journals and gross profit. Review is settled in the month-end pack.
CREATE FUNCTION erp_private.work_exceptions_now(p_project uuid,p_from date,p_to date) RETURNS TABLE(kind text,source_key text,severity text,on_date date,amount numeric,detail text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH line AS MATERIALIZED (SELECT r.row_id,r.revision,r.client_id,r.dataset,r.route,r.category_code,r.account_code,r.review_details,r.normalized,coalesce(nullif(r.normalized->>'date',''),b.period_start::text) AS at,round(erp_private.risk_amount(r.normalized->>'amount'),2) AS net,
    concat_ws(', ',nullif(btrim(r.normalized->>'party'),''),nullif('invoice '||btrim(coalesce(r.normalized->>'invoice','')),'invoice ')) AS label
   FROM erp_private.workbook_rows r JOIN erp_private.workbook_batches b USING(batch_id)
   WHERE r.project_id=p_project AND b.archived_at IS NULL AND NOT r.is_split_parent AND r.dataset IN('Purchases','Expenditure','Non-eTIMS') AND coalesce(nullif(r.normalized->>'date',''),b.period_start::text) BETWEEN p_from::text AND p_to::text)
 SELECT 'Line not mapped',l.row_id::text,'Blocking',l.at::date,l.net,concat_ws(': ',nullif(l.label,''),coalesce(nullif(l.review_details->'auto_map_note'->>'reason',''),'No account yet.')) FROM line l WHERE l.route IS NULL OR l.category_code IS NULL OR l.account_code IS NULL
 UNION ALL SELECT 'VAT not confirmed',l.row_id::text,'Blocking',l.at::date,l.net,concat_ws(': ',nullif(l.label,''),'The VAT category of this purchase is not confirmed.') FROM line l LEFT JOIN erp_private.tax_row_reviews v ON v.row_id=l.row_id
  WHERE l.dataset='Purchases' AND l.normalized->>'vat_category'='Unconfirmed' AND NOT (v.source_revision IS NOT DISTINCT FROM l.revision AND coalesce(v.decision,'') IN('Eligible','Excluded') AND coalesce(v.vat_rate_key,'')<>'')
 UNION ALL SELECT 'Stock valuation',q.row_id::text,CASE WHEN q.state='Valuation pending' THEN 'Valuation pending' ELSE 'Blocking' END,q.at::date,q.net,concat_ws(': ',nullif(q.label,''),CASE WHEN q.state='Valuation pending' THEN 'The client''s stock method is not set, so this line cannot be posted yet.' ELSE 'The account does not fit the client''s stock method. Map the line again.' END)
  FROM (SELECT l.*,erp_private.line_valuation_state(l.client_id,l.route,l.account_code,l.review_details,l.at::date) AS state FROM line l WHERE l.route=1 AND l.review_details->'valuation_pending'='true'::jsonb) q WHERE q.state IS NOT NULL
 UNION ALL SELECT 'Credit note waiting',q.key,'Blocking',min(q.at),max(q.net),'Credit note waiting for the original invoice number and date.' FROM (SELECT r.raw_values->'_pending_purchase'->>'key' AS key,greatest(b.period_start,p_from) AS at,round(erp_private.risk_amount(r.raw_values->'_pending_purchase'->'match'->>'amount'),2) AS net
   FROM erp_private.workbook_rejections r JOIN erp_private.workbook_batches b USING(batch_id) JOIN erp_private.documents d USING(document_id)
   WHERE b.project_id=p_project AND b.archived_at IS NULL AND d.archived_at IS NULL AND r.raw_values ? '_pending_purchase' AND b.period_start<=p_to AND b.period_end>=p_from
    AND NOT EXISTS(SELECT 1 FROM erp_private.workbook_rows x JOIN erp_private.workbook_batches xb USING(batch_id) WHERE xb.archived_at IS NULL AND x.project_id=p_project AND x.dataset='Purchases' AND x.parent_row_id IS NULL
     AND x.row_key=r.raw_values->'_pending_purchase'->>'key' AND coalesce(x.normalized->>'original_invoice','')<>'' AND coalesce(x.normalized->>'original_invoice_date','')<>'' AND x.normalized @> (r.raw_values->'_pending_purchase'->'match'))) q WHERE q.key IS NOT NULL GROUP BY q.key
 UNION ALL SELECT 'Duplicate waiting',d.decision_id::text,'Blocking',l.at::date,l.net,'Possible duplicate, invoice '||d.invoice_ref||': the decision waits for its review.' FROM erp_private.etims_duplicate_decisions d JOIN line l ON l.row_id=d.row_id WHERE d.project_id=p_project AND d.status='Waiting'
$$;
-- The items people settle at the month end. They are carried and listed, and do not stop a return.
CREATE FUNCTION erp_private.work_reviews_now(p_project uuid,p_from date,p_to date) RETURNS TABLE(kind text,source_key text,severity text,on_date date,amount numeric,detail text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT 'Bank statement missing','bank','Review',p_from,NULL::numeric,'No bank statement of this month is in. The month-end close needs it, or the client''s declaration.'
  WHERE NOT EXISTS(SELECT 1 FROM erp_private.workbook_batches b WHERE b.project_id=p_project AND b.dataset='Bank' AND b.archived_at IS NULL AND b.period_start<=p_to AND b.period_end>=p_from)
   AND NOT EXISTS(SELECT 1 FROM erp_private.source_declarations d WHERE d.project_id=p_project AND d.source_key='bank' AND d.status='Active' AND d.period_month=date_trunc('month',p_from)::date)
 UNION ALL SELECT 'Bank line not mapped',r.row_id::text,'Review',coalesce(nullif(r.normalized->>'date',''),b.period_start::text)::date,NULL,coalesce(nullif(btrim(r.normalized->>'description'),''),'Statement line')||': no account yet.' FROM erp_private.workbook_rows r JOIN erp_private.workbook_batches b USING(batch_id)
  WHERE r.project_id=p_project AND b.archived_at IS NULL AND NOT r.is_split_parent AND r.dataset='Bank' AND r.account_code IS NULL AND coalesce(nullif(r.normalized->>'date',''),b.period_start::text) BETWEEN p_from::text AND p_to::text
 UNION ALL SELECT i.kind||' not approved',i.import_id::text,'Review',greatest(i.starts_on,p_from),NULL,'The '||lower(i.kind)||' summary is '||lower(i.status)||' and waits for approval.' FROM erp_private.period_imports i
  WHERE i.project_id=p_project AND i.kind IN('Sales','Payroll') AND i.status IN('Draft','Submitted','Returned') AND i.starts_on<=p_to AND i.ends_on>=p_from
 UNION ALL SELECT k.kind,'risk:'||k.risk_key,'Review',p_to,NULL,k.detail FROM erp_private.month_risks(p_project,p_from,p_to) k
  WHERE NOT EXISTS(SELECT 1 FROM erp_private.month_risk_reasons x WHERE x.project_id=p_project AND x.month=date_trunc('month',p_from)::date AND x.risk_key=k.risk_key AND x.detail=k.detail)
$$;

CREATE TABLE erp_private.work_exceptions(
 exception_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),exception_no bigint GENERATED ALWAYS AS IDENTITY UNIQUE,work_period_id uuid NOT NULL REFERENCES erp_private.month_work_meta(work_period_id),project_id uuid NOT NULL REFERENCES erp_private.projects,
 kind text NOT NULL,source_key text NOT NULL,severity text NOT NULL CHECK(severity IN('Blocking','Valuation pending','Review')),on_date date NOT NULL,amount numeric(20,2),detail text NOT NULL,
 first_task uuid NOT NULL REFERENCES erp_private.tasks,current_task uuid NOT NULL REFERENCES erp_private.tasks,carried integer NOT NULL DEFAULT 0 CHECK(carried>=0),
 owner_id uuid NOT NULL REFERENCES erp_private.staff_members,status text NOT NULL DEFAULT 'Open' CHECK(status IN('Open','Closed')),opened_at timestamptz NOT NULL DEFAULT now(),closed_at timestamptz,
 UNIQUE(work_period_id,kind,source_key),CHECK((status='Closed')=(closed_at IS NOT NULL)));
CREATE INDEX work_exceptions_project_idx ON erp_private.work_exceptions(project_id,status);
CREATE INDEX work_exceptions_current_idx ON erp_private.work_exceptions(current_task) WHERE status='Open';
CREATE INDEX work_exceptions_first_idx ON erp_private.work_exceptions(first_task);
CREATE INDEX work_exceptions_owner_idx ON erp_private.work_exceptions(owner_id) WHERE status='Open';
CREATE TABLE erp_private.work_exception_events(
 event_no bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,exception_id uuid NOT NULL REFERENCES erp_private.work_exceptions,event text NOT NULL CHECK(event IN('Opened','Carried','Owner','Closed','Reopened')),
 from_task uuid REFERENCES erp_private.tasks,to_task uuid REFERENCES erp_private.tasks,owner_id uuid REFERENCES erp_private.staff_members,actor_id uuid REFERENCES erp_private.staff_members,note text,at timestamptz NOT NULL DEFAULT now());
CREATE INDEX work_exception_events_idx ON erp_private.work_exception_events(exception_id,event_no);
CREATE INDEX work_exception_events_from_idx ON erp_private.work_exception_events(from_task) WHERE from_task IS NOT NULL;
CREATE INDEX work_exception_events_to_idx ON erp_private.work_exception_events(to_task) WHERE to_task IS NOT NULL;
CREATE INDEX work_exception_events_owner_idx ON erp_private.work_exception_events(owner_id) WHERE owner_id IS NOT NULL;
CREATE INDEX work_exception_events_actor_idx ON erp_private.work_exception_events(actor_id) WHERE actor_id IS NOT NULL;
CREATE FUNCTION erp_private.work_exception_event_kept() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ BEGIN RAISE EXCEPTION 'The history of an exception is never changed.' USING ERRCODE='23514'; END $$;
CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON erp_private.work_exception_events FOR EACH ROW EXECUTE FUNCTION erp_private.work_exception_event_kept();
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.work_exceptions FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['work_exceptions','work_exception_events'] LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);EXECUTE format('GRANT SELECT ON erp_private.%I TO erp_api',t);
 END LOOP;
END $$;
CREATE POLICY work_exceptions_read ON erp_private.work_exceptions FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id));
CREATE POLICY work_exception_events_read ON erp_private.work_exception_events FOR SELECT TO erp_api USING(EXISTS(SELECT 1 FROM erp_private.work_exceptions x WHERE x.exception_id=work_exception_events.exception_id AND erp_private.project_allowed(x.project_id)));

-- Where an exception of a date sits: its own week if that is still open, otherwise the first open week after it, otherwise the month-end close.
CREATE FUNCTION erp_private.work_exception_home(p_period uuid,p_on date) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT x.task_id FROM erp_private.work_period_weeks x WHERE x.work_period_id=p_period AND x.status<>'Cleared' AND x.window_end>=p_on ORDER BY x.week_no LIMIT 1),(SELECT c.task_id FROM erp_private.month_closes c WHERE c.work_period_id=p_period))
$$;
-- Brings the register in line with the records: new items open, settled items close, and an item that comes back opens again with its number and history.
CREATE FUNCTION erp_private.work_exceptions_sync(p_period uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE w erp_private.project_work_periods; owner uuid; me uuid:=(erp_private.actor()).staff_id;
BEGIN
 SELECT * INTO w FROM erp_private.project_work_periods WHERE work_period_id=p_period;
 SELECT m.preparer_id INTO owner FROM erp_private.month_work_meta m WHERE m.work_period_id=p_period;
 -- A month opened before month-end closes existed has nowhere to carry to until its missing tasks are added.
 IF owner IS NULL OR NOT EXISTS(SELECT 1 FROM erp_private.month_closes WHERE work_period_id=p_period) THEN RETURN; END IF;
 WITH found AS MATERIALIZED (SELECT * FROM erp_private.work_exceptions_now(w.project_id,w.starts_on,w.ends_on) UNION ALL SELECT * FROM erp_private.work_reviews_now(w.project_id,w.starts_on,w.ends_on)),
 gone AS (UPDATE erp_private.work_exceptions x SET status='Closed',closed_at=now() WHERE x.work_period_id=p_period AND x.status='Open' AND NOT EXISTS(SELECT 1 FROM found f WHERE f.kind=x.kind AND f.source_key=x.source_key) RETURNING x.exception_id,x.current_task),
 homes AS MATERIALIZED (SELECT d.on_date,erp_private.work_exception_home(p_period,d.on_date) AS task FROM (SELECT DISTINCT f.on_date FROM found f) d),
 back AS (UPDATE erp_private.work_exceptions x SET status='Open',closed_at=NULL,severity=f.severity,on_date=f.on_date,amount=f.amount,detail=f.detail,current_task=h.task FROM found f JOIN homes h USING(on_date) WHERE x.work_period_id=p_period AND x.status='Closed' AND f.kind=x.kind AND f.source_key=x.source_key RETURNING x.exception_id,x.current_task),
 same AS (UPDATE erp_private.work_exceptions x SET severity=f.severity,on_date=f.on_date,amount=f.amount,detail=f.detail FROM found f WHERE x.work_period_id=p_period AND x.status='Open' AND f.kind=x.kind AND f.source_key=x.source_key AND (x.severity,x.on_date,x.amount,x.detail) IS DISTINCT FROM (f.severity,f.on_date,f.amount,f.detail) RETURNING 1),
 fresh AS (INSERT INTO erp_private.work_exceptions(work_period_id,project_id,kind,source_key,severity,on_date,amount,detail,first_task,current_task,owner_id)
  SELECT p_period,w.project_id,f.kind,f.source_key,f.severity,f.on_date,f.amount,f.detail,h.task,h.task,owner FROM found f JOIN homes h USING(on_date) WHERE NOT EXISTS(SELECT 1 FROM erp_private.work_exceptions x WHERE x.work_period_id=p_period AND x.kind=f.kind AND x.source_key=f.source_key) ORDER BY f.on_date,f.kind,f.source_key
  RETURNING exception_id,current_task,owner_id)
 INSERT INTO erp_private.work_exception_events(exception_id,event,from_task,to_task,owner_id,actor_id)
  SELECT g.exception_id,'Closed',g.current_task,NULL,NULL::uuid,me FROM gone g UNION ALL SELECT b.exception_id,'Reopened',NULL,b.current_task,NULL,me FROM back b UNION ALL SELECT n.exception_id,'Opened',NULL,n.current_task,n.owner_id,me FROM fresh n;
END $$;
-- The open items of a week that just closed move on. Managers of the client are told once per step when items have been carried twice or more.
CREATE FUNCTION erp_private.work_exceptions_carry(p_period uuid,p_from uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n integer; twice integer; nxt uuid; me uuid:=(erp_private.actor()).staff_id; x erp_private.work_period_weeks;
BEGIN
 SELECT * INTO x FROM erp_private.work_period_weeks WHERE task_id=p_from;
 nxt:=erp_private.work_exception_home(p_period,x.window_end+1);
 IF nxt IS NULL THEN RETURN 0; END IF;
 WITH moved AS (UPDATE erp_private.work_exceptions e SET current_task=nxt,carried=carried+1 WHERE e.work_period_id=p_period AND e.status='Open' AND e.current_task=p_from RETURNING e.exception_id,e.carried),
 told AS (INSERT INTO erp_private.work_exception_events(exception_id,event,from_task,to_task,actor_id) SELECT m.exception_id,'Carried',p_from,nxt,me FROM moved m RETURNING 1)
 SELECT count(*),count(*) FILTER(WHERE carried>=2) INTO n,twice FROM moved;
 IF twice>0 THEN
  INSERT INTO erp_private.notifications(recipient_id,task_id,message,event_key)
   SELECT s.staff_id,nxt,c.company_name||': '||twice||' exception(s) have now been carried forward twice or more. Open Monthly work, Exceptions.','exceptions-carried:'||p_from||':'||s.staff_id
   FROM erp_private.projects p JOIN erp_private.clients c USING(client_id) JOIN LATERAL (SELECT a.staff_id FROM erp_private.project_assignments a WHERE a.project_id=p.project_id AND a.deleted_at IS NULL UNION SELECT p.owner_staff_id UNION SELECT c.owner_staff_id) q ON true
   JOIN erp_private.staff_members s ON s.staff_id=q.staff_id AND s.category_code='MANAGER' AND s.access_status='Active' AND s.deleted_at IS NULL
   WHERE p.project_id=(SELECT w.project_id FROM erp_private.project_work_periods w WHERE w.work_period_id=p_period) ON CONFLICT(event_key) DO NOTHING;
 END IF;
 RETURN n;
END $$;

-- 3. Closing weeks by themselves --------------------------------------------------------------------------------------------------------
-- A week a reviewer returned goes back to a person: it is cleared by hand after it is submitted again.
CREATE FUNCTION erp_private.month_weeks_auto(p_period uuid,p_today date DEFAULT NULL) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE x erp_private.work_period_weeks; items jsonb; n integer:=0; today date:=coalesce(p_today,(now() AT TIME ZONE 'Africa/Nairobi')::date);
BEGIN
 PERFORM 1 FROM erp_private.project_work_periods WHERE work_period_id=p_period FOR UPDATE;
 IF erp_private.month_closed(p_period) THEN RETURN 0; END IF;
 PERFORM erp_private.work_exceptions_sync(p_period);
 FOR x IN SELECT * FROM erp_private.work_period_weeks WHERE work_period_id=p_period ORDER BY week_no FOR UPDATE LOOP
  CONTINUE WHEN x.status='Cleared';
  EXIT WHEN x.status NOT IN('Open','Submitted') OR x.returned_at IS NOT NULL OR today<=x.window_end OR (x.week_no>1 AND NOT EXISTS(SELECT 1 FROM erp_private.work_period_weeks y WHERE y.work_period_id=p_period AND y.week_no=x.week_no-1 AND y.status='Cleared'));
  items:=erp_private.month_week_items(x.task_id);
  EXIT WHEN cardinality(erp_private.month_unexplained(erp_private.month_intake(items),CASE WHEN x.status='Submitted' THEN x.explanations ELSE '{}'::jsonb END))>0;
  UPDATE erp_private.work_period_weeks SET status='Cleared',auto_closed=true,cleared_at=now(),checklist=erp_private.month_ticks(items),facts=items WHERE task_id=x.task_id;
  UPDATE erp_private.tasks SET status='Completed' WHERE task_id=x.task_id;
  PERFORM erp_private.month_event('WEEKLY_CLOSED_BY_NEXUS',x.task_id,erp_private.work_exceptions_carry(p_period,x.task_id)||' exception(s) moved on');
  n:=n+1;
 END LOOP;
 RETURN n;
END $$;
-- Each night, every month whose return is not filed. One month that cannot be processed never stops the others.
CREATE FUNCTION erp_private.month_weeks_run() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r record; n integer:=0;
BEGIN
 FOR r IN SELECT m.work_period_id FROM erp_private.month_work_meta m JOIN erp_private.project_work_periods w USING(work_period_id) JOIN erp_private.projects p USING(project_id)
   WHERE p.deleted_at IS NULL AND p.status<>'Archived' AND w.starts_on<=(now() AT TIME ZONE 'Africa/Nairobi')::date AND NOT erp_private.month_closed(m.work_period_id) ORDER BY m.month_start,m.work_period_id LOOP
  BEGIN n:=n+erp_private.month_weeks_auto(r.work_period_id);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Weeks of one month not processed: %',SQLERRM; END;
 END LOOP;
 RETURN n;
END $$;
SELECT cron.schedule('pcl-weeks-close','20 21 * * *','select erp_private.month_weeks_run();');
-- The same work when somebody opens the month, so nobody waits for the night.
CREATE FUNCTION erp_private.month_weeks_refresh(p_period uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF (erp_private.actor()).staff_id IS NULL OR NOT EXISTS(SELECT 1 FROM erp_private.project_work_periods w JOIN erp_private.month_work_meta m USING(work_period_id) WHERE w.work_period_id=p_period AND erp_private.project_allowed(w.project_id)) THEN RAISE EXCEPTION 'This month is unavailable to your account.' USING ERRCODE='42501'; END IF;
 RETURN erp_private.month_weeks_auto(p_period);
END $$;
CREATE FUNCTION erp_private.work_exception_owner(p_exception uuid,p_owner uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.month_lead(); x erp_private.work_exceptions; pr erp_private.projects;
BEGIN
 SELECT * INTO x FROM erp_private.work_exceptions WHERE exception_id=p_exception FOR UPDATE;
 SELECT * INTO pr FROM erp_private.projects WHERE project_id=x.project_id;
 IF x.exception_id IS NULL OR NOT erp_private.project_allowed(x.project_id) THEN RAISE EXCEPTION 'Choose an exception you can manage.' USING ERRCODE='42501'; END IF;
 IF x.status<>'Open' THEN RAISE EXCEPTION 'This exception is already closed.' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM erp_private.staff_members s JOIN erp_private.staff_firm_access f USING(staff_id) WHERE s.staff_id=p_owner AND s.access_status='Active' AND s.deleted_at IS NULL AND f.firm_id=pr.handling_firm_id AND f.deleted_at IS NULL AND s.category_code IN('ASSISTANT','SUPERVISOR','MANAGER','PARTNER')) THEN RAISE EXCEPTION 'Choose an active member of staff of this firm.' USING ERRCODE='23514'; END IF;
 IF x.owner_id=p_owner THEN RETURN; END IF;
 UPDATE erp_private.work_exceptions SET owner_id=p_owner WHERE exception_id=p_exception;
 INSERT INTO erp_private.work_exception_events(exception_id,event,owner_id,actor_id) VALUES(p_exception,'Owner',p_owner,a.staff_id);
END $$;

-- 4. Submitting, clearing and sending by hand --------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION erp_private.month_week_submit(p_task uuid,p_checklist jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); x erp_private.work_period_weeks; t erp_private.tasks; items jsonb; gaps text[];
BEGIN
 SELECT * INTO x FROM erp_private.work_period_weeks WHERE task_id=p_task FOR UPDATE;
 SELECT * INTO t FROM erp_private.tasks WHERE task_id=p_task;
 IF x.task_id IS NULL OR a.staff_id IS NULL OR t.assigned_to<>a.staff_id THEN RAISE EXCEPTION 'Only the Assistant assigned to this weekly task submits it.' USING ERRCODE='42501'; END IF;
 IF x.status NOT IN('Open','Returned') THEN RAISE EXCEPTION 'This week is already submitted or cleared.' USING ERRCODE='23514'; END IF;
 IF x.week_no>1 AND NOT EXISTS(SELECT 1 FROM erp_private.work_period_weeks y WHERE y.work_period_id=x.work_period_id AND y.week_no=x.week_no-1 AND y.status='Cleared') THEN
  RAISE EXCEPTION 'Week % opens after week % is closed.',x.week_no,x.week_no-1 USING ERRCODE='23514'; END IF;
 items:=erp_private.month_week_items(p_task);gaps:=erp_private.month_unexplained(erp_private.month_intake(items),p_checklist);
 IF cardinality(gaps)>0 THEN RAISE EXCEPTION 'The records do not show these yet. Bring them in, or explain each one (at least 10 characters): %.',array_to_string(gaps,'; ') USING ERRCODE='23514'; END IF;
 UPDATE erp_private.work_period_weeks SET status='Submitted',checklist=erp_private.month_ticks(items),explanations=erp_private.month_kept_answers(items,p_checklist),facts=items,submitted_by=a.staff_id,submitted_at=now(),return_note=NULL WHERE task_id=p_task;
 UPDATE erp_private.tasks SET status='In Review' WHERE task_id=p_task AND status NOT IN('Completed','Cancelled');
 PERFORM erp_private.month_weeks_auto(x.work_period_id);
END $$;
CREATE OR REPLACE FUNCTION erp_private.month_week_clear(p_task uuid,p_clear boolean,p_note text DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); x erp_private.work_period_weeks; w erp_private.project_work_periods; alone boolean; items jsonb; gaps text[]; note text:=NULLIF(btrim(coalesce(p_note,'')),'');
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
  items:=erp_private.month_week_items(p_task);gaps:=erp_private.month_unexplained(erp_private.month_intake(items),x.explanations);
  IF cardinality(gaps)>0 THEN RAISE EXCEPTION 'The records no longer support this week: %. Return it to the preparer.',array_to_string(gaps,'; ') USING ERRCODE='23514'; END IF;
  PERFORM erp_private.work_exceptions_sync(x.work_period_id);
  UPDATE erp_private.work_period_weeks SET status='Cleared',cleared_by=a.staff_id,cleared_at=now(),self_clear_reason=CASE WHEN alone THEN left(note,1000) END WHERE task_id=p_task;
  UPDATE erp_private.tasks SET status='Completed' WHERE task_id=p_task;
  PERFORM erp_private.work_exceptions_carry(x.work_period_id,p_task);
  PERFORM erp_private.month_event('WEEKLY_CLEARED',p_task,note);
  IF alone THEN PERFORM erp_private.month_event('SOLE_PRACTITIONER_SELF_CLEARANCE',p_task,note); END IF;
 ELSE
  UPDATE erp_private.work_period_weeks SET status='Returned',return_note=left(note,1000),returned_by=a.staff_id,returned_at=now() WHERE task_id=p_task;
  UPDATE erp_private.tasks SET status='In Progress' WHERE task_id=p_task;
  PERFORM erp_private.month_event('WEEKLY_RETURNED',p_task,note);
 END IF;
END $$;
-- Before a week that closed by itself goes to the client.
CREATE FUNCTION erp_private.month_week_check(p_task uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); x erp_private.work_period_weeks; pr erp_private.projects; t erp_private.tasks;
BEGIN
 SELECT * INTO x FROM erp_private.work_period_weeks WHERE task_id=p_task FOR UPDATE;
 SELECT * INTO t FROM erp_private.tasks WHERE task_id=p_task;
 SELECT p.* INTO pr FROM erp_private.projects p JOIN erp_private.project_work_periods w USING(project_id) WHERE w.work_period_id=x.work_period_id;
 IF x.task_id IS NULL OR a.staff_id IS NULL OR NOT erp_private.project_allowed(pr.project_id) OR NOT (a.category_code IN('SUPERVISOR','MANAGER') AND a.staff_id IS DISTINCT FROM t.assigned_to OR erp_private.month_alone(a.staff_id,pr.handling_firm_id)) THEN RAISE EXCEPTION 'A Supervisor or a Manager who did not prepare the week checks it.' USING ERRCODE='42501'; END IF;
 IF x.status<>'Cleared' OR NOT x.auto_closed OR x.checked_at IS NOT NULL THEN RAISE EXCEPTION 'This week does not need a check.' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.work_period_weeks SET checked_by=a.staff_id,checked_at=now() WHERE task_id=p_task;
 PERFORM erp_private.month_event('WEEKLY_CHECKED',p_task,NULL);
END $$;
DO $patch$ DECLARE d text; o text; n text; BEGIN
 d:=pg_get_functiondef('erp_private.month_week_sent(uuid,text,text,text)'::regprocedure);
 o:=$q$ IF x.sent_at IS NOT NULL THEN$q$;
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'month_week_sent changed'; END IF;
 EXECUTE replace(d,o,$q$ IF x.auto_closed AND x.checked_at IS NULL THEN RAISE EXCEPTION 'A Supervisor or a Manager checks this week before it is sent to the client.' USING ERRCODE='23514'; END IF;
$q$||o);
 d:=pg_get_functiondef('erp_private.month_overview(uuid)'::regprocedure);
 o:=$q$'self_cleared',x.self_clear_reason IS NOT NULL,$q$;
 n:=o||$q$'auto_closed',x.auto_closed,'checked_at',x.checked_at,'exceptions',(SELECT count(*) FROM erp_private.work_exceptions e WHERE e.current_task=x.task_id AND e.status='Open'),$q$;
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'month_overview changed: week'; END IF;
 d:=replace(d,o,n);
 o:=$q$'extra_tasks',(SELECT count(*)$q$;
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'month_overview changed: month'; END IF;
 EXECUTE replace(d,o,$q$'exceptions',(SELECT count(*) FROM erp_private.work_exceptions e WHERE e.work_period_id=b.work_period_id AND e.status='Open'),$q$||o);
END $patch$;

REVOKE ALL ON FUNCTION erp_private.month_intake(jsonb),erp_private.work_exceptions_now(uuid,date,date),erp_private.work_reviews_now(uuid,date,date),erp_private.work_exception_event_kept(),erp_private.work_exception_home(uuid,date),erp_private.work_exceptions_sync(uuid),erp_private.work_exceptions_carry(uuid,uuid),erp_private.month_weeks_auto(uuid,date),erp_private.month_weeks_run(),erp_private.month_weeks_refresh(uuid),erp_private.work_exception_owner(uuid,uuid),erp_private.month_week_check(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.month_weeks_refresh(uuid),erp_private.work_exception_owner(uuid,uuid),erp_private.month_week_check(uuid) TO erp_api;
