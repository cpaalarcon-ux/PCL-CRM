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

test('shared staging Intern fixture conforms to private evidence bucket restrictions',()=>{
 const source=fs.readFileSync(new URL('../scripts/seed-pr642-intern-staging.mjs',import.meta.url),'utf8');
 assert.match(source,/file='fictional-intern-evidence\.csv',mime='text\/csv'/);
 assert.match(source,/public=false and '\$\{mime\}'=any\(allowed_mime_types\)/);
 assert.match(source,/'Content-Type':mime/);
 assert.match(source,/d\.file_name='\$\{file\}' and d\.mime_type='\$\{mime\}'/);
 assert.doesNotMatch(source,/text\/plain|fictional-intern-evidence\.txt/);
});
