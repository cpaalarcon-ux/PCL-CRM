// PCL Messenger push notifications in a real Chromium with the real service worker (staff-sw.js) and the real Messenger code.
// The server is mocked, and the push is handed to the service worker through the browser's DevTools protocol, because a
// test browser has no connection to Google's push service. What this checks, end to end in the browser:
//  1. Turning on "Desktop notifications" asks for permission, registers the service worker and sends the subscription,
//     with the server's public key as bytes.
//  2. While the person is in the Messenger, the page tells the server, so the server skips the push.
//  3. A push while the ERP is the window in front shows no system notification (the page's own pop-up and tone handle it).
//  4. A push with the ERP tab closed shows a system notification: sender, snippet, one per chat, PCL icon.
//  5. The click path brings the ERP tab forward and opens that chat.
const assert=require('node:assert/strict');
const http=require('node:http');
const {readFile}=require('node:fs/promises');
const path=require('node:path');
const {chromium}=require('playwright');

const root=path.resolve(__dirname,'..');
const CH='8f6f1f0e-2a3b-4c5d-8e9f-0a1b2c3d4e5f';
// A real P-256 public key (65 bytes, base64url), as the server would hand out. Only its shape matters here.
const PUBLIC_KEY='BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U';
const fixture=`<!doctype html><title>PCL Nexus</title><link rel="stylesheet" href="/staff-pilot.css"><div id="messenger"></div>
<script type="module">
 import {createMessenger} from '/staff-messenger.mjs';
 window.sent=[];window.opened=[];
 // The test browser cannot reach a real push service, so subscribing returns a stand-in subscription with the right shape.
 let current=null;
 PushManager.prototype.subscribe=async function(options){
  current={endpoint:'https://fcm.googleapis.com/fcm/send/test-browser',options,
   toJSON(){return {endpoint:this.endpoint,keys:{p256dh:'B'+'A'.repeat(86),auth:'A'.repeat(22)}};},
   unsubscribe:async()=>{current=null;return true;}};
  window.subscribeOptions={key:[...new Uint8Array(options.applicationServerKey)],userVisibleOnly:options.userVisibleOnly};
  return current;
 };
 PushManager.prototype.getSubscription=async function(){return current;};
 const channel={channel_id:'${CH}',kind:'Direct',display_title:'Grace Wanjiru',unread:0,last_sequence:1};
 const data={me:{staff_id:'me',category_code:'ASSISTANT'},tasks:[],documents:[]};
 const request=async p=>{
  window.sent.push(p);
  if(p.action==='discussion_push_config')return {enabled:true,public_key:'${PUBLIC_KEY}',subscriptions:0};
  if(p.action==='discussion_badge')return {unread:7};
   if(p.action==='discussion_list'){
    const rows=[channel,...Array.from({length:24},(_,i)=>({...channel,channel_id:'fixture-'+i,display_title:'Fictional chat '+i})),{...channel,channel_id:'fixture-last',display_title:'Final fictional conversation',unread:7}];
    const matches=rows.filter(c=>!p.q||c.display_title.toLowerCase().includes(p.q.toLowerCase())),offset=(p.page||0)*25;
    return {channels:matches.slice(offset,offset+25),page:p.page||0,page_size:25,has_more:matches.length>offset+25,unread:7};
   }
  if(p.action==='discussion_group_overview')return {groups:[]};
  if(p.action==='discussion_messages'){window.opened.push(p.channel_id);return {channel,messages:[{sequence:1,message_id:'m1',author_id:'grace',body:'Please review the KRA notice',created_at:'2026-12-11T10:00:00Z'}],has_older:false};}
  return {ok:true};
 };
 const messenger=createMessenger({data:()=>data,esc:v=>String(v??'').replace(/</g,'&lt;'),request,notice(m){window.lastNotice=m;},uploadMessenger(){},openTask(){}});
 messenger.start();
</script>`;
const files=/^\/(?:staff-[a-z-]+\.(?:mjs|css|js)|vendor\/supabase-discussion\.mjs|assets\/[a-z0-9-]+\.png)$/;
const server=http.createServer(async(req,res)=>{
 const route=new URL(req.url,'http://localhost').pathname;
 if(route==='/staff'){res.writeHead(200,{'Content-Type':'text/html'}).end(fixture);return;}
 if(route==='/other'){res.writeHead(200,{'Content-Type':'text/html'}).end('<title>Other site</title>');return;}
 if(!files.test(route)){res.writeHead(404).end();return;}
 const type=route.endsWith('.css')?'text/css':route.endsWith('.png')?'image/png':'application/javascript';
 try{res.writeHead(200,{'Content-Type':type}).end(await readFile(path.join(root,route)));}catch{res.writeHead(404).end();}
});
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));

async function main(){
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  // Use full Chromium in headless mode; the slimmer shell can block notifications in this test.
  browser=await chromium.launch({headless:true,...(process.env.PCL_BROWSER_EXECUTABLE?{executablePath:process.env.PCL_BROWSER_EXECUTABLE}:{channel:'chromium'})});
  const context=await browser.newContext({viewport:{width:1280,height:820}});
  await context.grantPermissions(['notifications'],{origin});
  const page=await context.newPage();
  const cdp=await context.newCDPSession(page);
  const registrations=new Map();
  cdp.on('ServiceWorker.workerRegistrationUpdated',e=>{for(const r of e.registrations)if(!r.isDeleted)registrations.set(r.scopeURL,r.registrationId);});
  await cdp.send('ServiceWorker.enable');
  await page.goto(origin+'/staff');
  assert.equal(await page.evaluate(()=>Notification.permission),'granted','Chromium must honor the test context notification permission');
  await page.waitForFunction(()=>window.sent.some(p=>p.action==='discussion_badge'));
   assert.equal(await page.evaluate(()=>window.sent.some(p=>p.action==='discussion_list')),false,'Home loads only the unread badge');

  // 1. Turn on desktop notifications from the Messenger's sound settings.
  await page.getByRole('button',{name:/PCL Messenger/}).click();
   await page.waitForFunction(()=>window.sent.some(p=>p.action==='discussion_list'));
   await page.locator('[data-msgr="chat-page"][data-id="next"]').waitFor();
   assert.equal(await page.locator('#messengerBadge').textContent(),'7','unread badge includes all pages');
   assert.equal(await page.locator('#messengerBody [data-msgr="open"]').count(),25,'first conversation page has 25 rows');
   await page.locator('[data-msgr="chat-page"][data-id="next"]').click();
   await page.getByText('Final fictional conversation',{exact:true}).waitFor();
   assert.equal(await page.locator('#messengerBody [data-msgr="open"]').count(),1);
   assert.equal(await page.locator('#messengerBadge').textContent(),'7','paging does not change global unread count');
   await page.locator('#messengerSearch').fill('Final fictional');
   await page.waitForFunction(()=>window.sent.some(p=>p.action==='discussion_list'&&p.q==='Final fictional'&&p.page===0));
   await page.getByText('Final fictional conversation',{exact:true}).waitFor();
   await page.locator('#messengerSearch').fill('');
   await page.locator('[data-msgr="chat-page"][data-id="next"]:enabled').waitFor();
  await page.getByRole('button',{name:/Sounds and alerts/}).click();
  const toggle=page.locator('[data-msgr="desktop"]');
  assert.match(await toggle.textContent(),/also when the ERP is closed/);
  await toggle.click();
  await page.waitForFunction(()=>window.sent.some(p=>p.action==='discussion_push_subscribe'));
  const sub=await page.evaluate(()=>window.sent.find(p=>p.action==='discussion_push_subscribe'));
  assert.equal(sub.endpoint,'https://fcm.googleapis.com/fcm/send/test-browser');
  assert.equal(sub.app_path,'/staff');
  const opts=await page.evaluate(()=>window.subscribeOptions);
  assert.equal(opts.userVisibleOnly,true);
  assert.equal(opts.key.length,65,'applicationServerKey is the 65-byte public key, not text');
  assert.equal(opts.key[0],4);
  assert.match(await page.evaluate(()=>window.lastNotice),/also when the ERP is closed/);
  await page.waitForFunction(()=>navigator.serviceWorker.controller||navigator.serviceWorker.getRegistration().then(r=>!!r?.active));
  for(let i=0;i<50&&!registrations.get(origin+'/');i++)await wait(100);
  const registrationId=registrations.get(origin+'/');
  assert.ok(registrationId,'the service worker is registered for the whole site');

  // 2. In the Messenger: the server is told, so it sends no push.
  await page.waitForFunction(()=>window.sent.some(p=>p.action==='discussion_push_focus'&&p.active===true));
  await page.getByRole('button',{name:'Return to ERP'}).click();
  await page.waitForFunction(()=>window.sent.some(p=>p.action==='discussion_push_focus'&&p.active===false));

  const notifications=()=>page.evaluate(async()=>(await (await navigator.serviceWorker.getRegistration()).getNotifications()).map(n=>({title:n.title,body:n.body,tag:n.tag,icon:n.icon,data:n.data})));
  const payload={title:'New message from Grace Wanjiru',body:'Please review the KRA notice',channel_id:CH,url:'/staff?chat='+CH,tag:'pcl-chat-'+CH,mention:false};
  // Pushes are delivered through a page of another site, so closing the ERP tab does not end the DevTools session.
  const other=await context.newPage();await other.goto(origin.replace('127.0.0.1','localhost')+'/other');
  const sender=await context.newCDPSession(other);await sender.send('ServiceWorker.enable');
  const push=()=>sender.send('ServiceWorker.deliverPushMessage',{origin:origin+'/',registrationId,data:JSON.stringify(payload)});

  // 3. The ERP is the window in front: no system notification; the page is told instead.
  await page.bringToFront();
  await page.evaluate(()=>{window.swMessages=[];navigator.serviceWorker.addEventListener('message',e=>window.swMessages.push(e.data));});
  const front=await page.evaluate(()=>document.hasFocus()&&document.visibilityState==='visible');
  await push();await wait(500);
  if(front){
   assert.deepEqual(await notifications(),[],'no system notification while the ERP is in front');
   assert.deepEqual(await page.evaluate(()=>window.swMessages),[{type:'pcl-push',channel_id:CH}]);
  }else console.log('note: this headless browser does not report the page as focused; the "ERP in front" case is covered by tests/messenger_push.test.mjs');

  // 4. The ERP tab is closed: a system notification appears.
  await page.close();
  const watcher=await context.newPage();await watcher.goto(origin+'/staff');await watcher.waitForFunction(()=>window.sent?.length>0);
  // A fresh ERP page is open again only to read the notification list; it is not focused while the push arrives.
  await other.bringToFront();
  await push();await wait(500);
  const shown=await watcher.evaluate(async()=>(await (await navigator.serviceWorker.getRegistration()).getNotifications()).map(n=>({title:n.title,body:n.body,tag:n.tag,icon:n.icon,data:n.data})));
  assert.equal(shown.length,1,'one system notification');
  assert.equal(shown[0].title,'New message from Grace Wanjiru');
  assert.equal(shown[0].body,'Please review the KRA notice');
  assert.equal(shown[0].tag,'pcl-chat-'+CH);
  assert.equal(shown[0].icon,origin+'/assets/pcl-nexus-icon-128.png');
  assert.deepEqual(shown[0].data,{url:'/staff?chat='+CH,channel_id:CH});
  await push();await wait(500);
  assert.equal((await watcher.evaluate(async()=>(await (await navigator.serviceWorker.getRegistration()).getNotifications()).length)),1,'a newer message in the same chat replaces the notification');

  // 5. The click path: the open ERP tab comes forward and opens that chat.
  const [worker]=context.serviceWorkers();assert.ok(worker,'service worker reachable');
  const result=await worker.evaluate(data=>self.pclOpenChat(data),shown[0].data);
  assert.equal(result,'tab');
  await watcher.waitForFunction(id=>window.opened.includes(id),CH);
  assert.equal(await watcher.locator('#messengerPanel').evaluate(d=>d.open),true,'the Messenger is open on that chat');
  console.log('Messenger push browser check passed: subscribe, focus signal, notification shown, one per chat, click opens the chat.');
 }finally{
  await browser?.close();
  server.close();
 }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
