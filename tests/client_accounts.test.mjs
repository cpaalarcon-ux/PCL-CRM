// Client accounts and money: one receipt over several invoices, evidence, tax withheld, credit after payment, and approvals. All names are fictional.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const v12='../supabase/functions/staff-workspace-v12/';
const {suiteAction,setPdfLib}=await import(v12+'suite-actions.ts');
const {priorBillingAction}=await import(v12+'prior-billing-actions.ts');
const {clientAccountAction}=await import(v12+'client-account-actions.ts');
const {readFinanceRegisterPage}=await import(v12+'finance-register-page.ts');
const {areaForStaffAction}=await import(v12+'staff-access-control.mjs');
const {rightsForRequest}=await import(v12+'staff-action-rights.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),F2=id(),C=id(),C2=id(),actors={};
// Fragments nest as they do in the postgres library.
const frag=Symbol('sql');
function flat(parts,v,out){parts.forEach((s,i)=>{out.sql+=s;if(i>=v.length)return;const x=v[i];if(x&&x[frag])flat(x.parts,x.values,out);else{out.values.push(x);out.sql+='$'+out.values.length;}});return out;}
const tx=(parts,...values)=>({[frag]:true,parts,values,then(ok,bad){const q=flat(parts,values,{sql:'',values:[]});return db.query(q.sql,q.values).then(r=>r.rows).then(ok,bad);}});tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const act=(role,p)=>as(role,async a=>{for(const fn of [clientAccountAction,priorBillingAction,suiteAction]){const r=await fn(tx,a,p);if(r!==undefined)return r;}throw Error('No handler for '+p.action);});
const num=Number,why='Fictional test reason, long enough';

test('client accounts and money',async t=>{
 t.after(()=>db.close());
 const boot=fs.readFileSync(path.join(root,'tests/client_lifecycle.test.mjs'),'utf8').split('\n').find(l=>l.includes('create role anon'));await eval('(async()=>{'+boot+'})()');
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'CAQA','Fictional firm A'),(${F2},'CAQB','Fictional firm B')`;
 for(const role of ['PARTNER','PARTNER2','MANAGER','MANAGER2','SUPERVISOR']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace(/\d$/,'')};
  await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${'CA'+role},${'account-'+role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Firm')`;}
 for(const [c,n] of [[C,'Fictional Kilele Stores'],[C2,'Fictional Bonde Traders']]){await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${c},${n},${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F}),(${c},${F2})`;}
 const end=new Date(Date.now()+200*86400000).toISOString().slice(0,10);
 for(const m of ['MANAGER','MANAGER2'])await as('PARTNER',()=>tx`select erp_private.staff_right_grant(${actors[m].staff_id}::uuid,'FINANCE','Fictional reason: keeps the firm billing records',${end}::date)`);
 const service=(await tx`select service_code from erp_private.services where is_active limit 1`)[0].service_code;
 const raise=async(total,when='2026-10-01',client=C,firm=F)=>{
  const inv=(await act('PARTNER',{action:'invoice_save',client_id:client,firm_id:firm,no_project_reason:why,request_id:id(),description:'Fictional fee',invoice_date:when,due_date:'2026-10-31',lines:[{description:'Fictional work',service_code:service,quantity:1,unit_price:total,vat_rate:0,line_type:'Disbursement'}]})).invoice_id;
  const rev=async()=>(await tx`select revision from erp_private.invoices where invoice_id=${inv}`)[0].revision,o={override_reason:why};
  await act('PARTNER',{action:'invoice_submit',invoice_id:inv,revision:await rev()});await act('PARTNER',{action:'invoice_check',decision:'pass',invoice_id:inv,revision:await rev(),...o});await act('PARTNER',{action:'invoice_post',invoice_id:inv,revision:await rev(),...o});return inv;};
 const batch=id();
 await db.exec('set session_replication_role=replica');
 await tx`insert into erp_private.prior_billing_batches(batch_id,batch_ref,file_name,file_sha256,rows,summary,staged_by) values(${batch},'PB-20261227-ABC123','fictional.xlsx',${'a'.repeat(64)},'[]','{}',${actors.MANAGER.staff_id})`;
 await db.exec('set session_replication_role=origin');
 const imported=async(ref,total,due=total,client=C,firm=F,date='2026-09-01')=>{const doc=id();await tx`insert into erp_private.prior_billing_documents(doc_id,batch_id,source,kind,reference,client_id,firm_id,doc_date,due_date,net_amount,vat_amount,total_amount,amount_due,prior_status) values(${doc},${batch},'Odoo','Invoice',${ref},${client},${firm},${date},${date},${total},0,${total},${due},'Posted')`;return doc;};
 const balance=async inv=>num((await tx`select total_amount-coalesce((select sum(amount) from erp_private.payments where invoice_id=${inv}),0)-erp_private.invoice_credited(${inv}) b from erp_private.invoices where invoice_id=${inv}`)[0].b),owed=async doc=>num((await tx`select erp_private.prior_billing_outstanding(${doc}) b`)[0].b);
 let n=0;const receipt=(o={})=>({action:'billing_receipt_add',request_id:id(),client_id:C,firm_id:F,received_date:'2026-10-10',method:'Bank',amount:1000,evidence_type:'Bank transfer reference',evidence_reference:'FICT-'+(++n),allocations:[],...o});
 const position=async(client=C,firm=F)=>(await act('PARTNER',{action:'billing_client_account',client_id:client,firm_id:firm})).position;

 await t.test('every new action belongs to billing and to a named right',()=>{
  for(const [a,right] of [['billing_client_accounts','receipt.view'],['billing_receipt_add','receipt.create'],['billing_receipt_reverse','receipt.reverse'],['billing_request_decide','receipt.approve'],['billing_withholding_add','receipt.create'],['billing_attachment_add','invoice.edit'],['billing_credit_apply','receipt.apply']]){assert.equal(areaForStaffAction(a),'billing_wip');assert.ok(rightsForRequest({action:a},'billing_wip').includes(right),a);}
 });
 await t.test('01 a part payment leaves the rest, and sending it twice records it once',async()=>{
  const inv=await raise(5300),r=receipt({amount:2000,allocations:[{kind:'invoice',id:inv,amount:2000}]}),a=await act('MANAGER',r),b=await act('MANAGER',r);
  assert.equal(a.receipt.client_receipt_id,b.receipt.client_receipt_id);assert.equal(await balance(inv),3300);
  assert.match(a.receipt.receipt_number,/^REC\/CAQA\/2026\/\d{5}$/);assert.equal((await tx`select receipt_number from erp_private.payments where invoice_id=${inv}`)[0].receipt_number,a.receipt.receipt_number);
  await assert.rejects(act('MANAGER',receipt({amount:4000,allocations:[{kind:'invoice',id:inv,amount:4000}]})),/Only KES 3300\.00/);
  await assert.rejects(act('MANAGER',receipt({amount:100,allocations:[{kind:'invoice',id:inv,amount:200}]})),/only KES 100\.00 was received/);
  await assert.rejects(act('SUPERVISOR',receipt({})),/not available/);
  await act('MANAGER',receipt({amount:3300,allocations:[{kind:'invoice',id:inv,amount:3300}]}));assert.equal(await balance(inv),0);
 });
 await t.test('02 one receipt pays several invoices, issued here or imported, and the excess is kept as credit',async()=>{
  const a=await raise(5000),b=await imported('INV/OLD/1',3000),c=await raise(4000);
  const r=await act('MANAGER',receipt({amount:10000,allocations:[{kind:'invoice',id:a,amount:5000},{kind:'previous',id:b,amount:3000},{kind:'invoice',id:c,amount:2000}]}));
  assert.deepEqual([await balance(a),await owed(b),await balance(c)],[0,0,2000]);assert.equal(r.allocations.length,3);assert.equal(r.credit,null);
  const more=await act('MANAGER',receipt({amount:2500,allocations:[{kind:'invoice',id:c,amount:2000}]}));assert.equal(num(more.credit.balance),500);
  assert.deepEqual(await position(),{open:0,open_count:0,overdue:0,overdue_count:0,not_yet_due:0,unused_credit:500,net_due:-500},'more credit than debt shows as credit available');
  const d=await imported('INV/OLD/2',700);
  await assert.rejects(act('PARTNER',{action:'billing_receipt_reverse',request_id:id(),client_receipt_id:'x',reason:why}),/./);
  await act('MANAGER',{action:'billing_credit_apply',request_id:id(),advance_id:more.credit.advance_id,doc_id:d,payment_date:'2026-10-12'});assert.equal(await owed(d),200);
  assert.equal((await position()).net_due,200);
  await assert.rejects(act('PARTNER',{action:'billing_receipt_reverse',request_id:id(),client_receipt_id:more.receipt.client_receipt_id,reason:why}),/has been used/);
  const list=await as('PARTNER',()=>readFinanceRegisterPage(tx,{register:'receipts',page:0,query:r.receipt.receipt_number,firm:null,previous:true,names:true,invoiceReferences:true}));
  assert.equal(list.total,1,'one receipt is one line in the list');assert.equal(num(list.rows[0].amount),10000);assert.match(list.rows[0].related_reference,/INV\/OLD\/1/);
  await act('MANAGER',receipt({amount:200,allocations:[{kind:'previous',id:d,amount:200}]}));
 });
 await t.test('money is never shared across clients or firms, or against an invoice dated later',async()=>{
  const other=await raise(1000,'2026-10-01',C2),late=await raise(900,'2026-10-20',C2),second=await raise(800,'2026-10-01',C2,F2);
  await assert.rejects(act('MANAGER',receipt({allocations:[{kind:'invoice',id:other,amount:10}]})),/not open for this client and firm/);
  await assert.rejects(act('PARTNER',receipt({client_id:C2,allocations:[{kind:'invoice',id:second,amount:10}]})),/not open for this client and firm/);
  await assert.rejects(act('MANAGER',receipt({client_id:C2,allocations:[{kind:'invoice',id:late,amount:10}]})),/dated after this money was received/);
  await assert.rejects(act('MANAGER',{action:'billing_receipt_options',client_id:C2,firm_id:F2}),/not available/,'a Manager without that firm cannot record money there');
  const list=await act('MANAGER',{action:'billing_client_accounts',query:'bonde'});assert.deepEqual(list.rows.map(x=>[x.firm_code,num(x.open)]),[['CAQA',1900]]);
  assert.equal((await act('PARTNER',{action:'billing_client_accounts',query:'bonde'})).total,2);
  const all=await act('PARTNER',{action:'billing_client_accounts',size:100});for(const view of ['all','owing','overdue','credit']){const r=await act('PARTNER',{action:'billing_client_accounts',view,size:100});assert.equal(r.total,all.views[view],view);assert.equal(r.rows.length,r.total);}
  const owed=all.rows.map(x=>num(x.net_due));assert.deepEqual(owed,[...owed].sort((a,b)=>b-a),'most owed first, as before');
  assert.equal((await act('PARTNER',{action:'billing_client_accounts',view:'owing',export:true})).file.rows,all.views.owing);
 });
 await t.test('evidence: exactly one of five kinds, kept as typed',async()=>{
  const file=async(client=C)=>{const doc=id();await as('MANAGER',a=>tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${doc},${client},${F},'Billing Evidence','fictional.pdf',${'fictional/'+doc},10,${id().replaceAll('-','').repeat(2)},'application/pdf',${a.staff_id})`);return doc;};
  for(const [k,type] of ['M-Pesa reference','Cheque number','Bank transfer reference','Cash receipt number','Upload document'].entries()){
   const doc=await imported('INV/EV/'+k,5300),upload=type==='Upload document',e=upload?{evidence_type:type,evidence_reference:'',evidence_document_id:await file()}:{evidence_type:type,evidence_reference:'000123'+k};
   await assert.rejects(act('MANAGER',receipt({amount:3000,...e,evidence_reference:'  ',evidence_document_id:undefined,allocations:[{kind:'previous',id:doc,amount:3000}]})),upload?/Upload the payment document/:/Enter the/);assert.equal(await owed(doc),5300);
   const r=await act('MANAGER',receipt({amount:3000,...e,allocations:[{kind:'previous',id:doc,amount:3000}]}));assert.equal(await owed(doc),2300);
   assert.deepEqual([r.receipt.evidence_reference,!!r.receipt.evidence_document_id],upload?[null,true]:['000123'+k,false]);
   await act('MANAGER',receipt({amount:2300,allocations:[{kind:'previous',id:doc,amount:2300}]}));
  }
  await assert.rejects(act('MANAGER',receipt({evidence_document_id:await file()})),/not both/);
  await assert.rejects(act('MANAGER',receipt({evidence_type:'Upload document',evidence_reference:'',evidence_document_id:await file(C2)})),/must belong to this client and firm/);
  const cheque=receipt({method:'Cheque',client_id:C2,evidence_type:'Cheque number',evidence_reference:'000123'});assert.equal((await act('MANAGER',cheque)).receipt.evidence_reference,'000123');
  const twice=await act('MANAGER',{...cheque,request_id:id(),evidence_reference:' 000123 '});assert.equal(twice.saved,false);assert.equal(twice.duplicates.length,1);
  assert.equal((await act('MANAGER',{...cheque,request_id:id(),duplicate_reason:'Two cheques from two banks share this number'})).saved,true);
 });
 await t.test('03 crediting a paid invoice leaves the surplus as client credit',async()=>{
  const inv=await raise(5300);await act('MANAGER',receipt({amount:2000,allocations:[{kind:'invoice',id:inv,amount:2000}]}));const before=(await position()).unused_credit;
  const credit=async value=>{const c=await act('MANAGER',{action:'credit_note_save',request_id:id(),invoice_id:inv,credit_date:'2026-10-15',reason_code:'Billing error',reason:why,lines:[{line_no:0,net:value}]});const rev=async()=>(await tx`select revision from erp_private.invoice_credit_notes where credit_note_id=${c.credit_note_id}`)[0].revision;await act('MANAGER',{action:'credit_note_submit',credit_note_id:c.credit_note_id,revision:await rev()});return {...await act('PARTNER',{action:'credit_note_issue',credit_note_id:c.credit_note_id,revision:await rev()}),credit_note_id:c.credit_note_id,rev};};
  await credit(500);assert.equal(await balance(inv),2800);
  const last=await credit(4800);assert.equal(last.client_credit,2000);assert.equal(await balance(inv),0);assert.equal((await position()).unused_credit,before+2000);
  await assert.rejects(credit(1),/at most 0\.00|already fully credited/,'nothing is left to credit');
  const s=await act('PARTNER',{action:'statement',client_id:C,firm_id:F,starts_on:'2026-01-01',ends_on:'2026-12-31'}),p=await position();assert.equal(num(s.net_after_advances),p.net_due,'the statement and the account agree');
  await act('PARTNER',{action:'credit_note_void',credit_note_id:last.credit_note_id,revision:await last.rev(),reason:why});assert.equal(await balance(inv),2800);assert.equal((await position()).unused_credit,before);
  await act('MANAGER',receipt({amount:2800,allocations:[{kind:'invoice',id:inv,amount:2800}]}));
 });
 await t.test('04 a Manager asks for a reversal, a Partner approves it, and both records stay',async()=>{
  const inv=await raise(5300),r=await act('MANAGER',receipt({amount:2000,allocations:[{kind:'invoice',id:inv,amount:2000}]})),ask={action:'billing_receipt_reverse',request_id:id(),client_receipt_id:r.receipt.client_receipt_id,payment_date:'2026-10-20',reason:why};
  const before=await act('PARTNER',{action:'statement',client_id:C,firm_id:F,starts_on:'2026-10-01',ends_on:'2026-10-19'});
  await assert.rejects(act('MANAGER',{...ask,reason:'short'}),/at least 10/);
  const q=await act('MANAGER',ask);assert.equal(q.requested,true);assert.equal(await balance(inv),3300,'asking changes nothing');
  await assert.rejects(act('MANAGER',{...ask,request_id:id()}),/already waiting/);
  await assert.rejects(act('MANAGER',{action:'billing_request_decide',approval_id:q.approval_id,decision:'Approve'}),/Partner approves/);
  assert.equal((await act('PARTNER',{action:'billing_requests'})).requests.length,1);
  await act('PARTNER',{action:'billing_request_decide',approval_id:q.approval_id,decision:'Approve'});assert.equal(await balance(inv),5300);
  assert.deepEqual((await tx`select amount from erp_private.payments where invoice_id=${inv} order by amount`).map(x=>num(x.amount)),[-2000,2000]);
  const after=await act('PARTNER',{action:'statement',client_id:C,firm_id:F,starts_on:'2026-10-01',ends_on:'2026-10-19'});assert.equal(after.closing,before.closing,'the statement before the reversal date does not change');
  await assert.rejects(act('PARTNER',{action:'billing_request_decide',approval_id:q.approval_id,decision:'Approve'}),/already approved/);
  // The database refuses a reversal with no approval, whoever writes it.
  const pay=(await act('MANAGER',receipt({amount:100,allocations:[{kind:'invoice',id:inv,amount:100}]}))).receipt.client_receipt_id,[line]=await tx`select * from erp_private.payments where client_receipt_id=${pay}`;
  await assert.rejects(as('PARTNER',a=>tx`insert into erp_private.payments(request_id,invoice_id,project_id,client_id,firm_id,receipt_number,payment_date,method,reference,amount,reverses_id,reason,client_receipt_id,created_by) values(${id()},${inv},null,${C},${F},'X/1','2026-10-20','Bank','x',-100,${line.payment_id},'No approval was given',${pay},${a.staff_id})`),/Partner approves a reversal first/);
  const no=await act('MANAGER',{...ask,request_id:id(),client_receipt_id:pay});await assert.rejects(act('PARTNER',{action:'billing_request_decide',approval_id:no.approval_id,decision:'Reject',note:''}),/reason/);await act('PARTNER',{action:'billing_request_decide',approval_id:no.approval_id,decision:'Reject',note:'The money did arrive'});assert.equal(await balance(inv),5200);
  const alone=await act('PARTNER',{...ask,request_id:id(),client_receipt_id:pay});assert.equal(alone.reversed,true,'a Partner acting alone records a reason and does both steps');
  assert.equal((await tx`select override_reason from erp_private.billing_approvals where approval_id=${alone.approval_id}`)[0].override_reason,why);
 });
 await t.test('refunds and cancelled invoices need a Partner too',async()=>{
  const r=await act('MANAGER',receipt({amount:900})),inv=await raise(400),rev=(await tx`select revision from erp_private.invoices where invoice_id=${inv}`)[0].revision;
  const q=await act('MANAGER',{action:'advance_refund',request_id:id(),advance_id:r.credit.advance_id,amount:300,method:'Bank',movement_date:'2026-10-20',reference:'FICT-RFD',reason:why});assert.equal(q.requested,true);
  await assert.rejects(act('PARTNER',{action:'billing_receipt_reverse',request_id:id(),client_receipt_id:'nope',reason:why}),/./);
  const paid=await act('PARTNER',{action:'billing_request_decide',approval_id:q.approval_id,decision:'Approve'});assert.match(paid.voucher_number,/^RFD\/CAQA\//);
  assert.equal(num((await tx`select erp_private.advance_balance(${r.credit.advance_id}) b`)[0].b),600);
  const c=await act('MANAGER',{action:'invoice_void',invoice_id:inv,revision:rev,reason:why});assert.equal(c.requested,true);assert.equal((await tx`select status from erp_private.invoices where invoice_id=${inv}`)[0].status,'Posted');
  await act('MANAGER',{action:'billing_request_decide',approval_id:c.approval_id,decision:'Withdraw'});const c2=await act('MANAGER',{action:'invoice_void',invoice_id:inv,revision:rev,reason:why});
  await act('PARTNER',{action:'billing_request_decide',approval_id:c2.approval_id,decision:'Approve'});assert.equal((await tx`select status from erp_private.invoices where invoice_id=${inv}`)[0].status,'Void');
 });
 await t.test('tax withheld lowers the invoice only after another person approves it',async()=>{
  const inv=await raise(1000),base={action:'billing_withholding_add',request_id:id(),invoice_id:inv,tax_kind:'Income tax',amount:50,certificate_number:'WHT-FICT-1',certificate_date:'2026-10-05'},w=await act('MANAGER',base);
  assert.equal(await balance(inv),1000);await assert.rejects(act('MANAGER',{...base,request_id:id()}),/already recorded/);await assert.rejects(act('MANAGER',{action:'billing_withholding_decide',withholding_id:w.withholding_id,decision:'Approve'}),/Another Manager or Partner/);
  await act('MANAGER2',{action:'billing_withholding_decide',withholding_id:w.withholding_id,decision:'Approve'});assert.equal(await balance(inv),950);
  const rev=(await tx`select revision from erp_private.invoices where invoice_id=${inv}`)[0].revision;await assert.rejects(act('PARTNER',{action:'invoice_void',invoice_id:inv,revision:rev,reason:why}),/Tax withheld is recorded/);
  await assert.rejects(act('MANAGER',{action:'billing_withholding_reverse',withholding_id:w.withholding_id,reason:why}),/Partner/);await act('PARTNER',{action:'billing_withholding_reverse',withholding_id:w.withholding_id,reason:why});assert.equal(await balance(inv),1000);
  const doc=await imported('INV/WHT/1',2000),o=await act('PARTNER',{...base,invoice_id:undefined,doc_id:doc,request_id:id(),amount:100});await assert.rejects(act('PARTNER',{action:'billing_withholding_decide',withholding_id:o.withholding_id,decision:'Approve'}),/reason/);
  await act('PARTNER',{action:'billing_withholding_decide',withholding_id:o.withholding_id,decision:'Approve',override_reason:why});assert.equal(await owed(doc),1900);
  await assert.rejects(act('MANAGER',{...base,invoice_id:undefined,doc_id:doc,request_id:id(),certificate_number:'B',amount:1901}),/still owed/);
 });
 await t.test('the invoice window shows the whole account, files and history',async()=>{
  const inv=await raise(1234),doc=id();await as('MANAGER',a=>tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${doc},${C},${F},'Billing Evidence','fictional order.pdf',${'fictional/'+doc},10,${'b'.repeat(64)},'application/pdf',${a.staff_id})`);
  await act('MANAGER',{action:'billing_attachment_add',invoice_id:inv,document_id:doc,label:'Client order'});
  const x=await act('MANAGER',{action:'billing_invoice_account',invoice_id:inv});assert.equal(x.attachments[0].label,'Client order');assert.deepEqual(x.history.map(h=>h.step),['Posted','Checked','Submitted for check','Draft created']);assert.ok(x.other_open.length);assert.ok(x.other_open.every(o=>o.id!==inv));
  assert.ok(x.position.open>=1234);
 });
 await t.test('the receipt PDF lists each invoice',async()=>{
  const {createRequire:cr}=await import('node:module'),r2=cr(path.join(root,'supabase/functions/staff-workspace-v6/package.json'));setPdfLib(r2('pdf-lib'));
  const a=await raise(100),b=await raise(200),r=await act('MANAGER',receipt({amount:350,allocations:[{kind:'invoice',id:a,amount:100},{kind:'invoice',id:b,amount:200}]})),f=await act('MANAGER',{action:'billing_receipt_pdf',client_receipt_id:r.receipt.client_receipt_id});
  assert.match(f.file_name,/RECEIPT/i);assert.ok(f.base64.length>2000);if(process.env.PCL_KEEP_PDF)fs.writeFileSync(process.env.PCL_KEEP_PDF,Buffer.from(f.base64,'base64'));
 });
});
