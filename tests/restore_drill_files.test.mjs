import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const sql=fs.readFileSync(new URL('../ops/restore-check.sql',import.meta.url),'utf8');
const doc=fs.readFileSync(new URL('../RESTORE_DRILL.md',import.meta.url),'utf8');
test('the restore check is read-only and covers records, files and row level security',()=>{
  assert.doesNotMatch(sql.replace(/--.*$/gm,''),/\b(insert|update|delete|drop|alter|truncate|create)\b/i);
  for(const t of ['erp_private.clients','erp_private.documents','storage.objects','relrowsecurity','schema_migrations'])assert.match(sql,new RegExp(t.replace('.','\\.')));
});
test('the drill says files are not in database backups and never to restore over production',()=>{
  assert.match(doc,/do NOT include file bytes/i);
  assert.match(doc,/Never restore over production/);
});
