// Every button names what it does in a data-… attribute, and one part of the code acts on that name. This test reads both sides, so a button
// whose name nothing acts on (it looks alive and does nothing) fails here before it reaches staff. A link to a page must lead to a page that exists.
import {workGroup} from '../staff-work-groups.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {SECTION_FRONTS} from '../staff-section-front.mjs';
import {TOOL_PAGES,MODULE_LINKS,WORKSPACE_AREAS} from '../staff-nav.mjs';
const root=new URL('../',import.meta.url),files=fs.readdirSync(root).filter(f=>/^staff-.*\.mjs$/.test(f)||f==='staff-pilot.html');
const code=files.map(f=>fs.readFileSync(new URL(f,root),'utf8')).join('\n');
const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),camel=s=>s.replace(/-([a-z])/g,(_,c)=>c.toUpperCase());

test('every button attribute is read by some part of the page',()=>{
 const names=new Set([...code.matchAll(/<button[^>]*?\sdata-([a-z][a-z0-9-]*)/g)].map(m=>m[1])),dead=[];
 names.delete('tools-go');// The Search window finds this button by its place, not its name (staff-tools.mjs).
 for(const name of names){
  if(!new RegExp(`dataset\\??\\.${camel(name)}\\b|\\[data-${escape(name)}[\\]=*^$~|]|['"]data-${escape(name)}['"]`).test(code))dead.push('data-'+name);
 }
 assert.deepEqual(dead,[]);
});

test('every action a button names is one the page acts on',()=>{
 const dead=[];
 for(const attr of ['suite','v3','v6','tools','team','pages','sched','ppe','wht','whtvat','rm','kg-act','bulk','glance','roll','tl','sc','practice','packx','run-go','view','accept','letter','master','aml','ledger','acct','month','vr','policy']){
  const drawn=new Set([...code.matchAll(new RegExp(`data-${attr}="([a-z][a-z0-9-]*)"`,'g'))].map(m=>m[1]));
  for(const value of drawn){
   const elsewhere=code.replaceAll(`data-${attr}="${value}"`,m=>' '.repeat(m.length));
   const selector=new RegExp(`\\[data-${attr}="${escape(value)}"\\]`).test(code);
   if(!selector&&!new RegExp(`['"\`]${escape(value)}['"\`]|[\\s,{]${escape(value)}:|[?:]\\s*${escape(value)}\\b`).test(elsewhere))dead.push(`data-${attr}="${value}"`);
  }
 }
 // Two choices share one handler: anything that is not "sign" withdraws the sign-off (staff-policies.mjs).
 assert.deepEqual(dead.filter(x=>x!=='data-policy="revoke"'),[]);
});

test('every link on a section page and in the menu leads to a page that exists',()=>{
 for(const [view,{groups}] of Object.entries(SECTION_FRONTS)){
  assert.ok(WORKSPACE_AREAS.some(a=>a.view===view),view);
  for(const [,links] of groups)for(const link of links){
   assert.equal([link.tab,link.page,link.data,link.list].filter(Boolean).length,1,`${view}: ${link.label} opens exactly one thing`);
   if(link.page)assert.ok(TOOL_PAGES[link.page]?.views.includes(view),`${view}: ${link.label}`);
   if(link.list)assert.ok(workGroup(link.list),`${view}: ${link.label}`);
  }
 }
 for(const link of MODULE_LINKS)assert.ok(new RegExp(`['"]${escape(link.action)}['"]`).test(code),link.title);
 for(const [key,page] of Object.entries(TOOL_PAGES))if(page.parent)assert.ok(TOOL_PAGES[page.parent],`${key} goes back to a page that exists`);
});
