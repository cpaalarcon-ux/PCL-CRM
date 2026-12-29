import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {readFile} from 'node:fs/promises';
import {pageFrame} from '../staff-page-frame.mjs';import {listFrame,listLabel,SECTION_FRONTS} from '../staff-section-front.mjs';import {markStuck} from '../staff-sticky-bar.mjs';
const require=createRequire(import.meta.url),{JSDOM}=require(require.resolve('jsdom',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const rd=f=>readFile(new URL('../'+f,import.meta.url),'utf8'),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

test('every list a front page links to has its own title, help icon and one level-one heading',()=>{
 for(const [view,front] of Object.entries(SECTION_FRONTS))for(const link of front.groups.flatMap(([,links])=>links).filter(x=>x.tab)){
  const d=new JSDOM(listFrame(view,link.tab,{esc})).window.document;
  assert.equal(d.querySelectorAll('h1').length,1);assert.equal(d.querySelector('h1').textContent,link.label,view+' '+link.tab);assert.ok(d.querySelector('.page-help'),view);
 }
 assert.equal(listLabel('finance','Payments / Advances'),'Payments','a sub-tab keeps the name of its list');assert.equal(listLabel('finance','Nothing'),'');
});
test('the frame draws ready-made buttons, a count and a title id, and escapes the title',()=>{
 const d=new JSDOM(pageFrame({title:'A <b>',titleId:'x',countHtml:'<span class="badge">3</span>',primaryHtml:'<button id="go">Go</button>',moreHtml:'<a href="/t">T</a>',noteHtml:'<i id="n"></i>'})).window.document;
 assert.equal(d.querySelector('h1#x').textContent,'A <b> 3');assert.ok(d.querySelector('.page-actions>#go'));assert.ok(d.querySelector('.page-more a'));assert.ok(d.querySelector('#n'));
 assert.equal(new JSDOM(pageFrame({title:'Part',heading:'h2'})).window.document.querySelectorAll('h1').length,0,'a part of a page is not a second page title');
});
test('the pinned bar repeats the client and project only after the page title has scrolled away',()=>{
 const d=new JSDOM('<div id="c"><div class="detail-return"></div></div>').window.document,root=d.querySelector('#c'),bar=root.firstElementChild,at=(el,top)=>{el.getBoundingClientRect=()=>({top,height:30});};
 at(root,120);at(bar,90);assert.equal(markStuck(root),false);
 at(root,-400);at(bar,83);assert.equal(markStuck(root),true);assert.ok(bar.classList.contains('stuck'));
 at(root,120);at(bar,120);assert.equal(markStuck(root),false,'on a phone the bar starts at the top of the page area');assert.ok(!bar.classList.contains('stuck'));
});
test('one trail and one Back: no page draws its own',async()=>{
 for(const f of ['staff-workspace-v6.mjs','staff-client-profile.mjs','staff-task-workspace.mjs','staff-audit.mjs'])assert.doesNotMatch(await rd(f),/workspace-breadcrumb|pageFrame\(\{crumbs/,f);
 const pilot=await rd('staff-pilot.mjs');
 assert.match(pilot,/swapContent\(detailReturn\(context\)\+workspaceContextBar\(route,context\)/,'Back comes before the Related links');
 assert.match(pilot,/page=list\|\|crumbLabels\[view\]/,'Workload is named after itself, not after People & Time');
 assert.match(pilot,/intern\?null:workspaceContext\(route,data\)/,'an Intern never sees a client or project name in the trail');
 assert.match(pilot,/paintCrumbs\(\);v6\.bind\(\)/,'the trail is drawn after the page has settled which list is open');
});
