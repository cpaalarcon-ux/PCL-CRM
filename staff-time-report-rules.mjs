// Attendance and time totals grouped for the report: by person, office or month. Pure, shared by the page and the Excel file.
export const GROUPS=[['staff','Person'],['office','Office'],['month','Month']];
const SUMS=['working_days','present','late','on_leave','missing','to_settle','long_days','corrected','attended','hours','approved','billable','internal','overtime'];
const monthName=v=>new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',month:'short',year:'numeric'}).format(new Date(String(v).slice(0,10)+'T00:00:00Z'));
export function groupTime(rows,by='staff',office=''){
 const out=new Map();
 for(const r of rows){if(office&&r.office!==office)continue;
  const key=by==='office'?r.office:by==='month'?String(r.m).slice(0,10):r.staff_id,g=out.get(key)||{key,name:by==='office'?r.office:by==='month'?monthName(r.m):r.staff,...Object.fromEntries(SUMS.map(k=>[k,0]))};
  for(const k of SUMS)g[k]+=Number(r[k]||0);out.set(key,g);}
 return [...out.values()].map(finish).sort((a,b)=>by==='month'?b.key.localeCompare(a.key):a.name.localeCompare(b.name));
}
// Attendance is kept in minutes, work in hours. The share of attended time that is approved billable work is empty when no attendance is recorded.
const finish=g=>{const at=g.attended/60;return {...g,at_work:Math.round(at*100)/100,unallocated:Math.round((at-g.hours-g.internal)*100)/100,share:at>0?Math.round(g.billable/at*1000)/10:null};};
export const totalTime=groups=>{const t=finish(groups.reduce((n,g)=>{for(const k of SUMS)n[k]+=g[k];return n;},Object.fromEntries(SUMS.map(k=>[k,0]))));return t;};
