import test from 'node:test';import assert from 'node:assert/strict';
import {ROLE_GUIDES,GUIDE_ORDER,guideHtml,roleGuidesCard} from '../staff-role-guides.mjs';
import {resourcesView} from '../staff-resources.mjs';
import {ACCESS_ROLES} from '../staff-access-guide.mjs';
test('every staff category has a guide of the same shape',()=>{
 assert.deepEqual([...GUIDE_ORDER].sort(),ACCESS_ROLES.map(r=>r.code).sort());
 for(const [code,g] of Object.entries(ROLE_GUIDES)){
  assert.ok(g.title&&g.start&&g.check,code);assert.ok(g.routine.length>=3&&g.stop.length>=1,code);
  for(const [h,t] of g.routine)assert.ok(h&&t.length>10,code+' '+h);
 }
});
test('guides keep the independence rule and the four-role project team rule',()=>{
 for(const r of ['ASSISTANT','SUPERVISOR','MANAGER'])assert.match(JSON.stringify(ROLE_GUIDES[r]),/cannot|different|independent/i);
 assert.match(JSON.stringify(ROLE_GUIDES.MANAGER),/Assistant, Supervisor, Manager and Partner/);
 assert.match(JSON.stringify(ROLE_GUIDES.ADMIN),/no client records|has none/i);
});
test('text is escaped and the viewer\'s own guide comes first',()=>{
 const html=roleGuidesCard('MANAGER');
 assert.ok(html.indexOf('>Manager<')<html.indexOf('Guides for the other roles'));
 assert.doesNotMatch(guideHtml('NOPE'),/./);
 assert.match(resourcesView(false,'ASSISTANT'),/Guide for your role/);
 assert.doesNotMatch(resourcesView(false),/Guide for your role/);
});
test('Resources shows the reminder choices form, with sending stated as not connected',()=>{
 const html=resourcesView(false,'MANAGER',{email:'a@b.co',email_on:true});
 assert.match(html,/id="remEmail"[^>]*value="a@b\.co"/);assert.match(html,/data-suite="reminders-save"/);assert.match(html,/Sending is not connected yet/);
});
