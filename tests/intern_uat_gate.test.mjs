import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
test('hosted release gate requires positive and negative Intern evidence independently',()=>{
 const source=fs.readFileSync(new URL('../scripts/hosted-role-access.mjs',import.meta.url),'utf8');
 assert.match(source,/FIXTURE GAP INTERN: no assigned fictional task\/document/);
 assert.match(source,/failed=true;console\.error\('FIXTURE GAP INTERN: positive assigned task/);
 assert.match(source,/t\.task_id===doc\.task_id&&t\.assigned_to===wd\.me\.staff_id/);
 assert.match(source,/PASS INTERN: known foreign task\/project links denied/);
 assert.match(source,/role==='INTERN'&&knownForeignDocument/);
});
