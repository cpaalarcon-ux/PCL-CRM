import test from 'node:test';import zlib from 'node:zlib';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {createLettersUI,letterStatusLabel,letterQrSvg,pngAtWidth,boxLines,QR_MM} from '../staff-letters.mjs';
import {STATUS,LABEL,codeFrom,detailRows,start} from '../verify.mjs';
import {ACTION_RIGHTS,defaultActionRights} from '../staff-action-rights.mjs';
import {areaForStaffAction} from '../supabase/functions/staff-workspace-v12/staff-access-control.mjs';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8'),esc=v=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
function screen(replies,role='PARTNER'){
 const data={me:{staff_id:'p',category_code:role},staff:[],firms:[{firm_id:'f',firm_code:'FA',legal_name:'Firm A'}],projects:[],suite:{contacts:[]}},page={html:'',modal:null},calls=[];
 const ctx={$:s=>s==='[data-official-letters]'?{}:null,esc,data:()=>data,firm:()=>'',today:()=>'2026-12-28',firmName:()=>'Firm A',shortDate:v=>String(v||'').slice(0,10),badge:x=>`[${esc(x)}]`,empty:t=>`<p>${t}</p>`,notice(){},form:(h,b)=>h+b,field:(n,l)=>l,select:(n,l,items=[])=>l+items.map(x=>`<option>${Array.isArray(x)?x[1]:x}</option>`).join(''),modal:(title,html)=>{page.modal={title,html};},render(){page.html=ui.view();},request:async p=>{calls.push(p);return replies[p.action];}};
 const ui=createLettersUI({ctx,button:(a,l,id='',x='')=>`<button data-suite="${a}" data-id="${esc(id)}" ${x}>${esc(l)}</button>`,area:(n,l)=>l,check:(n,l)=>l,table:(h,rows)=>rows.map(r=>r.join('|')).join('\n'),clientOptions:()=>[]});
 return {ui,page,calls};
}
const row={letter_id:'l1',reference:'FA/COR/2026/00001',version:1,firm_id:'f',recipient_kind:'Client',recipient_name:'<b>Example</b>',subject:'S',confidentiality:'Routine',letter_date:'2026-12-28',status:'Issued',self_reviewed:true};
const letter={...row,body:'Text',purpose:'P',prepared_by:'p',signatory_id:'p',verify_url:'https://x.example/verify#'+'a'.repeat(48)};
const opened=(l={},can={})=>({correspondence_open:{letter:{...letter,...l},files:[],dispatches:[],people:[{staff_id:'p',full_name:'Fictional Partner'}],reviewers:[],versions:[{}],checks:{total:0,mismatches:0},can:{send:[],...can}}});

test('the register shows counts, escapes names and marks a letter nobody else reviewed',async()=>{
 const s=screen({correspondence_list:{total:1,page:0,page_size:25,has_more:false,counts:{drafts:2},rows:[row]}});s.page.html=s.ui.view();assert.match(s.page.html,/Loading letters/);await s.ui.paint();
 assert.match(s.page.html,/Drafts \(2\)/);assert.ok(!s.page.html.includes('<b>Example</b>'));assert.match(s.page.html,/No second reviewer/);assert.match(s.page.html,/Letter permissions/);
 const a=screen({correspondence_list:{total:0,page:0,page_size:25,has_more:false,counts:{},rows:[]}},'ASSISTANT');a.ui.view();await a.ui.paint();assert.ok(!a.page.html.includes('Letter permissions'));
});
test('a letter offers only the steps the server allows, and the QR only before issue',async()=>{
 const s=screen(opened({status:'Draft'},{edit:true}));await s.ui.handle('olt-open','l1');assert.match(s.page.modal.html,/olt-submit/);assert.match(s.page.modal.html,/<svg/);assert.ok(!/olt-issue|olt-upload|olt-send/.test(s.page.modal.html));
 const i=screen(opened({status:'Issued',issued_at:'2026-12-28T10:00:00Z',issued_by:'p',final_file_id:'x',issued_sha256:'b'.repeat(64),retention_until:'2033-12-28'}));await i.ui.handle('olt-open','l1');assert.ok(!/<svg|olt-edit|olt-upload/.test(i.page.modal.html));assert.match(i.page.modal.html,/Download issued PDF/);
});
test('the upload screen says plainly that no antivirus runs',()=>assert.match(read('staff-letters.mjs'),/It does not run an antivirus/));
test('every letter action has an owner area and a right, and only Partners manage permissions',()=>{
 const actions=new Set([...read('supabase/functions/staff-workspace-v12/letters-actions.ts').matchAll(/case '(correspondence_\w+)'/g)].map(m=>m[1])),covered=new Set(ACTION_RIGHTS.flatMap(r=>r.routes));
 for(const a of actions){assert.ok(covered.has(a),a);assert.equal(areaForStaffAction(a),'communications',a);}
 for(const role of ['MANAGER','SUPERVISOR','ASSISTANT'])assert.ok(!defaultActionRights(role).includes('officialletter.grant'),role);for(const role of ['INTERN','ADMIN'])assert.ok(!defaultActionRights(role).some(c=>c.startsWith('officialletter.')),role);
 assert.equal(read('staff-action-rights.mjs'),read('supabase/functions/staff-workspace-v12/staff-action-rights.mjs'));
});
test('the public page knows every answer, reads only a well-formed code, and has nothing to show about the recipient or subject',()=>{
 for(const s of ['Issued','Superseded','Revoked','Cancelled','Draft','Unverified'])assert.ok(STATUS[s],s);
 assert.equal(codeFrom('#'+'A'.repeat(48)),'a'.repeat(48));assert.equal(codeFrom('#<script>'),'');
 assert.deepEqual(detailRows({status:'Issued',firm:'F',reference:'R',issued_on:'2026-12-28',version:1,subject:'secret',recipient_name:'secret'}).flat().includes('secret'),false);
 const page=read('verify.html'),code=read('verify.mjs');assert.ok(!/innerHTML/.test(code));assert.match(page,/not uploaded/);assert.ok(!/staff-/.test(page+code.replace(/staff-workspace-v12/g,'')));
 const headers=read('_headers').split('\n\n').find(b=>b.startsWith('/verify*'));assert.match(headers,/default-src 'none'/);assert.match(headers,/frame-ancestors 'none'/);assert.match(headers,/no-store/);
});
test('letter statuses read as plain words; the QR is an image of the address',()=>{assert.equal(letterStatusLabel('Revoked'),'Withdrawn');assert.match(letterQrSvg('https://x.example/verify#abc'),/^<svg/);});
test('a code and link are shown once, a failed sending never looks sent, and monitoring escapes names',async()=>{
 const issued=opened({status:'Issued',issued_at:'2026-12-28T10:00:00Z',issued_by:'p',final_file_id:'x',issued_sha256:'b'.repeat(64),retention_until:'2033-12-28'},{send:['Email']});
 issued.correspondence_open.dispatches=[{dispatch_id:'d1',channel:'Email',destination:'a@example.com',status:'Failed',problem:'Nothing was sent.',sent_on:'2026-12-28',sent_by:'p',sent_with:'Nexus',revision:1},{dispatch_id:'d2',channel:'Email',destination:'a@example.com',status:'Queued',created_at:'2026-12-28T10:00:00Z',sent_on:'2026-12-28',sent_by:'p',sent_with:'Nexus',revision:1},{dispatch_id:'d3',channel:'Email',destination:'a@example.com',status:'Accepted',sent_on:'2026-12-28',sent_by:'p',sent_with:'Nexus',revision:1}];
 const s=screen({...issued,correspondence_monitor:{from:'2026-12-22',to:'2026-12-28',staff:[{name:'<b>X</b>',overdue:2}],clients:[]},correspondence_channels:{channels:[],accounts:[],templates:{document:'Dear {{1}}',link:'Open {{4}}'}}});
 await s.ui.handle('olt-open','l1');const h=s.page.modal.html;assert.match(h,/\[Failed\]/);assert.match(h,/Nothing was sent/);assert.match(h,/\[Unknown\]/,'a sending with no answer after ten minutes is uncertain');assert.match(h,/\[Provider accepted\]/);assert.ok(!/\[Delivered\]/.test(h));
 await s.ui.handle('olt-monitor');assert.ok(!s.page.modal.html.includes('<b>X</b>'));assert.match(s.page.modal.html,/No client letters/);
 await s.ui.handle('olt-channels');assert.match(s.page.modal.html,/Dear \{\{1\}\}/);assert.equal(s.calls.at(-1).action,'correspondence_channels');
});
test('the next step is shown with its reason: no review before the letter can be read, and no dead end when sending is not allowed',async()=>{
 const blank=screen(opened({status:'Draft',body:''},{edit:true,draft:true}));await blank.ui.handle('olt-open','l1');let h=blank.page.modal.html;
 assert.match(h,/olt-draft-upload[^>]*primary/);assert.match(h,/data-suite="olt-submit"[^>]*disabled/);assert.match(h,/cannot go for review before that/);assert.match(h,/Copy reference/);assert.match(h,/olt-box/);
 const ready=screen(opened({status:'Draft'},{edit:true,draft:true}));await ready.ui.handle('olt-open','l1');assert.ok(!/data-suite="olt-submit"[^>]*disabled/.test(ready.page.modal.html));
 const waiting=opened({status:'Issued',issued_at:'2026-12-28T10:00:00Z',issued_by:'p',final_file_id:'x',issued_sha256:'b'.repeat(64),retention_until:'2033-12-28'});const s=screen(waiting);await s.ui.handle('olt-open','l1');assert.match(s.page.modal.html,/A Partner can allow it/);
 waiting.correspondence_open.can={send:['Hand delivery'],record:['Hand delivery']};waiting.correspondence_open.dispatches=[{dispatch_id:'d1',channel:'Courier',destination:'X',status:'Sent',sent_on:'2026-12-28',sent_by:'p',sent_with:'Staff',revision:1,proof_missing:true,proofs:[{file_id:'f1',file_name:'<i>a</i>.pdf',uploaded_at:'2026-12-28'}]}];
 const t=screen(waiting);await t.ui.handle('olt-open','l1');h=t.page.modal.html;assert.match(h,/Courier or post/);assert.match(h,/Proof of delivery missing/);assert.ok(!h.includes('<i>a</i>'));assert.ok(!h.includes('data-suite="olt-proof"'),'proof is attached only by who may record that channel');
});
test('the QR picture tells Word its size, 28 mm, and the box says what it is for without naming the recipient',()=>{
 const png=new Uint8Array(60);png.set([0,0,0,13,73,72,68,82],8);const out=pngAtWidth(png,588,QR_MM),v=new DataView(out.buffer);assert.equal(out.length,81);assert.equal(String.fromCharCode(...out.subarray(37,41)),'pHYs');assert.equal(v.getUint32(41),21000);assert.equal(v.getUint32(50),zlib.crc32(out.subarray(37,50)));
 const words=boxLines({reference:'FA/COR/2027/00001',verify_url:'https://x.example/verify#'+'a'.repeat(48),recipient_name:'secret',subject:'secret'}).flat().join(' ');assert.match(words,/FA\/COR\/2027\/00001/);assert.match(words,/x\.example\/verify/);assert.ok(!/secret|aaaa/.test(words));
});
test('the public page never says valid when the check could not be made, and keeps the status words apart',async()=>{
 const el=()=>({children:[],append(...x){this.children.push(...x);},replaceChildren(...x){this.children=x;},hidden:true}),run=async reply=>{const ids={},doc={getElementById:i=>ids[i]??=el(),createElement:el},was=globalThis.fetch;globalThis.fetch=reply;try{await start(doc,{hash:'#'+'a'.repeat(48)});}finally{globalThis.fetch=was;}return ids.result.children.map(x=>x.textContent||'').join(' | ');};
 const answer=(body,ok=true)=>async()=>({ok,json:async()=>body});
 for(const bad of [async()=>{throw Error('offline');},answer({error:'Too many checks.'},false),answer({}),answer({status:'Odd'})]){const t=await run(bad);assert.match(t,/temporarily unavailable/);assert.ok(!/valid issued/i.test(t));}
 assert.match(await run(answer({status:'Issued',reference:'R',firm:'F',issued_on:'2027-01-01'})),/Valid issued document/);assert.match(await run(answer({status:'Draft',reference:'R'})),/not officially issued/);assert.match(await run(answer({status:'Superseded',reference:'R'})),/superseded/);assert.match(await run(answer({status:'Cancelled',reference:'R'})),/never issued/);assert.match(await run(answer({status:'Unverified'})),/could not be verified/);
 assert.equal(LABEL.Revoked,'Withdrawn');
});
