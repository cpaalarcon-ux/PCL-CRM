// Billing a recoverable cost: an approved billable cost is listed as unbilled, rides on one invoice as a Disbursement line, and is released when the line goes or the invoice is voided.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {pettyCashAction}=await import('../supabase/functions/staff-workspace-v12/petty-cash-actions.ts');
const {areaForStaffAction}=await import('../supabase/functions/staff-workspace-v12/staff-access-control.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const act=(role,p)=>as(role,a=>pettyCashAction(tx,a,p));
test('petty cash actions are in the billing area',()=>{for(const a of ['invoice_unbilled_costs'])assert.equal(areaForStaffAction(a),'billing_wip',a);});
test('recoverable costs on invoices',async t=>{
 const boot=fs.readFileSync(path.join(root,'tests/client_lifecycle.test.mjs'),'utf8').split('\n').find(l=>l.includes('create role anon'));
 await eval('(async()=>{'+boot+'})()');
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'PCQA','Fictional petty cash firm')`;
 for(const role of ['PARTNER','MANAGER','MANAGER2','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace(/\d+$/,''),full_name:'Fictional '+role};
  await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${'PC'+role},${'pc-'+role.toLowerCase()},${a.full_name},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;
  await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},${role==='ASSISTANT'?'Assigned':'Firm'})`;}
 const C=id();await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'UAT Fictional Petty Client',${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 const end=new Date(Date.now()+200*86400000).toISOString().slice(0,10);
 await as('PARTNER',()=>tx`select erp_private.staff_right_grant(${actors.MANAGER.staff_id}::uuid,'FINANCE','Fictional reason: keeps the firm cash records',${end}::date)`);
 const today=new Date().toISOString().slice(0,10);
 const exp=(role,o)=>act(role,{action:'firm_expense_add',request_id:id(),firm_id:F,expense_date:today,category:'Transport',description:'Fictional transport to client',payment_method:'Petty cash',...o});
 const P=id();await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional billing project','TAX-COMP',${actors.MANAGER.staff_id})`;
 const bank=(o)=>exp('MANAGER',{payment_method:'Bank transfer',payment_reference:'TRF 1',client_id:C,billable:true,...o});
 const approve=async x=>act('PARTNER',{action:'firm_expense_decide',expense_id:x,decision:'Approve'});
 const e1=(await bank({amount:5000,description:'Fictional court search fee'})).expense_id,e2=(await bank({amount:1200,description:'Fictional courier'})).expense_id,e3=(await bank({amount:700,description:'Not recoverable',billable:false})).expense_id;
 assert.equal((await act('MANAGER',{action:'invoice_unbilled_costs',client_id:C})).costs.length,0,'a cost waits for approval first');
 await approve(e1);await approve(e2);await approve(e3);
 assert.deepEqual((await act('MANAGER',{action:'invoice_unbilled_costs',client_id:C})).costs.map(c=>c.expense_id).sort(),[e1,e2].sort(),'approved and billable only');
 const inv=(lines,extra={})=>{const net=lines.reduce((s,l)=>s+l.net,0),vat=lines.reduce((s,l)=>s+l.vat,0);return as('PARTNER',()=>tx`insert into erp_private.invoices(request_id,project_id,client_id,firm_id,description,invoice_date,due_date,lines,net_amount,vat_amount,created_by) values(${id()},${P},${C},${F},'Fictional invoice','2026-11-01','2026-11-15',${tx.json(lines)}::jsonb,${net},${vat},${actors.PARTNER.staff_id}) returning invoice_id`);};
 const fee={description:'Fee',line_type:'Fee',quantity:1,unit_price:1000,vat_rate:16,net:1000,vat:160,total:1160};
 const cost=(e,amt)=>({description:'Cost',line_type:'Disbursement',quantity:1,unit_price:amt,vat_rate:0,net:amt,vat:0,total:amt,expense_id:e});
 await assert.rejects(()=>inv([fee,cost(e1,4000)]),/exactly its recorded amount/);
 await assert.rejects(()=>inv([fee,cost(e3,700)]),/not an approved recoverable cost/);
 await assert.rejects(()=>inv([fee,cost(e1,5000),cost(e1,5000)]),/twice/);
 const [{invoice_id:I1}]=await inv([fee,cost(e1,5000)]);
 const billed=async()=>Object.fromEntries((await tx`select expense_id,billed_invoice_id from erp_private.firm_expenses where expense_id in (${e1},${e2})`).map(r=>[r.expense_id,r.billed_invoice_id]));
 assert.equal((await billed())[e1],I1);assert.equal((await billed())[e2],null);
 assert.deepEqual((await act('MANAGER',{action:'invoice_unbilled_costs',client_id:C})).costs.map(c=>c.expense_id),[e2],'a billed cost is no longer listed');
 await assert.rejects(()=>inv([fee,cost(e1,5000)]),/already billed on another invoice/);
 await assert.rejects(()=>act('PARTNER',{action:'firm_expense_reverse',expense_id:e1,reason:'Fictional: wrong cost entered'}),/on an invoice/);
 await as('PARTNER',()=>tx`update erp_private.invoices set lines=${tx.json([fee])}::jsonb,net_amount=1000,vat_amount=160 where invoice_id=${I1}`);
 assert.equal((await billed())[e1],null,'removing the line releases the cost');
 await as('PARTNER',()=>tx`update erp_private.invoices set lines=${tx.json([fee,cost(e2,1200)])}::jsonb,net_amount=2200,vat_amount=160 where invoice_id=${I1}`);
 assert.equal((await billed())[e2],I1);
 await as('PARTNER',()=>tx`update erp_private.invoices set status='Void',void_reason='Fictional correction' where invoice_id=${I1}`);
 assert.equal((await billed())[e2],null,'voiding the invoice releases the cost');
});
test('invoice lines carry expense_id only on Disbursement lines, and the invoice form offers the unbilled costs',async()=>{
 const {invoiceLines}=await import('../supabase/functions/staff-workspace-v12/suite-rules.mjs');
 const e=id(),l=invoiceLines([{description:'Cost',line_type:'Disbursement',quantity:1,unit_price:500,expense_id:e}]);
 assert.equal(l[0].expense_id,e);assert.equal(l[0].vat,0);
 assert.throws(()=>invoiceLines([{description:'Fee',line_type:'Fee',quantity:1,unit_price:500,expense_id:e}]),/Disbursement/);
 const suite=['staff-suite.mjs','staff-invoice-form.mjs'].map(f=>fs.readFileSync(path.join(root,f),'utf8')).join('\n');
 assert.match(suite,/button\('add-unbilled-costs'/);assert.match(suite,/action:'invoice_unbilled_costs'/);assert.match(suite,/data-line="expense_id"/);
 assert.match(fs.readFileSync(path.join(root,'staff-pilot.mjs'),'utf8'),/staff-suite\.mjs\?[^'"]*&costs=1/);
});
