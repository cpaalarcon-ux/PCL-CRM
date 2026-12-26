-- Preserve the exact statutory B/C fraction for new computations. Do not rewrite old snapshots.
-- Keep the prior no-sales approval restriction on the latest applicable case.
CREATE FUNCTION erp_private.vat_apportionment_detail(p_project uuid,p_on date) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT CASE WHEN c.result->'apportionment'->>'ratio_applied' ~ '^[0-9]+(\.[0-9]+)?$'
  AND (coalesce(c.result->'apportionment'->>'method','') NOT LIKE 'Recorded%'
   OR (c.status IN ('Locked','Filed') AND c.reviewed_by IS NOT NULL AND c.reviewed_by IS DISTINCT FROM c.prepared_by))
  THEN c.result->'apportionment' END
 FROM erp_private.tax_cases c
 WHERE c.project_id=p_project AND c.kind='VAT' AND c.deleted_at IS NULL AND c.starts_on<=p_on AND c.ends_on>=p_on
 ORDER BY c.amendment_no DESC LIMIT 1
$$;
CREATE OR REPLACE FUNCTION erp_private.vat_apportionment_ratio(p_project uuid,p_on date) RETURNS numeric
LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT (erp_private.vat_apportionment_detail(p_project,p_on)->>'ratio_applied')::numeric
$$;
CREATE FUNCTION erp_private.vat_apportionment_fraction(p_project uuid,p_on date) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT erp_private.vat_apportionment_detail(p_project,p_on)->'ratio_fraction'
$$;

-- Match the JavaScript signed integer-cent calculation without an early rounded ratio or floating result.
-- Existing cases with no saved exact fraction use the original numeric calculation.
CREATE FUNCTION erp_private.vat_apportionment_claim(p_project uuid,p_on date,p_vat numeric,p_pct numeric) RETURNS numeric
LANGUAGE plpgsql STABLE SET search_path TO '' AS $$
DECLARE detail jsonb; f jsonb; n numeric; d numeric; numerator numeric; denominator numeric;
BEGIN
 detail:=erp_private.vat_apportionment_detail(p_project,p_on);
 IF detail IS NULL OR p_vat IS NULL OR p_pct IS NULL OR p_pct<0 OR p_pct>100 THEN RETURN NULL; END IF;
 f:=detail->'ratio_fraction';
 IF f IS NULL THEN RETURN round(p_vat*p_pct/100*(detail->>'ratio_applied')::numeric,2); END IF;
 IF coalesce(f->>'numerator','')!~'^[0-9]{1,16}$' OR coalesce(f->>'denominator','')!~'^[0-9]{1,16}$' THEN RETURN NULL; END IF;
 n:=(f->>'numerator')::numeric; d:=(f->>'denominator')::numeric;
 IF d<=0 OR n>d THEN RETURN NULL; END IF;
 numerator:=round(abs(p_vat)*100)*round(p_pct*10000)*n;
 denominator:=d*1000000;
 RETURN sign(p_vat)*div(numerator+denominator/2,denominator)/100;
END;
$$;
REVOKE ALL ON FUNCTION erp_private.vat_apportionment_detail(uuid,date),erp_private.vat_apportionment_fraction(uuid,date),erp_private.vat_apportionment_claim(uuid,date,numeric,numeric) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION erp_private.vat_apportionment_detail(uuid,date),erp_private.vat_apportionment_ratio(uuid,date),erp_private.vat_apportionment_fraction(uuid,date),erp_private.vat_apportionment_claim(uuid,date,numeric,numeric) TO erp_api;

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
 CASE WHEN v.source_revision=r.revision AND v.decision='Eligible' THEN
  CASE WHEN v.input_attribution='Exempt' THEN 0
  WHEN v.input_attribution='Mixed' THEN erp_private.vat_apportionment_claim(r.project_id,b.period_start,(r.normalized->>'vat')::numeric,v.deductible_percentage)
  ELSE round((r.normalized->>'vat')::numeric*v.deductible_percentage/100,2) END
 ELSE NULL END recoverable_vat,
 j.journal_id,j.status posting_status,j.journal_date,j.reference posting_reference,
 a.asset_id,a.status asset_status,
 EXISTS(SELECT 1 FROM erp_private.ledger_journals reversal WHERE reversal.reversal_of=j.journal_id AND reversal.status='Posted') has_posted_reversal,
 pa.treatment prior_period_treatment,pa.status prior_period_status,nullif(r.normalized->>'original_invoice_date','')::date original_invoice_date,
 CASE WHEN pa.row_id IS NOT NULL THEN 'Prior period' ELSE cl.match_status END credit_link_status,cl.link_role credit_link_role,cl.invoice_net credit_invoice_net,cl.credited_net credit_credited_net,cl.remaining_net credit_remaining_net,
 v.input_attribution,CASE WHEN v.input_attribution='Mixed' THEN erp_private.vat_apportionment_ratio(r.project_id,b.period_start) END apportionment_ratio
FROM erp_private.workbook_rows r
JOIN erp_private.workbook_batches b USING(batch_id)
LEFT JOIN erp_private.tax_row_reviews v USING(row_id)
LEFT JOIN erp_private.ledger_sources s ON s.source_kind='Workbook row' AND s.source_key=r.row_id::text
LEFT JOIN erp_private.ledger_journals j ON j.journal_id=s.journal_id
LEFT JOIN erp_private.ledger_assets a ON a.source_row_id=r.row_id
LEFT JOIN erp_private.prior_period_adjustments pa ON pa.row_id=r.row_id AND (pa.status='APPROVED' OR (pa.status='PROPOSED' AND pa.replaces_adjustment_id IS NULL))
LEFT JOIN erp_private.purchase_credit_links cl ON cl.row_id=r.row_id
WHERE r.dataset IN ('Purchases','Expenditure','Non-eTIMS') AND NOT r.is_split_parent AND b.archived_at IS NULL;
