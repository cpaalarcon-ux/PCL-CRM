// iTax check (client file step 5b, 11 Dec 2026): any staff member on the client records what iTax shows (balances per tax head, TCC);
// evidence is the iTax reference OR an attached PDF, never both required; a check is never changed.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..');
const id=()=>crypto.randomUUID(),db=new PGlite(),actors={},F=id(),C=id(),OTHER=id(),DOC=id(),OTHER_DOC=id();
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
const shift=(iso,days)=>new Date(Date.parse(iso+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);

test('iTax check: recorded by staff on the client, reference or PDF as evidence, never changed',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'ITAX','Fictional iTax check firm')`;
 for(const role of ['PARTNER','SUPERVISOR','ASSISTANT','OUTSIDER','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role==='OUTSIDER'?'ASSISTANT':role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,kra_pin,owner_staff_id) values(${C},'Fictional iTax Client Ltd','P051234567X',${actors.PARTNER.staff_id})`;
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${OTHER},'Fictional Other Client Ltd',${actors.PARTNER.staff_id})`;
 for(const c of [C,OTHER])await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;
 const P=id();await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional tax compliance','TAX-COMP',${actors.PARTNER.staff_id})`;
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors.ASSISTANT.staff_id},${F},'ASSISTANT'),(${P},${actors.SUPERVISOR.staff_id},${F},'SUPERVISOR')`;
 for(const [d,c] of [[DOC,C],[OTHER_DOC,OTHER]])await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${d},${c},${F},'Tax Returns','itax-ledger.pdf',${'qa/'+d},100,${'e'.repeat(64)},'application/pdf',${actors.PARTNER.staff_id})`;
 tx.array=x=>'{'+x.map(v=>'"'+String(v).replace(/"/g,'\\"')+'"').join(',')+'}';
 const {itaxCheckAction}=await import('../supabase/functions/staff-workspace-v12/itax-check-actions.ts');
 const save=(role,fields)=>as(role,a=>itaxCheckAction(tx,a,{action:'itax_check_save',client_id:C,checked_on:today,tcc_status:'Not checked',...fields}));
 const read=role=>as(role,a=>itaxCheckAction(tx,a,{action:'itax_checks_read',client_id:C}));

 assert.equal((await read('SUPERVISOR')).latest,null,'no check yet');
 assert.equal((await read('SUPERVISOR')).state.stale,true,'no check reads as stale');
 assert.equal((await read('SUPERVISOR')).upload_firm_id,F,'the PDF is filed under the client\'s firm');
 await assert.rejects(()=>save('SUPERVISOR',{}),/iTax reference you read, or attach the iTax PDF/,'evidence is required');
 await assert.rejects(()=>save('SUPERVISOR',{evidence_reference:'ab'}),/at least 3 characters/);
 await assert.rejects(()=>save('SUPERVISOR',{evidence_reference:'LEDGER-1',checked_on:shift(today,1)}),/future/);
 await assert.rejects(()=>save('SUPERVISOR',{evidence_reference:'LEDGER-1',tcc_status:'Valid'}),/serial number, issue date and expiry date/);
 await assert.rejects(()=>save('SUPERVISOR',{evidence_reference:'LEDGER-1',tcc_status:'Valid',tcc_serial:'KRATCC1',tcc_issued_on:today,tcc_expires_on:today}),/after its issue date/);
 await assert.rejects(()=>save('SUPERVISOR',{evidence_reference:'LEDGER-1',balances:[{tax_head:'VAT',main_balance:'12.345'}]}),/two decimals/);
 await assert.rejects(()=>save('SUPERVISOR',{evidence_reference:'LEDGER-1',balances:[{tax_head:'VAT'},{tax_head:'VAT'}]}),/listed twice/);
 await assert.rejects(()=>save('SUPERVISOR',{evidence_reference:'LEDGER-1',balances:[{tax_head:'Stamp duty'}]}),/valid option/);
 await assert.rejects(()=>save('SUPERVISOR',{document_id:OTHER_DOC}),/not available/i,'a PDF from another client is refused');
 await assert.rejects(()=>save('OUTSIDER',{evidence_reference:'LEDGER-1'}),/not available/i,'staff not on the client cannot record a check');
 await assert.rejects(()=>save('INTERN',{evidence_reference:'LEDGER-1'}),/not available/i);

 // Reference only, no PDF: accepted (the PDF is never mandatory).
 const first=await save('ASSISTANT',{checked_on:shift(today,-40),evidence_reference:'iTax ledger 2026-10',tcc_status:'Valid',tcc_serial:'KRATCC0001',
  tcc_issued_on:shift(today,-300),tcc_expires_on:shift(today,20),balances:[{tax_head:'VAT',main_balance:'1,200.50',penalty_interest:'300',advance_payment:''},{tax_head:'PAYE',main_balance:'0'}],refund_payable:'',payment_plan:'5000'});
 assert.ok(first.itax_check_id);
 let r=await read('PARTNER');
 assert.equal(r.latest.evidence_reference,'iTax ledger 2026-10');
 assert.equal(r.latest.document_id,null);
 assert.equal(r.latest.checked_by_name,'Fictional ASSISTANT','an Assistant allocated to the client records a check; it keeps who recorded it');
 assert.deepEqual(r.latest.balances.map(b=>[b.tax_head,b.main_balance,b.penalty_interest,b.advance_payment]),[['PAYE',0,0,0],['VAT',1200.5,300,0]]);
 assert.equal(r.latest.refund_payable,null,'a blank other balance is not shown');
 assert.equal(r.latest.payment_plan,5000);
 assert.deepEqual(r.totals,{main_balance:1200.5,penalty_interest:300,advance_payment:0});
 assert.equal(r.state.stale,true,'a check older than 30 days is stale');
 assert.deepEqual(r.state.tcc,{status:'Valid',days_left:20,alert:true},'TCC alert inside 30 days of expiry');

 // PDF only, no reference: accepted. The newest check is the one shown; the earlier one is history.
 await save('PARTNER',{document_id:DOC,tcc_status:'Application in process'});
 r=await read('PARTNER');
 assert.equal(r.latest.document_name,'itax-ledger.pdf');
 assert.equal((await read('SUPERVISOR')).latest.document_id,DOC,'the attached PDF is shown as attached even where its name is outside the reader\'s document access');
 assert.equal(r.latest.evidence_reference,null);
 assert.equal(r.state.stale,false);
 assert.equal(r.history.length,1);
 assert.equal(r.earlier_tcc_count,1);

 // A check is never changed or removed.
 await assert.rejects(()=>tx`update erp_private.itax_checks set note='changed' where itax_check_id=${first.itax_check_id}`,/never changed/);
 await assert.rejects(()=>tx`delete from erp_private.itax_check_balances where itax_check_id=${first.itax_check_id}`,/never changed/);
 await assert.rejects(()=>as('PARTNER',()=>tx`update erp_private.itax_checks set note='changed'`),/permission denied/);
 // Every check is in the audit trail.
 assert.equal(Number((await tx`select count(*)::int n from erp_private.audit_events where table_name='itax_checks'`)[0].n),2);
});
