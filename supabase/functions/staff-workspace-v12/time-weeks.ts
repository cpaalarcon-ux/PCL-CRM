// Weekly timesheets: the week of one person, compared with attendance, sent, checked, approved and locked. See 20270512100000_weekly_timesheets.sql.
import {GROUPS,groupTime} from './time-report-rules.mjs';
import {fail,uuid,text,choice,date,revision} from './validation.mjs';
export const INTERNAL_CODES=['Internal meeting','Training and CPD','Administration','Review and quality','Business development','Travel','Other internal work'];
const monday=(v:any)=>{const d=date(v);if(!d||new Date(d+'T00:00:00Z').getUTCDay()!==1)fail(400,'Choose the Monday of the week.');return d as string;};
const plus=(d:string,n:number)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const whole=(v:any,min:number,max:number,message:string)=>{const n=Number(v);if(v===''||v==null||!Number.isInteger(n)||n<min||n>max)fail(400,message);return n;};
// Overtime is counted in quarters of an hour.
const quarter=(v:any)=>{const n=Number(v);if(v===''||v==null||!(n>0)||n>12||n*4!==Math.round(n*4))fail(400,'Enter the hours in quarters, from 0.25 to 12.');return n;};
export async function timeWeekAction(tx:any,a:any,p:any){
 if(!/^timesheet_(week|overtime|report)_/.test(String(p.action||'')))return undefined;
 if(p.action==='timesheet_report_read'){
  if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'A Manager or Partner opens this report.');
  const from=date(p.from),to=date(p.to);if(!from||!to)fail(400,'Choose the period.');const report=(await tx`select erp_private.time_report(${from}::date,${to}::date) r`)[0].r;if(p.excel!==true)return {report};
  const by=choice(p.group,GROUPS.map(g=>g[0])),office=text(p.office||'',60,false),{workListFile}=await import('./work-list-export.ts');
  return {file:await workListFile(tx,a,'timereport',groupTime(report.rows,by,office),[`From ${report.from} to ${report.to}`,`By ${GROUPS.find(g=>g[0]===by)![1].toLowerCase()}`,office&&'Office: '+office,report.notice?`Days with no attendance are counted from ${report.notice}`:'Days with no attendance are not counted before the staff notice'])};
 }
 if(p.action==='timesheet_overtime_list')return {rows:(await tx`select erp_private.overtime_list(false) r`)[0].r,team:['PARTNER','MANAGER'].includes(a.category_code)?(await tx`select erp_private.overtime_list(true) r`)[0].r:null};
 if(p.action==='timesheet_overtime_request')return {overtime_id:(await tx`select erp_private.overtime_ask(${uuid(p.request_id)}::uuid,${uuid(p.firm_id)}::uuid,${date(p.work_date)}::date,${quarter(p.hours)}::numeric,${text(p.reason,1000)}) id`)[0].id};
 if(p.action==='timesheet_overtime_withdraw'){await tx`select erp_private.overtime_withdraw(${uuid(p.overtime_id)}::uuid)`;return {ok:true};}
 if(p.action==='timesheet_overtime_decide'){const step=choice(p.decision,['Approved','Declined','Cancelled']),yes=step==='Approved';
  return {status:(await tx`select erp_private.overtime_decide(${uuid(p.overtime_id)}::uuid,${step},${yes?quarter(p.hours):null}::numeric,${yes?choice(p.outcome,['Pay','Time off']):null},${text(p.note,1000)}) s`)[0].s};}
 if(p.action==='timesheet_week_read')return {week:(await tx`select erp_private.time_week_read(${p.staff_id?uuid(p.staff_id):a.staff_id}::uuid,${monday(p.week_start)}::date) w`)[0].w,codes:INTERNAL_CODES};
 if(p.action==='timesheet_week_list'){
  if(!['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code))fail(403,'A Supervisor, Manager or Partner sees the weeks of other people.');
  const to=date(p.to)||new Date(Date.now()+3*3600000).toISOString().slice(0,10),from=date(p.from)||plus(to,-55);if(from>to||Date.parse(to)-Date.parse(from)>190*86400000)fail(400,'Choose a range up to 180 days.');
  return {from,to,rows:(await tx`select erp_private.time_week_list(${from}::date,${to}::date) r`)[0].r};
 }
 if(p.action==='timesheet_week_entry'){
  const hours=Number(p.hours);if(!p.remove&&(!Number.isFinite(hours)||hours<=0||hours>24||Math.abs(hours*100-Math.round(hours*100))>1e-6))fail(400,'Enter the hours, from 0.01 to 24.');
  const entry=p.entry_id?uuid(p.entry_id):null;
  if(p.remove){if(!entry)fail(400,'Choose the entry.');await tx`select erp_private.internal_time_save(${entry}::uuid,null,null,null,null,null,null,${revision(p.revision)}::bigint,true)`;return {ok:true};}
  return {entry_id:(await tx`select erp_private.internal_time_save(${entry}::uuid,${entry?null:uuid(p.request_id)}::uuid,${uuid(p.firm_id)}::uuid,${date(p.work_date)}::date,${choice(p.code,INTERNAL_CODES)},${hours}::numeric,${text(p.description,1000)},${entry?revision(p.revision):null}::bigint,false) id`)[0].id};
 }
 if(p.action==='timesheet_week_submit'){
  const week=monday(p.week_start),reasons=Object.fromEntries(Object.entries(p.reasons&&typeof p.reasons==='object'?p.reasons:{}).filter(([k,v])=>/^\d{4}-\d{2}-\d{2}$/.test(k)&&typeof v==='string').slice(0,7));
  // The drafts of the week are sent with it, each under its own rules.
  await tx`update erp_private.timesheets set status='Submitted',reviewed_by=null,reviewed_at=null where staff_id=${a.staff_id} and work_date between ${week}::date and ${plus(week,6)}::date and status='Draft' and deleted_at is null`;
  return {week_id:(await tx`select erp_private.time_week_send(${week}::date,${tx.json(reasons)}::jsonb) id`)[0].id};
 }
 if(p.action==='timesheet_week_take_back'){await tx`select erp_private.time_week_take_back(${monday(p.week_start)}::date)`;return {ok:true};}
 if(p.action==='timesheet_week_decide'){
  const step=choice(p.decision,['Checked','Returned','Approved','Reopened']),id=uuid(p.week_id),version=whole(p.version,1,100000,'Open the week again.'),note=text(p.note||'',1000,false);
  if(step==='Approved'){
   // Entry by entry under the rule that already exists: only submitted time, of someone else, on projects this person may open.
   const w=(await tx`select staff_id,week_start from erp_private.time_week_owner(${id}::uuid)`)[0];if(!w)fail(403,'This week is not available to you.');
   await tx`update erp_private.timesheets set status='Approved',reviewed_by=${a.staff_id},reviewed_at=now(),review_note=${('Approved with the week. '+note).trim()} where staff_id=${w.staff_id} and staff_id<>${a.staff_id} and work_date between ${w.week_start}::date and ${w.week_start}::date+6 and status='Submitted' and deleted_at is null`;
  }
  return {status:(await tx`select erp_private.time_week_decide(${id}::uuid,${version}::integer,${step},${note}) s`)[0].s};
 }
 if(p.action==='timesheet_week_rules')return {rules:(await tx`select erp_private.time_week_rule_list() r`)[0].r,can_set:a.category_code==='PARTNER'};
 if(p.action==='timesheet_week_rule_save'){
  const reason=text(p.reason,1000);if(reason.length<10)fail(400,'Say why, in at least 10 characters.');
  return {rule_id:(await tx`select erp_private.time_week_rule_save(${uuid(p.request_id)}::uuid,${monday(p.starts_on)}::date,${choice(p.active,['Yes','No'])==='Yes'},${choice(p.supervisor_check,['Yes','No'])==='Yes'},${whole(p.tolerance_minutes,0,480,'Enter the minutes from 0 to 480.')}::integer,${reason}) id`)[0].id};
 }
 if(p.action==='timesheet_week_rule_withdraw'){await tx`select erp_private.time_week_rule_withdraw(${uuid(p.rule_id)}::uuid)`;return {ok:true};}
 fail(404,'Unknown weekly timesheet action.');
}
