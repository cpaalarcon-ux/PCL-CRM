import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {mapAllAccounts,readyForLedger,checkJournal} from './helpers/client-mappings.mjs';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {ledgerAction}=await import('../supabase/functions/staff-workspace-v12/ledger-actions.ts');
const {isoWeek,profitByActivity,profitReport}=await import('../supabase/functions/staff-workspace-v12/ledger-rules.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const ledger=(role,p)=>as(role,a=>ledgerAction(tx,a,p,{download:async()=>({data:null})}));
const {setPdfLib}=await import('../supabase/functions/staff-workspace-v12/suite-actions.ts');setPdfLib(createRequire(import.meta.url)(path.join(root,'supabase/functions/staff-workspace-v6/node_modules/pdf-lib')));
const ExcelJS=(await import('exceljs')).default;

test('tax planning status: generated with a printed reference, confirmed by someone other than the generator, and found again by reference',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'RNQA','Fictional activity firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional activity client',${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional activity project','TAX-COMP',${actors.MANAGER.staff_id})`;
 for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;
 await mapAllAccounts(tx,as,C);
 await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional verified incorporation',year_end_month=12,year_end_day=31 where client_id=${C}`;
 await readyForLedger(tx,C);
 const W=id(),R=id();
 await tx`insert into erp_private.client_activities(activity_id,client_id,activity_code,is_primary,pack_code,activity_name,income_stream,effective_from,evidence,created_by) values(${W},${C},'wholesale',true,'Wholesale','Wholesale trade','Business','2026-01-01','Fictional evidence',${actors.MANAGER.staff_id}),(${R},${C},'retail',false,'Retail','Retail trade','Business','2026-01-01','Fictional evidence',${actors.MANAGER.staff_id})`;

 await assert.rejects(()=>ledger('MANAGER',{action:'ledger_period_create',project_id:P,starts_on:'2024-01-01',ends_on:'2024-12-31'}),/periods ending 31 December 2025 onwards/);
 const period=await ledger('MANAGER',{action:'ledger_period_create',project_id:P,starts_on:'2026-01-01',ends_on:'2026-12-31'}),base={project_id:P,period_id:period.period_id}; const jr=async jid=>ledger('ASSISTANT',{...base,action:'ledger_journal_read',journal_id:jid});
 const post=async jid=>{let x=await jr(jid);await ledger('ASSISTANT',{...base,action:'ledger_journal_submit',journal_id:jid,revision:x.journal.revision});await checkJournal(tx,jid);x=await jr(jid);await ledger('MANAGER',{...base,action:'ledger_journal_review',journal_id:jid,revision:x.journal.revision,status:'Posted',review_note:'Fictional independent review.'});};
 const line=(code,debit,credit,activity_id)=>({account_code:code,debit,credit,activity_id,source_status:'Confirmed',source_reference:'Fictional source'});
 const opening=await ledger('ASSISTANT',{...base,action:'ledger_journal_save',kind:'Opening',reference:'OPEN-2026',journal_date:'2026-01-01',evidence:'Fictional approved TB',lines:[line('10000',1000,0),line('30000',0,1000)]});await post(opening.journal_id);
 const sales=await ledger('ASSISTANT',{...base,action:'ledger_journal_save',kind:'Adjustment',reference:'SALES-JAN',journal_date:'2026-01-31',evidence:'Fictional sales schedules',lines:[line('10000',900,0),line('40000',0,600,W),line('40000',0,250,R),line('40000',0,50,null)]});await post(sales.journal_id);
 const tps=(role,p)=>ledger(role,{...base,...p});
 const text=b64=>Buffer.from(b64,'base64').toString('latin1');
 // preview: month beside year to date, draft while checks are open
 const pre=await tps('ASSISTANT',{action:'ledger_tps_read',as_of:'2026-01-31'});
 assert.equal(pre.model.month.income,900);assert.equal(pre.model.ytd.income,900);assert.equal(pre.model.is_final,false);assert.equal(pre.model.status_word,'Draft');
 assert.ok(pre.model.lights.some(x=>x.code==='DEPRECIATION'&&x.state==='Open'));assert.ok(!pre.model.lights.some(x=>x.code==='SIGN_OFF'));assert.equal(pre.model.ytd.indicative_tax,270);
 await assert.rejects(()=>tps('INTERN',{action:'ledger_tps_read',as_of:'2026-01-31'}),/Interns can access assigned tasks|staff who prepare/);
 await assert.rejects(()=>tps('ASSISTANT',{action:'ledger_tps_read',as_of:'2027-02-01'}),/inside this financial year/);
 // generate: a reference is printed and registered; the same report is not registered twice
 const g1=await tps('ASSISTANT',{action:'ledger_tps_generate',as_of:'2026-01-31'});
 assert.match(g1.reference,/^TPS-[A-Z0-9]{6,20}-20260131-01$/);assert.equal(g1.mime_type,'application/pdf');assert.ok(text(g1.base64).startsWith('%PDF'));assert.equal(g1.confirmed,false);
 const g1b=await tps('ASSISTANT',{action:'ledger_tps_generate',as_of:'2026-01-31'});assert.equal(g1b.reference,g1.reference);assert.equal(g1b.pack_id,g1.pack_id);
 assert.equal(Number((await tx`select count(*) n from erp_private.ledger_report_packs where pack_kind='Tax planning status'`)[0].n),1);
 // Tax Lead: not the generator, and only a Manager or Partner
 await assert.rejects(()=>tps('ASSISTANT',{action:'ledger_tps_confirm',pack_id:g1.pack_id}),/Manager or Partner/);
 await assert.rejects(()=>tps('SUPERVISOR',{action:'ledger_tps_confirm',pack_id:g1.pack_id}),/Manager or Partner/);
 let reg=(await tps('MANAGER',{action:'ledger_tps_read',as_of:'2026-01-31'})).register;assert.equal(reg[0].can_confirm,true);
 reg=(await tps('ASSISTANT',{action:'ledger_tps_read',as_of:'2026-01-31'})).register;assert.equal(reg[0].can_confirm,false);
 const c1=await tps('MANAGER',{action:'ledger_tps_confirm',pack_id:g1.pack_id});assert.equal(c1.confirmed,true);
 await assert.rejects(()=>tps('PARTNER',{action:'ledger_tps_confirm',pack_id:g1.pack_id}),/confirmed already/);
 // the generator cannot confirm their own report, at the action or at the database
 const g2=await tps('MANAGER',{action:'ledger_tps_generate',as_of:'2026-01-30'});assert.match(g2.reference,/-20260130-01$/);
 await assert.rejects(()=>tps('MANAGER',{action:'ledger_tps_confirm',pack_id:g2.pack_id}),/Someone else confirms/);
 await assert.rejects(()=>as('MANAGER',a=>tx`insert into erp_private.ledger_report_pack_events(pack_id,project_id,event,actor_id) values(${g2.pack_id},${P},'TaxLeadConfirmed',${a.staff_id})`),/Someone else confirms/);
 assert.equal((await tps('PARTNER',{action:'ledger_tps_confirm',pack_id:g2.pack_id})).confirmed,true);
 // the printed report says only "Confirmed" once confirmed
 const g3=await tps('ASSISTANT',{action:'ledger_tps_generate',as_of:'2026-01-31'});assert.equal(g3.confirmed,true);assert.equal(g3.reference,g1.reference);
 // lookup: staff only, by reference, with names and staff IDs
 let n=0;for(const role of Object.keys(actors))await tx`update erp_private.staff_members set login_id=${'pcl90'+(++n).toString().padStart(2,'0')} where staff_id=${actors[role].staff_id}`;
 const lk=await tps('SUPERVISOR',{action:'ledger_tps_lookup',reference:g1.reference.toLowerCase()});
 assert.equal(lk.reference,g1.reference);assert.equal(lk.tax_lead_confirmed,true);assert.equal(lk.fingerprint,g1.fingerprint);assert.ok(lk.generated_by_name);assert.ok(lk.generated_by_staff_id);
 assert.ok(lk.events.some(e=>e.event==='TaxLeadConfirmed'&&e.by&&e.staff_id));
 await assert.rejects(()=>tps('INTERN',{action:'ledger_tps_lookup',reference:g1.reference}),/Interns can access assigned tasks|staff who prepare/);
 await assert.rejects(()=>tps('ASSISTANT',{action:'ledger_tps_lookup',reference:'nonsense'}),/A reference looks like/);
 await assert.rejects(()=>tps('ASSISTANT',{action:'ledger_tps_lookup',reference:'TPS-ZZZZZZ-20260131-09'}),/not found/);
 // the record is insert-only and nothing was posted
 await assert.rejects(()=>as('MANAGER',()=>tx`update erp_private.ledger_report_pack_events set note='x' where pack_id=${g1.pack_id}`),/./);
 assert.equal(Number((await tx`select count(*) n from erp_private.ledger_journals where status='Posted'`)[0].n),2);
});
