// Tax period reports (Tax & Returns working area, step 6, 17 Dec 2026). Pure rules, no database and no clock.
// A report covers one window (week, month, quarter, year or custom dates) and shows two columns only: This period and Year to date.
// Year to date always starts on the first day of the CLIENT'S OWN financial year (its ledger year where one is open, otherwise its
// year end), never on a fixed 1 January. Quarters are quarters of the client's year. There is no last-year column and no comparison
// with KRA pre-filled returns: figures come from posted ledger lines and the returns and payments already recorded in the ERP.
import {ACCOUNT_HEAD,TAX_ACCOUNTS,amountDue} from './tax-payment-rules.mjs';

export const REPORT_BASES=Object.freeze(['week','month','quarter','year','custom']);
export const BASIS_LABEL=Object.freeze({week:'Week',month:'Month',quarter:'Quarter',year:'Financial year',custom:'Custom dates'});
const pad=n=>String(n).padStart(2,'0');
const iso=v=>v?String(v instanceof Date?v.toISOString():v).slice(0,10):null;
const addDays=(s,n)=>{const d=new Date(s+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const addMonths=(s,n)=>{let [y,m]=s.slice(0,7).split('-').map(Number);m+=n;while(m>12){m-=12;y+=1;}while(m<1){m+=12;y-=1;}return `${y}-${pad(m)}-01`;};
const monthEnd=s=>addDays(addMonths(s,1),-1);
const valid=s=>/^\d{4}-\d{2}-\d{2}$/.test(String(s||''))&&!isNaN(Date.parse(s+'T00:00:00Z'));
const cents=v=>Math.round((Number(v)||0)*100),kes=c=>Math.round(c)/100;

// The report window. fy = {starts_on, ends_on} of the client's financial year that holds the anchor date (or the custom end).
// Returns {basis,label,starts_on,ends_on,ytd_starts_on,provisional,problem}.
export function reportWindow({basis='month',on,from,to,fy,today}){
 if(!REPORT_BASES.includes(basis))return {problem:'Choose week, month, quarter, financial year or custom dates.'};
 const anchor=iso(on)||iso(today);
 if(basis!=='custom'&&!valid(anchor))return {problem:'Choose a date for the report.'};
 if(!fy?.starts_on)return {problem:'The client has no financial year set. Record its year end in Set-up first.'};
 let s,e,label;
 if(basis==='week'){const d=new Date(anchor+'T00:00:00Z'),back=(d.getUTCDay()+6)%7;s=addDays(anchor,-back);e=addDays(s,6);label=`Week ${s} to ${e}`;}
 else if(basis==='month'){s=anchor.slice(0,7)+'-01';e=monthEnd(s);label=`Month ${s.slice(0,7)}`;}
 else if(basis==='quarter'){
  const fs=fy.starts_on.slice(0,7)+'-01';let q=0;while(q<4&&addMonths(fs,(q+1)*3)<=anchor.slice(0,7)+'-01')q++;q=Math.min(q,3);
  s=q===0?fy.starts_on:addMonths(fs,q*3);e=q===3?fy.ends_on:addDays(addMonths(fs,(q+1)*3),-1);label=`Quarter ${q+1} of the year ending ${fy.ends_on}`;
 }
 else if(basis==='year'){s=fy.starts_on;e=fy.ends_on;label=`Financial year ${fy.starts_on} to ${fy.ends_on}`;}
 else{
  if(!valid(from)||!valid(to))return {problem:'Enter the start and end dates.'};
  if(from>to)return {problem:'The start date must be on or before the end date.'};
  if(from<fy.starts_on||to>fy.ends_on)return {problem:`Custom dates must fall within one financial year of the client (${fy.starts_on} to ${fy.ends_on}).`};
  s=from;e=to;label=`${from} to ${to}`;
 }
 // Weekly and custom reports never match a return period, so they are marked provisional. So is any window not yet ended.
 const provisional=basis==='week'||basis==='custom'||(today&&e>=iso(today));
 return {basis,label,starts_on:s,ends_on:e,ytd_starts_on:fy.starts_on,fy_ends_on:fy.ends_on,provisional:!!provisional};
}

// lines: posted ledger lines on tax accounts [{account_code,journal_date,kind,debit,credit}] from the year start to the window end,
// plus opening balances (kind 'Opening'). Charged = credits (tax raised), Cleared = debits (paid, offset or transferred).
export function taxHeadReport(lines,w){
 const by=new Map();
 const row=code=>{if(!by.has(code))by.set(code,{account_code:code,tax_head:ACCOUNT_HEAD[code]||code,period:{charged:0,cleared:0},ytd:{charged:0,cleared:0},opening:0,closing:0});return by.get(code);};
 for(const l of lines||[]){
  const code=String(l.account_code||'');if(!TAX_ACCOUNTS.includes(code))continue;
  const d=iso(l.journal_date),r=row(code),dr=cents(l.debit),cr=cents(l.credit);
  if(d>w.ends_on)continue;
  if(l.kind==='Opening'){r.opening+=cr-dr;r.closing+=cr-dr;continue;}
  r.closing+=cr-dr;
  if(d>=w.ytd_starts_on){r.ytd.charged+=cr;r.ytd.cleared+=dr;}
  if(d>=w.starts_on){r.period.charged+=cr;r.period.cleared+=dr;}
 }
 const out=[...by.values()].sort((a,b)=>a.account_code.localeCompare(b.account_code)).map(r=>({...r,
  period:{charged:kes(r.period.charged),cleared:kes(r.period.cleared),net:kes(r.period.charged-r.period.cleared)},
  ytd:{charged:kes(r.ytd.charged),cleared:kes(r.ytd.cleared),net:kes(r.ytd.charged-r.ytd.cleared)},
  opening:kes(r.opening),closing:kes(r.closing)}));
 const sum=k=>kes(out.reduce((n,r)=>n+cents(r[k.split('.')[0]][k.split('.')[1]]),0));
 return {rows:out,totals:{period:{charged:sum('period.charged'),cleared:sum('period.cleared'),net:sum('period.net')},ytd:{charged:sum('ytd.charged'),cleared:sum('ytd.cleared'),net:sum('ytd.net')}}};
}

// Returns whose period ends inside the window (This period) and inside the year to date: count by state, amount due and paid.
// cases: latest version per period [{case_id,kind,ends_on,status,result,filed_on,due_on}], paid: {case_id: amount linked}.
export function returnsReport(cases,paid,w,today){
 const blank=()=>({returns:0,filed:0,filed_late:0,outstanding:0,overdue:0,due:0,paid:0});
 const period=blank(),ytd=blank(),byKind=new Map();
 for(const c of cases||[]){
  const end=iso(c.ends_on);if(!end||end<w.ytd_starts_on||end>w.ends_on)continue;
  const filed=c.status==='Filed',late=filed&&c.due_on&&c.filed_on&&iso(c.filed_on)>iso(c.due_on),overdue=!filed&&c.due_on&&today&&iso(c.due_on)<iso(today);
  const due=amountDue(c.kind,c.result)||0,pay=Number(paid?.[c.case_id]||0);
  const add=t=>{t.returns++;if(filed)t.filed++;if(late)t.filed_late++;if(!filed)t.outstanding++;if(overdue)t.overdue++;t.due=kes(cents(t.due)+cents(due));t.paid=kes(cents(t.paid)+cents(pay));};
  add(ytd);if(end>=w.starts_on)add(period);
  if(!byKind.has(c.kind))byKind.set(c.kind,{kind:c.kind,period:blank(),ytd:blank()});
  const k=byKind.get(c.kind);const addK=t=>{t.returns++;if(filed)t.filed++;if(late)t.filed_late++;if(!filed)t.outstanding++;if(overdue)t.overdue++;t.due=kes(cents(t.due)+cents(due));t.paid=kes(cents(t.paid)+cents(pay));};
  addK(k.ytd);if(end>=w.starts_on)addK(k.period);
 }
 return {period,ytd,by_kind:[...byKind.values()].sort((a,b)=>a.kind.localeCompare(b.kind))};
}

// Keeps the latest version (highest amendment number) of each return period.
export function latestVersions(cases){
 const m=new Map();
 for(const c of cases||[]){const k=`${c.project_id||''}|${c.kind}|${iso(c.starts_on)}|${iso(c.ends_on)}`,x=m.get(k);if(!x||Number(c.amendment_no)>Number(x.amendment_no))m.set(k,c);}
 return [...m.values()];
}
