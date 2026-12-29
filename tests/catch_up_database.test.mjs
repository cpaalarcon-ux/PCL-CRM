import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {mapAllAccounts,readyForLedger} from './helpers/client-mappings.mjs';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const F='../supabase/functions/staff-workspace-v12/',{catchUpAction}=await import(F+'catch-up-actions.ts'),{routingMapAction}=await import(F+'routing-map-actions.ts'),{ledgerAction}=await import(F+'ledger-actions.ts');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),FIRM=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
let sp=0;tx.savepoint=async fn=>{const n='sp'+(++sp);await db.exec('savepoint '+n);try{const r=await fn(tx);await db.exec('release savepoint '+n);return r;}catch(e){await db.exec('rollback to savepoint '+n);await db.exec('release savepoint '+n);throw e;}};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const system=async fn=>{await db.exec('set session_replication_role=replica');try{return await fn();}finally{await db.exec('set session_replication_role=origin');}};
test('the year of many clients: one refusal never stops the others, and nobody confirms their own summary',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await db.exec('update erp_private.services set needs_opening_tb=false');
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${FIRM},'CUQA','Fictional catch-up firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','OUTSIDER']){const cat=role==='OUTSIDER'?'ASSISTANT':role,a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:cat};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${cat},'Permanent','2030-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${FIRM},'Assigned')`;}
 const clients=[];
 for(const name of ['Alpha','Beta']){
  const c={C:id(),P:id(),T:id(),D:id()};clients.push(c);
  await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${c.C},${'Fictional '+name},${actors.ASSISTANT.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c.C},${FIRM})`;
  await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${c.P},${c.C},${FIRM},${'Fictional job '+name},'TAX-COMP',${actors.MANAGER.staff_id})`;
  for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'])await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${c.P},${actors[role].staff_id},${FIRM},${role})`;
  await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${c.T},${c.P},${actors.ASSISTANT.staff_id},'Fictional document task')`;
  await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${c.D},${c.C},${FIRM},${c.P},${c.T},'Working Papers','Fictional.xlsx',${'qa/'+c.D},100,${'a'.repeat(64)},'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',${actors.ASSISTANT.staff_id})`;
  await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional verified incorporation',year_end_month=12,year_end_day=31 where client_id=${c.C}`;
 }
 const [A,B]=clients;await mapAllAccounts(tx,as,A.C);await readyForLedger(tx,A.C);
 await as('MANAGER',a=>ledgerAction(tx,a,{action:'ledger_period_create',project_id:A.P,starts_on:'2026-01-01',ends_on:'2026-12-31'},{}));
 let h=0;const add=async(c,kind,m,by,status,payload,replaces=[])=>{const i=id(),end=new Date(Date.UTC(2026,m,0)).toISOString().slice(0,10),mm=`2026-${String(m).padStart(2,'0')}`;await system(()=>tx`insert into erp_private.period_imports(import_id,project_id,client_id,document_id,kind,source_type,coverage_mode,starts_on,ends_on,payload,source_hash,status,prepared_by,replaces_ids) values(${i},${c.P},${c.C},${c.D},${kind},${kind==='Sales'?'ETIMS':'PAYROLL'},${kind==='Sales'?'MONTH_FINAL':'PAYROLL_MONTHLY'},${mm+'-01'},${end},${tx.json(payload)},${'h'+(++h)},${status},${actors[by].staff_id},${tx.array(replaces)}::uuid[])`);return i;};
 const sale=m=>({groups:[{month:`2026-0${m}`,vat_category:'16%',net:1000,vat:160}],issues:[]}),pay=x=>({employees:[{name:'Fictional'}],calculated:[{gross:50000,paye:5000}],totals:{gross:50000,paye:5000,net_pay:40000},issues:[],differences:[{row:2,field:'gross_tax',source:null,calculated:7400}],...x});
 const s1=await add(A,'Sales',1,'ASSISTANT','Submitted',sale(1)),s2=await add(B,'Sales',1,'ASSISTANT','Submitted',sale(1)),own=await add(B,'Sales',2,'MANAGER','Submitted',sale(2)),p1=await add(A,'Payroll',1,'ASSISTANT','Submitted',pay()),held=await add(A,'Payroll',2,'ASSISTANT','Submitted',pay({differences:[{row:2,field:'shif',source:900,calculated:1375}]})),d1=await add(A,'Sales',2,'ASSISTANT','Draft',sale(2)),d2=await add(B,'Sales',3,'ASSISTANT','Draft',sale(3));
 const cu=(role,action,x={})=>as(role,a=>catchUpAction(tx,a,{action:'catch_up_'+action,year:'2026',...x})),status=async i=>(await tx`select status,reviewed_by from erp_private.period_imports where import_id=${i}`)[0];
 // Purchase and bank lines, and a month recorded as having nothing.
 const code=(await tx`select code,route,category_code from erp_private.account_catalog where status='Active' and not is_legacy and route=2 order by code limit 1`)[0],W=id();
 await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${W},${A.P},${A.D},'P',1,'Purchases','2026-03-01','2026-03-31','{}',2,2,0,0,${actors.ASSISTANT.staff_id})`;
 for(const [n,date,acc] of [[1,'2026-03-04',code],[2,'2026-02-20',null]])await tx`insert into erp_private.workbook_rows(row_id,batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized,route,category_code,account_code) values(${id()},${W},${A.P},${A.C},'Purchases',${n},${'k'+n},'{}',${tx.json({date,amount:100,vat:16})},${acc?.route??null},${acc?.category_code??null},${acc?.code??null})`;
 await system(()=>tx`insert into erp_private.source_declarations(client_id,project_id,source_key,obligation_code,period_month,declarant_name,declared_on,reason,recorded_by) values(${B.C},${B.P},'payroll','Bookkeeping','2026-01-01','Fictional director','2026-02-01','The client had no employees in this month',${actors.MANAGER.staff_id})`);
 await assert.rejects(()=>cu('MANAGER','read',{year:'2031'}),/Choose the year/);
 const g=await cu('ASSISTANT','read'),at=(name,m,k)=>g.clients.find(c=>c.client_name==='Fictional '+name).months.find(x=>x.month===m)[k].state;
 assert.deepEqual(g.clients.map(c=>[c.client_name,c.has_year]),[['Fictional Alpha',true],['Fictional Beta',false]]);
 assert.deepEqual([at('Alpha','2026-01','sales'),at('Alpha','2026-02','sales'),at('Alpha','2026-03','sales'),at('Beta','2026-01','payroll'),at('Alpha','2026-01','journals')],['To review','Draft','Missing','Nothing','None']);
 assert.equal(at('Alpha','2026-03','purchases'),'1 to map','a late invoice belongs to the month it was recorded in');assert.equal(at('Alpha','2026-02','purchases'),'Missing');
 assert.deepEqual((await cu('OUTSIDER','read')).clients,[],'a client outside the person’s work is not shown');
 // The waiting list, and the record of who saw pay figures.
 const before=(await tx`select count(*)::int n from erp_private.payroll_access_log`)[0].n,list=await cu('MANAGER','imports');
 assert.equal((await tx`select count(*)::int n from erp_private.payroll_access_log`)[0].n-before,2);assert.equal(list.imports.length,5);const row=i=>list.imports.find(x=>x.import_id===i);
 assert.deepEqual([row(p1).held,row(own).can_decide,row(own).mine],[[],false,true]);assert.match(row(held).held[0],/SHIF/);
 assert.deepEqual((await cu('ASSISTANT','imports')).imports.filter(x=>x.can_submit).map(x=>x.import_id).sort(),[d1,d2].sort());assert.deepEqual((await cu('OUTSIDER','imports')).imports,[]);
 // Decisions.
 const pick=(...ids)=>ids.map(i=>({import_id:i,revision:row(i)?.revision||'1'})),yes={decision:'Confirmed',note:'Compared with the client files',confirm_reviewed:true};
 await assert.rejects(()=>cu('ASSISTANT','imports_decide',{...yes,imports:pick(s1)}),/different Supervisor/);await assert.rejects(()=>cu('MANAGER','imports_decide',{...yes,note:'ok',imports:pick(s1)}),/at least 10/);await assert.rejects(()=>cu('MANAGER','imports_decide',{...yes,confirm_reviewed:false,imports:pick(s1)}),/Tick the box/);
 await assert.rejects(()=>cu('OUTSIDER','imports_submit',{imports:pick(d1)}),/unavailable/);await assert.rejects(()=>cu('MANAGER','imports_decide',{...yes,imports:[]}),/between 1 and 50/);
 const r=await cu('MANAGER','imports_decide',{...yes,imports:[...pick(s1,p1,held,own),{import_id:s2,revision:'99'}]});
 assert.equal(r.done,2);const why=i=>r.refused.find(x=>x.import_id===i).reason;assert.match(why(held),/on its own.*SHIF/);assert.match(why(own),/different Supervisor/);assert.match(why(s2),/changed/);
 assert.deepEqual([await status(s1),await status(p1)].map(x=>[x.status,x.reviewed_by]),Array(2).fill(['Confirmed',actors.MANAGER.staff_id]));for(const i of [held,own,s2])assert.equal((await status(i)).status,'Submitted');
 const log=await tx`select after_values from erp_private.audit_events where action='CATCH_UP_BATCH_DECISION'`;assert.equal(log.length,1);assert.equal(log[0].after_values.import_ids.length,2);assert.equal(log[0].after_values.refused.length,3);
 const back=await cu('SUPERVISOR','imports_decide',{decision:'Returned',note:'Correct the SHIF of row two',imports:pick(held)});assert.equal(back.done,1,'a held one can be returned');assert.equal((await status(held)).status,'Returned');
 // The preparer submits drafts of two clients; nobody submits another person's.
 assert.equal((await cu('SUPERVISOR','imports_submit',{imports:pick(d1)})).refused.length,1);assert.equal((await cu('ASSISTANT','imports_submit',{imports:pick(d1,d2)})).done,2);assert.equal((await status(d2)).status,'Submitted');
 // Payroll mapping: copied as drafts by a Manager, approved by the Partner.
 const map=(role,p)=>as(role,a=>routingMapAction(tx,a,p)),acc=(await tx`select code from erp_private.account_catalog where status='Active' and not is_legacy and code>='60000' order by code limit 1`)[0].code;
 await add(B,'Payroll',4,'ASSISTANT','Submitted',pay());
 await map('MANAGER',{action:'routing_map_propose',client_id:A.C,module:'Payroll',routing_code:'GROSS_SALARY',erp_account_code:acc,effective_from:'2026-01-01'});
 const m1=await cu('PARTNER','mappings'),of=(m,c)=>m.clients.find(x=>x.client_id===c.C);assert.equal(of(m1,A).drafts.length,1);assert.equal(of(m1,A).drafts[0].mine,false);assert.deepEqual([of(m1,B).payroll,of(m1,B).active,of(m1,B).drafts],[true,[],[]]);
 await map('PARTNER',{action:'routing_map_approve_batch',client_id:A.C,routing_ids:[of(m1,A).drafts[0].routing_id]});await map('MANAGER',{action:'routing_map_copy',client_id:B.C,from_client_id:A.C,effective_from:'2026-01-01',modules:['Payroll']});
 const m2=await cu('MANAGER','mappings');assert.equal(of(m2,A).active.length,1);assert.equal(of(m2,B).drafts[0].mine,true);await assert.rejects(()=>cu('ASSISTANT','mappings'),/Manager or Partner/);
});
