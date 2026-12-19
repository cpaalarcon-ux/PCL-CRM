import test from 'node:test';
import assert from 'node:assert/strict';
import {createAreaLoader} from '../staff-area-loader.mjs';
test('only explicitly opened code modules load, with deduplication and retry',async()=>{
 let calls=0,fail=true,other=0;
 const loader=createAreaLoader({audit:async()=>{calls++;if(fail)throw Error('temporarily unavailable');return {render:'audit'};},leads:async()=>{other++;return {render:'leads'};}});
 assert.equal(calls+other,0);
 assert.equal(await loader.load('home'),null);
 await assert.rejects(loader.load('audit'));
 fail=false;
 const first=loader.load('audit'),second=loader.load('audit');
 assert.equal(first,second);
 assert.deepEqual(await first,{render:'audit'});
 assert.equal(calls,2);
 assert.equal(other,0);
 await loader.load('leads');assert.equal(other,1);
});
