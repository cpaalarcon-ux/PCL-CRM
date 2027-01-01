// Working hours by office and person (Settings, Firm). Partners only; the database repeats the rule and keeps every earlier version.
import {fail,uuid,text,choice,date} from './validation.mjs';
export const OFFICES=['Nairobi','Bungoma','Kisii','Other'];
const time=(v:any)=>{if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)))fail(400,'Enter the time as 08:00.');return String(v);};
export async function officeHoursAction(tx:any,a:any,p:any){
 if(!String(p.action||'').startsWith('firm_hours_'))return undefined;
 if(a.category_code!=='PARTNER')fail(403,'Only a Partner can manage working hours.');
 if(p.action==='firm_hours_list')return (await tx`select erp_private.work_hours_read() r`)[0].r;
 if(p.action==='firm_hours_save'){
  const office=choice(p.office,['All offices',...OFFICES,'One person']),staff=office==='One person'?uuid(p.staff_id):null,kind=choice(p.kind,office==='All offices'?['Fixed hours','Own hours']:['Fixed hours','Own hours','Follow the office']);
  const days=[...new Set((Array.isArray(p.days)?p.days:[]).map(Number))] as number[];if(!days.length||days.some(d=>!Number.isInteger(d)||d<1||d>7))fail(400,'Choose at least one working day.');
  const grace=Number(p.grace_minutes);if(!Number.isInteger(grace)||grace<0||grace>120)fail(400,'Enter the minutes of grace, from 0 to 120.');
  const reason=text(p.reason,1000);if(reason.length<10)fail(400,'Say why, in at least 10 characters.');
  return {schedule_id:(await tx`select erp_private.work_schedule_add(${uuid(p.request_id)}::uuid,${office},${staff}::uuid,${kind},${'{'+days.join(',')+'}'}::smallint[],${time(p.starts)}::time,${time(p.ends)}::time,${grace}::integer,${date(p.effective_from)}::date,${reason}) id`)[0].id};
 }
 if(p.action==='firm_hours_day'){
  const reason=text(p.reason,1000);if(reason.length<10)fail(400,'Say why, in at least 10 characters.');
  return {day_id:(await tx`select erp_private.office_day_add(${choice(p.office,OFFICES)},${date(p.work_date)}::date,${choice(p.works,['Closed','Open'])==='Open'},${reason}) id`)[0].id};
 }
 if(p.action==='firm_hours_withdraw'){await tx`select erp_private.work_hours_withdraw(${uuid(p.id)}::uuid)`;return {ok:true};}
 fail(400,'Unknown working hours action.');
}
