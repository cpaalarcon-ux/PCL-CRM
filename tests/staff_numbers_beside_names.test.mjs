// 30 Dec 2026: the everyday pages show the staff number beside a colleague's name, never the title.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {addStaffNumbers,STAFF_NUMBER_ACTIONS} from '../supabase/functions/staff-workspace-v12/staff-numbers.ts';
import {nameAndNumber,numberOf,oneName,shortName} from '../staff-numbers.mjs';
import {reviewerPick} from '../staff-reviewer-pick.mjs';
import {attendanceCards} from '../staff-view-staff.mjs';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8'),esc=v=>String(v??'').replace(/[&<>"]/g,'_');
const db=(rows,asked=[])=>Object.assign(async(parts,ids)=>{asked.push(ids);return rows;},{asked});
test('the server adds numbers only to the people an answer already names',async()=>{
 const sql=db([{staff_id:'a',staff_number:'PCL0002'}]);
 const out=await addStaffNumbers(sql,'client_team_read',{members:[{staff_id:'a',staff_name:'Ann',category_code:'MANAGER'}],candidates:[{staff_id:'b',full_name:'Ben',category_code:'ASSISTANT'}],holders:[{staff_id:'c',staff_name:'Cy',tasks:2}]});
 assert.deepEqual(sql.asked,[['a','b','c']]);assert.equal(out.members[0].staff_number,'PCL0002');assert.equal(out.candidates[0].staff_number,null);assert.equal(out.holders[0].staff_name,'Cy');
});
test('other actions are untouched, and a failed lookup never loses the answer',async()=>{
 const sql=db([]),r={staff:[{staff_id:'a',category_code:'MANAGER'}]};
 assert.equal(await addStaffNumbers(sql,'staff_rights_read',r),r);assert.equal(sql.asked.length,0);
 const out=await addStaffNumbers(async()=>{throw new Error('down');},'discussion_candidates',{candidates:[{staff_id:'a',full_name:'Ann',category_code:'MANAGER'}]});
 assert.equal(out.candidates[0].full_name,'Ann');assert.equal(out.candidates[0].staff_number,null);
});
test('one name: titles and initials are passed over; without a number the full name stays',()=>{
 assert.equal(oneName('CPA ALARCON K MATAYA'),'ALARCON');assert.equal(oneName('Dr. J. Esther Owinji'),'Esther');assert.equal(oneName('LIZ OTUNDO'),'LIZ');assert.equal(oneName('K M'),'K M');assert.equal(oneName(''),'');
 assert.equal(shortName({full_name:'Esther Owinji'}),'Esther Owinji');assert.equal(shortName({staff_name:'Esther Owinji',staff_number:'PCL0002'}),'Esther');
});
test('no page shows a person’s category, except the Settings list and the form that sets it',()=>{
 const pilot=read('staff-pilot.mjs'),screen=read('staff-access-screen.mjs'),guide=read('staff-access-guide.mjs');
 assert.doesNotMatch(pilot,/roles\[(?:s|r|access\.staff)\.(?:category_code|role)\]/);
 assert.doesNotMatch(screen,/\bs\.category_code|staffRole|roleSummaryHtml/);
 assert.doesNotMatch(screen+guide,/current\.label/);
 for(const f of ['staff-second-factor.mjs','staff-tax-roles.mjs','staff-messenger-social.mjs'])assert.doesNotMatch(read(f),/ROLE\[x\.category_code\]|'Partner':'Manager'|esc\(s\.category_code\)/,f);
 assert.match(read('staff-names-list.mjs'),/<th>Category<\/th>/);assert.match(pilot,/function editStaff\(s=\{\}\)\{const choices=Object\.entries\(roles\)/);
});
test('a person is written as name and number; without a number the name stands alone',()=>{
 assert.equal(nameAndNumber({full_name:'Ann',staff_number:'pcl0002',category_code:'MANAGER'}),'Ann · PCL0002');assert.equal(nameAndNumber({full_name:'Ann',category_code:'MANAGER'}),'Ann');assert.equal(numberOf(null),'');
 const card=attendanceCards([{staff_id:'a',full_name:'Ann',staff_number:'PCL0002',category_code:'ASSISTANT',status:'Active'}],esc);assert.match(card,/PCL0002/);assert.doesNotMatch(card,/assistant/i);
});
test('the everyday pages no longer print a title beside a name',()=>{
 for(const f of ['staff-messenger','staff-client-team','staff-view-staff','staff-team','staff-reviewer-pick','staff-onboarding-alloc','staff-document-review','staff-workload','staff-workspace-v6','staff-service-setup','staff-bulk-setup','staff-forensic','staff-suite']){
  const s=read(f+'.mjs');assert.match(s,/from '\.\/staff-numbers\.mjs'/,f);
  assert.doesNotMatch(s,/full_name\)?\}[^`\n]{0,40}\$\{(?:esc\()?(?:String\()?(?:roleLabel\()?\w+\.category_code/,f);
 }
 const index=read('supabase/functions/staff-workspace-v12/index.ts');assert.match(index,/result=await addStaffNumbers\(sql,/);
 for(const a of ['discussion_candidates','presence_team','project_team','task_workload_candidates'])assert.ok(STAFF_NUMBER_ACTIONS.has(a),a);
});
test('project and task lists name people once with their number, and only the assignment list of the workspace is looked up',async()=>{
 const sql=db([{staff_id:'a',staff_number:'PCL0002'}]);
 const out=await addStaffNumbers(sql,'workspace',{candidates:[{staff_id:'a',full_name:'Ann',category_code:'ASSISTANT'}],staff:[{staff_id:'z',full_name:'Zed'}]});
 assert.deepEqual(sql.asked,[['a']]);assert.equal(out.candidates[0].staff_number,'PCL0002');
 for(const a of ['work_read','work_people'])assert.ok(STAFF_NUMBER_ACTIONS.has(a),a);
 for(const f of ['staff-work-page.mjs','staff-workspace-v6.mjs'])assert.doesNotMatch(read(f),/esc\([a-z]\.(?:full_name|assignee_name|reviewer_name|requester_name)\)|\[[xs]\.staff_id,[xs]\.full_name\]/,f);
});
test('the database writes a person by the same rule: the titles it passes over are the page’s titles',()=>{
 const sql=read('supabase/migrations/20270331100000_shared_library.sql').match(/!~\* '\^\(([A-Z|]+)\)\$'/)[1],page=read('staff-numbers.mjs').match(/TITLES=\/\^\(\?:([A-Z|]+)\)\$\/i/)[1];assert.equal(sql,page);
});
test('the reviewer list for charts and client reports shows name and number, and only the reviewers of a ledger are looked up',async()=>{
 const html=reviewerPick([{staff_id:'a',full_name:'CPA Ann Fictional',staff_number:'PCL0002',category_code:'PARTNER'}],esc);
 assert.match(html,/<option value="a">Ann · PCL0002<\/option>/);assert.doesNotMatch(html,/· (?:Partner|Manager)</);assert.match(html,/Any Manager or Partner/);
 for(const f of ['staff-ledger.mjs','staff-improvements.mjs']){assert.match(read(f),/from '\.\/staff-reviewer-pick\.mjs'/,f);assert.match(read(f),/reviewerPick\(r\.reviewers,esc\)/,f);assert.doesNotMatch(read(f),/'PARTNER'\?'Partner':'Manager'/,f);}
 const sql=db([{staff_id:'a',staff_number:'PCL0002'}]),out=await addStaffNumbers(sql,'ledger_read',{reviewers:[{staff_id:'a',full_name:'Ann',category_code:'PARTNER'}],journals:[{staff_id:'z',full_name:'Zed'}]});
 assert.deepEqual(sql.asked,[['a']]);assert.equal(out.reviewers[0].staff_number,'PCL0002');assert.equal(out.journals[0].staff_number,undefined);
});
test('payroll, P9 and library pages choose and show staff by name and number only',()=>{
 for(const a of ['firm_pay_grants','firm_pay_people','firm_pay_consultants','library_options','library_recipients'])assert.ok(STAFF_NUMBER_ACTIONS.has(a),a);
 for(const f of ['staff-firm-pay-work.mjs','staff-firm-pay-fees.mjs','staff-library-publish.mjs']){const s=read(f);assert.match(s,/nameAndNumber\(s\)/,f);assert.doesNotMatch(s,/full_name|staff_identifier/,f);}
 for(const f of ['firm-pay-actions.ts','library-actions.ts','p9-actions.ts'])assert.doesNotMatch(read('supabase/functions/staff-workspace-v12/'+f),/erp_private\.staff_name\(/,f);
});
