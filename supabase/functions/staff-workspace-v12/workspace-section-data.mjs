// An opt-in read protocol. Omission is the legacy full response;
// an explicit empty selection defers both expensive register groups.
export const SECTION_DATA=Object.freeze(['finance_registers','client_proposals','lead_registers','people_registers','communications_registers','tax_registers','document_register','timesheet_register','staff_firm_register','client_status_register','contact_register','kyc_detail_register','task_detail_register']);
export const FINANCE_KEYS=Object.freeze(['recurring_fees','invoices','payments','credit_notes','advance_movements','advances']);
export const SUITE_SECTION_KEYS=Object.freeze({finance_registers:FINANCE_KEYS,lead_registers:Object.freeze(['leads']),people_registers:Object.freeze(['leave','attendance','credentials','reviews']),communications_registers:Object.freeze(['communications','tickets']),tax_registers:Object.freeze(['tax_cases']),client_status_register:Object.freeze(['tax_profiles','compliance','engagements','classification_pending_clients']),contact_register:Object.freeze(['contacts']),kyc_detail_register:Object.freeze(['owners','parties','group_profiles','licence_types','licences','licence_summary','ownership_status','kyc_evidence','kyc_rules','legal_structure_requirements','legal_structure_tax_defaults','kyc_changes'])});
export const CORE_DATA=Object.freeze({document_register:Object.freeze(['documents']),timesheet_register:Object.freeze(['timesheets']),staff_firm_register:Object.freeze(['staff_firms']),task_detail_register:Object.freeze(['task_procedures','task_hours'])});
export function workspaceSections(value){
 if(value===undefined)return null;
 if(!Array.isArray(value)||value.some(key=>!SECTION_DATA.includes(key)))throw Error('Invalid workspace section selection.');
 return new Set(SECTION_DATA.filter(key=>value.includes(key)));
}
export function sectionAllowed(section,role,areas,off=[]){
 if(section==='work_history'||section==='document_history')return areas.includes('projects');
 if(section==='finance_registers')return ['PARTNER','MANAGER'].includes(role)&&areas.includes('billing_wip');
 // Only roles whose record scope does not depend on task procedures may defer them.
 if(section==='task_detail_register')return ['PARTNER','MANAGER'].includes(role)&&areas.includes('projects')&&!off.includes('task.view');
 if(section==='lead_registers')return ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(role)&&areas.includes('leads');
 if(section==='people_registers')return ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN'].includes(role)&&areas.includes('time_hr');
 if(['client_status_register','contact_register','kyc_detail_register'].includes(section))return areas.includes('clients');
 if(section==='communications_registers')return areas.includes('communications');
 if(section==='tax_registers')return areas.includes('projects');
 if(section==='document_register')return areas.includes('documents');
 if(section==='timesheet_register')return areas.includes('time_hr');
 if(section==='staff_firm_register')return areas.includes('staff_access');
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

// A navigation may need several related groups. Validate the entire read plan
// before performing any read; a denied group rejects the whole request.
export function workspaceReadBatch(value){
 if(!Array.isArray(value)||!value.length||value.length>SECTION_DATA.length+Object.keys(HISTORY_DATA).length)throw Error('Invalid workspace read batch.');
 const keys=value.map(workspaceReadSection);
 if(new Set(keys).size!==keys.length)throw Error('Duplicate workspace section.');
 return keys;
}
