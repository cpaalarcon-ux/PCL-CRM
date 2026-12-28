-- Weeks and months in which a client had no transactions, recorded for many clients at once. One person prepares the list with the reason and who confirmed it,
-- another approves it. A period that has data is left out and listed, when the list is prepared and again when it is approved. An approved month becomes a "nothing to
-- report" declaration; an approved week ticks that week. Nothing is filed: a nil return is still prepared, filed and acknowledged as its own steps.
CREATE TABLE erp_private.no_activity_batches(
 batch_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 15 AND 1000),confirmed_by_name text NOT NULL CHECK(length(btrim(confirmed_by_name)) BETWEEN 3 AND 200),confirmed_on date NOT NULL,
 status text NOT NULL DEFAULT 'Waiting' CHECK(status IN('Waiting','Approved','Returned','Withdrawn')),
 prepared_by uuid NOT NULL REFERENCES erp_private.staff_members,prepared_at timestamptz NOT NULL DEFAULT now(),
 decided_by uuid REFERENCES erp_private.staff_members,decided_at timestamptz,decision_note text,sole_practitioner boolean NOT NULL DEFAULT false,
 CHECK((status='Waiting')=(decided_by IS NULL)),CHECK((decided_by IS NULL)=(decided_at IS NULL)),
 CHECK(status NOT IN('Approved','Returned') OR decided_by<>prepared_by OR (sole_practitioner AND length(btrim(coalesce(decision_note,'')))>=10)));
CREATE INDEX no_activity_batch_prepared_idx ON erp_private.no_activity_batches(prepared_by);
CREATE INDEX no_activity_batch_decided_idx ON erp_private.no_activity_batches(decided_by) WHERE decided_by IS NOT NULL;
CREATE TABLE erp_private.no_activity_lines(
 line_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),batch_id uuid NOT NULL REFERENCES erp_private.no_activity_batches,
 client_id uuid NOT NULL REFERENCES erp_private.clients,project_id uuid NOT NULL REFERENCES erp_private.projects,
 source_key text NOT NULL CHECK(source_key IN('sales','purchases','bank','payroll')),grain text NOT NULL CHECK(grain IN('Week','Month')),starts_on date NOT NULL,ends_on date NOT NULL,
 state text NOT NULL DEFAULT 'Waiting' CHECK(state IN('Waiting','Recorded','Left out','Not approved','Ended')),left_out_reason text,
 declaration_id uuid REFERENCES erp_private.source_declarations,
 ended_by uuid REFERENCES erp_private.staff_members,ended_at timestamptz,ended_reason text,
 CHECK(CASE grain WHEN 'Week' THEN extract(day FROM starts_on) IN(1,8,15,22) AND ends_on=starts_on+6 AND source_key<>'payroll' ELSE extract(day FROM starts_on)=1 AND ends_on=(starts_on+interval '1 month -1 day')::date END),
 CHECK((state='Left out')=(left_out_reason IS NOT NULL)),CHECK((state='Ended')=(ended_by IS NOT NULL AND ended_at IS NOT NULL AND length(btrim(coalesce(ended_reason,'')))>=5)));
CREATE INDEX no_activity_line_batch_idx ON erp_private.no_activity_lines(batch_id);
CREATE INDEX no_activity_line_project_idx ON erp_private.no_activity_lines(project_id,source_key,starts_on);
CREATE INDEX no_activity_line_client_idx ON erp_private.no_activity_lines(client_id);
CREATE INDEX no_activity_line_declaration_idx ON erp_private.no_activity_lines(declaration_id) WHERE declaration_id IS NOT NULL;
CREATE INDEX no_activity_line_ended_idx ON erp_private.no_activity_lines(ended_by) WHERE ended_by IS NOT NULL;
CREATE UNIQUE INDEX no_activity_line_once ON erp_private.no_activity_lines(project_id,source_key,grain,starts_on) WHERE state IN('Waiting','Recorded');

-- Why a period cannot be recorded as having no transactions. Empty when it can. The whole client is checked, because its data can sit in another engagement.
CREATE FUNCTION erp_private.no_activity_refusal(p_project uuid,p_source text,p_from date,p_to date,p_batch uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH c AS (SELECT p.client_id,least((make_date(2025,coalesce(k.year_end_month,12)::int,1)+interval '1 month -1 day')::date,make_date(2025,coalesce(k.year_end_month,12)::int,1)+(coalesce(k.year_end_day,31)::int-1)) AS ye FROM erp_private.projects p JOIN erp_private.clients k USING(client_id) WHERE p.project_id=p_project),
 data AS (SELECT CASE p_source
  WHEN 'bank' THEN EXISTS(SELECT 1 FROM erp_private.workbook_batches b JOIN erp_private.projects q USING(project_id) JOIN c ON c.client_id=q.client_id WHERE b.dataset='Bank' AND b.archived_at IS NULL AND b.period_start<=p_to AND b.period_end>=p_from)
  WHEN 'payroll' THEN EXISTS(SELECT 1 FROM erp_private.period_imports i JOIN c USING(client_id) WHERE i.kind='Payroll' AND i.status NOT IN('Superseded','Discarded') AND i.starts_on<=p_to AND i.ends_on>=p_from)
  ELSE EXISTS(SELECT 1 FROM erp_private.projects q JOIN c ON c.client_id=q.client_id JOIN erp_private.workbook_rows r ON r.project_id=q.project_id JOIN erp_private.workbook_batches b USING(batch_id) WHERE b.archived_at IS NULL AND NOT r.is_split_parent
     AND (p_source='sales' AND r.dataset IN('Sales','POS') OR p_source='purchases' AND r.dataset IN('Purchases','Expenditure','Non-eTIMS')) AND coalesce(nullif(r.normalized->>'date',''),b.period_start::text) BETWEEN p_from::text AND p_to::text)
   OR EXISTS(SELECT 1 FROM erp_private.kra_csv_lines v JOIN erp_private.kra_csv_batches b USING(batch_id) JOIN c ON c.client_id=v.client_id WHERE lower(b.side)=p_source AND v.invoice_date BETWEEN p_from AND p_to AND NOT EXISTS(SELECT 1 FROM erp_private.kra_csv_batches s WHERE s.supersedes_batch_id=b.batch_id))
   OR p_source='sales' AND (EXISTS(SELECT 1 FROM erp_private.period_imports i JOIN c USING(client_id) WHERE i.kind='Sales' AND i.status NOT IN('Superseded','Discarded') AND i.starts_on<=p_to AND i.ends_on>=p_from)
    OR EXISTS(SELECT 1 FROM erp_private.sales_certificate_lines l JOIN erp_private.sales_certificates s USING(certificate_id) JOIN c ON c.client_id=l.client_id WHERE s.status='Active' AND l.sale_date BETWEEN p_from AND p_to)) END AS found)
 SELECT CASE WHEN p_to>=(now() AT TIME ZONE 'Africa/Nairobi')::date THEN 'This period has not ended yet.'
  WHEN p_from<CASE WHEN c.ye>='2025-12-31' THEN '2025-01-01'::date ELSE c.ye+1 END THEN 'Before the first year held in Nexus for this client.'
  WHEN EXISTS(SELECT 1 FROM erp_private.source_declarations d WHERE d.project_id=p_project AND d.source_key=p_source AND d.status='Active' AND d.period_month=date_trunc('month',p_from)::date)
    OR EXISTS(SELECT 1 FROM erp_private.no_activity_lines l WHERE l.project_id=p_project AND l.source_key=p_source AND l.state='Recorded' AND l.grain='Week' AND l.starts_on=p_from AND l.ends_on=p_to) THEN 'Already recorded as no transactions.'
  WHEN EXISTS(SELECT 1 FROM erp_private.no_activity_lines l WHERE l.project_id=p_project AND l.source_key=p_source AND l.state='Waiting' AND l.starts_on=p_from AND l.ends_on=p_to AND l.batch_id IS DISTINCT FROM p_batch) THEN 'Already in a list that waits for approval.'
  WHEN data.found THEN 'Nexus has '||CASE p_source WHEN 'bank' THEN 'a bank statement' WHEN 'payroll' THEN 'a payroll' ELSE p_source END||' for this period.' ELSE '' END FROM c,data
$$;
-- p_lines: [{project_id, source, grain, from, to}]. The answer keeps their order.
CREATE FUNCTION erp_private.no_activity_check(p_lines jsonb) RETURNS TABLE(n bigint,refusal text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT x.n,CASE WHEN erp_private.project_allowed((x.v->>'project_id')::uuid) THEN erp_private.no_activity_refusal((x.v->>'project_id')::uuid,x.v->>'source',(x.v->>'from')::date,(x.v->>'to')::date,NULL) ELSE 'This engagement is unavailable to your account.' END
 FROM jsonb_array_elements(p_lines) WITH ORDINALITY x(v,n) ORDER BY x.n
$$;
CREATE FUNCTION erp_private.no_activity_prepare(p_lines jsonb,p_reason text,p_confirmed_by text,p_confirmed_on date) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); b uuid;
BEGIN
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER','SUPERVISOR','ASSISTANT') THEN RAISE EXCEPTION 'Accounting staff prepare this list.' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_lines)<>'array' OR jsonb_array_length(p_lines) NOT BETWEEN 1 AND 1500 THEN RAISE EXCEPTION 'Choose between 1 and 1,500 client periods at a time.' USING ERRCODE='23514'; END IF;
 IF length(btrim(coalesce(p_reason,'')))<15 THEN RAISE EXCEPTION 'Give the reason in at least 15 characters.' USING ERRCODE='23514'; END IF;
 IF length(btrim(coalesce(p_confirmed_by,'')))<3 THEN RAISE EXCEPTION 'Give the name of the person who confirmed there were no transactions.' USING ERRCODE='23514'; END IF;
 IF p_confirmed_on IS NULL OR p_confirmed_on>(now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'The date of the confirmation cannot be in the future.' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM (SELECT DISTINCT (v->>'project_id')::uuid AS id FROM jsonb_array_elements(p_lines) v) q LEFT JOIN erp_private.projects p ON p.project_id=q.id WHERE p.project_id IS NULL OR p.status<>'Active' OR p.deleted_at IS NOT NULL OR NOT erp_private.project_allowed(q.id)) THEN
  RAISE EXCEPTION 'One of the engagements is not active or is unavailable to your account.' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('no-activity',0));
 INSERT INTO erp_private.no_activity_batches(reason,confirmed_by_name,confirmed_on,prepared_by) VALUES(btrim(p_reason),btrim(p_confirmed_by),p_confirmed_on,a.staff_id) RETURNING batch_id INTO b;
 INSERT INTO erp_private.no_activity_lines(batch_id,client_id,project_id,source_key,grain,starts_on,ends_on,state,left_out_reason)
  SELECT b,p.client_id,p.project_id,x.source,x.grain,x.f,x.t,CASE WHEN r.why='' THEN 'Waiting' ELSE 'Left out' END,nullif(r.why,'')
  FROM (SELECT DISTINCT (v->>'project_id')::uuid AS id,v->>'source' AS source,v->>'grain' AS grain,(v->>'from')::date AS f,(v->>'to')::date AS t FROM jsonb_array_elements(p_lines) v) x JOIN erp_private.projects p ON p.project_id=x.id
  CROSS JOIN LATERAL (SELECT erp_private.no_activity_refusal(x.id,x.source,x.f,x.t,b) AS why) r;
 IF NOT EXISTS(SELECT 1 FROM erp_private.no_activity_lines WHERE batch_id=b AND state='Waiting') THEN RAISE EXCEPTION 'There is nothing to record: every chosen period has data, is already recorded or has not ended.' USING ERRCODE='23514'; END IF;
 RETURN b;
END $$;
-- True when this Partner is the only active person in every firm of the list.
CREATE FUNCTION erp_private.no_activity_alone(p_batch uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(bool_and(erp_private.month_alone((erp_private.actor()).staff_id,p.handling_firm_id)),false) FROM erp_private.no_activity_lines l JOIN erp_private.projects p USING(project_id) WHERE l.batch_id=p_batch AND l.state='Waiting'
$$;
CREATE FUNCTION erp_private.no_activity_decide(p_batch uuid,p_decision text,p_note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members; b erp_private.no_activity_batches; l record; why text; made uuid; note text:=nullif(btrim(coalesce(p_note,'')),''); own boolean; kinds text[];
BEGIN
 a:=erp_private.actor();SELECT * INTO b FROM erp_private.no_activity_batches WHERE batch_id=p_batch FOR UPDATE;
 IF a.staff_id IS NULL OR b.batch_id IS NULL OR EXISTS(SELECT 1 FROM erp_private.no_activity_lines x WHERE x.batch_id=p_batch AND x.state='Waiting' AND NOT erp_private.project_allowed(x.project_id)) THEN RAISE EXCEPTION 'This list is unavailable to your account.' USING ERRCODE='42501'; END IF;
 IF b.status<>'Waiting' THEN RAISE EXCEPTION 'This list was already decided. Refresh the page.' USING ERRCODE='23514'; END IF;
 IF p_decision NOT IN('Approved','Returned','Withdrawn') THEN RAISE EXCEPTION 'Choose approve, return or withdraw.' USING ERRCODE='23514'; END IF;
 own:=b.prepared_by=a.staff_id;
 IF p_decision='Withdrawn' THEN IF NOT own THEN RAISE EXCEPTION 'Only the person who prepared the list withdraws it.' USING ERRCODE='42501'; END IF;
 ELSE
  a:=erp_private.month_lead();
  IF own AND NOT erp_private.no_activity_alone(p_batch) THEN RAISE EXCEPTION 'A different Supervisor, Manager or Partner approves the list.' USING ERRCODE='42501'; END IF;
  IF (own OR p_decision='Returned') AND coalesce(length(note),0)<10 THEN RAISE EXCEPTION 'Give the reason (at least 10 characters).' USING ERRCODE='23514'; END IF;
 END IF;
 IF p_decision='Approved' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('no-activity',0));
  FOR l IN SELECT * FROM erp_private.no_activity_lines WHERE batch_id=p_batch AND state='Waiting' ORDER BY project_id,starts_on,source_key LOOP
   -- Data can have arrived since the list was prepared, so every line is checked again.
   why:=erp_private.no_activity_refusal(l.project_id,l.source_key,l.starts_on,l.ends_on,p_batch);made:=NULL;
   IF why='' AND l.grain='Month' THEN
    SELECT array_append(t.obligations,t.regime) INTO kinds FROM erp_private.client_tax_profiles t WHERE t.client_id=l.client_id AND t.status='Verified' AND t.deleted_at IS NULL AND t.effective_from<=l.ends_on AND t.effective_to>=l.starts_on ORDER BY t.effective_from DESC LIMIT 1;
    IF NOT FOUND THEN kinds:=NULL; END IF;
    -- No sales is what makes a sales tax return nil. Purchases and bank are only for the books.
    INSERT INTO erp_private.source_declarations(client_id,project_id,source_key,obligation_code,period_month,declarant_name,declared_on,reason,recorded_by)
     VALUES(l.client_id,l.project_id,l.source_key,CASE WHEN l.source_key='payroll' THEN 'PAYE' WHEN l.source_key<>'sales' THEN 'Bookkeeping' WHEN 'VAT'=ANY(kinds) THEN 'VAT' WHEN 'TOT'=ANY(kinds) THEN 'TOT' WHEN 'MRI'=ANY(kinds) THEN 'MRI' ELSE 'Bookkeeping' END,
      l.starts_on,b.confirmed_by_name,b.confirmed_on,b.reason,a.staff_id) RETURNING declaration_id INTO made;
   END IF;
   UPDATE erp_private.no_activity_lines SET state=CASE WHEN why='' THEN 'Recorded' ELSE 'Left out' END,left_out_reason=nullif(why,''),declaration_id=made WHERE line_id=l.line_id;
  END LOOP;
 ELSE UPDATE erp_private.no_activity_lines SET state='Not approved' WHERE batch_id=p_batch AND state='Waiting'; END IF;
 UPDATE erp_private.no_activity_batches SET status=p_decision,decided_by=a.staff_id,decided_at=now(),decision_note=note,sole_practitioner=own AND p_decision<>'Withdrawn' WHERE batch_id=p_batch;
END $$;
CREATE FUNCTION erp_private.no_activity_end(p_line uuid,p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.month_lead(); l erp_private.no_activity_lines; why text:=btrim(coalesce(p_reason,''));
BEGIN
 SELECT * INTO l FROM erp_private.no_activity_lines WHERE line_id=p_line FOR UPDATE;
 IF l.line_id IS NULL OR NOT erp_private.project_allowed(l.project_id) THEN RAISE EXCEPTION 'This record is unavailable to your account.' USING ERRCODE='42501'; END IF;
 IF l.state<>'Recorded' THEN RAISE EXCEPTION 'Only a recorded period can be ended.' USING ERRCODE='23514'; END IF;
 IF length(why)<5 OR length(why)>1000 THEN RAISE EXCEPTION 'Give the reason (at least 5 characters).' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.source_declarations SET status='Ended',ended_by=a.staff_id,ended_at=now(),ended_reason=why WHERE declaration_id=l.declaration_id AND status='Active';
 UPDATE erp_private.no_activity_lines SET state='Ended',ended_by=a.staff_id,ended_at=now(),ended_reason=why WHERE line_id=p_line;
END $$;

-- The weekly tick: recorded weeks count when together they cover the whole period asked for. A discarded summary no longer counts as one that waits for approval.
CREATE FUNCTION erp_private.no_activity_covered(p_project uuid,p_from date,p_to date) RETURNS SETOF text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT l.source_key FROM erp_private.no_activity_lines l WHERE l.project_id=p_project AND l.state='Recorded' AND l.grain='Week' AND l.starts_on<=p_to AND l.ends_on>=p_from
 GROUP BY l.source_key HAVING range_agg(daterange(l.starts_on,l.ends_on,'[]')) @> daterange(p_from,p_to,'[]')
$$;
DO $do$ DECLARE d text; n text; BEGIN
 SELECT pg_get_functiondef('erp_private.month_source_facts(uuid,date,date)'::regprocedure) INTO d;
 n:=replace(d,'SELECT coalesce(jsonb_agg(DISTINCT d.source_key),''[]''::jsonb) FROM erp_private.source_declarations d WHERE d.project_id=p_project AND d.status=''Active'' AND d.period_month=date_trunc(''month'',p_from)::date',
  'SELECT coalesce(jsonb_agg(DISTINCT q.k),''[]''::jsonb) FROM (SELECT d.source_key AS k FROM erp_private.source_declarations d WHERE d.project_id=p_project AND d.status=''Active'' AND d.period_month=date_trunc(''month'',p_from)::date UNION ALL SELECT erp_private.no_activity_covered(p_project,p_from,p_to)) q');
 IF n=d THEN RAISE EXCEPTION 'month_source_facts: the declared part was not found'; END IF;d:=n;
 n:=replace(d,'i.status<>''Superseded''','i.status NOT IN(''Superseded'',''Discarded'')');
 IF n=d THEN RAISE EXCEPTION 'month_source_facts: the summary filter was not found'; END IF;
 EXECUTE n;
END $do$;

DO $$ DECLARE t text; k text; BEGIN
 FOR t,k IN VALUES('no_activity_batches','batch_id'),('no_activity_lines','line_id') LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);EXECUTE format('GRANT SELECT ON erp_private.%I TO erp_api',t);
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
  EXECUTE format('CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.log_change(%L)',t,k);
 END LOOP;
END $$;
CREATE POLICY no_activity_line_read ON erp_private.no_activity_lines FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id));
CREATE POLICY no_activity_batch_read ON erp_private.no_activity_batches FOR SELECT TO erp_api USING(EXISTS(SELECT 1 FROM erp_private.no_activity_lines l WHERE l.batch_id=no_activity_batches.batch_id));
REVOKE ALL ON FUNCTION erp_private.no_activity_refusal(uuid,text,date,date,uuid),erp_private.no_activity_check(jsonb),erp_private.no_activity_prepare(jsonb,text,text,date),erp_private.no_activity_alone(uuid),erp_private.no_activity_decide(uuid,text,text),
 erp_private.no_activity_end(uuid,text),erp_private.no_activity_covered(uuid,date,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.no_activity_check(jsonb),erp_private.no_activity_prepare(jsonb,text,text,date),erp_private.no_activity_alone(uuid),erp_private.no_activity_decide(uuid,text,text),erp_private.no_activity_end(uuid,text) TO erp_api;
