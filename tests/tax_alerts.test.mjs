// Tax & Returns working area, step 7 (17 Dec 2026): compliance alert register. Red and amber alerts from the ERP's own records;
// none compare the ERP with KRA pre-filled returns or KRA CSV files. Red alerts are sent to the client owner and its tax leads.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {clientAlerts,alertTotals,ALERT_KINDS} from '../supabase/functions/staff-workspace-v12/tax-alert-rules.mjs';
import {alertsHtml,AREA_TABS} from '../staff-tax-area.mjs';
import {areaForStaffAction} from '../supabase/functions/staff-workspace-v12/staff-access-control.mjs';
import {ACTION_RIGHTS} from '../supabase/functions/staff-workspace-v12/staff-action-rights.mjs';
const require=createRequire(import.meta.url),root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8');
const client={client_id:'c1',company_name:'Fictional Ltd'},today='2026-12-17';
const p=(x)=>({code:'VAT',label:'VAT',starts_on:'2026-11-01',ends_on:'2026-11-30',key:'VAT:2026-11-01',due_on:'2026-12-20',state:'not_started',state_label:'Not started',overdue:false,...x});

test('alert rules: overdue, due soon, approved not filed, returned, unpaid, TB transfer, notices, TCC, iTax ledger',()=>{
 const a=clientAlerts({client,today,
  periods:[p({key:'VAT:2026-10-01',starts_on:'2026-10-01',ends_on:'2026-10-31',due_on:'2026-11-20',overdue:true,state:'overdue',state_label:'Overdue'}),p({}),
   p({code:'PAYE',label:'PAYE',key:'PAYE:2026-11-01',due_on:'2026-12-09',state:'filed_on_time'}),p({key:'X:1',state:'approved',due_on:'2026-12-19'}),p({key:'X:2',state:'returned',due_on:'2027-01-20'}),p({})],
  filedCases:[{case_id:'f1',kind:'VAT',starts_on:'2026-09-01',ends_on:'2026-09-30',result:{payable:100,eligible_input:40},paid:60,due_on:'2026-10-20',transfer_posted:false},
   {case_id:'f2',kind:'VAT',starts_on:'2026-08-01',ends_on:'2026-08-31',result:{payable:100,eligible_input:40},paid:100,due_on:'2026-09-20',transfer_posted:true}],
  notices:[{case_id:'n1',notice_type:'Assessment',notice_reference:'KRA/1',tax_head:'VAT',deadline_date:'2026-12-20',status:'Open'},{case_id:'n2',notice_type:'Query',deadline_date:'2027-02-01',status:'Open'}],
  check:{checked_on:'2026-12-11',tcc_expires_on:'2027-01-05',balances:[{tax_head:'VAT',main_balance:500,penalty_interest:20},{tax_head:'PAYE',main_balance:0,penalty_interest:0}]}});
 const kinds=a.map(x=>`${x.tone}:${x.kind}`);
 assert.deepEqual(kinds.filter(k=>k.startsWith('red')).sort(),['red:filed_not_paid','red:notice_deadline','red:return_overdue']);
 assert.deepEqual(kinds.filter(k=>k.startsWith('amber')).sort(),['amber:approved_not_filed','amber:due_soon','amber:itax_balance','amber:returned','amber:tcc_expiring','amber:transfer_not_posted']);
 assert.equal(a[0].tone,'red','red first');assert.equal(a.filter(x=>x.kind==='due_soon').length,1,'one alert per period');
 assert.match(a.find(x=>x.kind==='itax_balance').title,/520\.00/);
 assert.deepEqual(alertTotals(a),{red:3,amber:6,clients:1});
 assert.ok(!Object.keys(ALERT_KINDS).some(k=>/kra_csv|prefill|mismatch/i.test(k)),'no KRA pre-filled comparison alerts');
 assert.equal(clientAlerts({client,today,check:{checked_on:'2026-12-01',tcc_expires_on:'2026-12-01',balances:[]}})[0].kind,'tcc_expired');
});

test('screen and wiring: Alerts tab, notify button for leaders only, routes and rights',()=>{
 assert.ok(AREA_TABS.includes('Alerts'));
 const x={alerts:clientAlerts({client,today,periods:[p({overdue:true})]}),totals:{red:1,amber:0,clients:1},tones:{red:'Act now',amber:'Coming up'},note:'n'};
 assert.match(alertsHtml({...x,can_notify:true},{}),/data-taxarea="alerts-notify"/);assert.doesNotMatch(alertsHtml({...x,can_notify:false},{}),/alerts-notify/);
 assert.match(alertsHtml(x,{sent:{notifications_sent:2,red_alerts:1}}),/2 notification\(s\) sent/);
 assert.equal(areaForStaffAction('tax_alerts_read'),'projects');assert.equal(areaForStaffAction('tax_alerts_notify'),'projects');
 const row=ACTION_RIGHTS.find(r=>r.code==='taxalert.create');assert.deepEqual(row.routes,['tax_alerts_notify']);assert.deepEqual([...row.roles].sort(),['MANAGER','PARTNER']);
 assert.equal(rd('staff-action-rights.mjs'),rd('supabase/functions/staff-workspace-v12/staff-action-rights.mjs'));
 const act=rd('supabase/functions/staff-workspace-v12/tax-alert-actions.ts');assert.doesNotMatch(act,/insert into|update erp_private|delete from/i);assert.match(act,/tax_alert_notify/);
});

test('database: red alerts reach the owner and tax leads once a day; only Managers and Partners send them',async t=>{
 const {PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
 globalThis.Deno=globalThis.Deno||{env:{get:k=>k==='SUPABASE_URL'?'https://yfjiculexbzpkvtapudk.supabase.co':''}};
 const {taxAlertAction}=await import('../supabase/functions/staff-workspace-v12/tax-alert-actions.ts');
 const db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),actors={};t.after(()=>db.close());
 const tx=async(parts,...v)=>(await db.query(parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),''),v)).rows;tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
 async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'ALQA','Fictional alert firm')`;
 for(const role of ['PARTNER','MANAGER','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,year_end_month,year_end_day) values(${C},'Fictional alert client',${actors.PARTNER.staff_id},12,31)`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional alert project','TAX-COMP',${actors.PARTNER.staff_id})`;
 for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;
 const N=id();await tx`insert into erp_private.kra_cases(case_id,client_id,handling_firm_id,notice_type,tax_head,notice_reference,period_start,period_end,notice_date,received_on,deadline_date,summary,status,logged_by) values(${N},${C},${F},'Assessment','VAT','KRA/FICT/1','2026-01-01','2026-01-31',current_date-10,current_date-9,current_date+3,'Fictional assessment notice for VAT','Open',${actors.MANAGER.staff_id})`;
 const r=await as('ASSISTANT',a=>taxAlertAction(tx,a,{action:'tax_alerts_read',client_id:C}));
 const red=r.alerts.filter(x=>x.tone==='red');assert.equal(red.length,1);assert.equal(red[0].kind,'notice_deadline');assert.equal(r.can_notify,false);
 await assert.rejects(as('ASSISTANT',a=>taxAlertAction(tx,a,{action:'tax_alerts_notify',client_id:C})),/Only a Manager or Partner/);
 const s=await as('MANAGER',a=>taxAlertAction(tx,a,{action:'tax_alerts_notify',client_id:C}));
 assert.equal(s.red_alerts,1);assert.equal(s.notifications_sent,2,'owner (Partner) and the Manager tax lead, not the Assistant');
 assert.equal((await as('MANAGER',a=>taxAlertAction(tx,a,{action:'tax_alerts_notify',client_id:C}))).notifications_sent,0,'once a day');
 const got=await tx`select recipient_id,message from erp_private.notifications where event_key like 'taxalert:%'`;
 assert.deepEqual(got.map(g=>g.recipient_id).sort(),[actors.PARTNER.staff_id,actors.MANAGER.staff_id].sort());assert.match(got[0].message,/^Tax alert · Fictional alert client: KRA Assessment KRA\/FICT\/1 is due in [234] days/);
});
