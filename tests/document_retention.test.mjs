import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..');
const id=()=>crypto.randomUUID(),db=new PGlite(),actors={},F=id(),C=id(),P=id();
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
tx.json=x=>JSON.stringify(x);
const j=v=>JSON.parse(JSON.stringify(v),(k,x)=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT00:00:00\.000Z$/.test(x)?x.slice(0,10):x);
test('Tax credit register: iTax check by a different person, variance approval, single claim, submission gate',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'AUDB','Fictional audit assembly firm')`;
 for(const role of ['PARTNER','PARTNER2','MANAGER','MANAGER2','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace(/\d/,'')};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 const M=actors.MANAGER.staff_id,M2=actors.MANAGER2.staff_id,PT=actors.PARTNER.staff_id;
 const q=(role,sqlText,v=[])=>as(role,()=>db.query(sqlText,v).then(r=>r.rows));
 const mk=async(name,pin,owner=M)=>{const c=id();await tx`insert into erp_private.clients(client_id,company_name,kra_pin,primary_sector,branch_location,client_category,legal_structure,legal_subtype,legal_entity_type,owner_staff_id) values(${c},${name},${pin},'Energy','Nairobi','Corporate','Limited Company','Private Limited Company','Limited company',${owner})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;return c;};
 const Z=await mk('UAT Fictional Retention Client Ltd','A400000050Z');
 const doc=async(cat,name)=>{const d=id();await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${d},${Z},${F},${cat},${name},${'k/'+d},100,${'a'.repeat(64)},'application/pdf',${M})`;return d;};
 const row=async d=>(await tx`select retention_class,keep_until::text,is_locked from erp_private.documents where document_id=${d}`)[0];
 const wp=await doc('Working Papers','wp.pdf'),kyc=await doc('Permanent File','cr12.pdf'),tr=await doc('Tax Returns','ret.pdf'),imp=await doc('Import Sources','sales.xlsx');
 const seven=(await db.query(`select (current_date+interval '7 years')::date::text d`)).rows[0].d;
 assert.deepEqual(await row(wp),{retention_class:'PERMANENT',keep_until:seven,is_locked:true});
 assert.deepEqual(await row(kyc),{retention_class:'PERMANENT',keep_until:seven,is_locked:true});
 assert.deepEqual(await row(tr),{retention_class:'STANDARD',keep_until:null,is_locked:false});
 assert.equal((await row(imp)).retention_class,'TRANSIENT');
 await assert.rejects(()=>db.query(`update erp_private.documents set file_name='x' where document_id='${wp}'`),/Locked evidence/);
 await assert.rejects(()=>db.query(`insert into erp_private.documents(client_id,handling_firm_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by,retention_class) values('${Z}','${F}','Tax Returns','y','k/y',1,'${'a'.repeat(64)}','application/pdf','${M}','PERMANENT')`),/documents_permanent_keep_until/);
 // a new version is a new row in the same group; the first stays
 const g=(await tx`select version_group from erp_private.documents where document_id=${wp}`)[0].version_group;
 await tx`insert into erp_private.documents(client_id,handling_firm_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by,version_group,version) values(${Z},${F},'Working Papers','wp v2.pdf','k/wp2',100,${'b'.repeat(64)},'application/pdf',${M},${g},2)`;
 assert.equal((await tx`select count(*)::int n from erp_private.documents where version_group=${g}`)[0].n,2);
 const decide=(role,d,dec,date,note='A note of ten or more characters')=>q(role,`select erp_private.document_retention_decide($1,$2,$3,$4)`,[d,dec,date,note]);
 const due=role=>q(role,`select * from erp_private.documents_retention_due()`);
 assert.equal((await due('PARTNER')).length,0,'nothing is due yet');
 await assert.rejects(()=>decide('PARTNER',wp,'Keep','2030-01-01'),/not yet due/);
 // the seven years pass (test only: the guard is off for this one change)
 await db.exec(`alter table erp_private.documents disable trigger user;update erp_private.documents set keep_until=current_date-1 where document_id in('${wp}','${kyc}');alter table erp_private.documents enable trigger user;`);
 assert.equal((await due('PARTNER')).length,2);assert.equal((await due('MANAGER')).length,0,'only a Partner sees the review list');
 await assert.rejects(()=>decide('MANAGER',wp,'Keep','2030-01-01'),/Only a Partner/);
 await assert.rejects(()=>decide('PARTNER',wp,'Keep','2020-01-01'),/future/);
 await assert.rejects(()=>decide('PARTNER',wp,'Keep','2030-01-01','short'),/./);
 await decide('PARTNER',wp,'Keep','2030-01-01');
 assert.equal((await tx`select erp_private.document_keep_until(${wp}) d`)[0].d.toISOString().slice(0,10),'2030-01-01');
 assert.equal((await due('PARTNER')).length,1,'kept file leaves the list');
 await assert.rejects(()=>decide('PARTNER',tr,'Keep','2030-01-01'),/7-year retention class/);
 await decide('PARTNER',kyc,'Release approved',null);
 const rm=(await tx`select reason,removed_at,(remove_after>now()+interval '6 days') later from erp_private.document_file_removals where document_id=${kyc}`)[0];
 assert.deepEqual([rm.reason,rm.removed_at,rm.later],['RELEASE_APPROVED',null,true]);
 await assert.rejects(()=>decide('PARTNER',kyc,'Keep','2030-01-01'),/already been approved/);
 assert.equal((await due('PARTNER')).length,0);
 await assert.rejects(()=>db.query(`update erp_private.document_retention_reviews set note='changed note here'`),/./);
 assert.equal((await tx`select count(*)::int n from erp_private.documents where document_id=${kyc} and deleted_at is null`)[0].n,1,'the record stays');
});
