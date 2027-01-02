// Overtime, unpaid leave and time still open, as payroll sees them: made-up staff, a real payroll run, three different people. Nothing changes pay by itself.
import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {people,id,root} from './people_harness.mjs';
import {overtimeView} from '../staff-time-weeks.mjs';import {timePoints} from '../supabase/functions/staff-workspace-v12/firm-pay-rules.mjs';
globalThis.Deno=globalThis.Deno||{env:{get:()=>''}};
const {timeWeekAction}=await import('../supabase/functions/staff-workspace-v12/time-weeks.ts'),{firmPayAction}=await import('../supabase/functions/staff-workspace-v12/firm-pay-actions.ts'),{suiteAction}=await import('../supabase/functions/staff-workspace-v12/suite-actions.ts');
const PDFLib=createRequire(import.meta.url)(root+'/supabase/functions/staff-workspace-v6/node_modules/pdf-lib'),iso=d=>d.toISOString().slice(0,10),today=iso(new Date(Date.now()+3*3600000)),plus=(d,n)=>iso(new Date(Date.parse(d+'T00:00:00Z')+n*86400000));
const esc=String,button=(a,l,i='')=>`<button data-a="${a}" data-id="${i}">${l}</button>`;
test('time for payroll to review',async t=>{
 const h=await people(['PARTNER','PARTNER2','MANAGER','MANAGER2','SUPERVISOR','ASSISTANT','INTERN']),{tx,actors,F,db}=h;t.after(()=>db.close());tx.array=v=>'{'+v.join(',')+'}';
 const ot=(role,action,p={})=>h.as(role,a=>timeWeekAction(tx,a,{action:'timesheet_overtime_'+action,...p})),pay=(role,action,p={})=>h.as(role,a=>firmPayAction(tx,a,{action:'firm_pay_'+action,...p},()=>PDFLib)),me=actors.ASSISTANT.staff_id;
 // The month before this one: it has ended, so every day of it can be looked at.
 const month=plus(today.slice(0,8)+'01',-1).slice(0,7),d=n=>`${month}-${String(n).padStart(2,'0')}`,days=(await tx`select x::text d from erp_private.work_dates(${me}::uuid,${d(1)}::date,${plus(today.slice(0,8)+'01',-1)}::date) x`).map(x=>x.d);
 const last=days.at(-1),ask=(o={})=>ot('ASSISTANT','request',{request_id:id(),firm_id:F,work_date:last,hours:'3',reason:'Fictional month-end work',...o});let O;

 await t.test('overtime is asked by the person and decided by someone above them, once',async()=>{
  const e={request_id:id()},a=await ask(e);O=a.overtime_id;assert.equal((await ask(e)).overtime_id,O);
  await assert.rejects(ask(),/asked already/);await assert.rejects(ask({work_date:plus(today,40)}),/31 days/);await assert.rejects(ask({hours:'0.1'}),/quarters/);await assert.rejects(ask({hours:13}),/quarters/);await assert.rejects(ask({work_date:days.at(-2),firm_id:id()}),/your firms/);
  const yes=(r,x={})=>ot(r,'decide',{overtime_id:O,decision:'Approved',hours:'2.5',outcome:'Pay',note:'Fictional check of the log',...x});
  for(const r of ['ASSISTANT','SUPERVISOR','MANAGER2','INTERN'])await assert.rejects(yes(r),/Another Manager or Partner/);await assert.rejects(yes('MANAGER',{hours:4}),/at most the hours/);
  const mine=(await ot('ASSISTANT','list'));assert.equal(mine.team,null);assert.equal(mine.rows[0].status,'Waiting');assert.equal((await ot('MANAGER2','list')).team.length,0);
  assert.equal((await yes('MANAGER')).status,'Approved');assert.equal((await yes('PARTNER')).status,'Approved');await assert.rejects(yes('PARTNER',{decision:'Declined'}),/decided already/);
  const html=overtimeView(JSON.parse(JSON.stringify((await ot('MANAGER','list')).team)),{esc,button,team:true});assert.match(html,/2\.50 hours, for payroll to review/);assert.doesNotMatch(html,/undefined|null|NaN/);
 });
 await t.test('unpaid leave can be asked and approved like other leave',async()=>{
  const l=await h.as('ASSISTANT',a=>suiteAction(tx,a,{action:'leave_request',leave_type:'Unpaid',starts_on:plus(today,30),ends_on:plus(today,40),reason:'Fictional family reason'}));assert.ok(l.leave_id);
  await h.quietly(()=>tx`insert into erp_private.leave_requests(staff_id,leave_type,starts_on,ends_on,working_days,reason,status,reviewed_by,review_note) values(${me},'Unpaid',${days[2]},${days[3]},2,'Fictional private reason','Approved',${actors.MANAGER.staff_id},'Fictional cover')`);
 });

 // A payroll of this firm, with the people and pay arranged directly.
 await h.quietly(async()=>{
  await tx`update erp_private.firms set kra_pin='P000000009F' where firm_id=${F}`;
  await db.exec(`update erp_private.tax_rates set status='Approved',effective_from='2026-01-01',effective_to='2099-12-31',approved_by='${actors.PARTNER.staff_id}',approved_at=now(),partner_source_verified_on=current_date where rate_key in('KE_PAYE_MONTHLY','KE_AHL_EMPLOYEE','KE_AHL_EMPLOYER','KE_SHIF','KE_NSSF','KE_NITA','KE_PAYROLL_LIMITS') and effective_to='2026-12-31'`);
  await tx`update erp_private.staff_members set created_at=now()-interval '120 days'`;
 });
 const give=(r,permissions)=>pay('PARTNER','grant',{firm_id:F,staff_id:actors[r].staff_id,permissions,reason:'Fictional duty for the test'});await give('MANAGER',['Records','Prepare']);await give('MANAGER2',['Check']);await give('PARTNER',['Approve']);await give('SUPERVISOR',['Journal']);
 const P=(await pay('MANAGER','person_save',{firm_id:F,staff_id:me,payroll_number:'P1',surname:'Fictional',other_names:'Assistant',employment_type:'Permanent',job_title:'Fictional job',contract_reference:'Contract 1',classification_note:'Works under our direction, fixed hours',kra_pin:'A000000001Z',id_type:'National ID',national_id:'20000001',resident:'Resident',nssf_number:'N001',sha_number:'SHA001',phone:'0700000001',pay_method:'Bank',pay_bank:'Fictional Bank',pay_account:'000111222',started_on:'2026-01-05'})).person_id;
 const q=async()=>(await pay('PARTNER','people',{firm_id:F})).people[0];await pay('PARTNER','person_approve',{person_id:P,revision:(await q()).revision});await pay('MANAGER','rate_propose',{person_id:P,effective_month:'2026-01',basic:'50000',allowances:[],evidence_reference:'Contract clause 4',reason:'Fictional starting pay'});const r0=(await q()).rates[0];await pay('PARTNER','rate_decide',{rate_id:r0.rate_id,revision:r0.revision,approve:true});
 const run=(r,R)=>pay(r,'run',{run_id:R}),step=async(r,action,R,x={})=>pay(r,action,{run_id:R,revision:(await run('MANAGER',R)).revision,...x});let R,net;

 await t.test('payroll is told what to review, and the pay stays as it was',async()=>{
  R=(await pay('MANAGER','run_start',{firm_id:F,month})).run_id;const v=await run('MANAGER',R);assert.deepEqual(v.issues,[]);const say=v.warnings.join('\n');
  assert.match(say,/2 working days of approved unpaid leave\. Pay is never reduced automatically/);assert.match(say,/2\.50 hours of approved overtime on 1 day\./);assert.doesNotMatch(say,/no attendance/,'before the notice nobody is asked at sign-in');assert.doesNotMatch(JSON.stringify(v),/private reason|month-end work/,'payroll sees no reasons');
  assert.equal(v.lines[0].slip.gross,50000);net=v.lines[0].net;
  await h.quietly(async()=>{await tx`insert into erp_private.time_week_rules(request_id,starts_on,reason,set_by) values(${id()},date_trunc('week',${d(1)}::date)::date,'Fictional decision',${actors.PARTNER.staff_id})`;await tx`insert into erp_private.attendance_notices(request_id,body,retention_months,starts_on,published_by) values(${id()},${'Fictional staff notice. '.repeat(20)},36,${days[0]},${actors.PARTNER.staff_id})`;
   for(const x of days.slice(0,-3))if(![days[2],days[3]].includes(x))await tx`insert into erp_private.attendance(staff_id,work_date,clock_in,clock_out,location,status,review_required) values(${me},${x},${x+'T08:00:00+03:00'},${x+'T17:00:00+03:00'},'Nairobi office','Present',${x===days[0]})`;
   for(const x of [days[2],days[3]])await tx`insert into erp_private.attendance(staff_id,work_date,location,status) values(${me},${x},'Leave','On leave')`;});
  const w=(await run('MANAGER',R)).warnings.join('\n');assert.match(w,/weekly timesheets are not approved/);assert.match(w,/1 attendance day waits/);assert.match(w,/3 working days have no attendance and no leave\. This is not a reason to reduce pay/);assert.equal((await run('MANAGER',R)).lines[0].net,net);
 });
 await t.test('only the people of the payroll read it, and only through payroll',async()=>{
  for(const r of ['SUPERVISOR','ASSISTANT','PARTNER2'])assert.equal((await h.as(r,()=>tx`select * from erp_private.firm_pay_time(${F}::uuid,${d(1)}::date,${last}::date)`)).length,0,r);
  await assert.rejects(h.as('MANAGER',()=>tx`select * from erp_private.overtime_requests`),/permission denied/);
 });
 await t.test('what changes while the payroll waits is shown, and must be read before approval',async()=>{
  await assert.rejects(step('MANAGER','run_submit',R,{payment_date:today}),/Explain the points/);await step('MANAGER','run_submit',R,{payment_date:today,note:'Fictional explanation of every point'});assert.deepEqual((await run('MANAGER2',R)).since,[]);await step('MANAGER2','run_check',R,{note:'Fictional check against the list'});
  await ot('PARTNER','decide',{overtime_id:O,decision:'Cancelled',note:'Fictional duplicate request'});const again=await ask({hours:'4'});await ot('PARTNER','decide',{overtime_id:again.overtime_id,decision:'Approved',hours:'4',outcome:'Pay',note:'Fictional second check'});
  assert.match((await run('PARTNER',R)).since.join(),/4\.00 hours of approved overtime/);await assert.rejects(step('PARTNER','run_approve',R),/new points/);await step('PARTNER','run_approve',R,{seen_new:'on'});const v=await run('MANAGER',R);assert.equal(v.status,'Approved');assert.equal(v.lines[0].net,net);assert.match(v.warnings.join(),/2\.50 hours/,'the payroll keeps what was true when it was prepared');
 });
 await t.test('overtime approved after a payroll appears in the next one',async()=>{
  const late=await ask({work_date:days.at(-2),hours:'1.5'});await ot('MANAGER','decide',{overtime_id:late.overtime_id,decision:'Approved',hours:'1.5',outcome:'Pay',note:'Fictional late approval'});
  const N=(await pay('MANAGER','run_start',{firm_id:F,month:today.slice(0,7)})).run_id;assert.match((await run('MANAGER',N)).warnings.join('\n'),/1\.50 hours of overtime of an earlier month were approved after that month’s payroll/);
 });
 assert.deepEqual(timePoints({}),[]);
});
