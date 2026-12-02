import test from 'node:test';
import assert from 'node:assert/strict';
import {checkCreditRows,creditKey,readAmount,readDay} from '../supabase/functions/staff-workspace-v12/credit-batch-rules.mjs';
import {creditBatchResultHtml} from '../staff-proposals.mjs';
const row=(n,v)=>({row:n,values:{pin:'A123456789B',name:'Fictional Mlima Traders',type:'VAT carried forward',start:'2026-01-01',end:'2026-01-31',reference:'VAT-RET-JAN-26',amount:'41,120.50',...v}});
test('headings, dates and amounts are read plainly',()=>{
 assert.equal(creditKey('Credit type *'),'type');assert.equal(creditKey('Amount (KES)'),'amount');assert.equal(creditKey('Certificate or payment reference'),'reference');
 assert.equal(readDay('31/01/2026'),'2026-01-31');assert.equal(readDay('31/02/2026'),null);assert.equal(readAmount('KES 1,000.5'),1000.5);assert.equal(readAmount('-5'),null);assert.equal(readAmount(12.345),12.35);
});
test('a good row is recorded with the amount as written',()=>{
 const r=checkCreditRows([row(2,{}),{row:3,values:{}}]);assert.equal(r.errors.length,0);assert.equal(r.blank,1);
 assert.deepEqual(r.records[0],{row:2,pin:'A123456789B',name:'Fictional Mlima Traders',credit_type:'VAT_CARRIED_FORWARD',period_start:'2026-01-01',period_end:'2026-01-31',source_reference:'VAT-RET-JAN-26',erp_amount:41120.5});
});
test('each fault is named, and a repeated certificate is refused',()=>{
 const bad=checkCreditRows([row(2,{pin:'1'}),row(3,{pin:'C123456789D',type:'Magic'}),row(4,{pin:'D123456789E',end:'2025-12-31'}),row(5,{pin:'E123456789F',reference:'x'}),row(6,{pin:'F123456789G',amount:'abc'}),row(7,{pin:'G123456789H'}),row(8,{pin:'G123456789H',type:'vat carried forward'})]);
 assert.equal(bad.records.length,1);assert.equal(bad.errors.length,6);assert.match(bad.errors.find(e=>e.row===8).issue,/also on row 7/);
});
test('the preview offers the record button only before loading',()=>{
 const o={status:'PREVIEW',message:'1 ready',would_record:1,clients:[{client:'A',pin:'P',credit_type:'WHT_VAT',period_start:'2026-01-01',period_end:'2026-01-31',reference:'R-1',amount:10}]};
 assert.match(creditBatchResultHtml(o),/data-credit-batch="load"/);assert.doesNotMatch(creditBatchResultHtml({...o,status:'LOADED'}),/data-credit-batch="load"/);
});
