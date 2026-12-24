import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {publishedYearReadbackCandidate,usesIsolatedStaging} from '../scripts/pr627-staging.mjs';
const repo={full_name:'cpaalarcon-ux/PCL-CRM'};
const pr={number:630,base:{ref:'main',repo,sha:'fd60019fb713a7558c96663025657c89ab70561d'},head:{repo,ref:'claude/project-thread-579nfw'}};
test('the approved exact #630 candidate uses the original shared year fixture, not the isolated seed',()=>{
 assert.equal(publishedYearReadbackCandidate({pull_request:pr}),true);
 assert.equal(usesIsolatedStaging({pull_request:pr}),false);
 for(const variant of [{...pr,base:{...pr.base,sha:'different'}},{...pr,head:{...pr.head,ref:'different'}},{...pr,head:{...pr.head,repo:{full_name:'fork/test'}}}]){
  assert.throws(()=>usesIsolatedStaging({pull_request:variant}),/reverified/);
 }
 assert.equal(publishedYearReadbackCandidate({pull_request:{...pr,number:631}}),false);
 assert.equal(usesIsolatedStaging({pull_request:{...pr,number:627}}),true);
});
test('the shared deployment runs only targeted critical checks; optional hosted UAT is manual',()=>{
 const selector=fs.readFileSync(new URL('../scripts/pr627-staging.mjs',import.meta.url),'utf8');
 assert.match(selector,/waitForPublishedFrontendIdentity\(\{\.\.\.opts,checkRef:\(\)=>requireStagingPreviewRef\(opts\)\}\)/);
 const workflow=fs.readFileSync(new URL('../.github/workflows/staging-backend-deploy.yml',import.meta.url),'utf8');
 const manual=fs.readFileSync(new URL('../.github/workflows/staging-hosted-uat.yml',import.meta.url),'utf8');
 const role=fs.readFileSync(new URL('../scripts/hosted-role-access.mjs',import.meta.url),'utf8');
 assert.match(workflow,/name: Staging critical verification/);
 assert.doesNotMatch(workflow,/PCL_FIVE_ROLE_RUNS|name: Staging hosted UAT/);
 assert.match(workflow,/PCL_CRITICAL_ONLY: '1'/);
 assert.match(workflow,/PCL_IDENTITY_ONLY: '1'/);
 assert.match(manual,/workflow_dispatch:/);
 assert.match(manual,/refs\/heads\/uat\/staging-candidate/);
 assert.doesNotMatch(role,/writeAuthorized=true|editorSave.*click/);
 assert.match(role,/Existing 2030 record missing; this check is read-only/);
 assert.match(role,/verifiedHistoricalYearSave\(\)/);
});
