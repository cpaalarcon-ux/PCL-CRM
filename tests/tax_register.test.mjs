// The tax register: one line for each client, return and period. It reads what the calendar reads, under the same access rules, and adds who works on it, the payment and what needs attention.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {taxRegisterPage,registerExceptions,pageOfPeriod,complianceCalendarPage} from '../supabase/functions/staff-workspace-v12/tax-area-rules.mjs';
import {taxRegisterHtml,createTaxAreaUI} from '../staff-tax-area.mjs';
import {nameAndNumber} from '../staff-numbers.mjs';
const {taxAreaAction}=await import('../supabase/functions/staff-workspace-v12/tax-area-actions.ts');
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const held=code=>({obligation_code:code,registered:'YES',applicable:'YES'}),esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
test('the register lists every return once, counts returns, sorts by due date and agrees with the calendar',async()=>{
 const clients=['Beta','Alpha','Gamma'].map((company_name,i)=>({client_id:'c'+i,company_name,obligations:[held('VAT'),held('PAYE')]}));
 const cases=[{case_id:'k1',client_id:'c0',project_id:'p',kind:'VAT',starts_on:'2026-11-01',ends_on:'2026-11-30',status:'Returned',amendment_no:0}];
 const source={cases,filings:[],dues:[],declarations:[]},date={month:'2026-12',today:'2026-12-12'};
 async function* loadBatches(){yield {...source,clients:clients.slice(0,2)};yield {...source,clients:clients.slice(2)};}
 const all=await taxRegisterPage({...date,loadBatches}),calendar=await complianceCalendarPage({...date,page:0,loadBatches});
 assert.equal(all.total,6);assert.equal(all.views.all,6);assert.deepEqual(all.totals,calendar.totals);assert.equal(new Set(all.lines.map(l=>l.client_id+l.key)).size,6);
 assert.deepEqual(all.lines.map(l=>l.company_name+' '+l.code),['Alpha PAYE','Beta PAYE','Gamma PAYE','Alpha VAT','Beta VAT','Gamma VAT']);assert.ok(all.lines.every(l=>l.year===2026));
 for(const view of Object.keys(all.views)){const r=await taxRegisterPage({...date,loadBatches,view});assert.equal(r.total,r.views[view],view);}
 const pages=await Promise.all([0,4].map(offset=>taxRegisterPage({...date,loadBatches,offset,size:4})));assert.deepEqual(pages.flatMap(p=>p.lines),all.lines);
 const vat=await taxRegisterPage({...date,loadBatches,code:'VAT',sort:'client'});assert.deepEqual(vat.lines.map(l=>l.company_name),['Alpha','Beta','Gamma']);assert.equal(vat.views.all,3);
 const line=all.lines.find(l=>l.case_id==='k1');
 assert.deepEqual(registerExceptions(line,{notices:[{client_id:'c0',tax_head:'VAT',period_start:'2026-10-01',period_end:'2026-11-30'},{client_id:'c1',tax_head:'VAT',period_start:'2026-11-01',period_end:'2026-11-30'},{client_id:'c0',tax_head:'PAYE',period_start:'2026-11-01',period_end:'2026-11-30'}],findings:2}),['Open KRA notice','2 open findings','Returned to the preparer']);
 const groups=[{periods:[{key:'a'},{key:'b'}]},{periods:[{key:'c'}]}];assert.equal(pageOfPeriod(groups,'c',2),1);assert.equal(pageOfPeriod(groups,'x',2),0);
});
test('a line shows its records as text, and opening it asks for that client, year and period',async()=>{
 const line={client_id:'c1',year:2026,key:'VAT:2026-11-01',company_name:'Beta <Ltd>',kra_pin:null,firm_codes:'FA',label:'Value Added Tax (VAT)',starts_on:'2026-11-01',ends_on:'2026-11-30',due_on:'2026-12-20',due_confirmed:false,internal_on:'2026-12-15',state:'not_started',state_label:'Not started',preparer:null,reviewer:null,payment_label:'No figure yet',amount_due:null,exceptions:['Open KRA notice']};
 const answer={month:'2026-12',lines:[line],codes:[{code:'VAT',label:'VAT'}],totals:{due:1},views:{all:1},offset:0,total:1};
 const html=taxRegisterHtml(answer,{esc});assert.match(html,/Beta &lt;Ltd&gt;/);assert.match(html,/No PIN recorded · FA/);assert.match(html,/internal 15 Dec 2026/);assert.match(html,/Open KRA notice/);assert.match(html,/Nov 2026/);
 assert.match(taxRegisterHtml({...answer,lines:[],totals:{due:0}},{esc}),/before concluding/);
 const host={innerHTML:'',querySelector:()=>null},asked=[],ui=createTaxAreaUI({esc,doc:{querySelector:q=>q==='#taxAreaCard'?host:null,addEventListener(){}},request:async p=>{asked.push(p);return p.action==='tax_calendar_read'?p.by==='return'?answer:{...answer,lines:undefined,rows:[]}:Promise.reject(Error('stop'));}});
 await ui.paint();assert.equal(asked[0].by,'return');assert.match(host.innerHTML,/Tax register · due in Dec 2026/);
 await ui.handle('layout','client');assert.equal(asked.at(-1).by,undefined);assert.match(host.innerHTML,/Compliance calendar/);
 await ui.handle('open-return','c1|2026|VAT:2026-11-01');assert.deepEqual([asked.at(-1).client_id,asked.at(-1).year,asked.at(-1).period,asked.at(-1).pane],['c1',2026,'VAT:2026-11-01','Returns']);
});
test('on the database: each role sees only the clients they can open, with preparer, reviewer, payment and notices',async t=>{
 const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),F2=id(),C=id(),C2=id(),P=id(),K=id(),actors={};t.after(()=>db.close());
 const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
 const as=async(role,p)=>{const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');return await taxAreaAction(tx,a,p);}finally{await db.exec('rollback');}};
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await db.exec('set session_replication_role=replica');
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'TREG','Fictional firm'),(${F2},'TOTH','Fictional other firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2099-12-31','Active','2020-01-01')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 const A=actors.ASSISTANT.staff_id,M=actors.MANAGER.staff_id;
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,kra_pin) values(${C},'Fictional Alpha',${A},'P051234567A'),(${C2},'Fictional Hidden',${M},null)`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F}),(${C2},${F2})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional tax','TAX-COMP',${M})`;
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${A},${F},'ASSISTANT'),(${P},${actors.SUPERVISOR.staff_id},${F},'SUPERVISOR')`;
 for(const client of [C,C2]){const profile=id();
  await tx`insert into erp_private.client_tax_profiles(profile_id,client_id,entity_type,residency,regime,obligations,effective_from,effective_to,notes,status,created_by) values(${profile},${client},'Company','Resident','Standard','{VAT}','2024-01-01','2099-12-31','Fictional','Draft',${M})`;
  await tx`insert into erp_private.client_tax_obligations(client_id,profile_id,obligation_code,effective_from,effective_to,registered,applicable,client_status) values(${client},${profile},'VAT','2024-01-01','2099-12-31','YES','YES','ACTIVE')`;}
 await tx`insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,status,prepared_by,reviewed_by,review_snapshot,result) values(${K},${P},'VAT','2026-11-01','2026-11-30','Locked',${A},${M},'{"result":{"payable":1000}}','{"payable":1000}')`;
 await tx`insert into erp_private.tax_payment_links(client_id,case_id,bank_row_id,amount,linked_by) values(${C},${K},${id()},400,${M})`;
 await tx`insert into erp_private.client_periods(client_id,starts_on,ends_on,internal_due_date,deadline_rule_reference,created_by) values(${C},'2026-11-01','2026-11-30','2026-12-15','Fictional',${M})`;
 await db.exec('set session_replication_role=origin');
 const ask={action:'tax_calendar_read',by:'return',month:'2026-12'},mine=await as('MANAGER',ask);
 assert.deepEqual(mine.lines.map(l=>l.company_name),['Fictional Alpha'],'a Manager sees only the clients of their firm');
 const l=mine.lines[0];assert.deepEqual([l.firm_codes,l.state,l.internal_on,l.preparer.full_name,l.preparer.staff_number,l.reviewer.full_name,l.amount_due,l.paid,l.payment],['TREG','approved','2026-12-15','Fictional ASSISTANT','ASSISTANT','Fictional MANAGER',1000,400,'part_paid']);
 const named=lines=>lines.map(x=>({...x,preparer:nameAndNumber(x.preparer),reviewer:nameAndNumber(x.reviewer)}));
 for(const role of ['SUPERVISOR','ASSISTANT'])assert.deepEqual(named((await as(role,ask)).lines),named(mine.lines),role+' sees the same line for the client they can open, and not the hidden one');
 // Reading only: the same people still cannot add or change an obligation, and an Intern reads none.
 const sql=async(role,q)=>{const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');return (await db.query(q)).rows;}finally{await db.exec('rollback');}};
 const count='select client_id from erp_private.client_tax_obligations',change=`update erp_private.client_tax_obligations set registered='NO' returning client_id`;
 assert.equal((await sql('INTERN',count)).length,0);assert.equal((await sql('MANAGER',change)).length,1);
 for(const role of ['SUPERVISOR','ASSISTANT']){assert.deepEqual((await sql(role,count)).map(r=>r.client_id),[C]);assert.equal((await sql(role,change)).length,0);
  await assert.rejects(()=>sql(role,`insert into erp_private.client_tax_obligations(client_id,profile_id,obligation_code,effective_from,effective_to,registered,applicable,client_status) select client_id,profile_id,'PAYE',effective_from,effective_to,registered,applicable,client_status from erp_private.client_tax_obligations limit 1`),/row-level security/);}
 // Tax work in a project they are not on: a filed return would look overdue, so the client is left out and counted instead.
 const P2=id();await db.exec('set session_replication_role=replica');
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P2},${C},${F},'Fictional other tax','TAX-COMP',${M})`;
 await tx`insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,status,prepared_by) values(${id()},${P2},'PAYE','2026-11-01','2026-11-30','Draft',${M})`;
 await db.exec('set session_replication_role=origin');
 const hidden=await as('ASSISTANT',ask);assert.deepEqual([hidden.total,hidden.left_out],[0,1]);assert.equal((await as('ASSISTANT',{...ask,by:undefined})).coverage.total,0);
 assert.match(taxRegisterHtml(hidden,{esc}),/1 client is not listed, because part of the tax work is in a project you are not on/);
 assert.deepEqual([(await as('MANAGER',ask)).total,(await as('MANAGER',ask)).left_out],[1,0]);
 const partner=await as('PARTNER',ask);assert.equal(partner.total,2);assert.equal(partner.lines.find(x=>x.company_name==='Fictional Hidden').preparer,null);
 assert.equal((await as('PARTNER',{...ask,view:'to_file'})).total,1);assert.equal((await as('PARTNER',{...ask,query:'hidden'})).total,1);assert.equal((await as('PARTNER',{...ask,code:'PAYE'})).total,0);
 await assert.rejects(()=>as('PARTNER',{...ask,code:'Nonsense'}));await assert.rejects(()=>as('PARTNER',{...ask,sort:'amount'}));
 // The firm filter counts left-out clients of that firm only, and a search never changes that count.
 assert.deepEqual([(await as('ASSISTANT',{...ask,firm_id:F})).left_out,(await as('ASSISTANT',{...ask,query:'nobody'})).left_out],[1,1]);
 // More clients than one batch holds, most without a return: the last client is still listed once, in order.
 const Z=id(),zp=id();await db.exec('set session_replication_role=replica');
 await db.query(`insert into erp_private.clients(client_id,company_name,owner_staff_id) select gen_random_uuid(),'Fictional M'||lpad(n::text,3,'0'),$1 from generate_series(1,130) n`,[M]);
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${Z},'Fictional Zulu',${M})`;
 await tx`insert into erp_private.client_tax_profiles(profile_id,client_id,entity_type,residency,regime,obligations,effective_from,effective_to,notes,status,created_by) values(${zp},${Z},'Company','Resident','Standard','{VAT}','2024-01-01','2099-12-31','Fictional','Draft',${M})`;
 await tx`insert into erp_private.client_tax_obligations(client_id,profile_id,obligation_code,effective_from,effective_to,registered,applicable,client_status) values(${Z},${zp},'VAT','2024-01-01','2099-12-31','YES','YES','ACTIVE')`;
 await db.exec('set session_replication_role=origin');
 assert.deepEqual((await as('PARTNER',{...ask,sort:'client'})).lines.map(x=>x.company_name),['Fictional Alpha','Fictional Hidden','Fictional Zulu']);
 const area=await as('MANAGER',{action:'tax_area_read',client_id:C,pane:'Returns',year:2026,page:0,period:'VAT:2026-11-01'});assert.ok(area.groups.flatMap(g=>g.periods).some(p=>p.key==='VAT:2026-11-01'));
 await assert.rejects(()=>as('ASSISTANT',{action:'tax_area_read',client_id:C,pane:'Returns',period:"x'; drop"}),/valid return period/);
});
