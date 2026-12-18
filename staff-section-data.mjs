// Phase 4A: detach expensive optional registers from the shared reference
// snapshot. Keep names and response shapes explicit, never infer "loaded"
// from an empty list. Existing releases without this protocol stay compatible.
export const SECTION_DATA=Object.freeze(['finance_registers','client_proposals','lead_registers','people_registers']);
export const FINANCE_KEYS=Object.freeze(['recurring_fees','invoices','payments','credit_notes','advance_movements','advances']);
export const SUITE_SECTION_KEYS=Object.freeze({finance_registers:FINANCE_KEYS,lead_registers:Object.freeze(['leads']),people_registers:Object.freeze(['leave','attendance','credentials','reviews'])});
export const HISTORY_DATA=Object.freeze({
 work_history:Object.freeze(['work_periods','work_period_tasks','task_events']),
 document_history:Object.freeze(['workbook_batches'])
});
export function sectionsForView(view){
 if(view==='finance')return ['finance_registers'];
 if(view==='leads')return ['lead_registers'];
 if(view==='time'||view==='team')return ['people_registers'];
 return [];
}
export function mergeSectionData(...groups){
 return SECTION_DATA.filter(key=>groups.some(group=>Array.isArray(group)&&group.includes(key)));
}
export function sectionForSuiteAction(action){
 if(needsFinanceData(action))return 'finance_registers';
 if(/^(?:leave-|attendance-|credential-|review-|clock-)/.test(String(action||'')))return 'people_registers';
 return null;
}
export function needsFinanceData(action){
 return /^(?:invoice-|payment-|credit-|advance-|fee-|etims-record$|receipt-|share-(?:invoice|credit|payment|advance))/.test(String(action||''));
}
const sorted=values=>JSON.stringify([...new Set(values||[])].sort());
export function sameSectionAccess(snapshot,response){
 return !!snapshot?.me?.staff_id&&snapshot.me.staff_id===response?.staff_id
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
 if(Object.hasOwn(SUITE_SECTION_KEYS,section)){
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
