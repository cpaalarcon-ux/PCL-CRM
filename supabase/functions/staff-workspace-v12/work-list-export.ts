import {workbook,XLSX} from './billing-reports.ts';
import {executiveFileName} from './invoice-pdf.mjs';
import {today} from './suite-actions.ts';
import {WORK_EXPORT_LIMIT} from './work-list-rules.mjs';
import {fail} from './validation.mjs';
// The Excel file of a work list: every record the list matches, read with the same query and the same access as the list on screen.
const c=(key:string,label:string,type?:'date'|'number')=>({key,label,type,sum:false});
const LISTS:Record<string,{title:string,table:string,columns:any[]}>={
 projects:{title:'Projects',table:'projects',columns:[c('firm_code','Firm'),c('company_name','Client'),c('project_name','Project'),c('service_name','Service'),c('state','Status'),c('year_end','Financial year to','date'),c('frequency','Schedule'),c('starts_on','Starts','date'),c('ends_on','Ends','date'),c('preparer','Preparer'),c('reviewer','Reviewer'),c('open','Open tasks','number'),c('overdue','Overdue tasks','number'),c('next_due','Next due','date'),c('next_step','Next step')]},
 tasks:{title:'Tasks',table:'tasks',columns:[c('client_name','Client'),c('kra_pin','KRA PIN'),c('project_name','Project'),c('service_name','Service'),c('task_name','Task'),c('period_start','Period from','date'),c('period_end','Period to','date'),c('status','Status'),c('preparer','With'),c('reviewer','Reviewer'),c('due_on','Due','date'),c('late','Overdue'),c('held_reason','Held because')]},
 stage:{title:'Work to review',table:'tasks',columns:[c('client_name','Client'),c('kra_pin','KRA PIN'),c('service_name','Service'),c('task_name','Task'),c('period_start','Period from','date'),c('period_end','Period to','date'),c('stage','Stage'),c('preparer','Prepared by'),c('reviewer','Reviewer'),c('due_on','Due','date'),c('late','Overdue'),c('waiting_days','Working days waiting','number')]},
 escalations:{title:'Escalations',table:'escalation_cases',columns:[c('case_no','Number','number'),c('client_name','Client'),c('project_name','Project'),c('task_name','Task'),c('category','Reason'),c('severity','How urgent'),c('status','Status'),c('raised','Raised by'),c('asked','Asked'),c('raised_on','Raised on','date'),c('answer_on','Answer by','date'),c('late_answer','Late'),c('action_owner','Action for'),c('action_due','Action due','date')]},
 clients:{title:'Clients',table:'clients',columns:[c('company_name','Client'),c('kra_pin','KRA PIN'),c('client_status','Status'),c('manager','Assigned manager'),c('primary_sector','Sector'),c('legal_structure','Legal structure'),c('active_projects','Active projects','number'),c('open_tasks','Open tasks','number'),c('overdue_tasks','Overdue tasks','number'),c('next_deadline','Next deadline','date'),c('kyc','KYC'),c('tax','Tax profile'),c('opening','Opening balance')]},
 kra:{title:'KRA notices',table:'kra_cases',columns:[c('client_name','Client'),c('notice_reference','KRA reference'),c('notice_type','Notice'),c('tax_head','Tax'),c('period_start','Period from','date'),c('period_end','Period to','date'),c('notice_date','Date on the notice','date'),c('deadline_date','Deadline','date'),c('days_left','Days left','number'),c('status','Status'),c('stage','Stage'),c('open_flags','Open flags'),c('missing_requests','Documents missing','number'),c('task_assignee_name','Task with')]},
};
// A day in Kenya. A plain date column is already a day, so it is not moved.
export const kenyaDay=(v:any)=>v?new Date(new Date(v).getTime()+3*3600e3).toISOString().slice(0,10):null;
export const plainDay=(v:any)=>v?(v instanceof Date?v.toISOString():String(v)).slice(0,10):null;
// One name and the staff number, as on the pages.
export const tag=(v:any)=>v?typeof v==='string'?v:[String(v.full_name||'').split(' ')[0],v.staff_number].filter(Boolean).join(' · '):'';
export async function workListFile(tx:any,a:any,kind:string,rows:any[],notes:string[]){
 if(rows.length>WORK_EXPORT_LIMIT)fail(400,`More than ${WORK_EXPORT_LIMIT} records match. Add a filter first.`);
 const {title,table,columns}=LISTS[kind],said=[...notes.filter(Boolean),'As at '+today()],base64=await workbook(title,said,columns,rows,[],'');
 await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,${table},'WORK_LIST_EXPORT',${'list:'+kind},${tx.json({list:kind,rows:rows.length,filters:said})})`;
 return {file_name:executiveFileName(title.toUpperCase(),'','PCL',today(),today()).replace(/\.pdf$/i,'')+'.xlsx',mime_type:XLSX,base64,rows:rows.length};
}
