// Tax & Returns working area, step 6 (17 Dec 2026): period reports. Week, month, quarter of the client's year, financial year and
// custom dates, with This period and Year to date from the client's own financial year start. No last-year column, no KRA comparison.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {reportWindow,taxHeadReport,returnsReport,latestVersions} from '../supabase/functions/staff-workspace-v12/tax-report-rules.mjs';
import {reportHtml,ITAX_TABS} from '../staff-tax-area.mjs';
import {areaForStaffAction} from '../supabase/functions/staff-workspace-v12/staff-access-control.mjs';
import {mapAllAccounts,readyForLedger} from './helpers/client-mappings.mjs';
const require=createRequire(import.meta.url),root=path.resolve(import.meta.dirname,'..');
const fy={starts_on:'2026-07-01',ends_on:'2027-06-30'};

test('report windows follow the client year: quarters, year, week, custom; YTD from the year start',()=>{
 const q=reportWindow({basis:'quarter',on:'2026-11-15',fy,today:'2027-03-01'});
 assert.deepEqual([q.starts_on,q.ends_on,q.ytd_starts_on,q.provisional],['2026-10-01','2026-12-31','2026-07-01',false]);
 const q4=reportWindow({basis:'quarter',on:'2027-06-30',fy,today:'2027-03-01'});assert.deepEqual([q4.starts_on,q4.ends_on,q4.provisional],['2027-04-01','2027-06-30',true]);
 const m=reportWindow({basis:'month',on:'2027-02-10',fy,today:'2027-03-01'});assert.deepEqual([m.starts_on,m.ends_on,m.ytd_starts_on],['2027-02-01','2027-02-28','2026-07-01']);
 const y=reportWindow({basis:'year',on:'2026-08-01',fy,today:'2027-08-01'});assert.deepEqual([y.starts_on,y.ends_on,y.provisional],['2026-07-01','2027-06-30',false]);
 const w=reportWindow({basis:'week',on:'2026-12-17',fy,today:'2027-01-30'});assert.deepEqual([w.starts_on,w.ends_on,w.provisional],['2026-12-14','2026-12-20',true],'Monday to Sunday, always provisional');
 const c=reportWindow({basis:'custom',from:'2026-09-05',to:'2026-10-20',fy,today:'2027-01-01'});assert.equal(c.provisional,true);assert.equal(c.ytd_starts_on,'2026-07-01');
 assert.match(reportWindow({basis:'custom',from:'2026-06-01',to:'2026-10-20',fy}).problem,/within one financial year/);
 assert.match(reportWindow({basis:'custom',from:'2026-10-20',to:'2026-10-01',fy}).problem,/on or before/);
 assert.match(reportWindow({basis:'fortnight',on:'2026-10-01',fy}).problem,/Choose/);
});

test('tax heads: opening balances stay out of the movements; This period and YTD only',()=>{
 const w=reportWindow({basis:'month',on:'2026-10-15',fy,today:'2027-01-01'});
 const r=taxHeadReport([
  {account_code:'21020',journal_date:'2026-07-01',kind:'Opening',debit:0,credit:500},
  {account_code:'21020',journal_date:'2026-08-31',kind:'Sales',debit:0,credit:1600},
  {account_code:'21020',journal_date:'2026-10-31',kind:'Sales',debit:0,credit:800},
  {account_code:'21020',journal_date:'2026-10-20',kind:'Adjustment',debit:300,credit:0},
  {account_code:'21020',journal_date:'2026-11-05',kind:'Sales',debit:0,credit:999},
  {account_code:'40000',journal_date:'2026-10-05',kind:'Sales',debit:0,credit:5000},
 ],w);
 assert.equal(r.rows.length,1);const v=r.rows[0];
 assert.deepEqual(v.period,{charged:800,cleared:300,net:500});assert.deepEqual(v.ytd,{charged:2400,cleared:300,net:2100});
 assert.equal(v.opening,500);assert.equal(v.closing,2600);assert.equal(v.tax_head,'VAT');
 assert.ok(!('last_year' in v)&&!('kra' in v));
});

test('returns: latest version only, filed/late/overdue, due and paid for the period and YTD',()=>{
 const w=reportWindow({basis:'month',on:'2026-10-15',fy,today:'2026-12-01'});
 const cases=latestVersions([
  {case_id:'a0',project_id:'p',kind:'VAT',starts_on:'2026-10-01',ends_on:'2026-10-31',amendment_no:0,status:'Filed',result:{payable:100},filed_on:'2026-11-19',due_on:'2026-11-20'},
  {case_id:'a1',project_id:'p',kind:'VAT',starts_on:'2026-10-01',ends_on:'2026-10-31',amendment_no:1,status:'Filed',result:{payable:150},filed_on:'2026-11-25',due_on:'2026-11-20'},
  {case_id:'b',project_id:'p',kind:'PAYE',starts_on:'2026-09-01',ends_on:'2026-09-30',amendment_no:0,status:'Locked',result:{paye:40},due_on:'2026-10-09'},
 ]);
 assert.deepEqual(cases.map(c=>c.case_id).sort(),['a1','b']);
 const r=returnsReport(cases,{a1:150},w,'2026-12-01');
 assert.deepEqual(r.period,{returns:1,filed:1,filed_late:1,outstanding:0,overdue:0,due:150,paid:150});
 assert.deepEqual(r.ytd,{returns:2,filed:1,filed_late:1,outstanding:1,overdue:1,due:190,paid:150});
});

test('screen and wiring: Reports tab, provisional badge, two columns, read-only route in the projects area',()=>{
 assert.ok(ITAX_TABS.includes('Reports'));
 const w=reportWindow({basis:'week',on:'2026-12-17',fy,today:'2027-01-30'});
 const h=reportHtml({window:{...w},tax_heads:taxHeadReport([{account_code:'21600',journal_date:'2026-12-15',kind:'Payroll',debit:0,credit:70}],w),returns:returnsReport([],{},w,'2027-01-30'),note:'Note'},{basis:'week'});
 assert.match(h,/Provisional/);assert.match(h,/This period/);assert.match(h,/Year to date/);assert.match(h,/PAYE/);
 assert.doesNotMatch(h,/last year|Last year|KRA pre-filled|Difference/);
 assert.match(reportHtml(null,{basis:'custom'}),/name="from"/);
 assert.equal(areaForStaffAction('tax_report_read'),'projects');
 const act=fs.readFileSync(path.join(root,'supabase/functions/staff-workspace-v12/tax-report-actions.ts'),'utf8');
 assert.doesNotMatch(act,/\b(insert|update|delete)\s+(into|erp_private|from)/i);assert.match(act,/client_allowed/);assert.match(act,/project_allowed/);
 assert.match(fs.readFileSync(path.join(root,'supabase/functions/staff-workspace-v12/index.ts'),'utf8'),/const taxReport=await taxReportAction\(tx,a,p\)/);
});

test('database: the report reads the client year from its ledger and counts its returns',async t=>{
 const {PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
 globalThis.Deno=globalThis.Deno||{env:{get:k=>k==='SUPABASE_URL'?'https://yfjiculexbzpkvtapudk.supabase.co':''}};
 const {ledgerAction}=await import('../supabase/functions/staff-workspace-v12/ledger-actions.ts');
 const {taxReportAction}=await import('../supabase/functions/staff-workspace-v12/tax-report-actions.ts');
 const db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),actors={};t.after(()=>db.close());
 const tx=async(parts,...v)=>(await db.query(parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),''),v)).rows;tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
 async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await db.exec('update erp_private.services set needs_opening_tb=false');
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'RPQA','Fictional report firm')`;
 for(const role of ['PARTNER','MANAGER','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional report client',${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional report project','TAX-COMP',${actors.MANAGER.staff_id})`;
 for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;
 await mapAllAccounts(tx,as,C);
 await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional legal company evidence',year_end_month=6,year_end_day=30 where client_id=${C}`;
 await readyForLedger(tx,C);
 await as('MANAGER',a=>ledgerAction(tx,a,{project_id:P,action:'ledger_period_create',starts_on:'2026-07-01',ends_on:'2027-06-30'},{}));
 await tx`insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,status,prepared_by,reviewed_by,review_snapshot,result) values(${id()},${P},'VAT','2026-10-01','2026-10-31','Locked',${actors.ASSISTANT.staff_id},${actors.MANAGER.staff_id},${tx.json({result:{payable:250}})},'{}')`;
 await tx`insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,status,prepared_by,result) values(${id()},${P},'VAT','2026-06-01','2026-06-30','Draft',${actors.ASSISTANT.staff_id},'{}')`;
 const r=await as('ASSISTANT',a=>taxReportAction(tx,a,{action:'tax_report_read',client_id:C,basis:'quarter',on:'2026-11-10'}));
 assert.deepEqual([r.window.starts_on,r.window.ends_on,r.window.ytd_starts_on],['2026-10-01','2026-12-31','2026-07-01']);
 assert.equal(r.returns.period.returns,1);assert.equal(r.returns.period.due,250);assert.equal(r.returns.ytd.returns,1,'the June return belongs to the previous client year');
 assert.deepEqual(r.tax_heads.rows,[]);
 await assert.rejects(as('ASSISTANT',a=>taxReportAction(tx,a,{action:'tax_report_read',client_id:C,basis:'custom',from:'2026-06-01',to:'2026-08-01'})),/within one financial year/);
});
