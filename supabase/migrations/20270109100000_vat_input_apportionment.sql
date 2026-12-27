-- Input VAT apportionment for clients with taxable and exempt supplies (VAT Act, Cap. 476, section 17(6)).
-- 1. Each reviewed purchase records what it is used for: taxable supplies, exempt supplies, or both (apportioned).
--    NULL means not yet confirmed and is treated as taxable, so every existing review keeps its current claim.
-- 2. The ratio of a VAT period is saved on the VAT case result (result.apportionment.ratio_applied) by the edge function.
--    vat_apportionment_ratio reads it for journals, stock cost and the purchase ledger, so all of them use the return's ratio.
-- 3. The 90% / 10% de minimis rule is a firm setting, off until the Tax Lead confirms its legal basis. Only a Partner changes it.

ALTER TABLE erp_private.tax_row_reviews ADD COLUMN input_attribution text CHECK(input_attribution IN ('Taxable','Exempt','Mixed'));
COMMENT ON COLUMN erp_private.tax_row_reviews.input_attribution IS 'What the purchase is used for under VAT Act s.17(6): Taxable, Exempt or Mixed (apportioned). NULL = not confirmed, treated as Taxable.';

-- The applied ratio (a fraction from 0 to 1) of the latest version of the VAT return covering the date, or NULL when none is calculated.
CREATE OR REPLACE FUNCTION erp_private.vat_apportionment_ratio(p_project uuid,p_on date) RETURNS numeric
LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT CASE WHEN c.result->'apportionment'->>'ratio_applied' ~ '^[0-9]+(\.[0-9]+)?$' THEN (c.result->'apportionment'->>'ratio_applied')::numeric END
 FROM erp_private.tax_cases c
 WHERE c.project_id=p_project AND c.kind='VAT' AND c.deleted_at IS NULL AND c.starts_on<=p_on AND c.ends_on>=p_on
 ORDER BY c.amendment_no DESC LIMIT 1
$$;
GRANT EXECUTE ON FUNCTION erp_private.vat_apportionment_ratio(uuid,date) TO erp_api;

INSERT INTO erp_private.system_settings(key,value,note) VALUES('VAT_APPORTIONMENT_DE_MINIMIS','false','Off until the Tax Lead confirms the legal basis of the 90% / 10% de minimis rule.') ON CONFLICT(key) DO NOTHING;
ALTER TABLE erp_private.system_settings ADD CONSTRAINT system_settings_vat_de_minimis CHECK(key<>'VAT_APPORTIONMENT_DE_MINIMIS' OR value IN('true','false'));

CREATE OR REPLACE FUNCTION erp_private.vat_apportionment_policy_save(p_value text,p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.staff_members;
BEGIN
 a:=erp_private.actor();
 IF a.staff_id IS NULL OR a.category_code<>'PARTNER' THEN RAISE EXCEPTION 'Only a Partner can set the VAT apportionment de minimis rule' USING ERRCODE='42501'; END IF;
 IF btrim(COALESCE(p_value,'')) NOT IN('true','false') THEN RAISE EXCEPTION 'Choose yes or no' USING ERRCODE='23514'; END IF;
 IF length(btrim(COALESCE(p_note,'')))<10 THEN RAISE EXCEPTION 'Record why, with the legal reference, in at least 10 characters' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.system_settings SET value=btrim(p_value),note=btrim(p_note),updated_by=a.staff_id WHERE key='VAT_APPORTIONMENT_DE_MINIMIS';
 INSERT INTO erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values)
 VALUES(a.auth_user_id,current_user,'system_settings','VAT_APPORTIONMENT_DE_MINIMIS_SET','VAT_APPORTIONMENT_DE_MINIMIS',jsonb_build_object('value',btrim(p_value),'note',btrim(p_note)));
 RETURN jsonb_build_object('key','VAT_APPORTIONMENT_DE_MINIMIS','value',btrim(p_value));
END;$$;
REVOKE ALL ON FUNCTION erp_private.vat_apportionment_policy_save(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.vat_apportionment_policy_save(text,text) TO erp_api;

-- Purchase ledger: recoverable VAT follows the attribution, and the attribution and ratio are listed (new columns at the end).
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
  WHEN v.input_attribution='Mixed' THEN round((r.normalized->>'vat')::numeric*v.deductible_percentage/100*erp_private.vat_apportionment_ratio(r.project_id,b.period_start),2)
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
