// No user IDs, request bodies, credentials, raw exception strings, or query
// parameters are logged. Each fixed label identifies one implementation query.
const MODULES=['work_history','document_history'];
const ROLES=new Set(['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN','ADMIN']);
const PHASES=new Set(['landing_context','landing_tasks','permissions','core_snapshot','staff_restrictions','suite_snapshot','policies','proposals','finance_capability','vault_access','total']);
// Per-area groups of the workspace read (ERP speed plan step 1). The shared
// record-scope base (clients, projects, tasks, assignments, schedules,
// procedures) is always read, because record scoping for every role depends on
// it. A request without workspace_groups (legacy clients) gets every group.
// Keep in step with WORKSPACE_GROUPS in staff-workspace-read-policy.mjs.
export const WORKSPACE_GROUPS=Object.freeze({
 documents:Object.freeze({top:['documents'],suite:[]}),
 staff:Object.freeze({top:['staff','staff_firms'],suite:[]}),
 time_hr:Object.freeze({top:['timesheets'],suite:['leave','attendance','credentials','reviews']}),
 billing:Object.freeze({top:[],suite:['rates','staff_rates','budgets','recurring_fees','invoices','payments','credit_notes','advance_movements','advances']}),
 client_records:Object.freeze({top:['proposals'],suite:['tax_profiles','contacts','compliance','owners','parties','group_profiles','licence_types','licences','licence_summary','ownership_status','kyc_evidence','kyc_rules','legal_structure_requirements','classification_pending_clients','legal_structure_tax_defaults','kyc_changes','engagements','tax_cases']}),
 leads:Object.freeze({top:[],suite:['leads']}),
 communications:Object.freeze({top:[],suite:['communications','tickets']}),
});
const GROUPS=Object.keys(WORKSPACE_GROUPS);
export function workspaceGroups(value){
 if(value===undefined||value===null)return null; // legacy clients still receive every group
 if(!Array.isArray(value)||value.some(item=>!GROUPS.includes(item)))throw Object.assign(Error('Invalid workspace group selection.'),{code:'INVALID_GROUPS'});
 return new Set(GROUPS.filter(item=>value.includes(item)));
}
export function wantsGroup(groups,group){return groups===null||groups===undefined||groups.has(group);}
export function workspaceModules(value){
 if(value===undefined)return null; // legacy clients still receive the complete shape
 if(!Array.isArray(value)||value.some(item=>!MODULES.includes(item)))throw Object.assign(Error('Invalid workspace module selection.'),{code:'INVALID_MODULES'});
 return new Set(MODULES.filter(item=>value.includes(item)));
}
export async function measureWorkspaceRead(role,phase,read,options={}){
 const now=options.now||(()=>performance.now()),log=options.log||((record)=>console.info('PCL_WORKSPACE_DB_TIMING',JSON.stringify(record)));
 const started=now();let ok=false;
 try{const result=await read();ok=true;return result;}
 finally{
  const elapsed_ms=Math.max(0,Math.round(now()-started));
  if(!ok||elapsed_ms>=1000||options.always===true){
   try{log({role:ROLES.has(role)?role:'UNKNOWN',phase:PHASES.has(phase)?phase:'unknown',elapsed_ms,ok});}catch{/* diagnostics must never break the read */}
  }
 }
}
