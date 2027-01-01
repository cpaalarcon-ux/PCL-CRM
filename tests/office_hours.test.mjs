// Working hours by office and person: which rule applies to a day, what is late, who may set it, and what follows from it.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {people,id} from './people_harness.mjs';
import {daysText,hoursText,officeHoursView,createOfficeHoursUI} from '../staff-office-hours.mjs';
const {officeHoursAction}=await import('../supabase/functions/staff-workspace-v12/office-hours-actions.ts');
const {presenceAction}=await import('../supabase/functions/staff-workspace-v12/presence-actions.ts');
const {suiteAction}=await import('../supabase/functions/staff-workspace-v12/suite-actions.ts');
const {workspaceAction}=await import('../supabase/functions/staff-workspace-v12/workspace-actions.ts');
test('hours by office',async t=>{
 const h=await people(['PARTNER','MANAGER','ASSISTANT','ASSISTANT2']),{tx,actors,db}=h;t.after(()=>db.close());
 const act=(role,action,p={})=>h.as(role,a=>officeHoursAction(tx,a,{action,...p})),day=async(role,d)=>(await tx`select working,to_char(late_after,'HH24:MI') late,why,office from erp_private.work_day(${actors[role].staff_id},${d}::date)`)[0];
 await h.quietly(()=>tx`update erp_private.staff_members set branch_location='Bungoma' where staff_id=${actors.ASSISTANT.staff_id}`);
 await db.exec(`set session_replication_role=replica;delete from erp_private.public_holidays;insert into erp_private.public_holidays(holiday_date,name,is_working_day,confirmed) values('2027-06-01','Madaraka Day',false,true),('2027-06-02','Fictional day we work',true,true);set session_replication_role=origin`);
 const rule={office:'Bungoma',kind:'Fixed hours',days:['1','2','3','4','5','6'],starts:'07:30',ends:'16:30',grace_minutes:'10',effective_from:'2027-06-07',reason:'Fictional decision of the Partners'};

 await t.test('before any rule, the old one applies: weekdays, late after 08:15',async()=>{
  for(const r of ['ASSISTANT','ASSISTANT2'])assert.equal((await day(r,'2027-05-31')).late,'08:15');
  const sat=await day('ASSISTANT','2027-06-05');assert.equal(sat.working,false);assert.equal(sat.late,null);
  assert.deepEqual(await day('ASSISTANT','2027-06-01'),{working:false,late:null,why:'Madaraka Day',office:'Bungoma'});assert.equal((await day('ASSISTANT','2027-06-02')).late,'08:15');
 });
 await t.test('only a Partner sets hours, from tomorrow or later, and a repeated press adds one rule',async()=>{
  for(const r of ['MANAGER','ASSISTANT']){await assert.rejects(act(r,'firm_hours_list'),/Only a Partner/);await assert.rejects(h.as(r,()=>tx`select erp_private.work_hours_read()`),/A Partner sets/);await assert.rejects(h.as(r,()=>tx`select * from erp_private.work_schedules`),/permission denied/);}
  await assert.rejects(act('PARTNER','firm_hours_save',{...rule,request_id:id(),effective_from:'2026-12-01'}),/tomorrow or later/);
  await assert.rejects(act('PARTNER','firm_hours_save',{...rule,request_id:id(),days:[]}),/at least one/);await assert.rejects(act('PARTNER','firm_hours_save',{...rule,request_id:id(),ends:'07:00'}),/end after it starts/);
  const req=id(),a=await act('PARTNER','firm_hours_save',{...rule,request_id:req}),b=await act('PARTNER','firm_hours_save',{...rule,request_id:req});assert.equal(a.schedule_id,b.schedule_id);
  await assert.rejects(act('PARTNER','firm_hours_save',{...rule,request_id:id()}),/already start on that day/);
 });
 await t.test('the office rule starts on its date and only for that office; a person’s own rule comes first',async()=>{
  assert.equal((await day('ASSISTANT','2027-06-04')).late,'08:15');assert.equal((await day('ASSISTANT','2027-06-07')).late,'07:40');assert.equal((await day('ASSISTANT','2027-06-12')).working,true);assert.equal((await day('ASSISTANT2','2027-06-07')).late,'08:15');
  const one={...rule,office:'One person',staff_id:actors.ASSISTANT.staff_id};
  await act('PARTNER','firm_hours_save',{...one,request_id:id(),kind:'Own hours',effective_from:'2027-06-14'});await act('PARTNER','firm_hours_save',{...one,request_id:id(),kind:'Follow the office',effective_from:'2027-06-21'});
  const own=await day('ASSISTANT','2027-06-14');assert.deepEqual([own.working,own.late],[true,null]);assert.equal((await day('ASSISTANT','2027-06-21')).late,'07:40');
 });
 await t.test('one office can close or open for a day',async()=>{
  await act('PARTNER','firm_hours_day',{office:'Bungoma',work_date:'2027-06-08',works:'Closed',reason:'Fictional county event'});await act('PARTNER','firm_hours_day',{office:'Bungoma',work_date:'2027-06-13',works:'Open',reason:'Fictional filing weekend'});
  assert.equal((await day('ASSISTANT','2027-06-08')).why,'Fictional county event');assert.equal((await day('ASSISTANT2','2027-06-08')).working,true);assert.equal((await day('ASSISTANT','2027-06-13')).working,true);
  const r=await act('PARTNER','firm_hours_list'),open=r.office_days.find(d=>d.works);await act('PARTNER','firm_hours_withdraw',{id:open.day_id});assert.equal((await day('ASSISTANT','2027-06-13')).working,false);
  await assert.rejects(act('PARTNER','firm_hours_withdraw',{id:r.schedules.find(s=>s.state==='In use').schedule_id}),/started already/);
 });
 await t.test('leave counts the days the person works, without public holidays',async()=>{
  const ask=(r,from,to)=>h.as(r,a=>suiteAction(tx,a,{action:'leave_request',leave_type:'Annual',starts_on:from,ends_on:to,reason:'Fictional leave'}));
  const a=await ask('ASSISTANT','2027-06-07','2027-06-13'),b=await ask('ASSISTANT2','2027-05-31','2027-06-06'),n=async x=>Number((await tx`select working_days from erp_private.leave_requests where leave_id=${x.leave_id}`)[0].working_days);
  assert.equal(await n(a),5,'six days a week less the closed Tuesday');assert.equal(await n(b),4,'Madaraka Day is not a leave day');await assert.rejects(ask('ASSISTANT2','2027-06-12','2027-06-13'),/no working days/);
  const s=await h.as('ASSISTANT',x=>workspaceAction(tx,x,{action:'timesheet_summary',date:'2027-06-07'}));assert.equal(s.week.working_days,5);
 });
 await t.test('the start question gives the real limit, and a day off is never late',async()=>{
  await h.noticeInForce();const today=(await tx`select (now() at time zone 'Africa/Nairobi')::date::text d,to_char(now() at time zone 'Africa/Nairobi','HH24:MI') t`)[0],beat=()=>h.as('ASSISTANT2',a=>presenceAction(tx,a,{action:'presence_heartbeat'},{session_id:a.session,activity_age_ms:0})).then(r=>r.prompt);
  const set=(starts,works)=>h.quietly(async()=>{await tx`update erp_private.work_schedules set days='{1,2,3,4,5,6,7}',starts=${starts}::time,ends='23:59',grace_minutes=0 where office='All offices'`;await tx`delete from erp_private.public_holidays where holiday_date=${today.d}`;if(!works)await tx`insert into erp_private.public_holidays(holiday_date,name,is_working_day,confirmed) values(${today.d},'Fictional holiday',false,true)`;});
  await set('00:00',true);let p=await beat();assert.equal(p.late_after,'00:00');assert.equal(p.late,today.t>'00:00');
  await set('00:00',false);p=await beat();assert.deepEqual([p.late,p.late_after,p.why],[false,null,'Fictional holiday']);
  const start=await h.as('ASSISTANT2',a=>presenceAction(tx,a,{action:'presence_start',location:'Remote'},{session_id:a.session,activity_age_ms:0}));assert.equal(start.result,'Started');assert.equal((await tx`select status from erp_private.attendance where staff_id=${actors.ASSISTANT2.staff_id} and work_date=${today.d}`)[0].status,'Present');
 });
 await t.test('the page lists what is in use, what starts later and the history',async()=>{
  const r=await act('PARTNER','firm_hours_list'),esc=v=>String(v??'').replace(/</g,'&lt;'),html=officeHoursView(JSON.parse(JSON.stringify(r)),{esc,shortDate:v=>String(v).slice(0,10),button:(a,l,i='')=>`<button data-a="${a}" data-id="${i}">${l}</button>`,table:(h,rows)=>rows.map(x=>x.join('|')).join('\n')});
  assert.match(html,/All offices/);assert.match(html,/Mon to Sat, 07:30 to 16:30\. Late after 07:40/);assert.match(html,/Starts later/);assert.match(html,/No branch on the staff record/);assert.doesNotMatch(html,/undefined|null/);
 });
});
test('wording and wiring',()=>{
 assert.equal(daysText([1,2,3,4,5]),'Mon to Fri');assert.equal(daysText([1,3]),'Mon, Wed');assert.equal(hoursText({kind:'Own hours',days:[1,2,3]}),'Mon to Wed, own hours. Never late');
 const rd=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8'),fx='supabase/functions/staff-workspace-v12/';assert.match(rd(fx+'index.ts'),/await officeHoursAction\(tx,a,p\)/);
 for(const f of ['presence-actions.ts','suite-actions.ts','attendance-rules.mjs'])assert.doesNotMatch(rd(fx+f),/08:15/);
 const s=rd('staff-suite.mjs');for(const x of ['hours-new','hours-day','hours-withdraw'])assert.ok(s.includes(`'${x}':'firm_hours_`),x);
});
