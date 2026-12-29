// The general ledger a client downloads from KRA's iTax, read for its payments and credits (29 December 2026). Pure rules: nothing here reads the database or posts.
// How KRA writes it: one row per entry, all taxes and years together. A payment is a credit of type Payment. Tax due is a debit of type Self Assessment.
// "VAT - Withholding" is VAT the client held back from its SUPPLIERS and owes to KRA (21030). It is never the client's own credit.
// The client's own credit is a VAT row of type "Self Assessment (VAT Withholding)" that starts "Tax Deducted at Source". The other rows of that type, and "Self Assessment (Refund)", only move an old credit to the next month.
const cents=v=>Math.round((Number(v)||0)*100),kes=c=>Math.round(c)/100;
const clean=v=>String(v??'').replace(/\s+/g,' ').trim(),PIN=/[A-Z]\d{9}[A-Z]/;
const MONTHS=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'],pad=n=>String(n).padStart(2,'0');
const COLUMNS=[['obligation',/^OBLIGATION/],['period',/^TAX PERIOD/],['date',/^TRANSACTION DATE/],['reference',/^REFERENCE/],['particulars',/^PARTICULARS/],['type',/^TRANSACTION TYPE/],['debit',/^DEBIT/],['credit',/^CREDIT/]];
// KRA's name of the tax, the return it belongs to in Nexus, and the account a payment settles.
export const HEADS=Object.freeze({
 vat:{label:'VAT',kind:'VAT',account:'21020',penalty:'VAT'},whtvat:{label:'VAT withheld from suppliers',kind:null,account:'21030',penalty:'VAT'},paye:{label:'PAYE',kind:'PAYE',account:'21600',penalty:'PAYE'},
 company:{label:'Company income tax',kind:'Company',account:'21605',penalty:'Income Tax'},individual:{label:'Individual income tax',kind:'Individual',account:'21605',penalty:'Income Tax'},partnership:{label:'Partnership income tax',kind:'Partnership',account:'21605',penalty:'Income Tax'},
 mri:{label:'Rental income tax',kind:'MRI',account:'21617',penalty:'Monthly Rental Income'},tot:{label:'Turnover tax',kind:'TOT',account:'21616',penalty:'Turnover Tax'},wht:{label:'Income tax withheld from others',kind:'WHT',account:'21606',penalty:'Withholding Tax'},
 other:{label:'Another tax',kind:null,account:null,penalty:'Other'}});
export const INSTALMENT_ACCOUNT='10140',PENALTY_ACCOUNT='21618',INTEREST_ACCOUNT='21619';
export function headOf(name){
 const s=clean(name).toUpperCase();
 if(/^VAT\s*-\s*WITHHOLDING/.test(s))return 'whtvat';if(/^VALUE ADDED TAX/.test(s))return 'vat';if(/PAYE/.test(s))return 'paye';
 if(/RENT INCOME|\(MRI\)/.test(s))return 'mri';if(/TURNOVER|\(TOT\)/.test(s))return 'tot';if(/^INCOME TAX\s*-\s*WITHHOLDING/.test(s))return 'wht';
 if(/^INCOME TAX\s*-\s*COMPANY/.test(s))return 'company';if(/^INCOME TAX\s*-\s*(RESIDENT |NON.?RESIDENT )?INDIVIDUAL/.test(s))return 'individual';if(/^INCOME TAX\s*-\s*PARTNERSHIP/.test(s))return 'partnership';
 return 'other';
}
export function periodOf(v){
 const p=clean(v).toUpperCase().match(/^([A-Z]{3})[A-Z]* (\d{4})(?:\s*-\s*([A-Z]{3})[A-Z]* (\d{4}))?$/);if(!p)return null;
 const a=MONTHS.indexOf(p[1]),b=p[3]?MONTHS.indexOf(p[3]):a,y=Number(p[2]),z=p[4]?Number(p[4]):y;if(a<0||b<0||z*12+b<y*12+a||z*12+b>y*12+a+17)return null;
 return {start:`${y}-${pad(a+1)}-01`,end:new Date(Date.UTC(z,b+1,0)).toISOString().slice(0,10)};
}
function dateOf(v){
 if(v instanceof Date&&!isNaN(v))return v.toISOString().slice(0,10);
 if(typeof v==='number'&&v>20000&&v<80000)return new Date(Math.round((v-25569)*864e5)).toISOString().slice(0,10);
 const s=clean(v),m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/),iso=m?`${m[3]}-${pad(m[2])}-${pad(m[1])}`:s.match(/^\d{4}-\d{2}-\d{2}/)?.[0];if(!iso)return null;
 const d=new Date(iso+'T00:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===iso?iso:null;
}
const amountOf=v=>{if(typeof v==='number')return cents(v);const s=clean(v).replace(/,/g,'');if(s===''||s==='-')return 0;return /^-?\d+(\.\d+)?$/.test(s)?cents(Number(s)):null;};
// What a row means for the books.
export function classOf({head,type,particulars,debit,credit}){
 const t=clean(type).toUpperCase(),p=clean(particulars);
 if(/^PAYMENT$/.test(t))return credit>0?'payment':'adjustment';
 if(/^PENALTY/.test(t))return debit>0?'penalty':'relief';if(/^INTEREST/.test(t))return debit>0?'interest':'relief';
 if(/VAT WITHHOLDING/.test(t))return head==='vat'&&credit>0&&/^TAX DEDUCTED AT SOURCE/i.test(p)?'credit':'carry';
 if(/REFUND/.test(t))return 'carry';if(/ADVANCED? PAYMENT/.test(t))return 'transfer';
 if(/^SELF ASSESSMENT/.test(t))return debit>0?'assessed':'credit return';
 return 'other';
}
export function parseKraLedger(sheets){
 let sheet=null,head=-1,at=null;
 for(const s of sheets||[]){for(let i=0;i<Math.min(s.rows.length,40);i++){const cells=s.rows[i].map(c=>clean(c).toUpperCase()),found=Object.fromEntries(COLUMNS.map(([k,re])=>[k,cells.findIndex(c=>re.test(c))]));if(Object.values(found).every(x=>x>=0)&&s.rows.length>i+1){sheet=s;head=i;at=found;break;}}if(sheet)break;}
 if(!sheet)return {problems:['This is not the KRA general ledger. It has no row with Obligation Name, Tax Period, Transaction Date, Reference Number, Transaction Type, Debit and Credit. In iTax, open the general ledger, choose all taxes and download it.'],lines:[],pin:null};
 const pin=sheet.rows.slice(0,head).flat().map(c=>clean(c).toUpperCase()).filter(c=>/PIN/.test(c)).map(c=>c.match(PIN)?.[0]).find(Boolean)||null,lines=[],problems=[],times=new Map();let totals={debit:0,credit:0};
 for(let i=head+1;i<sheet.rows.length;i++){
  const r=sheet.rows[i],get=k=>r[at[k]]??'',obligation=clean(get('obligation')),type=clean(get('type')),filled=r.filter(c=>clean(c)!=='').length;
  if(!filled||(!obligation||!type)&&filled<=3)continue;
  const period=periodOf(get('period')),date=dateOf(get('date')),debit=amountOf(get('debit')),credit=amountOf(get('credit')),row=i+1;
  if(!obligation||!type||!period||!date||debit===null||credit===null||debit<0||credit<0||debit>0&&credit>0){problems.push(`Row ${row} could not be read: check its tax, period, date and amount.`);continue;}
  if(!debit&&!credit)continue;
  const h=headOf(obligation),l={source_row:row,obligation,head:h,period_start:period.start,period_end:period.end,txn_date:date,reference:clean(get('reference')).slice(0,100),particulars:clean(get('particulars')).slice(0,300),txn_type:type.slice(0,80),debit:kes(debit),credit:kes(credit)};
  l.class=classOf({...l,type});
  // The same row in a later download has the same key, so it is not added again. Two rows that are alike in one file are told apart by their count.
  const key=[obligation,period.start,period.end,date,l.reference,type,debit,credit,l.particulars].join('|').toUpperCase(),n=(times.get(key)||0)+1;times.set(key,n);l.line_key=n>1?`${key}|#${n}`:key;
  totals.debit+=debit;totals.credit+=credit;lines.push(l);
 }
 // Money paid in advance has no debit beside it. An advance that KRA only moved from one place to another has both, with the same reference.
 const moved=l=>`${l.reference}|${l.credit||l.debit}`,out=new Set(lines.filter(l=>l.class==='transfer'&&l.debit).map(moved));for(const l of lines)if(l.class==='transfer'&&l.credit&&!out.has(moved(l)))l.class='payment';
 if(!pin)problems.unshift('The KRA PIN at the top of the ledger could not be read.');if(!lines.length)problems.push('The ledger has no entries.');
 const days=lines.map(l=>l.txn_date).sort();
 return {pin,lines,problems,from:days[0]||null,to:days.at(-1)||null,totals:{debit:kes(totals.debit),credit:kes(totals.credit)}};
}
const month=d=>String(d).slice(0,7);
export const isInstalment=l=>['company','individual','partnership'].includes(l.head)&&/INSTALL?MENT/i.test(l.particulars);
// The account a payment settles. An instalment of the financial year itself is prepaid tax (10140); one for an earlier year pays the tax already owed at the start of the year.
export function settles(l,year){if(isInstalment(l)&&(!year||l.period_end>=year.ends_on))return INSTALMENT_ACCOUNT;return HEADS[l.head]?.account||null;}
export const paymentLabel=(l,year)=>settles(l,year)===INSTALMENT_ACCOUNT?'Instalment tax':isInstalment(l)?`${HEADS[l.head].label}, instalment of an earlier year`:HEADS[l.head]?.label||l.obligation;
export const periodLabel=l=>month(l.period_start)===month(l.period_end)?`${MONTHS[Number(l.period_start.slice(5,7))-1][0]}${MONTHS[Number(l.period_start.slice(5,7))-1].slice(1).toLowerCase()} ${l.period_start.slice(0,4)}`:`year to ${Number(l.period_end.slice(8))} ${MONTHS[Number(l.period_end.slice(5,7))-1][0]}${MONTHS[Number(l.period_end.slice(5,7))-1].slice(1).toLowerCase()} ${l.period_end.slice(0,4)}`;
const same=l=>`${l.head}|${l.period_start}|${l.period_end}`;
// How much of each payment is penalty or interest. KRA does not say, so this is a suggestion: when the payments of a period come to more than its tax, the excess, up to what KRA charged, is taken from the last payment. Staff can change it.
export function suggestParts(lines){
 const by=new Map(),out=new Map();for(const l of lines)(by.get(same(l))||by.set(same(l),[]).get(same(l))).push(l);
 for(const list of by.values()){
  const sum=(k,f)=>list.filter(l=>l.class===k).reduce((n,l)=>n+cents(l[f]),0),pays=list.filter(l=>l.class==='payment').sort((a,b)=>a.txn_date.localeCompare(b.txn_date)||a.source_row-b.source_row);if(!pays.length)continue;
  let penalty=sum('penalty','debit'),interest=sum('interest','debit');const due=sum('assessed','debit')-sum('credit','credit'),paid=sum('payment','credit');let over=Math.min(Math.max(0,paid-Math.max(0,due)),penalty+interest);if(!due||over<100)over=0;
  for(const p of [...pays].reverse()){if(over<=0)break;let room=Math.min(over,cents(p.credit));const i=Math.min(room,interest);interest-=i;room-=i;const q=Math.min(room,penalty);penalty-=q;if(i+q)out.set(p.line_id??p.line_key,{penalty:kes(q),interest:kes(i)});over-=i+q;}
 }
 return out;
}
// The journal of several payments: each settles its tax and leaves the account it was paid from. One line on each side for each payment, so a bank line can be matched to it later.
export function paymentLines(items,year){
 const out=[];
 for(const {line,penalty=0,interest=0,paid_from} of items){
  const account=settles(line,year),total=cents(line.credit),p=cents(penalty),i=cents(interest),tax=total-p-i;if(!account)return {problem:`${line.obligation} has no account in Nexus for its payments yet. Enter this payment by an ordinary adjustment.`};
  if(p<0||i<0||tax<0)return {problem:'The penalty and interest cannot be more than the payment.'};
  const what=`${paymentLabel(line,year)} for ${periodLabel(line)}, paid ${line.txn_date}${line.reference?`, KRA ${line.reference}`:''}`,add=(account_code,debit,credit,description)=>{if(debit+credit)out.push({line_no:out.length+1,account_code,debit:kes(debit),credit:kes(credit),source_status:'Confirmed',source_reference:line.line_id,description:description.slice(0,1000),activity_id:null});};
  add(account,tax,0,what);add(PENALTY_ACCOUNT,p,0,`Penalty: ${what}`);add(INTEREST_ACCOUNT,i,0,`Interest: ${what}`);add(String(paid_from),0,total,what);
 }
 return {lines:out,total:kes(out.reduce((n,l)=>n+cents(l.credit),0))};
}
// Payments are entered by the month they were paid in and the account they were paid from, so one approval covers a month and not a year.
export function groupPayments(items){const by=new Map();for(const x of items){const k=`${month(x.line.txn_date)}|${x.paid_from}`;(by.get(k)||by.set(k,[]).get(k)).push(x);}return [...by].sort(([a],[b])=>a.localeCompare(b)).map(([k,list])=>({month:k.split('|')[0],paid_from:k.split('|')[1],items:list,date:list.map(x=>x.line.txn_date).sort().at(-1)}));}
export const creditType=l=>l.class==='credit'?'WHT_VAT':l.class==='payment'&&isInstalment(l)?'INSTALMENT_TAX':null;
// What KRA's ledger says for each tax and period: tax due, credits, payments, penalties and what is still open.
export function periodSummary(lines){
 const by=new Map();
 for(const l of lines){
  const k=same(l),s=by.get(k)||by.set(k,{head:l.head,label:HEADS[l.head].label,kind:HEADS[l.head].kind,period_start:l.period_start,period_end:l.period_end,due:0,credits:0,paid:0,charges:0,moved:0}).get(k);
  const n=cents(l.debit)-cents(l.credit);
  if(l.class==='payment')s.paid-=n;else if(l.class==='credit')s.credits-=n;else if(['penalty','interest','relief'].includes(l.class))s.charges+=n;else if(['assessed','credit return'].includes(l.class))s.due+=n;else s.moved+=n;
 }
 return [...by.values()].map(s=>({...s,balance:kes(s.due+s.charges+s.moved-s.credits-s.paid),due:kes(s.due),credits:kes(s.credits),paid:kes(s.paid),charges:kes(s.charges),moved:kes(s.moved)})).sort((a,b)=>b.period_end.localeCompare(a.period_end)||a.label.localeCompare(b.label));
}
// Where a payment stands. A journal that was reversed no longer counts, so the payment can be entered again.
export function paymentState(p){
 if(p.journal)return {Draft:'Draft journal',Returned:'Returned to the preparer',Submitted:'Waiting for approval',Posted:'Posted'}[p.journal.status]||p.journal.status;
 if(p.bank)return 'Entered from the bank line';if(p.recorded)return 'Already in the books';if(p.suspects?.length)return 'Looks like a bank line';if(!p.account)return 'No account yet';return 'To enter';
}
