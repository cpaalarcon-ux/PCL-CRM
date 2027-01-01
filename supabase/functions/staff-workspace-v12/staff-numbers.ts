// Staff numbers beside names (30 Dec 2026). The everyday pages show a colleague's staff number (the PCL number), not their title.
// The number is added after an action has answered, and only to people that answer already names: nobody new becomes visible.
export const STAFF_NUMBER_ACTIONS=new Set(['workspace','work_read','work_people','discussion_candidates','discussion_staff_directory','client_team_read','project_team','ledger_read','project_team_add','project_team_remove',
 'presence_team','task_team_workload','task_handover_candidates','task_workload_candidates','task_held_read','v3_review_candidates','v3_client_chart_read','client_onboarding_alloc_read',
 'document_grantees','bulk_setup_options','engagement_setup_options','forensic_get','forensic_staff_options',
 'firm_pay_grants','firm_pay_people','firm_pay_consultants','library_options','library_recipients','view_staff_options','social_access_read','tax_manager_read','second_factor_status','task_recipients','task_case_people','task_case_owners','settings_overview_readiness']);
const people=(value:any,found:any[]=[]):any[]=>{
 if(Array.isArray(value))for(const x of value)people(x,found);
 else if(value&&typeof value==='object'&&!(value instanceof Date)){
  if(typeof value.staff_id==='string'&&(value.category_code||value.full_name||value.staff_name))found.push(value);
  for(const x of Object.values(value))if(x&&typeof x==='object')people(x,found);
 }
 return found;
};
export async function addStaffNumbers(sql:any,action:string,result:any){
 if(!STAFF_NUMBER_ACTIONS.has(action))return result;
 // Two answers are large: only the workspace's people to assign and the ledger's reviewers are looked at.
 const rows=people(action==='workspace'?result?.candidates:action==='ledger_read'?result?.reviewers:result);if(!rows.length)return result;
 const ids=[...new Set(rows.map(x=>x.staff_id))];
 // The answer is already saved and allowed. If the numbers cannot be read, the names go out without them rather than the whole answer failing.
 let found:any[]=[];try{found=await sql`select staff_id,upper(login_id) as staff_number from erp_private.staff_members where staff_id=any(${ids}::uuid[]) and deleted_at is null`;}catch{/* names alone */}
 const numbers=new Map(found.map((x:any)=>[x.staff_id,x.staff_number]));
 for(const row of rows)row.staff_number=numbers.get(row.staff_id)||null;
 return result;
}
