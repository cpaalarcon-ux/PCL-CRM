import test from 'node:test';
import assert from 'node:assert/strict';
import {pendingVatCredit} from '../supabase/functions/staff-workspace-v12/vat3-rules.mjs';
const d=x=>String(x).slice(0,10);
test('a submitted return shows its carry-forward as pending, not counted',()=>{
 const p=pendingVatCredit(null,{result:{carry_forward:41120.5},ends_on:'2026-01-31'},d);
 assert.equal(p.amount,41120.5);assert.equal(p.counted,false);assert.equal(p.from_ends_on,'2026-01-31');assert.equal(p.status,'Submitted');
});
test('nothing is shown once a locked or filed return supplies the opening credit, or when there is no credit',()=>{
 assert.equal(pendingVatCredit({result:{carry_forward:5}},{result:{carry_forward:9},ends_on:'2026-01-31'},d),null);
 assert.equal(pendingVatCredit(null,{result:{carry_forward:0},ends_on:'2026-01-31'},d),null);
 assert.equal(pendingVatCredit(null,undefined,d),null);
});
