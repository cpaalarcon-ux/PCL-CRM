import test from 'node:test';
import assert from 'node:assert/strict';
import {modulesForView,mergeWorkspaceModules,retryWorkspaceRead,workspaceReadTransportError,WORKSPACE_READ_TIMEOUTS} from '../staff-workspace-read-policy.mjs';
import {workspaceModules,measureWorkspaceRead} from '../supabase/functions/staff-workspace-v12/workspace-read-performance.mjs';

test('work history and document history are loaded only when needed; unknown views remain complete',()=>{
 assert.deepEqual(modulesForView('finance'),[]);
 assert.deepEqual(modulesForView('tax'),[]);
 assert.deepEqual(modulesForView('projects'),['work_history']);
 assert.deepEqual(modulesForView('task'),['work_history']);
 assert.deepEqual(modulesForView('documents'),['document_history']);
 assert.deepEqual(modulesForView('future'),['work_history','document_history']);
 assert.deepEqual(mergeWorkspaceModules(['document_history'],['work_history']),['work_history','document_history']);
 assert.equal(workspaceModules(undefined),null);
 assert.deepEqual([...workspaceModules([])],[]);
 assert.deepEqual([...workspaceModules(['work_history','work_history'])],['work_history']);
 for(const value of [null,{},['unknown'],['work_history',null]])assert.throws(()=>workspaceModules(value),/Invalid workspace module/);
});
test('transient workspace read failure retries exactly once with the configured limit',async()=>{
 const failures=[Object.assign(Error('transient'),{status:503}),workspaceReadTransportError(new DOMException('timeout','AbortError')),workspaceReadTransportError(new TypeError('network'))];
 for(const action of ['workspace','workspace_landing','release_info'])for(const failure of failures){
  let attempts=0,delays=0;
  const result=await retryWorkspaceRead({action},async attempt=>{attempts++;if(!attempt)throw failure;return 'ok';},{delay:async()=>{delays++;}});
  assert.equal(result,'ok');assert.equal(attempts,2);assert.equal(delays,1);
 }
 assert.ok(WORKSPACE_READ_TIMEOUTS.workspace>30000);
});
test('credentials, mutations, file transfers, policy denial, rate limit and persistent failures are not retried',async()=>{
 for(const action of ['login','refresh_session','logout','presence_heartbeat','session_activity','invoice_save','task_status','setup','upload','unknown']){
  let calls=0;await assert.rejects(retryWorkspaceRead({action},async()=>{calls++;throw Object.assign(Error('error'),{status:503});},{delay:async()=>{}}));assert.equal(calls,1);
 }
 for(const status of [400,401,403,404,409,429,500]){
  let calls=0;await assert.rejects(retryWorkspaceRead({action:'workspace'},async()=>{calls++;throw Object.assign(Error('denied'),{status});},{delay:async()=>{}}));assert.equal(calls,1);
 }
 for(const enabled of [false,true]){
  let calls=0;await assert.rejects(retryWorkspaceRead({action:'workspace'},async()=>{calls++;throw Object.assign(Error('timeout'),{code:'REQUEST_TIMEOUT'});},{enabled,delay:async()=>{}}));assert.equal(calls,enabled?2:1);
 }
});
test('database diagnostics retain only fixed role/phase labels and timing, including failures',async()=>{
 const events=[];let now=0;const opts={now:()=>now,log:r=>events.push(r)};
 assert.equal(await measureWorkspaceRead('MANAGER','core_snapshot',async()=>{now=2000;return {secret:'never logs payload'};},opts).then(r=>r.secret),'never logs payload');
 await assert.rejects(measureWorkspaceRead('private id','raw query',async()=>{now=2010;throw Error('private SQL text');},opts));
 assert.deepEqual(events,[{role:'MANAGER',phase:'core_snapshot',elapsed_ms:2000,ok:true},{role:'UNKNOWN',phase:'unknown',elapsed_ms:10,ok:false}]);
});
