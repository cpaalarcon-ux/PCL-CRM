// Petty cash: float balance, costs that need a different approver, imprest top-up that cannot be claimed twice, client-paid costs, counts.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {pettyCashAction}=await import('../supabase/functions/staff-workspace-v12/petty-cash-actions.ts');
const {areaForStaffAction}=await import('../supabase/functions/staff-workspace-v12/staff-access-control.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const act=(role,p)=>as(role,a=>pettyCashAction(tx,a,p));
test('petty cash actions are in the billing area',()=>{for(const a of ['petty_cash_overview','petty_cash_float_open','firm_expense_add','firm_expense_decide','petty_cash_topup_request','petty_cash_topup_decide','petty_cash_count_add','firm_expense_reverse','petty_cash_float_close'])assert.equal(areaForStaffAction(a),'billing_wip',a);});
test('petty cash: float balance, approvals, top-up and client-paid costs',async t=>{
 t.after(()=>db.close());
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
 const ov=async(role='PARTNER')=>act(role,{action:'petty_cash_overview'});

 // 1. Only a Manager or Partner opens a float. The balance starts at the float amount.
 await assert.rejects(()=>act('ASSISTANT',{action:'petty_cash_float_open',firm_id:F,custodian_id:actors.ASSISTANT.staff_id,name:'Reception float',float_amount:50000,funding_reference:'CHQ 0001'}),/Manager or Partner/);
 const fl=(await act('MANAGER',{action:'petty_cash_float_open',firm_id:F,custodian_id:actors.MANAGER.staff_id,name:'Main office float',float_amount:50000,funding_reference:'CHQ 0001'})).float_id;
 await assert.rejects(()=>act('MANAGER2',{action:'petty_cash_float_open',firm_id:F,custodian_id:actors.MANAGER.staff_id,name:'Second float',float_amount:1000,funding_reference:'CHQ 0002'}),/unique|duplicate/i);
 let o=await ov();assert.equal(Number(o.floats[0].balance),50000);assert.equal(Number(o.floats[0].unreplenished),0);

 // 2. A cost waits for approval and does not move the balance until approved. A different person approves.
 const e1=(await exp('MANAGER',{client_id:C,amount:20000,billable:true,description:'Fictional KRA search and transport',float_id:fl})).expense_id;
 assert.equal(Number((await ov()).floats[0].balance),50000);
 await assert.rejects(()=>act('MANAGER',{action:'firm_expense_decide',expense_id:e1,decision:'Approve'}),/Only a Partner/);
 await assert.rejects(()=>act('MANAGER',{action:'firm_expense_decide',expense_id:e1,decision:'Approve',override_reason:'long enough reason here'}),/Only a Partner/,'a Manager cannot approve or override');
 assert.equal((await act('PARTNER',{action:'firm_expense_decide',expense_id:e1,decision:'Approve'})).status,'Approved');
 o=await ov();assert.equal(Number(o.floats[0].balance),30000);assert.equal(Number(o.floats[0].unreplenished),20000);assert.equal(o.unbilled_count,1);assert.equal(o.unbilled_total,20000);

 // 3. No overspend.
 await assert.rejects(()=>exp('MANAGER',{amount:30000.01,float_id:fl}),/Insufficient petty cash. Balance is 30000/);
 // A cost may not be edited after it is recorded, or deleted.
 await assert.rejects(()=>db.exec(`update erp_private.firm_expenses set amount=1 where expense_id='${e1}'`),/not edited/);
 await assert.rejects(()=>db.exec(`delete from erp_private.firm_expenses where expense_id='${e1}'`));

 // 4. Top-up: exactly the approved costs not yet covered; a different person approves; the balance returns to the float amount.
 const tu=(await act('MANAGER',{action:'petty_cash_topup_request',request_id:id(),float_id:fl})).topup_id;
 o=await ov();assert.equal(Number(o.topups[0].amount),20000);assert.equal(o.floats[0].open_topup_id,tu);
 await assert.rejects(()=>act('MANAGER',{action:'petty_cash_topup_request',request_id:id(),float_id:fl}),/Nothing to replenish|unique|duplicate/i);
 await assert.rejects(()=>act('MANAGER',{action:'petty_cash_topup_decide',topup_id:tu,decision:'Approve',funding_reference:'CHQ 0003'}),/Only a Partner/);
 await assert.rejects(()=>act('PARTNER',{action:'petty_cash_topup_decide',topup_id:tu,decision:'Approve'}),/reference/);
 assert.equal((await act('PARTNER',{action:'petty_cash_topup_decide',topup_id:tu,decision:'Approve',funding_reference:'CHQ 0003'})).status,'Approved');
 o=await ov();assert.equal(Number(o.floats[0].balance),50000);assert.equal(Number(o.floats[0].unreplenished),0);
 // The covered cost cannot be claimed twice or reversed.
 await assert.rejects(()=>act('MANAGER',{action:'petty_cash_topup_request',request_id:id(),float_id:fl}),/Nothing to replenish/);
 await assert.rejects(()=>act('PARTNER',{action:'firm_expense_reverse',expense_id:e1,reason:'Fictional reversal attempt'}),/already covered/);

 // 5. Reverse an uncovered cost; a rejected top-up releases its costs.
 const e2=(await exp('MANAGER',{amount:5000,float_id:fl})).expense_id;await act('PARTNER',{action:'firm_expense_decide',expense_id:e2,decision:'Approve'});
 await assert.rejects(()=>act('MANAGER',{action:'firm_expense_reverse',expense_id:e2,reason:'short'}),/at least 10/);
 await act('MANAGER',{action:'firm_expense_reverse',expense_id:e2,reason:'Fictional: entered twice by mistake'});assert.equal(Number((await ov()).floats[0].balance),50000);
 const e3=(await exp('MANAGER',{amount:7000,float_id:fl})).expense_id;await act('PARTNER',{action:'firm_expense_decide',expense_id:e3,decision:'Approve'});
 const tu2=(await act('MANAGER',{action:'petty_cash_topup_request',request_id:id(),float_id:fl})).topup_id;
 await assert.rejects(()=>act('PARTNER',{action:'petty_cash_topup_decide',topup_id:tu2,decision:'Reject',note:'short'}),/at least 10/);
 await act('PARTNER',{action:'petty_cash_topup_decide',topup_id:tu2,decision:'Reject',note:'Fictional: receipts not attached'});
 assert.equal(Number((await ov()).floats[0].unreplenished),7000,'a rejected top-up frees its costs');

 // 6. Partner's own cost: a written reason is audited. Other payment methods never touch the float.
 const e4=(await exp('PARTNER',{amount:1000,float_id:fl})).expense_id;
 await assert.rejects(()=>act('PARTNER',{action:'firm_expense_decide',expense_id:e4,decision:'Approve'}),/written reason/);
 await act('PARTNER',{action:'firm_expense_decide',expense_id:e4,decision:'Approve',override_reason:'Fictional: sole Partner on duty today'});
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action='PETTY_CASH_SELF_REVIEW_OVERRIDE'`)[0].n,1);
 const before=Number((await ov()).floats[0].balance);
 await assert.rejects(()=>exp('MANAGER',{payment_method:'Bank transfer',amount:9000}),/payment_reference|check/i);
 const b1=(await exp('MANAGER',{payment_method:'Bank transfer',payment_reference:'TRF 77',amount:9000,client_id:C,billable:true})).expense_id;await act('PARTNER',{action:'firm_expense_decide',expense_id:b1,decision:'Approve'});
 const d1=(await exp('MANAGER',{payment_method:'Client paid directly',amount:3500,client_id:C})).expense_id;await act('PARTNER',{action:'firm_expense_decide',expense_id:d1,decision:'Approve'});
 await assert.rejects(()=>exp('MANAGER',{payment_method:'Client paid directly',amount:100,client_id:C,billable:true}),/not recharged/);
 assert.equal(Number((await ov()).floats[0].balance),before,'bank and client-paid costs do not touch the float');
 o=await ov();assert.equal(o.unbilled_count,2,'the petty cash cost of 20,000 and the bank cost of 9,000 are unbilled; the client-paid one is not');

 // The list of every cost: views, search, order, pages and the Excel file, with the same access as the page.
 const list=(role,p={})=>act(role,{action:'petty_cash_costs',...p});let l=await list('PARTNER');
 assert.equal(l.total,6);assert.deepEqual(l.views,{all:6,waiting:0,approved:5,rejected:0,reversed:1,recharge:2});assert.match(l.rows[0].prepared,/^Fictional · /);
 assert.deepEqual((await list('PARTNER',{view:'recharge',sort:'amount'})).rows.map(x=>Number(x.amount)),[20000,9000]);assert.equal((await list('PARTNER',{query:'trf 77'})).total,1);assert.equal((await list('PARTNER',{category:'Stationery and printing'})).total,0);
 await assert.rejects(()=>list('PARTNER',{view:'mine'}));await assert.rejects(()=>list('PARTNER',{from:'2027-02-01',to:'2027-01-01'}),/first date/);
 assert.equal((await list('MANAGER')).total,6);assert.equal((await list('ASSISTANT')).total,0,'an Assistant who holds no float sees no cost');
 const file=(await list('PARTNER',{view:'approved',export:true})).file;assert.equal(file.rows,5);assert.ok(file.base64.length>1000);

 // 7. Counts need an explanation for a difference. Closing needs every cost covered.
 await assert.rejects(()=>act('MANAGER',{action:'petty_cash_count_add',float_id:fl,counted_amount:41000,note:'x'}),/check|note/i);
 await act('MANAGER',{action:'petty_cash_count_add',float_id:fl,counted_amount:Number(before),note:''});
 await assert.rejects(()=>act('PARTNER',{action:'petty_cash_float_close',float_id:fl,note:'Fictional: closing the float'}),/Replenish|Decide/);
 // Reads are limited: an Assistant who is not the custodian sees nothing.
 await assert.rejects(()=>act('ASSISTANT',{action:'firm_expense_decide',expense_id:e4,decision:'Approve'}),/Only a Partner/);
 assert.equal((await act('ASSISTANT',{action:'petty_cash_overview'})).floats.length,0);
});
