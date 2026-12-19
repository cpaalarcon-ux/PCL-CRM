// No user IDs, request bodies, credentials, raw exception strings, or query
// parameters are logged. Each fixed label identifies one implementation query.
const MODULES=['work_history','document_history'];
const ROLES=new Set(['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN','ADMIN']);
const PHASES=new Set(['landing_context','landing_tasks','permissions','section_batch_suite','document_page','lead_page','core_snapshot','staff_restrictions','suite_snapshot','finance_registers','lead_registers','people_registers','communications_registers','tax_registers','document_register','timesheet_register','staff_firm_register','client_status_register','contact_register','kyc_detail_register','work_history','document_history','policies','proposals','finance_capability','vault_access','total']);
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

