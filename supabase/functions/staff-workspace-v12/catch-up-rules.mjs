// Catching up a year for many clients at once. Pure rules, no database. What each month of each client still needs, and which waiting sales and payroll
// summaries a reviewer may confirm together. A summary with something that needs an explanation is held: it is opened and decided on its own.
export const MAX_DECIDE=50;
export const MIN_NOTE=10;
// The file has no column for these two in most payrolls. Nexus works them out from the approved rates, so their absence says nothing about the pay.
export const NOT_IN_FILE=['gross_tax','personal_relief'];
const FIELD={gross:'gross pay',taxable:'taxable pay',gross_tax:'tax before relief',personal_relief:'personal relief',paye:'PAYE',employee_nssf:'NSSF',employee_ahl:'housing levy',shif:'SHIF',net:'net pay'};
const uniq=xs=>[...new Set(xs)],name=f=>FIELD[f]||String(f).replaceAll('_',' ');
export const yearMonths=year=>Array.from({length:12},(_,i)=>`${year}-${String(i+1).padStart(2,'0')}`);
// Why this summary cannot be confirmed together with others. An empty list means it can. r: {kind,payload,replaces_ids,period_open}
export function heldReasons(r){
 const p=r.payload||{},out=[];
 if((p.issues||[]).length)out.push('It still has import problems.');
 if(p.testing)out.push('It was worked out with rates that are not approved yet.');
 if(r.period_open===false)out.push('The tax period is submitted or locked.');
 if((r.replaces_ids||[]).length)out.push('It replaces an earlier summary.');
 if(r.kind==='Payroll'){
  const d=p.differences||[],amounts=d.filter(x=>x.source!=null),blank=d.filter(x=>x.source==null&&!NOT_IN_FILE.includes(x.field));
  if(amounts.length)out.push(`The file and Nexus differ on ${uniq(amounts.map(x=>name(x.field))).join(', ')} (${uniq(amounts.map(x=>x.row)).length} employee rows).`);
  if(blank.length)out.push(`The file has no ${uniq(blank.map(x=>name(x.field))).join(', ')} for some employees.`);
  if(!(p.calculated||[]).length)out.push('It has no calculated employees.');
  const casuals=(p.employees||[]).filter(e=>e.employment_type==='Casual');
  if(casuals.some(e=>!e.casual_status||e.nssf_applies==null||e.shif_applies==null))out.push('It was worked out before the rule for casual workers changed. Return it and import it again.');
  else if(casuals.some(e=>e.casual_review))out.push('A casual worker needs a Manager\u2019s check. Open this payroll by itself.');
 }else{
  if((p.entry?.lines||[]).some(l=>Number(l.other)))out.push('The typed sales differ from the last figure and its changes. Read the note.');
  if(!(p.groups||[]).length)out.push('It has no sales figures.');
 }
 return out;
}
// What the reviewer must know but which does not stop the group.
export function worthKnowing(r){
 const p=r.payload||{},out=[];
 if(r.kind==='Payroll'){
  const blank=uniq((p.differences||[]).filter(x=>x.source==null&&NOT_IN_FILE.includes(x.field)).map(x=>name(x.field)));
  if(blank.length)out.push(`The file has no column for ${blank.join(' or ')}; Nexus worked it out.`);
  if(p.residency?.assumed)out.push(`${p.residency.assumed} taken as resident from the national ID, confirmed by the preparer.`);
 }else{
  if(p.vat_calculated)out.push('The file had no VAT; Nexus worked it out from the sales category.');
  if(p.entry)out.push('Typed in by staff.');
 }
 return out;
}
const cents=n=>Math.round((Number(n)||0)*100)/100;
export function figures(r){
 const p=r.payload||{};
 if(r.kind==='Payroll'){const t=p.totals||{};return [['Employees',(p.calculated||[]).length],['Gross pay',cents(t.gross)],['PAYE',cents(t.paye)],['Net pay',cents(t.net_pay)]];}
 const sum=k=>cents((p.groups||[]).reduce((n,g)=>n+(Number(g[k])||0),0));return [['Net sales',sum('net')],['Output VAT',sum('vat')]];
}
// One cell of the grid. x: {none, imports:{Draft,Returned,Submitted,Confirmed}, lines, unmapped, open}: lines not yet in a journal are `open`.
export function sourceCell(x={}){
 const i=x.imports||{},n=k=>Number(i[k])||0;
 if(n('Submitted'))return {state:'To review',tone:'wait'};
 if(n('Draft')||n('Returned'))return {state:n('Returned')?'Returned':'Draft',tone:'wait'};
 if(n('Confirmed'))return {state:'Confirmed',tone:'ok'};
 const lines=Number(x.lines)||0;
 if(lines){
  if(Number(x.unmapped))return {state:`${x.unmapped} to map`,tone:'bad'};
  if(Number(x.open))return {state:`${x.open} to journal`,tone:'wait'};
  return {state:'In journals',tone:'ok'};
 }
 return x.none?{state:'Nothing',tone:'ok'}:{state:'Missing',tone:'none'};
}
export function journalCell(x={}){
 const n=k=>Number(x[k])||0;
 if(n('Submitted'))return {state:`${n('Submitted')} to approve`,tone:'wait'};
 if(n('Draft')||n('Returned'))return {state:`${n('Draft')+n('Returned')} draft`,tone:'wait'};
 return n('Posted')?{state:`${n('Posted')} posted`,tone:'ok'}:{state:'None',tone:'none'};
}
