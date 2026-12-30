// Settings readiness, scheduled jobs and the approval steps by frequency (30 Dec 2026).
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
globalThis.Deno=globalThis.Deno||{env:{get:()=>''}};
const F='../supabase/functions/staff-workspace-v12/';
const {JOBS,buildJobs,scheduleWords,quietMinutes}=await import(F+'settings-readiness-rules.mjs'),{approvalSteps,cadenceOf}=await import(F+'procedure-rules.mjs');
const {settingsOverviewAction}=await import(F+'settings-overview-actions.ts'),{procedureAction}=await import(F+'procedure-actions.ts');
const {areaForStaffAction}=await import(F+'staff-access-control.mjs');
import {jobsView,readinessView} from '../staff-settings-readiness.mjs';
const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8'),migrations=fs.readdirSync(root+'/supabase/migrations').sort();
const esc=x=>String(x??'').replace(/[&<>"]/g,c=>`&#${c.charCodeAt(0)};`);
test('every scheduled job has a plain name, and each schedule reads in Nairobi time',()=>{
 const live=new Map();for(const f of migrations){const q=rd('supabase/migrations/'+f);for(const m of q.matchAll(/cron\.schedule\('([^']+)','([^']+)'/g))live.set(m[1],m[2]);if(/cron\.unschedule/.test(q))live.delete('orphan-credit-alerts');}
 assert.deepEqual([...live.keys()].sort(),Object.keys(JOBS).sort());
 for(const s of live.values())assert.notEqual(scheduleWords(s),s,s);
 assert.equal(scheduleWords('0 5 * * 1-5'),'Weekdays at 08:00');assert.equal(scheduleWords('5 21 * * *'),'Every day at 00:05');assert.equal(scheduleWords('*/5 * * * *'),'Every 5 minutes');assert.equal(quietMinutes('0 5 * * 1-5'),5760);
});
test('a job is late, failed, missing or fine from its own log',()=>{
 const now=Date.parse('2026-12-30T12:00:00Z'),ago=m=>new Date(now-m*60000),r=(jobname,o)=>({jobname,schedule:'5 * * * *',active:true,last_start:ago(55),last_status:'succeeded',last_ok:ago(55),last_failed:null,runs_7d:168,failed_7d:0,seconds:1.2,failure:null,...o});
 const out=buildJobs([r('pcl-followup-scan',{}),r('pcl-stuck-task-scan',{last_start:ago(300)}),r('suite-hourly-controls',{last_status:'failed',last_failed:ago(55),failed_7d:1,failure:'<b>deadlock</b>'}),r('unknown-job',{active:false})],now),s=n=>out.rows.find(x=>x.name===n).status;
 assert.equal(s('pcl-followup-scan'),'Running');assert.equal(s('pcl-stuck-task-scan'),'Late');assert.equal(s('suite-hourly-controls'),'Failed');assert.equal(s('unknown-job'),'Switched off');assert.equal(s('pcl-kra-checks'),'Not scheduled');
 const h=jobsView(out,{esc,stamp:v=>v});assert.doesNotMatch(h,/<b>deadlock/);assert.match(h,/need attention/);
 assert.match(jobsView(buildJobs([],now),{esc,stamp:v=>v}),/not available/);
});
test('steps by frequency: only annual work names a Manager or Partner as checker',()=>{
 assert.equal(cadenceOf('2026-12-01','2026-12-07'),'Weekly');assert.equal(cadenceOf('2026-12-01','2026-12-31'),'Monthly');assert.equal(cadenceOf('2026-10-01','2026-12-31'),'Quarterly');assert.equal(cadenceOf('2026-01-01','2026-12-31'),'Annual');assert.equal(cadenceOf(null,null),'Once-off');
 assert.match(approvalSteps('2026-01-01','2026-12-31','Compilation review').steps,/it, a Manager or Partner who/);assert.match(approvalSteps('2026-12-01','2026-12-31','Compilation review').steps,/a Supervisor, Manager or Partner who/);assert.match(approvalSteps('2026-01-01','2026-12-31','Supporting task').steps,/no check/);
 for(const a of ['settings_overview_readiness','settings_overview_jobs'])assert.equal(areaForStaffAction(a),'settings',a);
});
const db=new PGlite(),id=()=>crypto.randomUUID(),FM=id(),C=id(),P=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
test('on a real database layer: who may read, what the log says, and the annual check',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of migrations)await db.exec(rd('supabase/migrations/'+f).replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${FM},'RDYQA','Fictional ready firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','Active',now()-interval '1 day')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${FM},'Assigned')`;}
 const S=r=>actors[r].staff_id,read=(role,action)=>as(role,a=>settingsOverviewAction(tx,a,{action}));
 for(const role of ['SUPERVISOR','ASSISTANT']){await assert.rejects(()=>read(role,'settings_overview_readiness'),/Managers and Partners/);assert.deepEqual((await as(role,()=>tx`select erp_private.settings_readiness_facts() f`))[0].f,{});}
 const r=await read('MANAGER','settings_overview_readiness'),row=k=>r.rows.find(x=>x.key===k);
 assert.equal(new Set(r.rows.map(x=>x.key)).size,r.rows.length);for(const x of r.rows){assert.ok(x.outstanding,x.key);assert.ok(x.approver,x.key);assert.ok(x.go,x.key);}
 assert.equal(row('firm_details').status,'To finish');assert.match(row('firm_details').outstanding,/RDYQA/);assert.equal(row('go_live').status,'To finish');assert.equal(row('second_partner').status,'To finish');
 await tx`insert into erp_private.settings_section_owners(section_key,owner_role,owner_staff_id,confirmed_by) values('kra_checks','MANAGER',${S('MANAGER')},${S('PARTNER')})`;
 const again=await read('PARTNER','settings_overview_readiness');assert.equal(again.rows.find(x=>x.key==='kra_checks').owner_confirmed,true);
 assert.match(readinessView(again,{esc,shortDate:x=>x,filter:'open'}),/Suggested, not confirmed/);
 assert.equal((await read('MANAGER','settings_overview_jobs')).available,false,'without the scheduler nothing is claimed');
 await db.exec(`create schema cron;create table cron.job(jobid bigint primary key,jobname text,schedule text,active boolean);create table cron.job_run_details(jobid bigint,runid bigint primary key,status text,return_message text,start_time timestamptz,end_time timestamptz);
  insert into cron.job values(1,'pcl-followup-scan','5 * * * *',true);insert into cron.job_run_details values(1,1,'failed','ERROR: deadlock',now()-interval '2 hours',now()-interval '2 hours'),(1,2,'succeeded','1 row',now()-interval '1 hour',now()-interval '1 hour');`);
 const j=(await read('PARTNER','settings_overview_jobs')).rows.find(x=>x.name==='pcl-followup-scan');assert.equal(j.status,'Running, with failures');assert.equal(j.note,'ERROR: deadlock');
 assert.equal((await read('MANAGER','settings_overview_jobs')).rows.find(x=>x.name==='pcl-followup-scan').note,'','the error text is for a Partner');
 assert.equal((await as('ASSISTANT',()=>tx`select * from erp_private.scheduled_job_runs()`)).length,0);
 // Annual work: a Supervisor can neither be named nor check it; a Manager can. Monthly work keeps its Supervisor.
 await db.exec('alter table erp_private.projects disable trigger projects_guard;alter table erp_private.projects disable trigger entity_activation');
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'UAT FICTIONAL READY LTD',${S('MANAGER')})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${FM})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,status) values(${P},${C},${FM},'Fictional ready project','TAX-COMP',${S('MANAGER')},'Active')`;
 for(const x of ['MANAGER','SUPERVISOR','ASSISTANT'])await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${S(x)},${FM},${x})`;
 const make=async(name,from,to)=>{const k=id();await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name,period_start,period_end,status) values(${k},${P},${S('ASSISTANT')},${name},${from},${to},'Pending')`;return k;};
 const op=(role,k,operation,x={})=>as(role,async a=>{const [w]=await tx`select revision from erp_private.task_procedures where task_id=${k}`;return procedureAction(tx,a,{action:'procedure_action',task_id:k,revision:String(w.revision),operation,message:'Fictional work note',...x},()=>{});});
 const year=await make('Annual accounts','2026-01-01','2026-12-31'),month=await make('Monthly accounts','2026-11-01','2026-11-30'),setup=r=>({profile:'Compilation review',reviewer_id:S(r),received_on:'2026-12-01'});
 await assert.rejects(()=>op('MANAGER',year,'setup',setup('SUPERVISOR')),/Annual work is checked by a Manager or Partner/);
 await op('MANAGER',year,'setup',setup('MANAGER'));await op('ASSISTANT',year,'submit');await op('MANAGER',month,'setup',setup('SUPERVISOR'));await op('ASSISTANT',month,'submit');
 for(const x of ['approve','return'])await assert.rejects(()=>op('SUPERVISOR',year,x),/Annual work is checked/);
 await assert.rejects(()=>as('SUPERVISOR',()=>tx`update erp_private.task_procedures set stage='Delivered - pending closure' where task_id=${year}`),/Annual work is checked/);
 const cards=await as('SUPERVISOR',()=>tx`select task_id,can_act from erp_private.review_stage_cards('check')`);assert.equal(cards.find(c=>c.task_id===year).can_act,false);assert.equal(cards.find(c=>c.task_id===month).can_act,true);
 assert.equal((await op('SUPERVISOR',month,'approve')).stage,'Delivered - pending closure');assert.equal((await op('MANAGER',year,'approve')).stage,'Delivered - pending closure');
 await assert.rejects(()=>op('MANAGER',year,'close',{evidence_verified:true}),/another Manager or Partner/);assert.equal((await op('PARTNER',year,'close',{evidence_verified:true})).stage,'Closed');
});
