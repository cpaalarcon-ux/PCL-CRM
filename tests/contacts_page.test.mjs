import fs from 'node:fs';
// Contacts page, letters to leads and the log of calls with leads and third parties: what the screens offer and send.
import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {readFileSync} from 'node:fs';
import {createContactsUI} from '../staff-contacts.mjs';import {createPartyLogUI,localTime} from '../staff-party-log.mjs';import {createLettersUI} from '../staff-letters.mjs';
import {ACTION_RIGHTS} from '../staff-action-rights.mjs';import {areaForStaffAction} from '../supabase/functions/staff-workspace-v12/staff-access-control.mjs';
const require=createRequire(import.meta.url),{JSDOM}=require(require.resolve('jsdom',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8'),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),pause=()=>new Promise(r=>setTimeout(r,5));
function setup(replies,role='MANAGER'){
 const doc=new JSDOM('<main></main><div id="editorBody"></div>').window.document,calls=[],composed=[];let submit=null;
 const data={me:{staff_id:'m',category_code:role},firms:[{firm_id:'f',firm_code:'FA',legal_name:'Firm A'}],projects:[],suite:{contacts:[]}};globalThis.document=doc;globalThis.FormData=doc.defaultView.FormData;
 const field=(n,l,v='',t='text',x='')=>`<label>${esc(l)}<input name="${n}" type="${t}" value="${esc(v)}" ${x}></label>`,select=(n,l,items,v,blank='Choose…')=>`<label>${esc(l)}<select name="${n}"><option value="">${esc(blank)}</option>${items.map(i=>Array.isArray(i)?i:[i,i]).map(([k,t])=>`<option value="${esc(k)}"${k===v?' selected':''}>${esc(t)}</option>`).join('')}</select></label>`;
 const body=()=>doc.querySelector('#editorBody');
 const ctx={$:s=>doc.querySelector(s),esc,data:()=>data,firm:()=>'',today:()=>'2026-12-30',firmName:()=>'FA',shortDate:v=>String(v||'').slice(0,10),badge:x=>`[${esc(x)}]`,empty:t=>`<p>${esc(t)}</p>`,notice(m){calls.push({notice:m});},render(){},field,select,
  form:(h,b)=>`<form id="editForm">${h}<button type="submit">${b}</button></form>`,modal:(title,html,send)=>{body().innerHTML=`<h2>${esc(title)}</h2>${html}`;submit=send;},request:async p=>{calls.push(p);const r=replies[p.action];return typeof r==='function'?r(p):r||{};},
  page:{open:async()=>true,draw:(k,i,t,html,o)=>{doc.querySelector('main').innerHTML=(o.primaryHtml||'')+html;return doc.querySelector('main');}}};
 const tools={ctx,button:(a,l,id='',x='')=>`<button data-suite="${a}" data-id="${esc(id)}" ${x}>${esc(l)}</button>`,table:(h,rows)=>`<table>${rows.map(r=>`<tr>${r.map(c=>`<td>${c??''}</td>`).join('')}</tr>`).join('')}</table>`,area:(n,l,v='')=>`<label>${esc(l)}<textarea name="${n}">${esc(v)}</textarea></label>`,check:(n,l,y)=>`<label><input type="checkbox" name="${n}"${y?' checked':''}>${esc(l)}</label>`,clientOptions:()=>[['c','Client C']],compose:async p=>composed.push(p)};
 return {doc,main:()=>doc.querySelector('main'),body,calls,composed,tools,form:()=>doc.querySelector('#editForm'),send:()=>submit(new FormData(doc.querySelector('#editForm')))};
}
const row=x=>({source:'client',id:'k1',link_id:'c',entity:'Client C',person:'Fictional <b>Person</b>',email:'p@example.com',phone:'0700',firms:['f'],revision:'3',purpose:'Work for this client',...x});
const answer=(rows,view='all',x={})=>({total:rows.length,rows,view,query:'',page:0,page_size:25,has_more:false,counts:{all:3,client:1,lead:1,third:1,review:1,archived:0},sources:{lead:true,third:true},...x});

test('every new action has an owner area and a right, and both copies of the rights agree',()=>{
 const covered=new Set(ACTION_RIGHTS.flatMap(r=>r.routes));
 for(const f of ['contact-index-actions.ts','party-log-actions.ts'])for(const [,a] of read('supabase/functions/staff-workspace-v12/'+f).matchAll(/p\.action==='((?:contact_index|party_log)_\w+)'/g)){assert.ok(covered.has(a),a);assert.equal(areaForStaffAction(a),a.startsWith('contact')?'clients':'communications',a);}
 assert.equal(read('staff-action-rights.mjs'),read('supabase/functions/staff-workspace-v12/staff-action-rights.mjs'));
});
test('the page names each source, escapes names, and offers a change only to Managers and Partners',async()=>{
 const rows=[row(),row({source:'lead',id:'l1',link_id:'l1',person:'Lead',stage:'Contacted',opted_out:true}),row({source:'third',id:'t1',link_id:null,person:'Banker',check_overdue:true,verified_on:'2025-01-01'})];
 const s=setup({contact_index_list:answer(rows)}),ui=createContactsUI(s.tools);await ui.handle('contacts-open');
 const h=s.main().innerHTML;assert.ok(!h.includes('<b>Person</b>'));for(const x of ['Prospective client','Third party','Opted out of WhatsApp','Check overdue','To review'])assert.match(h,new RegExp(x));
 assert.ok(s.main().querySelector('[data-suite="contact-edit"][data-id="k1"]'));assert.equal(s.main().querySelectorAll('[data-suite="ctc-archive"]').length,1,'only a client contact is archived here');
 await ui.handle('ctc-letter','l1');await ui.handle('ctc-letter','t1');assert.deepEqual(s.composed.map(x=>x.recipient_kind),['Prospective client','Third party for the firm']);
 const a=setup({contact_index_list:answer(rows)},'ASSISTANT'),ua=createContactsUI(a.tools);await ua.handle('contacts-open');
 assert.equal(a.main().querySelector('[data-suite="contact-edit"],[data-suite="ctc-archive"]'),null);assert.match(a.main().innerHTML,/Propose client contact/);assert.ok(!/To review/.test(a.main().innerHTML));assert.equal(a.main().querySelectorAll('[data-suite="ctc-letter"]').length,1,'an Assistant writes to assigned clients only');
});
test('saving a contact asks for the twin check, and an unticked main contact is sent as such',async()=>{
 const s=setup({contact_index_list:answer([row({is_primary:true})])}),ui=createContactsUI(s.tools);await ui.handle('contact-edit','k1');s.form().elements.is_primary.checked=false;await s.send();
 const p=s.calls.at(-1);assert.equal(p.action,'contact_save');assert.equal(p.is_primary,false);assert.equal(p.check_duplicate,true);assert.equal(p.client_id,'c');assert.equal(p.revision,'3');
 const a=setup({},'ASSISTANT'),ua=createContactsUI(a.tools);await ua.handle('contact-new','c');await a.send();assert.equal('check_duplicate' in a.calls.at(-1),false,'a proposal is checked by the person who approves it');
});
test('a lead’s details replace the client’s only after a check',async()=>{
 const s=setup({contact_index_list:answer([row({source:'lead',id:'l1',link_id:'l1',person:'New Name',review_reason:'Different phone',match:{client:'Client C',person:'Old Name',email:'o@example.com'}})],'review')}),ui=createContactsUI(s.tools);
 await ui.handle('contacts-open');await ui.handle('ctc-decide','l1');const el=s.form().elements;assert.match(s.body().textContent,/New Name[\s\S]*Old Name/);assert.equal(el.verified_source.required,false);el.decision.value='lead';el.decision.onchange();assert.equal(el.verified_source.required,true);
});
test('the log shows a lead’s letters and entries, and closing one needs the outcome',async()=>{
 const entry={entry_id:'e',reference:'FA-1',happened_at:'2026-12-30T06:15:00Z',channel:'Call',direction:'Incoming',subject:'<i>S</i>',summary:'x',status:'Open',party:'P',party_kind:'Lead',owner_id:'m',firm_id:'f',lead_id:'l1',revision:1};
 const s=setup({party_log_list:{rows:[entry],letters:[{letter_id:'q',reference:'FA/COR/2026/00001',subject:'L',letter_date:'2026-12-30',status:'Draft'}],total:1,page:0,page_size:25,lead:{lead_id:'l1',firm_id:'f',company_name:'Prospect',stage:'Contacted'}},party_log_options:{leads:[{lead_id:'l1',company_name:'Prospect'}],contacts:[]}}),ui=createPartyLogUI(s.tools);
 await ui.handle('plg-lead','l1');assert.match(s.body().innerHTML,/FA\/COR\/2026\/00001/);assert.ok(!s.body().innerHTML.includes('<i>S</i>'));assert.match(s.body().textContent,/09:15/,'times are East Africa Time');
 await ui.handle('plg-new','l1',{});const el=s.form().elements;assert.equal(el.lead_id.value,'l1');assert.equal(el.resolution.required,false);el.status.value='Closed';el.status.onchange();assert.equal(el.resolution.required,true);el.channel.value='Meeting';el.channel.onchange();assert.equal(el.direction.required,false);
 assert.equal(localTime('2026-12-30T21:30:00Z'),'2026-12-31T00:30');
});
test('a letter to a lead shows the lead, the check and no client; one for a client asks for our authority',async()=>{
 const s=setup({correspondence_contacts:{contacts:[],signatories:[{staff_id:'p',full_name:'P'}]},party_log_options:{leads:[{lead_id:'l1',company_name:'Prospect',contact_name:'N'}],contacts:[]},correspondence_save:{letter_id:'q'}}),ui=createLettersUI(s.tools);
 await ui.compose({recipient_kind:'Prospective client',lead_id:'l1',firm_id:'f'});await pause();const el=s.form().elements,part=n=>!s.form().querySelector(`[data-part="${n}"]`).hidden;
 assert.equal(el.lead_id.value,'l1');assert.deepEqual(['client','contact','lead','checked','third','authority'].map(part),[false,false,true,true,false,false]);assert.equal(el.client_id.required,false);
 el.recipient_kind.value='Third party for a client';el.recipient_kind.onchange();assert.deepEqual(['client','contact','lead','checked','third','authority'].map(part),[true,false,false,true,true,true]);
 el.recipient_kind.value='Client';el.recipient_kind.onchange();assert.deepEqual(['client','contact','lead','checked','third','authority'].map(part),[true,true,false,false,false,false]);
});

test('the server knows the numbering it hands to the leads and third parties log',()=>{
 // A missing import here is a ReferenceError for every later action, and only the hosted server would show it.
 const src=fs.readFileSync(new URL('../supabase/functions/staff-workspace-v12/index.ts',import.meta.url),'utf8');
 assert.match(src,/partyLogAction\(tx,a,p,\{can:mayUse,number:nextNumber\}\)/);assert.match(src,/import \{[^}]*\bnextNumber\b[^}]*\} from '\.\/suite-actions\.ts'/);
});
