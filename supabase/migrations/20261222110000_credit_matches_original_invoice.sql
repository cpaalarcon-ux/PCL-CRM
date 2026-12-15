-- A current-year supplier credit is matched to its original invoice (supplier PIN plus invoice number, same client) and shown as reducing that invoice (build 2026-12-22.1100).
-- Read-only and derived: no row is changed and no journal is created. The credit keeps posting as its own negative row exactly as before.
--  Credit rows:  Matched (within the invoice), Exceeds invoice (all credits on that invoice are more than its net), or No matching invoice (stays an open exception; it is not blocked).
--  Invoice rows: Part credited, Fully credited, or Over-credited, with the credited and remaining net.
-- Comparison is on net amounts; VAT is shown on the rows themselves and is not compared here because many credits arrive without VAT.
CREATE INDEX workbook_purchase_credit_key_idx ON erp_private.workbook_rows(client_id,upper(btrim(normalized->>'party_pin')),upper(ltrim(btrim(normalized->>'invoice'),'|')))
 WHERE dataset='Purchases' AND parent_row_id IS NULL;
CREATE VIEW erp_private.purchase_credit_links WITH(security_invoker=true) AS
WITH base AS (
 SELECT r.row_id,r.project_id,r.client_id,upper(btrim(r.normalized->>'party_pin')) pin,upper(ltrim(btrim(r.normalized->>'invoice'),'|')) inv,
  upper(ltrim(btrim(coalesce(r.normalized->>'original_invoice','')),'|')) orig,(r.normalized->>'amount')::numeric net
 FROM erp_private.workbook_rows r JOIN erp_private.workbook_batches b USING(batch_id)
 WHERE r.dataset='Purchases' AND r.parent_row_id IS NULL AND NOT r.is_split_parent AND b.archived_at IS NULL AND coalesce(r.normalized->>'amount','')<>''),
inv AS (SELECT client_id,project_id,pin,inv,sum(net) invoice_net FROM base WHERE net>0 AND pin<>'' AND inv<>'' GROUP BY client_id,project_id,pin,inv),
cr AS (SELECT * FROM base WHERE net<0 AND orig<>'' AND pin<>''),
tot AS (SELECT client_id,project_id,pin,orig,sum(-net) credited_net FROM cr GROUP BY client_id,project_id,pin,orig)
SELECT c.row_id,'Credit'::text link_role,
 CASE WHEN i.inv IS NULL THEN 'No matching invoice' WHEN t.credited_net>i.invoice_net+0.01 THEN 'Exceeds invoice' ELSE 'Matched' END match_status,
 i.invoice_net,t.credited_net,CASE WHEN i.inv IS NULL THEN NULL ELSE i.invoice_net-t.credited_net END remaining_net
FROM cr c LEFT JOIN inv i ON i.client_id=c.client_id AND i.project_id=c.project_id AND i.pin=c.pin AND i.inv=c.orig
JOIN tot t ON t.client_id=c.client_id AND t.project_id=c.project_id AND t.pin=c.pin AND t.orig=c.orig
UNION ALL
SELECT b.row_id,'Invoice',CASE WHEN t.credited_net>i.invoice_net+0.01 THEN 'Over-credited' WHEN t.credited_net>=i.invoice_net-0.01 THEN 'Fully credited' ELSE 'Part credited' END,
 i.invoice_net,t.credited_net,i.invoice_net-t.credited_net
FROM base b JOIN inv i ON i.client_id=b.client_id AND i.project_id=b.project_id AND i.pin=b.pin AND i.inv=b.inv
JOIN tot t ON t.client_id=b.client_id AND t.project_id=b.project_id AND t.pin=b.pin AND t.orig=b.inv WHERE b.net>0;
REVOKE ALL ON erp_private.purchase_credit_links FROM PUBLIC,anon,authenticated;
GRANT SELECT ON erp_private.purchase_credit_links TO erp_api;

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
LEFT JOIN erp_private.prior_period_adjustments pa ON pa.row_id=r.row_id AND pa.status<>'REJECTED'
LEFT JOIN erp_private.purchase_credit_links cl ON cl.row_id=r.row_id
WHERE r.dataset IN ('Purchases','Expenditure','Non-eTIMS') AND NOT r.is_split_parent AND b.archived_at IS NULL;
