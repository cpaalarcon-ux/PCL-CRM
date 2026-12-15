// Client file step 5c: the returns strip read runs against the real schema and access rules.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..');
const id=()=>crypto.randomUUID(),db=new PGlite(),actors={},F=id(),C=id(),OTHER=id(),DOC=id(),OTHER_DOC=id();
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
const shift=(iso,days)=>new Date(Date.parse(iso+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);

test('Returns strip read: runs on the live schema, staff on the client only',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'ITAX','Fictional iTax check firm')`;
 for(const role of ['PARTNER','SUPERVISOR','ASSISTANT','OUTSIDER','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role==='OUTSIDER'?'ASSISTANT':role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,kra_pin,owner_staff_id) values(${C},'Fictional iTax Client Ltd','P051234567X',${actors.PARTNER.staff_id})`;
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${OTHER},'Fictional Other Client Ltd',${actors.PARTNER.staff_id})`;
 for(const c of [C,OTHER])await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;
 const P=id();await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional tax compliance','TAX-COMP',${actors.PARTNER.staff_id})`;
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors.ASSISTANT.staff_id},${F},'ASSISTANT')`;
 for(const [d,c] of [[DOC,C],[OTHER_DOC,OTHER]])await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${d},${c},${F},'Tax Returns','itax-ledger.pdf',${'qa/'+d},100,${'e'.repeat(64)},'application/pdf',${actors.PARTNER.staff_id})`;
 tx.array=x=>'{'+x.map(v=>'"'+String(v).replace(/"/g,'\\"')+'"').join(',')+'}';
 const {clientReturnsAction}=await import('../supabase/functions/staff-workspace-v12/client-returns-actions.ts');
 const read=role=>as(role,a=>clientReturnsAction(tx,a,{action:'client_returns_read',client_id:C}));
 const x=await read('ASSISTANT');
 assert.equal(x.months.length,12);assert.deepEqual(x.monthly,[]);assert.equal(x.not_held.length,7,'with no obligations recorded every iTax obligation is listed as not registered');
 assert.deepEqual(x.assessments,[]);
 await assert.rejects(()=>read('OUTSIDER'),/not available/i);
 await assert.rejects(()=>read('INTERN'),/not available/i);
 assert.equal(await as('PARTNER',a=>clientReturnsAction(tx,a,{action:'something_else'})),undefined);
});
