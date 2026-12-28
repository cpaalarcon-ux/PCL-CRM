// The monthly review pack (28 Dec 2026). Pure rules: each of the 14 sections is Ready, Not ready or Not applicable, with the reason, worked out from the records and never typed.
// The ledger must agree to the cent. Only a tax return may differ, by KES 1, because KRA figures are rounded.
import {profitReport} from './ledger-rules.mjs';
export const PACK_SECTIONS=[['sales','Sales'],['purchases','Purchases'],['expenditure','Expenditure'],['vat','VAT'],['stock','Stock and gross profit'],['payroll','Payroll'],['assets','Fixed assets'],['bank','Bank'],['parties','Debtors and creditors'],['journals','Journals'],['tb','Trial balance'],['income_tax','Income tax'],['tax_report','Tax report'],['changes','Compared with last month']];
export const RETURN_ROUNDING=1;
const cents=v=>Math.round(Number(v||0)*100),kes=c=>c/100,count=(n,w,many=w+'s')=>`${n} ${n===1?w:many}`;
const shown=n=>'KES '+Number(n).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
const MONTHLY_INCOME=['TOT','MRI'],ANNUAL_INCOME=['Company','Individual','Partnership'],PREPARED=['Submitted','Locked','Filed'];

// facts: {control:[controlSections],journals:view of month_journals_read,sources:[{dataset,n,net,posted,posted_net,unmapped,open_vat}],lines:[{account_code,debit,credit}] of the month,
//  balance:{debit,credit,posted},vat:{status,bridge},bank_items:[string]|null,debtors,creditors:{balance,difference,error,...},cases:[{kind,status}],obligations[],year_end,month_end,report,risks:[],holds_stock}
export function packSections(f){
 const out=[],names=Object.fromEntries(PACK_SECTIONS),j=f.journals||{},entries=(j.journals||[]).filter(x=>!x.reversed&&x.kind!=='Reversal'),ctl=k=>(f.control||[]).find(s=>s.key===k)||{state:'Not started',detail:'Nothing is recorded.'};
 const add=(key,state,reason,figures=[])=>out.push({key,label:names[key],state,reason,figures});
 // Not ready with every reason, or ready with one line that says what was checked.
 const judge=(key,problems,ready,figures)=>add(key,problems.length?'Not ready':'Ready',problems.length?problems.join(' '):ready,figures);
 const differs=kinds=>entries.filter(x=>kinds.includes(x.kind)&&x.tie&&!x.tie.ok).map(x=>`${x.reference} differs from its records: ${shown(x.tie.source)} against ${shown(x.tie.journal)}.`);
 const line=k=>(f.sources||[]).find(s=>s.dataset===k)||{n:0,net:0,posted:0,posted_net:0,unmapped:0,open_vat:0};
 const lines=list=>{const t={n:0,net:0,posted:0,posted_net:0,unmapped:0,open_vat:0};for(const s of list){for(const k of ['n','posted','unmapped','open_vat'])t[k]+=Number(s[k]||0);t.net+=cents(s.net);t.posted_net+=cents(s.posted_net);}return {...t,net:kes(t.net),posted_net:kes(t.posted_net),gap:kes(t.net-t.posted_net)};};

 const profit=profitReport(f.lines||[]);
 {const s=ctl('sales'),waiting=(j.groups||[]).find(g=>g.key==='sales'),problems=differs(['Sales']),done=entries.filter(x=>x.kind==='Sales'),posted=done.filter(x=>x.status==='Posted').length;
  if(/^Declared/.test(s.detail))add('sales','Ready','Declared: nothing to report.');
  else{if(s.state!=='Complete')problems.push(s.detail);else if(!posted||done.length>posted||waiting?.waiting||['Ready','Blocked'].includes(waiting?.state))problems.push('The sales are not all posted yet.');
   judge('sales',problems,'Posted, and the journals agree with the records.',[['Sales in the ledger',profit.sales]]);}}
 for(const [key,sets,word] of [['purchases',['Purchases'],'purchase'],['expenditure',['Expenditure','Non-eTIMS'],'expense']]){
  const t=lines(sets.map(line));
  if(!t.n){const s=ctl('purchases');key==='expenditure'?add(key,'Not applicable','No expense lines are recorded for this month.'):/^Declared/.test(s.detail)?add(key,'Ready','Declared: nothing to report.'):add(key,'Not ready','No purchases are in for this month.');continue;}
  const problems=[...(t.unmapped?[`${count(t.unmapped,'line')} not mapped.`]:[]),...(t.open_vat?[`${count(t.open_vat,'line')} with VAT not confirmed.`]:[]),...(t.posted<t.n?[`${count(t.n-t.posted,'line')} not posted, ${shown(t.gap)}.`]:t.gap?[`The records and the ledger differ by ${shown(t.gap)}.`]:[]),...(key==='purchases'?differs(['Purchases']):[])];
  judge(key,problems,`All ${count(t.n,word+' line')} are mapped, confirmed and posted.`,[['Records before VAT',t.net],['Posted',t.posted_net],['Difference',t.gap]]);
 }
 if(!(f.obligations||[]).includes('VAT')&&!f.vat)add('vat','Not applicable','The tax profile has no VAT.');
 else if(!f.vat||!PREPARED.includes(f.vat.status))add('vat','Not ready',f.vat?`The VAT return is ${f.vat.status.toLowerCase()}.`:'The VAT return is not prepared yet.');
 else{const checks=(f.vat.bridge?.checks||[]).slice(0,2),problems=checks.length?checks.filter(c=>c.difference!=null&&Math.abs(cents(c.difference))>RETURN_ROUNDING*100).map(c=>`${c.label}: the ledger and the return differ by ${shown(Math.abs(c.difference))}.`):['Nothing is posted to compare the VAT return with.'];
  if(checks.some(c=>c.difference==null))problems.push('The VAT computation is not complete.');
  judge('vat',problems,'The return agrees with the ledger.',[...checks.map(c=>[c.label.split(' —')[0]+' in the return',c.expected]),['Largest difference',checks.length?Math.max(...checks.map(c=>Math.abs(Number(c.difference||0)))):null]]);}
 {const s=ctl('stock');
  if(!f.holds_stock)add('stock','Not applicable','The client holds no stock.',[['Gross profit',profit.gross_profit]]);
  else if(s.state==='Complete')judge('stock',differs(['Stock']),'Stock counted and the stock journal posted.',[['Cost of sales',profit.cost_of_sales],['Gross profit',profit.gross_profit]]);
  else add('stock','Not ready',s.detail,[['Gross profit',null,'Not available: '+(s.state==='In progress'?'the stock journal is not posted.':'the closing stock is not counted.')]]);}
 for(const [key,from,kind,ready] of [['payroll','payroll','Payroll','Payroll approved and posted.'],['assets','depreciation','Depreciation','Depreciation is posted for every asset.']]){
  const s=ctl(from);
  if(s.state==='Not applicable'||/^Declared/.test(s.detail)){add(key,s.state==='Not applicable'?'Not applicable':'Ready',s.detail);continue;}
  const mine=entries.filter(x=>x.kind===kind),problems=s.state==='Complete'?differs([kind]):[s.detail];
  if(s.state==='Complete'&&key==='payroll'&&(!mine.length||mine.some(x=>x.status!=='Posted')))problems.push('The payroll journal is not posted.');
  judge(key,problems,ready,[[key==='payroll'?'Payroll cost in the ledger':'Depreciation in the ledger',key==='payroll'?profit.payroll:profit.depreciation]]);}
 {const s=ctl('bank'),items=f.bank_items;
  if(s.state!=='Complete')add('bank','Not ready',s.detail);
  else if(/^Declared/.test(s.detail))add('bank','Ready',s.detail);
  else judge('bank',items===null||items===undefined?['The month is not opened in Monthly work, so the bank cannot be compared yet.']:items.map(x=>x.charAt(0).toUpperCase()+x.slice(1)+'.'),'Every bank account agrees with the ledger.');}
 {const d=f.debtors||{},c=f.creditors||{},problems=[];
  if(!f.balance)problems.push('The ledger year is not open.');
  if(d.error||c.error)problems.push(d.error||c.error);
  if(cents(d.difference))problems.push(`The debtors list and the ledger differ by ${shown(Math.abs(d.difference))}.`);
  if(c.reason)problems.push(c.reason);
  if(!problems.length&&!cents(d.balance)&&!cents(c.balance)&&!d.used&&!c.used)add('parties','Not applicable','No customer or supplier balance is in the ledger.');
  else judge('parties',problems,'Both lists agree with the ledger.',[['Customers owe',d.balance??null],['Owed to suppliers',c.balance??null]]);}
 {const open=(j.journals||[]).filter(x=>x.status!=='Posted'),stale=(j.journals||[]).filter(x=>x.stale).length;
  if(!j.open)add('journals','Not ready',j.why||'The ledger year is not open.');
  else judge('journals',[...(open.length?[`${count(open.length,'journal')} not posted.`]:[]),...(stale?[`${count(stale,'draft')} made from records that changed.`]:[]),...(j.groups||[]).filter(g=>g.state==='Ready').map(g=>`${g.label}: ready, but not drafted.`),...(!(j.journals||[]).length?['No journal is posted for this month.']:[])],`${count((j.journals||[]).length,'journal')} posted.`);}
 {const b=f.balance;
  if(!b||!b.posted)add('tb','Not ready','Nothing is posted in the ledger yet.');
  else judge('tb',[...(cents(b.debit)!==cents(b.credit)?[`Debits and credits differ by ${shown(Math.abs(kes(cents(b.debit)-cents(b.credit))))}.`]:[]),...(b.unassigned?[`${count(b.unassigned,'posted line')} without an account.`]:[]),...(b.opening?[]:['Opening balances are not posted.'])],'Debits equal credits, opening balances included.',[['Total debits',b.debit],['Total credits',b.credit]]);}
 {const monthly=MONTHLY_INCOME.filter(k=>(f.obligations||[]).includes(k)),annual=ANNUAL_INCOME.filter(k=>(f.obligations||[]).includes(k)),need=[...monthly,...(f.year_end===f.month_end?annual:[])],state=k=>(f.cases||[]).find(c=>c.kind===k)?.status;
  if(!need.length)add('income_tax','Not applicable',annual.length?'Income tax is worked out at the year end.':'The tax profile has no income tax return for this month.');
  else judge('income_tax',need.filter(k=>!PREPARED.includes(state(k))).map(k=>`The ${k} return is ${state(k)?String(state(k)).toLowerCase():'not prepared yet'}.`),`Prepared: ${need.join(', ')}.`);}
 {const r=f.report;
  if(!r)add('tax_report','Not ready','The tax report of the month is not generated yet.');
  else if(r.stale)add('tax_report','Not ready',`Entries were posted after ${r.reference} was generated. Generate it again.`);
  else add('tax_report','Ready',`${r.reference} is ${r.confirmed?'confirmed':'generated and waits for its confirmation'}.`);}
 {const open=(f.risks||[]).filter(r=>!r.reason).length,n=(j.changes||[]).length;
  if(!j.open)add('changes','Not ready',j.why||'The ledger year is not open.');
  else judge('changes',open?[`${count(open,'high-risk item')} without a written reason.`]:[],n?`${count(n,'account')} moved a lot. Every high-risk item has a reason.`:'Nothing large, and every high-risk item has a reason.');}
 return PACK_SECTIONS.map(([k])=>out.find(s=>s.key===k));
}
export const packCount=sections=>({ready:sections.filter(s=>s.state==='Ready').length,not_ready:sections.filter(s=>s.state==='Not ready').length,not_applicable:sections.filter(s=>s.state==='Not applicable').length});
