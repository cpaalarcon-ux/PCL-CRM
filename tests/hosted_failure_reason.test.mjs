import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {failureReasonFor} from '../scripts/safe-failure-reason.mjs';
test('hosted role failures name the step that stopped without printing raw error details',()=>{
 const reason=failureReasonFor(fs.readFileSync(new URL('../scripts/hosted-role-access.mjs',import.meta.url),'utf8'));
 assert.equal(reason(Error('Unexpected second full workspace load')),'Unexpected second full workspace load');
 const timeout=Object.assign(Error('locator.waitFor: Timeout 30000ms exceeded.\nCall log:\n  - waiting for locator(\'[aria-label="Calendar pages"]\')'),{name:'TimeoutError'});
 assert.equal(reason(timeout),'locator.waitFor timed out after 30000 ms');
 assert.equal(reason(Object.assign(Error('net::ERR at https://x/?token=secret password=hunter2'),{name:'Error'})),'unclassified Error');
 assert.equal(reason(null),'unclassified error');
 const script=fs.readFileSync(new URL('../scripts/hosted-role-access.mjs',import.meta.url),'utf8');
 assert.match(script,/'; reason '\+JSON\.stringify\(reason\)/);assert.doesNotMatch(script,/console\.(?:log|error)\([^)]*\be\.(?:message|stack)\b/);
});
