ALTER TABLE erp_private.prior_period_adjustments
 ADD COLUMN replaces_adjustment_id uuid REFERENCES erp_private.prior_period_adjustments,
 ADD COLUMN entitlement_date date,
 ADD COLUMN entitlement_reference text,
 ADD COLUMN closing_ledger_reference text,
 ADD COLUMN filed_vat_reference text,
 ADD COLUMN source_revision bigint,
 DROP CONSTRAINT prior_period_adjustments_status_check,
 DROP CONSTRAINT prior_period_adjustments_treatment_check,
 DROP CONSTRAINT prior_period_adjustments_check1,
 DROP CONSTRAINT prior_period_adjustments_check4,
 ADD CONSTRAINT prior_period_adjustments_status_check
  CHECK(status IN ('PROPOSED','APPROVED','REJECTED','SUPERSEDED')),
 ADD CONSTRAINT prior_period_adjustments_treatment_check CHECK(
  (treatment='ALREADY_IN_OPENING_TB' AND direction IS NULL AND vat_amount IS NULL) OR
  (treatment='ADJUST_OPENING_VAT' AND direction IS NOT NULL AND vat_amount IS NOT NULL) OR
  (treatment='RECONCILED_FILED_VAT' AND direction IS NULL AND vat_amount IS NULL)
 ),
 ADD CONSTRAINT prior_period_adjustments_approved_net_check
  CHECK(status<>'APPROVED' OR net_in_opening_tb OR treatment='RECONCILED_FILED_VAT'),
 ADD CONSTRAINT prior_period_adjustments_replacement_check CHECK(
  (treatment<>'RECONCILED_FILED_VAT' AND replaces_adjustment_id IS NULL AND entitlement_date IS NULL
    AND entitlement_reference IS NULL AND closing_ledger_reference IS NULL
    AND filed_vat_reference IS NULL AND source_revision IS NULL) OR
  (treatment='RECONCILED_FILED_VAT' AND replaces_adjustment_id IS NOT NULL
    AND replaces_adjustment_id<>adjustment_id AND entitlement_date IS NOT NULL
    AND entitlement_date>=original_invoice_date AND source_revision IS NOT NULL
    AND length(btrim(coalesce(entitlement_reference,''))) BETWEEN 3 AND 500
    AND length(btrim(coalesce(closing_ledger_reference,''))) BETWEEN 3 AND 500
    AND length(btrim(coalesce(filed_vat_reference,''))) BETWEEN 3 AND 500)
 );

DROP INDEX erp_private.prior_period_live_row_key;
CREATE UNIQUE INDEX prior_period_live_row_key ON erp_private.prior_period_adjustments(row_id)
 WHERE status='APPROVED' OR (status='PROPOSED' AND replaces_adjustment_id IS NULL);
CREATE UNIQUE INDEX prior_period_open_replacement_key ON erp_private.prior_period_adjustments(row_id)
 WHERE status='PROPOSED' AND replaces_adjustment_id IS NOT NULL;

CREATE OR REPLACE FUNCTION erp_private.prior_period_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'A prior-period adjustment cannot be deleted' USING ERRCODE='23514'; END IF;
 IF OLD.status='APPROVED' AND NEW.status='SUPERSEDED'
  AND OLD.treatment<>'ADJUST_OPENING_VAT'
  AND (to_jsonb(NEW)-ARRAY['status','vat_effect']) IS NOT DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','vat_effect'])
  AND EXISTS(SELECT 1 FROM erp_private.prior_period_adjustments p
   WHERE p.replaces_adjustment_id=OLD.adjustment_id AND p.row_id=OLD.row_id AND p.status='PROPOSED')
 THEN RETURN NEW; END IF;
 IF OLD.status<>'PROPOSED' THEN RAISE EXCEPTION 'A decided prior-period adjustment is final' USING ERRCODE='23514'; END IF;
 IF (to_jsonb(NEW)-ARRAY['status','decided_by','decided_at','decision_reason','vat_effect']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','decided_by','decided_at','decision_reason','vat_effect']) THEN
  RAISE EXCEPTION 'What was entered cannot be edited: reject it and enter it again' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END;$$;

CREATE FUNCTION erp_private.propose_prior_period_replacement(p_previous uuid,p_entitlement date,p_entitlement_ref text,
 p_ledger_ref text,p_filed_vat_ref text,p_net_in_opening boolean,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor_id uuid;actor_category text;previous erp_private.prior_period_adjustments;source_revision bigint;new_id uuid;
BEGIN
 SELECT a.staff_id,a.category_code INTO actor_id,actor_category FROM erp_private.actor() a;
 SELECT * INTO previous FROM erp_private.prior_period_adjustments WHERE adjustment_id=p_previous FOR UPDATE;
 IF actor_id IS NULL OR actor_category NOT IN('MANAGER','PARTNER') OR previous.adjustment_id IS NULL
  OR NOT coalesce(erp_private.project_allowed(previous.project_id),false) THEN
  RAISE EXCEPTION 'A Manager or Partner with project access must propose a replacement' USING ERRCODE='42501'; END IF;
 IF previous.status<>'APPROVED' OR previous.treatment='ADJUST_OPENING_VAT' THEN
  RAISE EXCEPTION 'Choose the active approval with no opening VAT effect' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.prior_period_adjustments
  WHERE row_id=previous.row_id AND status='PROPOSED' AND replaces_adjustment_id IS NOT NULL) THEN
  RAISE EXCEPTION 'A replacement is already awaiting independent review' USING ERRCODE='23514'; END IF;
 SELECT w.revision INTO source_revision FROM erp_private.workbook_rows w
 JOIN erp_private.workbook_batches b USING(batch_id)
 WHERE w.row_id=previous.row_id AND b.archived_at IS NULL FOR UPDATE OF w;
 IF source_revision IS NULL THEN RAISE EXCEPTION 'The purchase source is no longer active' USING ERRCODE='23514'; END IF;
 IF p_entitlement IS NULL OR p_entitlement<previous.original_invoice_date OR p_entitlement>current_date
  OR length(btrim(coalesce(p_entitlement_ref,''))) NOT BETWEEN 3 AND 500
  OR length(btrim(coalesce(p_ledger_ref,''))) NOT BETWEEN 3 AND 500
  OR length(btrim(coalesce(p_filed_vat_ref,''))) NOT BETWEEN 3 AND 500
  OR p_net_in_opening IS NULL OR length(btrim(coalesce(p_reason,''))) NOT BETWEEN 10 AND 500 THEN
  RAISE EXCEPTION 'Confirm the entitlement date and evidence, closing ledger reference, filed VAT reference and net treatment' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.prior_period_adjustments(client_id,project_id,row_id,voucher_ref,original_invoice,original_invoice_date,
  opening_date,treatment,net_in_opening_tb,reason,proposed_by,replaces_adjustment_id,entitlement_date,
  entitlement_reference,closing_ledger_reference,filed_vat_reference,source_revision)
 VALUES(previous.client_id,previous.project_id,previous.row_id,previous.voucher_ref,previous.original_invoice,
  previous.original_invoice_date,previous.opening_date,'RECONCILED_FILED_VAT',p_net_in_opening,btrim(p_reason),
  actor_id,p_previous,p_entitlement,btrim(p_entitlement_ref),btrim(p_ledger_ref),btrim(p_filed_vat_ref),source_revision)
 RETURNING adjustment_id INTO new_id;
 INSERT INTO erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values)
 VALUES(auth.uid(),session_user,'prior_period_adjustments','PRIOR_PERIOD_REPLACEMENT_PROPOSED',new_id::text,
  jsonb_build_object('replaces_adjustment_id',p_previous,'row_id',previous.row_id,'source_revision',source_revision,
   'entitlement_date',p_entitlement,'entitlement_reference',btrim(p_entitlement_ref),'closing_ledger_reference',btrim(p_ledger_ref),
   'filed_vat_reference',btrim(p_filed_vat_ref),'net_in_opening_tb',p_net_in_opening,'vat_effect',0));
 RETURN jsonb_build_object('adjustment_id',new_id,'status','PROPOSED');
END;$$;
REVOKE ALL ON FUNCTION erp_private.propose_prior_period_replacement(uuid,date,text,text,text,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION erp_private.propose_prior_period_replacement(uuid,date,text,text,text,boolean,text) TO erp_api;

CREATE OR REPLACE FUNCTION erp_private.decide_prior_period_adjustment(p_id uuid,p_decision text,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor_id uuid;actor_category text;a erp_private.prior_period_adjustments;previous erp_private.prior_period_adjustments;source_revision bigint;
BEGIN
 SELECT x.staff_id,x.category_code INTO actor_id,actor_category FROM erp_private.actor() x;
 SELECT * INTO a FROM erp_private.prior_period_adjustments WHERE adjustment_id=p_id FOR UPDATE;
 IF actor_id IS NULL OR actor_category NOT IN('MANAGER','PARTNER') OR a.adjustment_id IS NULL OR NOT coalesce(erp_private.project_allowed(a.project_id),false) THEN
  RAISE EXCEPTION 'A Manager or Partner with project access must decide a prior-period adjustment' USING ERRCODE='42501'; END IF;
 IF p_decision NOT IN('APPROVED','REJECTED') THEN RAISE EXCEPTION 'Decision must be approve or reject' USING ERRCODE='23514'; END IF;
 IF a.status<>'PROPOSED' THEN RAISE EXCEPTION 'This adjustment has already been decided' USING ERRCODE='23514'; END IF;
 IF a.proposed_by=actor_id THEN RAISE EXCEPTION 'Another reviewer must decide an adjustment you recorded' USING ERRCODE='23514'; END IF;
 IF a.replaces_adjustment_id IS NOT NULL AND p_decision='APPROVED' THEN
  SELECT * INTO previous FROM erp_private.prior_period_adjustments WHERE adjustment_id=a.replaces_adjustment_id FOR UPDATE;
  SELECT w.revision INTO source_revision FROM erp_private.workbook_rows w
  JOIN erp_private.workbook_batches b USING(batch_id) WHERE w.row_id=a.row_id AND b.archived_at IS NULL FOR UPDATE OF w;
  IF previous.status IS DISTINCT FROM 'APPROVED' OR previous.treatment='ADJUST_OPENING_VAT'
   OR previous.row_id IS DISTINCT FROM a.row_id OR source_revision IS DISTINCT FROM a.source_revision THEN
   RAISE EXCEPTION 'The original decision or purchase source changed. Reject this proposal and review it again.' USING ERRCODE='23514'; END IF;
  UPDATE erp_private.prior_period_adjustments SET status='SUPERSEDED' WHERE adjustment_id=previous.adjustment_id;
  INSERT INTO erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values)
  VALUES(auth.uid(),session_user,'prior_period_adjustments','PRIOR_PERIOD_ADJUSTMENT_SUPERSEDED',previous.adjustment_id::text,
   jsonb_build_object('replacement_adjustment_id',p_id));
 END IF;
 UPDATE erp_private.prior_period_adjustments SET status=p_decision,decided_by=actor_id,decided_at=now(),decision_reason=p_reason WHERE adjustment_id=p_id;
 INSERT INTO erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values)
 VALUES(auth.uid(),session_user,'prior_period_adjustments','PRIOR_PERIOD_ADJUSTMENT_'||p_decision,p_id::text,
  jsonb_build_object('reason',p_reason,'vat_effect',a.vat_effect,'replaces_adjustment_id',a.replaces_adjustment_id));
 RETURN jsonb_build_object('adjustment_id',p_id,'status',p_decision);
END;$$;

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
 pa.treatment prior_period_treatment,pa.status prior_period_status,nullif(r.normalized->>'original_invoice_date','')::date original_invoice_date,
 CASE WHEN pa.row_id IS NOT NULL THEN 'Prior period' ELSE cl.match_status END credit_link_status,cl.link_role credit_link_role,cl.invoice_net credit_invoice_net,cl.credited_net credit_credited_net,cl.remaining_net credit_remaining_net
FROM erp_private.workbook_rows r
JOIN erp_private.workbook_batches b USING(batch_id)
LEFT JOIN erp_private.tax_row_reviews v USING(row_id)
LEFT JOIN erp_private.ledger_sources s ON s.source_kind='Workbook row' AND s.source_key=r.row_id::text
LEFT JOIN erp_private.ledger_journals j ON j.journal_id=s.journal_id
LEFT JOIN erp_private.ledger_assets a ON a.source_row_id=r.row_id
LEFT JOIN erp_private.prior_period_adjustments pa ON pa.row_id=r.row_id AND (pa.status='APPROVED' OR (pa.status='PROPOSED' AND pa.replaces_adjustment_id IS NULL))
LEFT JOIN erp_private.purchase_credit_links cl ON cl.row_id=r.row_id
WHERE r.dataset IN ('Purchases','Expenditure','Non-eTIMS') AND NOT r.is_split_parent AND b.archived_at IS NULL;
