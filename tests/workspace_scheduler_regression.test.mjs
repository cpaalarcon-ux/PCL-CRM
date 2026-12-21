import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const migration=fs.readFileSync(new URL('../supabase/migrations/20270110100001_workspace_scheduler_safe_escalation.sql',import.meta.url),'utf8');
test('workspace and archive jobs acquire the same first lock and order projects',()=>{
 for(const body of migration.split('CREATE OR REPLACE FUNCTION').slice(1)){
  assert.match(body,/BEGIN\s+PERFORM pg_catalog\.pg_advisory_xact_lock\(pg_catalog\.hashtextextended\('erp_private:workspace-maintenance:v1',0\)\)/);
  assert.match(body,/ORDER BY (?:ps\.)?project_id/);
 }
});
test('fictional scheduler escalates once without reassigning the Assistant or changing blockers',async()=>{
 const db=new PGlite();
 try{
 await db.exec(`
 create schema erp_private;
 create table erp_private.projects(project_id uuid primary key,client_id uuid,handling_firm_id uuid,status text,deleted_at timestamptz,client_hold text,tax_master boolean);
 create table erp_private.clients(client_id uuid primary key,deleted_at timestamptz,service_status text,record_status text);
 create table erp_private.project_schedules(project_id uuid,enabled boolean,deleted_at timestamptz,reviewer_id uuid);
 create table erp_private.staff_members(staff_id uuid primary key,access_status text,deleted_at timestamptz,category_code text,contract_end_date date);
 create table erp_private.staff_firm_access(staff_id uuid,firm_id uuid,deleted_at timestamptz);
 create table erp_private.tasks(task_id uuid primary key,task_name text,project_id uuid,assigned_to uuid,due_at timestamptz,status text,client_hold text,redate_needed boolean,requires_document boolean,deleted_at timestamptz,blocked_reason text);
 create table erp_private.documents(task_id uuid,deleted_at timestamptz);
 create table erp_private.notifications(recipient_id uuid,task_id uuid,message text,event_key text unique);
 create table erp_private.task_events(task_id uuid,event_type text,from_staff_id uuid,to_staff_id uuid,reason text);
 create table erp_private.maintenance_calls(seq bigint generated always as identity,kind text,project_id uuid);
 create function erp_private.client_is_active(uuid) returns boolean language sql as $$select true$$;
 create function erp_private.generate_project_tasks(uuid) returns integer language plpgsql as $$begin insert into erp_private.maintenance_calls(kind,project_id) values('generate',$1); return 1; end$$;
 create function erp_private.archive_closed_periods(uuid) returns void language plpgsql as $$begin insert into erp_private.maintenance_calls(kind,project_id) values('archive',$1); end$$;
 create function erp_private.fixture_assignee_guard() returns trigger language plpgsql as $$begin if not exists(select 1 from erp_private.staff_members where staff_id=new.assigned_to and category_code='ASSISTANT') then raise exception 'Only an Assistant may own a task'; end if; return new; end$$;
 create trigger fixture_assignee_guard before update of assigned_to on erp_private.tasks for each row execute function erp_private.fixture_assignee_guard();
 insert into erp_private.clients values ('00000000-0000-4000-8000-000000000001',null,'Active','Active');
 insert into erp_private.projects values
 ('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','Active',null,null,true),
 ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','Active',null,null,true);
 insert into erp_private.staff_members values
 ('00000000-0000-4000-8000-000000000003','Active',null,'ASSISTANT',null),
 ('00000000-0000-4000-8000-000000000004','Active',null,'MANAGER',null);
 insert into erp_private.staff_firm_access values ('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000002',null);
 insert into erp_private.project_schedules select project_id,true,null,'00000000-0000-4000-8000-000000000004' from erp_private.projects;
 insert into erp_private.tasks
 select ('00000000-0000-4000-8000-0000000000'||i)::uuid,'Fictional task '||i,'00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000003',now()-interval '1 day',
 case when i=23 then 'Completed' else 'Blocked' end,case when i=24 then 'Held' else null end,false,true,null,'existing blocker'
 from generate_series(21,24) i;
 insert into erp_private.documents values ('00000000-0000-4000-8000-000000000022',null);
 `);
 await assert.rejects(db.exec("update erp_private.tasks set assigned_to='00000000-0000-4000-8000-000000000004'"),/Only an Assistant/);
 await db.exec(migration);
 const first=await db.query('select erp_private.run_workspace_scheduler() as result');
 assert.deepEqual(first.rows[0].result,{generated:2,escalated:1});
 const second=await db.query('select erp_private.run_workspace_scheduler() as result');
 assert.deepEqual(second.rows[0].result,{generated:2,escalated:0});
 const events=await db.query("select * from erp_private.task_events");
 assert.equal(events.rows.length,1);
 assert.equal(events.rows[0].task_id,'00000000-0000-4000-8000-000000000021');
 assert.equal(events.rows[0].to_staff_id,'00000000-0000-4000-8000-000000000004');
 const notifications=await db.query("select * from erp_private.notifications where event_key like 'missing-document:%'");
 assert.equal(notifications.rows.length,1);
 const tasks=await db.query("select assigned_to,status,blocked_reason from erp_private.tasks where task_id='00000000-0000-4000-8000-000000000021'");
 assert.deepEqual(tasks.rows[0],{assigned_to:'00000000-0000-4000-8000-000000000003',status:'Blocked',blocked_reason:'existing blocker'});
 await db.exec('select erp_private.period_archive_tick()');
 const calls=await db.query('select kind,right(project_id::text,2) as project from erp_private.maintenance_calls order by seq');
 assert.deepEqual(calls.rows.map(x=>x.kind+':'+x.project),['generate:11','generate:12','generate:11','generate:12','generate:11','archive:11','generate:12','archive:12']);
 }finally{await db.close()}
});
