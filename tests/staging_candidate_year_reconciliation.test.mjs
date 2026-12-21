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
test('the #630 shared deployment requires the exact preview before linking and repeats complete role tests',()=>{
 const selector=fs.readFileSync(new URL('../scripts/pr627-staging.mjs',import.meta.url),'utf8');
 assert.match(selector,/requireStagingPreviewRef\(opts\);\s*await requirePublishedFrontendIdentity\(opts\);\s*requireStagingPreviewRef\(opts\);/);
 const workflow=fs.readFileSync(new URL('../.github/workflows/staging-backend-deploy.yml',import.meta.url),'utf8');
 assert.match(workflow,/PCL_FIVE_ROLE_RUNS:.*github.event.pull_request.number == 630.*'3'/);
 assert.match(workflow,/set -euo pipefail\s+if \[ "\$PCL_FIVE_ROLE_RUNS" = '3' \]; then\s+test "\$PCL_ISOLATED_STAGING" = 'false'/);
 assert.match(workflow,/for \(\(run=1; run<=PCL_FIVE_ROLE_RUNS; run\+\+\)\); do[\s\S]*?node scripts\/hosted-role-access\.mjs[\s\S]*?done[\s\S]*?node scripts\/hosted-uat\.mjs/);
});
