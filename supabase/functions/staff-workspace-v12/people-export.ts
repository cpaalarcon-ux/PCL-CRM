// The Excel rows of the people, time and communication lists. The rows come from the same read as the page; only names are added.
import {workListFile,plainDay,kenyaDay,tag} from './work-list-export.ts';
import {staffTags} from './project-register-actions.ts';
const clock=(v:any)=>v?new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(v)):'';
const jobs=async(tx:any,ids:any[])=>new Map((ids.length?await tx`select p.project_id,p.project_name,c.company_name from erp_private.projects p join erp_private.clients c using(client_id) where p.project_id=any(${tx.array([...new Set(ids)])}::uuid[])`:[]).map((r:any)=>[r.project_id,r]));
export async function peopleFile(tx:any,a:any,kind:string,rows:any[],notes:string[]){
 const names=await staffTags(tx,rows.flatMap(r=>[r.staff_id,r.reviewed_by,r.verified_by])),of=await jobs(tx,rows.map(r=>r.project_id).filter(Boolean));
 return workListFile(tx,a,kind,rows.map(r=>{const job:any=of.get(r.project_id)||{};return {...r,...Object.fromEntries(['starts_on','ends_on','work_date','issue_date','expiry_date','start_date','end_date'].map(k=>[k,plainDay(r[k])])),
  person:tag(names.get(r.staff_id)),reviewer:tag(names.get(r.reviewed_by)),verifier:tag(names.get(r.verified_by)),project_name:job.project_name||'',client_name:job.company_name||'',busy:r.busy_season?'Yes':'',check:r.review_required?'Yes':'',
  in_at:clock(r.clock_in),out_at:clock(r.clock_out),bill:r.billable?'Yes':'No',...(r.hours==null?{}:{hours:Number(r.hours)}),...(r.cpd_hours==null?{}:{cpd_hours:Number(r.cpd_hours)}),...(r.allocation_percentage==null?{}:{allocation_percentage:Number(r.allocation_percentage)})};}),notes);
}
export async function communicationFile(tx:any,a:any,kind:string,rows:any[],withNames:boolean,notes:string[]){
 const names=await staffTags(tx,rows.flatMap(r=>[r.owner_id,r.requester_id,r.assigned_to])),ids=[...new Set(rows.map(r=>r.client_id).filter(Boolean))];
 const clients=new Map((withNames&&ids.length?await tx`select client_id,company_name from erp_private.clients where client_id=any(${tx.array(ids)}::uuid[])`:[]).map((r:any)=>[r.client_id,r.company_name]));
 const firms=new Map((await tx`select firm_id,firm_code from erp_private.firms`).map((r:any)=>[r.firm_id,r.firm_code]));
 return workListFile(tx,a,kind,rows.map(r=>({...r,client_name:clients.get(r.client_id)||'',firm_code:firms.get(r.firm_id)||'',owner:tag(names.get(r.owner_id)),requester:tag(names.get(r.requester_id)),holder:tag(names.get(r.assigned_to)),
  communication_date:plainDay(r.communication_date),followup_date:plainDay(r.followup_date),number:r.ticket_number?'ALC-'+r.ticket_number:'',opened_on:kenyaDay(r.created_at),answer_by:r.sla_due_at?`${kenyaDay(r.sla_due_at)} ${clock(r.sla_due_at)}`:'',
  late:r.sla_due_at&&!r.first_response_at&&new Date(r.sla_due_at)<new Date()&&!['Resolved','Closed'].includes(r.status)?'Yes':''})),notes);
}
// The document register: what each file is and where it stands, never the file itself.
export async function documentFile(tx:any,a:any,rows:any[],notes:string[]){
 const names=await staffTags(tx,rows.map(r=>r.uploaded_by)),ids=[...new Set(rows.map(r=>r.client_id).filter(Boolean))],firms=new Map((await tx`select firm_id,firm_code from erp_private.firms`).map((r:any)=>[r.firm_id,r.firm_code]));
 const clients=new Map<any,any>((ids.length?await tx`select client_id,company_name,kra_pin from erp_private.clients where client_id=any(${tx.array(ids)}::uuid[])`:[]).map((r:any)=>[r.client_id,r]));
 return workListFile(tx,a,'documents',rows.map(r=>({...r,client_name:clients.get(r.client_id)?.company_name||'',kra_pin:clients.get(r.client_id)?.kra_pin||'',firm_code:firms.get(r.handling_firm_id)||'',uploader:tag(names.get(r.uploaded_by)),
  period_from:plainDay(r.period_from),period_to:plainDay(r.period_to),uploaded_on:kenyaDay(r.uploaded_at),kept_until:plainDay(r.keep_until),archived_on:kenyaDay(r.archived_at),standing:!r.doc_type?'':r.replaced_by?'Replaced by a newer version':r.index_conflict?'More than one version':'Yes'})),notes);
}
