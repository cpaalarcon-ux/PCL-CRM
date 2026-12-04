// Data flags and the Manager year-end confirmation.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8'),fx='supabase/functions/staff-workspace-v12/';
import {defaultStaffAreas} from '../staff-access-control.mjs';
import {defaultActionRights} from '../staff-action-rights.mjs';
const id=()=>crypto.randomUUID(),db=new PGlite(),actors={},F=id();
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
test('Bulk import of set-up data: staging, confirmation by a different Manager, skips',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'AUDB','Fictional audit adjustments firm')`;
 for(const role of ['PARTNER','PARTNER2','MANAGER','MANAGER2','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace(/\d/,'')};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 const {setupImportAction}=await import('../supabase/functions/staff-workspace-v12/setup-import-actions.ts');
 tx.array=x=>'{'+x.map(v=>'"'+String(v).replace(/"/g,'\\"')+'"').join(',')+'}';tx.json=x=>JSON.stringify(x);
 await tx`insert into erp_private.sectors(name) values('Retail') on conflict do nothing`;
 const C1=id(),C2=id();
 for(const [c,n,pin] of [[C1,'Fictional Flag One Ltd','P000000031A'],[C2,'Fictional Flag Two Ltd','P000000032B']]){await tx`insert into erp_private.clients(client_id,company_name,kra_pin,primary_sector,branch_location,record_status,owner_staff_id) values(${c},${n},${pin},'Retail','Nairobi','Lead',${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;}
 tx.savepoint=async fn=>{await db.exec('savepoint rs');try{const r=await fn(tx);await db.exec('release savepoint rs');return r;}catch(e){await db.exec('rollback to savepoint rs');throw e;}};
 await tx`update erp_private.clients set year_end_month=12 where client_id=${C2}`;
 const B=id();
 await as('MANAGER',async a=>{
  await tx`insert into erp_private.setup_import_batches(batch_id,batch_ref,file_name,row_count,uploaded_by) values(${B},'SI-20261130-TEST','setup.xlsx',2,${a.staff_id})`;
  await tx`insert into erp_private.setup_import_rows(batch_id,row_no,client_id,activity_code,year_end_month,confirmation_source) values(${B},2,${C1},'WHL',12,'KRA')`;
  await tx`insert into erp_private.setup_import_rows(batch_id,row_no,client_id,activity_code,year_end_month,confirmation_source) values(${B},3,${C2},'RTL',6,'BRS')`;
 });
 const act=(role,p)=>as(role,a=>setupImportAction(tx,a,p));
 await assert.rejects(()=>act('SUPERVISOR',{action:'setup_import_list'}),/Manager or Partner/);
 assert.equal((await act('MANAGER',{action:'setup_import_list'})).batches[0].pending,2);
 await assert.rejects(()=>act('MANAGER',{action:'setup_import_confirm',batch_id:B}),/different Manager or Partner/);
 const r=await act('MANAGER2',{action:'setup_import_confirm',batch_id:B});
 assert.equal(r.confirmed,1);assert.equal(r.skipped.length,1);assert.match(r.skipped[0].reason,/already has year-end month 12/);
 const ye=await tx`select source,source_reference from erp_private.client_year_end_confirmations where client_id=${C1}`;
 assert.equal(ye.length,1);assert.equal(ye[0].source,'KRA');assert.match(ye[0].source_reference,/SI-20261130-TEST row 2/);
 const ac=await tx`select activity_code,is_primary,pack_code from erp_private.client_activities where client_id=${C1}`;
 assert.deepEqual([ac.length,ac[0].activity_code,ac[0].is_primary,ac[0].pack_code],[1,'whl',true,'Wholesale']);
 assert.equal((await tx`select count(*)::int n from erp_private.client_activities where client_id=${C2}`)[0].n,0);
 const again=await act('MANAGER2',{action:'setup_import_confirm',batch_id:B});assert.equal(again.confirmed,0);
 const st=await tx`select status from erp_private.setup_import_rows order by row_no`;assert.deepEqual(st.map(x=>x.status),['CONFIRMED','SKIPPED']);
});
