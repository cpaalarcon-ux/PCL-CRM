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

test('the hosted gate applies the temporary waiver without weakening save or expiry gates',()=>{
 const source=readFileSync(new URL('../scripts/hosted-role-access.mjs',import.meta.url),'utf8');
 const start=source.indexOf('const performanceWaiverExpires='),end=source.indexOf('// Staging-only failure evidence.',start);
 assert.ok(start>=0&&end>start,'waiver and timing implementation must exist');
 const implementation=source.slice(start,end);
 function check(kind,ms,now){
  const logs=[],clock=class extends Date{static now(){return now;}};
  const ctx={performanceLimit,failed:false,console:{log:line=>logs.push(line)},Date:clock};
  vm.runInNewContext(implementation+'\n timing("SUPERVISOR",'+JSON.stringify(kind)+',"documents",'+String(ms)+');',ctx);
  return {failed:ctx.failed,logs};
 }
 const before=Date.parse('2027-01-07T23:59:59Z'),expiry=Date.parse('2027-01-08T00:00:00Z');
 assert.match(check('cold',6354,before).logs[0],/^PERF PASS .*limit 10000ms/);
 const waived=check('cold',12064,before);assert.equal(waived.failed,false);assert.match(waived.logs[0],/^PERF WAIVED/);
 const expired=check('cold',12064,expiry);assert.equal(expired.failed,true);assert.match(expired.logs[0],/^PERF FAIL/);
 const save=check('save',10000,before);assert.equal(save.failed,true);assert.match(save.logs[0],/^PERF FAIL/);
 const invalid=check('warm',NaN,before);assert.equal(invalid.failed,true);assert.match(invalid.logs[0],/^PERF FAIL/);
});
