// Fictional mixed-supply client, end to end: VAT case result (the same pure functions the tax case uses), VAT3 schedules, purchase
// journals generated and posted from the reviewed rows, the trial balance and the purchase ledger all agree on the apportioned claim.
// Also checks the retired firm de minimis switch cannot be turned on. All names and figures are fictional.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {mapAllAccounts,readyForLedger,checkJournal} from './helpers/client-mappings.mjs';
import {supplyRatio,appliedRatio,apportionClaims,apportionmentSummary,apportionmentIssues,vatStatutoryReviewIssues,vat3Reconciliation} from '../supabase/functions/staff-workspace-v12/vat-apportionment-rules.mjs';
import {vat3Schedules,vatAccountingReconciliationIssues} from '../supabase/functions/staff-workspace-v12/vat3-rules.mjs';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {ledgerAction}=await import('../supabase/functions/staff-workspace-v12/ledger-actions.ts');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),D=id(),B=id(),BS=id(),T=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}

test('mixed-supply client: VAT3, purchase journals, TB and purchase ledger agree on the apportioned claim',async t=>{
 t.after(()=>db.close());
 const ledger=(role,p)=>as(role,a=>ledgerAction(tx,a,p,{download:async()=>({data:new Blob([''])})}));
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 // The firm-wide switch is retired: it cannot be turned on, and the Partner save function is gone.
 await assert.rejects(()=>tx`update erp_private.system_settings set value='true' where key='VAT_APPORTIONMENT_DE_MINIMIS'`,/system_settings_vat_de_minimis_retired/);
 assert.equal((await tx`select to_regprocedure('erp_private.vat_apportionment_policy_save(text,text)') f`)[0].f,null);
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'VAQA','Fictional apportionment firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional Mixed Supplies Ltd',${actors.ASSISTANT.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional mixed supply project','TAX-COMP',${actors.MANAGER.staff_id})`;
 for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;
 await mapAllAccounts(tx,as,C);
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P},${actors.ASSISTANT.staff_id},'Fictional VAT task')`;
 await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D},${C},${F},${P},${T},'Working Papers','Fictional.xlsx',${'qa/'+D},100,${'c'.repeat(64)},'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',${actors.ASSISTANT.staff_id})`;
 await tx`insert into erp_private.accounting_policies(client_id,inventory_method,notes,configured_by) values(${C},'Periodic','Fictional periodic policy',${actors.MANAGER.staff_id})`;
 await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional verified incorporation',year_end_month=12,year_end_day=31 where client_id=${C}`;
 await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${B},${P},${D},'Purchases',1,'Purchases','2026-09-01','2026-09-30','{}',3,3,0,0,${actors.ASSISTANT.staff_id}),(${BS},${P},${D},'Sales',1,'Sales','2026-09-01','2026-09-30','{}',2,2,0,0,${actors.ASSISTANT.staff_id})`;
 // Sales: 80,000 standard-rated and 20,000 exempt, so B / C = 80%.
 const sales=[];for(const [k,inv,amt,vat,key] of [[2,'FS-1',80000,12800,'KE_VAT_STANDARD'],[3,'FS-2',20000,0,'KE_VAT_EXEMPT']]){
  const r=(await tx`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized) values(${BS},${P},${C},'Sales',${k},${inv},'{}',${tx.json({date:'2026-09-10',invoice:inv,party:'Fictional customer',amount:amt,vat})}) returning *`)[0];
  sales.push({...r,decision:'Confirmed',vat_rate_key:key,approved_for_return:true});
 }
 // Purchases: one for taxable use only, one for exempt use only, one used for both (apportioned at 80%).
 // Use a cent-rounded standard-rated source fixture: 20,000.19 × 16% = 3,200.0304, or 3,200.03 VAT.
 const cat=(await tx`select category_code from erp_private.account_catalog where code='61010'`)[0].category_code;
 const buys=[];for(const [k,inv,amt,vat,attr] of [[2,'FP-T',10000,1600,'Taxable'],[3,'FP-E',5000,800,'Exempt'],[4,'FP-M',20000.19,3200.03,'Mixed']]){
  assert.equal(Math.round(amt*16)/100,vat,'fixture VAT agrees to the standard rate on '+inv);
  const r=(await tx`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized,route,account_code,category_code,narration) values(${B},${P},${C},'Purchases',${k},${inv},'{}',${tx.json({date:'2026-09-15',invoice:inv,party:'Fictional supplier',amount:amt,vat,description:'Fictional '+inv})},2,'61010',${cat},${'Fictional '+inv}) returning *`)[0];
  await tx`insert into erp_private.tax_row_reviews(row_id,project_id,source_revision,decision,deductible_percentage,income_treatment,reason,reviewed_by,vat_rate_key,input_attribution) values(${r.row_id},${P},${r.revision},'Eligible',100,'Allowable','Fictional independent VAT use review',${actors.SUPERVISOR.staff_id},'KE_VAT_STANDARD',${attr})`;
  buys.push({...r,decision:'Eligible',deductible_percentage:100,input_attribution:attr,vat_rate_key:'KE_VAT_STANDARD',approved_for_return:true});
 }
 // The VAT case result, worked out exactly as the tax case does it.
 const ratioInfo=supplyRatio(sales,r=>r.approved_for_return&&r.decision==='Confirmed'),applied=appliedRatio(ratioInfo.ratio,{startsOn:'2026-09-01',endsOn:'2026-09-30',supplyAmounts:ratioInfo});
 const claimInfo=apportionClaims(buys.map(r=>({key:r.row_id,vat:r.normalized.vat,deductible_percentage:100,input_attribution:r.input_attribution})),applied.ratio_fraction??applied.ratio_applied);
 assert.equal(applied.ratio_applied,0.8);assert.equal(claimInfo.claimed,4160.02,'1,600 + 0 + 3,200.03 x 80% (2,560.02)');
 assert.deepEqual([claimInfo.input_vat_in_source,claimInfo.not_claimed,claimInfo.mixed_claimed],[5600.03,1440.01,2560.02]);
 assert.deepEqual(apportionmentIssues({ratioInfo,applied,claimInfo,purchaseRows:buys}),[]);
 assert.deepEqual(vatStatutoryReviewIssues({endsOn:'2026-09-30',inputs:{adjustment_basis:'VAT statutory review: NONE'}}),[],'Finance Act 2026 review recorded');
 const result={output:12800,eligible_input:claimInfo.claimed,net:12800-claimInfo.claimed,payable:Math.round((12800-claimInfo.claimed)*100)/100,carry_forward:0,apportionment:apportionmentSummary(ratioInfo,applied,claimInfo)};
 assert.equal(result.payable,8639.98,'payable agrees to the fictional VAT3 control');
 await tx`insert into erp_private.tax_cases(project_id,kind,starts_on,ends_on,status,prepared_by,result) values(${P},'VAT','2026-09-01','2026-09-30','Submitted',${actors.ASSISTANT.staff_id},${tx.json(result)})`;
 assert.equal(Number((await tx`select erp_private.vat_apportionment_ratio(${P},'2026-09-15') r`)[0].r),0.8);
 for(const r of buys)r.claimed_vat=claimInfo.claims.get(r.row_id);
 const v3=vat3Schedules({rows:[...sales,...buys],result,inputs:{}});assert.deepEqual(v3.issues,[]);assert.equal(v3.tie_out.input_difference,0);assert.equal(v3.tie_out.section_difference,0);
 // The KRA workbook figures: full input in section F, exempt-only on O line 16, common on O line 17. Its arithmetic gives the claim.
 const S=v3.sheets.find(s=>s[0]==='M-O Summary')[2],line=l=>S.find(x=>x[0].startsWith(l))[1];
 assert.equal(line('Input VAT entered in sections F to I'),5600.03);assert.equal(line('O line 16'),800);assert.equal(line('O line 17'),3200.03);
 assert.equal(Math.round((5600.03-800-(3200.03-Math.round(3200.03*0.8*100)/100))*100)/100,claimInfo.claimed,'VAT3 deductible input 4,160.02');
 assert.deepEqual(vat3Reconciliation(result,{adjustment_basis:'VAT statutory review: NONE'}),{record:null,issues:[]});
 assert.deepEqual(vatAccountingReconciliationIssues({rows:[...sales,...buys],result,inputs:{}}),[]);
 // Purchase journals from the reviewed rows, posted, then the TB.
 await readyForLedger(tx,C);
 const period=await ledger('MANAGER',{action:'ledger_period_create',project_id:P,starts_on:'2026-01-01',ends_on:'2026-12-31'}),base={project_id:P,period_id:period.period_id};
 const postJ=async jid=>{const x=await ledger('ASSISTANT',{...base,action:'ledger_journal_read',journal_id:jid});await ledger('ASSISTANT',{...base,action:'ledger_journal_submit',journal_id:jid,revision:x.journal.revision});await checkJournal(tx,jid);
  const y=await ledger('ASSISTANT',{...base,action:'ledger_journal_read',journal_id:jid});await ledger('MANAGER',{...base,action:'ledger_journal_review',journal_id:jid,revision:y.journal.revision,status:'Posted',review_note:'Fictional independent review of VAT use and claim.'});};
 const entry=(code,debit,credit)=>({account_code:code,debit,credit,source_status:'Confirmed',source_reference:'Fictional source statement'});
 await postJ((await ledger('ASSISTANT',{...base,action:'ledger_journal_save',kind:'Opening',reference:'OPEN-2026',journal_date:'2026-01-01',evidence:'Fictional approved opening schedules',lines:[entry('10000',100000,0),entry('30000',0,100000)]})).journal_id);
 const j=await ledger('ASSISTANT',{...base,action:'ledger_generate_sources',kind:'Purchases',row_ids:buys.map(r=>r.row_id),reference:'MIXED-SEP',journal_date:'2026-09-30',evidence:'Fictional invoices and VAT use review'});
 for(const jid of [j.journal_id,...(j.journal_ids||[])].filter((x,i,a)=>x&&a.indexOf(x)===i))await postJ(jid);
 const tb=(await ledger('ASSISTANT',{...base,action:'ledger_read'})).tb,net=code=>Math.round(tb.filter(x=>x.code===code).reduce((n,x)=>n+Number(x.net),0)*100)/100;
 assert.equal(net('10160'),4160.02,'input VAT in the TB equals the claim on the return');
 assert.equal(net('61010'),36440.20,'net 35,000.19 plus exempt VAT and the unclaimed 20% of mixed VAT');
 assert.equal(net('20000'),-40600.22,'trade creditors reconcile to the rounded source invoices');
 assert.equal(Math.round(tb.reduce((n,x)=>n+Number(x.net),0)*100),0,'TB balances');
 // Purchase ledger: recoverable VAT per row equals the claim per row.
 const pl=await tx`select row_id,recoverable_vat,input_attribution,apportionment_ratio from erp_private.purchase_ledger_items where project_id=${P}`;
 for(const r of buys)assert.equal(Number(pl.find(x=>x.row_id===r.row_id).recoverable_vat),r.claimed_vat,r.row_key);
 // A genuine no-sales manual ratio is not released to journals, accounting previews or the ledger before independent lock.
 const manual={apportionment:{ratio_applied:0.5,method:'Recorded on the return (no sales in the period)'}};
 await tx`insert into erp_private.tax_cases(project_id,kind,starts_on,ends_on,status,prepared_by,result) values(${P},'VAT','2026-10-01','2026-10-31','Submitted',${actors.ASSISTANT.staff_id},${tx.json(manual)})`;
 assert.equal((await tx`select erp_private.vat_apportionment_ratio(${P},'2026-10-15') r`)[0].r,null,'manual ratio awaiting approval is unavailable for postings');
 assert.equal((await tx`select erp_private.vat_apportionment_claim(${P},'2026-10-15',160,100) r`)[0].r,null,'manual ratio awaiting approval is unavailable from the SQL claim path');
 await tx`insert into erp_private.tax_cases(project_id,kind,starts_on,ends_on,status,prepared_by,reviewed_by,review_snapshot,result) values(${P},'VAT','2026-11-01','2026-11-30','Locked',${actors.ASSISTANT.staff_id},${actors.MANAGER.staff_id},${tx.json({result:manual})},${tx.json(manual)})`;
 assert.equal(Number((await tx`select erp_private.vat_apportionment_ratio(${P},'2026-11-15') r`)[0].r),0.5,'independently locked manual ratio is available');
 // A non-terminating ratio must produce exactly the same cent claim in SQL as in the JS case.
 const exact={apportionment:{ratio_applied:0.6667,ratio_fraction:{numerator:'200',denominator:'300'},method:'Actual ratio for the period'}};
 await tx`insert into erp_private.tax_cases(project_id,kind,starts_on,ends_on,status,prepared_by,result) values(${P},'VAT','2026-12-01','2026-12-31','Draft',${actors.ASSISTANT.staff_id},${tx.json(exact)})`;
 assert.deepEqual((await tx`select erp_private.vat_apportionment_fraction(${P},'2026-12-15') f`)[0].f,exact.apportionment.ratio_fraction);
 assert.equal(Number((await tx`select erp_private.vat_apportionment_claim(${P},'2026-12-15',1000000,100) r`)[0].r),666666.67);
 assert.equal(Number((await tx`select erp_private.vat_apportionment_claim(${P},'2026-12-15',-1000000,100) r`)[0].r),-666666.67);
});
