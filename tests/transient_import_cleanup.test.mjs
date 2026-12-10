import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..');
const id=()=>crypto.randomUUID(),db=new PGlite(),actors={},F=id(),C=id(),P=id();
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
tx.json=x=>JSON.stringify(x);
const j=v=>JSON.parse(JSON.stringify(v),(k,x)=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT00:00:00\.000Z$/.test(x)?x.slice(0,10):x);
test('Temporary import files are queued for removal only when mapped and the return is Locked or Filed',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'AUDB','Fictional audit assembly firm')`;
 for(const role of ['PARTNER','PARTNER2','MANAGER','MANAGER2','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace(/\d/,'')};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 const M=actors.MANAGER.staff_id,M2=actors.MANAGER2.staff_id,PT=actors.PARTNER.staff_id;
 const q=(role,sqlText,v=[])=>as(role,()=>db.query(sqlText,v).then(r=>r.rows));
 const mk=async(name,pin,owner=M)=>{const c=id();await tx`insert into erp_private.clients(client_id,company_name,kra_pin,primary_sector,branch_location,client_category,legal_structure,legal_subtype,legal_entity_type,owner_staff_id) values(${c},${name},${pin},'Energy','Nairobi','Corporate','Limited Company','Private Limited Company','Limited company',${owner})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;return c;};
 const Z=await mk('UAT Fictional Transient Client Ltd','A400000051Z');
 const A=actors.ASSISTANT.staff_id;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${Z},${F},'Fictional monthly tax','TAX-COMP',${M})`;
 const doc=async(name,purpose='General')=>{const d=id();await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,category,import_purpose,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${d},${Z},${F},${purpose==='Opening TB'?null:P},'Import Sources',${purpose},${name},${'k/'+d},100,${id().replace(/-/g,'')+id().replace(/-/g,'')},${purpose==='Opening TB'?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'text/csv'},${M})`;return d;};
 const batch=async(d,mapped)=>{const B=id();await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${B},${P},${d},'Sales',1,'Sales','2026-09-01','2026-09-30','{}',2,2,0,0,${A})`;
  for(const n of [1,2])await tx`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized,route,account_code) values(${B},${P},${Z},'Sales',${n+1},${'T-'+B+n},'{}','{}',null,null)`;
  if(mapped){await db.exec(`alter table erp_private.workbook_rows disable trigger user;update erp_private.workbook_rows set route=2,account_code='62500' where batch_id='${B}';alter table erp_private.workbook_rows enable trigger user;`);}return B;};
 const queue=()=>q('ASSISTANT','select erp_private.document_transient_queue() n').then(r=>r[0].n);
 const queued=d=>tx`select reason,removed_at from erp_private.document_file_removals where document_id=${d}`;
 const unmapped=await doc('unmapped.csv'),mappedNoReturn=await doc('mapped-draft.csv'),ready=await doc('ready.csv'),opening=await doc('opening.csv','Opening TB'),unused=await doc('unused.csv');
 await batch(unmapped,false);await batch(mappedNoReturn,true);await batch(ready,true);
 assert.equal(await queue(),0,'nothing qualifies before a return is locked');
 await tx`insert into erp_private.tax_cases(project_id,kind,starts_on,ends_on,status,prepared_by) values(${P},'VAT','2026-09-01','2026-09-30','Submitted',${A})`;
 assert.equal(await queue(),0,'a submitted return is not enough');
 await tx`insert into erp_private.tax_cases(project_id,kind,starts_on,ends_on,status,prepared_by,reviewed_by,review_snapshot) values(${P},'PAYE','2026-09-01','2026-09-30','Locked',${A},${M},'{}')`;
 assert.equal(await queue(),2,'mapped files whose period return is Locked qualify');
 assert.equal((await queued(unmapped)).length,0,'a file with unmapped rows stays');
 assert.equal((await queued(opening)).length,0);assert.equal((await queued(unused)).length,0,'a file with no mapping batch stays');
 assert.equal((await queued(ready))[0].reason,'IMPORT_MAPPED');
 assert.equal(await queue(),0,'idempotent');
 assert.equal((await q('ASSISTANT','select * from erp_private.document_removals_due(10)')).length,0,'24-hour grace');
 await db.exec(`update erp_private.document_file_removals set remove_after=now()-interval '1 minute'`);
 const dueList=await q('ASSISTANT','select * from erp_private.document_removals_due(10)');assert.equal(dueList.length,2);
 await q('ASSISTANT','select erp_private.document_removal_done($1,false,$2)',[ready,'storage down']);
 assert.equal((await tx`select attempts,last_error from erp_private.document_file_removals where document_id=${ready}`)[0].attempts,1);
 await q('ASSISTANT','select erp_private.document_removal_done($1,true)',[ready]);
 const r=(await tx`select file_removed_at is not null gone,deleted_at is null kept from erp_private.documents where document_id=${ready}`)[0];
 assert.deepEqual(r,{gone:true,kept:true});
 assert.equal((await q('ASSISTANT','select * from erp_private.document_removals_due(10)')).length,1);
 assert.equal(await queue(),0,'a removed file is not queued again');
});
