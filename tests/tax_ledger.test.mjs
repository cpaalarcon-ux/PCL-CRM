// Ledger tab of the client tax area (28 Dec 2026): approved return, payments, the iTax ledger and the sign-off, month by month.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {ledgerPeriods,reconProblem,headOf,LEDGER_KINDS} from '../supabase/functions/staff-workspace-v12/tax-ledger-rules.mjs';
import {createTaxLedgerUI,ledgerDetailHtml} from '../staff-tax-ledger.mjs';
import {tccBadge} from '../staff-tax-area.mjs';
import {ACTION_RIGHTS} from '../staff-action-rights.mjs';
import {areaForStaffAction} from '../supabase/functions/staff-workspace-v12/staff-access-control.mjs';
const require=createRequire(import.meta.url),root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8');
const CASES=[{case_id:'v1',kind:'VAT',starts_on:'2026-10-01',ends_on:'2026-10-31',status:'Filed',amendment_no:0,result:{payable:1000}},
 {case_id:'v2',kind:'VAT',starts_on:'2026-11-01',ends_on:'2026-11-30',status:'Draft',amendment_no:0,result:{payable:700}},
 {case_id:'p1',kind:'PAYE',starts_on:'2026-10-01',ends_on:'2026-10-31',status:'Locked',amendment_no:0,result:{paye:500}},
 {case_id:'n1',kind:'NSSF',starts_on:'2026-10-01',ends_on:'2026-10-31',status:'Filed',amendment_no:0,result:{amount:90}}];
const LINKS=[{link_id:'l1',case_id:'v1',bank_row_id:'b1',amount:1000,prn:'PRN1'}];
const recon=(o={})=>({recon_id:'r1',kind:'VAT',starts_on:'2026-10-01',ends_on:'2026-10-31',tax_due:1000,paid:1000,nexus_balance:0,read_on:'2026-12-11',itax_principal:0,itax_penalty:0,itax_interest:0,difference:0,itax_reference:'General ledger',explanation:null,status:'Recorded',prepared_by_name:'Assistant B',prepared_at:'2026-12-11T08:00:00Z',...o});

test('each period: balance in Nexus, the latest reading, and a state in plain words',()=>{
 const of=recons=>ledgerPeriods({cases:CASES,links:LINKS,recons});
 const at=(list,kind,from='2026-10-01')=>list.find(p=>p.kind===kind&&p.starts_on===from);
 const none=of([]);
 assert.equal(none.length,3,'NSSF is not on the iTax ledger');assert.equal(headOf('PAYE'),'Income tax');assert.ok(!LEDGER_KINDS.includes('SHIF'));
 assert.equal(at(none,'VAT').state,'to_reconcile');assert.equal(at(none,'VAT').balance,0);assert.equal(at(none,'PAYE').state,'unpaid');assert.equal(at(none,'VAT','2026-11-01').state,'not_approved');
 assert.equal(at(of([recon()]),'VAT').state,'waiting');
 assert.equal(at(of([recon({status:'Signed off'})]),'VAT').state,'reconciled');
 assert.equal(at(of([recon({status:'Signed off',itax_principal:1200,difference:-1200})]),'VAT').state,'difference');
 assert.equal(at(of([recon({status:'Signed off',itax_penalty:50})]),'VAT').state,'owing','a penalty on iTax is never shown as settled');
 assert.equal(at(of([recon({status:'Returned'})]),'VAT').state,'returned');
 assert.equal(at(of([recon({status:'Signed off',paid:400})]),'VAT').state,'changed','a payment linked after the sign-off reopens the month');
 const two=at(of([recon({recon_id:'old',status:'Returned',prepared_at:'2026-12-01T08:00:00Z'}),recon()]),'VAT');assert.equal(two.recon.recon_id,'r1');assert.equal(two.earlier,1);
});

test('what may be saved: approved return, a real date, amounts, a reference, and an explanation when it does not agree',()=>{
 const [vat]=ledgerPeriods({cases:CASES.slice(0,1),links:LINKS,recons:[]}),ok={read_on:'2026-12-11',itax_principal:0,itax_penalty:0,itax_interest:0,itax_reference:'General ledger',explanation:''},say=o=>reconProblem(vat,{...ok,...o},'2026-12-28');
 assert.equal(say({}),'');assert.match(say({read_on:'2026-12-29'}),/not in the future/);assert.match(say({read_on:'2026-10-31'}),/after the period ended/);
 assert.match(say({itax_principal:null}),/Enter the iTax amounts/);assert.match(say({itax_reference:'x'}),/reference/);
 assert.match(say({itax_principal:1200}),/differ by KES -1200/);assert.match(say({itax_interest:5}),/penalty or interest/);assert.equal(say({itax_principal:1200,explanation:'Payment not yet allocated on iTax.'}),'');
 assert.match(reconProblem({...vat,approved:false},ok,'2026-12-28'),/Approve the return first/);assert.match(reconProblem({...vat,recon:{status:'Recorded'}},ok,'2026-12-28'),/waiting for sign-off/);
});

test('the screen: one table, the sign-off only for a reviewer, names escaped, TCC in the heading',async()=>{
 const [p]=ledgerPeriods({cases:CASES.slice(0,1),links:LINKS,recons:[recon({prepared_by_name:'<b>B</b>'})]});
 const h=ledgerDetailHtml(p,{canRecord:true,canDecide:true});
 assert.match(h,/Tax due on the approved return<\/th><td class="num">1,000\.00/);assert.match(h,/\(1,000\.00\)<\/td><td>PRN PRN1/);assert.match(h,/Agrees/);assert.match(h,/&lt;b&gt;B/);
 assert.match(h,/value="Signed off"/);assert.doesNotMatch(h,/Compare with iTax|Read iTax again/,'a waiting reading is decided first');
 assert.doesNotMatch(ledgerDetailHtml(p,{canRecord:true,canDecide:false}),/Sign off</);
 assert.doesNotMatch(ledgerDetailHtml({...p,recon:{...p.recon,stale:true}},{canDecide:true}),/value="Signed off"/,'changed figures can only be returned');
 const calls=[];let drawn=0;const ui=createTaxLedgerUI({request:async q=>{calls.push(q);return {today:'2026-12-28',heads:['VAT','Income tax'],periods:ledgerPeriods({cases:CASES,links:LINKS,recons:[]}),can_sign:true};},canRecord:()=>true,onChange:()=>drawn++});
 assert.match(ui.html('c1',2026),/Loading/);await new Promise(r=>setTimeout(r,0));assert.equal(drawn,1);assert.deepEqual(calls,[{action:'tax_ledger_read',client_id:'c1',year:2026}]);
 assert.match(ui.html('c1',2026),/VAT, Oct 2026/);ui.handle('ledger-head','Income tax');assert.match(ui.html('c1',2026),/PAYE, Oct 2026/);
 ui.handle('ledger-record');assert.match(ui.html('c1',2026),/data-taxarea-reconform/);assert.equal(ui.handle('month','x'),false);
 assert.match(tccBadge({tcc_status:'Valid',tcc_expires_on:'2027-06-30',checked_on:'2026-12-01'},'2026-12-28'),/good.*TCC valid to 2027-06-30/);
 assert.match(tccBadge({tcc_status:'Valid',tcc_expires_on:'2026-12-01',checked_on:'2026-11-01'},'2026-12-28'),/TCC expired/);assert.match(tccBadge(null,'2026-12-28'),/not checked/);
});

test('rights and wiring',()=>{
 const right=op=>ACTION_RIGHTS.find(r=>r.code==='taxrecon.'+op);
 assert.deepEqual([right('view').routes,right('create').routes,right('review').routes],[['tax_ledger_read'],['tax_ledger_record'],['tax_ledger_decide']]);assert.deepEqual(right('review').roles,['PARTNER','MANAGER']);
 for(const a of ['tax_ledger_read','tax_ledger_record','tax_ledger_decide'])assert.equal(areaForStaffAction(a),'projects');
 assert.match(rd('supabase/functions/staff-workspace-v12/index.ts'),/const taxLedger=await taxLedgerAction\(tx,a,p\)/);
 assert.doesNotMatch(rd('supabase/functions/staff-workspace-v12/tax-ledger-actions.ts'),/insert into|update erp_private|ledger_journals/i,'it saves only through the two checked functions');
});

test('database: recorded by one person, signed off by another, never edited, reopened when a payment changes',async t=>{
 const {PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
 globalThis.Deno=globalThis.Deno||{env:{get:k=>k==='SUPABASE_URL'?'https://yfjiculexbzpkvtapudk.supabase.co':''}};
 const {taxLedgerAction}=await import('../supabase/functions/staff-workspace-v12/tax-ledger-actions.ts');
 const db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),F2=id(),C=id(),P=id(),V=id(),DRAFT=id(),actors={};t.after(()=>db.close());
 const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
 async function as(who,fn){const a=actors[who];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'TLQA','Fictional ledger firm'),(${F2},'TLQB','Fictional other firm')`;
 for(const [who,role,firm] of [['MANAGER','MANAGER',F],['MANAGER2','MANAGER',F],['ASSISTANT','ASSISTANT',F],['SUPERVISOR','SUPERVISOR',F],['OUTSIDER','MANAGER',F2]]){const a=actors[who]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};
  await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${who},${who.toLowerCase()},${'Fictional '+who},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${firm},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,year_end_month,year_end_day) values(${C},'Fictional Ledger Ltd',${actors.MANAGER.staff_id},12,31)`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional tax project','TAX-COMP',${actors.MANAGER.staff_id})`;
 for(const who of ['MANAGER','MANAGER2','ASSISTANT','SUPERVISOR'])await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[who].staff_id},${F},${actors[who].category_code})`;
 // Two returns: one approved with a figure, one still a draft. The replica role skips the preparation workflow, which has its own tests.
 await db.exec(`set session_replication_role=replica`);
 await tx`insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,status,result,review_snapshot,prepared_by,reviewed_by) values(${V},${P},'VAT','2026-01-01','2026-01-31','Locked','{"payable":1000}','{"result":{"payable":1000}}',${actors.ASSISTANT.staff_id},${actors.MANAGER.staff_id}),(${DRAFT},${P},'VAT','2026-02-01','2026-02-28','Draft','{"payable":10}',null,${actors.ASSISTANT.staff_id},null)`;
 await db.exec(`set session_replication_role=origin`);
 const act=(who,p)=>as(who,a=>taxLedgerAction(tx,a,p)),read=async(who='MANAGER')=>(await act(who,{action:'tax_ledger_read',client_id:C,year:2026})).periods.find(p=>p.case_id===V);
 const row={action:'tax_ledger_record',case_id:V,read_on:'2026-02-25',itax_principal:'1,000',itax_penalty:'',itax_interest:'0',itax_reference:'General ledger VAT'};
 assert.equal((await read('ASSISTANT')).state,'unpaid');
 await assert.rejects(act('OUTSIDER',{action:'tax_ledger_read',client_id:C}),/./);await assert.rejects(act('OUTSIDER',row),/./);
 await assert.rejects(act('ASSISTANT',{...row,case_id:DRAFT}),/Approve the return first/);
 await assert.rejects(act('ASSISTANT',{...row,itax_principal:'1200'}),/Explain the difference/);
 const first=await act('ASSISTANT',row);
 await assert.rejects(act('ASSISTANT',row),/waiting for sign-off/);
 await assert.rejects(act('ASSISTANT',{action:'tax_ledger_decide',recon_id:first.recon_id,decision:'Signed off'}),/Manager or Partner/);
 await assert.rejects(act('SUPERVISOR',{action:'tax_ledger_decide',recon_id:first.recon_id,decision:'Signed off'}),/Manager or Partner/);
 await assert.rejects(act('MANAGER',{action:'tax_ledger_decide',recon_id:first.recon_id,decision:'Returned',note:'short'}),/at least 10/);
 await act('MANAGER',{action:'tax_ledger_decide',recon_id:first.recon_id,decision:'Signed off'});
 let p=await read();assert.equal(p.state,'owing','iTax and Nexus agree, but the tax is still unpaid');assert.equal(p.recon.decided_by_name,'Fictional MANAGER');
 await assert.rejects(act('MANAGER2',{action:'tax_ledger_decide',recon_id:first.recon_id,decision:'Returned',note:'Changed my mind on this one.'}),/already decided/);
 await assert.rejects(tx`update erp_private.tax_period_reconciliations set itax_principal=5 where recon_id=${first.recon_id}`,/already decided/);await assert.rejects(tx`delete from erp_private.tax_period_reconciliations`,/./);
 await assert.rejects(as('MANAGER',()=>tx`insert into erp_private.tax_period_reconciliations(client_id,project_id,case_id,kind,starts_on,ends_on,tax_due,paid,read_on,itax_principal,itax_reference,prepared_by) values(${C},${P},${V},'VAT','2026-01-01','2026-01-31',1,1,'2026-02-25',0,'x-1',${actors.MANAGER.staff_id})`),/permission denied/);
 // A payment linked later changes the figure that was signed off.
 await db.exec(`set session_replication_role=replica`);await tx`insert into erp_private.tax_payment_links(client_id,case_id,bank_row_id,amount,prn,linked_by) values(${C},${V},${id()},1000,'PRN77',${actors.ASSISTANT.staff_id})`;await db.exec(`set session_replication_role=origin`);
 p=await read();assert.equal(p.state,'changed');assert.equal(p.balance,0);
 const second=await act('MANAGER',{...row,itax_principal:'0'});
 await assert.rejects(act('MANAGER',{action:'tax_ledger_decide',recon_id:second.recon_id,decision:'Signed off',note:'My own record, I am sure.'}),/different Manager or Partner/);
 await act('MANAGER2',{action:'tax_ledger_decide',recon_id:second.recon_id,decision:'Signed off'});
 p=await read();assert.equal(p.state,'reconciled');assert.equal(p.earlier,1);assert.deepEqual(p.prns,['PRN77']);
});
