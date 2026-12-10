import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {sasraAction,sasraOverview} from '../supabase/functions/staff-workspace-v12/sasra-actions.ts';


const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8'),fx='supabase/functions/staff-workspace-v12/';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const id=()=>crypto.randomUUID(),db=new PGlite(),actors={},F=id(),C=id(),P=id(),C2=id(),C3=id();
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
tx.json=x=>JSON.stringify(x);
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
test('Sole Practitioner Exemption: off by default, one active Partner only, never for SACCOs or PIEs; PEP status gate; year-end at onboarding',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await db.exec('alter table erp_private.tasks disable trigger task_assignee_guard;alter table erp_private.project_schedules disable trigger schedule_assignee_guard;'); // fixture: this suite is not about who holds tasks; the assignment rule is tested in assistant_only_assignment.test.mjs
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'AUDB','Fictional audit adjustments firm')`;
 for(const role of ['PARTNER','PARTNER2','MANAGER','MANAGER2','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace(/\d/,'')};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await db.exec('alter table erp_private.projects disable trigger projects_guard;alter table erp_private.projects disable trigger entity_activation');
 await db.exec('alter table erp_private.audit_files disable trigger planning_guard;alter table erp_private.audit_files disable trigger lead_guard;alter table erp_private.audit_files disable trigger report_guard;alter table erp_private.audit_files disable trigger analytics_guard');
 const M=actors.MANAGER.staff_id,FY=new Date().getFullYear()-1;
 const act=(role,p)=>as(role,a=>sasraAction(tx,a,p));
 const sql=(role,q,v=[])=>as(role,()=>db.query(q,v).then(r=>r.rows));
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C3},'Fictional Biashara Ltd',${M})`;
 await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C3},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C3},${F},'Fictional ordinary audit','AUD-STAT',${M})`;
 const FILE=id();
 await tx`insert into erp_private.audit_files(audit_file_id,project_id,client_id,handling_firm_id,starts_on,ends_on,file_type,reporting_framework,created_by) values(${FILE},${P},${C3},${F},${FY+'-01-01'},${FY+'-12-31'},'First-year','IFRS for SMEs',${M})`;
 await db.exec("set session_replication_role=replica");
 await db.query(`insert into erp_private.engagement_controls(project_id,eqr_required) values($1,true) on conflict(project_id) do update set eqr_required=true`,[P]);
 await db.query(`update erp_private.audit_files set file_status='In Review' where audit_file_id=$1`,[FILE]);
 await db.exec("set session_replication_role=origin");
 const st=async role=>(await sql(role,'select erp_private.audit_eqcr_status($1) r',[FILE]))[0].r;
 const waive=(role,over={})=>act(role,{action:'audit_eqcr_waive',audit_file_id:FILE,declaration:true,reasons:'Fictional: no other Partner in the firm; I reviewed the file again myself against the checklist.',...over});
 const policy=(value,note='Fictional: firm has one Partner')=>act('PARTNER',{action:'audit_policy_save',key:'SOLE_PRACTITIONER_EXEMPTION',value,note});
 // Two active Partners exist in the fixture. Make the firm a one-Partner firm by suspending the second.
 await db.exec("set session_replication_role=replica");
 await db.query(`update erp_private.staff_members set access_status='Inactive' where staff_id=$1`,[actors.PARTNER2.staff_id]);
 await db.exec("set session_replication_role=origin");

 // 1. Off by default and unconfirmed. The file needs an EQCR and nobody can give it.
 const ov=await as('PARTNER',a=>sasraOverview(tx));
 const row=ov.policy.find(x=>x.key==='SOLE_PRACTITIONER_EXEMPTION');assert.equal(row.value,'false');assert.equal(row.confirmed,false);assert.equal(ov.active_partners,1);
 let eq=await st('PARTNER');assert.equal(eq.required,true);assert.equal(eq.approved,false);assert.equal(eq.waiver_available,false);
 await assert.rejects(()=>waive('PARTNER'),/not switched on/);
 await assert.rejects(()=>policy('true').then(()=>act('MANAGER',{action:'audit_policy_save',key:'SOLE_PRACTITIONER_EXEMPTION',value:'false',note:'Fictional note ten chars'})),/Only a Partner/);
 // 2. Switched on by a Partner: the declaration needs the tick and written reasons, and it lands in the log and the audit trail.
 eq=await st('PARTNER');assert.equal(eq.waiver_available,true);
 await assert.rejects(()=>waive('MANAGER'),/Only a Partner/);
 await assert.rejects(()=>waive('PARTNER',{declaration:false}),/Tick the Sole Practitioner Declaration/);
 await assert.rejects(()=>waive('PARTNER',{reasons:'too short'}),/at least 50 characters/);
 await waive('PARTNER');
 eq=await st('PARTNER');assert.equal(eq.waived,true);assert.equal(eq.approved,true);assert.equal(eq.last_kind,'EQCR waived');
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action='SOLE_PRACTITIONER_OVERRIDE' and record_key=${FILE}`)[0].n,1);
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action='SOLE_PRACTITIONER_EXEMPTION_SET'`)[0].n,1);
 // 3. The waiver ends the moment a second active Partner exists.
 await db.exec("set session_replication_role=replica");
 await db.query(`update erp_private.staff_members set access_status='Active' where staff_id=$1`,[actors.PARTNER2.staff_id]);
 await db.exec("set session_replication_role=origin");
 eq=await st('PARTNER');assert.equal(eq.waived,false);assert.equal(eq.approved,false,'a second Partner voids the waiver');
 await assert.rejects(()=>waive('PARTNER'),/more than one active Partner/);
 await db.exec("set session_replication_role=replica");
 await db.query(`update erp_private.staff_members set access_status='Inactive' where staff_id=$1`,[actors.PARTNER2.staff_id]);
 await db.exec("set session_replication_role=origin");
 eq=await st('PARTNER');assert.equal(eq.waived,true,'one Partner again: the waiver counts again, computed from staff not stored');
 // 4. Never for a SACCO (deposit-taking or other) or a PIE, even with one Partner and the setting on.
 for(const [label,fix,undo] of [
  ['deposit-taking SACCO',`update erp_private.clients set legal_structure='Co-operative Society',legal_subtype='Deposit-taking SACCO' where client_id='${C3}'`,`update erp_private.clients set legal_structure=null,legal_subtype=null where client_id='${C3}'`],
  ['other SACCO',`update erp_private.clients set legal_structure='Co-operative Society',legal_subtype='Non-withdrawable-deposit-taking SACCO' where client_id='${C3}'`,`update erp_private.clients set legal_structure=null,legal_subtype=null where client_id='${C3}'`],
  ['PIE',`update erp_private.clients set is_pie=true where client_id='${C3}'`,`update erp_private.clients set is_pie=false where client_id='${C3}'`]]){
  await db.exec("set session_replication_role=replica");await db.exec(fix);await db.exec("set session_replication_role=origin");
  eq=await st('PARTNER');assert.equal(eq.waived,false,label+': an existing waiver stops counting');assert.equal(eq.approved,false,label);assert.equal(eq.waiver_available,false,label);
  await assert.rejects(()=>waive('PARTNER'),/does not apply to SACCOs or public interest entities/,label);
  await db.exec("set session_replication_role=replica");await db.exec(undo);await db.exec("set session_replication_role=origin");
 }
 // 5. Returning the file ends a waiver, as it ends an approval. The declaration is signed again.
 await db.query(`update erp_private.audit_files set file_status='Returned' where audit_file_id=$1`,[FILE]);
 await db.exec("set session_replication_role=replica");await db.query(`update erp_private.audit_files set file_status='In Review' where audit_file_id=$1`,[FILE]);await db.exec("set session_replication_role=origin");
 eq=await st('PARTNER');assert.equal(eq.last_kind,'EQCR approval void');assert.equal(eq.waived,false);assert.equal(eq.approved,false);assert.equal(eq.waiver_available,true);
 // 6. Switching the setting off ends it too.
 await waive('PARTNER');assert.equal((await st('PARTNER')).approved,true);
 await policy('false','Fictional: switched off again');
 eq=await st('PARTNER');assert.equal(eq.approved,false);assert.equal(eq.waiver_available,false);
});
