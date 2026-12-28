import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const {monthWorkAction}=await import('../supabase/functions/staff-workspace-v12/month-work-actions.ts');
const {areaForStaffAction}=await import('../supabase/functions/staff-workspace-v12/staff-access-control.mjs');
const {CLOSE_ITEMS,WEEK_ITEMS,controlSections,controlProgress,weekMessage}=await import('../supabase/functions/staff-workspace-v12/month-control-rules.mjs');
const {createMonthWorkUI}=await import('../staff-month-work.mjs');
const rd=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
const ACTIONS=['month_work_read','month_work_open','month_work_new_week','month_work_submit','month_work_clear','month_work_add_task','month_work_close_submit','month_work_close_decide','month_work_control','month_work_confirm','month_work_check','month_work_client_confirms','month_work_message','month_work_sent','month_work_week_check','work_exceptions_read','work_exception_owner'];
test('other actions pass through; month actions sit in the projects area; both rights copies match',async()=>{
 assert.equal(await monthWorkAction(null,{},{action:'other'}),undefined);
 for(const a of ACTIONS){assert.equal(areaForStaffAction(a),'projects',a);assert.match(rd('staff-action-rights.mjs'),new RegExp("'"+a+"'"),a);}
 assert.equal(rd('staff-action-rights.mjs'),rd('supabase/functions/staff-workspace-v12/staff-action-rights.mjs'));
 assert.match(rd('supabase/functions/staff-workspace-v12/index.ts'),/monthWorkAction\(tx,a,p\)/);
 assert.match(rd('staff-pilot.mjs'),/staff-month-work\.mjs\?v=/);
 const sql=rd('supabase/migrations/20270125100000_monthly_work_and_close.sql');for(const [k] of CLOSE_ITEMS)assert.ok(sql.includes(`"${k}":false`),k);
});
const ui=()=>createMonthWorkUI({esc:s=>String(s??''),assistants:()=>[{staff_id:'a',full_name:'Assistant One'}],projectName:()=>'Job'})._test;
const week=(n,x={})=>({task_id:'t'+n,week_no:n,status:'Open',window_start:'2027-01-01',window_end:'2027-01-07',assigned_to:'a',submitted_by:null,checklist:{},locked:n>1,...x});
const month=(x={})=>({work_period_id:'m',client_id:'c',client_name:'Mlima Hardware',month_start:'2027-01-01',month_end:'2027-01-31',due_on:'2027-02-15',cleared:0,required:4,flag:'On track',closed:false,extra_tasks:0,can_add_extra:true,preparer_id:'a',weeks:[1,2,3,4].map(n=>week(n)),close:{task_id:'z',status:'Open',checklist:{},assigned_to:'a',outstanding:[],needs_check:true},...x});
const read=(role,id,today='2027-02-03')=>({me:{staff_id:id,category_code:role},today,sole_partner:false,week_items:WEEK_ITEMS,close_items:CLOSE_ITEMS});
const facts=(items,missing={})=>items.filter(([k])=>k!=='figures').map(([key])=>({key,ok:!missing[key],detail:missing[key]||'Fictional proof'}));
test('the screen only offers what the server will accept',()=>{
 const {card,set}=ui();
 assert.match(card(month(),read('ASSISTANT','a')),/data-mw-check=/);assert.doesNotMatch(card(month(),read('ASSISTANT','a')),/data-mw-submit=/,'nothing is submitted before the records are read');
 set({checks:{m:{weeks:{t1:facts(WEEK_ITEMS,{bank:'no bank statement covers this week'})},close:facts(CLOSE_ITEMS,{tax:'the VAT return is not prepared'})}}});
 const prep=card(month(),read('ASSISTANT','a'));
 assert.equal((prep.match(/data-mw-submit=/g)||[]).length,1,'only the first open week can be submitted');assert.match(prep,/Opens after week 1/);assert.match(prep,/data-mw-close-submit/);assert.match(prep,/data-mw-add=/);
 assert.doesNotMatch(card(month(),read('ASSISTANT','a','2027-01-20')),/data-mw-close-submit/,'the close waits for the month to end');
 assert.doesNotMatch(card(month({close:{...month().close,outstanding:['1 journal(s) not posted']}}),read('ASSISTANT','a')),/data-mw-close-submit/);
 const w=month({weeks:[week(1,{status:'Submitted',submitted_by:'a'})]});
 assert.match(card(w,read('SUPERVISOR','s')),/data-mw-clear=/);assert.doesNotMatch(card(w,read('ASSISTANT','a')),/data-mw-clear=/,'the submitter never sees a Clear button');
 const sent=month({close:{...month().close,status:'Submitted',submitted_by:'a'}});
 assert.match(card(sent,read('SUPERVISOR','s')),/>Checked</);assert.match(card(sent,read('MANAGER','m')),/without the Supervisor check/);
 const checkedClose=card(month({close:{...sent.close,status:'Checked'}}),read('MANAGER','m'));assert.match(checkedClose,/data-mw-approve=/);assert.doesNotMatch(checkedClose,/without the Supervisor check/);
 const filed=card(month({closed:true,can_add_extra:false}),read('MANAGER','m'));assert.doesNotMatch(filed,/data-mw-add=|data-mw-close-submit/);
 assert.match(card(month({needs_confirmation:true}),read('SUPERVISOR','s')),/data-mw-confirm/);assert.doesNotMatch(card(month({needs_confirmation:true}),read('ASSISTANT','a')),/data-mw-confirm/);
});
test('ticks are shown, never typed: only missing sales or purchases take words, and the rest moves on',()=>{
 const {card,set}=ui();set({checks:{m:{weeks:{t1:facts(WEEK_ITEMS,{sales:'no sales are in for this week',bank:'no bank statement covers this week'})},close:facts(CLOSE_ITEMS,{tax:'the VAT return is not prepared'})}}});
 const h=card(month(),read('ASSISTANT','a'));assert.match(h,/data-mw-why="sales"/);assert.match(h,/no bank statement covers this week<small>Moves on as an exception/);assert.match(h,/data-mw-why="tax"/);assert.equal((h.match(/data-mw-why=/g)||[]).length,2);assert.equal((h.match(/type="checkbox"/g)||[]).length,1,'only the final figures are confirmed by hand');
 const seen=card(month({weeks:[week(1,{status:'Submitted',submitted_by:'a',facts:facts(WEEK_ITEMS,{bank:'no bank statement covers this week'}),explanations:{bank:'The bank sends it monthly'}})]}),read('SUPERVISOR','s'));
 assert.match(seen,/Explained: The bank sends it monthly/);assert.doesNotMatch(seen,/data-mw-why/);
});
test('a Supervisor or Manager clears a week, and sending to the client is a separate step',()=>{
 const {card}=ui(),sent=(x={},m={})=>month({weeks:[week(1,{status:'Submitted',submitted_by:'a',facts:facts(WEEK_ITEMS),...x})],...m});
 assert.match(card(sent(),read('SUPERVISOR','s')),/data-mw-clear="t1"/);
 assert.match(card(sent(),read('MANAGER','x')),/data-mw-clear="t1"/);assert.doesNotMatch(card(sent(),read('MANAGER','a')),/data-mw-clear=/,'never the preparer');
 assert.doesNotMatch(card(sent(),read('PARTNER','x')),/data-mw-clear=|data-mw-ask="t1"|week-return/);
 assert.match(card(sent({submitted_by:'p'},{alone:true}),read('PARTNER','p')),/Why are you clearing the week yourself/);
 const held=facts(WEEK_ITEMS,{mapping:'3 line(s) not mapped'}).map(f=>f.key==='mapping'?{...f,stop:true}:f);
 assert.doesNotMatch(card(sent({facts:held}),read('SUPERVISOR','s')),/Cannot be cleared/,'an exception never holds a week');
 // A week Nexus closed is checked by a person before it goes to the client.
 const auto={status:'Cleared',auto_closed:true,exceptions:3};assert.match(card(sent(auto),read('SUPERVISOR','s')),/Closed by Nexus<small>3 open exception/);
 assert.match(card(sent(auto,{client_confirms:true}),read('MANAGER','x')),/data-mw-week-check="t1"/);assert.doesNotMatch(card(sent(auto,{client_confirms:true}),read('MANAGER','x')),/data-mw-send=/);assert.doesNotMatch(card(sent(auto,{client_confirms:true}),read('ASSISTANT','a')),/data-mw-week-check=/);
 assert.match(card(sent({...auto,checked_at:'2027-01-09T08:00:00Z'},{client_confirms:true}),read('SUPERVISOR','s')),/data-mw-send="t1"/);
 const done={status:'Cleared'};
 assert.doesNotMatch(card(sent(done),read('SUPERVISOR','s')),/data-mw-send=/,'only where the engagement needs it');
 for(const role of ['SUPERVISOR','MANAGER'])assert.match(card(sent(done,{client_confirms:true}),read(role,'x')),/data-mw-send="t1"/);
 assert.doesNotMatch(card(sent(done,{client_confirms:true}),read('ASSISTANT','a')),/data-mw-send=/);
 const gone=card(sent({...done,sent_at:'2027-01-09T08:00:00Z',sent_channel:'Email'},{client_confirms:true}),read('SUPERVISOR','s'));assert.match(gone,/Sent to client by Email, 9 Jan 2027/);assert.doesNotMatch(gone,/data-mw-send=/);
});
test('the note to the client says what is in and what is needed, without staff explanations or amounts',()=>{
 const m=weekMessage({company_name:'Fictional Ltd',legal_name:'Fictional Firm',window_start:'2027-01-01',window_end:'2027-01-07',facts:facts(WEEK_ITEMS,{bank:'no bank statement covers this week',mapping:'3 line(s) not mapped'})});
 assert.equal(m.subject,'Fictional Ltd: records for 1 January 2027 to 7 January 2027');assert.match(m.message,/Received:\n- Sales records\n- Purchase and expense records\n\nStill needed from you:\n- Bank statement\n/);assert.doesNotMatch(m.message,/mapped/);
});
test('control centre: every state comes from the records',()=>{
 const base={profile:true,obligations:['VAT','PAYE'],ledger:{periods:1,opening:1,posted:3,waiting:0},imports:[{kind:'Sales',status:'Confirmed',n:1},{kind:'Payroll',status:'Submitted',n:1}],rows:[{dataset:'Purchases',n:4,unmapped:1,open_vat:2},{dataset:'Bank',n:9}],declared:[],
  returns:[{kind:'VAT',status:'Filed',payment:'Not paid'},{kind:'PAYE',status:'Filed',payment:'Paid'}],stock:{holds:true},depreciation:{assets:2,uncovered:0},apportion_rows:0,ended:true,month:{cleared:4,weeks:[],close:{status:'Closed'}}};
 const of=f=>Object.fromEntries(controlSections(f).map(s=>[s.key,s]));const s=of(base);
 assert.equal(s.sales.state,'Complete');assert.match(s.purchases.detail,/1 line not mapped, 2 lines with VAT not confirmed/);assert.equal(s.payroll.state,'In progress');
 assert.deepEqual([s.stock.state,s.stock.detail],['Not started','Awaiting the stock count.']);assert.equal(s.depreciation.state,'Complete');assert.equal(s.apportionment.state,'Not applicable');
 assert.equal(s['return-VAT'].state,'In progress','filed but not paid is not complete');assert.equal(s['return-PAYE'].state,'Complete');
 assert.equal(of({...base,stock:{holds:false}}).stock.state,'Not applicable');assert.equal(of({}).setup.state,'Blocked');
 const p=controlProgress(controlSections(base));assert.ok(p.done<p.total);assert.equal(p.percent,Math.round(p.done*100/p.total));
});
