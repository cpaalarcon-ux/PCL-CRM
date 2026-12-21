import test from 'node:test';
import assert from 'node:assert/strict';
import {requirements, latestExactRun, evaluateEvidence, collectEvidence, verifiedProductionRequirements} from '../scripts/release-evidence.mjs';

const sha = 'a'.repeat(40);
const older = 'b'.repeat(40);
function fixture(isolated = false, required = requirements(isolated)) {
  const snapshots = {};
  let id = 1;
  for (const [file, jobs] of Object.entries(required)) {
    const run = {id: id++, run_number: 1, run_attempt: 1, head_sha: sha, head_branch:'main',
      event:'push', path:'.github/workflows/'+file, status:'completed', conclusion:'success'};
    snapshots[file] = {runs:[run], runId:run.id, attempt:1,
      jobs:Object.entries(jobs).map(([name,steps])=>({name,run_id:run.id,run_attempt:1,head_sha:sha,
        status:'completed',conclusion:'success',steps:steps.map(name=>({name,status:'completed',conclusion:'success'}))}))};
  }
  return snapshots;
}
const verdict = (snapshots, isolated = false) => evaluateEvidence({sha,isolated,snapshots});
const browser = 'staging-browser-uat.yml';
const backend = 'staging-backend-deploy.yml';

test('all exact successful jobs and steps are accepted for shared and isolated staging',()=>{
  assert.equal(verdict(fixture()).status,'passed');
  assert.equal(verdict(fixture(true),true).status,'passed');
});
test('a success for a different SHA, branch, event, or workflow never qualifies',()=>{
  for(const patch of [{head_sha:older},{head_branch:'feature/x'},{event:'workflow_run'},{event:'pull_request'},{path:'.github/workflows/other.yml'}]){
    const f=fixture();Object.assign(f[browser].runs[0],patch);
    assert.equal(verdict(f).status,'waiting');
  }
});
test('new failed or cancelled run cannot be masked by an older green run',()=>{
  for(const conclusion of ['failure','cancelled','skipped','neutral','timed_out','action_required']){
    const f=fixture(),s=f[browser];
    s.runs.push({...s.runs[0],id:99,run_number:2,conclusion});
    assert.equal(latestExactRun(s.runs,sha,browser).id,99);
    assert.equal(verdict(f).status,'failed');
  }
});
test('a newer direct dispatch is authoritative while queued and after completion',()=>{
  const f=fixture(),s=f[browser];
  s.runs.push({...s.runs[0],id:99,run_number:2,event:'workflow_dispatch',status:'queued',conclusion:null});
  assert.equal(verdict(f).status,'waiting');
  Object.assign(s.runs[1],{status:'completed',conclusion:'success'});
  assert.equal(verdict(f).status,'failed'); // no exact jobs for new run
});
test('latest rerun must have complete exact-attempt evidence, not earlier jobs',()=>{
  const f=fixture(),s=f[browser];s.runs[0].run_attempt=2;
  assert.equal(verdict(f).status,'failed');
  s.attempt=2;s.jobs.forEach(j=>j.run_attempt=2);
  s.jobs.pop();
  assert.equal(verdict(f).status,'failed');
});
test('job skipped or a mandatory step skipped is not accepted even in a green workflow',()=>{
  for(const conclusion of ['skipped','cancelled','failure','neutral']){
    const f=fixture();f[backend].jobs[1].steps.find(s=>s.name==='Hosted staging check').conclusion=conclusion;
    assert.equal(verdict(f).status,'failed');
    const g=fixture();g[browser].jobs[0].conclusion=conclusion;
    assert.equal(verdict(g).status,'failed');
  }
});
test('wrong SHA, wrong run, wrong attempt, or duplicate job fails',()=>{
  for(const patch of [{head_sha:older},{run_id:99},{run_attempt:2},{status:'in_progress'}]){
    const f=fixture();Object.assign(f[browser].jobs[0],patch);
    assert.equal(verdict(f).status,'failed');
  }
  const f=fixture();f[browser].jobs.push({...f[browser].jobs[0]});
  assert.equal(verdict(f).status,'failed');
});
test('shared staging requires backend dry run and real hosted step',()=>{
  const f=fixture();
  f[backend].jobs[0].steps.find(s=>s.name==='Check pending migrations (dry run)').conclusion='skipped';
  assert.equal(verdict(f).status,'failed');
  const g=fixture();g[backend].jobs.pop();
  assert.equal(verdict(g).status,'failed');
  const h=fixture();h[backend].jobs[0].steps.find(s=>s.name==='Require exact shared-staging admission before mutation').conclusion='skipped';
  assert.equal(verdict(h).status,'failed');
  const i=fixture();i['release-checks.yml'].jobs[0].steps.find(s=>s.name==='Verify candidate and immutable migration history').conclusion='skipped';
  assert.equal(verdict(i).status,'failed');
  const j=fixture();j[backend].jobs[0].steps.find(s=>s.name==='Verify schema-change isolation policy').conclusion='skipped';
  assert.equal(verdict(j).status,'failed');
});
test('isolated staging requires actual hosted UAT and fixture provisioning',()=>{
  const f=fixture(true);f[backend].jobs[1].conclusion='skipped';
  assert.equal(verdict(f,true).status,'failed');
  const g=fixture(true);g[backend].jobs[0].steps.find(s=>s.name==='Prepare fictional accounts on isolated staging').conclusion='skipped';
  assert.equal(verdict(g,true).status,'failed');
});
test('missing required evidence stays waiting, never passes',()=>{
  const f=fixture();delete f[browser];assert.equal(verdict(f).status,'waiting');
  assert.throws(()=>evaluateEvidence({sha:'ab12',snapshots:{}}),/full exact commit SHA/);
});
test('API collection requests exact latest attempt; incomplete pages and rerun races fail closed',()=>{
  const f=fixture();
  const api=url=>{
    const file=url.match(/workflows\/([^/]+)\/runs\?/u)?.[1];
    if(file){assert.match(url,new RegExp('head_sha='+sha));return {total_count:1,workflow_runs:f[file].runs};}
    const id=Number(url.match(/runs\/(\d+)/u)?.[1]);
    const s=Object.values(f).find(x=>x.runId===id);
    assert.ok(s,'known run');
    if(url.includes('/jobs?')){assert.match(url,/\/attempts\/1\/jobs/);return {total_count:s.jobs.length,jobs:s.jobs};}
    return s.runs[0];
  };
  assert.equal(verdict(collectEvidence({repo:'owner/repo',sha,isolated:false,api})).status,'passed');
  assert.throws(()=>collectEvidence({repo:'owner/repo',sha,isolated:false,api:url=>url.includes('/jobs?')?{total_count:100,jobs:[]}:api(url)}),/incomplete/);
  assert.throws(()=>collectEvidence({repo:'owner/repo',sha,isolated:false,api:url=>/runs\/\d+$/.test(url)?{...api(url),run_attempt:2}:api(url)}),/attempt changed/);
});

test('a previous backend deployment alone or skipped live verification is not a verified production baseline',()=>{
  const req=verifiedProductionRequirements,f=fixture(false,req);
  assert.equal(evaluateEvidence({sha,required:req,snapshots:f}).status,'passed');
  const jobs=f['release-orchestration.yml'].jobs;
  jobs.find(j=>j.name==='Production verification / Production verification').steps[0].conclusion='skipped';
  assert.equal(evaluateEvidence({sha,required:req,snapshots:f}).status,'failed');
  jobs.splice(0,jobs.length,jobs.find(j=>j.name==='Production backend / deploy'));
  assert.equal(evaluateEvidence({sha,required:req,snapshots:f}).status,'failed');
});
