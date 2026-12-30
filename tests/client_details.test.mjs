// Client details: one page to see and update what is recorded about a client, in the order of the iTax taxpayer profile.
import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{JSDOM}=require(require.resolve('jsdom',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
import {PARTS,createClientDetailsUI} from '../staff-client-details.mjs';
import {createKycGridUI} from '../staff-kyc-grid.mjs';
import {clientProfile} from '../staff-client-profile.mjs';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),shortDate=v=>String(v||'').slice(0,10);
const dom=new JSDOM('<body><div id="content"><div id="clientTabHost"></div></div></body>');globalThis.document=dom.window.document;
const host=()=>{document.querySelector('#content').innerHTML='<div id="clientTabHost"></div>';return document.querySelector('#clientTabHost');};
const glance={client:{year_end_month:12},obligations:[{obligation_code:'VAT',applicable:'YES',registered:'?'}],activities:[],year_end:null,kyc:null};
const reply=(over={})=>async p=>{const r={client_glance:glance,workspace_section:{client_profile_page:{client_id:'c1',total:1,rows:[p.register==='owners'?{full_name:'Owner <One>',ownership_percentage:100}:{full_name:'Contact One'}]}},...over}[p.action];if(r instanceof Error)throw r;return r;};
const ui=(category,request,mountGrid=async h=>{h.textContent='grid';})=>createClientDetailsUI({esc,shortDate,request,data:()=>({me:{category_code:category}})},{mountGrid});

test('all six parts are on one page, with a list that moves between them and an update button on each',async()=>{
 const h=host();await ui('MANAGER',reply()).paint(h,'c1');
 assert.deepEqual([...h.querySelectorAll('[data-cd-part]')].map(b=>b.dataset.cdPart),PARTS.map(p=>p[0]));
 for(const [key] of PARTS)assert.ok(h.querySelector('#cd-'+key),key);
 assert.match(h.querySelector('#cd-owners').innerHTML,/Owner &lt;One&gt;/);assert.match(h.querySelector('#cd-tax').textContent,/VAT.*Confirmed.*Not checked/s);
 for(const key of ['tax','activities','owners','contacts','kyc'])assert.equal(h.querySelector(`#cd-${key} .cd-bar button`).dataset.id,'c1',key);
 const third=h.querySelectorAll('[data-cd-part]')[3];third.click();
 assert.equal(third.getAttribute('aria-current'),'true');assert.equal(h.querySelectorAll('[aria-current]').length,1);assert.equal(document.activeElement.id,'cd-h-owners');
});

test('staff who cannot use the forms see the record without update buttons, and a list they may not read says so in its own part',async()=>{
 const h=host();await ui('ASSISTANT',reply({workspace_section:Error('Not available to your account.')})).paint(h,'c1');
 assert.equal(h.querySelectorAll('.cd-bar button').length,0);
 assert.match(h.querySelector('#cd-owners').textContent,/Not available to your account/);assert.match(h.querySelector('#cd-tax').textContent,/VAT/);
});

test('a page drawn again keeps what was typed and not saved, and another client starts clean',async()=>{
 const row={key:'county',label:'County',state:'Missing',fact:null,optional:false,can_verify:false};let reads=0;
 const read=async p=>{reads++;return {client:{client_id:p.client_id,company_name:'Fictional Ltd',legal_structure:'Non-Individual'},rows:[row,{...row,key:'street_road',label:'Street / Road'}],source_kinds:['Online register'],note:''};};
 const grid=createKycGridUI({esc,shortDate,request:read,notice(){},data:()=>({me:{staff_id:'m',category_code:'MANAGER'},documents:[],suite:{}})},{show(){assert.fail('no window opens');}});
 let h=host();await grid.mount(h,'c1');
 const cell=h.querySelector('[data-kg="street_road"]');cell.value='Moi Avenue';cell.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
 h=host();await grid.mount(h,'c1');assert.equal(reads,1);assert.equal(h.querySelector('[data-kg="street_road"]').value,'Moi Avenue');assert.equal(h.querySelector('[data-kg-act="save"]').disabled,false);
 h=host();await grid.mount(h,'c2');assert.equal(reads,2);assert.equal(h.querySelector('[data-kg="street_road"]').value,'');
});

test('the status buttons are in the More menu, and badges sit on their own line under the name',()=>{
 const data={me:{category_code:'PARTNER'},clients:[{client_id:'c1',company_name:'Fictional Alpha Ltd',details_visible:true,record_status:'Active'}],projects:[],tasks:[],documents:[],firms:[],suite:{}};
 document.body.innerHTML=clientProfile({data,clientId:'c1',category:'PARTNER',esc,shortDate,badge:esc,staffName:x=>x,leader:true,tab:'details'});
 for(const b of document.querySelectorAll('[data-client-status][data-id],[data-client-held]'))assert.ok(b.closest('.page-more-body'),b.textContent);
 assert.ok(document.querySelector('.page-more-body [data-client-status="Dormant"]'));
 assert.ok(document.querySelector('.page-facts [data-cprofile-tab="documents"]'));assert.equal(document.querySelector('.page-head .badge'),null);
 assert.equal(document.querySelector('#clientTabHost').dataset.tab,'details');
});
