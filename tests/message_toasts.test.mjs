import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {snippetOf,toastItems,shouldToast,shouldDesktop,loadPrefs,savePrefs,SNIPPET_LENGTH} from '../staff-messenger-alerts.mjs';
import {createToasts} from '../staff-toasts.mjs';
const require=createRequire(import.meta.url);
const {JSDOM}=require(require.resolve('jsdom',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const ch=(id,o={})=>({channel_id:id,display_title:'Chat '+id,last_author_name:'Grace Wanjiru',last_body:'Please review the KRA notice',unread:1,unread_mentions:0,...o});
const P=(o={})=>({sound:true,muted:{},toasts:true,desktop:false,...o});

test('the pop-up shows the sender, the chat and a short snippet of the message',()=>{
 assert.deepEqual(toastItems([ch('a')],P()),[{channelId:'a',title:'Chat a',sender:'Grace Wanjiru',snippet:'Please review the KRA notice',mention:false}]);
 assert.equal(snippetOf('  line one\n\n  line   two  '),'line one line two');
 const long=snippetOf('x'.repeat(300));assert.equal(long.length,SNIPPET_LENGTH);assert.ok(long.endsWith('…'));
 assert.equal(snippetOf('',true),'Sent a file');assert.equal(snippetOf(''),'New message');
 assert.equal(toastItems([ch('a',{last_body:'',last_has_file:true})],P())[0].snippet,'Sent a file');
});

test('a muted chat stays quiet unless I was mentioned, and no more than three cards are kept, newest first',()=>{
 assert.deepEqual(toastItems([ch('a')],P({muted:{a:true}})),[]);
 assert.equal(toastItems([ch('a',{unread_mentions:1})],P({muted:{a:true}}))[0].mention,true);
 const many=['a','b','c','d','e'].map(id=>ch(id));
 assert.deepEqual(toastItems(many,P()).map(i=>i.channelId),['e','d','c']);
});

test('pop-ups follow the person\'s choice; desktop alerts need permission and a background tab',()=>{
 assert.equal(shouldToast(P(),{panelOpen:false}),true);assert.equal(shouldToast(P(),{panelOpen:true}),false);assert.equal(shouldToast(P({toasts:false}),{panelOpen:false}),false);
 assert.equal(shouldDesktop(P({desktop:true}),{permission:'granted',hidden:true}),true);
 assert.equal(shouldDesktop(P({desktop:true}),{permission:'granted',hidden:false}),false,'a visible tab gets the card, not a system alert');
 assert.equal(shouldDesktop(P({desktop:true}),{permission:'default',hidden:true}),false);
 assert.equal(shouldDesktop(P({desktop:false}),{permission:'granted',hidden:true}),false);
 const m=new Map(),s={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};
 assert.equal(loadPrefs(s).toasts,true);assert.equal(loadPrefs(s).desktop,false);
 savePrefs({...loadPrefs(s),toasts:false,desktop:true},s);assert.equal(loadPrefs(s).toasts,false);assert.equal(loadPrefs(s).desktop,true);
});

function setup(extra={}){
 const dom=new JSDOM('<!doctype html><body></body>',{pretendToBeVisual:true,url:'https://pclnexus.com/staff'});
 const opened=[];const win=dom.window;Object.assign(win,extra);
 const toaster=createToasts({doc:win.document,win,onOpen:id=>opened.push(id),duration:30});
 return {dom,win,opened,toaster,doc:win.document};
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));

test('cards stack three at most, one per chat, and clicking opens that chat',()=>{
 const {doc,toaster,opened}=setup();
 toaster.show(toastItems([ch('a'),ch('b'),ch('c'),ch('d')],P(),{max:3}));
 assert.equal(doc.querySelectorAll('.messenger-toast').length,3);
 toaster.show(toastItems([ch('d',{last_body:'Second note'})],P()));
 assert.equal(doc.querySelectorAll('.messenger-toast').length,3,'a newer message from the same chat replaces its card');
 assert.match(doc.querySelector('.messenger-toast').textContent,/Second note/);
 doc.querySelector('[data-toast-chat="d"]').click();
 assert.deepEqual(opened,['d']);assert.equal(doc.querySelector('[data-toast-chat="d"]'),null,'the card closes once opened');
 const region=doc.querySelector('#messengerToasts');assert.equal(region.getAttribute('aria-live'),'polite');
 doc.querySelector('[data-toast-close]').click();assert.equal(doc.querySelectorAll('.messenger-toast').length,1);
 toaster.clear();assert.equal(toaster.count(),0);
});

test('a card fades away on its own, and stays while the pointer is on it',async()=>{
 const {doc,toaster,win}=setup();
 toaster.show(toastItems([ch('a')],P()));assert.equal(toaster.count(),1);
 const card=doc.querySelector('.messenger-toast');card.dispatchEvent(new win.Event('mouseenter'));await wait(80);assert.equal(toaster.count(),1,'paused while hovered');
 card.dispatchEvent(new win.Event('mouseleave'));await wait(80);assert.equal(toaster.count(),0);
});

test('message text is shown as text, never as markup',()=>{
 const {doc,toaster}=setup();
 toaster.show(toastItems([ch('a',{last_body:'<img src=x onerror=alert(1)>',last_author_name:'<b>Eve</b>'})],P()));
 assert.equal(doc.querySelector('.messenger-toast img'),null);assert.equal(doc.querySelector('.messenger-toast b').textContent,'<b>Eve</b>');
});

test('desktop notifications only fire when the browser has allowed them, and clicking one opens the chat',async()=>{
 const made=[];class N{constructor(t,o){this.t=t;this.o=o;made.push(this);}close(){this.closed=true;}}N.permission='granted';N.requestPermission=async()=>'granted';
 const {toaster,opened,win}=setup({Notification:N});win.focus=()=>{};
 assert.equal(toaster.desktop(toastItems([ch('a',{unread_mentions:1})],P())),1);
 assert.equal(made[0].t,'Grace Wanjiru mentioned you');assert.equal(made[0].o.tag,'pcl-chat-a');
 made[0].onclick();assert.deepEqual(opened,['a']);assert.equal(made[0].closed,true);
 N.permission='denied';assert.equal(toaster.desktop(toastItems([ch('b')],P())),0);
 N.permission='default';assert.equal(await toaster.requestDesktop(),'granted');N.permission='denied';assert.equal(await toaster.requestDesktop(),'denied');
 const none=setup();assert.equal(await none.toaster.requestDesktop(),'unsupported');assert.equal(none.toaster.desktop(toastItems([ch('a')],P())),0);
});

test('the Messenger wires the pop-ups, the two switches and the cache tokens',()=>{
 const m=fs.readFileSync(new URL('../staff-messenger.mjs',import.meta.url),'utf8');
 assert.match(m,/from '\.\/staff-toasts\.mjs\?v=/);assert.match(m,/data-msgr="toasts"/);assert.match(m,/data-msgr="desktop"/);assert.match(m,/aria-label="Sounds and alerts"/);
 assert.match(m,/toaster\.show\(items\)/);assert.match(m,/toaster\.desktop\(items\)/);assert.match(m,/requestDesktop\(\)/);
 assert.match(fs.readFileSync(new URL('../staff-global-messenger.mjs',import.meta.url),'utf8'),/staff-messenger\.mjs\?v=[^']*toast=1/);
 assert.match(fs.readFileSync(new URL('../staff-pilot-auth.js',import.meta.url),'utf8'),/toast=1/);
 assert.match(fs.readFileSync(new URL('../staff-pilot.css',import.meta.url),'utf8'),/\.messenger-toasts\{/);
});

