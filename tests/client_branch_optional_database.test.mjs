// Branch is optional: a client without a branch is not listed as incomplete (30 Nov 2026).
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite();
test('a missing branch is not a missing field',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await db.exec(`insert into erp_private.clients(client_id,company_name,kra_pin,primary_sector,client_category,record_status,is_uat_fixture) values('00000000-0000-0000-0000-0000000000b1','UAT Fictional No Branch Ltd','P000000099Z','Construction','Corporate','Existing',true),('00000000-0000-0000-0000-0000000000b2','UAT Fictional No Sector Ltd','P000000098Y',null,'Corporate','Existing',true)`);
 const r=(await db.query(`select client_id,missing_fields from erp_private.clients where client_id in ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000b2') order by client_id`)).rows;
 assert.deepEqual(r[0].missing_fields,[],'no branch is not a missing field');assert.deepEqual(r[1].missing_fields,['Primary Sector'],'the other required fields still count');
});
