// Pop-up cards for new messages, and the matching desktop notification. Small, calm and never blocking: a card in the bottom-right
// corner, at most three at once, newest on top, gone after a few seconds. Clicking a card opens that chat. Text is always set as
// text (never as HTML), so a message cannot inject markup.
export const TOAST_MS=6000,TOAST_MAX=3;

export function createToasts({doc=globalThis.document,win=globalThis.window,onOpen=()=>{},duration=TOAST_MS,max=TOAST_MAX}={}){
 let host=null;const live=new Map();
 const ensureHost=()=>{
  if(host?.isConnected)return host;
  host=doc.createElement('div');host.id='messengerToasts';host.className='messenger-toasts';host.setAttribute('role','region');host.setAttribute('aria-label','New message alerts');host.setAttribute('aria-live','polite');
  doc.body.append(host);return host;
 };
 function remove(id){
  const t=live.get(id);if(!t)return;win.clearTimeout(t.timer);live.delete(id);t.el.remove();
 }
 function arm(id){
  const t=live.get(id);if(!t)return;win.clearTimeout(t.timer);t.timer=win.setTimeout(()=>remove(id),duration);
 }
 function build(item){
  const el=doc.createElement('div');el.className='messenger-toast'+(item.mention?' mention':'');el.setAttribute('role','status');
  const open=doc.createElement('button');open.type='button';open.className='messenger-toast-open';open.dataset.toastChat=item.channelId;
  const avatar=doc.createElement('span');avatar.className='messenger-toast-avatar';avatar.setAttribute('aria-hidden','true');avatar.textContent=(String(item.sender).trim()[0]||'?').toUpperCase();
  const text=doc.createElement('span');text.className='messenger-toast-text';
  const who=doc.createElement('b');who.textContent=item.mention?`${item.sender} mentioned you`:item.sender;
  const where=doc.createElement('small');where.textContent=item.title;
  const body=doc.createElement('span');body.textContent=item.snippet;
  text.append(who,where,body);open.append(avatar,text);
  const close=doc.createElement('button');close.type='button';close.className='messenger-toast-close';close.dataset.toastClose='1';close.setAttribute('aria-label','Dismiss alert');close.textContent='×';
  el.append(open,close);
  open.addEventListener('click',()=>{remove(item.channelId);onOpen(item.channelId);});
  close.addEventListener('click',()=>remove(item.channelId));
  el.addEventListener('mouseenter',()=>{const t=live.get(item.channelId);if(t)win.clearTimeout(t.timer);});
  el.addEventListener('mouseleave',()=>arm(item.channelId));
  el.addEventListener('focusin',()=>{const t=live.get(item.channelId);if(t)win.clearTimeout(t.timer);});
  el.addEventListener('focusout',()=>arm(item.channelId));
  return el;
 }
 // `items` is oldest first as built by toastItems (already newest first); one card per chat, a newer message replaces the older card.
 function show(items){
  const h=ensureHost();
  for(const item of [...items].reverse()){
   remove(item.channelId);const el=build(item);live.set(item.channelId,{el,timer:0});h.prepend(el);arm(item.channelId);
  }
  while(live.size>max){const oldest=[...live.keys()][0];remove(oldest);}
 }
 function clear(){for(const id of [...live.keys()])remove(id);}
 // Desktop notification: only when the browser has already allowed it. Clicking it brings this tab forward and opens the chat.
 function desktop(items){
  const N=win.Notification;if(typeof N!=='function'||N.permission!=='granted')return 0;let n=0;
  for(const item of items){
   try{
    const note=new N(item.mention?`${item.sender} mentioned you`:item.sender,{body:`${item.title}: ${item.snippet}`,icon:'assets/pcl-nexus-favicon.png',tag:`pcl-chat-${item.channelId}`});
    note.onclick=()=>{try{win.focus();}catch{ /* Some browsers refuse; opening the chat still works. */ }onOpen(item.channelId);note.close();};n++;
   }catch{ /* A browser that refuses a notification is not an error for the person. */ }
  }
  return n;
 }
 async function requestDesktop(){
  const N=win.Notification;if(typeof N!=='function')return 'unsupported';
  if(N.permission!=='default')return N.permission;
  try{return await N.requestPermission();}catch{return 'default';}
 }
 return {show,clear,desktop,requestDesktop,count:()=>live.size};
}
