import assert from 'node:assert/strict';
import test from 'node:test';
import {engagementAction} from '../supabase/functions/staff-workspace-v12/engagement-actions.ts';

const request={
 action:'owner_pin_amend',
 client_id:'45d072b0-712b-4b9a-8dbb-4ca0be2a846d',
 owner_id:'580f8f21-debb-4000-b814-06152123dafa',
 revision:'3',
 kra_pin:' a000000000x ',
 evidence_reference:'Confirmation.xlsx · Owners row 2',
};
const manager={category_code:'MANAGER',staff_id:'manager',auth_user_id:'manager-auth'};

function fixture(owner={revision:'3',kra_pin:'A111111111Z'}){
 const calls=[];
 const tx=async (parts,...values)=>{
  const sql=parts.join('?').replace(/\s+/g,' ').trim();
  calls.push({sql,values});
  if(sql.startsWith('select o.revision'))return owner?[owner]:[];
  if(sql.startsWith('update erp_private.beneficial_owners'))return [{revision:'4'}];
  if(sql.startsWith('select verified_by'))return [{verified_by:'reviewer'}];
  if(sql.startsWith('select coalesce(max(version_number)'))return [{n:0}];
  return [];
 };
 tx.json=value=>value;
 tx.array=value=>value;
 return {tx,calls};
}

test('corrects the existing owner in scope, cites the source and reopens verified KYC',async()=>{
 const {tx,calls}=fixture();
 assert.deepEqual(await engagementAction(tx,manager,request),{ok:true});
 assert.match(calls[0].sql,/o\.client_id=\?.*client_allowed\(o\.client_id\).*for update of o/);
 assert.deepEqual(calls[0].values,[request.owner_id,request.client_id]);
 const writes=calls.filter(({sql})=>/^(insert into|update) erp_private\.beneficial_owners/.test(sql));
 assert.equal(writes.length,1);
 assert.match(writes[0].sql,/^update .* set kra_pin=\?,updated_by=\? where owner_id=\? and client_id=\?/);
 assert.deepEqual(writes[0].values,['A000000000X',manager.staff_id,request.owner_id,request.client_id]);
 const audit=calls.find(({sql})=>sql.includes("'PIN_AMENDED'"));
 assert.equal(audit.values.at(-1).evidence_reference,request.evidence_reference);
 assert.ok(calls.some(({sql})=>sql.includes('set verified_by=null')));
});

test('rejects an invalid PIN, an inaccessible owner, a stale edit and a non-leader',async()=>{
 const {tx,calls}=fixture();
 await assert.rejects(engagementAction(tx,manager,{...request,kra_pin:'invalid'}),{status:400});
 await assert.rejects(engagementAction(tx,manager,{...request,revision:'2'}),{status:409});
 await assert.rejects(engagementAction(fixture(null).tx,manager,request),{status:403});
 await assert.rejects(engagementAction(tx,{...manager,category_code:'SUPERVISOR'},request),{status:403});
 assert.ok(calls.every(({sql})=>sql.startsWith('select')));
});

test('retrying the same PIN produces no further audit event or KYC change',async()=>{
 const {tx,calls}=fixture({revision:'4',kra_pin:'A000000000X'});
 assert.deepEqual(await engagementAction(tx,manager,request),{ok:true,unchanged:true});
 assert.equal(calls.length,1);
});
