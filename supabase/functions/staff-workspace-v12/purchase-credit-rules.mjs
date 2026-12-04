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
