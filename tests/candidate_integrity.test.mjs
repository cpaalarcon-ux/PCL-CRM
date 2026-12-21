import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMigrationTree,verifyMigrationHistory,verifyCheckout,runIntegrity,verifySchemaIsolation} from '../scripts/candidate-integrity.mjs';

const old='20260101000000_initial.sql', later='20260102000000_add.sql', early='20250101000000_bad.sql';
const a='a'.repeat(40), b='b'.repeat(40), c='c'.repeat(40);
const row=(name,blob=a,mode='100644')=>mode+' blob '+blob+'\tsupabase/migrations/'+name+'\0';
test('only exact immutable history or appended migrations pass',()=>{
  assert.deepEqual(verifyMigrationHistory(row(old),row(old)),{baseline:1,added:0});
  assert.deepEqual(verifyMigrationHistory(row(old),row(old)+row(later)),{baseline:1,added:1});
  for(const next of [row(old,b),row('20260101000000_renamed.sql'),row(later),row(old)+row(early)])
    assert.throws(()=>verifyMigrationHistory(row(old),next),/migration/i);
});
test('invalid, missing, symlink, duplicate or nested migration paths fail closed',()=>{
  for(const next of ['',row(old)+row('20260101000000_duplicate.sql'),row(old,a,'120000'),row('no_version.sql'),row('sub/'+old)])
    assert.throws(()=>parseMigrationTree(next),/migration/i);
});
test('PR expects the current synthetic merge parents and exact checkout',()=>{
  const args={event:'pull_request',base:a,source:b,expected:c,actual:c,parents:[a,b],baseIsAncestor:true};
  assert.doesNotThrow(()=>verifyCheckout(args));
  for(const patch of [{actual:b},{parents:[b,a]},{parents:[a]},{source:c},{baseIsAncestor:false},{base:''}])
    assert.throws(()=>verifyCheckout({...args,...patch}));
});
test('CLI integrity uses the checked-out full candidate and exact old tree',()=>{
  const env={GITHUB_EVENT_NAME:'pull_request',GITHUB_SHA:c,BASE_SHA:a,SOURCE_SHA:b};
  const git=args=>{
    if(args[0]==='rev-parse')return c;
    if(args[0]==='merge-base'){assert.deepEqual(args,['merge-base','--is-ancestor',a,c]);return '';}
    if(args[0]==='show')return a+' '+b;
    if(args[0]==='ls-tree')return row(old)+(args[3]===c?row(later):'');
    throw Error('Unexpected Git call');
  };
  assert.equal(runIntegrity(env,git).added,1);
  assert.throws(()=>runIntegrity({...env,BASE_SHA:''},git),/baseline/);
});

test('schema-changing PRs require authorised isolated target; unknown inventory or target refuses all staging mutations',()=>{
  assert.throws(()=>verifySchemaIsolation({event:'pull_request',isolated:'false',added:1}),/isolated staging/);
  assert.doesNotThrow(()=>verifySchemaIsolation({event:'pull_request',isolated:'true',added:1}));
  assert.doesNotThrow(()=>verifySchemaIsolation({event:'pull_request',isolated:'false',added:0}));
  assert.doesNotThrow(()=>verifySchemaIsolation({event:'push',isolated:'false',added:1}));
  for(const patch of [{isolated:''},{added:NaN},{added:-1}])
    assert.throws(()=>verifySchemaIsolation({event:'pull_request',isolated:'true',added:1,...patch}),/unverified/);
});
