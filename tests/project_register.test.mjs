// The project register and the work calendar: who sees which project, the filters, the next step, the two kinds of date, and the period and reviewer of a new task.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {workspaceAction}=await import('../supabase/functions/staff-workspace-v12/workspace-actions.ts');
const {projectRegisterAction}=await import('../supabase/functions/staff-workspace-v12/project-register-actions.ts');
const {projectFinancialYear,isCurrentYear}=await import('../staff-project-register.mjs');
const {projectNextStep,projectYear}=await import('../supabase/functions/staff-workspace-v12/project-register-rules.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),G=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const reg=(role,p={})=>as(role,a=>projectRegisterAction(tx,a,{action:'project_register',...p})),cal=(role,p={})=>as(role,a=>projectRegisterAction(tx,a,{action:'work_calendar',...p})),act=(role,p)=>as(role,a=>workspaceAction(tx,a,p));
const names=r=>r.items.map(x=>x.project_name);
test('the next step follows one order, and a year follows the client year end',()=>{
 const base={status:'Active',has_schedule:true,schedule_enabled:true,open:0,overdue:0,unassigned:0,in_review:0};
 assert.match(projectNextStep({...base,overdue:1,unassigned:2}).text,/1 overdue task\./);assert.match(projectNextStep({...base,unassigned:2,in_review:1}).text,/2 tasks nobody holds/);
 assert.equal(projectNextStep({...base,hold_on:'2026-12-01',overdue:4}).state,'On hold');assert.match(projectNextStep({...base,status:'Draft'},true).text,/activate/);assert.match(projectNextStep({...base,status:'Draft'}).text,/Waiting for a Manager or Partner/);
 assert.match(projectNextStep({...base,schedule_ended:true}).text,/ended/);assert.equal(projectNextStep({...base,status:'Archived',overdue:3}).state,'Closed');
 assert.deepEqual(projectYear({year_end_month:6,year_end_day:30,starts_on:'2025-07-01',ends_on:'2030-06-30'},'2026-12-30'),{year:2027,starts_on:'2026-07-01',ends_on:'2027-06-30'});
 assert.equal(projectYear({year_end_month:2,year_end_day:29,starts_on:'2024-03-01',ends_on:'2025-02-28'},'2026-12-30').ends_on,'2025-02-28','an ended project stays in its last year');
 assert.equal(projectYear({starts_on:'2026-01-01'},'2026-12-30'),null);
});
test('register, calendar and new task on the real database rules',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'RGA','Fictional register firm'),(${G},'RGB','Fictional other firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','ASSISTANT2','INTERN']){
  const cat=role.replace(/\d/,''),a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:cat};
  await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${cat},'Permanent','2099-12-31','Active',now()-interval '1 day')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;
  for(const firm of role==='PARTNER'?[F,G]:[F])await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${firm},${role==='PARTNER'?'Firm':'Assigned'})`;
 }
 const M=actors.MANAGER.staff_id,A=actors.ASSISTANT.staff_id,A2=actors.ASSISTANT2.staff_id,S=actors.SUPERVISOR.staff_id;
 const mk=async(client,name,{firm=F,status='Active',service='TAX-COMP',month=12,from='2026-01-01',to='2030-12-31',schedule=true,team=[[A,'ASSISTANT'],[M,'MANAGER'],[S,'SUPERVISOR']]}={})=>{const C=id(),P=id();
  await db.exec('set session_replication_role=replica');
  await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,year_end_month,year_end_day) values(${C},${client},${M},${month},${month?30:null})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${firm})`;
  await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,status) values(${P},${C},${firm},${name},${service},${M},${status})`;
  for(const [s,r] of firm===F?team:[])await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${s},${F},${r})`;
  if(schedule)await tx`insert into erp_private.project_schedules(project_id,frequency,pack,starts_on,ends_on,effective_from,assigned_to,reviewer_id,enabled) values(${P},'Monthly','General',${from},${to},${from},${A},${M},true)`;
  await db.exec('set session_replication_role=origin');return P;};
 const Active=await mk('Alpha Fictional','Alpha work'),Draft=await mk('Beta Fictional','Beta draft',{status:'Draft',schedule:false}),Closed=await mk('Gamma Fictional','Gamma closed',{status:'Archived',from:'2024-01-01',to:'2024-12-31'}),Other=await mk('Delta Fictional','Delta other firm',{firm:G}),NoYear=await mk('Epsilon Fictional','Epsilon no year',{month:null}),Hidden=await mk('Zeta Fictional','Zeta not on team',{team:[[A2,'ASSISTANT'],[M,'MANAGER']]});
 const r=await reg('PARTNER');assert.deepEqual(names(r),['Alpha work','Beta draft','Delta other firm','Epsilon no year','Zeta not on team'],'Active and Draft, by client name');assert.equal(r.total,5);assert.ok(r.services.length);
 assert.deepEqual(names(await reg('PARTNER',{status:'Archived'})),['Gamma closed']);assert.equal((await reg('PARTNER',{status:'all'})).total,6);assert.deepEqual(names(await reg('PARTNER',{status:'Draft'})),['Beta draft']);
 assert.deepEqual(names(await reg('PARTNER',{firm_id:G})),['Delta other firm']);assert.deepEqual(names(await reg('PARTNER',{search:'zeta'})),['Zeta not on team']);assert.deepEqual(names(await reg('PARTNER',{search:'100%'})),[],'signs in a search are read as text');
 assert.deepEqual(names(await reg('PARTNER',{status:'all',year:'2024'})),['Gamma closed'],'a year lists only the projects that run in it');assert.ok(!names(await reg('PARTNER',{year:'2027'})).includes('Epsilon no year'));
 await assert.rejects(()=>reg('PARTNER',{year:'20x'}),/financial year/);await assert.rejects(()=>reg('INTERN'),e=>e.status===403);
 assert.ok(!names(await reg('MANAGER',{status:'all'})).includes('Delta other firm'),'another firm stays closed');
 const mine=names(await reg('ASSISTANT',{status:'all'}));assert.ok(mine.includes('Alpha work'));assert.ok(!mine.includes('Zeta not on team')&&!mine.includes('Delta other firm'),'an Assistant sees only assigned projects');
 // Views: each count is the list it opens, inside the other filters and inside what the person may see.
 for(const role of ['PARTNER','ASSISTANT'])for(const view of ['current','active','draft','overdue','unassigned','hold','closed','running','paused','schedule_ended','no_schedule','all']){const v=await reg(role,{view});assert.equal(v.total,v.counts[view],role+' '+view);assert.equal(v.items.length,v.total,role+' '+view);}
 assert.equal((await reg('PARTNER',{view:'closed'})).counts.all,6);assert.equal((await reg('ASSISTANT',{view:'all'})).counts.all,mine.length);
 assert.deepEqual((await reg('PARTNER',{search:'nothing like this'})).counts.all,0,'an empty list still has its counts');
 assert.ok(!names(await reg('PARTNER',{staff_id:A})).includes('Beta draft'),'a person filter follows the schedule or the owner');
 const first=await reg('PARTNER',{view:'all',size:25,offset:4});assert.equal(first.items.length,2);assert.equal(first.total,6);
 await assert.rejects(()=>reg('PARTNER',{view:'drop'}),/valid option/);await assert.rejects(()=>reg('PARTNER',{sort:'1;'}),/valid option/);await assert.rejects(()=>reg('PARTNER',{size:5000}),/valid option/);
 const file=(await reg('ASSISTANT',{view:'all',export:true,offset:3})).file;assert.equal(file.rows,mine.length,'the file holds the whole list the person may see');
 assert.deepEqual((await tx`select action,after_values->>'rows' n from erp_private.audit_events where action='WORK_LIST_EXPORT'`),[{action:'WORK_LIST_EXPORT',n:String(mine.length)}]);
 // A new task carries its period and its reviewer.
 const task={action:'task_create',project_id:Active,assigned_to:A,task_name:'Fictional report',due_date:'2099-03-10',expected_hours:2};
 await assert.rejects(()=>act('MANAGER',{...task,period_start:'2099-01-01'}),/both the first and the last day/);await assert.rejects(()=>act('MANAGER',{...task,period_start:'2099-02-01',period_end:'2099-01-01'}),/end on or after/);
 await assert.rejects(()=>act('MANAGER',{...task,profile:'Compilation review'}),/reviewer/);await assert.rejects(()=>act('MANAGER',{...task,profile:'Compilation review',reviewer_id:A}),/reviewer/);await assert.rejects(()=>act('MANAGER',{...task,profile:'Compilation review',reviewer_id:A2}),e=>e.status===403);await assert.rejects(()=>act('MANAGER',{...task,profile:'Tax filing',reviewer_id:M}),/valid option/);
 const made=await act('MANAGER',{...task,period_start:'2099-02-01',period_end:'2099-02-28',profile:'Compilation review',reviewer_id:S});
 const [row]=await tx`select t.period_start::text a,t.period_end::text b,w.profile,w.reviewer_id,w.stage from erp_private.tasks t join erp_private.task_procedures w using(task_id) where task_id=${made.task_id}`;assert.deepEqual(row,{a:'2099-02-01',b:'2099-02-28',profile:'Compilation review',reviewer_id:S,stage:'Pending preparer'});
 const plain=await act('MANAGER',{...task,task_name:'Plain task'});assert.equal((await tx`select profile from erp_private.task_procedures where task_id=${plain.task_id}`)[0].profile,'Supporting task','the form as it was still works');
 // Next step and calendar.
 const alpha=(await reg('MANAGER')).items.find(x=>x.project_id===Active);assert.equal(alpha.open,2);assert.match(alpha.next.text,/2 open tasks/);
 await db.exec('set session_replication_role=replica');await tx`update erp_private.tasks set due_at=now()-interval '5 days' where task_id=${plain.task_id}`;await db.exec('set session_replication_role=origin');
 const late=await reg('PARTNER',{view:'overdue'});assert.deepEqual(names(late),['Alpha work']);assert.equal(late.items[0].overdue,1);assert.equal(late.counts.overdue,1);assert.equal(names(await reg('PARTNER',{sort:'overdue'}))[0],'Alpha work');assert.equal(names(await reg('PARTNER',{sort:'due'}))[0],'Alpha work');
 await db.exec('set session_replication_role=replica');await tx`update erp_private.tasks set due_at='2099-03-10' where task_id=${plain.task_id}`;await db.exec('set session_replication_role=origin');
 await tx`update erp_private.task_procedures set details=details||'{"statutory_due_on":"2099-03-20"}'::jsonb where task_id=${made.task_id}`;
 const c=await cal('ASSISTANT',{month:'2099-03'});assert.deepEqual(c.items.map(i=>[i.on_day,i.kind]),[['2099-03-10','due'],['2099-03-10','due'],['2099-03-20','statutory']]);assert.equal(c.total,3);assert.equal(c.items[0].late,false);
 assert.deepEqual(c.views,{all:3,late:0,work:2,statutory:1});assert.deepEqual((await cal('ASSISTANT',{month:'2099-03',view:'statutory'})).items.map(i=>i.kind),['statutory']);const none=await cal('ASSISTANT',{month:'2099-03',view:'late'});assert.deepEqual([none.items,none.total,none.views.all],[[],0,3]);assert.equal((await cal('ASSISTANT',{month:'2099-03',export:true})).file.rows,3);assert.equal((await reg('PARTNER',{view:'running'})).items.every(x=>x.has_schedule&&x.schedule_enabled),true);
 assert.equal((await cal('ASSISTANT2',{month:'2099-03'})).items.length,0);await assert.rejects(()=>cal('ASSISTANT',{scope:'team'}),e=>e.status===403);assert.equal((await cal('MANAGER',{month:'2099-03',scope:'team'})).items.length,3);assert.equal((await cal('SUPERVISOR',{month:'2099-03'})).items.filter(i=>i.kind==='due').length,1,'a reviewer sees what they review');
 await assert.rejects(()=>cal('MANAGER',{month:'2099-13'}),/valid month/);await assert.rejects(()=>cal('INTERN'),e=>e.status===403);
 void [Draft,Closed,Other,NoYear,Hidden];
});

test('the project page and the list name the same financial year as the server, and call it current only while it is running',()=>{
 const A={year_end_month:12,year_end_day:31},J={year_end_month:6,year_end_day:30},F={year_end_month:2,year_end_day:29};
 for(const [c,sch,t] of [[A,{starts_on:'2026-12-01',ends_on:'2031-11-30'},'2026-12-31'],[A,{starts_on:'2026-12-01',ends_on:'2031-11-30'},'2027-01-01'],[A,{starts_on:'2026-01-01',ends_on:'2026-12-31'},'2027-01-01'],[J,{starts_on:'2025-07-01',ends_on:'2030-06-30'},'2026-12-30'],[F,{starts_on:'2024-03-01',ends_on:'2025-02-28'},'2026-12-30'],[A,{starts_on:'2027-04-01',ends_on:'2028-03-31'},'2026-12-30'],[A,null,'2027-01-01'],[{},null,'2027-01-01']])
  assert.deepEqual(projectFinancialYear(c,sch,t),projectYear({...c,...sch},t),JSON.stringify([c,sch,t]));
 const one=projectFinancialYear(A,{starts_on:'2026-01-01',ends_on:'2026-12-31'},'2027-01-01'),many=projectFinancialYear(A,{starts_on:'2026-12-01',ends_on:'2031-11-30'},'2027-01-01');
 assert.equal(one.ends_on,'2026-12-31','a project for 2026 alone stays in 2026 after the new year');assert.equal(isCurrentYear(one,'2027-01-01'),false);
 assert.equal(many.ends_on,'2027-12-31');assert.equal(isCurrentYear(many,'2027-01-01'),true);assert.equal(isCurrentYear(null,'2027-01-01'),false);
});
