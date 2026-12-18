import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {build,stampModuleReferences} from '../scripts/build-site.mjs';
import {releaseIdentity} from '../scripts/release-identity.mjs';
const a='a'.repeat(40),b='b'.repeat(40);
test('release identity cannot be confused with a previous commit',()=>{
  assert.notEqual(releaseIdentity({commit:a}).build,releaseIdentity({commit:b}).build);
  assert.equal(releaseIdentity({commit:a}).commit,a);
  assert.throws(()=>releaseIdentity({commit:'not-a-sha'}),/full Git commit/);
});
test('all references to the same local executable are canonical, external and data URLs unchanged',()=>{
  const text="import {x} from './staff-session.mjs?v=1'; import('./staff-session.mjs?rev=2'); import('./staff-session.mjs'); const external='https://example.com/x.js'; const data='records.json?year=2026';";
  const refs=stampModuleReferences(text,'staff-pilot.mjs',new Set(['staff-session.mjs']),a);
  assert.equal(refs.split('staff-session.mjs?release='+a).length-1,3);
  assert.match(refs,/https:\/\/example.com\/x.js/);
  assert.match(refs,/records.json\?year=2026/);
});
test('real production build reports commit in page, manifest and executable URLs',()=>{
 const name='dist-release-test-'+process.pid;
 try{
   const out=build({env:'production',out:name,commit:a}).out;
   const html=fs.readFileSync(path.join(out,'staff.html'),'utf8');
   const meta=JSON.parse(fs.readFileSync(path.join(out,'release-info.json'),'utf8'));
   assert.equal(meta.commit,a);assert.ok(meta.build.endsWith(a));
   assert.ok(html.includes('data-release-commit="'+a+'"'));
   assert.ok(html.includes('staff-pilot-auth.js?release='+a));
   assert.ok(fs.readFileSync(path.join(out,'staff-pilot-auth.js'),'utf8').includes('staff-pilot.mjs?release='+a));
   assert.ok(fs.readFileSync(path.join(out,'_headers'),'utf8').includes('/release-info.json\n  Cache-Control: no-store'));
 }finally{fs.rmSync(name,{recursive:true,force:true});}
});
