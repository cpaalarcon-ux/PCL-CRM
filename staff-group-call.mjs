import {loadAgoraRtc} from './staff-agora-call.mjs?v=1';

// Group conference calls. One Agora channel per call; everyone in the group chat can join. The server says who is in the call (a check-in
// every 20 seconds) and issues each person's own token; this file only draws the tiles and runs the media.
export const BEAT_MS=20000;
export const initials=name=>String(name||'?').trim().split(/\s+/).slice(0,2).map(w=>w[0]?.toUpperCase()||'').join('')||'?';
// One tile per person in the call, me first, with the shown name and whether their camera is on.
export function tileModel(participants,myUid,videoUids=new Set()){
 const list=(Array.isArray(participants)?participants:[]).map(p=>({uid:p.uid,name:p.uid===myUid?'You':(p.name||'Staff'),initials:initials(p.name),video:videoUids.has(p.uid),me:p.uid===myUid}));
 return list.sort((a,b)=>Number(b.me)-Number(a.me)||a.uid-b.uid);
}
export const callEnded=state=>!state||state.live===false&&state.me_in!==true;

export function createGroupCalls({request,notice,esc,win=globalThis,doc=globalThis.document,host=()=>doc.body,loadAgora=loadAgoraRtc,onChange=()=>{}}){
 let cur=null;
 const active=()=>!!cur;
 async function begin(callId,title,media,joinRequest){
  if(cur)return notice('You are already in a group call.',true);
  cur={callId,title,media,sdk:null,client:null,mic:null,cam:null,uids:new Set(),people:[],myUid:null,timer:null,panel:null,closing:false};
  const call=cur;paint(call);
  try{
   const [sdk,joined]=await Promise.all([loadAgora(win,doc),joinRequest()]);
   if(call.closing)return;
   call.sdk=sdk;call.myUid=joined.uid;
   const grant=await request({action:'discussion_call_group_token',call_id:call.callId});
   const client=call.client=sdk.createClient({mode:'rtc',codec:'vp8'});
   client.on('user-published',async(user,kind)=>{
    if(call.closing)return;
    try{
     await client.subscribe(user,kind);
     if(kind==='audio')user.audioTrack?.play();
     else{call.uids.add(user.uid);paint(call);user.videoTrack?.play(call.panel?.querySelector(`[data-tile="${user.uid}"] .gcall-video`));}
    }catch{ /* The next check-in redraws the tile. */ }
   });
   client.on('user-unpublished',(user,kind)=>{if(kind==='video'){call.uids.delete(user.uid);paint(call);}});
   client.on('user-left',user=>{call.uids.delete(user.uid);paint(call);});
   const renew=async(rejoin=false)=>{
    try{
     const next=await request({action:'discussion_call_group_token',call_id:call.callId});
     if(call.closing)return;
     if(rejoin){await client.join(next.app_id,next.channel,next.token,next.uid);await client.publish([call.mic,call.cam].filter(Boolean));}
     else await client.renewToken(next.token);
    }catch(error){if(!call.closing)notice(error.message||'The call connection could not be renewed.',true);}
   };
   client.on('token-privilege-will-expire',()=>renew());
   client.on('token-privilege-did-expire',()=>renew(true));
   await client.join(grant.app_id,grant.channel,grant.token,grant.uid);
   if(call.closing){await finish(call,false);return;}
   call.mic=await sdk.createMicrophoneAudioTrack({AEC:true,ANS:true,AGC:true});
   if(media==='video')await startCamera(call);
   await client.publish([call.mic,call.cam].filter(Boolean));
   await beat(call);
   call.timer=win.setInterval(()=>void beat(call),BEAT_MS);
   win.addEventListener?.('pagehide',call.onHide=()=>{void request({action:'discussion_call_group_leave',call_id:call.callId}).catch(()=>{});});
  }catch(error){
   notice(error.message||'The group call could not start.',true);
   await finish(call,true);
  }
 }
 async function startCamera(call){
  call.cam=await call.sdk.createCameraVideoTrack();
  call.uids.add(call.myUid);paint(call);
  call.cam.play(call.panel?.querySelector(`[data-tile="${call.myUid}"] .gcall-video`));
 }
 async function beat(call){
  if(call.closing)return;
  try{
   const state=await request({action:'discussion_call_group_beat',call_id:call.callId});
   if(call.closing)return;
   call.people=state.participants||[];paint(call);
  }catch{ /* One missed check-in is fine; the server waits 90 seconds. */ }
 }
 function paint(call){
  if(call.closing)return;
  if(!call.panel){
   const panel=call.panel=doc.createElement('section');
   panel.className='gcall';panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Group call');
   panel.addEventListener('click',event=>{
    const b=event.target.closest('[data-gcall]');if(!b)return;
    if(b.dataset.gcall==='leave')void finish(call,true);
    if(b.dataset.gcall==='mic'&&call.mic){void call.mic.setEnabled(!call.mic.enabled).then(()=>{b.setAttribute('aria-pressed',String(!call.mic.enabled));b.textContent=call.mic.enabled?'Mute':'Unmute';});}
    if(b.dataset.gcall==='cam'&&call.sdk)void toggleCamera(call,b);
   });
   host().appendChild(panel);onChange();
  }
  const tiles=tileModel(call.people.length?call.people:[{uid:call.myUid??0,name:'You'}],call.myUid,call.uids);
  const existing=new Set([...call.panel.querySelectorAll('[data-tile]')].map(el=>Number(el.dataset.tile)));
  const same=tiles.length===existing.size&&tiles.every(t=>existing.has(t.uid));
  if(!same||!call.panel.querySelector('.gcall-grid')){
   call.panel.innerHTML=`<header><b>${esc(call.title)}</b><small>${tiles.length} in the call</small></header>
    <div class="gcall-grid">${tiles.map(t=>`<div class="gcall-tile" data-tile="${t.uid}"><div class="gcall-video"></div><span class="gcall-avatar" aria-hidden="true">${esc(t.initials)}</span><b>${esc(t.name)}</b></div>`).join('')}</div>
    <footer><button type="button" data-gcall="mic" aria-pressed="false">Mute</button><button type="button" data-gcall="cam">${call.cam?'Camera off':'Camera on'}</button><button type="button" class="gcall-leave" data-gcall="leave">Leave call</button></footer>`;
   if(call.cam&&call.cam.isPlaying!==true)call.cam.play(call.panel.querySelector(`[data-tile="${call.myUid}"] .gcall-video`));
  }
  for(const t of tiles)call.panel.querySelector(`[data-tile="${t.uid}"]`)?.classList.toggle('has-video',t.video);
 }
 async function toggleCamera(call,button){
  try{
   if(!call.cam){await startCamera(call);await call.client.publish([call.cam]);button.textContent='Camera off';return;}
   const on=call.cam.enabled;await call.cam.setEnabled(!on);call.uids[on?'delete':'add'](call.myUid);paint(call);button.textContent=on?'Camera on':'Camera off';
  }catch(error){notice(error.message||'The camera could not be used.',true);}
 }
 async function finish(call,tell){
  if(call.closing&&!tell)return;
  call.closing=true;
  if(call.timer)win.clearInterval(call.timer);
  if(call.onHide)win.removeEventListener?.('pagehide',call.onHide);
  try{call.client?.removeAllListeners?.();await call.client?.leave?.();}catch{ /* Already disconnected. */ }
  for(const track of [call.mic,call.cam])try{track?.close?.();}catch{ /* Already closed. */ }
  call.panel?.remove();
  if(tell)await request({action:'discussion_call_group_leave',call_id:call.callId}).catch(()=>{});
  if(cur===call)cur=null;onChange();
 }
 return {
  active,
  start:(channelId,media,title)=>begin(null,title,media,async()=>{
   const started=await request({action:'discussion_call_group_start',channel_id:channelId,media});
   cur.callId=started.call_id;
   return request({action:'discussion_call_group_join',call_id:started.call_id});
  }),
  join:(callId,media,title)=>begin(callId,title,media,()=>request({action:'discussion_call_group_join',call_id:callId})),
  leave:()=>cur?finish(cur,true):undefined,
  // The messenger is a modal window; a call panel has to live inside it while it is open, or it would sit behind it.
  place:()=>{const p=cur?.panel;if(p&&p.parentNode!==host())host().appendChild(p);},
 };
}
