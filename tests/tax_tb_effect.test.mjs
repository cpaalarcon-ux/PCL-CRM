// Tax & Returns working area, step 4 (17 Dec 2026): an approved VAT return drafts one transfer journal into 21020, posted by a
// different reviewer only after filing; an amended return reverses the earlier transfer and posts its own.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {vatTransferLines,tbEffect,transferReference,TRANSFER_SOURCE} from '../supabase/functions/staff-workspace-v12/tax-tb-rules.mjs';
import {tbHtml} from '../staff-tax-area.mjs';
import {mapAllAccounts,readyForLedger,checkJournal} from './helpers/client-mappings.mjs';
const require=createRequire(import.meta.url),root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8');

test('transfer lines: input VAT and VAT withheld into 21020, balanced; amendments reverse the earlier transfer',()=>{
 assert.equal(transferReference('VAT','2026-10-01',0),'TAX-VAT-2026-10');assert.equal(transferReference('VAT','2026-10-01',2),'TAX-VAT-2026-10-A2');
 const t=vatTransferLines({result:{eligible_input:300,withholding_credit:50},reference:'R'});
 assert.deepEqual(t.lines.map(l=>[l.account_code,l.debit,l.credit]),[['21020',300,0],['10160',0,300],['21020',50,0],['10170',0,50]]);
 assert.equal(t.balanced,true);assert.equal(t.total,350);
 const credit=vatTransferLines({result:{eligible_input:-12.34,withholding_credit:0},reference:'CN'});
 assert.deepEqual(credit.lines.map(l=>[l.account_code,l.debit,l.credit]),[['10160',12.34,0],['21020',0,12.34]]);assert.equal(credit.balanced,true);assert.equal(credit.total,12.34);
 assert.equal(vatTransferLines({result:{eligible_input:0,withholding_credit:0},reference:'R'}).empty,true);
 const a=vatTransferLines({result:{eligible_input:400},reference:'R-A1',previous:[{account_code:'21020',debit:300,credit:0},{account_code:'10160',debit:0,credit:300}]});
 assert.deepEqual(a.lines.map(l=>[l.account_code,l.debit,l.credit]),[['21020',0,300],['10160',300,0],['21020',400,0],['10160',0,400]]);assert.equal(a.balanced,true);
 const e=tbEffect({kind:'VAT',status:'Locked',result:{eligible_input:300,net:200,payable:200}});
 assert.equal(e.can_draft,true);assert.equal(e.can_post,false);assert.equal(e.lines.length,2);
 assert.equal(tbEffect({kind:'PAYE',status:'Locked',result:{}}).applies,false);
 assert.equal(tbEffect({kind:'VAT',status:'Draft',result:{eligible_input:1}}).can_draft,false);
 assert.match(tbHtml({...e,ledger_period_id:'L'},{canDraft:true,caseId:'c1'}),/data-taxarea="tb-draft" data-id="c1"/);
 assert.doesNotMatch(tbHtml({...e,ledger_period_id:'L'},{canDraft:false,caseId:'c1'}),/tb-draft/);
 const src=rd('supabase/functions/staff-workspace-v12/ledger-actions.ts');
 assert.match(src,/j\.source_snapshot\?\.kind===TRANSFER_SOURCE/);assert.match(src,/Post the VAT transfer once its return is filed/);
});

test('database: draft on approval, post only after filing by a different reviewer, amendment reverses and reposts',async t=>{
 const {PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
 globalThis.Deno=globalThis.Deno||{env:{get:k=>k==='SUPABASE_URL'?'https://yfjiculexbzpkvtapudk.supabase.co':''}};
 const {ledgerAction}=await import('../supabase/functions/staff-workspace-v12/ledger-actions.ts');
 const db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),actors={};t.after(()=>db.close());
 const tx=async(parts,...v)=>(await db.query(parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),''),v)).rows;tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
 async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await db.exec('update erp_private.services set needs_opening_tb=false');
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'TBQA','Fictional TB firm')`;
 for(const role of ['PARTNER','MANAGER','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional TB client',${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional TB project','TAX-COMP',${actors.MANAGER.staff_id})`;
 for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;
 await mapAllAccounts(tx,as,C);
 await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional legal company evidence',year_end_month=12,year_end_day=31 where client_id=${C}`;
 await readyForLedger(tx,C);
 const ledger=(role,p)=>as(role,a=>ledgerAction(tx,a,{project_id:P,...p},{}));
 const l=await ledger('MANAGER',{action:'ledger_period_create',starts_on:'2026-01-01',ends_on:'2026-12-31'});
 const V=id(),A1=id(),D=id();
 const snap=r=>tx.json({result:r});
 await tx`insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,status,prepared_by,reviewed_by,review_snapshot,result) values(${D},${P},'VAT','2026-09-01','2026-09-30','Draft',${actors.ASSISTANT.staff_id},null,null,'{}')`;
 await tx`insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,status,prepared_by,reviewed_by,review_snapshot,result) values(${V},${P},'VAT','2026-10-01','2026-10-31','Locked',${actors.ASSISTANT.staff_id},${actors.MANAGER.staff_id},${snap({eligible_input:300,withholding_credit:50,net:150,payable:150})},'{}')`;
 const make=(role,caseId)=>ledger(role,{action:'ledger_tax_transfer_create',period_id:l.period_id,case_id:caseId});
 await assert.rejects(make('ASSISTANT',D),/approved \(Locked\) or filed/);
 const j=await make('ASSISTANT',V);assert.equal(j.reference,'TAX-VAT-2026-10');assert.equal(j.total,350);
 await assert.rejects(make('ASSISTANT',V),/already has a transfer journal/);
 const lines=await tx`select account_code,debit::float8 d,credit::float8 c from erp_private.ledger_lines where journal_id=${j.journal_id} order by account_code,debit desc`;
 assert.deepEqual(lines.map(x=>[x.account_code,x.d,x.c]),[['10160',0,300],['10170',0,50],['21020',300,0],['21020',50,0]]);
 assert.equal((await tx`select generated,status from erp_private.ledger_journals where journal_id=${j.journal_id}`)[0].status,'Draft');
 const jr=async jid=>ledger('ASSISTANT',{action:'ledger_journal_read',period_id:l.period_id,journal_id:jid});
 let x=await jr(j.journal_id);await ledger('ASSISTANT',{action:'ledger_journal_submit',period_id:l.period_id,journal_id:j.journal_id,revision:x.journal.revision});await checkJournal(tx,j.journal_id);
 x=await jr(j.journal_id);
 await assert.rejects(ledger('MANAGER',{action:'ledger_journal_review',period_id:l.period_id,journal_id:j.journal_id,revision:x.journal.revision,status:'Posted',review_note:'Fictional independent review.'}),/once its return is filed/);
 // The filing itself (written approval, acknowledgment, PRN) has its own tests; here the return is simply marked filed.
 await db.exec('alter table erp_private.tax_cases disable trigger tax_case_client_approval');await tx`update erp_private.tax_cases set status='Filed',filing_date='2026-11-19' where case_id=${V}`;await db.exec('alter table erp_private.tax_cases enable trigger tax_case_client_approval');
 x=await jr(j.journal_id);await ledger('MANAGER',{action:'ledger_journal_review',period_id:l.period_id,journal_id:j.journal_id,revision:x.journal.revision,status:'Posted',review_note:'Fictional independent review.'});
 assert.equal((await tx`select status from erp_private.ledger_journals where journal_id=${j.journal_id}`)[0].status,'Posted');
 await tx`insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,status,prepared_by,reviewed_by,review_snapshot,result,amendment_no,amends_case_id,amendment_reason) values(${A1},${P},'VAT','2026-10-01','2026-10-31','Locked',${actors.ASSISTANT.staff_id},${actors.MANAGER.staff_id},${snap({eligible_input:400,net:50,payable:50})},'{}',1,${V},'Fictional missed purchase invoice')`;
 const a1=await make('ASSISTANT',A1);assert.equal(a1.reference,'TAX-VAT-2026-10-A1');
 const al=await tx`select account_code,coalesce(sum(debit-credit),0)::float8 net from erp_private.ledger_lines where journal_id=${a1.journal_id} group by account_code order by account_code`;
 assert.deepEqual(al.map(x=>[x.account_code,x.net]),[['10160',-100],['10170',50],['21020',50]],'net effect: 100 more input VAT claimed, withholding credit no longer claimed');
 assert.equal((await tx`select count(*)::int n from erp_private.ledger_sources where source_kind=${TRANSFER_SOURCE}`)[0].n,2);
});
