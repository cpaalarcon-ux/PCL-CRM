import {choice,date,fail,text,uuid} from './validation.mjs';
import {nairobiDate} from './workspace-rules.mjs';
import {projectNextStep,projectYear} from './project-register-rules.mjs';
// Read only. The project register lists every engagement the person may open, whatever its status; the calendar lists open work by its due day.
// Row access is decided by the database policies on projects and tasks, so both lists follow the same rules as the pages they open.
const PAGE=25,DAY_CAP=1000,LEADS=['PARTNER','MANAGER','SUPERVISOR'];
export async function projectRegisterAction(tx:any,a:any,p:any):Promise<any>{
 if(!['project_register','work_calendar'].includes(p.action))return undefined;
 if(![...LEADS,'ASSISTANT'].includes(a.category_code))fail(403,'This list is for Partners, Managers, Supervisors and Assistants.');
 const today=nairobiDate(),firm=p.firm_id?uuid(p.firm_id):null,service=text(p.service||'',40,false);
 if(p.action==='project_register'){
  const show=choice(p.status||'current',['current','Draft','Active','Archived','all']),search=text(p.search||'',120,false),offset=Math.min(100000,Math.max(0,Number.parseInt(p.offset,10)||0));
  const statuses=show==='current'?['Draft','Active']:show==='all'?['Draft','Active','Archived']:[show];
  const year=p.year?Number(p.year):null;if(year!==null&&(!Number.isInteger(year)||year<2000||year>2200))fail(400,'Choose a valid financial year.');
  // A client whose year end is not set has no financial year, so its projects are listed only when no year is chosen.
  const rows=await tx`with listed as (
    select p.project_id,p.client_id,p.handling_firm_id,p.project_name,p.service_code,p.status,p.tax_master,p.revision,p.created_at,p.owner_staff_id,
     c.company_name,c.year_end_month,c.year_end_day,f.firm_code,v.service_name,s.schedule_id is not null has_schedule,s.frequency,s.starts_on,s.ends_on,s.enabled,s.assigned_to,s.reviewer_id
    from erp_private.projects p join erp_private.clients c using(client_id) join erp_private.firms f on f.firm_id=p.handling_firm_id
    left join erp_private.services v on v.service_code=p.service_code
    left join lateral (select x.project_id schedule_id,x.frequency,x.starts_on,x.ends_on,x.enabled,x.assigned_to,x.reviewer_id from erp_private.project_schedules x where x.project_id=p.project_id and x.deleted_at is null) s on true
    where p.deleted_at is null and c.deleted_at is null and p.client_hold is null and p.status=any(${statuses}::text[])
     and (${firm}::uuid is null or p.handling_firm_id=${firm}::uuid) and (${service}='' or p.service_code=${service})
     and (${search}='' or strpos(lower(c.company_name||' '||p.project_name),lower(${search}))>0)
     and (${year}::int is null or c.year_end_month is not null and c.year_end_day is not null
      and coalesce(s.starts_on,p.created_at::date)<=(make_date(${year}::int,c.year_end_month,1)+interval '1 month'-interval '1 day')::date
      and coalesce(s.ends_on,'infinity'::date)>(make_date(${year}::int-1,c.year_end_month,1)+interval '1 month'-interval '1 day')::date)
   )
   select listed.*,count(*) over()::int total_count from listed order by lower(company_name),lower(project_name),project_id limit ${PAGE} offset ${offset}`;
  const ids=rows.map((r:any)=>r.project_id);
  const counts=ids.length?await tx`select t.project_id,count(*)::int open,count(*) filter(where (t.due_at at time zone 'Africa/Nairobi')::date<${today}::date)::int overdue,
    count(*) filter(where t.assigned_to is null)::int unassigned,count(*) filter(where t.status='In Review')::int in_review,min(t.due_at) next_due
   from erp_private.tasks t where t.project_id=any(${ids}::uuid[]) and t.deleted_at is null and t.status not in ('Completed','Cancelled') group by t.project_id`:[];
  const holds=ids.length?await tx`select x.project_id,erp_private.onboarding_project_hold(x.project_id)::text hold_on from erp_private.projects x where x.project_id=any(${ids}::uuid[])`:[];
  const count=new Map(counts.map((r:any)=>[r.project_id,r])),hold=new Map(holds.map((r:any)=>[r.project_id,r.hold_on]));
  const items=rows.map((r:any)=>{
   const {total_count,year_end_month,year_end_day,...row}=r,n:any=count.get(r.project_id)||{open:0,overdue:0,unassigned:0,in_review:0,next_due:null},ends=r.ends_on&&(r.ends_on instanceof Date?r.ends_on.toISOString():String(r.ends_on)).slice(0,10);
   const facts={status:r.status,hold_on:hold.get(r.project_id)||null,has_schedule:r.has_schedule,schedule_enabled:!!r.enabled,schedule_ended:!!ends&&ends<=today,open:n.open,overdue:n.overdue,unassigned:n.unassigned,in_review:n.in_review};
   return {...row,...facts,next_due:n.next_due,financial_year:projectYear(r,today),next:projectNextStep(facts,['PARTNER','MANAGER'].includes(a.category_code))};
  });
  const services=await tx`select service_code,service_name from erp_private.services order by service_name`;
  return {as_at:new Date().toISOString(),items,total:Number(rows[0]?.total_count||0),offset,page_size:PAGE,services};
 }
 const month=text(p.month||today.slice(0,7),7);if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))fail(400,'Choose a valid month.');
 const from=date(month+'-01'),lead=LEADS.includes(a.category_code),scope=choice(p.scope||'mine',['mine','team']);if(scope==='team'&&!lead)fail(403,'The team calendar is for Supervisors, Managers and Partners.');
 // Two kinds of date, never mixed: the day the work is due inside the firm, and the verified statutory deadline recorded on the work procedure.
 const rows=await tx`with work as (
   select t.task_id,t.task_name,t.status,t.assigned_to,t.period_start,t.period_end,c.company_name client_name,f.firm_code,coalesce(v.service_name,p.service_code) service_name,w.profile,w.stage,
    (t.due_at at time zone 'Africa/Nairobi')::date due_on,(nullif(w.details->>'statutory_due_on',''))::date statutory_on
   from erp_private.tasks t join erp_private.projects p on p.project_id=t.project_id join erp_private.clients c on c.client_id=p.client_id join erp_private.firms f on f.firm_id=p.handling_firm_id
   left join erp_private.services v on v.service_code=p.service_code left join erp_private.task_procedures w on w.task_id=t.task_id
   left join erp_private.project_schedules s on s.project_id=p.project_id and s.deleted_at is null
   where t.deleted_at is null and t.status not in ('Completed','Cancelled') and p.deleted_at is null and p.status='Active' and p.client_hold is null
    and (${firm}::uuid is null or p.handling_firm_id=${firm}::uuid) and (${service}='' or p.service_code=${service})
    and (${scope==='team'}::boolean or t.assigned_to=${a.staff_id}::uuid or (${lead}::boolean and coalesce(w.reviewer_id,s.reviewer_id)=${a.staff_id}::uuid))
  ),days as (
   select work.*,'due' kind,due_on on_day from work union all select work.*,'statutory',statutory_on from work where statutory_on is not null
  )
  select task_id,task_name,status,assigned_to,period_start,period_end,client_name,firm_code,service_name,profile,stage,kind,on_day::text on_day,on_day<${today}::date late,count(*) over()::int total_count
  from days where on_day>=${from}::date and on_day<(${from}::date+interval '1 month')::date order by on_day,kind desc,lower(client_name),task_id limit ${DAY_CAP}`;
 const services=await tx`select service_code,service_name from erp_private.services order by service_name`;
 return {as_at:new Date().toISOString(),month,scope,lead,today,items:rows.map(({total_count,...r}:any)=>r),total:Number(rows[0]?.total_count||0),services};
}
