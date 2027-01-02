// The Work page screen: which tabs each role gets, what a card shows, and that every change goes to the server with its reason.
import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
import {createWorkPageUI,workTabs,firstTab,periodText} from '../staff-work-page.mjs';
const {JSDOM}=createRequire(import.meta.url)('jsdom');
const card=(n,o={})=>({task_id:'t'+n,task_name:'Bank capture '+n,description:'Load <b>all</b> statements',client_name:'Fictional Ltd',kra_pin:'P000000000A',service_name:'Tax compilation',period_start:'2026-12-01',period_end:'2026-12-31',status:'Pending',due_at:'2027-01-15T14:00:00Z',overdue:false,assignee_name:null,reviewer_name:'Reviewer One',revision:4,can_reassign:false,...o});
function mount(role,answers,extra={}){
 const dom=new JSDOM('<div id="content"></div>'),doc=dom.window.document;globalThis.FormData=dom.window.FormData;
 const calls=[],modals=[],notes=[],data={me:{category_code:role}};let ui;
 const paint=()=>{doc.querySelector('#content').innerHTML=ui.view({projects:()=>'<p id="register">Projects</p>',actions:tab=>({primary:{label:'Main '+tab,data:{}}})});};
 ui=createWorkPageUI({esc:x=>String(x??'').replace(/[&<>"]/g,c=>`&#${c.charCodeAt(0)};`),document:doc,render:paint,me:()=>data.me,snapshot:()=>data,openTask:id=>calls.push({open:id}),...extra,notice:m=>notes.push(m),form:b=>`<form>${b}</form>`,
  modal:(title,html,submit)=>modals.push({title,html,submit}),request:async p=>{calls.push(p);return p.action==='work_read'?{tab:p.tab,lead:role!=='ASSISTANT',cards:[],counts:{},requests:[],my_requests:[],people:[],services:[],offset:0,page_size:50,total:0,...answers(p.tab)}:p.action==='work_people'?{people:[{staff_id:'s9',full_name:'Assistant Nine',open_tasks:2,on_leave:true}]}:{ok:true};}});
 const wait=()=>new Promise(r=>setTimeout(r,5)),click=async s=>{const b=doc.querySelector(s);assert.ok(b,s);b.click();await wait();};
 return {ui,doc,calls,modals,notes,paint,click,wait};
}
test('tabs follow the role',()=>{
 assert.deepEqual(workTabs('ASSISTANT').map(t=>t[0]),['mine','queue','escalations','projects','calendar']);
 assert.deepEqual(workTabs('SUPERVISOR').map(t=>t[0]),['mine','queue','approvals','escalations','projects','calendar']);
 assert.deepEqual(workTabs('INTERN').map(t=>t[0]),['projects']);
 // Each role opens on the tab it acts on, and that tab is always one it has.
 assert.deepEqual(['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN'].map(firstTab),['approvals','team','team','mine','projects']);
 assert.equal(periodText('2026-12-01','2026-12-31'),'December 2026');assert.equal(periodText('2026-12-07','2026-12-13'),'7 Dec to 13 Dec 2026');
});
test('an Assistant sees unassigned work and asks for it; nothing is taken at once',async()=>{
 const m=mount('ASSISTANT',tab=>tab==='unassigned'?{cards:[card(1),card(2,{my_request:'r2'})],total:2,my_requests:[{status:'Declined',task_name:'Old task',decision_note:'Given to a colleague.'}]}:{});
 m.paint();await m.wait();await m.click('[data-wk-tab="queue"]');assert.equal(m.doc.querySelector('[data-wk-list]'),null,'an Assistant has only the Unassigned list');assert.equal(m.calls.at(-1).tab,'unassigned');
 assert.match(m.doc.body.textContent,/P000000000A/);assert.match(m.doc.body.textContent,/Nobody yet/);assert.match(m.doc.body.textContent,/December 2026/);assert.match(m.doc.body.textContent,/Given to a colleague/);
 assert.equal(m.doc.querySelector('[data-wk="assign"]'),null);assert.ok(m.doc.querySelector('[data-wk="withdraw"][data-id="r2"]'));
 await m.click('[data-wk="ask"][data-id="t1"]');await m.modals[0].submit(new Map([['note','I know them']]));
 assert.deepEqual(m.calls.at(-1),{action:'work_pull_request',task_id:'t1',note:'I know them'});
 await m.click('[data-wk="how"][data-id="t1"]');assert.match(m.modals.at(-1).html,/&#60;b&#62;all/,'instructions are shown as text');
});
test('people show as one name and the staff number',async()=>{
 const m=mount('MANAGER',()=>({cards:[card(1,{assigned_to:'s1',assignee_name:'Esther Fictional',reviewer_id:'s2',reviewer_name:'Reviewer One'})],total:1,staff:[{staff_id:'s1',full_name:'Esther Fictional',staff_number:'PCL9002'}]}));m.paint();await m.wait();
 const row=()=>m.doc.querySelector('.wk-table tbody tr'),cell=n=>row().children[n].textContent;
 assert.match(cell(2),/Esther · PCL9002/);assert.match(cell(2),/Reviewer: Reviewer One/);
 // The same work as cards, and the choice is kept.
 await m.click('[data-wk-show="cards"]');assert.equal(row(),null);assert.match(m.doc.querySelector('.wk-card').textContent,/WithEsther · PCL9002/);assert.match(m.doc.querySelector('.wk-card').textContent,/Reviewer One/);
 await m.click('[data-wk-show="list"]');assert.equal(m.doc.querySelector('.wk-card'),null);assert.ok(row());
});
test('a leader reassigns with a reason and sees leave; requests are approved from Approvals',async()=>{
 const m=mount('MANAGER',tab=>tab==='team'?{cards:[card(1,{assignee_name:'Assistant One',overdue:true,can_reassign:true,status:'Blocked',held_reason:'No statements'})],total:1}:tab==='approvals'?{requests:[{request_id:'q1',task_name:'Bank capture',client_name:'Fictional Ltd',requester_name:'Assistant Two',open_tasks:3,on_leave:true}]}:{});
 m.paint();await m.wait();await m.click('[data-wk-tab="queue"]');assert.equal(m.calls.at(-1).tab,'team');
 assert.match(m.doc.querySelector('.page-alert.bad').textContent,/1 task on this list is overdue/);assert.match(m.doc.querySelector('.wk-table tbody tr').children[3].textContent,/Blocked\s*No statements/);
 await m.click('[data-wk="assign"]');assert.match(m.modals[0].html,/on leave/);
 const f=new Map([['staff_id','s9'],['reason','Balancing the team']]);await m.modals[0].submit(f);
 assert.deepEqual(m.calls.at(-1),{action:'work_reassign',task_id:'t1',revision:'4',staff_id:'s9',reason:'Balancing the team',confirm_leave:false});
 await m.click('[data-wk-tab="approvals"]');assert.match(m.doc.body.textContent,/approved leave today/);
 await m.click('[data-wk="approve"]');assert.ok(m.calls.some(c=>c.action==='work_pull_decide'&&c.approve===true&&c.request_id==='q1'));
 await m.click('[data-wk-tab="projects"]');assert.ok(m.doc.querySelector('#register'));
});
test('Work Queue switches between Team and Unassigned, earlier addresses open the same list, and the main button follows the list',async()=>{
 const m=mount('SUPERVISOR',()=>({counts:{team:4,unassigned:2}}));m.paint();await m.wait();
 assert.equal(m.ui.setTab('unassigned'),true,'an earlier link to Unassigned');m.paint();await m.wait();
 assert.equal(m.doc.querySelector('[data-wk-tab="queue"]').getAttribute('aria-selected'),'true');
 assert.equal(m.doc.querySelector('[data-wk-list="unassigned"]').getAttribute('aria-pressed'),'true');assert.equal(m.ui.tab(),'unassigned');
 await m.click('[data-wk-list="team"]');assert.equal(m.calls.at(-1).tab,'team');assert.equal(m.ui.tab(),'team');
 assert.match(m.doc.body.textContent,/Main team/);await m.click('[data-wk-tab="projects"]');assert.match(m.doc.body.textContent,/Main projects/);
 const a=mount('ASSISTANT',()=>({}));a.paint();await a.wait();a.ui.setTab('team');assert.equal(a.ui.tab(),'unassigned','an Assistant never asks for the Team list');
 const i=mount('INTERN',()=>({}));i.paint();assert.equal(i.ui.setTab('queue'),false);assert.equal(i.ui.tab(),'projects');
});
test('the lists filter by firm and period, and the firm chosen at the top of the page wins',async()=>{
 let top='';const m=mount('MANAGER',()=>({}),{firm:()=>top,firms:()=>[{firm_id:'f1',legal_name:'Firm One'},{firm_id:'f2',legal_name:'Firm Two'}]});m.paint();await m.wait();
 assert.match(m.doc.body.textContent,/You have no open work/);
 m.doc.querySelector('[name="firm_id"]').value='f2';m.doc.querySelector('[name="period"]').value='2027-01';
 m.doc.querySelector('[data-wk-filters]').dispatchEvent(new m.doc.defaultView.Event('submit',{bubbles:true,cancelable:true}));await m.wait();
 assert.equal(m.calls.at(-1).firm_id,'f2');assert.equal(m.calls.at(-1).period,'2027-01');assert.match(m.doc.body.textContent,/No work matches these filters/);
 top='f1';m.paint();await m.wait();assert.equal(m.calls.at(-1).firm_id,'f1');
 const s=m.doc.querySelector('[name="firm_id"]');assert.ok(s.disabled);assert.equal(s.value,'f1');
 const one=mount('MANAGER',()=>({}),{firms:()=>[{firm_id:'f1',legal_name:'Firm One'}]});one.paint();await one.wait();assert.equal(one.doc.querySelector('[name="firm_id"]'),null,'nothing to choose with one firm');
});
test('Approvals shows where reviewed work stands, and who may close it',async()=>{
 const m=mount('MANAGER',()=>({}));const base=m.ui;m.paint();await m.wait();await m.click('[data-wk-tab="approvals"]');
 assert.deepEqual([...m.doc.querySelectorAll('[data-wk-stage]')].map(b=>b.dataset.wkStage),['','check','returned','client','closure','closed']);
 await m.click('[data-wk-stage="closure"]');assert.deepEqual(m.calls.at(-1),{action:'work_review_stage',stage:'closure',firm_id:'',search:'',view:'all',sort:'waiting',size:50,offset:0});assert.ok(base);
 await m.click('[data-wk-tab="escalations"]');assert.equal(m.calls.at(-1).action,'work_review_stage','the escalation list loads itself');
});
test('views, order, pages, a saved view, the address and the file of a work list',async()=>{
 const store=new Map();globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v))};const made=[];globalThis.URL.createObjectURL=()=>'blob:x';globalThis.URL.revokeObjectURL=()=>{};
 const views={all:120,overdue:3,week:4,not_started:50,in_progress:60,waiting:5,blocked:3,in_review:2};
 const m=mount('MANAGER',()=>({cards:[card(1)],total:120,offset:0,views}),{saveListLocation:x=>made.push(x)});
 const change=async(sel,v)=>{const s=m.doc.querySelector(sel);s.value=v;s.dispatchEvent(new m.doc.defaultView.Event('change',{bubbles:true}));await m.wait();};
 m.paint();await m.wait();assert.match(m.doc.querySelector('[data-lk=view][data-id=overdue]').textContent,/Overdue \(3\)/);assert.equal(m.doc.querySelector('[data-lk=save]'),null);
 await m.click('[data-lk=move][data-id="50"]');assert.equal(m.calls.at(-1).offset,50);
 await m.click('[data-lk=view][data-id=overdue]');assert.equal(m.calls.at(-1).view,'overdue');assert.equal(m.calls.at(-1).offset,0,'a new view starts at its first record');assert.equal(made.at(-1),'tasks|view:overdue');
 await change('[data-lk-pick=sort]','client');assert.equal(m.calls.at(-1).sort,'client');
 m.doc.querySelector('[name=search]').value='secret client';m.doc.querySelector('[data-wk-filters]').dispatchEvent(new m.doc.defaultView.Event('submit',{bubbles:true,cancelable:true}));await m.wait();assert.equal(m.calls.at(-1).search,'secret client');assert.doesNotMatch(made.at(-1),/secret/);
 await m.click('[data-lk=save]');await m.modals.at(-1).submit(new Map([['name','My late work']]));assert.doesNotMatch([...store.values()].join(),/secret/,'a saved view holds no search words');
 await m.click('[data-lk=view][data-id=all]');m.paint();await change('[data-lk-pick=saved]','My late work');assert.equal(m.calls.at(-1).view,'overdue');assert.equal(m.calls.at(-1).sort,'client');
 await m.click('[data-lk=export]');const sent=m.calls.filter(c=>c.export);assert.equal(sent.length,1);assert.equal(sent[0].view,'overdue');
 await m.click('[data-wk-tab="queue"]');assert.equal(m.calls.at(-1).view,'all','another list starts plain');
 delete globalThis.localStorage;
});
test('a link opens the list with its filters, and an unknown value falls back',async()=>{
 const m=mount('MANAGER',()=>({}),{readListLocation:()=>'tasks|view:overdue|sort:nonsense|size:7'});m.ui.setTab('team',true);m.paint();await m.wait();
 assert.equal(m.calls.at(-1).tab,'team');assert.equal(m.calls.at(-1).view,'overdue');assert.equal(m.calls.at(-1).sort,'due');assert.equal(m.calls.at(-1).size,50);
});
