// Sends the queued PCL Messenger pushes. Runs on the server, as the database owner, straight after a message is committed.
// The page's browser never triggers a push for someone else and never sees another person's subscription.
import {sendPush} from './web-push.mjs';

export const PUSH_SNIPPET=90;
const clip=(text,n)=>{const t=String(text||'').replace(/\s+/g,' ').trim();return t.length>n?t.slice(0,n-1).trimEnd()+'…':t;};
// What the notification says. Same wording as the in-page pop-up: the sender, then the chat (for groups and discussions) and a snippet.
export function pushPayload(row){
 const sender=clip(row.sender_name||'A colleague',60);
 const snippet=clip(row.body,PUSH_SNIPPET)||(row.has_file?'Sent a file':row.shared_record?'Shared an ERP record':'New message');
 const where=row.channel_kind==='Direct'?'':clip(row.channel_title||'',60);
 const path=/^\/([A-Za-z0-9_-][A-Za-z0-9_./-]{0,79})?$/.test(row.app_path||'')&&!row.app_path.includes('..')?row.app_path:'/';
 return {
  title:row.mentioned?`${sender} mentioned you`:`New message from ${sender}`,
  body:where?`${where}: ${snippet}`:snippet,
  channel_id:row.channel_id,
  url:`${path}?chat=${encodeURIComponent(row.channel_id)}`,
  tag:`pcl-chat-${row.channel_id}`,
  mention:!!row.mentioned
 };
}
// Drain the queue. `take` returns the due rows and `record` stores each result; both are database calls passed in so this can be tested.
export async function dispatchPushes({take,record,vapid,fetchImpl=globalThis.fetch,log=()=>{}}){
 if(!vapid)return {sent:0,failed:0,removed:0};
 const rows=await take(200);let sent=0,failed=0,removed=0;
 await Promise.all(rows.map(async row=>{
  try{
   const r=await sendPush({endpoint:row.endpoint,p256dh:row.p256dh,auth:row.auth},JSON.stringify(pushPayload(row)),vapid,{fetchImpl,topic:String(row.channel_id).replace(/-/g,'')});
   if(r.ok)sent++;else if(r.gone)removed++;else failed++;
   await record(row.subscription_id,r.ok,r.gone);
  }catch(e){
   failed++;log('push send failed',{type:e?.name||'Error'});
   try{await record(row.subscription_id,false,false);}catch{ /* Counting the failure is best effort. */ }
  }
 }));
 return {sent,failed,removed};
}
