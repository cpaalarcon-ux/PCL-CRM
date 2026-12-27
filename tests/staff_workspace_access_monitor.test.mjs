import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {sameAccessContext,sameAccessIdentity,createWorkspaceAccessMonitor,releaseOnlyChange,showReleaseBar,clearOwnedWorkspaceCaches} from '../staff-workspace-access-monitor.mjs';
const base={staff_id:'fictional',category_code:'MANAGER',scope_stamp:'scope-1',commit:'commit-1',build:'build-1',allowed_areas:['clients','projects'],restricted_rights:[],firm_ids:['A','B']};
test('identity, firm, rights, record scope, and release changes fail closed',()=>{
 assert.equal(sameAccessContext(base,{...base,firm_ids:['B','A']}),true);
 for(const patch of [{staff_id:'other'},{category_code:'ASSISTANT'},{scope_stamp:'scope-2'},{allowed_areas:['projects']},{restricted_rights:['client.view']},{firm_ids:['B']},{commit:'commit-2'},{build:'build-2'},{scope_stamp:undefined}])assert.equal(sameAccessContext(base,{...base,...patch}),false);
 assert.equal(sameAccessIdentity(base,{...base,scope_stamp:'scope-2'}),true);
});
test('monitor coalesces overlapping checks, locks changed scope, ignores superseded sessions',async()=>{
 let active=base,readCount=0,locks=0,resolve;
 const monitor=createWorkspaceAccessMonitor({current:()=>active,read:()=>{readCount++;return new Promise(r=>resolve=r);},onChange:()=>locks++});
 const one=monitor.check(),two=monitor.check();assert.equal(one,two);await Promise.resolve();assert.equal(readCount,1);resolve({...base,scope_stamp:'revoked'});assert.equal(await one,false);assert.equal(locks,1);
 const late=monitor.check();await Promise.resolve();active={...base,staff_id:'other'};resolve({...base,scope_stamp:'changed'});assert.equal(await late,false);assert.equal(locks,1);
});
test('cache cleanup removes only reserved record-cache keys and owned CacheStorage on version change',async()=>{
 const items=new Map([['pcl-nexus:record-cache:old','stale'],['pcl-nexus-draft','keep'],['other','keep'],['pcl-nexus-cache-release','old']]);
 const storage={getItem:key=>items.get(key),setItem:(k,v)=>items.set(k,v),get length(){return items.size;},key:i=>[...items.keys()][i],removeItem:key=>items.delete(key)};
 const removed=[],caches={keys:async()=>['pcl-nexus-cache-old','other-app','drafts'],delete:async key=>{removed.push(key);return true;}};
 await clearOwnedWorkspaceCaches('build-2',{storage,caches});assert.deepEqual(removed,['pcl-nexus-cache-old']);assert.deepEqual([...items.keys()].sort(),['other','pcl-nexus-cache-release','pcl-nexus-draft']);assert.equal(items.get('pcl-nexus-cache-release'),'build-2');
 await clearOwnedWorkspaceCaches('build-2',{storage,caches});assert.equal(removed.length,1);
});

test('browser access and presence polling timers belong to the window lifecycle',async()=>{
 const pilot=await readFile(new URL('../staff-pilot.mjs',import.meta.url),'utf8'),landing=await readFile(new URL('../staff-pilot-landing.mjs',import.meta.url),'utf8');
 assert.match(pilot,/window\.setInterval\(checkAccessOnWake,30000\)/);
 assert.match(landing,/accessTimer=window\.setInterval\(checkLandingAccess,30000\)/);
 assert.match(landing,/heartbeatTimer=window\.setInterval\(/);
 assert.match(landing,/window\.clearInterval\(heartbeatTimer\);window\.clearInterval\(accessTimer\)/);
});

test('a release alone never covers the page; a permission change still locks it',async()=>{
 const next={...base,commit:'commit-2'};assert.equal(releaseOnlyChange(base,next),true);
 for(const p of [{scope_stamp:'scope-2'},{category_code:'ASSISTANT'},{restricted_rights:['client.view']},{firm_ids:['B']}])assert.equal(releaseOnlyChange(base,{...next,...p}),false);
 assert.equal(releaseOnlyChange(base,base),false);
 let locks=0,told=0,reply=next;const monitor=createWorkspaceAccessMonitor({current:()=>base,read:async()=>reply,onChange:()=>locks++,onRelease:()=>told++});
 assert.equal(await monitor.check(),true);assert.deepEqual([locks,told],[0,1]);
 reply={...next,scope_stamp:'revoked'};assert.equal(await monitor.check(),false);assert.deepEqual([locks,told],[1,1]);
});
test('the update bar asks before an unsaved form is lost',async()=>{
 const {JSDOM}=(await import('node:module')).createRequire(import.meta.url)('jsdom'),doc=new JSDOM('<main id="x"></main>').window.document;
 let dirty=true,reloads=0;const show=()=>showReleaseBar(doc,{unsaved:()=>dirty,reload:()=>reloads++}),bar=show();show();
 assert.equal(doc.querySelectorAll('#releaseBar').length,1);const [go,later]=bar.querySelectorAll('button');
 go.click();assert.equal(reloads,0);assert.match(bar.textContent,/not saved/);
 later.click();assert.equal(doc.querySelector('#releaseBar'),null);
 show().querySelector('button').click();doc.querySelector('#releaseBar button').click();assert.equal(reloads,1);
 dirty=false;doc.querySelector('#releaseBar').remove();show().querySelector('button').click();assert.equal(reloads,2);
});
