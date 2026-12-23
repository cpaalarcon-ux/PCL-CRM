// Migration 20270110100006 changes HOW the row access helpers look up the signed-in staff member, not WHO sees
// what. This loads the previous helper and policy definitions from their own migration files, records every
// answer for every staff role, UAT setting and row of a generated fictional dataset, applies the new migration,
// and requires every answer, and the rows each role reads through RLS, to be identical.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const mig=name=>fs.readFileSync(new URL('../supabase/migrations/'+name,import.meta.url),'utf8');
// The function definition that starts at the given header, up to its closing dollar quote.
function block(sql,header){
 const i=sql.indexOf(header);assert.ok(i>=0,'missing '+header);
 const quote=sql.slice(i).match(/AS (\$\w*\$)/i)[1],start=sql.indexOf(quote,i)+quote.length,end=sql.indexOf(quote,start)+quote.length;
 return sql.slice(i,end)+';';
}
const staffPilot=mig('20261022183641_staff_pilot_access.sql'),faster=mig('20261218100000_faster_client_access_checks.sql'),
 intern=mig('20270110100004_intern_assigned_task_scope.sql'),uat=mig('20261031203851_uat_scope_and_activation_gates.sql'),
 alerts=mig('20261024131627_actionable_dashboard_alerts.sql'),periods=mig('20261026124404_tax_work_periods_and_internal_chatter.sql'),
 next=mig('20270110100006_access_check_single_lookup.sql');
const previous=[
 block(alerts,'CREATE OR REPLACE FUNCTION erp_private.actor()'),
 block(uat,'CREATE FUNCTION erp_private.uat_scope_enabled()'),
 block(staffPilot,'CREATE FUNCTION erp_private.is_leader()'),
 block(staffPilot,'CREATE FUNCTION erp_private.manages(target uuid)'),
 block(periods,'CREATE FUNCTION erp_private.task_is_archived(tid uuid)'),
 block(faster,'create or replace function erp_private.firm_allowed(f uuid)'),
 block(faster,'create or replace function erp_private.client_onboarding_allocated(c uuid)'),
 block(faster,'create or replace function erp_private.project_allowed(p uuid)'),
 block(faster,'create or replace function erp_private.client_allowed(c uuid)'),
 block(intern,'CREATE OR REPLACE FUNCTION erp_private.task_scope(pid uuid, assignee uuid)'),
 block(intern,'CREATE OR REPLACE FUNCTION erp_private.task_allowed(t uuid)'),
 // The policies as the earlier migrations left them.
 'CREATE POLICY assignments_read ON erp_private.project_assignments FOR SELECT TO erp_api USING(deleted_at IS NULL AND (staff_id=(erp_private.actor()).staff_id OR erp_private.project_allowed(project_id)));',
 'CREATE POLICY tasks_read ON erp_private.tasks FOR SELECT TO erp_api USING(deleted_at IS NULL AND erp_private.task_scope(project_id,assigned_to) AND (erp_private.is_leader() OR NOT erp_private.task_is_archived(task_id)));'
].join('\n');
assert.match(periods,/ALTER POLICY tasks_read ON erp_private\.tasks USING\(deleted_at IS NULL AND erp_private\.task_scope\(project_id,assigned_to\) AND \(erp_private\.is_leader\(\) OR NOT erp_private\.task_is_archived\(task_id\)\)\);/);
assert.match(staffPilot,/CREATE POLICY assignments_read ON erp_private\.project_assignments FOR SELECT TO erp_api USING\(deleted_at IS NULL AND \(staff_id=\(erp_private\.actor\(\)\)\.staff_id OR erp_private\.project_allowed\(project_id\)\)\);/);

const schema=`
create role anon;create role authenticated;create role service_role;create role erp_api;
create schema auth;create table auth.sessions(id uuid primary key,user_id uuid);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
create schema erp_private;grant usage on schema erp_private to erp_api;
create table erp_private.staff_members(staff_id uuid primary key,auth_user_id uuid,category_code text,access_status text default 'Active',deleted_at timestamptz,contract_end_date date,sessions_invalid_before timestamptz default '2000-01-01',manager_id uuid);
create table erp_private.pilot_sessions(session_id uuid primary key,staff_id uuid,revoked_at timestamptz,expires_at timestamptz,issued_at timestamptz default now());
create table erp_private.workspace_features(feature_key text primary key,enabled boolean);
create table erp_private.firms(firm_id uuid primary key,deleted_at timestamptz,is_active boolean);
create table erp_private.staff_firm_access(staff_id uuid,firm_id uuid,deleted_at timestamptz);
create table erp_private.clients(client_id uuid primary key,deleted_at timestamptz,is_uat_fixture boolean,owner_staff_id uuid);
create table erp_private.client_firm_links(client_id uuid,firm_id uuid,deleted_at timestamptz);
create table erp_private.client_onboarding_allocations(client_id uuid,staff_id uuid,ended_at timestamptz);
create table erp_private.projects(project_id uuid primary key,client_id uuid,handling_firm_id uuid,deleted_at timestamptz);
create table erp_private.project_assignments(project_id uuid,staff_id uuid,deleted_at timestamptz,start_date date,end_date date);
create table erp_private.tasks(task_id uuid primary key,project_id uuid,assigned_to uuid,deleted_at timestamptz,client_hold text);
create table erp_private.project_work_periods(work_period_id uuid primary key,status text);
create table erp_private.work_period_tasks(work_period_id uuid,task_id uuid);
grant select on all tables in schema erp_private to erp_api;
alter table erp_private.tasks enable row level security;alter table erp_private.project_assignments enable row level security;
`;
// Deterministic fictional data: every branch of the rules (owners, links, inactive firms, UAT fixtures,
// managed staff, dated Intern assignments, archived periods, client holds, deletions) is exercised.
const data=`
create function pg_temp.u(kind int,n int) returns uuid language sql immutable as $$ select (lpad(to_hex(kind),8,'0')||'-0000-4000-8000-'||lpad(to_hex(n),12,'0'))::uuid $$;
insert into erp_private.workspace_features values('uat_client_scope',false);
insert into erp_private.firms select pg_temp.u(1,n),case when n=4 then now() end,n<>3 from generate_series(1,4) n;
insert into erp_private.staff_members(staff_id,auth_user_id,category_code,manager_id) values
 (pg_temp.u(2,1),pg_temp.u(3,1),'PARTNER',null),(pg_temp.u(2,2),pg_temp.u(3,2),'MANAGER',null),(pg_temp.u(2,3),pg_temp.u(3,3),'MANAGER',null),
 (pg_temp.u(2,4),pg_temp.u(3,4),'SUPERVISOR',pg_temp.u(2,2)),(pg_temp.u(2,5),pg_temp.u(3,5),'ASSISTANT',pg_temp.u(2,4)),(pg_temp.u(2,6),pg_temp.u(3,6),'ASSISTANT',pg_temp.u(2,3)),
 (pg_temp.u(2,7),pg_temp.u(3,7),'INTERN',pg_temp.u(2,4));
insert into erp_private.pilot_sessions select pg_temp.u(4,n),pg_temp.u(2,n),null,now()+interval '1 hour' from generate_series(1,7) n;
insert into auth.sessions select pg_temp.u(4,n),pg_temp.u(3,n) from generate_series(1,7) n;
insert into erp_private.staff_firm_access select pg_temp.u(2,s),pg_temp.u(1,f),case when s=6 and f=2 then now() end from generate_series(2,7) s,generate_series(1,3) f where (s+f)%3<>0 or s=2;
insert into erp_private.clients select pg_temp.u(5,n),case when n%17=0 then now() end,n%4=0,case when n%5=0 then pg_temp.u(2,1+n%7) end from generate_series(1,60) n;
insert into erp_private.client_firm_links select pg_temp.u(5,n),pg_temp.u(1,1+(n+k)%4),case when n%11=0 then now() end from generate_series(1,60) n,generate_series(0,1) k where (n+k)%3<>0;
insert into erp_private.client_onboarding_allocations select pg_temp.u(5,n),pg_temp.u(2,4+n%3),case when n%9=0 then now() end from generate_series(1,60) n where n%4=1;
insert into erp_private.projects select pg_temp.u(6,n),pg_temp.u(5,1+n%60),pg_temp.u(1,1+n%4),case when n%23=0 then now() end from generate_series(1,120) n;
insert into erp_private.project_assignments select pg_temp.u(6,n),pg_temp.u(2,1+(n+k)%7),case when n%13=0 then now() end,
 case when n%6=0 then current_date+3 end,case when n%7=0 then current_date-2 end from generate_series(1,120) n,generate_series(0,2) k;
insert into erp_private.tasks select pg_temp.u(7,n),pg_temp.u(6,1+n%120),pg_temp.u(2,1+n%7),case when n%19=0 then now() end,case when n%29=0 then 'Hold' end from generate_series(1,600) n;
insert into erp_private.project_work_periods select pg_temp.u(8,n),case when n%2=0 then 'Archived' else 'Open' end from generate_series(1,10) n;
insert into erp_private.work_period_tasks select pg_temp.u(8,1+n%10),pg_temp.u(7,n) from generate_series(1,600) n where n%3=0;
`;
const answers=`select jsonb_build_object(
 'firm',(select jsonb_agg(erp_private.firm_allowed(firm_id) order by firm_id) from erp_private.firms),
 'client',(select jsonb_agg(erp_private.client_allowed(client_id) order by client_id) from erp_private.clients),
 'onboarding',(select jsonb_agg(erp_private.client_onboarding_allocated(client_id) order by client_id) from erp_private.clients),
 'project',(select jsonb_agg(erp_private.project_allowed(project_id) order by project_id) from erp_private.projects),
 'task_scope',(select jsonb_agg(erp_private.task_scope(project_id,assigned_to) order by task_id) from erp_private.tasks),
 'task',(select jsonb_agg(erp_private.task_allowed(task_id) order by task_id) from erp_private.tasks),
 'manages',(select jsonb_agg(erp_private.manages(staff_id) order by staff_id) from erp_private.staff_members)) r`;
async function snapshot(db){
 const out={};
 for(const uatOn of [false,true]){
  await db.exec(`reset role; update erp_private.workspace_features set enabled=${uatOn}`);
  for(let n=1;n<=8;n++){ // 8 = signed out (no session)
   const claims=n<=7?JSON.stringify({sub:`00000003-0000-4000-8000-${n.toString(16).padStart(12,'0')}`,session_id:`00000004-0000-4000-8000-${n.toString(16).padStart(12,'0')}`}):'';
   await db.exec(`reset role; select set_config('request.jwt.claims','${claims}',false)`);
   const [{r}]=(await db.query(answers)).rows;
   await db.exec('set role erp_api');
   r.tasks_rls=(await db.query('select task_id from erp_private.tasks order by task_id')).rows.map(x=>x.task_id);
   r.assignments_rls=(await db.query('select project_id,staff_id from erp_private.project_assignments order by 1,2')).rows.map(x=>x.project_id+'/'+x.staff_id);
   await db.exec('reset role');
   out[`${uatOn?'uat':'all'}:${n}`]=r;
  }
 }
 return out;
}

test('the single-lookup access helpers answer exactly as before for every role, UAT setting and row',async()=>{
 const db=new PGlite();try{
  await db.exec(schema);await db.exec(previous);await db.exec(data);
  const before=await snapshot(db);
  // The dataset reaches both outcomes of every helper for several roles; an all-false fixture would prove nothing.
  for(const key of ['client','project','task','task_scope','firm']){
   const seen=new Set(Object.values(before).flatMap(r=>r[key]||[]));assert.ok(seen.has(true)&&seen.has(false),key+' has both outcomes');
  }
  assert.ok(before['all:2'].tasks_rls.length>0&&before['all:5'].tasks_rls.length>0&&before['all:5'].tasks_rls.length<before['all:2'].tasks_rls.length,'roles differ');
  await db.exec(next);
  const after=await snapshot(db);
  for(const key of Object.keys(before))assert.deepEqual(after[key],before[key],key);
  // The rules now evaluate their row-independent parts once per statement.
  const policies=(await db.query(`select policyname,qual from pg_policies where policyname in ('tasks_read','assignments_read') order by 1`)).rows;
  assert.match(policies[0].qual,/\(\s*SELECT \(actor\.actor\)?.*staff_id|SELECT \(erp_private\.actor\(\)\)\.staff_id/i);
  assert.match(policies[1].qual,/SELECT erp_private\.is_leader\(\)/i);
 }finally{await db.close();}
});

test('the migration keeps helper ownership rules: definer, fixed search path, API-only execution',()=>{
 for(const fn of ['firm_allowed_as','firm_allowed','client_onboarding_allocated','project_allowed','client_allowed','task_scope','task_allowed']){
  const body=block(next,next.match(new RegExp('create or replace function erp_private\\.'+fn+'\\([^)]*\\)','i'))[0]);
  assert.match(body,/stable security definer set search_path to ''/i,fn);
 }
 assert.match(next,/revoke all on function erp_private\.firm_allowed_as\(uuid,text,uuid\) from public,anon,authenticated,service_role;/);
 assert.match(next,/grant execute on function erp_private\.firm_allowed_as\(uuid,text,uuid\) to erp_api;/);
 assert.doesNotMatch(next,/function erp_private\.actor\(/i,'actor() itself is not changed');
 assert.doesNotMatch(next,/\b(drop|disable|grant select|grant all|bypassrls)\b/i);
});
