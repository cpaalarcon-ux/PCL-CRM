// The project budget window: the lines, the live check, and what each button sends.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {JSDOM} from 'jsdom';
import {createProjectBudgetUI} from '../staff-project-budget.mjs';
const rd=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const LINES=[{line_id:'l1',kind:'Task',label:'Prepare <b>tax</b>',hours:10,share:60},{line_id:'l2',kind:'Task',label:'Review and file',hours:5,share:40}];
const plan=(o={})=>({plan_id:'b1',version:1,status:'Submitted',agreed_fee:100000,budgeted_hours:15,budgeted_cost:30000,effective_from:'2027-01-01',lines:LINES,reason:'Signed scope 1',prepared_by:'x',prepared_by_name:'Esther · PCL0002',revision:'2',...o});
function page(read,board={rows:[]}){
 const dom=new JSDOM('<div id="projectBudgets"></div><dialog><h2 id="t"></h2><div id="body"></div></dialog>'),doc=dom.window.document,calls=[];let submit;globalThis.document=doc;dom.window.HTMLFormElement.prototype.requestSubmit=function(){this.dataset.asked='1';};
 const esc=v=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]),$=s=>doc.querySelector(s);
 const ctx={$,esc,shortDate:v=>v,badge:v=>`[${esc(v)}]`,empty:t=>t,firm:()=>'',request:async p=>{calls.push(p);return p.action==='budget_board'?board:p.action==='budget_read'?read:{status:'Submitted'};},modal:(t,h,s)=>{$('#t').textContent=t;$('#body').innerHTML=h;submit=s;},
  field:(n,l,v='',type='text',x='')=>`<label>${l}<input name="${n}" value="${esc(v)}" type="${type}" ${x}></label>`,select:(n,l,o,v='')=>`<label>${l}<select name="${n}">${o.map(([a,b])=>`<option value="${a}"${a===v?' selected':''}>${esc(b)}</option>`).join('')}</select></label>`,form:(b,s)=>`<form id="editForm">${b}<button>${s}</button></form>`};
 const ui=createProjectBudgetUI({ctx,button:(a,l,id='',x='')=>`<button data-suite="${a}" data-id="${esc(id)}" ${x}>${esc(l)}</button>`,money:n=>'KES '+Number(n),projectOptions:()=>[]});
 return {$,ui,calls,dom,submit:()=>submit(new dom.window.FormData($('#editForm')))};
}
const project={project_id:'p1',project_name:'Fictional project',sole_practice:false};
test('the lines are checked while they are typed, and sent with the budget',async()=>{
 const p=page({project,versions:[],me:'m',standard:{lines:LINES,budgeted_hours:15}});await p.ui.open('p1');
 assert.match(p.$('#body').textContent,/usual budget/);assert.equal(p.$('[data-f=label]').value,'Prepare <b>tax</b>');assert.equal(p.$('#budgetLines b'),null);p.$('[name=agreed_fee]').value='100000';
 p.$('[data-budget-add="Contingency"]').click();assert.equal([...document.querySelectorAll('[data-f=hours]')].at(-1).value,'1.5');assert.match(p.$('#budgetPosition').textContent,/Not balanced.*1.5 hours more/);
 p.$('[name=budgeted_hours]').value='16.5';p.$('[name=budgeted_hours]').dispatchEvent(new p.dom.window.Event('input',{bubbles:true}));assert.match(p.$('#budgetPosition').textContent,/^Balanced 16.5 hours and 100%/);
 p.$('[name=reason]').value='Signed scope 1';await p.submit();const sent=p.calls.at(-1);assert.equal(sent.action,'budget_save');assert.equal(sent.submit,true);assert.equal(sent.lines.length,3);assert.equal(sent.lines[0].line_id,'l1');assert.equal(sent.lines[2].kind,'Contingency');
 p.$('#budgetDraft').click();await p.submit();assert.equal(p.calls.at(-1).submit,false);assert.equal(p.$('[name=save_mode]').value,'submit','the next press sends again');
});
test('the preparer can only withdraw; someone else approves or returns',async()=>{
 const own=page({project,versions:[plan({prepared_by:'m'})],me:'m'});await own.ui.open('p1');assert.equal(own.$('[name=decision]'),null);await own.submit();assert.equal(own.calls.at(-1).decision,'Withdraw');
 const other=page({project,versions:[plan()],me:'m'});await other.ui.open('p1');assert.match(other.$('#body').textContent,/KES 60000/);assert.deepEqual([...other.$('[name=decision]').options].map(o=>o.value),['Approve','Return']);await other.submit();assert.equal(other.calls.at(-1).revision,'2');
 const sole=page({project:{...project,sole_practice:true},versions:[plan({prepared_by:'m'})],me:'m'});await sole.ui.open('p1');assert.ok(sole.$('[name=override_reason]'));
});
test('the list names what is missing, for the chosen firm',async()=>{
 const p=page({},{rows:[{project_id:'p1',project_name:'One',firm_id:'f1',firm_code:'ACL',project_status:'Draft'},{project_id:'p2',project_name:'Two',firm_id:'f2',firm_code:'PCL',status:'Submitted',own:false,agreed_fee:5,budgeted_hours:2}]});
 await p.ui.paint('');assert.match(p.$('#projectBudgets').textContent,/Budgets to finish \(2\)/);assert.match(p.$('#projectBudgets').textContent,/cannot start until its budget is approved/);assert.match(p.$('#projectBudgets').textContent,/Check and decide/);
 await p.ui.paint('f1');assert.doesNotMatch(p.$('#projectBudgets').textContent,/Two/);
});
test('every budget button has an access right, and the two copies of the rights agree',()=>{
 const suite=rd('staff-suite.mjs'),ui=rd('staff-project-budget.mjs');for(const a of new Set([...ui.matchAll(/button\('(budget-[a-z]+)'/g)].map(m=>m[1])))assert.match(suite,new RegExp(`'${a}':'budget_`),a);
 assert.equal(rd('staff-action-rights.mjs'),rd('supabase/functions/staff-workspace-v12/staff-action-rights.mjs'));assert.doesNotMatch(rd('supabase/functions/staff-workspace-v12/suite-actions.ts'),/budget_add/,'no way around the approval');
});
