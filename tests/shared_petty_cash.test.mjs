// One cash box shared by the firms: the paper example, no firm below zero, who may approve, counts and handovers, locks, and what firms owe each other.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {pettyCashAction,custodianMayUse,CUSTODIAN_ACTIONS,addDays}=await import('../supabase/functions/staff-workspace-v12/petty-cash-actions.ts');
const {areaForStaffAction}=await import('../supabase/functions/staff-workspace-v12/staff-access-control.mjs');
const {ACTION_RIGHTS}=await import('../staff-action-rights.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),A=id(),P=id(),C=id(),X=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const act=(role,action,p={})=>as(role,a=>pettyCashAction(tx,a,{action:'petty_cash_'+action,request_id:id(),...p}));
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date()),on=n=>addDays(today,n);

test('every cash box step is in the billing area and has an access right',()=>{
 const src=fs.readFileSync(root+'/supabase/functions/staff-workspace-v12/petty-cash-actions.ts','utf8'),all=[...new Set([...src.matchAll(/'(petty_cash_box_[a-z_]+)'/g)].map(m=>m[1]))].filter(a=>a!=='petty_cash_box_');
 const rights=JSON.stringify(ACTION_RIGHTS);assert.ok(all.length>=11);for(const a of all){assert.equal(areaForStaffAction(a),'billing_wip',a);assert.ok(rights.includes(`"${a}"`),a);}
 for(const a of ['petty_cash_box_decide','petty_cash_box_reverse','petty_cash_box_open','petty_cash_box_lock','petty_cash_box_settle','petty_cash_box_review'])assert.ok(!CUSTODIAN_ACTIONS.includes(a),a);
});
test('shared cash box',async t=>{
 t.after(()=>db.close());
 const boot=fs.readFileSync(path.join(root,'tests/client_lifecycle.test.mjs'),'utf8').split('\n').find(l=>l.includes('create role anon'));await eval('(async()=>{'+boot+'})()');
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${A},'QACPA','Fictional firm A'),(${P},'QPCL','Fictional firm P'),(${C},'QACL','Fictional firm C'),(${X},'QOTH','Fictional firm X')`;
 for(const role of ['PARTNER','PARTNER2','MANAGER','ASSISTANT','ASSISTANT2','ASSISTANT3']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace(/\d+$/,'')};
  await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${'PB'+role},${'pb-'+role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2030-12-31','Active',now()-interval '1 day')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;
  for(const f of role==='ASSISTANT3'?[X]:[A,P,C])await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${f},${role.startsWith('ASSISTANT')?'Assigned':'Firm'})`;}
 const S=r=>actors[r].staff_id,opening={office:'Fictional Nairobi',custodian_id:S('ASSISTANT'),deputy_id:S('ASSISTANT2'),counted_amount:25000,funding_reference:'CHQ 100',shares:[{firm_id:A,amount:15000},{firm_id:P,amount:10000},{firm_id:C,amount:0}]};

 // 1. Opening: a Partner who will not hold it, the shares equal the cash counted, and the holder has access to every firm.
 await assert.rejects(act('MANAGER','box_open',opening),/A Partner opens/);await assert.rejects(act('PARTNER','box_open',{...opening,custodian_id:S('PARTNER')}),/other than yourself/);
 await assert.rejects(act('PARTNER','box_open',{...opening,counted_amount:24000}),/must be equal/);await assert.rejects(act('PARTNER','box_open',{...opening,deputy_id:S('ASSISTANT3')}),/has no access to/);
 await assert.rejects(act('PARTNER','box_open',{...opening,shares:[{firm_id:A,amount:5000},{firm_id:A,amount:20000}]}),/each firm once/);
 const box=(await act('PARTNER','box_open',opening)).box_id;await assert.rejects(act('PARTNER','box_open',opening),/petty_cash_boxes_office/);
 const view=async(role='PARTNER')=>act(role,'overview'),b=async(role='PARTNER')=>(await view(role)).boxes.find(x=>x.box_id===box),left=async f=>{const r=(await b()).firms.find(x=>x.firm_id===f);return r.balance-r.waiting;};
 const pay=(role,o={})=>act(role,'box_pay',{box_id:box,expense_date:today,category:'Transport',description:'Fictional taxi to KRA',payee:'Fictional driver',voucher:'V'+id().slice(0,6),total:1000,parts:[{fund_firm_id:A,benefit_firm_id:C,amount:1000}],...o}).then(r=>r.voucher_id);
 const decide=(role,v,o={})=>act(role,'box_decide',{voucher_id:v,decision:'Approve',...o});

 // 2. The paper example: 25,000 less 2,000 for its own stationery and 1,000 paid by A for C.
 const own=await pay('ASSISTANT',{category:'Stationery and printing',voucher:'R-1',total:2000,parts:[{fund_firm_id:P,benefit_firm_id:P,amount:2000}]}),cross=await pay('ASSISTANT',{voucher:'R-2'});
 assert.equal(Number((await b()).cash),22000,'cash left the box before approval');assert.deepEqual((await view()).between,[]);
 await decide('PARTNER',own);await decide('PARTNER',cross);
 assert.deepEqual([Number((await b()).cash),await left(A),await left(P)],[22000,14000,8000]);
 const owes=async()=>(await view()).between.map(x=>[x.debtor_code,x.creditor_code,Number(x.owed)]);assert.deepEqual(await owes(),[['QACL','QACPA',1000]]);

 // 3. Nothing is assumed, and no firm goes below zero even while payouts wait.
 await assert.rejects(pay('ASSISTANT',{parts:[{fund_firm_id:C,benefit_firm_id:C,amount:1000}]}),/no cash in this box/);await assert.rejects(pay('ASSISTANT',{parts:[{fund_firm_id:A,benefit_firm_id:X,amount:1000}]}),/firm that benefits from the list/);
 await assert.rejects(pay('ASSISTANT',{voucher:' r-1 '}),/already recorded/);await assert.rejects(pay('ASSISTANT',{voucher:''}));await assert.rejects(pay('ASSISTANT',{total:900}),/must be equal/);
 const big=await pay('ASSISTANT',{total:7000,parts:[{fund_firm_id:P,benefit_firm_id:P,amount:7000}]});await assert.rejects(pay('ASSISTANT',{total:2000,parts:[{fund_firm_id:P,benefit_firm_id:P,amount:2000}]}),/1,000\.00 is left/);
 await act('PARTNER','box_decide',{voucher_id:big,decision:'Reject',note:'Not a firm cost at all'});assert.equal(await left(P),8000);
 const split=await pay('ASSISTANT',{total:900,split_basis:'Equal thirds of the water bill',parts:[{fund_firm_id:A,benefit_firm_id:A,amount:300},{fund_firm_id:A,benefit_firm_id:C,amount:300},{fund_firm_id:P,benefit_firm_id:P,amount:300}]});
 await assert.rejects(pay('ASSISTANT',{total:600,parts:[{fund_firm_id:A,benefit_firm_id:A,amount:300},{fund_firm_id:P,benefit_firm_id:P,amount:300}]}),/how the cost was split/);
 await assert.rejects(act('ASSISTANT','overview').then(()=>pettyCashCost('ASSISTANT')),/shared cash box/);
 async function pettyCashCost(role){const fl=(await b()).firms.find(x=>x.firm_id===A).float_id;return as(role,a=>pettyCashAction(tx,a,{action:'firm_expense_add',request_id:id(),firm_id:A,float_id:fl,payment_method:'Petty cash',category:'Transport',description:'Fictional taxi',amount:5,expense_date:today}));}

 // 4. Approval: a Partner only, never the custodian, never the person who recorded it.
 await assert.rejects(decide('ASSISTANT',split));await assert.rejects(decide('MANAGER',split),/Partner/);
 const byPartner=await pay('PARTNER');await assert.rejects(decide('PARTNER',byPartner,{override_reason:'Nobody else was in the office'}),/Another Partner/);await decide('PARTNER2',byPartner);
 assert.equal(await decide('PARTNER',split).then(r=>r.status),'Approved');assert.deepEqual(await owes(),[['QACL','QACPA',2300]]);
 await act('MANAGER','box_reverse',{voucher_id:byPartner,reason:'The taxi was never taken'});assert.deepEqual(await owes(),[['QACL','QACPA',1300]]);

 // 5. Firms settle between themselves; a wrong entry is reversed.
 await assert.rejects(act('MANAGER','box_settle',{debtor_firm_id:C,creditor_firm_id:A,amount:300,settled_on:today,reference:'EFT 1'}),/Partner/);await assert.rejects(act('PARTNER','box_settle',{debtor_firm_id:C,creditor_firm_id:A,amount:1301,settled_on:today,reference:'EFT 1'}),/Only 1,300\.00 is owed/);
 const st=(await act('PARTNER','box_settle',{debtor_firm_id:C,creditor_firm_id:A,amount:1300,settled_on:today,reference:'EFT 1'})).settlement_id;assert.deepEqual(await owes(),[['QACL','QACPA',0]]);
 await act('PARTNER','box_settle_reverse',{settlement_id:st,reason:'Paid from the wrong account'});assert.deepEqual(await owes(),[['QACL','QACPA',1300]]);

 // 6. Counts: a difference is explained, then looked into by somebody else. One share cannot be counted alone.
 const should=Number((await b()).cash);assert.equal(should,21100);
 await assert.rejects(act('ASSISTANT','box_count',{box_id:box,counted_amount:21000}),/Explain the difference/);const c=(await act('ASSISTANT','box_count',{box_id:box,counted_amount:21000,note:'One note of 100 is missing'})).count_id;
 await assert.rejects(act('ASSISTANT','box_review',{count_id:c,note:'Looked for it everywhere'}),/Manager or Partner/);await assert.rejects(act('PARTNER','box_lock',{box_id:box,through:on(-1)}),/not been looked into/);
 await act('MANAGER','box_review',{count_id:c,note:'Found under the tray and put back'});
 const fl=(await b()).firms.find(x=>x.firm_id===A).float_id;await assert.rejects(act('ASSISTANT','count_add',{float_id:fl,counted_amount:1,note:'Fictional one share count'}),/whole cash box/);

 // 7. Handover: both people count the same cash, both are on record, and no payout is made in between.
 const may=(role,action)=>as(role,a=>custodianMayUse(tx,a,action,[]));assert.equal(await may('ASSISTANT2','petty_cash_overview'),false);
 await assert.rejects(act('ASSISTANT','box_count',{box_id:box,counted_amount:should,hand_to:S('ASSISTANT3')}),/to the deputy/);
 const h=(await act('ASSISTANT','box_count',{box_id:box,counted_amount:should,hand_to:S('ASSISTANT2')})).count_id;assert.equal(await may('ASSISTANT2','petty_cash_box_receive'),true);assert.equal((await b('ASSISTANT2')).role,'Receiver');
 await assert.rejects(pay('ASSISTANT'),/being handed over/);await assert.rejects(act('MANAGER','box_receive',{count_id:h,counted_amount:should}),/Only the person taking over/);await assert.rejects(act('ASSISTANT2','box_receive',{count_id:h,counted_amount:should-50}),/Count again together/);
 await act('ASSISTANT2','box_receive',{count_id:h,counted_amount:should});const after=await b('ASSISTANT2');assert.deepEqual([after.role,after.custodian_id,after.deputy_id],['Custodian',S('ASSISTANT2'),S('ASSISTANT')]);
 assert.deepEqual((await view('ASSISTANT')).boxes,[]);await assert.rejects(pay('ASSISTANT'),/not available/);assert.equal(await may('ASSISTANT','petty_cash_overview'),false);

 // 8. The top-up keeps working for each firm's share, and the holder never approves it.
 const top=(await act('ASSISTANT2','topup_request',{float_id:fl})).topup_id;await act('PARTNER','topup_decide',{topup_id:top,decision:'Approve',funding_reference:'CHQ 101'});assert.equal(await left(A),15000);
 await assert.rejects(act('MANAGER','box_reverse',{voucher_id:cross,reason:'Trying to reverse it later'}),/covered by a top-up/);

 // 9. An expected cost paid from the box needs its receipt number.
 const plan=(await act('ASSISTANT2','plan_add',{float_id:fl,category:'Transport',description:'Fictional parcel',amount:200,due_date:today})).plan_id;
 await assert.rejects(act('ASSISTANT2','plan_pay',{plan_id:plan,amount:200,expense_date:today}),/receipt or voucher number/);const paid=(await act('ASSISTANT2','plan_pay',{plan_id:plan,amount:200,expense_date:today,payment_reference:'R-9'})).expense_id;
 const e=(await view()).expenses.find(x=>x.expense_id===paid);assert.equal(e.benefit_firm_id,A);assert.ok(e.voucher_id);

 // 10. A locked period takes nothing new. A box closes only when everything is decided and covered.
 await assert.rejects(act('MANAGER','box_lock',{box_id:box,through:on(-1)}),/Partner who is not the custodian/);await assert.rejects(act('PARTNER','box_lock',{box_id:box,through:today}),/has ended/);
 await act('PARTNER','box_lock',{box_id:box,through:on(-1)});await assert.rejects(pay('ASSISTANT2',{expense_date:on(-1)}),/locked up to/);await pay('ASSISTANT2').then(v=>act('PARTNER','box_decide',{voucher_id:v,decision:'Reject',note:'Entered only for this test'}));
 await assert.rejects(act('PARTNER','box_close',{box_id:box,note:'The office has closed'}),/waiting costs|Replenish the float/);assert.equal((await b()).status,'Active');
 await assert.rejects(act('PARTNER','float_close',{float_id:fl,note:'Close one share alone'}),/whole box|waiting costs|Replenish the float/);
 await assert.rejects(act('ASSISTANT3','box_count',{box_id:box,counted_amount:1}),/not available/);

 // 11. A Partner who holds the box approves nothing in it.
 const now=Number((await b()).cash),hp=(await act('MANAGER','box_count',{box_id:box,counted_amount:now,hand_to:S('PARTNER')})).count_id;await act('PARTNER','box_receive',{count_id:hp,counted_amount:now});
 const v=await pay('ASSISTANT2').catch(()=>null);assert.equal(v,null);const mv=await pay('MANAGER');await assert.rejects(decide('PARTNER',mv),/custodian of the box never approves/);await decide('PARTNER2',mv);
});
test('a cost is recharged by the firm that benefits',()=>{const s=fs.readFileSync(root+'/supabase/migrations/20270423100000_shared_petty_cash_box.sql','utf8');assert.match(s,/coalesce\(e\.benefit_firm_id,e\.firm_id\)<>NEW\.firm_id/);});
