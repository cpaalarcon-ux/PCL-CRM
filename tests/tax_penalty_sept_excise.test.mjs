// Tax & Returns follow-up (18 Dec 2026): KRA penalty and interest journal (Dr 65040 / 65045, Cr 21618 / 21619), SEPT as a monthly
// return computed from the approved KE_SEPT rule, and excise months in the working area from the reviewed excise schedules.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {penaltyJournalLines,penaltyReference,PENALTY_SOURCE,PENALTY_HEADS} from '../supabase/functions/staff-workspace-v12/tax-tb-rules.mjs';
import {simpleTax,keys,taxKinds,profileKinds,profileIssues} from '../supabase/functions/staff-workspace-v12/tax-registry.mjs';
import {periodList,OBLIGATION_RULES,isMonthly} from '../supabase/functions/staff-workspace-v12/tax-area-rules.mjs';
import {linkProblem,TAX_ACCOUNTS,ACCOUNT_HEAD} from '../supabase/functions/staff-workspace-v12/tax-payment-rules.mjs';
import {periodDetailHtml,exciseHtml,ledgerHtml,penaltyHtml} from '../staff-tax-area.mjs';
import {areaForStaffAction} from '../supabase/functions/staff-workspace-v12/staff-access-control.mjs';
import {ACTION_RIGHTS} from '../supabase/functions/staff-workspace-v12/staff-action-rights.mjs';
import {mapAllAccounts,readyForLedger,checkJournal} from './helpers/client-mappings.mjs';
const require=createRequire(import.meta.url),root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8');
const fy={starts_on:'2026-01-01',ends_on:'2026-12-31'};

test('penalty journal lines: penalty to 65040 / 21618, interest to 65045 / 21619, balanced',()=>{
 assert.equal(penaltyReference('VAT','2026-10',1),'TAX-PEN-VAT-2026-10');assert.equal(penaltyReference('Income Tax','2026-06',2),'TAX-PEN-INCOMETAX-2026-06-2');
 const t=penaltyJournalLines({penalty:1000,interest:250.5,reference:'R',head:'VAT',month:'2026-10'});
 assert.deepEqual(t.lines.map(l=>[l.account_code,l.debit,l.credit]),[['65040',1000,0],['21618',0,1000],['65045',250.5,0],['21619',0,250.5]]);
 assert.equal(t.balanced,true);assert.equal(t.total,1250.5);
 assert.deepEqual(penaltyJournalLines({penalty:0,interest:80,reference:'R',head:'PAYE',month:'2026-10'}).lines.map(l=>l.account_code),['65045','21619']);
 assert.equal(penaltyJournalLines({penalty:0,interest:0,reference:'R',head:'VAT',month:'2026-10'}).empty,true);
 assert.match(penaltyJournalLines({penalty:-1,interest:0,reference:'R',head:'VAT',month:'2026-10'}).problem,/negative/);
 assert.ok(PENALTY_HEADS.includes('Excise Duty')&&PENALTY_HEADS.includes('SEPT'));
});

test('payments: penalty accounts are tax accounts for reports but never pay a return; TOT and MRI payables pay their returns',()=>{
 for(const c of ['21618','21619'])assert.ok(TAX_ACCOUNTS.includes(c));
 assert.match(linkProblem({kind:'VAT',accountCode:'21618',amount:10,unlinked:10}),/penalty or interest/);
 assert.equal(linkProblem({kind:'TOT',accountCode:'21616',amount:10,unlinked:10}),'');assert.equal(linkProblem({kind:'MRI',accountCode:'21617',amount:10,unlinked:10}),'');
 assert.equal(linkProblem({kind:'SEPT',accountCode:'21609',amount:10,unlinked:10}),'');
 assert.equal(ACCOUNT_HEAD['21619'],'KRA interest');
});

test('SEPT: a monthly return computed from the approved KE_SEPT rule only',()=>{
 assert.ok(taxKinds.includes('SEPT'));assert.equal(profileKinds.filter(k=>k==='SEPT').length,1,'listed once on the profile');
 assert.deepEqual(keys.SEPT,['KE_SEPT']);
 const r=simpleTax('SEPT',{gross_receipts:200000,credits:1000,evidence_reference:'Fictional payment slip'},{KE_SEPT:{parameters:{rate:3}}});
 assert.equal(r.gross_tax,6000);assert.equal(r.payable,5000);assert.equal(r.final_tax,true);assert.equal(r.rate,3);
 assert.equal(simpleTax('SEPT',{gross_receipts:200000},{KE_SEPT:{parameters:{rate:1.5}}}).gross_tax,3000,'the rate is read from the rule, never fixed');
 assert.throws(()=>simpleTax('SEPT',{gross_receipts:1},{KE_SEPT:{parameters:{}}}));
 const profile={obligations:['SEPT'],obligations_reviewed_at:'2026-12-01',obligation_statuses:{SEPT:{registered:'YES',applicable:'YES',client_status:'ACTIVE',evidence_reference:'x'}},residency:'Non-resident',regime:'Standard',status:'Verified'};
 assert.ok(profileIssues(profile,{kind:'SEPT',starts_on:'2026-10-01',ends_on:'2026-11-15'}).some(i=>/calendar month/.test(i)));
 assert.ok(!profileIssues(profile,{kind:'SEPT',starts_on:'2026-10-01',ends_on:'2026-10-31'}).some(i=>/calendar month|resident standard/.test(i)),'a non-resident SEPT return needs no resident schedule');
 assert.ok(isMonthly('SEPT')&&isMonthly('Excise duty'));assert.equal(OBLIGATION_RULES.SEPT.due,'monthly20');
 const g=periodList({obligations:[{obligation_code:'SEPT',registered:'YES',applicable:'YES',is_selected:true,effective_from:'2026-01-01',effective_to:'2027-12-31'}],cases:[],filings:[],dues:[],declarations:[],fy,today:'2026-12-18'});
 assert.equal(g[0].periods.length,12);const nov=g[0].periods.find(p=>p.starts_on==='2026-11-01');assert.equal(nov.due_on,'2026-12-20');assert.equal(nov.state,'not_started');
 assert.equal(g[0].periods.find(p=>p.starts_on==='2026-10-01').state,'overdue');
 const su=rd('staff-suite.mjs');assert.match(su,/c\.kind==='SEPT'\)body\+=num\('gross_receipts'/);
 assert.match(rd('supabase/functions/staff-workspace-v12/tax-review-actions.ts'),/\['TOT','MRI','CGT','SEPT'\]\.includes\(c\.kind\)/);
});

test('excise months: the reviewed excise schedule sets the state; no return form or Prepare button',()=>{
 const ob=[{obligation_code:'Excise duty',registered:'YES',applicable:'YES',is_selected:true,effective_from:'2026-01-01',effective_to:'2027-12-31'}];
 const ex=(id,start,end,status,extra={})=>({case_id:id,kind:'Excise duty',starts_on:start,ends_on:end,status,amendment_no:0,source:'excise_schedule',schedule_status:status==='Draft'?'Draft':'Reviewed',total_duty:1234.5,rules_status:'CONFIRMED',...extra});
 const cases=[ex('s9','2026-09-01','2026-09-30','Filed',{filing_date:'2026-10-18',task_id:'t9',task_status:'Completed'}),ex('s10','2026-10-01','2026-10-31','Locked'),ex('s11','2026-11-01','2026-11-30','Draft',{rules_status:'TESTING'})];
 const g=periodList({obligations:ob,cases,filings:[],dues:[{filing_class:'VAT',starts_on:'2026-11-01',ends_on:'2026-11-30',kra_due_date:'2026-12-22'}],declarations:[],fy,today:'2026-12-18'})[0];
 const P=k=>g.periods.find(p=>p.starts_on===k);
 assert.equal(P('2026-09-01').state,'filed_on_time');assert.equal(P('2026-10-01').state,'approved');assert.equal(P('2026-11-01').state,'draft');assert.equal(P('2026-08-01').state,'overdue');
 assert.equal(P('2026-11-01').due_on,'2026-12-22','the confirmed VAT-class due date applies to excise, as on the excise schedule screen');
 for(const k of ['2026-09-01','2026-10-01'])assert.equal(P(k).case_id,null);assert.equal(P('2026-10-01').excise.schedule_id,'s10');assert.equal(P('2026-10-01').excise.total_duty,1234.5);
 const btn=(a,l,id,x='')=>`<button data-suite="${a}" data-id="${id}" ${x}>${l}</button>`;
 const h=periodDetailHtml(P('2026-08-01'),{button:btn,canPrepare:true,clientId:'c1'});
 assert.match(h,/data-suite="xsched-schedule" data-id="c1"/);assert.doesNotMatch(h,/Prepare this return/);assert.match(h,/No excise schedule for this month yet/);
 assert.match(periodDetailHtml(P('2026-11-01'),{button:btn,clientId:'c1'}),/TESTING — NOT FOR FILING/);
 assert.match(exciseHtml(P('2026-10-01')),/1,234\.50/);
 const sept=periodList({obligations:[{...ob[0],obligation_code:'SEPT'}],cases:[],filings:[],dues:[],declarations:[],fy,today:'2026-12-18'})[0].periods.find(p=>p.starts_on==='2026-10-01');
 assert.match(periodDetailHtml(sept,{button:btn,canPrepare:true,clientId:'c1'}),/Prepare this return/);
 const act=rd('supabase/functions/staff-workspace-v12/tax-area-actions.ts');assert.match(act,/from erp_private\.excise_schedules s/);assert.match(act,/s\.status<>'Withdrawn'/);
});

test('penalty screen and wiring: Ledger tab form, rights in both copies, migration accounts',()=>{
 const x={penalties:[{reference:'TAX-PEN-VAT-2026-10',tax_head:'VAT',period_month:'2026-10',journal_date:'2026-11-25',penalty:1000,interest:20,status:'Draft'}],penalty_heads:PENALTY_HEADS,ledgers:[{period_id:'L',project_id:'P',starts_on:'2026-01-01',ends_on:'2026-12-31'}]};
 assert.match(penaltyHtml(x,{canPenalty:true}),/data-taxarea="penalty-open"/);assert.match(penaltyHtml(x,{canPenalty:true,open:true}),/data-taxarea-penaltyform/);
 assert.doesNotMatch(penaltyHtml(x,{canPenalty:false,open:true}),/penaltyform|penalty-open/);
 assert.match(penaltyHtml({...x,ledgers:[]},{canPenalty:true}),/Open the client year on the ledger first/);
 assert.match(ledgerHtml(x,{}),/TAX-PEN-VAT-2026-10/,'shown even before an iTax check is recorded');
 for(const f of ['staff-action-rights.mjs','supabase/functions/staff-workspace-v12/staff-action-rights.mjs','staff-rights-catalog.mjs','supabase/functions/staff-workspace-v12/staff-rights-catalog.mjs'])assert.match(rd(f),/'ledger_tax_penalty_create'/,f);
 assert.equal(areaForStaffAction('ledger_tax_penalty_create'),areaForStaffAction('ledger_tax_transfer_create'));
 assert.ok(ACTION_RIGHTS.some(r=>(r.routes||r.actions||[]).includes?.('ledger_tax_penalty_create'))||rd('staff-action-rights.mjs').includes('ledger_tax_penalty_create'));
 const sql=rd('supabase/migrations/20270108100000_tax_penalty_accounts_sept.sql');
 for(const c of ['65045','21616','21617','21618','21619'])assert.match(sql,new RegExp(`'${c}'`));assert.match(sql,/'Deemed interest','SEPT'\)\)/);
});

test('database: penalty journal drafted, one open per head and month, posted by a different reviewer; SEPT case kind accepted',async t=>{
 const {PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
 globalThis.Deno=globalThis.Deno||{env:{get:k=>k==='SUPABASE_URL'?'https://yfjiculexbzpkvtapudk.supabase.co':''}};
 const {ledgerAction}=await import('../supabase/functions/staff-workspace-v12/ledger-actions.ts');
 const db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),actors={};t.after(()=>db.close());
 const tx=async(parts,...v)=>(await db.query(parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),''),v)).rows;tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
 async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await db.exec('update erp_private.services set needs_opening_tb=false');
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'PNQA','Fictional penalty firm')`;
 for(const role of ['PARTNER','MANAGER','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional penalty client',${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional penalty project','TAX-COMP',${actors.MANAGER.staff_id})`;
 for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;
 // The new accounts ship as Drafts; here they are approved directly (the catalogue approval has its own tests).
 await tx`update erp_private.account_catalog set status='Active' where code in ('65045','21616','21617','21618','21619')`;
 await mapAllAccounts(tx,as,C);
 await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional legal company evidence',year_end_month=12,year_end_day=31 where client_id=${C}`;
 await readyForLedger(tx,C);
 const ledger=(role,p)=>as(role,a=>ledgerAction(tx,a,{project_id:P,...p},{}));
 const l=await ledger('MANAGER',{action:'ledger_period_create',starts_on:'2026-01-01',ends_on:'2026-12-31'});
 const pen=(role,p)=>ledger(role,{action:'ledger_tax_penalty_create',period_id:l.period_id,...p});
 const ok={tax_head:'VAT',period_month:'2026-10',journal_date:'2026-11-25',penalty:1000,interest:250,evidence:'iTax ledger 25 Nov 2026, VAT October late filing'};
 await assert.rejects(pen('ASSISTANT',{...ok,tax_head:'Stamp duty'}),/tax head/);
 await assert.rejects(pen('ASSISTANT',{...ok,evidence:'short'}),/KRA source/);
 await assert.rejects(pen('ASSISTANT',{...ok,journal_date:'2027-01-05'}),/within this financial year/);
 await assert.rejects(pen('ASSISTANT',{...ok,penalty:0,interest:0}),/penalty, the interest or both/);
 const j=await pen('ASSISTANT',ok);assert.equal(j.reference,'TAX-PEN-VAT-2026-10');assert.equal(j.total,1250);
 await assert.rejects(pen('ASSISTANT',ok),/still waiting for review/);
 const lines=await tx`select account_code,debit::float8 d,credit::float8 c from erp_private.ledger_lines where journal_id=${j.journal_id} order by account_code`;
 assert.deepEqual(lines.map(x=>[x.account_code,x.d,x.c]),[['21618',0,1000],['21619',0,250],['65040',1000,0],['65045',250,0]]);
 const jr=async jid=>ledger('ASSISTANT',{action:'ledger_journal_read',period_id:l.period_id,journal_id:jid});
 let x=await jr(j.journal_id);await ledger('ASSISTANT',{action:'ledger_journal_submit',period_id:l.period_id,journal_id:j.journal_id,revision:x.journal.revision});await checkJournal(tx,j.journal_id);
 x=await jr(j.journal_id);await ledger('MANAGER',{action:'ledger_journal_review',period_id:l.period_id,journal_id:j.journal_id,revision:x.journal.revision,status:'Posted',review_note:'Fictional independent review of the KRA charge.'});
 assert.equal((await tx`select status from erp_private.ledger_journals where journal_id=${j.journal_id}`)[0].status,'Posted');
 const j2=await pen('ASSISTANT',{...ok,penalty:0,interest:40});assert.equal(j2.reference,'TAX-PEN-VAT-2026-10-2','a later charge for the same month gets the next number');
 assert.equal((await tx`select count(*)::int n from erp_private.ledger_sources where source_kind=${PENALTY_SOURCE}`)[0].n,2);
 const cat=await tx`select code,catalog_version from erp_private.account_catalog where code in ('65045','21616','21617','21618','21619') order by code`;
 assert.deepEqual(cat.map(r=>r.code),['21616','21617','21618','21619','65045']);assert.ok(cat.every(r=>r.catalog_version==='COA-2026-12-18-TAX'));
 await tx`insert into erp_private.tax_cases(project_id,kind,starts_on,ends_on,status,prepared_by,result) values(${P},'SEPT','2026-10-01','2026-10-31','Draft',${actors.ASSISTANT.staff_id},'{}')`;
 await assert.rejects(tx`insert into erp_private.tax_cases(project_id,kind,starts_on,ends_on,status,prepared_by,result) values(${P},'Excise duty','2026-10-01','2026-10-31','Draft',${actors.ASSISTANT.staff_id},'{}')`,/kind_check/);
});
