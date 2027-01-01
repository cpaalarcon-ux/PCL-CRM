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
 // The owner authorised one 2037 save for closing 2026 and opening 2027. It is allowed once, only on the
 // published CI candidate, only while 2037 is absent, and never without a fresh identity check.
 assert.equal(role.match(/writeAuthorized=true/g).length,1);
 assert.equal(role.match(/#editorSave'\)\.click/g).length,1);
 assert.match(role,/starts:'2037-01-01',ends:'2037-12-31'/);
 const saved=role.indexOf('if(existing.length){'),write=role.indexOf('writeAuthorized=true');
 assert.ok(saved>0&&saved<write);
 assert.match(role.slice(saved,write),/no repeated write[\s\S]*return;[\s\S]*if\(isolated\|\|!candidateRequired\|\|process\.env\.GITHUB_ACTIONS!=='true'\)throw[\s\S]*await requirePublishedCandidate\(\);/);
 assert.match(role,/if\(!writeAuthorized\|\|writes!==0\|\|p\.project_id!==fixture\.projectId\|\|p\.starts_on!==fixture\.starts\|\|p\.ends_on!==fixture\.ends\)/);
 assert.match(role,/verifiedHistoricalYearSave\(\)/);
});
