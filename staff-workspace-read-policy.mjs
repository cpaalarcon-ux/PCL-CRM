// Only these repeatable reads may be retried. A POST is not necessarily a
// write, but no mutation, login, refresh, attendance or upload is on this list.
const RETRYABLE = new Set(['workspace_landing','workspace','workspace_section','workspace_record','workspace_context','release_info']);
const TRANSIENT = new Set([408,502,503,504]);
export const WORKSPACE_READ_TIMEOUTS = Object.freeze({workspace_landing:30000,workspace:60000,workspace_section:30000,workspace_record:15000,workspace_context:10000,release_info:10000});
export const WORKSPACE_MODULES = Object.freeze(['work_history','document_history']);
const workViews = new Set(['home','clients','clientfile','projects','task','communications','time','team','workload']);
const compactViews = new Set(['finance','audit','staff','firms','leads','documents','tax']);
export function modulesForView(view){
 if(view==='documents')return ['document_history'];
 if(workViews.has(view))return ['work_history'];
 // Unknown views use all the detail groups, not a silently incomplete screen.
 return compactViews.has(view)?[]:[...WORKSPACE_MODULES];
}
export function mergeWorkspaceModules(loaded,next){
 return WORKSPACE_MODULES.filter(key=>(loaded||[]).includes(key)||(next||[]).includes(key));
}
export function workspaceReadTransportError(cause){
 if(cause?.name==='AbortError')return Object.assign(Error('The workspace service did not respond in time. Please retry.'),{code:'REQUEST_TIMEOUT',cause});
 if(cause instanceof TypeError)return Object.assign(Error('Could not reach the workspace service. Check your connection.'),{code:'NETWORK_UNAVAILABLE',cause});
 return cause;
}
export async function retryWorkspaceRead(payload,attempt,{enabled=true,delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 try{return await attempt(0);}
 catch(error){
  const transient=TRANSIENT.has(error?.status)||(!error?.status&&['REQUEST_TIMEOUT','NETWORK_UNAVAILABLE'].includes(error?.code));
  if(!enabled||!RETRYABLE.has(payload?.action)||!transient)throw error;
  // One retry only. The attempt must re-check the current authenticated session.
  await delay(750);
  return attempt(1);
 }
}

