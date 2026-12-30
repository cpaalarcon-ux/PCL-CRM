import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {SECTION_FRONTS,frontGroups,isFront,hasFront,siblingTabs,sectionFront} from '../staff-section-front.mjs';
import {workspaceRoute} from '../staff-task-workspace.mjs';
import {tabsFor} from '../staff-access-screen.mjs';
const rd=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const front=h=>isFront(workspaceRoute(h),h,'PARTNER');
const tabs=v=>SECTION_FRONTS[v].groups.flatMap(([,links])=>links).map(x=>x.tab).filter(Boolean);
test('only the plain address of a section is its front page; saved links to a list, client or record open directly',()=>{
 assert.equal(front('#view=finance'),true);
 for(const h of ['#view=finance&tab=Invoices','#view=documents&scope=client.c1','#invoice=x','#document=x','#audit=x','#client=x','#view=projects','#view=home','#view=firms','#view=tax'])assert.equal(front(h),false,h);
 assert.equal(hasFront('time','INTERN'),false,'an Intern keeps the short page they have');
});
test('every link leads to a tab that exists, and every tab has a link',()=>{
 const suite=rd('staff-suite.mjs');
 const finance=[...suite.match(/const financeSections=\[(.*)\];/)[1].matchAll(/\['([^']+)','([^']+)'\]/g)];
 assert.deepEqual([...tabs('finance')].sort(),finance.map(m=>m[1]).sort());
 const links=SECTION_FRONTS.finance.groups.flatMap(([,l])=>l);
 for(const [,label,right] of finance)assert.equal(links.find(x=>x.tab===label).right,right,label+' needs the same right as its tab');
 assert.deepEqual([...tabs('staff')].sort(),tabsFor('PARTNER').map(t=>t.code).sort());
 assert.deepEqual([...tabs('communications')].sort(),['Client Correspondence','Client Inbox','Client Requests','Leads & Third Parties','Letters','My Follow-ups','Staff Support']);
 assert.deepEqual([...tabs('leads')].sort(),['Accepted','All','Archived','Contacted','Converted','Inbox','Lost','Negotiation','Proposal Sent','Scoping & KYC']);
});
test('a link is hidden when the right is restricted or the role does not have it',()=>{
 const has=(v,ctx,label)=>frontGroups(v,{role:'PARTNER',restricted:[],flags:{},...ctx}).flatMap(([,l])=>l).some(x=>x.label===label);
 assert.equal(has('finance',{},'Invoices'),true);assert.equal(has('finance',{restricted:['invoice.view']},'Invoices'),false);
 assert.equal(has('time',{role:'MANAGER'},'Leave approvals'),true);assert.equal(has('time',{role:'SUPERVISOR'},'Leave approvals'),false);
 assert.equal(has('clients',{role:'ASSISTANT'},'Onboarding queue'),false);
 assert.equal(has('audit',{},'Forensic files'),false);assert.equal(has('audit',{flags:{forensic:true}},'Forensic files'),true);
 assert.deepEqual(frontGroups('audit',{role:'PARTNER',restricted:[],flags:{}}).length,1,'an empty group is left out');
});
test('the page draws links with a help icon, and shows a count only when it is known',()=>{
 const draw=counts=>new JSDOM(sectionFront('documents',{title:'Documents',esc,role:'PARTNER',counts})).window.document;
 const doc=draw({incoming:{count:3,text:'3 waiting, 1 overdue',bad:true}});
 assert.equal(doc.querySelector('.page-help summary').getAttribute('aria-label'),'Instructions for Documents');
 assert.equal(doc.querySelector('a.front-link[href="#view=documents&page=incoming"] .badge.bad').textContent,'3 waiting, 1 overdue');
 assert.equal(draw({}).querySelector('.badge'),null);
 const link=doc.querySelector('a.front-link[href*="Import"]');
 assert.equal(new URLSearchParams(link.getAttribute('href').slice(1)).get('tab'),'Import Sources');
 const leads=new JSDOM(sectionFront('leads',{title:'Leads & Pipeline',esc,role:'PARTNER'})).window.document;
 assert.ok([...leads.querySelectorAll('a.front-link')].some(a=>new URLSearchParams(a.getAttribute('href').slice(1)).get('tab')==='Scoping & KYC'),'an ampersand in a tab name survives the address');
});
test('an open list shows only the tabs of its own group',()=>{
 assert.deepEqual(siblingTabs('finance','Invoices',['Dashboard','Invoices','Payments','Credit notes']),['Invoices','Credit notes']);
 assert.deepEqual(siblingTabs('finance','Unknown',['A','B']),['A','B']);
});
