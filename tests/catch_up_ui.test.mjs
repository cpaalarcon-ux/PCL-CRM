import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';
const F='../supabase/functions/staff-workspace-v12/',rd=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8'),{JSDOM}=createRequire(import.meta.url)('jsdom');
const {heldReasons,worthKnowing,figures,sourceCell,journalCell,yearMonths}=await import(F+'catch-up-rules.mjs'),{areaForStaffAction}=await import(F+'staff-access-control.mjs'),{catchUpAction}=await import(F+'catch-up-actions.ts');
const {rightsForRequest}=await import(F+'staff-action-rights.mjs'),{createCatchUpUI}=await import('../staff-catch-up.mjs');
const esc=x=>String(x??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
test('the actions are wired, sit in the projects area and are listed as rights',async()=>{
 const acts=['catch_up_read','catch_up_imports','catch_up_imports_submit','catch_up_imports_decide','catch_up_mappings'];
 for(const a of acts){assert.equal(areaForStaffAction(a),'projects',a);assert.ok(rd('staff-action-rights.mjs').includes(`'${a}'`),a);}
 for(const f of ['staff-action-rights.mjs','staff-rights-catalog.mjs'])assert.equal(rd(f),rd(F.slice(3)+f));
 assert.equal(await catchUpAction(null,{},{action:'other'}),undefined);assert.match(rd(F.slice(3)+'index.ts'),/catchUpAction\(tx,a,p,/);
 await assert.rejects(()=>catchUpAction(null,{category_code:'INTERN'},{action:'catch_up_read'}),/Accounting staff/);
 await assert.rejects(()=>catchUpAction(null,{category_code:'ASSISTANT'},{action:'catch_up_imports_decide',decision:'Confirmed'}),/different Supervisor/);
 await assert.rejects(()=>catchUpAction(null,{category_code:'MANAGER'},{action:'catch_up_imports_decide',decision:'Confirmed'},rightsForRequest({action:'period_import_review'},'projects')),/not available/);
});
const payroll=(x={})=>({kind:'Payroll',payload:{calculated:[{}],totals:{gross:50000,paye:5000,net_pay:40000},differences:[{row:2,field:'gross_tax',source:null},{row:2,field:'personal_relief',source:null}],...x}}),sales=(x={})=>({kind:'Sales',payload:{groups:[{net:100.1,vat:16},{net:.2,vat:0}],...x}});
test('only a summary that raises no question can be confirmed with others',()=>{
 assert.deepEqual(heldReasons(payroll()),[]);assert.match(worthKnowing(payroll())[0],/no column for tax before relief or personal relief/);
 const differs=heldReasons(payroll({differences:[{row:2,field:'shif',source:100,calculated:200},{row:3,field:'shif',source:1,calculated:2},{row:4,field:'paye',source:null}]}));assert.match(differs[0],/differ on SHIF \(2 employee rows\)/);assert.match(differs[1],/no PAYE/);
 assert.equal(heldReasons(payroll({issues:['x'],testing:true})).length,2);assert.match(heldReasons({...sales(),replaces_ids:['a']})[0],/replaces/);assert.match(heldReasons({...sales(),period_open:false})[0],/locked/);
 assert.deepEqual(heldReasons(sales({vat_calculated:true})),[]);assert.match(worthKnowing(sales({vat_calculated:true}))[0],/no VAT/);assert.equal(heldReasons(sales({entry:{lines:[{other:5}]}})).length,1);assert.equal(heldReasons(sales({groups:[]})).length,1);
 assert.deepEqual(figures(sales()),[['Net sales',100.3],['Output VAT',16]]);assert.deepEqual(figures(payroll())[1],['Gross pay',50000]);
});
test('a month shows the next thing to do',()=>{
 assert.equal(yearMonths('2026').length,12);assert.equal(sourceCell().state,'Missing');assert.equal(sourceCell({none:true}).state,'Nothing');
 assert.equal(sourceCell({imports:{Submitted:1,Confirmed:1}}).state,'To review');assert.equal(sourceCell({imports:{Returned:1}}).state,'Returned');assert.equal(sourceCell({imports:{Confirmed:1}}).tone,'ok');
 assert.equal(sourceCell({lines:5,unmapped:2,open:5}).state,'2 to map');assert.equal(sourceCell({lines:5,unmapped:0,open:3}).state,'3 to journal');assert.equal(sourceCell({lines:5,open:0}).state,'In journals');
 assert.equal(journalCell({Posted:2}).state,'2 posted');assert.equal(journalCell({Posted:2,Submitted:1}).state,'1 to approve');assert.equal(journalCell().state,'None');
});
// The page in a browser document, with a fictional server.
const cell=(state,tone)=>({state,tone}),month=(m,x={})=>({month:m,sales:cell('Missing','none'),purchases:cell('Missing','none'),payroll:cell('Missing','none'),bank:cell('Missing','none'),journals:cell('None','none'),...x});
const grid=role=>({year:'2026',today:'2026-12-29',me:{staff_id:'s',category_code:role},months:['2026-01','2026-02'],clients:[
 {project_id:'p1',client_id:'c1',client_name:'Fictional <b>One',has_year:true,year_open:true,months:[month('2026-01',{purchases:cell('3 to journal','wait')}),month('2026-02')]},
 {project_id:'p2',client_id:'c2',client_name:'Fictional Two',has_year:false,year_open:false,months:[month('2026-01',{sales:cell('To review','wait'),purchases:cell('2 to journal','wait')}),month('2026-02')]}]});
const sum=(id,x={})=>({import_id:id,project_id:'p1',client_name:'Fictional '+id,kind:'Sales',source_type:'ETIMS',starts_on:'2026-01-01',ends_on:'2026-01-31',status:'Submitted',revision:'4',prepared_by_name:'Someone',mine:false,figures:[['Net sales',100]],notes:'',held:[],know:[],can_decide:true,can_submit:false,...x});
async function page(role,answer){
 const dom=new JSDOM('<div id="editorBody"></div>');globalThis.document=dom.window.document;globalThis.FormData=dom.window.FormData;
 const calls=[],notes=[],request=async b=>{calls.push(b);const r=await answer(b);if(r===undefined)throw Error('No answer for '+b.action);return r;};
 const ui=createCatchUpUI({esc,request,notice:m=>notes.push(m),modal:(t,h)=>{document.querySelector('#editorBody').innerHTML=h;},openMonth(){},openSummary(){},openJournals(){}});
 await ui.open('2026');
 const $=s=>document.querySelector(s),settle=async()=>{for(let i=0;i<30;i++)await new Promise(r=>setImmediate(r));},click=async s=>{assert.ok($(s),s);$(s).click();await settle();};
 const send=async(form,value)=>{const f=$(form),b=[...f.querySelectorAll('button')].find(x=>!value||x.value===value),e=new dom.window.Event('submit',{cancelable:true});e.submitter=b;f.dispatchEvent(e);await settle();};
 return {calls,notes,$,click,send,text:()=>$('#editorBody').textContent,html:()=>$('#editorBody').innerHTML,check:s=>{$(s).checked=true;$(s).dispatchEvent(new dom.window.Event('change'));}};
}
test('the reviewer confirms the clean summaries together; held ones are listed apart',async()=>{
 let n=0;const p=await page('MANAGER',b=>b.action==='catch_up_read'?grid('MANAGER'):b.action==='catch_up_imports'?{imports:n++?[]:[sum('a'),sum('b'),sum('h',{held:['The file and Nexus differ on SHIF.']}),sum('m',{mine:true,can_decide:false})],max:1,min_note:10,more:false}:{done:b.imports[0].import_id==='a'?1:0,refused:b.imports[0].import_id==='a'?[]:[{client_name:'Fictional b',kind:'Sales',starts_on:'2026-01-01',reason:'The import changed.'}]});
 assert.equal([...document.querySelectorAll('b')].some(x=>x.textContent==='One'),false,'a client name is text');await p.click('[data-cu-tab="imports"]');
 assert.match(p.text(),/Ready to confirm together \(2\)/);assert.match(p.text(),/Open these one by one \(1\)/);assert.match(p.text(),/another person decides \(1\)/);assert.equal(document.querySelectorAll('[data-cu-pick]').length,2);assert.equal(document.querySelectorAll('[data-cu-pick]:checked').length,0,'nothing is ticked for the reviewer');
 await p.click('[data-cu-picks="ready"]');p.$('[name=note]').value='Compared with the exports';await p.send('[data-cu-decide]','Confirmed');assert.match(p.notes[0],/Tick the box/);
 p.$('[name=reviewed]').checked=true;await p.send('[data-cu-decide]','Confirmed');
 const sent=p.calls.filter(c=>c.action==='catch_up_imports_decide');assert.deepEqual(sent.map(c=>[c.decision,c.confirm_reviewed,c.imports]),[['Confirmed',true,[{import_id:'a',revision:'4'}]],['Confirmed',true,[{import_id:'b',revision:'4'}]]]);
 assert.match(p.text(),/1 summary confirmed/);assert.match(p.text(),/Fictional b.*The import changed/);
});
test('a run goes month by month, leaves out clients with no ledger year, and names what was not done',async()=>{
 const j=(id,x={})=>({journal_id:id,revision:'1',reference:'R-'+id,can_submit:true,stale:false,tie:{ok:true},...x});
 const p=await page('ASSISTANT',b=>({catch_up_read:grid('ASSISTANT'),month_journals_draft:{made:2,refreshed:0,skipped:[{label:'Payroll',reason:'No approved mapping.'}],groups:[{label:'Bank',state:'Blocked',problems:['1 line not mapped.'],left:[]}]},month_journals_read:{journals:[j('a'),j('b',{tie:{ok:false}}),j('c',{tie:null}),j('d',{can_submit:false})]},month_journals_submit:{sent:1,skipped:[]}})[b.action]);
 assert.equal(p.$('[data-cu-tab="map"]'),null);await p.click('[data-cu-all="yes"]');await p.click('[data-cu-tab="run"]');assert.match(p.text(),/left out of the journals: Fictional Two/);
 await p.click('[data-cu-run="draft"]');assert.deepEqual(p.calls.filter(c=>c.action==='month_journals_draft').map(c=>[c.project_id,c.month]),[['p1','2026-01']]);assert.match(p.text(),/2 journals drafted/);assert.match(p.text(),/No approved mapping/);assert.match(p.text(),/1 line not mapped/);
 await p.click('[data-cu-run="submit"]');assert.deepEqual(p.calls.find(c=>c.action==='month_journals_submit').journals,[{journal_id:'a',revision:'1'}],'only the draft that agrees with its records');assert.match(p.text(),/Not done \(2\)/);
});
test('purchase VAT of many months is confirmed with what the reviewer saw',async()=>{
 let left=1;const b=(key,x={})=>({key,mine:false,account_code:'61000',account_name:'Rent',rate:'16%',n:2,net:100,vat:16,...x}),vat=(id,x={})=>({project_id:id,client_name:'Fictional '+id,month:'2026-01',lines:3,matched:2,mixed:id==='p2',can_confirm:true,warning:'',held:[{n:1,reason:'Not in the export.'}],batches:[b('k'),b('own',{mine:true})],...x});
 const p=await page('SUPERVISOR',x=>x.action==='catch_up_read'?grid('SUPERVISOR'):x.action==='month_vat_read'?vat(x.project_id):{confirmed:2,left:x.project_id==='p1'?left--:0});
 await p.click('[data-cu-all="yes"]');await p.click('[data-cu-tab="run"]');await p.click('[data-cu-run="vat"]');assert.equal(document.querySelectorAll('[data-cu-vat]').length,2,'lines I imported are not offered');
 assert.ok(p.$('[name="used|p2"]'));assert.equal(p.$('[name="used|p1"]'),null);p.$('[name="used|p2"]').value='Mixed';p.$('[data-cu-vat-form] [name=note]').value='Compared suppliers and totals';p.$('[data-cu-vat-form] [name=reviewed]').checked=true;await p.send('[data-cu-vat-form]');
 const sent=p.calls.filter(c=>c.action==='month_vat_confirm');assert.deepEqual(sent.map(c=>[c.project_id,c.batches.join(),c.seen.k.vat,c.input_attribution]),[['p1','k',16,null],['p1','k',16,null],['p2','k',16,'Mixed']],'a long month is sent in parts');assert.match(p.text(),/6 lines confirmed/);
});
test('payroll mappings are copied as drafts and approved by a Partner who did not propose them',async()=>{
 const m=(code,x={})=>({routing_id:'r'+code,code,account:'60000',account_name:'Salaries',mine:false,by:'A Manager',...x}),maps={clients:[{client_id:'c1',client_name:'Source',payroll:true,active:[m('PAYE')],drafts:[]},{client_id:'c2',client_name:'Empty',payroll:true,active:[],drafts:[]},{client_id:'c3',client_name:'Waiting',payroll:true,active:[],drafts:[m('NITA')]},{client_id:'c4',client_name:'Own',payroll:true,active:[],drafts:[m('SHIF',{mine:true})]}]};
 const answer=role=>b=>({catch_up_read:grid(role),catch_up_mappings:maps,routing_map_copy:{saved:9,skipped:[{routing_code:'BONUS',issues:['Not active.']}]},routing_map_approve_batch:{approved:1}})[b.action];
 const p=await page('PARTNER',answer('PARTNER'));await p.click('[data-cu-tab="map"]');assert.ok(p.$('[data-cu-approve="c3"]'));assert.equal(p.$('[data-cu-approve="c4"]'),null);
 p.$('[data-cu-source]').value='c1';p.$('[data-cu-source]').onchange();await p.click('[data-cu-copies]');await p.click('[data-cu-map-copy]');assert.deepEqual(p.calls.find(c=>c.action==='routing_map_copy'),{action:'routing_map_copy',client_id:'c2',from_client_id:'c1',effective_from:'2026-01-01',modules:['Payroll']});assert.match(p.text(),/9 codes saved as drafts/);assert.match(p.text(),/BONUS.*Not active/);
 p.check('[data-cu-approve="c3"]');await p.click('[data-cu-map-approve]');assert.match(p.notes.at(-1),/read the codes/);assert.equal(p.calls.some(c=>c.action==='routing_map_approve_batch'),false);p.check('[data-cu-map-read]');await p.click('[data-cu-map-approve]');assert.deepEqual(p.calls.find(c=>c.action==='routing_map_approve_batch').routing_ids,['rNITA']);
 const q=await page('MANAGER',answer('MANAGER'));await q.click('[data-cu-tab="map"]');assert.equal(q.$('[data-cu-map-approve]'),null);
});
