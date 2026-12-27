import test from 'node:test';import assert from 'node:assert/strict';
const {whyHeld,exportIndex,vatBatches}=await import('../supabase/functions/staff-workspace-v12/month-vat-rules.mjs');
const {readLine}=await import('../supabase/functions/staff-workspace-v12/etims-week-rules.mjs');
const PIN='P051234567A',line=(invoice,date,net,vat)=>readLine({sheet:'x',source_row:1,values:['Local',PIN,'Fictional supplier',date,invoice,'','',net,vat,'','','','','']});
const row=(invoice,date,net,vat,x={},n={})=>({row_id:invoice,source_row:1,dataset:'Purchases',route:2,account_code:'61000',account_name:'Office costs',period_start:'2026-11-01',normalized:{party_pin:PIN,party:'Fictional supplier',invoice:'|'+invoice,date,amount:net,vat,vat_category:vat?'16%':'Exempt',...n},...x});
const lines=[line('A1','2026-11-03',1000,160),line('A2','2026-11-04',500,0),line('A3','2026-11-05',2000,320),line('A9','2026-04-05',2000,320)],index=exportIndex(lines);
test('a line that agrees with the export in supplier, number, date and amounts needs no separate look',()=>{assert.equal(whyHeld(row('A1','2026-11-03',1000,160),index),'');assert.equal(whyHeld(row('A1','2026-11-03',1000,160.5),index),'','a rounding difference under one shilling');});
test('anything else is held with its reason',()=>{
 const h=(...a)=>whyHeld(row(...a),index);
 assert.match(h('A1','2026-11-04',1000,160),/Not in the eTIMS export/);assert.match(h('B7','2026-11-03',1000,160),/Not in the eTIMS export/);assert.match(h('A1','2026-11-03',1000,150),/not 16% of the net/);
 assert.match(h('A1','2026-11-03',1000,160,{account_code:null}),/Not mapped/);assert.match(h('A1','2026-11-03',-1000,-160),/Credit note/);assert.match(h('A1','2026-11-03',1000,160,{},{vat_category:'Unconfirmed'}),/category is not confirmed/);assert.match(h('A1','2026-11-03',1000,160,{},{vat:null}),/missing/);
 assert.match(h('A1','2026-11-03',1000,160,{route:3}),/Fixed asset/);assert.match(h('A1','2026-11-03',1000,160,{account_name:'Entertainment'}),/restricted/);assert.match(h('A1','2026-11-03',1000,160,{},{description:'Hotel stay'}),/restricted/);
 assert.match(h('A9','2026-04-05',2000,320),/six months/);assert.match(h('A1','2026-11-03',1000,160,{dataset:'Expenditure'}),/on its own/);assert.match(whyHeld(row('A1','2026-11-03',1000,160),exportIndex([])),/No eTIMS export/);
});
test('batches are by account and rate; exempt supplies are recorded with no claim',()=>{
 const v=vatBatches([row('A1','2026-11-03',1000,160),row('A3','2026-11-05',2000,320),row('A2','2026-11-04',500,0),row('B1','2026-11-04',1,0)],lines);
 assert.deepEqual(v.batches.map(b=>[b.key,b.n,b.net,b.vat,b.decision,b.vat_rate_key,b.income]),[['61000|16%',2,3000,480,'Eligible','KE_VAT_STANDARD','Allowable'],['61000|Exempt',1,500,0,'Excluded','KE_VAT_EXEMPT','Allowable']]);
 assert.equal(v.held[0].n,1);assert.equal(v.held[0].examples[0].invoice,'|B1');
});
