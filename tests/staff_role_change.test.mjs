import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const {checkRoleChange}=await import('../supabase/functions/staff-workspace-v12/staff-role-change.ts');
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),G=id(),C1=id(),C2=id(),C3=id(),C4=id(),C5=id(),C6=id(),P2=id(),P3=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const rows=(role,sql,params=[])=>as(role,()=>db.query(sql,params).then(r=>r.rows));
test('an Assistant who still holds work changes role only after a clear yes',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'V3QA','Fictional V3 firm'),(${G},'V3QB','Fictional other firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','SUPERVISOR2','ASSISTANT','ASSISTANT2','INTERN','ADMIN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace('2','')};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 const S=actors.ASSISTANT.staff_id,M=actors.MANAGER.staff_id,T=id();
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C1},'Fictional held work client',${M})`;
 await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C1},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P2},${C1},${F},'Fictional held work','TAX-COMP',${M})`;
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P2},${S},${F},'ASSISTANT'),(${P2},${M},${F},'MANAGER')`;
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P2},${S},'Fictional held task')`;
 const person=async name=>(await tx`select * from erp_private.staff_members where staff_id=${actors[name].staff_id}`)[0];
 const change=async(role,name,category,confirmed=false)=>{const old=await person(name);return as(role,a=>checkRoleChange(tx,a,old,category,confirmed));};
 for(const role of ['MANAGER','PARTNER'])await assert.rejects(()=>change(role,'ASSISTANT','SUPERVISOR'),e=>e.status===409&&/still holds 1 open task\. /.test(e.message));
 await assert.rejects(()=>change('ADMIN','ASSISTANT','SUPERVISOR'),e=>e.status===409&&/may still hold/.test(e.message)&&!/\d/.test(e.message));
 await change('MANAGER','ASSISTANT','SUPERVISOR',true);await change('ADMIN','ASSISTANT','SUPERVISOR',true);
 // The same role, another role's change and a new person need no yes.
 await change('MANAGER','ASSISTANT','ASSISTANT');await change('PARTNER','SUPERVISOR','MANAGER');await change('MANAGER','ASSISTANT2','SUPERVISOR');
 await as('MANAGER',a=>checkRoleChange(tx,a,null,'SUPERVISOR',false));
 await db.exec('set session_replication_role=replica');
 await tx`update erp_private.tasks set status='Completed' where task_id=${T}`;
 await tx`insert into erp_private.project_schedules(project_id,frequency,pack,starts_on,ends_on,effective_from,assigned_to,reviewer_id,enabled) values(${P2},'Monthly','General','2026-01-01','2026-12-31','2026-01-01',${S},${M},true)`;
 await db.exec('set session_replication_role=origin');
 await assert.rejects(()=>change('MANAGER','ASSISTANT','SUPERVISOR'),/still holds 1 work schedule\. /);
 await tx`update erp_private.project_schedules set enabled=false where project_id=${P2}`;
 await change('MANAGER','ASSISTANT','SUPERVISOR');
});

test('the save checks the role first, the form offers the tick for an Assistant only, and a red message does not follow to the next page',()=>{
 const read=f=>fs.readFileSync(path.join(root,f),'utf8'),server=read('supabase/functions/staff-workspace-v12/index.ts'),page=read('staff-pilot.mjs');
 const save=server.slice(server.indexOf("if(p.action==='staff_save')"),server.indexOf("if(p.action==='staff_disable')"));
 assert.ok(save.indexOf('checkRoleChange(tx,a,old,values.category_code,p.role_change_confirm===true)')<save.indexOf('update erp_private.staff_members'));
 assert.match(page,/s\.staff_id&&s\.category_code==='ASSISTANT'\?'<label class="check full"><input type="checkbox" name="role_change_confirm">/);
 assert.match(page,/role_change_confirm:f\.get\('role_change_confirm'\)==='on'/);
 assert.match(page,/if\(changed&&earlierError&&\$\('#notice'\)\.textContent===earlierError\)notice\(''\);/);
});
