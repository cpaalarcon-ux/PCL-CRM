import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {eligibilityAction}=await import('../supabase/functions/staff-workspace-v12/eligibility-actions.ts');
const {practiceTemplateAction}=await import('../supabase/functions/staff-workspace-v12/practice-template-actions.ts');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),F2=id(),C=id(),P=id(),P2=id(),D=id(),B=id(),T=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const act=(role,p)=>as(role,a=>eligibilityAction(tx,a,p));
test("service eligibility: evidence, Partner verification, expiry and the activation block",async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'V3QA','Fictional V3 firm'),(${F2},'V3OTHER','Fictional other firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional V3 client',${actors.ASSISTANT.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F}),(${C},${F2})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional V3 project','TAX-COMP',${actors.MANAGER.staff_id}),(${P2},${C},${F2},'Fictional hidden project','TAX-COMP',null)`;
 for(const role of Object.keys(actors)){await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;}
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P},${actors.ASSISTANT.staff_id},'Fictional document task')`;
 await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D},${C},${F},${P},${T},'Working Papers','Fictional.xlsx',${'qa/'+D},100,${'a'.repeat(64)},'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',${actors.ASSISTANT.staff_id})`;
 await tx`insert into erp_private.accounting_policies(client_id,inventory_method,notes,configured_by) values(${C},'Periodic','Fictional periodic policy',${actors.MANAGER.staff_id})`;
 await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional verified incorporation',year_end_month=12,year_end_day=31 where client_id=${C}`;
 // The client KYC, letter and opening gates have their own tests; here only the eligibility trigger is under test.
 for(const g of ['projects_guard','entity_activation','b_client_lifecycle_project_guard'])await db.exec(`alter table erp_private.projects disable trigger ${g}`);await db.exec('alter table erp_private.ledger_journals disable trigger zz_ledger_year_opening_guard');
 const iso=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
 const M=actors.MANAGER.staff_id,SUP=actors.SUPERVISOR.staff_id;
 const proj=async(svc,owner,firm=F)=>{const p=id();await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,status,owner_staff_id) values(${p},${C},${firm},${'Fictional '+svc+' '+p.slice(0,4)},${svc},'Draft',${owner})`;await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${p},${M},${firm},'MANAGER'),(${p},${actors.PARTNER.staff_id},${firm},'PARTNER') on conflict do nothing`;if(firm===F)for(const r of ['ASSISTANT','INTERN'])await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${p},${actors[r].staff_id},${firm},${r})`;return p;};
 const activate=p=>tx`update erp_private.projects set status='Active' where project_id=${p}`;
 const rec=(role,o)=>act(role,{action:'eligibility_record',service_code:'RST-DER',kind:'Firm licence',firm_id:F,authority:'Fictional authority',reference:'REF-2026-01',evidence_note:'Seen on file, fictional evidence.',valid_from:iso(-30),expires_on:iso(300),...o});
 const verify=r=>act('PARTNER',{action:'eligibility_verify',record_id:r.record_id,revision:'1',verification_note:'Checked against the official register.'});
 const good=async o=>{const r=await rec('MANAGER',o);await verify(r);return r;};
 const read=async()=>(await act('MANAGER',{action:'eligibility_read'}));
 const task=p=>tx`insert into erp_private.tasks(project_id,assigned_to,task_name) values(${p},${actors.ASSISTANT.staff_id},'Fictional gated task') returning task_id`;
 const declare=(form,practitioners=1)=>as('PARTNER',a=>practiceTemplateAction(tx,a,{action:'practice_declare',firm_id:F,practitioners,legal_form:form,reason:'Fictional declaration for the test.'}));
 for(const role of ['PARTNER','MANAGER'])await tx`insert into erp_private.staff_firm_access(staff_id,firm_id) values(${actors[role].staff_id},${F2}) on conflict do nothing`;

 // Every restricted service needs all four gates; the list of services is unchanged.
 assert.equal((await tx`select count(*)::int n from erp_private.services`)[0].n,35);
 for(const s of ['RST-INS','RST-TRU','RST-ATT','RST-DER','RST-SUS'])assert.deepEqual((await tx`select kind from erp_private.service_eligibility_requirements where service_code=${s} order by kind`).map(r=>r.kind),['Appointment','Firm licence','Independence and conflicts','Practitioner authorization','Technical competence']);

 // An ordinary service is untouched.
 const plan=await proj('ADV-PLAN',M);await activate(plan);assert.equal((await task(plan)).length,1);

 // Access and the fields each kind needs.
 await assert.rejects(()=>rec('INTERN',{}),/for Managers and Partners/);await assert.rejects(()=>rec('ASSISTANT',{}),/Only a Manager or Partner/);
 await assert.rejects(()=>rec('MANAGER',{service_code:'ADV-VAL'}),/does not need this kind/);
 await assert.rejects(()=>rec('MANAGER',{kind:'Technical competence'}),/Invalid record reference/,'a named practitioner is required');
 await assert.rejects(()=>rec('MANAGER',{firm_id:undefined}),/Invalid record reference/,'a licence names its firm');
 await assert.rejects(()=>rec('MANAGER',{kind:'Appointment'}),/Invalid record reference/,'the appointment names its project');
 await assert.rejects(()=>rec('MANAGER',{kind:'Appointment',project_id:P}),/Choose the project/,'a project of another service');
 await assert.rejects(()=>rec('MANAGER',{expires_on:iso(-40)}),/after the start date/);

 // A licence to practise goes only to a sole proprietorship, a partnership or an LLP, and the form is declared first.
 await assert.rejects(()=>rec('MANAGER',{service_code:'RST-ATT'}),/Declare the legal form/);
 await declare('Limited company');await assert.rejects(()=>rec('MANAGER',{service_code:'RST-ATT'}),/given only to a sole proprietorship/);
 await declare('Sole proprietorship');await assert.rejects(()=>rec('MANAGER',{service_code:'RST-ATT',expires_on:iso(1400)}),/renewed every year/);const att=await good({service_code:'RST-ATT',branches:'Fictional Town, Fictional City'});
 let svc=(await read()).services.find(s=>s.service_code==='RST-ATT');
 assert.equal(svc.firm_licences.find(f=>f.firm_id===F).can_activate,true);assert.equal(svc.firm_licences.find(f=>f.firm_id===F2).can_activate,false,'the licence of one firm does not cover another');
 await declare('Limited company');svc=(await read()).services.find(s=>s.service_code==='RST-ATT');assert.match(svc.template_gate,/no firm has a verified licence/,'a later change of form stops the licence counting');
 await declare('Sole proprietorship');
 // An entry from before licences had a firm counts for none until a Partner says which.
 await act('MANAGER',{action:'eligibility_end',record_id:att.record_id,revision:'2',reason:'Replaced for the test.'});
 await db.exec('alter table erp_private.service_eligibility_records disable trigger service_eligibility_guard');const old=id();
 await tx`insert into erp_private.service_eligibility_records(record_id,service_code,kind,authority,reference,evidence_note,valid_from,expires_on,status,recorded_by,verified_by,verified_at,verification_note) values(${old},'RST-ATT','Firm licence','Fictional body','OLD-1','Older entry without a firm.',${iso(-30)},${iso(300)},'Verified',${M},${actors.PARTNER.staff_id},now(),'Checked at the time, fictional.')`;
 await db.exec('alter table erp_private.service_eligibility_records enable trigger service_eligibility_guard');
 assert.match((await read()).services.find(s=>s.service_code==='RST-ATT').template_gate,/no firm/);
 const long=id();await db.exec('alter table erp_private.service_eligibility_records disable trigger service_eligibility_guard');await tx`insert into erp_private.service_eligibility_records(record_id,service_code,kind,authority,reference,evidence_note,valid_from,expires_on,status,recorded_by,verified_by,verified_at,verification_note) values(${long},'RST-ATT','Firm licence','Fictional body','LONG-1','Older entry for several years.',${iso(-30)},${iso(1400)},'Verified',${M},${actors.PARTNER.staff_id},now(),'Checked at the time, fictional.')`;await db.exec('alter table erp_private.service_eligibility_records enable trigger service_eligibility_guard');
 await assert.rejects(()=>act('PARTNER',{action:'eligibility_set_firm',record_id:long,revision:'1',firm_id:F}),/End this entry and record the current licence/);
 await assert.rejects(()=>act('MANAGER',{action:'eligibility_set_firm',record_id:old,revision:'1',firm_id:F}),/A Partner says/);
 await act('PARTNER',{action:'eligibility_set_firm',record_id:old,revision:'1',firm_id:F});
 await assert.rejects(()=>act('PARTNER',{action:'eligibility_set_firm',record_id:old,revision:'2',firm_id:F2}),/cannot be set/);
 assert.doesNotMatch((await read()).services.find(s=>s.service_code==='RST-ATT').template_gate,/no firm/);

 // The template of a restricted service cannot be approved, by any role, until the firm and the practitioner gates are met.
 const tpl=id();await tx`insert into erp_private.service_templates(template_id,template_code,version,name,service_group,description,source) values(${tpl},'QA-DER',1,'Fictional restricted','Advisory and Other','','Starter')`;
 await tx`insert into erp_private.service_template_services(template_id,service_code) values(${tpl},'RST-DER')`;
 await assert.rejects(()=>tx`insert into erp_private.service_template_services(template_id,service_code) values(${tpl},'ADV-PLAN')`,/template of its own/);
 await tx`insert into erp_private.service_template_tasks(template_id,task_key,task_name,stage) values(${tpl},'scope_it','Fictional step','Execution')`;
 const approve=()=>tx`update erp_private.service_templates set status='Approved',approved_by=${actors.PARTNER.staff_id},approved_at=now() where template_id=${tpl}`;
 await assert.rejects(approve,/stays a draft: no firm has a verified licence in date; no practitioner/);
 const lic=await good({}),auth=await good({kind:'Practitioner authorization',staff_id:M}),comp=await rec('MANAGER',{kind:'Technical competence',staff_id:M});
 await good({kind:'Technical competence',staff_id:SUP});
 await assert.rejects(approve,/stays a draft: no practitioner/,'two people do not make one practitioner, and recorded is not verified');
 await assert.rejects(()=>act('MANAGER',{action:'eligibility_verify',record_id:comp.record_id,revision:'1',verification_note:'Checked the file against the register.'}),/Partner verifies/);
 await verify(comp);await approve();

 // Independence and the appointment belong to each project; a draft may exist before them, without tasks.
 const a=await proj('RST-DER',M),b=await proj('RST-DER',M);
 await assert.rejects(()=>activate(a),/Missing, unverified or expired: Appointment, Independence and conflicts/);await assert.rejects(()=>task(a),/New work on this project is stopped/);
 await good({kind:'Independence and conflicts',project_id:a});await good({kind:'Appointment',project_id:a});
 await assert.rejects(()=>activate(b),/Appointment, Independence/,'the checks of one project do not open another');
 const other=await proj('RST-DER',M,F2);await good({kind:'Independence and conflicts',project_id:other});await good({kind:'Appointment',project_id:other});await assert.rejects(()=>activate(other),/Firm licence/,'the licence of one firm does not open a project of another');
 // CPD is checked for a person with a verified ICPAK membership.
 const cred=(type,hours,kind,date)=>tx`insert into erp_private.staff_credentials(staff_id,credential_type,description,status,issue_date,cpd_hours,cpd_kind,evidence_reference,verified_by) values(${M},${type},'Fictional','Passed',${date},${hours},${kind},'Fictional',${actors.PARTNER.staff_id})`;
 const last=`${new Date(Date.now()+3*3600000).getUTCFullYear()-1}-06-30`;
 await cred('ICPAK membership',0,null,last);await cred('CPD',40,'Unstructured',last);
 await assert.rejects(()=>activate(a),/CPD hours of the practitioner/,'40 hours without 25 structured is not enough');
 await cred('CPD',25,'Structured',last);assert.equal((await read()).cpd.find(c=>c.staff_id===M).state,'Met');
 await activate(a);assert.equal((await task(a)).length,1);
 await assert.rejects(()=>tx`update erp_private.projects set owner_staff_id=${SUP} where project_id=${a}`,/Practitioner authorization/,'handing over to someone without authorization');

 // When a gate ends, the project takes no new task, person or reassignment; the work already given stays.
 const given=(await task(a))[0].task_id;
 await act('MANAGER',{action:'eligibility_end',record_id:lic.record_id,revision:'2',reason:'Licence withdrawn by the authority.'});
 await assert.rejects(()=>task(a),/stopped. Missing, unverified or expired: Firm licence/);
 await assert.rejects(()=>tx`update erp_private.tasks set assigned_to=${actors.INTERN.staff_id} where task_id=${given}`,/stopped/);
 await assert.rejects(()=>tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${a},${SUP},${F},'SUPERVISOR')`,/stopped/);
 await tx`update erp_private.tasks set task_name='Fictional renamed' where task_id=${given}`;
 assert.match((await tx`select erp_private.project_task_release_block(${a}) b`)[0].b,/Firm licence/,'the scheduler stops too');
 await good({reference:'LIC-NEW'});assert.equal((await task(a)).length,1,'a renewed licence opens it again');

 // Entries are never edited or deleted; a sole Partner's own verification is labelled; expiry does not count.
 const own=await rec('PARTNER',{service_code:'ADV-REC',kind:'Management approval',firm_id:undefined});
 await assert.rejects(()=>act('PARTNER',{action:'eligibility_verify',record_id:own.record_id,revision:'7',verification_note:'Checked the signed approval.'}),/changed/);
 assert.equal((await act('PARTNER',{action:'eligibility_verify',record_id:own.record_id,revision:'1',verification_note:'Checked the signed approval on file.'})).sole_partner,true);
 await good({service_code:'RST-SUS',valid_from:iso(-400),expires_on:iso(-10)});assert.match((await read()).services.find(s=>s.service_code==='RST-SUS').template_gate,/no firm/);
 await assert.rejects(()=>act('MANAGER',{action:'eligibility_end',record_id:auth.record_id,revision:'2',reason:'x'}),/at least 5 characters/);
 await assert.rejects(()=>tx`update erp_private.service_eligibility_records set reference='changed' where record_id=${auth.record_id}`,/never edited/);
 await assert.rejects(()=>tx`delete from erp_private.service_eligibility_records`,/./);
 await assert.rejects(()=>act('MANAGER',{action:'eligibility_end',record_id:lic.record_id,revision:'3',reason:'Ending twice again.'}),/already been ended/);

 // Refused attempts to open a document: anyone's own refusal is kept, only a Partner reads them, and nobody changes them.
 await as('INTERN',x=>tx`insert into erp_private.document_access_refusals(document_id,staff_id,reason) values(${D},${x.staff_id},'This record or action is not available to your account.')`);
 await assert.rejects(()=>as('INTERN',()=>tx`insert into erp_private.document_access_refusals(document_id,staff_id,reason) values(${D},${M},'Someone else')`),/row-level security/);
 assert.equal((await act('PARTNER',{action:'eligibility_refusals'})).refusals[0].staff_name,'Fictional INTERN');await assert.rejects(()=>act('MANAGER',{action:'eligibility_refusals'}),/Only a Partner/);
 await assert.rejects(()=>tx`delete from erp_private.document_access_refusals`,/./);
 for(const tbl of ['service_eligibility_records','service_eligibility_requirements','document_access_refusals'])assert.deepEqual((await tx`select relrowsecurity,relforcerowsecurity from pg_class where oid=('erp_private.'||${tbl})::regclass`)[0],{relrowsecurity:true,relforcerowsecurity:true});
});
