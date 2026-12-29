// Nexus as an installed app: the app description per environment, what the worker may keep, and the page's side of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {JSDOM} from 'jsdom';
import {build} from '../scripts/build-site.mjs';
import {installButtons,connectionNotice,OFFLINE_TEXT,ONLINE_TEXT,SW_URL} from '../staff-app.mjs';
import {SW_URL as PUSH_SW_URL} from '../staff-messenger-push.mjs';

const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8');
const outs={production:`dist-app-p-${process.pid}`,staging:`dist-app-s-${process.pid}`};
const commit='c'.repeat(40);
for(const env of Object.keys(outs))build({env,out:outs[env],commit});
test.after(()=>{for(const out of Object.values(outs))fs.rmSync(path.join(root,out),{recursive:true,force:true});});
const pngSize=file=>{const b=fs.readFileSync(file);return b.readUInt32BE(16)+'x'+b.readUInt32BE(20);};

for(const [env,start,name] of [['production','/staff','PCL Nexus'],['staging','/staff-pilot','PCL Nexus (Staging)']])
 test(`the ${env} app opens its own staff page and has every icon it names`,()=>{
  const dist=path.join(root,outs[env]),m=JSON.parse(fs.readFileSync(path.join(dist,'staff-app.webmanifest'),'utf8'));
  assert.equal(m.name,name);assert.equal(m.display,'standalone');
  for(const key of ['id','start_url','scope'])assert.equal(m[key],start);
  assert.ok(fs.existsSync(path.join(dist,start.slice(1)+'.html')),'the start page is published');
  for(const icon of m.icons)assert.equal(pngSize(path.join(dist,icon.src)),icon.sizes);
  assert.ok(m.icons.some(i=>i.purpose==='maskable')&&m.icons.some(i=>i.sizes==='192x192'));
  assert.match(fs.readFileSync(path.join(dist,start.slice(1)+'.html'),'utf8'),/<link rel="manifest" href="staff-app\.webmanifest">/);
  for(const f of ['staff-app.mjs','staff-sw.js','staff-offline.html','staff-offline.css','staff-offline.js'])assert.ok(fs.existsSync(path.join(dist,f)),f);
 });

test('the page and the Messenger register the same worker address in a build',()=>{
 assert.equal(SW_URL,PUSH_SW_URL);
 for(const f of ['staff-app.mjs','staff-messenger-push.mjs'])assert.match(fs.readFileSync(path.join(root,outs.production,f),'utf8'),new RegExp(`SW_URL='staff-sw\\.js\\?release=${commit}'`));
});

test('the worker may fetch from this site only, and stores only the offline screen',()=>{
 const block=rd('_headers').replace(/\r\n/g,'\n').split('\n\n').find(b=>b.startsWith('/staff-sw.js\n'));
 assert.match(block,/default-src 'none'; img-src 'self'; connect-src 'self'$/m);
 const sw=rd('staff-sw.js');
 assert.equal(sw.match(/cache\.put\(/g).length,1,'one place writes to the cache');
 assert.doesNotMatch(sw,/addAll|supabase/i);
 assert.match(sw,/const OFFLINE_FILES = \[OFFLINE_PAGE, '\/staff-offline\.css', '\/staff-offline\.js', '\/assets\/pcl-nexus-app-192\.png'\];/);
 assert.ok(!/pcl-nexus-cache-/.test(sw),'the legacy cache clean-up must not delete the offline screen');
});

const page=()=>new JSDOM('<button data-install-app hidden></button><button data-install-app hidden></button><dialog id="editor"></dialog>',{url:'https://example.test/staff'}).window;
test('install buttons show only when the browser offers it, and one offer is used once',async()=>{
 const win=page(),buttons=[...win.document.querySelectorAll('[data-install-app]')];installButtons(win);
 assert.ok(buttons.every(b=>b.hidden));
 let prompts=0;const offer=new win.Event('beforeinstallprompt',{cancelable:true});offer.prompt=async()=>{prompts++;};
 win.dispatchEvent(offer);
 assert.equal(offer.defaultPrevented,true,'the browser does not interrupt with its own bar');
 assert.ok(buttons.every(b=>!b.hidden));
 buttons[1].click();buttons[0].click();
 assert.equal(prompts,1);assert.ok(buttons.every(b=>b.hidden));
});

test('the connection notice appears offline, follows an open form, and says when the connection is back',()=>{
 const win=page(),doc=win.document;connectionNotice(win);
 win.dispatchEvent(new win.Event('online'));
 assert.equal(doc.querySelector('#connectionBar'),null,'nothing is said when nothing was lost');
 doc.querySelector('#editor').setAttribute('open','');
 win.dispatchEvent(new win.Event('offline'));
 const bar=doc.querySelector('#connectionBar');
 assert.equal(bar.textContent,OFFLINE_TEXT);assert.equal(bar.parentElement.id,'editor');assert.equal(bar.getAttribute('role'),'status');
 win.dispatchEvent(new win.Event('online'));
 assert.equal(bar.textContent,ONLINE_TEXT);
 win.close();
});
