import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createClientYearSaveFlow} from '../staff-client-year-save-flow.mjs';
const fields=()=>new Map([['starts_on','2026-01-01'],['ends_on','2026-12-31'],['action','unauthorized_override'],['project_id','wrong-project']]);
test('client year creation confirms the write without global workspace or ledger report reload',async()=>{
 const calls=[],confirmed=[];
 const flow=createClientYearSaveFlow({projectId:'P1',request:async x=>{calls.push(x);return {period_id:'YEAR1'};},onSaved:x=>confirmed.push(x)});
 assert.equal(flow.options.refreshWorkspace,false);
 const saved=await flow.save(fields());assert.equal(confirmed.length,0);
 flow.afterSave(saved);
 assert.deepEqual(calls,[{action:'ledger_period_create',project_id:'P1',starts_on:'2026-01-01',ends_on:'2026-12-31'}]);
 assert.deepEqual(confirmed,[{period_id:'YEAR1',project_id:'P1',starts_on:'2026-01-01',ends_on:'2026-12-31'}]);
});
test('rejected or uncertain write is not retried and does not produce a false confirmation',async()=>{
 for(const request of [async()=>{throw Error('Permission denied')},async()=>({}),async()=>null]){
  let calls=0,confirmed=0;
  const flow=createClientYearSaveFlow({projectId:'P1',request:async x=>{calls++;return request(x);},onSaved:()=>confirmed++});
  await assert.rejects(()=>flow.save(fields()),/Permission denied|No new year reference/);
  assert.equal(calls,1);assert.equal(confirmed,0);
 }
});
test('accounting UI opens the heavy report only on explicit Open client accounting action',()=>{
 const source=fs.readFileSync(new URL('../staff-ledger.mjs',import.meta.url),'utf8');
 assert.match(source,/createClientYearSaveFlow\(\{projectId:pid,request,onSaved:year=>/);
 assert.match(source,/if\(pid!==year.project_id\)return/);
 assert.match(source,/btn\('open-created-year','Open client accounting',year.period_id\)/);
 assert.match(source,/flow.save,flow.afterSave,flow.options/);
 assert.match(source,/if\(a==='open-created-year'\)\{await open\(pid,id\);return;\}/);
});
