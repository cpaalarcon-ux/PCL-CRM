import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {setupReviewEvidenceAction} from '../supabase/functions/staff-workspace-v12/setup-review-evidence-actions.mjs';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
globalThis.Deno=globalThis.Deno||{env:{get:()=>''}};
const {clientSetupReviewAction}=await import('../supabase/functions/staff-workspace-v12/client-setup-review-actions.ts');
const root=path.resolve(import.meta.dirname,'..');
test('approval evidence is a scoped, append-only register, never a second approval',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 const id=()=>crypto.randomUUID(),F=id(),F2=id(),C=id(),C2=id(),E2=id(),actors={};
 const tx=async(parts,...v)=>(await db.query(parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),''),v)).rows;
 tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
 async function as(role,fn){const a=actors[role];await db.exec('begin');try{
  await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');
  const r=await fn(a);await db.exec('commit');return r;
 }catch(e){await db.exec('rollback');throw e;}}
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'EVIDQA','Fictional evidence firm'),(${F2},'EVIDQB','Different fictional firm')`;
 for(const [role,cat,f] of [['PARTNER','PARTNER',F],['MANAGER','MANAGER',F],['ASSISTANT','ASSISTANT',F],['SUPERVISOR','SUPERVISOR',F],['INTERN','INTERN',F],['OTHER','MANAGER',F2]]){
  const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:cat};
  await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${cat},'Permanent','2030-12-31','Active',now()-interval '1 day')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;
  await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${f},'Assigned')`;
 }
 await tx`insert into erp_private.clients(client_id,company_name,kra_pin,primary_sector,branch_location,legal_entity_type,entity_evidence,year_end_month,year_end_day,owner_staff_id) values
  (${C},'FICTIONAL EVIDENCE TEST LIMITED','P051000029C','Wholesale & Retail','Nairobi','Limited company','Fictional registration reference',12,31,${actors.MANAGER.staff_id}),
  (${C2},'OTHER FICTIONAL LIMITED','P051000030D','Wholesale & Retail','Nairobi','Limited company','Fictional registration reference',12,31,${actors.OTHER.staff_id})`;
 await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F}),(${C2},${F2})`;
 // The unrelated evidence ID may never be linked to the first client.
 await tx`insert into erp_private.client_kyc_evidence(evidence_id,client_id,document_type,evidence_form,covered_items,document_reference,evidence_date,physical_location,copy_type,sighted_by,sighted_at,recorded_by)
  values(${E2},${C2},'REGISTRATION_IDENTITY','physical',array['REGISTRATION_IDENTITY'],'FICTIONAL-OTHER-REG',current_date,'Fictional permanent file','Certified copy',${actors.OTHER.staff_id},current_date,${actors.OTHER.staff_id})`;
 const rv=(role,p)=>as(role,a=>clientSetupReviewAction(tx,a,{client_id:C,...p}));
 const ev=(role,p)=>as(role,a=>setupReviewEvidenceAction(tx,a,p));
 await rv('MANAGER',{action:'client_setup_section_submit',sections:[{section_code:'identity',source_kind:'Permanent file'},{section_code:'registration',source_kind:'BRS'},{section_code:'year_end',source_kind:'KRA'}]});
 await rv('PARTNER',{action:'client_setup_section_decide',decisions:[{section_code:'identity',outcome:'Approved',note:''}]});
 await tx`update erp_private.clients set year_end_month=6,year_end_day=30 where client_id=${C}`;
 const today=(await tx`select (now() at time zone 'Africa/Nairobi')::date::text d`)[0].d;
 const cand=await ev('PARTNER',{action:'client_setup_evidence_candidates',client_id:C});
 const row=(code,basis,note,evidence=[])=>{const r=cand.candidates.find(x=>x.section_code===code);return {
  section_id:r.section_id,event_id:r.event_id,expected_revision:r.expected_revision,expected_section_digest:r.expected_section_digest,outcome:r.outcome,basis,note,evidence,expected_kyc_revision:r.outcome==='edited_excluded'?null:cand.kyc?.revision??null};};
 const approved=row('identity','reviewer_source_statement','Fictional source reference was checked; not a claim of personal physical sighting.');
 const held=row('registration','insufficient_evidence','Missing independently verified registration information.');
 const excluded=row('year_end','excluded_no_review','Edited since submission; no review of the changed information.');
 const batch={schema_version:1,batch_ref:'QA-EVIDENCE-01',review_date:today,source_ref:'Fictional working paper',rows:[approved,held,excluded]};
 const state=async()=>({sections:await tx`select * from erp_private.client_setup_sections where client_id=${C} order by section_id`,events:await tx`select * from erp_private.client_setup_section_events where client_id=${C} order by event_id`});
 const counts=async()=>Number((await tx`select count(*)::int n from erp_private.client_setup_review_evidence`)[0].n);
 const prior=await state();
 const preview=await ev('PARTNER',{action:'client_setup_evidence_preview',batch});
 assert.equal(preview.new_count,3);assert.equal(await counts(),0);assert.equal(preview.rows.length,3);
 await assert.rejects(()=>ev('ASSISTANT',{action:'client_setup_evidence_list'}),/Manager or Partner/);
 await assert.rejects(()=>ev('SUPERVISOR',{action:'client_setup_evidence_list'}),/Manager or Partner/);
 await assert.rejects(()=>ev('INTERN',{action:'client_setup_evidence_list'}),/Manager or Partner/);
 await assert.rejects(()=>ev('OTHER',{action:'client_setup_evidence_candidates',client_id:C}),/unavailable/);
 await assert.rejects(()=>ev('MANAGER',{action:'client_setup_evidence_preview',batch:{...batch,rows:[approved]}}),/only their own approval/);
 await assert.rejects(()=>ev('PARTNER',{action:'client_setup_evidence_record',batch}),/Preview and confirm/);
 const stale={...held,expected_section_digest:'0'.repeat(32)};
 await assert.rejects(()=>ev('PARTNER',{action:'client_setup_evidence_record',batch:{...batch,rows:[approved,stale]},confirmed:true}),/Section contents changed/);
 assert.equal(await counts(),0,'a bad second row rolls the entire insert back');
 const foreign={...approved,evidence:[{evidence_id:E2,revision:'1'}]};
 await assert.rejects(()=>ev('PARTNER',{action:'client_setup_evidence_preview',batch:{...batch,rows:[foreign]}}),/another client|missing|changed/);
 const invalidKyc={...approved,basis:'verified_existing_records',evidence:[{evidence_id:E2,revision:'1'}]};
 await assert.rejects(()=>ev('PARTNER',{action:'client_setup_evidence_preview',batch:{...batch,rows:[invalidKyc]}}),/verified|reference|changed/);
 const done=await ev('PARTNER',{action:'client_setup_evidence_record',batch,confirmed:true});
 assert.equal(done.new_count,3);assert.equal(await counts(),3);
 assert.deepEqual(await state(),prior,'original section states, content, revisions and audit events are byte-for-content identical');
 assert.equal((await ev('OTHER',{action:'client_setup_evidence_list'})).rows.length,0,'another firm cannot see evidence');
 const list=await ev('PARTNER',{action:'client_setup_evidence_list',batch_ref:batch.batch_ref});
 assert.equal(list.rows.length,3);assert.equal(list.rows.find(r=>r.outcome==='approval_documented').event_id,approved.event_id);
 assert.equal(list.rows.find(r=>r.outcome==='edited_excluded').snapshot.evidence.length,0);
 const retry=await ev('PARTNER',{action:'client_setup_evidence_record',batch,confirmed:true});assert.equal(retry.new_count,0);assert.equal(retry.existing_count,3);
 await assert.rejects(()=>ev('PARTNER',{action:'client_setup_evidence_record',batch:{...batch,rows:[{...approved,note:'A different statement about the same event.'}]},confirmed:true}),/different evidence/);
 await assert.rejects(()=>as('PARTNER',()=>tx`update erp_private.client_setup_review_evidence set note='tampered'`),/permission denied|never edited/);
 await assert.rejects(()=>as('PARTNER',()=>tx`delete from erp_private.client_setup_review_evidence`),/permission denied|delete/);
 assert.equal(await counts(),3);assert.deepEqual(await state(),prior);
 // The verified-records basis: accepted only while the KYC record and the physical-file reference really support it.
 const P1=id();
 await tx`insert into erp_private.client_kyc_evidence(evidence_id,client_id,document_type,evidence_form,covered_items,document_reference,evidence_date,physical_location,copy_type,sighted_by,sighted_at,recorded_by)
  values(${P1},${C},'REGISTRATION_IDENTITY','physical',array['REGISTRATION_IDENTITY'],'FICTIONAL-REG-01',${today}::date,'Fictional permanent file','Certified copy',${actors.MANAGER.staff_id},${today}::date,${actors.MANAGER.staff_id})`;
 const kycRev=async()=>(await tx`select revision::text r from erp_private.client_compliance where client_id=${C}`)[0].r;
 const proofRev=async()=>(await tx`select revision::text r from erp_private.client_kyc_evidence where evidence_id=${P1}`)[0].r;
 // The guards on the KYC record are not under test here, so the fixture is written with triggers off.
 const kyc=async fields=>{await db.exec('set session_replication_role=replica');try{await db.exec(`update erp_private.client_compliance set ${fields},revision=revision+1 where client_id='${C}'`);}finally{await db.exec('set session_replication_role=origin');}};
 await tx`insert into erp_private.client_compliance(client_id,entity_type) values(${C},'Company') on conflict(client_id) do nothing`;
 const good=`verified_by='${actors.PARTNER.staff_id}',verified_at=now(),review_due='${today}'::date+365,risk_rating='Low',is_pep=false,conflict_checked=true,edd_approved_at=null,updated_at=now()`;
 const verified=async()=>({...batch,batch_ref:'QA-EVIDENCE-02',rows:[{...approved,basis:'verified_existing_records',note:'Fictional KYC record and certified file reference agree with the approved identity.',evidence:[{evidence_id:P1,revision:await proofRev()}],expected_kyc_revision:await kycRev()}]});
 const refused=async(fields,why)=>{await kyc(good);await kyc(fields);await assert.rejects(async()=>ev('PARTNER',{action:'client_setup_evidence_preview',batch:await verified()}),/do not establish current independent KYC/,why);};
 await refused('verified_by=null,verified_at=null','not verified');
 await refused(`verified_by='${actors.MANAGER.staff_id}'`,'verified by the person who submitted the section');
 await refused(`review_due='${today}'::date-1`,'KYC review overdue');
 await refused('conflict_checked=false','conflict check missing');
 await refused('is_pep=true','PEP without enhanced due diligence approval');
 await refused("risk_rating='High'",'high risk without enhanced due diligence approval');
 await kyc(good);
 const current=await verified();
 await assert.rejects(()=>ev('PARTNER',{action:'client_setup_evidence_preview',batch:{...current,rows:[{...current.rows[0],expected_kyc_revision:'999'}]}}),/KYC record changed/);
 assert.equal((await ev('PARTNER',{action:'client_setup_evidence_preview',batch:current})).new_count,1);assert.equal(await counts(),3);
 const rec=await ev('PARTNER',{action:'client_setup_evidence_record',batch:current,confirmed:true});
 assert.equal(rec.new_count,1);assert.equal(rec.rows[0].snapshot.evidence[0].document_reference,'FICTIONAL-REG-01');assert.equal(rec.rows[0].snapshot.kyc.verified_by_name,'Fictional PARTNER');
 assert.equal(await counts(),4);assert.deepEqual(await state(),prior,'recording verified evidence leaves the approval and its events unchanged');
});
