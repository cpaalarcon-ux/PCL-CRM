// Shared test system: working hours, attendance corrections, weekly timesheets, overtime and the time report, by role. Reads only: nothing is sent, decided or set.
const LEADERS=['PARTNER','MANAGER'],nobody='00000000-0000-4000-8000-000000000000';
const plus=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
export const mondayOf=d=>plus(d,-((new Date(d+'T00:00:00Z').getUTCDay()+6)%7));
// What each role must be refused: another person's week, and the pages of Supervisors, Managers and Partners.
export function timeRefusals(role,today=new Date(Date.now()+3*3600e3).toISOString().slice(0,10)){
 // A Partner may open anyone's week, so for a Partner there is no such refusal.
 const refused=role==='PARTNER'?[]:[{action:'timesheet_week_read',staff_id:nobody,week_start:mondayOf(today)}];
 if(!LEADERS.includes(role))refused.push({action:'timesheet_report_read',from:today.slice(0,8)+'01',to:today},{action:'timesheet_report_read',from:today.slice(0,8)+'01',to:today,excel:true,group:'staff'},{action:'attendance_correction_list',team:true});
 if(!LEADERS.includes(role)&&role!=='SUPERVISOR')refused.push({action:'timesheet_week_list'});
 if(role!=='PARTNER')refused.push({action:'firm_hours_list'});
 return refused;
}
export async function checkTimeViews(read,role,{today=new Date(Date.now()+3*3600e3).toISOString().slice(0,10)}={}){
 const wrong=[],times=[],leader=LEADERS.includes(role);
 const view=async(name,payload,good)=>{const at=Date.now();let r;try{r=await read(payload);}catch(e){wrong.push(name+': '+e.message);return null;}times.push([Date.now()-at,name]);if(!good(r))wrong.push(name+': the answer is not as expected');return r;};
 const rows=x=>Array.isArray(x);
 await view('own week',{action:'timesheet_week_read',week_start:mondayOf(today)},r=>r.week?.mine===true&&r.week.days?.length===7&&rows(r.week.entries)&&rows(r.week.internal)&&r.codes?.length>0);
 await view('own corrections',{action:'attendance_correction_list'},r=>rows(r.rows));
 await view('overtime',{action:'timesheet_overtime_list'},r=>rows(r.rows)&&(leader?rows(r.team):r.team===null));
 await view('rules of the week',{action:'timesheet_week_rules'},r=>rows(r.rules)&&r.can_set===(role==='PARTNER'));
 if(leader||role==='SUPERVISOR')await view('weeks of the team',{action:'timesheet_week_list'},r=>rows(r.rows)&&r.rows.every(x=>x.staff_id&&x.status));
 if(leader){
  const from=plus(today.slice(0,8)+'01',-40).slice(0,8)+'01';
  await view('corrections of the team',{action:'attendance_correction_list',team:true},r=>rows(r.rows));
  await view('time report',{action:'timesheet_report_read',from,to:today},r=>r.report?.from===from&&rows(r.report.rows)&&rows(r.report.payroll)&&Number.isInteger(r.report.waiting?.weeks));
  await view('time report file',{action:'timesheet_report_read',from,to:today,excel:true,group:'staff'},r=>/\.xlsx$/.test(r.file?.file_name||''));
 }
 if(role==='PARTNER')await view('working hours',{action:'firm_hours_list'},r=>rows(r.schedules)&&rows(r.office_days)&&!!r.today);
 times.sort((a,b)=>a[0]-b[0]);
 return {wrong,views:times.length,middle:times[times.length>>1]?.[0],slowest:times.slice(-2).reverse().map(([ms,name])=>name+' '+ms+' ms')};
}
