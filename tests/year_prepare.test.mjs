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
const {yearPrepareAction}=await import('../supabase/functions/staff-workspace-v12/year-prepare-actions.ts');
const {createYearControlUI,prepareView}=await import('../staff-year-control.mjs');const {JSDOM}=await import('jsdom');
let sp=0;tx.savepoint=async fn=>{const n='sp'+(++sp);await db.exec('savepoint '+n);try{const r=await fn(tx);await db.exec('release savepoint '+n);return r;}catch(e){await db.exec('rollback to savepoint '+n);await db.exec('release savepoint '+n);throw e;}};
const {mapAllAccounts}=await import('./helpers/client-mappings.mjs');
test('The next year is prepared for several clients at once: the preview changes nothing, only drafts are made, and nothing is made twice',async(t)=>{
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
 await mapAllAccounts(tx,as,C);
 const src=await ledger('MANAGER',{action:'ledger_period_create',project_id:P,starts_on:'2026-01-01',ends_on:'2026-12-31'}),C2=id(),P3=id(),M=actors.MANAGER.staff_id,A=actors.ASSISTANT.staff_id;
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C2},'Fictional second client',${M})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C2},${F})`;
 await db.exec('set session_replication_role=replica');
 await tx`update erp_private.clients set record_status='Existing',is_uat_fixture=false`;await tx`update erp_private.projects set service_code='ACC-BOOK' where project_id=${P2}`;
 await tx`insert into erp_private.project_schedules(project_id,frequency,pack,starts_on,ends_on,effective_from,enabled,obligations,assigned_to,reviewer_id) values(${P},'Monthly','Tax Compilation','2026-01-01','2026-12-31','2026-01-01',true,'{}',${A},${M})`;
 await db.exec('set session_replication_role=origin');
 const go=(role,action,x={})=>as(role,a=>yearPrepareAction(tx,a,{action,year:2027,client_ids:[C,C2],...x})),counts=async()=>(await tx`select (select count(*)::int from erp_private.client_year_rollovers) r,(select count(*)::int from erp_private.client_chart_versions) c,(select count(*)::int from erp_private.client_account_mappings) m,(select ends_on::text from erp_private.project_schedules where project_id=${P}) e,(select count(*)::int from erp_private.audit_events) a`)[0];
 const steps=(r,c=C)=>Object.fromEntries(r.rows.find(x=>x.client_id===c).steps.map(s=>[s.key.split(':')[0],s]));
 await t.test('who may ask, and for what',async()=>{
  await assert.rejects(()=>go('SUPERVISOR','work_year_prepare_read'),/Manager or Partner/);await assert.rejects(()=>go('MANAGER','work_year_prepare'),/preview first/);await assert.rejects(()=>go('MANAGER','work_year_prepare_read',{client_ids:[]}),/1 to 20/);
  await assert.rejects(()=>go('MANAGER','work_year_prepare_read',{client_ids:[id()]}),/not available/);await assert.rejects(()=>go('MANAGER','work_year_prepare_read',{year:2026}),/Choose the year/);
 });
 await t.test('the preview says what would be made and leaves everything as it was',async()=>{
  const before=await counts(),r=await go('MANAGER','work_year_prepare_read'),s=steps(r);assert.equal(s.books.state,'make',JSON.stringify(s));assert.equal(s.schedule.state,'make',JSON.stringify(s));assert.match(s.schedule.text,/2026-12-31 to 2027-12-31/);
  const two=steps(r,C2);assert.equal(two.books.state,'blocked');assert.match(two.schedule.text,/No engagement/);assert.deepEqual(await counts(),before);
 });
 await t.test('a function switched off for the person stays off',async()=>{
  await db.exec('set session_replication_role=replica');await tx`insert into erp_private.staff_right_restrictions(staff_id,right_code,reason,created_by) values(${M},'project.propose','Fictional restriction',${actors.PARTNER.staff_id})`;await db.exec('set session_replication_role=origin');
  assert.match(steps(await go('MANAGER','work_year_prepare_read')).schedule.text,/switched off/);
  await db.exec('set session_replication_role=replica');await tx`delete from erp_private.staff_right_restrictions where staff_id=${M}`;await db.exec('set session_replication_role=origin');
 });
 await t.test('saving makes drafts once; a second time finds them',async()=>{
  const r=await go('MANAGER','work_year_prepare',{confirm:true});assert.equal(r.totals.made,2);
  assert.deepEqual((await tx`select status,new_starts_on::text d from erp_private.client_year_rollovers where client_id=${C}`).map(x=>[x.status,x.d]),[['Draft','2027-01-01']]);
  const after=await counts();assert.equal(after.e,'2027-12-31');assert.equal((await tx`select count(*)::int n from erp_private.ledger_periods where client_id=${C}`)[0].n,1,'the year itself is not opened');
  const again=await go('MANAGER','work_year_prepare',{confirm:true});assert.equal(again.totals.made,0);assert.equal(steps(again).books.state,'there');assert.equal(steps(again).schedule.state,'there');const end=await counts();assert.deepEqual([end.r,end.c,end.m],[after.r,after.c,after.m]);
 });
 await t.test('a second project of the same service stops the extension, so the work is not made twice',async()=>{
  await db.exec('set session_replication_role=replica');await tx`update erp_private.project_schedules set ends_on='2026-12-31' where project_id=${P}`;await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P3},${C},${F},'Fictional 2027 project','TAX-COMP',${M})`;await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P3},${M},${F},'MANAGER')`;await db.exec('set session_replication_role=origin');
  const r=(await go('MANAGER','work_year_prepare_read')).rows.find(x=>x.client_id===C).steps.filter(s=>s.key.startsWith('schedule'));assert.match(r.find(s=>s.key.endsWith(P)).text,/Another project has the same service: Fictional 2027 project/);
 });
 await t.test('the readiness page previews first and saves only after the button',async()=>{
  const dom=new JSDOM('<div id="host"></div>'),doc=dom.window.document,calls=[],windows=[],esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),cells={kyc:{kind:'done',state:'Verified',note:''}};
  const rows=[{client_id:C,client_name:'Mlima <b>',late:0,status:'Not ready',cells,next:null}],x=await go('MANAGER','work_year_prepare_read',{client_ids:[C2]});x.totals.make=1;
  const ui=createYearControlUI({esc,page:{open:async()=>true,draw:(k,i,title,html)=>{const h=doc.querySelector('#host');h.innerHTML=html;return h;}},modal:(...m)=>windows.push(m),notice:m=>{throw Error(m);},document:doc,openCatchUp(){},request:async b=>{calls.push(b);return b.action==='work_year_readiness'?{year:2027,last:2028,stages:[{key:'kyc',label:'KYC'}],rows,totals:{statuses:{},stages:[]},rates:[]}:x;}});
  await ui.open('readiness');const click=async v=>{doc.querySelector(`[data-year-control="${v}"]`).dispatchEvent(new dom.window.Event('click',{bubbles:true}));await new Promise(r=>setTimeout(r,5));};
  await click('tick');await click('prepare');assert.deepEqual(calls[1],{action:'work_year_prepare_read',year:2027,client_ids:[C]});assert.match(windows[0][1],/Make 1 draft/);assert.equal(calls.length,2);
  await windows[0][2]();assert.deepEqual(calls[2],{action:'work_year_prepare',year:2027,client_ids:[C],confirm:true});
  assert.match(prepareView({rows:[{client_name:'<i>',steps:[]}],totals:{make:0,there:0,blocked:0}},{esc}),/&lt;i>/);
 });
});
