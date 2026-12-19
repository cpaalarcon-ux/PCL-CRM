// Only these repeatable reads may be retried. A POST is not necessarily a
// write, but no mutation, login, refresh, attendance or upload is on this list.
const RETRYABLE = new Set(['workspace_landing','workspace','release_info']);
const TRANSIENT = new Set([408,502,503,504]);
export const WORKSPACE_READ_TIMEOUTS = Object.freeze({workspace_landing:30000,workspace:60000,release_info:10000});
export const WORKSPACE_MODULES = Object.freeze(['work_history','document_history']);
const workViews = new Set(['home','clients','clientfile','projects','task','tax','communications','time','team','workload']);
const compactViews = new Set(['finance','audit','staff','firms','leads','documents']);
export function modulesForView(view){
 if(view==='documents')return ['document_history'];
 if(workViews.has(view))return ['work_history'];
 // Unknown views use all the detail groups, not a silently incomplete screen.
 return compactViews.has(view)?[]:[...WORKSPACE_MODULES];
}
export function mergeWorkspaceModules(loaded,next){
 return WORKSPACE_MODULES.filter(key=>(loaded||[]).includes(key)||(next||[]).includes(key));
}
// ERP speed plan step 1: the workspace is read in per-area groups. Keep in step
// with WORKSPACE_GROUPS in supabase/functions/staff-workspace-v12/workspace-read-performance.mjs.
// Lists outside every group (clients, projects, tasks, firms, notifications...)
// are always read, because record scoping and the header depend on them.
export const WORKSPACE_GROUPS = Object.freeze({
 documents:Object.freeze({top:['documents'],suite:[]}),
 staff:Object.freeze({top:['staff','staff_firms'],suite:[]}),
 time_hr:Object.freeze({top:['timesheets'],suite:['leave','attendance','credentials','reviews']}),
 billing:Object.freeze({top:[],suite:['rates','staff_rates','budgets','recurring_fees','invoices','payments','credit_notes','advance_movements','advances']}),
 client_records:Object.freeze({top:['proposals'],suite:['tax_profiles','contacts','compliance','owners','parties','group_profiles','licence_types','licences','licence_summary','ownership_status','kyc_evidence','kyc_rules','legal_structure_requirements','classification_pending_clients','legal_structure_tax_defaults','kyc_changes','engagements','tax_cases']}),
 leads:Object.freeze({top:[],suite:['leads']}),
 communications:Object.freeze({top:[],suite:['communications','tickets']}),
});
const ALL_GROUPS = Object.keys(WORKSPACE_GROUPS);
// What each area paints first. The rest of the workspace loads right after in
// the background, and buttons wait for it, so a list missing here only delays
// part of a screen by a moment; it never sends a write with missing data.
const VIEW_GROUPS = Object.freeze({
 home:['client_records','documents','staff','time_hr'],
 clients:['client_records','staff'],
 clientfile:['client_records','communications','documents','staff','billing'],
 projects:['client_records','documents','staff'],
 task:['client_records','documents','staff'],
 tax:['client_records','documents'],
 audit:['client_records','documents','staff'],
 communications:['communications','staff'],
 time:['time_hr','staff'],
 team:['staff','time_hr'],
 workload:['staff','time_hr'],
 staff:['staff'],
 firms:['billing','staff'],
 finance:['billing'],
 leads:['leads'],
 documents:['documents'],
});
export function groupsForView(view){
 return Object.prototype.hasOwnProperty.call(VIEW_GROUPS,view)?[...VIEW_GROUPS[view]]:[...ALL_GROUPS];
}
export function mergeWorkspaceGroups(loaded,next){
 return ALL_GROUPS.filter(key=>(loaded||[]).includes(key)||(next||[]).includes(key));
}
export function missingWorkspaceGroups(data){
 const loaded=Array.isArray(data?.workspace_groups)?data.workspace_groups:ALL_GROUPS;
 return ALL_GROUPS.filter(key=>!loaded.includes(key));
}
// A partial read returns empty lists for groups it did not ask for. Keep the
// lists already loaded for those groups (same signed-in person only).
export function keepUnrequestedGroups(previous,next){
 if(!previous||!next||!Array.isArray(next.workspace_groups)||previous.me?.staff_id!==next.me?.staff_id)return next;
 const had=Array.isArray(previous.workspace_groups)?previous.workspace_groups:ALL_GROUPS;
 const out={...next,suite:{...(next.suite||{})}};
 for(const group of had){
  if(next.workspace_groups.includes(group))continue;
  for(const key of WORKSPACE_GROUPS[group]?.top||[])if(key in previous)out[key]=previous[key];
  for(const key of WORKSPACE_GROUPS[group]?.suite||[])if(previous.suite&&key in previous.suite)out.suite[key]=previous.suite[key];
 }
 out.workspace_groups=mergeWorkspaceGroups(had,next.workspace_groups);
 return out;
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
