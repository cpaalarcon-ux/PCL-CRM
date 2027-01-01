import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {serviceTemplateAction,releaseWaiting}=await import('../supabase/functions/staff-workspace-v12/service-template-actions.ts');
const R=await import('../supabase/functions/staff-workspace-v12/template-editor-rules.mjs'),{planTasks,prerequisites}=await import('../supabase/functions/staff-workspace-v12/engagement-setup-rules.mjs');
const {projectRegisterAction}=await import('../supabase/functions/staff-workspace-v12/project-register-actions.ts'),{WORK_GROUPS}=await import('../supabase/functions/staff-workspace-v12/work-groups.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),D=id(),T=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const st=(role,p)=>as(role,a=>serviceTemplateAction(tx,a,p));
test('every service has a template; a draft is written and changed, approved by someone else; the three kinds of date and the order of tasks reach the tasks',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await db.exec('alter table erp_private.tasks disable trigger task_assignee_guard;alter table erp_private.project_schedules disable trigger schedule_assignee_guard;'); // fixture: this suite is not about who holds tasks; the assignment rule is tested in assistant_only_assignment.test.mjs
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'V3QA','Fictional V3 firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,legal_entity_type) values(${C},'Fictional V3 client',${actors.ASSISTANT.staff_id},'Limited company')`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 {const a=actors.PARTNER2={staff_id:id(),auth_user_id:id(),session:id(),category_code:'PARTNER'};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},'PARTNER2','partner2','Fictional PARTNER2','PARTNER','Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional V3 project','ADV-PLAN',${actors.MANAGER.staff_id})`;
 await tx`update erp_private.clients set legal_structure='Limited Company',legal_subtype='Private Limited Company',entity_evidence='Certificate of incorporation CR-12345',year_end_month=12,year_end_day=31 where client_id=${C}`;
 const list=async(role='MANAGER')=>await st(role,{action:'service_template_list'});
 let x=await list();
 // Every service of the catalogue has a template, all are drafts, none is approved by the migration, and each passes the rules of the editor.
 const codes=(await tx`select service_code from erp_private.services where is_active order by service_code`).map(r=>r.service_code);assert.equal(codes.length,35);
 const own=new Map(x.templates.filter(t=>t.template_code===t.services[0].service_code).map(t=>[t.template_code,t]));
 assert.deepEqual(codes.filter(c=>!own.has(c)).sort(),['ACC-BOOK','ACC-PAY','AUD-STAT','TAX-COMP'],'these four keep the template they have');
 assert.ok(x.templates.every(t=>t.status==='Draft'));
 const groups=x.groups,services=x.services;
 for(const t of own.values()){
  const v=R.templateFields({name:t.name,description:t.description,service_group:t.service_group,services:t.services.map(s=>s.service_code),tasks:t.tasks},{groups,services});assert.equal(v.problem,undefined,t.template_code+': '+v.problem);
  assert.ok(t.tasks.every(k=>k.date_type==='Internal target'),'no legal date is assumed');
  const plan=planTasks({code:t.template_code,tasks:t.tasks,period:{start:'2027-01-01',end:'2027-12-31'},facts:{obligations:new Set(),licences:new Set()},exclusions:[],actorCategory:'MANAGER'});assert.deepEqual(plan.problems,[]);assert.ok(plan.create.length>=t.tasks.length);
  const made=plan.create.map((c,i)=>({...c,task_id:String(i)})),due=new Map(made.map(c=>[c.task_id,c.due_on]));for(const l of prerequisites(made))assert.ok(due.get(l.requires_task_id)<=due.get(l.task_id),t.template_code+': nothing is due before what it waits for');
 }
 // A restricted service stays a draft for everyone.
 for(const c of ['RST-ATT','RST-DER','RST-INS','RST-SUS','RST-TRU'])await assert.rejects(()=>st('PARTNER',{action:'service_template_approve',template_id:own.get(c).template_id,revision:String(own.get(c).revision)}),/stays a draft/);

 // Writing one by hand: a Manager writes it, and someone else approves it.
 const task=(task_name,o={})=>({task_name,stage:'Execution',recurrence:'Once',due_basis:'Start',due_days:10,...o});
 const good={template_code:'qa-plan',name:'Fictional planning',service_group:'Advisory and Other',description:'',services:['ADV-PLAN'],tasks:[task('Agree the work',{stage:'Acceptance',due_days:5}),task('File the yearly form',{task_key:'file_form',recurrence:'Annual',due_basis:'Period end',due_days:30,date_type:'Statutory deadline',legal_source:'Fictional Act, section 1',depends_on:['agree_the_work']}),task('Send the draft to the client',{due_days:20,date_type:'Client-agreed date'}),task('Review it',{stage:'Review',owner_role:'REVIEWER',due_days:25})]};
 await assert.rejects(()=>st('SUPERVISOR',{action:'service_template_create',...good}),/Manager or Partner/);
 await assert.rejects(()=>st('MANAGER',{action:'service_template_create',...good,tasks:[task('Only this')]}),/review step/);
 const made=await st('MANAGER',{action:'service_template_create',...good});
 await assert.rejects(()=>st('MANAGER',{action:'service_template_create',...good}),/code is in use/);
 x=await list();let d=x.templates.find(t=>t.template_code==='QA-PLAN');assert.deepEqual(d.tasks.map(k=>k.task_key),['agree_the_work','file_form','send_the_draft_to_the_client','review_it']);
 await assert.rejects(()=>st('MANAGER',{action:'service_template_approve',template_id:d.template_id,revision:String(d.revision)}),/different Partner or Manager/);
 // The Partner changes the draft, so that Partner no longer approves it; the change is kept; a stale copy is refused.
 const save=(role,o={})=>st(role,{action:'service_template_save',template_id:d.template_id,revision:String(d.revision),name:d.name,service_group:d.service_group,description:'Changed by the Partner',services:['ADV-PLAN'],tasks:d.tasks,...o});
 await save('PARTNER');await assert.rejects(()=>save('PARTNER'),/template changed/);
 x=await list('PARTNER');d=x.templates.find(t=>t.template_code==='QA-PLAN');assert.equal(d.changed_by_me,true);assert.equal(d.description,'Changed by the Partner');
 const edit=(await tx`select before_values,after_values from erp_private.service_template_edits`);assert.equal(edit.length,1);assert.equal(edit[0].before_values.description,'');
 await assert.rejects(()=>st('PARTNER',{action:'service_template_approve',template_id:d.template_id,revision:String(d.revision)}),/put forward or changed/);
 await st('PARTNER2',{action:'service_template_approve',template_id:d.template_id,revision:String(d.revision)});
 d=(await list()).templates.find(t=>t.template_code==='QA-PLAN');await assert.rejects(()=>save('MANAGER'),/Only a draft/);
 await assert.rejects(()=>as('MANAGER',()=>tx`delete from erp_private.service_template_tasks where template_id=${d.template_id}`),/Only a draft/);
 // A starter draft can be changed and then approved by someone else.
 const plan=own.get('ADV-PLAN');await st('MANAGER',{action:'service_template_save',template_id:plan.template_id,revision:String(plan.revision),name:plan.name,service_group:plan.service_group,description:plan.description,services:['ADV-PLAN'],tasks:plan.tasks.slice(0,-1)});

 // The set-up makes the tasks with their kind of date and their order.
 await db.exec('set session_replication_role=replica');await tx`update erp_private.projects set status='Active' where project_id=${P}`;await db.exec('set session_replication_role=origin');
 const base={client_id:C,firm_id:F,template_id:d.template_id,service_code:'ADV-PLAN',period_start:'2026-01-01',period_end:'2026-12-31',scope:'Fictional scope of this engagement',responsible_staff:actors.ASSISTANT.staff_id,reviewer_staff:actors.SUPERVISOR.staff_id,project_id:P};
 const pv=await st('MANAGER',{action:'engagement_setup_plan',...base});assert.equal(pv.ok,true,JSON.stringify(pv.plan.problems));assert.equal(pv.plan.create.find(c=>c.task_key==='file_form').date_type,'Statutory deadline');
 const ap=await st('MANAGER',{action:'engagement_setup_apply',...base,confirm:true});assert.equal(ap.released,true,ap.waiting_reason);assert.equal(ap.tasks_created,4);
 const tk=async k=>(await tx`select * from erp_private.tasks where project_id=${P} and template_key=${'tpl:'+k}`)[0];
 const form=await tk('file_form'),first=await tk('agree_the_work'),client=await tk('send_the_draft_to_the_client');
 assert.equal(form.deadline_kind,'Statutory deadline');assert.equal(form.legal_source,'Fictional Act, section 1');assert.match(form.description,/Statutory deadline: Fictional Act/);assert.equal(client.deadline_kind,'Client-agreed date');assert.equal(first.deadline_kind,'Internal target');
 await assert.rejects(()=>tx`update erp_private.tasks set status='In progress' where task_id=${form.task_id}`,/starts after: Agree the work/);
 // Moving a statutory date: a Manager, a source and a reason; nobody moves it another way; the internal target stays.
 await assert.rejects(()=>tx`update erp_private.tasks set due_at=now() where task_id=${form.task_id}`,/with a reason/);
 const move=(role,o={})=>st(role,{action:'task_deadline_change',task_id:form.task_id,revision:String(form.revision),due_on:'2027-02-28',legal_source:'Fictional Gazette Notice 5',reason:'Extended by the regulator for everyone.',...o});
 await assert.rejects(()=>move('SUPERVISOR'),/Manager or Partner/);await assert.rejects(()=>move('MANAGER',{legal_source:''}),/legal source/);await assert.rejects(()=>move('MANAGER',{reason:'short'}),/Say why/);
 await move('MANAGER');const seen=await st('SUPERVISOR',{action:'task_deadline_read',task_id:form.task_id});
 assert.equal(new Date(seen.task.due_at).toISOString(),'2027-02-28T14:00:00.000Z');assert.equal(seen.task.legal_source,'Fictional Gazette Notice 5');assert.equal(seen.changes.length,1);assert.equal(seen.changes[0].old_source,'Fictional Act, section 1');assert.equal(seen.can_change,false);
 assert.equal(String((await tk('agree_the_work')).due_at),String(first.due_at));
 await assert.rejects(()=>st('MANAGER',{action:'task_deadline_change',task_id:first.task_id,revision:String(first.revision),due_on:'2027-02-28',reason:'An internal target is not moved here.'}),/internal target/);
 await assert.rejects(()=>tx`update erp_private.task_deadline_changes set reason='changed afterwards'`,/audit trail/);
 for(const r of ['PARTNER','PARTNER2'])await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[r].staff_id},${F},'PARTNER') on conflict do nothing`;
 // The New project form: project, team, dates and the tasks of the approved template in one step, and they open when the project is activated.
 const fresh={action:'project_from_template',template_id:d.template_id,client_id:C,firm_id:F,service_code:'ADV-PLAN',project_name:'Fictional second plan',period_start:'2027-01-01',period_end:'2027-12-31',scope:'Fictional scope of the next year',responsible_staff:actors.ASSISTANT.staff_id,reviewer_staff:actors.SUPERVISOR.staff_id,confirm:true};
 await assert.rejects(()=>st('MANAGER',{...fresh,confirm:false}),/Preview the tasks/);await assert.rejects(()=>st('ASSISTANT',fresh),/Supervisor, Manager or Partner/);
 await tx`insert into erp_private.client_chart_versions(client_id,effective_from,entity_type,packs,accounts,status,prepared_by,reviewed_by,reviewed_at,review_note) values(${C},'2026-01-01','Limited company',${'{Wholesale}'},${'{10000,30000}'},'Approved',${actors.MANAGER.staff_id},${actors.PARTNER.staff_id},now(),'Fictional approval of the chart')`;
 const before=(await tx`select count(*)::int n from erp_private.projects`)[0].n;
 await assert.rejects(()=>st('MANAGER',{...fresh,template_id:own.get('ADV-GOV').template_id}),/Only an approved template/);assert.equal((await tx`select count(*)::int n from erp_private.projects`)[0].n,before,'a refused template leaves no project behind');
 const np=await st('MANAGER',fresh);assert.equal(np.released,false);assert.equal(np.project_status,'Draft');
 const sched=(await tx`select enabled,pack,assigned_to from erp_private.project_schedules where project_id=${np.project_id}`)[0];assert.equal(sched.enabled,false);assert.equal(sched.assigned_to,actors.ASSISTANT.staff_id);
 await db.exec('set session_replication_role=replica');await tx`update erp_private.projects set status='Active' where project_id=${np.project_id}`;await db.exec('set session_replication_role=origin');
 assert.deepEqual(await as('MANAGER',a=>releaseWaiting(tx,a,np.project_id)),{created:4,held:[]});assert.deepEqual(await as('MANAGER',a=>releaseWaiting(tx,a,np.project_id)),{created:0,held:[]});
 // The project register of one area of work lists the services of that area only.
 const reg=work=>as('PARTNER',a=>projectRegisterAction(tx,a,{action:'project_register',view:'all',work}));
 const adv=await reg('advisory');assert.ok(adv.total>=2&&adv.items.every(i=>i.service_code==='ADV-PLAN'));assert.equal((await reg('payroll')).total,0);assert.equal((await reg('')).total,adv.total);await assert.rejects(()=>reg('nothing'),/listed area of work/);
 // Every active service of the catalogue is in one area of work, and only one.
 assert.deepEqual(WORK_GROUPS.flatMap(g=>g.services).sort(),codes);
 // 14 days before, the Managers and Partners of the project are told once. Others are not.
 const scan=async()=>Number((await tx`select erp_private.statutory_deadline_scan() n`)[0].n);
 await db.exec('set session_replication_role=replica');await tx`update erp_private.tasks set due_at=now()+interval '20 days' where task_id=${form.task_id}`;await db.exec('set session_replication_role=origin');assert.equal(await scan(),0);
 await db.exec('set session_replication_role=replica');await tx`update erp_private.tasks set due_at=now()+interval '13 days' where task_id in(${form.task_id},${first.task_id})`;await db.exec('set session_replication_role=origin');assert.equal(await scan(),3);assert.equal(await scan(),0);
 assert.deepEqual((await tx`select distinct s.category_code c from erp_private.notifications n join erp_private.staff_members s on s.staff_id=n.recipient_id where n.event_key like 'statutory14:%' order by 1`).map(r=>r.c),['MANAGER','PARTNER']);
 for(const tbl of ['service_template_edits','task_deadline_changes','task_prerequisites'])assert.deepEqual((await tx`select relrowsecurity,relforcerowsecurity from pg_class where oid=('erp_private.'||${tbl})::regclass`)[0],{relrowsecurity:true,relforcerowsecurity:true});
});
