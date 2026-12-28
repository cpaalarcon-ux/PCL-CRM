import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const activate=async pid=>{await db.exec('set session_replication_role=replica');await db.query(`update erp_private.projects set status='Active' where project_id=$1`,[pid]);await db.exec('reset session_replication_role');};
const q=(role,sql,...v)=>as(role,async()=>(await db.query(sql,v)).rows);
test('monthly work period: all tasks from the first day, a reviewed close, late data until the return is filed, then a locked month',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const s=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(s);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'V3QA','Fictional firm')`;
 for(const [key,cat] of [['PARTNER','PARTNER'],['MANAGER','MANAGER'],['MANAGER2','MANAGER'],['SUPERVISOR','SUPERVISOR'],['ASSISTANT','ASSISTANT'],['ASSISTANT2','ASSISTANT'],['INTERN','INTERN']]){const a=actors[key]={staff_id:id(),auth_user_id:id(),session:id(),category_code:cat};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${key},${key.toLowerCase()},${'Fictional '+key},${cat},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,legal_entity_type,entity_evidence,year_end_month,year_end_day,opening_balance_status,opening_balance_note,opening_balance_confirmed_by,opening_balance_confirmed_at) values(${C},'Fictional client',${actors.ASSISTANT.staff_id},'Limited company','Certificate of incorporation sighted',12,31,'No opening balances','New company, no opening balances',${actors.PARTNER.staff_id},now())`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,status) values(${P},${C},${F},'Fictional tax engagement','TAX-COMP',${actors.MANAGER.staff_id},'Draft')`;await activate(P);
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors.SUPERVISOR.staff_id},${F},'SUPERVISOR')`;
 const A=actors.ASSISTANT.staff_id,month='2026-12-01';
 // Opening: leaders only, and the preparer must be an Assistant.
 await assert.rejects(()=>q('ASSISTANT','select erp_private.month_open($1,$2,$3)',P,month,A),/Partner, Manager or Supervisor/);
 await assert.rejects(()=>q('MANAGER','select erp_private.month_open($1,$2,$3)',P,month,actors.MANAGER2.staff_id),/Assistant/);
 const wp=(await q('MANAGER','select erp_private.month_open($1,$2,$3) w',P,month,A))[0].w;
 assert.equal((await q('MANAGER','select erp_private.month_open($1,$2,$3) w',P,month,A))[0].w,wp,'opening twice gives the same month');
 let ov=(await q('MANAGER','select erp_private.month_overview($1) o',P))[0].o[0];
 assert.equal(ov.cleared,0);assert.deepEqual(ov.weeks.map(w=>w.week_no),[1,2,3,4],'all four weeks are there from the start');assert.equal(ov.close.status,'Open');assert.equal(ov.due_on,'2027-01-15');assert.equal(ov.can_add_extra,true);
 const dues=await tx`select distinct (t.due_at at time zone 'Africa/Nairobi')::date::text d from erp_private.tasks t join erp_private.work_period_tasks k using(task_id) where k.work_period_id=${wp}`;assert.deepEqual(dues.map(x=>x.d),['2027-01-15'],'week and close tasks are due on the 15th of the next month');
 const w1=ov.weeks[0].task_id;
 // Asking again adds nothing.
 for(let i=0;i<3;i++)await q('MANAGER','select erp_private.month_new_week($1) t',wp);
 assert.equal((await tx`select count(*)::int n from erp_private.work_period_weeks`)[0].n,4);assert.equal((await tx`select count(*)::int n from erp_private.month_closes`)[0].n,1);
 // Late data: an Assistant may add a task for themselves, not for someone else.
 const own=(await q('ASSISTANT',`select erp_private.month_add_task($1,'Late eTIMS purchases','2027-01-10',$2) t`,wp,A))[0].t;
 await assert.rejects(()=>q('INTERN',`select erp_private.month_add_task($1,'Not mine','2027-01-10',$2)`,wp,A),/can work on|yourself/);
 // Only the assigned Assistant submits, with the whole checklist.
 await assert.rejects(()=>q('SUPERVISOR',`select erp_private.month_week_submit($1,'{}')`,w1),/assigned/);
 const all=JSON.stringify(Object.fromEntries(['sales','purchases','bank'].map(k=>[k,'Fictional client had no records this week'])));
 // A week whose last day has not come yet is cleared by hand if somebody wants it early; one that has ended closes by itself (tests/weeks_carry_exceptions.test.mjs).
 await db.exec(`set session_replication_role=replica;update erp_private.work_period_weeks set window_start='2099-12-01',window_end='2099-12-07' where task_id='${w1}';reset session_replication_role`);
 // A tick typed on a screen proves nothing; each gap is named and needs an explanation.
 await assert.rejects(()=>q('ASSISTANT',`select erp_private.month_week_submit($1,'{"sales":true,"purchases":true,"bank":true,"mapping":true,"review":true,"reporting":true}')`,w1),/no sales are in for this week.*no purchase/);
 await assert.rejects(()=>q('ASSISTANT',`select erp_private.month_week_submit($1,'{"sales":"short","purchases":"Nothing was bought this week","bank":"The bank sends it monthly"}')`,w1),/^(?!.*purchases:).*sales:/);
 await assert.rejects(()=>q('SUPERVISOR',`select erp_private.month_week_clear($1,true)`,w1),/not submitted/);
 await q('ASSISTANT',`select erp_private.month_week_submit($1,$2::jsonb)`,w1,all);
 // Independent clearance: an Assistant cannot clear; a reviewer returns with a note, the preparer resubmits.
 await assert.rejects(()=>q('ASSISTANT',`select erp_private.month_week_clear($1,true)`,w1),/A Supervisor or a Manager/);
 await assert.rejects(()=>q('SUPERVISOR',`select erp_private.month_week_clear($1,false,'short')`,w1),/at least 10/);
 await q('SUPERVISOR',`select erp_private.month_week_clear($1,false,'Bank reconciliation is missing March')`,w1);
 assert.equal((await q('MANAGER','select erp_private.month_overview($1) o',P))[0].o[0].cleared,0,'a returned week does not count');
 await q('ASSISTANT',`select erp_private.month_week_submit($1,$2::jsonb)`,w1,all);
 // The database itself refuses a clearance by the submitter even if a screen forgot to check.
 await assert.rejects(()=>tx`update erp_private.work_period_weeks set status='Cleared',cleared_by=${A},cleared_at=now() where task_id=${w1}`,/different reviewer|cleared_by/);
 // A Supervisor or, for now, a Manager clears or returns a week, never a Partner, and clearing sends nothing to the client.
 for(const ok of [true,false])await assert.rejects(()=>q('PARTNER',`select erp_private.month_week_clear($1,$2,'A reason of enough length')`,w1,ok),/A Supervisor or a Manager/);
 await q('SUPERVISOR',`select erp_private.month_week_clear($1,true)`,w1);
 assert.deepEqual((await tx`select kind,carried from erp_private.work_exceptions where first_task=${w1}`).map(x=>[x.kind,x.carried]),[['Bank statement missing',1]],'clearing by hand carries what is open');
 const events=async()=>(await tx`select action,after_values v from erp_private.audit_events where record_key=${w1} and action like 'WEEKLY%' order by event_id`);
 assert.deepEqual((await events()).map(e=>e.action),['WEEKLY_RETURNED','WEEKLY_CLEARED']);assert.deepEqual((await events())[0].v,{actor_id:actors.SUPERVISOR.staff_id,period_id:wp,week:1,reason:'Bank reconciliation is missing March'});
 const send=(role,to='client@example.com')=>q(role,`select erp_private.month_week_sent($1,'Email',$2,'Fictional message asking the client to confirm')`,w1,to);
 await assert.rejects(()=>send('SUPERVISOR'),/does not need the client to confirm/);
 await assert.rejects(()=>q('ASSISTANT','select erp_private.month_week_confirmation($1,true)',P),/Partner, Manager or Supervisor/);
 await q('MANAGER','select erp_private.month_week_confirmation($1,true)',P);
 for(const role of ['ASSISTANT','PARTNER'])await assert.rejects(()=>send(role),/Lead or a Manager/);
 await send('SUPERVISOR');await assert.rejects(()=>send('MANAGER'),/already recorded as sent/);
 assert.equal((await events()).at(-1).action,'WEEKLY_SENT_TO_CLIENT');
 await assert.rejects(()=>tx`update erp_private.work_period_weeks set return_note='changed later' where task_id=${w1}`,/cleared week is final/);
 ov=(await q('MANAGER','select erp_private.month_overview($1) o',P))[0].o[0];assert.equal(ov.cleared,1);assert.equal(ov.weeks[0].sent_to,'client@example.com');assert.equal(ov.client_confirms,true);assert.equal(ov.alone,false);
 // What was submitted is kept: proved items ticked, explained ones not ticked but explained.
 assert.deepEqual(ov.weeks[0].checklist,{sales:false,purchases:false,bank:false,mapping:true,review:true,reporting:true});assert.deepEqual(Object.keys(ov.weeks[0].explanations).sort(),['bank','purchases','sales'],'an explanation of an exception is kept too');
 const check=(await q('ASSISTANT','select erp_private.month_record_check($1) c',wp))[0].c;assert.deepEqual(Object.keys(check.weeks),[ov.weeks[1].task_id],'only the week that is open now');assert.equal(check.close.length,8);
 await assert.rejects(()=>q('INTERN','select erp_private.month_week_items($1)',w1),/permission denied/);
 // A week opens after the week before it is cleared.
 assert.deepEqual(ov.weeks.map(w=>w.locked),[false,false,true,true]);
 await assert.rejects(()=>q('ASSISTANT',`select erp_private.month_week_submit($1,$2::jsonb)`,ov.weeks[3].task_id,all),/Week 4 opens after week 3/);
 for(const wk of ov.weeks.slice(1).map(w=>w.task_id)){await q('ASSISTANT',`select erp_private.month_week_submit($1,$2::jsonb)`,wk,all);if((await tx`select status from erp_private.work_period_weeks where task_id=${wk}`)[0].status==='Submitted')await q('MANAGER',`select erp_private.month_week_clear($1,true)`,wk);}
 ov=(await q('MANAGER','select erp_private.month_overview($1) o',P))[0].o[0];assert.equal(ov.cleared,4);
 // Extra tasks: any number, assigned to an Assistant only.
 await q('SUPERVISOR',`select erp_private.month_add_task($1,'Late sales invoices','2026-12-22',$2)`,wp,A);
 await q('MANAGER',`select erp_private.month_add_task($1,'Payroll tie-out','2026-12-23',$2)`,wp,A);
 await assert.rejects(()=>q('MANAGER',`select erp_private.month_add_task($1,'Manager task','2026-12-23',$2)`,wp,actors.MANAGER.staff_id),/Assistant/);
 assert.equal((await q('MANAGER','select erp_private.month_overview($1) o',P))[0].o[0].extra_tasks,3);
 // Month-end flag for a month with fewer than four clearances.
 const wpOld=(await q('MANAGER','select erp_private.month_open($1,$2,$3) w',P,'2026-01-01',A))[0].w;
 const old=(await q('MANAGER','select erp_private.month_overview($1) o',P))[0].o.find(x=>x.work_period_id===wpOld);assert.match(old.flag,/Fewer than four/);
 const everything=JSON.stringify({...Object.fromEntries(['setup','coverage','sources','exceptions','balances','stock_assets','journals','tax'].map(k=>[k,'Fictional client has no records to show'])),figures:true}),closeOf=async(w,role='MANAGER')=>(await q(role,'select erp_private.month_overview($1) o',P))[0].o.find(x=>x.work_period_id===w).close;
 // The close: after the month has ended, every week cleared, every item ticked, approved by a Partner or Manager who did not prepare it.
 const cl=(await closeOf(wpOld)).task_id;assert.match((await closeOf(wpOld)).outstanding[1],/^no bank statement is in/,'no explanation replaces the statement or the declaration');
 await tx`insert into erp_private.source_declarations(client_id,project_id,source_key,obligation_code,period_month,declarant_name,declared_on,reason,recorded_by) values(${C},${P},'bank','VAT','2026-01-01','Fictional Director','2026-02-02','The fictional client is cash-only this month',${actors.MANAGER.staff_id})`;
 assert.deepEqual((await closeOf(wpOld)).outstanding,['4 of 4 weekly tasks not cleared']);
 await assert.rejects(()=>q('ASSISTANT','select erp_private.month_close_submit($1,$2::jsonb,null)',cl,everything),/4 of 4 weekly/);
 for(const w of old.weeks){await q('ASSISTANT',`select erp_private.month_week_submit($1,$2::jsonb)`,w.task_id,all);}
 assert.ok((await tx`select bool_and(auto_closed) ok from erp_private.work_period_weeks where work_period_id=${wpOld}`)[0].ok,'ended weeks close once the missing records are explained');
 await assert.rejects(()=>q('ASSISTANT',`select erp_private.month_close_submit($1,'{"figures":true,"setup":true}',null)`,cl),/setup: no verified tax profile/);
 await assert.rejects(()=>q('ASSISTANT','select erp_private.month_close_submit($1,$2::jsonb,null)',cl,everything.replace('true','false')),/Read the final figures/);
 await assert.rejects(()=>q('MANAGER','select erp_private.month_close_submit($1,$2::jsonb,null)',cl,everything),/Assistant assigned/);
 await q('ASSISTANT',`select erp_private.month_close_submit($1,$2::jsonb,'Fictional close')`,cl,everything);
 // A Supervisor checks first; a Manager may go ahead without the check only with a recorded reason.
 await assert.rejects(()=>q('MANAGER','select erp_private.month_close_decide($1,true)',cl),/Supervisor checks this close first/);
 await q('SUPERVISOR','select erp_private.month_close_decide($1,true)',cl);assert.equal((await closeOf(wpOld)).status,'Checked');
 await assert.rejects(()=>q('SUPERVISOR','select erp_private.month_close_decide($1,true)',cl),/already checked/);
 await assert.rejects(()=>q('MANAGER',`select erp_private.month_close_decide($1,false,'no')`,cl),/at least 10/);
 await q('MANAGER',`select erp_private.month_close_decide($1,false,'Depreciation is missing for vehicles')`,cl);assert.equal((await closeOf(wpOld)).status,'Returned');
 // A high-risk item stops the approval until a Manager or Partner has written a reason for exactly these figures.
 const bought=async(start,end,date,party,amount)=>{const b=id();await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${b},${P},${id()},'Purchases',1,'Purchases',${start},${end},'{}',1,1,0,0,${A})`;await tx`insert into erp_private.workbook_rows(row_id,batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized,route,category_code,account_code) select ${id()},${b},${P},${C},'Purchases',1,${party},'{}',${JSON.stringify({date,invoice:'F-'+party,party,amount,vat:0,vat_category:'0%',description:'Fictional goods'})},route,category_code,code from erp_private.account_catalog where code='61000'`;};
 await db.exec('set session_replication_role=replica');await bought('2025-12-01','2025-12-31','2025-12-10','Fictional Old Supplier',5000);await bought('2026-01-01','2026-01-31','2026-01-12','Fictional New Supplier',150000);await db.exec('reset session_replication_role');
 await q('ASSISTANT',`select erp_private.month_close_submit($1,$2::jsonb,null)`,cl,everything);await q('SUPERVISOR','select erp_private.month_close_decide($1,true)',cl);
 await assert.rejects(()=>q('MANAGER','select erp_private.month_close_decide($1,true)',cl),/1 high-risk item\(s\) need a written reason.*Fictional New Supplier is new to this client: KES 150,000/);
 const risk=(await q('MANAGER',`select * from erp_private.month_risk_list($1,'2026-01-01')`,P))[0],answer=(role,why,detail=risk.detail)=>q(role,`select erp_private.month_risk_answer($1,'2026-01-01',$2,$3,$4)`,P,risk.risk_key,detail,why);
 await assert.rejects(()=>answer('SUPERVISOR','Contract sighted and signed'),/Manager or Partner/);await assert.rejects(()=>answer('MANAGER','ok'),/at least 10/);await assert.rejects(()=>answer('MANAGER','Contract sighted and signed','Other figures'),/figures changed/);
 await answer('MANAGER','New shelving contract sighted');await assert.rejects(()=>q('MANAGER',`insert into erp_private.month_risk_reasons(project_id,month,risk_key,detail,reason,given_by) values($1,'2026-01-01','x','x','Fictional reason',$2)`,P,actors.MANAGER.staff_id),/permission denied/);
 await q('MANAGER','select erp_private.month_close_decide($1,true)',cl);
 assert.equal((await closeOf(wpOld)).status,'Closed');
 // Late work reopens the close; the month itself stays open until its return is filed.
 const late=(await q('ASSISTANT',`select erp_private.month_add_task($1,'eTIMS invoice found late','2027-01-20',$2) t`,wpOld,A))[0].t;
 assert.equal((await closeOf(wpOld)).status,'Reopened');assert.deepEqual((await closeOf(wpOld)).outstanding,['1 added task(s) not finished']);assert.equal((await tx`select status from erp_private.tasks where task_id=${cl}`)[0].status,'In Progress');
 await assert.rejects(()=>q('ASSISTANT',`select erp_private.month_close_submit($1,$2::jsonb,null)`,cl,everything),/added task/);
 await db.exec('set session_replication_role=replica');await tx`update erp_private.tasks set status='Completed' where task_id=${late}`;await db.exec('reset session_replication_role');
 await q('ASSISTANT',`select erp_private.month_close_submit($1,$2::jsonb,null)`,cl,everything);await q('PARTNER',`select erp_private.month_close_decide($1,true,'The Supervisor is on leave this week')`,cl);
 // A report needs the closes from the first automatic month on, for whole months that have ended.
 await tx`update erp_private.month_auto_start set first_month='2026-01-01'`;
 const gaps=async(f,t2)=>(await q('MANAGER','select erp_private.month_close_gaps($1,$2,$3) g',P,f,t2))[0].g;
 assert.deepEqual(await gaps('2026-01-01','2026-01-31'),[]);assert.deepEqual(await gaps('2026-01-01','2026-02-28'),['February 2026: not opened']);assert.deepEqual(await gaps('2026-02-01','2026-02-20'),[],'a part month needs no close');
 // Data that changes after the close is noticed without anybody adding a task.
 // The pack's own evidence: another account on a line ends the approval, a return that is only approved and filed later does not, and a close approved before this rule keeps its old one.
 const raw=async f=>{await db.exec('set session_replication_role=replica');try{await f();}finally{await db.exec('reset session_replication_role');}},[bl]=await tx`select row_id,account_code from erp_private.workbook_rows where row_key='Fictional New Supplier'`;
 await raw(()=>tx`update erp_private.workbook_rows set account_code='61030' where row_id=${bl.row_id}`);assert.deepEqual(await gaps('2026-01-01','2026-01-31'),['January 2026: data changed after the close']);assert.equal((await closeOf(wpOld)).status,'Changed after close');
 await tx`alter table erp_private.month_closes disable trigger user`;const [kept]=await tx`select pack_print from erp_private.month_closes where task_id=${cl}`;await tx`update erp_private.month_closes set pack_print=null where task_id=${cl}`;assert.deepEqual(await gaps('2026-01-01','2026-01-31'),[]);await tx`update erp_private.month_closes set pack_print=${kept.pack_print} where task_id=${cl}`;await tx`alter table erp_private.month_closes enable trigger user`;
 await raw(()=>tx`update erp_private.workbook_rows set account_code=${bl.account_code} where row_id=${bl.row_id}`);assert.deepEqual(await gaps('2026-01-01','2026-01-31'),[]);
 await raw(()=>tx`update erp_private.tax_cases set status='Locked',reviewed_by=${actors.MANAGER.staff_id},review_snapshot='{}' where project_id=${P} and starts_on='2026-01-01' and status='Submitted'`);assert.deepEqual(await gaps('2026-01-01','2026-01-31'),[],'approving the return later is not a change of evidence');
 await tx`update erp_private.month_closes set data_print='earlier' where task_id=${cl}`;assert.deepEqual(await gaps('2026-01-01','2026-01-31'),['January 2026: data changed after the close']);
 await tx`update erp_private.month_auto_start set first_month='2027-01-01'`;assert.deepEqual(await gaps('2026-01-01','2026-12-31'),[],'months before the first automatic month are never required');
 // A second record for the same client and month needs a documented reason and a Manager or Partner.
 const P2=id();await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,status) values(${P2},${C},${F},'Second engagement','TAX-COMP',${actors.MANAGER.staff_id},'Draft')`;await activate(P2);await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P2},${actors.SUPERVISOR.staff_id},${F},'SUPERVISOR')`;
 await assert.rejects(()=>q('MANAGER','select erp_private.month_open($1,$2,$3)',P2,month,A),/second one/);
 await assert.rejects(()=>q('SUPERVISOR','select erp_private.month_open($1,$2,$3,$4)',P2,month,A,'Client uses two engagements by agreement'),/Manager or Partner/);
 await q('MANAGER','select erp_private.month_open($1,$2,$3,$4)',P2,month,A,'Client uses two engagements by agreement');
 // The lock: a filing record that covers the month closes it; ordinary tasks are refused; only a supplementary task under an open amendment is accepted.
 const case0=id(),manager=actors.MANAGER.staff_id,partner=actors.PARTNER.staff_id;
 // The PAYE return, filed on the 9th, does not end the month of a client with VAT: late VAT data can still come in.
 const paye=id();await db.exec('set session_replication_role=replica');
 await tx`insert into erp_private.client_tax_profiles(client_id,entity_type,residency,regime,obligations,effective_from,effective_to,notes,status,created_by,verified_by,verified_at) values(${C},'Company','Resident','Standard',ARRAY['VAT','PAYE'],'2026-01-01','2027-12-31','Fictional profile','Verified',${manager},${partner},now())`;
 await tx`insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,status,prepared_by,reviewed_by,review_snapshot,reviewed_at,filing_date) values(${paye},${P},'PAYE','2026-12-01','2026-12-31','Filed',${A},${manager},'{}'::jsonb,now(),'2027-01-09')`;
 await tx`insert into erp_private.tax_filings(case_id,project_id,client_id,kind,starts_on,ends_on,prepared_by,filed_on,itax_reference,acknowledgement_status,recorded_by,legacy) values(${paye},${P},${C},'PAYE','2026-12-01','2026-12-31',${A},'2027-01-09','ITAX0009','ACKNOWLEDGEMENT_RECEIVED',${partner},true)`;
 await db.exec('reset session_replication_role');
 assert.equal((await q('MANAGER','select erp_private.month_overview($1) o',P))[0].o.find(x=>x.work_period_id===wp).closed,false);
 await tx`insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,status,prepared_by,reviewed_by,review_snapshot,reviewed_at,filing_date) values(${case0},${P},'VAT','2026-12-01','2026-12-31','Filed',${A},${manager},'{}'::jsonb,now(),'2027-01-15')`.catch(async e=>{console.log('tax_cases insert needs more columns: '+e.message);throw e;});
 await tx`insert into erp_private.tax_filings(case_id,project_id,client_id,kind,starts_on,ends_on,prepared_by,filed_on,itax_reference,acknowledgement_status,recorded_by,legacy) values(${case0},${P},${C},'VAT','2026-12-01','2026-12-31',${A},'2027-01-15','ITAX0001','ACKNOWLEDGEMENT_RECEIVED',${partner},true)`;
 assert.equal((await q('MANAGER','select erp_private.month_overview($1) o',P))[0].o.find(x=>x.work_period_id===wp).closed,true);
 await assert.rejects(()=>q('MANAGER',`select erp_private.month_add_task($1,'Another task','2027-01-20',$2)`,wp,A),/closed/);
 await assert.rejects(()=>q('MANAGER',`select erp_private.month_new_week($1)`,wp),/closed/);
 await assert.rejects(()=>tx`insert into erp_private.tasks(project_id,assigned_to,task_name,due_at) values(${P},${A},'Side door','2026-12-30T17:00:00+03:00')`,/closed/);
 // Late iTax data: a supplementary task under an open amendment, linked to the original month.
 const amend=id();await tx`insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,status,prepared_by,amends_case_id,amendment_no,amendment_reason) values(${amend},${P},'VAT','2026-12-01','2026-12-31','Draft',${A},${case0},1,'Late iTax invoices were found')`;
 const sup=(await q('MANAGER',`select erp_private.month_add_task($1,'Late iTax invoices','2027-01-20',$2,$3) t`,wp,A,amend))[0].t;
 assert.equal((await tx`select task_kind from erp_private.work_period_tasks where task_id=${sup}`)[0].task_kind,'Supplementary');
 // Other months stay open.
 assert.ok((await q('MANAGER','select erp_private.month_overview($1) o',P))[0].o.find(x=>x.work_period_id===wpOld).closed===false);
 // The new month opens by itself on its first day, while December's return is filed or not, and once only.
 await tx`insert into erp_private.staff_firm_access(staff_id,firm_id) values(${A},${F}) on conflict do nothing`;
 const run=async day=>(await tx`select erp_private.month_auto_run(${day}::date) r`)[0].r;
 assert.equal((await run('2026-12-31')).opened,0,'nothing opens before the first automatic month');
 const jan=await run('2027-01-01');assert.deepEqual([jan.opened,jan.failed],[1,0]);assert.equal((await run('2027-01-02')).opened,0);
 await run('2027-01-04');const lead1=await tx`select recipient_id,message from erp_private.notifications where event_key like 'month-opened:2027-01-01%'`;assert.ok(lead1.length>=1);assert.match(lead1[0].message,/1 month\(s\) opened automatically for January 2027/);
 const feb=await run('2027-02-01');assert.equal(feb.opened,1,'February opens although January is neither cleared nor closed');
 const after=(await q('MANAGER','select erp_private.month_overview() o'))[0].o,j=after.find(x=>x.month_start==='2027-01-01');
 assert.equal(j.opened_automatically,true);assert.equal(j.needs_confirmation,true);
 const A2=actors.ASSISTANT2.staff_id;
 await assert.rejects(()=>q('ASSISTANT','select erp_private.month_confirm($1)',j.work_period_id),/Partner, Manager or Supervisor/);
 await q('SUPERVISOR','select erp_private.month_confirm($1,$2)',j.work_period_id,A2);
 const j2=(await q('MANAGER','select erp_private.month_overview() o'))[0].o.find(x=>x.month_start==='2027-01-01');assert.equal(j2.needs_confirmation,false);assert.ok(j2.weeks.every(w=>w.assigned_to===A2));
 await q('SUPERVISOR','select erp_private.month_confirm($1,$2)',j.work_period_id,A);assert.equal(j.weeks.length,4);assert.equal(j.due_on,'2027-02-15');assert.equal(j.weeks[0].assigned_to,A,'the last preparer continues');
 // Scheduled work follows the same dates: payroll and payroll taxes on the 9th, deemed interest on the 5th, everything else on the 15th, weekly work included.
 const occ=await tx`select template_key,task_name,period_start::text s,(due_at at time zone 'Africa/Nairobi')::date::text d,(release_at at time zone 'Africa/Nairobi')::date::text r from erp_private.schedule_occurrences('Weekly + Monthly','Tax Compilation','2027-01-01','2027-02-28','2027-01-01',ARRAY['VAT','PAYE','Payroll','NSSF','MRI','Fringe benefit','Deemed interest'],'2027-03-31T00:00Z',12,31)`;
 const dueFor=k=>[...new Set(occ.filter(o=>o.template_key===k&&o.s==='2027-01-01').map(o=>o.d))];
 for(const k of ['monthly-paye','monthly-payroll','monthly-nssf','monthly-fringe-benefit'])assert.deepEqual(dueFor(k),['2027-02-09'],k);
 for(const k of ['monthly-vat','monthly-mri','monthly-compile','monthly-review','monthly-report'])assert.deepEqual(dueFor(k),['2027-02-15'],k);
 assert.deepEqual(dueFor('monthly-deemed-interest'),['2027-02-05']);
 assert.deepEqual([...new Set(occ.filter(o=>o.template_key==='weekly-sales'&&o.s.startsWith('2027-02')).map(o=>o.d))],['2027-03-15']);
 assert.equal(occ.find(o=>o.template_key==='monthly-vat'&&o.s==='2027-02-01').r,'2027-02-01','February work is released on 1 February, while January work is still open');
 // The readiness check goes out on the last working day, once.
 assert.equal((await tx`select erp_private.month_last_working_day('2027-01-01')::text d`)[0].d,'2027-01-29');
 assert.ok((await run('2027-01-29')).notified>=1);assert.equal((await run('2027-01-29')).notified,0);
 assert.match((await tx`select message from erp_private.notifications where event_key like ${'month-ready:'+j.work_period_id+'%'} limit 1`)[0].message,/4 of 4 weekly tasks not cleared.*15 February/);
});
