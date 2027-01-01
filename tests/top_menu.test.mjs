import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {JSDOM} from 'jsdom';
import {topMenuHtml,paintTopMenu,bindTopMenu,closeTopMenu,clientStripHtml,staffNumberHtml,accountMenuHtml,readRail,writeRail,railButtonHtml} from '../staff-top-menu.mjs';
import {SIDEBAR_SECTIONS} from '../staff-nav.mjs';
const rd=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8'),esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const links=(...names)=>names.map(n=>({html:`<button type="button" data-view="${n}">${n}</button>`}));
const make=()=>{const {window}=new JSDOM('<nav id="topNav"></nav><main tabindex="-1">page</main>'),nav=window.document.querySelector('nav');bindTopMenu(nav);
 paintTopMenu(nav,topMenuHtml('<button type="button" class="top-item" data-view="home">Home</button>',[{title:'Clients',links:links('leads','clients'),current:true},{title:'Work',links:links('projects')},{title:'Firm',links:[]}],{esc}));
 return {window,nav,heads:[...nav.querySelectorAll('[data-top-menu]')],open:()=>[...nav.querySelectorAll('.top-list')].filter(l=>!l.hidden).length};};

test('a heading with nothing the person may open is left out, and one list is open at a time',()=>{
 const {window,heads,open}=make();
 assert.deepEqual(heads.map(b=>b.textContent.replace('▾','')),['Clients','Work']);assert.equal(open(),0);
 heads[0].click();assert.equal(open(),1);assert.equal(heads[0].getAttribute('aria-expanded'),'true');
 heads[1].click();assert.equal(open(),1);assert.equal(heads[0].getAttribute('aria-expanded'),'false');
 heads[1].click();assert.equal(open(),0,'the heading closes its own list');
 heads[0].click();window.document.querySelector('main').click();assert.equal(open(),0,'a press anywhere else closes it');
});
test('sliding to the next heading opens it, and pressing it then does not close it',()=>{
 const {window,heads,open}=make(),over=b=>{const e=new window.MouseEvent('pointerover',{bubbles:true});Object.defineProperty(e,'pointerType',{value:'mouse'});b.dispatchEvent(e);};
 over(heads[1]);assert.equal(open(),0,'nothing opens before a press');heads[0].click();over(heads[1]);assert.equal(heads[1].getAttribute('aria-expanded'),'true');
 heads[1].click();assert.equal(open(),1);heads[1].click();assert.equal(open(),0);
});
test('the keyboard reaches every link and Escape returns to the heading',()=>{
 const {window,nav,heads,open}=make(),doc=window.document,key=k=>doc.activeElement.dispatchEvent(new window.KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}));
 heads[0].focus();key('ArrowDown');assert.equal(doc.activeElement.dataset.view,'leads');key('ArrowDown');assert.equal(doc.activeElement.dataset.view,'clients');
 key('Escape');assert.equal(open(),0);assert.equal(doc.activeElement,heads[0]);
 key('ArrowRight');assert.equal(doc.activeElement,heads[1]);key('ArrowRight');assert.equal(doc.activeElement.dataset.view,'home');
 assert.equal(nav.querySelectorAll('[aria-current="true"]').length,1);
});
test('a count that arrives late does not close the open list',()=>{
 const {nav,heads,open}=make();heads[0].click();
 paintTopMenu(nav,topMenuHtml('',[{title:'Clients',links:links('leads','clients','documents')}],{esc}));
 assert.equal(open(),1);assert.equal(nav.querySelectorAll('.top-list button').length,3);closeTopMenu(nav);assert.equal(open(),0);
});
test('the client strip shows only what is recorded, as plain text',()=>{
 assert.equal(clientStripHtml(null,{esc}),'');
 assert.equal(clientStripHtml({company_name:'A <b> Ltd'},{esc}),'<span><b>Client:</b> A &lt;b&gt; Ltd</span>');
 assert.match(clientStripHtml({company_name:'X',kra_pin:'P000000001A',year_end_month:12,year_end_day:31},{esc}),/P000000001A.*31 December/);
});
test('both first page and full workspace draw the top menu from the approved headings, and interns get no client strip',()=>{
 assert.deepEqual(SIDEBAR_SECTIONS.map(s=>s[0]),['Clients','Work','Firm','Administration']);
 const app=rd('staff-pilot.mjs'),landing=rd('staff-pilot-landing.mjs');
 for(const code of [app,landing]){assert.match(code,/paintTopMenu\(\$\('#topNav'\)/);assert.match(code,/bindTopMenu\(\$\('#topNav'\)\)/);}
 assert.match(app,/category_code==='INTERN'\?null:workspaceContext/);
});

test('the staff number ends the top bar, and no page names the person signed in or their category',()=>{
 const me={full_name:'Asha Example',category_code:'ASSISTANT',login_id:'pcl0099'},html=topMenuHtml('',[{title:'Clients',links:links('clients')}],{esc,me});
 assert.match(html,/PCL0099<\/span>$/);assert.doesNotMatch(html,/Asha|Assistant/i);assert.equal(staffNumberHtml({},esc),'');
 for(const f of ['staff-pilot.mjs','staff-pilot-landing.mjs']){const t=rd(f);
  assert.match(t,/#account'\)\.innerHTML=`\$\{staffNumberHtml\((data\.)?me,esc\)\}\$\{accountMenuHtml\(/,f+' shows the number beside the account menu on a phone');
  assert.doesNotMatch(t,/roleLabel|homeIdentity|esc\((data\.)?me\.full_name\)/,f);}
 assert.doesNotMatch(rd('staff-pilot.html'),/roleLabel/);
});

test('one account menu holds installing and signing out, on the first page and in the workspace',()=>{
 const html=accountMenuHtml('id="logout"');assert.match(html,/<summary>Account<\/summary>/);assert.match(html,/data-install-app hidden>Install Nexus/);assert.match(html,/<button type="button" id="logout">Sign out/);
 for(const f of ['staff-pilot.mjs','staff-pilot-landing.mjs'])assert.equal((rd(f).match(/>Sign out</g)||[]).length,0,f+' has no second sign-out button');
});
test('the left menu folds, the choice is kept for each person, and a narrow window starts folded until they choose',()=>{
 const m=new Map(),st={getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,v)};
 assert.equal(readRail(st,'a'),false);assert.equal(readRail(st,'a',true),true);writeRail(st,'a',false);assert.equal(readRail(st,'a',true),false,'their own choice wins');writeRail(st,'a',true);assert.equal(readRail(st,'a'),true);assert.equal(readRail(st,'b'),false);
 assert.equal(readRail({getItem(){throw Error('blocked');}},'a'),false);assert.match(railButtonHtml(true),/aria-expanded="false"[^>]*aria-label="Open the left menu"/);assert.match(railButtonHtml(false),/aria-expanded="true"[^>]*aria-label="Fold the left menu"/);
});
