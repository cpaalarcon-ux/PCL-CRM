// An Assistant starts, pauses and submits their own task while the task clock runs (30 Dec 2026). The guard on task changes predates the clock and refused its columns.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),T=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
test('an Assistant moves their own task on, and still cannot change anything else on it',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'CLKQA','Fictional clock firm')`;
 for(const role of ['MANAGER','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id()};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','Active',now()-interval '1 day')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await db.exec('alter table erp_private.projects disable trigger projects_guard;alter table erp_private.projects disable trigger entity_activation');
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'UAT FICTIONAL CLOCK LTD',${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,status) values(${P},${C},${F},'Fictional clock project','TAX-COMP',${actors.MANAGER.staff_id},'Active')`;
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors.ASSISTANT.staff_id},${F},'ASSISTANT')`;
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P},${actors.ASSISTANT.staff_id},'Fictional clock task')`;
 const move=(s,why=null)=>as('ASSISTANT',()=>tx`update erp_private.tasks set status=${s},blocked_reason=${why} where task_id=${T} returning status,work_started_at,last_paused_at,work_seconds`);
 assert.ok((await move('In Progress'))[0].work_started_at,'the clock starts');
 const [b]=await move('Blocked','Client records are missing');assert.equal(b.work_started_at,null);assert.ok(b.last_paused_at);
 await move('In Progress');
 for(const q of [`work_seconds=999999`,`task_name='Changed'`,`due_at=now()`,`work_started_at=now()-interval '9 hours'`])await assert.rejects(()=>as('ASSISTANT',()=>db.query(`update erp_private.tasks set ${q} where task_id=$1`,[T])),/Only task progress/,q);
 // The time already counted comes from the clock, never from the request, whether the clock is running or not.
 await as('ASSISTANT',()=>tx`update erp_private.tasks set status='Blocked',blocked_reason='Client records',work_seconds=999999 where task_id=${T}`);assert.ok((await tx`select work_seconds n from erp_private.tasks where task_id=${T}`)[0].n<60);
 await assert.rejects(()=>as('ASSISTANT',()=>tx`update erp_private.tasks set status='Pending',blocked_reason=null,work_seconds=999999 where task_id=${T}`),/Only task progress/);
});
