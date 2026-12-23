import {test} from 'node:test';
import assert from 'node:assert/strict';
import {limits,performanceLimit} from '../scripts/uat-performance-limits.mjs';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

test('the temporary limit applies to all performance categories and roles',()=>{
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN'])
  for(const view of ['audit','firms','staff','communications','projects','time'])
   for(const kind of ['home','cold','warm','search','profile','save'])
    assert.equal(performanceLimit(role,kind,view),10000,`${role} ${kind} ${view}`);
 assert.deepEqual(Object.values(limits),[10000,10000,10000,10000,10000,10000]);
});

test('the hosted gate records the limit and still fails at ten seconds',()=>{
 const source=readFileSync(new URL('../scripts/hosted-role-access.mjs',import.meta.url),'utf8');
 const line=source.split('\n').find(row=>row.startsWith('function timing('));
 assert.ok(line);
 const logs=[],ctx={performanceLimit,failed:false,console:{log:line=>logs.push(line)}};
 vm.runInNewContext(line+'; timing("ASSISTANT","cold","projects",6354); timing("PARTNER","cold","audit",7562);',ctx);
 assert.equal(ctx.failed,false);
 assert.ok(logs.every(line=>line.includes('limit 10000ms')));
 vm.runInNewContext('timing("ASSISTANT","cold","time",10000)',ctx);
 assert.equal(ctx.failed,true);
 assert.ok(logs.at(-1).startsWith('PERF FAIL'));
});
