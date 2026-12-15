-- Prior-period supplier credit/debit notes (build 2026-12-22.1000).
-- A supplier credit or debit note that arrives in the current year but relates to an invoice dated BEFORE the opening balance date is not a current-year purchase.
-- It is recorded once, as one adjustment entry, and never mapped or journalled in the current year. Two treatments only:
--  ALREADY_IN_OPENING_TB : the opening TB (stock/expense and VAT) already reflects it. Nothing is posted; the row is a reference document only.
--  ADJUST_OPENING_VAT    : the opening VAT balance brought forward must change by the VAT on the voucher. The opening journal is NEVER edited; the change is a separate,
--                          independently approved line that the first VAT return adds to the brought-forward figure (opening_vat_bf_adjustment()).
-- Sign convention: vat_effect > 0 increases the VAT credit brought forward (or reduces VAT payable brought forward); vat_effect < 0 reduces the credit (or increases the payable).
-- A supplier credit note normally reduces input VAT, so it is entered with direction REDUCE_CREDIT_BF. This is a control: no VAT amount or rate is calculated or invented here.
CREATE TABLE erp_private.prior_period_adjustments(
 adjustment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 client_id uuid NOT NULL REFERENCES erp_private.clients,
 project_id uuid NOT NULL REFERENCES erp_private.projects,
 row_id uuid NOT NULL REFERENCES erp_private.workbook_rows,
 voucher_ref text NOT NULL CHECK(length(btrim(voucher_ref))>=3),
 original_invoice text NOT NULL CHECK(length(btrim(original_invoice))>=3),
 original_invoice_date date NOT NULL,
 opening_date date NOT NULL,
 treatment text NOT NULL CHECK(treatment IN('ALREADY_IN_OPENING_TB','ADJUST_OPENING_VAT')),
 direction text CHECK(direction IN('REDUCE_CREDIT_BF','INCREASE_CREDIT_BF')),
 vat_amount numeric(16,2) CHECK(vat_amount>0),
 vat_effect numeric(16,2) GENERATED ALWAYS AS (CASE direction WHEN 'INCREASE_CREDIT_BF' THEN vat_amount WHEN 'REDUCE_CREDIT_BF' THEN -vat_amount END) STORED,
 net_in_opening_tb boolean NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason))>=10),
 evidence_document_id uuid REFERENCES erp_private.documents,
 status text NOT NULL DEFAULT 'PROPOSED' CHECK(status IN('PROPOSED','APPROVED','REJECTED')),
 proposed_by uuid NOT NULL REFERENCES erp_private.staff_members,
 proposed_at timestamptz NOT NULL DEFAULT now(),
 decided_by uuid REFERENCES erp_private.staff_members,
 decided_at timestamptz,
 decision_reason text,
 CHECK(original_invoice_date<opening_date),
 CHECK((treatment='ALREADY_IN_OPENING_TB' AND direction IS NULL AND vat_amount IS NULL) OR (treatment='ADJUST_OPENING_VAT' AND direction IS NOT NULL AND vat_amount IS NOT NULL)),
 CHECK(status='PROPOSED' OR (decided_by IS NOT NULL AND decided_by<>proposed_by AND decided_at IS NOT NULL AND length(btrim(COALESCE(decision_reason,'')))>=10)),
 CHECK(status<>'PROPOSED' OR (decided_by IS NULL AND decided_at IS NULL AND decision_reason IS NULL)),
 CHECK(status<>'APPROVED' OR net_in_opening_tb)
);
CREATE UNIQUE INDEX prior_period_live_row_key ON erp_private.prior_period_adjustments(row_id) WHERE status<>'REJECTED';
CREATE INDEX prior_period_project_idx ON erp_private.prior_period_adjustments(project_id,status);
CREATE INDEX prior_period_client_idx ON erp_private.prior_period_adjustments(client_id);
CREATE INDEX prior_period_proposed_idx ON erp_private.prior_period_adjustments(proposed_by);
CREATE INDEX prior_period_decided_idx ON erp_private.prior_period_adjustments(decided_by) WHERE decided_by IS NOT NULL;
CREATE INDEX prior_period_evidence_idx ON erp_private.prior_period_adjustments(evidence_document_id) WHERE evidence_document_id IS NOT NULL;
ALTER TABLE erp_private.prior_period_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.prior_period_adjustments FORCE ROW LEVEL SECURITY;
GRANT SELECT ON erp_private.prior_period_adjustments TO erp_api;
CREATE POLICY prior_period_read ON erp_private.prior_period_adjustments FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id) AND (erp_private.actor()).category_code<>'INTERN');

-- A decided entry is final; a mistake is rejected and entered again.
CREATE FUNCTION erp_private.prior_period_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'A prior-period adjustment cannot be deleted: reject it' USING ERRCODE='23514'; END IF;
 IF OLD.status<>'PROPOSED' THEN RAISE EXCEPTION 'A decided prior-period adjustment is final' USING ERRCODE='23514'; END IF;
 IF (to_jsonb(NEW)-ARRAY['status','decided_by','decided_at','decision_reason','vat_effect']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','decided_by','decided_at','decision_reason','vat_effect']) THEN
  RAISE EXCEPTION 'What was entered cannot be edited: reject it and enter it again' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END;$$;
CREATE TRIGGER prior_period_guard BEFORE UPDATE OR DELETE ON erp_private.prior_period_adjustments FOR EACH ROW EXECUTE FUNCTION erp_private.prior_period_guard();

-- While an adjustment is live (proposed or approved) the row cannot be mapped to an account or put in a journal.
CREATE FUNCTION erp_private.prior_period_row_lock() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE k text;
BEGIN
 IF TG_TABLE_NAME='workbook_rows' THEN
  IF NEW.account_code IS NULL OR NEW.account_code IS NOT DISTINCT FROM OLD.account_code THEN RETURN NEW; END IF;
  k:=NEW.row_id::text;
 ELSE
  IF NEW.source_kind<>'Workbook row' THEN RETURN NEW; END IF;
  k:=NEW.source_key;
 END IF;
 IF EXISTS(SELECT 1 FROM erp_private.prior_period_adjustments WHERE row_id::text=k AND status<>'REJECTED') THEN
  RAISE EXCEPTION 'This voucher relates to a period before the opening balances. It cannot be mapped or posted in the current year.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END;$$;
CREATE TRIGGER prior_period_row_lock BEFORE UPDATE OF account_code ON erp_private.workbook_rows FOR EACH ROW EXECUTE FUNCTION erp_private.prior_period_row_lock();
CREATE TRIGGER prior_period_source_lock BEFORE INSERT ON erp_private.ledger_sources FOR EACH ROW EXECUTE FUNCTION erp_private.prior_period_row_lock();

CREATE FUNCTION erp_private.propose_prior_period_adjustment(p_row uuid,p_revision bigint,p_treatment text,p_direction text,p_vat numeric,p_net_in_opening boolean,p_reason text,p_evidence uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor_id uuid;actor_category text;w erp_private.workbook_rows;opening date;inv date;new_id uuid;
BEGIN
 SELECT a.staff_id,a.category_code INTO actor_id,actor_category FROM erp_private.actor() a;
 SELECT * INTO w FROM erp_private.workbook_rows WHERE row_id=p_row FOR UPDATE;
 IF actor_id IS NULL OR actor_category NOT IN('MANAGER','PARTNER') OR w.row_id IS NULL OR NOT coalesce(erp_private.project_allowed(w.project_id),false) THEN
  RAISE EXCEPTION 'A Manager or Partner with project access must record a prior-period adjustment' USING ERRCODE='42501'; END IF;
 IF w.dataset<>'Purchases' OR w.parent_row_id IS NOT NULL OR w.is_split_parent OR w.revision IS DISTINCT FROM p_revision THEN
  RAISE EXCEPTION 'Choose an unchanged purchase credit or debit note. Refresh before continuing.' USING ERRCODE='23514'; END IF;
 IF coalesce(w.normalized->>'original_invoice','')='' OR coalesce(w.normalized->>'original_invoice_date','')='' THEN
  RAISE EXCEPTION 'The voucher has no original invoice and date, so it cannot be tied to a period' USING ERRCODE='23514'; END IF;
 inv:=(w.normalized->>'original_invoice_date')::date;
 SELECT j.journal_date INTO opening FROM erp_private.ledger_journals j WHERE j.project_id=w.project_id AND j.kind='Opening' AND j.status IN('Draft','Submitted','Posted') ORDER BY j.created_at DESC LIMIT 1;
 IF opening IS NULL THEN RAISE EXCEPTION 'Import the opening trial balance first, so the opening date is known' USING ERRCODE='23514'; END IF;
 IF inv>=opening THEN RAISE EXCEPTION 'The original invoice is dated on or after the opening date, so this is a normal current-year credit' USING ERRCODE='23514'; END IF;
 IF w.account_code IS NOT NULL OR EXISTS(SELECT 1 FROM erp_private.ledger_sources s WHERE s.source_kind='Workbook row' AND s.source_key=p_row::text) THEN
  RAISE EXCEPTION 'This row is already mapped or in a journal. Remove the mapping and the draft journal first.' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.prior_period_adjustments(client_id,project_id,row_id,voucher_ref,original_invoice,original_invoice_date,opening_date,treatment,direction,vat_amount,net_in_opening_tb,reason,evidence_document_id,proposed_by)
 VALUES(w.client_id,w.project_id,p_row,w.normalized->>'invoice',w.normalized->>'original_invoice',inv,opening,p_treatment,p_direction,p_vat,p_net_in_opening,p_reason,p_evidence,actor_id) RETURNING adjustment_id INTO new_id;
 INSERT INTO erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values)
 VALUES(auth.uid(),session_user,'prior_period_adjustments','PRIOR_PERIOD_ADJUSTMENT_PROPOSED',new_id::text,jsonb_build_object('row_id',p_row,'treatment',p_treatment,'direction',p_direction,'vat_amount',p_vat,'opening_date',opening));
 RETURN jsonb_build_object('adjustment_id',new_id,'status','PROPOSED','opening_date',opening);
END;$$;

CREATE FUNCTION erp_private.decide_prior_period_adjustment(p_id uuid,p_decision text,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor_id uuid;actor_category text;a erp_private.prior_period_adjustments;
BEGIN
 SELECT x.staff_id,x.category_code INTO actor_id,actor_category FROM erp_private.actor() x;
 SELECT * INTO a FROM erp_private.prior_period_adjustments WHERE adjustment_id=p_id FOR UPDATE;
 IF actor_id IS NULL OR actor_category NOT IN('MANAGER','PARTNER') OR a.adjustment_id IS NULL OR NOT coalesce(erp_private.project_allowed(a.project_id),false) THEN
  RAISE EXCEPTION 'A Manager or Partner with project access must decide a prior-period adjustment' USING ERRCODE='42501'; END IF;
 IF p_decision NOT IN('APPROVED','REJECTED') THEN RAISE EXCEPTION 'Decision must be approve or reject' USING ERRCODE='23514'; END IF;
 IF a.status<>'PROPOSED' THEN RAISE EXCEPTION 'This adjustment has already been decided' USING ERRCODE='23514'; END IF;
 IF a.proposed_by=actor_id THEN RAISE EXCEPTION 'Another reviewer must decide an adjustment you recorded' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.prior_period_adjustments SET status=p_decision,decided_by=actor_id,decided_at=now(),decision_reason=p_reason WHERE adjustment_id=p_id;
 INSERT INTO erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values)
 VALUES(auth.uid(),session_user,'prior_period_adjustments','PRIOR_PERIOD_ADJUSTMENT_'||p_decision,p_id::text,jsonb_build_object('reason',p_reason,'vat_effect',a.vat_effect));
 RETURN jsonb_build_object('adjustment_id',p_id,'status',p_decision);
END;$$;
REVOKE ALL ON FUNCTION erp_private.propose_prior_period_adjustment(uuid,bigint,text,text,numeric,boolean,text,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION erp_private.decide_prior_period_adjustment(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION erp_private.propose_prior_period_adjustment(uuid,bigint,text,text,numeric,boolean,text,uuid) TO erp_api;
GRANT EXECUTE ON FUNCTION erp_private.decide_prior_period_adjustment(uuid,text,text) TO erp_api;
REVOKE ALL ON FUNCTION erp_private.prior_period_guard() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION erp_private.prior_period_row_lock() FROM PUBLIC,anon,authenticated;

-- The figure the first VAT return adds to the VAT credit brought forward from the opening balances (negative = reduces the credit or increases the payable).
-- Only APPROVED adjustments count, each once. The opening journal itself is not changed.
CREATE FUNCTION erp_private.opening_vat_bf_adjustment(p_project uuid) RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(sum(vat_effect),0)::numeric(16,2) FROM erp_private.prior_period_adjustments WHERE project_id=p_project AND status='APPROVED' AND treatment='ADJUST_OPENING_VAT';
$$;
REVOKE ALL ON FUNCTION erp_private.opening_vat_bf_adjustment(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION erp_private.opening_vat_bf_adjustment(uuid) TO erp_api;

CREATE OR REPLACE VIEW erp_private.purchase_ledger_items WITH(security_invoker=true) AS
SELECT r.row_id,r.project_id,r.client_id,r.batch_id,r.source_row,r.revision,r.dataset,
 b.document_id,b.sheet_name,b.period_start,b.period_end,
 coalesce(nullif(r.normalized->>'date',''),b.period_start::text) transaction_date,
 r.normalized->>'invoice' invoice,r.normalized->>'original_invoice' original_invoice,
 r.normalized->>'party' supplier,r.normalized->>'party_pin' supplier_pin,
 coalesce(nullif(r.narration,''),r.normalized->>'description','') narration,
 (r.normalized->>'amount')::numeric net_amount,(r.normalized->>'vat')::numeric vat_amount,
 CASE WHEN r.account_code IS NULL THEN 'Unmapped'
 WHEN r.route=1 AND (r.review_details->>'inventory_use'='Construction raw materials' OR r.account_code IN ('10200','50010')) THEN 'Construction raw materials'
 WHEN r.route=1 AND (r.review_details->>'inventory_use'='Goods for resale' OR r.account_code IN ('10190','50000')) THEN 'Goods for resale'
 WHEN r.route=1 THEN 'Other inventory' WHEN r.route=2 THEN 'Expenditure' WHEN r.route=3 THEN 'PPE' ELSE 'Unmapped' END ledger_group,
 CASE WHEN r.dataset='Non-eTIMS' THEN 'Non-eTIMS'
 WHEN v.vat_rate_key='KE_VAT_STANDARD' THEN '16%'
 WHEN v.vat_rate_key='KE_VAT_PETROLEUM_8' OR r.normalized->>'legacy_tax_review'='true' THEN '8%'
 WHEN v.vat_rate_key='KE_VAT_ZERO' THEN '0%'
 WHEN v.vat_rate_key='KE_VAT_EXEMPT' THEN 'Exempt'
 ELSE coalesce(r.normalized->>'vat_category','Unconfirmed') END vat_category,
 r.route,r.category_code,r.account_code,r.account_name,r.review_details->>'stock_class' stock_class,
 r.review_details->>'construction_job' construction_job,r.first_use_status,r.first_use_date,r.asset_details,
 CASE WHEN v.source_revision=r.revision AND v.decision IN ('Eligible','Excluded') AND v.income_treatment IS NOT NULL AND v.income_treatment<>'Review' THEN 'Reviewed' ELSE 'Pending review' END review_status,
 CASE WHEN v.source_revision=r.revision AND v.decision='Eligible' THEN round((r.normalized->>'vat')::numeric*v.deductible_percentage/100,2) ELSE NULL END recoverable_vat,
 j.journal_id,j.status posting_status,j.journal_date,j.reference posting_reference,
 a.asset_id,a.status asset_status,
 EXISTS(SELECT 1 FROM erp_private.ledger_journals reversal WHERE reversal.reversal_of=j.journal_id AND reversal.status='Posted') has_posted_reversal,
 pa.treatment prior_period_treatment,pa.status prior_period_status,nullif(r.normalized->>'original_invoice_date','')::date original_invoice_date
FROM erp_private.workbook_rows r
JOIN erp_private.workbook_batches b USING(batch_id)
LEFT JOIN erp_private.tax_row_reviews v USING(row_id)
LEFT JOIN erp_private.ledger_sources s ON s.source_kind='Workbook row' AND s.source_key=r.row_id::text
LEFT JOIN erp_private.ledger_journals j ON j.journal_id=s.journal_id
LEFT JOIN erp_private.ledger_assets a ON a.source_row_id=r.row_id
LEFT JOIN erp_private.prior_period_adjustments pa ON pa.row_id=r.row_id AND pa.status<>'REJECTED'
WHERE r.dataset IN ('Purchases','Expenditure','Non-eTIMS') AND NOT r.is_split_parent AND b.archived_at IS NULL;
