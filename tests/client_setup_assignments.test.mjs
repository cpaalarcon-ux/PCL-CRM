import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { clientSetupAssignmentAction } from '../supabase/functions/staff-workspace-v12/client-setup-assignment-actions.ts';

test('allocated setup work can proceed without a project or posted opening TB', async t=>{
 const db=new PGlite(), id=()=>crypto.randomUUID(), firm=id(), actors={};
 t.after(()=>db.close());
 const tx=async(parts,...values)=>(await db.query(parts.reduce((q,s,i)=>q+s+(i<values.length?'$'+(i+1):''),''),values)).rows;
 await db.exec(`create role anon;create role authenticated;create role service_role;
  create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
  create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(new URL('../supabase/migrations/',import.meta.url)).sort()){
  const sql=fs.readFileSync(new URL('../supabase/migrations/'+f,import.meta.url),'utf8');
  await db.exec(sql.replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 }
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${firm},'SETQA','Fictional setup firm')`;
 for(const role of ['PARTNER','MANAGER','ASSISTANT']){
  const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};
  await tx`insert into auth.users values(${a.auth_user_id})`;
  await tx`insert into auth.sessions values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before)
   values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2099-12-31','Active',now()-interval '1 day')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;
  await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${firm},'Assigned')`;
 }
 const client=id(), unrelated=id(), prep=actors.ASSISTANT.staff_id, reviewer=actors.MANAGER.staff_id, partner=actors.PARTNER.staff_id;
 await tx`insert into erp_private.clients(client_id,company_name,kra_pin,primary_sector,branch_location,owner_staff_id)
  values(${client},'Fictional allocated setup','P051000009A','Wholesale & Retail','Nairobi',${partner}),
        (${unrelated},'Fictional excluded setup','P051000010A','Wholesale & Retail','Nairobi',${partner})`;
 for(const cid of [client,unrelated])await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${cid},${firm})`;
 await tx`insert into erp_private.client_team_members(client_id,staff_id,role,assigned_by)
   values(${client},${prep},'PREPARER',${partner}),(${client},${reviewer},'REVIEWER',${partner})`;
 await tx`insert into erp_private.client_onboarding_allocations(client_id,staff_id,allocated_by) values(${client},${prep},${partner})`;
 const call=async(role,p)=>{
  const a=actors[role];
  await db.exec('begin');
  try{
   await tx`select set_config('request.jwt.claims',${JSON.stringify({sub:a.auth_user_id,session_id:a.session})},true)`;
   await db.exec('set local role erp_api');
   const r=await clientSetupAssignmentAction(tx,a,p);
   await db.exec('commit');return r;
  }catch(err){await db.exec('rollback');throw err;}
 };
 const open={action:'client_setup_assignments_open',client_ids:[client],preparer_login:'assistant',reviewer_login:'manager',instructions:'Check the permanent file and submit recorded facts.'};
 await assert.rejects(call('ASSISTANT',open),/Manager or Partner/);
 await assert.rejects(call('PARTNER',{...open,client_ids:[client,unrelated]}),/No assignments were opened/);
 assert.deepEqual((await call('PARTNER',open)).opened,['Fictional allocated setup']);
 assert.deepEqual((await call('PARTNER',open)).already,['Fictional allocated setup']);
 const [work]=(await call('ASSISTANT',{action:'client_setup_assignments_read'})).rows;
 const progress={action:'client_setup_assignment_progress',assignment_id:work.assignment_id,revision:work.revision,note:'Read the permanent file.'};
 assert.equal(work.state,'Prepare');
 await assert.rejects(call('MANAGER',{...progress,step:'submit'}),/named preparer/);
 assert.equal((await call('ASSISTANT',{...progress,step:'submit'})).state,'Review');
 await assert.rejects(call('MANAGER',{...progress,step:'complete'}),/Refresh the list/);
 assert.equal((await call('MANAGER',{...progress,revision:2,step:'complete'})).state,'Complete');
 assert.equal((await tx`select count(*)::int n from erp_private.projects`)[0].n,0);
 assert.equal((await tx`select count(*)::int n from erp_private.ledger_journals`)[0].n,0);
});
