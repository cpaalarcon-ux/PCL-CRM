import test from 'node:test';
import assert from 'node:assert/strict';
import {approvedSharedPage,admitSharedCandidate} from '../scripts/staging-admission.mjs';
import {requirePublishedFrontendIdentity} from '../scripts/published-staging-identity.mjs';

const sha='a'.repeat(40), candidate='refs/heads/uat/staging-candidate', foundation='refs/heads/backend/staging-foundation';
const pr={event:'pull_request',baseRef:'main',ref:'refs/pull/12/merge',expected:sha,actual:sha};
const main={event:'push',ref:'refs/heads/main',expected:sha,actual:sha};
function refs(args,preview){
  return ref=>{if(ref!==preview&&ref!==args.ref)throw Error('No ref');return sha+'\t'+ref+'\n';};
}
test('shared PR and main must match current source and dedicated exact preview',()=>{
  for(const args of [pr,main]){
    assert.match(admitSharedCandidate({...args,readRef:refs(args,candidate)}),/uat-staging-candidate/);
    assert.throws(()=>admitSharedCandidate({...args,readRef:refs(args,foundation)}),/preview ref/);
    assert.throws(()=>admitSharedCandidate({...args,readRef:ref=>'b'.repeat(40)+'\t'+ref}),/current candidate/);
    assert.throws(()=>admitSharedCandidate({...args,actual:'b'.repeat(40),readRef:refs(args,candidate)}),/checkout/);
  }
});
test('foundation deploy is separately guarded; diagnostics cannot deploy',()=>{
  const deploy={...main,ref:'refs/heads/deploy/staging-backend'};
  assert.match(admitSharedCandidate({...deploy,readRef:refs(deploy,foundation)}),/backend-staging-foundation/);
  assert.throws(()=>admitSharedCandidate({...deploy,readRef:refs(deploy,candidate)}),/preview ref/);
  assert.throws(()=>admitSharedCandidate({...deploy,ref:'refs/heads/uat/hosted',readRef:refs(deploy,foundation)}),/Diagnostics/);
  assert.throws(()=>approvedSharedPage({...pr,baseRef:'other'}),/Unapproved/);
  assert.throws(()=>approvedSharedPage({...pr,ref:'refs/heads/feature'}),/Unapproved/);
});
test('published frontend HTML and manifest must both match before shared backend mutation',async()=>{
  const release={commit:sha,build:'test'},page=approvedSharedPage(pr);
  const fetchImpl=(overrides={})=>async url=>({ok:true,status:200,text:async()=>'<html data-build="test" data-release-commit="'+(overrides.html||sha)+'">',json:async()=>({...release,...overrides.manifest})});
  await requirePublishedFrontendIdentity({page,release,fetchImpl:fetchImpl()});
  await assert.rejects(requirePublishedFrontendIdentity({page,release,fetchImpl:fetchImpl({html:'b'.repeat(40)})}),/not ready/);
  await assert.rejects(requirePublishedFrontendIdentity({page,release,fetchImpl:fetchImpl({manifest:{commit:'b'.repeat(40)}})}),/not ready/);
});
