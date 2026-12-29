import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {mapAllAccounts,readyForLedger,checkJournal} from './helpers/client-mappings.mjs';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {purchaseLedgerAction}=await import('../supabase/functions/staff-workspace-v12/purchase-ledger-actions.ts');
const {accountingAction}=await import('../supabase/functions/staff-workspace-v12/accounting-actions.ts');
const {taxAction,taxSummary}=await import('../supabase/functions/staff-workspace-v12/tax-review-actions.ts');
const {workbookAction}=await import('../supabase/functions/staff-workspace-v12/workbook-actions.ts');
const {formDraftAction}=await import('../supabase/functions/staff-workspace-v12/form-draft-actions.ts');
const {salesAmendAction}=await import('../supabase/functions/staff-workspace-v12/sales-amend-actions.ts');
const {periodImportAction,summarySalesRows}=await import('../supabase/functions/staff-workspace-v12/period-import-actions.ts');
const {workspaceAction}=await import('../supabase/functions/staff-workspace-v12/workspace-actions.ts');
const {ledgerAction}=await import('../supabase/functions/staff-workspace-v12/ledger-actions.ts');
const {reconSource}=await import('../supabase/functions/staff-workspace-v12/accounting-actions.ts');
const {inventoryDetails}=await import('../supabase/functions/staff-workspace-v12/accounting-rules.mjs');
const {purchaseUploadHeaders}=await import('../supabase/functions/staff-workspace-v12/purchase-upload.mjs');
const root=path.resolve(import.meta.dirname,'..');
test('Period imports: summary-only storage, overlap replacement, independent review, ledger posting, payroll and scope',async t=>{
 const db=new PGlite();t.after(()=>db.close());const id=()=>crypto.randomUUID(),F=id(),F2=id(),C=id(),P=id(),P2=id(),D=id(),B=id(),T=id(),actors={};
 const tx=async(parts,...v)=>(await db.query(parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),''),v)).rows;tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace(/\r\n/g,'\n').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await db.exec('update erp_private.services set needs_opening_tb=false'); // these tests post journals without an opening TB; the posting gate has its own tests
 assert.equal((await tx`select to_regclass('erp_private.purchase_ledger_items') as name`)[0].name,'erp_private.purchase_ledger_items');
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'PLQA','Fictional ledger firm'),(${F2},'PLHIDDEN','Fictional hidden firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional purchase ledger client',${actors.ASSISTANT.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F}),(${C},${F2})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional purchase project','TAX-COMP',${actors.MANAGER.staff_id}),(${P2},${C},${F2},'Hidden project','TAX-COMP',null)`;
 for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;
 await mapAllAccounts(tx,as,C);
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P},${actors.ASSISTANT.staff_id},'Fictional purchase capture')`;
 await tx`insert into erp_private.accounting_policies(client_id,inventory_method,notes,configured_by) values(${C},'Periodic','Fictional periodic accounting policy',${actors.MANAGER.staff_id})`;
 async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
 const call=(role,p)=>as(role,a=>purchaseLedgerAction(tx,a,{action:'purchase_ledger_read',project_id:P,...p}));
 await as('ASSISTANT',()=>tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D},${C},${F},${P},${T},'Import Sources','Fictional.csv',${'qa/'+D},100,${'b'.repeat(64)},'text/csv',${actors.ASSISTANT.staff_id})`);
 assert.equal((await as('INTERN',()=>tx`select document_id from erp_private.documents where document_id=${D}`)).length,0);

 const sources=new Map();const storage={download:async key=>({data:new Blob([sources.get(key)])})};
 async function doc(name,body){const digest=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(body))).toString('hex'),idd=id(),key='qa/'+idd;sources.set(key,body);await as('ASSISTANT',()=>tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${idd},${C},${F},${P},${T},'Import Sources',${name},${key},${body.length},${digest},'text/csv',${actors.ASSISTANT.staff_id})`);return idd;}
 const imp=(role,p)=>as(role,a=>periodImportAction(tx,a,{project_id:P,...p},storage));
 const ledger=(role,p)=>as(role,a=>ledgerAction(tx,a,{project_id:P,...p},storage));
 const amend=(role,p)=>as(role,a=>salesAmendAction(tx,a,{project_id:P,...p}));
 async function openAmendment(importId){const r=await amend('ASSISTANT',{action:'sales_amend_request',import_id:importId,outcome:'Replace',reason_type:'Wrong amounts',reason:'Fictional correction of the period totals'});let A=r.amendment.amendment_id,rv=async()=>(await amend('ASSISTANT',{action:'sales_amend_read',import_id:importId})).amendments[0].amendment.revision;await amend('MANAGER',{action:'sales_amend_decide',amendment_id:A,revision:await rv(),decision:'Approved',note:'Fictional approval after checking the source'});return amend('MANAGER',{action:'sales_amend_prepare',amendment_id:A,revision:await rv()});}
 const salesCsv=(net16)=>['Month,Sales category,Net sales,Output VAT,Gross amount,Credits,Credit notes net,Credit notes VAT',`2026-09,16%,${net16},${net16*.16},${net16*1.16},0,0,0`,'2026-09,8%,0,0,0,0,0,0','2026-09,0%,100,0,100,0,0,0','2026-09,Exempt,50,0,50,0,0,0'].join('\n');
 const source=await doc('Sales.csv',salesCsv(1000));
 let base={kind:'Sales',document_id:source,starts_on:'2026-09-01',ends_on:'2026-09-30',credit_basis:'After credit notes',notes:'Fictional complete period source'};
 // A client's own template: built from the live chart, for staff who prepare imports, and never for an Intern.
 const tpl=await imp('ASSISTANT',{action:'period_import_template',template:'purchases',starts_on:'2026-10-01',ends_on:'2026-10-31'}),tplBook=new (require(require.resolve('exceljs',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}))).Workbook();await tplBook.xlsx.load(Buffer.from(tpl.base64,'base64'));
 assert.equal(tpl.file_name,'Fictional_purchase_ledger_client_Purchases_2026-10.xlsx');assert.match(String(tplBook.getWorksheet('16%').getRow(1).getCell(1).value),/Fictional purchase ledger client .* OCTOBER 2026/);assert.ok(tplBook.getWorksheet('ERP account codes').rowCount>100);
 assert.match((await imp('ASSISTANT',{action:'period_import_template',template:'sales_net',starts_on:'2026-07-01',ends_on:'2027-06-30'})).file_name,/Sales_Net_2026-07_to_2027-06/);
 await assert.rejects(()=>imp('ASSISTANT',{action:'period_import_template',template:'sales_net',starts_on:'2026-01-01',ends_on:'2028-01-31'}),/up to one year/);await assert.rejects(()=>imp('INTERN',{action:'period_import_template',template:'purchases',starts_on:'2026-10-01',ends_on:'2026-10-31'}),/Assigned accounting staff/);
 async function save(b,replaces_ids=[]){const prev=await imp('ASSISTANT',{action:'period_import_preview',...b});assert.deepEqual(prev.payload.issues,[]);return imp('ASSISTANT',{action:'period_import_save',...b,preview_hash:prev.source_hash,confirmed_client_id:C,replaces_ids});}
 async function read(id){return (await imp('ASSISTANT',{action:'period_import_read',import_id:id})).record;}
 async function approve(id){let r=await read(id);await imp('ASSISTANT',{action:'period_import_submit',import_id:id,revision:r.revision});r=await read(id);if(r.kind==='Sales')assert.equal((await as('ASSISTANT',()=>summarySalesRows(tx,P,'2026-09-01','2026-09-30',{sourceTypes:[r.source_type||'ETIMS']}))).length,0,'submitted sales replacement hides the prior confirmed source of the same type until review');await assert.rejects(()=>imp('ASSISTANT',{action:'period_import_review',import_id:id,revision:r.revision,status:'Confirmed',review_note:'Attempt self approval'}),/different/);await imp('SUPERVISOR',{action:'period_import_review',import_id:id,revision:r.revision,status:'Confirmed',review_note:'Fictional independent source and period verification'});}
 const saved=await save(base);assert.equal((await save(base)).import_id,saved.import_id);assert.equal((await tx`select count(*)::int n from erp_private.workbook_rows`)[0].n,0);
 await assert.rejects(()=>imp('INTERN',{action:'period_import_list'}),/Assigned/);await assert.rejects(()=>imp('ASSISTANT',{action:'period_import_list',project_id:P2}),/unavailable/);
 await approve(saved.import_id);let summaries=await as('ASSISTANT',()=>summarySalesRows(tx,P,'2026-09-01','2026-09-30'));assert.equal(summaries.length,4);assert.equal(summaries[0].normalized.amount,1000);
 assert.equal((await as('ASSISTANT',()=>reconSource(tx,P,'2026-09-01','2026-09-30'))).rows.length,4);
 const posSource=await doc('POS.csv',salesCsv(1500)),posImport=await save({...base,document_id:posSource,source_type:'Z_REPORT'});await approve(posImport.import_id);
 assert.equal((await as('ASSISTANT',()=>summarySalesRows(tx,P,'2026-09-01','2026-09-30',{sourceTypes:['ETIMS']})))[0].normalized.amount,1000,'POS values do not change the supported eTIMS total');
 assert.equal((await as('ASSISTANT',()=>summarySalesRows(tx,P,'2026-09-01','2026-09-30',{sourceTypes:['Z_REPORT']})))[0].normalized.amount,1500,'the same period may hold a separately identified Z/POS source');
 assert.equal((await as('ASSISTANT',()=>reconSource(tx,P,'2026-09-01','2026-09-30'))).rows.length,8,'reconciliation sees both source streams without combining their identities');
 const second=await doc('Sales-revised.csv',salesCsv(2000));
 const revised={...base,document_id:second};await assert.rejects(()=>save(revised),/replacement/);await assert.rejects(()=>save(revised,[saved.import_id]),/approved amendment/);assert.equal((await openAmendment(saved.import_id)).amendment.status,'Ready');const replacement=await save(revised,[saved.import_id]);await approve(replacement.import_id);assert.equal((await read(saved.import_id)).status,'Superseded');assert.equal((await as('ASSISTANT',()=>summarySalesRows(tx,P,'2026-09-01','2026-09-30',{sourceTypes:['ETIMS']})))[0].normalized.amount,2000,'a replacement revises only its own eTIMS source stream');
 const partial={...base,starts_on:'2026-09-10'};await assert.rejects(()=>save(partial,[replacement.import_id]),/fully cover/);
 await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional legal company evidence',year_end_month=12,year_end_day=31 where client_id=${C}`;
 await readyForLedger(tx,C);
 const l=await ledger('MANAGER',{action:'ledger_period_create',starts_on:'2026-01-01',ends_on:'2026-12-31'});
 await assert.rejects(()=>ledger('ASSISTANT',{action:'ledger_period_import_create',period_id:l.period_id,import_id:posImport.import_id}),/cannot post to the ledger/);
 const journal=await ledger('ASSISTANT',{action:'ledger_period_import_create',period_id:l.period_id,import_id:replacement.import_id});assert.equal((await ledger('ASSISTANT',{action:'ledger_period_import_create',period_id:l.period_id,import_id:replacement.import_id})).journal_id,journal.journal_id);
 async function post(j){let r=(await ledger('ASSISTANT',{action:'ledger_journal_read',period_id:l.period_id,journal_id:j})).journal;await ledger('ASSISTANT',{action:'ledger_journal_submit',period_id:l.period_id,journal_id:j,revision:r.revision});await checkJournal(tx,j);r=(await ledger('ASSISTANT',{action:'ledger_journal_read',period_id:l.period_id,journal_id:j})).journal;await ledger('MANAGER',{action:'ledger_journal_review',period_id:l.period_id,journal_id:j,revision:r.revision,status:'Posted',review_note:'Fictional independently confirmed balanced posting'});}
 await post(journal.journal_id);const report=await ledger('ASSISTANT',{action:'ledger_read',period_id:l.period_id});assert.equal(report.profit.sales,2150);assert.equal(report.profit.gross_profit,2150);assert.equal(report.tb.reduce((n,r)=>n+r.net,0),0);
 const third=await doc('Sales-third.csv',salesCsv(3000));await assert.rejects(()=>save({...base,document_id:third},[replacement.import_id]),/reversal/);assert.equal((await openAmendment(replacement.import_id)).amendment.status,'Reversing');await assert.rejects(()=>save({...base,document_id:third},[replacement.import_id]),/accounting entry|reversal/);
 for(const rule of JSON.parse(fs.readFileSync(root+'/supabase/functions/staff-workspace-v6/kenya-tax-catalog.json'))){await tx`insert into erp_private.tax_rates(rate_key,label,tax_type,effective_from,effective_to,parameters,source_url,source_note,status,created_by) values(${rule.rate_key},${rule.label},${rule.tax_type},${rule.effective_from},${rule.effective_to},${tx.json(rule.parameters)},${rule.source_url},${rule.source_note},'Testing',${actors.PARTNER.staff_id})`;}
 const payrollRows=Array.from({length:10},(_,i)=>`Fictional Employee ${i+1},A${String(i+1).padStart(9,'0')}A,100000,0,100,100000,0,0,0,50,0,0,2400,0,0`).join('\n');
 const pay=await doc('Payroll.csv','Employee name,KRA PIN,Basic pay,Allowances,Deductions,Gross pay,NSSF,SHIF,AHL,NITA levy,Taxable pay,Income tax,P.M relief,PAYE deduction,Net amount\n'+payrollRows);
 const pb={kind:'Payroll',document_id:pay,starts_on:'2026-10-01',ends_on:'2026-10-31',residency_choices:Object.fromEntries(Array.from({length:10},(_,i)=>[String(i+2),'Resident']))};
 const pp=await imp('ASSISTANT',{action:'period_import_preview',...pb});assert.deepEqual(pp.payload.issues,[]);assert.equal(pp.payload.rows.length,10);assert.equal(pp.payload.source_count,10);assert.ok(pp.payload.differences.length>0);assert.ok(pp.payload.totals.paye>0);
 const confirmedPreview=await imp('ASSISTANT',{action:'period_import_preview',...pb,use_calculated:true,notes:'Fictional differences reviewed and source values explained'});assert.equal(confirmedPreview.source_hash,pp.source_hash,'post-preview attestations do not invalidate the comparison');
 await assert.rejects(()=>imp('ASSISTANT',{action:'period_import_save',...pb,preview_hash:pp.source_hash,confirmed_client_id:C}),/confirm the displayed ERP calculations/);
 await assert.rejects(()=>imp('ASSISTANT',{action:'period_import_save',...pb,use_calculated:true,preview_hash:pp.source_hash,confirmed_client_id:C}),/reason for each payroll difference/);
 const payroll=await save({...pb,use_calculated:true,notes:'Fictional source differences reviewed and explained'});assert.deepEqual((await read(payroll.import_id)).payload.review_attestations,{use_calculated_confirmed:true,source_comparison_reviewed:true,difference_reasons:{}});await approve(payroll.import_id);
 const projectReport=await as('PARTNER',a=>workspaceAction(tx,a,{action:'project_report',project_id:P}));assert.ok(projectReport.period_imports.some(x=>x.kind==='Sales'&&x.status==='Confirmed'&&Number(x.net_or_gross)===2150));assert.ok(projectReport.period_imports.some(x=>x.kind==='Payroll'&&Number(x.net_or_gross)===1000000&&Number(x.vat_or_paye)>0));
 const staffReport=await as('ASSISTANT',a=>workspaceAction(tx,a,{action:'project_report',project_id:P}));assert.equal(staffReport.period_imports.some(x=>x.kind==='Payroll'),false,'payroll totals are withheld from non-finance staff');
 // Payroll accounts come from the client's approved payroll mappings (a Manager proposes, a Partner approves); nothing is guessed.
 {const {routingMapAction}=await import('../supabase/functions/staff-workspace-v12/routing-map-actions.ts');
  await assert.rejects(()=>ledger('ASSISTANT',{action:'ledger_period_import_create',period_id:l.period_id,import_id:payroll.import_id}),/no approved mapping/);
  const A={GROSS_SALARY:'60000',NSSF_EMPLOYER:'60050',AHL_EMPLOYER:'60060',NITA_EMPLOYER:'60070',PAYE:'21600',NSSF_EMPLOYEE:'21603',SHIF:'21601',AHL_EMPLOYEE:'21602',OTHER_DEDUCTIONS:'21609',NITA_PAYABLE:'21604',NET_PAY_PAYABLE:'21610'};
  const rm=(role,q)=>as(role,a=>routingMapAction(tx,a,{client_id:C,...q}));
  await rm('MANAGER',{action:'routing_map_propose',rows:Object.entries(A).map(([routing_code,erp_account_code])=>({module:'Payroll',routing_code,erp_account_code,effective_from:'2026-01-01'}))});
  for(const d of (await rm('PARTNER',{action:'routing_map_read',module:'Payroll'})).maps)await rm('PARTNER',{action:'routing_map_approve',routing_id:d.routing_id,revision:d.revision});}
 const pj=await ledger('ASSISTANT',{action:'ledger_period_import_create',period_id:l.period_id,import_id:payroll.import_id});await post(pj.journal_id);
 const net=await ledger('ASSISTANT',{action:'ledger_read',period_id:l.period_id});assert.equal(net.profit.gross_profit,2150);assert.equal(net.profit.payroll,1000000+pp.payload.totals.employer_nssf+pp.payload.totals.employer_ahl+pp.payload.totals.nita);
 let pr=await read(payroll.import_id);const tax=await imp('ASSISTANT',{action:'period_import_payroll_tax',import_id:pr.import_id,revision:pr.revision});assert.ok(tax.case_id);assert.equal((await tx`select inputs from erp_private.tax_cases where case_id=${tax.case_id}`)[0].inputs.employees.length,10);
 await t.test('a prior-period credit requires a current Supervisor check and a different approver',async t=>{
  const {taxAction}=await import('../supabase/functions/staff-workspace-v12/tax-review-actions.ts');
  const csv=[purchaseUploadHeaders.join(','),
   'Local,P000000001A,Example supplier,2026-09-20,PRIOR-ORIG,Supplies,,100,0,100,,,,',
   'Local,P000000001A,Example supplier,2026-10-20,PRIOR-CN,Returned supplies,,-25,0,-25,PRIOR-ORIG,2026-09-20,,'].join('\n');
  const document_id=await doc('Prior credit.csv',csv);
  const input={document_id,upload_format:'PCL-PURCHASES-1',period_start:'2026-10-01',period_end:'2026-10-31',vat_category:'0%',confirmed_client_id:C};
  const run=p=>as('ASSISTANT',a=>workbookAction(tx,a,{...input,action:p},storage));
  const preview=(await run('workbook_preview')).standard_purchase.summary;
  assert.deepEqual(preview.adjusted_purchases,{purchases:100,credits:-25,adjusted:75});
  assert.equal(preview.prior_credit_count,1);
  const imported=await run('workbook_commit');
  const row=(await tx`select row_id,revision from erp_private.workbook_rows where batch_id=${imported.batch_id} and normalized->>'invoice'='PRIOR-CN'`)[0];
  const {case_id}=(await tx`insert into erp_private.tax_cases(project_id,kind,starts_on,ends_on,prepared_by) values(${P},'Individual','2026-01-01','2026-12-31',${actors.MANAGER.staff_id}) returning case_id`)[0];
  const oldDeno=globalThis.Deno;
  globalThis.Deno={env:{get:()=>''}};
  t.after(()=>{globalThis.Deno=oldDeno;});
  const readCredit=async()=>{
   const pack=await as('SUPERVISOR',a=>taxAction(tx,a,{action:'tax_read',case_id}));
   return pack.rows.find(item=>item.row_id===row.row_id);
  };
  const unchecked=await readCredit();
  assert.equal(unchecked.prior_period_credit,true);
  assert.equal(unchecked.credit_check_current,false);
  const review=(role,data)=>as(role,a=>taxAction(tx,a,{action:'tax_row_review',...row,decision:'Excluded',reason:'Fictional source and period checked',...data}));
  await assert.rejects(()=>review('MANAGER'),/Supervisor must check/);
  await assert.rejects(()=>review('SUPERVISOR'),/Manager or Partner/);
  await assert.rejects(()=>review('MANAGER',{credit_check:true}),/Supervisor must record/);
  await assert.rejects(()=>review('SUPERVISOR',{credit_check:true}),/original VAT actually claimed/);
  const claim={credit_check:true,original_vat_claimed:0,credit_deductible_share:0,credit_receipt_month:'2026-10',credit_claim_reference:'Fictional filed VAT return, September 2026'};
  assert.equal((await review('SUPERVISOR',claim)).credit_checked,true);
  const checked=await readCredit();
  assert.equal(checked.credit_check_current,true);
  assert.deepEqual(checked.credit_claim_evidence,{original_vat_claimed:0,deductible_share:0,receipt_month:'2026-10',evidence_reference:claim.credit_claim_reference});
  await review('MANAGER');
  const saved=(await tx`select decision,credit_checked_by,reviewed_by from erp_private.tax_row_reviews where row_id=${row.row_id}`)[0];
  assert.equal(saved.decision,'Excluded');
  assert.equal(saved.credit_checked_by,actors.SUPERVISOR.staff_id);
  assert.equal(saved.reviewed_by,actors.MANAGER.staff_id);
 });
 await t.test('standard purchase upload stores rounded amounts, requires ERP category and prevents repeats',async()=>{
  const body=[purchaseUploadHeaders.join(','),'Local,P000000001A,Example supplier,2026-09-24,PUR-STD-1,Supplies,,44543.58,7126.9728000000005,51670.552800000005,,','', 'Local,P000000001A,Example supplier,2026-10-03,PUR-STD-CN-1,Returned supplies,,-100,-16,-116,PUR-STD-1,2026-09-24'].join('\n');
  const source=await doc('Purchase-standard.csv',body),input={document_id:source,project_id:P,upload_format:'PCL-PURCHASES-1',period_start:'2026-10-01',period_end:'2026-10-31',vat_category:'16%',confirmed_client_id:C};
  const run=p=>as('ASSISTANT',a=>workbookAction(tx,a,{...input,...p},storage));
  const preview=await run({action:'workbook_preview'});assert.equal(preview.header_row,1);assert.equal(preview.preview_page_size,10);assert.equal(preview.preview_total,2);assert.equal(preview.preview[1].row,4);assert.equal(preview.standard_purchase.summary.rejected_count,0);assert.equal(preview.standard_purchase.summary.rounded_count,1);assert.equal(preview.standard_purchase.summary.net,44443.58);
  const pageRows=Array.from({length:12},(_,i)=>['Local','P000000001A','Example supplier','2026-09-24',`PUR-PAGE-${i+1}`,'Supplies','','100','16','116','','','',''].join(','));
  const manySource=await doc('Purchase-standard-pages.csv',[purchaseUploadHeaders.join(','),...pageRows].join('\n'));
  const firstPage=await run({action:'workbook_preview',document_id:manySource});assert.equal(firstPage.preview.length,10);assert.equal(firstPage.preview[0].row,2);assert.equal(firstPage.preview.at(-1).row,11);
  const secondPage=await run({action:'workbook_preview',document_id:manySource,preview_offset:firstPage.preview.length});assert.equal(secondPage.preview_page_size,10);assert.equal(secondPage.preview.length,2);assert.equal(secondPage.preview[0].row,12);assert.equal(secondPage.preview[1].row,13);
  await assert.rejects(()=>run({action:'workbook_commit',vat_category:''}),/VAT category/);await assert.rejects(()=>run({action:'workbook_commit',confirmed_client_id:null}),/Confirm the legal client/);await assert.rejects(()=>run({action:'workbook_preview',header_row:0}),/row 1/);
  const result=await run({action:'workbook_commit',first_row:900,last_row:100000});assert.equal(result.new_count,2);assert.equal(result.ignored_count,1);
  const rows=await as('ASSISTANT',()=>tx`select * from erp_private.workbook_rows where batch_id=${result.batch_id}`);assert.ok(rows.every(r=>r.route===null&&r.category_code===null&&r.account_code===null));const original=rows.find(r=>r.normalized.invoice==='PUR-STD-1');assert.equal(original.normalized.vat,7126.97);assert.equal(original.normalized.gross,51670.55);assert.equal(original.normalized.return_month,'2026-10-01');assert.equal(original.raw_values['9: VAT amount'],'7126.9728000000005');
  assert.equal((await run({action:'workbook_commit'})).duplicate_upload,true);
  const again=await doc('Purchase-standard-again.csv',body);const repeated=await run({action:'workbook_commit',document_id:again});assert.equal(repeated.new_count,0);assert.equal(repeated.duplicate_count,2);
  const bad=await doc('Purchase-standard-invalid.csv',body.replace('PUR-STD-CN-1','PUR-STD-CN-2').replace('51670.552800000005','60000'));const before=(await tx`select count(*)::int n from erp_private.workbook_rows`)[0].n;const partial=await run({action:'workbook_commit',document_id:bad});assert.equal(partial.new_count,1);assert.equal(partial.rejected_count,1);assert.equal(partial.rejections[0].row,2);assert.match(partial.rejections[0].reason,/Column J/);assert.equal((await tx`select count(*)::int n from erp_private.workbook_rows`)[0].n,before+1);
 });
 await t.test('stock categories are manager-configured, scoped, reusable and validated during mapping',async()=>{
  const activity=id();await tx`insert into erp_private.client_activities(activity_id,client_id,activity_code,is_primary,pack_code,activity_name,income_stream,effective_from,evidence,created_by) values(${activity},${C},'retail',true,'Wholesale','Fictional retail','Business','2026-01-01','Fictional verified activity',${actors.MANAGER.staff_id})`;
  const run=(role,p)=>as(role,a=>accountingAction(tx,a,{project_id:P,...p}));
  const input={action:'accounting_stock_category_add',activity_id:activity,inventory_use:'Goods for resale',stock_class:'Groceries'};
  await assert.rejects(()=>run('ASSISTANT',input),/Partner or Manager/);await assert.rejects(()=>run('MANAGER',{...input,project_id:P2}),/unavailable/);
  const saved=await run('MANAGER',input);assert.equal(saved.stock_categories.length,1);assert.equal(saved.stock_categories[0].stock_class,'Groceries');await run('MANAGER',input);assert.equal((await tx`select count(*)::int n from erp_private.stock_categories`)[0].n,1);
  const listed=await as('ASSISTANT',a=>workbookAction(tx,a,{action:'workbook_rows',project_id:P},storage));assert.ok(listed.stock_categories.some(x=>x.stock_class==='Groceries'));
  const row=(await tx`select * from erp_private.workbook_rows where normalized->>'invoice'='PUR-STD-1'`)[0],original=JSON.stringify(row.normalized);
  const map={action:'workbook_map_bulk',mapping_options_version:1,route:1,activity_id:activity,inventory_use:'Goods for resale',stock_class:'Groceries',account_code:'50000',narration:'',rows:[{row_id:row.row_id,revision:row.revision}]};
  await assert.rejects(()=>run('ASSISTANT',{...map,stock_class:'Unconfigured'}),/configured product category/);
  await assert.rejects(()=>run('ASSISTANT',{...map,account_code:'50070'}),/goods-for-resale/);
  const result=await run('ASSISTANT',map);assert.equal(result.count,1);const after=(await tx`select * from erp_private.workbook_rows where row_id=${row.row_id}`)[0];assert.equal(JSON.stringify(after.normalized),original);assert.equal(after.narration,row.narration);assert.equal(after.review_details.stock_class,'Groceries');assert.equal(after.account_code,'50000');
  await assert.rejects(()=>as('ASSISTANT',()=>tx`insert into erp_private.stock_categories(client_id,inventory_use,stock_class,created_by) values(${C},'Goods for resale','Direct denied',${actors.ASSISTANT.staff_id})`),/row-level security/);
 });
 await t.test('iTax replay keeps existing mapped purchases and holds changed VAT and credit links',async()=>{
  const headers='seller_pin,seller_name,cu_serial_no,invoice_date,invoice_no,taxable_amt,vat_amt,rel_invoice_no,rel_invoice_dt';
  const standard=await doc('purchase-before-itax.csv',[purchaseUploadHeaders.join(','),'Local,P000000001A,Supplier,2026-10-03,ITAX-EXISTING,Goods,,100,16,116,,,,','Local,P000000001A,Supplier,2026-10-03,ITAX-CONFLICT,Goods,,500,80,580,,,,'].join('\n'));
  const source=await doc('PURCHASES1.CSV',[headers,'P000000001A,Supplier,CU1,03/10/2026,|ITAX-EXISTING,100,16,,','P000000001A,Supplier,CU1,03/10/2026,|ITAX-CONFLICT,500,0,,','P000000002B,Supplier B,CU2,04/10/2026,|ITAX-CREDIT,-10,-1.60,|ITAX-EXISTING,03/10/2026','P000000001A,Supplier,CU1,04/10/2026,|ITAX-ZERO,600,0,,'].join('\n'));
  const input={period_start:'2026-10-01',period_end:'2026-10-31',confirmed_client_id:C};
  const run=p=>as('ASSISTANT',a=>workbookAction(tx,a,{...input,...p},storage));
  await run({action:'workbook_commit',document_id:standard,vat_category:'16%'});
  const preview=await run({action:'workbook_preview',document_id:source,vat_category:'iTax source'});
  assert.equal(preview.standard_purchase.summary.pending_count,1);
  const result=await run({action:'workbook_commit',document_id:source,vat_category:'iTax source',allow_pending_credit_details:true});
  assert.deepEqual([result.new_count,result.duplicate_count,result.rejected_count,result.pending_count],[1,1,1,1]);
  const saved=(await tx`select normalized from erp_private.workbook_rows where batch_id=${result.batch_id}`)[0].normalized;
  assert.equal(saved.invoice,'ITAX-ZERO');assert.equal(saved.vat,0);assert.equal(saved.vat_category,'Unconfirmed');
  const preserved=await tx`select normalized from erp_private.workbook_rows where normalized->>'invoice'='ITAX-CONFLICT'`;
  assert.equal(preserved.length,1);assert.equal(preserved[0].normalized.vat,80);
  // Subsequent ledger fixture checks must see only their own source rows.
  await tx`update erp_private.workbook_batches set archived_at=now(),archived_by=${actors.MANAGER.staff_id},archive_reason='Isolate iTax replay fixture' where document_id in (${standard},${source})`;
 });
 await t.test('eTIMS comparison keeps nine missing-VAT credits out of posting and reuses references on replay',async()=>{
  const header='seller_pin,seller_name,cu_serial_no,invoice_date,invoice_no,taxable_amt,vat_amt,rel_invoice_no,rel_invoice_dt';
  const ids=Array.from({length:9},(_,i)=>'DIFF-CREDIT-'+(i+1));
  const existing=await doc('existing-comparison.csv',[purchaseUploadHeaders.join(','),
   'Local,P000000001A,Supplier,2026-10-03,DIFF-EXACT,Goods,,100,16,116,,,,',
   ...ids.map((id,i)=>`Local,P000000001A,Supplier,2026-10-08,${id},Return,,${-100*(i+1)},,,DIFF-ORIGINAL-${i<7?1:2},2025-08-25,,`)
  ].join('\n'));
  const exact='P000000001A,Supplier,CU1,03/10/2026,|DIFF-EXACT,100,16,,';
  const incoming=ids.map((id,i)=>`P000000001A,Supplier,CU1,08/10/2026,|${id},${-100*(i+1)},${-16*(i+1)},|DIFF-ORIGINAL-${i<7?1:2},25/08/2025`);
  const doc1=await doc('PURCHASES1.CSV',[header,exact,...incoming,incoming[0]].join('\n'));
  const doc2=await doc('PURCHASES2.CSV',[header,...incoming.slice().reverse(),exact].join('\n'));
  const input={period_start:'2026-10-01',period_end:'2026-10-31',confirmed_client_id:C};
  const run=(role,p)=>as(role,a=>workbookAction(tx,a,{...input,...p},storage));
  const base=await run('ASSISTANT',{action:'workbook_commit',document_id:existing,vat_category:'16%'});
  const ledgerBefore=(await tx`select count(*)::int n from erp_private.ledger_journals where project_id=${P}`)[0].n;
  const compare=document_id=>run('MANAGER',{action:'workbook_etims_compare',document_id,vat_category:'iTax source'});
  const first=await compare(doc1);
  assert.deepEqual([first.duplicate_count,first.new_difference_count,first.invalid_count],[2,9,0]);
  assert.equal(new Set(first.items.map(x=>x.reference)).size,9);
  const replay=await compare(doc2);
  assert.equal(replay.new_difference_count,0);
  assert.deepEqual(replay.items.map(x=>x.reference),first.items.map(x=>x.reference));
  const list=await run('PARTNER',{action:'workbook_etims_differences',project_id:P});
  assert.equal(list.items.length,9);
  assert.ok(list.items.every(x=>x.previous_rows.length===1&&x.previous_rows[0].vat_cents===null&&x.incoming.vat_cents<0));
  const review={action:'workbook_etims_review',difference_id:list.items[0].difference_id,decision:'Already in filed return',note:'Matched to the filed return and original supplier credit'};
  await assert.rejects(()=>run('MANAGER',{...review,filed_reference:'QA-RETURN, line 1'}),/different person/);
  await assert.rejects(()=>run('PARTNER',review),/check constraint/);
  await run('PARTNER',{...review,filed_reference:'QA-RETURN, line 1'});
  await assert.rejects(()=>run('PARTNER',{...review,filed_reference:'QA-RETURN, line 1'}),/already been reviewed/);
  assert.equal((await run('MANAGER',{action:'workbook_etims_differences',project_id:P})).items[0].decision,'Already in filed return');
  const queue=role=>run(role,{action:'workbook_credit_note_list',project_id:P});
  const change=(role,item,stage,fields={})=>run(role,{action:'workbook_credit_note_record',row_id:item.row_id,
   source_revision:item.revision,event_id:item.event_id,stage,...fields});
  const credits=(await queue('MANAGER')).items.filter(i=>ids.includes(i.normalized.invoice));
  assert.equal(credits.length,9);
  assert.equal(new Set(credits.map(i=>i.reference)).size,9);
  assert.ok(credits.every(i=>i.stage==='Draft'));
  const firstCredit=credits.find(i=>i.filed_reference);
  assert.equal(firstCredit.filed_reference,'QA-RETURN, line 1');
  assert.match(firstCredit.etims_reference,/^ETIMS-/);
  const matches=await run('MANAGER',{action:'workbook_credit_note_list',project_id:P,search:firstCredit.reference});
  assert.deepEqual(matches.items.map(i=>i.reference),[firstCredit.reference]);
  const lookup=async()=> (await queue('MANAGER')).items.find(i=>i.row_id===firstCredit.row_id);
  const evidence={entitlement_date:'2026-10-07',entitlement_reference:'QA-SUPPLIER-01',
   ledger_reference:'QA-CLOSING-01',net_treatment:'Current-year credit',
   vat_basis:'Already in filed return. No additional VAT adjustment.'};
  await assert.rejects(()=>change('MANAGER',firstCredit,'Submitted',{}),/entitlement evidence/);
  await change('MANAGER',firstCredit,'Draft',evidence);
  const draft=await lookup();
  await assert.rejects(()=>change('MANAGER',firstCredit,'Submitted',evidence),/Refresh/);
  await change('MANAGER',draft,'Submitted',evidence);
  const sent=await lookup();
  await assert.rejects(()=>change('PARTNER',sent,'Approved',{note:'Trying to skip the Supervisor'}),/Supervisor/);
  await change('SUPERVISOR',sent,'Checked',{note:'Checked credit and verified ledger trace'});
  const checked=await lookup();
  await assert.rejects(()=>change('MANAGER',checked,'Approved',{note:'Trying to approve my own submission'}),/different staff/);
  await change('PARTNER',checked,'Approved',{note:'Approved treatment for draft accounting'});
  const approved=await lookup();
  assert.equal(approved.stage,'Approved');
  assert.equal(approved.reference,firstCredit.reference);
  assert.equal(approved.evidence.filed_vat_reference,'QA-RETURN, line 1');
  const hidden=await run('PARTNER',{action:'workbook_credit_note_list',project_id:P2});
  assert.equal(hidden.items.length,0);
  assert.equal((await queue('MANAGER')).items.filter(i=>ids.includes(i.normalized.invoice)&&i.stage==='Draft').length,8);
  assert.equal((await tx`select stage from erp_private.credit_note_review_events where row_id=${firstCredit.row_id} order by event_id`).map(i=>i.stage).join(','),'Draft,Submitted,Checked,Approved');

  const after=(await tx`select count(*)::int n from erp_private.workbook_rows where batch_id=${base.batch_id} and normalized->>'vat' is null`)[0].n;
  assert.equal(after,9);
  assert.equal((await tx`select count(*)::int n from erp_private.workbook_batches where document_id in (${doc1},${doc2})`)[0].n,0);
  assert.equal((await tx`select count(*)::int n from erp_private.ledger_journals where project_id=${P}`)[0].n,ledgerBefore);
  await tx`update erp_private.workbook_batches set archived_at=now(),archived_by=${actors.MANAGER.staff_id},archive_reason='Isolate eTIMS comparison fixture' where document_id=${existing}`;
 });
 await t.test('an iTax VAT correction preserves the credit, mapping and links, and requires another reviewer',async()=>{
  const old=await doc('credit-without-vat.csv',[purchaseUploadHeaders.join(','),'Local,P000000001A,Supplier,2026-10-08,VAT-FIX-CN,Return,,-100,,,VAT-FIX-INV,2026-10-03,,'].join('\n'));
  const source=await doc('PURCHASES1.CSV',['seller_pin,seller_name,cu_serial_no,invoice_date,invoice_no,taxable_amt,vat_amt,rel_invoice_no,rel_invoice_dt','P000000001A,Supplier,CU1,08/10/2026,|VAT-FIX-CN,-100,-16,|VAT-FIX-INV,03/10/2026'].join('\n'));
  const input={action:'workbook_commit',period_start:'2026-10-01',period_end:'2026-10-31',confirmed_client_id:C};
  const run=(role,p)=>as(role,a=>workbookAction(tx,a,p,storage));
  const first=await run('ASSISTANT',{...input,document_id:old,vat_category:'16%'});
  const rejected=await run('ASSISTANT',{...input,document_id:source,vat_category:'iTax source'});
  assert.equal(rejected.rejected_count,1);
  const [row]=await tx`select * from erp_private.workbook_rows where batch_id=${first.batch_id}`;
  const [d]=await tx`select doc_ref from erp_private.documents where document_id=${source}`;
  const correction={action:'workbook_credit_vat_correct',row_id:row.row_id,revision:row.revision,source_reference:d.doc_ref,source_row:2};
  await assert.rejects(()=>run('ASSISTANT',correction),/Manager or Partner/);
  const corrected=await run('MANAGER',correction);
  assert.match(corrected.audit_reference,/^VAT-\d+$/);
  const [saved]=await tx`select * from erp_private.workbook_rows where row_id=${row.row_id}`;
  assert.equal(saved.normalized.vat,-16);assert.equal(saved.normalized.gross,-116);
  assert.equal(saved.normalized.original_invoice,row.normalized.original_invoice);
  assert.equal(saved.normalized.original_invoice_date,row.normalized.original_invoice_date);
  assert.equal(saved.account_code,row.account_code);assert.deepEqual(saved.raw_values,row.raw_values);
  assert.equal(Number(saved.revision),Number(row.revision)+1);
  await assert.rejects(()=>run('MANAGER',correction),/already has a VAT amount/);
  await assert.rejects(()=>as('MANAGER',a=>taxAction(tx,a,{action:'tax_row_review',row_id:row.row_id,revision:saved.revision,decision:'Unresolved',reason:'Fictional independent review'})),/Another reviewer/);
  await tx`update erp_private.workbook_batches set archived_at=now(),archived_by=${actors.MANAGER.staff_id},archive_reason='Isolate VAT correction fixture' where document_id in (${old},${source})`;
 });
 await t.test('a CU invoice number used by an earlier upload is held with a reason',async()=>{
  const head='TYPE OF PURCHASE,PIN OF SUPPLIER,NAME OF SUPPLIER,INVOICE DATE,INVOICE NO.,DESCRIPTION OF GDS/SRVS,TAXABLE VALUE,VAT AMOUNT,CU INVOICE NUMBER',line=(no,cu,net=100)=>`Local,P000000003C,Fictional CU supplier,2026-10-08,${no},Cement,${net},${net*.16},${cu}`;
  const run=document_id=>as('ASSISTANT',a=>workbookAction(tx,a,{action:'workbook_commit',document_id,vat_category:'16%',period_start:'2026-10-01',period_end:'2026-10-31',confirmed_client_id:C},storage));
  const one=await doc('cu-one.csv',[head,line('CU-INV-1','KRA/0001')].join('\n')),two=await doc('cu-two.csv',[head,line('CU-INV-2','KRA/0001',300),line('CU-INV-3','KRA/0003',400)].join('\n'));
  assert.equal((await run(one)).new_count,1);
  const out=await run(two);assert.deepEqual([out.new_count,out.duplicate_count,out.rejected_count],[1,0,1]);
  assert.match((await tx`select reason from erp_private.workbook_rejections where batch_id=${out.batch_id}`)[0].reason,/^CU invoice number KRA\/0001 is already used by invoice CU-INV-1 from Fictional CU supplier, imported for 2026-10/i);
  await tx`update erp_private.workbook_batches set archived_at=now(),archived_by=${actors.MANAGER.staff_id},archive_reason='Isolate CU number fixture' where document_id in (${one},${two})`;
 });
 await t.test('a credit for a period before the opening balances is recorded once as a prior-period adjustment and never mapped',async()=>{
  const lineOf=(code,debit,credit)=>({account_code:code,debit,credit,source_status:'Confirmed',source_reference:'Fictional source'});
  const doc2=(name,csv)=>doc(name,csv);
  const old=await doc2('prior-credits.csv',[purchaseUploadHeaders.join(','),'Local,P000000002B,Prior supplier,2026-10-08,PPA-CN-1,Return,,-100,-16,-116,PPA-INV-1,2025-08-04,,','Local,P000000002B,Prior supplier,2026-10-09,PPA-CN-2,Return,,-200,-32,-232,PPA-INV-2,2025-09-04,,','Local,P000000002B,Prior supplier,2026-10-10,PPA-CN-3,Return,,-50,-8,-58,PPA-INV-3,2026-10-03,,'].join('\n'));
  const input={action:'workbook_commit',period_start:'2026-10-01',period_end:'2026-10-31',confirmed_client_id:C};
  const run=(role,p)=>as(role,a=>workbookAction(tx,a,p,storage));
  const first=await run('ASSISTANT',{...input,document_id:old,vat_category:'16%'});
  const rows=await tx`select * from erp_private.workbook_rows where batch_id=${first.batch_id} order by source_row`;
  const [r1,r2,r3]=rows;
  const base=r=>({action:'workbook_prior_period_propose',row_id:r.row_id,revision:r.revision,treatment:'ALREADY_IN_OPENING_TB',net_in_opening_tb:true,reason:'Fictional: the opening TB was prepared net of this credit'});
  // The opening date is needed first.
  await assert.rejects(()=>run('MANAGER',base(r1)),/opening trial balance first/);
  const ppaPeriod=(await tx`select period_id from erp_private.ledger_periods where project_id=${P} and starts_on='2026-01-01'`)[0]||await ledger('MANAGER',{action:'ledger_period_create',starts_on:'2026-01-01',ends_on:'2026-12-31'});
  const opening=await ledger('ASSISTANT',{action:'ledger_journal_save',period_id:ppaPeriod.period_id,kind:'Opening',reference:'OPEN-PPA',journal_date:'2026-01-01',evidence:'Fictional approved TB',lines:[lineOf('10000',1000,0),lineOf('30000',0,1000)]});
  assert.ok(opening.journal_id);
  await assert.rejects(()=>run('ASSISTANT',base(r1)),/Manager or Partner/);
  await assert.rejects(()=>run('MANAGER',base(r3)),/normal current-year credit/);
  await assert.rejects(()=>run('MANAGER',{...base(r1),net_in_opening_tb:false}),/already in the opening trial balance/);
  await assert.rejects(()=>run('MANAGER',{...base(r1),treatment:'ADJUST_OPENING_VAT'}),/positive amount/);
  const flagged=await run('MANAGER',base(r1));assert.equal(flagged.status,'PROPOSED');
  await assert.rejects(()=>run('MANAGER',base(r1)),/duplicate|unique/);
  // Mapping is blocked while the adjustment is live; the view shows it.
  await assert.rejects(()=>tx`update erp_private.workbook_rows set account_code='50000',route=1,category_code='STOCK' where row_id=${r1.row_id}`,/before the opening balances/);
  const [shown]=await as('MANAGER',()=>tx`select prior_period_treatment,prior_period_status,original_invoice_date::text d from erp_private.purchase_ledger_items where row_id=${r1.row_id}`);
  assert.equal(shown.prior_period_treatment,'ALREADY_IN_OPENING_TB');assert.equal(shown.prior_period_status,'PROPOSED');assert.equal(shown.d,'2025-08-04');
  await assert.rejects(()=>run('MANAGER',{action:'workbook_prior_period_decide',adjustment_id:flagged.adjustment_id,decision:'APPROVED',reason:'Fictional own approval attempt'}),/Another reviewer/);
  // The final report waits for a proposed adjustment, and stops waiting for the line once it is approved: not unmapped, not unposted, no VAT to confirm.
  const waits=async()=>{const r=await ledger('ASSISTANT',{action:'ledger_read',period_id:ppaPeriod.period_id});return {...r.unmapped,unposted:r.pending_sources.filter(x=>x.row_id===r1.row_id).length,vat:/VAT/.test(r.purchase_check.blocking.join(' '))?r.purchase_check.blocking.join(' '):'',issues:r.issues.join(' ')};};
  const vatAs=async(row,to)=>{await db.exec('set session_replication_role=replica');await tx`update erp_private.workbook_rows set normalized=jsonb_set(normalized,'{vat_category}',to_jsonb(${to}::text)) where row_id=${row.row_id}`;await db.exec('reset session_replication_role');};
  const waiting=await waits();assert.equal(waiting.unposted,1);
  const approved=await run('PARTNER',{action:'workbook_prior_period_decide',adjustment_id:flagged.adjustment_id,decision:'APPROVED',reason:'Fictional: agreed to the opening TB note'});
  const settled=await waits();assert.equal(settled.count,waiting.count-1);assert.equal(settled.value,waiting.value+100);assert.equal(settled.unposted,0);
  await vatAs(r1,'Unconfirmed');
  assert.equal((await waits()).vat,settled.vat);
  await vatAs(r3,'Unconfirmed');
  assert.notEqual((await waits()).vat,settled.vat,'an ordinary line still needs its VAT confirmed');
  await vatAs(r1,'16%');await vatAs(r3,'16%');
  assert.equal(approved.status,'APPROVED');
  await assert.rejects(()=>run('PARTNER',{action:'workbook_prior_period_decide',adjustment_id:flagged.adjustment_id,decision:'REJECTED',reason:'Fictional second decision'}),/already been decided/);
  assert.equal((await run('PARTNER',{action:'workbook_prior_period_list',project_id:P})).opening_vat_bf_adjustment,0);
  // A treatment that changes the opening VAT: counted once, the opening journal untouched.
  const before=(await tx`select revision from erp_private.ledger_journals where journal_id=${opening.journal_id}`)[0].revision;
  const adj=await run('MANAGER',{...base(r2),treatment:'ADJUST_OPENING_VAT',direction:'REDUCE_CREDIT_BF',vat_amount:32});
  await run('PARTNER',{action:'workbook_prior_period_decide',adjustment_id:adj.adjustment_id,decision:'APPROVED',reason:'Fictional: VAT credit brought forward reduced'});
  const list=await run('PARTNER',{action:'workbook_prior_period_list',project_id:P});
  assert.equal(list.opening_vat_bf_adjustment,-32);assert.equal(list.items.length,2);
  assert.equal(Number((await tx`select revision from erp_private.ledger_journals where journal_id=${opening.journal_id}`)[0].revision),Number(before));
  await assert.rejects(()=>tx`update erp_private.prior_period_adjustments set vat_amount=1 where adjustment_id=${adj.adjustment_id}`,/final/);

  const replacementInput={action:'workbook_prior_period_replace',adjustment_id:flagged.adjustment_id,
   entitlement_date:'2026-01-10',entitlement_reference:'QA supplier rebate notice',
   closing_ledger_reference:'QA Opening TB reconciliation',filed_vat_reference:'QA filed return, credit line 1',
   net_in_opening_tb:false,reason:'The rebate arose after the opening date and is already reflected in filed VAT'};
  await assert.rejects(()=>run('ASSISTANT',replacementInput),/Manager or Partner/);
  await assert.rejects(()=>run('MANAGER',{...replacementInput,closing_ledger_reference:''}),/required text fields/);
  await assert.rejects(()=>run('MANAGER',{...replacementInput,adjustment_id:adj.adjustment_id}),/no opening VAT effect/);
  const draftFields={filed_vat_reference:'QA filed return, credit line 1',opening_tb_reference:'QA OTB reference'};
  const draftInput={action:'form_draft_save',form_kind:'prior_period_replacement',subject_key:flagged.adjustment_id,
   title:'QA replacement draft',project_id:P,payload:{fields:draftFields},explicit:true};
  const draftCall=(role,p)=>as(role,a=>formDraftAction(tx,a,p));
  await assert.rejects(()=>draftCall('ASSISTANT',draftInput),/Manager or Partner/);
  const draft=await draftCall('MANAGER',draftInput);
  const readDraft={action:'form_draft_read',draft_id:draft.draft_id};
  assert.deepEqual((await draftCall('MANAGER',readDraft)).draft.payload.fields,draftFields);
  assert.equal((await draftCall('PARTNER',readDraft)).draft,null);
  assert.equal((await run('PARTNER',{action:'workbook_prior_period_candidates',project_id:P})).awaiting_my_decision,0);
  await assert.rejects(()=>run('MANAGER',{...replacementInput,...draftFields,entitlement_date:'',closing_ledger_reference:''}),/Confirm the entitlement date/);
  await assert.rejects(()=>run('MANAGER',{...replacementInput,...draftFields,closing_ledger_reference:''}),/required text fields/);
  assert.equal((await run('MANAGER',{action:'workbook_prior_period_list',project_id:P,adjustment_id:flagged.adjustment_id})).items.length,1);
  const propose=()=>run('MANAGER',{...replacementInput,...draftFields});
  const decide=(role,item,decision)=>run(role,{action:'workbook_prior_period_decide',adjustment_id:item.adjustment_id,decision,reason:'Independent review of the filed return and closing records'});
  const rejected=await propose();
  await assert.rejects(propose,/already awaiting independent review/);
  await assert.rejects(()=>decide('MANAGER',rejected,'APPROVED'),/Another reviewer/);
  assert.equal((await run('PARTNER',{action:'workbook_prior_period_candidates',project_id:P})).awaiting_my_decision,0);
  assert.equal((await as('MANAGER',()=>tx`select prior_period_treatment from erp_private.purchase_ledger_items where row_id=${r1.row_id}`))[0].prior_period_treatment,'ALREADY_IN_OPENING_TB');
  await decide('PARTNER',rejected,'REJECTED');
  const replacement=await propose();
  await decide('PARTNER',replacement,'APPROVED');
  await assert.rejects(()=>decide('PARTNER',replacement,'APPROVED'),/already been decided/);
  const after=await run('PARTNER',{action:'workbook_prior_period_list',project_id:P});
  assert.equal(after.opening_vat_bf_adjustment,-32);
  const original=after.items.find(i=>i.adjustment_id===flagged.adjustment_id);
  assert.equal(original.status,'SUPERSEDED');
  assert.equal(original.decided_by,actors.PARTNER.staff_id);
  assert.equal(original.decision_reason,'Fictional: agreed to the opening TB note');
  const active=after.items.find(i=>i.adjustment_id===replacement.adjustment_id);
  assert.equal(active.replaces_adjustment_id,flagged.adjustment_id);
  assert.equal(active.net_in_opening_tb,false);
  assert.equal(active.vat_effect,null);
  assert.equal(active.closing_ledger_reference,'Opening TB reviewed: QA OTB reference | Ledger entry: QA Opening TB reconciliation');
  await assert.rejects(()=>draftCall('MANAGER',draftInput),/no longer available/);
  const ledgerRows=await as('MANAGER',()=>tx`select prior_period_treatment,prior_period_status from erp_private.purchase_ledger_items where row_id=${r1.row_id}`);
  assert.deepEqual(ledgerRows,[{prior_period_treatment:'RECONCILED_FILED_VAT',prior_period_status:'APPROVED'}]);
  const audited=await tx`select action from erp_private.audit_events where record_key in (${flagged.adjustment_id},${replacement.adjustment_id})`;
  assert.ok(audited.some(x=>x.action==='PRIOR_PERIOD_ADJUSTMENT_SUPERSEDED'));
  await assert.rejects(()=>as('SUPERVISOR',a=>taxAction(tx,a,{action:'tax_row_review',row_id:r1.row_id,
   revision:r1.revision,decision:'Eligible',credit_check:true})),/reconciled to a filed VAT return/);
  await assert.rejects(()=>tx`update erp_private.workbook_rows set account_code='50000',route=1,category_code='STOCK' where row_id=${r1.row_id}`,/before the opening balances/);
  assert.equal((await tx`select revision from erp_private.ledger_journals where journal_id=${opening.journal_id}`)[0].revision,before);
  await tx`update erp_private.workbook_batches set archived_at=now(),archived_by=${actors.MANAGER.staff_id},archive_reason='Isolate prior-period fixture' where document_id=${old}`;
 });
 await t.test('every credit with no matching invoice and a pre-opening original invoice is recorded and decided in one step each',async()=>{
  const lineOf=(code,debit,credit)=>({account_code:code,debit,credit,source_status:'Confirmed',source_reference:'Fictional source'});
  const have=(await tx`select 1 from erp_private.ledger_journals where project_id=${P} and kind='Opening'`).length;
  if(!have){const per=(await tx`select period_id from erp_private.ledger_periods where project_id=${P} and starts_on='2026-01-01'`)[0]||await ledger('MANAGER',{action:'ledger_period_create',starts_on:'2026-01-01',ends_on:'2026-12-31'});
   await ledger('ASSISTANT',{action:'ledger_journal_save',period_id:per.period_id,kind:'Opening',reference:'OPEN-BULK',journal_date:'2026-01-01',evidence:'Fictional approved TB',lines:[lineOf('10000',1000,0),lineOf('30000',0,1000)]});}
  const csv=await doc('bulk-prior.csv',[purchaseUploadHeaders.join(','),
   'Local,P000000006F,Bulk supplier,2026-10-05,BK-CN-1,Return,,-100,-16,-116,BK-OLD-1,2025-08-04,,',
   'Local,P000000006F,Bulk supplier,2026-10-06,BK-CN-2,Return,,-200,-32,-232,BK-OLD-2,2025-12-31,,',
   'Local,P000000006F,Bulk supplier,2026-10-07,BK-CN-3,Return,,-300,-48,-348,BK-NEW-3,2026-09-30,,'].join('\n'));
  const run=(role,p)=>as(role,a=>workbookAction(tx,a,{project_id:P,...p},storage));
  const done=await as('ASSISTANT',a=>workbookAction(tx,a,{action:'workbook_commit',period_start:'2026-10-01',period_end:'2026-10-31',confirmed_client_id:C,document_id:csv,vat_category:'16%'},storage));
  const cand=await run('MANAGER',{action:'workbook_prior_period_candidates',supplier_pin:'P000000006F'});
  assert.equal(cand.count,2);assert.equal(cand.net,-300);   // the 2026-09-30 original invoice is current-year, so it is not in the rule
  await assert.rejects(()=>run('ASSISTANT',{action:'workbook_prior_period_bulk_propose',supplier_pin:'P000000006F',expected_count:2,reason:'Fictional: already in the opening TB'}),/Manager or Partner/);
  await assert.rejects(()=>run('MANAGER',{action:'workbook_prior_period_bulk_propose',supplier_pin:'P000000006F',expected_count:3,reason:'Fictional: already in the opening TB'}),/finds 2 vouchers, not 3/);
  const [one]=await tx`select row_id from erp_private.workbook_rows where batch_id=${done.batch_id} and normalized->>'invoice'='BK-CN-1'`;
  await tx`update erp_private.workbook_rows set account_code='50000',route=1,category_code='STOCK' where row_id=${one.row_id}`;
  await assert.rejects(()=>run('MANAGER',{action:'workbook_prior_period_bulk_propose',supplier_pin:'P000000006F',expected_count:2,reason:'Fictional: already in the opening TB'}),/mapped by someone else/);
  await tx`update erp_private.workbook_rows set account_code=null,route=null,category_code=null where row_id=${one.row_id}`;
  const out=await run('MANAGER',{action:'workbook_prior_period_bulk_propose',supplier_pin:'P000000006F',expected_count:2,reason:'Fictional: already in the opening TB'});
  assert.equal(out.proposed,2);
  assert.equal((await run('MANAGER',{action:'workbook_prior_period_candidates',supplier_pin:'P000000006F'})).count,0);
  assert.equal((await run('MANAGER',{action:'workbook_prior_period_candidates'})).awaiting_my_decision,0);
  const mine=await run('PARTNER',{action:'workbook_prior_period_candidates'});
  await assert.rejects(()=>run('MANAGER',{action:'workbook_prior_period_bulk_decide',decision:'APPROVED',expected_count:mine.awaiting_my_decision,reason:'Fictional own approval attempt'}),/(await|expected)|0 adjustments|not /);
  const dec=await run('PARTNER',{action:'workbook_prior_period_bulk_decide',decision:'APPROVED',expected_count:mine.awaiting_my_decision,reason:'Fictional: agreed to the opening TB'});
  assert.equal(dec.decided,mine.awaiting_my_decision);
  assert.equal((await tx`select count(*)::int n from erp_private.prior_period_adjustments where project_id=${P} and status='PROPOSED'`)[0].n,0);
  await tx`update erp_private.workbook_batches set archived_at=now(),archived_by=${actors.MANAGER.staff_id},archive_reason='Isolate bulk prior fixture' where document_id=${csv}`;
 });
 await t.test('a current-year credit reduces its original invoice, is flagged when it exceeds it, and stays an exception with no invoice',async()=>{
  const csv=await doc('credit-links.csv',[purchaseUploadHeaders.join(','),
   'Local,P000000003C,Link supplier,2026-10-05,LNK-INV-1,Purchase,,1000,160,1160,,,,',
   'Local,P000000003C,Link supplier,2026-10-12,LNK-CN-1,Return,,-400,-64,-464,LNK-INV-1,2026-10-05,,',
   'Local,P000000003C,Link supplier,2026-10-13,LNK-CN-2,Return,,-700,-112,-812,LNK-INV-1,2026-10-05,,',
   'Local,P000000003C,Link supplier,2026-10-14,LNK-CN-3,Return,,-50,-8,-58,LNK-MISSING,2026-10-01,,',
   'Local,P000000004D,Other supplier,2026-10-06,LNK-INV-1,Purchase,,300,48,348,,,,'].join('\n'));
  const done=await as('ASSISTANT',a=>workbookAction(tx,a,{action:'workbook_commit',period_start:'2026-10-01',period_end:'2026-10-31',confirmed_client_id:C,document_id:csv,vat_category:'16%'},storage));
  const view=await as('MANAGER',()=>tx`select invoice,supplier_pin,credit_link_role,credit_link_status,credit_invoice_net::float inv,credit_credited_net::float cred,credit_remaining_net::float rem from erp_private.purchase_ledger_items where batch_id=${done.batch_id} order by source_row`);
  const by=k=>view.find(r=>r.invoice===k&&(k!=='LNK-INV-1'||r.supplier_pin==='P000000003C'));
  // Both credits together (1,100) are more than the invoice (1,000): the invoice is over-credited and each credit is flagged.
  assert.deepEqual([by('LNK-INV-1').credit_link_role,by('LNK-INV-1').credit_link_status,by('LNK-INV-1').cred,by('LNK-INV-1').rem],['Invoice','Over-credited',1100,-100]);
  assert.equal(by('LNK-CN-1').credit_link_status,'Exceeds invoice');assert.equal(by('LNK-CN-2').credit_link_status,'Exceeds invoice');
  assert.equal(by('LNK-CN-3').credit_link_status,'No matching invoice');assert.equal(by('LNK-CN-3').inv,null);
  // The same invoice number under another supplier is a different invoice and is not credited.
  const other=view.find(r=>r.supplier_pin==='P000000004D');assert.equal(other.credit_link_status,null);
  await tx`update erp_private.workbook_batches set archived_at=now(),archived_by=${actors.MANAGER.staff_id},archive_reason='Isolate credit link fixture' where document_id=${csv}`;
  // A credit within the invoice is simply matched, and the invoice shows what remains.
  const ok=await doc('credit-links-ok.csv',[purchaseUploadHeaders.join(','),'Local,P000000005E,Fine supplier,2026-10-05,OK-INV,Purchase,,1000,160,1160,,,,','Local,P000000005E,Fine supplier,2026-10-12,OK-CN,Return,,-400,-64,-464,OK-INV,2026-10-05,,'].join('\n'));
  const okDone=await as('ASSISTANT',a=>workbookAction(tx,a,{action:'workbook_commit',period_start:'2026-10-01',period_end:'2026-10-31',confirmed_client_id:C,document_id:ok,vat_category:'16%'},storage));
  const okRows=await as('MANAGER',()=>tx`select invoice,credit_link_status,credit_remaining_net::float rem from erp_private.purchase_ledger_items where batch_id=${okDone.batch_id} order by source_row`);
  assert.deepEqual(okRows.map(r=>[r.invoice,r.credit_link_status,r.rem]),[['OK-INV','Part credited',600],['OK-CN','Matched',600]]);
  await tx`update erp_private.workbook_batches set archived_at=now(),archived_by=${actors.MANAGER.staff_id},archive_reason='Isolate credit link fixture 2' where document_id=${ok}`;
 });
 await t.test('purchase references cannot be imported twice under either client, but different suppliers can reuse a reference',async()=>{
  const hiddenClient=id(),hiddenProject=id(),hiddenDoc=id(),hiddenBatch=id(),hiddenRow=id();
  await tx`insert into erp_private.clients(client_id,company_name) values(${hiddenClient},'Unrelated client')`;
  await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${hiddenClient},${F2})`;
  await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code) values(${hiddenProject},${hiddenClient},${F2},'Unrelated client purchases','TAX-COMP')`;
  await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${hiddenDoc},${hiddenClient},${F2},${hiddenProject},'Import Sources','Hidden test source.csv',${'qa/'+hiddenDoc},100,${'e'.repeat(64)},'text/csv',${actors.MANAGER.staff_id})`;
  await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${hiddenBatch},${hiddenProject},${hiddenDoc},'Purchases',1,'Purchases','2026-10-01','2026-10-31','{}',1,1,0,0,${actors.MANAGER.staff_id})`;
  await tx`insert into erp_private.workbook_rows(row_id,batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized) values(${hiddenRow},${hiddenBatch},${hiddenProject},${hiddenClient},'Purchases',2,'HIDDEN-INV','{}',${tx.json({invoice:'|GLOBAL-0001',party_pin:'P000000001A',date:'2026-10-03',amount:100,vat:16})})`;
  assert.equal((await as('ASSISTANT',()=>tx`select row_id from erp_private.workbook_rows where row_id=${hiddenRow}`)).length,0);
  const source=await doc('global-duplicate.csv',[purchaseUploadHeaders.join(','),
   'Local,P000000001A,Supplier A,2026-10-03,GLOBAL-0001,Goods,,100,16,116,,,,',
   'Local,P000000002B,Supplier B,2026-10-03,GLOBAL-0001,Goods,,100,16,116,,,,',
   'Local,P000000002B,Supplier B renamed,2026-10-03,GLOBAL-0001,Renamed goods,,100,16,116,,,,',
   'Local,P000000002B,Supplier B,2026-10-03,GLOBAL-0001,Different goods,,200,32,232,,,,'].join('\n'));
  const result=await as('ASSISTANT',a=>workbookAction(tx,a,{action:'workbook_commit',document_id:source,period_start:'2026-10-01',period_end:'2026-10-31',vat_category:'16%',confirmed_client_id:C},storage));
  assert.deepEqual([result.new_count,result.duplicate_count,result.rejected_count],[1,1,2]);
  assert.match(result.rejections[0].reason,/elsewhere in Nexus/);
  assert.ok(result.rejections.every(x=>!x.reason.includes('Unrelated client')));
  await tx`update erp_private.workbook_batches set archived_at=now(),archived_by=${actors.MANAGER.staff_id},archive_reason='Isolate global purchase duplicate fixture' where document_id=${source}`;
 });
 await t.test('pending credits stay outside posting, block tax completion and resolve on corrected reupload',async()=>{
  const good='Local,P000000001A,Example supplier,2026-10-03,PEND-INV,Supplies,,200,32,232,,',credit='Local,P000000001A,Example supplier,2026-10-10,PEND-CN,Returned supplies,,-100,-16,-116,,',body=[purchaseUploadHeaders.join(','),good,credit].join('\n');
  const source=await doc('Purchase-pending.csv',body),input={document_id:source,project_id:P,upload_format:'PCL-PURCHASES-1',period_start:'2026-10-01',period_end:'2026-10-31',vat_category:'16%',confirmed_client_id:C};
  const run=p=>as('ASSISTANT',a=>workbookAction(tx,a,{...input,...p},storage));
  await assert.rejects(()=>run({action:'workbook_commit'}),/Confirm.*Pending information/);
  const preview=await run({action:'workbook_preview'});assert.equal(preview.standard_purchase.summary.pending_count,1);assert.equal(preview.standard_purchase.summary.source_totals.gross,116);assert.equal(preview.preview[0].display_values[3],'03/10/2026');
  const result=await run({action:'workbook_commit',allow_pending_credit_details:true});assert.equal(result.new_count,1);assert.equal(result.pending_count,1);assert.equal(result.rejected_count,0);
  const exceptions=await tx`select * from erp_private.workbook_rejections where batch_id=${result.batch_id}`;assert.equal(exceptions.length,1);assert.equal(exceptions[0].raw_values['11: Original invoice number'],'');
  assert.equal((await tx`select * from erp_private.workbook_rows where batch_id=${result.batch_id}`).length,1);
  assert.equal((await run({action:'workbook_commit',allow_pending_credit_details:true})).pending_count,1);
  let listing=await run({action:'workbook_rows'});assert.equal(listing.pending_information.total,1);assert.equal(listing.pending_information.gross,-116);assert.equal(listing.rejections.length,1);assert.match(listing.rejections[0].reason,/Column J/);
  await assert.rejects(()=>run({action:'workbook_rows',project_id:P2}),/not available|unavailable|not found|permission/i);
  const report=await ledger('ASSISTANT',{action:'ledger_read',period_id:l.period_id});assert.match(report.issues.join(' '),/Pending information/);const pl=await call('ASSISTANT',{});assert.equal(pl.pending_information.total,1);assert.match(pl.disclosure,/excluded.*-116.00/);
  const oldDeno=globalThis.Deno;globalThis.Deno={env:{get:()=>''}};
  try{const summary=await as('ASSISTANT',()=>taxSummary(tx,{case_id:id(),project_id:P,kind:'VAT',status:'Draft',starts_on:'2026-10-01',ends_on:'2026-10-31',inputs:{rejection_resolution:'A generic note cannot clear a pending credit'}}));assert.match(summary.issues.join(' '),/Pending information/);assert.equal(summary.rejected_count,1,'the unrelated malformed purchase row remains separately rejected');
   assert.equal(summary.rejected_uploads.length,0,'an upload that holds rows or pending credits is never offered for one-step removal');
   // A rejected-only upload (nothing staged) is listed so it can be removed in one step, and drops off once it is removed.
   const rejDoc=await doc('Rejected-only.csv','x'),rejBatch=id();
   await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${rejBatch},${P},${rejDoc},'Non-eTIMS',1,'Non-eTIMS','2026-10-01','2026-10-31','{}',6,0,0,6,${actors.ASSISTANT.staff_id})`;
   const withRej=await as('ASSISTANT',()=>taxSummary(tx,{case_id:id(),project_id:P,kind:'VAT',status:'Draft',starts_on:'2026-10-01',ends_on:'2026-10-31',inputs:{}}));
   assert.deepEqual(withRej.rejected_uploads.map(x=>[x.document_id,x.file_name,x.rejected_count]),[[rejDoc,'Rejected-only.csv',6]]);assert.equal(withRej.rejected_count,7);
   await tx`update erp_private.workbook_batches set archived_at=now(),archived_by=${actors.ASSISTANT.staff_id},archive_reason='Replaced by the corrected file' where batch_id=${rejBatch}`;
   const afterRem=await as('ASSISTANT',()=>taxSummary(tx,{case_id:id(),project_id:P,kind:'VAT',status:'Draft',starts_on:'2026-10-01',ends_on:'2026-10-31',inputs:{}}));assert.equal(afterRem.rejected_uploads.length,0);assert.equal(afterRem.rejected_count,1,'the removed upload no longer blocks the period');
  }finally{globalThis.Deno=oldDeno;}
  // Finding 52: a batch that crosses the case period blocks only the taxes that read that source. PAYE reads the payroll summary, so a purchases batch must not stop it.
  {const o=globalThis.Deno;globalThis.Deno={env:{get:()=>''}};try{const crossing=kind=>as('ASSISTANT',()=>taxSummary(tx,{case_id:id(),project_id:P,kind,status:'Draft',starts_on:'2026-10-10',ends_on:'2026-10-20',inputs:{}})).then(s=>s.issues.some(x=>/imported batch crosses this case period/.test(x)));assert.equal(await crossing('VAT'),true,'VAT reads purchases');assert.equal(await crossing('WHT'),true,'WHT reads purchases');assert.equal(await crossing('PAYE'),false,'PAYE does not read purchases');}finally{globalThis.Deno=o;}}
  const corrected=await doc('Purchase-completed.csv',body.replace('-116,,','-116,PEND-INV,2026-10-03'));
  const complete=await run({action:'workbook_commit',document_id:corrected});assert.equal(complete.new_count,1);assert.equal(complete.duplicate_count,1);assert.equal(complete.pending_count,0);
  listing=await run({action:'workbook_rows'});assert.equal(listing.pending_information.total,0);assert.equal(listing.rejections.length,1);assert.equal((await tx`select count(*)::int n from erp_private.workbook_rejections where batch_id=${result.batch_id}`)[0].n,1);
  const repeated=await run({action:'workbook_commit',allow_pending_credit_details:true});assert.equal(repeated.pending_count,0);assert.equal(repeated.duplicate_count,2);
  await tx`insert into erp_private.tax_cases(project_id,kind,starts_on,ends_on,prepared_by,status) values(${P},'VAT','2026-10-01','2026-10-31',${actors.ASSISTANT.staff_id},'Submitted')`;
  await assert.rejects(()=>run({action:'workbook_commit',document_id:corrected}),/submitted tax case|Locked periods/);
 });
 await t.test('standard purchases stage missing taxable VAT alongside complete rows without creating journals',async()=>{
  const body=[purchaseUploadHeaders.join(','),
   'Local,P000000001A,Example supplier,2026-09-09,PUR-VAT-OPEN,Supplies,,100,,,,,,',
   'Local,P000000001A,Example supplier,2026-09-09,PUR-VAT-SUPPLIED,Supplies,,100,16,116,,,,',
   'Local,P000000001A,Example supplier,2026-09-09,PUR-VAT-INVALID,Supplies,,100,invalid,116,,,,'].join('\n');
  const source=await doc('Purchase-with-VAT-exception.csv',body);
  const run=action=>as('ASSISTANT',a=>workbookAction(tx,a,{action,document_id:source,project_id:P,upload_format:'PCL-PURCHASES-1',period_start:'2026-09-01',period_end:'2026-09-30',vat_category:'16%',confirmed_client_id:C},storage));
  const before=(await tx`select count(*)::int n from erp_private.ledger_journals where project_id=${P}`)[0].n;
  const preview=(await run('workbook_preview')).standard_purchase.summary;
  assert.equal(preview.valid_count,2);assert.equal(preview.rejected_count,1);assert.equal(preview.missing_vat_count,1);
  const result=await run('workbook_commit');
  assert.equal(result.new_count,2);assert.equal(result.rejected_count,1);assert.equal(result.missing_vat_count,1);
  const [row]=await tx`select normalized from erp_private.workbook_rows where batch_id=${result.batch_id} and normalized->>'invoice'='PUR-VAT-OPEN'`;
  assert.equal(row.normalized.vat,null);assert.equal(row.normalized.vat_category,'Unconfirmed');
  assert.equal((await run('workbook_commit')).duplicate_upload,true);
  assert.equal((await tx`select count(*)::int n from erp_private.ledger_journals where project_id=${P}`)[0].n,before);
 });
});
