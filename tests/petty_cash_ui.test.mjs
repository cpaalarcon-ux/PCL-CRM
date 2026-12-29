// The Petty cash page: what the handler sees, who gets the approval buttons, and what each form sends.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {JSDOM} from 'jsdom';
import {createPettyCashUI} from '../staff-petty-cash.mjs';
import {pettyCashOnly} from '../staff-petty-access.mjs';
const rd=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const months=Array.from({length:12},(_,i)=>`2027-${String(i+1).padStart(2,'0')}`);
const base=(o={})=>({today:'2027-01-04',week_end:'2027-01-11',months,frequencies:['Monthly','Quarterly','Annually'],categories:['Transport','Other'],methods:['Petty cash'],me:'m',can_manage:true,can_decide:false,firms:[],staff:[],expenses:[],topups:[],counts:[],unbilled_total:0,unbilled_count:0,
 floats:[{float_id:'f1',firm_code:'ACL',name:'<i>Main</i>',custodian_name:'C',status:'Active',float_amount:20000,balance:5000,unreplenished:15000,waiting:0,planned:8000,left:-3000,shortfall:3000,over_float:0,state:'Short'}],
 plans:[{plan_id:'p1',float_id:'f1',status:'Planned',category:'Transport',description:'Taxi',amount:8000,due_date:'2027-01-02',series_id:'b1',frequency:'Monthly',client_id:null}],
 budgets:[{budget_id:'b2',series_id:'b2',float_id:'f1',status:'Waiting',category:'Other',description:'Water',amount:900,frequency:'Quarterly',first_due:'2027-02-01',prepared_by:'m',prepared_by_name:'M'},
  {budget_id:'b1',series_id:'b1',float_id:'f1',status:'Active',category:'Transport',description:'Taxi',amount:8000,frequency:'Monthly',first_due:'2027-01-02',next_due:'2027-02-02',paid_this_month:500,prepared_by:'x',months:months.map(()=>8000)}],...o});
function page(overview){
 const doc=new JSDOM('<div id="pettyCash"></div><dialog><h2 id="t"></h2><div id="body"></div></dialog>').window.document,calls=[];let submit;
 const esc=v=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]),$=s=>doc.querySelector(s);
 const ctx={$,esc,shortDate:v=>v,badge:v=>`[${esc(v)}]`,empty:t=>`<p>${t}</p>`,request:async p=>{calls.push(p);return p.action==='petty_cash_overview'?overview:{};},modal:(t,h,s)=>{$('#t').textContent=t;$('#body').innerHTML=h;submit=s;},
  field:(n,l,v='',type='text',x='')=>`<label>${l}<input name="${n}" value="${esc(v)}" type="${type}" ${x}></label>`,select:(n,l,o,v='')=>`<label>${l}<select name="${n}">${o.map(([a,b])=>`<option value="${a}"${a===v?' selected':''}>${esc(b)}</option>`).join('')}</select></label>`,form:(b,s)=>`<form id="editForm">${b}<button>${s}</button></form>`};
 const ui=createPettyCashUI({ctx,button:(a,l,id='',x='')=>`<button data-suite="${a}" data-id="${esc(id)}" ${x}>${esc(l)}</button>`,money:n=>'KES '+Number(n),clientOptions:()=>[['c','Client']]});
 return {$,ui,calls,html:()=>$('#pettyCash').innerHTML,button:s=>$(s),submit:values=>submit(new Map(Object.entries(values)))};
}
test('the page opens on the next 7 days with the shortfall in plain words',async()=>{
 const p=page(base());await p.ui.paint();const h=p.html();
 assert.match(h,/is short by KES 3000 for the next 7 days/);assert.match(h,/Top-up needed: KES 3000/);assert.match(h,/Request the top-up now/);assert.match(h,/Overdue/);assert.match(h,/Every month/);assert.match(h,/Recurring budget \(1 waiting\)/);assert.ok(!h.includes('<i>Main</i>'));
 const ok=page(base({floats:[{...base().floats[0],state:'Near',shortfall:0,left:900}]}));await ok.ui.paint();assert.match(ok.html(),/Nearly used/);assert.doesNotMatch(ok.html(),/is short by/);
});
test('the recurring budget shows the coming months, and only a Partner gets Approve',async()=>{
 const p=page(base());await p.ui.paint();await p.ui.handle('petty-tab','Recurring budget');assert.match(p.html(),/Budget for the coming months/);assert.match(p.html(),/KES 96000/);assert.match(p.html(),/paid KES 500/);assert.equal(p.button('[data-suite="petty-budget-decide"]'),null);assert.ok(p.button('[data-step="Withdraw"]'));
 const q=page(base({can_decide:true}));await q.ui.paint();await q.ui.handle('petty-tab','Recurring budget');assert.ok(q.button('[data-decision="Approve"]'));assert.equal(q.button('[data-suite="petty-budget-decide"][data-decision="Reject"]'),null,'a Partner withdraws their own budget');
 await q.ui.handle('petty-budget-decide','b2',q.button('[data-decision="Approve"]'));assert.ok(q.$('[name="override_reason"]').required);
});
test('one form adds a one-time or a repeating cost; the date limit follows the choice',async()=>{
 const p=page(base());await p.ui.paint();await p.ui.handle('petty-plan-new','');const due=p.$('[name="due_date"]'),repeat=p.$('[name="frequency"]');
 assert.equal(due.min,'2027-01-04');assert.equal(due.max,'2027-01-11');assert.ok(p.$('#pettyRepeat').hidden);assert.deepEqual([...repeat.options].map(o=>o.value),['','Monthly','Quarterly','Annually']);
 repeat.value='Quarterly';repeat.onchange();assert.equal(p.$('#pettyRepeat').hidden,false);assert.equal(due.max,'2028-01-05');
 await p.submit({float_id:'f1',amount:'5',frequency:'Quarterly'});const sent=p.calls.at(-1);assert.equal(sent.action,'petty_cash_plan_add');assert.equal(sent.frequency,'Quarterly');assert.ok(sent.request_id);
});
test('recording a payment, skipping and pausing send the right step',async()=>{
 const p=page(base());await p.ui.paint();await p.ui.handle('petty-plan-pay','p1');assert.equal(p.$('[name="amount"]').value,'8000');await p.submit({amount:'7000',expense_date:'2027-01-04'});assert.equal(p.calls.at(-1).action,'petty_cash_plan_pay');assert.equal(p.calls.at(-1).amount,'7000');assert.equal(p.calls.at(-1).billable,false);
 await p.ui.handle('petty-plan-skip','p1');await p.submit({reason:'Not needed this week'});assert.deepEqual(p.calls.at(-1),{action:'petty_cash_plan_skip',plan_id:'p1',reason:'Not needed this week'});
 await p.ui.handle('petty-budget-state','b1',{dataset:{step:'Pause'}});await p.submit({reason:'Office closed for a month'});assert.equal(p.calls.at(-1).step,'Pause');
 assert.equal(await p.ui.handle('invoice-new',''),false);
});
test('every petty cash button has its own access right',()=>{
 const suite=rd('staff-suite.mjs'),ui=rd('staff-petty-cash.mjs');
 for(const a of new Set([...ui.matchAll(/button\('(petty-[a-z-]+)'/g)].map(m=>m[1])))if(a!=='petty-tab')assert.match(suite,new RegExp(`'${a}':'(petty_cash|firm_expense)_`),a);
});
test('a float holder without Finance & Billing gets the Petty cash page and nothing else of it',()=>{
 const me={petty_custodian:true,allowed_areas:['projects'],restricted_rights:[]};
 assert.equal(pettyCashOnly(me),true);assert.equal(pettyCashOnly({...me,petty_custodian:undefined}),false);assert.equal(pettyCashOnly({...me,allowed_areas:['billing_wip']}),false);assert.equal(pettyCashOnly({...me,restricted_rights:['pettycash.view']}),false);assert.equal(pettyCashOnly(null),false);
 assert.match(rd('staff-suite.mjs'),/!pettyCashOnly\(d\(\)\.me\)\|\|label==='Petty cash'/);
 const server=rd('supabase/functions/staff-workspace-v12/index.ts');assert.match(server,/requireStaffArea\(tx,a,requestArea,String\(p\.action/);assert.match(server,/area==='billing_wip'&&await custodianMayUse\(tx,a,action,denied\)/);
});
