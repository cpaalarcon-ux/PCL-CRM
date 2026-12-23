import {test} from 'node:test';
import assert from 'node:assert/strict';
import {limits,performanceLimit} from '../scripts/uat-performance-limits.mjs';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

test('temporary limits are confined to the approved Manager views',()=>{
  for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN'])
    for(const view of ['audit','firms','staff','communications'])
      for(const kind of ['home','cold','warm','search','profile','save']){
        const expected=role==='MANAGER'&&kind==='cold'&&['audit','firms'].includes(view)?10000:
          role==='MANAGER'&&kind==='warm'&&view==='communications'?2000:limits[kind];
        assert.equal(performanceLimit(role,kind,view),expected,`${role} ${kind} ${view}`);
      }
});

test('Manager warm Communications remains strictly below two seconds',()=>{
  const limit=performanceLimit('MANAGER','warm','communications');
  assert.ok(1879<limit);
  assert.ok(1999<limit);
  assert.ok(!(2000<limit));
  assert.equal(performanceLimit('PARTNER','warm','communications'),1500);
  assert.equal(performanceLimit('MANAGER','warm','staff'),1500);
});

test('the exception still fails at ten seconds and accepts the observed times',()=>{
  const limit=performanceLimit('MANAGER','cold','audit');
  for(const ms of [7068,8297,9999])assert.ok(ms<limit);
  for(const ms of [10000,10001])assert.ok(!(ms<limit));
});

test('the hosted timing gate records the scoped limit and retains all other failures',()=>{
  const source=readFileSync(new URL('../scripts/hosted-role-access.mjs',import.meta.url),'utf8');
  const line=source.split('\n').find(row=>row.startsWith('function timing('));
  assert.ok(line,'hosted gate exists');
  const logs=[];
  const ctx={performanceLimit,failed:false,console:{log:entry=>logs.push(entry)}};
  vm.runInNewContext(line+'; timing("MANAGER","cold","audit",7068); timing("MANAGER","cold","firms",8297);',ctx);
  assert.equal(ctx.failed,false);
  assert.equal(logs.filter(row=>row.includes('limit 10000ms')).length,2);
  vm.runInNewContext('timing("MANAGER","cold","staff",6000)',ctx);
  assert.equal(ctx.failed,true);
  assert.ok(logs.at(-1).includes('limit 6000ms'));
  ctx.failed=false;
  vm.runInNewContext('timing("MANAGER","cold","audit",10000)',ctx);
  assert.equal(ctx.failed,true);
  assert.ok(logs.at(-1).startsWith('PERF FAIL'));
});
