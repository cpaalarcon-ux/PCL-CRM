// The cash box on the Petty cash page: what each person sees and what each form sends.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {JSDOM} from 'jsdom';
import {createPettyCashUI} from '../staff-petty-cash.mjs';
const rd=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const count=(o={})=>({count_id:'n1',kind:'Daily',counted_on:'2027-01-04',counted_amount:22000,expected_amount:22000,variance:0,counted_by:'h',counted_by_name:'Hold · PCL0003',...o});
const box=(o={})=>({box_id:'b',office:'<i>Nairobi</i>',status:'Active',role:'Leader',custodian_id:'h',custodian_name:'Hold · PCL0003',deputy_id:'d',deputy_name:'Dep · PCL0004',cash:22000,counts:[count()],firms:[{firm_id:'A',firm_code:'ACPA',float_id:'fa',balance:14000,waiting:0},{firm_id:'C',firm_code:'ACL',float_id:null},{firm_id:'P',firm_code:'PCL',float_id:'fp',balance:9000,waiting:1000}],...o});
const cost=(o={})=>({expense_id:'e1',voucher_id:'v1',float_id:'fa',firm_code:'ACPA',benefit_firm_id:'C',benefit_firm_code:'ACL',expense_date:'2027-01-04',category:'Transport',description:'Taxi',payee:'Driver',payment_reference:'R-2',amount:1000,status:'Submitted',prepared_by:'h',prepared_by_name:'Hold',...o});
const float=(id,code)=>({float_id:id,box_id:'b',firm_code:code,name:'Nairobi cash box',status:'Active',float_amount:15000,balance:14000,unreplenished:0,waiting:0,planned:0,left:14000,shortfall:0,over_float:0,state:'Covered'});
const base=(o={})=>({today:'2027-01-04',week_end:'2027-01-11',months:[],frequencies:['Monthly'],categories:['Transport','Other'],methods:['Petty cash'],me:'p',can_manage:true,can_decide:true,firms:[{firm_id:'A',firm_code:'ACPA'},{firm_id:'P',firm_code:'PCL'},{firm_id:'C',firm_code:'ACL'}],staff:[],people:[{staff_id:'p',label:'Me'},{staff_id:'h',label:'Hold · PCL0003'},{staff_id:'d',label:'Dep · PCL0004'}],
 expenses:[cost()],topups:[],counts:[],plans:[],budgets:[],settlements:[],unbilled_total:0,unbilled_count:0,floats:[float('fa','ACPA'),float('fp','PCL')],boxes:[box()],between:[{debtor_firm_id:'C',creditor_firm_id:'A',debtor_code:'ACL',creditor_code:'ACPA',costs:1000,settled:0,owed:1000}],...o});
function page(overview){
 const win=new JSDOM('<div id="pettyCash"></div><dialog><h2 id="t"></h2><div id="body"></div></dialog>').window,doc=win.document,calls=[];let submit;
 const esc=v=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]),$=s=>doc.querySelector(s);
 const ctx={$,esc,shortDate:v=>v,badge:v=>`[${esc(v)}]`,empty:t=>`<p>${t}</p>`,request:async p=>{calls.push(p);return p.action==='petty_cash_overview'?overview:{};},modal:(t,h,s)=>{$('#t').textContent=t;$('#body').innerHTML=h;submit=s;},
  field:(n,l,v='',type='text',x='')=>`<label>${l}<input name="${n}" value="${esc(v)}" type="${type}" ${x}></label>`,select:(n,l,o,v='')=>`<label>${l}<select name="${n}">${o.map(([a,b])=>`<option value="${a}"${a===v?' selected':''}>${esc(b)}</option>`).join('')}</select></label>`,form:(b,s)=>`<form id="editForm">${b}<button>${s}</button></form>`};
 const ui=createPettyCashUI({ctx,button:(a,l,id='',x='')=>`<button data-suite="${a}" data-id="${esc(id)}" ${x}>${esc(l)}</button>`,money:n=>'KES '+Number(n),clientOptions:()=>[['c','Client']]});
 return {$,all:s=>[...doc.querySelectorAll(s)],ui,calls,html:()=>$('#pettyCash').innerHTML,text:()=>$('#pettyCash').textContent,submit:()=>submit(new win.FormData($('#editForm')))};
}
test('the page opens with the box, each firm\'s cash and what is left to use',async()=>{
 const p=page(base());await p.ui.paint();assert.match(p.text(),/Cash that should be in the box: KES 22000/);assert.match(p.text(),/No cash in the box/);assert.match(p.text(),/KES 8000/);assert.equal(p.$('#pettyCash i'),null);assert.doesNotMatch(p.text(),/Open a float|Not counted today/);
 assert.ok(p.$('[data-suite="petty-box-lock"]'));const h=page(base({me:'h'}));await h.ui.paint();assert.equal(h.$('[data-suite="petty-box-lock"]'),null,'the holder does not lock');
 const none=page(base({boxes:[],floats:[],expenses:[],between:[]}));await none.ui.paint();assert.match(none.text(),/No cash box is open/);assert.ok(none.$('[data-suite="petty-box-open"]'));
});
test('a payout asks for both firms and says who will owe whom',async()=>{
 const p=page(base());await p.ui.paint();await p.ui.handle('petty-box-pay','b');const q=s=>p.$('#boxParts [data-p="'+s+'"]'),root=p.$('#editForm');
 assert.equal(q('fund').value,'');assert.equal(q('benefit').value,'');assert.deepEqual([...q('fund').options].map(o=>o.value),['','A','P']);assert.deepEqual([...q('benefit').options].map(o=>o.value),['','A','C','P']);
 root.querySelector('[name="total"]').value='1000';q('fund').value='A';q('benefit').value='C';root.oninput();assert.equal(q('amount').value,'1000');assert.match(p.$('#boxPart').textContent,/ACL will owe ACPA KES 1000/);
 await p.submit();assert.deepEqual(p.calls.at(-1).parts,[{fund_firm_id:'A',benefit_firm_id:'C',amount:'1000'}]);assert.equal(p.calls.at(-1).action,'petty_cash_box_pay');assert.equal(p.calls.at(-1).billable,false);
 p.$('#boxSplit').onclick();assert.equal(p.all('#boxParts [data-part]').length,2);assert.equal(p.$('#boxBasis').hidden,false);assert.ok(p.$('[name="split_basis"]').required);p.all('#boxParts [data-p="amount"]')[1].value='5';root.oninput();assert.match(p.$('#boxPart').textContent,/must equal the receipt/);
});
test('one line for each receipt; the holder never gets Approve',async()=>{
 const two=[cost(),cost({expense_id:'e2',firm_code:'PCL',float_id:'fp',benefit_firm_code:'PCL',amount:500,split_basis:'Half each'})],p=page(base({expenses:two}));await p.ui.paint();await p.ui.handle('petty-tab','Costs and top-ups');
 assert.equal(p.all('[data-suite="petty-box-decide"][data-decision="Approve"]').length,1);assert.match(p.text(),/KES 1500/);assert.match(p.text(),/Costs and top-ups \(1 waiting\)/);
 await p.ui.handle('petty-box-decide','v1',p.$('[data-decision="Approve"]'));await p.submit();assert.equal(p.calls.at(-1).voucher_id,'v1');assert.equal(p.calls.at(-1).decision,'Approve');
 const h=page(base({me:'h'}));await h.ui.paint();await h.ui.handle('petty-tab','Costs and top-ups');assert.equal(h.$('[data-suite="petty-box-decide"]'),null);
});
test('the handover, the difference and the money between firms',async()=>{
 const w=count({count_id:'n2',kind:'Handover',handed_to:'d',handed_to_name:'Dep · PCL0004',handover_status:'Waiting'}),p=page(base({me:'d',can_manage:false,can_decide:false,boxes:[box({role:'Receiver',counts:[w]})],floats:[],expenses:[],between:[]}));
 await p.ui.paint();assert.ok(p.$('[data-suite="petty-box-receive"]'));assert.equal(p.$('[data-suite="petty-box-pay"]'),null);await p.ui.handle('petty-box-receive','n2');p.$('[name="counted_amount"]').value='22000';await p.submit();assert.deepEqual(p.calls.at(-1),{action:'petty_cash_box_receive',count_id:'n2',counted_amount:'22000'});
 const q=page(base({boxes:[box({counts:[count({variance:-100,note:'Note missing'})]})]}));await q.ui.paint();assert.match(q.text(),/difference nobody has looked into/);await q.ui.handle('petty-tab','Cash counts');assert.ok(q.$('[data-suite="petty-box-review"]'));
 await q.ui.handle('petty-tab','Between firms');assert.match(q.text(),/ACL/);await q.ui.handle('petty-box-settle','C|A');q.$('[name="reference"]').value='EFT 1';await q.submit();assert.equal(q.calls.at(-1).debtor_firm_id,'C');assert.equal(q.calls.at(-1).creditor_firm_id,'A');
});
test('opening the box: the shares must add up, and the person opening it is not offered as holder',async()=>{
 const p=page(base({boxes:[],floats:[]}));await p.ui.paint();await p.ui.handle('petty-box-open','');assert.ok(![...p.$('[name="custodian_id"]').options].some(o=>o.value==='p'));
 const s=p.all('[data-share]');s[0].value='15000';s[2].value='0';p.$('[name="counted_amount"]').value='25000';p.$('#editForm').oninput();assert.match(p.$('#boxSum').textContent,/must equal the cash counted/);s[1].value='10000';p.$('#editForm').oninput();assert.match(p.$('#boxSum').textContent,/They equal/);
 await p.submit();assert.deepEqual(p.calls.at(-1).shares,[{firm_id:'A',amount:15000},{firm_id:'P',amount:10000},{firm_id:'C',amount:0}]);
});
test('every cash box button has its own access right, and both copies of the rights are the same',()=>{
 const suite=rd('staff-suite.mjs'),ui=rd('staff-petty-box.mjs');for(const a of new Set([...ui.matchAll(/button\('(petty-box-[a-z-]+)'/g)].map(m=>m[1])))assert.match(suite,new RegExp(`'${a}':'petty_cash_box_`),a);
 assert.equal(rd('staff-action-rights.mjs'),rd('supabase/functions/staff-workspace-v12/staff-action-rights.mjs'));
});
