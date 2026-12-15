// PCL Messenger push notifications: encryption and VAPID, the server queue and its rules, the browser subscription code and the
// service worker. No real push service is contacted; sends go to a recording fake.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import vm from 'node:vm';import {createRequire} from 'node:module';
import {b64urlEncode,b64urlDecode,encryptPayload,contentKeys,vapidHeader,sendPush,validEndpoint,checkVapidKeys} from '../supabase/functions/staff-workspace-v12/web-push.mjs';
import {pushPayload,dispatchPushes} from '../supabase/functions/staff-workspace-v12/push-dispatch.mjs';
import {createPush,keyBytes,quietSettings,subscriptionBody,pushSupported,iosNeedsHomeScreen,FOCUS_EVERY_MS} from '../staff-messenger-push.mjs';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const subtle=crypto.subtle;

async function vapidPair(){
 const pair=await subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 return {pair,publicKey:b64urlEncode(new Uint8Array(await subtle.exportKey('raw',pair.publicKey))),privateKey:(await subtle.exportKey('jwk',pair.privateKey)).d,subject:'mailto:it@example.com'};
}
// A browser: its own key pair and auth secret, and the decryption a browser does (RFC 8291).
async function browser(){
 const pair=await subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']),auth=crypto.getRandomValues(new Uint8Array(16));
 const uaPublic=new Uint8Array(await subtle.exportKey('raw',pair.publicKey));
 return {p256dh:b64urlEncode(uaPublic),auth:b64urlEncode(auth),async open(bytes){
  const salt=bytes.slice(0,16),rs=new DataView(bytes.buffer,bytes.byteOffset+16,4).getUint32(0),idlen=bytes[20],asPublic=bytes.slice(21,21+idlen),sealed=bytes.slice(21+idlen);
  assert.equal(rs,4096);assert.equal(idlen,65);
  const peer=await subtle.importKey('raw',asPublic,{name:'ECDH',namedCurve:'P-256'},false,[]);
  const ecdhSecret=new Uint8Array(await subtle.deriveBits({name:'ECDH',public:peer},pair.privateKey,256));
  const {cek,nonce}=await contentKeys({ecdhSecret,authSecret:auth,uaPublic,asPublic,salt});
  const plain=new Uint8Array(await subtle.decrypt({name:'AES-GCM',iv:nonce},await subtle.importKey('raw',cek,'AES-GCM',false,['decrypt']),sealed));
  assert.equal(plain.at(-1),2,'single record ends with the 0x02 delimiter');
  return new TextDecoder().decode(plain.slice(0,-1));
 }};
}

test('a push message is encrypted so only the staff member\'s browser can read it',async()=>{
 const b=await browser(),payload=JSON.stringify({title:'New message from Grace Wanjiru',body:'Please review the KRA notice'});
 const bytes=await encryptPayload(payload,b);
 assert.ok(!new TextDecoder().decode(bytes).includes('KRA'),'no plain text on the wire');
 assert.equal(await b.open(bytes),payload);
 const other=await browser();await assert.rejects(()=>other.open(bytes),'another browser cannot read it');
 await assert.rejects(()=>encryptPayload('x'.repeat(3001),b),/too long/);
});

test('the VAPID header is a valid ES256 token for the push service origin, valid for 12 hours',async()=>{
 const v=await vapidPair(),now=Date.UTC(2026,11,10,12),h=await vapidHeader('https://fcm.googleapis.com/fcm/send/abc',v,now);
 const [,token,k]=h.match(/^vapid t=([^,]+), k=(.+)$/);assert.equal(k,v.publicKey);
 const [head,body,sig]=token.split('.'),claims=JSON.parse(new TextDecoder().decode(b64urlDecode(body)));
 assert.deepEqual(claims,{aud:'https://fcm.googleapis.com',exp:now/1000+12*3600,sub:'mailto:it@example.com'});
 assert.ok(await subtle.verify({name:'ECDSA',hash:'SHA-256'},v.pair.publicKey,b64urlDecode(sig),new TextEncoder().encode(head+'.'+body)));
 await assert.rejects(()=>vapidHeader('https://fcm.googleapis.com/x',{...v,subject:'admin'}),/VAPID_SUBJECT/);
 assert.throws(()=>checkVapidKeys('abc',v.privateKey),/VAPID_PUBLIC_KEY/);
});

test('only the browsers\' own push services are accepted as addresses',()=>{
 for(const ok of ['https://fcm.googleapis.com/fcm/send/x','https://updates.push.services.mozilla.com/wpush/v2/x','https://web.push.apple.com/x','https://wns2-db5p.notify.windows.com/w/?token=x'])assert.equal(validEndpoint(ok),true,ok);
 for(const bad of ['http://fcm.googleapis.com/x','https://evil.example.com/x','https://fcm.googleapis.com.evil.com/x','https://localhost/x','https://169.254.169.254/x','https://user:pw@fcm.googleapis.com/x','https://fcm.googleapis.com:8443/x','x'.repeat(1001),null])assert.equal(validEndpoint(bad),false,String(bad));
});

test('send: headers, a per-chat topic, and a dropped subscription reported as gone',async()=>{
 const v=await vapidPair(),b=await browser(),calls=[];
 const fake=status=>async(url,init)=>{calls.push({url,init});return new Response(null,{status});};
 const r=await sendPush({endpoint:'https://fcm.googleapis.com/fcm/send/abc',...b},'{"title":"Hi"}',v,{fetchImpl:fake(201),topic:'0123456789abcdef0123456789abcdef'});
 assert.deepEqual(r,{ok:true,status:201,gone:false});
 const h=calls[0].init.headers;assert.equal(h['Content-Encoding'],'aes128gcm');assert.equal(h.TTL,'86400');assert.equal(h.Urgency,'high');assert.equal(h.Topic,'0123456789abcdef0123456789abcdef');assert.match(h.Authorization,/^vapid t=/);
 assert.equal(await b.open(calls[0].init.body),'{"title":"Hi"}');
 assert.equal((await sendPush({endpoint:'https://fcm.googleapis.com/x',...b},'{}',v,{fetchImpl:fake(410)})).gone,true);
 assert.equal((await sendPush({endpoint:'https://fcm.googleapis.com/x',...b},'{}',v,{fetchImpl:fake(404)})).gone,true);
 assert.deepEqual(await sendPush({endpoint:'https://fcm.googleapis.com/x',...b},'{}',v,{fetchImpl:fake(500)}),{ok:false,status:500,gone:false});
});

test('the notification text: sender, chat and a short snippet; clicking opens that chat',()=>{
 const ch='8f6f1f0e-2a3b-4c5d-8e9f-0a1b2c3d4e5f';
 assert.deepEqual(pushPayload({channel_id:ch,channel_kind:'Direct',sender_name:'Grace Wanjiru',body:'Please review   the KRA notice',app_path:'/staff'}),
  {title:'New message from Grace Wanjiru',body:'Please review the KRA notice',channel_id:ch,url:`/staff?chat=${ch}`,tag:`pcl-chat-${ch}`,mention:false});
 const g=pushPayload({channel_id:ch,channel_kind:'Group',channel_title:'Tax team',sender_name:'Grace',body:'x'.repeat(200),mentioned:true,app_path:'/staff-pilot.html'});
 assert.equal(g.title,'Grace mentioned you');assert.match(g.body,/^Tax team: x+…$/);assert.equal(g.body.length,'Tax team: '.length+90);assert.equal(g.url,`/staff-pilot.html?chat=${ch}`);
 assert.equal(pushPayload({channel_id:ch,channel_kind:'Direct',sender_name:'G',body:'',has_file:true,app_path:'//evil.com'}).body,'Sent a file');
 assert.equal(pushPayload({channel_id:ch,channel_kind:'Direct',sender_name:'G',body:'',app_path:'//evil.com'}).url,`/?chat=${ch}`,'an odd page path falls back to /');
});

test('dispatch sends each due row, records the result and never runs without keys',async()=>{
 const v=await vapidPair(),b=await browser(),ch=crypto.randomUUID(),recorded=[];
 const rows=[{subscription_id:'s1',endpoint:'https://fcm.googleapis.com/a',...b,channel_id:ch,channel_kind:'Direct',sender_name:'Grace',body:'Hi',app_path:'/staff'},
  {subscription_id:'s2',endpoint:'https://fcm.googleapis.com/b',...b,channel_id:ch,channel_kind:'Direct',sender_name:'Grace',body:'Hi',app_path:'/staff'},
  {subscription_id:'s3',endpoint:'https://fcm.googleapis.com/c',p256dh:'bad',auth:'bad',channel_id:ch,channel_kind:'Direct',sender_name:'Grace',body:'Hi',app_path:'/staff'}];
 const out=await dispatchPushes({vapid:v,take:async n=>{assert.equal(n,200);return rows;},record:async(...r)=>recorded.push(r),fetchImpl:async url=>new Response(null,{status:url.endsWith('/b')?410:201})});
 assert.deepEqual(out,{sent:1,failed:1,removed:1});
 assert.deepEqual(recorded.sort(),[['s1',true,false],['s2',false,true],['s3',false,false]]);
 let took=false;assert.deepEqual(await dispatchPushes({vapid:null,take:async()=>{took=true;return [];},record:async()=>{}}),{sent:0,failed:0,removed:0});assert.equal(took,false);
});

test('database: subscriptions are private to their owner, the queue skips writers, focus, mutes and Do Not Disturb',async t=>{
 const db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),actors={};t.after(()=>db.close());
 const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
 const as=async(role,fn)=>{const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}};
 const {discussionAction}=await import('../supabase/functions/staff-workspace-v12/discussion-actions.ts');
 const {pushAction}=await import('../supabase/functions/staff-workspace-v12/push-actions.ts');
 const v=await vapidPair(),cfg={publicKey:v.publicKey,privateKey:v.privateKey,subject:v.subject};
 const chat=(role,p)=>as(role,a=>discussionAction(tx,a,p)),pushAs=(role,p)=>as(role,a=>pushAction(tx,a,p,cfg));
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'PUSH','Fictional push firm')`;
 for(const role of ['PARTNER','MANAGER','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role,full_name:'Fictional '+role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${a.full_name},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 const b=await browser(),endpoint='https://fcm.googleapis.com/fcm/send/assistant-laptop';
 const dm=(await chat('MANAGER',{action:'discussion_open',kind:'Direct',staff_id:actors.ASSISTANT.staff_id})).channel.channel_id;
 const send=(role,body,extra={})=>chat(role,{action:'discussion_send',channel_id:dm,request_id:id(),body,...extra});
 const take=()=>tx`select * from erp_private.push_take(200)`,queued=async()=>(await tx`select count(*)::int n from erp_private.push_outbox`)[0].n;

 // No one has subscribed: nothing is queued.
 await send('MANAGER','Before anyone subscribed');assert.equal(await queued(),0);
 assert.deepEqual(await pushAs('ASSISTANT',{action:'discussion_push_config'}),{enabled:true,public_key:v.publicKey,subscriptions:0});
 await assert.rejects(()=>pushAs('ASSISTANT',{action:'discussion_push_subscribe',endpoint:'https://evil.example.com/x',p256dh:b.p256dh,auth:b.auth}),/not supported/);
 await assert.rejects(()=>pushAs('ASSISTANT',{action:'discussion_push_subscribe',endpoint,p256dh:'short',auth:b.auth}),/invalid push key/);
 await pushAs('ASSISTANT',{action:'discussion_push_subscribe',endpoint,p256dh:b.p256dh,auth:b.auth,app_path:'/staff',user_agent:'Chrome'});
 assert.equal((await pushAs('ASSISTANT',{action:'discussion_push_config'})).subscriptions,1);
 assert.equal((await as('MANAGER',()=>tx`select count(*)::int n from erp_private.push_subscriptions`))[0].n,0,'another person never sees my subscription');
 await assert.rejects(()=>as('ASSISTANT',()=>tx`select * from erp_private.push_outbox`),/permission denied/);
 await assert.rejects(()=>as('ASSISTANT',()=>tx`select * from erp_private.push_take(5)`),/permission denied/,'only the server sends');

 // A message to the subscriber is queued once; the writer gets nothing for their own message.
 await send('MANAGER','Please review the KRA notice');assert.equal(await queued(),1);
 await send('ASSISTANT','On it');assert.equal(await queued(),1,'my own message is not pushed to me');
 let rows=await take();assert.equal(rows.length,1);assert.equal(rows[0].endpoint,endpoint);assert.equal(rows[0].sender_name,'Fictional MANAGER');assert.equal(rows[0].body,'Please review the KRA notice');assert.equal(rows[0].channel_kind,'Direct');assert.equal(rows[0].app_path,'/staff');
 assert.equal(await queued(),0,'taking the queue empties it');

 // In the Messenger right now: no push. Leaving it (or the signal lapsing) brings pushes back.
 await pushAs('ASSISTANT',{action:'discussion_push_focus',active:true});
 await send('MANAGER','While you are reading');assert.equal((await take()).length,0);
 await pushAs('ASSISTANT',{action:'discussion_push_focus',active:false});
 await send('MANAGER','After you left');assert.equal((await take()).length,1);

 // Muted chat: quiet, unless I am mentioned. Do Not Disturb: quiet.
 await pushAs('ASSISTANT',{action:'discussion_push_prefs',endpoint,muted_channels:[dm],dnd_until:0});
 await send('MANAGER','Muted chat');assert.equal((await take()).length,0);
 await send('MANAGER','@Assistant please look',{mention_ids:[actors.ASSISTANT.staff_id]});rows=await take();assert.equal(rows.length,1);assert.equal(rows[0].mentioned,true);
 await pushAs('ASSISTANT',{action:'discussion_push_prefs',endpoint,muted_channels:[],dnd_until:Date.now()+3600000});
 await send('MANAGER','During Do Not Disturb');assert.equal((await take()).length,0);
 await pushAs('ASSISTANT',{action:'discussion_push_prefs',endpoint,muted_channels:[],dnd_until:0});

 // Old queue rows are dropped, not sent hours late.
 await send('MANAGER','Stale');await tx`update erp_private.push_outbox set created_at=now()-interval '2 hours'`;assert.equal((await take()).length,0);assert.equal(await queued(),0);

 // A shared computer: the same browser address moves to whoever subscribes next; failures and gone subscriptions are cleaned up.
 await pushAs('PARTNER',{action:'discussion_push_subscribe',endpoint,p256dh:b.p256dh,auth:b.auth});
 assert.equal((await pushAs('ASSISTANT',{action:'discussion_push_config'})).subscriptions,0);
 const [sub]=await tx`select subscription_id from erp_private.push_subscriptions where endpoint=${endpoint}`;
 await tx`select erp_private.push_result(${sub.subscription_id}::uuid,true,false)`;
 assert.ok((await tx`select last_sent_at from erp_private.push_subscriptions`)[0].last_sent_at);
 await tx`select erp_private.push_result(${sub.subscription_id}::uuid,false,true)`;
 assert.equal((await tx`select count(*)::int n from erp_private.push_subscriptions`)[0].n,0);
 await pushAs('ASSISTANT',{action:'discussion_push_subscribe',endpoint,p256dh:b.p256dh,auth:b.auth});
 await pushAs('ASSISTANT',{action:'discussion_push_unsubscribe',endpoint});
 assert.equal((await pushAs('ASSISTANT',{action:'discussion_push_config'})).subscriptions,0);
 await assert.rejects(()=>as('ASSISTANT',a=>pushAction(tx,a,{action:'discussion_push_subscribe',endpoint,p256dh:b.p256dh,auth:b.auth},null)),/not set up/);
});

function fakeBrowser({permission='granted',existing=null,answer='granted'}={}){
 const sent=[],listeners={},subs={current:existing};
 const pushManager={getSubscription:async()=>subs.current,subscribe:async opts=>{subs.current={endpoint:'https://fcm.googleapis.com/fcm/send/new',options:opts,toJSON(){return {endpoint:this.endpoint,keys:{p256dh:'P'.repeat(87),auth:'A'.repeat(22)}};},unsubscribe:async()=>{subs.current=null;return true;}};return subs.current;}};
 const reg={pushManager};
 const N=function(){};N.permission=permission;N.requestPermission=async()=>{N.permission=answer;return answer;};
 const win={Notification:N,PushManager:function(){},location:{pathname:'/staff'},navigator:{userAgent:'Test browser',serviceWorker:{register:async url=>{sent.push(['register',url]);return reg;},ready:Promise.resolve(reg),getRegistration:async()=>reg,addEventListener:(t,f)=>{listeners[t]=f;}}}};
 return {win,sent,listeners,subs};
}

test('browser: turning notifications on subscribes with the server key as bytes and sends the quiet settings',async()=>{
 const v=await vapidPair(),{win,sent,listeners,subs}=fakeBrowser({permission:'default'}),opened=[];
 const request=async p=>{sent.push(p);return p.action==='discussion_push_config'?{enabled:true,public_key:v.publicKey}:{ok:true};};
 const push=createPush({request,win,onOpenChat:id=>opened.push(id)});
 assert.equal(push.supported,true);assert.equal(push.active(),false);
 assert.equal(await push.enable({muted:{c1:true,c2:false},dndUntil:0}),'on');
 assert.deepEqual(sent.find(x=>x[0]==='register'),['register','staff-sw.js']);
 assert.deepEqual([...subs.current.options.applicationServerKey],[...b64urlDecode(v.publicKey)],'applicationServerKey is the raw public key');
 const s=sent.find(x=>x.action==='discussion_push_subscribe');
 assert.deepEqual(s,{action:'discussion_push_subscribe',endpoint:'https://fcm.googleapis.com/fcm/send/new',p256dh:'P'.repeat(87),auth:'A'.repeat(22),app_path:'/staff',user_agent:'Test browser',muted_channels:['c1'],dnd_until:0});
 assert.equal(push.active(),true);
 listeners.message({data:{type:'pcl-open-chat',channel_id:'chat-9'}});assert.deepEqual(opened,['chat-9']);
 await push.prefsChanged({muted:{},dndUntil:Date.now()+60000});assert.equal(sent.at(-1).action,'discussion_push_prefs');assert.ok(sent.at(-1).dnd_until>0);
 await push.disable();assert.equal(sent.at(-1).action,'discussion_push_unsubscribe');assert.equal(subs.current,null);assert.equal(push.active(),false);
});

test('browser: a refused permission, a server without keys and a browser without push all leave the in-page alerts in place',async()=>{
 const f1=fakeBrowser({permission:'default',answer:'denied'});
 assert.equal(await createPush({request:async()=>({enabled:true,public_key:'x'}),win:f1.win}).enable(),'denied');
 const f2=fakeBrowser();
 assert.equal(await createPush({request:async()=>({enabled:false}),win:f2.win}).enable(),'unavailable');
 assert.equal(f2.subs.current,null);
 const plain={navigator:{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'},Notification:undefined};
 assert.equal(pushSupported(plain),false);assert.equal(iosNeedsHomeScreen(plain),true);
 assert.equal(await createPush({request:async()=>{throw new Error('no call expected');},win:plain}).enable(),'ios-home-screen');
 assert.equal(iosNeedsHomeScreen({navigator:{userAgent:'iPhone',standalone:true}}),false);
});

test('browser: an old subscription made with another server key is replaced; the focus signal is throttled',async()=>{
 const v=await vapidPair(),old={endpoint:'https://fcm.googleapis.com/old',options:{applicationServerKey:new Uint8Array(65).buffer},unsubscribe:async()=>{f.subs.current=null;return true;}};
 const f=fakeBrowser({existing:old}),sent=[];
 const push=createPush({request:async p=>{sent.push(p);return p.action==='discussion_push_config'?{enabled:true,public_key:v.publicKey}:{ok:true};},win:f.win});
 assert.equal(await push.sync({}),'on');assert.equal(f.subs.current.endpoint,'https://fcm.googleapis.com/fcm/send/new');
 sent.length=0;const t0=1e12;
 push.focus(false,t0);assert.equal(sent.length,0,'not in the Messenger and nothing to clear');
 push.focus(true,t0);push.focus(true,t0+1000);assert.equal(sent.length,1);
 push.focus(true,t0+FOCUS_EVERY_MS);assert.equal(sent.length,2,'renewed every 30 seconds');
 push.focus(false,t0+FOCUS_EVERY_MS+1);assert.deepEqual(sent.at(-1),{action:'discussion_push_focus',active:false});
 assert.deepEqual([...keyBytes('AQID')],[1,2,3]);
 assert.deepEqual(quietSettings({muted:{a:true},dndUntil:5},10),{muted_channels:['a'],dnd_until:0},'a past Do Not Disturb is not sent');
 assert.equal(subscriptionBody({endpoint:'e',keys:{p256dh:'p',auth:'a'}},{appPath:'/x'}).app_path,'/x');
});

function worker(clientsList){
 const handlers={},shown=[],opened=[],waits=[];
 const ctx={URL,console,
  self:{registration:{scope:'https://pclnexus.com/',showNotification:async(title,opts)=>shown.push({title,...opts}),pushManager:{subscribe:async o=>({o})}},location:{origin:'https://pclnexus.com'},
   addEventListener:(t,f)=>{handlers[t]=f;},skipWaiting(){},clients:{claim:async()=>{}}},
  clients:{matchAll:async()=>clientsList,openWindow:async url=>opened.push(url)}};
 vm.createContext(ctx);vm.runInContext(read('staff-sw.js'),ctx);
 const fire=async(type,event)=>{handlers[type]({...event,waitUntil:p=>waits.push(p)});await Promise.all(waits);};
 return {fire,shown,opened};
}
const tab=(url,{focused=false,visible=false}={})=>{const t={url,focused,visibilityState:visible?'visible':'hidden',messages:[],focusCalls:0,postMessage:m=>t.messages.push(m),focus:async()=>{t.focusCalls++;return t;}};return t;};

test('service worker: shows the system notification only when the ERP is not in front; a click opens that chat',async()=>{
 const payload={title:'New message from Grace',body:'Please review',url:'/staff?chat=c1',channel_id:'c1',tag:'pcl-chat-c1'};
 const data={json:()=>payload,text:()=>JSON.stringify(payload)};
 const front=tab('https://pclnexus.com/staff',{focused:true,visible:true});
 let w=worker([front]);await w.fire('push',{data});
 assert.equal(w.shown.length,0,'the page in front plays its own tone and pop-up');assert.equal(JSON.stringify(front.messages),JSON.stringify([{type:'pcl-push',channel_id:'c1'}]));

 const background=tab('https://pclnexus.com/staff');w=worker([background]);await w.fire('push',{data});
 assert.equal(w.shown.length,1);assert.equal(w.shown[0].title,'New message from Grace');assert.equal(w.shown[0].tag,'pcl-chat-c1');assert.equal(w.shown[0].renotify,true);
 assert.equal(w.shown[0].icon,'https://pclnexus.com/assets/pcl-nexus-icon-128.png');

 const note={data:{url:'/staff?chat=c1',channel_id:'c1'},closed:false,close(){this.closed=true;}};
 await w.fire('notificationclick',{notification:note});
 assert.equal(note.closed,true);assert.equal(background.focusCalls,1);assert.equal(JSON.stringify(background.messages),JSON.stringify([{type:'pcl-open-chat',channel_id:'c1'}]));

 w=worker([]);await w.fire('push',{data});await w.fire('notificationclick',{notification:{...note,close(){}}});
 assert.equal(JSON.stringify(w.opened),JSON.stringify(['https://pclnexus.com/staff?chat=c1']),'no ERP tab open: open the ERP at that chat');
 w=worker([]);await w.fire('notificationclick',{notification:{data:{url:'https://evil.example.com/'},close(){}}});assert.equal(w.opened.length,0,'never opens another site');

 const page=tab('https://pclnexus.com/staff');w=worker([page]);
 await w.fire('pushsubscriptionchange',{oldSubscription:{options:{applicationServerKey:new Uint8Array(65)}}});
 assert.equal(JSON.stringify(page.messages),JSON.stringify([{type:'pcl-push-resync'}]));
});

test('wiring: rights, routing, secrets and cache headers',()=>{
 const rights=read('supabase/functions/staff-workspace-v12/staff-action-rights.mjs');
 for(const a of ['discussion_push_config','discussion_push_subscribe','discussion_push_prefs','discussion_push_unsubscribe','discussion_push_focus'])assert.ok(rights.includes(`'${a}'`),a);
 assert.equal(rights,read('staff-action-rights.mjs'),'browser and server copies of the rights catalogue match');
 const index=read('supabase/functions/staff-workspace-v12/index.ts');
 assert.ok(index.indexOf('pushAction(tx,a,p,PUSH)')<index.indexOf('discussionAction(tx,a,p,'),'push actions are handled before other discussion actions');
 assert.match(index,/\['discussion_send','discussion_request_review'\]\.includes\(p\.action\)&&!result\?\.duplicate\)sendQueuedPushes\(\)/);
 assert.match(index,/pushConfig\(name=>Deno\.env\.get\(name\)\)/);
 const sql=read('supabase/migrations/20261229090000_messenger_web_push.sql');
 for(const t of ['push_subscriptions','messenger_focus','push_outbox'])assert.match(sql,new RegExp(`ALTER TABLE erp_private\\.${t} FORCE ROW LEVEL SECURITY`));
 assert.match(sql,/REVOKE ALL ON FUNCTION erp_private\.push_take\(integer\) FROM PUBLIC, anon, authenticated, service_role, erp_api/);
 assert.doesNotMatch(read('staff-messenger-push.mjs')+read('staff-sw.js'),/VAPID_PRIVATE|process\.env/,'no secret or build-time variable in browser code');
 assert.match(read('_headers'),/\/staff-sw\.js\n  Cache-Control: no-cache/);
 assert.match(read('staff-messenger.mjs'),/!push\.active\(\)&&shouldDesktop/,'no second, in-page desktop alert when the service worker handles it');
});

test('iPhone and iPad in a Safari tab get no notification switch until the Home Screen app is set up',()=>{
 const ui=read('staff-messenger.mjs');
 assert.match(ui,/supported=typeof window\.Notification==='function'&&!iosNeedsHomeScreen\(window\)/);
 const tabIos={navigator:{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'},matchMedia:()=>({matches:false})};
 const iPadDesktopMode={navigator:{userAgent:'Mozilla/5.0 (Macintosh)',platform:'MacIntel',maxTouchPoints:5},matchMedia:()=>({matches:false})};
 const installed={navigator:{userAgent:'Mozilla/5.0 (iPhone)'},matchMedia:q=>({matches:q==='(display-mode: standalone)'})};
 const mac={navigator:{userAgent:'Mozilla/5.0 (Macintosh)',platform:'MacIntel',maxTouchPoints:0},matchMedia:()=>({matches:false})};
 assert.equal(iosNeedsHomeScreen(tabIos),true);assert.equal(iosNeedsHomeScreen(iPadDesktopMode),true);
 assert.equal(iosNeedsHomeScreen(installed),false);assert.equal(iosNeedsHomeScreen(mac),false);
});

test('service worker: a Social (WhatsApp, Facebook, Instagram) notification opens that social conversation',async()=>{
 const page=tab('https://pclnexus.com/staff');const w=worker([page]);
 await w.fire('notificationclick',{notification:{data:{url:'/staff?social=s1',channel_id:null,social_id:'s1'},close(){}}});
 assert.equal(JSON.stringify(page.messages),JSON.stringify([{type:'pcl-open-chat',channel_id:null,social_id:'s1'}]));
 const none=worker([]);await none.fire('notificationclick',{notification:{data:{url:'/staff?social=s1',social_id:'s1'},close(){}}});
 assert.equal(JSON.stringify(none.opened),JSON.stringify(['https://pclnexus.com/staff?social=s1']));
});

test('service worker: a chat notification keeps its data shape; a Social one adds social_id',async()=>{
 const chat={title:'t',url:'/staff?chat=c1',channel_id:'c1'},soc={title:'WhatsApp: +2547',url:'/staff?social=s1',channel_id:null,social_id:'s1'};
 let w=worker([tab('https://pclnexus.com/staff')]);await w.fire('push',{data:{json:()=>chat,text:()=>JSON.stringify(chat)}});
 assert.equal(JSON.stringify(w.shown[0].data),JSON.stringify({url:'/staff?chat=c1',channel_id:'c1'}));
 w=worker([tab('https://pclnexus.com/staff')]);await w.fire('push',{data:{json:()=>soc,text:()=>JSON.stringify(soc)}});
 assert.equal(JSON.stringify(w.shown[0].data),JSON.stringify({url:'/staff?social=s1',channel_id:null,social_id:'s1'}));
});
