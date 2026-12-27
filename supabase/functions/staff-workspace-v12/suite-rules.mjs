import {fail,text,choice,date,uuid} from './validation.mjs';
export const round=v=>Math.round((v+Number.EPSILON)*100)/100;
// label (optional) names the box in the message, so the person knows which figure to correct.
export function number(v,min=0,max=1e12,label=''){if(v===''||v===null||v===undefined||!Number.isFinite(Number(v))||Number(v)<min||Number(v)>max)fail(400,label?`Enter ${label} as a number from ${min.toLocaleString('en-US')} to ${max>=1e12?'a reasonable amount':max.toLocaleString('en-US')}.`:'Enter a valid number within the permitted range.');return Number(v);}
export const amount=(v,label='')=>round(number(v,0,1e12,label));
export const day=v=>date(v)||fail(400,'Choose a date.');
export function range(start,end){start=day(start);end=day(end);if(end<start)fail(400,'End date must follow start date.');return [start,end];}
export function safeUrl(value,meeting=false){if(!value)return '';const v=text(value,1000);let u;try{u=new URL(v);}catch{fail(400,'Enter a complete HTTPS URL.');}if(u.protocol!=='https:'||u.username||u.password)fail(400,'Use an HTTPS URL without credentials.');if(meeting&&!['meet.google.com','teams.microsoft.com','teams.live.com','zoom.us'].some(h=>u.hostname===h||u.hostname.endsWith('.'+h)))fail(400,'Use a Google Meet, Teams or Zoom meeting link.');return u.href;}
export function rateParameters(type,p){
 if(type==='PAYE'||type==='Individual income tax'){
  if(!Array.isArray(p.bands)||!p.bands.length||p.bands.length>12)fail(400,'Add the graduated tax bands.');
  let prior=0;const bands=p.bands.map((b,i)=>{const upper=b.upper===null?null:number(b.upper,0);if(upper===null&&i!==p.bands.length-1||upper!==null&&upper<=prior)fail(400,'Band limits must increase; only the final band is unlimited.');if(upper!==null)prior=upper;return {upper,rate:number(b.rate,0,100)};});
  if(bands.at(-1).upper!==null)fail(400,'The last band must be unlimited.');return {bands,personal_relief:amount(p.personal_relief??0)};
 }
 return {rate:number(p.rate,0,100)};
}
export function graduatedTax(income,parameters){let tax=0,lower=0;for(const b of parameters.bands){const upper=b.upper??Infinity;tax+=Math.max(0,Math.min(income,upper)-lower)*b.rate/100;lower=upper;}return round(tax);}
export function vatCalculation(p){const output=number(p.output,-1e12),input=number(p.eligible_input,-1e12),opening=amount(p.opening_credit??0),withholding=amount(p.withholding_credit??0),reverse=amount(p.reverse_charge??0),adjustments=number(p.adjustments??0,-1e12);
 const net=round(output+reverse-input-opening-withholding+adjustments);return {output,eligible_input:input,opening_credit:opening,withholding_credit:withholding,reverse_charge:reverse,adjustments,net,payable:Math.max(0,net),carry_forward:Math.max(0,-net)};
}
export function incomeCalculation(kind,p,rate){
 const profit=number(p.accounting_profit,-1e12),addbacks=amount(p.addbacks??0),deductions=amount(p.deductions??0),losses=amount(p.losses??0),chargeable=Math.max(0,round(profit+addbacks-deductions-losses));
 if(kind==='Partnership') {if(!Array.isArray(p.partners)||!p.partners.length)fail(400,'Add partner allocation percentages.');const partners=p.partners.map(x=>({name:text(x.name,160),share:number(x.share,0,100)}));if(Math.abs(partners.reduce((s,x)=>s+x.share,0)-100)>.00001)fail(400,'Partner allocation percentages must total 100%.');let remaining=chargeable;const allocation=partners.map((x,i)=>{const value=i===partners.length-1?remaining:round(chargeable*x.share/100);remaining=round(remaining-value);return {...x,amount:value};});return {accounting_profit:profit,addbacks,deductions,losses,chargeable,allocation,tax_at_entity:0};}
 const gross=kind==='Individual'?graduatedTax(chargeable,rate):round(chargeable*number(rate.rate,0,100)/100),relief=kind==='Individual'?amount(p.reliefs??0):0,credits=amount(p.credits??0),brought=amount(p.credit_brought_forward??0),net=round(Math.max(0,gross-relief)-credits-brought);return {accounting_profit:profit,addbacks,deductions,losses,chargeable,gross_tax:gross,reliefs:relief,credits,...(p.credit_brought_forward===undefined?{}:{credit_brought_forward:brought}),balance:net,payable:Math.max(0,net),overpayment:Math.max(0,-net)};
}
export function payrollCalculation(p,rate){if(!Array.isArray(p.employees)||!p.employees.length||p.employees.length>500)fail(400,'Enter at least one employee payroll row, up to 500.');
 const employees=p.employees.map(e=>{const gross=amount(e.gross),deductions=amount(e.allowed_deductions??0);if(deductions>gross)fail(400,'Payroll deductions exceed gross pay.');const taxable=round(gross-deductions),tax=graduatedTax(taxable,rate),personal=e.resident===true?amount(rate.personal_relief):0,other=amount(e.other_reliefs??0),paye=Math.max(0,round(tax-personal-other)),source=amount(e.source_paye??0);return {name:text(e.name,160),gross,allowed_deductions:deductions,taxable,gross_tax:tax,personal_relief:personal,other_reliefs:other,paye,source_paye:source,variance:round(paye-source)};});return {employees,paye:round(employees.reduce((s,e)=>s+e.paye,0)),variance:round(employees.reduce((s,e)=>s+e.variance,0)),exceptions:employees.filter(e=>Math.abs(e.variance)>.01).length};
}
export function busySeason(start,end){[start,end]=range(start,end);for(let y=Number(start.slice(0,4));y<=Number(end.slice(0,4));y++)if(start<=`${y}-04-30`&&end>=`${y}-01-15`)return true;return false;}
export function weekdays(start,end){[start,end]=range(start,end);if((Date.parse(end)-Date.parse(start))/86400000>366)fail(400,'Request at most one year at a time.');const days=[];for(let t=Date.parse(start+'T00:00:00Z');t<=Date.parse(end+'T00:00:00Z');t+=86400000){const d=new Date(t);if(d.getUTCDay()>0&&d.getUTCDay()<6)days.push(d.toISOString().slice(0,10));}return days;}
export const VAT_POLICY='Firm policy requires all invoices to be VATable at 16%.';
export const DISBURSEMENT_POLICY='Disbursements are not VATable. Enter them with no VAT.';
export const FIRM_VAT_RATE=16;
// Fee lines carry 16% VAT and nothing else. Disbursements (money paid out for the client and recharged) carry no VAT.
// A rate sent by the caller is never trusted: anything other than the line type's own rate is refused.
// What the line bills for: the service, once or on a schedule, and the project it belongs to when that is not the invoice's own.
export const BILLING_TYPES=['Once-off','Recurring'],FREQUENCIES=['Monthly','Quarterly','Annually'];
function lineBilling(l){
 const service_code=text(l.service_code||'',20,false),billing_type=choice(l.billing_type||'Once-off',BILLING_TYPES),project=l.project_id?{project_id:uuid(l.project_id)}:{};
 if(billing_type==='Once-off')return {...(service_code?{service_code}:{}),billing_type,...project};
 if(String(l.line_type||'Fee').trim().toLowerCase()==='disbursement')fail(400,'A disbursement is billed once. Only a fee line can be recurring.');
 return {...(service_code?{service_code}:{}),billing_type,recurrence_frequency:choice(l.recurrence_frequency,FREQUENCIES),next_billing_date:day(l.next_billing_date),...project};
}
// The person checking an invoice or credit note may correct each line's narration once. Returns the new lines and the record of the change.
export function correctNarration(lines,changes,lineNo,wording,by,at){
 const n=Number(lineNo),done=Array.isArray(changes)?changes:[],line=Array.isArray(lines)&&Number.isInteger(n)&&n>=0?lines[n]:null;if(!line)fail(400,'Choose a line of this document.');
 if(done.some(x=>Number(x.line_no)===n))fail(400,`The narration of line ${n+1} has already been corrected once. Return it to Draft for further changes.`);
 const after=text(wording,300).trim();if(!after)fail(400,'Write the narration.');if(after===String(line.description||''))fail(400,'The narration has not changed.');
 return {lines:lines.map((l,i)=>i===n?{...l,description:after}:l),changes:[...done,{line_no:n,before:String(line.description||''),after,by,at}]};
}
export function invoiceLines(lines){if(!Array.isArray(lines)||!lines.length||lines.length>50)fail(400,'Add between 1 and 50 invoice lines.');return lines.map(l=>{const type=String(l.line_type||'Fee').trim(),line_type=type.toLowerCase()==='disbursement'?'Disbursement':type.toLowerCase()==='fee'?'Fee':fail(400,'Choose Fee or Disbursement for each invoice line.'),disbursement=line_type==='Disbursement',sent=l.vat_rate!==undefined&&l.vat_rate!==null&&l.vat_rate!=='',includes_vat=l.includes_vat===true||l.includes_vat==='true'||l.includes_vat==='on'||l.includes_vat==='1';if(sent&&Number(l.vat_rate)!==(disbursement?0:FIRM_VAT_RATE))fail(400,disbursement?DISBURSEMENT_POLICY:VAT_POLICY);if(disbursement&&includes_vat)fail(400,DISBURSEMENT_POLICY);const vat_rate=disbursement?0:FIRM_VAT_RATE,quantity=number(l.quantity,.01,1e6),unit_price=amount(l.unit_price),entered=round(quantity*unit_price),net=includes_vat?round(entered/(1+vat_rate/100)):entered,vat=includes_vat?round(entered-net):round(net*vat_rate/100);const link=l.task_id?{task_id:uuid(l.task_id)}:{},cost=l.expense_id?(disbursement?{expense_id:uuid(l.expense_id)}:fail(400,'A recovered cost must be a Disbursement line.')):{},milestone=text(l.milestone||'',120,false),extra=lineBilling(l);return {description:text(l.description,300),line_type,...extra,quantity,unit_price,vat_rate,...(includes_vat?{includes_vat:true}:{}),net,vat,total:round(net+vat),...link,...cost,...(milestone?{milestone}:{})};});}
// Credit note lines. Each credited line points at a line of the posted invoice (by position) and carries a net amount no larger than what is still
// uncredited on that line after the firm's other credit notes (draft, submitted or issued). VAT follows the invoice line's rate; a line credited in full
// takes the invoice line's exact VAT so rounding never leaves a cent behind.
export const CREDIT_REASONS=['Billing error','Service not delivered','Fee agreed down','Duplicate invoice','Other'];
export function creditNoteLines(invoiceLineList,otherLineSets,requested){
 const orig=Array.isArray(invoiceLineList)?invoiceLineList:[],used=new Map();
 for(const set of otherLineSets||[])for(const l of (Array.isArray(set)?set:[])){const u=used.get(l.line_no)||{net:0,vat:0};used.set(l.line_no,{net:round(u.net+Number(l.net)),vat:round(u.vat+Number(l.vat))});}
 if(!Array.isArray(requested)||!requested.length||requested.length>50)fail(400,'Choose at least one invoice line to credit.');
 const seen=new Set();
 return requested.map(r=>{
  const n=Number(r.line_no);if(!Number.isInteger(n)||n<0||n>=orig.length)fail(400,'Choose lines from the invoice.');
  if(seen.has(n))fail(400,'Each invoice line can be credited once on a credit note.');seen.add(n);
  const o=orig[n],u=used.get(n)||{net:0,vat:0},remainNet=round(Number(o.net)-u.net),remainVat=round(Number(o.vat)-u.vat);
  const full=r.full===true||r.full==='true',net=full?remainNet:amount(r.net);
  if(!(net>0))fail(400,remainNet>0?'Enter an amount above zero for each credited line.':`Line ${n+1} is already fully credited.`);
  if(net>remainNet)fail(400,`Line ${n+1} can be credited by at most ${remainNet.toFixed(2)} (before VAT) after earlier credit notes.`);
  const vat=net===remainNet?remainVat:Math.min(round(net*Number(o.vat_rate||0)/100),remainVat);
  return {line_no:n,description:text(String(r.description||'').trim()||String(o.description||'Invoice line'),300),...(o.service_code?{service_code:o.service_code}:{}),...(o.project_id?{project_id:o.project_id}:{}),line_type:o.line_type||'Fee',vat_rate:Number(o.vat_rate||0),net,vat,total:round(net+vat)};
 });
}
export const PAYMENT_METHODS=['Cash','M-Pesa','Bank','Cheque','Card','Other'];
export const EVIDENCE_TYPES=['M-Pesa reference','Cheque number','Bank transfer reference','Cash receipt number','Upload document'];
// One piece of evidence for one receipt: a reference typed as written (a cheque number keeps its leading zeros) or an uploaded file, never both.
export function paymentEvidence(p){
 const type=choice(p.evidence_type,EVIDENCE_TYPES),reference=String(p.evidence_reference??'').trim(),document_id=p.evidence_document_id?uuid(p.evidence_document_id):null;
 if(type==='Upload document'){if(!document_id)fail(400,'Upload the payment document first. The receipt is not saved without it.');if(reference)fail(400,'Use either a reference or an uploaded document, not both.');return {type,reference:null,document_id};}
 if(document_id)fail(400,'Use either a reference or an uploaded document, not both.');
 if(!reference)fail(400,`Enter the ${type==='M-Pesa reference'?type:type.toLowerCase()}.`);
 return {type,reference:text(reference,100),document_id:null};
}
export const addMonthsAnchored=(iso,months)=>{const [y,m,d]=iso.split('-').map(Number),monthIndex=y*12+(m-1)+months,year=Math.floor(monthIndex/12),month=((monthIndex%12)+12)%12,day=Math.min(d,new Date(Date.UTC(year,month+1,0)).getUTCDate());return new Date(Date.UTC(year,month,day)).toISOString().slice(0,10);};
export function recurringFeePeriods(startsOn,endsOn,frequency,through,limit=120){
 const start=day(startsOn),end=endsOn?day(endsOn):null,cutoff=day(through),step=({Monthly:1,Quarterly:3,Annually:12})[frequency];
 if(!step)fail(400,'Choose Monthly, Quarterly or Annually for a recurring fee.');
 if(end&&end<start)fail(400,'The recurring fee end date must be on or after its start date.');
 const periods=[];for(let i=0;i<limit;i++){
  const from=addMonthsAnchored(start,i*step);if(from>cutoff||end&&from>end)break;
  const next=addMonthsAnchored(start,(i+1)*step),last=new Date(Date.parse(next+'T00:00:00Z')-86400000).toISOString().slice(0,10),to=end&&end<last?end:last;
  periods.push({period_start:from,period_end:to});
 }
 return periods;
}
export const filingKinds=['VAT','PAYE','Company','Partnership','Individual'];
export const cleanCell=v=>{if(v instanceof Date)return Number.isNaN(v.getTime())?'':v.toISOString().slice(0,10);if(v&&typeof v==='object'&&'formula'in v)fail(400,'Import plain values for staff and client master data.');return String(v??'').trim();};

// Service period and narration. The period is its own pair of dates; the narration is built from the service name and the period,
// for example "Tax Compilation And Compliance 1 Month 1 Nov 2026 to 30 Nov 2026". Staff may edit the words, not the dates.
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export const formatDay=v=>{const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(v instanceof Date?v.toISOString():v||''));return m?`${Number(m[3])} ${MONTHS[Number(m[2])-1]} ${m[1]}`:'';};
export function monthsInPeriod(from,to){
 const a=day(from),b=day(to);if(b<a)fail(400,'The service period must end on or after its start.');
 for(let n=1;n<=60;n++){const end=new Date(Date.parse(addMonthsAnchored(a,n)+'T00:00:00Z')-86400000).toISOString().slice(0,10);if(end===b)return n;if(end>b)break;}
 return null;
}
export function servicePeriod(from,to){
 if(!from&&!to)return {service_from:null,service_to:null,service_months:null};
 if(!from||!to)fail(400,'Give both the start and the end of the service period, or neither.');
 const a=day(from),b=day(to);return {service_from:a,service_to:b,service_months:monthsInPeriod(a,b)};
}
export function serviceNarration(service,from,to){
 const base=String(service||'').trim();if(!from||!to)return base;
 const months=monthsInPeriod(from,to);return `${base}${base?' ':''}${months?`${months} Month${months===1?'':'s'} `:''}${formatDay(from)} to ${formatDay(to)}`.trim();
}
