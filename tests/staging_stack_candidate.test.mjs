import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {approvedStackedCandidate,usesIsolatedStaging} from '../scripts/pr627-staging.mjs';
const repo={full_name:'cpaalarcon-ux/PCL-CRM'};
const make=(number,base,head)=>({pull_request:{number,base:{ref:base,repo,sha:'a'.repeat(40)},head:{ref:head,repo}}});
test('only trusted exact stacked PR and branch pairs may use the published staging release lane',()=>{
 for(const [n,b,h] of [[642,'claude/project-thread-579nfw','codex/staging-coordination-vat-workpapers'],[643,'codex/staging-coordination-vat-workpapers','codex/critical-system-reliability'],[644,'codex/critical-system-reliability','codex/operational-control-centre']]){
  const ev=make(n,b,h);assert.equal(approvedStackedCandidate(ev),true);assert.equal(usesIsolatedStaging(ev),false);
  assert.throws(()=>approvedStackedCandidate(make(n,b,'other')),/reverified/);
  assert.throws(()=>approvedStackedCandidate({...ev,pull_request:{...ev.pull_request,head:{ref:h,repo:{full_name:'fork/repo'}}}}),/reverified/);
 }
 assert.equal(approvedStackedCandidate(make(645,'main','other')),false);
 assert.equal(approvedStackedCandidate(make(643,'main','codex/critical-system-reliability')),false);
 assert.equal(usesIsolatedStaging(make(643,'main','codex/critical-system-reliability')),false);
});
test('sequential acceptance gates exact upstream backend and critical results before a follow-on stage',()=>{
 const w=fs.readFileSync(new URL('../.github/workflows/staging-backend-deploy.yml',import.meta.url),'utf8');
 assert.match(w,/group: staging-backend-deploy/);assert.match(w,/cancel-in-progress: false/);
 assert.match(w,/upstream=630/);assert.match(w,/upstream=642/);assert.match(w,/upstream=643/);
 assert.match(w,/actual_upstream.*PR_BASE_SHA|\[ "\$actual_upstream" = "\$PR_BASE_SHA" \]/);
 assert.match(w,/Staging critical verification.*Staging backend verification/);assert.match(w,/\[ "\$upstream_jobs" = 2 \]/);
 assert.match(w,/head_sha=\$PR_SHA&event=pull_request/);
});
test('one-time year proof is tied to actual source, one write and read-back across repeated same-job acceptance',()=>{
 const s=fs.readFileSync(new URL('../scripts/hosted-role-access.mjs',import.meta.url),'utf8');
 assert.match(s,/previous.commit===release.commit&&previous.run===process.env.GITHUB_RUN_ID&&previous.writes===1&&previous.readback===true/);
 assert.match(s,/flag:'wx'/);assert.match(s,/UAT year guard refused financial-year write/);
 assert.match(s,/2030 already exists; require verified evidence from its original save, never repeat it/);
});
