// Sales keyed in week by week, withholding certificates counted as sales once, and periods with no transactions for several clients, on the whole database. Fictional data only.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
import {mapAllAccounts,readyForLedger} from './helpers/client-mappings.mjs';
const F12='../supabase/functions/staff-workspace-v12/',{salesEntryAction}=await import(F12+'sales-entry-actions.ts'),{noActivityAction}=await import(F12+'no-activity-actions.ts'),{periodImportAction,summarySalesRows}=await import(F12+'period-import-actions.ts'),{ledgerAction}=await import(F12+'ledger-actions.ts');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),C2=id(),P2=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const system=async fn=>{await db.exec('set session_replication_role=replica');try{return await fn();}finally{await db.exec('set session_replication_role=origin');}};
const M='2026-03';
test('typed sales, certificates and periods with no transactions',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await db.exec('update erp_private.services set needs_opening_tb=false');
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'V3QA','Fictional V3 firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2099-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 for(const [c,p,name] of [[C,P,'Fictional contractor'],[C2,P2,'Fictional consultant']]){
  await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,kra_pin) values(${c},${name},${actors.MANAGER.staff_id},${c===C?'P051000001A':'P051000002B'})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;
  await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${p},${c},${F},${name+' project'},'TAX-COMP',${actors.MANAGER.staff_id})`;
  for(const role of ['MANAGER','SUPERVISOR','ASSISTANT'])await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${p},${actors[role].staff_id},${F},${role})`;
 }
 await system(()=>tx`update erp_private.projects set status='Active'`);
 const sales=(role,action,x={})=>as(role,a=>salesEntryAction(tx,a,{action:'sales_'+action,project_id:P,month:M,...x})),none=(role,action,x={})=>as(role,a=>noActivityAction(tx,a,{action:'no_activity_'+action,...x})),imports=(role,action,x)=>as(role,a=>periodImportAction(tx,a,{action:'period_import_'+action,project_id:P,...x},null));
 const facts=async(p,from,to)=>(await tx`select erp_private.month_source_facts(${p}::uuid,${from}::date,${to}::date) f`)[0].f,reviews=async()=>(await tx`select kind,detail from erp_private.work_reviews_now(${P}::uuid,'2026-03-01','2026-03-31') where source_key like 'certificate:%' order by kind`);
 const confirm=async(role,importId,status='Confirmed')=>{const r=(await imports(role,'read',{import_id:importId})).record;return imports(role,'review',{import_id:importId,revision:String(r.revision),status,review_note:'Compared with the fictional evidence'});};
 const key=async(ends,rows,x={},role='ASSISTANT')=>{const r=await sales(role,'entry_read');return sales(role,'entry_save',{ends_on:ends,rows,basis:['eTIMS sales report'],note:'Fictional eTIMS report checked',seen:r.last.import_ids.join(','),submit:true,...x});};

 await t.test('the first week starts from nil and another person reviews it',async()=>{
  await assert.rejects(()=>sales('INTERN','entry_read'),/Accounting staff|unavailable/);
  const r=await sales('ASSISTANT','entry_read');assert.equal(r.problem,'');assert.equal(r.last.as_of,null);assert.equal(r.last.rows['16%'].net,0);
  await assert.rejects(()=>key('2026-03-07',{'16%':{added:'100,000'}},{note:'short'}),/at least 15/);await assert.rejects(()=>key('2026-03-07',{'16%':{added:'100,000'}},{basis:[]}),/Tick what informed/);
  await assert.rejects(()=>key('2026-03-07',{}),/no sales to confirm/);await assert.rejects(()=>key('2026-04-07',{'16%':{added:'1'}}),/date in this month/);await assert.rejects(()=>key('2026-03-07',{'16%':{credits:'5'}}),/below zero/);
  const one=await key('2026-03-07',{'16%':{added:'100,000'},'0%':{added:'500'}});assert.equal(one.submitted,true);
  await assert.rejects(()=>key('2026-03-14',{'16%':{added:'1'}}),/wait for review/);await assert.rejects(()=>confirm('ASSISTANT',one.import_id),/different Supervisor/);
  await confirm('SUPERVISOR',one.import_id);assert.equal((await facts(P,'2026-03-01','2026-03-07')).sales_in,1);
 });
 await t.test('the next week opens with the last figure and carries credit notes and a difference',async()=>{
  const r=await sales('ASSISTANT','entry_read');assert.deepEqual([r.last.as_of,r.last.rows['16%'].net,r.last.rows['16%'].vat,r.last.rows['0%'].net],['2026-03-07',100000,16000,500]);
  await assert.rejects(()=>key('2026-03-06',{}),/already in up to 2026-03-07/);await assert.rejects(()=>key('2026-03-14',{},{seen:'old'}),/changed while/);
  await assert.rejects(()=>key('2026-03-14',{'16%':{vat:'5'}}),/does not agree/);
  const draft=await key('2026-03-14',{'16%':{added:'1'}},{submit:false});assert.equal((await sales('ASSISTANT','entry_read')).draft.import_id,draft.import_id);await assert.rejects(()=>key('2026-03-14',{'16%':{added:'2'}},{},'SUPERVISOR'),/not submitted yet/);
  // The person's own draft is set aside by the new figure and stays in the history.
  const two=await key('2026-03-14',{'16%':{added:'50000',credits:'10000',determined:'141000'}});assert.equal((await tx`select status from erp_private.period_imports where import_id=${draft.import_id}`)[0].status,'Discarded');
  const p=(await tx`select payload from erp_private.period_imports where import_id=${two.import_id}`)[0].payload,g=p.groups.find(x=>x.vat_category==='16%');assert.deepEqual([g.net,g.vat,g.credit_net,g.credit_vat],[141000,22560,10000,1600]);
  assert.deepEqual(p.entry.lines.find(l=>l.vat_category==='16%'),{vat_category:'16%',last:100000,added:50000,certificates:0,credits:10000,other:1000,determined:141000,vat:null});
  await confirm('SUPERVISOR',two.import_id,'Returned');assert.equal((await sales('ASSISTANT','entry_read')).draft.status,'Returned');
  const again=await key('2026-03-14',{'16%':{added:'50000',credits:'10000'}});await confirm('MANAGER',again.import_id);
  assert.deepEqual((await tx`select status,count(*)::int n from erp_private.period_imports where project_id=${P} group by status order by status`).map(x=>[x.status,x.n]),[['Confirmed',1],['Discarded',2],['Superseded',1]],'one figure counts and the earlier ones are kept');
 });
 let VAT;
 await t.test('a certificate becomes a tax credit and counts as sales once',async()=>{
  const cert=(x,role='ASSISTANT')=>sales(role,'certificate_add',{tax_kind:'WHT_VAT',certificate_no:'FICT-VAT-1',certificate_date:'2026-03-20',customer_pin:'P051999999Z',customer_name:'Fictional ministry',lines:[{sale_date:'2026-03-18',invoice_no:'INV 77',net:'200,000',vat_category:'16%',tax_withheld:'4000'}],...x});
  await assert.rejects(()=>cert({customer_pin:'P051000001A'}),/client itself/);await assert.rejects(()=>cert({lines:[{sale_date:'2026-03-21',net:'1',vat_category:'16%',tax_withheld:'1'}]}),/after its certificate/);
  VAT=await cert({});await assert.rejects(()=>cert({}),/already entered/);await cert({tax_kind:'WHT_INCOME_TAX',certificate_no:'FICT-INC-1',lines:[{sale_date:'2026-03-18',net:'200000',vat_category:'16%',tax_withheld:'6000'}]});
  assert.deepEqual((await tx`select credit_type,erp_amount::float8 n,status from erp_private.tax_credit_entries order by credit_type`).map(x=>[x.credit_type,x.n,x.status]),[['WHT_INCOME_TAX',6000,'PENDING'],['WHT_VAT',4000,'PENDING']]);assert.equal((await tx`select count(*)::int n from erp_private.wht_vat_certificate_lines`)[0].n,1);
  const r=await sales('ASSISTANT','entry_read'),by=k=>r.certificates.find(l=>l.tax_kind===k);assert.equal(by('WHT_VAT').state,'No eTIMS invoice');assert.equal(by('WHT_INCOME_TAX').state,'Same sale as another certificate');
  assert.match((await reviews())[0].detail,/not in the sales yet/);
  await assert.rejects(()=>key('2026-03-21',{},{certificates:[by('WHT_INCOME_TAX').line_id]}),/cannot be counted/);await assert.rejects(()=>key('2026-03-14',{},{certificates:[by('WHT_VAT').line_id]}),/not dated in this period/);
  const three=await key('2026-03-21',{},{certificates:[by('WHT_VAT').line_id],basis:['VAT withholding certificate']});await confirm('SUPERVISOR',three.import_id);
  const n=await sales('ASSISTANT','entry_read');assert.equal(n.last.rows['16%'].net,340000,'the income counts gross of the tax withheld');assert.equal(n.last.rows['16%'].vat,54400);assert.match((await reviews())[0].detail,/still has to raise/);
  // Ticked again the next week, it is not added a second time. Left out, it is taken away.
  const four=await key('2026-03-28',{'16%':{added:'1000'}},{certificates:[by('WHT_VAT').line_id],submit:false});assert.equal((await tx`select payload from erp_private.period_imports where import_id=${four.import_id}`)[0].payload.groups[0].net,341000);
  await assert.rejects(()=>sales('MANAGER','certificate_void',{certificate_id:VAT.certificate_id,reason:'Entered by mistake'}),/counted in the sales/);await assert.rejects(()=>sales('ASSISTANT','certificate_void',{certificate_id:VAT.certificate_id,reason:'Entered by mistake'}),/Manager or Partner/);
  // The client raises the invoice on eTIMS: the certificate is flagged as counted twice until the sales are keyed in without it.
  const B=id();await system(async()=>{const cols=await tx`select column_name c,data_type d,udt_name u from information_schema.columns where table_schema='erp_private' and table_name='kra_csv_batches' and is_nullable='NO' and column_default is null`;
   const known={batch_id:B,client_id:C,project_id:P,side:'Sales',period_month:'2026-03-01',uploaded_by:actors.ASSISTANT.staff_id};const val=x=>known[x.c]??(x.u==='uuid'?id():x.u==='jsonb'?'{}':x.d.includes('int')||x.u==='numeric'?1:x.d==='date'?'2026-03-01':x.d.includes('timestamp')?'2026-03-31':'a'.repeat(64));
   const all=[...new Set([...Object.keys(known),...cols.map(x=>x.c)])],find=c=>cols.find(x=>x.c===c)||{c};await db.exec('begin');await db.exec(`alter table erp_private.kra_csv_batches disable trigger user`);
   for(const k of (await tx`select conname from pg_constraint where conrelid='erp_private.kra_csv_batches'::regclass and contype='c'`))await db.exec(`alter table erp_private.kra_csv_batches drop constraint ${k.conname}`);
   await db.query(`insert into erp_private.kra_csv_batches(${all.join(',')}) values(${all.map((_,i)=>'$'+(i+1)).join(',')})`,all.map(c=>val(find(c))));await db.exec('commit');
   await tx`insert into erp_private.kra_csv_lines(batch_id,client_id,line_no,invoice_no,invoice_date,net,vat,vat_category,document_type,raw) values(${B},${C},1,'inv-0077'::text,'2026-03-18',200000,32000,'16%','Invoice','{}')`;});
  assert.equal((await sales('ASSISTANT','entry_read')).certificates.find(l=>l.tax_kind==='WHT_VAT').state,'No eTIMS invoice','inv-0077 is another number');
  await system(()=>tx`update erp_private.kra_csv_lines set invoice_no='INV-77'`);const twice=(await reviews()).find(x=>x.kind==='Sale counted twice');assert.match(twice.detail,/eTIMS invoice INV-77/);
  const five=await key('2026-03-31',{'16%':{added:'200000'}},{certificates:[]});await confirm('SUPERVISOR',five.import_id);assert.equal((await reviews()).some(x=>x.kind==='Sale counted twice'),false);
  const row=(await tx`select coverage_mode,status from erp_private.period_imports where import_id=${five.import_id}`)[0];assert.deepEqual([row.coverage_mode,row.status],['HISTORICAL','Confirmed']);
  const vat=await as('MANAGER',()=>summarySalesRows(tx,P,'2026-03-01','2026-03-31'));assert.equal(vat.find(x=>x.normalized.vat_category==='16%').normalized.amount,340000,'VAT and the ledger read the same figure');
  await mapAllAccounts(tx,as,C);await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional verified incorporation',year_end_month=12,year_end_day=31 where client_id=${C}`;await readyForLedger(tx,C);
  const ledger=p=>as('MANAGER',a=>ledgerAction(tx,a,{project_id:P,...p},{})),L=(await ledger({action:'ledger_period_create',starts_on:'2026-01-01',ends_on:'2026-12-31'})).period_id,J=await ledger({action:'ledger_period_import_create',period_id:L,import_id:five.import_id});
  assert.equal((await tx`select sum(credit)::float8 n from erp_private.ledger_lines where journal_id=${J.journal_id}`)[0].n,340000+54400+500,'the approved month becomes a sales journal, with no uploaded file');
  // The whole month is approved now, so it is corrected through an amendment.
  assert.match((await sales('ASSISTANT','entry_read')).problem,/Amend this period/);await assert.rejects(()=>key('2026-03-31',{'16%':{added:'1'}}),/Amend this period/);
  await sales('MANAGER','certificate_void',{certificate_id:VAT.certificate_id,reason:'The invoice is on eTIMS'});assert.equal((await tx`select status from erp_private.tax_credit_entries where credit_type='WHT_VAT'`)[0].status,'REJECTED');
  const left=(await sales('ASSISTANT','entry_read')).certificates;assert.equal(left.length,1);assert.equal(left[0].state,'No eTIMS invoice');assert.match(left[0].detail,/same amount/);
  await sales('ASSISTANT','certificate_in_sales',{line_id:left[0].line_id,reason:'It is eTIMS invoice INV-77'});assert.equal((await reviews()).length,0);await assert.rejects(()=>sales('ASSISTANT','certificate_in_sales',{line_id:left[0].line_id,reason:'Changing the reason later'}),/not edited/);
 });
 await t.test('weeks, months and a year with no transactions are recorded for several clients',async()=>{
  const body=x=>({project_ids:[P,P2],sources:['sales','purchases'],period:{period:'weeks',month:M,weeks:[1,2]},reason:'Fictional: the client did not trade',confirmed_by:'Fictional director',confirmed_on:'2026-04-01',...x});
  const c=await none('ASSISTANT','check',body());assert.equal(c.lines.length,8);assert.deepEqual(c.lines.filter(l=>l.refusal).map(l=>[l.client_name,l.source,l.refusal]),[['Fictional contractor','sales','Nexus has sales for this period.'],['Fictional contractor','sales','Nexus has sales for this period.']]);
  await assert.rejects(()=>none('INTERN','read'),/Accounting staff/);await assert.rejects(()=>none('ASSISTANT','check',body({sources:['payroll']})),/monthly/);await assert.rejects(()=>none('ASSISTANT','prepare',body({reason:'too short'})),/15 characters/);await assert.rejects(()=>none('ASSISTANT','prepare',body({confirmed_on:'2099-01-01'})),/future/);
  const made=await none('ASSISTANT','prepare',body());assert.deepEqual([made.waiting,made.left_out],[6,2]);assert.deepEqual((await facts(P2,'2026-03-01','2026-03-07')).declared,[],'nothing counts before it is approved');
  await assert.rejects(()=>none('ASSISTANT','prepare',body()),/nothing to record/);await assert.rejects(()=>none('ASSISTANT','decide',{batch_id:made.batch_id,decision:'Approved'}),/Partner, Manager or Supervisor/);
  // A purchase arrives before the approval: that week is left out, the others are recorded.
  await system(async()=>{const T=id(),D=id(),b=id();await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${b},${P2},${D},'Purchases',1,'Purchases','2026-03-01','2026-03-31','{}',1,1,0,0,${actors.ASSISTANT.staff_id})`;
   await tx`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized) values(${b},${P2},${C2},'Purchases',1,'k1','{}',${tx.json({date:'2026-03-09',invoice:'X1',amount:10})})`;});
  const done=await none('SUPERVISOR','decide',{batch_id:made.batch_id,decision:'Approved'});assert.deepEqual([done.recorded,done.left_out],[5,3]);await assert.rejects(()=>none('SUPERVISOR','decide',{batch_id:made.batch_id,decision:'Approved'}),/already decided|unavailable/);
  assert.deepEqual((await facts(P2,'2026-03-01','2026-03-07')).declared.sort(),['purchases','sales']);assert.deepEqual((await facts(P2,'2026-03-08','2026-03-14')).declared,['sales']);assert.deepEqual((await facts(P2,'2026-03-01','2026-03-31')).declared,[],'two weeks do not cover the month');
  // A financial year: the ended months only, as one declaration each. The person who prepared it cannot approve it.
  const y=await none('MANAGER','prepare',body({project_ids:[P2],sources:['sales','bank'],period:{period:'year',year:'2025'}}));assert.deepEqual([y.waiting,y.left_out],[24,0]);await assert.rejects(()=>none('MANAGER','decide',{batch_id:y.batch_id,decision:'Approved'}),/different Supervisor/);
  await assert.rejects(()=>none('SUPERVISOR','decide',{batch_id:y.batch_id,decision:'Returned',note:'no'}),/reason/);await none('PARTNER','decide',{batch_id:y.batch_id,decision:'Approved'});
  const d=await tx`select source_key,obligation_code,count(*)::int n from erp_private.source_declarations where project_id=${P2} and status='Active' group by 1,2 order by 1`;assert.deepEqual(d.map(x=>[x.source_key,x.n]),[['bank',12],['sales',12]]);assert.equal(d[0].obligation_code,'Bookkeeping','a missing bank statement never marks a return as nil');
  const list=(await none('SUPERVISOR','read')).batches.find(b=>b.batch_id===y.batch_id),line=list.lines[0];assert.equal(list.status,'Approved');await assert.rejects(()=>none('ASSISTANT','end',{line_id:line.line_id,reason:'Sales were found'}),/Partner, Manager or Supervisor/);await none('SUPERVISOR','end',{line_id:line.line_id,reason:'Sales were found'});assert.equal((await tx`select count(*)::int n from erp_private.source_declarations where status='Ended'`)[0].n,1);
  const w=await none('ASSISTANT','prepare',body({project_ids:[P2],sources:['payroll'],period:{period:'months',from:'2026-02',to:'2026-03'}}));await assert.rejects(()=>none('SUPERVISOR','withdraw',{batch_id:w.batch_id}),/Only the person/);await none('ASSISTANT','withdraw',{batch_id:w.batch_id});
 });
 await t.test('the records cannot be changed around the rules',async()=>{
  await assert.rejects(()=>as('MANAGER',()=>tx`update erp_private.sales_certificate_lines set net=1`),/not edited/);await assert.rejects(()=>as('MANAGER',()=>tx`insert into erp_private.no_activity_batches(reason,confirmed_by_name,confirmed_on,prepared_by) values('Fictional reason here','Someone','2026-01-01',${actors.MANAGER.staff_id})`),/permission denied/);
  await assert.rejects(()=>as('MANAGER',()=>tx`select * from erp_private.sales_certificate_facts(${C}::uuid)`),/permission denied/);
  await assert.rejects(()=>as('ASSISTANT',a=>tx`insert into erp_private.period_imports(project_id,client_id,entry_mode,kind,source_type,coverage_mode,starts_on,ends_on,payload,source_hash,prepared_by) values(${P2},${C2},'Manual','Sales','ETIMS','MONTH_TO_DATE','2026-03-01','2026-03-07','{"groups":[]}','x',${a.staff_id})`),/period_import_entry_mode_check/);
 });
});
