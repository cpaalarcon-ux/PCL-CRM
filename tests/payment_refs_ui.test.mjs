// The Payment references page: what it shows, and that clients are told only after a date, a choice and a confirmation.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {JSDOM} from 'jsdom';
import {createPaymentRefsUI,REFS_TAB} from '../staff-payment-refs.mjs';
const suite=readFileSync(new URL('../staff-suite.mjs',import.meta.url),'utf8');
const base={doc_id:'d1',company_name:'<b>Example</b>',firm_code:'FA',reference:'PBNK/1',doc_date:'2026-01-02',total_amount:100,nexus_reference:null,payment_reference:null,notice:null};
const list=(o={})=>({rows:[base,{...base,doc_id:'d2',reference:'PBNK/2',nexus_reference:'HPR/FA/2026/00001',payment_reference:'QX1',notice:'Scheduled|2027-01-05'}],total:2,page:0,page_size:50,has_more:false,can_write:true,sending:false,counts:{all:2,numbered:1,without_code:0},files:[],waiting:1,...o});
function page(replies){
 const dom=new JSDOM('<main id="content"></main><dialog id="editor"><h2 id="editorTitle"></h2><p id="editorNotice"></p><div id="editorBody"></div></dialog>'),doc=dom.window.document,data={me:{}},calls=[],opened=[],notes=[];let submit,after;
 const esc=v=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]),$=s=>doc.querySelector(s);
 $('#editor').close=()=>{};
 const modal=(t,h,s,x)=>{$('#editorTitle').textContent=t;$('#editorBody').innerHTML=h;submit=s;after=x;};
 const ctx={$,esc,data:()=>data,firm:()=>'',firmName:()=>'FA',shortDate:v=>v,empty:t=>`<p>${t}</p>`,notice:m=>notes.push(m),render(){$('#content').innerHTML=ui.html('');},modal,
  field:(n,l,v='',type='text',x='')=>`<label>${l}<input name="${n}" value="${esc(v)}" type="${type}" ${x}></label>`,form:(b,s='Save')=>`<form id="editForm">${b}<button>${s}</button></form>`,request:async p=>{calls.push(p);const r=replies[p.action||'upload'];return typeof r==='function'?r(p):r;}};
 const ui=createPaymentRefsUI({ctx,financeForm:modal,button:(a,l,id='',x='')=>`<button data-suite="${a}" data-id="${esc(id)}" ${x}>${esc(l)}</button>`,val:f=>Object.fromEntries(f),money:n=>'KES '+n,table:(h,rows)=>`<table>${rows.map(r=>'<tr>'+r.map(c=>`<td>${c}</td>`).join('')+'</tr>').join('')}</table>`,area:(n,l)=>`<label>${esc(l)}<textarea name="${n}"></textarea></label>`,check:(n,l)=>`<label><input type="checkbox" name="${n}">${esc(l)}</label>`,badge:x=>`[${esc(x)}]`,fact:(a,b)=>`<div>${a}: ${b}</div>`,recordHead:(a,b)=>`<p>${a} ${b}</p>`,workflow:x=>x,saveFile(){},sendTools:{open:(...x)=>opened.push(x)},changed(){}});
 return {$,ui,calls,opened,notes,ctx,FormData:dom.window.FormData,submit:()=>submit(new dom.window.FormData($('#editForm'))),after:r=>after(r)};
}
test('the page loads once, shows both references and escapes names',async()=>{
 const p=page({payment_ref_list:list()});p.ctx.render();await p.ui.paint();await p.ui.paint();assert.equal(p.calls.length,1);
 const html=p.$('#content').innerHTML;assert.match(html,/HPR\/FA\/2026\/00001/);assert.match(html,/PBNK\/2/);assert.match(html,/Client will be told 2027-01-05/);assert.match(html,/1 of 2 payments numbered/);assert.ok(!html.includes('<b>Example</b>'));
 assert.ok(p.$('[data-suite="pref-upload"]'));assert.ok(p.$('[data-suite="pref-tell"]'));
 const r=page({payment_ref_list:list({can_write:false})});r.ctx.render();await r.ui.paint();assert.equal(r.$('[data-suite="pref-upload"]'),null);assert.equal(r.$('[data-suite="pref-tell"]'),null);
 const bad=page({payment_ref_list:()=>{throw Error('No access');}});bad.ctx.render();await bad.ui.paint();await bad.ui.paint();assert.equal(bad.calls.length,1);assert.ok(bad.$('[data-suite="pref-retry"]'));
});
test('clients are told only when one is chosen, a date is set and the box is ticked',async()=>{
 const p=page({payment_ref_list:list(),payment_ref_notice_options:{sending:false,today:'2026-12-29',rows:[{client_id:'c',firm_id:'f',company_name:'A',firm_code:'FA',payments:1,contacts:[{contact_id:'k',full_name:'N',email:'n@example.com'}]},{client_id:'c2',firm_id:'f',company_name:'No Email',firm_code:'FA',payments:1,contacts:[]}]},payment_ref_notice_schedule:{messages:1,send_on:'2027-01-05'}});
 await p.ui.handle('pref-tell');assert.equal(p.$('[name="pick"]').checked,false);assert.match(p.$('#editorBody').innerHTML,/No email address saved \(1\)/);assert.match(p.$('#editorBody').innerHTML,/not connected yet/);
 await assert.rejects(()=>p.submit(),/at least one client/);p.$('[name="pick"]').checked=true;await assert.rejects(()=>p.submit(),/Tick the box/);
 p.$('[name="confirm"]').checked=true;p.$('[name="send_on"]').value='2027-01-05';await p.submit();
 assert.deepEqual(p.calls.at(-1),{action:'payment_ref_notice_schedule',send_on:'2027-01-05',confirm:true,clients:[{client_id:'c',firm_id:'f',contact_id:'k'}]});
});
test('a due message can be sent from the person\'s own email only while automatic sending is off, and is recorded after they confirm',async()=>{
 const row={notice_id:'n1',company_name:'A',firm_code:'FA',email:'n@example.com',payments:1,subject:'S',body:'B',send_on:'2026-12-29',status:'Scheduled'},notices=sending=>({sending,today:'2026-12-29',can_write:true,rows:[row,{...row,notice_id:'n2',send_on:'2027-02-01'}]});
 const on=page({payment_ref_notices:notices(true)});await on.ui.handle('pref-messages');assert.equal(on.$('[data-suite="pref-send"]'),null);
 const p=page({payment_ref_notices:notices(false),payment_ref_notice_decide:{ok:true}});await p.ui.handle('pref-messages');assert.equal(p.$('#editorBody').querySelectorAll('[data-suite="pref-send"]').length,1);
 await p.ui.handle('pref-send','n1');assert.deepEqual(p.opened,[['Email','n@example.com','S','B']]);assert.equal(p.calls.some(c=>c.action==='payment_ref_notice_decide'),false);
 await p.$('#prefSent').onclick({currentTarget:p.$('#prefSent')});assert.deepEqual(p.calls.find(c=>c.action==='payment_ref_notice_decide'),{action:'payment_ref_notice_decide',notice_ids:['n1'],decision:'Sent by hand'});
 await p.ui.handle('pref-cancel','all');assert.deepEqual(p.calls.filter(c=>c.decision==='Cancel')[0].notice_ids,['n1','n2']);
});
test('the tab is wired with its own right, for one payment and for the whole list',()=>{
 assert.match(suite,new RegExp(`\\['${REFS_TAB}','paymentref\\.view'\\]`));assert.match(suite,/paymentRefs\.handle\(action,id\)/);
 for(const a of ['open','correct','upload','template','export','tell','messages','send','cancel'])assert.match(suite,new RegExp(`'pref-${a}':'payment_ref_`),a);
});
