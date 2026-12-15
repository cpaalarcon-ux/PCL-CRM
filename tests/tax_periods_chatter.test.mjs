import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {discussionAction}=await import('../supabase/functions/staff-workspace-v12/discussion-actions.ts');
const {workbookAction}=await import('../supabase/functions/staff-workspace-v12/workbook-actions.ts');
const {workspaceAction}=await import('../supabase/functions/staff-workspace-v12/workspace-actions.ts');
const {taxPeriodAction}=await import('../supabase/functions/staff-workspace-v12/tax-period-actions.ts');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),F2=id(),C=id(),P=id(),H=id(),T=id(),IT=id(),actors={};
const tx=async(parts,...v)=>(await db.query(parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),''),v)).rows;tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const chat=(role,p)=>as(role,a=>discussionAction(tx,a,p)),period=(role,p)=>as(role,a=>taxPeriodAction(tx,a,p));
test('Monthly tax work, archive integrity and private chatter',async(t)=>{
 t.after(()=>db.close());await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await db.exec('alter table erp_private.tasks disable trigger task_assignee_guard;alter table erp_private.project_schedules disable trigger schedule_assignee_guard;'); // fixture: this suite is not about who holds tasks; the assignment rule is tested in assistant_only_assignment.test.mjs
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'V4QA','Fictional firm'),(${F2},'V4OTHER','Other fictional firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${'v4'+role},${'v4'+role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional V4 client',${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F}),(${C},${F2})`;
 await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional entity evidence for task-generation test',year_end_month=12,year_end_day=31 where client_id=${C}`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,tax_master) values(${P},${C},${F},'Fictional KRA master','TAX-COMP',${actors.MANAGER.staff_id},true),(${H},${C},${F2},'Hidden master','TAX-COMP',null,true)`;
 const letter=id();await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${letter},${C},${F},${P},'Signed Engagement Letters','Fictional engagement letter.pdf',${'qa/'+letter},100,${'e'.repeat(64)},'application/pdf',${actors.MANAGER.staff_id})`;
 await tx`insert into erp_private.client_compliance(client_id,conflict_checked,sanctions_date,sanctions_result,verified_by,verified_at,review_due) values(${C},true,(now() at time zone 'UTC')::date,'Fictional clear screening',${actors.PARTNER.staff_id},now(),((now() at time zone 'UTC')::date+interval '1 year')::date)`;
 const boDoc=id();await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${boDoc},${C},${F},${P},'Permanent File','Fictional beneficial ownership register.pdf',${'qa/'+boDoc},100,${'b'.repeat(64)},'application/pdf',${actors.MANAGER.staff_id})`;
 await tx`insert into erp_private.client_kyc_evidence(client_id,document_type,evidence_form,covered_items,document_id,evidence_date,recorded_by) values(${C},'BENEFICIAL_OWNERSHIP','upload',${tx.array(['BENEFICIAL_OWNERSHIP'])}::text[],${boDoc},(now() at time zone 'UTC')::date,${actors.MANAGER.staff_id})`;
 await tx`insert into erp_private.beneficial_owners(client_id,full_name,identity_reference,ownership_percentage,control_basis,identity_type,nationality,holding_type,effective_from,pep_status,screening_date,screening_result,supporting_document_id,created_by,updated_by) values(${C},'Fictional owner','ID-000001',100,'Direct ownership','National ID','Kenyan','Direct','2026-01-01','No',(now() at time zone 'UTC')::date,'Fictional clear screening',${boDoc},${actors.MANAGER.staff_id},${actors.MANAGER.staff_id})`;
 await tx`insert into erp_private.engagement_controls(project_id,signed_letter_id,letter_verified_by,letter_expires_on) values(${P},${letter},${actors.PARTNER.staff_id},((now() at time zone 'UTC')::date+interval '1 year')::date)`;
 await db.exec('alter table erp_private.ledger_journals disable trigger zz_ledger_year_opening_guard');// opening TB posting has its own tests
 await tx`update erp_private.projects set status='Active' where project_id=${P}`;
 for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;
 await tx`insert into erp_private.project_schedules(project_id,frequency,pack,starts_on,ends_on,effective_from,obligations,assigned_to,reviewer_id) values(${P},'Weekly + Monthly','Tax Compilation','2026-09-01','2026-12-31','2026-09-01',ARRAY['VAT','PAYE','Payroll'],${actors.ASSISTANT.staff_id},${actors.SUPERVISOR.staff_id})`;
 const occ=(await tx`select * from erp_private.schedule_occurrences('Weekly + Monthly','Tax Compilation','2026-10-01','2026-12-31','2026-10-01',ARRAY['VAT','PAYE','Payroll'],'2027-01-01T00:00Z')`);
 const oct=occ.find(o=>o.template_key==='monthly-paye'&&new Date(o.period_start).toISOString().slice(0,10)==='2026-10-01');assert.equal(new Date(oct.due_at).toISOString(),'2026-11-06T20:59:00.000Z');
 assert.equal(new Date(occ.find(o=>o.template_key==='monthly-payroll'&&new Date(o.period_start).toISOString().slice(0,10)==='2026-10-01').release_at).toISOString(),'2026-10-22T00:00:00.000Z');
 assert.equal(new Date(occ.find(o=>o.template_key==='monthly-vat'&&new Date(o.period_start).toISOString().slice(0,10)==='2026-10-01').release_at).toISOString(),'2026-10-01T00:00:00.000Z');
 assert.equal(new Date(occ.find(o=>o.template_key==='monthly-vat'&&new Date(o.period_start).toISOString().slice(0,10)==='2026-10-01').due_at).toISOString(),'2026-11-15T20:59:00.000Z');
 const w44=occ.filter(o=>o.template_key==='weekly-sales'&&o.task_name.includes('2026-W44'));assert.equal(w44.length,2);assert.equal(new Date(w44[0].period_end).toISOString().slice(0,10),'2026-10-31');assert.equal(new Date(w44[1].period_start).toISOString().slice(0,10),'2026-11-01');
 assert(occ.some(o=>o.template_key==='weekly-sales'&&o.task_name.includes('2026-W53')));assert(!occ.some(o=>o.task_name.includes('W54')));
 const generated=await as('MANAGER',()=>tx`select erp_private.generate_project_tasks(${P}::uuid) n`);assert(generated[0].n>20,'scheduled work releases before Opening TB posting');assert.equal((await as('MANAGER',()=>tx`select erp_private.generate_project_tasks(${P}::uuid) n`))[0].n,0);
 const generatedTasks=await tx`select t.assigned_to,t.template_key,tp.reviewer_id from erp_private.tasks t join erp_private.task_procedures tp using(task_id) where t.project_id=${P}`;
 assert.ok(generatedTasks.some(t=>t.template_key.includes('review')));
 assert.equal(generatedTasks.some(t=>['monthly-vat','monthly-paye'].includes(t.template_key)),false,'unverified months never generate filing tasks');
 assert.ok(generatedTasks.every(t=>t.assigned_to===actors.ASSISTANT.staff_id&&t.reviewer_id===actors.SUPERVISOR.staff_id));
 await tx`update erp_private.projects set status='Draft' where project_id=${P}`;
 assert.equal((await as('MANAGER',()=>tx`select erp_private.generate_project_tasks(${P}::uuid) n`))[0].n,0,'Draft projects never release more tasks');
 await tx`update erp_private.projects set status='Active' where project_id=${P}`;
 let periods=(await period('MANAGER',{action:'work_periods',project_id:P})).periods;assert(periods.length>=2,'monthly periods include early-released future work where applicable');let sep=periods.find(p=>new Date(p.starts_on).toISOString().slice(0,10)==='2026-09-01');assert(sep,'September period should exist');assert.equal((await period('MANAGER',{action:'work_period_archive',project_id:P})).archived,0);
 const task=(await as('ASSISTANT',()=>tx`select t.* from erp_private.tasks t join erp_private.work_period_tasks l using(task_id) where t.project_id=${P} and t.template_key='weekly-purchases' and l.work_period_id=${sep.work_period_id} order by t.period_start limit 1`))[0];
 const doc=id();await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${doc},${C},${F},${P},${task.task_id},'Working Papers','Fictional.csv',${'fictional/'+doc},100,${'d'.repeat(64)},'text/csv',${actors.ASSISTANT.staff_id})`;
 const storage={download:async()=>({data:new Blob(['2026-09-01,INV-1001,1000,160\n2026-09-02,INV-1002,500,80\n'])})};
 const imp={document_id:doc,header_row:0,first_row:1,last_row:2,dataset:'Purchases',period_start:'2026-09-01',period_end:'2026-09-30',column_map:{date:1,invoice:2,amount:3,vat:4},confirmed_client_id:C};
 const preview=await as('ASSISTANT',a=>workbookAction(tx,a,{action:'workbook_preview',document_id:doc,header_row:0},storage));assert.equal(preview.preview[0].values[1],'INV-1001');
 await assert.rejects(()=>as('ASSISTANT',a=>workbookAction(tx,a,{...imp,confirmed_client_id:H,action:'workbook_commit'},storage)),/Confirm the legal client/);
 const imported=await as('ASSISTANT',a=>workbookAction(tx,a,{...imp,action:'workbook_commit'},storage));assert.equal(imported.new_count,2);assert.equal(imported.source_count,2);
 const retry=await as('ASSISTANT',a=>workbookAction(tx,a,{...imp,action:'workbook_commit'},storage));assert.equal(retry.batch_id,imported.batch_id);assert.equal(retry.new_count,0);assert.equal(retry.duplicate_count,2);
 // A bank statement must balance before it is staged: opening + money in - money out = closing. Only a Manager or Partner can override, with a reason.
 const bankDoc=async(csv)=>{const d=id();await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${d},${C},${F},${P},${task.task_id},'Working Papers','Statement.csv',${'fictional/'+d},100,${d.replace(/-/g,'').repeat(2)},'text/csv',${actors.ASSISTANT.staff_id})`;return {d,storage:{download:async()=>({data:new Blob([csv])})}};};
 const bankImp=d=>({document_id:d,header_row:0,first_row:1,last_row:2,dataset:'Bank',period_start:'2026-09-01',period_end:'2026-09-30',column_map:{date:1,reference:2,debit:3,credit:4,balance:5},confirmed_client_id:C,action:'workbook_commit'});
 const good=await bankDoc('2026-09-01,DEP-1,0,1000,3000\n2026-09-02,CHQ-2,300,0,2700\n');
 await assert.rejects(()=>as('ASSISTANT',a=>workbookAction(tx,a,{...bankImp(good.d),statement_opening:2000,statement_closing:2000},good.storage)),/does not balance/);
 await assert.rejects(()=>as('ASSISTANT',a=>workbookAction(tx,a,{...bankImp(good.d),statement_opening:2000,statement_closing:2000,balance_override_reason:'Fictional reason that is long enough'},good.storage)),/does not balance/,'an Assistant cannot override');
 const ok=await as('ASSISTANT',a=>workbookAction(tx,a,{...bankImp(good.d),statement_opening:2000,statement_closing:2700},good.storage));assert.equal(ok.new_count,2);
 let batch=(await tx`select statement_opening::float o,statement_closing::float c,balance_status from erp_private.workbook_batches where batch_id=${ok.batch_id}`)[0];assert.deepEqual(batch,{o:2000,c:2700,balance_status:'Pass'});
 const broken=await bankDoc('2026-09-03,DEP-9,0,500,5000\n2026-09-04,CHQ-8,100,0,3000\n');
 await assert.rejects(()=>as('MANAGER',a=>workbookAction(tx,a,bankImp(broken.d),broken.storage)),/not continuous/);
 const forced=await as('MANAGER',a=>workbookAction(tx,a,{...bankImp(broken.d),balance_override_reason:'Fictional: statement balance column printed wrongly by the bank'},broken.storage));
 batch=(await tx`select balance_status,balance_override_by from erp_private.workbook_batches where batch_id=${forced.batch_id}`)[0];assert.equal(batch.balance_status,'Overridden');assert.equal(batch.balance_override_by,actors.MANAGER.staff_id);
 const plain=await bankDoc('2026-09-05,DEP-3,0,10,\n2026-09-06,CHQ-4,5,0,\n');
 const unchecked=await as('ASSISTANT',a=>workbookAction(tx,a,{...bankImp(plain.d),column_map:{date:1,reference:2,debit:3,credit:4}},plain.storage));
 assert.equal((await tx`select balance_status from erp_private.workbook_batches where batch_id=${unchecked.batch_id}`)[0].balance_status,'Not checked');
 const channel=(await chat('ASSISTANT',{action:'discussion_open',task_id:task.task_id})).channel;
 const request_id=id(),sent=await chat('ASSISTANT',{action:'discussion_send',channel_id:channel.channel_id,request_id,body:'Please review the supplier mapping.'});assert(sent.message_id);assert.equal((await chat('ASSISTANT',{action:'discussion_send',channel_id:channel.channel_id,request_id,body:'Please review the supplier mapping.'})).duplicate,true);
 await assert.rejects(()=>chat('ASSISTANT',{action:'discussion_send',channel_id:channel.channel_id,request_id,body:'Different retry payload'}),/different content/);
 let messages=await chat('SUPERVISOR',{action:'discussion_messages',channel_id:channel.channel_id});assert.equal(messages.messages.length,1);assert.equal(messages.messages[0].body,'Please review the supplier mapping.');
 const dm=(await chat('MANAGER',{action:'discussion_open',kind:'Direct',staff_id:actors.ASSISTANT.staff_id})).channel;assert.equal((await chat('MANAGER',{action:'discussion_open',kind:'Direct',staff_id:actors.ASSISTANT.staff_id})).channel.channel_id,dm.channel_id);
 await chat('MANAGER',{action:'discussion_send',channel_id:dm.channel_id,request_id:id(),body:'Private staff follow-up'});await assert.rejects(()=>chat('PARTNER',{action:'discussion_messages',channel_id:dm.channel_id}),/not available/);
 await chat('ASSISTANT',{action:'discussion_send',channel_id:channel.channel_id,request_id:id(),reply_to:sent.message_id,body:'Approved'});
 assert.equal((await as('ASSISTANT',()=>tx`select stage from erp_private.task_procedures where task_id=${task.task_id}`))[0].stage,'Pending preparer');
 await assert.rejects(()=>period('ASSISTANT',{action:'work_archive'}),/Managers/);await assert.rejects(()=>period('MANAGER',{action:'work_periods',project_id:H}),/unavailable/);
 await as('MANAGER',()=>tx`update erp_private.tasks set status='Cancelled',blocked_reason='Fictional authorised not-applicable cancellation' where task_id in(select task_id from erp_private.work_period_tasks where work_period_id=${sep.work_period_id})`);
 assert.equal((await period('MANAGER',{action:'work_period_archive',project_id:P})).archived,1);
 const taskPeriods=await as('MANAGER',()=>tx`select w.starts_on,w.ends_on,w.status,erp_private.task_is_archived(${task.task_id}::uuid) is_archived from erp_private.work_period_tasks l join erp_private.project_work_periods w using(work_period_id) where l.task_id=${task.task_id}`);assert.equal((await as('ASSISTANT',()=>tx`select task_id from erp_private.tasks where task_id=${task.task_id}`)).length,0,JSON.stringify(taskPeriods));
 assert((await period('MANAGER',{action:'work_archive',work_period_id:sep.work_period_id})).tasks.length>10);
 assert.equal((await tx`select enabled from erp_private.project_schedules where project_id=${P}`)[0].enabled,true);assert.equal((await tx`select status from erp_private.projects where project_id=${P}`)[0].status,'Active');
 await assert.rejects(()=>as('MANAGER',()=>tx`update erp_private.project_work_periods set status='Open',archived_at=null where work_period_id=${sep.work_period_id}`),/immutable/);
 await tx`update erp_private.project_assignments set deleted_at=now() where project_id=${P} and staff_id=${actors.ASSISTANT.staff_id}`;
 await assert.rejects(()=>chat('ASSISTANT',{action:'discussion_messages',channel_id:channel.channel_id}),/not available/);

 await t.test('Siritamu fixture: schedule keeps the full engagement, releases verified months and never repeats a task',async()=>{
  const client=id(),project=id(),codes=['VAT','PAYE'];
  const start='2026-11-01',end='2027-02-28';
  await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,legal_entity_type,entity_evidence,year_end_month,year_end_day)
   values(${client},'Siritamu (test fixture)',${actors.MANAGER.staff_id},'Limited company','Fictional registration certificate',12,31)`;
  await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${client},${F})`;
  await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,tax_master)
   values(${project},${client},${F},'Siritamu (test fixture) tax project','TAX-COMP',${actors.MANAGER.staff_id},true)`;
  await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job)
   values(${project},${actors.MANAGER.staff_id},${F},'MANAGER'),(${project},${actors.ASSISTANT.staff_id},${F},'ASSISTANT'),(${project},${actors.SUPERVISOR.staff_id},${F},'SUPERVISOR')`;
  const addProfile=async(status,from,to)=>{
   const verified=status==='Verified';
   const obligations=Object.fromEntries(codes.map(code=>[code,{registered:'YES',applicable:'YES',client_status:'ACTIVE',evidence_reference:'Fictional iTax evidence',effective_from:from,effective_to:to,handling_firm_ids:[F]}]));
   const [profile]=await tx`insert into erp_private.client_tax_profiles(client_id,entity_type,residency,regime,obligations,effective_from,effective_to,notes,status,created_by,verified_by,verified_at,obligations_reviewed_at,obligation_statuses)
    values(${client},'Company','Resident','Standard',${tx.array(codes)}::text[],${from},${to},'Fictional iTax records',${status},${actors.MANAGER.staff_id},${verified?actors.PARTNER.staff_id:null},case when ${verified}::boolean then now() end,case when ${verified}::boolean then now() end,${tx.json(obligations)}::jsonb) returning profile_id`;
   for(const code of codes)await tx`insert into erp_private.client_tax_obligations(client_id,profile_id,obligation_code,effective_from,effective_to,registered,applicable,client_status,evidence_reference,handling_firm_ids)
    values(${client},${profile.profile_id},${code},${from},${to},'YES','YES','ACTIVE','Fictional iTax evidence',${tx.array([F])}::uuid[])`;
   return profile.profile_id;
  };
  await addProfile('Verified','2026-01-01','2026-12-31');
  await addProfile('Draft','2027-01-01','2027-01-31');
  const preview=()=>as('MANAGER',a=>workspaceAction(tx,a,{action:'schedule_config_preview',project_id:project,client_id:client,firm_id:F,frequency:'Monthly',starts_on:start,ends_on:end,assigned_to:actors.ASSISTANT.staff_id,reviewer_id:actors.SUPERVISOR.staff_id,obligations:codes,enabled:true}));
  let plan=await preview();
  assert.equal(plan.pending_tax_months.length,4);
  assert.ok(plan.pending_tax_months.every(x=>x.period_start>='2027-01-01'&&/verified tax profile/.test(x.reason)));
  assert.equal(plan.breakdown.find(x=>x.template_key==='monthly-vat').total,2);
  const [projectRow]=await tx`select revision from erp_private.projects where project_id=${project}`;
  const saved=await as('MANAGER',a=>workspaceAction(tx,a,{action:'project_save',project_id:project,revision:projectRow.revision,
   client_id:client,firm_id:F,service_code:'TAX-COMP',frequency:'Monthly',starts_on:start,ends_on:end,
   assigned_to:actors.ASSISTANT.staff_id,reviewer_id:actors.SUPERVISOR.staff_id,obligations:codes,enabled:true,
   require_schedule_preview:true,schedule_previewed:true,confirm_task_backlog:true}));
  assert.equal(saved.project_id,project);
  assert.equal(saved.project_status,'Draft');
  assert.equal(saved.generated,0);
  const run=()=>tx`select erp_private.generate_project_tasks(${project}::uuid,'2027-03-01T00:00Z'::timestamptz) n`;
  assert.equal((await run())[0].n,0,'draft project stays draft');
  await db.exec('set session_replication_role=replica');
  try{await tx`update erp_private.projects set status='Active',client_hold='Dormant' where project_id=${project}`;}finally{await db.exec('set session_replication_role=origin');}
  assert.equal((await run())[0].n,0,'client hold stops the scheduler');
  await db.exec('set session_replication_role=replica');
  try{await tx`update erp_private.projects set client_hold=null where project_id=${project}`;}finally{await db.exec('set session_replication_role=origin');}
  const [gate]=await tx`select erp_private.project_task_release_block(${project}::uuid) block, status, client_hold from erp_private.projects where project_id=${project}`;
  assert.equal(gate.block,null,JSON.stringify(gate));
  const released=await run();
  assert.ok(released[0].n>0,JSON.stringify(await tx`select enabled,starts_on,ends_on,effective_from,obligations from erp_private.project_schedules where project_id=${project}`));
  const taxTasks=()=>tx`select template_key,period_start::text from erp_private.tasks where project_id=${project} and template_key in ('monthly-vat','monthly-paye') order by period_start,template_key`;
  assert.deepEqual((await taxTasks()).map(x=>x.period_start),['2026-11-01','2026-11-01','2026-12-01','2026-12-01']);
  assert.equal((await run())[0].n,0);
  await addProfile('Verified','2027-01-01','2027-01-31');
  assert.equal((await run())[0].n,2,'verification releases only the two newly eligible tasks');
  assert.equal((await run())[0].n,0);
  plan=await preview();
  assert.deepEqual(plan.pending_tax_months.map(x=>x.period_start),['2027-02-01','2027-02-01']);
  assert.equal(plan.breakdown.some(x=>['monthly-vat','monthly-paye'].includes(x.template_key)),false,'preview excludes generated tasks on the same project');
  assert.equal((await tx`select count(*)::int n from erp_private.projects where client_id=${client}`)[0].n,1);
  assert.equal((await taxTasks()).length,6);
 });

 const privateTables=await tx`select relname,relrowsecurity,relforcerowsecurity from pg_class where relname in ('project_work_periods','work_period_tasks','discussion_channels','discussion_messages','discussion_reads')`;assert.equal(privateTables.length,5);assert(privateTables.every(t=>t.relrowsecurity&&t.relforcerowsecurity));
});
