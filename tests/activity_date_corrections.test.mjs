// Correcting a wrong activity start date (30 Dec 2026): three people, proof, no overlaps, Partner approval over filed or posted dates, history kept.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
globalThis.Deno=globalThis.Deno||{env:{get:()=>''}};
const {improvementAction}=await import('../supabase/functions/staff-workspace-v12/improvement-actions.ts');
const {proposalAction}=await import('../supabase/functions/staff-workspace-v12/proposal-actions.ts');
const ui=await import('../staff-activity-dates.mjs'),{proposalActions,proposalsCard}=await import('../staff-proposals.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const act=(role,p)=>as(role,a=>improvementAction(tx,a,p)),decide=(role,action,proposal_id,note='Checked against the first invoice of the business')=>as(role,a=>proposalAction(tx,a,{action:'client_proposal_'+action,proposal_id,note},async()=>{throw Error('not replayed');}));
const REASON='The recorded date is the day it was typed into Nexus',PROOF='First sales invoice INV-0001 dated 1 January 2026, on the client file';

test('screens: the choice, the impact and the stock help are plain and escaped',()=>{
 const a={activity_id:'a1',activity_name:'<b>Building',effective_from:'2026-12-02'};
 assert.doesNotMatch(ui.chooseHtml({activities:[a]}),/<b>Building/);assert.match(ui.chooseHtml({activities:[a]}),/ checked/);
 assert.match(ui.chooseHtml({open:{summary:'x',status:'Checked'},activities:[a]}),/waiting for approval/);
 assert.match(ui.stockDateHelp(a,{clientId:'c1'}),/data-v3="activity-dates" data-id="c1" data-activity="a1"/);
 const impact={activities:[{activity_name:'Retail',old_from:'2026-12-02'}],new_from:'2026-01-01',affected_from:'2026-01-01',affected_to:'2026-12-01',locked_returns:[{kind:'VAT',starts_on:'2026-02-01',ends_on:'2026-02-28',status:'Filed'}],posted_journals:1,needs_partner:true,warnings:['w']};
 assert.match(ui.impactHtml(impact),/1 posted journal</);assert.match(ui.impactHtml(impact),/A Partner must approve/);
 const p={action:'activity_date_correct',status:'Checked',proposed_by:'x',checked_by:'y',payload:{impact,evidence:'<i>proof'},summary:'s',proposal_id:'p',revision:1};
 assert.deepEqual(proposalActions(p,{staff_id:'m',category_code:'MANAGER'}),['return']);assert.deepEqual(proposalActions(p,{staff_id:'q',category_code:'PARTNER'}),['approve','return']);
 const card=proposalsCard({me:{staff_id:'q',category_code:'PARTNER'},proposals:[p]},s=>String(s??'').replace(/</g,'&lt;'));assert.match(card,/Proof of the correct date/);assert.doesNotMatch(card,/<i>proof/);
});

test('a wrong start date is corrected by three people, on a real database layer',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'DATEQA','Fictional dates firm')`;
 for(const role of ['PARTNER','MANAGER','MANAGER2','SUPERVISOR','INTERN']){const cat=role.replace('2','');const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:cat};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${cat},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 const C=id(),P=id(),R=id(),B=id(),M=actors.MANAGER.staff_id;
 await tx`insert into erp_private.clients(client_id,company_name,kra_pin,primary_sector,branch_location,legal_entity_type,entity_evidence,year_end_month,year_end_day,owner_staff_id) values(${C},'UAT FICTIONAL DATES LIMITED','P051000029B','Wholesale & Retail','Kisii','Limited company','CR-FICTIONAL-0029 fictional certificate',12,31,${M})`;
 await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'UAT dates tax','TAX-COMP',${M})`;
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors.SUPERVISOR.staff_id},${F},'SUPERVISOR')`;
 for(const [aid,code,name,primary] of [[R,'retail','Retail trade',true],[B,'construction','Construction and building works',false]])await tx`insert into erp_private.client_activities(activity_id,client_id,activity_code,is_primary,pack_code,activity_name,income_stream,effective_from,evidence,created_by) values(${aid},${C},${code},${primary},${code==='retail'?'Retail':'Construction'},${name},'Business','2026-12-02','Confirmation date used as the effective date',${M})`;
 const [ver]=await tx`select version_id from erp_private.dependency_map_versions order by effective_from limit 1`;
 const [rule]=await tx`select dependency_code from erp_private.dependency_map_rules where version_id=${ver.version_id} and source_type='ACTIVITY' and source_code='construction' limit 1`;
 if(rule)await tx`insert into erp_private.client_dependency_sources(client_id,source_type,source_id,source_code,dependency_code,version_id,effective_from,created_by) values(${C},'ACTIVITY',${B},'construction',${rule.dependency_code},${ver.version_id},'2026-12-02',${M})`;
 const digest=async()=>(await tx`select erp_private.client_setup_section_digest(${C}::uuid,'activities') d`)[0].d,from=async x=>(await tx`select effective_from::text f from erp_private.client_activities where activity_id=${x}`)[0].f;
 const d0=await digest();await tx`insert into erp_private.client_setup_sections(client_id,section_code,status,source_kind,content_digest,approved_digest,submitted_by,submitted_at) values(${C},'activities','Pending Review','BRS',${d0},null,${M},now())`;await tx`update erp_private.client_setup_sections set status='Approved',approved_digest=${d0},reviewed_by=${actors.PARTNER.staff_id},reviewed_at=now(),review_note='Approved with the old date' where client_id=${C}`;
 const stock=(role='MANAGER')=>act(role,{action:'v3_stock_policy_add',client_id:C,activity_id:B,inventory_method:'Perpetual',count_frequency:'Weekly',effective_from:'2026-01-01'});
 await assert.rejects(stock(),/within the business activity period/);

 const base={client_id:C,activity_ids:[B],new_from:'2026-01-01'},propose=(role,x={})=>act(role,{action:'v3_activities_date_propose',...base,reason:REASON,evidence:PROOF,confirm_preview:true,...x});
 await assert.rejects(act('INTERN',{action:'v3_activities_date_preview',...base}),/Intern/);
 const pv=await act('MANAGER',{action:'v3_activities_date_preview',...base});assert.equal(pv.impact.needs_partner,false);assert.equal(pv.impact.affected_to,'2026-12-01');
 await assert.rejects(act('MANAGER',{action:'v3_activities_date_preview',...base,new_from:'2099-01-01'}),/future/);
 await assert.rejects(act('MANAGER',{action:'v3_activities_date_preview',...base,new_from:'2026-12-02'}),/already starts/);
 await assert.rejects(propose('MANAGER',{evidence:'none'}),/proves the correct date/);await assert.rejects(propose('MANAGER',{confirm_preview:false}),/what the correction affects/);
 // The application's role cannot change a start date by itself, even naming a proposal.
 const out=await propose('MANAGER'),pid=out.proposal_id;
 await assert.rejects(as('MANAGER',()=>tx`select set_config('erp.activity_date_proposal',${pid},true)`.then(()=>tx`update erp_private.client_activities set effective_from='2026-01-01' where activity_id=${B}`)),/immutable/);
 await assert.rejects(propose('SUPERVISOR'),/already waiting/);
 assert.equal((await act('SUPERVISOR',{action:'v3_activities_dates_read',client_id:C})).open.proposal_id,pid);
 await assert.rejects(decide('MANAGER','check',pid),/own proposal/);await assert.rejects(decide('MANAGER2','approve',pid),/must check/);
 await decide('SUPERVISOR','check',pid);await assert.rejects(decide('MANAGER','approve',pid),/own proposal/);
 await decide('MANAGER2','approve',pid);
 assert.equal(await from(B),'2026-01-01');assert.equal(await from(R),'2026-12-02','the other activity is untouched');
 if(rule)assert.equal((await tx`select effective_from::text f from erp_private.client_dependency_sources where source_id=${B}`)[0].f,'2026-01-01');
 const sec=(await tx`select status,approved_digest from erp_private.client_setup_sections where client_id=${C} and section_code='activities'`)[0];assert.equal(sec.status,'Approved');assert.equal(sec.approved_digest,await digest());
 assert.ok((await tx`select 1 from erp_private.audit_events where table_name='client_activities' and record_key=${B} and before_values->>'effective_from'='2026-12-02'`).length,'the old date stays in the history');
 await stock();
 // Moving the date past stock settings that already exist is refused.
 await assert.rejects(act('MANAGER',{action:'v3_activities_date_preview',...base,new_from:'2026-06-01'}),/cannot move past/);

 // A filed return in the dates means only a Partner may approve; the only Partner cannot also prepare it.
 await tx`insert into erp_private.tax_cases(project_id,kind,starts_on,ends_on,status,prepared_by,inputs,result) values(${P},'VAT','2026-03-01','2026-03-31','Draft',${M},'{}','{}')`;
 await db.exec(`set session_replication_role=replica;update erp_private.tax_cases set status='Filed',filing_date='2026-04-15',reviewed_by='${actors.PARTNER.staff_id}',reviewed_at=now(),review_snapshot='{}' where project_id='${P}';set session_replication_role=origin`);
 const r1={client_id:C,activity_ids:[R],new_from:'2026-01-01'};
 const pv2=await act('MANAGER',{action:'v3_activities_date_preview',...r1});assert.equal(pv2.impact.needs_partner,true);assert.equal(pv2.impact.locked_returns.length,1);
 await assert.rejects(act('PARTNER',{action:'v3_activities_date_preview',...r1}),/only Partner/);
 const p2=(await propose('SUPERVISOR',r1)).proposal_id;await decide('MANAGER','check',p2);
 await assert.rejects(decide('MANAGER2','approve',p2),/Partner must approve/);
 await decide('PARTNER','approve',p2);assert.equal(await from(R),'2026-01-01');
 assert.equal((await tx`select status from erp_private.tax_cases where project_id=${P}`)[0].status,'Filed','a filed return is not touched');
 // An overlapping earlier row of the same activity blocks the correction.
 const R0=id();await tx`insert into erp_private.client_activities(activity_id,client_id,activity_code,is_primary,pack_code,activity_name,income_stream,effective_from,effective_to,evidence,created_by) values(${R0},${C},'retail',false,'Retail','Retail trade','Business','2024-01-01','2024-12-31','Earlier shop',${M})`;
 await assert.rejects(act('MANAGER',{action:'v3_activities_date_preview',...r1,new_from:'2024-06-01'}),/cannot overlap/);
 // Stock settings: the same three people, inside the activity's own dates and between the settings before and after.
 const policy=async aid=>(await tx`select policy_id,effective_from::text f from erp_private.stock_policy_versions where activity_id=${aid} order by effective_from`);
 const [b1]=await policy(B),sd=(role,x,kind='preview')=>act(role,{action:'v3_activities_stock_date_'+kind,client_id:C,...x,...(kind==='propose'?{reason:REASON,evidence:PROOF,confirm_preview:true}:{})});
 await assert.rejects(act('INTERN',{action:'v3_activities_stock_dates_read',client_id:C}),/Intern/);
 await assert.rejects(sd('MANAGER',{policy_id:b1.policy_id,new_from:'2025-12-01'}),/Correct the activity's start date first/);
 await assert.rejects(sd('MANAGER',{policy_id:b1.policy_id,new_from:'2026-01-01'}),/already start/);await assert.rejects(sd('MANAGER',{policy_id:b1.policy_id,new_from:'2099-01-01'}),/future/);
 const sp=await sd('MANAGER',{policy_id:b1.policy_id,new_from:'2026-02-01'});assert.equal(sp.impact.needs_partner,false);assert.equal(sp.impact.affected_to,'2026-01-31');
 const s1=(await sd('MANAGER',{policy_id:b1.policy_id,new_from:'2026-02-01'},'propose')).proposal_id;
 await assert.rejects(as('MANAGER',()=>tx`select set_config('erp.stock_date_proposal',${s1},true)`.then(()=>tx`update erp_private.stock_policy_versions set effective_from='2026-02-01' where policy_id=${b1.policy_id}`)),/permission denied|not edited/);
 await assert.rejects(tx`update erp_private.stock_policy_versions set inventory_method='Periodic' where policy_id=${b1.policy_id}`,/not edited/);
 await assert.rejects(sd('SUPERVISOR',{policy_id:b1.policy_id,new_from:'2026-02-01'},'propose'),/already waiting/);
 assert.equal((await act('SUPERVISOR',{action:'v3_activities_stock_dates_read',client_id:C})).open.proposal_id,s1);
 await assert.rejects(decide('MANAGER2','approve',s1),/must check/);await decide('SUPERVISOR','check',s1);await assert.rejects(decide('MANAGER','approve',s1),/own proposal/);
 await decide('MANAGER2','approve',s1);assert.equal((await policy(B))[0].f,'2026-02-01');
 assert.ok((await tx`select 1 from erp_private.audit_events where table_name='stock_policy_versions' and record_key=${b1.policy_id} and before_values->>'effective_from'='2026-01-01'`).length,'the old date stays in the history');
 // Over a filed return only a Partner approves, and later settings keep their place.
 await act('PARTNER',{action:'v3_stock_policy_add',client_id:C,activity_id:R,inventory_method:'Periodic',count_frequency:'Monthly',effective_from:'2026-06-01'});
 await act('PARTNER',{action:'v3_stock_policy_add',client_id:C,activity_id:R,inventory_method:'Perpetual',count_frequency:'Monthly',effective_from:'2026-09-01'});
 const [r0,r9]=await policy(R);await assert.rejects(sd('MANAGER',{policy_id:r0.policy_id,new_from:'2026-09-01'}),/must be before it/);await assert.rejects(sd('MANAGER',{policy_id:r9.policy_id,new_from:'2026-06-01'}),/must be after it/);
 await assert.rejects(sd('PARTNER',{policy_id:r0.policy_id,new_from:'2026-01-01'}),/only Partner/);
 const s2=(await sd('SUPERVISOR',{policy_id:r0.policy_id,new_from:'2026-01-01'},'propose')).proposal_id;await decide('MANAGER','check',s2);
 await assert.rejects(decide('MANAGER2','approve',s2),/Partner must approve/);await decide('PARTNER','approve',s2);
 assert.deepEqual((await policy(R)).map(x=>x.f),['2026-01-01','2026-09-01']);assert.equal(await from(R),'2026-01-01','the activity is not touched');
});

test('the stock date screen lists the settings, and the approval card shows what it affects',()=>{
 const x={policy_id:'p1',activity_name:'<b>Shop',inventory_method:'Periodic',count_frequency:'Monthly',effective_from:'2026-12-02',activity_from:'2026-01-01'};
 const h=ui.chooseStockHtml({policies:[x]});assert.match(h,/ checked/);assert.match(h,/name="new_from"/);assert.doesNotMatch(h,/<b>Shop/);assert.match(ui.chooseStockHtml({policies:[]}),/no stock settings yet/);
 const p={action:'stock_date_correct',status:'Checked',proposed_by:'x',checked_by:'y',payload:{impact:{activities:[{activity_name:'Stock settings for Shop',old_from:'2026-12-02'}],new_from:'2026-01-01',needs_partner:true},evidence:'proof'},summary:'s',proposal_id:'p',revision:1};
 assert.deepEqual(proposalActions(p,{staff_id:'m',category_code:'MANAGER'}),['return']);
 assert.match(proposalsCard({me:{staff_id:'q',category_code:'PARTNER'},proposals:[p]},s=>String(s??'')),/Stock settings for Shop/);
});
