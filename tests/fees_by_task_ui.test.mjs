// The Productivity page and the window of one task.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {JSDOM} from 'jsdom';
import {createProductivityUI,groupProjects,periods} from '../staff-productivity.mjs';
const rd=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const person=(o={})=>({staff_id:'a',name:'Esther · PCL0002',accepted:4,dated:4,on_time:3,first_pass:2,sent_back:1,hours:10,approved:8,expected:null,billable:9,non_billable:1,rework:1.5,attended:12,all_hours:10,leave_days:1,credited:36000,waiting:9000,cost:5000,...o});
const proj=(o={})=>({project_id:'p',project_name:'One <b>',client_id:'c',client:'Client',firm_id:'f',firm_code:'PCL',planned:true,tasks:1,invoiced:100,collected:60,accepted_value:85,credited:51,waiting:9,hours:2,cost:30,no_rate:0,...o});
const data=(o={})=>({from:'2027-01-01',to:'2027-01-31',partner:true,people:[person()],projects:[proj(),proj({project_id:'q',planned:false,credited:null,waiting:null,accepted_value:null,invoiced:50,collected:50})],months:[{month:'2027-01',tasks:4,hours:10,credited:51}],todo:[{task_id:'t1',task_name:'Capture',client:'Client',project_name:'One',who_name:'Esther · PCL0002',need:'Waiting for acceptance',state:'Waiting for acceptance',collected:9000}],todo_count:1,no_task:[],...o});
const TASK={task_id:'t1',task_name:'Capture',project_name:'One',status:'Completed',state:'Waiting for acceptance',lines:[{line_id:'l1',label:'Capture',share:60},{line_id:'l2',label:'Review',share:40}],line_id:'l1',line_chosen:false,people:[{staff_id:'a',name:'Esther · PCL0002',share:100}],team:[{staff_id:'a',name:'Esther · PCL0002'},{staff_id:'b',name:'Brian · PCL0003'}],mine:false,amounts:[],history:[]};
function page(read=data(),task=TASK){
 const dom=new JSDOM('<div id="host"></div><div id="body"></div>'),doc=dom.window.document,calls=[];let submit;globalThis.document=doc;
 const esc=v=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]),$=s=>doc.querySelector(s);
 const ctx={$,esc,shortDate:v=>v,badge:v=>`[${esc(v)}]`,firm:()=>'',request:async p=>{calls.push(p);return p.action==='productivity_read'?read:task;},modal:(t,h,s)=>{$('#body').innerHTML=h;submit=s;},
  select:(n,l,o,v='')=>`<label>${l}<select name="${n}">${o.map(([a,b])=>`<option value="${a}"${a===v?' selected':''}>${esc(b)}</option>`).join('')}</select></label>`,form:(b,s)=>`<form id="editForm">${b}<button>${s}</button></form>`};
 const ui=createProductivityUI({ctx,button:(a,l,i)=>`<button data-suite="${a}" data-id="${i}">${l}</button>`,money:n=>'KES '+Number(n)});$('#host').innerHTML=ui.html();
 const change=(el,v)=>{el.value=v;el.dispatchEvent(new dom.window.Event('change',{bubbles:true}));};
 return {$,ui,calls,change,text:()=>$('#productivityPage').textContent,submit:()=>submit(new dom.window.FormData($('#editForm')))};
}
test('periods and totals',()=>{
 const p=periods('2027-01-15');assert.deepEqual(p.previous.slice(1),['2026-12-01','2026-12-31']);assert.deepEqual(p.week.slice(1),['2027-01-11','2027-01-15']);assert.deepEqual(periods('2027-05-02').quarter.slice(1),['2027-04-01','2027-05-02']);assert.equal(periods('2027-03-09').previous[2],'2027-02-28');
 const [g]=groupProjects(data().projects,'client_id','client');assert.equal(g.invoiced,150);assert.equal(g.credited,51);assert.equal(g.unplanned,1);
});
test('the page says it is not pay, and shows staff, lists and what to settle',async()=>{
 const p=page();await p.ui.paint();assert.match(p.text(),/not pay/);assert.match(p.text(),/Esther · PCL0002/);assert.match(p.text(),/75%/);assert.match(p.text(),/none set/);assert.match(p.text(),/Cost of time/);assert.match(p.text(),/To settle \(1\)/);assert.ok(p.$('[data-suite="fee-task"][data-id="t1"]'));
 p.change(p.$('[name=view]'),'Projects');assert.match(p.text(),/No approved budget, so the fee is not shared/);assert.equal(p.$('#productivityPage td b'),null);p.change(p.$('[name=view]'),'Clients');assert.match(p.text(),/KES 150/);assert.equal(p.calls.length,1,'another view needs no new reading');
 p.change(p.$('[name=period]'),'before');await new Promise(r=>setTimeout(r));assert.equal(p.calls.length,2);
 const m=page(data({partner:false,people:[person({cost:null,attended:null})]}));await m.ui.paint();assert.doesNotMatch(m.$('table').textContent,/Cost of time/);assert.match(m.text(),/Only the clients you oversee/);
});
test('one task: accept, choose the part, or record who shared it',async()=>{
 const p=page();await p.ui.handle('fee-task','t1');assert.equal(p.$('[data-step=line]').hidden,true);await p.submit();assert.deepEqual(p.calls.at(-1),{action:'fee_task_check',task_id:'t1',result:'Accepted',note:''});
 p.change(p.$('[name=step]'),'people');assert.equal(p.$('[data-step=people]').hidden,false);p.change(p.$('[data-share=a]'),'70');assert.match(p.$('#shareTotal').textContent,/70%/);p.change(p.$('[data-share=b]'),'30');assert.match(p.$('#shareTotal').textContent,/total 100%/);
 await p.submit();assert.deepEqual(p.calls.at(-1).shares,[{staff_id:'a',share:70},{staff_id:'b',share:30}]);
 const own=page(data(),{...TASK,mine:true});await own.ui.handle('fee-task','t1');assert.equal(own.$('#editForm'),null);assert.match(own.$('#body').textContent,/different Manager or Partner/);
 const none=page(data(),{...TASK,line_id:null});await none.ui.handle('fee-task','t1');assert.equal(none.$('[name=step]').value,'line');
});
test('the page and its buttons have access rights',()=>{
 const suite=rd('staff-suite.mjs'),rights=rd('staff-action-rights.mjs');assert.match(suite,/'fee-task':'fee_task_read'/);for(const a of ['productivity_read','fee_task_read','fee_task_check','fee_task_line','fee_task_people'])assert.ok(rights.includes(`'${a}'`),a);
 assert.equal(rights,rd('supabase/functions/staff-workspace-v12/staff-action-rights.mjs'));
});
