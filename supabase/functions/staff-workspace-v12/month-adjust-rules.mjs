// Monthly adjustments, line corrections and high-risk items. Pure rules: the actions read and save, the database holds the approvals.
import {BANK_LEDGER_CODES} from './bank-close.mjs';
import {money,excelDate} from './workspace-rules.mjs';
import {importWithoutPin,purchaseLineRate,purchaseToleranceCents,purchaseUploadRates} from './purchase-upload.mjs';
const cents=v=>Math.round(Number(v||0)*100),clean=v=>String(v??'').trim(),PNL='40000';
export const monthNo=m=>Number(m.slice(0,4))*12+Number(m.slice(5,7))-1;
export const addMonths=(m,n)=>{const k=monthNo(m)+n;return `${Math.floor(k/12)}-${String(k%12+1).padStart(2,'0')}`;};
// spread: the amount is a total shared over the months. Otherwise the amount is entered every month, and for loan interest it is the loan balance.
export const TEMPLATES=[
 {key:'Accrued expense',amount:'Amount each month',debit:'',credit:'20010',reverse:true,about:'A cost of the month whose invoice has not come yet. Reversed on the 1st of the next month, so the invoice is not counted twice.'},
 {key:'Prepayment',amount:'Total to share over the months',debit:'',credit:'10090',spread:true,about:'A cost paid in advance, such as insurance or rent. The payment itself sits in 10090 Prepayments and moves to the expense in equal monthly parts.'},
 {key:'Loan interest',amount:'Loan balance',debit:'62000',credit:'20010',rate:true,about:'Interest for the month: the loan balance times the yearly rate, divided by 12. Change the balance when the loan is repaid.'},
 {key:'Accrued income',amount:'Amount each month',debit:'10070',credit:'',reverse:true,about:'Income earned in the month but not invoiced yet. Reversed on the 1st of the next month.'},
 {key:'Deferred income',amount:'Total to share over the months',debit:'20040',credit:'',spread:true,about:'Income invoiced in advance. It moves from 20040 Deferred revenue to income in equal monthly parts.'},
 {key:'Provision',amount:'Amount each month',debit:'',credit:'20120',about:'An expected cost that is set aside every month.'},
 {key:'Other',amount:'Amount each month',debit:'',credit:'',about:'Any other entry with one debit and one credit that repeats, or is entered once.'}];
export const templateOf=key=>TEMPLATES.find(t=>t.key===key);
const isMonth=v=>/^\d{4}-(0[1-9]|1[0-2])$/.test(v);
// A month typed as 2027-01, 01/2027, 2027-01-15 or an Excel date.
export function readMonth(v){
 if(v instanceof Date||typeof v==='number')return (excelDate(v)||'').slice(0,7);
 const s=clean(v),m=s.match(/^(\d{1,2})[/-](\d{4})$/);if(m)return `${m[2]}-${m[1].padStart(2,'0')}`;
 return /^\d{4}-\d{2}$/.test(s)?s:(excelDate(s)||'').slice(0,7);
}
// Reads one plan as typed or uploaded. Returns {plan,issues}. accounts: Map code -> {code,name} of the active accounts.
export function readPlan(x,accounts){
 const t=templateOf(clean(x.template)),issues=[],say=m=>issues.push(m);
 if(!t)return {plan:null,issues:[`Choose the type: ${TEMPLATES.map(k=>k.key).join(', ')}.`]};
 const code=v=>clean(v).split(/\s/)[0],title=clean(x.title),evidence=clean(x.evidence),debit=code(x.debit_account)||t.debit,credit=code(x.credit_account)||t.credit,amount=money(x.amount),first=readMonth(x.first_month),lastText=clean(x.last_month instanceof Date?'date':x.last_month),last=lastText?readMonth(x.last_month):'',yes=x.reverse===true||/^(y|yes|true)$/i.test(clean(x.reverse)),no=x.reverse===false||/^(n|no|false)$/i.test(clean(x.reverse));
 if(title.length<3||title.length>200)say('Give it a name of 3 to 200 characters.');
 if(evidence.length<10||evidence.length>2000)say('Name the evidence, such as the contract, policy or loan statement (at least 10 characters).');
 if(amount==null||amount<=0)say(`${t.amount}: enter an amount above zero.`);
 if(!isMonth(first))say('First month: use year and month, such as 2027-01.');
 if(lastText&&!isMonth(last))say('Last month: use year and month, such as 2027-12.');
 if(isMonth(first)&&isMonth(last)){if(last<first)say('The last month is before the first month.');else if(monthNo(last)-monthNo(first)>=120)say('Use at most 120 months.');}
 if(t.spread&&!lastText)say('Last month: the total is shared over the months, so the last month is needed.');
 let rate=null;
 if(t.rate){rate=Number(clean(x.yearly_rate).replace(/%$/,''));if(!clean(x.yearly_rate)||!Number.isFinite(rate)||rate<=0||rate>200)say('Yearly rate: enter the percent, such as 14.');}
 else if(clean(x.yearly_rate))say('Yearly rate: only loan interest uses it.');
 for(const [c,side] of [[debit,'Debit'],[credit,'Credit']]){
  if(!c){say(`${side} account: choose an account.`);continue;}
  if(!accounts.has(c))say(`${side} account ${c} is not an active account.`);
  else if(BANK_LEDGER_CODES.includes(c))say(`${side} account ${c} is a bank account. Bank entries come from the statement.`);
  else if(/^210[0-3]0$|^10160$/.test(c))say(`${side} account ${c} is a VAT account. VAT comes from the records and the return.`);
 }
 if(debit&&debit===credit)say('Debit and credit are the same account.');
 // The usual mistake is an entry the wrong way round: each type except Other has one side in income or expenses and the other in the balance sheet.
 else if(debit&&credit&&t.key!=='Other'){
  const income=t.key.endsWith('income'),pnl=income?credit:debit,other=income?debit:credit;
  if(pnl<PNL||other>=PNL||income!==(pnl<'50000'))say(income?'The credit is an income account and the debit a balance sheet account.':'The debit is an expense account and the credit a balance sheet account.');
 }
 if(t.spread&&yes)say('A total shared over months is not reversed.');
 return {plan:{template:t.key,title,debit_account:debit,credit_account:credit,amount,yearly_rate:rate,first_month:first,last_month:last||null,reverse_next_month:t.spread?false:yes?true:no?false:!!t.reverse,evidence},issues};
}
const ym=v=>v instanceof Date?v.toISOString().slice(0,7):String(v||'').slice(0,7);
// The amount of a plan in one month, in cents. Zero outside its months. The last month of a shared total takes the rounding.
export function planCents(plan,month){
 const first=ym(plan.first_month),last=plan.last_month?ym(plan.last_month):null;
 if(month<first||last&&month>last)return 0;
 const total=cents(plan.amount);
 if(plan.template==='Loan interest')return Math.round(total*Number(plan.yearly_rate)/1200);
 if(!templateOf(plan.template)?.spread)return total;
 const n=monthNo(last)-monthNo(first)+1,part=Math.round(total/n);
 return month===last?total-part*(n-1):part;
}
export const entryKey=(id,month,part)=>`${id}:${month}:${part}`;
// What the month needs. entries: rows of adjustment_plan_entries. An entry already in a journal is not repeated; a reversal waits until last month's entry is posted.
export function monthEntries(plans,entries,month){
 const at=new Map(entries.map(e=>[entryKey(e.plan_id,e.month,e.part),e])),out=[],prior=addMonths(month,-1);
 for(const p of plans){
  const done=at.get(entryKey(p.plan_id,month,'entry')),n=planCents(p,month);
  if(done||p.status==='Active'&&n>0)out.push({plan:p,part:'entry',month,cents:n,state:done?'Drafted':'Ready',journal_id:done?.journal_id||null,reference:done?.reference||null});
  const before=at.get(entryKey(p.plan_id,prior,'entry')),back=at.get(entryKey(p.plan_id,month,'reversal'));
  if(back)out.push({plan:p,part:'reversal',month,cents:cents(back.total),state:'Drafted',journal_id:back.journal_id,reference:back.reference});
  else if(p.reverse_next_month&&before&&!before.reversed)out.push({plan:p,part:'reversal',month,cents:cents(before.total),state:before.status==='Posted'?'Ready':'Waiting',of:before.reference,of_lines:before.lines,journal_id:null,reference:null});
 }
 return out;
}
// The reversal turns round the lines that were posted, not the plan, because the plan may have changed since.
export function entryLines(e){
 const amount=e.cents/100,p=e.plan,line=(account_code,debit,credit,activity_id=null)=>({account_code,debit,credit,activity_id,source_status:'Confirmed',source_reference:p.plan_id,description:`${e.part==='reversal'?'Reversal: ':''}${p.title}`.slice(0,1000)});
 return e.part==='reversal'?(e.of_lines||[]).map(l=>line(l.account_code,Number(l.credit),Number(l.debit),l.activity_id||null)):[line(p.debit_account,amount,0),line(p.credit_account,0,amount)];
}
// What an entry was drafted from. A draft whose terms differ from its plan is out of date.
export const termsOf=(plan,month)=>[plan.title,plan.debit_account,plan.credit_account,planCents(plan,month)].join('|');
// Excel: one sheet, one plan a row.
export const SHEET='Adjustments',COLUMNS=[['template','Type',22],['title','Name',34],['debit_account','Debit account',16],['credit_account','Credit account',16],['amount','Amount',16],['yearly_rate','Yearly rate %',14],['first_month','First month',14],['last_month','Last month',14],['reverse','Reverse next month',18],['evidence','Evidence',46]];
export const MAX_PLANS=200;
export function readPlanSheet(sheet,accounts){
 const head=r=>COLUMNS.map((_,i)=>clean(sheet.getRow(r).getCell(i+1).value).toLowerCase()),at=[1,2,3].find(r=>COLUMNS.every(([,label],i)=>head(r)[i]===label.toLowerCase()));
 if(!at)return {rows:[],problem:'The columns are not those of the adjustments template. Download it and use its columns.'};
 const rows=[],seen=new Set();
 for(let r=at+1;r<=sheet.rowCount;r++){
  const x={};COLUMNS.forEach(([k],i)=>{const v=sheet.getRow(r).getCell(i+1).value;x[k]=v&&typeof v==='object'&&!(v instanceof Date)&&'result' in v?v.result:v;});
  if(Object.values(x).every(v=>!clean(v)))continue;
  const got=readPlan(x,accounts),key=[got.plan?.template,got.plan?.title.toLowerCase(),got.plan?.first_month].join('|');
  if(got.plan&&seen.has(key))got.issues.push('The same type, name and first month is on another row.');seen.add(key);
  rows.push({row:r,...got});if(rows.length>MAX_PLANS)return {rows:[],problem:`Load at most ${MAX_PLANS} adjustments at a time.`};
 }
 return rows.length?{rows,problem:''}:{rows,problem:'The sheet has no adjustments.'};
}

// Line corrections. The fields that can change for each kind of record. A sales invoice keeps its number and PIN, because a later upload is matched on them.
const FIELDS=['date','invoice','party','party_pin','description','amount','vat','vat_category'];
export const correctable=dataset=>dataset==='Sales'?FIELDS.filter(k=>!['invoice','party_pin'].includes(k)):FIELDS;
export const FIELD_LABEL={date:'Date',invoice:'Invoice number',party:'Name',party_pin:'KRA PIN',description:'Description',amount:'Net amount',vat:'VAT',vat_category:'VAT rate'};
// given: what the screen sent. Returns {after,issues}: only the fields that differ, already in the form Nexus stores.
export function readCorrection(row,given,period){
 const n=row.normalized||{},issues=[],after={},allowed=correctable(row.dataset);
 for(const k of allowed){
  if(!(k in (given||{})))continue;let v;
  if(k==='amount'||k==='vat'){if(!clean(given[k])){if(n[k]!=null&&n[k]!=='')issues.push(`${FIELD_LABEL[k]}: enter the amount, or 0.`);continue;}v=money(given[k]);if(v==null){issues.push(`${FIELD_LABEL[k]}: enter a valid amount.`);continue;}if(n[k]!=null&&n[k]!==''&&cents(n[k])===cents(v))continue;}
  else if(k==='date'){v=excelDate(given[k]);if(!v){issues.push('Date: enter a valid date.');continue;}}
  else {v=clean(given[k]).replace(/\s+/g,' ');if(k==='party_pin')v=v.toUpperCase();if(v.length>(k==='description'?1000:200)){issues.push(`${FIELD_LABEL[k]} is too long.`);continue;}}
  if(typeof v==='string'&&v===clean(n[k]))continue;
  after[k]=v;
 }
 const now={...n,...after},rate=purchaseLineRate('vat_category' in after?{vat_category:after.vat_category}:now),net=cents(now.amount),vat=now.vat==null||now.vat===''?null:cents(now.vat),cost=row.dataset!=='Sales',money_=['amount','vat','vat_category'].some(k=>k in after);
 if(!Object.keys(after).length&&!issues.length)issues.push('Nothing was changed.');
 if('vat_category' in after&&!purchaseUploadRates.includes(after.vat_category))issues.push(`VAT rate: choose ${purchaseUploadRates.join(', ')}.`);
 if('invoice' in after&&!after.invoice)issues.push('Enter the invoice number.');
 if('party_pin' in after&&!/^[A-Z]\d{9}[A-Z]$/.test(after.party_pin))issues.push('KRA PIN: enter a valid PIN.');
 // A line without a PIN is matched on its name and number, so the same file uploaded again would not find a renamed one. An import without a PIN is found by its customs entry, so only its name can change.
 if(cost&&['invoice','party_pin',...(importWithoutPin(now)?[]:['party'])].some(k=>k in after)&&!/^[A-Z]\d{9}[A-Z]$/.test(clean(now.party_pin)))issues.push('Enter the supplier’s KRA PIN as well: without it a later upload could enter the invoice twice.');
 if('amount' in after){if(!net)issues.push('The net amount cannot be zero.');else if(cents(n.amount)&&Math.sign(net)!==Math.sign(cents(n.amount)))issues.push('An invoice cannot become a credit note, or the other way round.');}
 if(money_&&vat!=null){
  if(net*vat<0)issues.push('Net and VAT must have the same sign.');
  else if(['16%','8%'].includes(rate)&&Math.abs(vat-Math.round(net*parseInt(rate,10)/100))>purchaseToleranceCents)issues.push(`VAT is not ${rate} of the net amount.`);
  else if(['0%','Exempt'].includes(rate)&&vat)issues.push('VAT must be zero at this rate.');
 }
 if('date' in after){
  const from=ym(period.start)+'-01',to=(period.end instanceof Date?period.end.toISOString():String(period.end)).slice(0,10);
  if(after.date>to)issues.push(`The date is after the period this line was recorded for (to ${to}).`);
  else if(after.date<(row.dataset==='Purchases'?addMonths(from.slice(0,7),-12)+'-01':from))issues.push('The date is too long before the period this line was recorded for.');
  if(n.original_invoice_date&&String(n.original_invoice_date)>after.date)issues.push('The credit note cannot be dated before its original invoice.');
 }
 return {after,issues};
}
export const identityChanged=after=>'invoice' in after||'party_pin' in after;
