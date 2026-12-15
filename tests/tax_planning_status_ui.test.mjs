import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import fs from 'node:fs';
const require=createRequire(import.meta.url),{JSDOM}=require(require.resolve('jsdom',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const dom=new JSDOM('<body><div id="out"></div></body>',{url:'https://backend-staging-foundation.pcl-crm.pages.dev/staff-pilot'});
globalThis.document=dom.window.document;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const calls=[],shown=[],notices=[];let reply={};
const request=async p=>{calls.push(p);const r=reply[p.action];return typeof r==='function'?r(p):r;};
const ctx={esc,request,notice:(m,e)=>notices.push([m,e]),form:(h,b)=>`<form>${h}<button>${b}</button></form>`};
const {createTaxStatusUI}=await import('../staff-tax-status.mjs');
const ui=createTaxStatusUI(ctx,{payload:a=>({action:a,period_id:'p'}),show:(t,h,submit,done,options)=>{shown.push({t,h,submit,done,options});document.querySelector('#out').innerHTML=h;},defaults:()=>({as_of:'2026-01-31'})});
const click=async(a,id)=>{document.querySelector(`[data-tps="${a}"]${id?`[data-id="${id}"]`:''}`).click();await new Promise(r=>setTimeout(r,10));};
const fd=o=>{const m=new Map(Object.entries(o));return {get:k=>m.get(k)??null};};
const col=o=>({income:900,expenses:0,profit:900,indicative_tax:270,output_vat:0,input_vat:0,vat_payable:0,gross_pay:0,paye:0,shif:0,ahl:0,nssf:0,nita:0,payroll_remittances:0,wht:0,...o});
const row=o=>({pack_id:'k1',reference:'TPS-ABC123-20260131-01',as_of:'2026-01-31',fingerprint:'a'.repeat(64),generated_name:'A. Staff',generated_at:'2026-02-01T08:00:00Z',confirmed:false,can_confirm:true,confirm_blocked:'',...o});
const data=register=>({model:{client:{name:'Fictional client'},as_of:'2026-01-31',is_final:false,status_word:'Draft',month:col(),ytd:col({income:1800}),lights:[{code:'GATE',label:'Report checks',state:'Open',detail:'Sources missing.'}]},fingerprint:'b'.repeat(64),register,can_generate:true});

test('the screen shows the month beside the year to date and disables Confirm for the generator',async()=>{
 ui.open();assert.match(shown.at(-1).h,/name="as_of"/);
 reply={ledger_tps_read:data([row({can_confirm:false,confirm_blocked:'Someone else confirms a report you generated.'}),row({pack_id:'k2',reference:'TPS-ABC123-20260130-01',can_confirm:true})])};
 assert.equal(shown.at(-1).options?.refreshWorkspace,false);
 const out=await shown.at(-1).submit(fd({as_of:'2026-01-31'}));assert.equal(calls.at(-1).action,'ledger_tps_read');await shown.at(-1).done(out);
 const t=document.querySelector('#out').textContent;assert.match(t,/Year to date/);assert.match(t,/1,800/);assert.match(t,/Someone else confirms a report you generated/);
 assert.equal(document.querySelector('[data-tps="confirm"][data-id="k1"]').disabled,true);assert.equal(document.querySelector('[data-tps="confirm"][data-id="k2"]').disabled,false);
});
test('confirming sends the pack and the lookup shows names, staff IDs and the Confirmed badge',async()=>{
 reply={ledger_tps_confirm:{confirmed:true},ledger_tps_read:data([row({confirmed:true,confirmed_name:'B. Lead',confirmed_at:'2026-02-02T08:00:00Z',can_confirm:false})]),
  ledger_tps_lookup:{reference:'TPS-ABC123-20260131-01',as_of:'2026-01-31',fingerprint:'a'.repeat(64),generated_at:'2026-02-01T08:00:00Z',generated_by_name:'A. Staff',generated_by_staff_id:'pcl0009',tax_lead_confirmed:true,events:[{event:'TaxLeadConfirmed',by:'B. Lead',staff_id:'pcl0004',at:'2026-02-02T08:00:00Z'}],note:'Staff only.'}};
 await click('confirm','k2');assert.equal(calls.find(c=>c.action==='ledger_tps_confirm').pack_id,'k2');
 await click('lookup');assert.equal(shown.at(-1).options?.refreshWorkspace,false);const out=await shown.at(-1).submit(fd({reference:'TPS-ABC123-20260131-01'}));assert.equal(calls.at(-1).action,'ledger_tps_lookup');await shown.at(-1).done(out);
 const t=document.querySelector('#out').textContent;assert.match(t,/pcl0009/);assert.match(t,/pcl0004/);assert.match(t,/Confirmed/);
});
