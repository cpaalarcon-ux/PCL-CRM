import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {pageFrame,pageTabs} from '../staff-page-frame.mjs';
const css=fs.readFileSync(new URL('../staff-pilot.css',import.meta.url),'utf8');
test('the frame puts title, status, help, one main button, More and tabs in order, and escapes every word',()=>{
 const h=pageFrame({crumbs:[{label:'Clients',data:{'data-area':'clients'}},{label:'<b>x</b>'}],title:'Example & Co',status:'Draft',help:{steps:['Press <Add>'],note:'Nothing posts by itself.'},primary:{label:'+ New project',data:{'data-go':'1"2',onclick:'bad()'}},more:[{label:'Documents'}],alerts:[{tone:'bad',text:'Two returns are overdue'}],tabs:{tabs:[{code:'a',label:'Overview'},{code:'b',label:'Work',count:3}],active:'b'}});
 const at=s=>{const i=h.indexOf(s);assert.ok(i>=0,s);return i;};
 assert.ok(at('page-trail')<at('<h1>')&&at('<h1>')<at('page-help')&&at('page-help')<at('class="primary"')&&at('class="primary"')<at('page-more')&&at('page-more')<at('role="alert"')&&at('role="alert"')<at('role="tablist"'));
 assert.match(h,/Example &amp; Co/);assert.doesNotMatch(h,/<b>x|<Add>|onclick/);assert.match(h,/data-go="1&quot;2"/);assert.match(h,/tone-wait/);assert.equal((h.match(/class="primary"/g)||[]).length,1);
 assert.ok(!/overdue/.test(h.slice(at('page-help-body'),at('</details>'))),'an alert is never inside the closed instructions');
});
test('empty parts leave nothing behind, and one tab is no tab bar',()=>{
 const h=pageFrame({title:'Plain'});for(const c of ['page-trail','page-help','page-more','status-badge','role="alert"','tablist'])assert.ok(!h.includes(c),c);
 assert.equal(pageTabs({label:'x',tabs:[{code:'a',label:'A'}]}),'');assert.match(pageTabs({label:'x',tabs:[{code:'a',label:'A'},{code:'b',label:'B'}],active:'gone'}),/aria-selected="true"[^>]*data-page-tab="a"/);
});
test('the client and project strip no longer takes the dark site header colours',()=>{assert.match(css,/\.workspace-header\{background:transparent;color:var\(--text\)/);});
