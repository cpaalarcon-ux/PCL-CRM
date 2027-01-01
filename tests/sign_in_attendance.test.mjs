// Attendance from sign-in: one record a day, stepping out, coming back, finishing, time-outs, and nothing before the staff notice.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {presenceAction,presenceLabel}=await import('../supabase/functions/staff-workspace-v12/presence-actions.ts');
const {automaticBreakMinutes}=await import('../supabase/functions/staff-workspace-v12/attendance-rules.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const act=(role,action,p={})=>as(role,a=>presenceAction(tx,a,{action:'presence_'+action,...p},{session_id:a.session,activity_age_ms:0}));
const body='Fictional staff notice. '.repeat(20);
test('time away is part of the break, and a person who stepped out shows as such',()=>{
 const at=Date.parse('2027-01-04T14:10:00Z');assert.equal(automaticBreakMinutes({clock_in:'2027-01-04T05:05:00Z',recorded_break_seconds:0,away_seconds:2700},null,at),45);
 assert.equal(presenceLabel(null,{clock_in:'x',away_since:'y'}),'Stepped out');
});
test('sign-in attendance',async t=>{
 t.after(()=>db.close());
 const boot=fs.readFileSync(path.join(root,'tests/client_lifecycle.test.mjs'),'utf8').split('\n').find(l=>l.includes('create role anon'));await eval('(async()=>{'+boot+'})()');
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'SAQA','Fictional attendance firm')`;
 const session=async a=>{a.session=id();await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,issued_at,expires_at) values(${a.session},${a.staff_id},clock_timestamp(),now()+interval '9 hours')`;};
 for(const role of ['PARTNER','MANAGER','ASSISTANT','ASSISTANT2','ASSISTANT3']){const a=actors[role]={staff_id:id(),auth_user_id:id(),category_code:role.replace(/\d+$/,''),full_name:'Fictional '+role};
  await tx`insert into auth.users(id) values(${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before,manager_id) values(${a.staff_id},${a.auth_user_id},${'SA'+role},${'sa-'+role.toLowerCase()},${a.full_name},${a.category_code},'Permanent','2030-12-31','Active',now()-interval '1 day',${role.startsWith('ASSISTANT')?actors.MANAGER.staff_id:null})`;
  await session(a);await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},${role.startsWith('ASSISTANT')?'Assigned':'Firm'})`;}
 const A=actors.ASSISTANT,row=async(a=A)=>(await tx`select * from erp_private.attendance where staff_id=${a.staff_id}`),ask=async role=>(await act(role,'heartbeat')).prompt?.ask??null,reason='Fictional late bus';
 const back=(minutes,a=A)=>tx`update erp_private.attendance_segments g set started_at=g.started_at-make_interval(mins=>${minutes}::int),ended_at=g.ended_at-make_interval(mins=>${minutes}::int) from erp_private.attendance t where t.attendance_id=g.attendance_id and t.staff_id=${a.staff_id}`;
 // Moves everything recorded so far today into the past, so that the next step happens later. The rules triggers stay out of it.
 const later=async(minutes,a=A)=>{await db.exec("set session_replication_role=replica");await back(minutes,a);await tx`update erp_private.attendance set clock_in=clock_in-make_interval(mins=>${minutes}::int),clock_out=clock_out-make_interval(mins=>${minutes}::int),away_since=away_since-make_interval(mins=>${minutes}::int) where staff_id=${a.staff_id}`;await tx`update erp_private.staff_presence set last_seen_at=last_seen_at-make_interval(mins=>${minutes}::int),last_activity_at=last_activity_at-make_interval(mins=>${minutes}::int) where staff_id=${a.staff_id}`;await tx`update erp_private.pilot_sessions set issued_at=issued_at-make_interval(mins=>${minutes}::int) where staff_id=${a.staff_id}`;await tx`update erp_private.task_timers set started_at=started_at-make_interval(mins=>${minutes}::int),paused_at=paused_at-make_interval(mins=>${minutes}::int) where staff_id=${a.staff_id}`;await db.exec("set session_replication_role=origin");};

 // 1. Nothing changes before a Partner has published the notice and its day has come.
 assert.equal((await act('ASSISTANT','heartbeat')).prompt,null);await assert.rejects(act('ASSISTANT','start',{location:'Remote',reason}),/once the staff notice is published/);
 const tomorrow=new Date(Date.now()+3*3600000+86400000).toISOString().slice(0,10),publish={request_id:id(),body,retention_months:36,starts_on:tomorrow};
 await assert.rejects(act('MANAGER','notice_publish',publish),/Partner publishes/);await assert.rejects(act('PARTNER','notice_publish',{...publish,starts_on:'2026-01-01'}),/told first/);await assert.rejects(act('PARTNER','notice_publish',{...publish,retention_months:3}),/12 to 120/);
 await act('PARTNER','notice_publish',publish);await act('PARTNER','notice_publish',publish);assert.equal((await act('ASSISTANT','notice')).notices.length,1);assert.equal((await tx`select count(*)::int n from erp_private.notifications where message like 'Staff notice:%'`)[0].n,5);
 assert.equal((await act('ASSISTANT','heartbeat')).prompt,null,'not before its first day');await assert.rejects(tx`update erp_private.attendance_notices set body=${body+'x'}`,/not edited/);
 await db.exec("set session_replication_role=replica;update erp_private.attendance_notices set starts_on=current_date-1;set session_replication_role=origin");

 // 2. The first sign-in asks; a second device or a second press adds nothing. A Partner is never asked.
 assert.equal(await ask('ASSISTANT'),'start');assert.equal(await ask('PARTNER'),null);
 await assert.rejects(act('ASSISTANT','start',{reason}),/where you are working/);assert.equal((await act('ASSISTANT','start',{location:'Nairobi office',reason})).result,'Started');assert.equal((await act('ASSISTANT','start',{location:'Remote',reason})).result,'Already started');
 assert.equal((await row()).length,1);assert.equal(await ask('ASSISTANT'),null);
 // Not starting work, asked again only at the next sign-in.
 assert.equal(await ask('ASSISTANT3'),'start');await act('ASSISTANT3','skip',{reason:'Not starting work'});assert.equal(await ask('ASSISTANT3'),null);await session(actors.ASSISTANT3);assert.equal(await ask('ASSISTANT3'),'start');assert.equal((await row(actors.ASSISTANT3)).length,0);

 // 3. The example of the guide: in 08:05, out 12:30, back 13:15, finished 17:10 gives 9 h 05 elapsed, 45 min away, 8 h 20 attendance.
 await later(265);await act('ASSISTANT','step_out');await act('ASSISTANT','step_out');await later(45);await session(A);
 const p=(await act('ASSISTANT','heartbeat')).prompt;assert.equal(p.ask,'return');assert.equal((await act('ASSISTANT','heartbeat')).status,'Stepped out');
 assert.equal((await act('ASSISTANT','start',{reason:''})).result,'Came back');await later(235);const d=(await act('ASSISTANT','finish')).day;
 assert.deepEqual([d.elapsed,d.away,d.attended],[545,45,500]);assert.deepEqual(d.segments.map(s=>s.kind),['Work','Away','Work']);assert.equal((await row())[0].break_minutes,45,'every older report takes the time away off');

 // 4. The same session is not asked again; the next sign-in is, and adds to the same day.
 assert.equal(await ask('ASSISTANT'),null);await later(60);await session(A);assert.equal(await ask('ASSISTANT'),'again');await act('ASSISTANT','start',{reason:''});const r=(await row());assert.equal(r.length,1);assert.equal(r[0].clock_out,null);
 const again=(await act('ASSISTANT','day')).day;assert.equal(again.away,105);assert.equal(again.attended,500);

 // 5. A session that timed out: nothing is assumed. Away is taken out; work is checked by the Manager.
 await later(30);await act('ASSISTANT','heartbeat');await later(50);await session(A);let g=(await act('ASSISTANT','heartbeat')).prompt;assert.equal(g.ask,'gap');assert.equal(Math.round((Date.parse(g.gap.to_at)-Date.parse(g.gap.from_at))/60000),50);
 await act('ASSISTANT','gap_answer',{gap_id:g.gap.gap_id,worked:false});assert.equal((await act('ASSISTANT','day')).day.away,155);assert.equal(await ask('ASSISTANT'),null);assert.equal((await row())[0].review_required,false);
 await later(40);await session(A);g=(await act('ASSISTANT','heartbeat')).prompt;await assert.rejects(act('ASSISTANT','gap_answer',{gap_id:g.gap.gap_id,worked:true,note:'short'}),/at least 10/);await assert.rejects(act('ASSISTANT2','gap_answer',{gap_id:g.gap.gap_id,worked:false}),/not available/);
 await act('ASSISTANT','gap_answer',{gap_id:g.gap.gap_id,worked:true,note:'Call with the client about stock'});await act('ASSISTANT','finish');assert.equal((await row())[0].review_required,true,'finishing does not hide it');
 assert.equal((await act('ASSISTANT','team').catch(()=>({gaps:[]}))).gaps.length,0);assert.equal((await act('MANAGER','team')).gaps.length,1);await assert.rejects(act('ASSISTANT','gap_review',{gap_id:g.gap.gap_id,decision:'Count',note:'I say so myself'}),/not available/);
 const before=(await act('MANAGER','day',{attendance_id:r[0].attendance_id})).day.attended;await act('MANAGER','gap_review',{gap_id:g.gap.gap_id,decision:'Do not count',note:'The client was not called'});
 const end=(await act('ASSISTANT','day',{attendance_id:r[0].attendance_id})).day;assert.equal(end.attended,before-40);assert.equal(end.review_required,false);assert.match(end.gaps.at(-1).review_note,/not called/);assert.equal((await act('ASSISTANT2','day',{attendance_id:r[0].attendance_id})).day,null,'nobody else reads it');

 // 6. The older steps keep the segments right, and a day left open while away ends when the person left.
 const B=actors.ASSISTANT2;await act('ASSISTANT2','heartbeat');await act('ASSISTANT2','start',{location:'Client site',reason});await later(120,B);await act('ASSISTANT2','step_out');await later(90,B);await act('MANAGER','force_out',{staff_id:B.staff_id,reason:'Left for the day'});
 const b=(await act('MANAGER','day',{attendance_id:(await row(B))[0].attendance_id})).day;assert.deepEqual([b.elapsed,b.attended],[120,120]);
 await db.exec("set session_replication_role=replica");await tx`delete from erp_private.attendance_segments`;await tx`update erp_private.attendance set clock_out=null,away_since=clock_in+interval '1 hour',work_date=work_date-1,clock_in=clock_in-interval '1 day' where staff_id=${B.staff_id}`;await tx`update erp_private.attendance set away_since=clock_in+interval '1 hour' where staff_id=${B.staff_id}`;await db.exec("set session_replication_role=origin");
 await tx`select erp_private.close_missed_attendance()`;const c=(await row(B))[0];assert.equal((c.clock_out-c.clock_in)/60000,60);assert.equal(c.review_required,true);assert.match(c.reason,/did not come back/);
});
