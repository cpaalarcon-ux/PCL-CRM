// Reports, exports, ageing, reminders, debt collection and previous-system reconciliation. All names are fictional.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const v12='../supabase/functions/staff-workspace-v12/';
const {suiteAction,setPdfLib}=await import(v12+'suite-actions.ts');
const {priorBillingAction}=await import(v12+'prior-billing-actions.ts');
const {clientAccountAction}=await import(v12+'client-account-actions.ts');
const {billingReportAction}=await import(v12+'billing-reports.ts');
const {billingFollowUpAction}=await import(v12+'billing-follow-up-actions.ts');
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

test('billing follow-up and reports',async t=>{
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
 const report=(kind,o={},role='PARTNER')=>act(role,{action:'billing_report',report:kind,...o});
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date()),ago=n=>new Date(Date.parse(day)-n*86400000).toISOString().slice(0,10);
 const C3=id(),C4=id();for(const [c,n] of [[C3,'Fictional Dunia Hotel'],[C4,'Fictional Eneo Schools']]){await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${c},${n},${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F}),(${c},${F2})`;}
 const due=async(ref,late,total,client=C3,firm=F)=>{const doc=id(),d=ago(late);await tx`insert into erp_private.prior_billing_documents(doc_id,batch_id,source,kind,reference,client_id,firm_id,doc_date,due_date,total_amount,amount_due,prior_status) values(${doc},${batch},'Odoo','Invoice',${ref},${client},${firm},${ago(late+5)},${d},${total},${total},'Unpaid')`;return doc;};
 await t.test('07 ageing: each open amount sits in one bucket, and later money does not change an earlier date',async()=>{
  const docs={};for(const [i,late] of [0,1,30,31,60,61,90,91].entries())docs[late]=await due('INV/AGE/'+late,late,100*(i+1));
  const row=(await report('ageing',{client_id:C3})).rows[0];
  assert.deepEqual(['Current','1-30','31-60','61-90','91+'].map(b=>row[b]),[100,500,900,1300,800]);assert.equal(row.open,3600);
  for(const [late,b] of [[0,'Current'],[1,'1-30'],[30,'1-30'],[31,'31-60'],[60,'31-60'],[61,'61-90'],[90,'61-90'],[91,'91+']]){const r=await report('outstanding',{client_id:C3,bucket:b});assert.equal(r.rows.filter(x=>x.reference==='INV/AGE/'+late).length,1,late+' days is in '+b);}
  const before=await report('ageing',{client_id:C3,as_at:ago(1)});
  await act('MANAGER',receipt({client_id:C3,received_date:day,amount:800,allocations:[{kind:'previous',id:docs[91],amount:800}]}));
  assert.deepEqual((await report('ageing',{client_id:C3,as_at:ago(1)})).rows,before.rows,'yesterday stays as it was');
  assert.equal((await report('ageing',{client_id:C3})).rows[0]['91+'],0);
  await assert.rejects(report('ageing',{as_at:new Date(Date.parse(day)+86400000).toISOString().slice(0,10)}),/future/);
 });
 await t.test('06 the Excel file holds all 125 invoices, real dates and numbers, and no firm the person cannot open',async()=>{
  for(let i=1;i<=125;i++)await imported('INV/X/'+String(i).padStart(3,'0'),100+i,100+i,C4);
  await imported('INV/X/SECRET',9999,9999,C4,F2);
  const seen=await report('invoices',{client_id:C4},'MANAGER');assert.equal(seen.total,125);assert.equal(seen.rows.length,50);assert.equal(seen.has_more,true);
  const out=await act('MANAGER',{action:'billing_report_export',report:'invoices',client_id:C4}),ws=await sheet(out),rows=[];ws.eachRow((r,n)=>{if(n>5)rows.push(r);});
  const total=rows.pop(),head=ws.getRow(5).values;assert.equal(rows.length,125);assert.equal(out.rows,125);const at=x=>head.indexOf(x);
  assert.equal(rows.reduce((s,r)=>s+r.getCell(at('Invoice total')).value,0),125*100+125*63);assert.equal(total.getCell(at('Invoice total')).value.result,seen.totals.total);
  assert.ok(rows[0].getCell(at('Invoice date')).value instanceof Date);assert.equal(typeof rows[0].getCell(at('Balance')).value,'number');
  assert.ok(!rows.some(r=>r.getCell(at('Invoice')).value==='INV/X/SECRET'));assert.match(ws.getRow(2).getCell(1).value,/Client: Fictional Eneo Schools/);
  assert.equal((await report('invoices',{client_id:C4})).total,126,'a Partner sees both firms');
  assert.equal((await act('MANAGER',{action:'billing_report_export',report:'invoices',client_id:C4,query:'INV/X/12'})).rows,6,'only what the filter shows');
 });
 await t.test('every report opens, and the figures agree with the client account',async()=>{
  const inv=await raise(5300);await act('MANAGER',receipt({amount:2000,allocations:[{kind:'invoice',id:inv,amount:2000}]}));
  for(const kind of ['invoices','outstanding','ageing','balances','receipts','credit_notes','firm_service','collections','unused_credit','withholding','recurring','unbilled']){const r=await report(kind);assert.ok(r.columns.length>4,kind);assert.ok((await act('PARTNER',{action:'billing_report_export',report:kind})).base64.length>1000,kind);}
  const one=(await report('invoices',{client_id:C})).rows.find(x=>x.id===inv);assert.deepEqual([one.total,one.paid,one.credited,one.balance,one.settlement],[5300,2000,0,3300,'Part paid']);
  const p=(await act('PARTNER',{action:'billing_client_account',client_id:C,firm_id:F})).position,b=(await report('balances',{client_id:C,firm_id:F})).rows[0];assert.deepEqual([b.open,b.unused_credit,b.net_due],[p.open,p.unused_credit,p.net_due]);
  const dash=await act('PARTNER',{action:'billing_dashboard'}),all=await report('outstanding');assert.equal(dash.open,all.totals.balance);assert.equal(dash.open_count,all.total);assert.equal(Math.round(dash.ageing.reduce((s,x)=>s+x.amount,0)*100),Math.round(dash.open*100));
 });
 await t.test('statements: open only, paid only, Excel and PDF from the same rows',async()=>{
  const base={action:'statement',client_id:C,firm_id:F,starts_on:'2026-01-01',ends_on:day},open=await act('PARTNER',{...base,view:'Open invoices'}),paid=await act('PARTNER',{...base,view:'Paid invoices'}),full=await act('PARTNER',base);
  assert.deepEqual(full.rows.map(r=>new Date(r.date).getTime()),full.rows.map(r=>new Date(r.date).getTime()).sort((x,y)=>x-y),'lines run in date order');assert.equal(open.closing,3300);assert.ok(open.rows.every(r=>r.balance>0)&&paid.rows.every(r=>r.balance<=0));assert.equal(open.net_after_advances,num(full.net_after_advances));
  const {default:_,...lib}=await import(require.resolve('pdf-lib',{paths:[process.cwd(),path.resolve(import.meta.dirname,'../supabase/functions/staff-workspace-v6')]}));setPdfLib(lib);
  for(const view of ['Detailed','Open invoices'])for(const output of ['pdf','xlsx']){const r=await act('PARTNER',{...base,view,output});assert.ok(r.base64.length>1000);assert.match(r.file_name,new RegExp(output+'$'));if(output==='pdf'&&process.env.PCL_KEEP_PDF)fs.writeFileSync(process.env.PCL_KEEP_PDF.replace('.pdf',view[0]+'.pdf'),Buffer.from(r.base64,'base64'));}
  const ws=await sheet(await act('PARTNER',{...base,output:'xlsx'}));assert.equal(ws.getRow(6).getCell(2).value,'B/F');
 });
 await t.test('debt collection: contact, promise, dispute and reminders stay on record',async()=>{
  const list=o=>act('MANAGER',{action:'billing_collections',query:'dunia',...o}),row=async()=>(await list()).rows[0],log=(o={})=>act('MANAGER',{action:'billing_follow_up_add',request_id:id(),client_id:C3,firm_id:F,kind:'Contact',on_date:day,channel:'Phone',response:'Will pay soon',...o});
  assert.equal((await row()).reminder_ready,true);
  const r=await act('MANAGER',{action:'billing_reminder_prepare',client_id:C3,firm_id:F});assert.match(r.body,/INV\/AGE\/31/);assert.ok(!r.body.includes('INV/AGE/0,'),'an invoice not yet due is left out');assert.ok(!r.body.includes('INV/AGE/91'),'a settled invoice is left out');
  assert.equal((await list()).rows[0].last_reminder_on,null,'preparing records nothing');
  const sent={action:'billing_follow_up_add',request_id:id(),client_id:C3,firm_id:F,kind:'Reminder',channel:'Email',message:r.body};const a=await act('MANAGER',sent),b=await act('MANAGER',sent);assert.equal(a.follow_up_id,b.follow_up_id,'one press, one record');
  assert.equal((await row()).reminder_ready,false,'no second reminder within a week');
  await assert.rejects(log({promise_amount:500}),/both the promised/);await log({promise_amount:500,promise_date:day,dispute:'Open',next_action:'Call the accountant',next_action_on:day});
  let x=await row();assert.deepEqual([x.disputed,num(x.promise_amount),x.next_action],[true,500,'Call the accountant']);assert.equal((await list({view:'disputed'})).total,1);
  const every=await list({view:'all'});for(const view of Object.keys(every.counts))assert.equal((await list({view})).total,every.counts[view],view);
  assert.equal((await list({view:'all',export:true})).file.rows,every.total);await assert.rejects(()=>list({view:'x'}),/valid option/);for(const sort of ['overdue','oldest','action','client'])assert.equal((await list({view:'all',sort})).total,every.total);
  await log({dispute:'Resolved'});x=await row();assert.equal(x.disputed,false);assert.equal(num(x.promise_amount),500);
  await act('MANAGER',{action:'billing_follow_up_add',request_id:id(),client_id:C3,firm_id:F,kind:'Assignment',collector_id:actors.SUPERVISOR.staff_id});assert.equal((await row()).collector_name,'Fictional SUPERVISOR');
  assert.equal((await act('MANAGER',{action:'billing_follow_ups',client_id:C3,firm_id:F})).entries.length,4);
  await assert.rejects(as('MANAGER',()=>tx`update erp_private.billing_follow_ups set response='changed'`),/./);
  await assert.rejects(act('MANAGER',{action:'billing_reminder_prepare',client_id:C2,firm_id:F}),/Nothing is overdue/);
  await assert.rejects(act('MANAGER',{action:'billing_follow_ups',client_id:C3,firm_id:F2}),/not available/);
 });
 const fix=(o,role='MANAGER')=>act(role,{action:'billing_prior_correct',request_id:id(),client_id:C2,firm_id:F,date:'2026-09-20',evidence_type:'Bank transfer reference',evidence_reference:'FICT-HIST-'+(++n),reason:why,...o});
 const yes=q=>act('PARTNER',{action:'billing_request_decide',approval_id:q.approval_id,decision:'Approve'}),look=(cutoff_date=day)=>act('MANAGER',{action:'billing_prior_compare',client_id:C2,firm_id:F,cutoff_date});
 await t.test('05 an invoice from the old system is counted once, takes a payment and starts no tax record',async()=>{
  const tax=async()=>num((await tx`select count(*) n from erp_private.invoice_etims`)[0].n),before=await tax(),add={step:'invoice',reference:'ACL/00344',total:5300,owed:5300,due_date:'2026-10-01'};
  const q=await fix(add);assert.equal(q.requested,true);assert.equal((await look()).invoices.length,0,'asking adds nothing');await yes(q);
  await assert.rejects(fix({...add,reference:'acl/00344'}),/counted once/);const [doc]=(await look()).invoices;assert.equal(doc.owed,5300);
  await act('MANAGER',receipt({client_id:C2,amount:300,allocations:[{kind:'previous',id:doc.doc_id,amount:300}]}));assert.equal(await owed(doc.doc_id),5000);assert.equal(await tax(),before);
  await assert.rejects(fix({step:'cancel',doc_id:doc.doc_id}),/Reverse it first/);
 });
 await t.test('evidence: a historical payment of 3,000 leaves 2,300 with any one kind of evidence',async()=>{
  for(const [k,type] of ['M-Pesa reference','Cheque number','Bank transfer reference','Cash receipt number'].entries()){const doc=await imported('INV/HIST/'+k,5300,5300,C2),e={step:'payment',doc_id:doc,amount:3000,method:'Bank',evidence_type:type,evidence_reference:'00012'+k};
   await assert.rejects(fix({...e,evidence_reference:' '}),/Enter the/);assert.equal(await owed(doc),5300);await yes(await fix(e));assert.equal(await owed(doc),2300);
   assert.equal((await tx`select reference from erp_private.prior_billing_adjustments where doc_id=${doc}`)[0].reference,'00012'+k);await assert.rejects(fix({...e,amount:2301}),/still owed|/);
   assert.equal((await fix({...e,amount:100})).saved,false,'the same evidence again is flagged');}
  const r=(await report('invoices',{client_id:C2,firm_id:F})).rows.find(x=>x.reference==='INV/HIST/0');assert.deepEqual([r.paid,r.balance,r.settlement],[3000,2300,'Part paid']);
 });
 await t.test('correct, cancel and move, then the statement, account and report still agree',async()=>{
  const a=await imported('INV/FIX/1',1000,1000,C2),b=await imported('INV/FIX/2',700,700,C2),c=await imported('INV/FIX/3',400,400,C2);
  await yes(await fix({step:'amounts',doc_id:a,total:900,owed:900}));assert.equal(await owed(a),900);await yes(await fix({step:'credit',doc_id:a,amount:100,reference:'CN/9'}));assert.equal(await owed(a),800);
  await yes(await fix({step:'cancel',doc_id:b}));await yes(await fix({step:'move',doc_id:c,to_client_id:C4}));await assert.rejects(fix({step:'cancel',doc_id:b}),/already cancelled/);
  await yes(await fix({step:'advance',reference:'OLD-RCT-1',amount:250,method:'Bank'}));
  const facts=(await report('invoices',{client_id:C2,firm_id:F})).rows;assert.ok(!facts.some(x=>['INV/FIX/2','INV/FIX/3'].includes(x.reference)));assert.deepEqual([facts.find(x=>x.id===a).credited,facts.find(x=>x.id===a).settlement],[100,'Part credited']);
  assert.equal((await report('invoices',{client_id:C4,firm_id:F,query:'INV/FIX/3'})).rows[0].balance,400);
  for(const client of [C2,C4]){const acc=(await act('PARTNER',{action:'billing_client_account',client_id:client,firm_id:F})).position,st=await act('PARTNER',{action:'statement',client_id:client,firm_id:F,starts_on:'2026-01-01',ends_on:day}),bal=(await report('balances',{client_id:client,firm_id:F})).rows[0];assert.equal(num(st.net_after_advances),acc.net_due);assert.equal(bal.net_due,acc.net_due);}
  await assert.rejects(as('PARTNER',()=>tx`update erp_private.prior_billing_adjustments set owed_change=0`),/./);
  await assert.rejects(as('PARTNER',()=>tx`insert into erp_private.prior_billing_adjustments(approval_id,doc_id,client_id,firm_id,kind,effective_date,reference,owed_change,evidence_type,reason,created_by) values(${id()},${a},${C2},${F},'Cancelled','2026-09-01','X',-1,'Cheque number',${why},${actors.PARTNER.staff_id})`),/permission denied|row-level/);
 });
 await t.test('reconcile once, lock, and reopen only with approval',async()=>{
  const c=await look(),lines=c.invoices.map(x=>({doc_id:x.doc_id,original:x.balance_at})),send=(o={})=>act('MANAGER',{action:'billing_prior_reconcile',request_id:id(),client_id:C2,firm_id:F,cutoff_date:day,lines,reason:why,...o});
  await assert.rejects(send({lines:lines.slice(1)}),/Enter the old-system balance/);await assert.rejects(send({lines:[{...lines[0],original:1},...lines.slice(1)]}),/still differ/);
  await yes(await send());const l=await look();assert.equal(l.locked,true);assert.equal(l.reconciliations[0].prepared_by_name,'Fictional MANAGER');assert.equal(l.reconciliations[0].approved_by_name,'Fictional PARTNER');
  await assert.rejects(send(),/locked/);await assert.rejects(fix({step:'payment',doc_id:lines[0].doc_id,amount:1,method:'Bank'}),/locked/);
  assert.equal((await act('MANAGER',{action:'billing_prior_accounts',show:'Locked'})).total,1);
  await yes(await act('MANAGER',{action:'billing_prior_reopen',request_id:id(),client_id:C2,firm_id:F,reason:why}));assert.equal((await look()).locked,false);
 });
 await t.test('08 a schedule makes one draft for a period, missed periods are flagged, and only posting changes the balance',async()=>{
  const P=id();await db.exec('set session_replication_role=replica');await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,service_code,project_name,status) values(${P},${C},${F},${service},'Fictional monthly work','Active')`;
  await tx`insert into erp_private.recurring_fee_schedules(project_id,service_code,frequency,amount_ex_vat,vat_rate,description,starts_on,status,created_by,updated_by) values(${P},${service},'Monthly',1000,16,'Fictional monthly fee',${day.slice(0,8)+'01'},'Active',${actors.PARTNER.staff_id},${actors.PARTNER.staff_id})`;await db.exec('set session_replication_role=origin');
  const [s]=await tx`select fee_schedule_id from erp_private.recurring_fee_schedules where project_id=${P}`,open=async()=>(await act('PARTNER',{action:'billing_client_account',client_id:C,firm_id:F})).position.open,before=await open();
  assert.equal((await report('recurring',{client_id:C})).total,1);assert.equal((await act('PARTNER',{action:'fee_schedule_generate_due',fee_schedule_id:s.fee_schedule_id})).generated,1);assert.equal((await act('PARTNER',{action:'fee_schedule_generate_due',fee_schedule_id:s.fee_schedule_id})).generated,0);
  assert.equal((await tx`select 1 from erp_private.invoices where recurring_fee_schedule_id=${s.fee_schedule_id}`).length,1);assert.equal((await report('recurring',{client_id:C})).total,0);assert.equal(await open(),before,'a draft is not a debt');
 });
 await t.test('receiving accounts: a Partner lists them, then every receipt names one',async()=>{
  await assert.rejects(act('MANAGER',{action:'billing_account_add',firm_id:F,label:'Fictional bank'}),/Only a Partner/);const x=await act('PARTNER',{action:'billing_account_add',firm_id:F,label:'Fictional bank current'});
  await assert.rejects(act('MANAGER',receipt({amount:10})),/Choose the account/);assert.equal((await act('MANAGER',receipt({amount:10,receiving_account_id:x.account_id}))).receipt.receiving_account,'Fictional bank current');
  await act('PARTNER',{action:'billing_account_state',account_id:x.account_id,is_active:false});assert.equal((await act('MANAGER',{action:'billing_settings'})).firms.length,1);
 });
 await t.test('rights: each step belongs to Finance & Billing and has one right of its own',()=>{
  for(const [action,right] of [['billing_report','billingreport.view'],['billing_report_export','billingreport.export'],['billing_dashboard','billingreport.view'],['billing_collections','collection.view'],['billing_follow_up_add','collection.create'],['billing_prior_compare','priorbilling.view'],['billing_prior_correct','priorbilling.create'],['billing_settings','billingsetup.view'],['billing_account_add','billingsetup.edit']]){assert.equal(areaForStaffAction(action),'billing_wip',action);assert.ok(rightsForRequest({action}).includes(right),action+' '+rightsForRequest({action}));}
 });
});
