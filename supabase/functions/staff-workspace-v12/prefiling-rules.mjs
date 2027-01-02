// Before filing: pure rules for the checks made on one client's year before its income tax return is filed. Nothing here posts, files or changes a record.
// The expected gross margin is a warning only (Partner, 29 December 2026): it never decides which sales or purchases are filed and never becomes stock or work in progress.
import {importWithoutPin,purchaseReference} from './purchase-upload.mjs';
import {fail} from './validation.mjs';
export const STRICT_FROM=2026;       // KRA notice of 8 June 2026: the allowance for expenses without eTIMS was for 2025 returns only
export const FULL_MONTH_DAYS=26;     // a six-day working week for a whole month: only a sign to look at the dates
export const ANNUAL=['Company','Individual','Partnership'];
const c=v=>Math.round(Number(v||0)*100),up=v=>String(v??'').trim().toUpperCase(),day=v=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
export const yearOfIncome=ends=>Number(day(ends).slice(0,4));
export const strictYear=ends=>yearOfIncome(ends)>=STRICT_FROM;
const COST=['Purchases','Expenditure','Non-eTIMS'];
/** An approved ground supports a line only while the line's date is inside the ground's own dates. */
export function basisCovers(basis,date){
 if(!basis||basis.status!=='Active')return false;const d=day(date);
 return !(basis.effective_from&&d<day(basis.effective_from))&&!(basis.effective_to&&d>day(basis.effective_to));
}
// Insurance premiums need the insurer's eTIMS invoice from the 2026 year of income, whatever ground was chosen (Partner, 29 December 2026). KRA's guide of May 2026 is less strict,
// so a Tax Lead can ask for this list to change. 60090 employee medical insurance, 61080 business insurance.
export const INSURANCE_ACCOUNTS=['60090','61080'];
/**
 * Why one cost line has no eTIMS support, or '' when it is supported or cannot be judged yet.
 * bases: Map of basis_code to the ground. missing: Map of row_id to the revision found missing from the client's eTIMS export.
 */
export function unsupportedReason(r,bases,missing=new Map()){
 if(!COST.includes(r.dataset)||Number(r.route)===3)return '';
 if(r.income_treatment==='Disallowable'||r.income_treatment==='Capital')return '';
 // A credit note lowers the cost, so it never needs support of its own.
 if(Number(r.normalized?.amount||0)<=0)return '';
 if(r.dataset==='Non-eTIMS'){
  if(INSURANCE_ACCOUNTS.includes(String(r.account_code||''))&&day(r.normalized?.date)>='2026-01-01')return 'An insurance premium needs an eTIMS invoice from the insurer.';
  const code=r.review_details?.basis_code;if(!code)return 'No legal ground was chosen.';
  const b=bases.get(String(code));if(basisCovers(b,r.normalized?.date))return '';
  return b?.status==='Active'?`The ground ${code} does not cover the date of this line.`:`The ground ${code} is not approved.`;
 }
 return missing.has(r.row_id)&&String(missing.get(r.row_id))===String(r.revision)?'Not in the client’s eTIMS export.':'';
}
export function addBack(rows,bases,missing){
 const lines=[];let total=0;
 for(const r of rows){const reason=unsupportedReason(r,bases,missing);if(!reason)continue;const amount=c(r.normalized?.amount);total+=amount;
  lines.push({row_id:r.row_id,dataset:r.dataset,source_row:r.source_row,date:day(r.normalized?.date),party:String(r.normalized?.party||''),invoice:String(r.normalized?.invoice||''),account_code:r.account_code||null,stock:Number(r.route)===1,amount:amount/100,reason});}
 return {total:total/100,stock_total:lines.filter(l=>l.stock).reduce((n,l)=>n+c(l.amount),0)/100,lines};
}
/** Recorded purchase lines of the year that the eTIMS exports do not have. Only months the exports cover are judged. An import from a supplier without a KRA PIN is supported by its customs entry, never by an eTIMS invoice. */
export function notInExport(rows,exportLines,months){
 const keys=new Set(exportLines.map(l=>JSON.stringify([up(l.pin),up(purchaseReference(l.invoice))]))),covered=new Set(months);
 return rows.filter(r=>['Purchases','Expenditure'].includes(r.dataset)&&covered.has(day(r.normalized?.date).slice(0,7))&&!importWithoutPin(r.normalized)&&!keys.has(JSON.stringify([up(r.normalized?.party_pin),up(purchaseReference(r.normalized?.invoice))])));
}
/** The whole months between two dates that an export file covers. */
export function coveredMonths(from,to){
 const out=[],d=new Date(day(from).slice(0,7)+'-01T00:00:00Z');
 while(d.toISOString().slice(0,10)<=day(to)){const s=d.toISOString().slice(0,10),e=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).toISOString().slice(0,10);if(s>=day(from)&&e<=day(to))out.push(s.slice(0,7));d.setUTCMonth(d.getUTCMonth()+1);}
 return out;
}
export function monthsOf(from,to){const out=[],d=new Date(day(from).slice(0,7)+'-01T00:00:00Z');while(d.toISOString().slice(0,7)<=day(to).slice(0,7)){out.push(d.toISOString().slice(0,7));d.setUTCMonth(d.getUTCMonth()+1);}return out;}
// ---- Casual workers ----
// Status rule (Partner, 29 December 2026): housing levy and the NITA levy for every casual, PAYE when the pay is taxable, NSSF and SHIF once the work has become a term
// contract under section 37 of the Employment Act: a month of continuous work, or work that is expected to take three months or more.
// Version 3.0 (Partner, 29 December 2026): 30 calendar days in a row, or work expected to take 90 days, converts. A third month in a row is flagged for a Manager, never converted by itself.
export const TRUE_CASUAL='True casual',CONVERTED='Converted to term',CONTINUOUS_DAYS=30,EXPECTED_DAYS=90;
const lastOf=m=>new Date(Date.UTC(Number(m.slice(0,4)),Number(m.slice(5,7)),0)).toISOString().slice(0,10),spanDays=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/864e5)+1;
/**
 * history: Map of ID number to {months: months (YYYY-MM) already recorded as a casual, converted: the month the status changed or null, from: the first day of unbroken work carried from last month or null}.
 * review: a Manager has to look at the worker. Nothing is decided by the flag.
 */
export function casualStatus(r,month,history=new Map()){
 const back=n=>{const d=new Date(month+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-n);return d.toISOString().slice(0,7);},h=history.get(String(r.employee_id||''))||{months:[],converted:null},seen=k=>h.months.includes(back(k));
 const from=day(r.work_from)||day(h.from),to=day(r.work_to)&&day(r.work_to)<lastOf(month)?day(r.work_to):lastOf(month),run=from&&from<=to?spanDays(from,to):null;
 const out=x=>({risk:'',review:false,isNew:false,since:null,from:from||null,days:run,...x}),done=reason=>out({status:CONVERTED,reason,isNew:!h.converted,since:h.converted||month});
 if(h.converted)return done(`The status changed in ${h.converted}.`);
 if(run!==null&&run>=CONTINUOUS_DAYS)return done(`${run} calendar days in a row from ${from} to ${to}.`);
 if(Number(r.expected_days)>=EXPECTED_DAYS)return done(`The work is expected to take ${r.expected_days} days, which is three months or more.`);
 if(r.casual_status===CONVERTED)return done('Set by the staff.');
 const full=run===null&&Number(r.days_worked)>=FULL_MONTH_DAYS,third=seen(1)&&seen(2);
 const risk=third?'This is the third month in a row as a casual worker. A Manager checks whether the work was continuous. If it was, set the status to Converted to term.':full?`${r.days_worked} days worked can be a full month. Enter the date the work started, so that the 30 days in a row can be counted.`:Number(r.expected_days)>=EXPECTED_DAYS-30?`The work is expected to take ${r.expected_days} days, close to three months.`:seen(1)?'This is the second month in a row as a casual worker.':'';
 return out({status:TRUE_CASUAL,reason:'',risk,review:third||full});
}
/**
 * NSSF and SHIF of one casual worker. decisions: newest first, {scheme,decision,worker_ids,left_out,covers_new,effective_from,effective_to,confirmation_ref}. date: the first day of the payroll month.
 * A true casual with no decision is never assumed exempt: it comes back as needed.
 */
export function casualSchemes(r,date,decisions=[]){
 const out={nssf:null,shif:null,needed:[],refs:[]};
 for(const [scheme,key] of [['NSSF','nssf'],['SHIF','shif']]){
  if(r.casual?.status===CONVERTED){out[key]=true;continue;}
  const id=String(r.employee_id||'').trim(),live=decisions.filter(x=>x.scheme===scheme&&day(x.effective_from)<=date&&day(x.effective_to)>=date),d=live.find(x=>x.worker_ids?.includes(id))||live.find(x=>x.covers_new&&!(x.left_out||[]).includes(id));
  if(!d)out.needed.push(scheme);else{out[key]=d.decision==='Apply';if(d.decision==='Exempt')out.refs.push(`${scheme}: ${d.confirmation_ref}`);}
 }
 return out;
}
/** What the reviewer has to know about the casual workers of one month. rows carry the status worked out above under `casual`. */
export function casualWarnings(rows){
 const out=[];
 for(const r of rows){
  if(r.employment_type!=='Casual')continue;
  const who=`Row ${r.source_row}: ${r.name||'a casual worker'}`,s=r.casual||{};
  if(s.status===CONVERTED)out.push(`${who} is treated as a term employee: NSSF and SHIF are charged. ${s.reason} Get a written contract and statutory benefits, then change the employment type to Contract.`);
  else if(s.schemes?.refs?.length)out.push(`${who} is exempt on a written confirmation (${s.schemes.refs.join('; ')}).`);
  if(s.status!==CONVERTED&&s.risk)out.push(`${who}: ${s.risk}`);
  if(r.days_worked==null)out.push(`${who}: the days worked are not recorded, so the status could not be checked.`);
  else if(r.daily_rate!=null&&r.gross!=null&&Math.abs(c(r.days_worked*r.daily_rate)-c(r.gross))>100)out.push(`${who}: ${r.days_worked} days at ${r.daily_rate} is not the gross pay of ${r.gross}.`);
 }
 return out;
}
/** profit: the ledger profit report of the year. range: {low,high} per cent or null. counted: an approved stock count exists. */
export function marginCheck(profit,range,{holdsStock=true,counted=false}={}){
 if(!profit||!Number(profit.sales))return {percent:null,warning:'',note:'No posted sales yet.'};
 if(holdsStock&&!counted)return {percent:null,warning:'',note:'Not worked out: there is no approved stock count for the year end.'};
 const percent=Math.round(Number(profit.gross_profit)/Number(profit.sales)*1000)/10;
 if(!range)return {percent,warning:'',note:'No expected range is set for this client.'};
 const low=Number(range.low),high=Number(range.high);
 return {percent,low,high,warning:percent<low||percent>high?`The gross margin is ${percent}%. The expected range is ${low}% to ${high}%. Check the records and write an explanation. Nothing is changed by this warning.`:'',note:''};
}
const n=(k,one,many=one+'s')=>`${k} ${k===1?one:many}`,kes=v=>'KES '+Number(v||0).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
/** The nine steps, each {key,title,state,text,items}. state: done, todo, warn or none. */
export function steps(f){
 const s=(key,title,state,text,items=[])=>({key,title,state,text,items}),missingMonths=f.months.filter(m=>!f.covered.includes(m)),y=f.warnings||[],has=k=>y.filter(x=>x.key===k).map(x=>x.text),strict=strictYear(f.ends);
 const noted=k=>f.notes.find(x=>x.item===k);
 return [
  s('return','1. Draft return','none',f.sheet?`Profit in the copy sheet: ${kes(f.sheet.profit)}. Compare it with KRA’s draft company return.`:'The copy sheet needs the posted ledger of the year.',f.sheet?.difference?[`The copy sheet is ${kes(Math.abs(f.sheet.difference))} away from the ledger profit. Stock movements posted and the change in stock do not agree.`]:[]),
  s('missing','2. Missing purchases',!f.exports||missingMonths.length||f.held?'todo':'done',!f.exports?'Upload the full-year eTIMS export in the annual tax task.':missingMonths.length?`The eTIMS export does not cover ${n(missingMonths.length,'month')}: ${missingMonths.join(', ')}.`:'The eTIMS export covers the whole year.',[...(f.not_recorded?[`${n(f.not_recorded,'invoice')} in the export ${f.not_recorded===1?'is':'are'} not recorded in Nexus. Download the template in the annual tax task.`]:[]),...(f.held&&f.held>f.not_recorded?[`${n(f.held-f.not_recorded,'line')} of the export need a decision.`]:[]),...(f.in_nexus_only?[`${n(f.in_nexus_only,'line')} recorded in Nexus ${f.in_nexus_only===1?'is':'are'} not in the export.`]:[])]),
  s('codes','3. Routing and TB codes',f.unmapped?'todo':'done',f.unmapped?`${n(f.unmapped,'purchase line')} still ${f.unmapped===1?'needs':'need'} codes.`:'Every purchase line has its codes.'),
  s('etims','4. Expenses without eTIMS',f.paper_waiting?'todo':f.addback.total&&strict?'warn':'done',f.addback.total?strict?`${kes(f.addback.total)} on ${n(f.addback.lines.length,'line')} has no eTIMS support. ${f.addback.unsold?`${kes(f.addback.unsold)} of it is stock still held, so ${kes(f.addback.net)} is`:'It is'} added back in the tax computation.`:`${kes(f.addback.total)} on ${n(f.addback.lines.length,'line')} has no eTIMS support. For a ${yearOfIncome(f.ends)} return KRA accepts these in its manual file, with the evidence.`:'Every recorded expense has eTIMS support or an approved ground.',(f.paper_waiting?[`${n(f.paper_waiting,'line')} with paper evidence ${f.paper_waiting===1?'waits':'wait'} for the second person’s review.`]:[]).concat(f.addback.split_state==='Waiting'?['The part of the stock that is still held waits for a different Manager or Partner.']:f.addback.split_state==='Changed'?['The stock without eTIMS changed after its unsold part was approved. Record it again.']:[])),
  s('sales','5. Sales, Z reports and bankings',f.sales_open.length||has('sales').length||has('bank').length?'todo':'done',f.sales_open.length?`The monthly comparison is not approved for ${n(f.sales_open.length,'month')}: ${f.sales_open.join(', ')}.`:'Every month is compared and approved.',[...has('sales'),...has('sales_waiting'),...has('bank'),'All actual sales are declared, also those found in the Z reports or the bank and missing from eTIMS.']),
  s('stock','6. Closing stock and work in progress',f.holds_stock&&!f.stock_approved||f.wip_without_schedule?'todo':f.holds_stock||f.wip?'done':'none',!f.holds_stock?'This client holds no stock.':f.stock_approved?'The stock count of the year end is approved.':'An approved stock count or stock record is needed for the year end.',f.wip_without_schedule?[`Work in progress of ${kes(f.wip)} needs a job schedule: link it in the paper file or as a note.`]:[]),
  s('margin','7. Gross profit margin',f.margin.warning&&!noted('margin')?'warn':f.margin.percent===null?'none':'done',f.margin.warning||f.margin.note||`The gross margin is ${f.margin.percent}%, inside the expected range of ${f.margin.low}% to ${f.margin.high}%.`,noted('margin')?[`Explanation: ${noted('margin').note}`]:[]),
  s('payroll','8. Payroll, casual workers and payments',has('payroll').length||has('payroll_waiting').length||f.pay_open?'todo':f.casual_warnings.length||f.pay_owed?'warn':'done',f.pay_open?`${n(f.pay_open,'payroll deduction')} ${f.pay_open===1?'has':'have'} a shortfall or no payment recorded.`:'The payroll deductions on record are paid or their shortfall is approved.',[...(f.pay_owed?[`${kes(f.pay_owed)} of approved shortfalls is still owed to KRA, NSSF or the Social Health Authority. It is listed in the pre-filing pack.`]:[]),...has('payroll'),...has('payroll_waiting'),...f.casual_warnings]),
  s('client','9. Client acceptance',f.case?.status==='Filed'?'done':f.accepted?'done':'todo',!f.case?'Open the income tax computation of the year first.':f.case.status==='Filed'?'The return is filed.':f.accepted?'The client’s written acceptance is recorded.':f.case.status==='Locked'?'Reviewed. Waiting for the client’s written acceptance.':'The return is a draft. The client accepts it after the independent review.')
 ];
}
// ---- Payroll deductions due and paid ----
export const HEADS=[['paye','PAYE'],['nssf','NSSF'],['shif','SHIF'],['ahl','Housing levy'],['nita','NITA']];
export function payrollDue(totals){const t=totals||{},v=(...k)=>k.reduce((s,x)=>s+c(t[x]),0)/100;return {paye:v('paye'),nssf:v('employee_nssf','employer_nssf'),shif:v('shif'),ahl:v('employee_ahl','employer_ahl'),nita:v('nita')};}
/** One row for each month and deduction. payments: the latest record of each. */
export function remittances(months,payments,plans=new Map(),today=''){
 const by=new Map(payments.map(p=>[day(p.month).slice(0,7)+'|'+p.head,p])),out=[];
 for(const m of months)for(const [head,label] of HEADS){
  const due=c(m.due[head]);if(!due&&!by.has(m.month+'|'+head))continue;
  const p=by.get(m.month+'|'+head),plan=p&&plans.get(p.payment_id)||null,later=(plan?.paid||[]).reduce((n,l)=>n+c(l.amount),0),paid=(p?c(p.paid):0)+later,short=due-paid,current=p&&c(p.due)===due;
  // A payment plan holds while every amount whose date has passed was paid.
  const late=p?.status==='Approved'&&(plan?.lines||[]).filter(l=>day(l.due_on)<today).reduce((n,l)=>n+c(l.amount),0)>later;
  out.push({month:m.month,head,label,due:due/100,paid:paid/100,shortfall:short/100,record:p||null,plan:plan?.lines.length?plan:null,state:!p?'Not recorded':!current?'Payroll changed':short<=0?'Paid':late?'Payment plan missed':p.status==='Approved'?'Shortfall approved':p.status==='Refused'?'Refused':'Shortfall waiting'});
 }
 return out;
}
export const settled=r=>['Paid','Shortfall approved'].includes(r.state);
/** From 2027 a shortfall is paid before filing, or a Partner approves its payment plan. */
export const planYear=month=>String(month).slice(0,4)>='2027';
/** The dated amounts of a payment plan. Together they are exactly what is owed. */
export function planLines(list,owed,today){
 const out=(Array.isArray(list)?list:[]).filter(l=>l&&(l.due_on||String(l.amount??'')!=='')).map(l=>({due_on:day(l.due_on),amount:c(l.amount)/100}));if(!out.length)return [];
 if(owed<=0)fail(400,'Nothing is owed, so no payment plan is needed.');if(out.length>12)fail(400,'A payment plan has at most 12 payments.');
 if(out.some(l=>!/^\d{4}-\d{2}-\d{2}$/.test(l.due_on)||!(l.amount>0)))fail(400,'Give each payment of the plan a date and an amount.');if(out.some(l=>l.due_on<today))fail(400,'A payment plan starts today or later.');
 if(new Set(out.map(l=>l.due_on)).size!==out.length)fail(400,'Use each date once in the payment plan.');
 const total=out.reduce((n,l)=>n+c(l.amount),0);if(total!==c(owed))fail(400,`The payment plan adds up to ${total/100}. It must be ${owed}.`);
 return out.sort((a,b)=>a.due_on.localeCompare(b.due_on));
}
// ---- Stock bought without eTIMS and still held at the year end ----
/** The approved part is taken out of the add-back, so the cost is not taxed twice. It counts only while the stock total it was approved for is unchanged. */
export function afterSplit(addback,split){
 const ok=split?.status==='Approved'&&c(split.stock_total)===c(addback.stock_total),unsold=ok?Math.min(c(split.unsold),c(addback.stock_total)):0;
 return {...addback,unsold:unsold/100,net:(c(addback.total)-unsold)/100,split_state:!split?'None':split.status==='Approved'&&!ok?'Changed':split.status};
}
// ---- One client's 2026 return tested with KRA first ----
export const PILOT_YEAR=2026,PILOT_FROM='2027-01-15';
/** What the test client should have, so that the test answers the questions. */
export function pilotFit(f){
 return [['Casual workers in the 2026 payroll',f.casuals>0],['Purchases without eTIMS',f.addback.total>0],['Closing stock or work in progress',!!f.holds_stock||f.wip>0],['An approved payroll shortfall',f.pay_owed>0]].map(([text,met])=>({text,met}));
}
// ---- KRA's manual file for 2025 returns ----
const plain=v=>String(v??'').normalize('NFKD').replace(/[^\x20-\x7e]/g,'').replace(/[",;'’`]/g,' ').replace(/\s+/g,' ').trim();
/** Supplier PIN, name, invoice number, date, description, amount: the six columns of KRA's guide, version 3. */
export function manualCsv(lines,{vatRegistered=true}={}){
 const pin=v=>/^[A-Z]\d{9}[A-Z]$/.test(up(v))?up(v):'',date=v=>day(v).split('-').reverse().join('/');
 const body=lines.map(l=>[pin(l.party_pin),plain(l.party),plain(l.invoice),date(l.date),plain(l.description)||'Purchase',(c(l.net)/100+(vatRegistered?0:c(l.vat)/100)).toFixed(2)].join(','));
 return ['Supplier PIN,Supplier Name,Invoice Number,Invoice Date,Supply Description,Amount',...body].join('\r\n')+'\r\n';
}
// ---- May this return be filed? (version 3.2, 29 December 2026) ----
const RECONCILE=['missing','codes','etims','sales','stock'];
/** The seven conditions of an annual return from the 2026 year of income. The database holds the first, second, sixth and seventh again when the return is recorded as filed. */
export function filingGate(f,list){
 if(!strictYear(f.ends))return [];
 const by=k=>list.find(x=>x.key===k),left=RECONCILE.map(by).filter(x=>x.state==='todo').map(x=>x.title.replace(/^\d\. /,'')).concat(by('margin').state==='warn'?['Explain the gross margin']:[]),pay=(f.warnings||[]).filter(x=>['payroll','payroll_waiting'].includes(x.key)).map(x=>x.text);
 // From 2027 a month with no record is never passed over: it is recorded, or declared as no transactions with the evidence.
 const months=(f.warnings||[]).filter(x=>['sales','sales_waiting','purchases','payroll','payroll_waiting','profile'].includes(x.key)).map(x=>x.text);
 const row=(key,text,met,why)=>({key,text,met,why:met?'':why}),s=f.addback.split_state,p=f.pilot||{},own=p.project_id&&p.project_id===f.project_id&&['Prepared','Submitted','Waiting for review'].includes(p.state);
 return [
  row('year','The client’s year has ended',f.today>f.ends,`The year ends on ${f.ends}. Filing opens the day after.`),
  row('client','The client accepted the return in writing',f.accepted||f.case?.status==='Filed','Record the acceptance in the filing task, after the independent review.'),
  row('reconcile','Purchases, sales, stock and margin are complete',!left.length,`Still open: ${left.join('; ')}.`),
  row('casuals','Casual workers are classified and NSSF and SHIF are decided',!pay.length,pay.join(' ')),
  row('addback','Expenses without eTIMS are added back',s!=='Waiting'&&s!=='Changed',s==='Changed'?'The stock changed after its unsold part was approved.':'The part of the stock that is still held waits for approval.'),
  ...(planYear(f.ends)?[row('months','Every month is recorded, or declared as no transactions',!months.length,months.join(' ')),row('shortfall','Payroll shortfalls are paid or have a payment plan',!f.pay_open,'From 2027 each shortfall is paid, or a Partner approves its payment plan. A missed plan date opens it again.')]:[]),
  row('partner','A Partner approved the pre-filing pack',f.pack_state==='Approved',f.pack_state==='Changed'?'Figures changed after the approval. The Partner looks again.':'Open the pack and ask a Partner to approve it.'),
  ...(yearOfIncome(f.ends)===PILOT_YEAR?[row('pilot','KRA accepted the pilot return, or a Partner recorded a deadline override',p.result==='Accepted'||!!f.override||!!own,['Rejected','Flagged'].includes(p.result)?'KRA did not accept the pilot. Correct the treatment and test again.':'The pilot has no accepted result yet.')]:[])
 ];
}
/** The conditions the Partner needs before approving the pack. */
export const packReady=gate=>gate.filter(g=>['reconcile','months','casuals','addback','shortfall'].includes(g.key)&&!g.met);
