// Client tax area (Tax & Returns working area, step 1, 17 Dec 2026). Pure rules: the server gathers the client's obligations, tax periods,
// filing records, confirmed KRA due dates, "nothing to report" declarations and notices; these rules turn them into the iTax-style
// obligations register, the period list of the two-pane Returns view and the firm compliance calendar.
// Read only: nothing here creates, changes or posts a record. Data intake (Excel import, direct entry, credit register) is untouched.
// Monthly returns follow calendar months; the year that groups them is the client's own financial year, never a fixed 1 January.

// iTax obligation register: code → iTax name, tax head, how often it is filed, the due-date rule and its plain-English wording.
// due: 'monthly9' / 'monthly20' = that day of the month after the period; 'annual6' = last day of the 6th month after the year end;
// 'annualIndividual' = 30 April after a calendar year ending in 2026 or later (Finance Act 2026), 30 June before;
// 'event' = no fixed period date (due within days of each payment or transfer), so the ERP never calls it overdue on a guess.
export const OBLIGATION_RULES=Object.freeze({
 'VAT':{label:'Value Added Tax (VAT)',head:'VAT',frequency:'Monthly',due:'monthly20',rule:'VAT3 return and payment by the 20th of the following month.'},
 'PAYE':{label:'Pay As You Earn (PAYE)',head:'PAYE',frequency:'Monthly',due:'monthly9',rule:'P10 return and payment by the 9th of the following month.'},
 'Housing levy':{label:'Affordable Housing Levy',head:'PAYE',frequency:'Monthly',due:'monthly9',rule:'Declared with the P10 and paid by the 9th of the following month.'},
 'SHIF':{label:'Social Health Insurance Fund (SHIF)',head:'Payroll levies',frequency:'Monthly',due:'monthly9',rule:'Remitted by the 9th of the following month.'},
 'NSSF':{label:'NSSF contributions',head:'Payroll levies',frequency:'Monthly',due:'monthly9',rule:'Remitted by the 9th of the following month.'},
 'NITA':{label:'NITA levy',head:'Payroll levies',frequency:'Monthly',due:'monthly9',rule:'Remitted by the 9th of the following month.'},
 'Fringe benefit':{label:'Fringe Benefit Tax',head:'PAYE',frequency:'Monthly',due:'monthly9',rule:'Declared in the P10 and paid by the 9th of the following month.'},
 'Deemed interest':{label:'Deemed interest (FBT)',head:'PAYE',frequency:'Monthly',due:'monthly9',rule:'Declared in the P10 and paid by the 9th of the following month.'},
 'TOT':{label:'Turnover Tax',head:'Income Tax',frequency:'Monthly',due:'monthly20',rule:'Monthly return and payment by the 20th of the following month.'},
 'MRI':{label:'Monthly Rental Income',head:'Income Tax',frequency:'Monthly',due:'monthly20',rule:'Monthly return and payment by the 20th of the following month.'},
 'WHT':{label:'Withholding Tax',head:'Income Tax',frequency:'Per payment',due:'event',rule:'Deducted tax is remitted within 5 working days of each payment.'},
 'CGT':{label:'Capital Gains Tax',head:'Income Tax',frequency:'Per transfer',due:'event',rule:'Paid on or before transfer of the property.'},
 'Company':{label:'Income Tax – Company',head:'Income Tax',frequency:'Annual',due:'annual6',rule:'IT2C by the last day of the 6th month after the financial year end; instalments in months 4, 6, 9 and 12 of the year.'},
 'Partnership':{label:'Income Tax – Partnership',head:'Income Tax',frequency:'Annual',due:'annualIndividual',rule:'IT2P by 30 April after the year (from the 2026 year, Finance Act 2026); 30 June for earlier years.'},
 'Individual':{label:'Income Tax – Resident Individual',head:'Income Tax',frequency:'Annual',due:'annualIndividual',rule:'IT1 by 30 April after the year (from the 2026 year, Finance Act 2026); 30 June for earlier years.'},
 // Monthly returns added on 18 Dec 2026: excise duty (from the reviewed excise schedule for the month) and SEPT (a tax period computed
 // from the approved KE_SEPT rule).
 'Excise duty':{label:'Excise Duty',head:'Excise',frequency:'Monthly',due:'monthly20',rule:'Excise return and payment by the 20th of the following month. The figure is the reviewed excise schedule for the month.'},
 'SEPT':{label:'Significant Economic Presence Tax',head:'Income Tax',frequency:'Monthly',due:'monthly20',rule:'Return and payment by the 20th of the following month (regulations of September 2026). The rate comes only from the approved KE_SEPT rule.'},
 // Obligations recorded on tax profiles that have no ERP return computation (step 8). They are listed in the register with their
 // filing rule; no periods are generated for them, so they never raise a false overdue alert. Their returns are tracked on iTax.
 'Instalment tax':{label:'Income Tax – Instalment tax',head:'Income Tax',frequency:'Quarterly (4 per year)',due:'tracked',rule:'25% of the lower of this year’s estimated tax and 110% of last year’s tax, by the 20th day of the 4th, 6th, 9th and 12th months of the client’s financial year. See the instalment planner under Payments.'},
 'Advance tax':{label:'Advance Tax (commercial vehicles)',head:'Income Tax',frequency:'Annual / before transfer',due:'tracked',rule:'Paid by 20 January each year, or before the vehicle is registered or transferred.'},
});
export const ITAX_TABS=Object.freeze(['Profile & obligations','Returns','Payments','KRA ledger','Ledger','Certificates','Notices','Reports']);
export const PERIOD_STATES=Object.freeze({
 not_open:'Period not ended',not_started:'Not started',overdue:'Overdue',draft:'Draft',submitted:'Submitted for review',returned:'Returned to preparer',
 approved:'Approved, awaiting filing',filed_on_time:'Filed on time',filed_late:'Filed late',
});
// Calendar colour groups, so a busy month reads at a glance.
export const STATE_TONE=Object.freeze({not_open:'quiet',not_started:'todo',overdue:'red',draft:'amber',submitted:'amber',returned:'red',approved:'amber',filed_on_time:'green',filed_late:'amber'});

const pad=n=>String(n).padStart(2,'0');
const ymd=(y,m,d)=>`${y}-${pad(m)}-${pad(d)}`;
const lastDay=(y,m)=>new Date(Date.UTC(y,m,0)).getUTCDate();
export const iso=v=>v?String(v instanceof Date?v.toISOString():v).slice(0,10):null;
const addDays=(s,n)=>{const d=new Date(s+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const monthKey=s=>String(s).slice(0,7);

export const isMonthly=code=>/^monthly/.test(OBLIGATION_RULES[code]?.due||'');
export const isAnnual=code=>/^annual/.test(OBLIGATION_RULES[code]?.due||'');
const dueClass=code=>['PAYE','Housing levy','SHIF','NSSF','NITA','Fringe benefit','Deemed interest'].includes(code)?'PAYE':isAnnual(code)?'ANNUAL':['VAT','TOT','MRI','Excise duty','SEPT'].includes(code)?'VAT':'OTHER';

// The statutory due date suggested for a period end. Returns null for event-based obligations.
export function statutoryDue(code,endsOn){
 const r=OBLIGATION_RULES[code];if(!r||!endsOn)return null;
 let [y,m]=iso(endsOn).split('-').map(Number);
 if(r.due==='monthly9'||r.due==='monthly20'){m+=1;if(m===13){m=1;y+=1;}return ymd(y,m,r.due==='monthly9'?9:20);}
 if(r.due==='annual6'){m+=6;if(m>12){m-=12;y+=1;}return ymd(y,m,lastDay(y,m));}
 if(r.due==='annualIndividual')return y>=2026?ymd(y+1,4,30):ymd(y+1,6,30);
 return null;
}

// The client's financial year that contains `onDate` (or the year ending in `endYear`). Prefers a ledger year that covers the date,
// otherwise builds the year from the recorded year end (month/day, default 31 December).
// ledgerYears: [{starts_on,ends_on}]. Returns {starts_on,ends_on,source}.
export function financialYear({yearEndMonth,yearEndDay,ledgerYears=[],onDate,endYear}){
 const m=Number(yearEndMonth)||12,dayOf=y=>Math.min(Number(yearEndDay)||lastDay(y,m),lastDay(y,m));
 if(endYear){
  const y=Number(endYear),ledger=ledgerYears.find(l=>iso(l.ends_on).slice(0,4)===String(y));
  if(ledger)return {starts_on:iso(ledger.starts_on),ends_on:iso(ledger.ends_on),source:'ledger'};
  const ends=ymd(y,m,dayOf(y)),prevEnd=ymd(y-1,m,dayOf(y-1));
  return {starts_on:addDays(prevEnd,1),ends_on:ends,source:'year_end'};
 }
 const t=iso(onDate);
 const ledger=ledgerYears.find(l=>iso(l.starts_on)<=t&&iso(l.ends_on)>=t);
 if(ledger)return {starts_on:iso(ledger.starts_on),ends_on:iso(ledger.ends_on),source:'ledger'};
 let y=Number(t.slice(0,4));if(ymd(y,m,dayOf(y))<t)y+=1;
 return financialYear({yearEndMonth,yearEndDay,endYear:y});
}

// The calendar months that fall in a financial year, oldest first.
export function yearMonths(fy){
 const out=[];let [y,m]=fy.starts_on.slice(0,7).split('-').map(Number);
 for(let i=0;i<13;i++){const s=ymd(y,m,1);if(s>fy.ends_on)break;out.push({key:`${y}-${pad(m)}`,starts_on:s,ends_on:ymd(y,m,lastDay(y,m))});m+=1;if(m===13){m=1;y+=1;}}
 return out;
}

// Does an obligation apply to a period? Obligations carry their own effective dates; "NO" applicability or registration removes it.
export const holds=o=>o.is_selected!==false&&(o.registered==='YES'||o.applicable==='YES'||(o.registered==='UNKNOWN'&&o.applicable==='TO_CONFIRM'));
const inForce=(o,start,end)=>(!o.effective_from||iso(o.effective_from)<=end)&&(!o.effective_to||iso(o.effective_to)>=start);

// One period: the original return and its numbered amendments, merged with filing records, due dates and declarations.
// cases: [{case_id,kind,starts_on,ends_on,status,amendment_no,amends_case_id,amendment_reason,filing_date,project_id}]
// filings: [{case_id,filed_on,itax_reference,prn,acknowledgement_status}] dues: [{filing_class,starts_on,ends_on,kra_due_date}]
// declarations: [{obligation_code,period_month}] (client said there was nothing to report for that month).
export function periodRow({code,starts_on,ends_on,cases,filings,dues,declarations=[],today}){
 const same=c=>c.kind===code&&iso(c.starts_on)===starts_on&&iso(c.ends_on)===ends_on;
 const overlap=c=>c.kind===code&&iso(c.starts_on)<=ends_on&&iso(c.ends_on)>=starts_on;
 const mine=cases.filter(same).length?cases.filter(same):cases.filter(overlap);
 const filingOf=c=>filings.find(f=>f.case_id===c.case_id)||null;
 const original=mine.filter(c=>!Number(c.amendment_no)).sort((a,b)=>String(a.case_id).localeCompare(String(b.case_id)))[0]||null;
 const confirmed=dues.find(d=>d.filing_class===dueClass(code)&&iso(d.starts_on)===starts_on&&iso(d.ends_on)===ends_on&&d.kra_due_date);
 const due=confirmed?iso(confirmed.kra_due_date):statutoryDue(code,ends_on);
 const filedOn=c=>{const f=c&&filingOf(c);return f?iso(f.filed_on):c?.status==='Filed'?iso(c.filing_date):null;};
 let state;
 const of=filedOn(original);
 if(of)state=!due||of<=due?'filed_on_time':'filed_late';
 else if(original)state={Draft:'draft',Submitted:'submitted',Returned:'returned',Locked:'approved'}[original.status]||'draft';
 else if(today<=ends_on)state='not_open';
 else if(due&&today>due)state='overdue';
 else state='not_started';
 const late=!of&&!!due&&today>due&&state!=='not_open';
 const f=original&&filingOf(original);
 const nil=declarations.some(x=>x.obligation_code===code&&monthKey(iso(x.period_month))>=monthKey(starts_on)&&monthKey(iso(x.period_month))<=monthKey(ends_on));
 // An excise month is prepared and reviewed on the excise schedule screen, not as a tax case: it has no return form or filing pack of its own.
 const ex=original?.source==='excise_schedule'?original:null;
 const amendments=mine.filter(c=>Number(c.amendment_no)>0).sort((a,b)=>a.amendment_no-b.amendment_no).map(c=>({case_id:c.case_id,amendment_no:Number(c.amendment_no),
  status:c.status,reason:c.amendment_reason||'',filed_on:filedOn(c),itax_reference:filingOf(c)?.itax_reference||null}));
 return {code,label:OBLIGATION_RULES[code]?.label||code,starts_on,ends_on,key:`${code}:${starts_on}`,due_on:due,due_confirmed:!!confirmed,state,state_label:PERIOD_STATES[state],
  overdue:late,case_id:ex?null:original?.case_id||null,project_id:original?.project_id||null,filed_on:of,itax_reference:f?.itax_reference||null,prn:f?.prn||null,
  acknowledgement:f?.acknowledgement_status||null,nil_declared:nil,amendments,amended:amendments.length>0,
  latest_case_id:ex?null:amendments.length?amendments.at(-1).case_id:original?.case_id||null,
  excise:ex&&{schedule_id:ex.case_id,schedule_status:ex.schedule_status,total_duty:Number(ex.total_duty||0),rules_status:ex.rules_status,task_id:ex.task_id||null,task_status:ex.task_status||null}};
}

// The obligations register (Profile & obligations tab): every obligation on the client's tax profile, with its iTax name,
// frequency, due rule and our recorded registration facts; plus every iTax obligation the client does not hold.
export function obligationRegister(obligations,today){
 const rows=obligations.filter(o=>o.is_selected!==false).map(o=>{const r=OBLIGATION_RULES[o.obligation_code]||{};
  return {code:o.obligation_code,label:r.label||o.obligation_code,head:r.head||'Other',frequency:r.frequency||'—',rule:r.rule||'Due date set on the tax profile.',
   registered:o.registered,applicable:o.applicable,client_status:o.client_status||'UNKNOWN',effective_from:iso(o.effective_from),effective_to:iso(o.effective_to),
   in_force:inForce(o,today,today),held:holds(o),evidence_reference:o.evidence_reference||''};})
  .sort((a,b)=>Object.keys(OBLIGATION_RULES).indexOf(a.code)-Object.keys(OBLIGATION_RULES).indexOf(b.code));
 const have=new Set(rows.map(r=>r.code));
 const notHeld=Object.entries(OBLIGATION_RULES).filter(([c])=>!have.has(c)).map(([code,r])=>({code,label:r.label}));
 return {rows,not_held:notHeld};
}

// The period list (Returns tab, left pane): one group per obligation the client holds in the chosen financial year, newest first.
export function periodList({obligations,cases,filings,dues,declarations,fy,today}){
 const months=yearMonths(fy),groups=[];
 for(const code of Object.keys(OBLIGATION_RULES)){
  const ob=obligations.find(o=>o.obligation_code===code&&holds(o)&&inForce(o,fy.starts_on,fy.ends_on));
  const hasCases=cases.some(c=>c.kind===code&&iso(c.ends_on)>=fy.starts_on&&iso(c.starts_on)<=fy.ends_on);
  if(!ob&&!hasCases)continue;
  let periods=[];
  if(isMonthly(code))periods=months.filter(m=>!ob||inForce(ob,m.starts_on,m.ends_on)||cases.some(c=>c.kind===code&&iso(c.starts_on)<=m.ends_on&&iso(c.ends_on)>=m.starts_on))
   .map(m=>periodRow({code,starts_on:m.starts_on,ends_on:m.ends_on,cases,filings,dues,declarations,today}));
  else if(isAnnual(code))periods=[periodRow({code,starts_on:fy.starts_on,ends_on:fy.ends_on,cases,filings,dues,declarations,today})];
  else periods=cases.filter(c=>c.kind===code&&!Number(c.amendment_no)&&iso(c.ends_on)>=fy.starts_on&&iso(c.starts_on)<=fy.ends_on)
   .map(c=>periodRow({code,starts_on:iso(c.starts_on),ends_on:iso(c.ends_on),cases,filings,dues,declarations,today}));
  periods.sort((a,b)=>b.starts_on.localeCompare(a.starts_on));
  const count=s=>periods.filter(p=>p.state===s).length;
  groups.push({code,label:OBLIGATION_RULES[code].label,frequency:OBLIGATION_RULES[code].frequency,rule:OBLIGATION_RULES[code].rule,on_profile:!!ob,periods,
   counts:{overdue:periods.filter(p=>p.overdue).length,filed:count('filed_on_time')+count('filed_late'),in_progress:count('draft')+count('submitted')+count('returned')+count('approved'),amended:periods.filter(p=>p.amended).length}});
 }
 return groups;
}

export function pageReturnPeriods(groups,page,pageSize){
 const start=page*pageSize,end=start+pageSize;
 let total=0;
 const rows=[];
 for(const group of groups){
  const periods=group.periods.slice(Math.max(0,start-total),Math.max(0,end-total));
  total+=group.periods.length;
  if(periods.length)rows.push({...group,periods});
 }
 return {groups:rows,total,has_more:end<total};
}

// What the client owes the firm's attention right now: overdue periods, returned work and the next due date.
export function areaSummary(groups,today){
 const all=groups.flatMap(g=>g.periods);
 const next=all.filter(p=>!p.filed_on&&p.due_on&&p.due_on>=today).sort((a,b)=>a.due_on.localeCompare(b.due_on))[0]||null;
 return {overdue:all.filter(p=>p.overdue).length,returned:all.filter(p=>p.state==='returned').length,awaiting_review:all.filter(p=>p.state==='submitted').length,
  awaiting_filing:all.filter(p=>p.state==='approved').length,next_due:next?{code:next.code,label:next.label,starts_on:next.starts_on,due_on:next.due_on}:null};
}

// The firm compliance calendar: for one calendar month, every return that falls due in it, across the clients the person can see.
// Monthly returns due in the month are for the month before; an annual return is listed when its due date falls in the month.
// clients: [{client_id,company_name,kra_pin,year_end_month,year_end_day,obligations:[...],ledgerYears:[...]}]
export function complianceCalendar({month,clients,cases,filings,dues,declarations,today,preserveOrder=false}){
 const [y,m]=String(month).slice(0,7).split('-').map(Number),first=ymd(y,m,1),last=ymd(y,m,lastDay(y,m));
 const py=m===1?y-1:y,pm=m===1?12:m-1,prevStart=ymd(py,pm,1),prevEnd=ymd(py,pm,lastDay(py,pm));
 const rows=[];
 for(const c of clients){
  const mineCases=cases.filter(x=>x.client_id===c.client_id),mineFilings=filings.filter(x=>x.client_id===c.client_id),mineDues=dues.filter(x=>x.client_id===c.client_id),
   mineDecl=(declarations||[]).filter(x=>x.client_id===c.client_id),items=[];
  for(const code of Object.keys(OBLIGATION_RULES)){
   const eligible=c.obligations.filter(o=>o.obligation_code===code&&holds(o));if(!eligible.length)continue;
   if(isMonthly(code)&&eligible.some(o=>inForce(o,prevStart,prevEnd)))items.push(periodRow({code,starts_on:prevStart,ends_on:prevEnd,cases:mineCases,filings:mineFilings,dues:mineDues,declarations:mineDecl,today}));
   if(isAnnual(code))for(const endYear of [y-1,y]){
    const fy=financialYear({yearEndMonth:c.year_end_month,yearEndDay:c.year_end_day,ledgerYears:c.ledgerYears||[],endYear});
    const row=periodRow({code,starts_on:fy.starts_on,ends_on:fy.ends_on,cases:mineCases,filings:mineFilings,dues:mineDues,declarations:mineDecl,today});
    if(row.due_on&&row.due_on>=first&&row.due_on<=last&&eligible.some(o=>inForce(o,fy.starts_on,fy.ends_on)))items.push(row);
   }
  }
  if(items.length)rows.push({client_id:c.client_id,company_name:c.company_name,kra_pin:c.kra_pin||null,items:items.map(i=>({...i,tone:STATE_TONE[i.state]}))});
 }
 if(!preserveOrder)rows.sort((a,b)=>String(a.company_name).localeCompare(String(b.company_name)));
 const items=rows.flatMap(r=>r.items);
 const codes=[...new Set(items.map(i=>i.code))].sort((a,b)=>Object.keys(OBLIGATION_RULES).indexOf(a)-Object.keys(OBLIGATION_RULES).indexOf(b));
 return {month:`${y}-${pad(m)}`,starts_on:first,ends_on:last,codes:codes.map(code=>({code,label:OBLIGATION_RULES[code].label})),rows,
  totals:{due:items.length,filed:items.filter(i=>i.filed_on).length,overdue:items.filter(i=>i.overdue).length,in_progress:items.filter(i=>['draft','submitted','returned','approved'].includes(i.state)).length,
   not_started:items.filter(i=>i.state==='not_started').length}};
}

// Combine client batches after applying the existing due-date rules. Keep only
// the requested page while counting all matching clients and obligations.
// A view keeps the clients that have at least one return in it; the other returns of that client stay on its line.
const CALENDAR_VIEWS = {all:()=>true, overdue:i=>i.overdue, not_started:i=>i.state==='not_started', in_progress:i=>['draft','submitted','returned'].includes(i.state), to_file:i=>i.state==='approved', filed:i=>!!i.filed_on};
// The tax register (2 Jan 2027): the same returns as the calendar, one line for each client, return and period. Counts are of returns, not clients.
const REGISTER_ORDER={due:(a,b)=>String(a.due_on||'9').localeCompare(String(b.due_on||'9')),client:()=>0};
export async function taxRegisterPage({month,today,offset=0,loadBatches,view='all',sort='due',size=50,code=''}){
 const views=Object.fromEntries(Object.keys(CALENDAR_VIEWS).map(k=>[k,0])),codes=new Map(),lines=[];
 const totals=complianceCalendar({month,today,clients:[],cases:[],filings:[],dues:[],declarations:[]}).totals;
 for await(const batch of loadBatches()){
  const calendar=complianceCalendar({month,today,...batch,preserveOrder:true});
  for(const c of calendar.codes)codes.set(c.code,c);
  for(const key of Object.keys(totals))totals[key]+=calendar.totals[key];
  for(const r of calendar.rows)for(const i of r.items){
   const c=batch.clients.find(x=>x.client_id===r.client_id);
   if(code&&i.code!==code)continue;
   for(const k of Object.keys(views))if(CALENDAR_VIEWS[k](i))views[k]++;
   if(CALENDAR_VIEWS[view](i))lines.push({client_id:r.client_id,company_name:r.company_name,kra_pin:r.kra_pin,year:Number(financialYear({yearEndMonth:c.year_end_month,yearEndDay:c.year_end_day,ledgerYears:c.ledgerYears||[],onDate:i.starts_on}).ends_on.slice(0,4)),...i});
  }
 }
 const line=(a,b)=>REGISTER_ORDER[sort](a,b)||String(a.company_name).localeCompare(String(b.company_name))||Object.keys(OBLIGATION_RULES).indexOf(a.code)-Object.keys(OBLIGATION_RULES).indexOf(b.code);
 return {month,today,totals,views,view,sort,size,offset,total:lines.length,codes:Object.keys(OBLIGATION_RULES).filter(k=>codes.has(k)).map(k=>codes.get(k)),lines:lines.sort(line).slice(offset,offset+size)};
}
// The page of the client's returns that holds one period, so a line of the register opens on that period.
export function pageOfPeriod(groups,key,pageSize){const at=groups.flatMap(g=>g.periods).findIndex(p=>p.key===key);return at<0?0:Math.floor(at/pageSize);}
// The tax head a KRA notice names, for each kind of return.
const noticeHead=code=>({'VAT':'VAT','WHT':'Withholding tax','Excise duty':'Excise'})[code]||(OBLIGATION_RULES[code]?.head==='PAYE'?'PAYE':OBLIGATION_RULES[code]?.head==='Income Tax'?'Income tax':'');
// What needs attention on one line. Each reason names the record it comes from; an empty list means none is recorded, not that the return is right.
export function registerExceptions(line,{notices=[],findings=0}={}){
 const head=noticeHead(line.code),open=notices.filter(n=>n.client_id===line.client_id&&head&&n.tax_head===head&&iso(n.period_start)<=line.ends_on&&iso(n.period_end)>=line.starts_on).length,out=[];
 if(open)out.push(open===1?'Open KRA notice':`${open} open KRA notices`);
 if(findings)out.push(findings===1?'Open finding':`${findings} open findings`);
 if(line.state==='returned')out.push('Returned to the preparer');
 if(line.filed_on&&line.acknowledgement==='MANAGER_EXCEPTION')out.push('Filed without the KRA acknowledgement');
 return out;
}
export async function complianceCalendarPage({month, today, page, loadBatches, view='all', size=25}) {
 const pageSize = size, views = Object.fromEntries(Object.keys(CALENDAR_VIEWS).map(k=>[k,0]));
 const result = complianceCalendar({month, today, clients:[], cases:[], filings:[], dues:[], declarations:[]});
 const codes = new Map();
 let total = 0;
 for await (const batch of loadBatches()) {
  const calendar = complianceCalendar({month, today, ...batch, preserveOrder:true});
  const start = Math.max(0, page * pageSize - total), rows = calendar.rows.filter(r=>r.items.some(CALENDAR_VIEWS[view]));
  for (const k of Object.keys(views)) views[k] += calendar.rows.filter(r=>r.items.some(CALENDAR_VIEWS[k])).length;
  result.rows.push(...rows.slice(start, start + pageSize - result.rows.length));
  total += rows.length;
  for (const key of Object.keys(result.totals)) result.totals[key] += calendar.totals[key];
  for (const code of calendar.codes) codes.set(code.code, code);
 }
 result.codes = Object.keys(OBLIGATION_RULES).filter(key => codes.has(key)).map(key => codes.get(key));
 return {...result, view, views, page, page_size:pageSize, total_clients:total, has_more:(page + 1) * pageSize < total};
}
