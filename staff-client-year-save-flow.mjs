// The server remains responsible for rights, verified year-end, chart checks and overlap protection.
// Creating a financial year is a write. Never retry it automatically or calculate a report as part of its confirmation.
export function createClientYearSaveFlow({projectId,request,onSaved}){
 return {
  options:{refreshWorkspace:false,successMessage:'Client year saved successfully.'},
  async save(form){
   const values=Object.fromEntries(form);
   const input={action:'ledger_period_create',project_id:projectId,starts_on:values.starts_on,ends_on:values.ends_on};
   const result=await request(input);
   if(typeof result?.period_id!=='string'||!result.period_id)throw Error('No new year reference was returned. Open the client accounting year list to verify the saved year before trying again.');
   return {period_id:result.period_id,project_id:projectId,starts_on:input.starts_on,ends_on:input.ends_on};
  },
  afterSave(result){onSaved(result);}
 };
}
