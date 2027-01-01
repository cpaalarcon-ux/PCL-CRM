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
const {yearGates,openingDifference}=await import('../supabase/functions/staff-workspace-v12/year-gate-rules.mjs');
const {mapAllAccounts}=await import('./helpers/client-mappings.mjs');
// Closing a client's financial year through the six gates, carrying its balances into the next year once, and reopening it.
const cell=(kind,state='')=>({kind,state,note:''});
const sound=(x={})=>({identity:{pin:true,entity:true,evidence:true,year_end:true},activities:1,tax_profile:true,letter:true,issues:[],ppe:{relevant:false,ok:true,problems:[]},report:'Approved',ended:true,unposted:0,close_needed:true,close_posted:true,balanced:true,reasons:{},
 cells:Object.fromEntries(['year','sales','purchases','payroll','bank','journals','stock','returns','annual'].map(k=>[k,cell('done')])),...x});
test('a gate is met only when every check is done, and missing work is never read as nil',()=>{
 assert.equal(yearGates(sound()).met,true);assert.equal(yearGates(sound()).needs_partner,false);
 const open=(x,key)=>{const r=yearGates(sound(x)),c=r.gates.flatMap(g=>g.checks).filter(c=>!['done','na'].includes(c.kind));assert.equal(r.met,false);assert.deepEqual(c.map(c=>c.key),[key]);return c[0];};
 open({letter:false},'letter');open({identity:{pin:false,entity:true,evidence:true,year_end:true}},'identity');open({report:'Submitted'},'report');open({ended:false},'ended');open({unposted:1},'unposted');open({close_posted:false},'close_journal');
 open({issues:['Bank close – Statements: two months are missing.']},'bank_close');open({issues:['Supplier ledger – differs by 5.00']},'suppliers');open({issues:['The trial balance does not balance.'],balanced:false},'balanced');open({ppe:{relevant:true,ok:false,problems:['Drafts wait.']}},'ppe');
 const cells={...sound().cells,payroll:cell('none','0 of 12')},reason='The client has no staff, confirmed by the signed letter.';
 assert.equal(open({cells},'payroll').can_claim,true);assert.equal(open({cells,reasons:{payroll:'none'}},'payroll').can_claim,true);
 const claimed=yearGates(sound({cells,reasons:{payroll:reason}}));assert.equal(claimed.met,true);assert.equal(claimed.needs_partner,true);
 // Work that was started cannot be explained away, and neither can a check of another kind.
 assert.equal(open({cells:{...sound().cells,payroll:cell('work','3 of 12')},reasons:{payroll:reason}},'payroll').can_claim,false);
 assert.equal(open({cells:{...sound().cells,returns:cell('none')},reasons:{returns:reason}},'returns').can_claim,false);
 assert.deepEqual(openingDifference({'10000':10000,'31000':-4000,'40000':-6000},'31000',[{account_code:'10000',debit:90,credit:0},{account_code:'31000',debit:0,credit:90}]).map(x=>[x.account_code,x.debit,x.credit]),[['10000',10,0],['31000',0,10]]);
});
test('the closing screen names the open checks, offers only what the person may do, and shows a next year that differs',async()=>{
 const {yearGatesBody,claimChecks}=await import('../staff-year-close.mjs'),esc=v=>String(v??'').replaceAll('<','&lt;'),h={esc,money:String,table:(a,b)=>JSON.stringify(b),btn:(k,l)=>`[${k}]`,leader:true},no={ask:false,decide:false,withdraw:false,reopen:false};
 const x={...yearGates(sound({letter:false,cells:{...sound().cells,bank:cell('none','0 of 12')}})),starts_on:'2026-01-01',ends_on:'2026-12-31',status:'Open',closures:[],previous:null,next:null,can:no};
 let t=yearGatesBody(x,h);assert.match(t,/2 checks are still open/);assert.doesNotMatch(t,/yg-submit|yg-review|yg-reopen/);assert.deepEqual(claimChecks(x).map(c=>c.key),['bank']);
 t=yearGatesBody({...x,...yearGates(sound()),can:{...no,ask:true}},h);assert.match(t,/Every check is met.*yg-submit/s);
 t=yearGatesBody({...x,closures:[{status:'Returned',review_note:'<b>Check stock',reviewed_name:'Asha'}]},h);assert.match(t,/Returned by Asha.*&lt;b>Check stock/s);
 t=yearGatesBody({...x,previous:{state:'Differs',closed:true,opening:'Posted',rows:[{account_code:'10000',closing:5,opening:4,difference:1}]}},h);assert.match(t,/do not agree.*yg-adjust/s);
 assert.match(yearGatesBody({error:'Not now'},h),/Not now/);assert.match(yearGatesBody(null,h),/Loading/);
});
test('A year passes its gates, is closed by a second person, carried forward once, reopened by a Partner and the next opening corrected',async(t)=>{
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
 const setup=await ledger('MANAGER',{action:'ledger_period_create',project_id:P,starts_on:'2025-01-01',ends_on:'2025-12-31'}),base={project_id:P,period_id:setup.period_id};
 await mapAllAccounts(tx,as,C);
 const entry=(code,debit,credit)=>({account_code:code,debit,credit,source_status:'Confirmed',source_reference:'Fictional source statement'});
 const read=(role,b,jid)=>ledger(role,{...b,action:'ledger_journal_read',journal_id:jid});
 const post=async(b,jid)=>{let v=(await read('ASSISTANT',b,jid)).journal.revision;await ledger('MANAGER',{...b,action:'ledger_journal_submit',journal_id:jid,revision:v});await checkJournal(tx,jid);v=(await read('ASSISTANT',b,jid)).journal.revision;await ledger('PARTNER',{...b,action:'ledger_journal_review',journal_id:jid,revision:v,status:'Posted',review_note:'Fictional independent review of this entry.'});};
 const save=(b,kind,reference,journal_date,lines)=>ledger('ASSISTANT',{...b,action:'ledger_journal_save',kind,reference,journal_date,description:'Fictional entry',evidence:'Fictional approved source',lines});
 const gates=(role='MANAGER',b=base)=>ledger(role,{...b,action:'ledger_year_gates_read'}),openOf=g=>g.gates.flatMap(x=>x.checks).filter(c=>!['done','na'].includes(c.kind)).map(c=>c.key);
 await post(base,(await save(base,'Opening','OPEN-2025','2025-01-01',[entry('10000',100000,0),entry('31000',0,100000)])).journal_id);
 for(let m=1;m<=12;m++)await post(base,(await save(base,'Adjustment','ADJ-'+m,`2025-${String(m).padStart(2,'0')}-15`,[entry('10000',100,0),entry('60000',50,0),entry('40000',0,150)])).journal_id);
 const reasons=Object.fromEntries(['sales','purchases','payroll','bank','annual'].map(k=>[k,'Fictional reason: the client confirmed in writing that there was none.'])),submit=(role,x={})=>ledger(role,{...base,action:'ledger_year_gates_submit',note:'Fictional closing checks completed.',reasons,...x});
 await t.test('open checks are named, and the year cannot be closed around them',async()=>{
  const g=await gates();assert.equal(g.met,false);assert.equal(g.can.ask,false);for(const k of ['activity','tax','letter','report','close_journal'])assert.ok(openOf(g).includes(k),k);
  await assert.rejects(()=>submit('MANAGER'),/still open/);await assert.rejects(()=>ledger('INTERN',{...base,action:'ledger_year_gates_read'}));
  await assert.rejects(()=>as('PARTNER',a=>tx`update erp_private.ledger_periods set status='Closed',closed_by=${a.staff_id},closed_at=now(),closed_snapshot='{}'::jsonb where period_id=${setup.period_id}`),/closing checks/);
  await assert.rejects(()=>as('MANAGER',()=>tx`select erp_private.ledger_year_close_submit(${setup.period_id}::uuid,'[]'::jsonb,'Fictional direct request')`),/still open/);
 });
 const M=actors.MANAGER.staff_id,PA=actors.PARTNER.staff_id;
 await db.exec('set session_replication_role=replica');
 await tx`update erp_private.clients set kra_pin='P000000001A' where client_id=${C}`;
 await tx`insert into erp_private.client_activities(activity_id,client_id,activity_code,is_primary,pack_code,activity_name,income_stream,effective_from,evidence,created_by) values(${id()},${C},'consultancy',true,'Consultancy','Fictional consultancy','Business','2020-01-01','Fictional evidence',${M})`;
 await tx`insert into erp_private.client_tax_profiles(client_id,entity_type,residency,regime,obligations,effective_from,effective_to,notes,status,created_by,verified_by,verified_at) values(${C},'Company','Resident','Standard',${tx.array(['IT'])}::text[],'2025-01-01','2025-12-31','Fictional profile','Verified',${M},${PA},now())`;
 await tx`insert into erp_private.client_letter_records(client_id,reference,document_id,signed_on,recorded_by,confirmed_by,confirmed_at) values(${C},'FICT-LETTER-1',${D},'2025-01-01',${M},${PA},now())`;
 await tx`insert into erp_private.ledger_report_reviews(project_id,period_id,report_kind,starts_on,as_of,snapshot,snapshot_digest,prepared_note,status,prepared_by,reviewed_by,reviewed_at,review_note) values(${P},${setup.period_id},'Year end','2025-01-01','2025-12-31','{}'::jsonb,${'a'.repeat(64)},'Fictional report note','Approved',${M},${PA},now(),'Fictional report review')`;
 await db.exec('set session_replication_role=origin');
 await post(base,(await ledger('MANAGER',{...base,action:'ledger_year_close_prepare'})).journal_id);
 let asked;
 await t.test('a reason closes a check that does not apply, and then only another person who is a Partner approves',async()=>{
  const g=await gates();assert.equal(g.can.ask,true);
  await assert.rejects(()=>submit('MANAGER',{reasons:{}}),/still open/);await assert.rejects(()=>submit('ASSISTANT'),/Supervisor, Manager or Partner/);
  assert.deepEqual(openOf(await gates('SUPERVISOR')),openOf(g));asked=await submit('SUPERVISOR');await assert.rejects(()=>submit('MANAGER'),/already waiting/);
  const r=(role,x={})=>ledger(role,{...base,action:'ledger_year_gates_review',closure_id:asked.closure_id,status:'Approved',note:'Fictional review of the closing.',...x});
  await assert.rejects(()=>r('SUPERVISOR'),/Manager or Partner/);await assert.rejects(()=>r('MANAGER'),/a Partner must approve/);
  assert.equal((await gates('PARTNER')).can.decide,true);await r('PARTNER');
  const c=await gates('PARTNER');assert.equal(c.status,'Closed');assert.equal(c.can.reopen,true);
  await assert.rejects(()=>save(base,'Adjustment','LATE-1','2025-12-31',[entry('10000',1,0),entry('31000',0,1)]),/closed|Closed/);
  assert.ok((await ledger('PARTNER',{...base,action:'ledger_year_gates_read',export:true})).base64.length>1000);
 });
 const next=await ledger('MANAGER',{action:'ledger_period_create',project_id:P,starts_on:'2026-01-01',ends_on:'2026-12-31'}),b2={project_id:P,period_id:next.period_id};
 await t.test('the closing is carried into the next year once, without naming the year it comes from',async()=>{
  const pv=await ledger('MANAGER',{...b2,action:'ledger_opening_propose'});assert.equal(pv.source_period_id,setup.period_id);assert.equal(pv.source_closed,true);
  const made=await ledger('MANAGER',{...b2,action:'ledger_opening_propose',mode:'save',confirm_proposal:true});await post(b2,made.journal_id);
  await assert.rejects(()=>ledger('MANAGER',{...b2,action:'ledger_opening_propose',mode:'save',confirm_proposal:true}));
  assert.equal((await gates('MANAGER',b2)).previous.state,'Agrees');assert.equal((await gates()).next.opening.state,'Agrees');
 });
 await t.test('a reopened year is closed again with a new version, and the next opening is corrected by one reviewed adjustment',async()=>{
  const reopen=(role,reason='Fictional late supplier invoice found after the closing.')=>ledger(role,{...base,action:'ledger_year_reopen',reason});
  await assert.rejects(()=>reopen('MANAGER'),/Partner/);await reopen('PARTNER');assert.equal((await gates()).previous,null);assert.equal((await gates('MANAGER',b2)).previous.state,'Not closed');
  await post(base,(await save(base,'Adjustment','LATE-2','2025-12-31',[entry('31000',40,0),entry('10000',0,40)])).journal_id);
  await assert.rejects(()=>ledger('MANAGER',{...b2,action:'ledger_opening_adjust'}),/Close the year before/);
  const again=await submit('SUPERVISOR');await ledger('PARTNER',{...base,action:'ledger_year_gates_review',closure_id:again.closure_id,status:'Approved',note:'Fictional second review.'});
  const g=await gates('MANAGER',b2);assert.equal(g.previous.state,'Differs');assert.equal(g.previous.version,2);assert.deepEqual(g.previous.rows.map(r=>[r.account_code,r.debit,r.credit]),[['10000',0,40],['31000',40,0]]);
  const adj=await ledger('MANAGER',{...b2,action:'ledger_opening_adjust'});await assert.rejects(()=>ledger('MANAGER',{...b2,action:'ledger_opening_adjust'}),/already/);
  assert.equal((await tx`select status from erp_private.ledger_journals where journal_id=${adj.journal_id}`)[0].status,'Draft');await post(b2,adj.journal_id);assert.equal((await gates('MANAGER',b2)).previous.state,'Agrees');
 });
});
