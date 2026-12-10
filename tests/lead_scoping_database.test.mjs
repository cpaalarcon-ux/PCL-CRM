// Leads are open to Assistants and Supervisors; converting a lead stays with Managers and Partners.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8'),fx='supabase/functions/staff-workspace-v12/';
import {defaultStaffAreas} from '../staff-access-control.mjs';
import {defaultActionRights} from '../staff-action-rights.mjs';
const id=()=>crypto.randomUUID(),db=new PGlite(),actors={},F=id();
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
test('Lead scoping: saved, checked, and conversion carries only an unverified registration number',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'AUDB','Fictional audit adjustments firm')`;
 for(const role of ['PARTNER','PARTNER2','MANAGER','MANAGER2','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace(/\d/,'')};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}

 const {leadAction}=await import('../supabase/functions/staff-workspace-v12/lead-actions.ts');
 const {suiteAction}=await import('../supabase/functions/staff-workspace-v12/suite-actions.ts');
 tx.array=x=>'{'+x.map(v=>'"'+String(v).replace(/"/g,'\\"')+'"').join(',')+'}';tx.json=x=>JSON.stringify(x);
 const [svc]=await tx`select service_code from erp_private.services limit 1`;
 await tx`insert into erp_private.sectors(name) values('Retail') on conflict do nothing`;
 const base={action:'lead_save',request_id:id(),firm_id:F,company_name:'Fictional Scoping Ltd',primary_sector:'Retail',branch_location:'Nairobi',service_code:svc.service_code,lead_source:'Referral',contact_name:'Fictional Contact',email:'contact@example.invalid'};
 const saved=(await as('PARTNER',a=>leadAction(tx,a,{...base,expected_year_end:'6',entity_type:'Private company',registration_number:'pvt-ab12cd',directors:'Jane Doe\nJohn Roe',activity_code:'WHL',engagement_scope:'Monthly VAT and PAYE',proposed_fee:'45000',fee_frequency:'MONTHLY'})));
 const row=(await tx`select * from erp_private.leads where lead_id=${saved.lead_id}`)[0];
 assert.equal(row.expected_year_end,6);assert.equal(row.registration_number,'PVT-AB12CD');assert.deepEqual(row.directors,['Jane Doe','John Roe']);assert.equal(row.activity_code,'WHL');assert.equal(row.fee_frequency,'MONTHLY');assert.equal(String(row.proposed_fee),'45000.00');
 await assert.rejects(()=>as('PARTNER',a=>leadAction(tx,a,{...base,request_id:id(),company_name:'Fictional Bad Code Ltd',activity_code:'ZZZ'})),/not one of the firm/);
 await assert.rejects(()=>as('PARTNER',a=>leadAction(tx,a,{...base,request_id:id(),company_name:'Fictional Fee Ltd',proposed_fee:'100'})),/monthly, quarterly or annual/);
 const plain=await as('PARTNER',a=>leadAction(tx,a,{...base,request_id:id(),company_name:'Fictional Plain Ltd'}));
 assert.equal((await tx`select activity_code,directors from erp_private.leads where lead_id=${plain.lead_id}`)[0].activity_code,null);
 const rev=(await tx`select revision from erp_private.leads where lead_id=${saved.lead_id}`)[0].revision;
 await as('PARTNER',a=>leadAction(tx,a,{...base,lead_id:saved.lead_id,revision:rev,expected_year_end:'',activity_code:'CON',registration_number:'PVT-AB12CD'}));
 assert.equal((await tx`select expected_year_end,activity_code from erp_private.leads where lead_id=${saved.lead_id}`)[0].activity_code,'CON');
 const lead2=(await tx`select revision from erp_private.leads where lead_id=${saved.lead_id}`)[0].revision;
 const done=await as('PARTNER',a=>leadAction(tx,a,{action:'lead_convert',lead_id:saved.lead_id,revision:lead2}));
 const facts=await tx`select field_key,value,source_kind,status,source_reference from erp_private.client_field_facts where client_id=${done.client_id}`;
 assert.deepEqual(facts.map(f=>[f.field_key,f.value,f.source_kind,f.status]),[['registration_number','PVT-AB12CD','Client statement','Recorded']]);
 assert.match(facts[0].source_reference,/^Lead /);
 assert.equal((await tx`select count(*)::int n from erp_private.client_field_facts where field_key='year_end'`)[0].n,0,'the year end is never carried as a fact');

 const partner=actors.PARTNER.staff_id,manager=actors.MANAGER.staff_id,assistant=actors.ASSISTANT.staff_id,pid=id(),cid=done.client_id,letterId=id();
 await tx`update erp_private.client_contacts set deleted_at=now() where client_id=${cid}`;
 const [{revision:convertedRevision}]=await tx`select revision from erp_private.leads where lead_id=${saved.lead_id}`;
 await as('PARTNER',a=>leadAction(tx,a,{...base,lead_id:saved.lead_id,revision:convertedRevision,
  engagement_scope:'2026 statutory audit',expected_year_end:'12',year_end_day:'31',kyc_references:'PF-FICTIONAL-01'}));
 const [{revision:linkedRevision}]=await tx`select revision from erp_private.leads where lead_id=${saved.lead_id}`;
 const promotion={lead_id:saved.lead_id,revision:linkedRevision};
 const preview=options=>as('PARTNER',a=>leadAction(tx,a,{action:'lead_promotion_preview',...promotion,...options}));
 let result=await preview();
 assert.equal(result.checks.find(c=>c.label.includes('acceptance')).ok,false);
 assert.equal(result.rows.find(c=>c.key==='year_end').value,'31/12');
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id)
  values(${pid},${cid},${F},'Fictional draft',${svc.service_code},${partner})`;
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job)
  values(${pid},${assistant},${F},'ASSISTANT'),(${pid},${manager},${F},'MANAGER')`;
 await tx`insert into erp_private.project_schedules(project_id,frequency,pack,starts_on,ends_on,effective_from,assigned_to,reviewer_id)
  values(${pid},'Once-off','General','2026-01-01','2026-12-31','2026-01-01',${assistant},${manager})`;
 await tx`insert into erp_private.client_acceptance_packs(client_id,version,status,snapshot,content_digest,prepared_by)
  values(${cid},1,'Accepted',erp_private.acceptance_snapshot(${cid}),erp_private.acceptance_digest(${cid}),${manager})`;
 result=await preview({project_id:pid});
 assert.equal(result.checks.find(c=>c.label.includes('signed letter')).ok,false);
 await tx`insert into erp_private.client_letter_records(record_id,client_id,reference,signed_on,recorded_by,confirmed_by,confirmed_at)
  values(${letterId},${cid},'PF-FICTIONAL-EL-01',current_date,${manager},${partner},now())`;
 const fields={...promotion,action:'lead_promotion_confirm',project_id:pid,letter_id:letterId,letter_covers_scope:true,
  references:{scope:'PF-FICTIONAL-EL-01',kyc:'PF-FICTIONAL-01',contacts:'PF-CLIENT-CONFIRMATION'}};
 const confirm=options=>as('PARTNER',a=>leadAction(tx,a,{...fields,...options},input=>suiteAction(tx,a,input)));
 await assert.rejects(()=>as('ASSISTANT',a=>leadAction(tx,a,fields)),/Partner or Manager/);
 await assert.rejects(()=>confirm({preview_token:result.preview_token}),/changed/);
 result=await preview({project_id:pid});
 assert.ok(result.checks.every(c=>c.ok));
 await assert.rejects(()=>confirm({preview_token:result.preview_token,references:{scope:'PF-FICTIONAL-EL-01',unknown:'X'}}),/supporting reference/);
 const first=await confirm({preview_token:result.preview_token});
 assert.deepEqual(await confirm({preview_token:result.preview_token}),first);
 for(const key of [{client_id:cid},{project_id:pid}]){
  const shared=await as('PARTNER',a=>leadAction(tx,a,{action:'lead_intake_read',...key}));
  assert.equal(shared.handoffs[0].handoff_id,first.handoff.handoff_id);
  assert.deepEqual(shared.handoffs[0].confirmed_details.rows.map(row=>row.key),['contacts','kyc','scope']);
 }
 assert.equal((await tx`select status from erp_private.projects where project_id=${pid}`)[0].status,'Draft');
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where table_name='lead_intake_handoffs' and record_key=${first.handoff.handoff_id}`)[0].n,1);
 assert.deepEqual(await tx`select full_name,email_address from erp_private.client_contacts where client_id=${cid} and deleted_at is null`,
  [{full_name:'Fictional Contact',email_address:'contact@example.invalid'}]);

 const archive={action:'lead_archive',lead_id:saved.lead_id};
 await assert.rejects(()=>as('ASSISTANT',a=>leadAction(tx,a,archive)),/Partner or Manager/);
 const tasksBefore=(await tx`select count(*)::int n from erp_private.tasks where project_id=${pid}`)[0].n;
 await assert.rejects(()=>as('MANAGER',a=>leadAction(tx,a,archive)),/not available to your account/);
 const archived=await as('PARTNER',a=>leadAction(tx,a,archive));
 assert.ok(archived.archived_at);
 assert.deepEqual(await as('PARTNER',a=>leadAction(tx,a,archive)),archived);
 const [stored]=await tx`select stage,client_id,deleted_at from erp_private.leads where lead_id=${saved.lead_id}`;
 assert.deepEqual(stored,{stage:'Converted',client_id:cid,deleted_at:null});
 assert.deepEqual(await preview({project_id:pid}),{handoff:first.handoff});
 const [{n:archiveEvents}]=await tx`select count(*)::int n from erp_private.audit_events where table_name='lead_archives' and record_key=${saved.lead_id} and action='INSERT'`;
 assert.equal(archiveEvents,1);
 assert.deepEqual(await tx`select handoff_id,letter_record_id from erp_private.lead_intake_handoffs where lead_id=${saved.lead_id}`,[{handoff_id:first.handoff.handoff_id,letter_record_id:letterId}]);
 assert.equal((await tx`select status from erp_private.projects where project_id=${pid}`)[0].status,'Draft');
 assert.equal((await tx`select count(*)::int n from erp_private.tasks where project_id=${pid}`)[0].n,tasksBefore);

 const publicLead={...base,request_id:id(),company_name:'Fictional Public Opportunity',email:'tender@example.invalid',lead_source:'Tender',public_source_url:'https://public.example.org/awards?utm_source=test',public_source_reference:'Award 42',public_source_seen_on:'2026-01-01'};
 const inbox=await as('MANAGER',a=>leadAction(tx,a,publicLead));
 await assert.rejects(()=>as('PARTNER',a=>leadAction(tx,a,{action:'lead_archive',lead_id:inbox.lead_id})),/Link the lead/);
 assert.equal((await tx`select public_source_url from erp_private.leads where lead_id=${inbox.lead_id}`)[0].public_source_url,'https://public.example.org/awards');
 await assert.rejects(()=>as('PARTNER',a=>leadAction(tx,a,{...publicLead,request_id:id(),email:'other@example.invalid',public_source_url:'https://public.example.org/awards#copy'})),/already matches/);
 await assert.rejects(()=>as('PARTNER',a=>leadAction(tx,a,{...publicLead,request_id:id(),public_source_reference:'Award 43'})),/already matches/);
 const editPublic=async(role,fields)=>{
  const [current]=await tx`select revision from erp_private.leads where lead_id=${inbox.lead_id}`;
  return as(role,a=>leadAction(tx,a,{...publicLead,lead_id:inbox.lead_id,revision:current.revision,...fields}));
 };
 const convertPublic=fields=>editPublic('PARTNER',{action:'lead_convert',...fields});
 const brs={entity_type:'Private company',registration_number:'PVT-FICTIONAL',confirm_brs:'yes',brs_reference:'BRS-FICTIONAL-2026-01'};
 await assert.rejects(()=>editPublic('MANAGER',{stage:'Accepted'}),/official BRS search reference/);
 await assert.rejects(()=>convertPublic(),/official BRS search reference/);
 const held=await convertPublic({action:'lead_promotion_preview'});
 assert.equal(held.checks.find(c=>c.label.startsWith('BRS')).ok,false);
 await assert.rejects(()=>as('SUPERVISOR',a=>leadAction(tx,a,{...publicLead,...brs})),/Partner or Manager/);
 await assert.rejects(()=>editPublic('MANAGER',{...brs,brs_reference:''}),/required text/);
 await assert.rejects(()=>editPublic('MANAGER',{public_source_url:''}),/Keep the original public source/);
 const court={...brs,court_reference:'Fictional case 123'};
 await editPublic('PARTNER',court);
 await assert.rejects(()=>convertPublic(),/different Partner/);
 await assert.rejects(()=>editPublic('MANAGER',{...court,clear_court:'yes',court_review_reference:'Decision 1'}),/Only a Partner/);
 await assert.rejects(()=>editPublic('PARTNER',{...court,clear_court:'yes',court_review_reference:'Decision 1'}),/different Partner/);
 await editPublic('PARTNER2',{...court,confirm_brs:undefined,clear_court:'yes',court_review_reference:'Decision 1'});
 assert.ok((await convertPublic({action:'lead_promotion_preview'})).checks.filter(c=>c.pending).every(c=>c.ok));
 await editPublic('MANAGER',{...court,company_name:'Fictional Public Company Ltd',confirm_brs:undefined});
 await assert.rejects(()=>convertPublic(),/official BRS search reference/);
 const [changed]=await tx`select intake from erp_private.leads where lead_id=${inbox.lead_id}`;
 assert.equal(changed.intake.court_review.reviewed_by,undefined);
 assert.ok((await tx`select count(*)::int n from erp_private.audit_events where table_name='leads' and record_key=${inbox.lead_id} and action='UPDATE'`)[0].n>0);
 await editPublic('MANAGER',{...court,company_name:'Fictional Public Company Ltd'});
 await editPublic('PARTNER',{...court,company_name:'Fictional Public Company Ltd',confirm_brs:undefined,
  clear_court:'yes',court_review_reference:'Decision 2',stage:'Accepted'});
 assert.ok((await convertPublic()).client_id);
});
