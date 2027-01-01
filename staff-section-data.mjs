import {sameAccessContext} from './staff-workspace-access-monitor.mjs';
// Phase 4A: detach expensive optional registers from the shared reference
// snapshot. Keep names and response shapes explicit, never infer "loaded"
// from an empty list. Existing releases without this protocol stay compatible.
export const SECTION_DATA=Object.freeze(['finance_registers','client_proposals','lead_registers','people_registers','communications_registers','tax_registers','document_register','timesheet_register','staff_firm_register','client_status_register','contact_register','kyc_detail_register','task_detail_register']);
export const FINANCE_KEYS=Object.freeze(['recurring_fees','invoices','payments','credit_notes','advance_movements','advances']);
export const SUITE_SECTION_KEYS=Object.freeze({finance_registers:FINANCE_KEYS,lead_registers:Object.freeze(['leads']),people_registers:Object.freeze(['leave','attendance','credentials','reviews']),communications_registers:Object.freeze(['communications','tickets']),tax_registers:Object.freeze(['tax_cases']),client_status_register:Object.freeze(['tax_profiles','compliance','engagements','classification_pending_clients']),contact_register:Object.freeze(['contacts']),kyc_detail_register:Object.freeze(['owners','parties','group_profiles','licence_types','licences','licence_summary','ownership_status','kyc_evidence','kyc_rules','legal_structure_requirements','legal_structure_tax_defaults','kyc_changes'])});
export const CORE_DATA=Object.freeze({document_register:Object.freeze(['documents']),timesheet_register:Object.freeze(['timesheets']),staff_firm_register:Object.freeze(['staff_firms']),task_detail_register:Object.freeze(['task_procedures','task_hours'])});
export const CORE_AREAS=Object.freeze({task_detail_register:'projects',document_register:'documents',timesheet_register:'time_hr',staff_firm_register:'staff_access',communications_registers:'communications',tax_registers:'projects',finance_registers:'billing_wip',lead_registers:'leads',people_registers:'time_hr',client_proposals:'clients',client_status_register:'clients',contact_register:'clients',kyc_detail_register:'clients'});
export const HISTORY_DATA=Object.freeze({
 work_history:Object.freeze(['work_periods','work_period_tasks','task_events']),
 document_history:Object.freeze(['workbook_batches'])
});
// Prepare only the default unscoped invoice page after authenticated landing.
// This is a read-plan hint; the server must independently authorize it, and
// the response cannot be adopted until the current workspace scope matches.
export function initialFinancePagePlan({previous,financeAccess,route,tab,firmId}){
 if(previous||financeAccess!==true||route?.view!=='finance'||route.scope||route.scoped||route.record||tab!=='Invoices')return null;
 return {page:0,query:'',firmId:firmId||null,register:'invoices',scope:null};
}
// filters: what the person chose above the list. The default list and no filters are the same read.
export function financePageRequestKey({page,query,firmId,register='invoices',scope=null,filters=null}){
 const own=filters&&(filters.view!=='all'||filters.sort!=='newest'||filters.size!==25||filters.from||filters.to||filters.basis!=='record'||filters.billing||filters.source)?filters:null;
 return JSON.stringify([page,query,firmId??null,register,scope?.kind==='client'?scope.id:null,scope?.kind==='project'?scope.id:null,own]);
}
export function sectionsForView(view){
 const result=[];
 if(view==='finance')result.push('finance_registers');
 if(view==='leads')result.push('lead_registers');
 if(['time','team'].includes(view))result.push('people_registers');
 if(['communications','clientfile'].includes(view))result.push('communications_registers');
 if(['home','tax','projects','task','clientfile'].includes(view))result.push('tax_registers');
 if(['home','clients','clientfile','projects','task','documents','audit'].includes(view))result.push('document_register');
 if(['home','time','team','projects','task'].includes(view))result.push('timesheet_register');
 if(view==='staff')result.push('staff_firm_register');
 // Partner/Manager only (see routeSections): task procedures and logged hours are read with the screens that show them.
 if(['home','task','projects','tax','workload','team','time'].includes(view))result.push('task_detail_register');
 if(['home','clients','clientfile','projects','task'].includes(view))result.push('client_status_register');
 if(['clients','clientfile','communications'].includes(view))result.push('contact_register');
 if(view==='clientfile')result.push('kyc_detail_register');
 return result;
}
// The client identity and summary are in the core snapshot. Detail registers
// follow the selected tab so a saved tab URL has the same read plan as a click.
export function clientProfileReadPlan(tab='overview',categoryCode=null){
 // The identity, projects and tasks are already scoped in the core snapshot.
 // Only Partner/Manager overview cards use the role-wide client-status register.
 // Other staff load the selected client's independent glance, not every client's status.
 if(['overview','glance'].includes(tab)&&['SUPERVISOR','ASSISTANT','INTERN'].includes(categoryCode))return {groups:[],workHistory:false};
 const groups={
  overview:['client_status_register'],
  glance:['client_status_register'],
  contacts:['contact_register','kyc_detail_register'],
  documents:['document_register','client_status_register','kyc_detail_register'],
  activity:['communications_registers','kyc_detail_register'],
  tax:['client_status_register','tax_registers'],
  setup:['client_status_register','tax_registers','document_register'],
  projects:['tax_registers','task_detail_register']
 };
 return {groups:groups[tab]||[],workHistory:tab==='projects'};
}
export function mergeSectionData(...groups){
 return SECTION_DATA.filter(key=>groups.some(group=>Array.isArray(group)&&group.includes(key)));
}
export function sectionForSuiteAction(action){
 if(needsFinanceData(action))return 'finance_registers';
 if(/^(?:communication-|letter-new$|ticket-)/.test(String(action||'')))return 'communications_registers';
 if(/^tax-amend$/.test(String(action||'')))return 'tax_registers';
 if(/^(?:compliance(?:-|$)|kyc-|owner-|party-|group-edit$|licence-|edd$)/.test(String(action||'')))return 'kyc_detail_register';
 if(/^contact-/.test(String(action||'')))return 'contact_register';
 if(/^(?:leave-|attendance-|credential-|review-|clock-)/.test(String(action||'')))return 'people_registers';
 return null;
}
export function needsFinanceData(action){
 return /^(?:invoice-|payment-|credit-|advance-|fee-|etims-record$|receipt-|share-(?:invoice|credit|payment|advance))/.test(String(action||''));
}
const sorted=values=>JSON.stringify([...new Set(values||[])].sort());
export function sameSectionAccess(snapshot,response){
 return (!snapshot?.access_context||sameAccessContext(snapshot.access_context,response))&&!!snapshot?.me?.staff_id&&snapshot.me.staff_id===response?.staff_id
  &&snapshot.me.category_code===response.category_code
  &&sorted(snapshot.me.allowed_areas)===sorted(response.allowed_areas)
  &&sorted(snapshot.me.restricted_rights)===sorted(response.restricted_rights)
  &&sorted((snapshot.firms||[]).map(f=>f.firm_id))===sorted(response.firm_ids);
}
export function sameWorkspaceRelease(response,commit,build){
 return !/^[a-f0-9]{40}$/i.test(commit||'')||(response?.commit===commit&&response?.build===build);
}
export const SECTION_TTL_MS=5*60*1000;
export function sectionFresh(loadedAt,now=Date.now()){
 return Number.isFinite(loadedAt)&&now>=loadedAt&&now-loadedAt<SECTION_TTL_MS;
}
export function applySectionData(snapshot,response,section){
 if(response?.section!==section||(!SECTION_DATA.includes(section)&&!Object.hasOwn(HISTORY_DATA,section))||!sameSectionAccess(snapshot,response))
  throw Error('Workspace access or session changed. Refresh before opening the area.');
 if(Object.hasOwn(HISTORY_DATA,section)){
  const keys=HISTORY_DATA[section];
  if(!keys.every(key=>Array.isArray(response.history?.[key])))throw Error('Workspace history did not load. Retry the section.');
  for(const key of keys)snapshot[key]=response.history[key];
  snapshot.workspace_modules=[...new Set([...(snapshot.workspace_modules||[]),section])];
  return snapshot;
 }
 if(Object.hasOwn(CORE_DATA,section)){
  const keys=CORE_DATA[section];if(!keys.every(key=>Array.isArray(response.core?.[key])))throw Error('The requested register did not load. Retry the section.');
  for(const key of keys)snapshot[key]=response.core[key];
  // Logged hours arrive beside the task list; copy them onto new task objects (never edit shared records).
  if(section==='task_detail_register'&&Array.isArray(snapshot.tasks)){
   const hours=new Map(response.core.task_hours.map(row=>[row.task_id,row.logged_hours]));
   snapshot.tasks=snapshot.tasks.map(task=>hours.has(task.task_id)?{...task,logged_hours:hours.get(task.task_id)}:task);
  }
 }else if(Object.hasOwn(SUITE_SECTION_KEYS,section)){
  const keys=SUITE_SECTION_KEYS[section];
  if(!keys.every(key=>Array.isArray(response.suite?.[key])))throw Error('The requested registers did not load. Retry the section.');
  snapshot.suite={...snapshot.suite,...Object.fromEntries(keys.map(key=>[key,response.suite[key]]))};
 }else{
  if(!Array.isArray(response.proposals))throw Error('Client proposals did not load. Retry the section.');
  snapshot.proposals=response.proposals;
 }
 snapshot.workspace_sections=mergeSectionData(snapshot.workspace_sections,[section]);
 return snapshot;
}

// Validate the full batch on a shallow working copy before committing any
// group. applySectionData replaces arrays and the suite object, never edits
// existing nested records. A malformed or stale result cannot partially load.
export function applySectionBatch(snapshot,response,keys){
 if(!Array.isArray(keys)||new Set(keys).size!==keys.length||!Array.isArray(response?.sections)||
    response.sections.length!==keys.length||!sameSectionAccess(snapshot,response))throw Error('Invalid workspace read batch.');
 const copy={...snapshot};
 for(const key of keys){
  const parts=response.sections.filter(part=>part.section===key);
  if(parts.length!==1)throw Error('Incomplete workspace read batch.');
  applySectionData(copy,parts[0],key);
 }
 Object.assign(snapshot,copy);
 return snapshot;
}

// Record invalidation follows successful writes only. Reads, rejected writes,
// session pulses and Messenger transport do not evict unrelated registers.
export function sectionsAffectedByMutation(action,{uploadKind='',file=false}={}){
 const a=String(action||''),keys=new Set();const add=(...group)=>group.forEach(x=>keys.add(x));
 if(file||uploadKind)add('document_register','document_history');
 if(['advance_receive','advance_refund','advance_transfer','fee_schedule_state','invoice_check','invoice_reset_to_draft',
  'invoice_void','invoice_write_off','invoice_narration','credit_note_narration','credit_note_return','credit_note_void'].includes(a))add('finance_registers');
 if(!/(?:_(?:save|create|update|delete|archive|restore|approve|verify|post|issue|submit|assign|remove|link|unlink|reverse|withdraw|decide|resolve|set|record|end|add|change|close|disable|reset|status|accept|reject|confirm|propose|apply|complete|review)|^clock$|^task_status|^tax_amend|^fee_schedule_generate_due)$/.test(a))return [...keys];
 if(/^(invoice|payment|credit_note|advance|fee_schedule|billing|staff_rate|budget|petty_cash|firm_expense|prior_receipt|prior_billing)_/.test(a))add('finance_registers');
 if(/^(client|compliance|kyc|owner|beneficial_owner|party|group_profile|licence|contact|engagement|edd|v3_client)_/.test(a))add('client_status_register','contact_register','kyc_detail_register','client_proposals');
 if(/^(project|task|work_period|month_work|ledger|v3_project|tax)_/.test(a))add('work_history','tax_registers','client_status_register');
 if(/^(project|task|v3_project|tax|procedure)_/.test(a))add('task_detail_register');
 if(/^(leave|attendance|credential|performance|timesheet|roster|review)_/.test(a)||a==='clock')add('people_registers','timesheet_register','task_detail_register');
 if(/^(communication|ticket|letter)_/.test(a))add('communications_registers');
 if(/^(document|incoming|workbook|evidence)_/.test(a))add('document_register','document_history','kyc_detail_register');
 if(/^(lead)_/.test(a))add('lead_registers');
 if(/^(staff|firm|account_link)_/.test(a))add(...SECTION_DATA,...Object.keys(HISTORY_DATA));
 return [...keys];
}
