// Months ready for approval (31 Dec 2026). All names and figures are made up.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const V='../supabase/functions/staff-workspace-v12/';
const {exceptionRegisterAction}=await import(V+'exception-register-actions.ts');const {matrixRow,matrixCounts}=await import(V+'month-matrix-rules.mjs');const {matrixView}=await import('../staff-month-matrix.mjs');
const root=path.resolve(import.meta.dirname,'..'),id=()=>crypto.randomUUID(),esc=s=>String(s??'');
const row=(x={})=>matrixRow({project_id:'p',client_id:'c',client_name:'Mlima',firm_name:'Firm',month:'2026-09',purchase_lines:4,open_items:{},sales:['Confirmed'],payroll:['Confirmed'],declared:[],obligations:['VAT','PAYE'],returns:{},work_open:true,filed:false,tasks_open:1,tasks_late:0,...x});
test('a month is ready only when every source is in, approved and without open items',()=>{
 assert.equal(row().ready,'Yes');assert.equal(row({sales:['Submitted']}).ready,'Waiting for approval');
 for(const x of [{purchase_lines:0},{sales:[]},{payroll:[]},{sales:['Confirmed','Draft']},{payroll:['Returned']},{open_items:{'Line not mapped':1}},{obligations:null}])assert.equal(row(x).ready,'No',JSON.stringify(x));
 assert.deepEqual(row({purchase_lines:0}).why,['Purchases: no source'],'a month without a source is never nil');assert.equal(row({purchase_lines:0,declared:['purchases']}).ready,'Yes');
 assert.equal(row({payroll:[],obligations:['VAT']}).payroll.state,'Not registered');assert.equal(row({payroll:[],obligations:null}).payroll.state,'No source');
 assert.equal(row({filed:true,work_open:false,sales:[]}).ready,'Filed');assert.equal(row({work_open:false}).gap,true);
 const c=matrixCounts([row(),row({sales:[]}),row({filed:true})]);assert.deepEqual([c.all,c.ready,c.held,c.filed,c.missing],[3,1,1,1,1]);
 const d={rows:[row(),row({sales:[],month:'2026-10'})]};assert.match(matrixView(d,{esc,show:'missing'}),/No source/);assert.doesNotMatch(matrixView(d,{esc,show:'missing'}),/Sep 2026/);assert.match(matrixView(d,{esc,show:'filed'}),/No month fits/);
});
test('the matrix reads the records of the clients a person may see',async t=>{
 const db=new PGlite(),F=id(),F2=id(),actors={},tx=async(parts,...v)=>(await db.query(parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),''),v)).rows;tx.array=x=>'{'+x.join(',')+'}';t.after(()=>db.close());
 async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
 const raw=async fn=>{await db.exec('set session_replication_role=replica');try{return await fn();}finally{await db.exec('reset session_replication_role');}};
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'QAONE','Fictional firm one'),(${F2},'QATWO','Fictional firm two')`;
 for(const [key,cat,firm,scope] of [['MANAGER','MANAGER',F,'Firm'],['OUTSIDE','MANAGER',F2,'Firm'],['SUPERVISOR','SUPERVISOR',F,'Assigned'],['ASSISTANT','ASSISTANT',F,'Assigned'],['ASSISTANT2','ASSISTANT',F,'Assigned'],['INTERN','INTERN',F,'Assigned']]){const a=actors[key]={staff_id:id(),auth_user_id:id(),session:id(),category_code:cat};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${key},${key.toLowerCase()},${'Fictional '+key},${cat},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${firm},${scope})`;}
 const C=id(),P=id(),B=id(),D=id(),M=actors.MANAGER.staff_id,A=actors.ASSISTANT.staff_id;
 await raw(async()=>{
  await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,legal_entity_type,entity_evidence,year_end_month,year_end_day) values(${C},'Mlima Fictional',${M},'Limited company','Certificate of incorporation sighted',12,31)`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
  await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,status) values(${P},${C},${F},'Fictional tax','TAX-COMP',${M},'Active')`;await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${A},${F},'ASSISTANT')`;
  await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${B},${P},${D},'Purchases',1,'Purchases','2026-03-01','2026-04-30','{}',2,2,0,0,${A})`;
  let n=0;for(const [date,code] of [['2026-03-04','61030'],['2026-04-04',null]])await tx`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized,route,category_code,account_code) values(${B},${P},${C},'Purchases',${++n},${'K'+n},'{}',${JSON.stringify({date,amount:'10',vat:0,vat_category:'16%',invoice:'A'+n,party:'Fictional'})},${code?2:null},${code?'EXP01':null},${code})`;
  for(const [kind,status,h] of [['Sales','Submitted','a'],['Payroll','Confirmed','b']])await tx`insert into erp_private.period_imports(project_id,client_id,document_id,kind,starts_on,ends_on,payload,source_hash,status,prepared_by,source_type,coverage_mode) values(${P},${C},${D},${kind},'2026-03-01','2026-03-31','{}',${h},${status},${A},${kind==='Sales'?'ETIMS':'PAYROLL'},${kind==='Sales'?'MONTH_FINAL':'PAYROLL_MONTHLY'})`;
  await tx`insert into erp_private.client_tax_profiles(client_id,entity_type,residency,regime,obligations,effective_from,effective_to,notes,status,created_by,verified_by,verified_at) values(${C},'Company','Resident','Standard','{VAT,PAYE}','2026-01-01','2026-12-31','Fictional','Verified',${A},${M},now())`;
 });
 const read=(role,x={})=>as(role,a=>exceptionRegisterAction(tx,a,{action:'work_month_matrix',year:2026,...x})),d=await read('MANAGER');
 assert.equal(d.rows.length,12);const of=m=>d.rows.find(r=>r.month===m);
 assert.deepEqual([of('2026-03').purchases.state,of('2026-03').sales.state,of('2026-03').payroll.state,of('2026-03').ready],['In, nothing open','Waiting for approval','Approved','Waiting for approval']);
 assert.deepEqual([of('2026-04').purchases.state,of('2026-04').sales.state,of('2026-04').ready],['1 to resolve','No source','No']);assert.equal(of('2026-05').purchases.state,'No source');assert.equal(of('2026-05').gap,true);
 assert.equal((await read('ASSISTANT')).rows.length,12);for(const role of ['ASSISTANT2','OUTSIDE','INTERN'])assert.equal((await read(role)).rows.length,0,role);
 assert.equal((await read('MANAGER',{firm_id:F2})).rows.length,0);await assert.rejects(()=>read('MANAGER',{year:'x'}),/Choose a year/);
 assert.equal((await read('MANAGER',{year:new Date().getUTCFullYear()+2})).rows.length,0,'months that have not started are not listed');
});

test('January opens on the year just ended, and months not opened are listed for both years',async()=>{
 const {openingYear}=await import('../staff-month-matrix.mjs'),{bothYears,unopenedView}=await import('../staff-exception-register.mjs');
 assert.equal(openingYear(Date.parse('2026-12-31T21:30:00Z')),2026);assert.equal(openingYear(Date.parse('2027-01-31T20:59:00Z')),2026);assert.equal(openingYear(Date.parse('2027-01-31T21:00:00Z')),2027);assert.equal(openingYear(Date.parse('2027-12-15T09:00:00Z')),2027);
 const row={project_id:'p1',client_name:'Bahari Fictional',project_name:'P',month:'2026-10',kind:'Line not mapped',lines:2,amount:5},esc=String;
 assert.match(unopenedView(bothYears([{year:2026,rows:[row]},{year:2027,rows:[]}]),{esc}),/Oct 2026/);
 assert.match(unopenedView(bothYears([{year:2026,rows:[]},{year:2027,rows:[]}]),{esc}),/not opened in 2026 or 2027/);
});
