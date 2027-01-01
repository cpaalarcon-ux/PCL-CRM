import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {readyForLedger,checkJournal} from './helpers/client-mappings.mjs';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {ledgerAction}=await import('../supabase/functions/staff-workspace-v12/ledger-actions.ts');
const {annualTaxLedgerControl}=await import('../supabase/functions/staff-workspace-v12/ledger-actions.ts');
const {improvementAction}=await import('../supabase/functions/staff-workspace-v12/improvement-actions.ts');
const {accountingAction}=await import('../supabase/functions/staff-workspace-v12/accounting-actions.ts');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),F2=id(),C=id(),P=id(),P2=id(),D=id(),B=id(),T=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const call=(role,p)=>as(role,a=>improvementAction(tx,a,p)),map=(role,p)=>as(role,a=>accountingAction(tx,a,p));
test('Opening proposed from the previous year: closing balances, profit moved to retained earnings, draft only, independent post',async(t)=>{
 t.after(()=>db.close());
 const ledger=(role,p)=>as(role,a=>ledgerAction(tx,a,p,storage));let workbookBytes;const storage={download:async()=>({data:new Blob([workbookBytes])})};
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
 await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${B},${P},${D},'Purchases',1,'Purchases','2026-09-01','2026-09-30','{}',205,205,0,0,${actors.ASSISTANT.staff_id})`;
 await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional verified incorporation',year_end_month=12,year_end_day=31 where client_id=${C}`;
 await readyForLedger(tx,C);
 const setup=await ledger('MANAGER',{action:'ledger_period_create',project_id:P,starts_on:'2026-01-01',ends_on:'2026-12-31'}),base={project_id:P,period_id:setup.period_id};
 const mapAdd=(role,code,from,srcCode)=>call(role,{action:'v3_client_account_mapping_add',client_id:C,source_account_code:srcCode,source_account_name:'Fictional source '+srcCode,erp_account_code:code,effective_from:from});
 const entry=(code,debit,credit)=>({account_code:code,debit,credit,source_status:'Confirmed',source_reference:'Fictional source statement'});
 const read=(role,b,jid)=>ledger(role,{...b,action:'ledger_journal_read',journal_id:jid});
 const postJournal=async(b,jid)=>{const r=(await read('ASSISTANT',b,jid)).journal.revision;await ledger('ASSISTANT',{...b,action:'ledger_journal_submit',journal_id:jid,revision:r});await checkJournal(tx,jid);const r2=(await read('ASSISTANT',b,jid)).journal.revision;await ledger('PARTNER',{...b,action:'ledger_journal_review',journal_id:jid,revision:r2,status:'Posted',review_note:'Fictional independent review of this entry.'});};
 for(const [code,src] of [['10000','FX-BANK'],['31000','FX-RE'],['40000','FX-SALES'],['60000','FX-EXP']])await mapAdd('MANAGER',code,'2020-01-01',src);
 const opening=await ledger('ASSISTANT',{...base,action:'ledger_journal_save',kind:'Opening',reference:'OPEN-2026',journal_date:'2026-01-01',evidence:'Fictional approved schedules',lines:[entry('10000',100000,0),entry('31000',0,100000)]});
 await postJournal(base,opening.journal_id);
 const adj=await ledger('ASSISTANT',{...base,action:'ledger_journal_save',kind:'Adjustment',reference:'ADJ-2026',journal_date:'2026-06-30',description:'Fictional sales and expense',evidence:'Fictional evidence',lines:[entry('10000',5000,0),entry('40000',0,5000),entry('60000',2000,0),entry('10000',0,2000)]});
 await postJournal(base,adj.journal_id);
 const next=await ledger('MANAGER',{action:'ledger_period_create',project_id:P,starts_on:'2027-01-01',ends_on:'2027-12-31'}),b2={project_id:P,period_id:next.period_id};
 const prev={...b2,source_period_id:setup.period_id};
 await t.test('only a Manager or Partner can propose; the source year must end the day before',async()=>{
  await assert.rejects(()=>ledger('ASSISTANT',{...prev,action:'ledger_opening_propose'}),/Manager or Partner/);
  await assert.rejects(()=>ledger('MANAGER',{...b2,action:'ledger_opening_propose',source_period_id:next.period_id}),/day before/);
 });
 await t.test('preview carries balance sheet accounts and moves profit to retained earnings without saving',async()=>{
  const r=await ledger('MANAGER',{...prev,action:'ledger_opening_propose'});
  assert.equal(r.saved,false);
  const by=Object.fromEntries(r.lines.map(l=>[l.account_code,l]));
  assert.deepEqual(Object.keys(by).sort(),['10000','31000']);
  assert.equal(by['10000'].debit,103000);assert.equal(by['31000'].credit,103000);
  assert.equal(r.profit_moved_to_retained,3000);assert.equal(r.total_debit,r.total_credit);assert.equal(r.retained_account.code,'31000');
  assert.equal((await tx`select count(*)::int n from erp_private.ledger_journals where period_id=${next.period_id}`)[0].n,0);
 });
 await t.test('save needs confirmation, creates a Draft Opening journal and posts nothing',async()=>{
  await assert.rejects(()=>ledger('MANAGER',{...prev,action:'ledger_opening_propose',mode:'save'}),/Confirm/);
  const r=await ledger('MANAGER',{...prev,action:'ledger_opening_propose',mode:'save',confirm_proposal:true});
  assert.equal(r.saved,true);
  const j=(await tx`select kind,status,journal_date::text d,reference,source_snapshot from erp_private.ledger_journals where journal_id=${r.journal_id}`)[0];
  assert.equal(j.kind,'Opening');assert.equal(j.status,'Draft');assert.equal(j.d,'2027-01-01');assert.equal(j.source_snapshot.kind,'Prior year closing');
  assert.equal((await tx`select count(*)::int n from erp_private.ledger_journals where period_id=${next.period_id} and status='Posted'`)[0].n,0);
  assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action='OPENING_PROPOSED_FROM_PRIOR_YEAR'`)[0].n,1);
 });
 await t.test('a second proposal is refused and lists no difference when the draft matches; a changed draft shows the difference',async()=>{
  await assert.rejects(()=>ledger('MANAGER',{...prev,action:'ledger_opening_propose',mode:'save',confirm_proposal:true}),/already exists/);
  const same=await ledger('MANAGER',{...prev,action:'ledger_opening_propose'});
  assert.equal(same.existing_opening.length,1);assert.deepEqual(same.variance,[]);
  const jid=same.existing_opening[0].journal_id,rev=(await read('MANAGER',b2,jid)).journal.revision;
  await ledger('MANAGER',{...b2,action:'ledger_journal_save',kind:'Opening',journal_id:jid,revision:rev,reference:'OPEN-2027-CARRIED',journal_date:'2027-01-01',evidence:'Fictional edit',lines:[entry('10000',103500,0),entry('31000',0,103500)]});
  const diff=await ledger('MANAGER',{...prev,action:'ledger_opening_propose'});
  assert.deepEqual(diff.variance.map(v=>[v.account_code,v.difference]).sort(),[['10000',500],['31000',-500]]);
 });
 await t.test('the draft is posted only by a different person through the usual steps',async()=>{
  const jid=(await ledger('MANAGER',{...prev,action:'ledger_opening_propose'})).existing_opening[0].journal_id;
  const rev=(await read('MANAGER',b2,jid)).journal.revision;
  await ledger('MANAGER',{...b2,action:'ledger_journal_save',kind:'Opening',journal_id:jid,revision:rev,reference:'OPEN-2027-CARRIED',journal_date:'2027-01-01',evidence:'Fictional restored to proposal',lines:[entry('10000',103000,0),entry('31000',0,103000)]});
  const r1=(await read('MANAGER',b2,jid)).journal.revision;
  await ledger('MANAGER',{...b2,action:'ledger_journal_submit',journal_id:jid,revision:r1});await checkJournal(tx,jid);
  const r2=(await read('MANAGER',b2,jid)).journal.revision;
  await assert.rejects(()=>ledger('MANAGER',{...b2,action:'ledger_journal_review',journal_id:jid,revision:r2,status:'Posted',review_note:'Fictional self review attempt.'}),/different/);
  const post=()=>ledger('PARTNER',{...b2,action:'ledger_journal_review',journal_id:jid,revision:r2,status:'Posted',review_note:'Fictional independent review of the carried balances.'});
  // Since 1 Jan 2027 carried balances wait for the approved closing of the year they come from. The closing itself is tested in year_closure.test.mjs.
  await assert.rejects(post,/not closed yet/);
  await db.exec('set session_replication_role=replica');
  await tx`insert into erp_private.ledger_year_closures(period_id,client_id,project_id,version,status,gates,needs_partner,balances,balances_digest,note,prepared_by,reviewed_by,reviewed_at,review_note) values(${setup.period_id},${C},${P},1,'Approved','[]'::jsonb,false,erp_private.ledger_year_balances(${setup.period_id}::uuid),'fictional','Fictional closing',${actors.MANAGER.staff_id},${actors.PARTNER.staff_id},now(),'Fictional approval')`;
  await tx`update erp_private.ledger_periods set status='Closed',closed_by=${actors.PARTNER.staff_id},closed_at=now(),closed_snapshot='{}'::jsonb where period_id=${setup.period_id}`;
  await db.exec('set session_replication_role=origin');
  await post();
  assert.equal((await tx`select status from erp_private.ledger_journals where journal_id=${jid}`)[0].status,'Posted');
  assert.deepEqual((await ledger('MANAGER',{...prev,action:'ledger_opening_propose'})).variance,[]);
 });
});
