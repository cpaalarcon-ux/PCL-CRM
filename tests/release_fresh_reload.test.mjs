// After a release, a plain reload could keep serving the previous release's /staff page
// from cache. Reload paths must open the page under a new address, and the production
// page itself must never be stored.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {freshPageUrl,reloadFresh} from '../staff-workspace-access-monitor.mjs';
const rd=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');

test('fresh page address keeps the path, other query values and the hash',()=>{
 const url=new URL(freshPageUrl('https://example.test/staff?chat=7&release=old#view=projects','abc'));
 assert.equal(url.pathname,'/staff');assert.equal(url.searchParams.get('chat'),'7');
 assert.equal(url.searchParams.get('release'),'abc');assert.equal(url.hash,'#view=projects');
 assert.notEqual(freshPageUrl('https://example.test/staff'),'https://example.test/staff');
});

test('reload button replaces the address instead of a cached reload',()=>{
 let replaced='',reloaded=false;
 reloadFresh({location:{href:'https://example.test/staff#view=tax',replace:u=>{replaced=u;},reload:()=>{reloaded=true;}}});
 assert.equal(reloaded,false);assert.match(replaced,/^https:\/\/example\.test\/staff\?release=[0-9a-z]+#view=tax$/);
 const monitor=rd('staff-workspace-access-monitor.mjs');
 assert.match(monitor,/reload\.onclick=\(\)=>reloadFresh\(document\.defaultView\)/);
 assert.doesNotMatch(monitor,/location\.reload\(\)/);
 const landing=rd('staff-pilot-landing.mjs');
 assert.match(landing,/history\.replaceState\(null,'',hash\);reloadFresh\(window\);/);
 assert.doesNotMatch(landing,/location\.reload\(\)/);
});

test('an outdated page opens the published release once, never in a loop',()=>{
 const auth=rd('staff-pilot-auth.js');
 assert.match(auth,/function openPublishedRelease\(commit\)/);
 assert.match(auth,/url\.searchParams\.get\('release'\)===commit\)return false/);
 assert.match(auth,/commit===pageCommit\)return false/);
 assert.match(auth,/readFrontendRelease\(\)\.then\(live=>openPublishedRelease\(live\?\.commit\)\)/);
});

test('production build never lets a cache keep /staff or /staff.html',async()=>{
 const {build}=await import('../scripts/build-site.mjs');
 const out=fs.mkdtempSync(path.join(fs.realpathSync(new URL('..',import.meta.url).pathname),'.tmp-fresh-'));
 try{
  build({env:'production',out:path.relative(fs.realpathSync(new URL('..',import.meta.url).pathname),out),commit:'a'.repeat(40)});
  const blocks=fs.readFileSync(path.join(out,'_headers'),'utf8').split(/\n\s*\n/).map(b=>b.trim());
  for(const page of ['/staff','/staff.html']){
   const block=blocks.find(b=>b.split('\n')[0].trim()===page);
   assert.ok(block,page+' has a header rule');assert.match(block,/Cache-Control: no-store/);
  }
 }finally{fs.rmSync(out,{recursive:true,force:true});}
});

test('after a release, the button on a section that did not open updates Nexus and lands on that section',()=>{
 let replaced='';
 reloadFresh({location:{href:'https://example.test/staff#view=clients&page=setup-tasks',replace:u=>{replaced=u;}}},'#view=clients&tab=register');
 assert.match(replaced,/^https:\/\/example\.test\/staff\?release=[0-9a-z]+#view=clients&tab=register$/);
 const app=rd('staff-pilot.mjs');
 assert.doesNotMatch(app,/Retry section|throw Error\('A Nexus update is available/,'trying again in the old page can never work');
 assert.match(app,/retry\.textContent=update\?'Update now':'Try again'/);
 assert.match(app,/if\(unsavedWork\(\)\)announceRelease\(true\);else reloadFresh\(window,hash\)/,'typed work is asked about first');
});
