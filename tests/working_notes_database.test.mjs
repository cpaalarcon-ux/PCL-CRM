// Data flags and the Manager year-end confirmation.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8'),fx='supabase/functions/staff-workspace-v12/';
import {defaultStaffAreas} from '../staff-access-control.mjs';
import {defaultActionRights} from '../staff-action-rights.mjs';
const id=()=>crypto.randomUUID(),db=new PGlite(),actors={},F=id();
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
test('Client working notes and portal access status: who sees them, versions, no passwords',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8') .replace(/\r\n/g,'\n').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'AUDB','Fictional audit adjustments firm')`;
 for(const role of ['PARTNER','PARTNER2','MANAGER','MANAGER2','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace(/\d/,'')};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 const {workingNotesAction}=await import('../supabase/functions/staff-workspace-v12/working-notes-actions.ts');
 tx.array=x=>'{'+x.map(v=>'"'+String(v).replace(/"/g,'\\"')+'"').join(',')+'}';tx.json=x=>JSON.stringify(x);
 await tx`insert into erp_private.sectors(name) values('Retail') on conflict do nothing`;
 const C1=id(),C2=id();
 for(const [c,n,pin] of [[C1,'Fictional Flag One Ltd','P000000031A'],[C2,'Fictional Flag Two Ltd','P000000032B']]){await tx`insert into erp_private.clients(client_id,company_name,kra_pin,primary_sector,branch_location,record_status,owner_staff_id) values(${c},${n},${pin},'Retail','Nairobi','Lead',${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;}
 tx.savepoint=async fn=>{await db.exec('savepoint rs');try{const r=await fn(tx);await db.exec('release savepoint rs');return r;}catch(e){await db.exec('rollback to savepoint rs');throw e;}};
 const P1=id(),P2=id();
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P1},${C1},${F},'Fictional tax project one','TAX-COMP',${actors.MANAGER.staff_id})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P2},${C2},${F},'Fictional tax project two','TAX-COMP',${actors.MANAGER.staff_id})`;
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P1},${actors.ASSISTANT.staff_id},${F},'ASSISTANT')`;
 const act=(role,p)=>as(role,a=>workingNotesAction(tx,a,p));
 // Who can open it: staff on a project of the client; an Assistant not assigned and an Intern cannot.
 const empty=await act('ASSISTANT',{action:'working_notes_read',project_id:P1});
 assert.equal(empty.current,null);assert.equal(empty.access.length,2);assert.equal(empty.access[0].portal,'KRA iTax');assert.equal(empty.access[0].attention,'No status recorded');
 await assert.rejects(()=>act('ASSISTANT',{action:'working_notes_read',project_id:P2}),/unavailable|only if you work/);
 await assert.rejects(()=>act('INTERN',{action:'working_notes_read',project_id:P1}),/unavailable|only if you work|403|Forbidden/);
 // Notes: optional, versioned, nothing overwritten, unchanged text adds no version.
 await assert.rejects(()=>act('ASSISTANT',{action:'working_notes_save',project_id:P1,sections:{}}),/at least one section/);
 await assert.rejects(()=>act('ASSISTANT',{action:'working_notes_save',project_id:P1,sections:{records:'itax password: Abc12345'}}),/password or a code|looks like a password/);
 const v1=await act('ASSISTANT',{action:'working_notes_save',project_id:P1,sections:{business:'Retail shop in Bungoma, cash heavy',people:'Director gives instructions by phone'}});
 assert.equal(v1.current.version_no,1);assert.match(v1.message,/version 1/);
 const same=await act('MANAGER',{action:'working_notes_save',project_id:P1,sections:{business:'Retail shop in Bungoma, cash heavy',people:'Director gives instructions by phone'}});
 assert.match(same.message,/Nothing changed/);assert.equal(same.current.version_no,1);
 const v2=await act('MANAGER',{action:'working_notes_save',project_id:P1,sections:{business:'Retail shop in Bungoma, cash heavy',risks:'KRA notice in 2025 for late VAT'},change_note:'Added risks'});
 assert.equal(v2.current.version_no,2);assert.equal(v2.history.length,1);assert.equal(v2.history[0].version_no,1);assert.equal(v2.review.state,'current');
 assert.equal((await tx`select count(*)::int n from erp_private.client_working_note_versions where client_id=${C1}`)[0].n,2);
 await assert.rejects(()=>as('MANAGER',()=>tx`update erp_private.client_working_note_versions set change_note='x'`),/permission denied/);
 // Portal access: status only. A password-like note is refused by the action and by the table.
 await assert.rejects(()=>act('ASSISTANT',{action:'access_status_save',project_id:P1,portal:'KRA iTax',status:'Working',held_by:'Firm',checked_on:'2026-12-01',note:'password: Abc12345'}),/password or a code|looks like a password/);
 await assert.rejects(()=>act('ASSISTANT',{action:'access_status_save',project_id:P1,portal:'KRA iTax',status:'Working',held_by:'Firm'}),/date it was checked/);
 await assert.rejects(()=>act('ASSISTANT',{action:'access_status_save',project_id:P1,portal:'KRA iTax',status:'Nope',held_by:'Firm'}),/Choose the status/);
 await assert.rejects(()=>as('MANAGER',a=>tx`insert into erp_private.client_portal_access(client_id,portal,status,held_by,note,recorded_by) values(${C1},'KRA iTax','Working','Firm','pwd = hunter2',${a.staff_id})`),/check constraint|violates/);
 const w=await act('ASSISTANT',{action:'access_status_save',project_id:P1,portal:'KRA iTax',status:'Working',held_by:'Firm',checked_on:'2026-12-01',next_check_on:'2026-12-02',note:'Login in the firm password manager'});
 const itax=w.access.find(x=>x.portal==='KRA iTax');assert.equal(itax.status,'Working');assert.equal(itax.attention,'Check is due');assert.equal(itax.recorded_by_name,'Fictional ASSISTANT');
 const reset=await act('MANAGER',{action:'access_status_save',project_id:P1,portal:'KRA iTax',status:'Reset needed',held_by:'Both'});
 assert.equal(reset.access.find(x=>x.portal==='KRA iTax').status,'Reset needed');assert.equal(reset.access.find(x=>x.portal==='KRA iTax').attention,'Reset needed');
 assert.equal(reset.access_history.filter(x=>x.portal==='KRA iTax').length,2,'the earlier status stays in the history');
 assert.equal(reset.access.find(x=>x.portal==='KRA eTIMS').recorded,false);
 // Nothing here blocks anything.
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where table_name='client_working_notes'`)[0].n>=4,true);
});
