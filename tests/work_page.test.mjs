// The Work page: unassigned work, requests to take it, reassignment with a reason, and the record of who opened the client understanding.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {workspaceAction}=await import('../supabase/functions/staff-workspace-v12/workspace-actions.ts');
const {workAction}=await import('../supabase/functions/staff-workspace-v12/work-actions.ts');
const {workloadAction}=await import('../supabase/functions/staff-workspace-v12/workload-actions.ts');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),G=id(),C=id(),C2=id(),P=id(),P2=id(),T1=id(),T2=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const act=(role,p)=>as(role,a=>workspaceAction(tx,a,p));
const work=(role,p)=>as(role,a=>workAction(tx,a,p));
test('unassigned work is requested and approved, moves carry a reason, and each list shows the right people their work',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'ASQA','Fictional assign firm'),(${G},'ASQB','Fictional other firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','SUPERVISOR2','ASSISTANT','ASSISTANT2','INTERN','OTHERSUP']){
  const cat=role.replace(/\d/,'').replace('OTHERSUP','SUPERVISOR'),firm=role==='OTHERSUP'?G:F,a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:cat,full_name:'Fictional '+role};
  await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${a.full_name},${cat},'Permanent','2027-12-31','Active',now()-interval '1 day')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;
  await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${firm},'Assigned')`;
 }
 const S=actors.SUPERVISOR.staff_id,A=actors.ASSISTANT.staff_id,A2=actors.ASSISTANT2.staff_id,M=actors.MANAGER.staff_id;
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Mlima Traders',${M}),(${C2},'Pwani Fresh',${M})`;
 await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F}),(${C2},${F})`;
 for(const [p,c,n] of [[P,C,'Mlima monthly tax'],[P2,C2,'Pwani monthly tax']])await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${p},${c},${F},${n},'TAX-COMP',${M})`;
 for(const [p,s,r] of [[P,A,'ASSISTANT'],[P,A2,'ASSISTANT'],[P,M,'MANAGER'],[P2,A2,'ASSISTANT'],[P2,M,'MANAGER'],[P,actors.INTERN.staff_id,'INTERN'],[P,S,'SUPERVISOR'],[P2,S,'SUPERVISOR']])await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${p},${s},${F},${r})`;

 await db.exec('set session_replication_role=replica');await db.exec("update erp_private.projects set status='Active'");await db.exec('set session_replication_role=origin');
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name,description,due_at,status) values(${T1},${P},${A},'Capture January sales','Load the eTIMS sales file.',now()-interval '3 days','In Progress'),(${T2},${P2},${A2},'Capture January bank',null,now()+interval '3 days','In Review')`;
 const row=async t=>(await tx`select assigned_to,status,revision from erp_private.tasks where task_id=${t}`)[0],rev=async t=>String((await row(t)).revision);
 const ids=r=>r.cards.map(c=>c.task_id),read=(role,tab,extra={})=>work(role,{action:'work_read',tab,...extra});

 // Leaving a task unassigned: leaders only, with a reason, and only through this route.
 const why='Assistant is moving to the audit team';
 await assert.rejects(async()=>work('ASSISTANT',{action:'work_release',task_id:T1,reason:why,revision:await rev(T1)}),/Supervisor, Manager or Partner/);
 // A Supervisor of the same firm who is on neither project sees no work and can change none.
 for(const tab of ['team','unassigned','approvals','mine'])assert.deepEqual(ids(await read('SUPERVISOR2',tab)),[],tab);
 await assert.rejects(async()=>work('SUPERVISOR2',{action:'work_release',task_id:T1,reason:why,revision:await rev(T1)}),/Supervisor, Manager or Partner/);
 await assert.rejects(async()=>work('SUPERVISOR',{action:'work_release',task_id:T1,reason:'short',revision:await rev(T1)}),/reason/);
 await assert.rejects(async()=>work('OTHERSUP',{action:'work_release',task_id:T1,reason:why,revision:await rev(T1)}),/Supervisor, Manager or Partner/);
 await assert.rejects(()=>as('MANAGER',()=>tx`update erp_private.tasks set assigned_to=null where task_id=${T1}`),/Assign this task/);
 await assert.rejects(()=>work('SUPERVISOR',{action:'work_release',task_id:T1,reason:why,revision:'999'}),/changed/);
 await work('SUPERVISOR',{action:'work_release',task_id:T1,reason:why,revision:await rev(T1)});
 assert.deepEqual([(await row(T1)).assigned_to,(await row(T1)).status],[null,'Pending']);
 assert.equal((await tx`select count(*)::int n from erp_private.notifications where recipient_id=${A} and message like '%took back%'`)[0].n,1,'the earlier holder is told');

 // The unassigned list reaches every Assistant of the firm, with the understanding and instructions, and nobody outside it.
 const u=await read('ASSISTANT2','unassigned');assert.deepEqual(ids(u),[T1]);assert.equal(u.cards[0].overdue,true);assert.equal(u.cards[0].description,'Load the eTIMS sales file.');assert.equal(u.lead,false);
 assert.deepEqual(ids(await read('OTHERSUP','unassigned')),[]);
 await assert.rejects(()=>read('INTERN','unassigned'),/Work page is for/);await assert.rejects(()=>read('ASSISTANT','team'),/Supervisors, Managers and Partners/);
 const info=await work('ASSISTANT2',{action:'work_understanding',task_id:T1});assert.equal(info.client_name,'Mlima Traders');assert.ok(!('contacts' in info));
 assert.equal((await tx`select count(*)::int n from erp_private.client_understanding_opens where staff_id=${A2} and client_id=${C}`)[0].n,1);
 await assert.rejects(()=>tx`delete from erp_private.client_understanding_opens`);
 await assert.rejects(()=>work('OTHERSUP',{action:'work_understanding',task_id:T1}),/not available/);

 // Taking it is a request. The immediate claim is closed.
 await assert.rejects(async()=>as('ASSISTANT2',a=>workloadAction(tx,a,{action:'task_workload_apply',operation:'claim',items:[{id:T1,revision:'2'}]})),/Work page/);
 await assert.rejects(()=>work('SUPERVISOR',{action:'work_pull_request',task_id:T1}),/Assistants ask/);
 const r1=(await work('ASSISTANT',{action:'work_pull_request',task_id:T1,note:'I know this client'})).request_id,r2=(await work('ASSISTANT2',{action:'work_pull_request',task_id:T1})).request_id;
 await assert.rejects(()=>work('ASSISTANT',{action:'work_pull_request',task_id:T1}),/already asked/);
 assert.equal((await read('ASSISTANT','unassigned')).cards[0].my_request,r1);assert.equal((await row(T1)).assigned_to,null,'nothing moves before approval');
 assert.equal((await read('SUPERVISOR','approvals',{firm_id:F})).requests.length,2);assert.equal((await read('SUPERVISOR','approvals',{firm_id:G})).counts.approvals,0,'requests follow the firm too');
 const ap=await read('SUPERVISOR','approvals');assert.equal(ap.requests.length,2);assert.deepEqual(ids(ap),[T2]);assert.equal(ap.counts.approvals,3);assert.deepEqual(ap.staff.map(s=>s.staff_id).sort(),[A,A2].sort(),'everyone named on the list, once');
 await assert.rejects(()=>work('ASSISTANT2',{action:'work_pull_decide',request_id:r1,approve:true}),/decides the request/);
 await assert.rejects(()=>work('OTHERSUP',{action:'work_pull_decide',request_id:r1,approve:true}),/decides the request/);
 await assert.rejects(()=>work('MANAGER',{action:'work_pull_decide',request_id:r1,approve:false,note:'no'}),/Say why/);
 assert.equal((await work('MANAGER',{action:'work_pull_decide',request_id:r1,approve:true})).status,'Approved');
 assert.equal((await row(T1)).assigned_to,A);
 assert.deepEqual((await tx`select status from erp_private.task_pull_requests where request_id=${r2}`)[0].status,'Declined','the other request is answered too');
 await assert.rejects(()=>work('MANAGER',{action:'work_pull_decide',request_id:r2,approve:true}),/already answered/);
 assert.equal((await read('ASSISTANT2','unassigned')).my_requests[0].decision_note,'The task was given to someone else.');
 assert.equal((await tx`select prepared_by from erp_private.task_procedures where task_id=${T1}`)[0].prepared_by,A);

 // Own work and team work; reassignment carries a reason and puts the new person on the project.
 assert.deepEqual(ids(await read('ASSISTANT','mine')),[T1]);assert.deepEqual(ids(await read('ASSISTANT','unassigned')),[]);
 assert.deepEqual(ids(await read('MANAGER','team',{staff_id:A})),[T1]);assert.deepEqual(ids(await read('MANAGER','team',{search:'pwani'})),[T2]);
 assert.ok((await work('MANAGER',{action:'work_people',task_id:T1})).people.every(x=>x.staff_id!==A));
 await assert.rejects(async()=>work('MANAGER',{action:'work_reassign',task_id:T1,staff_id:M,reason:why,revision:await rev(T1)}),/active Assistant/);
 await work('SUPERVISOR',{action:'work_reassign',task_id:T1,staff_id:A2,reason:why,revision:await rev(T1)});
 assert.equal((await row(T1)).assigned_to,A2);assert.deepEqual((await tx`select reason from erp_private.task_events where task_id=${T1} and event_type='Reassigned'`).map(x=>x.reason),[why]);
 // Work in review is returned first, not moved.
 await assert.rejects(async()=>work('MANAGER',{action:'work_reassign',task_id:T2,staff_id:A,reason:why,revision:await rev(T2)}),/review/i);

 // One firm, and one period: a task counts in every month its own period touches. The tabs' numbers follow the firm.
 await tx`update erp_private.tasks set period_start='2027-01-01',period_end='2027-01-31' where task_id=${T1}`;
 assert.deepEqual(ids(await read('MANAGER','team',{period:'2027-01'})),[T1]);assert.deepEqual(ids(await read('MANAGER','team',{period:'2027-02'})),[]);
 await assert.rejects(()=>read('MANAGER','team',{period:'2027-13'}),/Choose a month/);
 const all=await read('MANAGER','team'),one=await read('MANAGER','team',{firm_id:F}),none=await read('MANAGER','team',{firm_id:G});
 assert.deepEqual(ids(one),ids(all));assert.deepEqual(one.counts,all.counts);assert.deepEqual(ids(none),[]);assert.equal(none.counts.team,0);
 assert.equal((await tx`select count(*)::int n from pg_proc where proname='work_cards' and has_function_privilege('authenticated',oid,'execute')`)[0].n,0,'only the server may call the lists');

 // Creating a task unassigned on purpose.
 const open=(role,task)=>as(role,async()=>{await tx`select set_config('erp.task_release',${task},true)`;await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${task},${P},null,'Collect bank statements')`;});
 const N=id();await open('SUPERVISOR',N);assert.equal((await row(N)).assigned_to,null);assert.deepEqual(ids(await read('ASSISTANT','unassigned')),[N]);
 await assert.rejects(()=>open('ASSISTANT',id()),/Assign this task|row-level|permission/);
 await assert.rejects(()=>act('MANAGER',{action:'task_create',project_id:P,task_name:'x',due_date:'2027-12-01'}),/choose to leave it unassigned/);

 // More than one page of work: every record is reached once, each count is the list it opens, and the file holds all of it.
 await db.exec('set session_replication_role=replica');
 const states=['Pending','In Progress','Waiting on client','Paused','Blocked','In Review'];
 for(let i=0;i<60;i++)await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name,due_at,status) values(${id()},${i%2?P:P2},${A2},${'Bulk task '+i},now()+make_interval(days=>${i-20}::int),${states[i%6]})`;
 await db.exec('set session_replication_role=origin');
 const team=async x=>read('MANAGER','team',x),p1=await team({size:25}),seen=new Set();for(let o=0;o<p1.total;o+=25)for(const c of ids(await team({size:25,offset:o}))){assert.ok(!seen.has(c));seen.add(c);}
 assert.equal(seen.size,p1.total);assert.ok(p1.total>60);assert.equal(p1.counts.team,p1.total);
 for(const view of ['all','overdue','week','not_started','in_progress','waiting','blocked','in_review']){const v=await team({view,size:100});assert.equal(v.cards.length,v.views[view],view);assert.equal(v.total,v.views[view],view);assert.ok(v.total>0,view);}
 const sum=p1.views;assert.equal(sum.not_started+sum.in_progress+sum.waiting+sum.blocked+sum.in_review,sum.all,'every task has one state');
 assert.ok((await team({view:'overdue',size:100})).cards.every(c=>c.overdue));assert.equal((await team({search:'no such work'})).views.all,0);
 const byClient=(await team({sort:'client',size:100})).cards.map(c=>c.client_name);assert.deepEqual(byClient,[...byClient].sort());
 await assert.rejects(()=>team({view:'x'}),/valid option/);assert.equal((await read('OTHERSUP','team')).views.all,0,'another firm counts nothing');
 const file=(await team({view:'overdue',export:true})).file;assert.equal(file.rows,sum.overdue);assert.match(file.file_name,/\.xlsx$/);
});
