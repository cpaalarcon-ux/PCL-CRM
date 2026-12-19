-- Tax & Returns working area, follow-up (18 Dec 2026). The person confirmed the account codes proposed in design v5/v6.
-- 1. New accounts: KRA penalties and interest, and TOT / MRI payables, with the codes the person confirmed. Like every account added
--    after the shipped catalogue they start as Drafts: a Manager proposes them (Settings, starter drafts) and a different Partner
--    approves them, with their statement lines. They reach a client chart once a chart that includes them is approved.
-- 2. SEPT (significant economic presence tax) becomes a tax case kind. Its rate comes only from the approved KE_SEPT rule.
INSERT INTO erp_private.account_catalog(code,name,account_group,route,category_code,statement,tax_note,evidence,notes,is_legacy,asset_class,catalog_version,status)
SELECT code,name,account_group,route,category_code,statement,tax_note,evidence,notes,false,null,'COA-2026-12-18-TAX','Draft'
FROM (VALUES
 ('65045','Interest on late tax - add back','Expenditure',2,'EXP05','Profit or loss','Tax adjustment review: not deductible','KRA assessment / iTax ledger','Interest charged by KRA on late tax. Penalties stay on 65040.'),
 ('21616','Turnover tax payable','Tax / statutory liabilities',null,'LIAB','Statement of financial position','Tax control','Tax filings + payment records','TOT charged on gross receipts; cleared by the TOT payment'),
 ('21617','Monthly rental income tax payable','Tax / statutory liabilities',null,'LIAB','Statement of financial position','Tax control','Tax filings + payment records','MRI charged on gross residential rent; cleared by the MRI payment'),
 ('21618','KRA penalties payable','Tax / statutory liabilities',null,'LIAB','Statement of financial position','Tax control','KRA assessment / iTax ledger','Penalties charged by KRA and not yet paid'),
 ('21619','KRA interest payable','Tax / statutory liabilities',null,'LIAB','Statement of financial position','Tax control','KRA assessment / iTax ledger','Interest charged by KRA and not yet paid')
) AS v(code,name,account_group,route,category_code,statement,tax_note,evidence,notes)
ON CONFLICT (code) DO NOTHING;
INSERT INTO erp_private.account_statement_map(account_code,line_code,effective_from,reason)
SELECT m.code,m.line,DATE '2025-01-01','Proposed with the tax penalty accounts (18 Dec 2026); awaiting Partner approval of the mapping'
FROM (VALUES('65045','PL.OTHER_OPEX'),('21616','SFP.INCOME_TAX'),('21617','SFP.INCOME_TAX'),('21618','SFP.OTHER_STATUTORY'),('21619','SFP.OTHER_STATUTORY')) AS m(code,line)
WHERE NOT EXISTS(SELECT 1 FROM erp_private.account_statement_map s WHERE s.account_code=m.code);

ALTER TABLE erp_private.tax_cases DROP CONSTRAINT tax_cases_kind_check;
ALTER TABLE erp_private.tax_cases ADD CONSTRAINT tax_cases_kind_check CHECK(kind IN ('VAT','PAYE','Company','Partnership','Individual','TOT','MRI','WHT','CGT','Housing levy','SHIF','NSSF','NITA','Fringe benefit','Deemed interest','SEPT'));
