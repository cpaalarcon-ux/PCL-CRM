// Data flags and the Manager year-end confirmation.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8'),fx='supabase/functions/staff-workspace-v12/';
import {defaultStaffAreas} from '../staff-access-control.mjs';
import {defaultActionRights} from '../staff-action-rights.mjs';
const id=()=>crypto.randomUUID(),db=new PGlite(),actors={},F=id();
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
test('Engagement letters by reference: record, confirm by a different Manager, activation lookup',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8') .replace(/\r\n/g,'\n').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'AUDB','Fictional audit adjustments firm')`;
 for(const role of ['PARTNER','PARTNER2','MANAGER','MANAGER2','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace(/\d/,'')};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 const {letterReferenceAction,confirmedLetterOnFile}=await import('../supabase/functions/staff-workspace-v12/letter-reference-actions.ts');
 tx.array=x=>'{'+x.map(v=>'"'+String(v).replace(/"/g,'\\"')+'"').join(',')+'}';tx.json=x=>JSON.stringify(x);
 await tx`insert into erp_private.sectors(name) values('Retail') on conflict do nothing`;
 const C1=id(),C2=id();
 for(const [c,n,pin] of [[C1,'Fictional Flag One Ltd','P000000031A'],[C2,'Fictional Flag Two Ltd','P000000032B']]){await tx`insert into erp_private.clients(client_id,company_name,kra_pin,primary_sector,branch_location,record_status,owner_staff_id) values(${c},${n},${pin},'Retail','Nairobi','Lead',${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;}
 tx.savepoint=async fn=>{await db.exec('savepoint rs');try{const r=await fn(tx);await db.exec('release savepoint rs');return r;}catch(e){await db.exec('rollback to savepoint rs');throw e;}};
 const act=(role,p)=>as(role,a=>letterReferenceAction(tx,a,p));
 await assert.rejects(()=>act('SUPERVISOR',{action:'letter_ref_list'}),/Manager or Partner/);
 const bad=await act('MANAGER',{action:'letter_ref_record',lines:'P000000031A,EL-1,2026-13-45x'});assert.equal(bad.status,'VALIDATION_FAILED');
 const rec=await act('MANAGER',{action:'letter_ref_record',lines:'P000000031A, EL-2026-001, 2026-01-15, 2027-01-14, Cabinet 2\nP000000032B, EL-2026-002'});assert.equal(rec.added,2);
 assert.equal((await act('MANAGER',{action:'letter_ref_record',lines:'P000000031A, EL-2026-001'})).already_recorded.length,1);
 assert.equal((await as('MANAGER',a=>confirmedLetterOnFile(tx,C1,'2026-11-30'))),false);
 const own=await act('MANAGER',{action:'letter_ref_confirm'});assert.equal(own.confirmed,0);assert.equal(own.left_for_someone_else,2);
 const done=await act('MANAGER2',{action:'letter_ref_confirm'});assert.equal(done.confirmed,2);
 assert.equal((await as('MANAGER2',a=>confirmedLetterOnFile(tx,C1,'2026-11-30'))),true);
 assert.equal((await as('MANAGER2',a=>confirmedLetterOnFile(tx,C1,'2027-06-01'))),false,'expired on 2027-01-14');
 assert.equal((await as('MANAGER2',a=>confirmedLetterOnFile(tx,C2,'2030-01-01'))),true,'no expiry date');
 const {engagementAction}=await import('../supabase/functions/staff-workspace-v12/engagement-actions.ts');
 const project=id();
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${project},${C2},${F},'Fictional tax project','TAX-COMP',${actors.MANAGER.staff_id})`;
 const review=await as('MANAGER2',a=>engagementAction(tx,a,{action:'engagement_read',project_id:project}));
 assert.equal(review.physical_letter_reference,'EL-2026-002');
 assert.equal(review.checks.find(x=>/engagement letter/.test(x.label)).ok,true);
 assert.equal(review.checks.find(x=>/client KYC/.test(x.label)).ok,false);
 const checklist=await as('MANAGER2',a=>engagementAction(tx,a,{action:'engagement_checklist',project_id:project}));
 assert.equal(checklist.items.find(x=>x.item_key==='letter').present,true);
 assert.equal(checklist.billing_locked,true);
 assert.equal((await tx`select erp_private.project_letter_ok(${project}::uuid) as ok`)[0].ok,false);
 const list=await act('MANAGER2',{action:'letter_ref_list'});assert.equal(list.confirmed,2);assert.equal(list.pending,0);
 // Engagement screen: one letter for one client, a correction of an unconfirmed reference, and who may confirm.
 await assert.rejects(()=>act('MANAGER',{action:'letter_ref_add',client_id:C1,reference:'x'}),/at least 3/);
 await assert.rejects(()=>act('MANAGER',{action:'letter_ref_add',client_id:C1,reference:'EL-2026-001'}),/already recorded/);
 await assert.rejects(()=>act('MANAGER',{action:'letter_ref_add',client_id:C1,reference:'EL-9',signed_on:'2026-05-01',expires_on:'2026-04-01'}),/before the signed date/);
 const one=await act('MANAGER',{action:'letter_ref_add',client_id:C1,reference:'EL-TYPO',physical_location:'Cabinet 3'});assert.equal(one.status,'RECORDED');
 const mine=(await act('MANAGER',{action:'letter_ref_list',client_id:C1})).rows.find(r=>r.record_id===one.record_id);
 assert.equal(mine.mine,true);assert.equal(mine.can_confirm,false);
 const theirs=(await act('MANAGER2',{action:'letter_ref_list',client_id:C1})).rows.find(r=>r.record_id===one.record_id);
 assert.equal(theirs.can_confirm,true);
 const fixed=await act('MANAGER',{action:'letter_ref_add',client_id:C1,reference:'EL-2026-003',replace_record_id:one.record_id});
 const after=(await act('MANAGER2',{action:'letter_ref_list',client_id:C1})).rows;
 assert.equal(after.some(r=>r.record_id===one.record_id),false,'the typo is replaced');assert.equal(after.some(r=>r.record_id===fixed.record_id),true);
 await act('MANAGER2',{action:'letter_ref_confirm',record_ids:[fixed.record_id]});
 await assert.rejects(()=>act('MANAGER',{action:'letter_ref_add',client_id:C1,reference:'EL-2026-004',replace_record_id:fixed.record_id}),/already been confirmed/);
 await assert.rejects(()=>act('SUPERVISOR',{action:'letter_ref_add',client_id:C1,reference:'EL-5555'}),/Manager or Partner/);
});
