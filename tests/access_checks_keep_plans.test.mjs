// Migration 20270324100000 changes how the access helpers are run, not who sees what. The whole migration chain before it is
// loaded, every answer is recorded for every kind of person, then it is applied and every answer must be the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const DIR=new URL('../supabase/migrations/',import.meta.url),NAME='20270324100000_access_checks_keep_plans.sql';
const read=f=>fs.readFileSync(new URL(f,DIR),'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');
const next=read(NAME),HELPERS=[...next.matchAll(/FUNCTION erp_private\.(\w+)\(/g)].map(m=>m[1]);
const auth=`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`;
// Fictional people: 1 Partner, 2-3 Managers, 4-5 Supervisors, 6-8 Assistants, 9 Intern, 10 Administrator, 11 Manager with an expired session,
// 12 Manager whose second factor is pending, 13 Assistant whose contract has ended. Number 14 has no login at all.
const data=`
create function public.u(kind int,n int) returns uuid language sql immutable as $$ select (lpad(to_hex(kind),8,'0')||'-0000-4000-8000-'||lpad(to_hex(n),12,'0'))::uuid $$;
set session_replication_role=replica;
insert into erp_private.workspace_features(feature_key,enabled) values('uat_client_scope',false) on conflict(feature_key) do update set enabled=false;
insert into erp_private.firms(firm_id,firm_code,legal_name,is_active,deleted_at) select u(1,n),'ZQ'||n,'Fictional firm '||n,n<>3,case when n=4 then now() end from generate_series(1,4) n;
insert into auth.users select u(3,n) from generate_series(1,13) n;insert into auth.sessions select u(4,n),u(3,n) from generate_series(1,13) n;
insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before,manager_id)
 select u(2,n),u(3,n),'ZQ'||n,'fict'||n,'Fictional '||n,case when n=1 then 'PARTNER' when n in(2,3,11,12) then 'MANAGER' when n in(4,5) then 'SUPERVISOR' when n in(6,7,8,13) then 'ASSISTANT' when n=9 then 'INTERN' else 'ADMIN' end,
 'Permanent',case when n=13 then current_date-5 else current_date+400 end,'Active',now()-interval '1 day',case when n in(4,5) then u(2,2) when n in(6,7) then u(2,4) when n=8 then u(2,3) end from generate_series(1,13) n;
insert into erp_private.pilot_sessions(session_id,staff_id,expires_at,second_factor) select u(4,n),u(2,n),case when n=11 then now()-interval '1 minute' else now()+interval '1 hour' end,case when n=12 then 'Pending' else 'Passed' end from generate_series(1,13) n;
insert into erp_private.staff_firm_access(staff_id,firm_id,scope,deleted_at) select u(2,s),u(1,f),'Assigned',case when s=7 and f=2 then now() end from generate_series(2,13) s,generate_series(1,4) f where (s+f)%3<>0 or s=2;
insert into erp_private.clients(client_id,company_name,legal_entity_type,is_uat_fixture,owner_staff_id,deleted_at) select u(5,n),'Fictional client '||n,'Limited company',n%4=0,case when n%5=0 then u(2,1+n%9) end,case when n%17=0 then now() end from generate_series(1,40) n;
insert into erp_private.client_firm_links(client_id,firm_id,deleted_at) select u(5,n),u(1,1+(n+k)%4),case when n%11=0 then now() end from generate_series(1,40) n,generate_series(0,1) k where (n+k)%3<>0;
insert into erp_private.client_onboarding_allocations(client_id,staff_id,allocated_by) select u(5,n),u(2,4+n%5),u(2,2) from generate_series(1,40) n where n%4=1;
insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,deleted_at) select u(6,n),u(5,1+n%40),u(1,1+n%4),'Fictional project '||n,'TAX-COMP',u(2,2),case when n%23=0 then now() end from generate_series(1,60) n;
insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job,start_date,end_date,deleted_at) select u(6,n),u(2,1+(n+k)%9),u(1,1+n%4),'ASSISTANT',case when n%6=0 then current_date+3 end,case when n%7=0 and n%6<>0 then current_date-2 end,case when n%13=0 then now() end from generate_series(1,60) n,generate_series(0,2) k;
insert into erp_private.tasks(task_id,project_id,assigned_to,task_name,client_hold,deleted_at) select u(7,n),u(6,1+n%60),u(2,1+n%9),'Fictional task '||n,case when n%29=0 then 'Inactive' end,case when n%19=0 then now() end from generate_series(1,180) n;
insert into erp_private.project_work_periods(work_period_id,project_id,period_kind,starts_on,ends_on,status,archived_at) select u(8,n),u(6,n),'Monthly','2026-11-01','2026-11-30',case when n%2=0 then 'Archived' else 'Open' end,case when n%2=0 then now() end from generate_series(1,8) n;
insert into erp_private.work_period_tasks(work_period_id,task_id) select u(8,1+n%8),u(7,n) from generate_series(1,180) n where n%3=0;
insert into erp_private.discussion_channels(channel_id,kind,project_id,title,created_by) select u(9,n),'Project',u(6,n),'P',u(2,1) from generate_series(1,60) n;
insert into erp_private.discussion_channels(channel_id,kind,project_id,task_id,title,created_by) select u(9,100+n),'Task',u(6,1+n%60),u(7,n),'T',u(2,1) from generate_series(1,40) n;
insert into erp_private.discussion_channels(channel_id,kind,dm_low,dm_high,title,created_by) select u(9,200+n),'Direct',u(2,n),u(2,n+1),'D',u(2,n) from generate_series(1,8) n;
insert into erp_private.discussion_channels(channel_id,kind,title,created_by) values(u(9,300),'Group','G',u(2,1));
insert into erp_private.discussion_group_members(channel_id,staff_id,added_by,removed_at) select u(9,300),u(2,n),u(2,1),case when n=5 then now() end from generate_series(1,7) n;
insert into erp_private.discussion_messages(channel_id,author_id,request_id,body) select channel_id,u(2,1),gen_random_uuid(),'fictional' from erp_private.discussion_channels;
set session_replication_role=origin;`;
const answers=`select jsonb_build_object('actor',(select to_jsonb(a) from erp_private.actor() a),'leader',erp_private.is_leader(),'admin',erp_private.is_admin(),
 'firm',(select jsonb_agg(erp_private.firm_allowed(firm_id) order by firm_id) from erp_private.firms),'firm_null',erp_private.firm_allowed(null),
 'client',(select jsonb_agg(erp_private.client_allowed(client_id) order by client_id) from erp_private.clients),'client_null',erp_private.client_allowed(null),
 'onboarding',(select jsonb_agg(erp_private.client_onboarding_allocated(client_id) order by client_id) from erp_private.clients),
 'project',(select jsonb_agg(erp_private.project_allowed(project_id) order by project_id) from erp_private.projects),'project_null',erp_private.project_allowed(null),
 'scope',(select jsonb_agg(erp_private.task_scope(project_id,assigned_to) order by task_id) from erp_private.tasks),'scope_null',(select jsonb_agg(erp_private.task_scope(project_id,null) order by project_id) from erp_private.projects),
 'task',(select jsonb_agg(erp_private.task_allowed(task_id) order by task_id) from erp_private.tasks),'archived',(select jsonb_agg(erp_private.task_is_archived(task_id) order by task_id) from erp_private.tasks),
 'manages',(select jsonb_agg(erp_private.manages(staff_id) order by staff_id) from erp_private.staff_members),'manages_null',erp_private.manages(null),
 'staff_scope',(select jsonb_agg(erp_private.manager_staff_scope(staff_id) order by staff_id) from erp_private.staff_members),'staff_scope_null',erp_private.manager_staff_scope(null),
 'chat',(select jsonb_agg(erp_private.discussion_allowed(channel_id) order by channel_id) from erp_private.discussion_channels)) r`;
const TABLES=['firms','clients','client_firm_links','projects','project_assignments','tasks','project_work_periods','work_period_tasks','staff_members','staff_firm_access','discussion_channels','discussion_messages'];
async function snapshot(db){
 const out={};
 for(const uat of [false,true]){
  await db.query('update erp_private.workspace_features set enabled=$1 where feature_key=$2',[uat,'uat_client_scope']);
  for(let n=1;n<=14;n++){
   const id=k=>`${String(k).padStart(8,'0')}-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
   await db.query(`select set_config('request.jwt.claims',$1,false)`,[n<14?JSON.stringify({sub:id(3),session_id:id(4)}):'']);
   const r=(await db.query(answers)).rows[0].r;
   await db.exec('set role erp_api');
   for(const t of TABLES)r['rows_'+t]=(await db.query(`select coalesce(string_agg(md5(t::text),',' order by md5(t::text)),'') h,count(*)::int n from erp_private.${t} t`)).rows[0];
   await db.exec('reset role');
   out[`${uat?'uat':'all'}:${n}`]=r;
  }
 }
 return out;
}
const facts=async db=>(await db.query(`select p.proname,p.provolatile,p.prosecdef,p.proconfig,p.proacl::text acl,pg_get_function_identity_arguments(p.oid) args,p.prorettype::regtype::text ret,p.proowner from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='erp_private' and p.proname=any($1) order by 1`,[HELPERS])).rows;
test('every access helper and every rule that uses it answers as before, for every kind of person',async()=>{
 const db=new PGlite();
 try{
  await db.exec(auth);
  for(const f of fs.readdirSync(DIR).sort())if(f<NAME)await db.exec(read(f));
  await db.exec(data);
  const before=await snapshot(db),was=await facts(db);
  for(const key of ['client','project','task','scope','firm','chat','onboarding','manages','staff_scope','archived']){
   const seen=new Set(Object.values(before).flatMap(r=>r[key]||[]));assert.ok(seen.has(true)&&seen.has(false),key+' has both outcomes');
  }
  for(const n of [11,12,13,14])assert.equal(before['all:'+n].rows_clients.n,0,'person '+n+' reads nothing');
  const rows=n=>before['all:'+n].rows_projects.n;
  assert.ok(rows(1)>rows(2)&&rows(2)>rows(6)&&rows(6)>0&&rows(9)===0,'the roles differ');
  await db.exec(next);
  const after=await snapshot(db);
  for(const key of Object.keys(before))assert.deepEqual(after[key],before[key],key);
  assert.equal(was.length,HELPERS.length);
  assert.deepEqual(await facts(db),was,'grants, owner, security and search path are kept');
  const lang=(await db.query(`select distinct l.lanname from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_language l on l.oid=p.prolang where n.nspname='erp_private' and p.proname=any($1)`,[HELPERS])).rows;
  assert.deepEqual(lang,[{lanname:'plpgsql'}]);
 }finally{await db.close();}
});
test('the migration only replaces the helpers',()=>{
 assert.equal(HELPERS.length,15);
 assert.doesNotMatch(next.replace(/^--.*$/gm,''),/\b(drop|grant|revoke|policy|alter|insert|update|delete|bypassrls)\b/i);
});
