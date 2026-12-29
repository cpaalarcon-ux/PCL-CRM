// Withholding VAT (build 2834). Pure functions. No rate is held here: the rate on a line is the one in the effective-dated KE_WH_VAT rule on the payment date.
// Supplier side: a certificate received is linked to the sales invoices it covers, and the credit is claimed only when those lines add up to the credit.
// Agent side: the schedule of VAT withheld from suppliers, in the layout of KRA's Withholding VAT return (workbook version 6.0.6): section A and section B.
// The key of the rule in the tax rate library (withholding VAT, percent of the taxable value).
export const RATE_KEY='KE_WH_VAT';
export const LIABILITY='21030',PAYABLES='20000';
export const LAYOUT={code:'WHTVAT-6.0.6',label:'KRA Withholding VAT return, sections A and B',source:'KRA Withholding VAT workbook version 6.0.6 supplied by the firm'};
export const PIN_RE=/^[A-Z][0-9]{9}[A-Z]$/;
const cents=v=>Math.round((Number(v)||0)*100),kes=c=>Math.round(c)/100;
const day=v=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
const dmy=v=>{const s=day(v);return /^\d{4}-\d{2}-\d{2}$/.test(s)?`${s.slice(8)}/${s.slice(5,7)}/${s.slice(0,4)}`:'';};
const up=v=>String(v||'').trim().toUpperCase();

// Net x rate, worked on whole cents and thousandths of a percent so no floating-point error creeps in.
// exact: the amount to the cent, half rounded up, kept in the books. whole: the KRA layout's CEILING(ROUND(net,2)*rate/100,1), the whole shilling used in the file.
export function withheldVat(net,rate){
 const n=BigInt(cents(net)),r=BigInt(Math.round(Number(rate)*1000));
 if(n<=0n||r<=0n)return {exact:0,whole:0};
 const exact=(n*r+50000n)/100000n,whole=(n*r+9999999n)/10000000n;
 return {exact:Number(exact)/100,whole:Number(whole)};
}
// The rule in force on a date, from the approved (or staging-test) rate rules supplied. Nothing is assumed when there is none.
export function ruleOn(rules,at){
 const d=day(at),ok=(rules||[]).filter(r=>r.rate_key===RATE_KEY&&day(r.effective_from)<=d&&day(r.effective_to)>=d);
 if(ok.length>1)return {error:`More than one approved version of the withholding VAT rule covers ${d}. Ask the Partner to end one.`};
 if(!ok.length)return {error:`There is no approved withholding VAT rate covering ${d}. A Manager or Partner adds the rule ${RATE_KEY} (rule type VAT, rate in %) under Settings, then approves it.`};
 const rate=Number(ok[0].parameters?.rate);
 if(!(rate>0&&rate<=100))return {error:'The withholding VAT rule has no usable rate.'};
 return {rule:ok[0],rate};
}
export function agentLineIssues(l,{clientPin,month}={}){
 const out=[],pin=up(l.supplier_pin);
 if(!PIN_RE.test(pin))out.push('Enter the supplier PIN in the KRA format (a letter, nine digits, a letter).');
 if(clientPin&&pin===up(clientPin))out.push('The supplier PIN cannot be the taxpayer\'s own PIN.');
 if(String(l.supplier_name||'').trim().length<2)out.push('Enter the supplier name.');
 const inv=String(l.invoice_no??'').trim();
 if(!inv)out.push('Enter the supplier invoice number.');else if(inv.length>40)out.push('The invoice number is longer than the 40 characters the KRA return accepts.');
 if(!(Number(l.invoice_net)>0))out.push('The invoice amount (before VAT) must be above zero.');
 if(!day(l.invoice_date))out.push('Enter the invoice date.');
 if(!day(l.payment_date))out.push('Enter the date the supplier was paid.');
 else{
  if(day(l.invoice_date)&&day(l.invoice_date)>day(l.payment_date))out.push('The invoice date cannot be after the payment date.');
  if(month&&day(l.payment_date).slice(0,7)!==month)out.push(`The payment date is not in ${month}. Every line of one return has a payment date in the same month.`);
 }
 return out;
}
// The supplier-side link: do the invoice lines add up to the credit, and is each invoice in the retained KRA sales CSV?
export function certificateState(credit,lines,salesInvoices){
 const total=(lines||[]).reduce((s,x)=>s+cents(x.vat_withheld),0),amount=cents(credit?.erp_amount),diff=amount-total;
 const known=new Set((salesInvoices||[]).map(x=>String(x).trim().toUpperCase()));
 const notInCsv=known.size?(lines||[]).filter(x=>!known.has(String(x.invoice_no).trim().toUpperCase())).map(x=>x.invoice_no):[];
 const problems=[];
 if(!(lines||[]).length)problems.push('No sales invoices are linked to this certificate yet.');
 else if(diff!==0)problems.push(`The invoice lines add up to ${kes(total).toFixed(2)}, which differs from the credit of ${kes(amount).toFixed(2)} by ${kes(Math.abs(diff)).toFixed(2)}.`);
 return {linked_total:kes(total),credit_amount:kes(amount),difference:kes(diff),complete:!problems.length,problems,not_in_sales_csv:notInCsv,csv_checked:known.size>0};
}
export function certificateLineIssues(l,{clientPin}={}){
 const out=[];
 if(!PIN_RE.test(up(l.withholder_pin)))out.push('Enter the PIN of the customer who withheld, in the KRA format.');
 if(clientPin&&up(l.withholder_pin)===up(clientPin))out.push('The withholder cannot be the taxpayer itself.');
 if(String(l.withholder_name||'').trim().length<2)out.push('Enter the name of the customer who withheld.');
 if(!String(l.certificate_no??'').trim())out.push('Enter the certificate number.');
 if(!String(l.invoice_no??'').trim())out.push('Enter the sales invoice number exactly as issued.');
 if(!(Number(l.invoice_net)>0))out.push('The invoice amount (before VAT) must be above zero.');
 if(!(Number(l.vat_withheld)>0))out.push('The VAT withheld must be above zero.');
 if(day(l.certificate_date)&&day(l.invoice_date)&&day(l.certificate_date)<day(l.invoice_date))out.push('The certificate cannot be dated before the invoice.');
 return out;
}
// The two sheets of the KRA return. Section B amounts are the whole-shilling figures the KRA workbook calculates; the adjustment-voucher and OAV/RAV
// totals depend on vouchers the ERP does not hold, so they are left for iTax and the file says so.
export function scheduleSheets({lines,client,month}){
 const live=(lines||[]).filter(l=>l.status==='Active'),issues=[];
 const rows=live.map(l=>{const w=withheldVat(l.invoice_net,l.rate);return [up(l.supplier_pin),String(l.invoice_no),dmy(l.invoice_date),kes(cents(l.invoice_net)),dmy(l.payment_date),Number(l.rate),w.whole];});
 const total=rows.reduce((s,r)=>s+r[6],0);
 if(!live.length)issues.push('There are no active lines in this month, and the KRA return needs at least one.');
 const months=new Set(live.map(l=>day(l.payment_date).slice(0,7)));
 if(months.size>1)issues.push('The payment dates fall in more than one month. Prepare one return per month.');
 if(!client?.kra_pin)issues.push('The client\'s KRA PIN is not recorded.');
 for(const l of live)for(const m of agentLineIssues(l,{clientPin:client?.kra_pin,month}))issues.push(`${l.invoice_no}: ${m}`);
 issues.push('Totals B (withholding adjustment vouchers) and C (OAV/RAV) depend on vouchers the ERP does not hold. Enter them from iTax; the payable figure below assumes both are nil.');
 const sheets=[
  ['A_Basic_Info',['Field','Value'],[['Personal Identification Number',client?.kra_pin||''],['Tax Head','VAT'],['Tax Sub Head','Withholding - VAT'],['Payment Type','Self Assessment Tax']]],
  ['B_VAT_WHT_Dtls',['PIN of Withholdee','Invoice Number','Invoice Date','Invoice Amount (Exclusive of VAT) (Ksh)','Payment Date to Supplier/Withholdee','Withholding VAT Rate (%)','Withholding VAT Amount (Ksh)'],[...rows,
   ['Total Withholding VAT Amount (Ksh) (A)','','','','','',total],['Total Amount of Withholding Adjustment Voucher (B)','','','','','','Enter from iTax'],['Total Amount of OAV/RAV (C)','','','','','','Enter from iTax'],['Total Withholding VAT Payable (Ksh)','','','','','',total]]]
 ];
 return {sheets,issues,counts:{lines:rows.length},totals:{withheld_whole:total,withheld_exact:kes(live.reduce((s,l)=>s+cents(l.vat_withheld),0))}};
}

// ---- The uploaded KRA template and its match with the purchases (tables in 20270310100000_withholding_vat_from_purchases.sql) ----
// Codes are never read from the file: a line takes them from its purchase invoice, and columns with codes are named back to the staff as not read.
export const TEMPLATE_HEADS=['PIN of Withholdee','Name of Withholdee','Invoice Number','Invoice Date','Invoice Amount (Exclusive of VAT) (Ksh)','Payment Date to Supplier/Withholdee','Withholding VAT Rate (%)','Withholding VAT Amount (Ksh)'];
export const TEMPLATE_SHEET='B_VAT_WHT_Dtls',MAX_UPLOAD=2000;
const NEED={supplier_pin:'PIN of Withholdee',invoice_no:'Invoice Number',invoice_date:'Invoice Date',invoice_net:'Invoice Amount (Exclusive of VAT)',payment_date:'Payment Date'};
export function headKey(v){
 const t=String(v??'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();if(!t)return '';
 if(/\b(routing|t ?b|item code|account code|category code)\b/.test(t))return 'codes';
 if(/\bpin\b/.test(t))return 'supplier_pin';if(/payment date|date (of payment|paid)/.test(t))return 'payment_date';if(/invoice date/.test(t))return 'invoice_date';
 if(/\brate\b/.test(t))return 'file_rate';if(/withholding vat amount|vat withheld/.test(t))return 'file_withheld';
 if(/invoice (number|no)\b/.test(t))return 'invoice_no';if(/invoice amount|taxable (value|amount)|exclusive of vat/.test(t))return 'invoice_net';if(/\bname\b/.test(t))return 'supplier_name';
 return '';
}
const real=s=>{const d=new Date(s+'T00:00:00Z');return !isNaN(d.getTime())&&d.toISOString().slice(0,10)===s?s:'';};
export function fileDate(v){
 if(v instanceof Date)return isNaN(v.getTime())?'':v.toISOString().slice(0,10);
 const t=String(v??'').trim(),i=t.match(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/),d=t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
 return i?real(`${i[1]}-${i[2]}-${i[3]}`):d?real(`${d[3]}-${d[2].padStart(2,'0')}-${d[1].padStart(2,'0')}`):'';
}
const fileNumber=v=>{if(v===''||v==null)return null;const n=typeof v==='number'?v:Number(String(v).replace(/[,\s]/g,''));return Number.isFinite(n)?n:NaN;};
// grid: every row of the sheet as an array of plain values. Finds the heading row, leaves out blank rows and KRA's totals, and names every wrong cell.
export function readTemplate(grid,{today,clientPin}={}){
 const at=grid.slice(0,20).findIndex(r=>{const k=r.map(headKey);return k.includes('supplier_pin')&&k.includes('invoice_no');});
 if(at<0)return {problem:'The sheet needs the heading row of KRA\'s section B, with "PIN of Withholdee" and "Invoice Number".',lines:[],errors:[],codes_ignored:false};
 const keys=grid[at].map(headKey),missing=Object.keys(NEED).filter(k=>!keys.includes(k));
 if(missing.length)return {problem:`The sheet is missing the column ${missing.map(k=>`"${NEED[k]}"`).join(', ')}.`,lines:[],errors:[],codes_ignored:false};
 const lines=[],errors=[];let codes=false;
 for(let i=at+1;i<grid.length;i++){
  const raw=grid[i],v={};if(raw.every(c=>c==null||String(c).trim()===''))continue;
  keys.forEach((k,c)=>{if(k==='codes'){if(String(raw[c]??'').trim())codes=true;}else if(k&&v[k]===undefined)v[k]=raw[c];});
  if(/^total/i.test(String(v.supplier_pin??'').trim())||/^total/i.test(String(raw[0]??'').trim()))continue;
  const row=i+1,bad=(column,issue)=>errors.push({row,column,issue}),rate=fileNumber(v.file_rate),held=fileNumber(v.file_withheld),net=fileNumber(v.invoice_net);
  const l={source_row:row,supplier_pin:up(v.supplier_pin),supplier_name:String(v.supplier_name??'').trim().slice(0,200),invoice_no:String(v.invoice_no??'').trim(),invoice_date:fileDate(v.invoice_date),invoice_net:kes(cents(net)),payment_date:fileDate(v.payment_date),
   file_rate:rate===null?null:rate>0&&rate<1?Math.round(rate*100000)/1000:rate,file_withheld:held===null?null:kes(cents(held))};
  if(!PIN_RE.test(l.supplier_pin))bad('PIN of Withholdee','Enter the supplier PIN as a letter, nine digits and a letter.');else if(clientPin&&l.supplier_pin===up(clientPin))bad('PIN of Withholdee','This is the client\'s own PIN.');
  if(!l.invoice_no||l.invoice_no.length>40)bad('Invoice Number','Enter the invoice number, at most 40 characters.');
  if(!(net>0))bad('Invoice Amount','Enter the amount before VAT that this payment covers, above zero.');
  if(!l.invoice_date)bad('Invoice Date','Enter a real date, as day/month/year.');
  if(!l.payment_date)bad('Payment Date','Enter a real date, as day/month/year.');
  else{if(l.invoice_date&&l.invoice_date>l.payment_date)bad('Payment Date','The payment is dated before the invoice.');if(today&&l.payment_date>today)bad('Payment Date','The payment date has not come yet.');}
  if(rate!==null&&!(rate>=0&&rate<=100))bad('Withholding VAT Rate','Enter the rate as a percentage, or leave it empty.');if(held!==null&&!(held>=0))bad('Withholding VAT Amount','Enter the amount in shillings, or leave it empty.');
  lines.push(l);
 }
 return {lines,errors,codes_ignored:codes,problem:!lines.length?'The sheet has no lines under its headings.':lines.length>MAX_UPLOAD?`Upload at most ${MAX_UPLOAD} lines in one file.`:''};
}
// The same as erp_private.sales_invoice_key: no spaces, signs, capitals or leading zeros.
export const invoiceKey=v=>String(v??'').toLowerCase().replace(/[^a-z0-9]/g,'').replace(/^0+/,'');
// The purchase rows of one supplier invoice: a purchase listed on several rows, one per VAT category, is one invoice. Credit notes against it reduce what is left to withhold on.
export function purchaseInvoices(rows){
 const by=new Map(),credits=[];
 for(const r of rows||[]){if(r.archived)continue;if(r.is_credit){credits.push(r);continue;}
  const pin=up(r.normalized?.party_pin),date=day(r.normalized?.date),k=[r.invoice_key,pin,pin?'':up(r.normalized?.party),date].join('|');(by.get(k)||by.set(k,{key:k,invoice_key:r.invoice_key,pin,date,party:String(r.normalized?.party||'').trim(),invoice_no:String(r.normalized?.invoice||'').trim(),rows:[]}).get(k)).rows.push(r);}
 return [...by.values()].map(g=>{const left=g.rows.filter(r=>r.taxable).reduce((n,r)=>n+cents(r.net),0)-credits.filter(c=>c.taxable&&c.invoice_key===g.invoice_key&&up(c.normalized?.party_pin)===g.pin).reduce((n,c)=>n+Math.abs(cents(c.net)),0);
  return {...g,row_ids:g.rows.map(r=>r.row_id),taxable:kes(Math.max(0,left)),net:kes(g.rows.reduce((n,r)=>n+cents(r.net),0))};});
}
// line: one uploaded line. invoices: purchaseInvoices of the client. recorded: the live schedule lines. chosen: row ids a person picked, which settles which purchase it is and nothing else.
// Held: no purchase yet. Exception: a purchase is there but something disagrees. Duplicate: recorded before.
const exception=(code,reason,choices=[])=>({state:'Exception',code,reason,choices});
export function matchLine(line,invoices,recorded,{expected,chosen}={}){
 const key=invoiceKey(line.invoice_no),pin=up(line.supplier_pin),same=invoices.filter(g=>g.invoice_key===key);
 let g=null;
 if(chosen){g=invoices.find(x=>x.row_ids.length===chosen.length&&x.row_ids.every(id=>chosen.includes(id)));if(!g)return exception('PURCHASE_CHANGED','The chosen purchase changed or was replaced. Choose it again.');}
 else{
  const own=same.filter(x=>x.pin===pin),nopin=same.filter(x=>!x.pin&&(x.date===line.invoice_date||cents(x.taxable)===cents(line.invoice_net)));
  if(!own.length)return nopin.length?exception('PIN_MISSING','A purchase has this invoice number but no supplier PIN. Choose it if it is this invoice.',nopin)
   :{state:'Held',code:'NOT_FOUND',reason:'No purchase with this supplier PIN and invoice number is in Nexus yet. Upload the purchase, then check again.',choices:[]};
  const dated=own.filter(x=>x.date===line.invoice_date);
  if(dated.length!==1)return own.length>1?exception('SEVERAL','More than one purchase of this supplier has this invoice number. Choose the right one.',own)
   :exception('DATE_DIFFERS',`The purchase is dated ${own[0].date?dmy(own[0].date):'nowhere'}, the file says ${dmy(line.invoice_date)}. Choose the purchase if it is the same invoice.`,own);
  g=dated[0];
 }
 const mine=recorded.filter(r=>r.purchase_row_ids?r.purchase_row_ids.some(id=>g.row_ids.includes(id)):up(r.supplier_pin)===pin&&invoiceKey(r.invoice_no)===key),sameDay=mine.find(r=>day(r.payment_date)===line.payment_date);
 if(sameDay)return cents(sameDay.invoice_net)===cents(line.invoice_net)?{state:'Duplicate',code:'RECORDED',reason:'This payment is recorded already.',invoice:g}
  :exception('SAME_DAY',`A payment of this invoice on ${dmy(line.payment_date)} is recorded with ${kes(cents(sameDay.invoice_net)).toFixed(2)}. Void that line first if it is wrong.`);
 if(!g.taxable)return exception('NO_VAT','The purchase carries no VAT (zero-rated, exempt or fully credited), so there is nothing to withhold.');
 const used=mine.reduce((n,r)=>n+cents(r.invoice_net),0),left=cents(g.taxable)-used;
 if(cents(line.invoice_net)>left)return exception('PASSES_INVOICE',`The purchase has ${kes(cents(g.taxable)).toFixed(2)} before VAT${used?`, of which ${kes(used).toFixed(2)} is recorded already`:''}, but the file has ${kes(cents(line.invoice_net)).toFixed(2)}.`);
 if(expected){
  if(line.file_rate!=null&&Math.abs(line.file_rate-expected.rate)>0.0005)return exception('RATE_DIFFERS',`The file uses ${line.file_rate}%, the approved rate on the payment date is ${expected.rate}%.`);
  if(line.file_withheld!=null&&Math.abs(cents(line.file_withheld)-cents(expected.whole))>100)return exception('AMOUNT_DIFFERS',`The file withholds ${kes(cents(line.file_withheld)).toFixed(2)}, the approved rate gives ${expected.whole.toFixed(2)}.`);
 }
 return {state:'Recorded',code:'',reason:'',invoice:g};
}
export const CHOOSABLE=['PIN_MISSING','SEVERAL','DATE_DIFFERS','PURCHASE_CHANGED'];
// The codes of a purchase, for showing beside the withholding: the approved ones, or what still stands in their way. check: the shared purchase pair check. hint: a suggestion from the client's own history.
export function rowCodes(r,{check,hint,account}={}){
 const typed=[r.normalized?.routing_code,r.normalized?.tb_code].map(x=>String(x??'').trim()),base={row_id:r.row_id,net:kes(cents(r.net)),posted:!!r.posted};
 if(r.archived)return {...base,state:'Replaced',reason:'The purchase file was replaced. Void this line and upload it again.'};
 if(r.account_code){
  const wrong=!account?'is not in the master chart':account.status!=='Active'||account.is_legacy?'is no longer active in the master chart':up(account.category_code)!==up(r.category_code)?`belongs to ${account.category_code} in the master chart`:'';
  return {...base,routing_code:r.category_code,tb_code:r.account_code,name:account?.name||'',state:wrong?'Conflict':'Inherited',reason:wrong?`${r.category_code} / ${r.account_code}: the TB code ${wrong}.`:''};
 }
 const offer=check?.status==='mapped'?{routing_code:check.account.category_code,tb_code:check.account.code,name:check.account.name,from:'the codes on the purchase'}:hint?{routing_code:hint.category_code,tb_code:hint.account_code,name:hint.account_name,from:'this client\'s earlier purchases'}:null;
 const conflict=typed[0]&&typed[1]&&check?.status==='exception';
 return {...base,routing_code:typed[0],tb_code:typed[1],state:conflict?'Conflict':'Missing',reason:check?.reason||'The purchase has no approved codes yet.',...(offer?{suggestion:offer}:{})};
}
// KRA's guidelines for appointed agents: pay within five working days after the deduction. Public holidays are not known here.
export function payBy(paid,days=5){const d=new Date(day(paid)+'T00:00:00Z');for(let n=days;n>0;){d.setUTCDate(d.getUTCDate()+1);if(![0,6].includes(d.getUTCDay()))n--;}return d.toISOString().slice(0,10);}
// Each payment month: withheld, paid to KRA, still to pay and how much of that is late. A payment settles the oldest deductions first.
export function monthPositions(lines,links,today){
 const by=new Map(),at=m=>by.get(m)||by.set(m,{month:m,withheld:0,remitted:0,balance:0,overdue:0,next_due:null}).get(m);
 for(const l of lines)at(day(l.payment_date).slice(0,7)).withheld+=Number(l.vat_whole);for(const x of links)at(day(x.period_month).slice(0,7)).remitted+=cents(x.amount)/100;
 for(const m of by.values()){m.remitted=kes(cents(m.remitted));m.balance=kes(cents(m.withheld)-cents(m.remitted));let paid=cents(m.remitted);
  for(const l of lines.filter(x=>day(x.payment_date).slice(0,7)===m.month).sort((x,y)=>day(x.payment_date).localeCompare(day(y.payment_date)))){const open=Math.max(0,cents(l.vat_whole)-paid);paid=Math.max(0,paid-cents(l.vat_whole));if(!open)continue;const due=payBy(l.payment_date);if(due<today)m.overdue=kes(cents(m.overdue)+open);m.next_due=m.next_due&&m.next_due<due?m.next_due:due;}}
 return [...by.values()].sort((a,b)=>a.month.localeCompare(b.month));
}
// Bank payments on 21030 that equal what one month still owes, when both sides are the only ones: these can be linked without choosing. Paid from the month itself to two months later.
export function exactRemittances(positions,bank){
 const near=(m,d)=>{const [y,n]=m.split('-').map(Number);return d>=m+'-01'&&d<new Date(Date.UTC(y,n+2,1)).toISOString().slice(0,10);},pairs=[];
 for(const m of positions.filter(x=>x.balance>0))for(const b of bank.filter(x=>cents(x.unlinked)===cents(m.balance)&&near(m.month,day(x.date))))pairs.push({month:m.month,bank_row_id:b.row_id,amount:m.balance});
 return pairs.filter(p=>pairs.filter(x=>x.month===p.month).length===1&&pairs.filter(x=>x.bank_row_id===p.bank_row_id).length===1);
}
// The month's entry: what is owed to each supplier goes down, what is owed to KRA goes up. The purchase and its input VAT are not touched.
export function journalLines(lines,month){
 const live=[...lines].sort((a,b)=>day(a.payment_date).localeCompare(day(b.payment_date))||String(a.invoice_no).localeCompare(String(b.invoice_no))||String(a.line_id).localeCompare(String(b.line_id))),total=live.reduce((n,l)=>n+cents(l.vat_whole),0);
 const line=(account_code,debit,credit,source_reference,description)=>({account_code,debit,credit,source_status:'Confirmed',source_reference,description,activity_id:null});
 return [...live.map(l=>line(PAYABLES,Number(l.vat_whole),0,l.purchase_row_ids?.[0]||l.line_id,`VAT withheld on invoice ${l.invoice_no} of ${l.supplier_name}, paid ${dmy(l.payment_date)}`.slice(0,300))),
  line(LIABILITY,0,kes(total),`WHTVAT-${month}`,`VAT withheld from suppliers, owed to KRA, ${month}`)].map((x,i)=>({...x,line_no:i+1}));
}
