import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..');
const id=()=>crypto.randomUUID(),db=new PGlite(),actors={};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
test('Reminder outbox: own contact choices queue copies of in-app notices; nothing is sent',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 const F=id();await db.query(`insert into erp_private.firms(firm_id,firm_code,legal_name) values($1,'AUDB','Fictional audit assembly firm')`,[F]);
 for(const role of ['MANAGER','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await db.query(`insert into auth.users(id) values($1)`,[a.auth_user_id]);await db.query(`insert into auth.sessions(id,user_id) values($1,$2)`,[a.session,a.auth_user_id]);await db.query(`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values($1,$2,$3,$4,$5,$6,'Permanent','2027-12-31','Active',now()-interval '1 day')`,[a.staff_id,a.auth_user_id,role,'qa.'+role.toLowerCase(),'Fictional '+role,role]);await db.query(`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values($1,$2,now()+interval '1 hour')`,[a.session,a.staff_id]);await db.query(`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values($1,$2,'Assigned')`,[a.staff_id,F]);}
 const A=actors.ASSISTANT.staff_id,notify=(k,m)=>db.query(`insert into erp_private.notifications(recipient_id,message,event_key) values($1,$2,$3)`,[A,m,k]);
 const outbox=()=>db.query(`select channel,address,status,body from erp_private.reminder_outbox order by channel`).then(r=>r.rows);
 await notify('t1','Filing deadline tomorrow');assert.deepEqual(await outbox(),[],'no choice made, nothing queued');
 const save=(e,w,eo,wo)=>as('ASSISTANT',()=>db.query(`select erp_private.reminder_prefs_save($1,$2,$3,$4)`,[e,w,eo,wo]));
 await assert.rejects(save('a@x.co',null,false,true),/check|violates/i,'WhatsApp on needs a number');
 await assert.rejects(save(null,'0700000000',false,false),/check|violates/i,'the number needs a country code');
 await save('assistant@example.test','+254700000001',true,true);
 await notify('t2','Return due today');
 const rows=await outbox();assert.deepEqual(rows.map(r=>[r.channel,r.address,r.status,r.body]),[['Email','assistant@example.test','Queued','Return due today'],['WhatsApp','+254700000001','Queued','Return due today']]);
 await save('assistant@example.test','+254700000001',true,false);await notify('t3','Task returned');
 assert.equal((await outbox()).filter(r=>r.body==='Task returned').map(r=>r.channel).join(),'Email','only the chosen channel');
 await assert.rejects(as('ASSISTANT',()=>db.query(`select * from erp_private.reminder_outbox`)),/permission denied/i,'staff cannot read the queue directly');
 assert.equal((await as('ASSISTANT',()=>db.query(`select * from erp_private.reminder_outbox_summary()`))).rows.length,0,'an Assistant sees no queue');
 const sum=(await as('MANAGER',()=>db.query(`select * from erp_private.reminder_outbox_summary()`))).rows;assert.deepEqual(sum.map(r=>[r.channel,r.status,Number(r.n)]),[['Email','Queued',2],['WhatsApp','Queued',1]]);
 const mine=(await as('ASSISTANT',()=>db.query(`select * from erp_private.reminder_prefs_get()`))).rows[0];assert.equal(mine.email_on,true);assert.equal(mine.whatsapp_on,false);
 assert.equal((await as('MANAGER',()=>db.query(`select * from erp_private.reminder_prefs_get()`))).rows.length,0,'one person cannot read another\'s contact details');
});
