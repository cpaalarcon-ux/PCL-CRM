// Project budgets: lines that balance, approval by someone else, and the check before a new project starts.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {budgetAction}=await import('../supabase/functions/staff-workspace-v12/budget-actions.ts');
const {budgetLines,budgetPosition}=await import('../supabase/functions/staff-workspace-v12/budget-rules.mjs');
const {position}=await import('../staff-project-budget.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=v=>JSON.stringify(v);
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const act=(role,action,p={})=>as(role,a=>budgetAction(tx,a,{action,request_id:id(),...p}));
// The fictional example of the decision paper: 15 task hours, 1.5 contingency.
const LINES=[['Receive and check data',3,20],['Prepare tax schedules',7,40],['Independent review',3,25],['Approve, file and report',2,15]].map(([label,hours,share])=>({kind:'Task',label,hours,share}));
const SPARE={kind:'Contingency',label:'Contingency',hours:1.5,share:0};
test('the lines balance only when hours and shares agree',()=>{
 const all=budgetLines([...LINES,SPARE]);assert.equal(budgetPosition(all,16.5,100000).balanced,true);assert.equal(budgetPosition(all,15,100000).hours_left,-1.5);assert.equal(budgetPosition(all.slice(0,3),13,100000).share,85);
 assert.deepEqual(position(all,16.5,100000).gaps,[]);assert.match(position(all,20,100000).gaps[0],/3.5 hours of the budget are not on any line/);assert.match(position(all.slice(0,3),13,1).gaps[0],/85%/);
 assert.equal(budgetLines([{...SPARE,share:20}])[0].share,0);assert.throws(()=>budgetLines([{kind:'Task',label:'Work',hours:-1,share:0}]),/Hours/);
});
test('budget, approval and project start',async t=>{
 t.after(()=>db.close());
 const boot=fs.readFileSync(path.join(root,'tests/client_lifecycle.test.mjs'),'utf8').split('\n').find(l=>l.includes('create role anon'));await eval('(async()=>{'+boot+'})()');
 const files=fs.readdirSync(root+'/supabase/migrations').sort(),run=f=>db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'')),mine=files.findIndex(f=>f.includes('project_budget_gate'));
 for(const f of files.slice(0,mine))await run(f);
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'PBQA','Fictional budget firm')`;
 for(const role of ['PARTNER','MANAGER','MANAGER2','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace(/\d+$/,'')};
  await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${'PB'+role},${'pb-'+role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2028-12-31','Active',now()-interval '1 day')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;
  await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},${role==='ASSISTANT'?'Assigned':'Firm'})`;}
 await db.exec('set session_replication_role=replica');
 await tx`insert into erp_private.clients(client_id,company_name) values(${C},'Fictional Budget Client')`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 const project=async(name,service)=>{const pid=id();await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,status) values(${pid},${C},${F},${name},${service},'Draft')`;return pid;};
 const old=await project('Fictional earlier project','TAX-COMP');
 await db.exec('set session_replication_role=origin');for(const f of files.slice(mine))await run(f);await db.exec('set session_replication_role=replica');
 const other=(await tx`select service_code from erp_private.services where service_code not in('TAX-COMP') and service_code not like 'AUD-%' limit 1`)[0].service_code;
 const pid=await project('Fictional new project',other),tax=await project('Fictional tax project','TAX-COMP');await db.exec('set session_replication_role=origin');
 const block=p=>as('MANAGER',async()=>(await tx`select erp_private.project_budget_block(${p}::uuid) w`)[0].w);
 assert.equal(await block(old),null,'a project that existed before keeps the earlier rule');assert.match(await block(pid),/no approved budget/);
 const save=(role,o={},p=pid)=>act(role,'budget_save',{project_id:p,agreed_fee:100000,budgeted_hours:16.5,budgeted_cost:30000,effective_from:'2027-01-01',lines:[...LINES,SPARE],reason:'Signed scope FICT-1',submit:true,...o});
 const read=async(role='MANAGER2',p=pid)=>act(role,'budget_read',{project_id:p}),top=async()=>(await read()).versions[0];
 // A draft may be incomplete; sending it may not.
 await save('MANAGER',{submit:false,lines:LINES.slice(0,2)});let v=await top();assert.equal(v.status,'Draft');assert.match(await block(pid),/still a draft/);
 await assert.rejects(save('MANAGER',{revision:v.revision,budgeted_hours:20}),/16.5 hours and the budget is 20 hours/);
 await assert.rejects(save('MANAGER',{revision:v.revision,budgeted_hours:14.5,lines:[...LINES.slice(0,3),SPARE]}),/85%/);
 await assert.rejects(save('MANAGER',{revision:v.revision,lines:[...LINES,{...SPARE,label:'prepare TAX schedules'}]}),/same name/);
 await assert.rejects(save('MANAGER',{revision:99}),/changed this budget/);
 await save('MANAGER',{revision:v.revision});v=await top();assert.equal(v.status,'Submitted');assert.equal(v.version,1);
 await assert.rejects(save('MANAGER2',{revision:v.revision}),/waiting for approval/);
 // The preparer never approves, a stale page never approves, an Assistant sees nothing.
 const decide=(role,decision,o={})=>act(role,'budget_decide',{plan_id:v.plan_id,revision:v.revision,decision,...o});
 await assert.rejects(decide('MANAGER','Approve',{override_reason:'I am the only one here'}),/different Manager or Partner/);
 await assert.rejects(act('ASSISTANT','budget_board'),/Manager or Partner/);assert.equal((await as('ASSISTANT',()=>tx`select * from erp_private.project_budget_plans`)).length,0);
 await assert.rejects(decide('MANAGER2','Approve',{revision:1}),/changed after you opened it/);
 await decide('MANAGER2','Return',{note:'Split the review from the filing'});v=await top();assert.equal(v.status,'Returned');
 // Saving as someone else makes that person the preparer.
 await save('MANAGER2',{revision:v.revision});v=await top();await assert.rejects(decide('MANAGER2','Approve'),/different Manager or Partner/);assert.equal(await decide('MANAGER','Approve').then(r=>r.status),'Approved');
 assert.equal(await block(pid),null);assert.equal(Number((await tx`select budgeted_hours from erp_private.project_budgets where project_id=${pid}`)[0].budgeted_hours),16.5,'the register of budgets in force has it');
 await assert.rejects(tx`update erp_private.project_budget_plans set agreed_fee=1 where plan_id=${v.plan_id}`,/closed/);
 // A change is a later version, and the first stays.
 await assert.rejects(save('MANAGER'),/later start date/);await save('MANAGER',{effective_from:'2027-02-01',agreed_fee:120000});v=await top();assert.equal(v.version,2);await decide('PARTNER','Approve');assert.deepEqual((await read()).versions.map(x=>x.status),['Approved','Approved']);
 // The usual budget of a service.
 await assert.rejects(act('MANAGER','budget_standard_set',{plan_id:v.plan_id}),/Partner sets/);await act('PARTNER','budget_standard_set',{plan_id:v.plan_id});assert.equal((await read()).standard.lines.length,5);
 // A tax project may start first when a return is due; other work may not.
 await assert.rejects(act('MANAGER','budget_waive',{project_id:pid,reason:'VAT for December is due'}),/Only a tax project/);await act('MANAGER','budget_waive',{project_id:tax,reason:'VAT for December is due 20 January'});assert.equal(await block(tax),null);
 const board=(await act('MANAGER2','budget_board')).rows;assert.deepEqual(board.map(r=>r.project_name),['Fictional tax project']);assert.match(board[0].waiver_reason,/December/);
 // The database holds the rule itself: the office role cannot switch it off.
 await assert.rejects(as('PARTNER',()=>tx`update erp_private.projects set budget_required=false where project_id=${tax}`),/cannot be changed/);
 const third=id();await db.exec('set session_replication_role=replica');await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,status) values(${third},${C},${F},'Fictional third',${other},'Draft')`;await db.exec('set session_replication_role=origin');
 await db.exec(`alter table erp_private.projects disable trigger user;alter table erp_private.projects enable trigger zz_budget_gate`);
 await assert.rejects(as('PARTNER',()=>tx`update erp_private.projects set status='Active' where project_id=${third}`),/starts once its budget is approved/);
 // Sole practice: own approval with a reason.
 await save('PARTNER',{},third);v=(await read('PARTNER',third)).versions[0];await assert.rejects(decide('PARTNER','Approve'),/different Manager or Partner/);
 await db.exec('set session_replication_role=replica');await tx`insert into erp_private.firm_practice_declarations(firm_id,practitioners,declared_by,reason) values(${F},1,${actors.PARTNER.staff_id},'Fictional declaration')`;await db.exec('set session_replication_role=origin');
 await assert.rejects(decide('PARTNER','Approve'),/reason for approving your own/);await decide('PARTNER','Approve',{override_reason:'Sole practitioner, no Manager today'});
 await as('PARTNER',()=>tx`update erp_private.projects set status='Active' where project_id=${third}`);
});
