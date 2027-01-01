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
const {documentIndexAction}=await import('../supabase/functions/staff-workspace-v12/document-index-actions.ts');const {suggestIndex,periodFromName,DOC_TYPES}=await import('../supabase/functions/staff-workspace-v12/document-index-rules.mjs');
const {readWorkspaceDocumentPage}=await import('../supabase/functions/staff-workspace-v12/workspace-read.ts');const ui=await import('../staff-document-index.mjs');
// Documents found by KRA PIN, period, type and version.
test('the type and months are read from the file name, and an unclear name gives no period',()=>{
 const p=(n,ye)=>{const x=periodFromName(n,ye);return x&&x.from+' '+x.to;};
 for(const [n,want] of [['VAT return June 2026.pdf','2026-06-01 2026-06-30'],['Sales_2026-02.xlsx','2026-02-01 2026-02-28'],['purchases 03-2026.xlsx','2026-03-01 2026-03-31'],['Jan-Mar 2026 bank.pdf','2026-01-01 2026-03-31'],['Oct 2025 to Mar 2026.xlsx','2025-10-01 2026-03-31'],['Q2 2026.xlsx','2026-04-01 2026-06-30'],['FY2026 accounts.pdf','2026-01-01 2026-12-31'],['June 2026 and July 2026.pdf',null],['Invoice 0020115140000029752.pdf',null],['Scan 2026-06-14.pdf',null],['report 2025 2026.pdf',null],['letter.pdf',null]])assert.equal(p(n),want,n);
 assert.equal(p('FY2026 accounts.pdf',6),'2025-07-01 2026-06-30');
 const t=(n,x={})=>suggestIndex({file_name:n,batches:[],...x}).doc_type;
 for(const [n,want] of [['VAT return June 2026.pdf','VAT return'],['Opening TB 2026.xlsx','Opening trial balance'],['P10 May 2026.csv','PAYE return'],['VAT return acknowledgement.pdf','KRA acknowledgement'],['Equity bank statement.pdf','Bank statement'],['IMG_2044.jpg',null]])assert.equal(t(n),want,n);
 const s=suggestIndex({file_name:'P051234567X sales v3.xlsx',pin:'P000000001A',batches:[{dataset:'Purchases',from:'2026-10-05',to:'2026-10-11'},{dataset:'Purchases',from:'2026-10-12',to:'2026-10-31'}]});
 assert.deepEqual([s.doc_type,s.period_from,s.period_to,s.version_no,s.other_pin],['Purchases','2026-10-05','2026-10-31',3,'P051234567X']);
 assert.deepEqual(ui.DOC_TYPES,DOC_TYPES);assert.deepEqual([['2026-06-01','2026-06-30'],['2026-01-01','2026-12-31'],['2025-07-01','2026-06-30'],['2026-10-05','2026-10-11']].map(x=>ui.periodLabel(...x)),['Jun 2026','Jan to Dec 2026','Jul 2025 to Jun 2026','2026-10-05 to 2026-10-11']);
 assert.match(ui.indexCell({doc_type:'Sales',period_from:'2026-06-01',period_to:'2026-06-30',version_no:2,index_conflict:true},x=>x),/Sales · Jun 2026 · version 2.*More than one version/);assert.equal(ui.indexWanted({type:'',year:'',state:''}),null);assert.equal(ui.indexWanted({type:'Gone',year:'20x',month:'13'}),null,'a part that no longer exists is left out');assert.deepEqual(ui.indexWanted({type:'Sales',year:'2026',month:'06',state:''}),{type:'Sales',month:'2026-06',state:null});
});
test('A document is indexed by a person, found by PIN and period, and two versions in use are shown until one is chosen',async(t)=>{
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
 const D2=id(),D3=id();await tx`update erp_private.clients set kra_pin='P000000001A' where client_id=${C}`;
 const add=(d,name,hash)=>tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${d},${C},${F},${P},${T},'Working Papers',${name},${'qa/'+d},100,${hash.repeat(64)},'application/pdf',${actors.ASSISTANT.staff_id})`;
 await add(D2,'VAT return June 2026.pdf','b');await add(D3,'VAT return June 2026 v2.pdf','c');
 const areas=['documents','projects'],page=(role,x={},query='',rec=null,look={})=>as(role,a=>readWorkspaceDocumentPage(tx,a,areas,[],0,'Evidence',null,rec,{query,...look,index:{type:null,from:null,to:null,state:null,...x}})),names=r=>r.documents.map(d=>d.file_name).sort();
 const go=(role,p)=>as(role,a=>documentIndexAction(tx,a,p,async d=>(await readWorkspaceDocumentPage(tx,a,areas,[],0,'Evidence',null,d)).documents?.[0]));
 const item=(d,x={})=>({document_id:d,doc_type:'VAT return',period_from:'2026-06-01',period_to:'2026-06-30',version_no:1,revision:null,...x}),june={from:'2026-06-01',to:'2026-06-30'};
 
 await t.test('a suggestion is not saved until a person confirms it',async()=>{
  const r=await go('ASSISTANT',{action:'document_index_suggest',document_ids:[D2,D3]});assert.deepEqual(r.items.map(x=>[x.client_pin,x.suggestion.doc_type,x.suggestion.version_no,x.saved]),[['P000000001A','VAT return',1,null],['P000000001A','VAT return',2,null]]);
  assert.equal((await tx`select count(*)::int n from erp_private.document_index`)[0].n,0);assert.equal((await page('ASSISTANT',{state:'none'})).total,2);
  await assert.rejects(()=>go('INTERN',{action:'document_index_save',items:[item(D2)]}),/prepare or review/);await assert.rejects(()=>go('ASSISTANT',{action:'document_index_save',items:[item(D2,{period_from:null,period_to:null})]}),/period/);await assert.rejects(()=>go('ASSISTANT',{action:'document_index_save',items:[item(id())]}),/not available/);
  await go('ASSISTANT',{action:'document_index_save',items:[item(D2),item(D3,{version_no:2})]});await assert.rejects(()=>go('ASSISTANT',{action:'document_index_save',items:[item(D2)]}),/already recorded/);
 });
 await t.test('search finds documents by PIN, type and month',async()=>{
  assert.equal((await page('ASSISTANT',{},'p000000001a')).total,2);assert.deepEqual(names(await page('MANAGER',{type:'VAT return',...june})),['VAT return June 2026 v2.pdf','VAT return June 2026.pdf']);
  assert.equal((await page('MANAGER',{type:'Sales'})).total,0);assert.equal((await page('MANAGER',{from:'2026-07-01',to:'2026-07-31'})).total,0);assert.equal((await page('MANAGER',{from:'2026-01-01',to:'2026-12-31'})).total,2);
 });
 await t.test('two files in use for one period are a conflict until a reviewer chooses',async()=>{
  const c=await page('MANAGER',{state:'conflict'});assert.equal(c.total,2);assert.ok(c.documents.every(d=>d.index_conflict));
  const use=(role,reason='Fictional: this is the amended return that was filed.')=>go(role,{action:'document_index_use',document_id:D3,reason});
  await assert.rejects(()=>use('ASSISTANT'),/Supervisor, Manager or Partner/);await assert.rejects(()=>as('ASSISTANT',()=>tx`update erp_private.document_index set replaced_by=${D3},replaced_reason='Fictional direct change' where document_id=${D2}`),/chooses the version/);await assert.rejects(()=>use('MANAGER','ok'),/10 characters/);
  assert.equal((await use('MANAGER')).replaced,1);assert.equal((await page('MANAGER',{state:'conflict'})).total,0);const d=(await page('MANAGER',{},'',D2)).documents[0];assert.equal(d.replaced_by,D3);assert.equal(d.index_revision,'2');
  // The choice can be turned round, and a corrected period takes the file out of the old comparison.
  await go('MANAGER',{action:'document_index_use',document_id:D2,reason:'Fictional: the first file was right after all.'});assert.equal((await page('MANAGER',{},'',D3)).documents[0].replaced_by,D2);
  const rev=(await page('MANAGER',{},'',D3)).documents[0].index_revision;await assert.rejects(()=>go('ASSISTANT',{action:'document_index_save',items:[item(D3,{revision:'1'})]}),/Someone else changed/);
  await go('ASSISTANT',{action:'document_index_save',items:[item(D3,{revision:rev,period_from:'2026-07-01',period_to:'2026-07-31'})]});assert.equal((await page('MANAGER',{},'',D3)).documents[0].replaced_by,null);
 });
 await t.test('each quick view opens the number on its button, in the order asked, for every role',async()=>{
  const {WORK_VIEWS,WORK_SORTS}=await import('../supabase/functions/staff-workspace-v12/work-list-rules.mjs'),look=(role,o={},x={})=>page(role,x,'',null,o);
  await go('ASSISTANT',{action:'document_index_save',items:[item(D3,{revision:(await page('MANAGER',{},'',D3)).documents[0].index_revision,version_no:2})]});
  await go('MANAGER',{action:'document_index_use',document_id:D2,reason:'Fictional: the first file is the right one.'});
  await db.exec('set session_replication_role=replica');await tx`update erp_private.documents set uploaded_at=now()-interval '40 days',uploaded_by=${actors.MANAGER.staff_id} where document_id=${D2}`;await db.exec('set session_replication_role=origin');
  const counts=(await look('MANAGER')).view_counts;assert.deepEqual(Object.keys(counts).sort(),[...WORK_VIEWS.documents].sort());
  for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'])for(const view of WORK_VIEWS.documents){const r=await look(role,{view});assert.equal(r.total,r.view_counts[view],role+' '+view);assert.equal(r.documents.length,r.total);}
  assert.equal(counts.mine,1);assert.equal(counts.replaced,1);assert.equal(counts.all-counts.recent,1);assert.ok(!Object.keys((await look('MANAGER')).documents[0]).some(k=>/^(v_|sort_|place)/.test(k)),'the working columns stay on the server');
  for(const sort of WORK_SORTS.documents)assert.equal((await look('MANAGER',{sort})).documents.length,counts.all,sort);
  assert.equal((await look('MANAGER',{sort:'oldest'})).documents[0].document_id,D2);const sorted=names(await look('MANAGER',{sort:'name'}));assert.deepEqual(sorted,[...sorted].sort((a,b)=>a.toLowerCase()<b.toLowerCase()?-1:1));
  const one=await as('MANAGER',a=>readWorkspaceDocumentPage(tx,a,areas,[],1,'Evidence',null,null,{sort:'oldest',size:1}));assert.equal(one.documents.length,1);assert.notEqual(one.documents[0].document_id,D2);
  // The Excel file names the client and the person, holds no working column and is recorded once.
  const {documentFile}=await import('../supabase/functions/staff-workspace-v12/people-export.ts'),before=(await tx`select count(*)::int n from erp_private.audit_events where action='WORK_LIST_EXPORT'`)[0].n;
  const file=await as('MANAGER',async a=>documentFile(tx,a,(await readWorkspaceDocumentPage(tx,a,areas,[],0,'Evidence',null,null,{size:20001})).documents,['View: all']));assert.equal(file.rows,counts.all);assert.match(file.file_name,/^PCL_Documents_/);
  assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action='WORK_LIST_EXPORT'`)[0].n,before+1);
  const book=new (require('exceljs').Workbook)();await book.xlsx.load(Buffer.from(file.base64,'base64'));const words=[];book.eachSheet(s=>s.eachRow(r=>r.eachCell(c=>words.push(String(c.text)))));for(const w of ['Fictional V3 client','P000000001A','Replaced by a newer version'])assert.ok(words.includes(w),w);
 });
});
