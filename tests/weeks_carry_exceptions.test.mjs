// Weekly work, version 2 (28 Dec 2026): ended weeks close by themselves and open exceptions move on, each as one record with its history.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {monthWorkAction}=await import('../supabase/functions/staff-workspace-v12/month-work-actions.ts');
const {createMonthWorkUI}=await import('../staff-month-work.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const activate=async pid=>{await db.exec('set session_replication_role=replica');await db.query(`update erp_private.projects set status='Active' where project_id=$1`,[pid]);await db.exec('reset session_replication_role');};
const q=(role,sql,...v)=>as(role,async()=>(await db.query(sql,v)).rows);
test('ended weeks close by themselves, and each open exception is in the next week once with its history',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const s=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(s);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'V3QA','Fictional firm')`;
 for(const [key,cat] of [['PARTNER','PARTNER'],['MANAGER','MANAGER'],['MANAGER2','MANAGER'],['SUPERVISOR','SUPERVISOR'],['ASSISTANT','ASSISTANT'],['ASSISTANT2','ASSISTANT'],['INTERN','INTERN']]){const a=actors[key]={staff_id:id(),auth_user_id:id(),session:id(),category_code:cat};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${key},${key.toLowerCase()},${'Fictional '+key},${cat},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,legal_entity_type,entity_evidence,year_end_month,year_end_day,opening_balance_status,opening_balance_note,opening_balance_confirmed_by,opening_balance_confirmed_at) values(${C},'Fictional client',${actors.ASSISTANT.staff_id},'Limited company','Certificate of incorporation sighted',12,31,'No opening balances','New company, no opening balances',${actors.PARTNER.staff_id},now())`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,status) values(${P},${C},${F},'Fictional tax engagement','TAX-COMP',${actors.MANAGER.staff_id},'Draft')`;await activate(P);
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors.SUPERVISOR.staff_id},${F},'SUPERVISOR')`;
 const A=actors.ASSISTANT.staff_id,D=id(),T=id();
 const wp=(await q('MANAGER','select erp_private.month_open($1,$2,$3) w',P,'2026-10-01',A))[0].w,over=async()=>(await q('MANAGER','select erp_private.month_overview($1) o',P))[0].o[0],week=(await over()).weeks[0].task_id;
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${A},${F},'ASSISTANT') on conflict do nothing`;
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P},${A},'Fictional task')`;
 await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D},${C},${F},${P},${T},'Working Papers','Fictional.xlsx',${'qa/'+D},100,${'a'.repeat(64)},'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',${A})`;
 const bankId=id();await tx`insert into erp_private.client_bank_accounts(bank_account_id,client_id,bank_name,kind,gl_code,created_by) values(${bankId},${C},'Fictional Bank','Bank current','10020',${A})`;
 const batch=async(dataset,from,to,bank=null)=>{const b=id();await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by,bank_account_id) values(${b},${P},${D},${dataset},1,${dataset},${from},${to},'{}',1,1,0,0,${A},${bank})`;return b;};
 let n=0;const line=async(b,dataset,norm,code=null)=>(await tx`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized,route,category_code,account_code) values(${b},${P},${C},${dataset},${++n},${'T-'+n},'{}',${JSON.stringify(norm)},${code?2:null},${code?'EXP01':null},${code}) returning row_id`)[0].row_id;
 // Every date is in a month that has ended, so all four weeks may close.
 const refresh=(role='ASSISTANT')=>q(role,'select erp_private.month_weeks_refresh($1) n',wp).then(r=>r[0].n),weeks=async()=>(await over()).weeks,open=()=>tx`select x.*,f.week_no first_week,c.week_no now_week from erp_private.work_exceptions x left join erp_private.work_period_weeks f on f.task_id=x.first_task left join erp_private.work_period_weeks c on c.task_id=x.current_task where x.work_period_id=${wp} order by x.exception_no`;
 const raw=async set=>{await db.exec('set session_replication_role=replica');try{return await set();}finally{await db.exec('reset session_replication_role');}};
 assert.equal(await refresh(),0,'nothing closes while sales and purchases are missing');assert.ok((await weeks()).every(w=>w.status==='Open'));
 assert.deepEqual((await open()).map(x=>[x.kind,x.severity,x.first_week,x.now_week]),[['Bank statement missing','Review',1,1]]);
 const sales=await batch('Sales','2026-10-01','2026-10-31'),buy=await batch('Purchases','2026-10-01','2026-10-31');let noAccount,noVat;
 await raw(async()=>{await line(sales,'Sales',{date:'2026-10-03',amount:500});noAccount=await line(buy,'Purchases',{date:'2026-10-04',amount:1000,vat:160,vat_category:'16%',description:'Fictional goods',party:'Fictional supplier',invoice:'A-1'});noVat=await line(buy,'Purchases',{date:'2026-10-05',amount:300,vat:0,vat_category:'Unconfirmed',description:'Fictional goods',party:'Fictional supplier',invoice:'A-2'},'61030');});
 // Week 1 has its records, so it closes with three open exceptions. Week 2 has no purchases and waits.
 assert.equal(await refresh(),1);let w=await weeks();assert.deepEqual(w.map(x=>[x.status,x.auto_closed]),[['Cleared',true],['Open',false],['Open',false],['Open',false]]);assert.equal(w[1].locked,false);
 assert.deepEqual((await open()).map(x=>[x.kind,x.severity,x.first_week,x.now_week,x.carried]).sort(),[['Bank statement missing','Review',1,2,1],['Line not mapped','Blocking',1,2,1],['VAT not confirmed','Blocking',1,2,1]]);assert.equal(w[1].exceptions,3);
 assert.equal(await refresh(),0,'opening the month again changes nothing');assert.equal((await tx`select count(*)::int n from erp_private.work_exceptions`)[0].n,3,'each exception is one record');
 // A line of week 2 with nothing wrong, and a late line of closed week 1: the late one lands in the open week.
 await raw(async()=>{await line(sales,'Sales',{date:'2026-10-10',amount:500});await line(buy,'Purchases',{date:'2026-10-11',amount:200,vat:32,vat_category:'16%',description:'Fictional goods',party:'Fictional supplier',invoice:'B-1'},'61030');await line(buy,'Purchases',{date:'2026-10-02',amount:70,vat:0,vat_category:'16%',description:'Fictional goods',party:'Fictional supplier',invoice:'LATE'});});
 assert.equal(await refresh(),1,'the second week closes too');
 const now=await open(),mapped=now.find(x=>x.source_key===noAccount),late=now.find(x=>/LATE/.test(x.detail));
 assert.ok(now.every(x=>x.now_week===3));assert.equal(mapped.carried,2);assert.equal(mapped.first_week,1);assert.equal(late.first_week,2);assert.equal(late.carried,1);
 const story=async x=>(await tx`select e.event,f.week_no from_week,t.week_no to_week from erp_private.work_exception_events e left join erp_private.work_period_weeks f on f.task_id=e.from_task left join erp_private.work_period_weeks t on t.task_id=e.to_task where e.exception_id=${x.exception_id} order by e.event_no`).map(e=>[e.event,e.from_week,e.to_week]);
 assert.deepEqual(await story(mapped),[['Opened',null,1],['Carried',1,2],['Carried',2,3]]);
 assert.equal((await tx`select count(*)::int n from erp_private.notifications where event_key like 'exceptions-carried:%'`)[0].n>0,true,'Managers are told when an item has been carried twice');
 // Fixing it closes it; if it comes back it is the same number.
 await raw(()=>tx`update erp_private.workbook_rows set route=2,category_code='EXP01',account_code='61030' where row_id=${noAccount}`);await refresh();
 assert.equal((await open()).find(x=>x.exception_id===mapped.exception_id).status,'Closed');
 await raw(()=>tx`update erp_private.workbook_rows set route=null,category_code=null,account_code=null where row_id=${noAccount}`);await refresh();
 const back=(await open()).find(x=>x.source_key===noAccount&&x.kind==='Line not mapped');assert.equal(back.exception_id,mapped.exception_id);assert.equal(back.exception_no,mapped.exception_no);assert.deepEqual((await story(back)).slice(-2),[['Closed',3,null],['Reopened',null,3]]);
 // A credit note of the year before the opening balances, once approved, is settled: neither its account nor its VAT is open (20270306100000).
 let prior;await raw(async()=>{prior=await line(buy,'Purchases',{date:'2026-10-06',amount:-90,vat:0,vat_category:'Unconfirmed',description:'Fictional credit note',party:'Fictional supplier',invoice:'CN-1'});});await refresh();
 const ofPrior=async()=>(await open()).filter(x=>x.source_key===prior).map(x=>[x.kind,x.status]).sort();assert.deepEqual(await ofPrior(),[['Line not mapped','Open'],['VAT not confirmed','Open']]);
 const held=async()=>(await over()).close.outstanding.join('; '),heldBefore=await held(),adj=id();
 await tx`insert into erp_private.prior_period_adjustments(adjustment_id,client_id,project_id,row_id,voucher_ref,original_invoice,original_invoice_date,opening_date,treatment,net_in_opening_tb,reason,proposed_by) values(${adj},${C},${P},${prior},'CN-1','OLD-1','2025-11-04','2026-01-01','ALREADY_IN_OPENING_TB',true,'Fictional: already in the opening balances',${actors.MANAGER.staff_id})`;
 await refresh();assert.deepEqual(await ofPrior(),[['Line not mapped','Open'],['VAT not confirmed','Open']],'a proposed adjustment settles nothing');
 await tx`update erp_private.prior_period_adjustments set status='APPROVED',decided_by=${actors.PARTNER.staff_id},decided_at=now(),decision_reason='Fictional: agreed to the opening balances' where adjustment_id=${adj}`;
 await refresh();assert.deepEqual(await ofPrior(),[['Line not mapped','Closed'],['VAT not confirmed','Closed']]);
 const count=(s,re)=>Number(re.exec(s)?.[1]||0),heldAfter=await held();assert.equal(count(heldBefore,/(\d+) [^;]*line\(s\) not mapped/)-count(heldAfter,/(\d+) [^;]*line\(s\) not mapped/),1,heldBefore+' | '+heldAfter);
 // No purchases in weeks 3 and 4: the Assistant explains it, and the weeks close. After week 4 the items sit in the month-end close, which still stops on them.
 for(const x of (await weeks()).slice(2))await q('ASSISTANT',`select erp_private.month_week_submit($1,'{"sales":"The fictional shop was closed","purchases":"The fictional shop was closed"}')`,x.task_id);
 assert.ok((await weeks()).every(x=>x.status==='Cleared'&&x.auto_closed));const end=await over();
 assert.ok((await open()).filter(x=>x.status==='Open').every(x=>x.now_week===null&&x.current_task===end.close.task_id));
 assert.match(end.close.outstanding.join('; '),/line\(s\) not mapped.*unconfirmed VAT.*no bank statement is in/);assert.doesNotMatch(end.close.outstanding.join('; '),/weekly tasks/);
 // The list a person reads, the owner, and who may change it.
 const read=role=>as(role,a=>monthWorkAction(tx,a,{action:'work_exceptions_read',work_period_id:wp})),list=await read('ASSISTANT');
 assert.equal(list.count.open,list.items.filter(x=>x.status==='Open').length);assert.equal(list.items.find(x=>x.exception_id===back.exception_id).history[0].to,'Week 1');assert.equal(list.items[0].now,'Month-end close');assert.equal(list.items.find(x=>x.exception_id===back.exception_id).owner_name.length>0,true);
 const html=createMonthWorkUI({esc:s=>String(s??''),assistants:()=>[{staff_id:A,full_name:'Fictional Assistant'}],projectName:()=>'Job'})._test;html.set({items:list,itemsKey:wp});const page=html.itemsPane({me:{staff_id:actors.MANAGER.staff_id,category_code:'MANAGER'},months:[end]});
 assert.match(page,/Line not mapped/);assert.match(page,/Moved from Week 1 to Week 2/);assert.match(page,/data-mw-owner=/);
 await assert.rejects(()=>q('ASSISTANT','select erp_private.work_exception_owner($1,$2)',back.exception_id,A),/Partner, Manager or Supervisor/);
 await q('MANAGER','select erp_private.work_exception_owner($1,$2)',back.exception_id,actors.SUPERVISOR.staff_id);assert.equal((await open()).find(x=>x.exception_id===back.exception_id).owner_id,actors.SUPERVISOR.staff_id);
 await assert.rejects(()=>q('INTERN','select erp_private.month_weeks_refresh($1)',wp),/unavailable/);await assert.rejects(()=>read('INTERN'),/unavailable/);
 await assert.rejects(()=>tx`update erp_private.work_exception_events set note='changed'`,/never changed/);
 // Where the client confirms each week, a person checks a week Nexus closed before it is sent.
 const first=end.weeks[0].task_id,send=()=>q('SUPERVISOR',`select erp_private.month_week_sent($1,'Email','client@example.com','Fictional message asking the client to confirm')`,first);
 await q('MANAGER','select erp_private.month_week_confirmation($1,true)',P);await assert.rejects(send,/checks this week before it is sent/);
 await assert.rejects(()=>q('ASSISTANT','select erp_private.month_week_check($1)',first),/did not prepare/);await q('SUPERVISOR','select erp_private.month_week_check($1)',first);await send();
 // The nightly run does the same work and is safe to repeat.
 assert.equal((await tx`select erp_private.month_weeks_run() n`)[0].n,0);
});
