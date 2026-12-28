// No-transaction periods. Turns what the staff chose (clients, records, weeks or months or a financial year) into one line per client, record and period.
// Whether a period may be recorded is decided in the database from the records (20270305110000_no_activity_periods.sql).
export const SOURCES=[['sales','Sales'],['purchases','Purchases and expenses'],['bank','Bank statement'],['payroll','Payroll']];
export const MAX_LINES=1500;
const last=ym=>new Date(Date.UTC(Number(ym.slice(0,4)),Number(ym.slice(5,7)),0)).toISOString().slice(0,10),isMonth=v=>/^\d{4}-(0[1-9]|1[0-2])$/.test(String(v||''));
const step=(ym,n)=>new Date(Date.UTC(Number(ym.slice(0,4)),Number(ym.slice(5,7))-1+n,1)).toISOString().slice(0,7);
export function monthsFrom(from,to){const out=[];for(let m=from;m<=to&&out.length<24;m=step(m,1))out.push(m);return out;}
// The months of the client's financial year that ends in this calendar year.
export const yearMonths=(year,endMonth=12)=>{const end=`${year}-${String(endMonth).padStart(2,'0')}`;return monthsFrom(step(end,-11),end);};
// choice: {period:'weeks'|'months'|'year', month, weeks:[1..4], from, to, year}; clients: [{project_id,year_end_month}]. Returns {lines} or {problem}.
export function periodLines(pick,sources,clients,today){
 const known=SOURCES.map(([k])=>k),src=[...new Set(sources||[])];
 if(!src.length||src.some(s=>!known.includes(s)))return {problem:'Tick what had no transactions.'};
 if(!clients.length)return {problem:'Tick at least one client.'};
 let spans;
 if(pick?.period==='weeks'){
  if(!isMonth(pick.month))return {problem:'Choose the month of the weeks.'};
  const weeks=[...new Set((pick.weeks||[]).map(Number))].filter(n=>[1,2,3,4].includes(n)).sort();if(!weeks.length)return {problem:'Tick at least one week.'};
  if(src.includes('payroll'))return {problem:'Payroll is monthly. Choose months or a year for it.'};
  spans=()=>weeks.map(n=>({grain:'Week',from:`${pick.month}-${String(n*7-6).padStart(2,'0')}`,to:`${pick.month}-${String(n*7).padStart(2,'0')}`}));
 }else if(pick?.period==='months'){
  if(!isMonth(pick.from)||!isMonth(pick.to)||pick.to<pick.from)return {problem:'Choose the first and the last month.'};
  const months=monthsFrom(pick.from,pick.to);if(months.length>12)return {problem:'Choose at most 12 months at a time.'};
  spans=()=>months.map(m=>({grain:'Month',from:m+'-01',to:last(m)}));
 }else if(pick?.period==='year'){
  if(!/^20\d\d$/.test(String(pick.year||'')))return {problem:'Choose the year.'};
  // Months of the year that have not ended are simply not part of the list yet.
  spans=c=>yearMonths(Number(pick.year),Number(c.year_end_month)||12).map(m=>({grain:'Month',from:m+'-01',to:last(m)})).filter(s=>s.to<today);
 }else return {problem:'Choose weeks, months or a year.'};
 const lines=clients.flatMap(c=>spans(c).flatMap(s=>src.map(source=>({project_id:c.project_id,source,...s}))));
 if(!lines.length)return {problem:'None of the chosen periods has ended yet.'};
 return lines.length>MAX_LINES?{problem:`That is ${lines.length} client periods. Choose fewer clients or periods: at most ${MAX_LINES} at a time.`}:{lines};
}
