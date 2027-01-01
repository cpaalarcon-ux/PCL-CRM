// Corrections of a day's attendance: staff ask, another Manager or Partner decides. The database keeps the first entry beside the corrected one.
import {fail,uuid,text,choice,date} from './validation.mjs';
const clock=/^([01]\d|2[0-3]):[0-5]\d$/;
// Times are typed as Nairobi time of that day. An end before the start means the work ran past midnight.
export function dayTimes(day:any,from:any,to:any){
 const d=date(day);if(!d)fail(400,'Choose the day.');if(!clock.test(String(from))||!clock.test(String(to)))fail(400,'Enter the times as 08:00.');
 const start=new Date(`${d}T${from}:00+03:00`);let end=new Date(`${d}T${to}:00+03:00`);if(end<=start)end=new Date(end.getTime()+86400000);
 return {day:d as string,start:start.toISOString(),end:end.toISOString()};
}
const minutes=(v:any)=>{const n=Number(v||0);if(!Number.isInteger(n)||n<0||n>1440)fail(400,'Enter the minutes away as a whole number.');return n;};
export async function attendanceCorrectionAction(tx:any,a:any,p:any){
 if(!String(p.action||'').startsWith('attendance_correction_'))return undefined;
 if(p.action==='attendance_correction_list')return {rows:(await tx`select erp_private.correction_list(${p.team===true}) r`)[0].r};
 if(p.action==='attendance_correction_request'){
  const t=dayTimes(p.work_date,p.starts,p.ends);
  return {correction_id:(await tx`select erp_private.correction_ask(${uuid(p.request_id)}::uuid,${t.day}::date,${t.start}::timestamptz,${t.end}::timestamptz,${minutes(p.break_minutes)}::integer,${text(p.location,40)},${text(p.reason,1000)},${text(p.evidence||'',500,false)}) id`)[0].id};
 }
 if(p.action==='attendance_correction_decide')return {status:(await tx`select erp_private.correction_decide(${uuid(p.correction_id)}::uuid,${choice(p.decision,['Approve','Decline'])==='Approve'},${text(p.note,500)}) s`)[0].s};
 if(p.action==='attendance_correction_withdraw'){await tx`select erp_private.correction_withdraw(${uuid(p.correction_id)}::uuid)`;return {ok:true};}
 fail(404,'Unknown attendance action.');
}
