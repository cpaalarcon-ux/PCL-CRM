import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readWorkspaceLanding} from '../supabase/functions/staff-workspace-v12/workspace-read.ts';

const F1='00000000-0000-4000-8000-000000000001',F2='00000000-0000-4000-8000-000000000002';
const roles=['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN'];
const base={uat_client_scope:true,denied_areas:[],denied_rights:[],firms:[{firm_id:F1,firm_code:'F1'},{firm_id:F2,firm_code:'F2'}]};
const legacyParents='join erp_private.projects p using(project_id)\n   join erp_private.clients c using(client_id)\n   where p.deleted_at is null and c.deleted_at is null\n     and ($2::uuid is null or p.handling_firm_id=$3::uuid)';
test('My Work bounded distinct parent lookups preserve five-role invoker-visible ordered payloads and counts',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   create schema erp_private;
   create table erp_private.clients(client_id text primary key,firm_id uuid,deleted_at timestamptz);
   create table erp_private.projects(project_id text primary key,client_id text references erp_private.clients,handling_firm_id uuid,project_name text,status text,deleted_at timestamptz);
   create table erp_private.tasks(task_id text primary key,task_name text,status text,due_at timestamptz,project_id text references erp_private.projects,assigned_to text,deleted_at timestamptz);
   create role fictional_landing_reader;
   grant usage on schema erp_private to fictional_landing_reader;
   grant select on all tables in schema erp_private to fictional_landing_reader;
   alter table erp_private.clients enable row level security;
   create policy client_scope on erp_private.clients for select using (client_id <> 'hidden' and (current_setting('test.firm')='ALL' or firm_id::text=current_setting('test.firm')));
   alter table erp_private.projects enable row level security;
   create policy project_scope on erp_private.projects for select using (current_setting('test.firm')='ALL' or handling_firm_id::text=current_setting('test.firm'));
   alter table erp_private.tasks enable row level security;
   create policy task_scope on erp_private.tasks for select using (assigned_to=current_setting('test.staff') and exists(select 1 from erp_private.projects p where p.project_id=tasks.project_id));
   insert into erp_private.clients values ('C1','${F1}',null),('C2','${F2}',null),('hidden','${F1}',null),('deleted','${F1}',now());
   insert into erp_private.projects values
    ('P1','C1','${F1}','Fictional One','Active',null),
    ('P2','C1','${F1}','Fictional Two','Active',null),
    ('P3','C2','${F2}','Fictional Foreign','Active',null),
    ('P4','hidden','${F1}','Hidden client','Active',null),
    ('P5','C1','${F1}','Deleted project','Active',now()),
    ('P6','deleted','${F1}','Deleted client','Active',null),
    ('P7','C1','${F1}','Archived but not deleted','Archived',null);
   insert into erp_private.tasks
    select r||'-'||n,'Assigned '||r||' '||n,case n when 2 then 'Returned' when 3 then 'Blocked' when 4 then 'Pending manager' when 5 then 'In Review' else 'Open' end,
      case when n=1 then now()-interval '1 day' when n=6 then null else now()+interval '1 day' end,
      case when n%2=0 then 'P1' else 'P2' end,r,null
    from unnest(array['PARTNER','MANAGER','SUPERVISOR','ASSISTANT']) r cross join generate_series(1,101) n;
   insert into erp_private.tasks select r||'-'||x.task_id,x.task_id,x.status,now()-interval '2 days',x.project_id,r,case when x.task_id='deleted_task' then now() end
   from unnest(array['PARTNER','MANAGER','SUPERVISOR','ASSISTANT']) r cross join
    (values ('foreign','Open','P3'),('hidden_client','Open','P4'),('deleted_project','Open','P5'),('deleted_client','Open','P6'),('archived','Open','P7'),
      ('completed','Completed','P1'),('cancelled','Cancelled','P1'),('deleted_task','Open','P1')) x(task_id,status,project_id);
  `);
  const read=legacy=>async(parts,...values)=>{
   const sql=parts.reduce((q,part,i)=>q+(i?'$'+i:'')+part,'');
   if(values[0]==='INTERN'){
    assert.equal(values.length,1,'Intern landing uses only authenticated staff identity');
    assert.match(sql,/from erp_private\.tasks where assigned_to=\$1/);
    assert.doesNotMatch(sql,/erp_private\.(clients|projects)/);
    return (await db.query(sql,values)).rows;
   }
   assert.match(sql,/project_ids as materialized/);
   assert.match(sql,/client_ids as materialized/);
   assert.match(sql,/p\.project_id=x\.project_id[\s\S]*?offset 0/);
   assert.match(sql,/c\.client_id=x\.client_id[\s\S]*?offset 0/);
   assert.equal(values.length,3);
   const original=sql.replace(/, project_ids as materialized \([\s\S]*?\n   \)\n   select t\.task_id/,'\n   select t.task_id')
    .replace('join visible_projects p using(project_id)\n   join visible_clients c using(client_id)',legacyParents);
   assert.doesNotMatch(original,/visible_projects|visible_clients/);
   return (await db.query(legacy?original:sql,values)).rows;
  };
  for(const role of roles){
   const actor={staff_id:role,category_code:role,login_id:'fictional-'+role,full_name:'Fictional '+role};
   for(const visible of ['ALL',F1,F2]){
    await db.exec(`reset role; select set_config('test.staff','${role}',false); select set_config('test.firm','${visible}',false); set role fictional_landing_reader; begin;`);
    for(const firm of [undefined,F1,F2]){
     const previous=await readWorkspaceLanding(read(true),actor,firm,base);
     const actual=await readWorkspaceLanding(read(false),actor,firm,base);
     assert.deepEqual(actual,previous,role+' scope '+visible+' filter '+firm);
     if(actual.my_work){
      const rows=actual.my_work.tasks;
      assert.ok(rows.length<=5);
      assert.ok(rows.every(x=>!/(hidden_client|deleted_project|deleted_client|completed|cancelled|deleted_task)$/.test(x.task_id)));
      if(visible===F1||firm===F1)assert.ok(rows.every(x=>!x.task_id.endsWith('-foreign')));
      if(role==='INTERN')assert.deepEqual(actual.my_work,{open_count:0,overdue_count:0,tasks:[]});
      if(role!=='INTERN'&&visible===F1&&firm===F1){assert.equal(actual.my_work.open_count,102);assert.equal(actual.my_work.overdue_count,2);}
     }
    }
    const deferred=await readWorkspaceLanding(()=>{throw Error('Deferred My Work must not query');},actor,undefined,base,true);
    assert.equal(deferred.my_work,null);
    const denied=await readWorkspaceLanding(()=>{throw Error('Denied My Work must not query');},actor,undefined,{...base,denied_rights:['task.view']},false);
    assert.equal(denied.my_work,null);
    await db.exec('rollback; reset role;');
   }
  }
 }finally{await db.close();}
});
