-- The template with the missing eTIMS invoices comes with routing and T.B codes suggested from the client's own supplier history (Partner's version 3, 28 Dec 2026).
-- A suggestion is not an approval. Every template line is kept here as it was handed out, and the returned file is compared with this copy, never with what the Excel file says about itself.
-- A code teaches as reviewed evidence only once its line is posted or its month is closed. What staff entered or corrected counts as provisional; an unchanged suggestion does not count at all.
CREATE TABLE erp_private.etims_templates(
 template_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),ref text NOT NULL UNIQUE CHECK(ref ~ '^[0-9A-F]{10}$'),run_id uuid NOT NULL REFERENCES erp_private.etims_week_runs,project_id uuid NOT NULL REFERENCES erp_private.projects,client_id uuid NOT NULL REFERENCES erp_private.clients,
 rules text NOT NULL,mode text NOT NULL CHECK(mode IN('Normal','Check every line','Off')),created_by uuid NOT NULL REFERENCES erp_private.staff_members,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE erp_private.etims_template_lines(
 template_id uuid NOT NULL REFERENCES erp_private.etims_templates,line_no int NOT NULL CHECK(line_no>0),project_id uuid NOT NULL REFERENCES erp_private.projects,client_id uuid NOT NULL REFERENCES erp_private.clients,
 supplier_pin text NOT NULL,supplier text NOT NULL,invoice_ref text NOT NULL,vat_rate text NOT NULL CHECK(vat_rate IN('16%','8%','0%','Exempt')),invoice_date date NOT NULL,net numeric(18,2) NOT NULL,vat numeric(18,2) NOT NULL,original_invoice text NOT NULL DEFAULT '',
 account_code text REFERENCES erp_private.account_catalog(code),level text NOT NULL CHECK(level IN('High','Strong','Check','None')),basis text NOT NULL,reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 5 AND 500),evidence int NOT NULL DEFAULT 0,reviewed int NOT NULL DEFAULT 0,
 PRIMARY KEY(template_id,line_no),CHECK((account_code IS NULL)=(level='None')));
CREATE TABLE erp_private.etims_template_returns(
 return_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,template_id uuid NOT NULL,line_no int NOT NULL,project_id uuid NOT NULL REFERENCES erp_private.projects,document_id uuid NOT NULL REFERENCES erp_private.documents,
 routing_code text,account_code text,outcome text NOT NULL CHECK(outcome IN('Kept','Changed','Filled','Empty','Left out')),confirmed text NOT NULL CHECK(confirmed IN('Line','Supplier','File','None')),
 decided_by uuid NOT NULL REFERENCES erp_private.staff_members,decided_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(template_id,line_no) REFERENCES erp_private.etims_template_lines,UNIQUE(template_id,line_no,document_id));
-- Stop or downgrade the suggestions of one client. The latest line counts; earlier ones and all evidence stay.
CREATE TABLE erp_private.etims_prefill_controls(
 control_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,client_id uuid NOT NULL REFERENCES erp_private.clients,project_id uuid NOT NULL REFERENCES erp_private.projects,mode text NOT NULL CHECK(mode IN('Normal','Check every line','Off')),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 5 AND 500),set_by uuid NOT NULL REFERENCES erp_private.staff_members,set_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX etims_templates_run_idx ON erp_private.etims_templates(run_id);
CREATE INDEX etims_templates_project_idx ON erp_private.etims_templates(project_id);
CREATE INDEX etims_templates_client_idx ON erp_private.etims_templates(client_id);
CREATE INDEX etims_templates_staff_idx ON erp_private.etims_templates(created_by);
CREATE INDEX etims_template_lines_key_idx ON erp_private.etims_template_lines(client_id,supplier_pin,invoice_ref,vat_rate);
CREATE INDEX etims_template_lines_project_idx ON erp_private.etims_template_lines(project_id);
CREATE INDEX etims_template_lines_account_idx ON erp_private.etims_template_lines(account_code);
CREATE INDEX etims_template_returns_project_idx ON erp_private.etims_template_returns(project_id);
CREATE INDEX etims_template_returns_document_idx ON erp_private.etims_template_returns(document_id);
CREATE INDEX etims_template_returns_staff_idx ON erp_private.etims_template_returns(decided_by);
CREATE INDEX etims_prefill_controls_client_idx ON erp_private.etims_prefill_controls(client_id,control_id DESC);
CREATE INDEX etims_prefill_controls_project_idx ON erp_private.etims_prefill_controls(project_id);
CREATE INDEX etims_prefill_controls_staff_idx ON erp_private.etims_prefill_controls(set_by);
ALTER TABLE erp_private.etims_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.etims_templates FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.etims_templates FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON erp_private.etims_templates TO erp_api;
CREATE POLICY etims_templates_read ON erp_private.etims_templates FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id));
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.etims_templates FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
ALTER TABLE erp_private.etims_template_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.etims_template_lines FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.etims_template_lines FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON erp_private.etims_template_lines TO erp_api;
CREATE POLICY etims_template_lines_read ON erp_private.etims_template_lines FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id));
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.etims_template_lines FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
ALTER TABLE erp_private.etims_template_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.etims_template_returns FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.etims_template_returns FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON erp_private.etims_template_returns TO erp_api;
CREATE POLICY etims_template_returns_read ON erp_private.etims_template_returns FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id));
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.etims_template_returns FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
ALTER TABLE erp_private.etims_prefill_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.etims_prefill_controls FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.etims_prefill_controls FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON erp_private.etims_prefill_controls TO erp_api;
CREATE POLICY etims_prefill_controls_read ON erp_private.etims_prefill_controls FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id));
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.etims_prefill_controls FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.etims_prefill_controls FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('control_id');

-- The account of the pair a line was uploaded with. Staff's own mapping wins over the file. A stock line of a client on perpetual stock is posted to an inventory account,
-- which is not a purchase code, so the code of the file is used there.
CREATE FUNCTION erp_private.purchase_line_code(p_account text,p_uploaded text) RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT c.code FROM (VALUES(1,btrim(p_account)),(2,btrim(p_uploaded))) v(n,code) JOIN erp_private.account_catalog c ON c.code=v.code
  WHERE c.status='Active' AND NOT c.is_legacy AND c.route IN(1,2,3) AND c.category_code<>'ASSET' AND c.code NOT IN('50100','50110','50120','50130','50140') ORDER BY v.n LIMIT 1
$$;
-- Reviewed: the line is posted and not reversed, or its month is closed. Reversed: its posting was reversed and nothing replaced it.
CREATE FUNCTION erp_private.purchase_line_review(p_row uuid,p_project uuid,p_month date) RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$
 WITH j AS (SELECT EXISTS(SELECT 1 FROM erp_private.ledger_journals x WHERE x.reversal_of=j.journal_id) undone FROM erp_private.ledger_sources s JOIN erp_private.ledger_journals j USING(journal_id)
   WHERE s.source_kind='Workbook row' AND s.source_key=p_row::text AND j.status='Posted' AND j.reversal_of IS NULL)
 SELECT CASE WHEN EXISTS(SELECT 1 FROM j WHERE NOT undone) THEN 'Reviewed' WHEN EXISTS(SELECT 1 FROM j) THEN 'Reversed'
  WHEN EXISTS(SELECT 1 FROM erp_private.month_closes c JOIN erp_private.project_work_periods w USING(work_period_id) WHERE w.project_id=p_project AND c.status='Closed' AND p_month BETWEEN w.starts_on AND w.ends_on) THEN 'Reviewed' ELSE 'Staff' END
$$;
-- This client's coded purchase lines in the projects the caller may see. It runs with the owner's rights so that an Assistant and a Manager get the same suggestion; it gives out only
-- the state of a line, never the posting. state: Reviewed, Staff (entered or changed by staff, not reviewed yet), Suggested (an unchanged suggestion, not reviewed) or Split (the invoice was divided).
CREATE FUNCTION erp_private.etims_code_history(p_project uuid,p_from date) RETURNS TABLE(pin text,invoice text,code text,at date,amount numeric,original text,state text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE c uuid;
BEGIN
 IF NOT coalesce(erp_private.project_allowed(p_project),false) THEN RAISE EXCEPTION 'This client is unavailable to your account.' USING ERRCODE='42501'; END IF;
 SELECT p.client_id INTO STRICT c FROM erp_private.projects p WHERE p.project_id=p_project;
 RETURN QUERY WITH mine AS MATERIALIZED (SELECT p.project_id FROM erp_private.projects p WHERE p.client_id=c AND erp_private.project_allowed(p.project_id)),
  l AS MATERIALIZED (SELECT r.row_id,r.project_id,upper(btrim(r.normalized->>'party_pin')) pin,upper(regexp_replace(btrim(coalesce(r.normalized->>'invoice','')),'^\|','')) invoice,coalesce(nullif(r.normalized->>'source_vat_category',''),r.normalized->>'vat_category') rate,
    CASE WHEN NOT r.is_split_parent THEN erp_private.purchase_line_code(r.account_code,r.normalized->>'tb_code') END code,coalesce(nullif(left(r.normalized->>'date',10),'')::date,b.period_start) at,(r.normalized->>'amount')::numeric amount,
    upper(regexp_replace(btrim(coalesce(r.normalized->>'original_invoice','')),'^\|','')) original,b.period_start,r.is_split_parent split
   FROM erp_private.workbook_rows r JOIN mine USING(project_id) JOIN erp_private.workbook_batches b USING(batch_id)
   WHERE b.archived_at IS NULL AND r.dataset IN('Purchases','Expenditure','Non-eTIMS') AND r.parent_row_id IS NULL AND NOT (r.account_code IS NULL AND coalesce((r.review_details->>'auto_map_blocked')::boolean,false))),
  handed AS MATERIALIZED (SELECT DISTINCT ON(t.supplier_pin,t.invoice_ref,t.vat_rate) t.supplier_pin,t.invoice_ref,t.vat_rate,t.account_code FROM erp_private.etims_template_lines t JOIN erp_private.etims_templates e USING(template_id) WHERE t.client_id=c ORDER BY t.supplier_pin,t.invoice_ref,t.vat_rate,e.created_at DESC),
  v AS (SELECT l.*,CASE WHEN l.split THEN 'Split' ELSE erp_private.purchase_line_review(l.row_id,l.project_id,l.period_start) END review FROM l WHERE l.pin<>'' AND l.at>=p_from AND (l.split OR l.code IS NOT NULL))
  SELECT v.pin,v.invoice,v.code,v.at,v.amount,v.original,CASE WHEN v.review='Staff' AND h.account_code=v.code THEN 'Suggested' ELSE v.review END
  FROM v LEFT JOIN handed h ON h.supplier_pin=v.pin AND h.invoice_ref=v.invoice AND h.vat_rate=v.rate WHERE v.review<>'Reversed';
END $$;
-- What other clients of the same handling firm use for a supplier: one code, only where at least three other clients have it and four of every five clients and lines agree.
-- No client, amount or count leaves here.
CREATE FUNCTION erp_private.etims_firm_hints(p_project uuid,p_pins text[]) RETURNS TABLE(pin text,code text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE c uuid;f uuid;
BEGIN
 IF NOT coalesce(erp_private.project_allowed(p_project),false) THEN RAISE EXCEPTION 'This client is unavailable to your account.' USING ERRCODE='42501'; END IF;
 SELECT p.client_id,p.handling_firm_id INTO STRICT c,f FROM erp_private.projects p WHERE p.project_id=p_project;
 RETURN QUERY WITH l AS MATERIALIZED (SELECT upper(btrim(r.normalized->>'party_pin')) p,erp_private.purchase_line_code(r.account_code,r.normalized->>'tb_code') k,r.client_id o,count(*) n
   FROM erp_private.workbook_rows r JOIN erp_private.workbook_batches b USING(batch_id) JOIN erp_private.projects x ON x.project_id=r.project_id WHERE upper(btrim(r.normalized->>'party_pin'))=ANY(p_pins[1:5000]) AND r.client_id<>c AND x.handling_firm_id=f AND b.archived_at IS NULL
    AND r.dataset IN('Purchases','Expenditure','Non-eTIMS') AND NOT r.is_split_parent AND r.parent_row_id IS NULL GROUP BY 1,2,3),
  g AS (SELECT l.p,l.k,sum(l.n) n,count(*) clients FROM l WHERE l.k IS NOT NULL GROUP BY 1,2),
  t AS (SELECT l.p,sum(l.n) n,count(DISTINCT l.o) clients FROM l WHERE l.k IS NOT NULL GROUP BY 1)
  SELECT g.p,g.k FROM g JOIN t USING(p) WHERE g.clients>=3 AND g.n>=0.8*t.n AND g.clients>=0.8*t.clients;
END $$;
CREATE FUNCTION erp_private.etims_template_save(p_run uuid,p_mode text,p_rules text,p_lines jsonb) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r erp_private.etims_week_runs;t erp_private.etims_templates;c uuid;
BEGIN
 SELECT * INTO r FROM erp_private.etims_week_runs WHERE run_id=p_run;
 IF r.run_id IS NULL OR NOT EXISTS(SELECT 1 FROM erp_private.etims_window(r.task_id) w WHERE w.open) THEN RAISE EXCEPTION 'This task is unavailable to your account.' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) NOT BETWEEN 1 AND 20000 THEN RAISE EXCEPTION 'Give the lines of the template.' USING ERRCODE='22023'; END IF;
 SELECT client_id INTO STRICT c FROM erp_private.projects WHERE project_id=r.project_id;
 INSERT INTO erp_private.etims_templates(ref,run_id,project_id,client_id,rules,mode,created_by) VALUES(upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),r.run_id,r.project_id,c,p_rules,p_mode,(erp_private.actor()).staff_id) RETURNING * INTO t;
 INSERT INTO erp_private.etims_template_lines(template_id,line_no,project_id,client_id,supplier_pin,supplier,invoice_ref,vat_rate,invoice_date,net,vat,original_invoice,account_code,level,basis,reason,evidence,reviewed)
  SELECT t.template_id,x.line_no,r.project_id,c,x.pin,x.supplier,x.invoice,x.rate,x.date,x.net,x.vat,coalesce(x.original,''),x.code,x.level,x.basis,x.reason,coalesce(x.evidence,0),coalesce(x.reviewed,0)
  FROM jsonb_to_recordset(p_lines) x(line_no int,pin text,supplier text,invoice text,rate text,date date,net numeric,vat numeric,original text,code text,level text,basis text,reason text,evidence int,reviewed int);
 RETURN t.ref;
END $$;
-- The checked file: what staff did with each line of the template and how the suggestion was confirmed. A yellow line that was kept needs its own confirmation.
CREATE FUNCTION erp_private.etims_template_return(p_template uuid,p_document uuid,p_lines jsonb) RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t erp_private.etims_templates;n int;
BEGIN
 SELECT * INTO t FROM erp_private.etims_templates WHERE template_id=p_template;
 IF t.template_id IS NULL OR NOT EXISTS(SELECT 1 FROM erp_private.etims_week_runs r,erp_private.etims_window(r.task_id) w WHERE r.run_id=t.run_id AND w.open) THEN RAISE EXCEPTION 'This task is unavailable to your account.' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=p_document AND d.project_id=t.project_id AND d.deleted_at IS NULL) THEN RAISE EXCEPTION 'Upload the filled template in this client''s task.' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Give the lines of the file.' USING ERRCODE='22023'; END IF;
 IF (SELECT count(DISTINCT x.line_no) FROM jsonb_to_recordset(p_lines) x(line_no int))<>(SELECT count(*) FROM erp_private.etims_template_lines l WHERE l.template_id=p_template) THEN RAISE EXCEPTION 'Every line of the template needs an answer.' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_lines) x(line_no int,code text,outcome text,confirmed text) JOIN erp_private.etims_template_lines l ON l.template_id=p_template AND l.line_no=x.line_no
   WHERE x.outcome='Kept' AND x.code IS DISTINCT FROM l.account_code OR x.outcome<>'Kept' AND x.code=l.account_code OR x.outcome='Kept' AND (l.level='Check' AND x.confirmed<>'Line' OR l.level='Strong' AND x.confirmed NOT IN('Line','Supplier')))
  THEN RAISE EXCEPTION 'Confirm every yellow line that was kept.' USING ERRCODE='22023'; END IF;
 INSERT INTO erp_private.etims_template_returns(template_id,line_no,project_id,document_id,routing_code,account_code,outcome,confirmed,decided_by)
  SELECT p_template,x.line_no,t.project_id,p_document,x.routing,x.code,x.outcome,x.confirmed,(erp_private.actor()).staff_id FROM jsonb_to_recordset(p_lines) x(line_no int,routing text,code text,outcome text,confirmed text)
  ON CONFLICT(template_id,line_no,document_id) DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT; RETURN n;
END $$;
CREATE FUNCTION erp_private.etims_prefill_mode(p_project uuid) RETURNS TABLE(mode text,reason text,set_by_name text,set_at timestamptz) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT coalesce(erp_private.project_allowed(p_project),false) THEN RAISE EXCEPTION 'This client is unavailable to your account.' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT c.mode,c.reason,erp_private.staff_name(c.set_by),c.set_at FROM erp_private.etims_prefill_controls c WHERE c.client_id=(SELECT p.client_id FROM erp_private.projects p WHERE p.project_id=p_project) ORDER BY c.control_id DESC LIMIT 1;
END $$;
CREATE FUNCTION erp_private.etims_prefill_set(p_project uuid,p_mode text,p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT coalesce(erp_private.project_allowed(p_project),false) OR (erp_private.actor()).category_code NOT IN('PARTNER','MANAGER') THEN RAISE EXCEPTION 'A Manager or Partner changes how codes are suggested for a client.' USING ERRCODE='42501'; END IF;
 INSERT INTO erp_private.etims_prefill_controls(client_id,project_id,mode,reason,set_by) SELECT p.client_id,p_project,p_mode,p_reason,(erp_private.actor()).staff_id FROM erp_private.projects p WHERE p.project_id=p_project;
END $$;
-- Of the codes suggested in this task: how many recorded lines carry them, and how many carry another code.
CREATE FUNCTION erp_private.etims_suggestion_outcome(p_task uuid) RETURNS TABLE(kept int,changed int) LANGUAGE sql STABLE SET search_path='' AS $$
 WITH s AS MATERIALIZED (SELECT DISTINCT ON(l.supplier_pin,l.invoice_ref,l.vat_rate) l.* FROM erp_private.etims_template_lines l JOIN erp_private.etims_templates t USING(template_id) JOIN erp_private.etims_week_runs r USING(run_id) WHERE r.task_id=p_task ORDER BY l.supplier_pin,l.invoice_ref,l.vat_rate,t.created_at DESC),
 l AS MATERIALIZED (SELECT upper(btrim(w.normalized->>'party_pin')) pin,upper(regexp_replace(btrim(coalesce(w.normalized->>'invoice','')),'^\|','')) invoice,coalesce(nullif(w.normalized->>'source_vat_category',''),w.normalized->>'vat_category') rate,erp_private.purchase_line_code(w.account_code,w.normalized->>'tb_code') code
  FROM erp_private.workbook_rows w JOIN erp_private.workbook_batches b USING(batch_id) WHERE w.client_id IN(SELECT client_id FROM s) AND b.archived_at IS NULL AND NOT w.is_split_parent AND w.parent_row_id IS NULL AND w.dataset='Purchases')
 SELECT count(*) FILTER(WHERE l.code=s.account_code)::int,count(*) FILTER(WHERE l.code IS DISTINCT FROM s.account_code)::int FROM s JOIN l ON l.pin=s.supplier_pin AND l.invoice=s.invoice_ref AND l.rate=s.vat_rate WHERE s.account_code IS NOT NULL
$$;
REVOKE ALL ON FUNCTION erp_private.purchase_line_code(text,text),erp_private.purchase_line_review(uuid,uuid,date),erp_private.etims_code_history(uuid,date),erp_private.etims_firm_hints(uuid,text[]),erp_private.etims_template_save(uuid,text,text,jsonb),erp_private.etims_template_return(uuid,uuid,jsonb),erp_private.etims_prefill_mode(uuid),erp_private.etims_prefill_set(uuid,text,text),erp_private.etims_suggestion_outcome(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.purchase_line_code(text,text),erp_private.purchase_line_review(uuid,uuid,date),erp_private.etims_code_history(uuid,date),erp_private.etims_firm_hints(uuid,text[]),erp_private.etims_template_save(uuid,text,text,jsonb),erp_private.etims_template_return(uuid,uuid,jsonb),erp_private.etims_prefill_mode(uuid),erp_private.etims_prefill_set(uuid,text,text),erp_private.etims_suggestion_outcome(uuid) TO erp_api;
