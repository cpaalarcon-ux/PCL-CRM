import test from 'node:test';import assert from 'node:assert/strict';
import {readLetterLines,canConfirm} from '../supabase/functions/staff-workspace-v12/letter-reference-rules.mjs';
test('lines are read and checked',()=>{
 const o=readLetterLines('p000000001a, EL-1, 2026-01-15, , Cabinet 2\nA000000002B,EL-2');
 assert.equal(o.errors.length,0);assert.deepEqual(o.records.map(r=>[r.pin,r.reference,r.signed_on,r.expires_on,r.physical_location]),[['P000000001A','EL-1','2026-01-15',null,'Cabinet 2'],['A000000002B','EL-2',null,null,null]]);
 const b=readLetterLines('X1,EL-1\nP000000001A,\nP000000001A,EL-1,15/01/2026\nP000000001A,EL-3,2026-02-01,2026-01-01\nP000000001A,EL-4\nP000000001A,EL-4');
 assert.equal(b.errors.length,5);
});
test('confirmer rules',()=>{
 assert.equal(canConfirm({confirmerId:'a',recorderId:'b',category:'MANAGER',sole:false}).ok,true);
 assert.equal(canConfirm({confirmerId:'a',recorderId:'a',category:'MANAGER',sole:false}).ok,false);
 assert.equal(canConfirm({confirmerId:'a',recorderId:'a',category:'PARTNER',sole:true}).ok,true);
 assert.equal(canConfirm({confirmerId:'a',recorderId:'b',category:'SUPERVISOR',sole:true}).ok,false);
});
