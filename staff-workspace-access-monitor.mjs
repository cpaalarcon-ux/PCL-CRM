// A scope stamp is a server-generated change indicator, not an authorization
// token. Every actual data read and write still runs with authenticated RLS.
const ordered=values=>JSON.stringify([...new Set(values||[])].sort());
export function sameAccessIdentity(previous,next){
 if(!previous||!next||typeof previous.scope_stamp!=='string'||!previous.scope_stamp||typeof next.scope_stamp!=='string'||!next.scope_stamp)return false;
 return previous.staff_id===next.staff_id&&previous.category_code===next.category_code
  &&previous.commit===next.commit&&previous.build===next.build
  &&ordered(previous.allowed_areas)===ordered(next.allowed_areas)
  &&ordered(previous.restricted_rights)===ordered(next.restricted_rights)
  &&ordered(previous.firm_ids)===ordered(next.firm_ids);
}
export function sameAccessContext(previous,next){return sameAccessIdentity(previous,next)&&previous.scope_stamp===next.scope_stamp;}
// True when only the release moved on: the same person, role, areas, rights, firms and record scope. A permission change still locks the page.
export function releaseOnlyChange(previous,next){
 return !!previous&&!!next&&(previous.commit!==next.commit||previous.build!==next.build)&&sameAccessContext(previous,{...next,commit:previous.commit,build:previous.build});
}
// Coalesce concurrent checks. Never apply a response to a new session/snapshot.
export function createWorkspaceAccessMonitor({current,read,onChange,onRelease=null,onUnavailable=()=>{}}){
 let pending=null;
 return {check(){
  const before=current();if(!before)return Promise.resolve(true);
  if(pending?.before===before)return pending.promise;
  const entry={before,promise:null};
  entry.promise=Promise.resolve().then(read).then(next=>{
   if(current()!==before)return false;
   if(onRelease&&releaseOnlyChange(before,next)){onRelease();return true;}
   if(!sameAccessContext(before,next)){onChange();return false;}
   return true;
  },error=>{if(current()===before)onUnavailable(error);return false;}).finally(()=>{if(pending===entry)pending=null;});
  pending=entry;return entry.promise;
 }};
}
// CacheStorage is not used for financial/client/HR records. Delete only an
// explicitly owned legacy application cache namespace, preserving drafts and
// unrelated site caches. The release marker contains no confidential data.
export async function clearOwnedWorkspaceCaches(build,{storage=globalThis.localStorage,caches=globalThis.caches}={}){
 if(typeof build!=='string'||!build)return;
 try{if(storage?.getItem('pcl-nexus-cache-release')===build)return;}catch{}
 if(caches)try{for(const key of await caches.keys())if(key.startsWith('pcl-nexus-cache-'))await caches.delete(key);}catch{return;}
 try{if(storage){for(let i=storage.length-1;i>=0;i--){const key=storage.key(i);if(key?.startsWith('pcl-nexus:record-cache:'))storage.removeItem(key);}storage.setItem('pcl-nexus-cache-release',build);}}catch{}
}
// A plain reload can be answered from a cache that still holds the previous
// release's page (seen after a release on 27 Dec 2026: reloads kept the old page,
// a changed query string loaded the new one). Reopen the same address, hash kept,
// under a new query value: a new cache key, so the server's current page loads.
export function freshPageUrl(href,stamp=Date.now().toString(36)){const url=new URL(href);url.searchParams.set('release',stamp);return url.toString();}
// hash: the section the person asked for, when it is not the one on the page.
export function reloadFresh(win=globalThis.window,hash=''){win.location.replace(freshPageUrl(hash?new URL(hash,win.location.href).toString():win.location.href));}
export function showAccessReload(document,reason='Workspace access or release has changed.'){
 if(document.querySelector('#workspaceAccessLock'))return;
 const dialog=document.createElement('dialog');dialog.id='workspaceAccessLock';dialog.className='leave-dialog';
 const title=document.createElement('h2');title.textContent=reason;
 const body=document.createElement('p');body.textContent='For your security, the old workspace is hidden. Reload to open the latest authorised data. Unsaved changes may be lost; this will not delete saved drafts.';
 const reload=document.createElement('button');reload.type='button';reload.className='primary';reload.textContent='Reload workspace';reload.onclick=()=>reloadFresh(document.defaultView);
 dialog.append(title,body,reload);document.body.append(dialog);dialog.addEventListener('cancel',e=>e.preventDefault());dialog.showModal();
}
// A new release never covers the page. A small bar says so, and the person updates when they are ready; an unsaved form is asked about first.
export function showReleaseBar(document,{unsaved=()=>false,reload=()=>reloadFresh(document.defaultView)}={}){
 const home=()=>document.querySelector('#editor[open]')||document.body;
 let bar=document.querySelector('#releaseBar');
 if(bar){if(bar.parentElement!==home())home().append(bar);return bar;}
 bar=document.createElement('div');bar.id='releaseBar';bar.className='release-bar';bar.setAttribute('role','status');
 const text=document.createElement('p'),go=document.createElement('button'),later=document.createElement('button');
 const calm=()=>{text.textContent='A new version of Nexus is ready. Finish what you are doing, then update.';go.textContent='Update now';later.textContent='Later';go.dataset.asked='';};
 go.type=later.type='button';go.className='primary';calm();
 go.onclick=()=>{if(unsaved()&&!go.dataset.asked){text.textContent='This page has changes you have not saved. Save them first, or they will be lost.';go.textContent='Update without saving';later.textContent='Go back and save';go.dataset.asked='1';return;}reload();};
 later.onclick=()=>{calm();bar.remove();};
 bar.append(text,go,later);home().append(bar);return bar;
}
