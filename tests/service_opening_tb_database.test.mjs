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

test('opening TB gate checks the exact journal year and the year containing the tax case',async t=>{
 const fixture=new PGlite();
 t.after(()=>fixture.close());
 await fixture.exec(`create schema erp_private;
 create table erp_private.services(service_code text,needs_opening_tb boolean);
 create table erp_private.clients(client_id text,opening_balance_status text);
 create table erp_private.projects(project_id text,client_id text,service_code text);
 create table erp_private.ledger_periods(period_id text,client_id text,starts_on date,ends_on date);
 create table erp_private.ledger_journals(period_id text,kind text,status text,journal_date date);
 insert into erp_private.services values ('TAX-COMP',true);
 insert into erp_private.clients values ('A','Pending'),('B','Pending');
 insert into erp_private.projects values ('tax','A','TAX-COMP');
 insert into erp_private.ledger_periods values
 ('prior','A','2024-07-01','2025-06-30'),
 ('other','B','2025-07-01','2026-06-30'),
 ('next','A','2025-07-01','2026-06-30');
 insert into erp_private.ledger_journals values
 ('prior','Opening','Posted','2024-07-01'),
 ('other','Opening','Posted','2025-07-01'),
 ('next','Opening','Submitted','2025-07-01');`);
 const {requireOpeningTb}=await import('../supabase/functions/staff-workspace-v12/opening-tb-gate.ts');
 const tx=async(parts,...values)=>(await fixture.query(parts.reduce((sql,piece,i)=>sql+piece+(i<values.length?'$'+(i+1):''),''),values)).rows;
 const journal=()=>requireOpeningTb(tx,'tax','2025-07-01','2026-06-30','Adjustment',true);
 const tax=()=>requireOpeningTb(tx,'tax',new Date('2026-01-01'),new Date('2026-01-31'),'Tax return');
 await assert.rejects(journal,/Required financial period: 2025-07-01 to 2026-06-30/);
 await assert.rejects(tax,/Opening Trial Balance required/);
 await fixture.exec(`update erp_private.ledger_journals set status='Posted' where period_id='next'`);
 await journal();
 await tax();
 await assert.rejects(()=>requireOpeningTb(tx,'tax','2026-06-01','2026-07-31','Tax return'),/Opening Trial Balance required/);
});
