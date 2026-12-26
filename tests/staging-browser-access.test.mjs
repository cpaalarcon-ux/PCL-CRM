import test from 'node:test';
import assert from 'node:assert/strict';
import {workspaceOrigins,allowedOrigin,DEFAULT_ORIGINS,STAGING_CANDIDATE_ORIGIN} from '../supabase/functions/staff-workspace-v12/validation.mjs';
import {pageRelease,matchesRelease} from '../scripts/hosted-release-gate.mjs';

test('only shared staging permits the exact candidate browser origin',()=>{
 const custom=['https://existing-staging.example'];
 for(const list of [[],custom]){
  const shared=workspaceOrigins(list,true);
  assert.deepEqual(shared,[...(list.length?list:DEFAULT_ORIGINS),STAGING_CANDIDATE_ORIGIN]);
  assert.equal(allowedOrigin(STAGING_CANDIDATE_ORIGIN,shared),true);
  for(const other of ['https://different.pcl-crm.pages.dev',STAGING_CANDIDATE_ORIGIN+'.evil.example','http://uat-staging-candidate.pcl-crm.pages.dev','null'])assert.equal(allowedOrigin(other,shared),false);
  assert.deepEqual(workspaceOrigins(list,false),list);
  assert.equal(allowedOrigin(STAGING_CANDIDATE_ORIGIN,workspaceOrigins(list,false)),false);
 }
});
test('exact published release gate rejects stale or missing commit even with identical build',()=>{
 const expected={build:'release-label',commit:'a'.repeat(40)};
 const html=(sha)=>'<html data-build="release-label"'+(sha?' data-release-commit="'+sha+'"':'')+'><body></body></html>';
 assert.equal(matchesRelease(pageRelease(html(expected.commit)),expected),true);
 assert.equal(matchesRelease(pageRelease(html('b'.repeat(40))),expected),false);
 assert.equal(matchesRelease(pageRelease(html(null)),expected),false);
 assert.equal(matchesRelease({...expected,build:'wrong'},expected),false);
 assert.equal(matchesRelease({...expected,commit:'a'.repeat(7)},expected),false);
 assert.equal(matchesRelease(null,expected),false);
 assert.equal(matchesRelease(expected,{...expected,commit:'a'}),false);
});
