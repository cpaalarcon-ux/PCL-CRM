import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {legalCategories}=await import('../supabase/functions/staff-workspace-v12/workbook-templates.mjs');
const root=path.resolve(import.meta.dirname,'..');
const prefix=f=>f<'20261219230000';
test('Non-eTIMS regulation references: Testing bases get the reference, Active ones are untouched, two bases added, nothing approved',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 const files=fs.readdirSync(root+'/supabase/migrations').sort(),mig=f=>fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');
 const target='20261219230000_non_etims_regulation_references.sql';assert.ok(files.includes(target));
 for(const f of files.filter(f=>f<target))await db.exec(mig(f));
 // One basis was already approved before this migration (as on staging): it must not change.
 const approver=crypto.randomUUID(),authId=crypto.randomUUID();
 await db.query(`insert into auth.users(id) values($1)`,[authId]);
 await db.query(`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values($1,$2,'PARTNER','partner','Fictional PARTNER','PARTNER','Permanent','2027-12-31','Active',now()-interval '1 day')`,[approver,authId]);
 await db.query(`update erp_private.non_etims_bases set status='Active',legal_reference='Existing approved reference',approved_by=$1,approved_at=now() where basis_code='NE-INTEREST'`,[approver]);
 const before=(await db.query(`select status,legal_reference from erp_private.non_etims_bases where basis_code='NE-INTEREST'`)).rows[0];
 await db.exec(mig(target));
 const rows=(await db.query(`select basis_code,legal_category,status,legal_reference,approved_by,length(guidance) g from erp_private.non_etims_bases order by basis_code`)).rows,by=Object.fromEntries(rows.map(r=>[r.basis_code,r]));
 assert.equal(rows.length,11);
 for(const c of ['NE-NONRES','NE-INVALLOW'])assert.equal(by[c].status,'Testing');
 assert.match(by['NE-NONRES'].legal_reference,/reg\. 10\(h\)/);assert.match(by['NE-INVALLOW'].legal_reference,/reg\. 10\(c\)/);
 const expect={'NE-PAYROLL':'10(a)','NE-IMPORT':'10(b)','NE-TICKET':'10(d)','NE-INTEREST':'10(e)','NE-BANKCHG':'10(f)','NE-FIFEE':'10(f)','NE-FWHT':'10(g)','NE-OTHER':'10(i)'};
 for(const [c,reg] of Object.entries(expect)){
  if(by[c].status==='Testing')assert.ok(by[c].legal_reference.includes('reg. '+reg),c);
 }
 assert.match(by['NE-BUYERINV'].legal_reference,/23A\(3A\)/);
 for(const r of rows){assert.ok(r.g<=1000);if(r.status==='Testing')assert.equal(r.approved_by,null);}
 const after=(await db.query(`select status,legal_reference from erp_private.non_etims_bases where basis_code='NE-INTEREST'`)).rows[0];
 assert.deepEqual(after,before);
 assert.ok(rows.filter(r=>r.status==='Active').every(r=>r.legal_reference==='Existing approved reference'));
 assert.ok(rows.every(r=>legalCategories.includes(r.legal_category)),'every basis category is a workbook legal category');
 assert.ok(legalCategories.includes('Non-resident service')&&legalCategories.includes('Investment allowance'));
 assert.equal(await db.exec(mig(target)).then(()=>true),true,'migration can be re-run without error');
 assert.equal((await db.query(`select count(*)::int n from erp_private.non_etims_bases`)).rows[0].n,11);
});
