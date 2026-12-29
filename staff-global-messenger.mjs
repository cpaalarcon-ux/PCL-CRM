// One authenticated Messenger instance per browser document. Navigation swaps
// only its request/data adapters, never the private realtime subscription,
// open conversations or in-memory composer drafts.
import {createMessenger} from './staff-messenger.mjs?v=20270101-comms-v1&followups=3&gcall=1&groups=1&jc=1&toast=1&sounds=1&push=4&social=account-scope-1&words=1&templates=1';
let active=null,instance=null,identity=null;
export function globalMessenger(){
 if(!instance)instance=createMessenger({
  esc:value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
  data:()=>active?.data()||null,
  findDocument:id=>active?.findDocument?.(id),
  notice:(...args)=>active?.notice(...args),
  request:(...args)=>active?active.request(...args):Promise.reject(Error('Sign in to use Messenger.')),
  uploadMessenger:(...args)=>active?active.uploadMessenger(...args):Promise.reject(Error('Sign in to use Messenger.')),
  openTask:id=>active?.openTask(id),
  openProject:id=>active?.openProject(id),
  canFollowup:()=>!!active?.canFollowup?.()
 });
 return instance;
}
export function bindGlobalMessenger(context,allowed){
 const messenger=globalMessenger(),next=context.data()?.me?.staff_id||null;
 if(identity!==next)messenger.stop();
 active=context;identity=next;
 if(allowed&&next)messenger.start();else messenger.stop();
 return messenger;
}
export function releaseGlobalMessenger(context){
 if(active!==context)return;
 instance?.stop();active=null;identity=null;
}
