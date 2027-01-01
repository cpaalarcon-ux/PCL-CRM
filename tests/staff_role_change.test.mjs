import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {JSDOM} from 'jsdom';
import {heldAfterSave,showHeldWork} from '../staff-held-work.mjs';
const {heldAfterRoleChange,heldWorkAction}=await import('../supabase/functions/staff-workspace-v12/held-work-actions.ts');
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),G=id(),C1=id(),C2=id(),C3=id(),C4=id(),C5=id(),C6=id(),P2=id(),P3=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const rows=(role,sql,params=[])=>as(role,()=>db.query(sql,params).then(r=>r.rows));
test('a role change goes through; the person keeps their work until they finish it or it is handed over',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'V3QA','Fictional V3 firm'),(${G},'V3QB','Fictional other firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','SUPERVISOR2','ASSISTANT','ASSISTANT2','INTERN','ADMIN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace('2','')};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 const S=actors.ASSISTANT.staff_id,S2=actors.ASSISTANT2.staff_id,M=actors.MANAGER.staff_id,T=id(),T2=id();
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C1},'Fictional held work client',${M})`;
 await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C1},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P2},${C1},${F},'Fictional held work','TAX-COMP',${M})`;
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P2},${S},${F},'ASSISTANT'),(${P2},${M},${F},'MANAGER')`;
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P2},${S},'Fictional held task'),(${T2},${P2},${S},'Fictional started task')`;

 await db.exec('set session_replication_role=replica');
 await tx`update erp_private.projects set status='Active' where project_id=${P2}`;
 await tx`update erp_private.tasks set status='In Progress' where task_id=${T2}`;
 await tx`insert into erp_private.project_schedules(project_id,frequency,pack,starts_on,ends_on,effective_from,assigned_to,reviewer_id,enabled) values(${P2},'Monthly','General','2026-01-01','2026-12-31','2026-01-01',${S},${M},true)`;
 await db.exec('set session_replication_role=origin');
 const old=(await tx`select * from erp_private.staff_members where staff_id=${S}`)[0],after=(role,was,category)=>as(role,a=>heldAfterRoleChange(tx,a,was,category));
 // The change is never stopped: the answer says what the person keeps. An Administrator, who opens no task, gets no count.
 assert.deepEqual(await after('MANAGER',old,'SUPERVISOR'),{tasks:2,schedules:1});
 assert.deepEqual(await after('ADMIN',old,'SUPERVISOR'),{tasks:null,schedules:null});
 assert.equal(await after('MANAGER',old,'ASSISTANT'),null);assert.equal(await after('MANAGER',null,'SUPERVISOR'),null);
 const held=(role,p)=>as(role,a=>heldWorkAction(tx,a,p));
 assert.deepEqual((await held('MANAGER',{action:'task_held_read'})).people,[],'an Assistant is not on the list');
 await tx`update erp_private.staff_members set category_code='SUPERVISOR' where staff_id=${S}`;
 // The work is still theirs, and they can still move it forward.
 assert.equal((await tx`select count(*)::int n from erp_private.tasks where assigned_to=${S}`)[0].n,2);
 assert.deepEqual((await rows('ASSISTANT',"select task_id from erp_private.work_cards('mine','',null,null,'',0)")).map(x=>x.task_id).sort(),[T,T2].sort());
 await as('ASSISTANT',()=>tx`update erp_private.tasks set status='In Progress' where task_id=${T}`);
 assert.equal((await tx`select status from erp_private.tasks where task_id=${T}`)[0].status,'In Progress');
 await as('ASSISTANT',()=>tx`select erp_private.handover_request(${P2}::uuid,${T2}::uuid,'Fictional note: two months are left to do')`);
 assert.equal((await tx`select count(*)::int n from erp_private.task_handovers where requested_by=${S}`)[0].n,1,'they can hand over a task themselves');
 await as('ASSISTANT',()=>tx`update erp_private.tasks set status='Pending' where task_id=${T}`);
 const read=await held('PARTNER',{action:'task_held_read'});
 assert.deepEqual(read.people.map(x=>[x.staff_id,x.tasks,x.started,x.schedules]),[[S,2,1,1]]);assert.deepEqual(read.assistants.map(x=>x.staff_id),[S2]);
 for(const role of ['SUPERVISOR','ASSISTANT2','INTERN'])await assert.rejects(()=>held(role,{action:'task_held_read'}),e=>e.status===403);
 const move={action:'task_held_move',from_staff_id:S,staff_id:S2,reason:'Fictional reason for the handover',schedules:true,tasks:true};
 await assert.rejects(()=>held('ASSISTANT',move),e=>e.status===403);
 await assert.rejects(()=>held('MANAGER',{...move,reason:'short'}),/10 characters/);
 await assert.rejects(()=>held('MANAGER',{...move,staff_id:actors.SUPERVISOR2.staff_id}),/active Assistant/);
 await assert.rejects(()=>held('MANAGER',{...move,from_staff_id:S2,staff_id:S}),/after a role change/);
 const done=await held('MANAGER',move);
 assert.deepEqual(done.moved,{schedules:1,tasks:1});assert.equal(done.more,false);assert.deepEqual(done.held,{tasks:1,schedules:0},'started work stays with the person');
 const [plan]=await tx`select assigned_to,effective_from::text,reviewer_id from erp_private.project_schedules where project_id=${P2}`;
 assert.deepEqual(plan,{assigned_to:S2,effective_from:'2026-01-01',reviewer_id:M},'periods without a task go to the new Assistant');
 assert.deepEqual((await tx`select task_id,assigned_to from erp_private.tasks where task_id in(${T},${T2})`).map(x=>[x.task_id,x.assigned_to]).sort(),[[T,S2],[T2,S]].sort());
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action='HAND_OVER_SCHEDULE'`)[0].n,1);
});

test('the save tells what the person keeps, a Manager hands it over in steps, and a red message does not follow to the next page',async()=>{
 const page=fs.readFileSync(path.join(root,'staff-pilot.mjs'),'utf8');
 assert.match(page,/if\(changed&&earlierError&&\$\('#notice'\)\.textContent===earlierError\)notice\(''\);/);
 assert.match(page,/heldAfterSave\(r\?\.held_work\)/);
 assert.equal(heldAfterSave(null),'');assert.match(heldAfterSave({tasks:2,schedules:1}),/keeps 2 open tasks and 1 work schedule until/);assert.doesNotMatch(heldAfterSave({tasks:null,schedules:null}),/\d/);
 const dom=new JSDOM('<div id="box"></div>'),box=dom.window.document.querySelector('#box'),sent=[],said=[];let save,after;
 const request=async p=>{sent.push(p);return p.action==='task_held_read'?{people:[{staff_id:'s1',full_name:'Fictional Person',staff_number:'PCL9999',tasks:130,started:1,schedules:2}],assistants:[{staff_id:'s2',full_name:'Other Person',staff_number:'PCL9998'}]}:sent.length===2?{moved:{tasks:0,schedules:2},more:true}:{moved:{tasks:129,schedules:0},more:false,held:{tasks:1,schedules:0}};};
 await showHeldWork(box,{request,modal:(t,h,s,a)=>{save=s;after=a;},form:x=>x,select:()=>'',esc:String,notice:m=>said.push(m),nameAndNumber:p=>`${p.full_name.split(' ')[0]} · ${p.staff_number}`});
 assert.match(box.textContent,/Fictional · PCL9999/);assert.match(box.textContent,/130 open tasks and 2 work schedules/);
 box.querySelector('[data-held]').click();
 const values=new Map([['staff_id','s2'],['reason','Fictional reason'],['schedules','on'],['tasks','on']]);
 after(await save({get:k=>values.get(k)??null}));
 assert.equal(sent.length,3,'it goes on until nothing is left to move');assert.equal(said[0],'129 open tasks and 2 work schedules handed over. 1 open task stays with the person.');
});
