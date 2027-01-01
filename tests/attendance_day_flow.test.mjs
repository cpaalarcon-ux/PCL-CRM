// A whole day at work with made-up staff: breaks, a meeting, the task timer, two devices, leave, sign-out without finishing, and the night job.
import test from 'node:test';import assert from 'node:assert/strict';import {people} from './people_harness.mjs';
const {presenceAction}=await import('../supabase/functions/staff-workspace-v12/presence-actions.ts');
const {suiteAction}=await import('../supabase/functions/staff-workspace-v12/suite-actions.ts');
test('a day at work, from the first sign-in to the night job',async t=>{
 const h=await people(['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','ASSISTANT2','INTERN'],{bosses:{ASSISTANT:'SUPERVISOR'}}),{tx,actors}=h;t.after(()=>h.db.close());
 const act=(role,action,p={})=>h.as(role,a=>presenceAction(tx,a,{action,...p},{session_id:a.session,activity_age_ms:0})),suite=(role,action,p={})=>h.as(role,a=>suiteAction(tx,a,{action,...p}));
 const {tasks}=await h.work(['ASSISTANT','ASSISTANT2']),day=(role,who)=>act(role,'presence_day',who?{attendance_id:who}:{}).then(r=>r.day),row=async r=>(await tx`select * from erp_private.attendance where staff_id=${actors[r].staff_id}`)[0];
 // The hours are moved back from now, so shortly after midnight the timer starts on the day before. Nexus then suggests no figure and keeps the timer for the person to confirm.
 const timerFromYesterday=async()=>{const day=v=>new Date(new Date(v).getTime()+3*3600000).toISOString().slice(0,10);return day((await tx`select started_at from erp_private.task_timers where staff_id=${actors.ASSISTANT.staff_id}`)[0].started_at)<day(Date.now());};
 const start={location:'Nairobi office',reason:'Fictional reason'};await h.noticeInForce();await act('ASSISTANT','presence_heartbeat');

 await t.test('two devices and a repeated press leave one record and one segment',async()=>{
  const first=(await act('ASSISTANT','presence_start',start)).result;await h.session(actors.ASSISTANT);await act('ASSISTANT','presence_heartbeat');const second=(await act('ASSISTANT','presence_start',start)).result;
  assert.deepEqual([first,second],['Started','Already started']);assert.equal((await day('ASSISTANT')).segments.length,1);await assert.rejects(suite('ASSISTANT','clock',{operation:'in',...start}),/already exists/);
 });
 await t.test('a break pauses the task timer and comes off the day; a meeting does not',async()=>{
  await act('ASSISTANT','timer_start',{task_id:tasks.ASSISTANT});await h.later('ASSISTANT',60);await act('ASSISTANT','presence_state',{state:'Break'});assert.equal((await act('ASSISTANT','presence_heartbeat')).status,'On break');
  await h.later('ASSISTANT',20);await act('ASSISTANT','presence_state',{state:'Auto'});await h.later('ASSISTANT',40);await act('ASSISTANT','presence_state',{state:'Meeting'});assert.equal((await act('ASSISTANT','presence_heartbeat')).status,'In meeting');await h.later('ASSISTANT',30);await act('ASSISTANT','presence_state',{state:'Auto'});
  const d=await day('ASSISTANT');assert.deepEqual([d.elapsed,d.breaks,d.attended],[150,20,130]);const old=await timerFromYesterday(),stop=await act('ASSISTANT','timer_stop');if(old)assert.deepEqual(stop,{ok:true,needs_review:true});else assert.equal(Math.round(stop.suggested.seconds/60),130);
  assert.equal(d.logged,0,'the timer records no hours by itself');
 });
 await t.test('stepping out while the timer runs pauses it; finishing leaves it for the person to confirm',async()=>{
  await act('ASSISTANT','timer_start',{task_id:tasks.ASSISTANT});await act('ASSISTANT','presence_step_out');await h.later('ASSISTANT',45);assert.ok((await act('ASSISTANT','presence_heartbeat')).timer.paused_at);
  await act('ASSISTANT','presence_start',{resume_task:true});assert.equal((await act('ASSISTANT','presence_heartbeat')).timer.paused_at,null);
  await h.later('ASSISTANT',10);const d=(await act('ASSISTANT','presence_finish')).day;assert.deepEqual([d.away,d.attended],[45,140]);if(await timerFromYesterday())assert.equal((await act('ASSISTANT','timer_stop')).needs_review,true);assert.equal((await act('ASSISTANT','presence_heartbeat')).timer.status,'Needs review');
  await act('ASSISTANT','presence_finish');assert.equal((await row('ASSISTANT')).break_minutes,65,'finishing twice changes nothing');
 });
 await t.test('a short silence is not a gap; approved leave is neither asked nor overwritten',async()=>{
  await act('ASSISTANT2','presence_heartbeat');await act('ASSISTANT2','presence_start',start);await h.later('ASSISTANT2',20);await h.session(actors.ASSISTANT2);assert.equal((await act('ASSISTANT2','presence_heartbeat')).prompt.ask,null);
  await h.quietly(()=>tx`insert into erp_private.attendance(staff_id,work_date,location,status) values(${actors.INTERN.staff_id},(now() at time zone 'Africa/Nairobi')::date,'Leave','On leave')`);
  assert.equal((await act('INTERN','presence_heartbeat')).prompt.ask,null);await assert.rejects(act('INTERN','presence_start',start),/approved leave/);
 });
 await t.test('signing out without finishing leaves an estimated day for the Manager, and nobody confirms their own',async()=>{
  await h.quietly(()=>tx`update erp_private.attendance set work_date=work_date-1,clock_in=clock_in-interval '1 day' where staff_id=${actors.ASSISTANT2.staff_id}`);await tx`select erp_private.close_missed_attendance()`;await tx`select erp_private.close_missed_attendance()`;
  const r=await row('ASSISTANT2');assert.deepEqual([r.status,r.review_required,r.auto_clocked_out],['Missed punch',true,true]);assert.equal((await tx`select count(*)::int n from erp_private.notifications where event_key=${'auto-clock-out:'+r.attendance_id}`)[0].n,1);
  const fix={attendance_id:r.attendance_id,revision:r.revision,clock_out:new Date(r.clock_in.getTime()+3600000).toISOString(),reason:'Client confirmed the time'};
  await assert.rejects(suite('ASSISTANT2','attendance_correct',fix),/Manager|Partner|leader/i);await suite('MANAGER','attendance_correct',fix);assert.equal((await row('ASSISTANT2')).review_required,false);
 });
});
