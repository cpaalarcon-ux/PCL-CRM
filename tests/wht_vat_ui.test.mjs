import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8');
test('the schedule screen draws the server figures, offers only what is allowed, and holds no rate',async()=>{
 const listeners=[];globalThis.document={addEventListener:(t,fn)=>listeners.push(fn),querySelectorAll:()=>[]};
 const {createWhtVatUI,WHTVAT_NOTE}=await import('../staff-whtvat.mjs');
 let html='',reqs=[];const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const line=(id,o)=>({line_id:id,status:'Active',supplier_name:'Fictional Supplier',supplier_pin:'P000000001A',invoice_no:'0001',invoice_date:'2026-10-06',invoice_net:1000,payment_date:'2026-11-05',pay_by:'2026-11-12',rate:2,vat_whole:20,purchase_posted:true,journal_state:'Not in a journal',codes:[{state:'Inherited',routing_code:'STOCK',tb_code:'50000',name:'Purchases'}],...o});
 const data={client_pin:'P051234567Z',rate:{rate:2,label:'Withholding VAT by appointed agent'},setup:[{key:'agent',ok:true,text:''},{key:'rate',ok:true,text:''},{key:'chart',ok:true,text:''}],
  schedule:[line('l1'),line('l2',{status:'Voided',void_reason:'Paid on a later date.',codes:[]}),line('l3',{journal_state:'Posted',journal_reference:'WHTVAT-2026-11',purchase_posted:false,codes:[{state:'Missing',reason:'No codes.',suggestion:{routing_code:'EXP01',tb_code:'61010',name:'Fuel',from:'earlier purchases'}}]})],
  schedule_totals:{active:2,exact:40,whole:40},waiting:[{line_id:'w1',supplier_name:'<b>Bad</b>',supplier_pin:'P000000002B',invoice_no:'0009',invoice_date:'2026-10-06',payment_date:'2026-11-06',invoice_net:50,vat_whole:1,state:'Held',reason:'No purchase yet.',choices:[]},
   {line_id:'w2',supplier_name:'Two',supplier_pin:'P000000002B',invoice_no:'0010',invoice_date:'2026-10-06',payment_date:'2026-11-06',invoice_net:50,vat_whole:1,state:'Awaiting confirmation',reason:'',choices:[],chosen:{by:'Fictional Assistant',reason:'Seen on paper.',purchase:null},can_confirm:true}],
  journal:{to_enter:1,drafts:[]},months:[{month:'2026-11',withheld:40,remitted:0,balance:40,overdue:20,next_due:'2026-11-12'}],bank:[{row_id:'b1',date:'2026-11-30',unlinked:40}],exact_matches:[{month:'2026-11'}],remittances:[],reconciliation:{as_at:'2026-11-30',register:40,ledger:20,difference:20,not_posted:20}};
 const ctx={$:()=>({open:false,classList:{add(){}}}),esc,field:(n,l,v)=>`<input name="${n}" value="${v}">`,select:(n,l,o)=>`<select name="${n}">${o.map(x=>`<option>${esc(x[1])}</option>`).join('')}</select>`,form:h=>h,modal:(t,h)=>{html=h;},request:async x=>{reqs.push(x.action);return data;},notice(){},projectName:()=>'Fictional project'};
 const ui=createWhtVatUI(ctx,{back(){}});await ui.open('p1','2026-11');
 assert.deepEqual(reqs,['whtvat_read']);
 assert.match(html,/Rate in force at the end of 2026-11: <b>2%<\/b>/);assert.match(html,/STOCK \/ 50000/);assert.match(html,/Codes missing/);assert.match(html,/Suggested: EXP01 \/ 61010/);assert.match(html,/Voided: Paid on a later date\./);
 assert.match(html,/data-whtvat="void" data-id="l1"/);for(const id of ['l2','l3'])assert.doesNotMatch(html,new RegExp(`data-whtvat="void" data-id="${id}"`),'a voided or posted line offers nothing');
 assert.match(html,/2 payments · VAT withheld <b>40\.00<\/b>/);assert.match(html,/Waiting for its purchase/);assert.match(html,/data-whtvat="confirm" data-id="w2"/);assert.doesNotMatch(html,/<b>Bad/);
 assert.doesNotMatch(html,/data-whtvat="upload"[^>]*disabled/);assert.match(html,/data-whtvat="remit" data-id="2026-11"/);assert.match(html,/data-whtvat="remit-match"/);
 assert.doesNotMatch(html,/name="(routing_code|tb_code)"|undefined|NaN/,'no code is ever asked for');
 // A client that is not an agent, or a missing rate: nothing can be added, and the reason is shown.
 Object.assign(data,{rate:{error:'There is no approved withholding VAT rate covering 2026-11-30.'},setup:[{key:'agent',ok:false,text:'This client is not recorded as an appointed withholding VAT agent.'},{key:'rate',ok:false,text:'There is no approved withholding VAT rate covering 2026-11-30.'}],schedule:[],waiting:[],months:[],exact_matches:[],schedule_totals:{active:0,exact:0,whole:0},journal:{to_enter:0,drafts:[]}});
 await ui.open('p1','2026-11');
 assert.match(html,/not recorded as an appointed/);assert.match(html,/There is no approved withholding VAT rate/);for(const a of ['upload','manual','export'])assert.match(html,new RegExp(`data-whtvat="${a}"[^>]*disabled`));
 assert.match(WHTVAT_NOTE,/rule in force on that date/);
});
test('the screens are wired, the chain is cache-busted, and no rate or formula lives in the browser code',()=>{
 const ui=rd('staff-whtvat.mjs'),wh=rd('staff-withholding.mjs'),cr=rd('staff-credits.mjs');
 assert.match(wh,/staff-whtvat\.mjs\?v=20261116-whtvat-v1/);assert.match(wh,/data-wht="whtvat"|button\('whtvat'/);assert.match(wh,/whtvat\.open\(/);
 assert.match(rd('staff-workspace-v6.mjs'),/staff-withholding\.mjs\?v=20261116-whtvat-v1/);assert.match(rd('staff-pilot.mjs'),/staff-workspace-v6\.mjs\?v=20261119-drafts2-v1/);
 assert.match(rd('staff-suite.mjs'),/staff-credits\.mjs\?v=20261116-whtvat-v1/);assert.match(rd('staff-pilot.mjs'),/staff-suite\.mjs\?v=20261119-fixes-v1/);
 for(const a of ['whtvat_read','whtvat_agent_add','whtvat_agent_void','whtvat_agent_export','whtvat_recheck','whtvat_choose','whtvat_confirm','whtvat_withdraw','whtvat_journal','whtvat_remit_link','whtvat_remit_unlink'])assert.match(ui,new RegExp(a));
 assert.match(cr,/whtvat_certificate_line/);assert.match(cr,/whtvat_read/);
 assert.doesNotMatch(ui,/Math\.ceil|Math\.round|\*\s*rate|rate\s*\*/,'the browser shows server amounts; it never computes one');
 assert.match(rd('supabase/functions/staff-workspace-v12/staff-access-control.mjs'),/whtvat_/);
 assert.match(rd('supabase/functions/staff-workspace-v12/index.ts'),/whtVatAction\(tx,a,p\)/);assert.match(rd('supabase/functions/staff-workspace-v12/index.ts'),/requireActionRight\(tx,a,\{action:'whtvat_upload'\}\);return whtVatUpload/);
 assert.match(rd('supabase/functions/staff-workspace-v12/credit-actions.ts'),/certificateState/);
});
