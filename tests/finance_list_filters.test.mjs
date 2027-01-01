// Finance lists: quick views, filters, order, page size, counts and the Excel file, on the full schema and as erp_api. All names are fictional.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const v12='../supabase/functions/staff-workspace-v12/';
const {suiteAction,setPdfLib}=await import(v12+'suite-actions.ts');
const {priorBillingAction}=await import(v12+'prior-billing-actions.ts');
const {clientAccountAction}=await import(v12+'client-account-actions.ts');
const {billingReportAction}=await import(v12+'billing-reports.ts');
const {billingFollowUpAction}=await import(v12+'billing-follow-up-actions.ts');
const {readFinanceInvoicePage}=await import(v12+'finance-invoice-page.ts'),{readFinanceRegisterPage}=await import(v12+'finance-register-page.ts'),{listFilters}=await import(v12+'finance-list-rules.mjs'),{financeListFile}=await import(v12+'finance-list-export.ts');
const {LISTS,toRequest,clean,defaults,periodRange,toAddress,fromAddress,readPrefs,writePrefs,quickViews,showColumns,activeFilters}=await import('../staff-list-controls.mjs');
const {priorReconciliationAction}=await import(v12+'prior-reconciliation-actions.ts');
const {default:ExcelJS}=await import(require.resolve('exceljs',{paths:[process.cwd(),path.resolve(import.meta.dirname,'../supabase/functions/staff-workspace-v6')]}));
const {areaForStaffAction}=await import(v12+'staff-access-control.mjs');
const {rightsForRequest}=await import(v12+'staff-action-rights.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),F2=id(),C=id(),C2=id(),actors={};
// Fragments nest as they do in the postgres library.
const frag=Symbol('sql');
function flat(parts,v,out){parts.forEach((s,i)=>{out.sql+=s;if(i>=v.length)return;const x=v[i];if(x&&x[frag])flat(x.parts,x.values,out);else{out.values.push(x);out.sql+='$'+out.values.length;}});return out;}
const tx=(parts,...values)=>({[frag]:true,parts,values,then(ok,bad){const q=flat(parts,values,{sql:'',values:[]});return db.query(q.sql,q.values).then(r=>r.rows).then(ok,bad);}});tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const act=(role,p)=>as(role,async a=>{for(const fn of [clientAccountAction,billingReportAction,billingFollowUpAction,priorReconciliationAction,priorBillingAction,suiteAction]){const r=await fn(tx,a,p);if(r!==undefined)return r;}throw Error('No handler for '+p.action);});
const num=Number,why='Fictional test reason, long enough';

test('finance lists: views, counts, filters and the file agree with the billing reports',async t=>{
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


 const sheet=async r=>{const b=new ExcelJS.Workbook();await b.xlsx.load(Buffer.from(r.base64,'base64'));return b.worksheets[0];};
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date()),later=new Date(Date.parse(day)+20*86400000).toISOString().slice(0,10);
 const list=(f={},o={},role='MANAGER')=>as(role,()=>readFinanceInvoicePage(tx,{page:0,query:'',firm:null,prior:true,receipts:true,credits:true,filters:listFilters('invoices',f),...o}));
 const register=(name,f={},o={},role='MANAGER')=>as(role,()=>readFinanceRegisterPage(tx,{register:name,page:0,query:'',firm:null,previous:true,names:true,invoiceReferences:true,filters:listFilters(name,f),...o}));
 const refs=r=>r.rows.map(x=>x.reference).sort(),amount=r=>r.rows.reduce((s,x)=>s+Number(x.balance),0);
 // Nexus invoices are due on 31 October 2026; the previous-system ones on their own date.
 const unpaid=await raise(1000),part=await raise(2000),paid=await raise(3000),credited=await raise(4000);
 await act('PARTNER',receipt({amount:500,allocations:[{kind:'invoice',id:part,amount:500}]}));
 await act('PARTNER',receipt({amount:3000,allocations:[{kind:'invoice',id:paid,amount:3000}]}));
 await act('PARTNER',{action:'invoice_write_off',invoice_id:credited,revision:(await tx`select revision from erp_private.invoices where invoice_id=${credited}`)[0].revision,amount:4000,reason:why});
 const draft=(await act('PARTNER',{action:'invoice_save',client_id:C,firm_id:F,no_project_reason:why,request_id:id(),description:'Fictional draft',invoice_date:'2026-10-05',due_date:'2026-10-31',lines:[{description:'Fictional work',service_code:service,quantity:1,unit_price:700,vat_rate:0,line_type:'Disbursement'}]})).invoice_id;
 await imported('INV/OLD/PAID',100,0);await imported('INV/OLD/PART',100,40);await imported('INV/OLD/OPEN',100);await imported('INV/OLD/FUTURE',100,100,C2,F,later);await imported('INV/OLD/SECRET',9999,9999,C2,F2);
 const all=await list();
 await t.test('every view shows the records its count promises, and another firm never counts',async()=>{
  assert.equal(all.total,9);assert.equal(all.counts.all,9);
  for(const [view] of LISTS.invoices.views){const r=await list({view});assert.equal(r.total,all.counts[view]||0,view);assert.equal(r.rows.length,r.total,view);assert.deepEqual(r.counts,all.counts,'counts do not move with the view');assert.deepEqual(r.summary,all.summary);}
  assert.equal(all.counts.paid,2);assert.equal(all.counts.part_paid,2);assert.equal(all.counts.fully_credited,1);assert.equal(all.counts.unpaid,3);assert.equal(all.counts.draft,1);
  assert.equal(all.counts.outstanding,5);assert.equal(all.counts.overdue+all.counts.not_due,all.counts.outstanding);assert.equal(all.counts.not_due,1);
  assert.deepEqual(refs(await list({view:'not_due'})),['INV/OLD/FUTURE']);
  assert.ok(!JSON.stringify(all).includes('SECRET'));assert.equal((await list({},{},'PARTNER')).total,10,'a Partner opens every firm');
 });
 await t.test('a zero balance is not called paid when credit cleared it',async()=>{
  const row=all.rows.find(r=>r.id===credited);assert.equal(Number(row.balance),0);assert.equal(row.settlement,'Fully credited');
  const waiting=all.rows.find(r=>r.id===draft);assert.equal(waiting.settlement,null);assert.equal((await list({view:'outstanding'})).rows.some(r=>r.id===draft),false,'a draft is not owed');
 });
 await t.test('settlement, balance and totals equal the billing report for the same invoices',async()=>{
  const report=await act('MANAGER',{action:'billing_report',report:'invoices'}),inReport=new Map(report.rows.map(r=>[r.id,r]));
  const shown=all.rows.filter(r=>r.status==='Posted'&&String(r.record_date).slice(0,10)<=day);assert.ok(shown.length>=7);
  for(const r of shown){const x=inReport.get(r.id);assert.equal(r.settlement,x.settlement,r.reference);assert.equal(Number(r.balance),x.balance);assert.equal(r.days_overdue,x.days_overdue);}
  const open=await list({view:'outstanding'});assert.equal(Number(open.matched.balance),amount(open));assert.equal(Number(open.matched.balance),Number(all.summary.outstanding));
 });
 await t.test('filters combine, dates include both ends, and the basis can be the due date',async()=>{
  assert.deepEqual(refs(await list({view:'outstanding',source:'Previous system',to:'2026-09-01'})),['INV/OLD/OPEN','INV/OLD/PART']);
  assert.equal((await list({source:'Nexus'})).total,5);assert.equal((await list({billing:'Not recorded'})).total,4,'an imported invoice is not guessed to be one-off');
  assert.equal((await list({from:'2026-10-01',to:'2026-10-01'})).total,4);assert.equal((await list({from:'2026-10-31',to:'2026-10-31',basis:'due'})).total,5);
  assert.equal((await list({view:'overdue'},{query:'kilele'})).total,4);assert.equal((await list({},{client:C2})).total,1);
 });
 await t.test('order and page size are stable, with no record twice or lost',async()=>{
  for(let i=0;i<60;i++)await imported('INV/BULK/'+String(i).padStart(2,'0'),10,10,C2);
  const seen=[];for(let page=0;page<3;page++)seen.push(...(await list({sort:'client'},{page})).rows.map(r=>r.id));assert.equal(new Set(seen).size,69);assert.equal(seen.length,69);
  const big=await list({size:50,sort:'total'});assert.equal(big.rows.length,50);assert.equal(big.has_more,true);assert.equal(Number(big.rows[0].total_amount),4000);
  const first=(await list({sort:'due'})).rows[0];assert.equal(String(first.due_date).slice(0,10),'2026-09-01');
 });
 await t.test('a request cannot invent a view, an order, a size or a field',()=>{
  for(const bad of [{view:'secret'},{sort:'total_amount; drop table x'},{size:5000},{from:'2026-02-31'},{from:'2026-02-02',to:'2026-02-01'},{extra:1},[],'all'])assert.throws(()=>listFilters('invoices',bad));
  assert.throws(()=>listFilters('receipts',{billing:'Recurring'}));assert.throws(()=>listFilters('advances',{source:'Nexus'}));assert.throws(()=>listFilters('unknown',{}));
 });
 await t.test('the page offers only what the server accepts',()=>{
  for(const [name,c] of Object.entries(LISTS)){for(const [view] of c.views)listFilters(name,toRequest({...defaults(),view},day));for(const [sort] of c.sorts)listFilters(name,toRequest({...defaults(),sort},day));}
 });
 await t.test('the other lists: receipts, credit notes, advances, refunds, fees and budgets',async()=>{
  const extra=await act('PARTNER',receipt({amount:900}));assert.ok(extra);
  for(const name of Object.keys(LISTS).filter(x=>x!=='invoices')){
   const base=await register(name);assert.equal(base.counts.all,base.total,name);
   for(const [view] of LISTS[name].views){const r=await register(name,{view});assert.equal(r.total,base.counts[view]||0,name+' '+view);}
   for(const [sort] of LISTS[name].sorts)assert.equal((await register(name,{sort})).total,base.total);
  }
  const pay=async(firm,ref)=>tx`insert into erp_private.prior_billing_documents(doc_id,batch_id,source,kind,reference,client_id,firm_id,doc_date,total_amount,prior_status) values(${id()},${batch},'Odoo','Payment',${ref},${C},${firm},'2026-09-02',55,'Posted')`;await pay(F,'PAY/OWN');await pay(F2,'PAY/SECRET');
  assert.deepEqual(refs(await register('receipts',{source:'Previous system'})),['PAY/OWN'],'no receipt of a firm the person cannot open');
  assert.equal((await register('receipts',{source:'Nexus'})).total,3);assert.equal((await register('receipts',{view:'received'})).total,4);assert.ok((await register('advances',{view:'left'})).total>=1);
 });
 await t.test('recurring fees: a schedule with a missing draft is due, and its invoice is recurring',async()=>{
  const pid=id(),fee=id(),inv=id();
  await db.exec('set session_replication_role=replica');
  await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,status) values(${pid},${C},${F},'Fictional monthly books',${service},'Active')`;
  await tx`insert into erp_private.recurring_fee_schedules(fee_schedule_id,project_id,service_code,frequency,amount_ex_vat,vat_rate,description,starts_on,created_by,updated_by) values(${fee},${pid},${service},'Monthly',1000,16,'Fictional monthly fee','2026-10-01',${actors.PARTNER.staff_id},${actors.PARTNER.staff_id})`;
  const cols=(await tx`select string_agg(quote_ident(column_name),',') c from information_schema.columns where table_schema='erp_private' and table_name='invoices' and is_generated='NEVER' and column_name not in ('invoice_id','recurring_fee_schedule_id','recurring_period_start','project_id','request_id','no_project_reason')`)[0].c;
  await db.query(`insert into erp_private.invoices(invoice_id,recurring_fee_schedule_id,recurring_period_start,project_id,request_id,${cols}) select $1,$2,'2026-10-01',$3,gen_random_uuid(),${cols} from erp_private.invoices where invoice_id=$4`,[inv,fee,pid,draft]);
  await db.exec('set session_replication_role=origin');
  assert.equal((await register('recurring_fees',{view:'due'},{dueFees:[fee]})).total,1);assert.equal((await register('recurring_fees',{view:'due'})).total,0);assert.equal((await register('recurring_fees',{view:'active'})).total,1);
  const r=await list({view:'recurring'});assert.equal(r.total,1);assert.equal(r.rows[0].id,inv);assert.equal((await list({view:'draft',billing:'Recurring'})).total,1);
 });
 await t.test('the Excel file has every matching record, is logged, and keeps a draft balance empty',async()=>{
  const filters=listFilters('invoices',{view:'all'}),file=await as('PARTNER',async a=>financeListFile(tx,a,'invoices',await readFinanceInvoicePage(tx,{page:0,query:'',firm:F,prior:true,receipts:true,credits:true,filters,rowLimit:20000}),filters,{query:'',firmName:'Fictional firm A'}));
  assert.equal(file.rows,70);assert.match(file.file_name,/^PCL_[A-Za-z_]*[Ii]nvoices[A-Za-z_]*_\d{4}-\d{2}-\d{2}\.xlsx$/,'the file is named after its list and day');const ws=await sheet(file);assert.match(String(ws.getRow(2).getCell(1).value),/Fictional firm A/);
  let drafts=0;ws.eachRow((r,n)=>{if(n>5&&r.getCell(8).value==='Draft'){drafts++;assert.equal(r.getCell(12).value,null);}});assert.equal(drafts,2);
  assert.equal(num((await tx`select count(*) n from erp_private.audit_events where record_key='list:invoices'`)[0].n),1);
  await assert.rejects(as('PARTNER',a=>financeListFile(tx,a,'invoices',{total:20001,rows:[]},filters,{query:'',firmName:''})),/20000/);
 });
});

test('list choices: periods, address, saved views and columns',()=>{
 assert.deepEqual(periodRange('This week','2027-01-01'),['2026-12-28','2027-01-03']);assert.deepEqual(periodRange('Last month','2027-01-01'),['2026-12-01','2026-12-31']);
 assert.deepEqual(periodRange('This quarter','2027-02-10'),['2027-01-01','2027-03-31']);assert.deepEqual(periodRange('This month','2028-02-10'),['2028-02-01','2028-02-29']);
 const f=clean('invoices',{view:'overdue',sort:'due',period:'Choose dates',from:'2026-01-01',to:'2026-12-31',billing:'Recurring'});
 assert.deepEqual(fromAddress('invoices',toAddress('invoices',f)),f);assert.equal(toAddress('invoices',defaults()),'');assert.equal(fromAddress('receipts',toAddress('invoices',f)),null);
 assert.deepEqual(fromAddress('invoices','invoices|view:nonsense|size:9999|junk'),defaults(),'an old or edited link falls back to the plain list');
 const box={};const storage={getItem:k=>box[k]??null,setItem:(k,v)=>{box[k]=v;}};
 writePrefs(storage,'person-a','invoices',{saved:[{name:'Late',filters:f,query:'Secret client'}],hidden:['Date']});
 assert.equal(readPrefs(storage,'person-b','invoices').saved.length,0);assert.deepEqual(readPrefs(storage,'person-a','invoices').saved,[{name:'Late',filters:f}]);
 assert.equal(readPrefs({getItem:()=>'not json'},'x','invoices').size,25);
 assert.match(quickViews('invoices',f,{all:3,overdue:2}),/Overdue \(2\)/);assert.doesNotMatch(quickViews('invoices',f,null),/\(0\)/,'no false zero while loading');
 assert.doesNotMatch(quickViews('recurring_fees',defaults(),{all:1,due:null}),/Draft due now/);
 assert.match(activeFilters('invoices',defaults(),'<b>x'),/&lt;b&gt;x/);
 const shown=showColumns(['Invoice','Date',''],[{cells:['A','1','Open']}],['Invoice','Date','']);assert.deepEqual(shown.heads,['Invoice','']);assert.deepEqual(shown.rows[0].cells,['A','Open']);
});
