// The people, time, communication, library and incoming lists: every count is the list it opens, the order, the pages, who sees what, and the Excel file. All names are fictional.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const v12='../supabase/functions/staff-workspace-v12/';
const {readPeoplePage}=await import(v12+'people-pages.ts'),{readTimesheetPage,readCommunicationPage}=await import(v12+'workspace-read.ts');
const {peopleFile,communicationFile}=await import(v12+'people-export.ts'),{partyLogAction}=await import(v12+'party-log-actions.ts'),{clientSupportAction}=await import(v12+'client-support-actions.ts');
const {libraryAction}=await import(v12+'library-actions.ts'),{incomingAction}=await import(v12+'incoming-actions.ts'),{communicationFollowupAction}=await import(v12+'communication-followup-actions.ts');
const {WORK_VIEWS,WORK_SORTS}=await import(v12+'work-list-rules.mjs'),{WORK_LISTS}=await import('../staff-list-controls.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),C2=id(),P=id(),K=id(),actors={};
// Fragments nest as they do in the postgres library.
const frag=Symbol('sql');
function flat(parts,v,out){parts.forEach((s,i)=>{out.sql+=s;if(i>=v.length)return;const x=v[i];if(x&&x[frag])flat(x.parts,x.values,out);else{out.values.push(x);out.sql+='$'+out.values.length;}});return out;}
const tx=(parts,...values)=>({[frag]:true,parts,values,then(ok,bad){const q=flat(parts,values,{sql:'',values:[]});return db.query(q.sql,q.values).then(r=>r.rows).then(ok,bad);}});tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const ahead=n=>new Date(Date.now()+3*3600e3+n*86400000).toISOString().slice(0,10),replica=async fn=>{await db.exec('set session_replication_role=replica');try{return await fn();}finally{await db.exec('set session_replication_role=origin');}};

test('the browser offers the views and orders the server knows',()=>{
 for(const list of ['leave','attendance','credentials','roster','times','correspondence','support','log','requests','followups','library','incoming','filed','documents','letters']){
  assert.deepEqual(WORK_LISTS[list].views.map(v=>v[0]).sort(),[...WORK_VIEWS[list]].sort(),list);assert.deepEqual(WORK_LISTS[list].sorts.map(v=>v[0]).sort(),[...WORK_SORTS[list]].sort(),list);}
});
test('people, time and communication lists',async t=>{
 t.after(()=>db.close());
 const boot=fs.readFileSync(path.join(root,'tests/client_lifecycle.test.mjs'),'utf8').split('\n').find(l=>l.includes('create role anon'));await eval('(async()=>{'+boot+'})()');
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'PLQA','Fictional list firm')`;
 for(const role of ['PARTNER','MANAGER','ASSISTANT','ASSISTANT2']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace(/\d$/,'')};
  await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before,manager_id) values(${a.staff_id},${a.auth_user_id},${'PL'+role},${'pl-'+role.toLowerCase()},${({PARTNER:'Zawadi',MANAGER:'Musa',ASSISTANT:'Brian',ASSISTANT2:'Amina'})[role]+' Fictional'},${a.category_code},'Permanent',${ahead(300)},'Active',now()-interval '1 day',${role.startsWith('ASSISTANT')?actors.MANAGER.staff_id:null})`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},${role.startsWith('ASSISTANT')?'Assigned':'Firm'})`;}
 const M=actors.MANAGER.staff_id,A=actors.ASSISTANT.staff_id,B=actors.ASSISTANT2.staff_id;
 for(const [c,n] of [[C,'Fictional Zebra Stores'],[C2,'Fictional Aloe Traders']]){await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${c},${n},${M})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;}
 await replica(async()=>{
  await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,status) values(${P},${C},${F},'Fictional work','TAX-COMP',${M},'Active')`;
  for(const [s,from,to] of [[A,-10,30],[B,5,40]])await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job,start_date,end_date) values(${P},${s},${F},'ASSISTANT',${ahead(from)},${ahead(to)})`;
  await tx`insert into erp_private.tasks(task_id,project_id,task_name,assigned_to,status,due_at) values(${K},${P},'Fictional task',${A},'In Progress',now()+interval '5 days')`;
  for(const [s,from,to,status] of [[A,-20,-18,'Approved'],[A,4,6,'Approved'],[B,10,12,'Pending'],[M,1,2,'Rejected']])await tx`insert into erp_private.leave_requests(staff_id,leave_type,starts_on,ends_on,working_days,reason,status) values(${s},'Annual',${ahead(from)},${ahead(to)},2,'Fictional',${status})`;
  for(const [s,d,out,status,review] of [[A,-1,false,'Present',false],[A,-2,true,'Late',false],[B,-1,true,'Present',true],[B,-2,true,'Missed punch',false]])await tx`insert into erp_private.attendance(staff_id,work_date,clock_in,clock_out,location,status,review_required) values(${s},${ahead(d)},now()-interval '9 hours',${out?new Date().toISOString():null},'Nairobi office',${status},${review})`;
  for(const [s,exp,status,by] of [[A,20,'Passed',M],[A,-5,'Passed',null],[B,400,'In progress',null]])await tx`insert into erp_private.staff_credentials(staff_id,credential_type,description,status,issue_date,expiry_date,evidence_reference,verified_by) values(${s},'CPD','Fictional course',${status},${ahead(-400)},${ahead(exp)},'Fictional',${by})`;
  for(const [s,d,h,status,bill] of [[A,0,3,'Draft',true],[A,0,2,'Submitted',false],[A,-20,4,'Submitted',true],[B,-3,1,'Submitted',true]])await tx`insert into erp_private.timesheets(staff_id,project_id,task_id,work_date,hours,description,billable,status) values(${s},${P},${K},${ahead(d)},${h},'Fictional work',${bill},${status})`;
  for(const [c,d,ch,status,due,who] of [[C,-1,'Email','Open',-1,M],[C2,-2,'Call','Waiting',5,A],[C,-3,'Meeting','Closed',null,M]])await tx`insert into erp_private.communications(request_id,reference,client_id,firm_id,channel,subject,purpose,details,communication_date,followup_date,signatory_id,owner_id,status) values(${id()},${'FIC/'+d},${c},${F},${ch},${'About '+ch},'Fictional','Fictional',${ahead(d)},${due==null?null:ahead(due)},${M},${who},${status})`;
  for(const [pr,status,h,who] of [['Low','Open',-3,A],['Critical','In progress',5,M],['High','Resolved',-9,M],['Medium','Closed',-9,A]])await tx`insert into erp_private.support_tickets(requester_id,assigned_to,subject,description,category,priority,status,sla_due_at) values(${B},${who},${'Ticket '+pr},'Fictional','IT',${pr},${status},now()+make_interval(hours=>${h}::int))`;
 });
 // Counts, order, pages and refusals, the same for every list. ask() runs the list and answers {total,views,rows}.
 async function every(kind,ask,label=kind){
  const all=await ask({view:WORK_VIEWS[kind][0]}),seen={};
  for(const view of WORK_VIEWS[kind]){const r=await ask({view});assert.equal(r.total,r.views[view],`${label} ${view}`);assert.equal(r.rows.length,r.total,`${label} ${view} rows`);assert.deepEqual(r.views,all.views,label+': a view does not change the counts');seen[view]=r.total;}
  const keys=(await ask({view:WORK_VIEWS[kind][0]})).rows.map(r=>JSON.stringify(r)).sort();
  for(const sort of WORK_SORTS[kind])assert.deepEqual((await ask({view:WORK_VIEWS[kind][0],sort})).rows.map(r=>JSON.stringify(r)).sort(),keys,`${label} ${sort}: an order never adds or loses a record`);
  return seen;
 }
 const people=(role,register,p={})=>as(role,a=>readPeoplePage(tx,a,{register,page:0,leader:a.category_code!=='ASSISTANT',includeClock:false,...p}));
 await t.test('leave',async()=>{
  assert.deepEqual(await every('leave',p=>people('MANAGER','leave_approvals',p)),{all:4,pending:1,approved:2,coming:1,rejected:1,cancelled:0});
  assert.equal((await people('ASSISTANT','own_leave')).total,2,'a person sees only their own leave');
  assert.equal((await people('MANAGER','leave_approvals',{staff:B})).views.all,1);assert.equal((await people('MANAGER','leave_approvals',{from:ahead(5),to:ahead(5)})).total,1,'leave that is running on that day');
  assert.deepEqual((await people('MANAGER','leave_approvals',{sort:'staff'})).rows.map(r=>r.staff_id).slice(0,2),[B,A]);
  const one=await people('MANAGER','leave_approvals',{size:1,page:1});assert.equal(one.rows.length,1);assert.equal(one.total,4);assert.equal(one.has_more,true);assert.ok(!('in_views' in one.rows[0]||'span_from' in one.rows[0]));
 });
 await t.test('attendance, credentials and the team planner',async()=>{
  assert.deepEqual(await every('attendance',p=>people('MANAGER','team_attendance',p)),{all:4,present:4,open:1,review:2,late:1,leave:0,remote:0,site:0});assert.equal((await people('ASSISTANT','own_attendance')).total,2);
  assert.deepEqual(await every('credentials',p=>people('MANAGER','credentials',p)),{all:3,verify:2,expiring:1,expired:1,progress:1});assert.equal((await people('ASSISTANT','credentials')).total,2);
  assert.equal(String((await people('MANAGER','credentials',{sort:'expiry'})).rows[0].expiry_date),ahead(-5));
  assert.deepEqual(await every('roster',p=>people('MANAGER','roster',p)),{all:2,now:1,coming:1,ended:0});
 });
 const week=ahead(-((new Date(Date.now()+3*3600e3).getUTCDay()+6)%7)),time=(role,approvals,p={})=>as(role,a=>readTimesheetPage(tx,a,{page:0,week,firm:null,approvals,projects:null,...p}));
 await t.test('time entries',async()=>{
  const mine=await every('times',p=>time('ASSISTANT',false,p));assert.deepEqual([mine.all,mine.draft,mine.submitted,mine.non_billable],[2,1,1,1]);
  const wait=await every('times',p=>time('MANAGER',true,p));assert.deepEqual([wait.all,wait.old],[3,1],'every week that waits, not only this one');
  const narrowed=await time('ASSISTANT',false,{view:'draft'});assert.equal(Object.values(narrowed.hours_by_day).reduce((s,x)=>s+Number(x),0),5,'a view does not change the hours of the day');assert.equal(narrowed.hours,3);
  assert.equal((await time('MANAGER',true,{staff:B})).total,1);assert.equal(Number((await time('MANAGER',true,{sort:'hours'})).rows[0].hours),4);
 });
 const comm=(role,register,p={})=>as(role,a=>readCommunicationPage(tx,{register,page:0,query:'',firm:null,projects:null,names:true,me:a.staff_id,...p}));
 await t.test('client correspondence and staff support',async()=>{
  assert.deepEqual(await every('correspondence',p=>comm('MANAGER','correspondence',p)),{all:3,open:1,waiting:1,due:1,mine:1,closed:1});
  assert.equal((await comm('MANAGER','correspondence',{channel:'Call'})).total,1);assert.equal((await comm('MANAGER','correspondence',{from:ahead(-2),to:ahead(-1)})).total,2);
  assert.equal((await comm('MANAGER','correspondence',{sort:'client'})).rows[0].client_id,C2);assert.deepEqual((await comm('MANAGER','correspondence',{sort:'client',names:false})).rows.map(r=>r.channel),['Email','Call','Meeting'],'with no right to client names the order does not follow them');
  assert.deepEqual(await every('support',p=>comm('PARTNER','support',p)),{all:4,open:2,mine:0,asked:0,late:1,resolved:1,closed:1});
  const own=await comm('MANAGER','support');assert.deepEqual([own.total,own.views.mine],[2,1],'only a Partner sees tickets of others');assert.equal((await comm('ASSISTANT2','support')).views.asked,4);assert.equal((await comm('PARTNER','support',{sort:'priority'})).rows[0].priority,'Critical');
 });
 await t.test('the log of leads and third parties',async()=>{
  const L=id(),D=id();
  await replica(async()=>{await tx`insert into erp_private.leads(lead_id,request_id,firm_id,company_name,stage,primary_sector,branch_location,service_code,lead_source,owner_id) values(${L},${id()},${F},'Fictional Lead Ltd','New Lead','Other','Nairobi','TAX-COMP','Referral',${M})`;
   await tx`insert into erp_private.letter_directory(directory_id,firm_id,category,organisation,source,reuse_purpose,lawful_basis,notice_given,notice_on,verified_on,next_check_on,created_by) values(${D},${F},'Bank','Fictional Bank','Fictional','Fictional use','Contract','Fictional notice','2026-12-01','2026-12-01','2027-12-01',${M})`;
   for(const [lead,dir,ch,status,due] of [[L,null,'Call','Open',-1],[null,D,'Email','Closed',null]])await tx`insert into erp_private.party_communications(request_id,reference,firm_id,lead_id,directory_id,channel,direction,happened_at,subject,summary,owner_id,followup_date,status,resolution) values(${id()},${'LOG/'+ch},${F},${lead},${dir},${ch},'Incoming',now(),${'Log '+ch},'Fictional',${M},${due==null?null:ahead(due)},${status},${status==='Closed'?'Done':null})`;});
  const log=(role,p={})=>as(role,a=>partyLogAction(tx,a,{action:'party_log_list',...p},{can:async()=>true,number:async()=>''}));
  assert.deepEqual(await every('log',p=>log('MANAGER',p)),{all:2,open:1,waiting:0,due:1,mine:1,closed:1});
  assert.equal((await log('MANAGER',{party_kind:'Lead'})).rows[0].party,'Fictional Lead Ltd');assert.equal((await log('MANAGER',{channel:'Email'})).total,1);assert.equal((await log('MANAGER',{sort:'client'})).rows[0].party,'Fictional Bank');
  assert.equal((await log('MANAGER',{export:true})).file.rows,2);await assert.rejects(()=>log('ASSISTANT',{export:true}),e=>e.status===403);
 });
 await t.test('client requests',async()=>{
  const sv=(await tx`select service_code from erp_private.client_support_services limit 1`)[0].service_code;
  await replica(async()=>{for(const [c,status,pr,due,who] of [[C,'Open','Urgent',-1,M],[C2,'Waiting on client','Low',9,A],[C,'Closed','Medium',-9,M]])await tx`insert into erp_private.client_support_tickets(client_id,firm_id,service_code,subject,details,status,opened_by,assigned_to,priority,response_due_on,resolution_due_on,closed_at,closed_by,resolution) values(${c},${F},${sv},${'Request '+pr},'Fictional',${status},${M},${who},${pr},${ahead(due)},${ahead(due)},${status==='Closed'?new Date().toISOString():null},${status==='Closed'?M:null},${status==='Closed'?'Fictional result':null})`;});
  const ask=(role,p={})=>as(role,a=>clientSupportAction(tx,a,{action:'client_support_list',...p})),list=async p=>{const r=await ask('MANAGER',{size:50,...p});return {...r,rows:r.tickets};};
  assert.deepEqual(await every('requests',list),{all:3,open:2,mine:1,late:1,waiting:1,ready:0,closed:1,cancelled:0});
  assert.equal((await list({sort:'client'})).rows[0].client_id,C2);assert.equal((await list({sort:'priority'})).rows[0].priority,'Urgent');assert.equal((await list({query:'aloe'})).total,1);
  const plain=await ask('MANAGER');assert.equal(plain.tickets.length,3);assert.ok(!('views' in plain),'the older callers get the answer they know');
  assert.equal((await ask('MANAGER',{export:true})).file.rows,3);await assert.rejects(()=>ask('ASSISTANT',{export:true}),e=>e.status===403);
 });
 await t.test('incoming files: the list is no longer cut at 300, and it is paged',async()=>{
  assert.match((await tx`select pg_get_functiondef('erp_private.incoming_list(boolean)'::regprocedure) d`)[0].d,/LIMIT 20001/);
  const ask=(p={})=>as('MANAGER',a=>incomingAction(tx,a,{action:'incoming_list',...p})),list=archived=>async p=>{const r=await ask({archived,size:50,...p});return {...r,rows:r.items};};
  await every('incoming',list(false));await every('filed',list(true));assert.ok(!('views' in await ask({archived:false})));assert.deepEqual((await ask({item_id:id()})).items,[],'one file is asked for by itself');assert.equal((await ask({archived:true,export:true})).file.rows,0);
 });
 await t.test('the shared library and my follow-ups',async()=>{
  const lib=p=>as('MANAGER',a=>libraryAction(tx,a,{action:'library_list',...p}));
  for(const sort of WORK_SORTS.library)for(const view of WORK_VIEWS.library)assert.equal((await lib({view,sort})).total,0);await assert.rejects(()=>lib({sort:'x'}),/valid option/);assert.equal((await lib({export:true})).file.rows,0);
  await assert.rejects(()=>as('ASSISTANT',a=>libraryAction(tx,a,{action:'library_list',view:'work'})),/valid option/,'a reader has only the published list');
  const fu=(p={})=>as('MANAGER',a=>communicationFollowupAction(tx,a,{action:'communication_followup_list',...p},async()=>({}),async()=>true)),items=(await fu()).items;
  assert.ok(items.length>=2);assert.equal((await fu({export:true,view:'all'})).file.rows,items.length);assert.equal((await fu({export:true,view:'overdue'})).file.rows,items.filter(i=>i.overdue).length);assert.equal((await fu({export:true,view:'all',kind:'correspondence'})).file.rows,items.filter(i=>i.kind==='correspondence').length);
 });
 await t.test('each Excel file holds the whole list, with a name and a staff number, and is recorded',async()=>{
  const before=(await tx`select count(*)::int n from erp_private.audit_events where action='WORK_LIST_EXPORT'`)[0].n;
  const all=(await people('MANAGER','leave_approvals',{size:20001})).rows,file=await as('MANAGER',a=>peopleFile(tx,a,'leave',all,['View: all']));assert.equal(file.rows,4);assert.match(file.file_name,/^PCL_Leave_\d{4}-\d{2}-\d{2}\.xlsx$/);
  for(const [kind,rows] of [['attendance',(await people('MANAGER','team_attendance')).rows],['credentials',(await people('MANAGER','credentials')).rows],['roster',(await people('MANAGER','roster')).rows],['times',(await time('MANAGER',true)).rows]])assert.equal((await as('MANAGER',a=>peopleFile(tx,a,kind,rows,[]))).rows,rows.length,kind);
  for(const kind of ['correspondence','support'])assert.ok((await as('MANAGER',async a=>communicationFile(tx,a,kind,(await readCommunicationPage(tx,{register:kind,page:0,query:'',firm:null,projects:null,names:true,me:a.staff_id})).rows,true,[]))).rows>1);
  assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action='WORK_LIST_EXPORT'`)[0].n,before+7);
  const XLSX=require('exceljs'),book=new XLSX.Workbook();await book.xlsx.load(Buffer.from(file.base64,'base64'));const words=[];book.eachSheet(s=>s.eachRow(r=>r.eachCell(c=>words.push(String(c.text)))));assert.ok(words.includes('Brian · PL-ASSISTANT'),words.slice(0,40).join('|'));
 });
});
