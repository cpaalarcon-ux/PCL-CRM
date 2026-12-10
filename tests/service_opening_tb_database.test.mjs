// The confirmed ledger-based / not ledger-based service split (30 Nov 2026).
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite();
test('services carry needs_opening_tb exactly as decided',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 const rows=(await db.query(`select service_code,needs_opening_tb from erp_private.services`)).rows,need=rows.filter(r=>r.needs_opening_tb).map(r=>r.service_code).sort();
 assert.deepEqual(need,['ACC-BOOK','ACC-MGMT','ACC-REP','ADV-AUP','ADV-COSRC','AUD-GRANT','AUD-INT','AUD-PROJ','AUD-RISK','AUD-VFM','AUD-STAT','RST-ATT','RST-SUS','TAX-COMP'].sort().filter(c=>rows.some(r=>r.service_code===c)));
 for(const c of ['ACC-PAY','TAX-ADV','TAX-DIAG','TAX-KRA','TAX-EXEMPT','ADV-BRS','ADV-AML','ADV-FOR'])assert.equal(rows.find(r=>r.service_code===c)?.needs_opening_tb??false,false,c);
});
