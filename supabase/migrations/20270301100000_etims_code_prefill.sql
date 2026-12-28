-- The template with the missing eTIMS invoices comes with routing and T.B codes suggested from the client's own supplier history (Partner's choice, 28 Dec 2026).
-- A suggestion is not an approval: the filled template goes through the normal upload with all its checks. What was suggested is kept, so Nexus can say which codes staff kept
-- or changed. A suggestion that was only kept never counts as new evidence until the line is posted or its month is closed.
CREATE TABLE erp_private.etims_code_suggestions(
 suggestion_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),run_id uuid NOT NULL REFERENCES erp_private.etims_week_runs,project_id uuid NOT NULL REFERENCES erp_private.projects,client_id uuid NOT NULL REFERENCES erp_private.clients,
 supplier_pin text NOT NULL,invoice_ref text NOT NULL,vat_rate text NOT NULL CHECK(vat_rate IN('16%','8%','0%','Exempt')),
 account_code text NOT NULL REFERENCES erp_private.account_catalog(code),level text NOT NULL CHECK(level IN('High','Check')),reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 5 AND 500),
 suggested_by uuid NOT NULL REFERENCES erp_private.staff_members,suggested_at timestamptz NOT NULL DEFAULT now(),UNIQUE(client_id,supplier_pin,invoice_ref,vat_rate));
CREATE INDEX etims_suggestions_run_idx ON erp_private.etims_code_suggestions(run_id);
CREATE INDEX etims_suggestions_project_idx ON erp_private.etims_code_suggestions(project_id);
CREATE INDEX etims_suggestions_account_idx ON erp_private.etims_code_suggestions(account_code);
CREATE INDEX etims_suggestions_staff_idx ON erp_private.etims_code_suggestions(suggested_by);
ALTER TABLE erp_private.etims_code_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.etims_code_suggestions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.etims_code_suggestions FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON erp_private.etims_code_suggestions TO erp_api;
CREATE POLICY etims_suggestions_read ON erp_private.etims_code_suggestions FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id));
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.etims_code_suggestions FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();

-- The account of the pair a line was uploaded with. Staff's own mapping wins over the file. A stock line of a client on perpetual stock is posted to an inventory account,
-- which is not a purchase code, so the code of the file is used there.
CREATE FUNCTION erp_private.purchase_line_code(p_account text,p_uploaded text) RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT c.code FROM (VALUES(1,btrim(p_account)),(2,btrim(p_uploaded))) v(n,code) JOIN erp_private.account_catalog c ON c.code=v.code
  WHERE c.status='Active' AND NOT c.is_legacy AND c.route IN(1,2,3) AND c.category_code<>'ASSET' AND c.code NOT IN('50100','50110','50120','50130','50140') ORDER BY v.n LIMIT 1
$$;
CREATE FUNCTION erp_private.purchase_line_reviewed(p_row uuid,p_client uuid,p_month date) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM erp_private.ledger_sources s JOIN erp_private.ledger_journals j USING(journal_id) WHERE s.source_kind='Workbook row' AND s.source_key=p_row::text AND j.status='Posted' AND j.reversal_of IS NULL
   AND NOT EXISTS(SELECT 1 FROM erp_private.ledger_journals x WHERE x.reversal_of=j.journal_id))
  OR EXISTS(SELECT 1 FROM erp_private.month_closes c JOIN erp_private.project_work_periods w USING(work_period_id) JOIN erp_private.projects p USING(project_id) WHERE p.client_id=p_client AND c.status='Closed' AND p_month BETWEEN w.starts_on AND w.ends_on)
$$;
-- This client's coded purchase lines, as the caller may see them. kept: the code is an unchanged suggestion nobody has reviewed yet.
CREATE FUNCTION erp_private.etims_code_history(p_client uuid,p_from date) RETURNS TABLE(pin text,invoice text,code text,at date,amount numeric,kept boolean) LANGUAGE sql STABLE SET search_path='' AS $$
 WITH l AS (SELECT r.row_id,upper(btrim(r.normalized->>'party_pin')) pin,upper(regexp_replace(btrim(coalesce(r.normalized->>'invoice','')),'^\|','')) invoice,coalesce(nullif(r.normalized->>'source_vat_category',''),r.normalized->>'vat_category') rate,
   erp_private.purchase_line_code(r.account_code,r.normalized->>'tb_code') code,coalesce(nullif(left(r.normalized->>'date',10),'')::date,b.period_start) at,(r.normalized->>'amount')::numeric amount,b.period_start
  FROM erp_private.workbook_rows r JOIN erp_private.workbook_batches b USING(batch_id)
  WHERE r.client_id=p_client AND b.archived_at IS NULL AND r.dataset IN('Purchases','Expenditure','Non-eTIMS') AND NOT r.is_split_parent AND r.parent_row_id IS NULL
   AND NOT (r.account_code IS NULL AND coalesce((r.review_details->>'auto_map_blocked')::boolean,false)))
 SELECT l.pin,l.invoice,l.code,l.at,l.amount,CASE WHEN s.suggestion_id IS NULL THEN false ELSE NOT erp_private.purchase_line_reviewed(l.row_id,p_client,l.period_start) END
  FROM l LEFT JOIN erp_private.etims_code_suggestions s ON s.client_id=p_client AND s.supplier_pin=l.pin AND s.invoice_ref=l.invoice AND s.vat_rate=l.rate AND s.account_code=l.code
  WHERE l.pin<>'' AND l.code IS NOT NULL AND l.at>=p_from
$$;
-- What other clients of the firm use for a supplier: one code, only where at least three other clients have it and four of every five lines agree. No client, amount or count leaves here.
CREATE FUNCTION erp_private.etims_firm_hints(p_project uuid,p_pins text[]) RETURNS TABLE(pin text,code text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE c uuid;
BEGIN
 IF NOT coalesce(erp_private.project_allowed(p_project),false) OR (erp_private.actor()).category_code='INTERN' THEN RAISE EXCEPTION 'This client is unavailable to your account.' USING ERRCODE='42501'; END IF;
 SELECT p.client_id INTO STRICT c FROM erp_private.projects p WHERE p.project_id=p_project;
 RETURN QUERY WITH l AS (SELECT upper(btrim(r.normalized->>'party_pin')) p,erp_private.purchase_line_code(r.account_code,r.normalized->>'tb_code') k,r.client_id o,count(*) n
   FROM erp_private.workbook_rows r JOIN erp_private.workbook_batches b USING(batch_id) WHERE upper(btrim(r.normalized->>'party_pin'))=ANY(p_pins[1:5000]) AND r.client_id<>c AND b.archived_at IS NULL
    AND r.dataset IN('Purchases','Expenditure','Non-eTIMS') AND NOT r.is_split_parent AND r.parent_row_id IS NULL GROUP BY 1,2,3),
  g AS (SELECT l.p,l.k,sum(l.n) n,count(DISTINCT l.o) clients,sum(sum(l.n)) OVER(PARTITION BY l.p) total FROM l WHERE l.k IS NOT NULL GROUP BY 1,2)
  SELECT g.p,g.k FROM g WHERE g.clients>=3 AND g.n>=0.8*g.total;
END $$;
CREATE FUNCTION erp_private.etims_suggestions_save(p_run uuid,p_lines jsonb) RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r erp_private.etims_week_runs; n int;
BEGIN
 SELECT * INTO r FROM erp_private.etims_week_runs WHERE run_id=p_run;
 IF r.run_id IS NULL OR NOT EXISTS(SELECT 1 FROM erp_private.etims_window(r.task_id) w WHERE w.open) THEN RAISE EXCEPTION 'This task is unavailable to your account.' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines)>20000 THEN RAISE EXCEPTION 'Give the suggested lines.' USING ERRCODE='22023'; END IF;
 INSERT INTO erp_private.etims_code_suggestions(run_id,project_id,client_id,supplier_pin,invoice_ref,vat_rate,account_code,level,reason,suggested_by)
  SELECT DISTINCT ON(upper(btrim(x.pin)),upper(btrim(x.invoice)),x.rate) r.run_id,r.project_id,(SELECT client_id FROM erp_private.projects WHERE project_id=r.project_id),upper(btrim(x.pin)),upper(btrim(x.invoice)),x.rate,x.code,x.level,x.reason,(erp_private.actor()).staff_id
  FROM jsonb_to_recordset(p_lines) x(pin text,invoice text,rate text,code text,level text,reason text)
  ON CONFLICT(client_id,supplier_pin,invoice_ref,vat_rate) DO UPDATE SET run_id=excluded.run_id,project_id=excluded.project_id,account_code=excluded.account_code,level=excluded.level,reason=excluded.reason,suggested_by=excluded.suggested_by,suggested_at=now();
 GET DIAGNOSTICS n=ROW_COUNT; RETURN n;
END $$;
-- Of the codes suggested in this task: how many uploaded lines kept them, and how many staff changed.
CREATE FUNCTION erp_private.etims_suggestion_outcome(p_task uuid) RETURNS TABLE(kept int,changed int) LANGUAGE sql STABLE SET search_path='' AS $$
 WITH s AS MATERIALIZED (SELECT x.* FROM erp_private.etims_code_suggestions x JOIN erp_private.etims_week_runs r USING(run_id) WHERE r.task_id=p_task),
 l AS MATERIALIZED (SELECT upper(btrim(w.normalized->>'party_pin')) pin,upper(regexp_replace(btrim(coalesce(w.normalized->>'invoice','')),'^\|','')) invoice,coalesce(nullif(w.normalized->>'source_vat_category',''),w.normalized->>'vat_category') rate,erp_private.purchase_line_code(w.account_code,w.normalized->>'tb_code') code
  FROM erp_private.workbook_rows w JOIN erp_private.workbook_batches b USING(batch_id) WHERE w.client_id IN(SELECT client_id FROM s) AND b.archived_at IS NULL AND NOT w.is_split_parent AND w.parent_row_id IS NULL AND w.dataset='Purchases')
 SELECT count(*) FILTER(WHERE l.code=s.account_code)::int,count(*) FILTER(WHERE l.code IS DISTINCT FROM s.account_code)::int FROM s JOIN l ON l.pin=s.supplier_pin AND l.invoice=s.invoice_ref AND l.rate=s.vat_rate
$$;
REVOKE ALL ON FUNCTION erp_private.purchase_line_code(text,text),erp_private.purchase_line_reviewed(uuid,uuid,date),erp_private.etims_code_history(uuid,date),erp_private.etims_firm_hints(uuid,text[]),erp_private.etims_suggestions_save(uuid,jsonb),erp_private.etims_suggestion_outcome(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.purchase_line_code(text,text),erp_private.purchase_line_reviewed(uuid,uuid,date),erp_private.etims_code_history(uuid,date),erp_private.etims_firm_hints(uuid,text[]),erp_private.etims_suggestions_save(uuid,jsonb),erp_private.etims_suggestion_outcome(uuid) TO erp_api;
