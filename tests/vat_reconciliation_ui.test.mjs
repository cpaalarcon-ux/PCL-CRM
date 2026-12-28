// VAT reconciliation tab, part 1: what each screen shows and sends. It never shows a month without files as clear. All data is fictional.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';
import {createVatReconUI} from '../staff-vat-recon.mjs';import {AREA_TABS,createTaxAreaUI} from '../staff-tax-area.mjs';
import {ACTION_RIGHTS} from '../staff-action-rights.mjs';import {areaForStaffAction} from '../supabase/functions/staff-workspace-v12/staff-access-control.mjs';
import {registryParameters,validateCanonicalRate} from '../supabase/functions/staff-workspace-v12/tax-registry.mjs';
const require=createRequire(import.meta.url),{JSDOM}=require(require.resolve('jsdom',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const read=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8'),tick=()=>new Promise(r=>setTimeout(r,5));
const none={output_vat:0,available:0,at_risk:0,reversal:0,expired:0,outcomes:{'Amend the return':1,Claim:0},buckets:{Passed:{lines:0,vat:0}}};
const finding={month:'2026-07',rule:'S02',title:'Sale missing from the filed return',invoice:'S2',party:'<b>Fictional</b>',pin:'P051234567Z',date:'2026-07-03',category:'16%',net:500,vat:80,outcome:'Amend the return',severity:'High',inferred:false,action:'Prepare an amended return for this month.'};
const client=(o={})=>({client:{company_name:'Fictional client',kra_pin:null},year:2026,months:[{month:'2026-07',filed:null,coverage:'No filed return on record',covered:false,findings:1,totals:none,sections:[{section:'B',label:'Section B',versions:0,lines:null}]}],totals:none,findings:[finding],finding_count:1,month:null,outcome:null,projects:[{project_id:'p1',project_name:'Fictional engagement'}],rule_approved:false,limit_key:'KE_VAT_INPUT_LIMIT',reviewer:true,leader:false,
 returns:[{return_id:'r1',month:'2026-07',amendment_no:0,filed_on:'2026-08-18',itax_reference:'KRA1',output_vat:160,input_vat:0,status:'Recorded',mine:true}],...o});
function setup(answer){const dom=new JSDOM('<div id="x"></div>'),el=dom.window.document.querySelector('#x'),calls=[],downloads=[];const ui=createVatReconUI({now:()=>new Date('2026-12-27T09:00:00Z'),download:(...a)=>downloads.push(a),request:async p=>{calls.push(p);return answer(p);}});return {dom,el,calls,downloads,ui};}
const firm={from:'2025-12',to:'2026-11',months:12,page:0,page_size:25,total:1,rows:[{client_id:'c1',company_name:'Fictional client',returns:0,confirmed:0,checked:0}]};

test('the tab opens on the firm list, then a client, a month, the forms and the download',async()=>{
 const s=setup(p=>p.action==='vat_recon_firm'?firm:p.action==='vat_recon_export'?{file_name:'a.csv',csv:'x'}:p.action==='vat_return_decide'?{status:'Confirmed'}:client({month:p.month||null}));
 s.ui.mount(s.el);await tick();assert.match(s.el.innerHTML,/do not say that a client is clear/);
 s.el.querySelector('[data-vr=client]').click();await tick();assert.deepEqual(s.calls.at(-1),{action:'vat_recon_read',client_id:'c1',year:2026});
 assert.match(s.el.innerHTML,/No filed return on record/);assert.doesNotMatch(s.el.innerHTML,/badge good/);assert.match(s.el.innerHTML,/time limit is not approved yet/);assert.match(s.el.innerHTML,/&lt;b&gt;Fictional/);
 s.el.querySelector('[data-vr=month]').click();await tick();assert.equal(s.calls.at(-1).month,'2026-07');assert(s.el.querySelector('[data-vr-kra]')&&s.el.querySelector('[data-vr-return]'));assert.match(s.el.innerHTML,/Never enter an iTax password/);
 s.el.querySelector('[data-vr=export]').click();await tick();assert.deepEqual(s.downloads,[['a.csv','x']]);
 const f=s.el.querySelector('[data-vr-return]');f.elements.filed_on.value='2026-08-18';f.elements.itax_reference.value='KRA1';f.elements.output_vat.value='160';f.elements.input_vat.value='0';
 f.dispatchEvent(new s.dom.window.Event('submit',{cancelable:true}));await tick();const sent=s.calls.find(c=>c.action==='vat_return_record');assert.equal(sent.month,'2026-07');assert.equal(sent.amendment_no,0);assert.deepEqual(Object.keys(sent.lumps),['B','C','D1','E']);
 const d=s.el.querySelector('[data-vr-decide]');d.dispatchEvent(new s.dom.window.SubmitEvent('submit',{cancelable:true,submitter:d.querySelector('[value=Confirmed]')}));await tick();assert.equal(s.calls.find(c=>c.action==='vat_return_decide').decision,'Confirmed');assert.match(s.el.innerHTML,/The return is confirmed/);
});
test('a refusal stays on the form and keeps what was typed',async()=>{
 const s=setup(p=>{if(p.action==='vat_recon_firm')return firm;if(p.action==='vat_return_record')throw Error('Output VAT does not agree');return client({month:'2026-07'});});
 s.ui.mount(s.el);await tick();s.el.querySelector('[data-vr=client]').click();await tick();
 const f=s.el.querySelector('[data-vr-return]');f.elements.itax_reference.value='KRA1';f.dispatchEvent(new s.dom.window.Event('submit',{cancelable:true}));await tick();
 assert.match(f.querySelector('[role=alert]').textContent,/does not agree/);assert.equal(f.elements.itax_reference.value,'KRA1');assert.equal(f.querySelector('button').disabled,false);
});
test('it sits in the Tax working area with its own rights',async()=>{
 assert.equal(AREA_TABS.at(-1),'VAT reconciliation');
 const dom=new JSDOM('<main></main>'),doc=dom.window.document,ui=createTaxAreaUI({doc,request:async()=>firm});doc.querySelector('main').innerHTML=ui.shell('',{tab:'VAT reconciliation'});await ui.paint();await tick();assert.match(doc.querySelector('[data-vat-recon]').innerHTML,/Fictional client/);
 assert.equal(read('staff-action-rights.mjs'),read('supabase/functions/staff-workspace-v12/staff-action-rights.mjs'));
 for(const [action,code] of Object.entries({vat_recon_read:'vatrecon.view',vat_recon_firm:'vatrecon.view',vat_recon_export:'vatrecon.export',vat_return_record:'vatrecon.create',vat_return_decide:'vatrecon.review'})){assert(ACTION_RIGHTS.find(r=>r.code===code).routes.includes(action),code);assert.equal(areaForStaffAction(action),'projects');}
 assert(!ACTION_RIGHTS.find(r=>r.code==='vatrecon.review').roles.includes('ASSISTANT'));
});
test('the claim time limit is its own kind of dated rule',()=>{
 assert.deepEqual(registryParameters('Claim time limit',{limit_months:'6',checkpoint_months:'6'}),{limit_months:6,checkpoint_months:6});assert.throws(()=>registryParameters('Claim time limit',{limit_months:6.5,checkpoint_months:6}),/whole months/);
 validateCanonicalRate('KE_VAT_INPUT_LIMIT','Claim time limit',{limit_months:6,checkpoint_months:6});assert.throws(()=>validateCanonicalRate('KE_VAT_INPUT_LIMIT','VAT',{treatment:'x'}),/Claim time limit/);
});
