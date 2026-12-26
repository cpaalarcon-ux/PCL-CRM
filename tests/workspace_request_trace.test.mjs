import test from 'node:test';
import assert from 'node:assert/strict';
import {workspaceTraceAction,createWorkspaceReadTrace,measureWorkspaceRead} from '../supabase/functions/staff-workspace-v12/workspace-read-performance.mjs';
test('only fixed read actions are traced',()=>{
 assert.equal(workspaceTraceAction({action:'workspace_section',section:'finance_registers',kind:'invoice_page'}),'finance_invoice_page');
 assert.equal(workspaceTraceAction({action:'workspace_section',section:'finance_registers',kind:'finance_page'}),'finance_register_page');
 assert.equal(workspaceTraceAction({action:'login',password:'fictional'}),null);
 assert.equal(workspaceTraceAction({action:'invoice_save'}),null);
});
test('trace retains fixed labels and durations, never raw request or exception values',async()=>{
 let time=10;const logs=[];
 const trace=createWorkspaceReadTrace('workspace',{now:()=>time,id:()=>'fictional-trace',log:value=>logs.push(value)});
 trace.setRole('PARTNER');
 trace.record('fictional-secret',100,true);
 await trace.measure('session_touch',async()=>{time+=23});
 await assert.rejects(trace.measure('scoped_actor',async()=>{time+=12;throw Error('private-fictional-error')}));
 await measureWorkspaceRead('PARTNER','core_snapshot',async()=>{time+=7;return 1},{now:()=>time,trace});
 const result=trace.finish(false);
 assert.deepEqual(result.phases,[{phase:'session_touch',elapsed_ms:23,ok:true},{phase:'scoped_actor',elapsed_ms:12,ok:false},{phase:'core_snapshot',elapsed_ms:7,ok:true}]);
 assert.equal(result.elapsed_ms,42);
 assert.equal(result.role,'PARTNER');
 assert.equal(logs.length,1);
 assert.equal(trace.finish(true),undefined);
 assert.doesNotMatch(JSON.stringify(logs),/fictional-secret|private-fictional-error/);
});
test('trace is bounded and logging failure cannot disrupt successful reads',()=>{
 const trace=createWorkspaceReadTrace('workspace',{id:()=>'fictional-trace',log(){throw Error('logging unavailable')}});
 trace.setRole('fictional-identity');
 for(let i=0;i<100;i++)trace.record('core_snapshot',i,true);
 const result=trace.finish(true);
 assert.equal(result.role,'UNKNOWN');assert.equal(result.phases.length,64);
});
