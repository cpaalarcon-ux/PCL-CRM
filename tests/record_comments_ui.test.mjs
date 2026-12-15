import assert from 'node:assert/strict';
import test from 'node:test';
import {createRequire} from 'node:module';
import {commentsHtml,createRecordComments} from '../staff-record-comments.mjs';
const require=createRequire(import.meta.url);
const {JSDOM}=require(require.resolve('jsdom',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const flush=()=>new Promise(r=>setImmediate(r));
test('comments are escaped, interns see no form',()=>{
 const html=commentsHtml([{author_name:'Grace <A>',created_at:'2026-12-09T08:00:00Z',body:'<b>check</b>',mine:false}],{esc,shortDate:x=>x.slice(0,10),canAdd:false});
 assert.match(html,/Grace &lt;A&gt;/);assert.match(html,/&lt;b&gt;check/);assert.equal(/<form/.test(html),false);assert.match(html,/Interns can read/);
 assert.match(commentsHtml([],{esc,shortDate:x=>x,canAdd:true}),/No comments yet/);
});
test('posting a comment sends one request with a request id and reloads the thread',async t=>{
 const dom=new JSDOM('<div id="h"></div>');globalThis.crypto??={};const {document}=dom.window;t.after(()=>dom.window.close());
 const sent=[];let list=[];
 const request=async p=>{sent.push(p);if(p.action==='record_comment_add'){list=[{author_name:'Me',created_at:'2026-12-09T08:00:00Z',body:p.body,mine:true}];return {comment_id:'c1'};}return {comments:list};};
 const rc=createRecordComments({request,esc,shortDate:x=>x.slice(0,10),canAdd:()=>true});
 const host=document.querySelector('#h');await rc.mount(host,'journal','j1');
 assert.match(host.textContent,/No comments yet/);
 const f=host.querySelector('#recordCommentForm');f.elements.body.value='  Needs the invoice  ';
 f.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await flush();await flush();
 const add=sent.find(p=>p.action==='record_comment_add');
 assert.deepEqual([add.record_kind,add.record_id,add.body],['journal','j1','Needs the invoice']);assert.ok(add.request_id);
 assert.match(host.textContent,/Needs the invoice/);
});
