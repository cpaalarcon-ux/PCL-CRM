import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createWorkspaceAccessMonitor} from '../staff-workspace-access-monitor.mjs';

const source=fs.readFileSync(new URL('../staff-pilot.mjs',import.meta.url),'utf8');

test('section switches do not wait for the permission re-check',()=>{
 assert.doesNotMatch(source,/await accessMonitor\.check\(\)/);
 assert.match(source,/void accessMonitor\.check\(\)\.then\(ok=>\{if\(!ok&&!accessBlocked&&data===checkedFor\)lockWorkspaceAccess\(\);\}\)/);
});

test('a changed scope or a failed re-check reports false so the screen locks',async()=>{
 const ctx={staff_id:'s',category_code:'PARTNER',commit:'c',build:'b',allowed_areas:['home'],restricted_rights:[],firm_ids:['f'],scope_stamp:'one'};
 let changed=0;
 const changedScope=createWorkspaceAccessMonitor({current:()=>ctx,read:async()=>({...ctx,scope_stamp:'two'}),onChange:()=>{changed++;}});
 assert.equal(await changedScope.check(),false);
 assert.equal(changed,1);
 const unavailable=createWorkspaceAccessMonitor({current:()=>ctx,read:async()=>{throw Error('offline');},onChange:()=>{changed++;}});
 assert.equal(await unavailable.check(),false);
 const same=createWorkspaceAccessMonitor({current:()=>ctx,read:async()=>({...ctx}),onChange:()=>{changed++;}});
 assert.equal(await same.check(),true);
 assert.equal(changed,1);
});
