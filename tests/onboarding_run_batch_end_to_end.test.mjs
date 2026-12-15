import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
globalThis.Deno=globalThis.Deno||{env:{get:()=>''}};
const {bulkSetupAction}=await import('../supabase/functions/staff-workspace-v12/bulk-setup-actions.ts');
const {improvementAction}=await import('../supabase/functions/staff-workspace-v12/improvement-actions.ts');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
let sp=0;tx.savepoint=async fn=>{const n='sp'+(++sp);await db.exec('savepoint '+n);try{const r=await fn(tx);await db.exec('release savepoint '+n);return r;}catch(e){await db.exec('rollback to savepoint '+n);await db.exec('release savepoint '+n);throw e;}};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const bs=(role,p)=>as(role,a=>bulkSetupAction(tx,a,p));
test('run onboarding: each client gets only the preparing step it is at; deciders keep their steps',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'BLKQA','Fictional bulk firm')`;
 for(const role of ['PARTNER','PARTNER2','MANAGER','SUPERVISOR','ASSISTANT','INTERN']){const cat=role.replace('2','');const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:cat};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${cat},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 const [A,B,C]=[id(),id(),id()];
 for(const [c,name] of [[A,'UAT FICTIONAL CHART ALPHA LIMITED'],[B,'UAT FICTIONAL CHART BETA LIMITED'],[C,'UAT FICTIONAL CHART GAMMA LIMITED']]){
  await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,legal_entity_type,legal_structure,legal_subtype,entity_evidence,year_end_month,year_end_day) values(${c},${name},${actors.MANAGER.staff_id},'Limited company','Limited Company','Private Limited Company','Fictional verified incorporation',12,31)`;
  await tx`update erp_private.clients set is_uat_fixture=true where client_id=${c}`;
  await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;
 }
 const rows=[A,B,C].map(c=>({client_id:c}));
 const run={operation:'ONBOARD_RUN',source_kind:'BRS',source_note:'',effective_from:'2026-01-01',note:'',rows};
 // A meets the minimum and has not been sent. B has sections waiting for a decision. C has approved sections but no approved activity for a chart.
 await tx`insert into erp_private.beneficial_owners(client_id,full_name,identity_reference,ownership_percentage,control_basis,created_by) values(${A},'Fictional Owner','Not recorded: identity document not yet sighted',100,'Director',${actors.MANAGER.staff_id})`;
 await tx`insert into erp_private.client_contacts(client_id,full_name,email_address,role_in_decision) values(${A},'Alpha Contact','alpha@example.test','Decision Maker'),(${B},'Beta Contact','beta@example.test','Decision Maker'),(${C},'Gamma Contact','gamma@example.test','Decision Maker')`;
 await tx`insert into erp_private.client_field_facts(client_id,field_key,value,source_kind,recorded_by) values(${A},'registration_number','CPR/2015/123456','Client statement',${actors.MANAGER.staff_id})`;
 await db.exec('set session_replication_role=replica');
 for(const code of ['identity','registration','ownership','contacts']){
  await tx`insert into erp_private.client_setup_sections(client_id,section_code,status,content_digest,approved_digest,submitted_by) values(${B},${code},'Pending Review','d',null,${actors.MANAGER.staff_id})`;
  await tx`insert into erp_private.client_setup_sections(client_id,section_code,status,content_digest,approved_digest,submitted_by,reviewed_by) values(${C},${code},'Approved','d','d',${actors.MANAGER.staff_id},${actors.PARTNER.staff_id})`;
 }
 await db.exec('set session_replication_role=origin');
 await assert.rejects(()=>bs('ASSISTANT',{action:'bulk_setup_preview',...run}),/Manager or Partner/);
 await assert.rejects(()=>bs('MANAGER',{action:'bulk_setup_preview',...run,source_kind:'Hearsay'}),/BRS, KRA/);
 await assert.rejects(()=>bs('MANAGER',{action:'bulk_setup_preview',...run,effective_from:''}),/date the charts apply from/);
 const pv=await bs('MANAGER',{action:'bulk_setup_preview',...run});
 assert.equal(pv.summary.ready,1,JSON.stringify(pv.summary));
 const why=Object.fromEntries(pv.summary.exceptions.map(x=>[x.client_label.match(/ALPHA|BETA|GAMMA/)[0],x.reason]));
 assert.match(why.BETA,/waiting for a Manager or Partner to approve/);
 assert.ok(why.GAMMA&&!/waiting/.test(why.GAMMA),'a client at the chart step is tried for a chart and told why it cannot have one: '+why.GAMMA);
 assert.equal((await db.query(`select count(*)::int n from erp_private.client_setup_sections where client_id=$1`,[A])).rows[0].n,0,'a preview sends nothing');
 await assert.rejects(()=>bs('MANAGER',{action:'bulk_setup_apply',...run}),/confirm/i);
 const ap=await bs('MANAGER',{action:'bulk_setup_apply',confirm:true,...run});
 assert.equal(ap.summary.applied,1);
 const a=(await db.query(`select status from erp_private.client_setup_sections where client_id=$1`,[A])).rows;
 assert.ok(a.length>=4&&a.every(r=>r.status==='Pending Review'),'A was sent for approval and not approved');
 const b=(await db.query(`select distinct status from erp_private.client_setup_sections where client_id=$1`,[B])).rows.map(r=>r.status);assert.deepEqual(b,['Pending Review'],'B was not touched');
 assert.equal((await db.query(`select count(*)::int n from erp_private.client_chart_versions`)).rows[0].n,0,'no chart was made for a client that has no approved activity');
 // A second run: A is now waiting for approval, so nothing more is done for it.
 const again=await bs('MANAGER',{action:'bulk_setup_preview',...run});assert.equal(again.summary.ready,0);
 assert.equal((await db.query(`select count(*)::int n from erp_private.bulk_setup_runs where operation='ONBOARD_RUN'`)).rows[0].n,1);
 await t.test('rules prepare a sourced activity and draft chart without claiming a compliance decision',async()=>{
  globalThis.Deno={env:{get:key=>key==='PCL_READINESS_EXCLUDED_CLIENT_IDS'?A:undefined}};
  await tx`update erp_private.clients set is_uat_fixture=false,record_status='Existing' where client_id in (${B},${C})`;
  await db.exec('set session_replication_role=replica');
  for(const client of [B,C])await tx`insert into erp_private.client_field_facts(client_id,field_key,value,source_kind,source_reference,status,recorded_by,verified_by,verified_at,verification_note)
   values(${client},'business_details','Retail trade','Prior record','Fictional verified activity ref','Verified',${actors.MANAGER.staff_id},${actors.PARTNER.staff_id},now(),'Fictional evidence checked')`;
  await db.exec('set session_replication_role=origin');
  await tx`insert into erp_private.client_activities(client_id,activity_code,pack_code,activity_name,income_stream,effective_from,evidence,created_by)
   values(${B},'hsp','Hospitality','Hospitality','Business','2026-01-01','Fictional earlier import',${actors.MANAGER.staff_id})`;
  const request={...run,rule_based:true};
  const pv=await bs('MANAGER',{action:'bulk_setup_preview',...request});
  assert.equal(pv.summary.ready,1,JSON.stringify(pv.results));
  assert.match(pv.results.find(r=>r.client_id===A).reason,/protection list/);
  assert.match(pv.results.find(r=>r.client_id===B).reason,/approved activity disagree/);
  assert.match(pv.results.find(r=>r.client_id===C).note,/Fictional verified activity ref/);
  assert.equal((await tx`select change_id from erp_private.client_setup_change_sets where client_id=${C}`).length,0);
  const applied=await bs('MANAGER',{action:'bulk_setup_apply',confirm:true,...request});
  assert.equal(applied.summary.applied,1);
  const changes=await tx`select change_id,status,revision from erp_private.client_setup_change_sets where client_id=${C}`;
  assert.equal(changes.length,1);assert.equal(changes[0].status,'Pending review');
  assert.equal((await tx`select activity_id from erp_private.client_activities where client_id=${C}`).length,0);
  const duplicate=await bs('MANAGER',{action:'bulk_setup_preview',...request});
  assert.match(duplicate.results.find(r=>r.client_id===C).reason,/already waiting for independent review/);
  await as('PARTNER',a=>improvementAction(tx,a,{action:'v3_activities_review',client_id:C,change_id:changes[0].change_id,revision:String(changes[0].revision),status:'Approved',review_note:'Fictional source checked',confirm_apply:true}));
  const chart=await bs('MANAGER',{action:'bulk_setup_apply',confirm:true,...request});
  assert.equal(chart.summary.applied,1,JSON.stringify(chart.results));
  assert.deepEqual((await tx`select status from erp_private.client_chart_versions where client_id=${C}`).map(r=>r.status),['Draft']);
  assert.equal((await tx`select verified_by from erp_private.client_compliance where client_id=${C} and verified_by is not null`).length,0);
  assert.equal((await tx`select decided_at from erp_private.client_aml_profiles where client_id=${C} and decided_at is not null`).length,0);
 });
});
