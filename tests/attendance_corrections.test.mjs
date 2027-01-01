// One attendance control, and corrections of a day that keep the first entry.
import test from 'node:test';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';import {people,id} from './people_harness.mjs';
import {attendanceControl,attendanceHub,correctionsView} from '../staff-attendance-control.mjs';import {createAttendancePrompt} from '../staff-attendance-prompt.mjs';
const {attendanceCorrectionAction,dayTimes}=await import('../supabase/functions/staff-workspace-v12/attendance-corrections.ts');
const {presenceAction}=await import('../supabase/functions/staff-workspace-v12/presence-actions.ts');
const {suiteAction}=await import('../supabase/functions/staff-workspace-v12/suite-actions.ts');
test('the control says what the day is, and offers only what applies',()=>{
 const at='2027-01-04T05:05:00Z',s=(attendance,o={})=>attendanceControl({attendance,...o}),keys=c=>[c.main?.[1]||null,...c.menu.map(m=>m[0])].join(),open={clock_in:at},guided={prompt:{}};
 assert.equal(s(null).label,'Not started');assert.equal(s(null).main[1],'Start work');assert.equal(s(open).label,'Working since 08:05');
 assert.match(keys(s(open)),/^,break,meeting,finish,day/);assert.match(keys(s(open,guided)),/^,break,meeting,step,finish,day/);
 const b=s(open,{presence:{manual_status:'Break',break_started_at:'2027-01-04T09:30:00Z'}});assert.equal(b.label,'On break since 12:30');assert.equal(b.main[1],'Resume work');assert.equal(s(open,{presence:{manual_status:'Meeting'}}).label,'In meeting');
 const away=s({...open,away_since:'2027-01-04T09:30:00Z'},guided);assert.equal(away.label,'Stepped out at 12:30');assert.deepEqual(away.main,['in','Resume work']);
 assert.equal(s({...open,clock_out:at}).label,'Finished today');assert.doesNotMatch(keys(s({...open,clock_out:at})),/,in,/);assert.match(keys(s({...open,clock_out:at},guided)),/^,in,/);assert.equal(s({...open,clock_out:at,review_required:true}).label,'Attendance needs review');
 assert.equal(s({status:'On leave'}).main,null);const fix=s(null,{needs_correction:'2027-01-03'});assert.equal(fix.needs,true);assert.deepEqual(fix.menu[0],['fix','Correct 3 Jan']);
 assert.doesNotMatch(attendanceHub({attendance:open}),/Team presence/);assert.match(attendanceHub({attendance:open},{leader:true}),/Team presence/);
});
test('before the notice, Start work records the day the older way, and Finish work keeps the person signed in',async()=>{
 const dom=new JSDOM('<body></body>'),D=dom.window.HTMLDialogElement.prototype,calls=[];D.showModal=function(){this.open=true;};D.close=function(){this.open=false;};globalThis.document=dom.window.document;globalThis.FormData=dom.window.FormData;let out=0;
 const ui=createAttendancePrompt({request:async p=>{calls.push(p);return {};},signOut:()=>{out++;}}),submit=async()=>{const f=document.querySelector('#attendancePrompt form'),e=new dom.window.Event('submit',{cancelable:true,bubbles:true});f.dispatchEvent(e);await new Promise(r=>setTimeout(r,5));};
 ui.begin({prompt:null,start:{late:true,late_after:'07:40'}});assert.match(document.body.textContent,/after 07:40/);assert.doesNotMatch(document.body.textContent,/Staff notice/);await submit();assert.equal(calls.length,0);document.querySelector('[name=reason]').value='Fictional reason';await submit();
 assert.deepEqual(calls[0],{action:'clock',operation:'in',location:'Nairobi office',reason:'Fictional reason'});ui.finish(true);await submit();assert.equal(calls[1].action,'presence_clock_out');assert.equal(out,0);
 ui.begin({prompt:{ask:null,late:false,notice_read:true}});await submit();assert.equal(calls[2].action,'presence_start');
});
test('corrections',async t=>{
 const h=await people(['PARTNER','PARTNER2','MANAGER','MANAGER2','SUPERVISOR','ASSISTANT'],{bosses:{ASSISTANT:'SUPERVISOR'}}),{tx,actors}=h;t.after(()=>h.db.close());
 const act=(role,action,p={})=>h.as(role,a=>attendanceCorrectionAction(tx,a,{action,...p})),me=actors.ASSISTANT.staff_id;
 const d=n=>new Date(Date.now()+3*3600000-n*86400000).toISOString().slice(0,10),row=async day=>(await tx`select * from erp_private.attendance where staff_id=${me} and work_date=${day}`)[0];
 const ask=(day,o={})=>({request_id:id(),work_date:day,starts:'08:10',ends:'17:00',break_minutes:'60',location:'Client site',reason:'Fictional: at the client all day',evidence:'Fictional email',...o});
 // Nobody has logged in yet on these days: the second last one was closed by the night job.
 await h.quietly(()=>tx`insert into erp_private.attendance(staff_id,work_date,clock_in,clock_out,break_minutes,location,status,reason,review_required,auto_clocked_out) values(${me},${d(2)},${d(2)+'T08:05:00+03:00'},${d(2)+'T09:00:00+03:00'},0,'Nairobi office','Missed punch','Estimated',true,true)`);

 await t.test('the header points at the estimated day until a correction is asked',async()=>{
  const beat=()=>h.as('ASSISTANT',a=>presenceAction(tx,a,{action:'presence_heartbeat'},{session_id:a.session,activity_age_ms:0}));assert.equal((await beat()).needs_correction,d(2));
  const p=ask(d(2)),a=await act('ASSISTANT','attendance_correction_request',p),b=await act('ASSISTANT','attendance_correction_request',p);assert.equal(a.correction_id,b.correction_id);assert.equal((await beat()).needs_correction,null);
  await assert.rejects(act('ASSISTANT','attendance_correction_request',ask(d(2))),/waiting already/);assert.equal((await row(d(2))).clock_out.toISOString(),new Date(d(2)+'T09:00:00+03:00').toISOString(),'nothing changes before the decision');
  const told=await tx`select n.recipient_id from erp_private.notifications n where event_key like ${'attendance-correction:'+a.correction_id+'%'}`;assert.deepEqual(told.map(x=>x.recipient_id),[actors.MANAGER.staff_id],'the first Manager above, not the Supervisor');
 });
 await t.test('only a Manager or Partner responsible for the person decides, never the person',async()=>{
  const [c]=(await act('MANAGER','attendance_correction_list',{team:true})).rows,go=r=>act(r,'attendance_correction_decide',{correction_id:c.correction_id,decision:'Approve',note:'Fictional check with the client'});
  assert.equal(c.old.estimated,true);for(const r of ['ASSISTANT','SUPERVISOR','MANAGER2'])await assert.rejects(go(r),/Another Manager or Partner/,r);
  await assert.rejects(act('SUPERVISOR','attendance_correction_list',{team:true}),/Manager or Partner/);assert.equal((await act('MANAGER2','attendance_correction_list',{team:true})).rows.length,0);await assert.rejects(h.as('MANAGER',()=>tx`select * from erp_private.attendance_corrections`),/permission denied/);
  assert.equal((await go('MANAGER')).status,'Approved');assert.equal((await go('PARTNER')).status,'Approved','a second press changes nothing');
  const r=await row(d(2));assert.deepEqual([r.clock_in.toISOString(),r.clock_out.toISOString(),r.break_minutes,r.location,r.review_required],[new Date(d(2)+'T08:10:00+03:00').toISOString(),new Date(d(2)+'T17:00:00+03:00').toISOString(),60,'Client site',false]);
  const [kept]=(await act('ASSISTANT','attendance_correction_list')).rows;assert.equal(new Date(kept.old.clock_out).toISOString(),new Date(d(2)+'T09:00:00+03:00').toISOString());assert.match(kept.decided_by,/MANAGER/);
  const seg=await h.as('ASSISTANT',a=>presenceAction(tx,a,{action:'presence_day',attendance_id:r.attendance_id},{})).then(x=>x.day);assert.equal(seg.attended,470);assert.deepEqual(seg.segments.map(x=>x.kind),['Work']);
 });
 await t.test('a missing day is added, with the hours of that day deciding whether it was late',async()=>{
  const a=await act('ASSISTANT','attendance_correction_request',ask(d(3),{starts:'10:00'}));await act('PARTNER','attendance_correction_decide',{correction_id:a.correction_id,decision:'Approve',note:'Fictional check'});const r=await row(d(3)),w=(await tx`select late_after from erp_private.work_day(${me},${d(3)}::date)`)[0];
  assert.equal(r.status,w.late_after?'Late':'Present');assert.match(r.reason,/^Added by correction/);
  const b=await act('ASSISTANT','attendance_correction_request',ask(d(4)));await act('MANAGER','attendance_correction_decide',{correction_id:b.correction_id,decision:'Decline',note:'Fictional: no visit'});assert.equal(await row(d(4)),undefined);
  const c=await act('ASSISTANT','attendance_correction_request',ask(d(4)));await act('ASSISTANT','attendance_correction_withdraw',{correction_id:c.correction_id});await assert.rejects(act('ASSISTANT','attendance_correction_withdraw',{correction_id:c.correction_id}),/no longer waiting/);
 });
 await t.test('leave, open days, future times and old days are refused',async()=>{
  await h.quietly(async()=>{await tx`insert into erp_private.attendance(staff_id,work_date,location,status) values(${me},${d(5)},'Leave','On leave')`;await tx`insert into erp_private.attendance(staff_id,work_date,clock_in,location,status) values(${me},${d(0)},now()-interval '1 minute','Remote','Present')`;});
  await assert.rejects(act('ASSISTANT','attendance_correction_request',ask(d(5))),/approved leave/);await assert.rejects(act('ASSISTANT','attendance_correction_request',ask(d(0),{starts:'00:00',ends:'00:01',break_minutes:0})),/open|not in the future/);
  await assert.rejects(act('ASSISTANT','attendance_correction_request',ask(d(-1))),/last 62 days/);await assert.rejects(act('ASSISTANT','attendance_correction_request',ask(d(70))),/last 62 days/);await assert.rejects(act('ASSISTANT','attendance_correction_request',ask(d(6),{break_minutes:900})),/longer than the day/);
  assert.equal(dayTimes('2027-01-04','20:00','02:00').end,'2027-01-04T23:00:00.000Z','work past midnight ends the next day');
 });
 await t.test('a Manager’s own correction keeps the first entry too',async()=>{
  const r=await row(d(2));await h.as('MANAGER',a=>suiteAction(tx,a,{action:'attendance_correct',attendance_id:r.attendance_id,revision:r.revision,clock_out:d(2)+'T16:00:00+03:00',reason:'Fictional: left at four'}));
  const rows=(await act('ASSISTANT','attendance_correction_list')).rows,c=rows.find(x=>x.reason==='Fictional: left at four');assert.equal(new Date(c.old.clock_out).toISOString(),new Date(d(2)+'T17:00:00+03:00').toISOString());assert.equal((await row(d(2))).clock_out.toISOString(),new Date(d(2)+'T16:00:00+03:00').toISOString());
  const html=correctionsView(JSON.parse(JSON.stringify(rows)),{team:true,button:(a,l)=>`<button>${l}</button>`});assert.match(html,/\(estimated\)|No record/);assert.doesNotMatch(html,/undefined|null/);
 });
});
