// The escalation register and the closing rule (30 Dec 2026): one case per escalation, answer times in working hours, nobody decides or closes their own,
// the task never moves, and work is closed by a third person only when nothing of its period still waits.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]})),{JSDOM}=require('jsdom');
globalThis.Deno=globalThis.Deno||{env:{get:()=>''}};
const {escalationAction}=await import('../supabase/functions/staff-workspace-v12/escalation-actions.ts'),{procedureAction}=await import('../supabase/functions/staff-workspace-v12/procedure-actions.ts'),{workAction}=await import('../supabase/functions/staff-workspace-v12/work-actions.ts');
const {areaForStaffAction}=await import('../supabase/functions/staff-workspace-v12/staff-access-control.mjs');
import {caseCard,caseSteps,createEscalationsUI} from '../staff-escalations.mjs';import {stageLabel} from '../staff-procedure-stage.mjs';
const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8');
const esc=x=>String(x??'').replace(/[&<>"]/g,c=>`&#${c.charCodeAt(0)};`);
const base={case_id:'c1',case_no:7,route:'Manager',client_name:'Fictional Ltd',project_id:'p1',project_name:'Books',task_id:'t1',task_name:'Map purchases',category:'Other',severity:'Urgent',status:'Raised',reason:'<b>Decide</b> please',raised_by:'a',raiser_name:{full_name:'CPA Ann Fictional',staff_number:'PCL0099'},created_at:'2026-12-30T06:00:00Z',answer_by:'2026-12-30T08:00:00Z',late:true,can_decide:true,can_close:false,revision:3,working_hours:4};
test('screens: steps follow the case, text is escaped, and the choices match the server',()=>{
 assert.deepEqual(caseSteps(base,{staff_id:'m'}).map(x=>x[0]),['decide','acknowledge','duplicate']);
 assert.deepEqual(caseSteps({...base,can_decide:false},{staff_id:'a'}),[],'the person who raised it cannot decide it');
 assert.deepEqual(caseSteps({...base,status:'Decision recorded',can_decide:false,can_close:true},{staff_id:'a'}).map(x=>x[0]),['resolve','reopen']);
 const h=caseCard(base,{esc,me:{staff_id:'m'}});assert.doesNotMatch(h,/<b>Decide/);assert.match(h,/Late/);assert.match(h,/Ann · PCL0099/);assert.doesNotMatch(h,/Fictional,/);
 assert.equal(rd('staff-escalation-rules.mjs'),rd('supabase/functions/staff-workspace-v12/escalation-rules.mjs'));
 for(const a of ['task_case_list','task_case_open','task_case_act','task_case_people','task_case_events','task_case_owners','work_review_stage'])assert.equal(areaForStaffAction(a),'projects',a);
 assert.equal(stageLabel({stage:'Delivered - pending closure',profile:'Compilation review'}),'Reviewed, pending closure');assert.equal(stageLabel({stage:'Delivered - pending closure',profile:'Service deliverable'}),'Delivered - pending closure');
});
test('raising from a task sends the choices, and the only Partner is sent to a Manager',async()=>{
 const doc=new JSDOM('<form id="editForm"><select name="route"><option value="Manager">m</option></select><label data-send-to></label></form>').window.document,calls=[],modals=[];
 const mount=(role,sole)=>createEscalationsUI({esc,document:doc,render(){},notice(){},form:b=>b,me:()=>({category_code:role}),snapshot:()=>1,today:()=>'2026-12-30',openTask(){},modal:(t,h,f)=>modals.push({t,h,f}),request:async p=>{calls.push(p);return p.action==='task_case_people'?{people:[{staff_id:'m1',full_name:'Manager One',staff_number:'PCL0098',on_leave:true}],sole_partner:sole}:{cases:[],closed:false};}});
 await mount('PARTNER',true).raise({project:{project_id:'p1',project_name:'Books'},clientName:'Fictional Ltd'});
 assert.match(modals[0].h,/independent view/);assert.doesNotMatch(modals[0].h,/Another Partner/);assert.match(modals[0].h,/Manager · PCL0098 \(on leave\)/);
 await modals[0].f(new Map([['route','Manager'],['send_to','m1'],['category','Other'],['severity','High'],['reason','Please decide this one']]));
 assert.deepEqual(calls.at(-1),{action:'task_case_open',project_id:'p1',task_id:null,route:'Manager',send_to:'m1',category:'Other',severity:'High',reason:'Please decide this one'});
 await mount('ASSISTANT',true).raise({project:{project_id:'p1',project_name:'Books'},clientName:'F'});assert.doesNotMatch(modals.at(-1).h,/value="Partner"/);
});
const db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
test('the register and the closing rule on a real database layer',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(rd('supabase/migrations/'+f).replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'ESCQA','Fictional register firm')`;
 const ROLES=['PARTNER','MANAGER','MANAGER2','SUPERVISOR','ASSISTANT','ASSISTANT2','INTERN'];
 for(const role of ROLES){const cat=role.replace('2',''),a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:cat};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${cat},${cat==='INTERN'?'Contract':'Permanent'},'2099-12-31','Active',now()-interval '1 day')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await db.exec('alter table erp_private.projects disable trigger projects_guard;alter table erp_private.projects disable trigger entity_activation');
 const S=r=>actors[r].staff_id;
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'UAT FICTIONAL REGISTER LTD',${S('MANAGER')})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,status) values(${P},${C},${F},'Fictional register project','TAX-COMP',${S('MANAGER')},'Active')`;
 for(const role of ['SUPERVISOR','ASSISTANT','ASSISTANT2'])await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${S(role)},${F},${actors[role].category_code})`;
 const task=async(name,x={})=>{const T=id();await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name,due_at,period_start,period_end,blocked_reason) values(${T},${P},${S('ASSISTANT')},${name},'2026-12-31T14:00:00Z',${x.from||'2026-12-01'},${x.to||'2026-12-31'},${x.blocked||null})`;return T;};
 const T=await task('Fictional mapping task',{blocked:'Waiting for the bank'});
 // Working time: Friday 16:00 plus 2 hours is Monday 09:00; New Year's Day is skipped.
 const hrs=async(from,h)=>(await tx`select erp_private.add_working_hours(${from}::timestamptz,${h}) x`)[0].x.toISOString();
 assert.equal(await hrs('2027-02-05T13:00:00Z',2),'2027-02-08T06:00:00.000Z');assert.equal(await hrs('2026-12-31T13:30:00Z',1),'2027-01-04T05:30:00.000Z');
 assert.equal((await tx`select erp_private.add_working_days('2027-01-04',-1)::text d`)[0].d,'2026-12-31');

 const go=(role,p)=>as(role,a=>escalationAction(tx,a,p)),open=(role,x={})=>go(role,{action:'task_case_open',project_id:P,task_id:T,route:'Manager',category:'Accounting or tax treatment',severity:'High',reason:'Please decide how to treat this invoice',...x});
 const list=async(role,closed=false)=>(await go(role,{action:'task_case_list',closed})).cases,get=async(role,cid,closed=false)=>(await list(role,closed)).find(c=>c.case_id===cid);
 const act=async(role,cid,step,x={})=>{const [c]=await tx`select revision from erp_private.escalation_cases where case_id=${cid}`;return go(role,{action:'task_case_act',case_id:cid,step,revision:String(c.revision),note:'A clear note about this step',...x});};
 await assert.rejects(open('INTERN'),/Escalations are for/);await assert.rejects(open('ASSISTANT',{route:'Partner'}),/Assistant asks/);await assert.rejects(open('MANAGER'),/Supervisor or Assistant/);
 await assert.rejects(open('PARTNER',{route:'Partner'}),/no other active Partner/);
 const people=(await go('ASSISTANT',{action:'task_case_people',project_id:P})).people.map(x=>x.staff_id);assert.ok(people.includes(S('SUPERVISOR'))&&people.includes(S('MANAGER2'))&&people.includes(S('PARTNER')));

 // Raised to a named Manager: the task stays, its due date and its blocked reason stay.
 const before=(await tx`select assigned_to,due_at,blocked_reason,status from erp_private.tasks where task_id=${T}`)[0],c1=(await open('ASSISTANT',{send_to:S('MANAGER')})).case_id;
 assert.deepEqual((await tx`select assigned_to,due_at,blocked_reason,status from erp_private.tasks where task_id=${T}`)[0],before);
 await assert.rejects(open('ASSISTANT'),/already escalated/);
 const mine=await get('ASSISTANT',c1);assert.equal(mine.can_decide,false);assert.equal(mine.severity,'High');assert.equal(mine.original_due_at.toISOString(),'2026-12-31T14:00:00.000Z');
 assert.equal((await get('MANAGER2',c1)).can_decide,false,'the named Manager has time to answer first');assert.equal(await get('ASSISTANT2',c1),undefined);assert.equal(await get('SUPERVISOR',c1),undefined);
 await assert.rejects(act('ASSISTANT',c1,'decide'),/someone else must decide/);await assert.rejects(act('MANAGER2',c1,'decide'),/still has time/);
 await assert.rejects(as('MANAGER',()=>tx`update erp_private.escalation_cases set status='Resolved' where case_id=${c1}`),/permission denied/);
 await assert.rejects(go('MANAGER',{action:'task_case_act',case_id:c1,step:'acknowledge',revision:'99'}),/changed/);
 // Late: the Partners and Managers are told once, and any Manager of the firm may then answer.
 const age=cid=>tx`update erp_private.escalation_cases set answer_by=now()-interval '1 hour' where case_id=${cid}`;await age(c1);
 assert.equal((await tx`select erp_private.escalation_late_scan() n`)[0].n,1);assert.equal((await tx`select erp_private.escalation_late_scan() n`)[0].n,0);
 assert.equal((await tx`select count(*)::int n from erp_private.notifications where event_key like ${'case-late:'+c1+'%'}`)[0].n,3);
 assert.equal((await get('MANAGER2',c1)).late,true);
 await act('MANAGER',c1,'acknowledge',{note:''});await assert.rejects(act('MANAGER2',c1,'decide'),/still has time/,'once the named Manager is on it, it is theirs');
 await assert.rejects(act('MANAGER',c1,'resolve'),/record a decision/);
 await act('MANAGER',c1,'decide',{note:'Record it now and ask for the credit note'});
 assert.equal((await tx`select status from erp_private.escalations where raised_by=${S('ASSISTANT')}`)[0].status,'Resolved');
 await act('MANAGER',c1,'assign',{owner_id:S('ASSISTANT'),due_on:'2099-01-05',note:'Ask the client for the credit note'});
 await assert.rejects(act('ASSISTANT',c1,'resolve'),/someone else confirms/);
 await assert.rejects(act('MANAGER',c1,'assign',{owner_id:S('INTERN'),due_on:'2099-01-05'}),/active member of staff/);
 await act('ASSISTANT',c1,'reopen',{note:'The client refuses to send one'});assert.equal((await get('MANAGER',c1)).status,'Reopened');
 await act('MANAGER',c1,'decide',{note:'Then record the invoice in full'});await act('ASSISTANT',c1,'resolve',{note:'Recorded, see the purchases file'});
 assert.equal(await get('MANAGER',c1),undefined);assert.equal((await get('MANAGER',c1,true)).status,'Resolved');
 const steps=(await go('MANAGER',{action:'task_case_events',case_id:c1})).events.map(e=>e.step);assert.deepEqual(steps,['Raised','Acknowledged','Decision recorded','Action assigned','Reopened','Decision recorded','Resolved']);
 assert.equal((await as('ASSISTANT2',()=>tx`select * from erp_private.escalation_case_events where case_id=${c1}`)).length,0);

 const owners=(await go('MANAGER',{action:'task_case_owners',project_id:P})).people.map(x=>x.staff_id);assert.ok(owners.includes(S('ASSISTANT'))&&!owners.includes(S('INTERN')));
 assert.deepEqual((await get('MANAGER',c1,true)).raiser_name,{full_name:'Fictional ASSISTANT',staff_number:'ASSISTANT'});
 // A named Supervisor answers; the Partner route is for Partners; the only Partner asks a Manager; a duplicate closes both records.
 const c2=(await open('ASSISTANT',{send_to:S('SUPERVISOR')})).case_id;await act('SUPERVISOR',c2,'decide');assert.equal((await get('ASSISTANT',c2)).status,'Decision recorded');
 const c3=(await open('SUPERVISOR',{route:'Partner',severity:'Urgent'})).case_id;assert.equal(await get('MANAGER',c3),undefined);
 const c4=(await open('MANAGER',{route:'Partner'})).case_id,no3=(await get('PARTNER',c3)).case_no;
 await act('PARTNER',c4,'duplicate',{same_as:no3});assert.equal((await get('PARTNER',c4,true)).status,'Duplicate');assert.equal((await tx`select count(*)::int n from erp_private.partner_escalations where status='Open'`)[0].n,1);
 // The firm chosen at the top of the page narrows the register, and never widens it.
 const byFirm=async f=>(await go('MANAGER',{action:'task_case_list',closed:false,firm_id:f})).cases.length;assert.ok((await list('MANAGER')).length>0);assert.equal(await byFirm(F),(await list('MANAGER')).length);assert.equal(await byFirm(id()),0);
 for(const view of ['all','decision','late','action','urgent']){const v=await go('PARTNER',{action:'task_case_list',view});assert.equal(v.cases.length,v.views[view],view);assert.equal(v.total,v.views[view]);}
 const whole=await go('PARTNER',{action:'task_case_list'});assert.equal(whole.views.decision+whole.views.action,whole.views.all);assert.equal((await go('PARTNER',{action:'task_case_list',search:'no such words'})).total,0);
 assert.equal((await go('MANAGER',{action:'task_case_list',export:true})).file.rows,(await list('MANAGER')).length,'the file holds only what the person may see');
 const c5=(await open('PARTNER')).case_id;await assert.rejects(act('PARTNER',c5,'decide'),/someone else/);await act('MANAGER2',c5,'decide');await act('PARTNER',c5,'resolve');
 // An answer given on Home reaches the case.
 const [{escalation_id}]=await tx`select escalation_id from erp_private.escalation_cases where case_id=${c3}`;await go('PARTNER',{action:'partner_escalation_answer',escalation_id,note:'Hold the filing until Monday'});
 assert.equal((await get('SUPERVISOR',c3)).decision,'Hold the filing until Monday');

 // Closing: prepared, reviewed and closed by three people, and not while a journal of the period waits.
 const R=await task('Fictional monthly review'),step=(role,operation,x={})=>as(role,async a=>{const [w]=await tx`select revision from erp_private.task_procedures where task_id=${R}`;return procedureAction(tx,a,{action:'procedure_action',task_id:R,revision:String(w.revision),operation,message:'A clear note about this step',...x},()=>{throw Error('no tax');});});
 await step('SUPERVISOR','setup',{profile:'Compilation review',reviewer_id:S('MANAGER'),received_on:'2026-12-20'});await step('ASSISTANT','submit');
 const stage=(role,s)=>as(role,a=>workAction(tx,a,{action:'work_review_stage',stage:s}));
 assert.equal((await stage('MANAGER','check')).cards[0].can_act,true);await step('MANAGER','approve');
 assert.equal((await stage('MANAGER','closure')).cards[0].can_act,false);const cl=await stage('MANAGER2','closure');assert.equal(cl.cards[0].can_act,true);assert.equal(cl.counts.check,0);
 const at=f=>as('MANAGER2',a=>workAction(tx,a,{action:'work_review_stage',stage:'closure',firm_id:f}));assert.equal((await at(F)).cards.length,1);assert.equal((await at(id())).cards.length,0);assert.equal((await at(id())).counts.closure,0);
 const more=x=>as('MANAGER2',a=>workAction(tx,a,{action:'work_review_stage',stage:'closure',...x}));assert.equal((await more({search:'no such work'})).total,0);assert.equal((await more({search:'fictional monthly'})).total,1);assert.equal((await more({export:true})).file.rows,1);
 await assert.rejects(stage('ASSISTANT','check'),/Supervisors, Managers and Partners/);
 await assert.rejects(step('MANAGER','close',{evidence_verified:true}),/another Manager or Partner must close/);
 await assert.rejects(tx`update erp_private.task_procedures set stage='Closed',closed_by=${S('MANAGER')},closed_at=now() where task_id=${R}`,/another Manager or Partner must close|Independent Manager closure/);
 await db.exec('set session_replication_role=replica');const J=id();
 await tx`insert into erp_private.ledger_journals(journal_id,period_id,project_id,kind,journal_date,reference,status,prepared_by,last_prepared_by) values(${J},${id()},${P},'Adjustment','2026-12-15','FICT-1','Submitted',${S('ASSISTANT')},${S('ASSISTANT')})`;await db.exec('set session_replication_role=origin');
 await assert.rejects(step('MANAGER2','close',{evidence_verified:true}),/1 journal and 0 reports/);
 assert.equal((await as('MANAGER2',a=>procedureAction(tx,a,{action:'procedure_read',task_id:R},null))).waiting.journals,1);
 await db.exec(`set session_replication_role=replica;update erp_private.ledger_journals set status='Posted' where journal_id='${J}';set session_replication_role=origin`);
 await step('MANAGER2','close',{evidence_verified:true});assert.equal((await tx`select status from erp_private.tasks where task_id=${R}`)[0].status,'Completed');assert.equal((await stage('PARTNER','closed')).cards.length,1);

 // The morning message names control items once a day and never on a public holiday.
 const text=async(r,d)=>(await tx`select erp_private.waiting_digest_text(${S(r)}::uuid,${d}::date) x`)[0].x;
 assert.match(await text('ASSISTANT','2026-12-29'),/1 task due soon/);assert.match(await text('MANAGER','2027-01-05'),/1 overdue task in your team/);
 assert.equal((await tx`select erp_private.waiting_digest_scan('2027-01-01') n`)[0].n,0);assert.ok((await tx`select erp_private.waiting_digest_scan('2026-12-30') n`)[0].n>0);
});
