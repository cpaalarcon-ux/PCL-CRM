import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {acceptancePackAction} from '../supabase/functions/staff-workspace-v12/acceptance-pack-actions.ts';


const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8'),fx='supabase/functions/staff-workspace-v12/';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const id=()=>crypto.randomUUID(),db=new PGlite(),actors={},F=id(),C=id(),P=id(),C2=id(),C3=id();
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
tx.json=x=>JSON.stringify(x);
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
test('Acceptance pack: Manager, MLRO, Partner; stale on change; Not applicable by the MLRO; sole Partner is dual-hat and logged',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await db.exec('alter table erp_private.tasks disable trigger task_assignee_guard;alter table erp_private.project_schedules disable trigger schedule_assignee_guard;'); // fixture: this suite is not about who holds tasks; the assignment rule is tested in assistant_only_assignment.test.mjs
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'AUDB','Fictional audit adjustments firm')`;
 for(const role of ['PARTNER','PARTNER2','MANAGER','MANAGER2','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace(/\d/,'')};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await db.exec('alter table erp_private.projects disable trigger projects_guard;alter table erp_private.projects disable trigger entity_activation');
 await db.exec('alter table erp_private.audit_files disable trigger planning_guard;alter table erp_private.audit_files disable trigger lead_guard;alter table erp_private.audit_files disable trigger report_guard;alter table erp_private.audit_files disable trigger analytics_guard');
 const M=actors.MANAGER.staff_id,FY=new Date().getFullYear()-1;
 const A=id(),B=id(),M2=actors.MANAGER2.staff_id;
 const act=(role,p)=>as(role,a=>acceptancePackAction(tx,a,p));
 const sql=(q,v=[])=>db.query(q,v).then(r=>r.rows);
 const mk=async(c,name,subtype='Private Limited Company')=>{ // owned by the Supervisor who prepares the pack
  await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,legal_entity_type,legal_structure,legal_subtype,entity_evidence,year_end_month,year_end_day) values(${c},${name},${actors.SUPERVISOR.staff_id},'Limited company','Limited Company',${subtype},'Fictional verified incorporation',6,30)`;
  await tx`update erp_private.clients set is_uat_fixture=true where client_id=${c}`;
  await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;
 };
 await mk(A,'UAT FICTIONAL ACCEPT ALPHA LIMITED',null);await mk(B,'UAT FICTIONAL ACCEPT BETA LIMITED');
 await tx`insert into erp_private.staff_capabilities(staff_id,capability) values(${M2},'MLRO')`;
 const submit=(role,c,note='Fictional: prepared from the KYC file')=>act(role,{action:'client_setup_acceptance_submit',client_id:c,note});
 const decide=(role,pack,decision,note='')=>act(role,{action:'client_setup_acceptance_decide',pack_id:pack,decision,note});
 const read=(role,c)=>act(role,{action:'client_setup_acceptance_read',client_id:c});
 const queue=role=>act(role,{action:'client_setup_acceptance_queue'});
 const quietly=async fn=>{await db.exec('set session_replication_role=replica');try{await fn();}finally{await db.exec('set session_replication_role=origin');}};
 const aml=(c,decision)=>quietly(()=>db.query(`insert into erp_private.client_aml_profiles(client_id,stage,decision,risk_rating,decided_by,decided_at,next_review) values($1,$2,$3,'Low',$4,now(),current_date+365) on conflict(client_id) do update set stage=excluded.stage,decision=excluded.decision,decided_by=excluded.decided_by,decided_at=excluded.decided_at`,[c,decision?'Decided':'Staff review',decision,M2]));

 // 1. Submission needs the facts that decide the pack; KYC with no PEP status cannot be submitted.
 await assert.rejects(()=>submit('SUPERVISOR',A),/PEP status recorded/);
 await tx`insert into erp_private.client_compliance(client_id,entity_type,risk_rating,pep_status,conflict_checked,last_edited_by) values(${A},'Company','Low','Not a PEP',true,${M})`;
 await assert.rejects(()=>act('INTERN',{action:'client_setup_acceptance_queue'}),/Interns/);
 const v1=await submit('SUPERVISOR',A);assert.equal(v1.version,1);
 await assert.rejects(()=>submit('SUPERVISOR',A),/already waiting/);
 let st=await read('MANAGER',A);assert.equal(st.pack.status,'Pending Manager');assert.equal(st.stale,false);assert.equal(st.next_step,'Manager');assert.equal(st.can_decide,true);
 assert.equal((await read('SUPERVISOR',A)).can_decide,false,'the preparer cannot decide');
 assert.ok(st.checks.some(c=>c.code==='identity'&&c.ok===true),'legal identity is complete without a subcategory');
 assert.ok(st.checks.some(c=>c.code==='kyc'&&c.ok===false),'unverified KYC is shown, not hidden');
 // 2. Manager step: not the preparer, not an Assistant. Returning needs a reason.
 await assert.rejects(()=>decide('SUPERVISOR',v1.pack_id,'Approved'),/first review|prepared this pack/);
 await assert.rejects(()=>decide('MANAGER',v1.pack_id,'Returned','short'),/at least 10/);
 await assert.rejects(()=>decide('MANAGER',v1.pack_id,'Not applicable','Fictional reason that is long enough'),/Only the MLRO/);
 await decide('MANAGER',v1.pack_id,'Approved','Fictional: checked identity and ownership');
 assert.equal((await read('MANAGER',A)).pack.status,'Pending MLRO');
 // 3. MLRO step: an ordinary Manager is refused; the MLRO needs a decided AML profile to approve, or records Not applicable with a reason.
 await assert.rejects(()=>decide('MANAGER2',v1.pack_id,'Approved'),/AML profile has not been decided/);
 await assert.rejects(()=>decide('MANAGER2',v1.pack_id,'Not applicable','too short'),/at least 20/);
 await assert.rejects(()=>decide('MANAGER',v1.pack_id,'Approved'),/different person|Only the MLRO/);
 await decide('MANAGER2',v1.pack_id,'Not applicable','Fictional: no statutory POCAMLA branch applies to this client');
 assert.equal((await read('PARTNER',A)).pack.status,'Pending Partner');
 // 4. Partner gives the final decision. Managers cannot. Acceptance does not activate anything.
 await assert.rejects(()=>decide('MANAGER2',v1.pack_id,'Approved'),/Only a Partner|different person/);
 const projectsBefore=(await sql('select count(*)::int n from erp_private.projects'))[0].n;
 const fin=await decide('PARTNER',v1.pack_id,'Approved','Fictional: accepted on the reviewed version');
 assert.equal(fin.status,'Accepted');assert.equal(fin.dual_hat,false);
 assert.equal((await sql('select count(*)::int n from erp_private.projects'))[0].n,projectsBefore);
 st=await read('PARTNER',A);assert.equal(st.pack.status,'Accepted');assert.deepEqual(st.steps.map(s=>s.step+':'+s.decision),['Manager:Approved','MLRO:Not applicable','Partner:Approved']);
 // 5. A change to what was approved makes it stale. The old approval stays in history; nothing more can be decided on it.
 await tx`update erp_private.client_compliance set risk_rating='High' where client_id=${A}`;
 st=await read('PARTNER',A);assert.equal(st.stale,true);assert.equal(st.pack.status,'Accepted');
 assert.equal((await queue('PARTNER')).counts.Stale,1);
 const v2=await submit('SUPERVISOR',A);assert.equal(v2.version,2);
 assert.equal((await sql('select status from erp_private.client_acceptance_packs where pack_id=$1',[v1.pack_id]))[0].status,'Accepted','history is kept');
 await decide('MANAGER',v2.pack_id,'Approved','Fictional: high risk reviewed');
 await tx`update erp_private.client_compliance set pep_status='PEP' where client_id=${A}`;
 await assert.rejects(()=>decide('MANAGER2',v2.pack_id,'Not applicable','Fictional reason that is long enough to count'),/changed after this pack was submitted/);
 assert.equal((await read('MANAGER2',A)).can_decide,false);
 // 6. The MLRO can approve once the AML profile is decided; declining needs a reason and ends the pack.
 const v3=await submit('SUPERVISOR',A);assert.equal(v3.version,3);
 await decide('MANAGER',v3.pack_id,'Approved');
 await aml(A,'Accept');
 await assert.rejects(()=>decide('MANAGER2',v3.pack_id,'Declined','too short'),/at least 20/);
 const dec=await decide('MANAGER2',v3.pack_id,'Declined','Fictional: politically exposed owner and no source of wealth shown');
 assert.equal(dec.status,'Declined');
 // 7. Records are insert-only.
 await assert.rejects(()=>sql(`update erp_private.client_acceptance_steps set note='x'`),/never edited/);
 await assert.rejects(()=>sql(`update erp_private.client_acceptance_packs set content_digest='x'`),/never edited/);
 await assert.rejects(()=>sql(`delete from erp_private.client_acceptance_packs`),/archived, not deleted|never/);
 // 8. The only active Partner may give every step, and each is a separate recorded action labelled dual-hat. A second Partner ends that.
 await quietly(()=>db.query(`update erp_private.staff_members set access_status='Inactive' where staff_id=$1`,[actors.PARTNER2.staff_id]));
 await tx`insert into erp_private.client_compliance(client_id,entity_type,risk_rating,pep_status,conflict_checked,last_edited_by) values(${B},'Company','Low','Not a PEP',true,${M})`;
 await aml(B,'Accept');
 const b1=await submit('PARTNER',B);
 assert.equal((await read('PARTNER',B)).can_decide,true);
 const s1=await decide('PARTNER',b1.pack_id,'Approved','Fictional: sole Partner review');
 const s2=await decide('PARTNER',b1.pack_id,'Approved');
 const s3=await decide('PARTNER',b1.pack_id,'Approved','Fictional: sole Partner decision');
 assert.deepEqual([s1.dual_hat,s2.dual_hat,s3.dual_hat],[true,true,true]);assert.equal(s3.status,'Accepted');
 const rows=await sql('select step,dual_hat from erp_private.client_acceptance_steps where pack_id=$1 order by occurred_at',[b1.pack_id]);
 assert.equal(rows.length,3,'three separate recorded actions, not one');
 // 9. The queue counts and the waiting list.
 const q=await queue('MANAGER');assert.equal(q.counts.Accepted,1);assert.equal(q.waiting.length,0);
});
