// Read-only payment summary for commercial invoice copies. The issue-time brought_forward
// value, source invoice totals and all ledger entries remain unchanged.
const round=value=>Math.round((Number(value)+Number.EPSILON)*100)/100;
const positive=value=>Math.max(0,round(value||0));
const normalizeRef=value=>String(value??'').trim().toUpperCase();
const embeddedArrears=/\b(?:balance\s+b\s*\/\s*f|balance\s+brought\s+forward|arrears\s+from\s+prior\s+(?:billing\s+)?period)\b/i;

// The two sources have different authoritative balance functions. Use existing row-level
// permissions, one client and one legal issuing firm; do not sum stored carried-forward figures.
// Earlier means a strictly earlier invoice date; same-day and later invoices remain separate.
// A duplicate reference across sources is a reconciliation exception, not a second debt.
export async function invoicePreviousOutstanding(tx,{client_id,firm_id,invoice_date,invoice_number}){
 const date=invoice_date instanceof Date?invoice_date.toISOString().slice(0,10):String(invoice_date).slice(0,10);
 const reference=normalizeRef(invoice_number);
 const [r]=await tx`with nexus as (
  select x.invoice_number as reference,greatest(x.total_amount-coalesce((select sum(p.amount) from erp_private.payments p where p.invoice_id=x.invoice_id),0)-erp_private.invoice_credited(x.invoice_id),0) as outstanding
  from erp_private.invoices x where x.client_id=${client_id} and x.firm_id=${firm_id} and x.status='Posted' and x.deleted_at is null and x.invoice_date<${date}::date and erp_private.billing_allowed(x.project_id,x.client_id,x.firm_id,false)
 ), history as (
  select d.reference,greatest(erp_private.prior_billing_outstanding(d.doc_id),0) as outstanding
  from erp_private.prior_billing_documents d where d.client_id=${client_id} and d.firm_id=${firm_id} and d.kind='Invoice' and d.doc_date<${date}::date and erp_private.firm_allowed(d.firm_id)
 )
 select erp_private.prior_billing_reader() as can_read_history,
 coalesce((select sum(outstanding) from nexus),0)+coalesce((select sum(outstanding) from history),0) as balance,
 exists(select 1 from nexus n join history h on upper(trim(n.reference))=upper(trim(h.reference)))
 or exists(select 1 from nexus where upper(trim(reference))=${reference})
 or exists(select 1 from history where upper(trim(reference))=${reference}) as duplicate_reference`;
 if(!r?.can_read_history)return {amount:null,reason:'Previous balance requires an authorised billing review.'};
 if(r.duplicate_reference)return {amount:null,reason:'Previous balance requires reconciliation of duplicate invoice references.'};
 return {amount:positive(r.balance),reason:''};
}

// On an imported document which explicitly includes carried-forward arrears, a combined
// payable amount could double-count them. Keep the posted invoice and refer to the statement.
export const hasEmbeddedArrears=lines=>(lines||[]).some(line=>embeddedArrears.test(String(line.description||'')));

export function invoicePaymentSummary(invoice,historical=false){
 const net=Number(invoice.net_amount||0),vat=Number(invoice.vat_amount||0);
 const total=round(historical&&invoice.original_total!=null?invoice.original_total:net+vat);
 const knownHistorical=historical&&invoice.outstanding_balance!=null&&Number.isFinite(Number(invoice.outstanding_balance));
 const paid=knownHistorical?positive(total-Number(invoice.outstanding_balance)):positive(invoice.paid_amount);
 const credited=knownHistorical?0:positive(invoice.credited_amount);
 const writtenOff=knownHistorical?0:positive(invoice.written_off_amount);
 const withheld=knownHistorical?0:positive(invoice.withheld_amount);
 const currentDue=knownHistorical?positive(invoice.outstanding_balance):positive(total-paid-credited-writtenOff-withheld);
 let previous=Object.hasOwn(invoice,'previous_outstanding')?
  (invoice.previous_outstanding==null?null:positive(invoice.previous_outstanding)):
  historical?0:positive(invoice.brought_forward);
 let reason=invoice.previous_balance_note||'';
 if(historical&&hasEmbeddedArrears(invoice.lines)){
  previous=null;reason='The source invoice includes carried-forward arrears. Reconcile against the client statement before combining balances.';
 }
 return {net,vat,total,paid,credited,writtenOff,withheld,currentDue,previousDue:previous,totalDue:previous==null?null:round(currentDue+previous),reason};
}
