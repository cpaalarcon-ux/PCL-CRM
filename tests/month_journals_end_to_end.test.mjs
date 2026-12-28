import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {mapAllAccounts,readyForLedger,checkJournal} from './helpers/client-mappings.mjs';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {monthJournalsAction}=await import('../supabase/functions/staff-workspace-v12/month-journals-actions.ts');
const {monthPackAction}=await import('../supabase/functions/staff-workspace-v12/month-pack-actions.ts');
const {monthVatAction}=await import('../supabase/functions/staff-workspace-v12/month-vat-actions.ts');
const {ledgerAction}=await import('../supabase/functions/staff-workspace-v12/ledger-actions.ts');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),D=id(),T=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
let sp=0;tx.savepoint=async fn=>{const n='sp'+(++sp);await db.exec('savepoint '+n);try{const r=await fn(tx);await db.exec('release savepoint '+n);return r;}catch(e){await db.exec('rollback to savepoint '+n);await db.exec('release savepoint '+n);throw e;}};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const system=async fn=>{await db.exec('set session_replication_role=replica');try{return await fn();}finally{await db.exec('set session_replication_role=origin');}};
test('one press drafts the month’s journals, the bank included; nothing posts, nothing is entered twice',async t=>{
 t.after(()=>db.close());
 const month=(role,action,x={})=>as(role,a=>monthJournalsAction(tx,a,{action:'month_journals_'+action,project_id:P,month:'2026-11',...x},{})),ledger=(role,p)=>as(role,a=>ledgerAction(tx,a,p,{}));
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await db.exec('update erp_private.services set needs_opening_tb=false');
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'V3QA','Fictional V3 firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional journals client',${actors.ASSISTANT.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional journals project','TAX-COMP',${actors.MANAGER.staff_id})`;
 for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;
 await mapAllAccounts(tx,as,C);
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P},${actors.ASSISTANT.staff_id},'Fictional document task')`;
 await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D},${C},${F},${P},${T},'Working Papers','Fictional.xlsx',${'qa/'+D},100,${'a'.repeat(64)},'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',${actors.ASSISTANT.staff_id})`;
 await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional verified incorporation',year_end_month=12,year_end_day=31 where client_id=${C}`;
 await readyForLedger(tx,C);
 assert.match((await month('ASSISTANT','read')).why,/no financial year/);
 const L=(await ledger('MANAGER',{action:'ledger_period_create',project_id:P,starts_on:'2026-01-01',ends_on:'2026-12-31'})).period_id,base={project_id:P,period_id:L};
 const chart=await tx`select code,route,category_code from erp_private.account_catalog where status='Active' and not is_legacy order by code`,cost=chart.find(x=>x.route===2&&x.code>='61000'&&x.code<'66000'),fee=chart.find(x=>x.route===2&&x.code>='61000'&&x.code<'66000'&&x.code!==cost.code);
 const EQ=id(),MP=id();
 await system(async()=>{await tx`insert into erp_private.client_bank_accounts(bank_account_id,client_id,bank_name,kind,gl_code,created_by) values(${EQ},${C},'Fictional Equity','Bank current','10020',${actors.MANAGER.staff_id}),(${MP},${C},'Fictional M-Pesa','Mobile money','10040',${actors.MANAGER.staff_id})`;});
 const batch=async(dataset,start,end,bank=null)=>{const b=id();await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by,bank_account_id) values(${b},${P},${D},${dataset},1,${dataset},${start},${end},'{}',1,1,0,0,${actors.ASSISTANT.staff_id},${bank})`;return b;};
 let n=0;const line=async(b,dataset,normalized,code)=>{const r=id(),a=chart.find(x=>x.code===code);await tx`insert into erp_private.workbook_rows(row_id,batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized,route,category_code,account_code) values(${r},${b},${P},${C},${dataset},${++n},${'k'+n},'{}',${tx.json(normalized)},${a?.route??null},${a?.category_code??null},${code??null})`;return r;};
 const review=(r,x={})=>system(()=>tx`insert into erp_private.tax_row_reviews(row_id,project_id,source_revision,decision,deductible_percentage,reason,reviewed_by,vat_rate_key,income_treatment) select row_id,project_id,revision,${x.decision||'Eligible'},100,'Fictional independent review',${actors.MANAGER.staff_id},'KE_VAT_STANDARD',${x.income||null} from erp_private.workbook_rows where row_id=${r}`);
 const treatment=(await tx`select pg_get_constraintdef(oid) d from pg_constraint where conrelid='erp_private.tax_row_reviews'::regclass and pg_get_constraintdef(oid) like '%income_treatment%'`)[0].d.match(/'((?!Review)[^']+)'/)[1];
 const buy=(date,amount,vat,x={})=>({date,invoice:'INV-'+(n+1),party:'Fictional supplier',party_pin:'P051234567A',amount,vat,...x});
 const PB=await batch('Purchases','2026-11-01','2026-11-30'),p1=await line(PB,'Purchases',buy('2026-11-04',1000,160),cost.code),p2=await line(PB,'Purchases',buy('2026-10-28',500,80),cost.code),p3=await line(PB,'Purchases',buy('2026-11-20',300,48),null);
 await review(p1,{income:treatment});await review(p2,{income:treatment});
 const EB=await batch('Bank','2026-11-01','2026-11-30',EQ),MB=await batch('Bank','2026-11-01','2026-11-30',MP),bank=(date,amount,x)=>({date,reference:x,description:x,debit:amount<0?-amount:0,credit:amount>0?amount:0});
 await line(EB,'Bank',bank('2026-11-05',2320,'Customer receipt'),'10060');await line(EB,'Bank',bank('2026-11-10',-1000,'To till'),'10040');const loose=await line(EB,'Bank',bank('2026-11-12',-45,'Ledger fee'),null);
 const till=await line(MB,'Bank',bank('2026-11-11',1000,'From bank'),'10020');await line(MB,'Bank',bank('2026-11-15',-1160,'Paid supplier'),'20000');
 await assert.rejects(()=>month('INTERN','read'),/Accounting staff/);await assert.rejects(()=>month('ASSISTANT','read',{month:'2026-13'}),/Choose the month/);
 const g=(v,k)=>v.groups.find(x=>x.key===k),eq='bank:'+EQ,mp='bank:'+MP;
 // What is ready and what is missing.
 const r1=await month('ASSISTANT','read');assert.equal(g(r1,'purchases').n,2,'a late invoice is entered in the month it was recorded');assert.equal(g(r1,'purchases').waiting,1);assert.match(g(r1,'purchases').left[0].reason,/Map every/);
 assert.equal(g(r1,eq).state,'Blocked');assert.match(g(r1,eq).problems[0],/1 line not mapped/);assert.equal(g(r1,mp).state,'Ready');assert.equal(r1.journals.length,0);
 const d1=await month('ASSISTANT','draft');assert.deepEqual(d1.skipped,[]);assert.equal(d1.made,2);assert.deepEqual(d1.journals.map(j=>[j.kind,j.reference,j.status]).sort(),[['Bank','BANK-2026-11-10040','Draft'],['Purchases','PUR-2026-11','Draft']]);
 assert.equal(d1.journals.find(j=>j.kind==='Purchases').total,1740);
 const again=await month('ASSISTANT','draft');assert.equal(again.made,0,'a second press makes nothing twice');assert.equal(again.journals.length,2);
 // The missing lines are finished: only what is new is drafted, and the transfer is entered once.
 await tx`update erp_private.workbook_rows set route=${fee.route},category_code=${fee.category_code},account_code=${fee.code} where row_id=${loose}`;await tx`update erp_private.workbook_rows set route=${cost.route},category_code=${cost.category_code},account_code=${cost.code} where row_id=${p3}`;await review(p3,{income:treatment});
 const d2=await month('ASSISTANT','draft');assert.deepEqual(d2.skipped,[]);assert.equal(d2.made,2);assert.ok(d2.journals.some(j=>j.reference==='PUR-2026-11-2'));
 const read=j=>ledger('ASSISTANT',{...base,action:'ledger_journal_read',journal_id:j.journal_id}),ej=d2.journals.find(j=>j.reference==='BANK-2026-11-10020'),e=await read(ej);
 assert.deepEqual(e.lines.map(l=>[l.account_code,Number(l.debit),Number(l.credit)]),[['10020',2320,0],['10020',0,1045],['10060',0,2320],['10040',1000,0],[fee.code,45,0]]);
 assert.equal((await tx`select count(*)::int n from erp_private.ledger_sources where source_key=${till} and journal_id=${ej.journal_id}`)[0].n,1,'both lines of the transfer belong to one journal');
 // A mapping corrected after drafting: the draft cannot go for review until it is refreshed, and one press refreshes it.
 await tx`update erp_private.workbook_rows set account_code=${cost.code},category_code=${cost.category_code} where row_id=${loose}`;
 const stale=await month('ASSISTANT','read'),sj=stale.journals.find(j=>j.journal_id===ej.journal_id);assert.equal(sj.stale,true);
 const blocked=await month('ASSISTANT','submit',{journals:[{journal_id:sj.journal_id,revision:sj.revision}]});assert.equal(blocked.sent,0);assert.match(blocked.skipped[0].reason,/Refresh/);
 const d3=await month('ASSISTANT','draft');assert.equal(d3.refreshed,1);assert.equal(d3.made,0);assert.equal((await read(ej)).lines.find(l=>Number(l.debit)===45).account_code,cost.code);
 assert.ok(d3.journals.every(j=>j.tie?.ok),'every draft agrees with its records');assert.equal(d3.journals.find(j=>j.journal_id===ej.journal_id).tie.source,1275);
 // Submit all, then the ordinary check and approval post them, and both banks agree with their statements.
 const drafts=d3.journals.map(j=>({journal_id:j.journal_id,revision:j.revision})),sent=await month('ASSISTANT','submit',{journals:drafts});assert.deepEqual(sent.skipped,[]);assert.equal(sent.sent,4);assert.ok(sent.journals.every(j=>j.status==='Submitted'&&!j.can.length),'the preparer decides none of them');
 assert.ok((await month('SUPERVISOR','read')).journals.every(j=>j.can.includes('check')));
 for(const j of sent.journals){
  await assert.rejects(()=>ledger('ASSISTANT',{...base,action:'ledger_journal_review',journal_id:j.journal_id,revision:j.revision,status:'Posted',review_note:'Attempt to approve my own journal'}),/Manager or Partner/);
  await checkJournal(tx,j.journal_id);const now=(await read(j)).journal;await ledger('MANAGER',{...base,action:'ledger_journal_review',journal_id:j.journal_id,revision:now.revision,status:'Posted',review_note:'Compared with the statement and the invoices.'});
 }
 const book=await ledger('MANAGER',{...base,action:'ledger_read',as_of:'2026-11-30'}),checks=Object.fromEntries(book.close_checks.map(c=>[c.code,c.status]));
 for(const k of ['LINES_EXPLAINED','TRANSFERS_PAIRED','STATEMENT_TO_LEDGER','BANK_EACH_AGREES'])assert.equal(checks[k],'Pass',k);
 // The pack of the same month: 14 sections, and the purchases agree with the posted ledger to the cent.
 const pack=await as('MANAGER',x=>monthPackAction(tx,x,{action:'month_pack_read',project_id:P,month:'2026-11'},{})),sec=k=>pack.sections.find(z=>z.key===k);
 assert.equal(pack.sections.length,14);assert.equal(pack.opened,false);assert.equal(sec('purchases').state,'Ready');const fig=Object.fromEntries(sec('purchases').figures);assert.deepEqual([fig['Records before VAT'],fig.Posted,fig.Difference],[1300,1300,0]);
 const [tb]=await tx`select sum(x.debit)::float8 d,sum(x.credit)::float8 c from erp_private.ledger_lines x join erp_private.ledger_journals j using(journal_id) where j.period_id=${L} and j.status='Posted'`;assert.deepEqual(sec('tb').figures,[['Total debits',tb.d],['Total credits',tb.c]]);
 assert.equal(sec('journals').state,'Ready');assert.equal(sec('bank').state,'Not ready');assert.match(sec('tax_report').reason,/not generated/);assert.match(sec('parties').reason,/debtors list and the ledger differ/);
 await assert.rejects(()=>as('INTERN',x=>monthPackAction(tx,x,{action:'month_pack_read',project_id:P,month:'2026-11'},{})),/Accounting staff/);
 // Another entry on the bank, then a late line: Nexus asks before it could count a payment twice.
 await ledger('MANAGER',{...base,action:'ledger_journal_save',kind:'Adjustment',reference:'ADJ-BANK',journal_date:'2026-11-29',description:'Fictional cash banked',evidence:'Fictional deposit slip 11',lines:[{account_code:'10020',debit:10,credit:0},{account_code:'10060',debit:0,credit:10}]});
 const LB=await batch('Bank','2026-11-01','2026-11-30',EQ);await line(LB,'Bank',bank('2026-11-29',10,'Late line'),'10060');
 const ask=g(await month('ASSISTANT','read'),eq);assert.equal(ask.state,'Blocked');assert.equal(ask.needs_confirm,true);assert.match(ask.problems[0],/ADJ-BANK/);
 await assert.rejects(()=>month('ASSISTANT','draft',{confirm_banks:[{bank_account_id:EQ,reason:'ok'}]}),/at least 10/);
 const d4=await month('ASSISTANT','draft',{confirm_banks:[{bank_account_id:EQ,reason:'ADJ-BANK is a separate cash deposit'}]});assert.equal(d4.made,1);assert.ok(d4.journals.some(j=>j.reference==='BANK-2026-11-10020-2'));
 // Sales: a submitted monthly summary is used even when invoice lines exist.
 const S=id();await system(()=>tx`insert into erp_private.period_imports(import_id,project_id,client_id,document_id,kind,source_type,coverage_mode,starts_on,ends_on,payload,source_hash,status,prepared_by) values(${S},${P},${C},${D},'Sales','ETIMS','MONTH_FINAL','2026-11-01','2026-11-30',${tx.json({groups:[{month:'2026-11',vat_category:'16%',net:2000,vat:320}]})},'h1','Submitted',${actors.ASSISTANT.staff_id})`);
 const SB=await batch('Sales','2026-11-01','2026-11-30');await line(SB,'Sales',{date:'2026-11-05',invoice:'S1',amount:2000,vat:320},null);
 const s1=g(await month('ASSISTANT','read'),'sales');assert.equal(s1.n,1);assert.match(s1.notes.join(' '),/not entered again/);
 const d5=await month('ASSISTANT','draft',{keys:['sales']});assert.equal(d5.made,1);const sale=d5.journals.find(j=>j.kind==='Sales');assert.equal(sale.total,2320);assert.deepEqual([sale.tie.ok,sale.tie.source],[true,2320]);assert.equal(g(d5,'sales').state,'Drafted');
 // Depreciation from the asset register, and a payroll summary whose codes are not mapped: one is drafted, the other is named, and neither stops the other.
 const rate=(await tx`select rate_id from erp_private.asset_class_rates where class_code='COMPUTER' and effective_from<='2026-01-01' order by effective_from desc limit 1`)[0],asset=await ledger('ASSISTANT',{...base,action:'ledger_asset_save',asset_name:'Fictional computer',asset_account:'15006',rate_id:rate.rate_id,first_use_date:'2026-01-01',cost:120000,business_percentage:100,noncommercial_vehicle:false,evidence:'Fictional invoice and first-use evidence'});
 assert.match(g(await month('ASSISTANT','read'),'depreciation').left[0].reason,/not submitted/);
 await ledger('ASSISTANT',{...base,action:'ledger_asset_submit',asset_id:asset.asset_id,revision:(await ledger('ASSISTANT',{...base,action:'ledger_asset_read',asset_id:asset.asset_id})).asset.revision});
 await system(()=>tx`insert into erp_private.period_imports(import_id,project_id,client_id,document_id,kind,source_type,coverage_mode,starts_on,ends_on,payload,source_hash,status,prepared_by) values(${id()},${P},${C},${D},'Payroll','PAYROLL','PAYROLL_MONTHLY','2026-11-01','2026-11-30',${tx.json({employees:[{name:'Wanjiru',employee_id:'1',gross:50000}],calculated:[{gross:50000,paye:5000,employee_nssf:2160,shif:1375,employee_ahl:750,other_deductions:0,employer_nssf:2160,employer_ahl:750,nita:50,net_pay:40715}],issues:[],differences:[]})},'h2','Submitted',${actors.ASSISTANT.staff_id})`);
 const d6=await month('ASSISTANT','draft');assert.equal(d6.made,1);const dep=d6.journals.find(j=>j.kind==='Depreciation');assert.equal(dep.tie.ok,true);assert.ok(dep.total>0);assert.equal(d6.skipped.length,1);assert.match(d6.skipped[0].reason,/no approved mapping/);
 // VAT in batches: three new lines, two of them in the client's eTIMS export. The Assistant who uploaded them cannot confirm them; a Supervisor confirms the matched two in one step.
 const vat=(role,action,x={},off=[])=>as(role,a=>monthVatAction(tx,a,{action:'month_vat_'+action,project_id:P,month:'2026-11',...x},{download:async()=>({data:new Blob([csv])})},off));
 const VB=await batch('Purchases','2026-11-01','2026-11-30'),v16=x=>({...x,vat_category:'16%'});await line(VB,'Purchases',v16(buy('2026-11-21',700,112,{invoice:'E1'})),cost.code);await line(VB,'Purchases',v16(buy('2026-11-22',900,144,{invoice:'E2'})),cost.code);await line(VB,'Purchases',v16(buy('2026-11-23',100,16,{invoice:'E3'})),cost.code);
 const csv=['seller_pin,seller_name,cu_serial_no,invoice_date,invoice_no,taxable_amt,vat_amt,rel_invoice_no,rel_invoice_dt','P051234567A,Fictional supplier,KRAMW1,2026-11-21,|E1,700,112,,','P051234567A,Fictional supplier,KRAMW1,2026-11-22,|E2,900,144,,'].join('\n');
 const v0=await vat('SUPERVISOR','read');assert.equal(v0.matched,0);assert.match(v0.warning,/Upload the eTIMS export/);
 await system(()=>tx`insert into erp_private.etims_week_runs(project_id,task_id,document_id,source_hash,window_start,window_end,file_from,file_to,counts,uploaded_by) values(${P},${T},${D},'h','2026-11-01','2026-11-30','2026-11-01','2026-11-30','{}',${actors.ASSISTANT.staff_id})`);await system(()=>tx`update erp_private.documents set file_name='export.csv' where document_id=${D}`);
 const v1=await vat('SUPERVISOR','read');assert.equal(v1.matched,2);assert.equal(v1.batches.length,1);assert.equal(v1.batches[0].vat,256);assert.equal(v1.held.reduce((k,h)=>k+h.n,0),1);
 const b=v1.batches[0],ok={batches:[b.key],seen:{[b.key]:{n:b.n,vat:b.vat}},note:'Compared the suppliers and the totals',confirm_reviewed:true};
 await assert.rejects(()=>vat('ASSISTANT','confirm',ok),/Supervisor, Manager or Partner/);await assert.rejects(()=>vat('SUPERVISOR','confirm',{...ok,confirm_reviewed:false}),/Tick the box/);await assert.rejects(()=>vat('SUPERVISOR','confirm',{...ok,seen:{[b.key]:{n:1,vat:112}}}),/changed since/);
 assert.deepEqual(await vat('SUPERVISOR','confirm',ok),{ok:true,confirmed:2,left:0});
 const v2=await vat('SUPERVISOR','read');assert.equal(v2.lines,1);assert.equal(v2.matched,0);
 const ready=g(await month('ASSISTANT','read'),'purchases');assert.equal(ready.n,2,'the confirmed lines can be drafted');assert.equal(ready.waiting,1);
});
