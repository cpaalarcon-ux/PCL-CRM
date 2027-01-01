// The attendance and time report with made-up staff: what is counted, for whom, and nothing beyond what the reader may open.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {people,id,root} from './people_harness.mjs';
import {reportView,periodOf,mondayOf} from '../staff-time-weeks.mjs';import {groupTime,totalTime} from '../staff-time-report-rules.mjs';
const {timeWeekAction}=await import('../supabase/functions/staff-workspace-v12/time-weeks.ts');
const plus=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10),today=new Date(Date.now()+3*3600000).toISOString().slice(0,10),W=plus(mondayOf(today),-7),D=n=>plus(W,n),esc=String,button=(a,l,i='')=>`<button data-a="${a}" data-id="${i}">${l}</button>`,select=(k,l,items,v)=>`<select data-k="${k}">${items.map(([i,t])=>`<option ${i===v?'selected':''}>${t}</option>`)}</select>`;
test('attendance and time report',async t=>{
 const h=await people(['PARTNER','MANAGER','MANAGER2','SUPERVISOR','ASSISTANT','INTERN']),{tx,actors,F,db}=h;t.after(()=>db.close());tx.array=v=>'{'+v.join(',')+'}';
 const me=actors.ASSISTANT.staff_id,{tasks,project}=await h.work(['ASSISTANT']),read=(r,x={})=>h.as(r,a=>timeWeekAction(tx,a,{action:'timesheet_report_read',from:W,to:D(6),...x})).then(r=>JSON.parse(JSON.stringify(r)));
 await h.quietly(async()=>{await tx`delete from erp_private.public_holidays`;await tx`update erp_private.staff_members set created_at=now()-interval '90 days'`;await tx`update erp_private.staff_members set branch_location='Kisii' where staff_id=${me}`;
  const day=(n,end,o={})=>tx`insert into erp_private.attendance(staff_id,work_date,clock_in,clock_out,break_minutes,location,status,review_required) values(${me},${D(n)},${D(n)+'T08:00:00+03:00'},${D(n)+`T${end}:00+03:00`},60,'Kisii office',${o.status||'Present'},${o.review===true})`;
  await day(0,'17:00');await day(1,'22:00',{status:'Late'});await day(2,'17:00',{review:true});
  for(const [n,hours,status,billable] of [[0,6,'Approved',true],[1,5,'Approved',false],[2,2,'Submitted',true],[3,1,'Rejected',true]])await tx`insert into erp_private.timesheets(staff_id,project_id,task_id,work_date,hours,description,billable,status,reviewed_by,reviewed_at,review_note) values(${me},${project},${tasks.ASSISTANT},${D(n)},${hours},'Fictional work',${billable},${status},${['Approved','Rejected'].includes(status)?actors.MANAGER.staff_id:null},${['Approved','Rejected'].includes(status)?new Date().toISOString():null},'Fictional note')`;
  await tx`insert into erp_private.internal_time(staff_id,firm_id,work_date,code,hours,description) values(${me},${F},${D(0)},'Training and CPD',1.5,'Fictional course')`;
  await tx`insert into erp_private.overtime_requests(request_id,staff_id,firm_id,work_date,hours,reason) values(${id()},${me},${F},${D(1)},3,'Fictional evening')`;});
 const mine=r=>totalTime(groupTime(r.report.rows.filter(x=>x.staff_id===me)));
 await t.test('the figures, before and after the staff notice',async()=>{
  const a=mine(await read('MANAGER'));assert.deepEqual([a.working_days,a.present,a.late,a.to_settle,a.long_days,a.missing],[5,3,1,1,1,0]);assert.deepEqual([a.at_work,a.hours,a.approved,a.billable,a.internal,a.unallocated,a.share],[21,13,11,6,1.5,6.5,28.6]);
  await h.quietly(()=>tx`insert into erp_private.attendance_notices(request_id,body,retention_months,starts_on,published_by) values(${id()},${'Fictional staff notice. '.repeat(20)},36,${D(3)},${actors.PARTNER.staff_id})`);
  const r=await read('PARTNER');assert.equal(mine(r).missing,2);assert.equal(r.report.rows.filter(x=>x.staff_id===actors.PARTNER.staff_id).reduce((n,x)=>n+x.missing,0),0);assert.equal(r.report.waiting.overtime,1);assert.equal(r.report.waiting.entries,1);assert.deepEqual(r.report.firms.map(f=>[f.firm,f.hours,f.approved,f.billable,f.internal]),[['PTQA',13,11,6,1.5]]);
 });
 await t.test('a Manager sees the people they answer for, nobody else opens it',async()=>{
  assert.ok(!(await read('MANAGER2')).report.rows.some(r=>r.staff_id===me));assert.deepEqual((await read('MANAGER2')).report.firms,[]);for(const r of ['SUPERVISOR','ASSISTANT','INTERN']){await assert.rejects(read(r),/Manager or Partner/);await assert.rejects(h.as(r,()=>tx`select erp_private.time_report(${W}::date,${D(6)}::date)`),/Manager or Partner/);}
  assert.deepEqual((await read('PARTNER')).report.payroll,[],'payroll only with a payroll permission');await assert.rejects(read('PARTNER',{from:plus(W,-300)}),/190 days/);
 });
 await t.test('the page, the periods and the Excel file',async()=>{
  const r=(await read('PARTNER')).report;for(const group of ['staff','office','month']){const html=reportView(r,{group},{esc,button,select});assert.match(html,/Billable share/);assert.doesNotMatch(html,/undefined|null|NaN/);}
  assert.equal(groupTime(r.rows,'office').length,2);assert.match(reportView({...r,payroll:[{firm:'PTQA',month:'2027-01',people:3,points:2}]},{},{esc,button,select}),/2 of 3 people have/);
  assert.deepEqual(periodOf('last','2027-01-01'),{from:'2026-12-01',to:'2026-12-31'});assert.deepEqual(periodOf('six','2027-01-15'),{from:'2026-08-01',to:'2027-01-15'});
  const f=(await read('PARTNER',{excel:true,group:'office',office:'Kisii'})).file;assert.equal(f.rows,1);assert.ok(f.base64.length>1000);
  assert.equal(fs.readFileSync(root+'/staff-time-report-rules.mjs','utf8'),fs.readFileSync(root+'/supabase/functions/staff-workspace-v12/time-report-rules.mjs','utf8'),'the page and the file use the same rules');
 });
});
