// PCL Nexus finance PDFs use the issuer-aware Executive Neutral renderer.
// Invoice PDF: laid out by the ERP, not printed from the browser. Header with the firm's logo, name and contact line; invoice number
// and date; Bill To; a lines table; a totals block (net, VAT, this invoice, paid, balance brought forward, total due); payment
// instructions; and, once recorded, the eTIMS number and QR. A draft carries a DRAFT watermark. The same record gives the same bytes.
import {qrMatrix,safe,wrap} from './letter-pdf.mjs';
import {formatDay} from './suite-rules.mjs';
import {executiveInvoicePdf,receiptPdf,statementPdf,executiveFileName} from './executive-financial-pdf.mjs';
const money=v=>Number(v||0).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
export const ETIMS_WATERMARK='DRAFT - NOT A VALID KRA eTIMS TAX INVOICE';
export const ETIMS_CREDIT_WATERMARK='NOT YET RECORDED AS A KRA eTIMS CREDIT NOTE';
export const THANKS='Thank you for your continued trust and partnership. We truly appreciate your business.';
const priorBalanceLabel=/^\s*(?:balance\s+b\s*\/\s*f|balance brought forward|arrears from prior (?:billing )?period)\b/i;

function priorFeeAmounts(lines, originalCents) {
 const amounts=lines.map(line=>line.quantity==null||line.unit_price==null
  ? null : Math.round(Number(line.quantity)*Number(line.unit_price)*100));
 return amounts.every(Number.isFinite)&&amounts.reduce((sum,amount)=>sum+amount,0)===originalCents?amounts:null;
}

function priorInvoiceRows(invoice, totals, credit, broughtForward) {
 if(credit)return [['Net Amount',totals.net,false],['VAT',totals.vat,false],['Total Credit',invoice.original_total,true]];

 const rows=[];
 const originalCents=Math.round(Number(invoice.original_total)*100);
 const dueCents=Math.round(Number(invoice.outstanding_balance)*100);
 if(broughtForward>0&&broughtForward<=originalCents){
  rows.push(['Current Invoice Amount',(originalCents-broughtForward)/100,false],['Balance Brought Forward',broughtForward/100,false]);
 }
 rows.push(['Original Invoice Amount',invoice.original_total,true]);
 rows.push(['Less Amounts Applied',Math.max(0,originalCents-dueCents)/100,false]);
 rows.push(['Total Due',invoice.outstanding_balance,true]);
 return rows;
}

function priorServiceDates(description) {
 return description.replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\s+to\s+(\d{1,2})\/(\d{1,2})\/(\d{4})\b/gi,(range,a,b,y,c,d,z)=>{
  const dayFirst=Number(a)>12||Number(c)>12;
  const monthFirst=Number(b)>12||Number(d)>12;
  if(dayFirst===monthFirst)return range;
  const iso=(x,m,year)=>`${year}-${m.padStart(2,'0')}-${x.padStart(2,'0')}`;
  const from=dayFirst?iso(a,b,y):iso(b,a,y);
  const to=dayFirst?iso(c,d,z):iso(d,c,z);
  const valid=value=>{const date=new Date(value+'T00:00:00Z');return Number.isFinite(date.valueOf())&&date.toISOString().slice(0,10)===value;};
  return valid(from)&&valid(to)&&from<=to?`${formatDay(from)} to ${formatDay(to)}`:range;
 });
}

function priorDescription(value) {
 return priorServiceDates(String(value||'')
  .replace(/\b(?:historical copy|system[- ]generated|balance at import|(?:copy of the )?previous[- ]system record)\b/gi,'')
  .replace(/\bbalance\s+b\s*\/\s*f\b/gi,'Arrears from Prior Billing Period')
  .replace(/\btax compilation\s+(?:and|&)\s+compliance(?: services)?\b|\btax comp\b\.?(?![\w])/gi,'Tax Compilation & Compliance Services')
  .split(/\r?\n/).map(line=>line.trim().replace(/^[\s:|–—-]+|[\s:|–—-]+$/g,''))
  .filter(Boolean).join('\n'));
}
export function invoiceTotals(i){
 const net=Number(i.net_amount),vat=Number(i.vat_amount),total=Math.round((net+vat+Number.EPSILON)*100)/100,paid=Number(i.paid_amount||0),credited=Number(i.credited_amount||0),bf=Number(i.brought_forward||0);
 return {net,vat,total,paid,credited,brought_forward:bf,due:Math.round((total-paid-credited+bf+Number.EPSILON)*100)/100};
}
export async function invoicePdf(d,PDFLib){ return executiveInvoicePdf(d,PDFLib); }
export {receiptPdf,statementPdf,executiveFileName};
