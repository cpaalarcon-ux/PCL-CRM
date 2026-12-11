// Lead documents: attach-only files on a lead, copied (never moved) into the client's Permanent File on conversion.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..');
const id=()=>crypto.randomUUID(),db=new PGlite(),actors={},F=id();
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b))).map(x=>x.toString(16).padStart(2,'0')).join('');
const pdf=label=>new File([new TextEncoder().encode('%PDF-1.4 fictional '+label)],label+'.pdf',{type:'application/pdf'});
function storage(){const s={uploads:[],copies:[],removed:[],failCopyAfter:Infinity,
 upload:async key=>{s.uploads.push(key);return {error:null};},
 copy:async(from,to)=>{if(s.copies.length>=s.failCopyAfter)return {error:{message:'copy failed'}};s.copies.push([from,to]);return {error:null};},
 remove:async keys=>{s.removed.push(...keys);return {error:null};}};return s;}

test('Lead documents: attached by Supervisors and above, removed with a reason, copied to the client on conversion',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'LDOC','Fictional lead documents firm')`;
 for(const role of ['PARTNER','SUPERVISOR','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 const {leadAction}=await import('../supabase/functions/staff-workspace-v12/lead-actions.ts');
 const {leadDocumentUpload}=await import('../supabase/functions/staff-workspace-v12/lead-document-actions.ts');
 tx.array=x=>'{'+x.map(v=>'"'+String(v).replace(/"/g,'\\"')+'"').join(',')+'}';tx.json=x=>JSON.stringify(x);
 const [svc]=await tx`select service_code from erp_private.services limit 1`;
 await tx`insert into erp_private.sectors(name) values('Retail') on conflict do nothing`;
 const lead=await as('SUPERVISOR',a=>leadAction(tx,a,{action:'lead_save',request_id:id(),firm_id:F,company_name:'Fictional Documents Ltd',primary_sector:'Retail',branch_location:'Bungoma',service_code:svc.service_code,lead_source:'Referral'}));
 const store=storage();
 const upload=(role,fields,file=pdf('cr12'))=>as(role,a=>{const f=new FormData();for(const [k,v] of Object.entries({lead_id:lead.lead_id,...fields}))f.set(k,v);f.set('file',file);return leadDocumentUpload(tx,a,f,store,sha);});

 await assert.rejects(()=>upload('ASSISTANT',{document_type:'CR12'}),/Supervisor, Manager or Partner/);
 await assert.rejects(()=>upload('SUPERVISOR',{document_type:'CR12'},new File(['a,b\n1,2'],'list.csv')),/PDF, PNG or JPEG/);
 await assert.rejects(()=>upload('SUPERVISOR',{document_type:'Other'}),/Describe the document/);
 await assert.rejects(()=>upload('SUPERVISOR',{document_type:'Passport'}),/valid option/);
 const cr12=await upload('SUPERVISOR',{document_type:'CR12'});
 assert.equal((await upload('SUPERVISOR',{document_type:'CR12'})).already_uploaded,true,'the same file twice is one document');
 const pin=await upload('SUPERVISOR',{document_type:'KRA PIN certificate'},pdf('pin'));
 const wrong=await upload('SUPERVISOR',{document_type:'Other',description:'Old permit'},pdf('wrong'));
 assert.equal(store.uploads.length,3);
 assert.match(store.uploads[0],new RegExp(`^leads/${lead.lead_id}/[0-9a-f-]{36}\\.pdf$`));

 await assert.rejects(()=>as('ASSISTANT',a=>leadAction(tx,a,{action:'lead_document_remove',lead_document_id:wrong.lead_document_id,reason:'Wrong file'})),/Supervisor, Manager or Partner/);
 await assert.rejects(()=>as('SUPERVISOR',a=>leadAction(tx,a,{action:'lead_document_remove',lead_document_id:wrong.lead_document_id,reason:'no'})),/at least 5/);
 await as('SUPERVISOR',a=>leadAction(tx,a,{action:'lead_document_remove',lead_document_id:wrong.lead_document_id,reason:'Wrong file attached'}));
 await assert.rejects(()=>tx`update erp_private.lead_documents set file_name='renamed.pdf' where lead_document_id=${cr12.lead_document_id}`,/never changed/);
 const listed=await as('SUPERVISOR',a=>leadAction(tx,a,{action:'lead_documents_read',lead_id:lead.lead_id}));
 assert.deepEqual(listed.documents.map(d=>[d.document_type,!!d.removed_at]),[['CR12',false],['KRA PIN certificate',false],['Other',true]]);
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where table_name='lead_documents'`)[0].n,4,'three uploads and one removal are audited');

 // A failed copy rolls the whole conversion back and removes the copies already made.
 const revision=async()=>(await tx`select revision from erp_private.leads where lead_id=${lead.lead_id}`)[0].revision;
 store.failCopyAfter=1;
 await assert.rejects(()=>as('PARTNER',async a=>leadAction(tx,a,{action:'lead_convert',lead_id:lead.lead_id,revision:await revision()},undefined,store)),/could not be copied/);
 assert.equal(store.removed.length,1);
 assert.equal((await tx`select stage from erp_private.leads where lead_id=${lead.lead_id}`)[0].stage,'New Lead');
 assert.equal((await tx`select count(*)::int n from erp_private.documents`)[0].n,0);

 store.failCopyAfter=Infinity;store.copies.length=0;
 const done=await as('PARTNER',async a=>leadAction(tx,a,{action:'lead_convert',lead_id:lead.lead_id,revision:await revision()},undefined,store));
 assert.equal(done.documents_copied,2);
 assert.match(done.message,/2 lead documents were copied to the Permanent File/);
 const docs=await tx`select d.document_id,d.client_id,d.category,d.file_name,d.sha256,d.object_key,d.is_locked,d.retention_class,c.lead_document_id
  from erp_private.documents d join erp_private.lead_document_copies c using(document_id) order by d.file_name`;
 assert.deepEqual(docs.map(d=>[d.file_name,d.category,d.is_locked,d.retention_class,d.client_id]),[['cr12.pdf','Permanent File',true,'PERMANENT',done.client_id],['pin.pdf','Permanent File',true,'PERMANENT',done.client_id]]);
 for(const d of docs)assert.match(d.object_key,/^Clients\/[^/]+\/Permanent_File\/[0-9a-f-]{36}\.pdf$/);
 assert.deepEqual(store.copies.map(([,to])=>to).sort(),docs.map(d=>d.object_key).sort());
 const originals=await tx`select lead_document_id,object_key,removed_at from erp_private.lead_documents where lead_id=${lead.lead_id} order by uploaded_at`;
 assert.equal(originals.length,3,'the lead keeps its originals');
 assert.ok(store.copies.every(([from])=>originals.some(o=>o.object_key===from)),'copied from the lead originals');
 assert.ok(!docs.some(d=>d.lead_document_id===wrong.lead_document_id),'a removed document is not copied');
 assert.deepEqual(new Set(docs.map(d=>d.lead_document_id)),new Set([cr12.lead_document_id,pin.lead_document_id]));

 // After conversion the lead's documents are fixed; further documents go to the client file.
 await assert.rejects(()=>upload('PARTNER',{document_type:'Business permit'},pdf('permit')),/linked to a client/);
 await assert.rejects(()=>as('PARTNER',a=>leadAction(tx,a,{action:'lead_document_remove',lead_document_id:pin.lead_document_id,reason:'Too late now'})),/linked to a client/);
 const after=await as('PARTNER',a=>leadAction(tx,a,{action:'lead_documents_read',lead_id:lead.lead_id}));
 assert.deepEqual(after.documents.filter(d=>!d.removed_at).map(d=>d.copies),[1,1]);
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where table_name='lead_document_copies'`)[0].n,2);
});
