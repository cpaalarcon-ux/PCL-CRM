// Messenger alerts and read ticks. Pure helpers plus a small sound player, kept apart from the screen code so they can be tested.
// Preferences live in this browser only (localStorage) because they are personal conveniences, not records.
const KEY='pcl-messenger-prefs-v1';
// One set of choices per person on this browser, so a shared computer does not carry one person's mutes and volumes to the next.
// The older single set (saved before this) is read once as the starting point for whoever signs in first.
export const prefsKey=staffId=>staffId?`${KEY}:${staffId}`:KEY;

// Office-friendly call sounds. Made in the browser (no audio files). Default: a soft chime at 40% volume, repeating every 3.5 seconds.
export const RINGTONES=[['soft-chime','Soft marimba chime (recommended)'],['corporate-beep','Corporate beep'],['gentle-ring','Gentle ring']];
export const RING_INTERVAL_MS=4500;
export const DEFAULT_CALL_VOLUME=0.3;
export const DEFAULT_MESSAGE_VOLUME=0.5;
const clampVolume=(v,fallback=DEFAULT_CALL_VOLUME)=>{const n=Number(v);return Number.isFinite(n)?Math.min(1,Math.max(0,Math.round(n*10)/10)):fallback;};
// Do Not Disturb: until a moment in time. Silences message sound, pop-ups and desktop alerts; calls flash instead of ringing.
export const dndActive=(prefs,now=Date.now())=>Number(prefs?.dndUntil)>now;
const NAIROBI_MS=3*3600*1000;
export function dndUntil(choice,now=Date.now()){
 if(choice==='30m')return now+30*60000;
 if(choice==='1h')return now+60*60000;
 if(choice==='8am'){const local=now+NAIROBI_MS,day=Math.floor(local/86400000)*86400000;let at=day+8*3600000;if(at<=local)at+=86400000;return at-NAIROBI_MS;}
 return 0;
}
export const dndLabel=(prefs,now=Date.now(),fmt=ms=>new Date(ms+NAIROBI_MS).toISOString().slice(11,16))=>dndActive(prefs,now)?`Do Not Disturb until ${fmt(prefs.dndUntil)}`:'';
export const callRingPrefs=(prefs,now=Date.now())=>({style:RINGTONES.some(r=>r[0]===prefs?.ringtone)?prefs.ringtone:'soft-chime',volume:clampVolume(prefs?.ringVolume??DEFAULT_CALL_VOLUME),muted:!!prefs?.callsMuted||dndActive(prefs,now)});
export function loadPrefs(storage=globalThis.localStorage,staffId=null){
 const base={sound:true,muted:{},ringtone:'soft-chime',ringVolume:DEFAULT_CALL_VOLUME,callsMuted:false,toasts:true,desktop:false,msgVolume:DEFAULT_MESSAGE_VOLUME,dndUntil:0};
 const read=key=>{try{const raw=JSON.parse(storage?.getItem(key)||'null');return raw&&typeof raw==='object'?raw:null;}catch{return null;}};
 const raw=read(prefsKey(staffId))||(staffId?read(KEY):null);
 if(!raw)return base;
 return {sound:raw.sound!==false,muted:raw.muted&&typeof raw.muted==='object'?{...raw.muted}:{},
  ringtone:RINGTONES.some(r=>r[0]===raw.ringtone)?raw.ringtone:'soft-chime',ringVolume:clampVolume(raw.ringVolume??DEFAULT_CALL_VOLUME),callsMuted:!!raw.callsMuted,
  toasts:raw.toasts!==false,desktop:raw.desktop===true,msgVolume:clampVolume(raw.msgVolume??DEFAULT_MESSAGE_VOLUME,DEFAULT_MESSAGE_VOLUME),dndUntil:Number(raw.dndUntil)>0?Number(raw.dndUntil):0};
}
export function savePrefs(prefs,storage=globalThis.localStorage,staffId=null){try{storage?.setItem(prefsKey(staffId),JSON.stringify(prefs));}catch{ /* Not saving is harmless; the choice lasts until the page closes. */ }}

// Which chats just received something from someone else? `prev` is the earlier list (null on the very first load, which never beeps),
// `next` the new one. A chat counts when its unread count grew or its newest message is newer, and that message is not mine and is
// not in the conversation the person is looking at right now.
export function incomingChats(prev,next,meId,{viewing=null}={}){
 if(!prev)return [];
 const before=new Map(prev.map(c=>[c.channel_id,c]));
 return next.filter(c=>{
  if(c.last_author_id===meId||c.channel_id===viewing)return false;
  const old=before.get(c.channel_id),grew=Number(c.unread||0)>Number(old?.unread||0),newer=Number(c.last_sequence||0)>Number(old?.last_sequence||0);
  return old?grew&&newer:Number(c.unread||0)>0;
 });
}
// A mention sounds even in a muted chat: someone asked for this person by name.
export const shouldBeep=(chats,prefs,now=Date.now())=>!!prefs.sound&&!dndActive(prefs,now)&&chats.some(c=>!prefs.muted[c.channel_id]||Number(c.unread_mentions)>0);

// Pop-up cards for new messages. A muted chat stays quiet unless someone mentioned me. The newest `max` are kept, newest first.
export const SNIPPET_LENGTH=90;
export function snippetOf(body,hasFile=false){
 const text=String(body||'').replace(/\s+/g,' ').trim();
 if(!text)return hasFile?'Sent a file':'New message';
 return text.length>SNIPPET_LENGTH?text.slice(0,SNIPPET_LENGTH-1).trimEnd()+'…':text;
}
export function toastItems(chats,prefs,{max=3}={}){
 return chats.filter(c=>!prefs.muted[c.channel_id]||Number(c.unread_mentions)>0)
  .map(c=>({channelId:c.channel_id,title:c.display_title||c.title||'Conversation',sender:c.last_author_name||'Staff',snippet:snippetOf(c.last_body,!c.last_body&&c.last_has_file),mention:Number(c.unread_mentions)>0}))
  .reverse().slice(0,Math.max(1,max));
}
// In-app pop-ups appear when the Messenger is closed; a desktop notification only when this tab is in the background and the browser has allowed it.
export const shouldToast=(prefs,{panelOpen=false,now=Date.now()}={})=>prefs.toasts!==false&&!panelOpen&&!dndActive(prefs,now);
export const shouldDesktop=(prefs,{permission='default',hidden=false,now=Date.now()}={})=>prefs.desktop===true&&permission==='granted'&&!!hidden&&!dndActive(prefs,now);

export function titleWithCount(base,n){const count=Number(n)||0;return count>0?`(${count>99?'99+':count}) ${base}`:base;}

// A short two-note chime made in the browser, so no audio file is needed. Browsers keep sound off until the person has clicked or
// pressed a key on the page, so the first message after a fresh page load can arrive silently; that is a browser rule.
export function createBeeper(win=globalThis,{minGapMs=2000}={}){
 let ctx=null,last=0;
 const Ctx=win.AudioContext||win.webkitAudioContext;
 const unlock=()=>{try{if(!Ctx)return false;ctx??=new Ctx();if(ctx.state==='suspended')void ctx.resume();return true;}catch{return false;}};
 // Message tone: one short, crisp woodblock-style pop (about a quarter of a second, never repeated). `volume` 0..1, 0.5 by default.
 const play=(now=Date.now(),force=false,volume=DEFAULT_MESSAGE_VOLUME)=>{
  try{
   const level=clampVolume(volume,DEFAULT_MESSAGE_VOLUME);
   if(!ctx||ctx.state!=='running'||level<=0||(!force&&now-last<minGapMs))return false;last=now;
   const t=ctx.currentTime;
   // [frequency, length, share of the loudness]: a bright click with a short ring-out.
   [[1320,0.2,1],[2640,0.07,0.35]].forEach(([freq,len,share])=>{const o=ctx.createOscillator(),g=ctx.createGain();o.type='sine';o.frequency.setValueAtTime(freq*1.06,t);o.frequency.exponentialRampToValueAtTime(freq,t+0.03);g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(Math.max(0.0002,level*0.32*share),t+0.004);g.gain.exponentialRampToValueAtTime(0.0001,t+len);o.connect(g);g.connect(ctx.destination);o.start(t);o.stop(t+len+0.02);});
   return true;
  }catch{return false;}
 };
 // Call sounds. style 'ring' (the person being called): a loud phone ring, three bursts of three tones in a square wave, which carries
 // much further than a chime, through a limiter so small speakers do not crackle. style 'buzz' (the caller, while waiting): only a soft,
 // low double buzz. `volume` 0..1. Same browser rule as above about the first sound after a page load.
 const ring=(volume=1,style='ring')=>{
  try{
   if(!ctx||ctx.state!=='running')return false;
   if(style==='soft-chime'||style==='corporate-beep'||style==='gentle-ring'){
    const level=Math.min(1,Math.max(0,Number(volume)||0)),t=ctx.currentTime,out=ctx.createGain();out.gain.value=level*0.5;out.connect(ctx.destination);
    // [frequency, start, length, peak]: one soft note, a polite double beep, or a muted two-burst ring. All sine waves with soft edges.
    const notes=style==='soft-chime'?[[659.25,0,0.9,0.5],[2637,0,0.22,0.07],[523.25,0.5,1.1,0.5],[2093,0.5,0.22,0.07]]:style==='corporate-beep'?[[880,0,0.16,0.45],[1175,0.24,0.28,0.45]]:[[440,0,0.4,0.4],[480,0,0.4,0.4],[440,0.6,0.4,0.4],[480,0.6,0.4,0.4]];
    for(const [freq,at,len,peak] of notes){const o=ctx.createOscillator(),g=ctx.createGain();o.type='sine';o.frequency.value=freq;g.gain.setValueAtTime(0.0001,t+at);g.gain.exponentialRampToValueAtTime(peak,t+at+0.02);g.gain.exponentialRampToValueAtTime(0.0001,t+at+len);o.connect(g);g.connect(out);o.start(t+at);o.stop(t+at+len+0.05);}
    return true;
   }
   const loud=style!=='buzz',level=Math.min(1,Math.max(0,Number(volume)||0)),t=ctx.currentTime,out=ctx.createGain(),comp=ctx.createDynamicsCompressor?.();
   out.gain.value=level*(loud?0.9:0.5);
   if(comp){if(comp.threshold)comp.threshold.value=-8;if(comp.ratio)comp.ratio.value=20;out.connect(comp);comp.connect(ctx.destination);}else out.connect(ctx.destination);
   const bursts=loud?[0,0.5,1]:[0,0.3],tones=loud?[740,880,1320]:[220],peak=loud?0.3:0.5,length=loud?0.36:0.2;
   for(const at of bursts)for(const freq of tones){
    const o=ctx.createOscillator(),g=ctx.createGain();o.type=loud?'square':'triangle';o.frequency.value=freq;
    g.gain.setValueAtTime(0.0001,t+at);g.gain.exponentialRampToValueAtTime(peak,t+at+0.02);g.gain.setValueAtTime(peak,t+at+length);g.gain.exponentialRampToValueAtTime(0.0001,t+at+length+0.05);
    o.connect(g);g.connect(out);o.start(t+at);o.stop(t+at+length+0.08);
   }
   return true;
  }catch{return false;}
 };
 return {unlock,play,ring};
}

// Tick state of one of my messages. Only one-to-one chats and groups have read positions; task and project discussions get none.
// Sent = the server has it. Read = the person has opened the chat past it. (There is no separate "delivered" state: the server
// records only how far each person has read.)
export function tickFor(message,meId,positions){
 if(!positions||message.author_id!==meId)return null;
 const others=positions.filter(p=>p.staff_id!==meId);if(!others.length)return null;
 const seq=Number(message.sequence),read=others.filter(p=>Number(p.last_sequence)>=seq).length;
 if(read===0)return {state:'sent',glyph:'✓',label:'Sent'};
 if(read<others.length)return {state:'partial',glyph:'✓✓',label:`Read by ${read} of ${others.length}`};
 return {state:'read',glyph:'✓✓',label:others.length===1?'Read':'Read by everyone'};
}

// Words for a chat file's remaining time. Files sent before the 30-day rule have no expiry and show nothing.
export function expiryNote(f,now=Date.now()){
 if(f.kept)return {text:'Kept in the client documents',state:'kept'};
 if(f.removed)return {text:'Deleted after 30 days. The message stays.',state:'gone'};
 if(!f.expires_at)return null;
 const left=Math.ceil((Date.parse(f.expires_at)-now)/86400000);
 if(left<=0)return {text:'Deleting now',state:'gone'};
 return {text:`Deleted in ${left} ${left===1?'day':'days'}`,state:left<=7?'soon':'ok',days:left};
}
