// The question at sign-in and the choice when leaving: what is asked, what is sent, and that one control serves both, before and after the notice.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {JSDOM} from 'jsdom';
import {createAttendancePrompt,dayHtml,length} from '../staff-attendance-prompt.mjs';
const rd=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8'),tick=()=>new Promise(r=>setTimeout(r,5));
const base=(o={})=>({ask:'start',late:false,late_after:'08:15',notice_read:false,notice:{body:'Fictional <b>notice</b>',retention_months:36},paused_task:null,away_since:null,clock_out:null,gap:null,...o});
const day={clock_in:'2027-01-04T05:05:00Z',clock_out:'2027-01-04T14:10:00Z',location:'Nairobi office',elapsed:545,away:45,breaks:0,attended:500,logged:450,gaps:[],segments:[{kind:'Work',started_at:'2027-01-04T05:05:00Z',ended_at:'2027-01-04T09:30:00Z'},{kind:'Away',started_at:'2027-01-04T09:30:00Z',ended_at:'2027-01-04T10:15:00Z'}]};
function page(answer=()=>({})){
 const dom=new JSDOM('<body></body>'),calls=[],D=dom.window.HTMLDialogElement.prototype;D.showModal=function(){this.open=true;};D.close=function(){this.open=false;};globalThis.document=dom.window.document;globalThis.FormData=dom.window.FormData;let out=0,changed=0;
 const ui=createAttendancePrompt({request:async p=>{calls.push(p);return answer(p);},changed:()=>{changed++;},signOut:()=>{out++;}});
 return {ui,calls,$:s=>document.querySelector('#attendancePrompt '+s),text:()=>document.querySelector('#attendancePrompt').textContent,get out(){return out;},get changed(){return changed;},
  press:async v=>{const b=document.querySelector(`#attendancePrompt button[value="${v}"]`);if(b.type==='button')b.click();else{const e=new dom.window.Event('submit',{cancelable:true,bubbles:true});Object.defineProperty(e,'submitter',{value:b});b.form.dispatchEvent(e);}await tick();}};
}
test('the day of the guide reads 9 h 05, 45 min away, 8 h 20, with 50 minutes on no task',()=>{
 assert.equal(length(545),'9 h 05 min');const h=dayHtml(day);for(const x of ['08:05','17:10','9 h 05 min','0 h 45 min','8 h 20 min','0 h 50 min'])assert.ok(h.includes(x),x);
});
test('the first sign-in asks for the place and, when late, the reason',async()=>{
 const p=page();assert.equal(p.ui.ask(null),false);assert.equal(p.ui.ask(base({ask:null})),false);assert.equal(p.ui.ask(base({late:true})),true);assert.equal(p.ui.ask(base()),false,'one question at a time');
 assert.equal(p.$('details b'),null);assert.match(p.text(),/after 08:15/);await p.press('start');assert.equal(p.calls.length,0);assert.match(p.$('[data-error]').textContent,/reason for starting late/);
 p.$('[name=reason]').value='Late bus';p.$('[name=location]').value='Client site';await p.press('start');assert.deepEqual(p.calls[0],{action:'presence_start',location:'Client site',reason:'Late bus',resume_task:false});assert.equal(p.changed,1);assert.equal(p.ui.isOpen(),false);
 p.ui.ask(base());await p.press('skip:Not starting work');assert.deepEqual(p.calls[1],{action:'presence_skip',reason:'Not starting work'});
});
test('coming back, and a session that timed out',async()=>{
 const p=page();p.ui.ask(base({ask:'return',away_since:'2027-01-04T09:30:00Z',paused_task:'VAT return'}));assert.match(p.text(),/stepped out at 12:30/);p.$('[name=resume]').value='yes';await p.press('back');assert.equal(p.calls[0].resume_task,true);
 p.ui.ask(base({ask:'gap',gap:{gap_id:'g',from_at:'2027-01-04T09:30:00Z',to_at:'2027-01-04T10:15:00Z'}}));assert.match(p.text(),/no activity from 12:30 to 13:15/);await p.press('away');assert.deepEqual(p.calls[1],{action:'presence_gap_answer',gap_id:'g',worked:false,note:''});
});
test('leaving: step out signs out, finishing shows the day first, and a refusal keeps the window open',async()=>{
 const p=page(x=>x.action==='presence_finish'?{day}:{});p.ui.leave();await p.press('close');assert.equal(p.out,0);p.ui.leave();await p.press('out');assert.equal(p.calls[0].action,'presence_step_out');assert.equal(p.out,1);
 p.ui.leave();await p.press('finish');assert.match(p.text(),/8 h 20 min/);assert.equal(p.out,1);p.$('form').onsubmit({preventDefault(){}});assert.equal(p.out,2);
 const q=page(()=>{throw Error('Not now');});q.ui.leave();await q.press('out');assert.equal(q.out,0);assert.match(q.text(),/Not now/);assert.equal(q.$('button').disabled,false);
});
test('Home and the workspace both use it, with one control in the header',()=>{
 const home=rd('staff-pilot-landing.mjs'),p=rd('staff-presence.mjs'),suite=rd('staff-suite.mjs');assert.match(home,/attendancePrompt\.ask\(r\.prompt\)/);assert.match(home,/attendancePrompt\.leave\(\)/);assert.match(home,/attendanceHub\(/);assert.match(p,/attendanceHub\(/);assert.doesNotMatch(suite+p,/'clock-in'|'clock-out'|data-suite="clock-in"/,'one place to start and finish');
 assert.doesNotMatch(p+rd('staff-attendance-prompt.mjs'),/setInterval\([^)]*mouse|getDisplayMedia|screenshot\(/);
});

test('a staff notice saved as one block shows each heading on its own line',async()=>{
 const {noticeText}=await import('../staff-attendance-prompt.mjs');
 assert.equal(noticeText('What is recorded: your day. Why: to plan. Who sees it: you. That is why: no more.'),'What is recorded: your day.\n\nWhy: to plan.\n\nWho sees it: you. That is why: no more.');
 assert.equal(noticeText('Why: a\nWho sees it: b Why: c'),'Why: a\nWho sees it: b Why: c');assert.equal(noticeText(null),'');
 const {text}=await import('../supabase/functions/staff-workspace-v12/validation.mjs');assert.equal(text('Why: a\n\nWho sees it: b',6000),'Why: a\n\nWho sees it: b','line breaks are kept when a notice is published');
});
