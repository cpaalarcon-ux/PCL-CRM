// PCL Messenger push notifications: the staff member's own browser subscriptions, and the "I am in the Messenger now" signal.
// The sending itself is in push-dispatch.ts and runs on the server after a message is saved.
import {fail,uuid} from './validation.mjs';
import {validEndpoint,b64urlDecode} from './web-push.mjs';

export type PushConfig={publicKey:string,privateKey:string,subject:string}|null;
// The keys are Edge Function secrets. Without them push is simply off and the Messenger keeps its in-page alerts.
export function pushConfig(env:(name:string)=>string|undefined):PushConfig{
 const publicKey=env('VAPID_PUBLIC_KEY')||'',privateKey=env('VAPID_PRIVATE_KEY')||'',subject=env('VAPID_SUBJECT')||'';
 return publicKey&&privateKey&&subject?{publicKey,privateKey,subject}:null;
}
// While the Messenger is open and visible the page renews this every 30 seconds; it lapses on its own if the tab closes.
export const FOCUS_SECONDS=75;
const key=(value:any,min:number,max:number,label:string)=>{
 if(typeof value!=='string'||!/^[A-Za-z0-9_-]+$/.test(value))fail(400,`The browser sent an invalid ${label}.`);
 let n=0;try{n=b64urlDecode(value).length;}catch{n=-1;}if(n<min||n>max)fail(400,`The browser sent an invalid ${label}.`);return value;
};
export const APP_PATH=/^\/([A-Za-z0-9_-][A-Za-z0-9_./-]{0,79})?$/;
const appPath=(value:any)=>typeof value==='string'&&APP_PATH.test(value)&&!value.includes('..')?value:'/';
function prefsOf(p:any){
 if(p.muted_channels!=null&&(!Array.isArray(p.muted_channels)||p.muted_channels.length>500))fail(400,'Too many muted chats.');
 const muted=[...new Set<string>((p.muted_channels||[]).map((id:any)=>uuid(id)))];
 const dnd=p.dnd_until==null||p.dnd_until===0?null:Number(p.dnd_until);
 if(dnd!==null&&(!Number.isFinite(dnd)||dnd<0||dnd>Date.now()+7*86400000))fail(400,'Invalid Do Not Disturb time.');
 return {muted,dnd:dnd&&dnd>Date.now()?new Date(dnd).toISOString():null};
}

export async function pushAction(tx:any,a:any,p:any,config:PushConfig){
 if(!String(p.action).startsWith('discussion_push_'))return undefined;
 if(p.action==='discussion_push_config'){
  const [row]=await tx`select count(*)::int n from erp_private.push_subscriptions where staff_id=${a.staff_id}`;
  return {enabled:!!config,public_key:config?.publicKey||null,subscriptions:row?.n||0};
 }
 if(p.action==='discussion_push_subscribe'){
  if(!config)fail(409,'Push notifications are not set up on this server yet.');
  if(!validEndpoint(p.endpoint))fail(400,'This browser\'s push service is not supported.');
  const p256dh=key(p.p256dh,65,65,'push key'),auth=key(p.auth,16,16,'push secret');
  const {muted,dnd}=prefsOf(p),agent=typeof p.user_agent==='string'?p.user_agent.slice(0,300):null;
  const [r]=await tx`select erp_private.push_subscription_claim(${p.endpoint},${p256dh},${auth},${appPath(p.app_path)},${agent},${muted}::uuid[],${dnd}::timestamptz) id`;
  return {ok:true,subscription_id:r.id};
 }
 if(p.action==='discussion_push_prefs'){
  if(!validEndpoint(p.endpoint))fail(400,'Unknown browser subscription.');
  const {muted,dnd}=prefsOf(p);
  const rows=await tx`update erp_private.push_subscriptions set muted_channels=${muted}::uuid[],dnd_until=${dnd}::timestamptz,updated_at=now() where endpoint=${p.endpoint} and staff_id=${a.staff_id} returning subscription_id`;
  return {ok:true,found:rows.length>0};
 }
 if(p.action==='discussion_push_unsubscribe'){
  if(typeof p.endpoint!=='string'||p.endpoint.length>1000)fail(400,'Unknown browser subscription.');
  await tx`delete from erp_private.push_subscriptions where endpoint=${p.endpoint} and staff_id=${a.staff_id}`;
  return {ok:true};
 }
 if(p.action==='discussion_push_focus'){
  if(p.active===true)await tx`insert into erp_private.messenger_focus(staff_id,active_until) values(${a.staff_id},now()+make_interval(secs=>${FOCUS_SECONDS}))
   on conflict(staff_id) do update set active_until=excluded.active_until`;
  else await tx`delete from erp_private.messenger_focus where staff_id=${a.staff_id}`;
  return {ok:true};
 }
 fail(404,'Unknown push action.');
}
