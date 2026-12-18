// An opt-in read protocol. Omission is the legacy full response;
// an explicit empty selection defers both expensive register groups.
export const SECTION_DATA=Object.freeze(['finance_registers','client_proposals','lead_registers','people_registers']);
export const FINANCE_KEYS=Object.freeze(['recurring_fees','invoices','payments','credit_notes','advance_movements','advances']);
export const SUITE_SECTION_KEYS=Object.freeze({finance_registers:FINANCE_KEYS,lead_registers:Object.freeze(['leads']),people_registers:Object.freeze(['leave','attendance','credentials','reviews'])});
export function workspaceSections(value){
 if(value===undefined)return null;
 if(!Array.isArray(value)||value.some(key=>!SECTION_DATA.includes(key)))throw Error('Invalid workspace section selection.');
 return new Set(SECTION_DATA.filter(key=>value.includes(key)));
}
export function sectionAllowed(section,role,areas,off=[]){
 if(section==='work_history'||section==='document_history')return areas.includes('projects');
 if(section==='finance_registers')return ['PARTNER','MANAGER'].includes(role)&&areas.includes('billing_wip');
 if(section==='lead_registers')return ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(role)&&areas.includes('leads');
 if(section==='people_registers')return ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN'].includes(role)&&areas.includes('time_hr');
 if(section==='client_proposals')return ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(role)&&areas.includes('clients')&&!off.includes('client.view');
 return false;
}
export function sectionSuitePayload(section,suite){
 if(!Object.hasOwn(SUITE_SECTION_KEYS,section))throw Error('Invalid register group.');
 return Object.fromEntries(SUITE_SECTION_KEYS[section].map(key=>[key,Array.isArray(suite?.[key])?suite[key]:[]]));
}
export function financeSectionPayload(suite){return sectionSuitePayload('finance_registers',suite);}
// Select only the section's output. The invoker transaction, area check,
// role check and per-action right filters remain the caller's responsibility.
export const HISTORY_DATA=Object.freeze({
 work_history:Object.freeze(['work_periods','work_period_tasks','task_events']),
 document_history:Object.freeze(['workbook_batches'])
});
export function workspaceReadSection(value){
 if(typeof value!=='string'||(!SECTION_DATA.includes(value)&&!Object.hasOwn(HISTORY_DATA,value)))throw Error('Invalid workspace section.');
 return value;
}
