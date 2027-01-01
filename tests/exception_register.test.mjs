// The exception register across clients (31 Dec 2026): who sees what, the steps, months not opened, and suggested invoices. All names and figures are made up.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const V='../supabase/functions/staff-workspace-v12/';
const {exceptionRegisterAction}=await import(V+'exception-register-actions.ts');
const {rankInvoices,nextSteps}=await import(V+'exception-register-rules.mjs');
const {areaForStaffAction}=await import(V+'staff-access-control.mjs');
const {listView,causesView,unopenedView,creditsView}=await import('../staff-exception-register.mjs');
const root=path.resolve(import.meta.dirname,'..'),id=()=>crypto.randomUUID(),esc=s=>String(s??'').replace(/</g,'&lt;');

test('suggested invoices: same supplier, dated before, enough left, equal net first',()=>{
 const credit={party_pin:'P000000001A',amount:'-100.00',date:'2026-05-10',invoice:'CN-1',vat_category:'16%'},inv=(invoice,net,x={})=>({pin:'P000000001A',invoice,date:'2026-05-01',net,vat:0,vat_categories:['16%'],...x});
 const r=rankInvoices(credit,[inv('BIG',900),inv('EQUAL',100),inv('LATE',100,{date:'2026-05-11'}),inv('SMALL',99),inv('OTHER',100,{pin:'P000000002B'}),inv('USED',100,{credited:60}),inv('CN-1',100)]);
 assert.equal(r.strength,'likely');assert.deepEqual(r.candidates.map(c=>c.invoice),['EQUAL','BIG']);
 assert.equal(rankInvoices(credit,[inv('E1',100),inv('E2',100)]).strength,'several');assert.equal(rankInvoices(credit,[inv('BIG',900)]).strength,'possible');
 assert.equal(rankInvoices(credit,[]).strength,'none');assert.equal(rankInvoices({...credit,party_pin:''},[inv('EQUAL',100)]).strength,'none');
 assert.equal(rankInvoices(credit,[1,2,3,4,5].map(n=>inv('B'+n,900))).more,2);
});
test('the steps a person is offered',()=>{
 const x={status:'Open',step:'New',owner_id:'a'};
 assert.deepEqual(nextSteps(x,{staff_id:'a',category_code:'ASSISTANT'}),['Evidence requested','Correction proposed']);assert.deepEqual(nextSteps(x,{staff_id:'b',category_code:'ASSISTANT'}),[]);
 assert.deepEqual(nextSteps({...x,step:'Correction proposed'},{staff_id:'m',category_code:'MANAGER'}),['Evidence requested','Reviewed','Rejected','Deferred']);assert.deepEqual(nextSteps({...x,status:'Closed'},{staff_id:'m',category_code:'MANAGER'}),[]);
});
test('one register for every client a person may see',async t=>{
 const db=new PGlite(),F=id(),F2=id(),actors={},tx=async(parts,...v)=>(await db.query(parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),''),v)).rows;tx.array=x=>'{'+x.join(',')+'}';t.after(()=>db.close());
 async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
 const act=(role,body)=>as(role,a=>exceptionRegisterAction(tx,a,body)),raw=async fn=>{await db.exec('set session_replication_role=replica');try{return await fn();}finally{await db.exec('reset session_replication_role');}};
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'QAONE','Fictional firm one'),(${F2},'QATWO','Fictional firm two')`;
 for(const [key,cat,firm] of [['PARTNER','PARTNER',F],['MANAGER','MANAGER',F],['MANAGER2','MANAGER',F],['OUTSIDE','MANAGER',F2],['ASSISTANT','ASSISTANT',F],['ASSISTANT2','ASSISTANT',F]]){const a=actors[key]={staff_id:id(),auth_user_id:id(),session:id(),category_code:cat};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${key},${key.toLowerCase()},${'Fictional '+key},${cat},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${firm},${cat==='MANAGER'?'Firm':'Assigned'})`;}
 const A=actors.ASSISTANT.staff_id,job=async(name,month)=>{const C=id(),P=id(),T=id(),D=id();await raw(async()=>{
   await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,legal_entity_type,entity_evidence,year_end_month,year_end_day) values(${C},${name},${actors.MANAGER.staff_id},'Limited company','Certificate of incorporation sighted',12,31)`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
   await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,status) values(${P},${C},${F},${name+' tax'},'TAX-COMP',${actors.MANAGER.staff_id},'Active')`;
   await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${A},${F},'ASSISTANT')`;await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P},${A},'Fictional task')`;
   await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D},${C},${F},${P},${T},'Working Papers',${name+'.xlsx'},${'qa/'+D},100,${'a'.repeat(64)},'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',${A})`;});
  const B=id();await raw(()=>tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${B},${P},${D},'Purchases',1,'Purchases',${month+'-01'},${month+'-28'},'{}',3,2,0,1,${A})`);
  const line=(n,norm,code=null)=>raw(async()=>(await tx`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized,route,category_code,account_code) values(${B},${P},${C},'Purchases',${n},${name+n},'{}',${JSON.stringify({party_pin:'P000000001A',party:'Fictional supplier',vat_category:'16%',vat:0,description:'Goods',...norm})},${code?2:null},${code?'EXP01':null},${code}) returning row_id`)[0].row_id);
  const credit=(n,invoice,amount)=>raw(()=>{const row={party_pin:'P000000001A',party:'Fictional supplier',invoice,date:month+'-20',amount:String(amount),vat:'0',gross:String(amount),vat_category:'16%'};return tx`insert into erp_private.workbook_rejections(batch_id,source_row,reason,raw_values) values(${B},${n},'Pending information',${JSON.stringify({_pending_purchase:{key:name+invoice,match:{invoice,amount:String(amount)},row}})})`;});
  return {C,P,line,credit};};
 const one=await job('Mlima Fictional','2026-10'),two=await job('Bahari Fictional','2026-10');
 const open=await one.line(5,{invoice:'A-1',date:'2026-10-04',amount:'1000'});await one.line(6,{invoice:'A-2',date:'2026-10-05',amount:'100'},'61030');await one.credit(7,'CN-1',-100);
 await two.line(5,{invoice:'B-1',date:'2026-10-04',amount:'70'});await two.credit(7,'CN-9',-9999);
 const wp=(await as('MANAGER',()=>db.query('select erp_private.month_open($1,$2,$3) w',[one.P,'2026-10-01',A]))).rows[0].w;await as('MANAGER',()=>db.query('select erp_private.month_weeks_refresh($1)',[wp]));

 const read=(role,x={})=>act(role,{action:'work_exception_register',...x}),all=await read('MANAGER');
 assert.equal(await exceptionRegisterAction(null,{},{action:'other'}),undefined);
 assert.deepEqual(all.items.map(x=>x.kind).sort(),['Bank statement missing','Credit note waiting','Line not mapped']);assert.equal(all.total,3);
 const item=all.items.find(x=>x.kind==='Line not mapped');assert.equal(item.client_name,'Mlima Fictional');assert.equal(item.month,'2026-10');assert.equal(item.source_row,5);assert.equal(item.file_name,'Mlima Fictional.xlsx');assert.equal(item.step,'New');assert.equal(item.owner_name,'Fictional · ASSISTANT');
 assert.equal(all.causes.find(c=>c.kind==='Line not mapped').amount,1000);
 // Who sees it: the assigned Assistant does; another Assistant and another firm's Manager do not.
 assert.equal((await read('ASSISTANT')).total,3);assert.equal((await read('ASSISTANT2')).total,0);assert.equal((await read('OUTSIDE')).total,0);
 // Search and choices.
 assert.equal((await read('MANAGER',{search:'a-1'})).total,1);assert.equal((await read('MANAGER',{search:'nothing like it'})).total,0);assert.equal((await read('MANAGER',{kind:'Credit note waiting'})).total,1);assert.equal((await read('MANAGER',{month:'2026-09'})).total,0);assert.equal((await read('MANAGER',{firm_id:F2})).total,0);assert.equal((await read('MANAGER',{client_id:two.C})).total,0);
 // Months without monthly work are counted, not left out, and only for the people of the client.
 const outside=await act('MANAGER',{action:'work_exception_unopened',year:2026});assert.deepEqual(outside.rows.map(r=>[r.client_name,r.month,r.kind,r.lines]),[['Bahari Fictional','2026-10','Credit note waiting',1],['Bahari Fictional','2026-10','Line not mapped',1]]);
 assert.deepEqual((await act('OUTSIDE',{action:'work_exception_unopened',year:2026})).rows,[]);assert.deepEqual((await act('ASSISTANT2',{action:'work_exception_unopened',year:2026})).rows,[]);
 // Steps.
 const E=item.exception_id,step=(role,s,from,note='Fictional note of the work')=>act(role,{action:'work_exception_step',exception_id:E,step:s,from_step:from,note});
 await assert.rejects(()=>step('ASSISTANT2','Evidence requested','New'),/unavailable/);await assert.rejects(()=>step('OUTSIDE','Evidence requested','New'),/unavailable/);
 await assert.rejects(()=>step('ASSISTANT','Evidence requested','New','short'),/at least 10/);await assert.rejects(()=>step('ASSISTANT','Deferred','New'),/Supervisor, Manager or Partner/);await assert.rejects(()=>step('MANAGER','Reviewed','New'),/proposed first/);
 await step('ASSISTANT','Evidence requested','New');await assert.rejects(()=>step('ASSISTANT','Correction proposed','New'),/Somebody else changed/);
 await step('MANAGER','Correction proposed','Evidence requested');await assert.rejects(()=>step('MANAGER','Reviewed','Correction proposed'),/other than the one who proposed/);await assert.rejects(()=>step('ASSISTANT','Reviewed','Correction proposed'),/Supervisor, Manager or Partner/);
 await step('MANAGER2','Reviewed','Correction proposed');
 const now=(await read('MANAGER')).items.find(x=>x.exception_id===E);assert.equal(now.status,'Open','a step never resolves an exception');assert.equal(now.step,'Reviewed');assert.equal(now.step_by_name,'Fictional · MANAGER2');
 assert.equal((await tx`select account_code from erp_private.workbook_rows where row_id=${open}`)[0].account_code,null);
 const story=(await act('ASSISTANT',{action:'work_exception_history',exception_id:E})).rows;assert.deepEqual(story.map(h=>h.by_name),['Fictional · MANAGER','Fictional · ASSISTANT','Fictional · MANAGER','Fictional · MANAGER2'],'an Assistant reads who did each step');assert.deepEqual(story.map(h=>h.step||h.event),['Opened','Evidence requested','Correction proposed','Reviewed']);await assert.rejects(()=>act('ASSISTANT2',{action:'work_exception_history',exception_id:E}),/unavailable/);
 // Putting the record right resolves it; if the fault comes back, the work starts again under the same number.
 const refresh=()=>as('MANAGER',()=>db.query('select erp_private.month_weeks_refresh($1)',[wp])),code=v=>raw(()=>tx`update erp_private.workbook_rows set route=${v?2:null},category_code=${v?'EXP01':null},account_code=${v} where row_id=${open}`);
 await code('61030');await refresh();const closed=(await read('MANAGER',{status:'Closed'})).items;assert.deepEqual(closed.map(x=>[x.exception_id,x.next_steps]),[[E,[]]]);await assert.rejects(()=>step('MANAGER','Deferred','Reviewed'),/already closed/);
 await code(null);await refresh();assert.equal((await read('MANAGER',{search:'a-1'})).items[0].step,'New');
 await as('MANAGER',()=>db.query('select erp_private.work_exception_owner($1,$2)',[E,actors.MANAGER2.staff_id]));assert.equal((await read('MANAGER',{search:'a-1'})).items[0].step,'Assigned');
 await assert.rejects(()=>as('MANAGER',()=>db.query(`update erp_private.work_exceptions set step='Reviewed'`)),/permission denied/);
 // Suggested invoices.
 const c=await act('ASSISTANT',{action:'work_credit_candidates',project_id:one.P});assert.equal(c.total,1);assert.equal(c.credits[0].strength,'likely');assert.deepEqual(c.credits[0].candidates.map(x=>x.invoice),['A-2','A-1']);
 assert.equal((await act('MANAGER',{action:'work_credit_candidates',project_id:two.P})).credits[0].strength,'none');await assert.rejects(()=>act('OUTSIDE',{action:'work_credit_candidates',project_id:one.P}),/unavailable/);
 // Screens.
 const html=listView(all,{esc});assert.match(html,/Mlima Fictional\.xlsx, Purchases, row 5/);assert.match(html,/data-exception="credits"/);assert.match(html,/Record a step/);
 assert.match(causesView(all,{esc,kind:'Line not mapped'}),/aria-pressed="true">Line not mapped/);assert.match(unopenedView(outside,{esc}),/Bahari Fictional/);assert.match(creditsView(c,{esc}),/Nothing is linked here/);assert.match(creditsView(c,{esc}),/A-2/);
});
test('the actions belong to the projects area and stand in both rights lists',()=>{
 const rd=f=>fs.readFileSync(root+'/'+f,'utf8');for(const a of ['work_exception_register','work_exception_history','work_exception_unopened','work_credit_candidates','work_exception_step']){assert.equal(areaForStaffAction(a),'projects',a);assert.ok(rd('staff-action-rights.mjs').includes(`'${a}'`),a);}
 assert.equal(rd('staff-action-rights.mjs'),rd('supabase/functions/staff-workspace-v12/staff-action-rights.mjs'));assert.match(rd('staff-workspace-v6.mjs'),/createExceptionRegisterUI\(ctx\)/);
});
