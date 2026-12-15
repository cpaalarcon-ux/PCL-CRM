// Returns strip (client file step 5c, 11 Dec 2026). Pure functions: the server gathers the client's obligations, our filing records,
// confirmed KRA due dates and KRA notices; these rules turn them into Card 2 "Obligations and returns" on the Overview.
// iTax does not mark nil returns, so the strip never says "nil".
export const MONTHLY_RETURNS=Object.freeze(['VAT','PAYE','TOT','MRI']);
export const ANNUAL_RETURNS=Object.freeze(['Company','Partnership','Individual']);
// The iTax obligations a client either holds or not; the ones not held are listed so a wrong registration stands out.
// Housing levy is filed with PAYE and instalment tax is paid under income tax, so neither is a separate iTax obligation here.
export const ITAX_OBLIGATIONS=Object.freeze([['Company','Income Tax Company'],['Partnership','Income Tax Partnership'],['Individual','Income Tax Resident Individual'],
 ['PAYE','PAYE'],['VAT','VAT'],['TOT','Turnover Tax'],['MRI','Rent Income (MRI)']]);
export const LABELS=Object.freeze(Object.fromEntries(ITAX_OBLIGATIONS));
export const CELL_STATES=Object.freeze({on_time:'Filed on time',late:'Filed late',not_filed:'Not filed',not_due:'Not yet due',amended:'Amended'});

const pad=n=>String(n).padStart(2,'0');
const ymd=(y,m,d)=>`${y}-${pad(m)}-${pad(d)}`;
const lastDay=(y,m)=>new Date(Date.UTC(y,m,0)).getUTCDate();
const iso=v=>v?String(v instanceof Date?v.toISOString():v).slice(0,10):null;

// The twelve months ending with the month before today's month, oldest first: [{key:'2026-01',starts_on,ends_on}].
export function stripMonths(today,count=12){
 let [y,m]=String(today).slice(0,7).split('-').map(Number);
 const out=[];
 for(let i=0;i<count;i++){m-=1;if(m===0){m=12;y-=1;}out.unshift({key:`${y}-${pad(m)}`,starts_on:ymd(y,m,1),ends_on:ymd(y,m,lastDay(y,m))});}
 return out;
}
// Suggested KRA due date when none is confirmed: the 9th (PAYE) or the 20th (VAT, TOT, MRI) of the month after the period.
export function suggestedDue(code,endsOn){
 let [y,m]=String(endsOn).slice(0,7).split('-').map(Number);m+=1;if(m===13){m=1;y+=1;}
 return ymd(y,m,code==='PAYE'?9:20);
}
const classOf=code=>code==='PAYE'?'PAYE':'VAT';

// filings: [{kind,starts_on,ends_on,filed_on,itax_reference,amendment}] (amendment true when the filed case amends an earlier one).
// dues: [{filing_class,starts_on,ends_on,kra_due_date}] (confirmed only).
export function monthCell(code,month,filings,dues,today){
 const inMonth=f=>f.kind===code&&iso(f.starts_on)<=month.ends_on&&iso(f.ends_on)>=month.starts_on;
 const mine=filings.filter(inMonth),original=mine.filter(f=>!f.amendment).sort((a,b)=>iso(a.filed_on).localeCompare(iso(b.filed_on)))[0]||null,amended=mine.filter(f=>f.amendment);
 const confirmed=dues.find(d=>d.filing_class===classOf(code)&&iso(d.starts_on)===month.starts_on&&iso(d.ends_on)===month.ends_on&&d.kra_due_date);
 const due=confirmed?iso(confirmed.kra_due_date):suggestedDue(code,month.ends_on);
 let state;
 if(original)state=iso(original.filed_on)<=due?'on_time':'late';
 else state=today>due?'not_filed':'not_due';
 return {month:month.key,state,due_on:due,due_confirmed:!!confirmed,filed_on:original?iso(original.filed_on):null,itax_reference:original?.itax_reference||null,
  amended:amended.length>0,amended_on:amended.length?iso(amended.map(f=>f.filed_on).sort().at(-1)):null};
}

// The client's year-end month and day (defaults to 31 December). Income tax is due on the last day of the sixth month after the year end.
export function annualDue(yearEndMonth,today){
 const m=Number(yearEndMonth)||12,t=String(today).slice(0,10);
 let y=Number(t.slice(0,4));
 const due=yy=>{let dm=m+6,dy=yy;if(dm>12){dm-=12;dy+=1;}return ymd(dy,dm,lastDay(dy,dm));};
 // The next due date on or after today.
 for(let yy=y-1;yy<=y+1;yy++){const d=due(yy);if(d>=t)return d;}
 return due(y+1);
}

// obligations: [{obligation_code,registered,applicable}] selected and in force today. Returns Card 2's data.
export function returnsStrip({obligations,filings,dues,notices,yearEndMonth,today}){
 const held=new Set(obligations.filter(o=>o.registered==='YES'||o.applicable==='YES').map(o=>o.obligation_code));
 const months=stripMonths(today);
 const monthly=MONTHLY_RETURNS.filter(c=>held.has(c)).map(code=>{
  const cells=months.map(m=>monthCell(code,m,filings,dues,today));
  const next=(()=>{for(let i=0;i<3;i++){const t=String(today);let [y,mm]=t.slice(0,7).split('-').map(Number);mm+=i-1;if(mm<1){mm+=12;y-=1;}if(mm>12){mm-=12;y+=1;}const ends=ymd(y,mm,lastDay(y,mm));
   const c=monthCell(code,{key:`${y}-${pad(mm)}`,starts_on:ymd(y,mm,1),ends_on:ends},filings,dues,today);if(!c.filed_on&&c.due_on>=t)return c.due_on;}return null;})();
  return {code,label:LABELS[code],cells,next_due:next,
   counts:Object.fromEntries(Object.keys(CELL_STATES).filter(k=>k!=='amended').map(k=>[k,cells.filter(c=>c.state===k).length]))};
 });
 const annual=ANNUAL_RETURNS.filter(c=>held.has(c)).map(code=>{
  const filed=filings.filter(f=>f.kind===code&&!f.amendment).sort((a,b)=>iso(a.ends_on).localeCompare(iso(b.ends_on))).at(-1)||null;
  return {code,label:LABELS[code],last_period_end:filed?iso(filed.ends_on):null,last_filed_on:filed?iso(filed.filed_on):null,itax_reference:filed?.itax_reference||null,next_due:annualDue(yearEndMonth,today)};
 });
 const notHeld=ITAX_OBLIGATIONS.filter(([c])=>!held.has(c)).map(([,l])=>l);
 const amendments=filings.filter(f=>f.amendment).map(f=>({kind:f.kind,label:LABELS[f.kind]||f.kind,starts_on:iso(f.starts_on),ends_on:iso(f.ends_on),filed_on:iso(f.filed_on),itax_reference:f.itax_reference||null}))
  .sort((a,b)=>b.filed_on.localeCompare(a.filed_on));
 const assessments=(notices||[]).filter(n=>['Assessment','Demand'].includes(n.notice_type)).map(n=>({notice_type:n.notice_type,tax_head:n.tax_head,period_start:iso(n.period_start),period_end:iso(n.period_end),
  notice_date:iso(n.notice_date),deadline_date:iso(n.deadline_date),status:n.status,notice_reference:n.notice_reference})).sort((a,b)=>b.notice_date.localeCompare(a.notice_date));
 const overdue=monthly.reduce((t,r)=>t+r.counts.not_filed,0);
 return {months:months.map(m=>m.key),monthly,annual,not_held:notHeld,amendments,assessments,overdue,
  open_assessments:assessments.filter(a=>['Open','Responded'].includes(a.status)).length};
}
