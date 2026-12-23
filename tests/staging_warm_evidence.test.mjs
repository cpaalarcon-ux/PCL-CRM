import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../scripts/hosted-role-access.mjs',import.meta.url),'utf8');
const start=source.indexOf('      // Prime the allowed routes and then measure warm revisits.');
const end=source.indexOf('      if(views.length>1){',start);
assert.ok(start>=0&&end>start,'warm loop exists');
async function scenario(slow){
 let tick=0,communicationsVisits=0,failed=false;
 const lines=[];
 const context={
  views:['communications','staff'],role:'MANAGER',stage:'',fullDocumentReads:0,
  page:{locator:()=>({count:async()=>1})},
  performance:{now:()=>tick},Date:{now:()=>10000},Math,
  limits:{warm:1500},requestTimings:[],
  console:{log:s=>lines.push(s)},
  openSection:async view=>{if(view==='communications'){communicationsVisits++;tick+=slow&&communicationsVisits===2?1600:100;}else tick+=100;},
  loaded:async()=>{},
  timing:(role,kind,view,ms)=>{if(ms>=1500)failed=true;},
 };
 await vm.runInNewContext('(async()=>{'+source.slice(start,end)+'})()',context);
 return {lines,failed,communicationsVisits};
}
test('a slow Manager sample collects two follow-ups but retains the failed gate',async()=>{
 const r=await scenario(true);
 assert.equal(r.failed,true);
 assert.equal(r.lines.filter(x=>x.startsWith('PERF WARM FOLLOW-UP ')).length,2);
 assert.ok(r.lines.some(x=>x.startsWith('PERF WARM FAILURE EVIDENCE ')));
});
test('passing samples do not add diagnostic navigation',async()=>{
 const r=await scenario(false);
 assert.equal(r.failed,false);
 assert.equal(r.communicationsVisits,2);
 assert.equal(r.lines.length,0);
});
