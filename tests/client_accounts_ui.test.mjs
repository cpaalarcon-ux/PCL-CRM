import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {oldestFirst,netLabel,METHODS,EVIDENCE} from '../staff-client-accounts.mjs';
import {PAYMENT_METHODS,EVIDENCE_TYPES} from '../supabase/functions/staff-workspace-v12/suite-rules.mjs';
const read=x=>readFile(new URL('../'+x,import.meta.url),'utf8');
const open=[
 {kind:'invoice',id:'b',reference:'INV/2',doc_date:'2026-09-01',due_date:'2026-10-10',balance:5300},
 {kind:'previous',id:'a',reference:'INV/1',doc_date:'2026-09-01',due_date:'2026-09-15',balance:10000},
 {kind:'invoice',id:'c',reference:'INV/3',doc_date:'2026-11-01',due_date:'2026-11-10',balance:8000},
];
test('oldest due first fills each invoice before the next and never overpays one',()=>{
 assert.deepEqual([...oldestFirst(open,12000)],[['previous:a',10000],['invoice:b',2000]]);
 assert.deepEqual([...oldestFirst(open,50000)],[['previous:a',10000],['invoice:b',5300],['invoice:c',8000]]);
 assert.equal(oldestFirst(open,0).size,0);assert.equal(open[0].id,'b','the list itself is not reordered');
});
test('an invoice dated after the money was received is left out',()=>assert.deepEqual([...oldestFirst(open,50000,'2026-10-20').keys()],['previous:a','invoice:b']));
test('a negative net balance reads as credit available',()=>{assert.equal(netLabel(-1),'Credit available');assert.equal(netLabel(0),'Net amount due');assert.equal(netLabel(5),'Net amount due');});
test('the screen and the server offer the same methods and evidence types',()=>{assert.deepEqual(METHODS,[...PAYMENT_METHODS]);assert.deepEqual(EVIDENCE,[...EVIDENCE_TYPES]);});
test('the payment evidence is a text field, so a cheque number keeps its leading zeros',async()=>{
 const s=await read('staff-client-accounts.mjs');
 assert.match(s,/name="evidence_reference" type="text"/);
 assert.match(s,/ref\.disabled=file;doc\.disabled=!file/,'only one evidence field is active');
});
test('a repeated save uses the same request number',async()=>{
 const s=await read('staff-client-accounts.mjs');
 assert.match(s,/action:'billing_receipt_add',request_id/);
});
