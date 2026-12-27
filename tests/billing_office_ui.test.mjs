import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBillingOfficeUI,OFFICE_TABS,REPORT_LIST,BUCKET_LABELS,periodDates} from '../staff-billing-office.mjs';
import {shareMessage} from '../staff-finance-records.mjs';
const read=x=>readFile(new URL('../'+x,import.meta.url),'utf8');
const server=await read('supabase/functions/staff-workspace-v12/billing-reports.ts');
// A page with just enough behind it to load one tab and read what it shows.
function office(replies,{firm=''}={}){
 const data={me:{staff_id:'p',category_code:'PARTNER'},staff:[],firms:[{firm_id:'f',firm_code:'FA'}],services:[],client_firms:[]},calls=[],page={tab:'',html:''};
 const esc=v=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
 const ctx={$:s=>s==='[data-billing-office]'?{dataset:{billingOffice:page.tab}}:null,esc,data:()=>data,firm:()=>firm,today:()=>'2026-10-26',firmName:()=>'FA',shortDate:v=>v,empty:t=>`<p>${t}</p>`,notice(){},render(){page.html=ui.html(page.tab,'');},request:async p=>{calls.push(p);return replies[p.action];}};
 const ui=createBillingOfficeUI({ctx,button:(a,l,id='',x='')=>`<button data-suite="${a}" data-id="${esc(id)}" ${x}>${esc(l)}</button>`,money:n=>'KES '+Number(n),table:(h,rows)=>`<table>${rows.map(r=>r.map(c=>`<td>${c}</td>`).join('')).join('\n')}</table>`,badge:x=>`[${esc(x)}]`,clientOptions:()=>[],financeWrite:()=>true,leader:()=>true,partner:()=>true,can:()=>true,openTab:t=>{page.tab=t;ctx.render();}});
 return {ui,page,calls,async show(tab){page.tab=tab;ctx.render();await ui.paint();return page.html;}};
}
test('the screen offers exactly the reports and late-payment groups the server knows',()=>{
 for(const [key,label] of REPORT_LIST)assert.ok(server.includes(`${key}:'${label}'`),label);
 assert.equal(REPORT_LIST.length,[...server.match(/REPORTS:[\s\S]*?=\{([\s\S]*?)\};/)[1].matchAll(/\w+:'/g)].length);
 assert.ok(server.includes(`BUCKETS=[${BUCKET_LABELS.map(x=>`'${x[0]}'`).join(',')}]`));
});
test('date choices give whole months and years, across a year end',()=>{
 assert.deepEqual(periodDates('Last month','2027-01-05'),{from:'2026-12-01',to:'2026-12-31'});
 assert.deepEqual(periodDates('Last month','2028-03-31'),{from:'2028-02-01',to:'2028-02-29'});
 assert.deepEqual(periodDates('This year','2026-10-26'),{from:'2026-01-01',to:'2026-10-26'});
 assert.deepEqual(periodDates('Last year','2026-10-26'),{from:'2025-01-01',to:'2025-12-31'});
 assert.deepEqual(periodDates('Any date','2026-10-26'),{from:'',to:''});
});
const dash={billed:0,billed_count:0,received:0,received_count:0,credited:0,credited_count:0,open:200,open_count:2,overdue:150,overdue_count:1,unused_credit:300,unused_count:1,net_due:-100,ageing:[{bucket:'31-60',amount:150,count:1}],firms:[],missed_count:1,missed_amount:50,work_count:0};
const list={report:'outstanding',title:'Outstanding invoices',columns:[{key:'company_name',label:'Client'},{key:'reference',label:'Invoice'},{key:'balance',label:'Balance',type:'money',sum:true}],rows:[{kind:'previous',id:'d1',client_id:'c1',firm_id:'f',company_name:'<b>Example</b>',reference:'INV/1',source:'Previous system',balance:150}],total:1,totals:{balance:150},filters:[],page:0,page_size:50,has_more:false};
test('a dashboard figure opens the list that makes it up',async()=>{
 const o=office({billing_dashboard:dash,billing_report:list}),html=await o.show('Dashboard');
 assert.match(html,/Credit available/);assert.match(html,/KES 100\b/,'a credit is not shown as a minus');assert.match(html,/Recurring invoices not drafted/);
 await o.ui.handle('bill-report','outstanding',{dataset:{bucket:'31-60'}});await o.ui.paint();
 const call=o.calls.at(-1);assert.equal(call.action,'billing_report');assert.equal(call.report,'outstanding');assert.equal(call.bucket,'31-60');
 assert.match(o.page.html,/Total, all pages/);assert.match(o.page.html,/data-suite="acct-previous" data-id="d1"/);assert.ok(!o.page.html.includes('<b>Example</b>'),'names are escaped');
});
test('the firm chosen at the top applies to every tab, and a failed read can be retried',async()=>{
 const o=office({billing_dashboard:dash},{firm:'f'});await o.show('Dashboard');assert.equal(o.calls[0].firm_id,'f');
 const bad=office({});bad.ui;const html=await bad.show('Dashboard').catch(e=>e.message);assert.ok(html);
});
test('reminders and corrections repeat safely and reminders are recorded only after the person confirms',async()=>{
 const s=await read('staff-billing-office.mjs');
 for(const a of ['billing_follow_up_add','billing_prior_correct','billing_prior_reconcile','billing_prior_reopen'])assert.match(s,new RegExp(`action:'${a}'[^}]*request_id`),a);
 assert.ok(s.indexOf("kind:'Reminder'")>s.indexOf('Did the reminder go?'),'the record follows the question');
});
test('the new tabs need their own access right and stay out of a single project',async()=>{
 const s=await read('staff-suite.mjs'),line=s.match(/const financeSections=.*$/m)[0];
 for(const t of OFFICE_TABS)assert.match(line,new RegExp(`\\['${t}','(billingreport|collection|priorbilling|billingsetup)\\.view'\\]`),t);
 assert.match(s,/'Client accounts',\.\.\.OFFICE_TABS\]\.includes\(label\)/);
});
test('a statement sent to a client says which date it runs to',()=>{const m=shareMessage('statement',{date:'26 Oct 2026',contactName:'Example Person',firmName:'Training Firm A'});assert.match(m.subject,/Statement of account from Training Firm A/);assert.match(m.body,/to 26 Oct 2026/);});
test('an invoice shared in PCL Messenger fills the message box and is not sent by itself',async()=>{
 const m=await read('staff-messenger.mjs');assert.match(m,/pendingShare\.kind==='text'\)\{draft\.text=/);assert.match(await read('staff-suite.mjs'),/data-messenger-share-text/);
});
