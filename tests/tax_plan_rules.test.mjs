// 2027 tax planning: the rules and the page. All figures and names are made up.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import * as R from '../supabase/functions/staff-workspace-v12/tax-plan-rules.mjs';
import {planLines,remittances,filingGate,packReady} from '../supabase/functions/staff-workspace-v12/prefiling-rules.mjs';
import {instalmentPlan} from '../supabase/functions/staff-workspace-v12/tax-instalment-rules.mjs';
import {areaForStaffAction} from '../supabase/functions/staff-workspace-v12/staff-access-control.mjs';
import {createTaxPlanUI,planItem} from '../staff-tax-plan.mjs';
const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8');
const fy={starts_on:'2027-01-01',ends_on:'2027-12-31'};
const month=n=>({start:`2027-0${n}-01`,end:R.lastOf(`2027-0${n}`)});
const facts=(x={})=>({today:'2027-05-04',month:'2027-04',running:false,fy,kind:'Company',regime:'',months_done:4,months_total:12,posted_to:'2027-04',profit:{profit_before_tax:300000,depreciation:100000,finance:0},prior_profit:null,input:null,losses:[],rate:{rate:30},
 allowances:0,assets:{count:0,additions:0,issues:0,not_in_register:0},cover:{total:1000,missing:0,percent:100,lines:0,by:[]},addback:0,unchecked:[],payments:[],year:{profile:true,months:[]},prior_tax:null,instalments:[{date:'2027-04-10',amount:90000}],vat:{registered:false,balance:0,returns:[]},credits:{ready:0,waiting:0},stock_open:false,...x});
test('the month the page opens on, and dates',()=>{
 assert.equal(R.defaultMonth('2027-01-05'),'2027-01');assert.equal(R.defaultMonth('2027-03-01'),'2027-02');assert.equal(R.payrollDue9('2027-12'),'2028-01-09');
 assert.equal(R.yearsLater('2024-02-29',5),'2029-02-28');assert.equal(R.yearsLater('2027-06-30',-1),'2026-06-30');
});
test('the estimate: profit before depreciation spread over the year, add-backs, allowances and losses',()=>{
 let e=R.estimate(facts());assert.deepEqual([e.annual_profit,e.taxable,e.tax],[1200000,1200000,360000]);
 e=R.estimate(facts({addback:50000,allowances:150000,losses:[{usable:true,amount:200000},{usable:false,amount:900000}]}));assert.deepEqual([e.taxable,e.loss_used,e.tax],[900000,200000,270000]);
 e=R.estimate(facts({input:{annual_profit:500000,adjustments:-100000,reason:'Seasonal'}}));assert.deepEqual([e.basis,e.taxable],['entered',400000]);
 assert.equal(R.estimate(facts({losses:[{usable:true,amount:5000000}]})).loss_left,3800000);
 assert.equal(R.estimate(facts({regime:'TOT'})).basis,'final');assert.match(R.estimate(facts({profit:null})).problem,/No posted ledger/);assert.match(R.estimate(facts({rate:null})).problem,/rate/);
 assert.equal(R.estimate(facts({kind:'Partnership'})).partners,true);assert.equal(R.estimate(facts({profit:{profit_before_tax:-900000,depreciation:0,finance:0}})).tax,0,'a loss gives no tax');
});
test('interest: only loans from non-residents fall under 30% of EBITDA',()=>{
 let e=R.estimate(facts({input:{annual_profit:600000,nonresident_interest:400000}}));assert.deepEqual([e.ebitda,e.interest_limit,e.interest_over,e.taxable],[1000000,300000,100000,700000]);
 assert.equal(R.estimate(facts({input:{annual_profit:600000,nonresident_interest:400000,interest_exempt:true}})).taxable,600000);
 e=R.estimate(facts({profit:{profit_before_tax:300000,depreciation:0,finance:500000}}));assert.equal(e.interest_over,0,'local interest is not limited');
});
test('losses: approved only, five years for years after 30 June 2025, older ones for a Tax Lead',()=>{
 const row=(arose_on,x={})=>({loss_id:arose_on,arose_on,amount:100,source_of_income:'Business',status:'Approved',prepared_at:'2027-01-01',...x});
 const r=R.lossRows([row('2026-12-31'),row('2024-12-31'),row('2026-06-30',{status:'Waiting'})],'2027-12-31');assert.deepEqual(r.map(l=>[l.arose_on,l.old,l.usable]),[['2024-12-31',true,true],['2026-06-30',false,false],['2026-12-31',false,true]]);
 assert.equal(R.lossRows([row('2026-12-31')],'2031-12-31')[0].expiring,true);const gone=R.lossRows([row('2026-12-31')],'2032-12-31')[0];assert.deepEqual([gone.expired,gone.usable],[true,false]);
 const two=R.lossRows([row('2026-12-31',{amount:100}),row('2026-12-31',{amount:40,prepared_at:'2027-02-01'})],'2027-12-31');assert.deepEqual(two.map(l=>l.amount),[40],'the latest record of a loss replaces the earlier one');
});
test('instalments: late, due soon, small individuals and farming',()=>{
 let p=R.taxPlan(facts());const item=k=>p.items.find(i=>i.key===k);assert.equal(p.items.length,12);assert.equal(p.missed,null);assert.match(item('instalments').text,/Pay KES 90,000.00 by 20 Jun 2027/);assert.equal(p.compliant,true);assert.equal(item('instalments').state,'warn','47 days left');
 p=R.taxPlan(facts({instalments:[]}));assert.equal(item('instalments').state,'todo');assert.match(item('instalments').text,/late since 20 Apr 2027/);assert.equal(p.compliant,false);
 p=R.taxPlan(facts({instalments:[],prior_tax:0}));assert.equal(p.missed,null,'no tax last year: nothing to pay in instalments');
 p=R.taxPlan(facts({regime:'MRI',instalments:[]}));assert.equal(item('instalments').state,'none');
 const farm=instalmentPlan({fy,estimate:1000,priorTax:null,payments:[],today:'2027-05-04',agricultural:true});assert.deepEqual(farm.rows.map(r=>[r.due_on,r.cumulative_required]),[['2027-09-20',750],['2027-12-20',1000]]);
});
test('a month is not compliant while eTIMS, payroll or a month is open',()=>{
 const pay=(state,m='2027-03')=>({month:m,head:'paye',label:'PAYE',due:100,paid:20,shortfall:80,state,plan:state==='Shortfall approved'?{lines:[{due_on:'2027-06-01',amount:80}],paid:[]}:null});
 const ok=x=>R.taxPlan(facts(x)).compliant;
 assert.equal(ok({payments:[pay('Shortfall approved')]}),true,'a plan that holds');assert.equal(ok({payments:[pay('Shortfall waiting')]}),false);assert.equal(ok({payments:[pay('Payment plan missed')]}),false);assert.equal(ok({payments:[pay('Not recorded','2027-04')]}),true,'April is due on 9 May');
 assert.equal(ok({cover:{total:100,missing:10,percent:90,lines:1,by:[{party:'X',lines:1,amount:10}]}}),false);assert.equal(ok({running:true}),false,'a month that has not ended');
 const c=R.etimsCover([{dataset:'Purchases',normalized:{amount:300,date:'2027-02-01'}},{dataset:'Purchases',normalized:{amount:900,date:'2027-06-01'}}],{lines:[{date:'2027-02-01',amount:100,party:'X'},{date:'2027-06-01',amount:900,party:'Y'}]},'2027-04-30');assert.deepEqual([c.total,c.missing,c.percent,c.by.length],[300,100,66.6,1]);
});
test('VAT credits in a row, and the message for the client',()=>{
 assert.equal(R.creditMonths([{month:'2027-02',carry_forward:5},{month:'2027-04',carry_forward:5},{month:'2027-03',carry_forward:5},{month:'2027-01',carry_forward:0}]),3);
 const f=facts({instalments:[],cover:{total:100,missing:10,percent:90,lines:1,by:[{party:'Fictional Supplier',lines:1,amount:10}]}}),m=R.clientMessage(f,R.taxPlan(f),'Fictional Client');assert.match(m,/90,000.00 was due by 20 Apr 2027/);assert.match(m,/Fictional Supplier/);assert.doesNotMatch(m,/undefined|null|NaN/);
 assert.match(R.clientMessage(facts({regime:'TOT'}),R.taxPlan(facts({regime:'TOT'})),'F'),/Nothing is needed/);
});
test('payment plans of payroll deductions: exact, dated, and open again when a date is missed',()=>{
 assert.deepEqual(planLines([{due_on:'2027-04-01',amount:'60'},{due_on:'2027-03-01',amount:40},{}],100,'2027-02-10').map(l=>l.amount),[40,60]);
 assert.throws(()=>planLines([{due_on:'2027-03-01',amount:40}],100,'2027-02-10'),/adds up to 40/);assert.throws(()=>planLines([{due_on:'2027-02-01',amount:100}],100,'2027-02-10'),/today or later/);assert.throws(()=>planLines([{due_on:'2027-03-01',amount:50},{due_on:'2027-03-01',amount:50}],100,'2027-02-10'),/once/);
 const months=[{month:'2027-01',due:{paye:100,nssf:0,shif:0,ahl:0,nita:0}}],rec=[{payment_id:'p',month:'2027-01-01',head:'paye',due:100,paid:0,status:'Approved'}],lines=[{due_on:'2027-03-01',amount:40},{due_on:'2027-04-01',amount:60}],s=(paid,today)=>remittances(months,rec,new Map([['p',{lines,paid}]]),today)[0];
 assert.equal(s([],'2027-03-01').state,'Shortfall approved');assert.equal(s([],'2027-03-02').state,'Payment plan missed');assert.deepEqual([s([{amount:40}],'2027-03-02').state,s([{amount:40}],'2027-03-02').shortfall],['Shortfall approved',60]);assert.equal(s([{amount:100}],'2027-05-02').state,'Paid');
});
test('a 2027 return also waits for every month to be recorded; 2026 stays as decided',()=>{
 const list=['missing','codes','etims','sales','stock','margin'].map(key=>({key,title:'1. '+key,state:'done'})),f=ends=>({ends,today:'2028-02-01',warnings:[{key:'sales',text:'Sales: 2027-03'}],addback:{split_state:''},pack_state:'Approved'}),g=e=>filingGate(f(e),list);
 assert.equal(g('2027-12-31').find(x=>x.key==='months').met,false);assert.ok(packReady(g('2027-12-31')).some(x=>x.key==='months'));assert.equal(g('2026-12-31').some(x=>x.key==='months'),false);
});
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]),BAD='<img src=x>';
const view=()=>{const f=facts({instalments:[],losses:[],cover:{total:100,missing:10,percent:90,lines:1,by:[{party:BAD,lines:1,amount:10}]}}),plan=R.taxPlan(f);return {...plan,project_id:crypto.randomUUID(),client_name:'Fictional '+BAD,month:'2027-04',today:f.today,fy,kind:'Company',summary:{tax:plan.estimate.tax,due_on:'2027-04-20',short:90000,late:true,etims:90,open:plan.open},cover:f.cover,input:null,losses:[{loss_id:'l',arose_on:'2026-12-31',amount:5,source_of_income:'Business',evidence:BAD,last_year:'2031-12-31',status:'Waiting',can_decide:true}],dates:[{what:'VAT',period:'2027-04',due_on:'2027-05-20',late:false}],history:[],saved:null,message:'Dear '+BAD,notes:[],documents:[{document_id:'d',file_name:BAD}],profile:true};};
test('the page: every tab opens, text is escaped, and only a reviewed plan can be marked as told',()=>{
 const ui=createTaxPlanUI({request:async()=>({}),esc,notice(){},modal(){}}),v=view();
 for(const t of ['plan','figures','client','dates']){ui._test.set(null,v,t);const h=ui._test.clientHtml();assert.ok(!h.includes('<img src=x>'),t);assert.doesNotMatch(h,/undefined|NaN|\[object/,t);}
 ui._test.set(null,v,'client');assert.doesNotMatch(ui._test.clientHtml(),/Record that the client was told/);ui._test.set(null,{...v,saved:{status:'Reviewed',changed:false}},'client');assert.match(ui._test.clientHtml(),/Record that the client was told/);
 ui._test.set(null,{...v,saved:{status:'Waiting',prepared_at:'2027-05-01',can_review:true}},'plan');assert.match(ui._test.clientHtml(),/Mark as reviewed/);
 const shown=x=>{const plan=R.taxPlan(facts(x));ui._test.set(null,{...v,...plan,summary:{tax:plan.estimate.tax,short:null,due_on:null,late:false,etims:null,open:plan.open}},'plan');return ui._test.clientHtml();};
 assert.match(shown({profit:null}),/Instalment: not known yet, because there is no estimate/,'no estimate is never shown as nothing to pay');assert.match(shown({regime:'TOT'}),/Instalment: nothing due/);
 const row=(n,plan)=>({project_id:'p'+n,client_name:n+BAD,plan}),s={tax:1,short:0,due_on:'2027-06-20',etims:null,open:0};
 ui._test.set({month:'2027-04',today:'2027-05-04',start:'2027-01',running:false,clients:[row('A',null),row('B',{plan_id:'b',status:'Waiting',can_review:true,summary:s}),row('C',{plan_id:'c',status:'Reviewed',told:1,compliant:true,summary:{...s,tax:null,short:5,late:true,open:2}})]},null);
 const h=ui._test.listHtml();assert.match(h,/Prepare the missing plans \(1\)/);assert.match(h,/Waiting for review \(1\)/);assert.match(h,/Compliant \(1\)/);assert.ok(!h.includes('<img src=x>'));assert.equal((h.match(/name="plan"/g)||[]).length,1);assert.equal((h.match(/<option value="2027/g)||[]).length,5);
 assert.equal(planItem('x','2027-01'),'x_2027-01');
});
test('wiring: every action has one right and one area, and the page is in the menu',()=>{
 const F='supabase/functions/staff-workspace-v12/',actions=[...new Set(rd(F+'tax-plan-actions.ts').match(/const ACTIONS=\[([^\]]+)\]/)[1].match(/tax_plan_\w+/g))];assert.equal(actions.length,8);
 for(const a of actions){assert.ok(rd('staff-action-rights.mjs').includes(`'${a}'`),a);assert.equal(areaForStaffAction(a),'projects',a);}
 for(const f of ['staff-action-rights.mjs','staff-rights-catalog.mjs'])assert.equal(rd(f),rd(F+f));assert.match(rd(F+'index.ts'),/taxPlanAction\(tx,a,p\)/);
 assert.match(rd('staff-suite.mjs'),/taxPlan\.handle\(action,id\)/);assert.match(rd('staff-nav.mjs'),/'tax-planning':\{views:\['tax'\]/);assert.match(rd('staff-tax-area.mjs'),/data-suite="tax-plan-open"/);
 assert.doesNotMatch(rd(F+'tax-plan-actions.ts'),/insert into erp_private\.(ledger|tax_cases|workbook|outbox|email)/);
});
