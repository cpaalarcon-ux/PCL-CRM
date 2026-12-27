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
// Coalesce concurrent checks. Never apply a response to a new session/snapshot.
export function createWorkspaceAccessMonitor({current,read,onChange,onUnavailable=()=>{}}){
 let pending=null;
 return {check(){
  const before=current();if(!before)return Promise.resolve(true);
  if(pending?.before===before)return pending.promise;
  const entry={before,promise:null};
  entry.promise=Promise.resolve().then(read).then(next=>{
   if(current()!==before)return false;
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
export function reloadFresh(win=globalThis.window){win.location.replace(freshPageUrl(win.location.href));}
export function showAccessReload(document,reason='Workspace access or release has changed.'){
 if(document.querySelector('#workspaceAccessLock'))return;
 const dialog=document.createElement('dialog');dialog.id='workspaceAccessLock';dialog.className='leave-dialog';
 const title=document.createElement('h2');title.textContent=reason;
 const body=document.createElement('p');body.textContent='For your security, the old workspace is hidden. Reload to open the latest authorised data. Unsaved changes may be lost; this will not delete saved drafts.';
 const reload=document.createElement('button');reload.type='button';reload.className='primary';reload.textContent='Reload workspace';reload.onclick=()=>reloadFresh(document.defaultView);
 dialog.append(title,body,reload);document.body.append(dialog);dialog.addEventListener('cancel',e=>e.preventDefault());dialog.showModal();
}
