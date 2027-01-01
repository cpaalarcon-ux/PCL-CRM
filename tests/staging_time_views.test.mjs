// The test system's check by role, tried here with made-up staff: what each role reads answers, and what it may not open is refused.
import test from 'node:test';import assert from 'node:assert/strict';import {people} from './people_harness.mjs';
import {checkTimeViews,timeRefusals,mondayOf} from '../scripts/staging-time-views.mjs';
const dir='../supabase/functions/staff-workspace-v12/';
const {timeWeekAction}=await import(dir+'time-weeks.ts'),{attendanceCorrectionAction}=await import(dir+'attendance-corrections.ts'),{officeHoursAction}=await import(dir+'office-hours-actions.ts');
test('the check by role reads the time pages and finds what is refused',async t=>{
 const roles=['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN'],h=await people(roles),{tx,db}=h;t.after(()=>db.close());tx.array=v=>'{'+v.join(',')+'}';
 const run=(role,p)=>h.as(role,async a=>await officeHoursAction(tx,a,p)??await attendanceCorrectionAction(tx,a,p)??await timeWeekAction(tx,a,p)).then(r=>JSON.parse(JSON.stringify(r)));
 assert.equal(mondayOf('2027-01-03'),'2026-12-28');assert.equal(mondayOf('2027-01-04'),'2027-01-04');
 for(const role of roles){
  const r=await checkTimeViews(p=>run(role,p),role);assert.deepEqual(r.wrong,[],role);assert.equal(r.views,{PARTNER:9,MANAGER:8,SUPERVISOR:5}[role]??4,role);
  for(const p of timeRefusals(role))await assert.rejects(run(role,p),e=>e.status===403||e.code==='42501',role+' '+JSON.stringify(p));
 }
 const bad=await checkTimeViews(async()=>({}),'ASSISTANT');assert.equal(bad.wrong.length,4);
});
test('a notice is not published before its contact person is filled',async()=>{
 const {presenceAction}=await import(dir+'presence-actions.ts');
 await assert.rejects(presenceAction(null,{category_code:'PARTNER'},{action:'presence_notice_publish',body:'For questions, speak to [name and contact].',retention_months:36}),/contact person/);
});
