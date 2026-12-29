// Petty cash: expected costs for 7 days, recurring budgets, and the rule that neither moves cash.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {CUSTODIAN_ACTIONS,custodianMayUse,pettyCashAction,payment,paymentsBetween,weekPosition,addDays}=await import('../supabase/functions/staff-workspace-v12/petty-cash-actions.ts');
const {readWorkspaceAccessContext}=await import('../supabase/functions/staff-workspace-v12/workspace-access-context.ts');
const {areaForStaffAction}=await import('../supabase/functions/staff-workspace-v12/staff-access-control.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),G=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const act=(role,action,p={})=>as(role,a=>pettyCashAction(tx,a,{action,request_id:id(),...p}));
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date()),on=n=>addDays(today,n);

test('dates count from the first payment and keep to the month end',()=>{
 assert.deepEqual([0,1,2,3].map(n=>payment('2027-01-31','Monthly',n)),['2027-01-31','2027-02-28','2027-03-31','2027-04-30']);
 assert.equal(payment('2026-11-30','Quarterly',1),'2027-02-28');assert.equal(payment('2028-02-29','Annually',1),'2029-02-28');
 assert.deepEqual(paymentsBetween({first_due:'2027-01-05',frequency:'Quarterly',ends_on:'2027-08-01'},'2027-02-01','2027-12-31'),['2027-04-05','2027-07-05']);
});
test('the 7-day position is worked out from the balance, waiting costs and planned items',()=>{
 const f={balance:10000,float_amount:20000,waiting:2000,planned:3000};
 assert.deepEqual(weekPosition(f),{left:5000,shortfall:0,over_float:0,state:'Covered'});
 assert.equal(weekPosition({...f,planned:5000}).state,'Near');assert.deepEqual(weekPosition({...f,planned:9000}),{left:-1000,shortfall:1000,over_float:0,state:'Short'});
 assert.equal(weekPosition({...f,planned:25000}).over_float,7000);assert.equal(weekPosition({...f,balance:0,waiting:0,planned:0}).state,'Covered');
});
test('every new action is in the billing area',()=>{for(const a of ['plan_add','plan_change','plan_pay','plan_skip','budget_change','budget_state','budget_decide'])assert.equal(areaForStaffAction('petty_cash_'+a),'billing_wip',a);});

test('forecast and recurring budget',async t=>{
 t.after(()=>db.close());
 const boot=fs.readFileSync(path.join(root,'tests/client_lifecycle.test.mjs'),'utf8').split('\n').find(l=>l.includes('create role anon'));await eval('(async()=>{'+boot+'})()');
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'PFQA','Fictional forecast firm'),(${G},'PFQB','Fictional other firm')`;
 for(const role of ['PARTNER','MANAGER2','MANAGER','ASSISTANT','ASSISTANT2']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace(/\d+$/,'')};
  await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${'PF'+role},${'pf-'+role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2028-12-31','Active',now()-interval '1 day')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;
  await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${role==='MANAGER2'?G:F},${role.startsWith('ASSISTANT')?'Assigned':'Firm'})`;}
 const fl=(await act('MANAGER','petty_cash_float_open',{firm_id:F,custodian_id:actors.ASSISTANT.staff_id,name:'Main office float',float_amount:10000,funding_reference:'CHQ 1'})).float_id;
 const view=async(role='PARTNER')=>act(role,'petty_cash_overview'),float=async()=>(await view()).floats.find(x=>x.float_id===fl);
 const add=(role,o={})=>act(role,'petty_cash_plan_add',{float_id:fl,category:'Transport',description:'Fictional taxi',amount:3000,due_date:on(2),...o});
 const open=async()=>(await view()).plans.filter(p=>p.status==='Planned');

 // 0. The person who holds the float may use the custodian's steps only, and sees that float alone. Nobody else without the billing area gets in.
 const other=(await act('MANAGER','petty_cash_float_open',{firm_id:F,custodian_id:actors.MANAGER.staff_id,name:'Second float',float_amount:5000,funding_reference:'CHQ 2'})).float_id;
 const may=(role,action,denied=[])=>as(role,a=>custodianMayUse(tx,a,action,denied)),flag=role=>as(role,async a=>(await readWorkspaceAccessContext(tx,a)).petty_custodian===true);
 for(const action of CUSTODIAN_ACTIONS){assert.equal(await may('ASSISTANT',action),true,action);assert.equal(await may('ASSISTANT2',action),false,action);}
 for(const action of ['petty_cash_float_open','petty_cash_float_close','firm_expense_decide','firm_expense_reverse','petty_cash_topup_decide','petty_cash_budget_decide','invoice_unbilled_costs','invoice_page','billing_dashboard','statement','payment_add'])assert.equal(await may('ASSISTANT',action),false,action);
 assert.equal(await may('ASSISTANT','petty_cash_overview',['billing_wip']),false,'an area switched off stays off');
 assert.equal(await flag('ASSISTANT'),true);assert.equal(await flag('ASSISTANT2'),false);
 const held=await act('ASSISTANT','petty_cash_overview');assert.deepEqual(held.floats.map(x=>x.float_id),[fl]);assert.deepEqual(held.methods,['Petty cash']);assert.equal(held.can_manage||held.can_decide,false);assert.deepEqual([held.firms,held.staff],[[],[]]);
 await act('MANAGER','petty_cash_plan_add',{float_id:other,category:'Transport',description:'Fictional other taxi',amount:100,due_date:on(1)});assert.equal((await act('ASSISTANT','petty_cash_overview')).plans.length,0);
 await assert.rejects(()=>act('ASSISTANT','petty_cash_plan_add',{float_id:other,category:'Transport',description:'Fictional taxi',amount:1,due_date:on(1)}),/not available/);
 const cost={firm_id:F,category:'Transport',description:'Fictional cost',amount:10,expense_date:today};
 await assert.rejects(()=>act('ASSISTANT','firm_expense_add',{...cost,payment_method:'Petty cash',float_id:other}));await assert.rejects(()=>act('ASSISTANT','firm_expense_add',{...cost,payment_method:'Bank transfer'}));
 for(const action of ['petty_cash_topup_request','petty_cash_count_add'])await assert.rejects(()=>act('ASSISTANT',action,{float_id:other,counted_amount:5000}),undefined,action);
 for(const p of (await view()).plans)await act('MANAGER','petty_cash_plan_skip',{plan_id:p.plan_id,reason:'Fictional: clear the check'});
 await act('MANAGER','petty_cash_float_close',{float_id:other,note:'Fictional: end of the check'});assert.equal(await flag('MANAGER'),false,'a closed float gives nothing');
 // The later steps read the main float.
 // 1. The custodian adds an expected cost. The balance does not move and nothing is recorded as a cost.
 const p1=(await add('ASSISTANT',{payee:'Taxi Co'})).plan_id;let f=await float();
 assert.equal(Number(f.balance),10000);assert.equal(Number(f.planned),3000);assert.equal(f.state,'Covered');assert.equal((await view()).expenses.length,0);
 await assert.rejects(()=>add('ASSISTANT',{due_date:on(8)}),/next 7 days/);await assert.rejects(()=>add('ASSISTANT',{due_date:on(-1)}),/past/);await add('ASSISTANT',{due_date:on(7),amount:1});
 await assert.rejects(()=>add('ASSISTANT2'),/not available/);await assert.rejects(()=>add('MANAGER2'),/not available/,'another firm cannot use the float');assert.equal((await view('MANAGER2')).plans.length,0);
 // 2. Too much planned shows the shortfall; it still records.
 const big=(await add('MANAGER',{amount:12000})).plan_id;f=await float();assert.equal(f.state,'Short');assert.equal(f.shortfall,5001);assert.equal(f.over_float,5001);
 await assert.rejects(()=>act('MANAGER','petty_cash_plan_pay',{plan_id:big,amount:12000,expense_date:today}),/Insufficient petty cash/);assert.equal((await open()).length,3,'a refused payment leaves the item in the list');
 // 3. A change keeps the earlier version; a skip needs a reason.
 await assert.rejects(()=>act('MANAGER','petty_cash_plan_change',{plan_id:big,category:'Transport',description:'Fictional taxi',amount:500,due_date:on(1),reason:'short'}),/10 characters/);
 const big2=(await act('MANAGER','petty_cash_plan_change',{plan_id:big,category:'Transport',description:'Fictional taxi',amount:500,due_date:on(1),reason:'Fictional: a smaller car'})).plan_id;
 const [kept]=await tx`select status,amount from erp_private.petty_cash_plans where plan_id=${big}`;assert.equal(kept.status,'Replaced');assert.equal(Number(kept.amount),12000);
 await assert.rejects(()=>act('MANAGER','petty_cash_plan_skip',{plan_id:big,reason:'Fictional: not needed now'}),/already dealt with/);
 await assert.rejects(()=>act('MANAGER','petty_cash_plan_skip',{plan_id:big2,reason:'short'}),/10 characters/);await act('MANAGER','petty_cash_plan_skip',{plan_id:big2,reason:'Fictional: not needed now'});
 await assert.rejects(()=>db.exec(`update erp_private.petty_cash_plans set amount=1 where plan_id='${p1}'`),/not edited/);await assert.rejects(()=>db.exec(`delete from erp_private.petty_cash_plans where plan_id='${p1}'`));
 // 4. Recording the payment makes a cost that waits for a Partner; the balance moves only on approval. A rejected cost returns the item.
 const e1=(await act('ASSISTANT','petty_cash_plan_pay',{plan_id:p1,amount:2800,expense_date:today})).expense_id;f=await float();assert.equal(Number(f.balance),10000);assert.equal(Number(f.waiting),2800);assert.equal(Number(f.planned),1);
 await assert.rejects(()=>act('ASSISTANT','petty_cash_plan_pay',{plan_id:p1,amount:2800,expense_date:today}),/already dealt with/,'never paid twice');
 await act('PARTNER','firm_expense_decide',{expense_id:e1,decision:'Reject',note:'Fictional: receipt missing'});assert.ok((await open()).some(p=>p.plan_id===p1));
 const e2=(await act('ASSISTANT','petty_cash_plan_pay',{plan_id:p1,amount:2800,expense_date:today})).expense_id;await act('PARTNER','firm_expense_decide',{expense_id:e2,decision:'Approve'});assert.equal(Number((await float()).balance),7200);
 assert.match((await view()).expenses.find(e=>e.expense_id===e2).description,/paid to Taxi Co/);

 // 5. A recurring cost: listed at once when due in 7 days, and a budget that waits for a Partner.
 const r=await add('ASSISTANT',{category:'Communication',description:'Fictional internet bundle',amount:1000,due_date:on(3),frequency:'Monthly'});assert.ok(r.plan_id&&r.budget_id);
 assert.equal((await view()).budgets[0].status,'Waiting');assert.equal((await view()).budgets[0].months,undefined,'an unapproved budget is not in the coming months');
 await assert.rejects(()=>act('MANAGER','petty_cash_budget_decide',{budget_id:r.budget_id,decision:'Approve'}),/Only a Partner/);
 assert.equal((await act('PARTNER','petty_cash_budget_decide',{budget_id:r.budget_id,decision:'Approve'})).status,'Active');
 assert.equal((await open()).filter(p=>p.series_id===r.budget_id).length,1,'the first payment is not listed twice');
 let b=(await view()).budgets[0];assert.equal(b.next_due,on(3));assert.equal(b.months.length,12);assert.ok(b.months.reduce((x,y)=>x+y)>=11000);
 // One that starts later is listed only when it comes within 7 days, once, and the daily run can be repeated.
 const q=await add('MANAGER',{category:'Stationery and printing',description:'Fictional paper',amount:700,due_date:on(20),frequency:'Quarterly'});assert.equal(q.plan_id,null);
 await act('PARTNER','petty_cash_budget_decide',{budget_id:q.budget_id,decision:'Approve'});assert.equal((await open()).some(p=>p.series_id===q.budget_id),false);
 const seed=async(first,freq='Monthly',ends=null)=>{const k=id();await tx`insert into erp_private.petty_cash_budgets(budget_id,series_id,request_id,float_id,firm_id,category,description,amount,frequency,first_due,ends_on,status,prepared_by,decided_by,decided_at) values(${k},${k},${id()},${fl},${F},'Other','Fictional seeded',10,${freq},${first},${ends},'Active',${actors.MANAGER.staff_id},${actors.PARTNER.staff_id},now())`;return k;};
 const s1=await seed(payment(on(5),'Monthly',-2));await tx`select erp_private.petty_cash_raise_due()`;assert.equal((await tx`select erp_private.petty_cash_raise_due() n`)[0].n,0);
 const raised=(await tx`select occurrence_date::text d,created_by from erp_private.petty_cash_plans where series_id=${s1} order by 1`);assert.equal(raised.length,3,'a missed day is caught up');assert.equal(raised[0].created_by,null);
 const s2=await seed(on(-40),'Monthly',on(-20));await tx`select erp_private.petty_cash_raise_due()`;assert.equal((await tx`select 1 from erp_private.petty_cash_plans where series_id=${s2}`).length,1,'nothing after the last date');

 // 6. Change: the present budget runs on until approval, then its listed payment gives way to the new amount.
 const change={budget_id:r.budget_id,category:'Communication',description:'Fictional internet bundle',amount:1500,frequency:'Monthly',next_due:on(4),reason:'Fictional: the price went up'};
 const v2=(await act('ASSISTANT','petty_cash_budget_change',change)).budget_id;await assert.rejects(()=>act('ASSISTANT','petty_cash_budget_change',change),/already waiting/);
 assert.equal(Number((await open()).find(p=>p.series_id===r.budget_id).amount),1000);
 await act('PARTNER','petty_cash_budget_decide',{budget_id:v2,decision:'Approve'});
 const now=(await open()).filter(p=>p.series_id===r.budget_id);assert.equal(now.length,1);assert.equal(Number(now[0].amount),1500);assert.equal(now[0].due_date,on(4));
 assert.deepEqual((await tx`select status from erp_private.petty_cash_budgets where series_id=${r.budget_id} order by version`).map(x=>x.status),['Replaced','Active']);
 // Pause and resume: what fell due in between is not listed. End needs a reason. Skipped payments do not come back.
 await act('ASSISTANT','petty_cash_plan_skip',{plan_id:now[0].plan_id,reason:'Fictional: paid by the bank'});
 const state=(step,budget_id=v2,reason='Fictional: office is closed')=>act('ASSISTANT','petty_cash_budget_state',{budget_id,step,reason});
 await state('Pause');await assert.rejects(()=>state('Pause'),/not possible/);await tx`select erp_private.petty_cash_raise_due()`;await state('Resume');assert.equal((await open()).some(p=>p.series_id===r.budget_id),false);
 await assert.rejects(()=>state('End',v2,'short'),/10 characters/);await state('End');await assert.rejects(()=>state('Resume'),/not possible/);

 // 7. Own budget: refused unless the firm is a declared sole practice, and then only with a reason that is audited.
 const own=await add('PARTNER',{description:'Fictional own budget',frequency:'Annually',due_date:on(30)}),yes={budget_id:own.budget_id,decision:'Approve',override_reason:'Fictional: only Partner here'};
 await assert.rejects(()=>act('PARTNER','petty_cash_budget_decide',yes),/different Partner/);
 await as('PARTNER',()=>tx`insert into erp_private.firm_practice_declarations(firm_id,practitioners,reason,declared_by) values(${F},1,'Fictional declaration of one practitioner',${actors.PARTNER.staff_id})`);
 await assert.rejects(()=>act('PARTNER','petty_cash_budget_decide',{...yes,override_reason:''}),/written reason/);assert.equal((await act('PARTNER','petty_cash_budget_decide',yes)).status,'Active');
 assert.equal((await tx`select 1 from erp_private.audit_events where action='PETTY_CASH_SELF_REVIEW_OVERRIDE' and table_name='petty_cash_budgets'`).length,1);
 assert.ok((await tx`select 1 from erp_private.audit_events where table_name='petty_cash_plans' and action='UPDATE'`).length>3,'every step is in the audit trail');
 // Rejected and withdrawn budgets leave the first payment in the list.
 const no=await add('ASSISTANT',{description:'Fictional refused budget',frequency:'Monthly'});await assert.rejects(()=>act('PARTNER','petty_cash_budget_decide',{budget_id:no.budget_id,decision:'Reject',note:'no'}),/10 characters/);
 await act('PARTNER','petty_cash_budget_decide',{budget_id:no.budget_id,decision:'Reject',note:'Fictional: not every month'});assert.ok((await open()).some(p=>p.plan_id===no.plan_id));

 // 8. Closing the float ends its budgets and clears the list.
 await act('MANAGER','petty_cash_topup_request',{float_id:fl});const [tu]=await tx`select topup_id from erp_private.petty_cash_topups`;await act('PARTNER','petty_cash_topup_decide',{topup_id:tu.topup_id,decision:'Approve',funding_reference:'CHQ 2'});
 await act('PARTNER','petty_cash_float_close',{float_id:fl,note:'Fictional: closing the float'});assert.equal((await open()).length,0);assert.equal((await view()).budgets.some(x=>['Waiting','Active','Paused'].includes(x.status)),false);
 await assert.rejects(()=>add('MANAGER'),/float is closed/);
});
