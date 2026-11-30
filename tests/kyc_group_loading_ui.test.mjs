import test from 'node:test';import assert from 'node:assert/strict';
const {loadInGroups}=await import('../staff-proposals.mjs');
const file=new File(['x'],'w.xlsx');
test('a load sends the same workbook again, with the batch reference, until nothing remains',async()=>{
 const sent=[],replies=[{status:'LOADED',batch_ref:'KP-20261130-AAAA',recorded:40,remaining:100,clients:[{client:'A'}]},{status:'LOADED',batch_ref:'KP-20261130-AAAA',recorded:40,remaining:60,clients:[{client:'B'}]},{status:'LOADED',batch_ref:'KP-20261130-AAAA',recorded:60,remaining:0,clients:[{client:'C'}]}];
 const progress=[];
 const out=await loadInGroups(async(up,o)=>{sent.push({ref:up.get('batch_ref'),mode:up.get('mode'),kind:o.uploadKind,name:up.get('file').name});return replies.shift();},file,'kyc_profile_batch',(n,left)=>progress.push([n,left]));
 assert.equal(sent.length,3);assert.equal(sent[0].ref,null);assert.equal(sent[1].ref,'KP-20261130-AAAA');assert.ok(sent.every(x=>x.mode==='load'&&x.kind==='kyc_profile_batch'&&x.name==='w.xlsx'));
 assert.equal(out.recorded,140);assert.equal(out.clients.length,3);assert.deepEqual(progress,[[40,100],[80,60],[140,0]]);assert.match(out.message,/140 recorded under KP-20261130-AAAA/);
});
test('a group that is refused stops the run and says what was already recorded',async()=>{
 const replies=[{status:'LOADED',batch_ref:'KE-20261130-BBBB',recorded:120,remaining:200,clients:[]},{status:'VALIDATION_FAILED',message:'This group was not recorded',errors:[{row:9}]}];
 const out=await loadInGroups(async()=>replies.shift(),file,'kyc_evidence_batch');
 assert.equal(out.status,'VALIDATION_FAILED');assert.equal(out.recorded_before,120);assert.equal(out.batch_ref,'KE-20261130-BBBB');
});
test('a request that fails part-way reports how much was recorded before it',async()=>{
 const replies=[{status:'LOADED',batch_ref:'KP-20261130-CCCC',recorded:40,remaining:40,clients:[]}];
 await assert.rejects(()=>loadInGroups(async()=>{if(replies.length)return replies.shift();throw Object.assign(new Error('The request failed.'),{});},file,'kyc_profile_batch'),e=>e.recorded===40&&e.batch_ref==='KP-20261130-CCCC');
});
test('a single small file is one request',async()=>{
 let n=0;const out=await loadInGroups(async()=>{n++;return {status:'LOADED',batch_ref:'KP-1',recorded:5,remaining:0,clients:[]};},file,'kyc_profile_batch');
 assert.equal(n,1);assert.equal(out.recorded,5);
});
