// Weekly timesheets with made-up staff: compared with attendance, sent, checked, returned, approved, locked, reopened; and who may do what.
import test from 'node:test';import assert from 'node:assert/strict';import {people,id} from './people_harness.mjs';
import {weekView,teamView,rulesView,mondayOf,hm} from '../staff-time-weeks.mjs';
const {timeWeekAction}=await import('../supabase/functions/staff-workspace-v12/time-weeks.ts'),{workspaceAction}=await import('../supabase/functions/staff-workspace-v12/workspace-actions.ts'),{attendanceCorrectionAction}=await import('../supabase/functions/staff-workspace-v12/attendance-corrections.ts');
const plus=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10),today=new Date(Date.now()+3*3600000).toISOString().slice(0,10),W=plus(mondayOf(today),-7),D=n=>plus(W,n);
const plain=v=>JSON.parse(JSON.stringify(v)),button=(a,l,i='')=>`<button data-a="${a}" data-id="${i}">${l}</button>`,esc=v=>String(v??'').replace(/</g,'&lt;');
test('weekly timesheets',async t=>{
 const h=await people(['PARTNER','PARTNER2','MANAGER','MANAGER2','SUPERVISOR','ASSISTANT','INTERN'],{bosses:{ASSISTANT:'SUPERVISOR'}}),{tx,actors,F,db}=h;t.after(()=>db.close());
 const act=(role,action,p={})=>h.as(role,a=>timeWeekAction(tx,a,{action:'timesheet_week_'+action,...p})),read=(role,who)=>act(role,'read',{week_start:W,...(who?{staff_id:actors[who].staff_id}:{})}).then(r=>r.week),{tasks,project}=await h.work(['ASSISTANT']),me=actors.ASSISTANT.staff_id;
 const time=(day,hours,o={})=>h.as('ASSISTANT',a=>workspaceAction(tx,a,{action:'timesheet_save',task_id:tasks.ASSISTANT,work_date:day,hours,description:'Fictional work',billable:true,status:'Draft',...o}));
 await h.quietly(async()=>{await tx`delete from erp_private.public_holidays`;await tx`update erp_private.staff_members set created_at=now()-interval '90 days'`;
  for(const n of [0,1,2,3])await tx`insert into erp_private.attendance(staff_id,work_date,clock_in,clock_out,break_minutes,location,status) values(${me},${D(n)},${D(n)+'T08:00:00+03:00'},${D(n)+'T17:00:00+03:00'},60,'Nairobi office','Present')`;});
 const rule=(o={})=>h.quietly(()=>tx`insert into erp_private.time_week_rules(request_id,starts_on,supervisor_check,reason,set_by) values(${id()},${plus(W,-56)},${o.check===true},'Fictional decision',${actors.PARTNER.staff_id})`);

 await t.test('before a Partner sets the first week, nothing changes and the week can only be looked at',async()=>{
  const e=await time(D(0),7);assert.ok(e.timesheet_id);const w=await read('ASSISTANT');assert.equal(w.required,false);assert.equal(w.days[0].flag,null);assert.equal(w.days[1].flag,'Attendance not on any work');assert.equal(w.days[4].flag,'Nothing recorded');assert.equal(w.days[5].flag,null);
  await assert.rejects(act('ASSISTANT','submit',{week_start:W,reasons:{}}),/do not apply/);assert.deepEqual((await act('MANAGER','list')).rows,[]);
  await assert.rejects(act('MANAGER','rule_save',{request_id:id(),starts_on:plus(W,21),active:'Yes',supervisor_check:'No',tolerance_minutes:60,reason:'Fictional decision'}),/A Partner sets/);await assert.rejects(act('PARTNER','rule_save',{request_id:id(),starts_on:W,active:'Yes',supervisor_check:'No',tolerance_minutes:60,reason:'Fictional decision'}),/Monday after today/);
  const r=await act('PARTNER','rule_save',{request_id:id(),starts_on:plus(W,21),active:'Yes',supervisor_check:'Yes',tolerance_minutes:30,reason:'Fictional decision'});await act('PARTNER','rule_withdraw',{rule_id:r.rule_id});
 });
 await rule({check:true});
 await t.test('internal work counts, in the person’s own firm, within 24 hours a day',async()=>{
  const e={request_id:id(),firm_id:F,work_date:D(1),code:'Training and CPD',hours:'7.5',description:'Fictional course'},a=await act('ASSISTANT','entry',e),b=await act('ASSISTANT','entry',e);assert.equal(a.entry_id,b.entry_id);
  await assert.rejects(act('ASSISTANT','entry',{...e,request_id:id(),firm_id:id()}),/one of your firms/);await assert.rejects(act('ASSISTANT','entry',{...e,request_id:id(),hours:20}),/24 hours/);await assert.rejects(time(D(1),17),/24 hours/);await assert.rejects(act('INTERN','entry',{...e,entry_id:a.entry_id,revision:1}),/changed/);
  assert.equal((await read('ASSISTANT')).days[1].flag,null);await time(D(2),12);await time(D(3),8);
 });
 await t.test('differences are explained before the week is sent, and the drafts go with it',async()=>{
  const w=await read('ASSISTANT');assert.equal(w.days[2].flag,'More time than attendance');await assert.rejects(act('ASSISTANT','submit',{week_start:W,reasons:{[D(2)]:'Fictional evening work at home'}}),/Explain/);
  assert.equal((await tx`select count(*)::int n from erp_private.timesheets where status='Submitted'`)[0].n,0,'a refused week leaves its entries as drafts');
  await act('ASSISTANT','submit',{week_start:W,reasons:{[D(2)]:'Fictional evening work at home',[D(4)]:'Fictional day at a client without signal'}});const s=await read('ASSISTANT');assert.equal(s.status,'Submitted');assert.ok(s.entries.every(e=>e.status==='Submitted'));assert.equal(s.days[4].reason,'Fictional day at a client without signal');
  await assert.rejects(time(D(4),2),/Take it back first/);const one=s.internal[0];await assert.rejects(act('ASSISTANT','entry',{entry_id:one.entry_id,revision:one.revision,remove:true}),/Take it back first/);
  const told=(await tx`select recipient_id from erp_private.notifications where event_key like 'time-week:%'`).map(x=>x.recipient_id);assert.deepEqual(told,[actors.SUPERVISOR.staff_id]);
 });
 await t.test('the Supervisor checks, a Manager of that person approves, and nobody else',async()=>{
  const w=await read('SUPERVISOR','ASSISTANT'),go=(r,decision,note='Fictional note of the reviewer')=>act(r,'decide',{week_id:w.week_id,version:w.version,decision,note});
  assert.equal(w.may_review,false);for(const r of ['INTERN','MANAGER2'])await assert.rejects(read(r,'ASSISTANT'),/not available to you/);await assert.rejects(go('SUPERVISOR','Approved'),/not available|Another Manager/);await assert.rejects(go('ASSISTANT','Approved'),/not available|Another Manager/);await assert.rejects(go('MANAGER2','Returned'),/Another Manager/);
  await assert.rejects(go('MANAGER','Approved'),/Supervisor checks this week first/);assert.equal((await tx`select count(*)::int n from erp_private.timesheets where status='Approved'`)[0].n,0);
  await go('SUPERVISOR','Checked');assert.equal((await act('MANAGER','list')).rows.find(r=>r.staff_id===me&&r.week_start===W).status,'Checked');
  await go('MANAGER','Returned');const back=await read('ASSISTANT');assert.equal(back.status,'Returned');assert.match(back.decision_note,/Fictional note/);assert.equal((await act('SUPERVISOR','list')).rows.some(r=>r.staff_id===actors.INTERN.staff_id),false,'only the people below them');
 });
 const resend=()=>act('ASSISTANT','submit',{week_start:W,reasons:{[D(2)]:'Fictional evening work at home',[D(4)]:'Fictional day at a client without signal'}});
 await t.test('an undecided correction stops the approval; approving locks time and attendance',async()=>{
  const c=await h.as('ASSISTANT',a=>attendanceCorrectionAction(tx,a,{action:'attendance_correction_request',request_id:id(),work_date:D(3),starts:'08:00',ends:'18:00',break_minutes:60,location:'Remote',reason:'Fictional later finish'}));await resend();
  const w=await read('MANAGER','ASSISTANT'),go=(r,decision)=>act(r,'decide',{week_id:w.week_id,version:w.version,decision,note:'Fictional note of the reviewer'});await go('SUPERVISOR','Checked');await assert.rejects(go('MANAGER','Approved'),/Decide on the attendance/);
  await h.as('MANAGER',a=>attendanceCorrectionAction(tx,a,{action:'attendance_correction_decide',correction_id:c.correction_id,decision:'Decline',note:'Fictional check'}));
  await go('MANAGER','Approved');const s=await read('ASSISTANT');assert.equal(s.status,'Approved');assert.ok(s.entries.every(e=>e.status==='Approved'));
  await assert.rejects(time(D(4),2),/approved and locked/);await assert.rejects(h.as('ASSISTANT',a=>attendanceCorrectionAction(tx,a,{action:'attendance_correction_request',request_id:id(),work_date:D(3),starts:'08:00',ends:'18:00',break_minutes:0,location:'Remote',reason:'Fictional later finish'})).then(r=>h.as('MANAGER',a=>attendanceCorrectionAction(tx,a,{action:'attendance_correction_decide',correction_id:r.correction_id,decision:'Approve',note:'Fictional check'}))),/approved and locked/);
  await tx`update erp_private.attendance_corrections set status='Withdrawn' where status='Waiting'`;assert.equal((await go('PARTNER','Approved')).status,'Approved','a second press changes nothing');
 });
 await t.test('reopening needs a reason and keeps the approved version',async()=>{
  const w=await read('MANAGER','ASSISTANT'),go=(r,decision,note,version=w.version)=>act(r,'decide',{week_id:w.week_id,version,decision,note});await assert.rejects(go('MANAGER','Reopened','no'),/at least 10/);await go('MANAGER','Reopened','Fictional missing visit');
  const s=await read('ASSISTANT');assert.deepEqual([s.status,s.version],['Returned',2]);await time(D(4),3);await resend();await assert.rejects(go('PARTNER','Approved','Fictional'),/changed/);await go('PARTNER','Approved','A Partner may approve without the Supervisor',2);
  const kept=await tx`select version,snapshot from erp_private.time_week_events where action='Approved' order by at`;assert.deepEqual(kept.map(k=>k.version),[1,2]);assert.equal(kept[0].snapshot.entries.length,3);assert.equal(kept[1].snapshot.entries.length,4);await assert.rejects(tx`update erp_private.time_week_events set note='x'`,/not edited/);
 });
 await t.test('time on a project the approver may not open is not approved with the week',async()=>{
  await db.exec('set session_replication_role=replica');await tx`update erp_private.time_weeks set status='Returned'`;await tx`update erp_private.timesheets set status='Submitted',reviewed_by=null,reviewed_at=null where work_date=${D(0)}`;await db.exec('set session_replication_role=origin');await resend();
  const G=id();await h.quietly(async()=>{await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${G},'PTQB','Fictional second firm')`;await tx`update erp_private.projects set handling_firm_id=${G} where project_id=${project}`;});
  const w=await read('MANAGER','ASSISTANT');assert.ok(w.entries.every(e=>!e.open&&!e.client&&!e.description));assert.doesNotMatch(JSON.stringify(w),/Fictional Traders/);await act('SUPERVISOR','decide',{week_id:w.week_id,version:2,decision:'Checked'});await assert.rejects(act('MANAGER','decide',{week_id:w.week_id,version:2,decision:'Approved'}),/may not open/);
  await h.quietly(()=>tx`update erp_private.projects set handling_firm_id=${F} where project_id=${project}`);
  const e=w.entries.find(x=>x.status==='Submitted'),rev=(await tx`select revision from erp_private.timesheets where timesheet_id=${e.timesheet_id}`)[0].revision;await h.as('MANAGER',a=>workspaceAction(tx,a,{action:'timesheet_review',timesheet_id:e.timesheet_id,revision:rev,status:'Rejected',review_note:'Fictional wrong task'}));
  const s=await read('ASSISTANT');assert.equal(s.status,'Returned','an entry sent back sends the week back');await assert.rejects(resend(),/sent back first/);
 });
 await t.test('reminders go out once, and a wait of more than five working days reaches the Partners',async()=>{
  await h.quietly(()=>tx`insert into erp_private.time_weeks(staff_id,week_start,status,submitted_at) values(${actors.INTERN.staff_id},${W},'Submitted',now()-interval '20 days')`);await h.quietly(()=>db.exec("delete from erp_private.notifications"));
  const weekday=(await tx`select erp_private.is_working_day((now() at time zone 'Africa/Nairobi')::date) y`)[0].y,n=(await tx`select erp_private.time_week_reminders() n`)[0].n;if(!weekday){assert.equal(n,0);return;}
  const rows=await tx`select recipient_id,event_key,message from erp_private.notifications`;assert.ok(rows.some(r=>r.recipient_id===me&&/is not sent yet/.test(r.message)));assert.ok(!rows.some(r=>r.event_key.startsWith('time-week-due')&&[actors.PARTNER.staff_id,actors.PARTNER2.staff_id].includes(r.recipient_id)));
  assert.equal(rows.filter(r=>/more than five/.test(r.message)).length,2);assert.equal((await tx`select erp_private.time_week_reminders() n`)[0].n,0);
 });
 await t.test('the pages',async()=>{
  const w=plain(await read('ASSISTANT')),html=weekView(w,{esc,button,explain:true});assert.match(html,/Attendance/);assert.match(html,/data-week-reason/);assert.match(html,/over by 4:00/);assert.doesNotMatch(html,/undefined|null|NaN/);
  const rows=plain((await act('MANAGER','list')).rows);assert.match(teamView(rows,'returned',{esc,button}),/ASSISTANT/);assert.doesNotMatch(teamView(rows,'all',{esc,button}),/undefined|null|NaN/);
  const rules=plain((await act('PARTNER','rules')).rules);assert.match(rulesView(rules,{esc,button,shortDate:String,table:(h,r)=>r.map(x=>x.join('|')).join(),canSet:true}),/The Supervisor checks first/);assert.equal(hm(95),'1:35');
  for(const t of ['time_weeks','internal_time','time_week_events'])await assert.rejects(h.as('PARTNER',()=>db.query('select * from erp_private.'+t)),/permission denied/);
 });
});
