// PCL Messenger push notifications, browser side: register the service worker, subscribe with the server's public key, keep the
// server's copy of this browser's mutes and Do Not Disturb up to date, and tell the server while the Messenger is in front of the person
// so no push is sent then. Everything here is skipped in a browser without service workers or push.
export const SW_URL='staff-sw.js';
export const FOCUS_EVERY_MS=30000;

export const pushSupported=(win=globalThis)=>!!(win?.navigator&&'serviceWorker' in win.navigator&&'PushManager' in win&&typeof win.Notification==='function');
// iPhone and iPad offer push only to a PCL Nexus icon added to the Home Screen, not to a Safari tab.
export const iosNeedsHomeScreen=(win=globalThis)=>{
 const nav=win?.navigator||{},ios=/iPad|iPhone|iPod/.test(nav.userAgent||'')||nav.platform==='MacIntel'&&Number(nav.maxTouchPoints)>1;
 const standalone=nav.standalone===true||!!win?.matchMedia?.('(display-mode: standalone)')?.matches;
 return ios&&!standalone;
};
// The server gives its public key as base64url text; the browser wants the raw bytes.
export function keyBytes(base64url){
 const s=String(base64url||'').replace(/-/g,'+').replace(/_/g,'/'),raw=atob(s+'='.repeat((4-s.length%4)%4));
 return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
const sameKey=(a,b)=>{if(!a||!b)return false;const x=new Uint8Array(a),y=new Uint8Array(b);return x.length===y.length&&x.every((v,i)=>v===y[i]);};
// What the server stores: the address, the two keys, the page to open on click, and this browser's quiet settings.
export function subscriptionBody(sub,{appPath='/',prefs={},userAgent=''}={}){
 const json=typeof sub?.toJSON==='function'?sub.toJSON():sub||{};
 return {endpoint:json.endpoint,p256dh:json.keys?.p256dh,auth:json.keys?.auth,app_path:appPath,user_agent:String(userAgent||'').slice(0,300),...quietSettings(prefs)};
}
export function quietSettings(prefs={},now=Date.now()){
 const muted=Object.keys(prefs.muted||{}).filter(id=>prefs.muted[id]).slice(0,500);
 const dnd=Number(prefs.dndUntil)>now?Number(prefs.dndUntil):0;
 return {muted_channels:muted,dnd_until:dnd};
}

export function createPush({request,win=globalThis.window,onOpenChat=()=>{},onOpenSocial=()=>{}}={}){
 const supported=pushSupported(win);
 let registration=null,config=null,endpoint=null,focusAt=0,focusOn=false,listening=false;
 const appPath=()=>win.location?.pathname||'/';
 async function serverConfig(){config??=await request({action:'discussion_push_config'});return config;}
 async function register(){
  registration??=await win.navigator.serviceWorker.register(SW_URL);
  await win.navigator.serviceWorker.ready;return registration;
 }
 function listen(){
  if(listening||!supported)return;listening=true;
  win.navigator.serviceWorker.addEventListener('message',event=>{
   const m=event.data||{};
   if(m.type==='pcl-open-chat'&&typeof m.channel_id==='string')onOpenChat(m.channel_id);
   if(m.type==='pcl-open-chat'&&typeof m.social_id==='string')onOpenSocial?.(m.social_id);
   if(m.type==='pcl-push-resync'){endpoint=null;void sync(lastPrefs,{quiet:true});}
  });
 }
 let lastPrefs={};
 // Turn push on for this browser. Called from the person's click on "Desktop notifications", so the permission prompt is allowed.
 // Returns 'on', 'denied', 'default', 'unsupported', 'ios-home-screen' or 'unavailable' (server keys not set).
 async function enable(prefs={}){
  lastPrefs=prefs;
  if(!supported)return iosNeedsHomeScreen(win)?'ios-home-screen':'unsupported';
  const permission=win.Notification.permission==='default'?await win.Notification.requestPermission():win.Notification.permission;
  if(permission!=='granted')return permission;
  return sync(prefs);
 }
 // Make sure this browser is subscribed and the server has the current address and quiet settings. Never asks for permission.
 async function sync(prefs=lastPrefs,{quiet=false}={}){
  lastPrefs=prefs;
  if(!supported||win.Notification.permission!=='granted')return 'unsupported';
  try{
   const cfg=await serverConfig();if(!cfg?.enabled||!cfg.public_key)return 'unavailable';
   listen();
   const reg=await register(),key=keyBytes(cfg.public_key);
   let sub=await reg.pushManager.getSubscription();
   // A subscription made with an older server key cannot receive our pushes; replace it.
   if(sub&&sub.options?.applicationServerKey&&!sameKey(sub.options.applicationServerKey,key)){await sub.unsubscribe();sub=null;}
   sub??=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
   await request({action:'discussion_push_subscribe',...subscriptionBody(sub,{appPath:appPath(),prefs,userAgent:win.navigator.userAgent})});
   endpoint=sub.endpoint;return 'on';
  }catch(e){if(!quiet)throw e;return 'failed';}
 }
 // Mutes or Do Not Disturb changed: copy them to the server so background notifications follow them too.
 async function prefsChanged(prefs){
  lastPrefs=prefs;if(!endpoint)return;
  try{await request({action:'discussion_push_prefs',endpoint,...quietSettings(prefs)});}catch{ /* The next sign-in sends them again. */ }
 }
 // Turn push off for this browser only (other computers of the same person keep theirs).
 async function disable(){
  if(!supported)return;
  try{
   const reg=registration||await win.navigator.serviceWorker.getRegistration(SW_URL),sub=await reg?.pushManager.getSubscription();
   if(sub){await request({action:'discussion_push_unsubscribe',endpoint:sub.endpoint}).catch(()=>{});await sub.unsubscribe();}
  }catch{ /* Nothing to undo. */ }
  endpoint=null;
 }
 // "The person is looking at the Messenger." Sent when that starts or stops, and renewed every 30 seconds while it lasts.
 function focus(active,now=Date.now()){
  if(!supported)return;
  if(active===focusOn&&(!active||now-focusAt<FOCUS_EVERY_MS))return;
  focusOn=active;focusAt=now;
  void request({action:'discussion_push_focus',active}).catch(()=>{});
 }
 return {supported,enable,sync,disable,prefsChanged,focus,active:()=>!!endpoint,reset:()=>{config=null;endpoint=null;focusOn=false;focusAt=0;}};
}
