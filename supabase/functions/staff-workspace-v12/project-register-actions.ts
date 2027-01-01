import {choice,date,fail,text,uuid} from './validation.mjs';
import {nairobiDate} from './workspace-rules.mjs';
import {projectNextStep,projectYear} from './project-register-rules.mjs';
import {workList} from './work-list-rules.mjs';
import {workGroup} from './work-groups.mjs';
// Read only. The project register lists every engagement the person may open, whatever its status; the calendar lists open work by its due day.
// Row access is decided by the database policies on projects and tasks, so both lists follow the same rules as the pages they open.
const PAGE=25,DAY_CAP=1000,LEADS=['PARTNER','MANAGER','SUPERVISOR'];
// The first name and staff number of the people on a list, for its Excel file.
export async function staffTags(tx:any,ids:any[]){const want=[...new Set(ids.filter(Boolean))];return new Map((want.length?await tx`select x.id,erp_private.staff_tag(x.id) tag from unnest(${tx.array(want)}::uuid[]) x(id)`:[]).map((r:any)=>[r.id,typeof r.tag==='string'?JSON.parse(r.tag):r.tag]));}
export async function projectRegisterAction(tx:any,a:any,p:any):Promise<any>{
 if(!['project_register','work_calendar'].includes(p.action))return undefined;
 if(![...LEADS,'ASSISTANT'].includes(a.category_code))fail(403,'This list is for Partners, Managers, Supervisors and Assistants.');
 const today=nairobiDate(),firm=p.firm_id?uuid(p.firm_id):null,service=text(p.service||'',40,false),group=p.work?workGroup(text(p.work,40)):null;if(p.work&&!group)fail(400,'Choose a listed area of work.');
 if(p.action==='project_register'){
  // `status` is the request of a page opened before the views came; it names the same lists.
  const old=choice(p.status||'current',['current','Draft','Active','Archived','all']),search=text(p.search||'',120,false),q=workList('projects',p,({Draft:'draft',Active:'active',Archived:'closed'} as any)[old]||old,PAGE),offset=q.offset,person=p.staff_id?uuid(p.staff_id):null;
  const year=p.year?Number(p.year):null;if(year!==null&&(!Number.isInteger(year)||year<2000||year>2200))fail(400,'Choose a valid financial year.');
  // A client whose year end is not set has no financial year, so its projects are listed only when no year is chosen.
  const rows=await tx`with listed as (
    select p.project_id,p.client_id,p.handling_firm_id,p.project_name,p.service_code,p.status,p.tax_master,p.revision,p.created_at,p.owner_staff_id,
     c.company_name,c.year_end_month,c.year_end_day,f.firm_code,v.service_name,s.schedule_id is not null has_schedule,erp_private.onboarding_project_hold(p.project_id)::text hold_on,s.frequency,s.starts_on,s.ends_on,s.enabled,s.assigned_to,s.reviewer_id
    from erp_private.projects p join erp_private.clients c using(client_id) join erp_private.firms f on f.firm_id=p.handling_firm_id
    left join erp_private.services v on v.service_code=p.service_code
    left join lateral (select x.project_id schedule_id,x.frequency,x.starts_on,x.ends_on,x.enabled,x.assigned_to,x.reviewer_id from erp_private.project_schedules x where x.project_id=p.project_id and x.deleted_at is null) s on true
    where p.deleted_at is null and c.deleted_at is null and p.client_hold is null and p.status in ('Draft','Active','Archived')
     and (${person}::uuid is null or ${person}::uuid in (p.owner_staff_id,s.assigned_to,s.reviewer_id))
     and (${firm}::uuid is null or p.handling_firm_id=${firm}::uuid) and (${service}='' or p.service_code=${service}) and (${group?tx.array(group.services):null}::text[] is null or p.service_code=any(${group?tx.array(group.services):null}::text[]))
     and (${search}='' or strpos(lower(c.company_name||' '||p.project_name),lower(${search}))>0)
     and (${year}::int is null or c.year_end_month is not null and c.year_end_day is not null
      and coalesce(s.starts_on,p.created_at::date)<=(make_date(${year}::int,c.year_end_month,1)+interval '1 month'-interval '1 day')::date
      and coalesce(s.ends_on,'infinity'::date)>(make_date(${year}::int-1,c.year_end_month,1)+interval '1 month'-interval '1 day')::date)
   ), work as (
   select t.project_id,count(*)::int open,count(*) filter(where (t.due_at at time zone 'Africa/Nairobi')::date<${today}::date)::int overdue,
    count(*) filter(where t.assigned_to is null)::int unassigned,count(*) filter(where t.status='In Review')::int in_review,min(t.due_at) next_due
   from erp_private.tasks t where t.project_id in (select project_id from listed) and t.deleted_at is null and t.status not in ('Completed','Cancelled') group by t.project_id
   ), facts as materialized (select listed.*,coalesce(w.open,0) open,coalesce(w.overdue,0) overdue,coalesce(w.unassigned,0) unassigned,coalesce(w.in_review,0) in_review,w.next_due from listed left join work w using(project_id)),
   counted as (select count(*) filter(where status<>'Archived')::int "current",count(*)::int "all",count(*) filter(where status='Active')::int active,count(*) filter(where status='Draft')::int draft,count(*) filter(where status='Active' and overdue>0)::int overdue,
     count(*) filter(where status='Active' and unassigned>0)::int unassigned,count(*) filter(where status<>'Archived' and hold_on is not null)::int hold,count(*) filter(where status='Archived')::int closed,
     count(*) filter(where status='Active' and has_schedule and enabled and coalesce(ends_on,'infinity'::date)>${today}::date)::int running,count(*) filter(where status='Active' and has_schedule and not enabled and coalesce(ends_on,'infinity'::date)>${today}::date)::int paused,
     count(*) filter(where status='Active' and has_schedule and ends_on<=${today}::date)::int schedule_ended,count(*) filter(where status='Active' and not has_schedule)::int no_schedule from facts)
   select page.*,to_jsonb(counted) view_counts from counted left join lateral (select * from facts f where case ${q.view} when 'current' then f.status<>'Archived' when 'active' then f.status='Active' when 'draft' then f.status='Draft' when 'closed' then f.status='Archived'
      when 'overdue' then f.status='Active' and f.overdue>0 when 'unassigned' then f.status='Active' and f.unassigned>0 when 'hold' then f.status<>'Archived' and f.hold_on is not null
      when 'running' then f.status='Active' and f.has_schedule and f.enabled and coalesce(f.ends_on,'infinity'::date)>${today}::date when 'paused' then f.status='Active' and f.has_schedule and not f.enabled and coalesce(f.ends_on,'infinity'::date)>${today}::date when 'schedule_ended' then f.status='Active' and f.has_schedule and f.ends_on<=${today}::date when 'no_schedule' then f.status='Active' and not f.has_schedule else true end
     order by case when ${q.sort}='due' then f.next_due end nulls last,case when ${q.sort}='overdue' then f.overdue end desc nulls last,case when ${q.sort}='newest' then f.created_at end desc nulls last,lower(f.company_name),lower(f.project_name),f.project_id limit ${q.size} offset ${offset}) page on true
    order by case when ${q.sort}='due' then page.next_due end nulls last,case when ${q.sort}='overdue' then page.overdue end desc nulls last,case when ${q.sort}='newest' then page.created_at end desc nulls last,lower(page.company_name),lower(page.project_name),page.project_id`;
  const counts=typeof rows[0].view_counts==='string'?JSON.parse(rows[0].view_counts):rows[0].view_counts;
  const items=rows.filter((r:any)=>r.project_id).map((r:any)=>{
   const {view_counts,year_end_month,year_end_day,...row}=r,n:any=r,ends=r.ends_on&&(r.ends_on instanceof Date?r.ends_on.toISOString():String(r.ends_on)).slice(0,10);
   const facts={status:r.status,hold_on:r.hold_on||null,has_schedule:r.has_schedule,schedule_enabled:!!r.enabled,schedule_ended:!!ends&&ends<=today,open:n.open,overdue:n.overdue,unassigned:n.unassigned,in_review:n.in_review};
   return {...row,...facts,next_due:n.next_due,financial_year:projectYear(r,today),next:projectNextStep(facts,['PARTNER','MANAGER'].includes(a.category_code))};
  });
  if(q.out){
   const {workListFile,plainDay,kenyaDay,tag}=await import('./work-list-export.ts'),names=await staffTags(tx,items.flatMap((r:any)=>r.has_schedule?[r.assigned_to,r.reviewer_id]:[r.owner_staff_id]));
   return {file:await workListFile(tx,a,'projects',items.map((r:any)=>({...r,state:r.hold_on?'On hold':r.status==='Archived'?'Closed':r.status,year_end:r.financial_year?.ends_on||null,starts_on:plainDay(r.starts_on),ends_on:plainDay(r.ends_on),next_due:kenyaDay(r.next_due),next_step:r.next.text,
     preparer:tag(names.get(r.has_schedule?r.assigned_to:r.owner_staff_id)),reviewer:r.has_schedule?tag(names.get(r.reviewer_id)):''})),['View: '+q.view.replaceAll('_',' '),year?'Financial year '+year:'',group?'Area of work: '+group.title:'',service?'Service: '+service:'',search?'Search: '+search:''])};
  }
  const services=await tx`select service_code,service_name from erp_private.services order by service_name`;
  return {as_at:new Date().toISOString(),items,total:counts[q.view],counts,view:q.view,sort:q.sort,offset,page_size:q.size,services};
 }
 const month=text(p.month||today.slice(0,7),7);if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))fail(400,'Choose a valid month.');
 const q=workList('calendar',p),cap=q.out?q.size:DAY_CAP,from=date(month+'-01'),lead=LEADS.includes(a.category_code),scope=choice(p.scope||'mine',['mine','team']);if(scope==='team'&&!lead)fail(403,'The team calendar is for Supervisors, Managers and Partners.');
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
  ),inmonth as materialized(select *,on_day<${today}::date late from days where on_day>=${from}::date and on_day<(${from}::date+interval '1 month')::date),
  counted as(select jsonb_build_object('all',count(*),'late',count(*) filter(where late),'work',count(*) filter(where kind='due'),'statutory',count(*) filter(where kind='statutory')) views from inmonth)
  select counted.views,d.* from counted left join lateral(select task_id,task_name,status,assigned_to,period_start::text period_start,period_end::text period_end,client_name,firm_code,service_name,profile,stage,kind,on_day::text on_day,late,count(*) over()::int total_count
  from inmonth where case ${q.view}::text when 'late' then late when 'work' then kind='due' when 'statutory' then kind='statutory' else true end order by on_day,kind desc,lower(client_name),task_id limit ${cap}) d on true order by d.on_day,d.kind desc,lower(d.client_name),d.task_id`;
 const views=typeof rows[0].views==='string'?JSON.parse(rows[0].views):rows[0].views,items=rows.filter((r:any)=>r.task_id).map(({total_count,views:_,...r}:any)=>r);
 if(q.out){const {workListFile,tag}=await import('./work-list-export.ts'),people=await staffTags(tx,items.map((i:any)=>i.assigned_to));
  return {file:await workListFile(tx,a,'calendar',items.map((i:any)=>({...i,kind_text:i.kind==='statutory'?'Statutory deadline':'Work due',holder:tag(people.get(i.assigned_to)),status:i.status==='Pending'?'Not started':i.status,late_text:i.late?'Yes':''})),['Month: '+month,scope==='team'?'Team':'My work','View: '+q.view,service?'Service: '+service:''])};}
 const services=await tx`select service_code,service_name from erp_private.services order by service_name`;
 return {as_at:new Date().toISOString(),month,scope,lead,today,view:q.view,views,items,total:Number(rows[0]?.total_count||0),services};
}
