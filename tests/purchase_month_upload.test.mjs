// One upload for a client's purchases: the four VAT sheets are checked together and staged with one button.
import {test} from 'node:test';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';
import {canStage,createPurchaseMonthUpload,monthSheets,monthTotals,stageMonth} from '../staff-purchase-month-upload.mjs';
const summary=(o={})=>({source_count:2,valid_count:2,rejected_count:0,pending_count:0,missing_vat_count:0,auto_map_count:1,suggested_count:1,review_count:0,issues:[],pending_issues:[],source_totals:{complete:true,net:100.1,vat:16.02,gross:116.12},...o});
const file={document_id:'d1',project_id:'p1',client_id:'c1',client_name:'Fictional <Trader>',client_pin:'P000000001A',standard_purchase:{id:'PCL-PURCHASES-1'},sheets:[{name:'Guide'},{name:'Exempt'},{name:'0%'},{name:'16%'},{name:'8%',unsupported:true}]};
const tick=()=>new Promise(r=>setTimeout(r,0));
function screen(answers){
 const dom=new JSDOM('<div id="editor"><p id="editorNotice"></p><div id="editorBody"></div></div>');globalThis.FormData=dom.window.FormData;
 const $=s=>dom.window.document.querySelector(s),calls=[],shown={},esc=v=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const ctx={$,esc,reasons:{NO_CODES:'No codes'},today:()=>'2026-12-27',field:(n,l,v,t='text',a='')=>`<input name="${n}" type="${t}" value="${v}" ${a}>`,select:(n,l,o,v)=>`<select name="${n}">${o.map(([k,x])=>`<option value="${k}" ${k===v?'selected':''}>${x}</option>`).join('')}</select>`,form:(b,l)=>`<form id="editForm">${b}<button type="submit">${l}</button></form>`,
  modal:(title,html,submit,after)=>{Object.assign(shown,{title,submit,after});$('#editorBody').innerHTML=html;},request:async p=>{calls.push(p);return answers(p);}};
 return {dom,$,calls,shown,open:createPurchaseMonthUpload(ctx)};
}
test('a file is a month file only when two or more sheets name a VAT category',()=>{
 assert.deepEqual(monthSheets(file).map(s=>s.name),['16%','0%','Exempt'],'in VAT order, without the guide and the unsupported sheet');
 assert.deepEqual(monthSheets({...file,sheets:[{name:'16%'},{name:'Notes'}]}),[]);
 assert.deepEqual(monthSheets({...file,standard_purchase:{id:'x',itax:true}}),[],'an iTax export keeps its own screen');
 assert.deepEqual(monthSheets({sheets:file.sheets}),[]);
});
test('the totals add in cents and an unreadable sheet makes the total incomplete',()=>{
 const t=monthTotals([{summary:summary()},{summary:summary({source_totals:{complete:true,net:0.2,vat:0,gross:0.2}})}]);
 assert.equal(t.net,100.3);assert.equal(t.gross,116.32);assert.equal(t.lines,4);assert.equal(t.complete,true);
 assert.equal(monthTotals([{summary:summary()},{error:'No'}]).complete,false);
 assert.equal(canStage({summary:summary({valid_count:0})}),false);assert.equal(canStage({error:'x'}),false);
});
test('a failure part way says what is staged and what is not',async()=>{
 const list=['16%','0%'].map(name=>({name,category:name,summary:summary()}));
 await assert.rejects(stageMonth(async p=>{if(p.sheet_name==='0%')throw Error('Connection lost.');return {};},{},list),/0%: Connection lost\. Already staged: 16%\./);
 await assert.rejects(stageMonth(async()=>{throw Error('Refused.');},{},list),/Nothing was staged/);
});
test('one check reads every sheet, one button stages the ticked ones, for one period',async()=>{
 const s=screen(p=>{
  if(p.action==='workbook_commit')return {new_count:2,duplicate_count:0,pending_count:0,rejected_count:0,rejections:[],auto_mapped_count:1,auto_reasons:{NO_CODES:1}};
  if(p.sheet_name==='Exempt')throw Error('Column A must be "Type".');
  return {standard_purchase:{summary:p.sheet_name==='0%'?summary({pending_count:1,pending_issues:[{row:3,invoice:'CN<1>',reason:'Original invoice missing.'}]}):summary()}};});
 s.open(file,{reporting_month:'2026-11'},()=>{});
 const submit=s.$('#editForm button[type=submit]');assert.equal(submit.disabled,true,'nothing can be staged before the check');
 await assert.rejects(s.shown.submit(new FormData(s.$('#editForm'))),/Check all sheets/);
 await s.$('#checkMonth').onclick();
 assert.deepEqual(s.calls.map(c=>[c.sheet_name,c.vat_category,c.period_start,c.period_end]),['16%','0%','Exempt'].map(n=>[n,n,'2026-11-01','2026-11-30']));
 assert.match(s.$('#monthTotals').textContent,/Column A must be "Type"/);assert.match(s.$('#monthTotals tfoot').textContent,/Not complete/);
 assert.match(s.$('#monthCheck').textContent,/CN<1>: Original invoice missing/);
 assert.equal(submit.disabled,true,'the pending credit note must be confirmed');
 const allow=s.$('[name=allow_pending_credit_details]');allow.checked=true;s.$('#monthCheck').onchange();assert.equal(submit.disabled,false);
 s.$('[name=confirm_client]').checked=true;s.calls.length=0;
 const done=await s.shown.submit(new FormData(s.$('#editForm')));
 assert.deepEqual(s.calls.map(c=>[c.action,c.sheet_name,c.confirmed_client_id,c.allow_pending_credit_details]),[['workbook_commit','16%','c1',false],['workbook_commit','0%','c1',true]],'the sheet that failed its check is not staged');
 s.shown.after(done);assert.equal(s.shown.title,'Purchases staged for review');assert.match(s.$('#editorBody').textContent,/2 · No codes/);assert.equal(s.$('[data-v6=rows]').dataset.id,'p1');
});
test('changing the period after the check asks for a new check',async()=>{
 const s=screen(()=>({standard_purchase:{summary:summary()}}));s.open(file,{reporting_month:'2026-11'},()=>{});
 await s.$('#checkMonth').onclick();assert.equal(s.$('#editForm button[type=submit]').disabled,false);
 const month=s.$('[name=reporting_month]');month.value='2026-10';month.onchange();
 assert.equal(s.$('#editForm button[type=submit]').disabled,true);
 await assert.rejects(s.shown.submit(new FormData(s.$('#editForm'))),/Check all sheets/);
});
test('the single-sheet screen stays one press away',async()=>{
 let opened=0;const s=screen(()=>({}));s.open(file,{},()=>opened++);s.$('#oneSheet').onclick();await tick();assert.equal(opened,1);
});
