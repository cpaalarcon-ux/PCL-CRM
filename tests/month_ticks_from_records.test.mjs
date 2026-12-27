// Ticks worked out from the records (27 Dec 2026): proved from real lines, named when missing, and refused when the records change after submission.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const activate=async pid=>{await db.exec('set session_replication_role=replica');await db.query(`update erp_private.projects set status='Active' where project_id=$1`,[pid]);await db.exec('reset session_replication_role');};
const q=(role,sql,...v)=>as(role,async()=>(await db.query(sql,v)).rows);
test('ticks come from the records: a complete week needs no words, a late line stops the clearance, and the close compares the bank with the ledger',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const s=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(s);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'V3QA','Fictional firm')`;
 for(const [key,cat] of [['PARTNER','PARTNER'],['MANAGER','MANAGER'],['MANAGER2','MANAGER'],['SUPERVISOR','SUPERVISOR'],['ASSISTANT','ASSISTANT'],['ASSISTANT2','ASSISTANT'],['INTERN','INTERN']]){const a=actors[key]={staff_id:id(),auth_user_id:id(),session:id(),category_code:cat};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${key},${key.toLowerCase()},${'Fictional '+key},${cat},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,legal_entity_type,entity_evidence,year_end_month,year_end_day,opening_balance_status,opening_balance_note,opening_balance_confirmed_by,opening_balance_confirmed_at) values(${C},'Fictional client',${actors.ASSISTANT.staff_id},'Limited company','Certificate of incorporation sighted',12,31,'No opening balances','New company, no opening balances',${actors.PARTNER.staff_id},now())`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,status) values(${P},${C},${F},'Fictional tax engagement','TAX-COMP',${actors.MANAGER.staff_id},'Draft')`;await activate(P);
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors.SUPERVISOR.staff_id},${F},'SUPERVISOR')`;
 const A=actors.ASSISTANT.staff_id,D=id(),T=id();
 const wp=(await q('MANAGER','select erp_private.month_open($1,$2,$3) w',P,'2026-10-01',A))[0].w,over=async()=>(await q('MANAGER','select erp_private.month_overview($1) o',P))[0].o[0],week=(await over()).weeks[0].task_id;
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${A},${F},'ASSISTANT') on conflict do nothing`;
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P},${A},'Fictional task')`;
 await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D},${C},${F},${P},${T},'Working Papers','Fictional.xlsx',${'qa/'+D},100,${'a'.repeat(64)},'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',${A})`;
 const bankId=id();await tx`insert into erp_private.client_bank_accounts(bank_account_id,client_id,bank_name,kind,gl_code,created_by) values(${bankId},${C},'Fictional Bank','Bank current','10020',${A})`;
 const batch=async(dataset,from,to,bank=null)=>{const b=id();await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by,bank_account_id) values(${b},${P},${D},${dataset},1,${dataset},${from},${to},'{}',1,1,0,0,${A},${bank})`;return b;};
 let n=0;const line=async(b,dataset,norm,code=null)=>(await tx`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized,route,category_code,account_code) values(${b},${P},${C},${dataset},${++n},${'T-'+n},'{}',${JSON.stringify(norm)},${code?2:null},${code?'EXP01':null},${code}) returning row_id`)[0].row_id;
 const items=async()=>Object.fromEntries((await q('ASSISTANT','select erp_private.month_record_check($1) c',wp))[0].c.weeks[week].map(x=>[x.key,x]));
 assert.deepEqual(Object.values(await items()).filter(x=>!x.ok).map(x=>x.key),['sales','purchases','bank']);
 const sales=await batch('Sales','2026-10-01','2026-10-31'),buy=await batch('Purchases','2026-10-01','2026-10-31'),stmt=await batch('Bank','2026-10-01','2026-10-31',bankId);
 await db.exec('set session_replication_role=replica');
 await line(sales,'Sales',{date:'2026-10-03',amount:500});const bought=await line(buy,'Purchases',{date:'2026-10-04',amount:1000,vat:160,vat_category:'16%'},'61030');await line(stmt,'Bank',{date:'2026-10-05',credit:0,debit:1160});
 let it=await items();assert.equal(it.sales.ok&&it.purchases.ok&&it.bank.ok&&it.review.ok,true);assert.match(it.mapping.detail,/^1 bank line\(s\) not mapped$/);assert.match(it.reporting.detail,/^1 mapped line\(s\) not in a posted journal$/);
 await assert.rejects(()=>q('ASSISTANT',`select erp_private.month_week_submit($1,'{}')`,week),/mapping: 1 bank line.*reporting: 1 mapped line/);
 await db.exec('set session_replication_role=replica');
 await tx`update erp_private.workbook_rows set account_code='20000' where dataset='Bank'`;
 const per=id(),jr=id();await tx`insert into erp_private.ledger_periods(period_id,project_id,client_id,handling_firm_id,starts_on,ends_on,entity_type,entity_evidence,created_by) values(${per},${P},${C},${F},'2026-01-01','2026-12-31','Limited company','Fictional evidence',${A})`;
 await tx`insert into erp_private.ledger_journals(journal_id,period_id,project_id,kind,journal_date,reference,evidence,prepared_by,last_prepared_by,status,reviewed_by,posted_at) values(${jr},${per},${P},'Purchases','2026-10-04','T-1','Fictional evidence',${A},${A},'Posted',${actors.MANAGER.staff_id},now())`;
 await tx`insert into erp_private.ledger_lines(journal_id,project_id,line_no,account_code,debit,credit) values(${jr},${P},1,'61030',1000,0),(${jr},${P},2,'10020',0,1000)`;
 await tx`insert into erp_private.ledger_sources(source_kind,source_key,journal_id,project_id) values('Workbook row',${bought},${jr},${P})`;
 await db.exec('reset session_replication_role');
 assert.ok(Object.values(await items()).every(x=>x.ok),'every tick is proved');
 await q('ASSISTANT',`select erp_private.month_week_submit($1,'{}')`,week);
 const w=(await over()).weeks[0];assert.ok(Object.values(w.checklist).every(Boolean));assert.deepEqual(w.explanations,{});assert.equal(w.facts.length,6);
 // A line that arrives after the submission is a gap nobody explained.
 await db.exec('set session_replication_role=replica');await line(buy,'Purchases',{date:'2026-10-06',amount:50,vat:8,vat_category:'16%'});await db.exec('reset session_replication_role');
 await assert.rejects(()=>q('SUPERVISOR','select erp_private.month_week_clear($1,true)',week),/until these are resolved: 1 purchase or expense line/);
 await q('SUPERVISOR',`select erp_private.month_week_clear($1,false,'A late line still needs its account')`,week);
 await q('ASSISTANT',`select erp_private.month_week_submit($1,'{"mapping":"The supplier has not said what was bought"}')`,week);
 // An explanation lets the Assistant submit, but a line without an account holds the week until it is mapped.
 await assert.rejects(()=>q('SUPERVISOR','select erp_private.month_week_clear($1,true)',week),/cannot be cleared until these are resolved: 1 purchase or expense line/);
 const fix=async set=>{await db.exec('set session_replication_role=replica');await db.query(set);await db.exec('reset session_replication_role');};
 await fix(`update erp_private.workbook_rows set normalized=normalized||'{"vat_category":"Unconfirmed"}',route=2,category_code='EXP01',account_code='61030' where dataset='Purchases' and account_code is null`);
 await assert.rejects(()=>q('SUPERVISOR','select erp_private.month_week_clear($1,true)',week),/until these are resolved: 1 line\(s\) with VAT not confirmed/);
 await q('SUPERVISOR',`select erp_private.month_week_clear($1,false,'Confirm the VAT on the late line')`,week);
 await fix(`update erp_private.workbook_rows set normalized=normalized||'{"vat_category":"16%"}' where dataset='Purchases'`);
 // A Partner who is the only active person of the firm may prepare and clear, with a logged reason.
 const everyone=`staff_id<>'${actors.PARTNER.staff_id}'`;await fix(`update erp_private.staff_members set access_status='Inactive' where ${everyone}`);await fix(`update erp_private.tasks set assigned_to='${actors.PARTNER.staff_id}' where task_id='${week}'`);
 await q('PARTNER',`select erp_private.month_week_submit($1,'{"reporting":"The late line is posted next week"}')`,week);
 await assert.rejects(()=>q('PARTNER','select erp_private.month_week_clear($1,true)',week),/reason for clearing the week yourself/);
 await q('PARTNER',`select erp_private.month_week_clear($1,true,'I am the only person in the practice')`,week);
 assert.deepEqual((await tx`select action from erp_private.audit_events where record_key=${week} and action not in('INSERT','UPDATE') order by event_id`).map(e=>e.action).slice(-2),['WEEKLY_CLEARED','SOLE_PRACTITIONER_SELF_CLEARANCE']);
 await fix(`update erp_private.staff_members set access_status='Active' where ${everyone}`);await fix(`update erp_private.workbook_rows set route=null,category_code=null,account_code=null where dataset='Purchases' and normalized->>'date'='2026-10-06'`);assert.equal((await over()).cleared,1);
 const close=Object.fromEntries((await q('ASSISTANT','select erp_private.month_record_check($1) c',wp))[0].c.close.map(x=>[x.key,x]));
 assert.equal(close.balances.detail,'Fictional Bank differs from the ledger by KES 160.00');assert.equal(close.coverage.detail,'the last sales record is 3 Oct');assert.match(close.exceptions.detail,/1 purchase or expense line/);assert.match(close.setup.detail,/no verified tax profile.*opening balances|no verified tax profile/);
 await assert.rejects(()=>q('INTERN','select erp_private.month_record_check($1)',wp),/unavailable/);
});
