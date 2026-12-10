import {fail} from './validation.mjs';

const month = value => (value instanceof Date ? value.toISOString() : String(value ?? '')).slice(0, 7);

export function priorPeriodCredit(group, row, reportingPeriod) {
 if (group !== 'Purchases' || !(Number(row?.amount) < 0) || !row.original_invoice_date) return false;
 const original = month(row.original_invoice_date), credit = month(row.date), reported = month(reportingPeriod || row.return_month);
 return [credit, reported].some(period => period && original < period);
}

export function currentCreditCheck(review, sourceRevision) {
 return Boolean(review?.credit_checked_by && String(review.credit_checked_revision) === String(sourceRevision));
}

export function assertCreditApproval(actor, source, review) {
 if (!['MANAGER', 'PARTNER'].includes(actor.category_code)) fail(403, 'A Manager or Partner must approve a prior-period purchase credit.');
 if (!currentCreditCheck(review, source.revision)) fail(400, 'A Supervisor must check this prior-period credit on its current source revision before approval.');
 if (review.credit_checked_by === actor.staff_id) fail(403, 'A different Manager or Partner must approve this credit.');
}

export function readCreditClaimEvidence(input, reportingPeriod) {
 const original = String(input.original_vat_claimed ?? '').trim();
 const share = String(input.credit_deductible_share ?? '').trim();
 const reference = String(input.credit_claim_reference ?? '').trim();
 const receipt = String(input.credit_receipt_month ?? '').trim();
 if (!/^\d{1,12}(\.\d{1,2})?$/.test(original)) fail(400, 'Enter the original VAT actually claimed, in KES to two decimals. Enter zero only if confirmed.');
 if (!/^\d{1,3}(\.\d{1,4})?$/.test(share) || Number(share) > 100) fail(400, 'Enter the deductible share applicable to this credit, from 0% to 100%.');
 if (!reference || reference.length > 500) fail(400, 'Enter the original filed VAT return or equivalent claim evidence reference.');
 if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(receipt) || receipt !== month(reportingPeriod)) fail(400, 'The confirmed credit receipt month must match the VAT reporting month of the source row.');
 if (Number(original) === 0 && Number(share) !== 0) fail(400, 'A credit against an invoice with no original VAT claim must have a zero deductible share.');
 return {original_vat_claimed:Number(original),deductible_share:Number(share),receipt_month:receipt,evidence_reference:reference};
}

export function assertCreditClaimLimit({evidence, vat, percentage, approvedCredits}) {
 if (!evidence) fail(400, 'Ask a Supervisor to record the original VAT claim and receipt month before approving this credit.');
 if (vat == null || !Number.isFinite(Number(vat)) || Number(vat) > 0) fail(400, 'Confirm the actual signed VAT amount on the credit note before approval.');
 if (percentage !== evidence.deductible_share) fail(400, 'The approval share must match the deductible share verified by the Supervisor.');
 const original = Math.round(evidence.original_vat_claimed * 100);
 const reduction = (value, share) => -Math.round(Math.round(Number(value) * 100) * Number(share) / 100);
 let total = reduction(vat, percentage);
 for (const credit of approvedCredits) {
  if (credit.credit_claim_evidence && Math.round(credit.credit_claim_evidence.original_vat_claimed * 100) !== original)
   fail(400, 'Approved credits for this supplier invoice record a different original VAT claim. Reconcile the evidence before approving.');
  if (credit.decision === 'Eligible') {
   if (credit.vat == null) fail(400, 'An earlier approved credit is missing VAT. Reconcile it before approving this credit.');
   total += reduction(credit.vat, credit.deductible_percentage);
  }
 }
 if (total > original) fail(400, 'The combined VAT reduction on credits exceeds the VAT actually claimed on the original invoice.');
}

export function creditDateConflicts(credits, invoices) {
 const dates = new Map();
 const invoiceKey = invoice => String(invoice).trim().replace(/^\|/, '').toUpperCase();
 const supplierKey = pin => String(pin ?? '').trim().toUpperCase();
 for (const invoice of invoices) {
  if (!(invoice.amount > 0) || !invoice.invoice || !invoice.date) continue;
  const id = invoiceKey(invoice.invoice), supplier = supplierKey(invoice.party_pin);
  if (!dates.has(id)) dates.set(id, new Map());
  const suppliers = dates.get(id);
  if (!suppliers.has(supplier)) suppliers.set(supplier, new Set());
  suppliers.get(supplier).add(invoice.date);
 }
 return credits.flatMap(({source_row, row}) => {
  if (!(row.amount < 0) || !row.original_invoice || !row.original_invoice_date) return [];
  const suppliers = dates.get(invoiceKey(row.original_invoice));
  if (!suppliers) return [];
  const matching = suppliers.get(supplierKey(row.party_pin));
  if (matching?.size === 1 && matching.has(row.original_invoice_date)) return [];
  const conflict = {row: source_row, invoice: row.invoice, recorded_date: row.original_invoice_date, invoice_dates: [...(matching || [])].sort()};
  if (!matching) conflict.reason = 'The original invoice reference matches a different supplier. Check the supplier and original reference.';
  return [conflict];
 });
}
