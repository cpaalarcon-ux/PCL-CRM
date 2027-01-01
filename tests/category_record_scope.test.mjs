import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {clientOnboardingAllocationAction}=await import('../supabase/functions/staff-workspace-v12/client-onboarding-allocation-actions.ts');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),G=id(),C1=id(),C2=id(),C3=id(),C4=id(),C5=id(),C6=id(),P2=id(),P3=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const ax=(role,p)=>as(role,a=>clientOnboardingAllocationAction(tx,a,p));
const rows=(role,sql,params=[])=>as(role,()=>db.query(sql,params).then(r=>r.rows));
const sees=async(role,c)=>(await rows(role,'select count(*)::int n from erp_private.clients where client_id=$1',[c]))[0].n===1;
const allowed=async(role,c)=>(await rows(role,'select erp_private.client_allowed($1::uuid) ok',[c]))[0].ok===true;
test('record scope by category: who reaches which client, project and task, and who can change them',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'V3QA','Fictional V3 firm'),(${G},'V3QB','Fictional other firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','SUPERVISOR2','ASSISTANT','ASSISTANT2','INTERN','ADMIN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace('2','')};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}

 for(const [c,name,firm] of [[C1,'RS Fictional Owned',F],[C2,'RS Fictional Assigned',F],[C3,'RS Fictional Allocated',F],[C4,'RS Fictional Firm Only',F],[C5,'RS Fictional Other Firm',G],[C6,'RS Fictional Unlinked',F]]){await tx`insert into erp_private.clients(client_id,company_name,legal_entity_type,owner_staff_id) values(${c},${name},'Limited company',${c===C1?actors.ASSISTANT.staff_id:null})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${firm})`;}
 const S=actors.SUPERVISOR.staff_id,A=actors.ASSISTANT.staff_id,M=actors.MANAGER.staff_id;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P2},${C2},${F},'RS assigned project','TAX-COMP',${M})`;
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P2},${S},${F},'SUPERVISOR'),(${P2},${A},${F},'ASSISTANT'),(${P2},${M},${F},'MANAGER')`;
 const T2=(await tx`insert into erp_private.tasks(project_id,assigned_to,task_name) values(${P2},${A},'RS assistant task') returning task_id`)[0].task_id;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P3},${C4},${F},'RS firm-only project','TAX-COMP',${M})`;
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P3},${M},${F},'MANAGER'),(${P3},${actors.ASSISTANT2.staff_id},${F},'ASSISTANT')`;
 await tx`insert into erp_private.tasks(project_id,assigned_to,task_name) values(${P3},${actors.ASSISTANT2.staff_id},'RS second assistant task')`;
 await ax('MANAGER',{action:'client_onboarding_alloc_assign',staff_id:S,client_ids:[C3],note:'Fictional RS allocation'});
 const ids={C1,C2,C3,C4,C5,C6};
 const reach=async role=>{const out={};for(const [k,c] of Object.entries(ids))out[k]=await sees(role,c);return out;};
 const projects=async role=>(await rows(role,'select project_id from erp_private.projects')).map(r=>r.project_id);
 const tasks=async role=>(await rows(role,'select task_id from erp_private.tasks')).length;

 // Partner: every client and project, in every firm.
 assert.deepEqual(await reach('PARTNER'),{C1:true,C2:true,C3:true,C4:true,C5:true,C6:true});
 assert.equal((await projects('PARTNER')).length,2);
 // Manager: every client and project of the firms they work in; nothing in another firm.
 assert.deepEqual(await reach('MANAGER'),{C1:true,C2:true,C3:true,C4:true,C5:false,C6:true});
 assert.equal((await projects('MANAGER')).length,2);
 // Supervisor: only the projects they are assigned to with their tasks, the clients of those projects, and onboarding allocations (decision of 30 Dec 2026).
 assert.deepEqual(await reach('SUPERVISOR'),{C1:false,C2:true,C3:true,C4:false,C5:false,C6:false},'a Supervisor reaches the clients of their projects and allocated clients');
 assert.deepEqual(await projects('SUPERVISOR'),[P2],'not the rest of their firm');
 assert.equal(await tasks('SUPERVISOR'),1,'and only the tasks inside that project');
 assert.equal(await allowed('SUPERVISOR',C4),false);
 // A second Supervisor in the same firm with no assignment sees no project or task.
 assert.deepEqual(await projects('SUPERVISOR2'),[]);assert.equal(await tasks('SUPERVISOR2'),0);
 assert.deepEqual(await reach('SUPERVISOR2'),{C1:false,C2:false,C3:false,C4:false,C5:false,C6:false});
 // The Work page lists read tasks directly and keep the same limit, in every list and for every category.
 const cards=async role=>{const out={};for(const tab of ['team','unassigned','approvals','mine'])out[tab]=(await rows(role,`select project_id from erp_private.work_cards($1,'',null,null,'',0)`,[tab])).map(x=>x.project_id).sort();return out;};
 await db.exec('set session_replication_role=replica');
 await tx`update erp_private.projects set status='Active' where project_id in(${P2},${P3})`;
 await db.exec('set session_replication_role=origin');
 assert.deepEqual((await cards('MANAGER')).team,[P2,P3].sort());assert.deepEqual((await cards('PARTNER')).team,[P2,P3].sort());
 assert.deepEqual((await cards('SUPERVISOR')).team,[P2]);assert.deepEqual((await cards('SUPERVISOR2')).team,[]);
 for(const role of ['ASSISTANT','INTERN','ADMIN'])assert.deepEqual((await cards(role)).team,[],role);
 // The one-row check, the list check and the row rules agree for every category and project.
 for(const role of Object.keys(actors))for(const p of [P2,P3]){
  const [x]=await rows(role,'select erp_private.project_allowed($1::uuid) one,$1::uuid=any(erp_private.my_allowed_project_ids()) listed',[p]);
  assert.equal(x.one,x.listed,role+' list check');assert.equal(x.one,(await projects(role)).includes(p),role+' row rule');
 }
 // A Supervisor who is not on the project cannot be named as its reviewer, because they could not open the work.
 const {procedureAction}=await import('../supabase/functions/staff-workspace-v12/procedure-actions.ts');
 await tx`insert into erp_private.task_procedures(task_id,project_id) values(${T2},${P2}) on conflict do nothing`;
 const setup=async reviewer=>as('MANAGER',async a=>procedureAction(tx,a,{action:'procedure_action',operation:'setup',task_id:T2,profile:'Service deliverable',reviewer_id:reviewer,message:'Fictional setup',revision:String((await tx`select revision from erp_private.task_procedures where task_id=${T2}`)[0].revision)}));
 await assert.rejects(()=>setup(actors.SUPERVISOR2.staff_id),/not on the project team/);
 // A handover note goes to the Supervisors of that project only.
 await as('ASSISTANT',()=>tx`select erp_private.handover_request(${P2}::uuid,null,'Fictional handover note for the project')`);
 const told=(await tx`select recipient_id from erp_private.notifications where message like 'Handover requested%'`).map(x=>x.recipient_id);
 assert.ok(told.includes(S)&&told.includes(M));assert.equal(told.includes(actors.SUPERVISOR2.staff_id),false);
 // The handover list, the choice of colleague, the decision and a direct move follow the same projects.
 await as('ASSISTANT2',()=>tx`select erp_private.handover_request(${P3}::uuid,null,'Fictional handover note for the other project')`);
 const held=(await tx`select handover_id,project_id from erp_private.task_handovers`),other=held.find(h=>h.project_id===P3).handover_id;
 const queue=async role=>(await rows(role,'select project_id from erp_private.handover_queue()')).map(x=>x.project_id).sort();
 assert.deepEqual(await queue('MANAGER'),[P2,P3].sort());assert.deepEqual(await queue('SUPERVISOR'),[P2]);assert.deepEqual(await queue('SUPERVISOR2'),[]);
 const names=async(role,p)=>(await rows(role,'select * from erp_private.handover_candidates($1::uuid,null)',[p])).length;
 assert.ok(await names('SUPERVISOR',P2)>0);assert.equal(await names('SUPERVISOR',P3),0);assert.ok(await names('MANAGER',P3)>0);
 await assert.rejects(()=>as('SUPERVISOR',()=>tx`select erp_private.handover_decide(${other}::uuid,'Declined',null,'Fictional decision note')`),/Handover unavailable/);
 await assert.rejects(()=>as('SUPERVISOR',()=>tx`select erp_private.handover_reallocate(${P3}::uuid,null,${actors.ASSISTANT2.staff_id}::uuid,${A}::uuid,'Fictional reason for the move')`),/Project unavailable/);
 // Assistant: the client they own and the project they are assigned to; never the rest of the firm.
 assert.deepEqual(await reach('ASSISTANT'),{C1:true,C2:true,C3:false,C4:false,C5:false,C6:false});
 assert.deepEqual(await projects('ASSISTANT'),[P2]);
 assert.equal(await tasks('ASSISTANT'),1);
 // Intern: no client or project record at all.
 assert.deepEqual(await reach('INTERN'),{C1:false,C2:false,C3:false,C4:false,C5:false,C6:false});
 assert.deepEqual(await projects('INTERN'),[]);
 // System Administrator: no client, project or task record.
 assert.deepEqual(await reach('ADMIN'),{C1:false,C2:false,C3:false,C4:false,C5:false,C6:false});
 assert.deepEqual(await projects('ADMIN'),[]);
 assert.equal(await tasks('ADMIN'),0);

 // Restricted actions at the database: a Supervisor still cannot change a client or a project directly.
 for(const role of ['SUPERVISOR','ASSISTANT','INTERN','ADMIN']){
  const upd=await rows(role,`update erp_private.clients set company_name='Fictional Changed' where client_id=$1 returning client_id`,[C2]);assert.equal(upd.length,0,`${role} cannot edit a client directly`);
 }
 assert.equal((await tx`select company_name from erp_private.clients where client_id=${C2}`)[0].company_name,'RS Fictional Assigned');
 // Supervisors can be allocated and unallocated, and the reach follows.
 await ax('MANAGER',{action:'client_onboarding_alloc_remove',staff_id:S,client_ids:[C3],reason:'Fictional RS end of allocation'});
 assert.equal(await sees('SUPERVISOR',C3),false,'ending the allocation ends the Supervisor access');
 assert.equal(await sees('SUPERVISOR',C2),true,'the project assignment is untouched');
 await tx`update erp_private.project_assignments set deleted_at=now() where project_id=${P2} and staff_id=${S}`;
 assert.deepEqual(await reach('SUPERVISOR'),{C1:false,C2:false,C3:false,C4:false,C5:false,C6:false},'with no assignment and no allocation a Supervisor reaches nothing');
 assert.deepEqual(await projects('SUPERVISOR'),[]);
 // Whoever creates a project owns it, so a Supervisor can finish setting up a project they created.
 await tx`update erp_private.projects set owner_staff_id=${actors.SUPERVISOR2.staff_id} where project_id=${P3}`;
 assert.deepEqual(await projects('SUPERVISOR2'),[P3]);assert.equal(await tasks('SUPERVISOR2'),1);
 await tx`update erp_private.projects set owner_staff_id=${M} where project_id=${P3}`;assert.deepEqual(await projects('SUPERVISOR2'),[]);
 await ax('PARTNER',{action:'client_onboarding_alloc_assign',staff_id:S,client_ids:[C4,C6],note:'Fictional RS reallocation'});
 assert.deepEqual(await reach('SUPERVISOR'),{C1:false,C2:false,C3:false,C4:true,C5:false,C6:true});
 assert.deepEqual(await projects('SUPERVISOR'),[],'an onboarding allocation opens the client, not its projects');
});
