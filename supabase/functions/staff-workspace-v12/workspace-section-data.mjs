// An opt-in read protocol. Omission is the legacy full response;
// an explicit empty selection defers both expensive register groups.
export const SECTION_DATA=Object.freeze(['finance_registers','client_proposals']);
export const FINANCE_KEYS=Object.freeze(['recurring_fees','invoices','payments','credit_notes','advance_movements','advances']);
export function workspaceSections(value){
 if(value===undefined)return null;
 if(!Array.isArray(value)||value.some(key=>!SECTION_DATA.includes(key)))throw Error('Invalid workspace section selection.');
 return new Set(SECTION_DATA.filter(key=>value.includes(key)));
}
export function sectionAllowed(section,role,areas,off=[]){
 if(section==='work_history'||section==='document_history')return areas.includes('projects');
 if(section==='finance_registers')return ['PARTNER','MANAGER'].includes(role)&&areas.includes('billing_wip');
 if(section==='client_proposals')return ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(role)&&areas.includes('clients')&&!off.includes('client.view');
 return false;
}
export function financeSectionPayload(suite){
 return Object.fromEntries(FINANCE_KEYS.map(key=>[key,Array.isArray(suite?.[key])?suite[key]:[]]));
}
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
