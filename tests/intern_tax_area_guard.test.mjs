import test from 'node:test';
import assert from 'node:assert/strict';
import {taxAreaAction} from '../supabase/functions/staff-workspace-v12/tax-area-actions.ts';
test('assigned Intern work cannot grant access to firm tax registers',async()=>{
 const tx=()=>{throw Error('Tax register queries must not run for a denied role');};
 for(const role of ['INTERN','ADMIN'])for(const action of ['tax_area_read','tax_calendar_read']){
  await assert.rejects(()=>taxAreaAction(tx,{category_code:role},{action}),/Tax registers require an authorised staff preparer/);
 }
 assert.equal(await taxAreaAction(tx,{category_code:'INTERN'},{action:'task_status'}),undefined);
});
