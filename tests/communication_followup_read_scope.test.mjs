// Fictional invoker-scoped records: compare the complete task-list payload with
// the prior join, including empty queues and forbidden/archived/completed rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {communicationFollowupAction} from '../supabase/functions/staff-workspace-v12/communication-followup-actions.ts';
const F1='00000000-0000-4000-8000-000000000001',F2='00000000-0000-4000-8000-000000000002';
const oldJoin="    from erp_private.communication_followups f join erp_private.tasks t using(task_id)\n    join erp_private.projects j on j.project_id=t.project_id join erp_private.clients c using(client_id)\n    left join erp_private.task_procedures w using(task_id) left join erp_private.staff_members s on s.staff_id=t.assigned_to";
const newJoin="    from erp_private.communication_followups f\n    cross join lateral (select t.* from erp_private.tasks t where t.task_id=f.task_id offset 0) t\n    cross join lateral (select j.* from erp_private.projects j where j.project_id=t.project_id offset 0) j\n    cross join lateral (select c.* from erp_private.clients c where c.client_id=j.client_id offset 0) c\n    left join lateral (select w.* from erp_private.task_procedures w where w.task_id=t.task_id offset 0) w on true\n    left join lateral (select s.* from erp_private.staff_members s where s.staff_id=t.assigned_to offset 0) s on true";
test('follow-up task reads preserve exact invoker-scoped results for five fictional roles',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   create schema erp_private;
   create table erp_private.clients(client_id text primary key,company_name text,firm_id uuid);
   create table erp_private.projects(project_id text primary key,client_id text,handling_firm_id uuid,status text,deleted_at timestamp);
   create table erp_private.tasks(task_id text primary key,project_id text,task_name text,status text,assigned_to text,due_at timestamptz,redate_needed boolean,deleted_at timestamp);
   create table erp_private.communication_followups(task_id text,project_id text,channel_id text,message_id text);
   create table erp_private.task_procedures(task_id text,stage text,prepared_by text,reviewer_id text);
   create table erp_private.staff_members(staff_id text primary key,full_name text);
   create table erp_private.project_schedules(project_id text,reviewer_id text);
   create function erp_private.discussion_allowed(id text) returns boolean language sql stable as $$ select id <> 'hidden' $$;
   create role fictional_followup_reader;
   grant usage on schema erp_private to fictional_followup_reader;
   grant select on all tables in schema erp_private to fictional_followup_reader;
   alter table erp_private.clients enable row level security;
   create policy client_scope on erp_private.clients for select using (current_setting('test.firm')='ALL' or firm_id::text=current_setting('test.firm'));
   alter table erp_private.projects enable row level security;
   create policy project_scope on erp_private.projects for select using (current_setting('test.firm')='ALL' or handling_firm_id::text=current_setting('test.firm'));
   alter table erp_private.tasks enable row level security;
   create policy task_scope on erp_private.tasks for select using (exists(select 1 from erp_private.projects p where p.project_id=tasks.project_id) and (current_setting('test.role') not in ('ASSISTANT','INTERN') or assigned_to=current_setting('test.staff')));
   alter table erp_private.communication_followups enable row level security;
   create policy followup_scope on erp_private.communication_followups for select using (exists(select 1 from erp_private.projects p where p.project_id=communication_followups.project_id));
   insert into erp_private.clients values ('C1','Fictional One','${F1}'),('C2','Fictional Two','${F2}');
   insert into erp_private.projects values ('P1','C1','${F1}','Active',null),('P2','C2','${F2}','Active',null),('P3','C1','${F1}','Archived',null),('P4','C1','${F1}','Active',now());
   insert into erp_private.staff_members select r,'Fictional '||r from unnest(array['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']) r;
   insert into erp_private.tasks select r,'P1','Assigned '||r,'Waiting on client',r,now()+interval '1 day',false,null from unnest(array['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']) r;
   insert into erp_private.tasks values
     ('review','P1','Review','In Review','ASSISTANT',now()-interval '1 day',false,null),
     ('redate','P1','Redate','Waiting on client','MANAGER',null,true,null),
     ('foreign','P2','Foreign','Pending','MANAGER',now(),false,null),
     ('complete','P1','Complete','Completed','MANAGER',now(),false,null),
     ('archive','P3','Archive','Pending','MANAGER',now(),false,null),
     ('deleted_project','P4','Deleted project','Pending','MANAGER',now(),false,null),
     ('deleted','P1','Deleted task','Pending','MANAGER',now(),false,now());
   insert into erp_private.tasks select 'unlinked'||n,'P1','Unlinked '||n,'Pending','MANAGER',now(),false,null from generate_series(1,1800) n;
   insert into erp_private.communication_followups select task_id,project_id,case when task_id='redate' then 'hidden' else 'visible' end,'msg-'||task_id from erp_private.tasks where task_id not like 'unlinked%';
   insert into erp_private.communication_followups values(null,'P1','visible','request');
   insert into erp_private.task_procedures values('review','Pending supervisor review','ASSISTANT','SUPERVISOR');
   insert into erp_private.project_schedules values('P1','SUPERVISOR'),('P1','SUPERVISOR');
  `);
  for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']){
   await db.exec(`reset role; select set_config('test.firm','${role==='PARTNER'?'ALL':F1}',false); select set_config('test.role','${role}',false); select set_config('test.staff','${role}',false); set role fictional_followup_reader; begin;`);
   const actor={category_code:role,staff_id:role};
   const run=async()=>{throw Error('List must not write');};
   const read=legacy=>async(parts,...values)=>{
    const sql=parts.reduce((q,part,i)=>q+(i?'$'+i:'')+part,'');
    if(!sql.includes("select 'task' kind"))return []; // unchanged other three list branches
    assert.ok(sql.includes(newJoin));
    return (await db.query(legacy?sql.replace(newJoin,oldJoin):sql,values)).rows;
   };
   for(const allowDiscuss of [true,false])for(const firm of [null,F1]){
    const can=async action=>action==='discussion_messages'?allowDiscuss:action==='task_types_list';
    const payload={action:'communication_followup_list',firm_id:firm};
    const original=await communicationFollowupAction(read(true),actor,payload,run,can);
    const actual=await communicationFollowupAction(read(false),actor,payload,run,can);
    assert.deepEqual(actual,original,role+' complete ordered payload');
    assert.ok(actual.items.some(x=>x.id===role),role+' own task retained');
    assert.ok(!actual.items.some(x=>['complete','archive','deleted','deleted_project'].includes(x.id)));
    assert.ok(actual.items.every(x=>!x.id.startsWith('unlinked')));
    if(role!=='PARTNER'||firm)assert.ok(!actual.items.some(x=>x.id==='foreign'));
    if(!allowDiscuss)assert.ok(actual.items.every(x=>x.message_id===null&&x.channel_id===null));
    if(role==='MANAGER')assert.equal(actual.items.find(x=>x.id==='redate').message_id,null);
   }
   const denied=await communicationFollowupAction(()=>{throw Error('Denied list branches must not read');},actor,{action:'communication_followup_list'},run,async()=>false);
   assert.deepEqual(denied,{items:[]});
   await db.exec('rollback; reset role');
  }
  await db.exec('delete from erp_private.communication_followups');
  await db.exec(`select set_config('test.firm','${F1}',false); select set_config('test.role','MANAGER',false); select set_config('test.staff','MANAGER',false); set role fictional_followup_reader;`);
  const actor={category_code:'MANAGER',staff_id:'MANAGER'};
  const result=await communicationFollowupAction(async(parts,...values)=>{
   const sql=parts.reduce((q,part,i)=>q+(i?'$'+i:'')+part,'');
   if(!sql.includes("select 'task' kind"))return [];
   return (await db.query(sql,values)).rows;
  },actor,{action:'communication_followup_list'},async()=>{},async action=>action==='task_types_list');
  assert.deepEqual(result,{items:[]});
 }finally{await db.close();}
});
