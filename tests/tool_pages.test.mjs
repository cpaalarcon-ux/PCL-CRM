// Tool pages (29 Dec 2026): screens that used to be pop-up windows have their own address, title and Back.
import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {readFileSync} from 'node:fs';
import {TOOL_PAGES,readToolPage,toolPageFor,toolPageHash,MODULE_LINKS,WORKSPACE_AREAS} from '../staff-nav.mjs?v=20261211-people-v1&codes=1&tp=1';
import {safeReturnHash,returnLabel} from '../staff-return-state.mjs?v=20261119-nav-v1';
import {createToolPages,windowPages,plainPlace} from '../staff-tool-pages.mjs?v=1';import {SECTION_FRONTS} from '../staff-section-front.mjs?v=20261228-v1';
const require=createRequire(import.meta.url),{JSDOM}=require(require.resolve('jsdom',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),pause=()=>new Promise(r=>setTimeout(r,5));

test('an address opens only a page of its own section, and a record page needs its record',()=>{
 assert.deepEqual(readToolPage('documents','incoming'),{page:'incoming',item:''});
 assert.equal(readToolPage('finance','incoming'),null);assert.equal(readToolPage('documents','nothing'),null);assert.equal(readToolPage('documents','constructor'),null);
 assert.equal(readToolPage('documents','incoming-file'),null);assert.equal(readToolPage('documents','incoming-file','"><img'),null);
 assert.deepEqual(readToolPage('documents','incoming-file','i1'),{page:'incoming-file',item:'i1'});
 assert.deepEqual(readToolPage('compliance',''),{page:'overview',item:''},'the plain Compliance address is its overview');
});
test('a page is linked only for a role and section that can open it',()=>{
 assert.equal(toolPageHash('incoming',{role:'PARTNER'}),'#view=documents&page=incoming');assert.equal(toolPageHash('incoming',{role:'ASSISTANT'}),'');
 assert.equal(toolPageHash('incoming',{role:'PARTNER',canOpen:v=>v!=='documents'}),'');
 assert.equal(toolPageHash('timeline',{role:'MANAGER',from:'documents'}),'#view=documents&page=timeline');
 assert.equal(toolPageHash('concern',{role:'INTERN'}),'#view=compliance&page=concern');
 for(const [key,p] of Object.entries(TOOL_PAGES)){
  for(const v of p.views)assert.ok(v==='compliance'||WORKSPACE_AREAS.some(a=>a.view===v),key);
  if(p.parent)assert.ok(TOOL_PAGES[p.parent]&&!TOOL_PAGES[p.parent].item,key+' goes back to a page');
 }
});
test('every menu link and front-page link opens a page, with the roles it always had',()=>{
 for(const m of MODULE_LINKS.filter(m=>m.built&&m.key!=='kra')){const key=toolPageFor('suite',m.action);assert.ok(key,m.title);assert.deepEqual([...TOOL_PAGES[key].roles].sort(),[...m.roles].sort(),m.title);}
 for(const [view,front] of Object.entries(SECTION_FRONTS))for(const link of front.groups.flatMap(g=>g[1])){assert.ok(link.tab||link.page||link.data||link.view||link.list,link.label);if(link.page)assert.ok(TOOL_PAGES[link.page].views.includes(view),link.label);}
});
test('Back leads to a page by name and refuses an address no page has',()=>{
 assert.equal(safeReturnHash('view=clients&page=onboarding'),'#view=clients&page=onboarding');assert.equal(returnLabel('view=clients&page=onboarding'),'Back to Onboarding queue');
 assert.ok(!/page=/.test(safeReturnHash('view=finance&page=onboarding')||''));
 assert.equal(plainPlace('#view=documents&page=incoming-file&item=i1&returnTo=view%3Dhome'),'#view=documents&page=incoming-file&item=i1');
});
function setup({role='PARTNER',route={view:'documents',page:'incoming',item:''}}={}){
 const doc=new JSDOM('<main id="content"></main>').window.document,main=doc.querySelector('main'),log={modal:[],moved:[],runs:[]};let act=async()=>{};
 const pages=createToolPages({esc,modal:(...a)=>log.modal.push(a),role:()=>role,route:()=>route,hash:()=>'#view='+route.view,canOpen:()=>true,move:async h=>{log.moved.push(h);},run:(...a)=>{log.runs.push(a);return act();},doc});
 return {doc,main,log,pages,go:r=>{route=r;},act:f=>{act=f;},shell:()=>{main.innerHTML=pages.shell(route);}};
}
test('a page is drawn once, escaped, and a refresh of the workspace does not read it again',async()=>{
 const t=setup();t.act(async()=>{assert.equal(await t.pages.open('incoming'),true);t.pages.draw('incoming','','A <b>','<p id="x">list</p>',{primaryHtml:'<button>Log</button>'});});
 t.shell();t.pages.paint();t.pages.paint();await pause();t.pages.paint();
 assert.deepEqual(t.log.runs,[['suite','incoming-open','']]);assert.equal(t.doc.querySelector('h1').textContent,'A <b>');assert.ok(t.doc.querySelector('#x'));assert.equal(t.pages.title(),'A <b>');assert.equal(t.log.modal.length,0);
});
test('opening from elsewhere changes the address, and a late answer is not drawn on another page',async()=>{
 const t=setup({route:{view:'home',page:''}});assert.equal(await t.pages.open('incoming-file','i1'),false);assert.deepEqual(t.log.moved,['#view=documents&page=incoming-file&item=i1']);
 t.go({view:'documents',page:'resources',item:''});t.shell();assert.equal(t.pages.draw('incoming','','Late','<i id="late"></i>'),null);assert.equal(t.doc.querySelector('#late'),null);assert.equal(t.log.modal.length,0);
});
test('a failed read is explained and can be tried again; a role without the page is told so',async()=>{
 const t=setup();let n=0;t.act(async()=>{if(!n++)throw Error('No <connection>');t.pages.draw('incoming','','Incoming review','ok');});
 t.shell();t.pages.paint();await pause();assert.match(t.main.textContent,/No <connection>/);t.doc.querySelector('[data-tool-retry]').click();await pause();assert.match(t.main.textContent,/ok/);
 const u=setup({role:'ASSISTANT'});u.shell();u.pages.paint();await pause();assert.match(u.main.textContent,/not available to your account/);assert.equal(u.log.runs.length,0,'nothing is read');
});
test('without a page the screen is still a window, and the workspace is wired to the pages',()=>{
 const seen=[];const w=windowPages((...a)=>seen.push(a));assert.equal(w.open('incoming'),true);w.draw('incoming','','T','<p>b</p>');assert.equal(seen[0][0],'T');
 const rd=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8'),pilot=rd('staff-pilot.mjs'),suite=rd('staff-suite.mjs');
 assert.match(pilot,/createSuiteUI\(\{page:toolPages,/);assert.match(pilot,/createImprovementUI\(\{page:toolPages,/);
 assert.doesNotMatch(suite,/modal\('Petty cash',/);assert.match(suite,/data-client-inbox/);assert.match(rd('staff-messenger.mjs'),/mountClientInbox/);
 assert.match(rd('staff-tool-pages.mjs'),/data-unfolded/,'the list is the page, so it is not folded away');
});
