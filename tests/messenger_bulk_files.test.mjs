import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..');
const id=()=>crypto.randomUUID(),db=new PGlite(),actors={},F=id(),C=id(),P=id();
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
tx.json=x=>JSON.stringify(x);
const j=v=>JSON.parse(JSON.stringify(v),(k,x)=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT00:00:00\.000Z$/.test(x)?x.slice(0,10):x);
test('Messenger files: 30-day expiry, warnings at 7, 3 and 1 days, one extension, keep, removal',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'AUDB','Fictional audit assembly firm')`;
 for(const role of ['PARTNER','PARTNER2','MANAGER','MANAGER2','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace(/\d/,'')};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 const M=actors.MANAGER.staff_id,M2=actors.MANAGER2.staff_id,PT=actors.PARTNER.staff_id;
 const q=(role,sqlText,v=[])=>as(role,()=>db.query(sqlText,v).then(r=>r.rows));
 const mk=async(name,pin,owner=M)=>{const c=id();await tx`insert into erp_private.clients(client_id,company_name,kra_pin,primary_sector,branch_location,client_category,legal_structure,legal_subtype,legal_entity_type,owner_staff_id) values(${c},${name},${pin},'Energy','Nairobi','Corporate','Limited Company','Private Limited Company','Limited company',${owner})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;return c;};
 const A=actors.ASSISTANT.staff_id,S=actors.SUPERVISOR.staff_id,I=actors.INTERN.staff_id;
 const [lo,hi]=[A,S].sort();
 const ch=id();await tx`insert into erp_private.discussion_channels(channel_id,kind,dm_low,dm_high,title,created_by) values(${ch},'Direct',${lo},${hi},'Fictional chat',${A})`;
 const send=async(name,size=1000)=>{const att=id(),msg=id();
  await q('ASSISTANT',`insert into erp_private.discussion_attachments(attachment_id,channel_id,author_id,file_name,mime_type,size_bytes,sha256) values($1,$2,$3,$4,'application/pdf',$5,$6)`,[att,ch,A,name,size,'c'.repeat(64)]);
  await q('ASSISTANT',`insert into erp_private.discussion_messages(message_id,channel_id,request_id,author_id,body,has_attachments) values($1,$2,$3,$4,'',true)`,[msg,ch,id(),A]);
  await q('ASSISTANT',`update erp_private.discussion_attachments set message_id=$1 where attachment_id=$2`,[msg,att]);return att;};
 const row=a=>tx`select expires_at,extended_at,removed_at,moved_document_id,size_bytes from erp_private.discussion_attachments where attachment_id=${a}`.then(r=>r[0]);
 const days=async a=>Math.round((await row(a)).expires_at.getTime()-Date.now())/86400000;
 const at=await send('big.zip',25*1024*1024);
 assert.ok(Math.abs(await days(at)-30)<0.01,'30 days from sending');assert.equal((await row(at)).size_bytes,26214400);
 await assert.rejects(()=>db.query(`update erp_private.discussion_attachments set size_bytes=26214401 where attachment_id='${at}'`),/size_bytes_check/);
 const setLeft=(a,d)=>db.query(`update erp_private.discussion_attachments set expires_at=now()+interval '${d} days' where attachment_id='${a}'`);
 const sweep=()=>q('SUPERVISOR','select erp_private.attachment_expiry_sweep() n').then(r=>r[0].n);
 const notes=()=>tx`select recipient_id,message from erp_private.notifications where event_key like 'attexp:%' order by event_key`;
 assert.equal(await sweep(),0,'nothing within 7 days yet');
 await setLeft(at,6.5);assert.equal(await sweep(),2,'sender and recipient are warned at 7 days');
 let n=await notes();assert.deepEqual(n.map(x=>x.recipient_id).sort(),[A,S].sort());
 assert.match(n.find(x=>x.recipient_id===A).message,/Extend it once/);assert.match(n.find(x=>x.recipient_id===S).message,/ask the sender to keep it/);
 assert.equal(await sweep(),0,'the same warning is not repeated');
 await setLeft(at,2.5);assert.equal(await sweep(),2,'3-day warning');
 await setLeft(at,0.5);assert.equal(await sweep(),2,'1-day warning');assert.equal((await notes()).length,6);
 await assert.rejects(()=>q('SUPERVISOR','select erp_private.attachment_extend($1)',[at]),/Only the sender/);
 await setLeft(at,0.5);
 const ext=(await q('ASSISTANT','select erp_private.attachment_extend($1) x',[at]))[0].x;assert.ok(ext.getTime()>Date.now()+29.4*86400000,'plus 30 days');
 await assert.rejects(()=>q('ASSISTANT','select erp_private.attachment_extend($1)',[at]),/already extended once/);
 // removal after expiry; a kept file is never removed
 const old=await send('old.pdf'),kept=await send('kept.pdf');await setLeft(old,-1);await setLeft(kept,-1);
 const D=id();await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D},${(await mk('UAT Fictional Chat Client Ltd','A400000052Z'))},${F},'Correspondence','kept.pdf',${'k/'+D},1000,${'d'.repeat(64)},'application/pdf',${A})`;
 await assert.rejects(()=>q('SUPERVISOR','select erp_private.attachment_keep_mark($1,$2)',[kept,D]),/cannot be moved/);
 await db.exec(`update erp_private.discussion_attachments set expires_at=now()+interval '5 days' where attachment_id='${kept}'`);
 await q('ASSISTANT','select erp_private.attachment_keep_mark($1,$2)',[kept,D]);
 const k=await row(kept);assert.deepEqual([k.expires_at,k.moved_document_id],[null,D]);
 const due=await q('ASSISTANT','select * from erp_private.attachment_removals_due(10)');assert.deepEqual(due.map(x=>x.attachment_id),[old]);
 await q('ASSISTANT','select erp_private.attachment_removal_done($1)',[old]);
 assert.ok((await row(old)).removed_at);assert.equal((await q('ASSISTANT','select * from erp_private.attachment_removals_due(10)')).length,0);
 assert.equal((await tx`select count(*)::int n from erp_private.discussion_attachments where attachment_id=${old}`)[0].n,1,'the record stays');
});
