import test from 'node:test';
import assert from 'node:assert/strict';
import {pendingCarry} from '../supabase/functions/staff-workspace-v12/credit-carry-rules.mjs';
const sub=(credit,ends_on='2026-01-31')=>({credit,ends_on});
test('a submitted return shows its carry-forward as pending, not counted',()=>{
 const p=pendingCarry({kind:'VAT',previous:null,submitted:sub(41120.5)});
 assert.equal(p.amount,41120.5);assert.equal(p.counted,false);assert.equal(p.from_ends_on,'2026-01-31');assert.equal(p.status,'Submitted');
});
test('nothing is shown once a later locked or filed return supplies the opening credit, or when there is no credit',()=>{
 assert.equal(pendingCarry({kind:'VAT',previous:{ends_on:'2026-01-31'},submitted:sub(9)}),null);
 assert.equal(pendingCarry({kind:'VAT',previous:null,submitted:sub(0)}),null);
 assert.equal(pendingCarry({kind:'PAYE',previous:null,submitted:sub(9)}),null);
 assert.equal(pendingCarry({kind:'VAT',previous:null,submitted:null}),null);
 assert.equal(pendingCarry({kind:'VAT',previous:{ends_on:'2025-12-31'},submitted:sub(9)}).amount,9,'a newer submitted return is still shown');
});
