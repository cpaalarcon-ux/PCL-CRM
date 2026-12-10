import assert from 'node:assert/strict';
import test from 'node:test';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {createMessenger} from '../staff-messenger.mjs';

const require=createRequire(import.meta.url);
const {JSDOM}=require(require.resolve('jsdom',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const now='2026-11-26T08:00:00Z';

async function harness(t,card){
 const dom=new JSDOM('<div id="messenger"></div>',{url:'https://pcl.example.test/',pretendToBeVisual:true});
 const {window}=dom,{document}=window;
 for(const key of ['window','document','localStorage'])globalThis[key]=key==='window'?window:window[key];
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 window.HTMLDialogElement.prototype.close=function(){this.open=false;};
 window.setInterval=()=>0;window.clearInterval=()=>{};
 globalThis.ResizeObserver=class{observe(){}disconnect(){}};globalThis.FormData=window.FormData;
 const chan={channel_id:'proj',kind:'Project',title:'Fictional project',unread:0};
 const messages=[{sequence:1,message_id:'m1',author_id:'prep',author_name:'Preparer',body:'Please review this adjustment journal ADJ-1.',created_at:now,reactions:[],shared_kind:'journal',shared_title:'Adjustment journal · ADJ-1',is_review_request:true,journal_card:card}];
 const calls=[],opened=[];
 const request=async p=>{calls.push(p);
  if(p.action==='discussion_list')return {channels:[chan]};
  if(p.action==='discussion_messages')return {channel:chan,messages,has_older:false,read_only:false,read_positions:[]};
  if(p.action==='discussion_shared_link')return {journal_id:card?.journal_id,project_id:card?.project_id,period_id:card?.period_id};
  return {};};
 const messenger=createMessenger({data:()=>({me:{staff_id:'me',category_code:'MANAGER'},tasks:[],documents:[]}),esc,request,notice(){},openProject:id=>opened.push(id)});
 messenger.start();
 t.after(()=>{messenger.stop();dom.window.close();delete globalThis.ResizeObserver;delete globalThis.FormData;});
 const $=s=>document.querySelector(s),click=async el=>{assert.ok(el);el.click();await flush();};
 await click($('#messengerButton'));
 await click($('[data-msgr="open"][data-id="proj"]'));
 return {$,click,window,document,calls,opened};
}
const card={journal_id:'j1',kind:'Adjustment',reference:'ADJ-1',status:'Submitted',revision:3,period_id:'p1',project_id:'pr1',can_review:true,mine:false};
test('a journal card shows live status and lets a different leader approve with a note',async t=>{
 const h=await harness(t,card);
 const el=h.$('.messenger-journal-card');assert.ok(el);
 assert.match(el.textContent,/Adjustment journal · ADJ-1/);assert.match(el.textContent,/Submitted/);assert.match(el.textContent,/Review requested/);
 await h.click(h.$('[data-msgr="journal-approve"]'));
 const dialog=h.document.querySelector('.followup-dialog');assert.ok(dialog,'a note is required before approving');
 dialog.querySelector('textarea').value='Checked against the invoice.';
 dialog.querySelector('form').dispatchEvent(new h.window.Event('submit',{bubbles:true,cancelable:true}));await flush();await flush();
 const r=h.calls.find(c=>c.action==='ledger_journal_review');
 assert.ok(r,'approval calls the existing review action');
 assert.deepEqual([r.project_id,r.period_id,r.journal_id,r.revision,r.status,r.review_note],['pr1','p1','j1',3,'Posted','Checked against the invoice.']);
});
test('the preparer sees no approve button, and Open goes to the project',async t=>{
 const h=await harness(t,{...card,can_review:false,mine:true});
 assert.equal(h.$('[data-msgr="journal-approve"]'),null);assert.equal(h.$('[data-msgr="journal-return"]'),null);
 assert.match(h.$('.messenger-journal-card').textContent,/different Manager or Partner/);
 await h.click(h.$('.messenger-journal-card [data-msgr="shared"]'));await flush();
 assert.deepEqual(h.opened,['pr1']);
});
test('a journal the reader cannot open shows no figures',async t=>{
 const h=await harness(t,null);
 assert.match(h.$('.messenger-record').textContent,/do not have access/);
});
