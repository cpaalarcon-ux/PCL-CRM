-- Non-eTIMS bases: regulation references and two new bases (Partner sheet, 2 Dec 2026).
-- Source: The Tax Procedures (Electronic Tax Invoice) Regulations, 2024 (Legal Notice 64 of 2024), regulation 10(a) to (i), Kenya Law copy.
-- Nothing is approved here. A reference is entered as the proposed text on a basis still in Testing; a Partner still approves each basis under their own
-- name, with the "verified against the official source" tick. A basis that is already Active or Retired is not touched (approved wording is fixed).
-- Conditions the Partner must still confirm are in the guidance text.
UPDATE erp_private.non_etims_bases SET legal_reference=v.ref, guidance=left(guidance||' '||v.note,1000)
FROM (VALUES
 ('NE-PAYROLL','Tax Procedures (Electronic Tax Invoice) Regulations, 2024 (L.N. 64/2024), reg. 10(a) emoluments; reg. 2: income taxed under s.5 Income Tax Act','Confirm the row is employee income under section 5.'),
 ('NE-BANKCHG','Tax Procedures (Electronic Tax Invoice) Regulations, 2024 (L.N. 64/2024), reg. 10(f) fees charged by financial institutions','Confirm the charging body is a financial institution.'),
 ('NE-INTEREST','Tax Procedures (Electronic Tax Invoice) Regulations, 2024 (L.N. 64/2024), reg. 10(e) interest',''),
 ('NE-IMPORT','Tax Procedures (Electronic Tax Invoice) Regulations, 2024 (L.N. 64/2024), reg. 10(b) imports; reg. 2: EAC Customs Management Act, 2004','Imported services also fall here.'),
 ('NE-TICKET','Tax Procedures (Electronic Tax Invoice) Regulations, 2024 (L.N. 64/2024), reg. 10(d) airline passenger ticketing','Airline tickets only. Bus, rail and other tickets are not covered.'),
 ('NE-FIFEE','Tax Procedures (Electronic Tax Invoice) Regulations, 2024 (L.N. 64/2024), reg. 10(f) fees charged by financial institutions','The Regulations do not list the institutions; the Partner decides which count.'),
 ('NE-BUYERINV','Tax Procedures Act (Cap. 469) s.23A(3A); KRA Reverse Invoicing Guidelines, 25 March 2025','Not in the Regulations. Verify against the Act and the guidelines first. Seller within the KES 5 million limit; invoice raised on eCitizen.'),
 ('NE-FWHT','Tax Procedures (Electronic Tax Invoice) Regulations, 2024 (L.N. 64/2024), reg. 10(g) expenses subject to withholding tax that is a final tax','Also confirm the Income Tax Act provision that makes the tax final for this payment.'),
 ('NE-OTHER','Tax Procedures (Electronic Tax Invoice) Regulations, 2024 (L.N. 64/2024), reg. 10(i); Tax Procedures Act s.23A','Name the specific section 23A exception in the evidence note.')
) AS v(code,ref,note)
WHERE basis_code=v.code AND status='Testing' AND btrim(legal_reference)='';

INSERT INTO erp_private.non_etims_bases(basis_code,legal_category,label,guidance,legal_reference) VALUES
 ('NE-NONRES','Non-resident service','Service by a non-resident with no permanent establishment in Kenya','Evidence: the contract or invoice from the non-resident and a note that it has no permanent establishment in Kenya. The exclusion is from the invoice requirement only; withholding tax and deductibility are decided separately by the Tax Lead.','Tax Procedures (Electronic Tax Invoice) Regulations, 2024 (L.N. 64/2024), reg. 10(h) services by a non-resident without a permanent establishment in Kenya'),
 ('NE-INVALLOW','Investment allowance','Investment allowance, including internal accounting adjustment','Evidence: the PPE register record or the adjustment journal. Not for ordinary supplier purchases.','Tax Procedures (Electronic Tax Invoice) Regulations, 2024 (L.N. 64/2024), reg. 10(c) investment allowances including internal accounting adjustments')
ON CONFLICT (basis_code) DO NOTHING;
