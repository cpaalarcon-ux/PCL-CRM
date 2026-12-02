import test from 'node:test';import assert from 'node:assert/strict';
import {requiredDisclosures,DISCLOSURES} from '../supabase/functions/staff-workspace-v12/annual-pack-wording.mjs';
const need=(refs,form)=>requiredDisclosures({noteRefs:refs,form}).filter(d=>!d.optional).map(d=>d.code);
test('share capital, the tax note and the provisions movement are required when they apply; dividends and post-employment never are',()=>{
 const all=need(['TAX','PROV','STAFF'],'Company');
 for(const code of ['SHARE_CAPITAL','TAX_NOTE','PROVISIONS_MOVEMENT'])assert.ok(all.includes(code),code+' is required');
 for(const code of ['DIVIDENDS','POST_EMPLOYMENT'])assert.equal(DISCLOSURES.find(d=>d.code===code).optional,true,code+' stays optional');
 assert.ok(!all.includes('DIVIDENDS')&&!all.includes('POST_EMPLOYMENT'));
 const none=need([],'Company');
 assert.ok(none.includes('SHARE_CAPITAL'),'a company always needs share capital');
 assert.ok(!none.includes('TAX_NOTE'),'no tax in the statements, no tax note');assert.ok(!none.includes('PROVISIONS_MOVEMENT'),'no provisions, no provisions movement');
 assert.ok(!need(['TAX','PROV'],'Partnership').includes('SHARE_CAPITAL'),'only companies have share capital');
});
