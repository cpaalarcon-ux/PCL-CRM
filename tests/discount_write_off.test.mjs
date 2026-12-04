import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {suiteAction,suiteRead,setPdfLib}=await import('../supabase/functions/staff-workspace-v12/suite-actions.ts');
let PDFLib;try{PDFLib=require('pdf-lib');}catch{PDFLib=require(path.resolve(import.meta.dirname,'..','supabase/functions/staff-workspace-v6/node_modules/pdf-lib'));}
setPdfLib(PDFLib);
import {defaultActionRights,rightsForRequest} from '../staff-action-rights.mjs';
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),F2=id(),C=id(),P=id(),P2=id(),T=id(),T2=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const act=(role,p)=>as(role,a=>suiteAction(tx,a,p)),num=x=>Number(x);

test('Discounts and write-offs: a Manager issues small agreed discounts, a Partner everything else and every write-off',async t=>{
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
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P},${actors.ASSISTANT.staff_id},'Fictional filing task')`;
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T2},${P2},${actors.ASSISTANT.staff_id},'Other firm task')`;
 const draft=async(project,line,when='2026-10-01')=>(await act('PARTNER',{action:'invoice_save',project_id:project,request_id:id(),description:'Fictional fee',invoice_date:when,due_date:'2026-10-31',lines:[line]})).invoice_id;
 const post=async inv=>{const rev=async()=>(await tx`select revision from erp_private.invoices where invoice_id=${inv}`)[0].revision,o={override_reason:'Fictional test: one Partner prepares, checks and posts'};await act('PARTNER',{action:'invoice_submit',invoice_id:inv,revision:await rev()});await act('PARTNER',{action:'invoice_check',decision:'pass',invoice_id:inv,revision:await rev(),...o});return (await act('PARTNER',{action:'invoice_post',invoice_id:inv,revision:await rev(),...o})).invoice_number;};
 await tx`insert into erp_private.staff_capabilities(staff_id,capability) values(${actors.MANAGER.staff_id},'FINANCE')`;
 const sav=(role,inv,lines,o={})=>act(role,{action:'credit_note_save',invoice_id:inv,request_id:id(),reason_code:'Fee agreed down',reason:'Fictional agreed discount for early payment',lines,...o});
 const cn=async cid=>(await tx`select * from erp_private.invoice_credit_notes where credit_note_id=${cid}`)[0];
 const run=async(role,action,cid,o={})=>act(role,{action,credit_note_id:cid,revision:String((await cn(cid)).revision),...o});
 const credited=async i=>num((await tx`select erp_private.invoice_credited(${i}) c`)[0].c);
 const invA=await draft(P,{description:'Return filing',quantity:1,unit_price:10000,vat_rate:16});await post(invA);
 assert.equal(num((await tx`select manager_discount_limit_pct p from erp_private.firms where firm_id=${F}`)[0].p),5,'the limit starts at 5%');
 // 5% of the 10,000 net is 500. A Partner prepares a 400 discount; the Manager (a different person) may issue it.
 const d1=(await sav('PARTNER',invA,[{line_no:0,net:400}])).credit_note_id;await run('PARTNER','credit_note_submit',d1);
 await run('MANAGER','credit_note_issue',d1);assert.equal((await cn(d1)).status,'Issued');assert.equal((await cn(d1)).issued_by,actors.MANAGER.staff_id);
 // 600 is above the limit: the Manager is refused, a Partner issues.
 const d2=(await sav('MANAGER',invA,[{line_no:0,net:600}])).credit_note_id;await run('MANAGER','credit_note_submit',d2);
 await assert.rejects(run('MANAGER','credit_note_issue',d2),/more than 5% of the invoice/);
 await run('PARTNER','credit_note_issue',d2);assert.equal((await cn(d2)).status,'Issued');
 // A Manager cannot issue a discount they prepared, a short reason, or a credit note for another reason.
 const d3=(await sav('MANAGER',invA,[{line_no:0,net:50}])).credit_note_id;await run('MANAGER','credit_note_submit',d3);
 await assert.rejects(run('MANAGER','credit_note_issue',d3),/cannot issue it/);
 const d4=(await sav('PARTNER',invA,[{line_no:0,net:50}],{reason:'Fee down'})).credit_note_id;await run('PARTNER','credit_note_submit',d4);
 await assert.rejects(run('MANAGER','credit_note_issue',d4),/at least 10 characters/);
 const d5=(await sav('PARTNER',invA,[{line_no:0,net:50}],{reason_code:'Billing error'})).credit_note_id;await run('PARTNER','credit_note_submit',d5);
 await assert.rejects(run('MANAGER','credit_note_issue',d5),/Fee agreed down/);
 // The limit is the firm's to set: at 0% the Manager issues nothing.
 await tx`update erp_private.firms set manager_discount_limit_pct=0 where firm_id=${F}`;
 const d6=(await sav('PARTNER',invA,[{line_no:0,net:10}])).credit_note_id;await run('PARTNER','credit_note_submit',d6);
 await assert.rejects(run('MANAGER','credit_note_issue',d6),/more than 0% of the invoice/);
 await tx`update erp_private.firms set manager_discount_limit_pct=5 where firm_id=${F}`;
 // ---- write-offs --------------------------------------------------------------------------------------------------------------------------------------------
 const owed0=11600-464-696;assert.equal(await credited(invA),1160);
 const wo=(role,o)=>act(role,{action:'invoice_write_off',invoice_id:invA,request_id:id(),amount:1000,reason:'Fictional: the client closed and cannot pay',...o});
 await assert.rejects(wo('MANAGER'),/Partner/);
 await assert.rejects(wo('PARTNER',{reason:'bad debt'}),/at least 10 characters/);
 await assert.rejects(wo('PARTNER',{amount:owed0+1}),/cannot be more than/);
 await assert.rejects(wo('PARTNER',{amount:0}),/Enter the amount/);
 await assert.rejects(as('MANAGER',()=>tx`insert into erp_private.invoice_write_offs(request_id,invoice_id,project_id,client_id,firm_id,amount,reason,written_off_by) values(${id()},${invA},${P},${C},${F},10,'Fictional direct insert',${actors.MANAGER.staff_id})`),/Only an Engagement Partner/);
 const w1=(await wo('PARTNER')).write_off_id;
 assert.equal(await credited(invA),2160,'the balance counts the write-off');
 assert.equal(num((await tx`select erp_private.invoice_written_off(${invA}) w`)[0].w),1000);
 await assert.rejects(tx`update erp_private.invoices set status='Void',void_reason='Fictional correction' where invoice_id=${invA}`,/write-off/,'an invoice with a write-off cannot be voided');
 await assert.rejects(wo('PARTNER',{amount:owed0}),/cannot be more than/,'only what is still owed');
 await assert.rejects(act('PARTNER',{action:'invoice_write_off_reverse',write_off_id:w1,reason:'short'}),/at least 10 characters/);
 await assert.rejects(act('MANAGER',{action:'invoice_write_off_reverse',write_off_id:w1,reason:'Fictional: written off by mistake'}),/Partner/);
 await act('PARTNER',{action:'invoice_write_off_reverse',write_off_id:w1,reason:'Fictional: written off by mistake'});
 assert.equal(await credited(invA),1160,'reversing restores the balance');
 await assert.rejects(act('PARTNER',{action:'invoice_write_off_reverse',write_off_id:w1,reason:'Fictional: reversing it twice'}),/already reversed/);
 await assert.rejects(tx`update erp_private.invoice_write_offs set amount=1 where write_off_id=${w1}`,/cannot be edited|Only an Engagement Partner/);
 // rights: a Manager holds the discount issue right but not the write-off right
 const {areaForStaffAction}=await import('../supabase/functions/staff-workspace-v12/staff-access-control.mjs');
 assert.equal(areaForStaffAction('invoice_write_off'),'billing_wip');
});
