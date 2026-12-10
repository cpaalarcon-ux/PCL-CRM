import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const sql=fs.readFileSync(new URL('../supabase/migrations/20261218100000_faster_client_access_checks.sql',import.meta.url),'utf8');
const bodies=sql.split(/create or replace function /i).slice(1);
test('the four access checks are all rewritten',()=>{
 for(const name of ['firm_allowed','client_onboarding_allocated','project_allowed','client_allowed'])assert.ok(bodies.some(b=>b.startsWith(`erp_private.${name}(`)),name);
});
test('each access check looks the signed-in staff member up once, not once per condition',()=>{
 for(const b of bodies){
  const code=b.replace(/^\s*--.*$/gm,'');
  assert.equal((code.match(/erp_private\.actor\(\)/g)||[]).length,1,code.slice(0,60));
  assert.doesNotMatch(code,/\(erp_private\.actor\(\)\)\./);
 }
});
test('the rules keep their security settings',()=>{
 for(const b of bodies)assert.match(b,/stable security definer set search_path to ''/);
});
test('client_allowed settles a Partner or Manager before the project and allocation lookups',()=>{
 const b=bodies.find(x=>x.startsWith('erp_private.client_allowed(')),i=b.indexOf("'PARTNER'"),m=b.indexOf("'MANAGER'"),p=b.indexOf('erp_private.projects');
 assert.ok(i>-1&&m>i&&p>m);
});
