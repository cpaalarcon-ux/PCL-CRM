// Invoice lines: service, narration, billing type and project on each line; one correction by the checker; recurring schedules; invoices without a project.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {suiteAction,suiteRead,setPdfLib}=await import('../supabase/functions/staff-workspace-v12/suite-actions.ts');
let PDFLib;try{PDFLib=require('pdf-lib');}catch{PDFLib=require(path.resolve(import.meta.dirname,'..','supabase/functions/staff-workspace-v6/node_modules/pdf-lib'));}
setPdfLib(PDFLib);
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),F2=id(),C=id(),P=id(),P2=id(),T=id(),T2=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const act=(role,p)=>as(role,a=>suiteAction(tx,a,p)),num=x=>Number(x);

test('Invoice lines: service, billing type, project, narration correction and recurring schedules',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'VCQA','Fictional firm A')`;
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F2},'VCQB','Fictional firm B')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F2},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional Mlima Traders',${actors.MANAGER.staff_id})`;
 await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F}),(${C},${F2})`;
 await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional verified incorporation',year_end_month=12,year_end_day=31 where client_id=${C}`;
 for(const [pid,firm,name] of [[P,F,'Fictional project A'],[P2,F2,'Fictional project B']]){
  await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${pid},${C},${firm},${name},'TAX-COMP',${actors.MANAGER.staff_id})`;await db.exec(`set session_replication_role=replica`);await tx`update erp_private.projects set status='Active' where project_id=${pid}`;await db.exec(`set session_replication_role=origin`);{const ld=crypto.randomUUID();await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by,is_locked) values(${ld},${C},${firm},${pid},'Signed Engagement Letters','letter.pdf',${'k/'+ld},10,${'a'.repeat(64)},'application/pdf',${actors.MANAGER.staff_id},true)`;await tx`insert into erp_private.engagement_controls(project_id,signed_letter_id,letter_verified_by,stage) values(${pid},${ld},${actors.MANAGER.staff_id},'Accepted')`;}
  for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${pid},${actors[role].staff_id},${firm},${role})`;
 }
 for(const r of ['MANAGER','ASSISTANT'])await tx`insert into erp_private.staff_capabilities(staff_id,capability) values(${actors[r].staff_id},'FINANCE')`;
 await tx`update erp_private.firms set allow_invoice_reset_to_draft=true`;
 const P3=id(),P4=id();
 for(const [pid,status] of [[P3,'Active'],[P4,'Archived']]){
  await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${pid},${C},${F},${'Fictional '+status},'TAX-KRA',${actors.MANAGER.staff_id})`;
  await db.exec(`set session_replication_role=replica`);await tx`update erp_private.projects set status=${status} where project_id=${pid}`;await db.exec(`set session_replication_role=origin`);
  for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${pid},${actors[role].staff_id},${F},${role})`;
 }
 const why={override_reason:'Fictional test: one Partner prepares, checks and posts'};
 const inv=async i=>(await tx`select * from erp_private.invoices where invoice_id=${i}`)[0],rev=async i=>String((await inv(i)).revision);
 const line=(o={})=>({description:'Return filing for October',quantity:1,unit_price:10000,...o});
 const save=(role,o={})=>act(role,{action:'invoice_save',project_id:P,request_id:id(),description:'Fictional fee',invoice_date:'2026-10-01',due_date:'2026-10-31',lines:[line()],...o});
 const step=async(role,action,i,o={})=>act(role,{action,invoice_id:i,revision:await rev(i),...o});
 const post=async(i,by='MANAGER')=>{await step(by==='MANAGER'?'ASSISTANT':by,'invoice_submit',i);await step('MANAGER','invoice_check',i,{decision:'pass'});return step('MANAGER','invoice_post',i);};
 const refuse=(p,re,m)=>assert.rejects(p,re,m);

 // ---- 1. service, billing type and project on each line ----
 const A=(await save('ASSISTANT',{lines:[line(),line({description:'Notice reply',service_code:'TAX-KRA',project_id:P3,unit_price:3000})]})).invoice_id;
 let r=await inv(A);
 assert.deepEqual(r.lines.map(l=>[l.service_code,l.billing_type,l.project_id||null]),[['TAX-COMP','Once-off',null],['TAX-KRA','Once-off',P3]],'a line with no service takes the one of its project');
 await refuse(save('ASSISTANT',{lines:[line({service_code:'NOPE'})]}),/Line 1: choose a service from the list/);
 await refuse(save('ASSISTANT',{lines:[line(),line({project_id:P2})]}),/Line 2: choose a project of this client and firm/);
 await refuse(save('ASSISTANT',{lines:[line({project_id:P4})]}),/is closed/);
 await refuse(save('ASSISTANT',{lines:[line({description:' '})]}),/./,'a narration is required');
 const sug=await act('ASSISTANT',{action:'invoice_line_suggest',project_id:P3});
 assert.deepEqual([sug.service_code,sug.agreed_fee,sug.invoiced],['TAX-KRA',null,3000],'a line linked to another project counts to that project');
 await tx`insert into erp_private.project_budgets(project_id,agreed_fee,budgeted_hours,budgeted_cost,effective_from,reason,created_by) values(${P3},20000,1,1,'2026-01-01','Fictional',${actors.PARTNER.staff_id})`;
 assert.equal((await act('ASSISTANT',{action:'invoice_line_suggest',project_id:P3})).suggested,17000);

 // ---- 2. the checker corrects each narration once; nothing else can change ----
 const fix=(role,i,n,text)=>(async()=>act(role,{action:'invoice_narration',invoice_id:i,revision:await rev(i),line_no:n,description:text}))();
 await refuse(fix('MANAGER',A,0,'Too early'),/still a draft/);
 await step('ASSISTANT','invoice_submit',A);
 await refuse(fix('ASSISTANT',A,0,'By the preparer'),e=>e.status===403);
 await fix('MANAGER',A,0,'Return filing, October 2026');
 await refuse(fix('MANAGER',A,0,'A second time'),/already been corrected once/);
 r=await inv(A);assert.equal(r.lines[0].description,'Return filing, October 2026');assert.deepEqual(r.narration_changes.map(x=>[x.line_no,x.before,x.after,x.by]),[[0,'Return filing for October','Return filing, October 2026',actors.MANAGER.staff_id]]);
 assert.equal((await tx`select before_values->>'description' b from erp_private.audit_events where action='NARRATION_CORRECTED' and record_key=${A}`)[0].b,'Return filing for October');
 // the database repeats the rule for any other route
 const raw=(role,sql,v)=>as(role,()=>db.query(`update erp_private.invoices set ${sql} where invoice_id=$1`,[A,...v]));
 await refuse(raw('MANAGER','lines=$2::jsonb',[JSON.stringify(r.lines.map((l,i)=>i?{...l,description:'No record kept'}:l))]),/corrected once at this stage/);
 await refuse(raw('MANAGER',`narration_changes='[]'`,[]),/corrected once at this stage/,'the record of a change cannot be cleared');
 const forged={line_no:1,before:'Notice reply',after:'Notice reply',by:actors.MANAGER.staff_id,at:'2026-10-02'};
 await refuse(raw('MANAGER','lines=$2::jsonb,narration_changes=$3::jsonb',[JSON.stringify(r.lines.map((l,i)=>i?{...l,unit_price:1}:l)),JSON.stringify([...r.narration_changes,forged])]),/corrected once at this stage/);
 // returning it to Draft opens the wording again
 await step('MANAGER','invoice_check',A,{decision:'return',note:'Fictional: check the period'});
 assert.deepEqual((await inv(A)).narration_changes,[]);
 await step('ASSISTANT','invoice_submit',A);await fix('MANAGER',A,0,'Return filing, Oct 2026');
 await step('MANAGER','invoice_check',A,{decision:'pass'});await fix('MANAGER',A,1,'Reply to KRA notice');
 await refuse(step('MANAGER','invoice_post',A),/signed engagement letter/,'every linked project needs its letter');
 {const ld=id();await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by,is_locked) values(${ld},${C},${F},${P3},'Signed Engagement Letters','letter.pdf',${'k/'+ld},10,${'a'.repeat(64)},'application/pdf',${actors.MANAGER.staff_id},true)`;await tx`insert into erp_private.engagement_controls(project_id,signed_letter_id,letter_verified_by,stage) values(${P3},${ld},${actors.MANAGER.staff_id},'Accepted')`;}
 const no=(await step('MANAGER','invoice_post',A)).invoice_number;assert.ok(no);
 await refuse(fix('MANAGER',A,1,'After posting'),/locked/);
 await step('MANAGER','invoice_reset_to_draft',A,{reason:'Fictional: wrong period on line one'});
 r=await inv(A);assert.deepEqual([r.status,r.invoice_number,r.narration_changes.length],['Draft',no,0]);

 // ---- 3. an incomplete line cannot be submitted, whichever route wrote it ----
 const B=(await save('ASSISTANT',{invoice_date:'2026-10-02'})).invoice_id;
 await tx`update erp_private.invoices set lines=${JSON.stringify([{...(await inv(B)).lines[0],service_code:undefined}])}::jsonb where invoice_id=${B}`;
 await refuse(step('ASSISTANT','invoice_submit',B),/Line 1: choose a service/);
 await refuse(act('ASSISTANT',{action:'invoice_pdf',invoice_id:B}),/Line 1: choose a service/,'nor printed');

 // ---- 4. no project: a Manager or Partner, with a reason ----
 const none={project_id:'',client_id:C,firm_id:F,lines:[line({service_code:'TAX-COMP'})]},reason={no_project_reason:'Fictional one-off advice before engagement'};
 await refuse(save('ASSISTANT',{...none,...reason}),e=>e.status===403);
 await refuse(save('MANAGER',none),/Say why this invoice has no project/);
 await refuse(save('MANAGER',{...none,...reason,lines:[line()]}),/choose a service/);
 await refuse(save('MANAGER',{...none,...reason,lines:[line({service_code:'TAX-COMP',billing_type:'Recurring',recurrence_frequency:'Monthly',next_billing_date:'2026-11-01'})]}),/needs a project/);
 const N=(await save('MANAGER',{...none,...reason})).invoice_id;assert.equal((await inv(N)).project_id,null);
 await step('MANAGER','invoice_submit',N);const o=why;await step('PARTNER','invoice_check',N,{decision:'pass'});await step('PARTNER','invoice_post',N,o);
 assert.equal((await as('MANAGER',()=>tx`select 1 from erp_private.invoices where invoice_id=${N}`)).length,1);
 assert.equal((await as('SUPERVISOR',()=>tx`select 1 from erp_private.invoices where invoice_id=${N}`)).length,0,'someone without finance rights does not see it');
 await act('MANAGER',{action:'payment_add',request_id:id(),invoice_id:N,amount:1000,method:'Bank',reference:'FICT-N',payment_date:'2026-10-05'});
 const cn=await act('MANAGER',{action:'credit_note_save',invoice_id:N,request_id:id(),reason_code:'Billing error',reason:'Fictional billing error',lines:[{line_no:0,net:500}]});
 await act('MANAGER',{action:'invoice_etims_record',invoice_id:N,etims_invoice_no:'FICT-N1',etims_issued_on:'2026-10-04'});
 assert.equal((await as('MANAGER',()=>tx`select 1 from erp_private.invoice_etims where invoice_id=${N}`)).length,1);
 await refuse(tx`insert into erp_private.payments(request_id,invoice_id,project_id,client_id,firm_id,receipt_number,payment_date,method,reference,amount,created_by) values(${id()},${A},null,${C},${F},'X/1','2026-10-05','Bank','X',1,${actors.MANAGER.staff_id})`,/must carry the project/);

 // ---- 5. credit notes carry the service and wording, and the same single correction ----
 const cr=async()=>(await tx`select * from erp_private.invoice_credit_notes where credit_note_id=${cn.credit_note_id}`)[0];
 assert.deepEqual([(await cr()).lines[0].service_code,(await cr()).lines[0].description],['TAX-COMP','Return filing for October']);
 await act('MANAGER',{action:'credit_note_submit',credit_note_id:cn.credit_note_id,revision:String((await cr()).revision)});
 const cfix=(role,text)=>(async()=>act(role,{action:'credit_note_narration',credit_note_id:cn.credit_note_id,revision:String((await cr()).revision),line_no:0,description:text}))();
 await refuse(cfix('MANAGER','By its preparer'),e=>e.status===403);await cfix('PARTNER','Part of October filing not delivered');await refuse(cfix('PARTNER','Again'),/already been corrected once/);
 await act('PARTNER',{action:'credit_note_issue',credit_note_id:cn.credit_note_id,revision:String((await cr()).revision)});
 await refuse(cfix('PARTNER','After issue'),/locked/);

 // ---- 6. a recurring line starts one schedule for that project and service, and each period drafts once ----
 const rec=(o={})=>line({billing_type:'Recurring',recurrence_frequency:'Monthly',next_billing_date:'2026-11-01',...o});
 await refuse(save('ASSISTANT',{lines:[rec({next_billing_date:'2026-10-01'})]}),/must be after the invoice date/);
 await refuse(save('ASSISTANT',{lines:[rec(),rec()]}),/already recurring on another line/);
 await refuse(save('ASSISTANT',{lines:[rec({line_type:'Disbursement'})]}),/billed once/);
 const fees=()=>tx`select * from erp_private.recurring_fee_schedules where project_id=${P} order by created_at`;
 const R=(await save('ASSISTANT',{invoice_date:'2026-10-03',lines:[rec(),line({description:'Once only'})]})).invoice_id;
 const done=await post(R);assert.equal(done.schedules[0].result,'started');
 let fee=await fees();assert.equal(fee.length,1);assert.deepEqual([fee[0].service_code,fee[0].frequency,num(fee[0].amount_ex_vat),fee[0].status],['TAX-COMP','Monthly',10000,'Active']);
 // reset holds it; posting the corrected invoice brings it back with the new amount, still one schedule
 await step('MANAGER','invoice_reset_to_draft',R,{reason:'Fictional: the monthly fee was wrong'});assert.equal((await fees())[0].status,'Paused');
 await act('ASSISTANT',{action:'invoice_edit',invoice_id:R,revision:await rev(R),description:'Fictional fee',invoice_date:'2026-10-03',due_date:'2026-10-31',lines:[rec({unit_price:12000})]});
 await post(R);fee=await fees();assert.deepEqual([fee.length,fee[0].status,num(fee[0].amount_ex_vat)],[1,'Active',12000]);
 await tx`update erp_private.recurring_fee_schedules set starts_on=(now() at time zone 'Africa/Nairobi')::date where project_id=${P}`;
 await tx`update erp_private.firms set invoice_due_days=30 where firm_id=${F}`;
 assert.equal((await tx`select erp_private.run_recurring_fee_drafts() n`)[0].n,1);assert.equal((await tx`select erp_private.run_recurring_fee_drafts() n`)[0].n,0,'the same period is not drafted twice');
 const auto=(await tx`select *,due_date-invoice_date as days from erp_private.invoices where recurring_fee_schedule_id=${fee[0].fee_schedule_id}`)[0];
 assert.deepEqual([auto.status,auto.days,auto.lines[0].service_code,auto.lines[0].billing_type,auto.lines[0].recurrence_frequency],['Draft',30,'TAX-COMP','Recurring','Monthly']);
 await step('ASSISTANT','invoice_submit',auto.invoice_id);await step('MANAGER','invoice_check',auto.invoice_id,{decision:'pass'});await step('PARTNER','invoice_post',auto.invoice_id);assert.equal((await fees()).length,1,'posting the drafted period does not start a second schedule');
 // another service on the same project may recur too; a third for the same service joins the first
 await act('PARTNER',{action:'fee_schedule_add',project_id:P,service_code:'TAX-KRA',frequency:'Annually',amount_ex_vat:5000,starts_on:'2030-01-01'});assert.equal((await fees()).length,2);
 await refuse(act('PARTNER',{action:'fee_schedule_add',project_id:P,frequency:'Monthly',amount_ex_vat:5000,starts_on:'2030-01-01'}),/already has a recurring fee/);
 const R2=(await save('ASSISTANT',{invoice_date:'2026-10-04',lines:[rec()]})).invoice_id;assert.equal((await post(R2)).schedules[0].result,'already running');assert.equal((await fees()).length,2);
 // voiding the invoice that started an unused schedule ends it
 const R3=(await save('ASSISTANT',{project_id:P3,invoice_date:'2026-10-04',lines:[rec({next_billing_date:'2030-01-01'})]})).invoice_id;await post(R3);
 await step('PARTNER','invoice_void',R3,{reason:'Fictional: raised in error'});
 assert.equal((await tx`select status from erp_private.recurring_fee_schedules where project_id=${P3}`)[0].status,'Cancelled');

 // ---- 7. printing and sending are dated events and never change the invoice ----
 await refuse(act('ASSISTANT',{action:'invoice_event_record',invoice_id:B,kind:'Sent by email'}),/Post the invoice before sending it/);
 const before=await rev(R2);await act('ASSISTANT',{action:'invoice_event_record',invoice_id:R2,kind:'Sent by email',detail:'accounts@fictional.example'});
 assert.equal(await rev(R2),before);assert.deepEqual((await as('MANAGER',()=>tx`select kind,document_status from erp_private.invoice_events where invoice_id=${R2}`)).map(x=>({...x})),[{kind:'Sent by email',document_status:'Posted'}]);
 await refuse(tx`update erp_private.invoice_events set kind='Printed'`,/./);
});
