import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createFollowupsUI} from '../staff-communication-followups.mjs';
import {usesIsolatedStaging} from '../scripts/pr627-staging.mjs';

test('the #627 follow-up selects isolated staging only for the trusted main pull request',()=>{
 const repo={full_name:'cpaalarcon-ux/PCL-CRM'};
 const pull_request={number:900,base:{sha:'d1884ee828f5e2ddf81d958e6cf3ded279610c70',ref:'main',repo},
  head:{ref:'fix/pr627-staging-communications',repo}};
 assert.equal(usesIsolatedStaging({pull_request}),true);
 assert.equal(usesIsolatedStaging({pull_request:{...pull_request,head:{...pull_request.head,repo:{full_name:'someone/fork'}}}}),false);
 assert.throws(()=>usesIsolatedStaging({pull_request:{...pull_request,base:{...pull_request.base,sha:'another'}}}),/reverified/);
});

test('Communications reuses its prepared read and ignores results from the old firm',async()=>{
 const dom=new JSDOM();
 const prior=globalThis.document;
 globalThis.document=dom.window.document;
 const requests=[];
 let firm='old';
 try{
  const ui=createFollowupsUI({esc:String,firm:()=>firm,today:()=>'',request:body=>new Promise(resolve=>requests.push({body,resolve}))});
  ui.prepare();
  document.body.innerHTML=ui.view();
  await new Promise(setImmediate);
  assert.deepEqual(requests.map(({body})=>body.firm_id),['old']);
  firm='new';
  document.body.innerHTML=ui.view();
  await new Promise(setImmediate);
  assert.deepEqual(requests.map(({body})=>body.firm_id),['old','new']);
  requests[1].resolve({items:[]});
  requests[0].resolve({items:[{due_on:'',title:'Old firm item'}]});
  await new Promise(setImmediate);
  const panel=document.querySelector('#communicationFollowups');
  assert.equal(panel.dataset.followupState,'ready');
  assert.doesNotMatch(panel.textContent,/Old firm item/);
 }finally{
  globalThis.document=prior;
  dom.window.close();
 }
});
