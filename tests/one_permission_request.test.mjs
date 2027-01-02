// Chrome repeats the permission request (OPTIONS) before every call that carries cache:'no-store', whatever Access-Control-Max-Age says.
// On 2 January 2027 live Nexus served 11,097 of them for 11,098 real requests, each about a quarter of a second.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const read=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('calls to the staff server let the browser remember its permission, and answers are still never kept',()=>{
 for(const f of ['staff-pilot.mjs','staff-pilot-auth.js']){
  const calls=[...read(f).matchAll(/fetch\((?:api|API),\s*\{[\s\S]*?\}\)/g)].map(m=>m[0]);assert.ok(calls.length,f+' calls the server');
  for(const call of calls)assert.doesNotMatch(call,/\bcache\s*:/,f);
 }
 const server=read('supabase/functions/staff-workspace-v12/index.ts');
 assert.match(server,/'Cache-Control':'no-store'/);assert.match(server,/\['Access-Control-Max-Age'\]='7200'/);
 const sent=[...read('staff-pilot.mjs').matchAll(/'(x-[a-z-]+)'/g)].map(m=>m[1]),allowed=server.match(/Access-Control-Allow-Headers'\]='([^']+)'/)[1].split(',');
 for(const h of new Set(sent))assert.ok(allowed.includes(h),h+' is allowed, so no request is refused');
});
