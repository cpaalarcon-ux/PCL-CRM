// The invoice form in the browser: narration, billing dates, deletion of lines and the project link on each line.
import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
import {createInvoiceForm,nextBillingDate,addMonths,ONE_LINE} from '../staff-invoice-form.mjs';
const require=createRequire(import.meta.url),{JSDOM}=require('jsdom');
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function setup({leader=true,suggested=null}={}){
 const dom=new JSDOM('<div id="editorBody"></div>');globalThis.document=dom.window.document;
 const calls=[],data={
  services:[{service_code:'TAX-COMP',service_name:'Tax compilation',is_active:true},{service_code:'AUD-STAT',service_name:'Statutory audit',is_active:true}],
  projects:[{project_id:'p1',client_id:'c1',handling_firm_id:'f1',project_name:'Tax 2026',service_code:'TAX-COMP',status:'Active'},{project_id:'p2',client_id:'c1',handling_firm_id:'f1',project_name:'Audit 2025',service_code:'AUD-STAT',status:'Active'},
   {project_id:'p3',client_id:'c1',handling_firm_id:'f1',project_name:'Closed job',service_code:'AUD-STAT',status:'Archived'},{project_id:'p4',client_id:'c2',handling_firm_id:'f1',project_name:'Other client',service_code:'AUD-STAT',status:'Active'}],
  clients:[{client_id:'c1',company_name:'Fictional Ltd'},{client_id:'c2',company_name:'Other Fictional Ltd'}],firms:[{firm_id:'f1',firm_code:'FIC',invoice_due_days:30}],client_firms:[{client_id:'c1',firm_id:'f1'}],tasks:[]};
 const $=q=>document.querySelector(q);let submit;
 const ctx={$,esc,data:()=>data,today:()=>'2026-10-01',clientName:id=>data.clients.find(c=>c.client_id===id)?.company_name,projectName:id=>data.projects.find(p=>p.project_id===id)?.project_name,firmName:()=>'FIC',
  field:(n,l,v='',t='text',x='')=>`<label>${l}<input name="${n}" type="${t}" value="${esc(v)}" ${x}></label>`,select:(n,l,o,v='')=>`<label>${l}<select name="${n}"><option value=""></option>${o.map(x=>`<option value="${x[0]}"${x[0]===v?' selected':''}>${x[1]}</option>`).join('')}</select></label>`,
  form:h=>`<form id="editForm">${h}</form>`,request:async p=>{calls.push(p);return p.action==='invoice_line_suggest'?{agreed_fee:50000,invoiced:20000,suggested}:{};}};
 const form=createInvoiceForm({ctx,financeForm:(t,h,s)=>{$('#editorBody').innerHTML=h;submit=s;},button:(a,l,id='')=>`<button type="button" data-suite="${a}" data-id="${id}">${l}</button>`,val:f=>Object.fromEntries(f),projectOptions:()=>data.projects.map(p=>[p.project_id,p.project_name]),clientOptions:()=>data.clients.map(c=>[c.client_id,c.company_name]),leader:()=>leader,money:n=>Number(n).toFixed(2)});
 const fire=(el,type,value)=>{if(value!==undefined)el.value=value;el.dispatchEvent(new dom.window.Event(type,{bubbles:true}));if(type==='change')el.onchange&&0;};
 const line=(i,n)=>form.rows()[i].querySelector(`[data-line="${n}"]`),el=n=>$('#editForm').elements[n];
 return {dom,form,calls,data,fire,line,el,$,send:()=>submit(new dom.window.FormData($('#editForm')))};
}
test('next billing date follows the service period, and month ends stay month ends',()=>{
 assert.equal(nextBillingDate('Monthly',{invoiceDate:'2026-10-15',serviceTo:'2026-10-31'}),'2026-11-01');
 assert.equal(nextBillingDate('Quarterly',{invoiceDate:'2026-10-15'}),'2027-01-15');
 assert.equal(nextBillingDate('Annually',{invoiceDate:'2026-10-15',serviceTo:'2026-09-30'}),'2027-10-15','a period already over does not give a past date');
 assert.equal(addMonths('2027-01-31',1),'2027-02-28');assert.equal(nextBillingDate('Once-off',{invoiceDate:'2026-10-15'}),'');
});
test('every line writes its own narration until the person changes it',()=>{
 const u=setup();u.form.open();u.fire(u.el('project_id'),'change','p1');
 assert.equal(u.line(0,'service_code').value,'TAX-COMP');assert.equal(u.el('due_date').value,'2026-10-31','the firm allows 30 days');
 u.form.addLine();u.fire(u.line(1,'service_code'),'change','AUD-STAT');
 u.fire(u.el('service_from'),'change','2026-10-01');u.fire(u.el('service_to'),'change','2026-10-31');
 assert.equal(u.line(0,'description').value,'Tax compilation 1 Month 1 Oct 2026 to 31 Oct 2026');assert.equal(u.line(1,'description').value,'Statutory audit 1 Month 1 Oct 2026 to 31 Oct 2026');
 assert.equal(u.el('description').value,u.line(0,'description').value);
 u.fire(u.line(1,'description'),'input','My own words');u.fire(u.el('service_to'),'change','2026-11-30');
 assert.equal(u.line(1,'description').value,'My own words');assert.match(u.line(0,'description').value,/2 Months/);
});
test('the last line cannot be deleted and says why',()=>{
 const u=setup();u.form.open();const del=i=>u.form.rows()[i].querySelector('[data-suite="remove-invoice-line"]');
 assert.equal(del(0).disabled,true);assert.equal(del(0).title,ONE_LINE);
 u.form.addLine();assert.equal(del(0).disabled,false);u.form.removeLine(u.form.rows()[0]);
 assert.equal(u.form.rows().length,1);assert.equal(del(0).disabled,true);u.form.removeLine(u.form.rows()[0]);assert.equal(u.form.rows().length,1);
});
test('a linked project limits, names and prices the line',async()=>{
 const u=setup({suggested:30000});u.form.open();u.fire(u.el('project_id'),'change','p1');
 assert.deepEqual([...u.line(0,'project_id').options].map(o=>o.value),['','p2'],'only open projects of the same client and firm');
 u.fire(u.line(0,'project_id'),'change','p2');await new Promise(r=>setTimeout(r,5));
 assert.equal(u.line(0,'service_code').value,'AUD-STAT');assert.equal(u.line(0,'description').value,'Audit 2025');assert.equal(u.line(0,'unit_price').value,'30000');
 assert.match(u.form.rows()[0].querySelector('[data-line-note]').textContent,/already invoiced 20000\.00/);
 u.fire(u.line(0,'unit_price'),'input','100');u.fire(u.line(0,'project_id'),'change','p2');await new Promise(r=>setTimeout(r,5));assert.equal(u.line(0,'unit_price').value,'100','a typed amount is kept');
});
test('recurring asks for a date, a disbursement cannot recur, and the form sends it all',async()=>{
 const u=setup();u.form.open();u.fire(u.el('project_id'),'change','p1');u.fire(u.line(0,'billing_type'),'change','Recurring');
 assert.equal(u.line(0,'next_billing_date').value,'2026-11-01');assert.equal(u.line(0,'next_billing_date').closest('label').hidden,false);
 u.fire(u.line(0,'recurrence_frequency'),'change','Quarterly');assert.equal(u.line(0,'next_billing_date').value,'2027-01-01');
 await u.send();let p=u.calls.at(-1);assert.deepEqual([p.action,p.project_id,p.lines[0].service_code,p.lines[0].billing_type,p.lines[0].recurrence_frequency,p.lines[0].next_billing_date],['invoice_save','p1','TAX-COMP','Recurring','Quarterly','2027-01-01']);
 u.fire(u.line(0,'line_type'),'change','Disbursement');assert.equal(u.line(0,'billing_type').value,'Once-off');assert.equal(u.line(0,'billing_type').disabled,true);
});
test('no project: offered to a Manager or Partner only, with client, firm and reason',async()=>{
 const staff=setup({leader:false});staff.form.open();assert.equal([...staff.el('project_id').options].some(o=>o.value==='none'),false);
 const u=setup();u.form.open();assert.equal(u.$('#noProject').hidden,true);u.fire(u.el('project_id'),'change','none');
 assert.equal(u.$('#noProject').hidden,false);assert.equal(u.el('no_project_reason').required,true);
 u.fire(u.el('client_id'),'change','c1');assert.equal(u.el('firm_id').value,'f1');u.fire(u.line(0,'service_code'),'change','TAX-COMP');u.el('no_project_reason').value='Fictional advice';
 await u.send();const p=u.calls.at(-1);assert.deepEqual([p.project_id,p.client_id,p.firm_id,p.no_project_reason],['','c1','f1','Fictional advice']);
});
test('a saved draft opens with every line as it was',async()=>{
 const u=setup();u.form.open({invoice_id:'i1',revision:3,project_id:'p1',client_id:'c1',firm_id:'f1',description:'Title',invoice_date:'2026-10-02T00:00:00Z',due_date:'2026-10-09',service_from:null,service_to:null,lines:[
  {service_code:'AUD-STAT',description:'Kept words',quantity:2,unit_price:50,line_type:'Fee',billing_type:'Recurring',recurrence_frequency:'Annually',next_billing_date:'2027-05-01',project_id:'p3'}]});
 assert.equal(u.el('project_id').disabled,true);assert.equal(u.el('due_date').value,'2026-10-09');
 await u.send();const l=u.calls.at(-1).lines[0];assert.deepEqual([l.service_code,l.description,l.quantity,l.recurrence_frequency,l.next_billing_date,l.project_id],['AUD-STAT','Kept words','2','Annually','2027-05-01','p3']);
});
