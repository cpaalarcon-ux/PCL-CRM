// Before filing (20270320100000), version 3.3: one made-up client goes through the whole 2026 return. Its year ends on 30 June 2026, so the test does not depend on today's date.
// Casual workers under the 30-day rule, a payroll shortfall, stock bought without eTIMS and partly unsold, the pack, the pilot and the deadline override. Nothing here is a real client or a real filing.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {mapAllAccounts,readyForLedger} from './helpers/client-mappings.mjs';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
globalThis.Deno=globalThis.Deno||{env:{get:k=>k==='SUPABASE_URL'?'https://yfjiculexbzpkvtapudk.supabase.co':''}};
const FN='../supabase/functions/staff-workspace-v12/',{prefilingAction}=await import(FN+'prefiling-actions.ts'),{periodImportAction}=await import(FN+'period-import-actions.ts'),{taxSummary}=await import(FN+'tax-review-actions.ts'),{ledgerAction}=await import(FN+'ledger-actions.ts'),{yearLedger}=await import(FN+'year-ledger.ts'),{procedureAction}=await import(FN+'procedure-actions.ts');
const PDFLib=require(path.resolve(import.meta.dirname,'../supabase/functions/staff-workspace-v6/node_modules/pdf-lib'));
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),FIRM=id(),C=id(),P=id(),T=id(),actors={},files=new Map();
const tx=async(parts,...v)=>(await db.query(parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),''),v)).rows;tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.map(y=>JSON.stringify(String(y))).join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const system=async fn=>{await db.exec('set session_replication_role=replica');try{return await fn();}finally{await db.exec('set session_replication_role=origin');}};
const storage={download:async k=>({data:new Blob([files.get(k)])})},END='2026-06-30';
const pre=(role,action,x={})=>as(role,a=>prefilingAction(tx,a,{action:'prefiling_'+action,project_id:P,ends_on:END,...x},storage,()=>PDFLib)),imp=(role,action,x={})=>as(role,a=>periodImportAction(tx,a,{action:'period_import_'+action,project_id:P,...x},storage));
const read=(role='ASSISTANT')=>pre(role,'read'),gate=(r,k)=>r.gate.find(g=>g.key===k).met,step=(r,k)=>r.steps.find(s=>s.key===k);
async function doc(name,body='x',mime='application/pdf'){const d=id(),key='qa/'+d;files.set(key,body);const sha=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(body+(body==='x'?d:'')))).toString('hex');await as('ASSISTANT',()=>tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${d},${C},${FIRM},${P},${T},'Working Papers',${name},${key},100,${sha},${mime},${actors.ASSISTANT.staff_id})`);return d;}
test('a made-up 2026 client from casual payroll to a return that may be filed',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await db.exec('update erp_private.services set needs_opening_tb=false');
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${FIRM},'BFQA','Fictional before-filing firm')`;
 for(const role of ['PARTNER','PARTNER2','MANAGER','MANAGER2','ASSISTANT','OUTSIDER']){const cat=role==='OUTSIDER'?'ASSISTANT':role.replace('2',''),a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:cat};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${cat},'Permanent','2099-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${FIRM},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,kra_pin,owner_staff_id) values(${C},'TEST 2026 Casual 001 Limited','P000000001T',${actors.ASSISTANT.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${FIRM})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${FIRM},'Fictional 2026 return','TAX-COMP',${actors.MANAGER.staff_id})`;
 for(const role of ['PARTNER','PARTNER2','MANAGER','MANAGER2','ASSISTANT'])await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${FIRM},${actors[role].category_code})`;
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P},${actors.ASSISTANT.staff_id},'Fictional annual return')`;
 await mapAllAccounts(tx,as,C);await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional incorporation',year_end_month=6,year_end_day=30 where client_id=${C}`;await readyForLedger(tx,C);
 for(const r of JSON.parse(fs.readFileSync(root+'/supabase/functions/staff-workspace-v6/kenya-tax-catalog.json')))await tx`insert into erp_private.tax_rates(rate_key,label,tax_type,effective_from,effective_to,parameters,source_url,source_note,status,created_by) values(${r.rate_key},${r.label},${r.tax_type},${r.effective_from},${r.effective_to},${tx.json(r.parameters)},${r.source_url},${r.source_note},'Testing',${actors.PARTNER.staff_id})`;
 const signed=await doc('Signed casual sheets.pdf'),letter=await doc('NSSF letter.pdf'),count=await doc('Closing stock count.pdf'),proof=await doc('NSSF receipt.pdf');

 // ---- Casual workers: Amina works from 2 February without a break; Brian works 10 days a month.
 const HEAD='Employee name,ID number,Employment type,Phone number,Date paid,Days worked,Daily rate,Expected days,Work started,Work ended,Gross pay,PAYE deduction,AHL,Net amount';
 const line=(n,i,m,days,from='',to='')=>`${n},${i},Casual,071234567${i[0]},2026-0${m}-20,${days},1000,,${from},${to},${days*1000},0,${days*15},${days*985}`;
 const month=async(m,rows,extra={})=>{const d=await doc(`Payroll ${m} ${Math.random()}.csv`,[HEAD,...rows].join('\n'),'text/csv'),base={kind:'Payroll',document_id:d,starts_on:`2026-0${m}-01`,ends_on:new Date(Date.UTC(2026,m,0)).toISOString().slice(0,10),residents_confirmed:true,signed_document_id:signed,...extra};return {base,pv:await imp('ASSISTANT','preview',base)};};
 const save=async({base,pv})=>{const s=await imp('ASSISTANT','save',{...base,use_calculated:true,preview_hash:pv.source_hash,confirmed_client_id:C,notes:'Fictional note on the missing columns'});const go=async(role,action,x)=>{const r=(await imp(role,'read',{import_id:s.import_id})).record;return imp(role,action,{import_id:s.import_id,revision:r.revision,...x});};await go('ASSISTANT','submit',{});await go('MANAGER','review',{status:'Confirmed',review_note:'Compared with the fictional sheets'});return s.import_id;};
 const feb=[line('Fictional Amina','11111111',2,24,'2026-02-02'),line('Fictional Brian','22222222',2,10,'2026-02-10','2026-02-20')];
 let x=await month(2,feb);assert.ok(x.pv.payload.issues.some(i=>/2 casual workers need a Manager's decision on NSSF and SHIF/.test(i)),x.pv.payload.issues.join(' | '));assert.equal(x.pv.payload.casual_open.length,2);
 await assert.rejects(()=>imp('ASSISTANT','casual_decide',{year:'2026',scheme:'Both',decision:'Apply',worker_ids:['11111111'],note:'Fictional reason for all'}),/Manager or Partner/);
 await assert.rejects(()=>imp('MANAGER','casual_decide',{year:'2026',scheme:'NSSF',decision:'Exempt',worker_ids:['22222222'],note:'Fictional reason for all'}),/written confirmation/);
 await imp('MANAGER','casual_decide',{year:'2026',scheme:'SHIF',decision:'Apply',worker_ids:[],covers_new:true,note:'Fictional: SHIF for every casual worker'});
 await imp('MANAGER','casual_decide',{year:'2026',scheme:'NSSF',decision:'Exempt',worker_ids:['22222222'],note:'Fictional: short engagements only',confirmation_ref:'NSSF/F/001',confirmation_date:'2026-01-20',scope:'Brian, engagements below one month',document_id:letter});
 x=await month(2,feb);assert.deepEqual(x.pv.payload.casual_open.map(w=>[w.employee_id,w.schemes]),[['11111111',['NSSF']]],'a worker left out stays undecided');
 await imp('MANAGER','casual_decide',{year:'2026',scheme:'NSSF',decision:'Apply',worker_ids:['11111111'],note:'Fictional: Amina works every day'});
 x=await month(2,feb);assert.deepEqual(x.pv.payload.issues,[]);
 const calc=(p,n)=>p.payload.calculated.find(c=>c.name===n);assert.equal(calc(x.pv,'Fictional Brian').employee_nssf,0);assert.ok(calc(x.pv,'Fictional Amina').employee_nssf>0&&calc(x.pv,'Fictional Brian').shif>0);
 for(const n of ['Fictional Amina','Fictional Brian'])assert.ok(calc(x.pv,n).employee_ahl>0&&calc(x.pv,n).employer_ahl>0&&calc(x.pv,n).nita===50,'housing levy and NITA for every casual worker');
 assert.equal(x.pv.payload.employees[0].casual_status,'True casual','27 days from 2 to 28 February');await save(x);
 x=await month(3,[line('Fictional Amina','11111111',3,24),line('Fictional Brian','22222222',3,10,'2026-03-10','2026-03-20')]);
 const amina=x.pv.payload.employees[0];assert.equal(amina.casual_status,'Converted to term');assert.match(amina.casual_reason,/58 calendar days in a row from 2026-02-02/,'the start is carried from February');assert.equal(x.pv.payload.employees[1].casual_status,'True casual');await save(x);
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action='CASUAL_STATUTORY_RECLASSIFIED'`)[0].n,1);
 x=await month(4,[line('Fictional Brian','22222222',4,10,'2026-04-10','2026-04-20')]);assert.match(x.pv.payload.employees[0].casual_review,/third month in a row/,'flagged, not converted');assert.equal(x.pv.payload.employees[0].casual_status,'True casual');await save(x);
 const reg=await imp('MANAGER','casual_read',{year:'2026'});assert.ok(reg.workers.find(w=>w.employee_id==='22222222').review);assert.equal(reg.workers.find(w=>w.employee_id==='11111111').nssf,'Applied');

 // ---- Purchases: stock of 100,000 and an expense of 40,000 are not in the client's eTIMS export; stock of 300,000 is.
 const W=id(),D0=await doc('Purchases.csv','x','text/csv'),S='P051000001A',acc=async r=>(await tx`select code,route,category_code from erp_private.account_catalog where status='Active' and not is_legacy and route=${r} order by code limit 1`)[0],a1=await acc(1),a2=await acc(2);
 await system(async()=>{await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${W},${P},${D0},'P',1,'Purchases','2026-03-01','2026-03-31','{}',3,3,0,0,${actors.ASSISTANT.staff_id})`;
  for(const [n,inv,amount,ac] of [[1,'E-1',300000,a1],[2,'N-1',100000,a1],[3,'N-2',40000,a2]])await tx`insert into erp_private.workbook_rows(row_id,batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized,route,category_code,account_code) values(${id()},${W},${P},${C},'Purchases',${n},${'k'+n},'{}',${tx.json({date:'2026-03-05',amount,vat:0,invoice:inv,party:'Fictional supplier',party_pin:S})},${ac.route},${ac.category_code},${ac.code})`;});
 const EH=fs.readFileSync(root+'/tests/etims_week_update.test.mjs','utf8').match(/HEAD='([^']+)'/)[1],exp=await doc('etims year.csv',EH+'\n'+`${S},Fictional supplier,KRAMW000001,05/03/2026,|E-1,300000,0,,\n`,'text/csv');
 await assert.rejects(()=>pre('ASSISTANT','compare',{document_ids:[exp],from:'2026-03-01',to:'2026-03-31'}),/Confirm the dates/);
 assert.deepEqual(await pre('ASSISTANT','compare',{document_ids:[exp],from:'2025-07-01',to:END,confirmed:true}),{ok:true,months:12,missing:2});
 let r=await read();assert.deepEqual([r.addback.total,r.addback.stock_total,r.addback.net,r.strict,r.year_of_income],[140000,100000,140000,true,2026]);

 // ---- Ledger of the year, posted: sales 900,000, purchases 400,000, expense 40,000, closing stock 60,000.
 const L=(await as('MANAGER',a=>ledgerAction(tx,a,{action:'ledger_period_create',project_id:P,starts_on:'2025-07-01',ends_on:END},{}))).period_id,J=id();
 await system(async()=>{await tx`insert into erp_private.ledger_journals(journal_id,period_id,project_id,kind,journal_date,reference,description,status,generated,prepared_by,last_prepared_by,reviewed_by,posted_at) values(${J},${L},${P},'Sales','2026-06-30','F-1','Fictional year','Posted',false,${actors.ASSISTANT.staff_id},${actors.ASSISTANT.staff_id},${actors.MANAGER.staff_id},now())`;
  let n=0;for(const [code,dr,cr] of [['10010',900000,0],['40000',0,900000],['50000',400000,0],['10010',0,400000],['61000',40000,0],['10010',0,40000],['10190',60000,0],['50100',0,60000]])await tx`insert into erp_private.ledger_lines(journal_id,project_id,line_no,account_code,debit,credit) values(${J},${P},${++n},${code},${dr},${cr})`;});
 const own=await as('MANAGER',a=>ledgerAction(tx,a,{action:'ledger_read',period_id:L,project_id:P},{})),mine=await yearLedger(tx,P,'2025-07-01',END);assert.deepEqual([mine.tb,mine.profit],[own.tb,own.profit],'the same figures as the ledger page');
 r=await read();assert.deepEqual([r.sheet.profit,r.sheet.ledger_profit,r.sheet.difference],[520000,520000,0]);
 assert.equal((await pre('ASSISTANT','return_compare',{figures:{'1.1':'900000','2.2.1':'390,000'}})).differences.find(d=>d.row==='2.2.1').difference,-10000);

 // ---- The computation: both unsupported costs are added back, less the approved unsold stock.
 const K=id();await tx`insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,prepared_by) values(${K},${P},'Company','2025-07-01',${END},${actors.ASSISTANT.staff_id})`;
 const tax=async()=>(await as('MANAGER',async()=>taxSummary(tx,(await tx`select * from erp_private.tax_cases where case_id=${K}`)[0]))).result;
 let c=await tax();assert.equal(c.etims_addback.total,140000);assert.deepEqual([c.accounting_profit,c.addbacks],[520000,140000]);assert.equal(c.gross_tax,198000);
 await assert.rejects(()=>pre('ASSISTANT','split_save',{unsold:'100001',explanation:'Fictional count of the shelves',document_id:count}),/between 0 and 100000/);
 await pre('ASSISTANT','split_save',{unsold:'60000',explanation:'Fictional count of the shelves',document_id:count});r=await read('MANAGER');assert.equal(gate(r,'addback'),false);assert.equal(r.addback.net,140000,'waiting changes nothing');assert.ok(r.split.can_decide);
 await assert.rejects(()=>pre('ASSISTANT','split_decide',{split_id:r.split.split_id,approve:true,note:'Fictional own approval'}),/did not make this record/);
 await pre('MANAGER','split_decide',{split_id:r.split.split_id,approve:true,note:'Agrees with the count'});r=await read();assert.deepEqual([r.addback.net,r.addback.unsold,gate(r,'addback')],[80000,60000,true]);
 c=await tax();assert.deepEqual([c.etims_addback.total,c.gross_tax],[80000,180000]);

 // ---- Payroll payments: what is due comes from the confirmed payroll; a shortfall stays owed after approval.
 const nssf=r.payments.find(p=>p.month==='2026-03'&&p.head==='nssf');assert.ok(nssf.due>0);
 await assert.rejects(()=>pre('ASSISTANT','payment_save',{month:'2026-03',head:'nssf',paid:'100',reference:'PRN 123'}),/why less was paid/);
 await assert.rejects(()=>pre('ASSISTANT','payment_save',{month:'2026-03',head:'nssf',paid:'100',document_id:proof,reason:'Fictional: paid before the rule changed',worker_share:'Other',worker_share_basis:'Fictional agreement'}),/Manager or Partner/);
 assert.equal((await pre('ASSISTANT','payment_save',{month:'2026-03',head:'nssf',paid:'100',document_id:proof,reason:'Fictional: paid before the rule changed'})).status,'Waiting');
 r=await read('MANAGER');const w=r.payments.find(p=>p.month==='2026-03'&&p.head==='nssf');assert.ok(w.can_decide);assert.equal(w.record.worker_share,'Client');await pre('MANAGER','payment_decide',{payment_id:w.record.payment_id,approve:true,note:'Fictional: paid in January'});
 r=await read();assert.equal(r.payments.find(p=>p.month==='2026-03'&&p.head==='nssf').state,'Shortfall approved');assert.match(step(r,'payroll').items.join(' '),/still owed/);
 await assert.rejects(()=>as('ASSISTANT',()=>tx`update erp_private.payroll_payments set paid=5 where payment_id=${w.record.payment_id}`),/permission denied|not edited/);

 // ---- Margin: a warning that needs an explanation, never a change of figures.
 await pre('MANAGER','margin_save',{low:'20',high:'30',basis:'Fictional average of three years'});await assert.rejects(()=>pre('ASSISTANT','margin_save',{low:'20',high:'30',basis:'Fictional average of three years'}),/Manager or Partner/);

 // ---- The gate in the database. The review and the client's acceptance have their own tests, so the fixture sets them.
 const lock=()=>system(()=>tx`update erp_private.tax_cases set status='Locked',reviewed_by=${actors.MANAGER.staff_id},reviewed_at=now()-interval '1 minute',review_snapshot='{}',result='{}' where case_id=${K}`);await lock();
 const fileIt=async()=>{await db.exec('begin');try{for(const g of ['tax_case_client_approval'])await db.exec(`alter table erp_private.tax_cases disable trigger ${g}`);await tx`update erp_private.tax_cases set status='Filed',filing_date=${END} where case_id=${K}`;}finally{await db.exec('rollback');}};
 await assert.rejects(fileIt,/Partner approves the pre-filing pack/);
 r=await read('PARTNER');assert.equal(r.pack.state,'None');assert.equal(gate(r,'year'),true);assert.equal(gate(r,'reconcile'),false);assert.equal(r.pack.can_approve,false);
 await assert.rejects(()=>pre('MANAGER','pack_approve',{fingerprint:r.pack.fingerprint,note:'Fictional conclusion'}),/A Partner approves/);await assert.rejects(()=>pre('PARTNER','pack_approve',{fingerprint:r.pack.fingerprint,note:'Fictional conclusion'}),/Finish these first/,'open checks stop the approval');
 const pdf=await pre('ASSISTANT','pack'),bytes=Buffer.from(pdf.base64,'base64');assert.equal(bytes.subarray(0,5).toString(),'%PDF-');assert.match(pdf.file_name,/^DRAFT /);if(process.env.PCL_PACK_OUT)fs.writeFileSync(process.env.PCL_PACK_OUT,bytes);
 await as('PARTNER',a=>tx`insert into erp_private.prefiling_packs(project_id,ends_on,case_id,fingerprint,open_items,note,approved_by) values(${P},${END},${K},${'a'.repeat(64)},'[]','Fictional conclusion',${a.staff_id})`);
 await assert.rejects(fileIt,/other 2026 returns wait/,'the pack alone is not enough');assert.equal((await read('PARTNER')).pack.state,'Changed','an approval of other figures does not count on the page');

 // ---- Pilot: a made-up test never opens the gate; the real pilot waits for acceptance and 15 January 2027.
 await assert.rejects(()=>pre('ASSISTANT','test_start',{test_type:'Made-up'}),/Partner chooses/);await pre('MANAGER','test_start',{test_type:'Made-up'});r=await read('MANAGER');const m=r.pilot.tests[0];assert.deepEqual(r.pilot.fit.map(f=>f.met),[true,true,true,true],'the made-up client has all four');
 await pre('ASSISTANT','test_result',{test_id:m.test_id,status:'Accepted',tested_on:'2026-12-29',kra_response:'Fictional: the totals of the file agree'});
 await pre('MANAGER','test_review',{test_id:m.test_id,note:'Checked the made-up figures'});assert.equal((await read()).pilot.result,'None');await assert.rejects(fileIt,/other 2026 returns wait/,'a made-up test does not open real filing');
 await assert.rejects(()=>as('MANAGER',a=>tx`insert into erp_private.kra_return_tests(project_id,ends_on,test_type,fit,prepared_by) values(${P},${END},'Real pilot','[]',${a.staff_id})`),/A Partner chooses/);
 await assert.rejects(()=>as('PARTNER',a=>tx`insert into erp_private.kra_return_tests(project_id,ends_on,test_type,fit,prepared_by) values(${P},${END},'Real pilot','[]',${a.staff_id})`),/15 January 2027|accepts the reviewed return/);

 // ---- Deadline override: a Partner, after the client's acceptance, for this client only, written to the audit log.
 const ov={deadline_date:'2026-12-31',reason:'Fictional: the deadline is in two days and no pilot result exists',rules_confirmed:true,acceptance_confirmed:true};
 await assert.rejects(()=>pre('PARTNER','override',ov),/client accepts/);
 await system(()=>tx`update erp_private.task_procedures set case_id=${K},stage='Ready to file',approval_document_id=${proof},profile='Tax filing' where task_id=${T}`);
 assert.equal((await read('PARTNER')).pilot.can_override,true);await assert.rejects(()=>pre('MANAGER','override',ov),/Only a Partner/);await assert.rejects(()=>pre('PARTNER','override',{...ov,reason:'too short'}),/at least 20/);await assert.rejects(()=>pre('PARTNER','override',{...ov,acceptance_confirmed:false}),/both confirmations/);
 await pre('PARTNER','override',ov);const log=await tx`select after_values from erp_private.audit_events where action='PARTNER_DEADLINE_OVERRIDE_FILED'`;assert.equal(log.length,1);assert.equal(log[0].after_values.year,2026);
 r=await read();assert.equal(gate(r,'pilot'),true);assert.equal(gate(r,'client'),true);await fileIt();// goes through (and is rolled back)
 // The client's own year end: a year that has not ended is never recorded as filed.
 await system(()=>tx`update erp_private.tax_cases set ends_on='2098-06-30' where case_id=${K}`);await assert.rejects(fileIt,/year ends on 30 Jun 2098/);await system(()=>tx`update erp_private.tax_cases set ends_on=${END} where case_id=${K}`);
 // ---- The whole list done: the sales comparisons and the stock count have their own tests, so the fixture sets them. Then a Partner approves the pack and the return is filed.
 await db.exec("update erp_private.projects set status='Active'").catch(async()=>{await system(()=>tx`update erp_private.projects set status='Active' where project_id=${P}`);});
 const contact=id();await system(async()=>{await tx`insert into erp_private.client_contacts(contact_id,client_id,full_name) values(${contact},${C},'Fictional Director')`;await tx`update erp_private.documents set is_locked=true where document_id=${proof}`;
  await tx`update erp_private.task_procedures set contact_id=${contact},details=${tx.json({approval:{approved_on:'2026-12-01',contact_id:contact}})} where task_id=${T}`;});
 const file=(x={})=>as('ASSISTANT',async a=>procedureAction(tx,a,{action:'procedure_action',operation:'file',task_id:T,revision:String((await tx`select revision from erp_private.task_procedures where task_id=${T}`)[0].revision),message:'Fictional filing',filing_date:'2026-12-29',itax_reference:'KRA-TEST-1',no_prn_reason:'Fictional: no payment is due',filing_document_id:proof,...x},null));
 await assert.rejects(file,/Before filing: Still open: .*Closing stock/,'an approval and an override do not replace the open checks');
 await system(async()=>{for(let m=0;m<12;m++){const s=new Date(Date.UTC(2025,6+m,1)).toISOString().slice(0,10),e=new Date(Date.UTC(2025,7+m,0)).toISOString().slice(0,10);await tx`insert into erp_private.sales_reconciliations(project_id,review_type,starts_on,ends_on,result,status,prepared_by,reviewed_by) values(${P},'Monthly',${s},${e},${tx.json({etims:{gross:75000},pos:{gross:75000},bank_deposits:75000,residual_gross:0})},'Locked',${actors.ASSISTANT.staff_id},${actors.MANAGER.staff_id})`;}
  await tx`insert into erp_private.stock_controls(project_id,activity_id,policy_id,stock_class,starts_on,ends_on,status,prepared_by,reviewed_by) values(${P},${id()},${id()},'Fictional goods','2026-06-01',${END},'Approved',${actors.ASSISTANT.staff_id},${actors.MANAGER.staff_id})`;
  await tx`insert into erp_private.period_imports(project_id,client_id,document_id,kind,source_type,coverage_mode,starts_on,ends_on,payload,source_hash,status,prepared_by) values(${P},${C},${D0},'Sales','ETIMS','LEGACY','2025-07-01',${END},'{}','fictional-sales','Confirmed',${actors.ASSISTANT.staff_id})`;
  await tx`insert into erp_private.workbook_batches(project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${P},${D0},'B',1,'Bank','2025-07-01',${END},'{}',1,1,0,0,${actors.ASSISTANT.staff_id})`;});
 await assert.rejects(file,/Before filing: .*Explain the gross margin/);await pre('ASSISTANT','note',{item:'margin',note:'Fictional: one high-margin contract this year'});
 r=await read('PARTNER');assert.equal(gate(r,'reconcile'),true);assert.equal(r.pack.state,'Changed');assert.ok(r.pack.can_approve);await assert.rejects(file,/Figures changed after the approval/,'an approval of other figures does not file the return');
 await assert.rejects(()=>pre('PARTNER','pack_approve',{fingerprint:'b'.repeat(64),note:'Fictional conclusion'}),/figures changed since you opened/);
 await pre('PARTNER','pack_approve',{fingerprint:r.pack.fingerprint,note:'Fictional: all checks were read'});r=await read('PARTNER');assert.equal(r.pack.state,'Approved');assert.ok(r.gate.every(g=>g.met));
 assert.doesNotMatch((await pre('ASSISTANT','pack')).file_name,/DRAFT/,'an approved pack loses the DRAFT mark');
 // A record that changes after the approval sends the pack back to the Partner, also when the return is filed from the task.
 await pre('ASSISTANT','payment_save',{month:'2026-02',head:'nita',paid:'100',document_id:proof,reference:'PRN 124'});assert.equal((await read()).pack.state,'Changed');await assert.rejects(file,/Figures changed after the approval/);
 r=await read('PARTNER');await pre('PARTNER','pack_approve',{fingerprint:r.pack.fingerprint,note:'Fictional: the payment was read'});
 await file();assert.equal((await tx`select status from erp_private.tax_cases where case_id=${K}`)[0].status,'Filed');assert.equal((await read()).pack.state,'Approved');
 // People outside the client's work see nothing.
 await assert.rejects(()=>read('OUTSIDER'),/unavailable/);assert.deepEqual((await as('OUTSIDER',a=>prefilingAction(tx,a,{action:'prefiling_clients'},storage))).clients,[]);
});
