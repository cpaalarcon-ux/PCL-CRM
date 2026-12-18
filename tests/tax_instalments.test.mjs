// Tax & Returns working area, step 8 (17 Dec 2026): tracked obligations (instalment tax, advance tax, excise duty, SEPT) in the
// register without false overdue periods, and the instalment tax planner on the client's own financial year.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {instalmentDate,instalmentBase,instalmentPlan} from '../supabase/functions/staff-workspace-v12/tax-instalment-rules.mjs';
import {OBLIGATION_RULES,periodList,obligationRegister} from '../supabase/functions/staff-workspace-v12/tax-area-rules.mjs';
import {instalmentHtml} from '../staff-tax-area.mjs';
import {areaForStaffAction} from '../supabase/functions/staff-workspace-v12/staff-access-control.mjs';
import {profileKinds} from '../supabase/functions/staff-workspace-v12/tax-registry.mjs';
const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8');
const fy={starts_on:'2026-07-01',ends_on:'2027-06-30'};

test('instalments: 20th of months 4, 6, 9 and 12 of the client year; 25% of the lower of estimate and 110% of last year',()=>{
 assert.deepEqual([4,6,9,12].map(n=>instalmentDate(fy.starts_on,n)),['2026-10-20','2026-12-20','2027-03-20','2027-06-20']);
 assert.deepEqual([4,6,9,12].map(n=>instalmentDate('2026-01-01',n)),['2026-04-20','2026-06-20','2026-09-20','2026-12-20']);
 assert.deepEqual(instalmentBase({estimate:1000,priorTax:1000}),{base:1000,basis:'estimate',estimate:1000,prior_110:1100});
 assert.equal(instalmentBase({estimate:2000,priorTax:1000}).base,1100);assert.equal(instalmentBase({priorTax:1000}).basis,'prior_110');assert.equal(instalmentBase({estimate:''}).base,null);
 const p=instalmentPlan({fy,estimate:1000.02,priorTax:null,payments:[{date:'2026-10-15',amount:250},{date:'2026-12-22',amount:100}],today:'2026-12-21'});
 assert.equal(p.per_instalment,250.01);assert.equal(p.rows.reduce((n,r)=>n+Math.round(r.required*100),0),100002,'the four instalments add up to the base');
 assert.deepEqual(p.rows.map(r=>[r.state,r.shortfall]),[['late',0.01],['late',250.02],['to_pay',400.03],['to_pay',650.02]],'a payment after a due date counts for the later instalments');
 assert.match(instalmentPlan({fy}).problem,/estimated tax/);
});

test('tracked obligations: in the register, never as overdue periods',()=>{
 for(const k of ['Instalment tax','Advance tax','Excise duty','SEPT']){assert.ok(OBLIGATION_RULES[k],k);assert.ok(profileKinds.includes(k),'a profile obligation');}
 const ob=[{obligation_code:'Advance tax',registered:'YES',applicable:'YES',is_selected:true,effective_from:'2026-01-01',effective_to:'2027-12-31'}];
 const g=periodList({obligations:ob,cases:[],filings:[],dues:[],declarations:[],fy,today:'2027-01-30'});
 assert.equal(g.length,1);assert.deepEqual(g[0].periods,[]);
 assert.match(obligationRegister(ob,'2026-12-17').rows[0].rule,/20 January/);
});

test('screen and wiring: planner under Payments, read-only route',()=>{
 const h=instalmentHtml({...instalmentPlan({fy,estimate:4000,priorTax:5000,payments:[],today:'2026-11-01'}),prior_return:{kind:'Company',status:'Filed',tax:5000},states:{covered:'Covered',to_pay:'To pay',late:'Late',due_today:'Due today'}},{estimate:'4000'});
 assert.match(h,/1,000\.00/);assert.match(h,/2026-10-20/);assert.match(h,/Late/);assert.match(h,/data-taxarea-instform/);
 assert.equal(areaForStaffAction('tax_instalment_plan_read'),'projects');
 const act=rd('supabase/functions/staff-workspace-v12/tax-instalment-actions.ts');assert.doesNotMatch(act,/insert into|update erp_private|delete from/i);assert.match(act,/client_allowed/);
 assert.match(rd('supabase/functions/staff-workspace-v12/index.ts'),/const taxInstalment=await taxInstalmentAction\(tx,a,p\)/);
});
