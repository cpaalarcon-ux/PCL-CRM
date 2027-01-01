// Fees shared by task: the example of the decision, and what hours, refunds, credit notes, rework and several staff do to it.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {productivityAction}=await import('../supabase/functions/staff-workspace-v12/productivity-actions.ts');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),F2=id(),C=id(),C2=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=v=>JSON.stringify(v);
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const act=(role,action,p={})=>as(role,a=>productivityAction(tx,a,{action,...p}));
const raw=async fn=>{await db.exec('set session_replication_role=replica');try{return await fn();}finally{await db.exec('set session_replication_role=origin');}};
const year=new Date().getFullYear(),day=new Date(Date.now()+3*3600e3).toISOString().slice(0,10),PERIOD={period_from:`${year}-01-01`,period_to:day};
const page=(role='PARTNER',o={})=>act(role,'productivity_read',{...PERIOD,...o});
test('fees shared by task',async t=>{
 t.after(()=>db.close());
 const boot=fs.readFileSync(path.join(root,'tests/client_lifecycle.test.mjs'),'utf8').split('\n').find(l=>l.includes('create role anon'));await eval('(async()=>{'+boot+'})()');
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'FTQA','Fictional fee firm'),(${F2},'FTQB','Fictional second firm')`;
 for(const role of ['PARTNER','MANAGER','ASSISTANT','ASSISTANT2']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace(/\d+$/,'')};
  await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${'FT'+role},${'ft-'+role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2028-12-31','Active',now()-interval '1 day')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;
  for(const f of [F,F2])await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${f},${role.startsWith('ASSISTANT')?'Assigned':'Firm'})`;}
 const A=actors.ASSISTANT.staff_id,B=actors.ASSISTANT2.staff_id,M=actors.MANAGER.staff_id,PT=actors.PARTNER.staff_id,LINES=[['l1','Receive and check data',20],['l2','Prepare tax schedules',40],['l3','Independent review',25],['l4','Approve, file and report',15]].map(([line_id,label,share])=>({line_id,kind:'Task',label,hours:5,share}));
 const project=async(client,firm,name,planned=true)=>{const pid=id();await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,status) values(${pid},${client},${firm},${name},'TAX-COMP','Active')`;
  if(planned){const b=id();await tx`insert into erp_private.project_budgets(budget_id,project_id,agreed_fee,budgeted_hours,budgeted_cost,effective_from,reason,created_by) values(${b},${pid},100000,20,1000,${year+'-01-01'},'Fictional scope',${M})`;
   await tx`insert into erp_private.project_budget_plans(request_id,project_id,version,status,agreed_fee,budgeted_hours,budgeted_cost,effective_from,lines,reason,prepared_by,decided_by,budget_id) values(${id()},${pid},1,'Approved',100000,20,1000,${year+'-01-01'},${JSON.stringify(LINES)},'Fictional scope',${M},${PT},${b})`;}return pid;};
 const task=async(pid,name,status,who=A,start=null,profile='Supporting task')=>{const tid=id();await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name,status,period_start,due_at) values(${tid},${pid},${who},${name},${status},${start},now()+interval '1 day')`;
  await tx`insert into erp_private.task_procedures(task_id,project_id,profile,stage,closed_by,closed_at) values(${tid},${pid},${profile},${status==='Completed'?'Closed':'Pending preparer'},${status==='Completed'&&profile!=='Supporting task'?M:null},${status==='Completed'?new Date():null})`;return tid;};
 let n=0;
 const invoice=async(pid,client,firm,lines,o={})=>{const i=id(),net=lines.reduce((s,l)=>s+l.net,0),vat=lines.reduce((s,l)=>s+l.vat,0);
  await tx`insert into erp_private.invoices(invoice_id,request_id,project_id,client_id,firm_id,invoice_number,description,invoice_date,due_date,lines,net_amount,vat_amount,status,created_by,posted_by,service_from,service_to) values(${i},${id()},${pid},${client},${firm},${'FT/'+ ++n},'Fictional fee',${day},${day},${JSON.stringify(lines)},${net},${vat},'Posted',${M},${PT},${o.from||null},${o.to||null})`;return i;};
 const pay=async(inv,pid,client,firm,amount,reverses=null)=>{const y=id();await raw(()=>tx`insert into erp_private.payments(payment_id,request_id,invoice_id,project_id,client_id,firm_id,receipt_number,payment_date,method,reference,amount,reverses_id,reason,created_by) values(${y},${id()},${inv},${pid},${client},${firm},${'FTR/'+ ++n},${day},'Bank','Fictional',${amount},${reverses},${reverses?'Fictional refund':null},${M})`);return y;};
 const line=(net,o={})=>({description:'Fictional fee',line_type:'Fee',net,vat:net*.16,...o});
 let P,inv,tk;
 await raw(async()=>{
  for(const [c,f,name] of [[C,F,'Fictional Fee Client'],[C2,F2,'Fictional Other Client']]){await tx`insert into erp_private.clients(client_id,company_name) values(${c},${name})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${f})`;}
  P=await project(C,F,'Fictional fee project');
  tk=[await task(P,'Receive and check data','Completed',A,null,'Tax filing'),await task(P,'Prepare tax schedules - December','Completed',A,null,'Tax filing'),await task(P,'Independent review','Completed',B,null,'Tax filing'),await task(P,'Approve, file and report','In Progress',A)];
  for(const t of tk)for(const s of [A,B])await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${s},${F},'ASSISTANT') on conflict do nothing`;
  inv=await invoice(P,C,F,[line(100000),{description:'Fictional fee paid to KRA',line_type:'Disbursement',net:5000,vat:0}]);
 });
 const credits=async()=>Object.fromEntries((await tx`select task_id,sum(amount) s from erp_private.fee_credits where project_id=${P} group by 1`).map(r=>[tk.indexOf(r.task_id),Number(r.s)])),total=async()=>Number((await tx`select coalesce(sum(amount),0) s from erp_private.fee_credits where project_id=${P}`)[0].s);
 // Nothing is shared before the client pays. 60% of the invoice paid = 60,000 of the fee.
 await page();assert.equal(await total(),0);const first=await pay(inv,P,C,F,72600);
 let r=await page();assert.deepEqual(await credits(),{0:12000,1:24000,2:15000});assert.equal(await total(),51000);
 const row=r.projects.find(x=>x.project_id===P);assert.equal(row.invoiced,100000);assert.equal(row.collected,60000);assert.equal(row.credited,51000);assert.equal(row.waiting,9000);
 const who=s=>r.people.find(x=>x.staff_id===s);assert.equal(who(A).credited,36000);assert.equal(who(B).credited,15000);assert.equal(who(A).accepted,2);assert.equal(who(A).first_pass,2);
 // Running it again adds nothing, and hours change nothing.
 const rows=async()=>Number((await tx`select count(*) n from erp_private.fee_credits`)[0].n),before=await rows();
 await raw(async()=>{for(const [tid,h] of [[tk[0],9],[tk[1],1]])await tx`insert into erp_private.timesheets(staff_id,project_id,task_id,work_date,hours,description,billable,status,reviewed_by,reviewed_at) values(${A},${P},${tid},${day},${h},'Fictional work',true,'Approved',${M},now())`;
  await tx`insert into erp_private.staff_rates(staff_id,effective_from,effective_to,cost_rate,billable_rate,created_by) values(${A},${year+'-01-01'},${year+'-12-31'},500,1000,${PT})`;});
 r=await page();assert.equal(await rows(),before);assert.equal(who(A).hours,10);assert.equal(who(A).cost,5000);assert.equal(r.projects.find(x=>x.project_id===P).cost,5000);
 // The last task is a supporting one: finishing it is not acceptance. Its own doer cannot accept it, and a Manager can.
 await raw(()=>tx`update erp_private.tasks set status='Completed' where task_id=${tk[3]}`);r=await page();assert.equal(await total(),51000);assert.equal(r.todo.find(x=>x.task_id===tk[3]).need,'Waiting for acceptance');
 await assert.rejects(act('ASSISTANT','fee_task_check',{task_id:tk[3],result:'Accepted'}),/Managers and Partners/);
 assert.equal((await act('MANAGER','fee_task_check',{task_id:tk[3],result:'Accepted'})).state,'Accepted');assert.equal(await total(),60000);
 await assert.rejects(act('MANAGER','fee_task_check',{task_id:tk[3],result:'Accepted'}),/already decided/);
 // Rework holds the share until it is accepted, and the record stays.
 await assert.rejects(act('MANAGER','fee_task_check',{task_id:tk[1],result:'Rework',note:'short'}),/at least 10/);
 await act('MANAGER','fee_task_check',{task_id:tk[1],result:'Rework',note:'The schedules miss November'});assert.equal(await total(),36000);r=await page();assert.equal(who(A).sent_back,1);assert.equal(who(A).rework,1);
 await act('MANAGER','fee_task_check',{task_id:tk[1],result:'Cleared'});assert.equal(await total(),60000);r=await page();assert.equal(who(A).accepted,3);assert.equal(who(A).first_pass,2);
 // Two people on one task: 100% in total, and nobody records a share of their own.
 const share=(role,list)=>act(role,'fee_task_people',{task_id:tk[1],shares:list.map(([staff_id,share])=>({staff_id,share})),reason:'One prepared, one corrected'});
 await assert.rejects(share('MANAGER',[[A,60],[B,30]]),/90%/);await assert.rejects(share('MANAGER',[[A,60],[M,40]]),/share in this task/);
 await share('MANAGER',[[A,75],[B,25]]);r=await page();assert.equal(who(A).credited,39000);assert.equal(who(B).credited,21000);assert.equal(await total(),60000);
 // The rest is paid; then the first receipt is refunded.
 await pay(inv,P,C,F,121000-72600);await page();assert.equal(await total(),100000);await pay(inv,P,C,F,-72600,first);await page();assert.equal(await total(),40000);
 assert.ok((await tx`select 1 from erp_private.fee_credits where amount<0 and reason like 'Taken back%'`).length);await assert.rejects(tx`update erp_private.fee_credits set amount=1`,/stays as it was/);
 // A credit note takes the fee down: half the fee line is credited, the client still paid 48,400 of the 63,000 left.
 await raw(()=>tx`insert into erp_private.invoice_credit_notes(request_id,invoice_id,project_id,client_id,firm_id,credit_note_number,status,reason_code,reason,credit_date,lines,net_amount,vat_amount,prepared_by,issued_by,issued_at) values(${id()},${inv},${P},${C},${F},'FTC/1','Issued','Fee agreed down','Fictional reduction',${day},${JSON.stringify([{line_no:0,net:50000,vat:8000}])},50000,8000,${M},${PT},now())`);
 r=await page();const want=50000*48400/63000;assert.ok(want-await total()>=0&&want-await total()<.06,'never more than was collected');
 // An invoice line that names a task pays that task; a service period takes the tasks of that period; a project without a budget is not shared.
 await raw(async()=>{const Q=await project(C2,F2,'Fictional monthly project'),jan=await task(Q,'Prepare tax schedules January','Completed',B,year+'-01-01','Tax filing'),feb=await task(Q,'Prepare tax schedules February','Completed',B,year+'-02-01','Tax filing'),odd=await task(Q,'Something with no line','Completed',B);
  const named=await invoice(Q,C2,F2,[line(1000,{task_id:feb})]),period=await invoice(Q,C2,F2,[line(10000)],{from:year+'-01-01',to:year+'-01-31'}),N=await project(C2,F2,'Fictional unplanned project',false),plain=await invoice(N,C2,F2,[line(700)]);
  t.named={Q,jan,feb,odd,N};for(const [i,p,a] of [[named,Q,1160],[period,Q,11600],[plain,N,812]])await pay(i,p,C2,F2,a);});
 const {Q,jan,feb,odd,N}=t.named;r=await page();const got=async tid=>Number((await tx`select coalesce(sum(amount),0) s from erp_private.fee_credits where task_id=${tid}`)[0].s);
 assert.equal(await got(feb),1000);assert.equal(await got(jan),4000);assert.equal(r.no_task.filter(x=>x.project_id===Q).reduce((s,x)=>s+x.collected,0),6000,'collected with no task is listed');
 assert.equal(r.todo.find(x=>x.task_id===odd).need,'Which part of the fee?');assert.equal(r.projects.find(x=>x.project_id===N).credited,null);assert.equal(r.projects.find(x=>x.project_id===N).invoiced,700);
 // One firm at a time, and choosing the line of a task.
 assert.deepEqual([...new Set((await page('PARTNER',{firm_id:F})).projects.map(x=>x.firm_id))],[F]);
 await assert.rejects(act('MANAGER','fee_task_line',{task_id:odd,line_id:'nope'}),/task line of the approved budget/);assert.equal((await act('MANAGER','fee_task_line',{task_id:odd,line_id:''})).line_chosen,true);assert.equal((await page()).todo.some(x=>x.task_id===odd),false);
 assert.match((await act('MANAGER','fee_task_read',{task_id:tk[1]})).history.map(h=>h.text).join(' '),/Shares recorded.*Sent back: The schedules miss November/s);
 // Who sees what: an Assistant nothing, a Manager no cost of a person's time.
 await assert.rejects(page('ASSISTANT'),/Managers and Partners/);assert.equal((await as('ASSISTANT',()=>tx`select * from erp_private.fee_credits`)).length,0);
 assert.ok((await page('MANAGER')).people.every(x=>x.cost===null));
 await assert.rejects(as('PARTNER',()=>tx`insert into erp_private.fee_credits(invoice_id,project_id,task_id,staff_id,amount,reason) values(${inv},${P},${tk[0]},${A},5,'x')`),/permission denied/);
});
