// Shared library screens: what each person is offered, what is sent, and that pages are only ever asked for one at a time.
import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {readFileSync,existsSync} from 'node:fs';
import {createLibraryUI} from '../staff-library.mjs';import {createLibraryPublishUI,drawPages} from '../staff-library-publish.mjs';
import {ACTION_RIGHTS} from '../staff-action-rights.mjs';import {areaForStaffAction} from '../supabase/functions/staff-workspace-v12/staff-access-control.mjs';import {reachable} from '../scripts/build-site.mjs';
const require=createRequire(import.meta.url),{JSDOM}=require(require.resolve('jsdom',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8'),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),pause=(n=5)=>new Promise(r=>setTimeout(r,n));
function setup(replies,role='MANAGER'){
 const doc=new JSDOM('<main></main><div id="editorBody"></div>').window.document,calls=[];let submit=null,after=null;globalThis.document=doc;globalThis.FormData=doc.defaultView.FormData;globalThis.createImageBitmap=async()=>({width:10,height:12});doc.defaultView.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){}});
 const field=(n,l,v='',t='text',x='')=>`<label>${esc(l)}<input name="${n}" type="${t}" value="${esc(v)}" ${x}></label>`,select=(n,l,items,v,blank='Choose…')=>`<label>${esc(l)}<select name="${n}"><option value="">${esc(blank)}</option>${items.map(i=>Array.isArray(i)?i:[i,i]).map(([k,t])=>`<option value="${esc(k)}"${k===v?' selected':''}>${esc(t)}</option>`).join('')}</select></label>`,body=()=>doc.querySelector('#editorBody');
 const ctx={$:s=>doc.querySelector(s),esc,data:()=>({me:{staff_id:'m',category_code:role}}),firm:()=>'',today:()=>'2026-12-30',firmName:()=>'FA',shortDate:v=>String(v||'').slice(0,10),badge:x=>`[${esc(x)}]`,empty:t=>`<p>${esc(t)}</p>`,notice(m){calls.push({notice:m});},field,select,
  form:(h,b)=>`<form id="editForm">${h}<button type="submit">${b}</button></form>`,modal:(title,html,send,then)=>{body().innerHTML=`<h2>${esc(title)}</h2>${html}`;submit=send;after=then;},request:async(p,o)=>{const plain=p instanceof doc.defaultView.FormData?{upload:Object.fromEntries(p)}:p;calls.push(plain);const r=replies[p.action];return typeof r==='function'?r(p,o):r||{};},
  page:{open:async()=>true,draw:(k,i,t,html,o)=>{doc.querySelector('main').innerHTML=(o.primaryHtml||'')+(o.moreHtml||'')+html;return doc.querySelector('main');}}};
 const tools={ctx,button:(a,l,id='',x='')=>`<button data-suite="${a}" data-id="${esc(id)}" ${x}>${esc(l)}</button>`,table:(h,rows)=>`<table>${rows.map(r=>`<tr>${r.map(c=>`<td>${c??''}</td>`).join('')}</tr>`).join('')}</table>`,area:(n,l,v='')=>`<label>${esc(l)}<textarea name="${n}">${esc(v)}</textarea></label>`,check:(n,l,y)=>`<label><input type="checkbox" name="${n}"${y?' checked':''}>${esc(l)}</label>`};
 const offers=()=>[...doc.querySelectorAll('main [data-suite]')].map(b=>b.dataset.suite);
 return {doc,main:()=>doc.querySelector('main'),body,calls,tools,offers,form:()=>doc.querySelector('#editForm'),send:async()=>{const r=await submit(new FormData(doc.querySelector('#editForm')));await after?.(r);return r;}};
}
const ver=x=>({version_id:'v1',title:'Leave <b>policy</b>',category:'Firm policies and procedures',classification:'Internal',version_label:'1.0',effective_on:'2026-12-01',review_on:'2027-12-01',status:'Published',uploaded_by:'z',page_count:2,pages_ready:2,revision:'4',audience:[{kind:'Firm',value:'f'}],...x});
const opened=(v,x={})=>({item:{item_id:'i1',firm_id:'f',owner_id:'z',state:'Active',revision:'2',owner:'Owner'},versions:[v],current_version_id:v.status==='Published'?v.version_id:null,may:{download:false,print:false},grants:[],manages:false,...x});

test('every library action has the documents area and a right, and the PDF reader’s files are published with the site',()=>{
 const covered=new Set(ACTION_RIGHTS.flatMap(r=>r.routes)),src=read('supabase/functions/staff-workspace-v12/library-actions.ts');
 for(const [,a] of src.matchAll(/'(library_(?!refused)[a-z_]+)'/g)){assert.ok(covered.has(a),a);assert.equal(areaForStaffAction(a),'documents',a);}
 const files=reachable();for(const f of ['staff-library.mjs','staff-library-publish.mjs','vendor/pdfjs-4.10.38/pdf.min.mjs','vendor/pdfjs-4.10.38/pdf.worker.min.mjs','vendor/pdfjs-4.10.38/standard_fonts/LiberationSans-Regular.ttf','vendor/pdfjs-4.10.38/LICENSE.txt'])assert.ok(files.includes(f)&&existsSync(new URL('../'+f,import.meta.url)),f);
});
test('a reader gets pages and nothing to copy; a permission adds only its own button',async()=>{
 const page=async p=>new Blob(['x']);let s=setup({library_open:opened(ver()),library_page:page},'ASSISTANT'),ui=createLibraryUI(s.tools);await ui.handle('slib-item','i1');await pause(30);
 assert.deepEqual(s.offers(),[]);assert.equal(s.doc.querySelectorAll('[data-library-pages] figure[data-state="ready"]').length,2);assert.deepEqual(s.calls.filter(c=>c.action==='library_page').map(c=>c.page_no),[1,2]);assert.ok(!s.main().innerHTML.includes('<a '));assert.equal(s.main().querySelector('img'),null);
 s=setup({library_open:opened(ver(),{may:{download:true,print:false}}),library_page:page},'ASSISTANT');await createLibraryUI(s.tools).handle('slib-item','i1');assert.deepEqual(s.offers(),['slib-download']);
 s=setup({library_open:opened(ver()),library_page:async()=>{throw Error('This publication is not available to your account.');}},'ASSISTANT');await createLibraryUI(s.tools).handle('slib-item','i1');await pause(30);assert.match(s.main().textContent,/Page 1: This publication is not available/);
});
test('the list offers adding only to Managers and Partners and escapes titles',async()=>{
 const list={total:1,rows:[{...ver(),item_id:'i1',firm_id:'f',owner:'O'}],waiting:2,view:'read',page:0,page_size:25,query:'',category:'',has_more:false};
 let s=setup({library_list:list});await createLibraryUI(s.tools).handle('slib-open');assert.ok(s.offers().includes('slib-new'));assert.match(s.main().textContent,/2 to review/);assert.ok(!s.main().innerHTML.includes('<b>policy'));
 s=setup({library_list:{...list,waiting:0}},'INTERN');await createLibraryUI(s.tools).handle('slib-open');assert.deepEqual(s.offers().filter(x=>x!=='slib-page'),['slib-item']);
});
test('a draft asks for its PDF first; the uploader cannot publish; a legal hold hides archive and withdraw',async()=>{
 const at=async(v,x,role)=>{const s=setup({library_open:opened(v,x),library_page:async()=>new Blob(['x'])},role);await createLibraryUI(s.tools).handle('slib-item','i1');return s.offers();};
 let o=await at(ver({status:'Draft',uploaded_by:'m',page_count:null,pages_ready:0}),{});assert.ok(o.includes('slib-file')&&!o.includes('slib-submit'));o=await at(ver({status:'Draft',uploaded_by:'m'}),{});assert.ok(o.includes('slib-submit'));
 o=await at(ver({status:'In review',uploaded_by:'m'}),{});assert.ok(!o.includes('slib-publish'));o=await at(ver({status:'In review'}),{});assert.ok(o.includes('slib-publish')&&o.includes('slib-return'));
 o=await at(ver(),{manages:true},'PARTNER');for(const x of ['slib-next','slib-hold','slib-withdraw','slib-archive','slib-readers','slib-grant'])assert.ok(o.includes(x),x);
 o=await at(ver(),{manages:true,item:{...opened(ver()).item,legal_hold:true}},'PARTNER');assert.ok(!o.includes('slib-withdraw')&&!o.includes('slib-archive'));o=await at(ver(),{manages:true});assert.ok(!o.includes('slib-hold')&&!o.includes('slib-grant'));
});
const desk=(s,v,x={})=>createLibraryPublishUI({...s.tools,time:String,again:async()=>{},go:async(...a)=>{s.calls.push({go:a});},current:()=>opened(v),version:()=>v,...x});
test('publishing shows the readers and sends the number that was shown',async()=>{
 const s=setup({library_recipients:{total:1,rows:[{full_name:'A <i>Reader</i>',category_code:'MANAGER'}]}},'PARTNER'),v=ver({status:'In review',uploaded_by:'m'});await desk(s,v).handle('slib-publish','v1');
 assert.match(s.body().textContent,/1 person can read this: A <i>Reader<\/i>/);assert.equal(s.form().elements.checked.required,true);s.form().elements.self_reason.value='No other Partner today';await s.send();const p=s.calls.at(-1);assert.deepEqual([p.action,p.readers,p.revision,p.self_reason],['library_publish',1,'4','No other Partner today']);
 const none=setup({library_recipients:{total:0,rows:[]}});await desk(none,ver({status:'In review'})).handle('slib-publish','v1');assert.equal(none.form().querySelector('button').disabled,true);
});
test('adding a document sends the chosen readers, and the PDF goes up before its pages',async()=>{
 const s=setup({library_options:{firms:[{firm_id:'f',firm_code:'FA',legal_name:'Firm A'}],people:[{staff_id:'m',staff_number:'PCL0001',full_name:'Me',category_code:'MANAGER',has_team:true}]},library_save:{item_id:'i1',version_id:'v1',revision:'1'}}),ui=desk(s,ver());await ui.handle('slib-new');
 const el=s.form().elements;el.title.value='New policy';el.category.value='Restricted internal publications';el.category.onchange();assert.equal(el.classification.value,'Confidential');for(const b of s.form().querySelectorAll('[name="aud"]'))if(['Firm|f','Team|m'].includes(b.value))b.checked=true;el.no_personal_records.checked=true;await s.send();
 const p=s.calls.findLast(c=>c.action==='library_save');assert.deepEqual(p.audience,[{kind:'Firm',value:'f'},{kind:'Team',value:'m'}]);assert.equal(p.no_personal_records,true);assert.ok(p.request_id&&!('aud' in p));await pause(40);assert.deepEqual(s.calls.at(-1).go,['i1','v1']);

 const order=[],up=setup({}),w=up.doc.defaultView;globalThis.File=w.File;up.tools.ctx.request=async f=>{order.push([f.get('part')||'pdf',f.get('page_no'),f.get('sha256')]);return {page_count:2,sha256:'abc'};};w.File.prototype.arrayBuffer=async()=>new ArrayBuffer(4);
 const u=createLibraryPublishUI({...up.tools,time:String,again:async()=>{},go:async()=>{},current:()=>opened(ver()),version:()=>ver({status:'Draft'}),draw:async(b,each)=>{for(const n of [1,2])await each(n,new w.Blob(['x']),2);}});await u.handle('slib-file','v1');
 const file=new w.File(['data'],'a.pdf',{type:'application/pdf'});const FD=globalThis.FormData;let first=true;globalThis.FormData=class extends FD{constructor(x){super(x);if(first&&x){first=false;this.set('file',file);}}};
 try{await up.send();}finally{globalThis.FormData=FD;}
 assert.deepEqual(order,[['pdf',null,null],['page','1','abc'],['page','2','abc']]);
});
test('pages are drawn without running code from the PDF',async()=>{
 let options=null;const got=[],doc={createElement:()=>({getContext:()=>({}),toBlob(ok){ok('png'+this.width+'x'+this.height);}})};
 await drawPages(new Uint8Array(4),async(n,b,t)=>got.push([n,b,t]),{doc,base:'https://nexus.example.com/staff-library-publish.mjs',load:async()=>({GlobalWorkerOptions:{},getDocument:o=>{options=o;return {destroy:async()=>{},promise:Promise.resolve({numPages:1,getPage:async()=>({getViewport:({scale})=>({width:600*scale,height:800*scale}),render:()=>({promise:Promise.resolve()}),cleanup(){}})})};}})});
 assert.equal(options.isEvalSupported,false);assert.equal(options.enableXfa,false);assert.match(options.standardFontDataUrl,/^https:\/\/nexus\.example\.com\/vendor\//);assert.deepEqual(got,[[1,'png1190x1586',1]]);
});
