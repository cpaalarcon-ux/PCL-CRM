// No user IDs, request bodies, credentials, raw exception strings, or query
// parameters are logged. Each fixed label identifies one implementation query.
const MODULES=['work_history','document_history'];
const ROLES=new Set(['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN','ADMIN']);
const PHASES=new Set(['landing_context','landing_tasks','permissions','section_batch_suite','document_page','lead_page','core_snapshot','staff_restrictions','suite_snapshot','finance_registers','lead_registers','people_registers','communications_registers','tax_registers','document_register','timesheet_register','staff_firm_register','client_status_register','contact_register','kyc_detail_register','work_history','document_history','policies','proposals','finance_capability','vault_access','total','finance_invoice_page','finance_register_page','client_profile_page','people_page','timesheet_page','client_activity_page','communication_page','tax_case_page','section_context','prior_billing_access','rate_limit','auth_user','session_touch','scoped_connection','scoped_claims','scoped_actor','response_serialization','action_total']);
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
  try{options.trace?.record(phase,elapsed_ms,ok);}catch{/* diagnostics only */}
  if(!ok||elapsed_ms>=1000||options.always===true){
   try{log({role:ROLES.has(role)?role:'UNKNOWN',phase:PHASES.has(phase)?phase:'unknown',elapsed_ms,ok});}catch{/* diagnostics must never break the read */}
  }
 }
}


// A staging-only request trace contains fixed labels, a fresh opaque request ID,
// booleans and durations. Never retain a request body, account/session ID,
// credentials, SQL parameters, URLs, or exception text.
const TRACE_ACTIONS=new Set(['workspace','workspace_landing','workspace_context','workspace_section','workspace_record','finance_invoice_page','finance_register_page','communication_followup_list','discussion_badge']);
export function workspaceTraceAction(payload){
 if(payload?.action==='workspace_section'&&payload.section==='finance_registers'){
  if(payload.kind==='invoice_page')return 'finance_invoice_page';
  if(payload.kind==='finance_page')return 'finance_register_page';
 }
 return TRACE_ACTIONS.has(payload?.action)?payload.action:null;
}
export function createWorkspaceReadTrace(action,options={}){
 if(!TRACE_ACTIONS.has(action))return null;
 const now=options.now||(()=>performance.now()),start=options.started??now(),id=(options.id||(()=>crypto.randomUUID()))();
 const log=options.log||((record)=>console.info('PCL_WORKSPACE_REQUEST_TRACE',JSON.stringify(record)));
 const phases=[];let role='UNKNOWN',finished=false;
 const record=(phase,elapsed,ok)=>{
  if(finished||!PHASES.has(phase)||!Number.isFinite(elapsed)||phases.length>=64)return;
  phases.push({phase,elapsed_ms:Math.max(0,Math.round(elapsed)),ok:ok===true});
 };
 const measure=async(phase,read)=>{
  const entered=now();let ok=false;
  try{const value=await read();ok=true;return value;}
  finally{record(phase,now()-entered,ok);}
 };
 return {id,record,measure,setRole:value=>{role=ROLES.has(value)?value:'UNKNOWN';},
  finish(ok){
   if(finished)return;finished=true;
   const result={trace:id,role,action,elapsed_ms:Math.max(0,Math.round(now()-start)),ok:ok===true,phases:[...phases]};
   try{log(result);}catch{/* diagnostics must never break the read */}
   return result;
  }};
}
