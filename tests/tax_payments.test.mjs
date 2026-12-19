// Tax & Returns working area, step 3 (17 Dec 2026): tax payments (bank lines mapped to tax accounts) linked to the returns they pay.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {amountDue,paymentState,paymentRegister,linkProblem,isTaxAccount,PAYMENT_ACCOUNTS} from '../supabase/functions/staff-workspace-v12/tax-payment-rules.mjs';
import {paymentsTabHtml} from '../staff-tax-area.mjs';
import {ACTION_RIGHTS} from '../staff-action-rights.mjs';
import {areaForStaffAction} from '../supabase/functions/staff-workspace-v12/staff-access-control.mjs';
const require=createRequire(import.meta.url),root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8');

test('amount due, payment states and the account a payment must be mapped to',()=>{
 assert.equal(amountDue('VAT',{payable:1234.5,carry_forward:0}),1234.5);assert.equal(amountDue('PAYE',{paye:900}),900);assert.equal(amountDue('VAT',{}),null);
 assert.deepEqual([[null,0],[0,0],[0,5],[100,0],[100,40],[100,100],[100,120],[null,10]].map(([d,p])=>paymentState(d,p)),['no_figure','nothing_due','overpaid','unpaid','part_paid','paid','overpaid','paid']);
 assert.ok(isTaxAccount('21020'));assert.ok(!isTaxAccount('61000'));assert.ok(PAYMENT_ACCOUNTS.VAT.includes('21020'));
 assert.equal(linkProblem({kind:'VAT',accountCode:'21020',amount:100,unlinked:100,prn:'2020260955512'}),'');
 assert.match(linkProblem({kind:'VAT',accountCode:'21600',amount:100,unlinked:100}),/PAYE, which does not pay a VAT return/);
 assert.match(linkProblem({kind:'VAT',accountCode:'21020',amount:150,unlinked:100}),/Only KES 100/);
 assert.match(linkProblem({kind:'VAT',accountCode:'21020',amount:0,unlinked:100}),/Enter the amount/);
 assert.match(linkProblem({kind:'VAT',accountCode:'21020',amount:10,unlinked:100,prn:'bad prn!'}),/PRN/);
});

test('the register: payments, what each return owes and has been paid, amendments counted once',()=>{
 const cases=[{case_id:'v1',kind:'VAT',starts_on:'2026-10-01',ends_on:'2026-10-31',status:'Filed',amendment_no:0,result:{payable:1000}},
  {case_id:'v2',kind:'VAT',starts_on:'2026-10-01',ends_on:'2026-10-31',status:'Locked',amendment_no:1,result:{payable:1200}},
  {case_id:'p1',kind:'PAYE',starts_on:'2026-10-01',ends_on:'2026-10-31',status:'Filed',amendment_no:0,result:{paye:500}},
  {case_id:'n1',kind:'VAT',starts_on:'2026-09-01',ends_on:'2026-09-30',status:'Filed',amendment_no:0,result:{payable:0,carry_forward:30}}];
 const bankRows=[{row_id:'b1',date:'2026-11-19',description:'KRA VAT',account_code:'21020',debit:1000},{row_id:'b2',date:'2026-11-08',description:'KRA PAYE',account_code:'21600',debit:500},{row_id:'b3',date:'2026-12-02',description:'KRA VAT top up',account_code:'21020',debit:300}];
 const links=[{link_id:'l1',case_id:'v1',bank_row_id:'b1',amount:1000,prn:'PRN1'},{link_id:'l2',case_id:'p1',bank_row_id:'b2',amount:500}];
 const r=paymentRegister({bankRows,links,cases});
 const vat=r.returns.find(x=>x.kind==='VAT'&&x.starts_on==='2026-10-01');
 assert.equal(vat.due,1200,'the locked amendment says what is due');assert.equal(vat.paid,1000);assert.equal(vat.balance,200);assert.equal(vat.state,'part_paid');assert.equal(vat.amended,true);assert.deepEqual(vat.prns,['PRN1']);
 assert.equal(r.returns.find(x=>x.kind==='PAYE').state,'paid');assert.equal(r.returns.find(x=>x.starts_on==='2026-09-01').state,'nothing_due');
 assert.equal(r.payments[0].row_id,'b3','newest first');assert.equal(r.payments[0].unlinked,300);assert.equal(r.payments.find(p=>p.row_id==='b1').links[0].label,'VAT 2026-10-01 to 2026-10-31');
 assert.deepEqual(r.totals,{paid:1800,unlinked:300,unpaid_returns:1,balance_due:200});
 const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const h=paymentsTabHtml({...r,window:{from:'2026-01-01',to:'2027-07-31'},cases},{esc,canLink:true,linkRow:'b3'});
 assert.match(h,/data-taxarea-linkform data-row="b3"/);assert.match(h,/Part paid/);assert.match(h,/never posts anything/);
 assert.doesNotMatch(paymentsTabHtml({...r,window:{from:'a',to:'b'},cases},{esc,canLink:false}),/Link to a return|data-taxarea="pay-unlink"/,'without the right there is no link button');
});

test('rights and wiring',()=>{
 const view=ACTION_RIGHTS.find(r=>r.code==='taxpay.view'),create=ACTION_RIGHTS.find(r=>r.code==='taxpay.create'),edit=ACTION_RIGHTS.find(r=>r.code==='taxpay.edit');
 assert.deepEqual([view.routes,create.routes,edit.routes],[['tax_payments_read'],['tax_payment_link'],['tax_payment_unlink']]);
 for(const a of ['tax_payments_read','tax_payment_link','tax_payment_unlink'])assert.equal(areaForStaffAction(a),'projects');
 assert.match(rd('supabase/functions/staff-workspace-v12/index.ts'),/const taxPayment=await taxPaymentAction\(tx,a,p\)/);
 const act=rd('supabase/functions/staff-workspace-v12/tax-payment-actions.ts');
 assert.doesNotMatch(act,/journal_entries|ledger_lines|insert into erp_private\.(?!tax_payment_links)|update erp_private\.(?!tax_payment_links)/i,'linking never posts or writes anything else');
 assert.match(rd('staff-suite.mjs'),/'tax-payment-link':'tax_payment_link'/);
});

test('database: links only money paid out of this client\'s bank, never more than the line, never edited or deleted',async t=>{
 const {PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
 globalThis.Deno=globalThis.Deno||{env:{get:k=>k==='SUPABASE_URL'?'https://yfjiculexbzpkvtapudk.supabase.co':''}};
 const {taxPaymentAction}=await import('../supabase/functions/staff-workspace-v12/tax-payment-actions.ts');
 const db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),C2=id(),P=id(),P2=id(),D=id(),B=id(),actors={};t.after(()=>db.close());
 const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
 async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'TPQA','Fictional payments firm')`;
 for(const role of ['MANAGER','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 for(const [cid,pid,name] of [[C,P,'Fictional Pay Ltd'],[C2,P2,'Fictional Other Ltd']]){await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,year_end_month,year_end_day) values(${cid},${name},${actors.MANAGER.staff_id},12,31)`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${cid},${F})`;
  await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${pid},${cid},${F},'Fictional tax project','TAX-COMP',${actors.MANAGER.staff_id})`;
  for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${pid},${actors[role].staff_id},${F},${role})`;}
 await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D},${C},${F},${P},'Import Sources','Fictional bank.xlsx',${'qa/'+D},100,${'a'.repeat(64)},'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',${actors.ASSISTANT.staff_id})`;
 await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${B},${P},${D},'Bank',1,'Bank','2026-11-01','2026-11-30','{}',3,3,0,0,${actors.ASSISTANT.staff_id})`;
 let n=0;const row=async(norm,code)=>(await tx`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized,account_code,route,category_code) select ${B},${P},${C},'Bank',${++n},${'BK-'+n},'{}',${tx.json(norm)},code,route,category_code from erp_private.account_catalog where code=${code} returning row_id`)[0].row_id;
 const VATPAY=await row({date:'2026-11-19',description:'KRA VAT payment',debit:1000,credit:0},'21020'),RECEIPT=await row({date:'2026-11-20',description:'Customer receipt',debit:0,credit:500},'21020'),PAYEPAY=await row({date:'2026-11-08',description:'KRA PAYE',debit:400,credit:0},'21600');
 const VAT=id(),OTHER=id();
 await tx`insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,prepared_by) values(${VAT},${P},'VAT','2026-10-01','2026-10-31',${actors.ASSISTANT.staff_id})`;
 await tx`insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,prepared_by) values(${OTHER},${P2},'VAT','2026-10-01','2026-10-31',${actors.ASSISTANT.staff_id})`;
 const act=(role,p)=>as(role,a=>taxPaymentAction(tx,a,p));
 const r=await act('ASSISTANT',{action:'tax_payments_read',client_id:C,year:2026});
 assert.deepEqual(r.payments.map(p=>p.row_id).sort(),[VATPAY,PAYEPAY].sort(),'only money paid out to tax accounts');
 await assert.rejects(act('ASSISTANT',{action:'tax_payment_link',case_id:VAT,bank_row_id:PAYEPAY,amount:400}),/does not pay a VAT return/);
 await assert.rejects(act('ASSISTANT',{action:'tax_payment_link',case_id:VAT,bank_row_id:RECEIPT,amount:100}),/bank line of this client that pays tax/);
 await assert.rejects(act('ASSISTANT',{action:'tax_payment_link',case_id:VAT,bank_row_id:VATPAY,amount:1200}),/Only KES 1000/);
 const L=await act('ASSISTANT',{action:'tax_payment_link',case_id:VAT,bank_row_id:VATPAY,amount:700,prn:'2020261100001'});
 await assert.rejects(act('ASSISTANT',{action:'tax_payment_link',case_id:VAT,bank_row_id:VATPAY,amount:400}),/Only KES 300/);
 // The database guard holds even without the action's checks.
 await assert.rejects(tx`insert into erp_private.tax_payment_links(client_id,case_id,bank_row_id,amount,linked_by) values(${C2},${OTHER},${VATPAY},10,${actors.ASSISTANT.staff_id})`,/bank statement line of this client/);
 await assert.rejects(tx`insert into erp_private.tax_payment_links(client_id,case_id,bank_row_id,amount,linked_by) values(${C},${OTHER},${VATPAY},10,${actors.ASSISTANT.staff_id})`,/return of this client/);
 await assert.rejects(tx`insert into erp_private.tax_payment_links(client_id,case_id,bank_row_id,amount,linked_by) values(${C},${VAT},${PAYEPAY},500,${actors.ASSISTANT.staff_id})`,/exceed the 400/);
 await assert.rejects(tx`update erp_private.tax_payment_links set amount=1 where link_id=${L.link_id}`,/never changed/);
 await assert.rejects(tx`delete from erp_private.tax_payment_links where link_id=${L.link_id}`,/never deleted/);
 const after=await act('MANAGER',{action:'tax_payments_read',client_id:C,year:2026});
 const ret=after.returns.find(x=>x.case_id===VAT);assert.equal(ret.paid,700);assert.deepEqual(ret.prns,['2020261100001']);
 for(let i=1;i<=26;i++)await row({date:'2026-11-30',description:'Fictional payment '+i,debit:10,credit:0},'21020');
 const first=await act('ASSISTANT',{action:'tax_payments_read',client_id:C,year:2026,bank_page:0,return_page:0});
 const second=await act('ASSISTANT',{action:'tax_payments_read',client_id:C,year:2026,bank_page:1,return_page:0});
 assert.deepEqual(first.bank_page,{page:0,page_size:25,total:28,has_more:true});
 assert.deepEqual(second.bank_page,{page:1,page_size:25,total:28,has_more:false});
 assert.equal(first.payments.length,25);assert.equal(second.payments.length,3);
 assert.equal(new Set([...first.payments,...second.payments].map(payment=>payment.row_id)).size,28);
 assert.equal(first.totals.paid,1660);assert.equal(first.totals.unlinked,960);
 assert.deepEqual(first.totals,second.totals);
 assert.equal(first.returns.find(x=>x.case_id===VAT).paid,700,'linked money from another bank page still applies to the return');
 assert.equal(first.return_page.total,1);
 await assert.rejects(act('MANAGER',{action:'tax_payment_unlink',link_id:L.link_id,reason:'short'}),/10 to 1,000/);
 await act('MANAGER',{action:'tax_payment_unlink',link_id:L.link_id,reason:'Linked to the wrong month by mistake.'});
 const kept=await tx`select removed_reason,removed_by from erp_private.tax_payment_links where link_id=${L.link_id}`;assert.equal(kept[0].removed_by,actors.MANAGER.staff_id,'the removed link is kept for the record');
 assert.equal((await act('ASSISTANT',{action:'tax_payments_read',client_id:C,year:2026})).returns.find(x=>x.case_id===VAT).paid,0);
 assert.equal((await tx`select count(*)::int n from erp_private.journal_entries`.catch(()=>[{n:0}]))[0].n,0,'nothing is posted');
});
