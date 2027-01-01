// Step 9 and the 10 Nov follow-up (build 2680): links appear only for built modules and only for the roles that can open them.
// KRA notices, Forensic files and Audit files sit under Engagements & Delivery; the menu groups open and close and remember it; Incoming review carries a count.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {NESTED_UNDER,nestedLink,MODULE_LINKS,NO_LINK_MODULES,SIDEBAR_SECTIONS,moduleLinks,readOpen,writeOpen,openForView,badgeView,badgeHtml,rollupBadge,NAV_STORE_KEY} from '../staff-nav.mjs';
const rd=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const me=c=>({category_code:c});
test('built modules get one link under their parent, for the right roles',()=>{
  assert.deepEqual(moduleLinks(me('PARTNER'),'audit').map(x=>x.key),[],'Forensic files stay hidden until the database says this person may see the entry');
  assert.deepEqual(moduleLinks(me('PARTNER'),'audit',()=>true,{forensic:true}).map(x=>x.key),['forensic']);
  assert.deepEqual(moduleLinks(me('ASSISTANT'),'audit',()=>true,{forensic:true}).map(x=>x.key),['forensic']);
  assert.deepEqual(moduleLinks(me('ASSISTANT'),'audit',()=>true,{forensic:false}).map(x=>x.key),[]);
  // Navigation step 2: KRA notices moved under Tax & Returns. 14 Dec 2026: the iTax internal codes register sits beside them.
  for(const r of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'])assert.deepEqual(moduleLinks(me(r),'tax').map(x=>x.key),['kra','taxplan','internalcodes'],r+' tax');
  for(const r of ['INTERN','ADMIN'])assert.deepEqual(moduleLinks(me(r),'tax'),[],r+' tax');
  assert.deepEqual(moduleLinks(me('INTERN'),'audit'),[]);
  assert.deepEqual(moduleLinks(me('ADMIN'),'audit'),[]);
  for(const r of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'])assert.deepEqual(moduleLinks(me(r),'projects'),[],'Projects & Tasks holds no module links: it is the project and task manager');
  // Communications: one link for leaders only. Documents: leaders also get Incoming review; Resources (build 2796, listed after Incoming review) is open to every role that has the Documents area.
  for(const r of ['PARTNER','MANAGER','SUPERVISOR']){assert.equal(moduleLinks(me(r),'communications').length,1,r+' communications');assert.deepEqual(moduleLinks(me(r),'documents').map(x=>x.key),['incoming','resources','library'],r+' documents');}
  for(const r of ['ASSISTANT','INTERN','ADMIN'])assert.deepEqual(moduleLinks(me(r),'communications'),[],r+' communications');
  for(const r of ['ASSISTANT','INTERN'])assert.deepEqual(moduleLinks(me(r),'documents').map(x=>x.key),['resources','library'],r+' documents');
  assert.deepEqual(moduleLinks(me('ADMIN'),'documents'),[],'ADMIN documents');
  assert.equal(moduleLinks(me('PARTNER'),'documents')[0].suite,'incoming-open');
  assert.equal(moduleLinks(me('PARTNER'),'communications')[0].suite,'incoming-timeline-pick');
  assert.equal(moduleLinks(me('PARTNER'),'tax')[0].suite,'kra-open');assert.equal(moduleLinks(me('PARTNER'),'audit',()=>true,{forensic:true})[0].suite,'forensic-open');
});
test('a link needs the area to be allowed',()=>{
  assert.deepEqual(moduleLinks(me('PARTNER'),'documents',a=>a!=='documents'),[]);
  assert.deepEqual(moduleLinks(me('PARTNER'),'audit',a=>a!=='audit',{forensic:true}).map(x=>x.key),[],'without the audit area a person does not see Forensic files');
  assert.deepEqual(moduleLinks(me('PARTNER'),'tax',a=>a!=='projects'),[],'KRA notices need the Projects area');
  assert.deepEqual(moduleLinks(me('PARTNER'),'audit',a=>a!=='projects',{forensic:true}).map(x=>x.key),['forensic']);
});
test('navigation step 3: Engagements & Delivery is gone; Forensic files sit under Audit & Assurance',()=>{
  assert.ok(!MODULE_LINKS.some(m=>m.parent==='engagements'));
  assert.deepEqual(MODULE_LINKS.filter(m=>m.parent==='audit').map(m=>m.key),['forensic']);
  assert.doesNotMatch(rd('staff-pilot.mjs'),/GROUP_ENGAGEMENTS\.title/);
  assert.ok(!MODULE_LINKS.some(m=>m.parent==='projects'),'nothing is filed under Projects & Tasks');
});
test('AUP has no list screen so no link; a module that is not built lists no roles',()=>{
  // Forensic files were not built at Step 9, so they had no link then. The forensic file is built now (see forensic_file_ui.test.mjs), so its link is checked there.
  // Anything that is not built must list no roles and so can never show a link.
  assert.deepEqual(NO_LINK_MODULES,['aup']);
  assert.ok(!MODULE_LINKS.some(m=>m.key==='aup'));
  assert.ok(!MODULE_LINKS.some(m=>!m.built&&m.roles.length),'an unbuilt module must not list roles');
});
test('every link points at an action its screen really handles',()=>{
  const kra=rd('staff-kra.mjs'),inc=rd('staff-incoming.mjs'),fo=rd('staff-forensic.mjs'),res=rd('staff-resources.mjs'),cmp=rd('staff-compliance.mjs'),codes=rd('staff-internal-codes.mjs'),lib=rd('staff-library.mjs')+rd('staff-tax-plan.mjs'),pay=rd('staff-firm-pay.mjs')+rd('staff-time-weeks.mjs');
  assert.match(kra,/action==='kra-open'/);
  assert.match(inc,/action==='incoming-open'/);
  assert.match(inc,/action==='incoming-timeline-pick'/);
  for(const m of MODULE_LINKS.filter(x=>x.built))assert.ok(kra.includes(`'${m.action}'`)||inc.includes(`'${m.action}'`)||fo.includes(`'${m.action}'`)||res.includes(`'${m.action}'`)||cmp.includes(`'${m.action}'`)||codes.includes(`'${m.action}'`)||lib.includes(`'${m.action}'`)||pay.includes(`'${m.action}'`),m.key);
});
test('the sidebar draws the links as sub-items that open the module, never as a page or a current page',()=>{
  const app=rd('staff-pilot.mjs');
  assert.match(app,/from '\.\/staff-nav\.mjs\?v=20261211-people-v1(?:&[^']+)?'/);
  assert.match(app,/parent\('projects',AREA_NAMES\.projects,'▣',modLinks\('projects'\)\)/);
  assert.match(app,/parent\('documents',AREA_NAMES\.documents,'▤',modLinks\('documents'\)\)/);
  assert.match(app,/parent\('communications',AREA_NAMES\.communications,'◉',modLinks\('communications'\)\)/);
  assert.match(app,/parent\('audit',AREA_NAMES\.audit,'✓',modLinks\('audit'\)\)/,'Forensic files is the link under Audit & Assurance');
  assert.match(app,/parent\('tax',AREA_NAMES\.tax,'%',modLinks\('tax'\)\)/,'KRA notices are the link under Tax & Returns');
  assert.match(app,/item\.suite\?`<button class="side-item side-sub side-module" type="button" data-suite="\$\{item\.suite\}"/);
  assert.match(rd('staff-pilot.html'),/data-build="2026-11-19\.2906"/);
});
test('navigation step 3: the sidebar follows the five approved headings in order',()=>{
  const app=rd('staff-pilot.mjs');
  assert.deepEqual(SIDEBAR_SECTIONS.map(x=>x[0]),['Clients','Work','Firm','Administration']);
  assert.deepEqual(Object.fromEntries(SIDEBAR_SECTIONS),{Clients:['leads','clients','documents','communications'],Work:['projects','tax','audit','work-accounting','work-payroll','work-advisory','work-corporate','work-specialist'],Firm:['finance','time','compliance'],Administration:['staff','firms']});
  assert.match(app,/const sections=SIDEBAR_SECTIONS;/);
  assert.match(app,/sideItems=\[\{view:'home',title:AREA_NAMES\.home,icon:'⌂',subs:\[\]\},lead,leaf\('clients'/);
  assert.match(app,/people=parent\('time',AREA_NAMES\.time,'◷',\[\.\.\.modLinks\('time'\),team\]\)/,'Pay and payroll and Workload are the sub-pages of People & Time');
});
test('the menu names come from the one list',()=>{
  const app=rd('staff-pilot.mjs'),nav=rd('staff-nav.mjs');
  for(const [k,t] of [['clients','Clients'],['projects','Projects & Tasks'],['time','People & Time'],['team','Workload'],['documents','Documents'],['communications','Communications'],['finance','Finance & Billing'],['staff','Staff & Access']]){assert.ok(nav.includes(`${k}:'${t}'`),t);assert.ok(app.includes('AREA_NAMES.'+k),k);}
});

// ---- Open and closed groups ----
const mem=()=>{const m=new Map();return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,v),dump:()=>m};};
test('groups start closed; the group holding the page opens by itself; the choice is remembered per person',()=>{
  const items=[{view:'home',subs:[]},{view:'clients',subs:[{view:'leads'}]},{view:'documents',subs:[{suite:'incoming-open'}]},{key:'engagements',view:'engagements',group:true,subs:[{view:'audit'}]}];
  const active=it=>it.view==='audit';
  assert.deepEqual([...openForView(new Set(),items,()=>false)],[],'nothing opens on Home');
  assert.deepEqual([...openForView(new Set(),items,active)],['engagements'],'viewing Audit files opens Engagements & Delivery');
  assert.deepEqual([...openForView(new Set(['documents']),items,active)].sort(),['documents','engagements'],'a group the person opened stays open');
  const st=mem();
  writeOpen(st,'staff-1',new Set(['documents']));
  assert.deepEqual([...readOpen(st,'staff-1')],['documents']);
  assert.deepEqual([...readOpen(st,'staff-2')],[],'another person on the same browser has their own menu');
  assert.ok([...st.dump().keys()].every(k=>k.startsWith(NAV_STORE_KEY+':')));
});
test('a blocked, empty or damaged store never breaks the menu',()=>{
  const bad={getItem(){throw new Error('blocked');},setItem(){throw new Error('blocked');}};
  assert.deepEqual([...readOpen(bad,'x')],[]);assert.doesNotThrow(()=>writeOpen(bad,'x',new Set(['a'])));
  for(const raw of ['{not json','{"a":1}','[1,2,{"x":1}]',''])assert.deepEqual([...readOpen({getItem:()=>raw},'x')],[],raw);
  assert.deepEqual([...readOpen({getItem:()=>JSON.stringify(['ok',5,'x'.repeat(80)])},'x')],['ok'],'only short text keys are kept');
  assert.deepEqual([...readOpen(null,'x')],[]);
});
test('the toggle is wired: a chevron for pages, the label for the group, state saved, focus kept',()=>{
  const app=rd('staff-pilot.mjs');
  assert.match(app,/class="side-chevron" type="button" data-nav-toggle="\$\{k\}" aria-expanded="\$\{open\}" aria-controls="side-sub-\$\{k\}"/);
  assert.match(app,/data-nav-toggle="\$\{k\}" aria-expanded="\$\{open\}" aria-controls="side-sub-\$\{k\}"><span class="side-icon"/,'the group label toggles itself');
  assert.match(app,/id="side-sub-\$\{k\}"\$\{open\?'':' hidden'\}/,'closed links are hidden, not just collapsed');
  assert.match(app,/if\(b\?\.dataset\.navToggle\)\{toggleNavGroup\(b\.dataset\.navToggle\);return;\}/);
  assert.match(app,/writeOpen\(globalThis\.localStorage,data\.me\.staff_id,navOpen\);nav\(\);/);
  assert.match(app,/\?\.focus\(\)/,'focus returns to the toggle after the menu repaints');
  assert.match(app,/navBadges=\{\};navOpenFor='';navBadgeAt=0;/,'signing out clears the count and the remembered menu');
});

// ---- Count badge ----
test('the badge hides at zero, caps at 99+, is grey, and red only when something is overdue',()=>{
  assert.equal(badgeView(0,0),null);assert.equal(badgeView(undefined,5),null);assert.equal(badgeView('x',1),null);assert.equal(badgeView(-4,0),null);
  assert.deepEqual(badgeView(7,0),{text:'7',overdue:false,label:'7 waiting'});
  assert.deepEqual(badgeView(99,0).text,'99');assert.equal(badgeView(100,0).text,'99+');assert.equal(badgeView(5000,2).text,'99+');
  assert.deepEqual(badgeView(12,3),{text:'12',overdue:true,label:'12 waiting, 3 overdue'});
  const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  assert.equal(badgeHtml(null,esc),'');
  assert.match(badgeHtml(badgeView(7,0),esc),/^<span class="nav-badge" role="img" aria-label="7 waiting"/);
  assert.match(badgeHtml(badgeView(7,1),esc),/^<span class="nav-badge overdue"/);
});
test('a closed group shows the total of the counts under it, so a waiting file is never hidden',()=>{
  const subs=[{badge:'incoming'},{title:'no badge'}];
  assert.deepEqual(rollupBadge(subs,{incoming:{waiting:4,overdue:0}}),badgeView(4,0));
  assert.equal(rollupBadge(subs,{incoming:{waiting:0,overdue:0}}),null);assert.equal(rollupBadge(subs,{}),null);assert.equal(rollupBadge([],{incoming:{waiting:3}}),null);
  const app=rd('staff-pilot.mjs');
  assert.match(app,/roll=open\?'':badgeHtml\(rollupBadge\(item\.subs,navBadges\),esc\)/,'the roll-up shows only while the group is closed');
});
test('the count comes from the database, only for people whose menu shows the link, and refreshes after a change',()=>{
  const app=rd('staff-pilot.mjs'),act=rd('supabase/functions/staff-workspace-v12/incoming-actions.ts');
  assert.match(app,/if\(!moduleLinks\(data\.me,'documents',canArea\)\.some\(x=>x\.badge==='incoming'\)\)return;/);
  assert.match(app,/request\(\{action:'incoming_badge'\}\)/);
  assert.match(app,/Date\.now\(\)-navBadgeAt<45000/,'at most one count request every 45 seconds unless something changed');
  assert.match(app,/incoming_\(accept\|archive\|kyc_approve\|choose_client\|set_handling\)/);
  assert.match(act,/'incoming_badge'\]/);assert.match(act,/erp_private\.incoming_badge\(\)/);
  assert.ok(MODULE_LINKS.find(m=>m.key==='incoming').badge==='incoming');
});

// ---- Phone drawer ----
test('under 768px the menu is a drawer opened by a hamburger, closed by the backdrop, a link or Escape',()=>{
  const html=rd('staff-pilot.html'),css=rd('staff-pilot.css'),app=rd('staff-pilot.mjs');
  assert.match(html,/<button id="navToggle" class="nav-hamburger" type="button" aria-label="Open the menu" aria-controls="workspaceSidebar" aria-expanded="false">/);
  assert.match(html,/<div id="navBackdrop" class="nav-backdrop" aria-hidden="true"><\/div><aside id="workspaceSidebar"/);
  assert.match(css,/@media\(max-width:768px\)\{\s*\.nav-hamburger\{display:inline-flex\}\s*\.workspace-sidebar\{position:fixed[^}]*visibility:hidden;transform:translateX\(-102%\)/);
  assert.match(css,/body\.nav-open \.workspace-sidebar\{visibility:visible;transform:none/);
  assert.match(css,/\.nav-hamburger\{display:none/,'the hamburger is hidden on wider screens');
  assert.match(css,/prefers-reduced-motion:reduce\)\{\.workspace-sidebar\{transition:none!important\}/);
  assert.match(app,/\$\('#navToggle'\)\?\.addEventListener\('click'/);assert.match(app,/\$\('#navBackdrop'\)\?\.addEventListener\('click',\(\)=>setNavDrawer\(false\)\)/);
  assert.match(app,/e\.key==='Escape'&&document\.body\.classList\.contains\('nav-open'\)/);
  assert.match(app,/if\(b&&b\.closest\('#sideNav'\)\)setNavDrawer\(false\)/);
  assert.match(app,/matchMedia\?\.\('\(min-width:769px\)'\)/,'widening the window closes the drawer');
});

// ---- Navigation step 1 (11 Dec 2026) ----
test('Compliance & Risk shows to every role even without the Communications area; Restricted reports still need the MLRO flag',()=>{
  for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']){
    const links=moduleLinks(me(role),'compliance',()=>false).map(l=>l.suite);
    assert.deepEqual(links,['compliance-open','concern-new'],role);
  }
  assert.deepEqual(moduleLinks(me('ASSISTANT'),'compliance',()=>false,{mlro:true}).map(l=>l.suite),['compliance-open','concern-new','sar-list']);
  assert.equal(moduleLinks(me('ASSISTANT'),'audit',()=>false).length,0,'other groups still follow the area rights');
});
test('Leads & Pipeline is its own item under Clients, so a person with Leads but not Clients still gets it',()=>{
  const app=rd('staff-pilot.mjs');
  assert.ok(SIDEBAR_SECTIONS[0][1].includes('leads'));
  assert.match(app,/subs:\[\]\},lead,leaf\('clients',AREA_NAMES\.clients,'▦'\)/);
});
test('page headings and breadcrumbs read the same name list as the sidebar',()=>{
  const app=rd('staff-pilot.mjs');
  assert.match(app,/const crumbLabels=\{\.\.\.Object\.fromEntries\(\[[^\]]+\]\.map\(k=>\[k,AREA_NAMES\[k\]\]\)\)/);
  assert.match(app,/view==='audit'\?AREA_NAMES\.audit:'My workspace'/);
  assert.doesNotMatch(app,/'Audit files'|'Audit & assurance'/);
});
test('Tax & Returns is listed under Projects & Tasks in both menus and keeps its own page',()=>{
 assert.deepEqual({...NESTED_UNDER},{tax:'projects'});
 assert.equal(nestedLink('tax','<a>x</a>'),'<div class="side-nested" data-under="projects"><a>x</a></div>');
 assert.equal(nestedLink('audit','<a>x</a>'),'<a>x</a>');assert.equal(nestedLink('tax',''),'');
 const work=SIDEBAR_SECTIONS.find(([t])=>t==='Work')[1];assert.equal(work.indexOf('tax'),work.indexOf('projects')+1,'it sits straight after its parent');
});
