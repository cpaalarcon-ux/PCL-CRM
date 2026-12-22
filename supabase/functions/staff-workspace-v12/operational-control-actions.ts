// Read-only exception summaries. Invoker RLS, authorised firm filters and
// existing area/action rights are checked by the router before calling.
import {fail,uuid} from './validation.mjs';
export async function operationalControlRead(tx:any,p:any){
 const firm=p.firm_id?uuid(p.firm_id):null;
 if(firm&&!(await tx`select erp_private.firm_allowed(${firm}::uuid) ok`)[0]?.ok)fail(403,'This firm is unavailable.');
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
 if(p.kind==='work'){
  const month=String(p.month||'');if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))fail(400,'Choose a valid work month.');
  const [r]=await tx`with visible as materialized (
   select t.task_id,t.task_name,t.status,t.due_at::text due_at,t.assigned_to,p.project_id,p.client_id,c.company_name
   from erp_private.tasks t join erp_private.projects p using(project_id) join erp_private.clients c using(client_id)
   where t.deleted_at is null and p.deleted_at is null and c.deleted_at is null
    and t.status in ('Pending','Waiting on client','Blocked','Returned','In Review','Pending manager')
    and t.period_start < ${month+'-01'}::date+interval '1 month' and t.period_end>=${month+'-01'}::date
    and (${firm}::uuid is null or p.handling_firm_id=${firm}::uuid)
  ) select count(*) filter(where status='Pending')::int pending_tasks,count(distinct client_id) filter(where status='Pending')::int pending_clients,
    count(*) filter(where status='Waiting on client')::int waiting_tasks,count(distinct client_id) filter(where status='Waiting on client')::int waiting_clients,
    count(*) filter(where status in ('In Review','Pending manager'))::int review_tasks,
    count(*) filter(where status in ('Blocked','Returned'))::int blocked_tasks,
    coalesce((select jsonb_agg(x order by x.due_at nulls last,x.task_id) from (select v.*,erp_private.staff_name(v.assigned_to) owner,
    (select string_agg(distinct erp_private.staff_name(s.reviewer_id),', ' order by erp_private.staff_name(s.reviewer_id)) from erp_private.project_schedules s where s.project_id=v.project_id and s.deleted_at is null) reviewer
    from (select * from visible order by due_at nulls last,task_id limit 25) v) x),'[]'::jsonb) rows
   from visible`;
  return {...r,month,today,scope:'Tasks with a recorded period overlapping the selected month; ungenerated work is not counted.'};
 }
 if(p.kind==='notices'){
  const [r]=await tx`with visible as materialized (
   select k.case_id,k.client_id,c.company_name,k.notice_type,k.status,k.deadline_date::text deadline_date,
    erp_private.staff_name(c.owner_staff_id) owner
   from erp_private.kra_cases k join erp_private.clients c using(client_id)
   where k.status in ('Open','Responded') and c.deleted_at is null and erp_private.kra_case_allowed(k.case_id)
    and (${firm}::uuid is null or k.handling_firm_id=${firm}::uuid)
  ) select count(*)::int total,count(*) filter(where deadline_date<${today})::int overdue,
   coalesce((select jsonb_agg(x order by x.deadline_date nulls last,x.case_id) from (select * from visible order by deadline_date nulls last,case_id limit 25) x),'[]'::jsonb) rows
  from visible`;
  return {...r,today};
 }
 if(p.kind==='profiles'){
  const [r]=await tx`with clients as materialized (
   select c.client_id,c.company_name,erp_private.staff_name(c.owner_staff_id) owner from erp_private.clients c
   where c.deleted_at is null and erp_private.client_allowed(c.client_id)
    and (${firm}::uuid is null or exists(select 1 from erp_private.client_firm_links l where l.client_id=c.client_id and l.firm_id=${firm} and l.deleted_at is null))
  ), visible as materialized (
   select c.*,p.effective_to::text expires_on,
    case when p.profile_id is null then 'Missing verified current profile'
     when p.effective_to<=${today}::date+30 and not exists(select 1 from erp_private.client_tax_profiles n where n.client_id=c.client_id and n.deleted_at is null and n.status='Verified'
      and n.effective_from=p.effective_to+1 and n.effective_to>p.effective_to) then 'Renewal due within 30 days' end reason
   from clients c left join lateral (select profile_id,effective_to from erp_private.client_tax_profiles p
    where p.client_id=c.client_id and p.deleted_at is null and p.status='Verified' and p.effective_from<=${today}::date and p.effective_to>=${today}::date order by p.effective_to desc limit 1) p on true
  ), exceptions as (select * from visible where reason is not null)
  select count(*) filter(where expires_on is null)::int missing,count(*) filter(where expires_on is not null)::int renewal,
   coalesce((select jsonb_agg(x order by x.expires_on nulls first,x.company_name,x.client_id) from (select * from exceptions order by expires_on nulls first,company_name,client_id limit 25) x),'[]'::jsonb) rows
  from exceptions`;
  return {...r,today};
 }
 if(p.kind==='rates'){
  const [r]=await tx`with visible as materialized (
   select r.rate_key,r.label,r.effective_to::text expires_on from erp_private.tax_rates r
   where r.deleted_at is null and r.status='Approved' and r.effective_to between ${today}::date and ${today}::date+30
    and not exists(select 1 from erp_private.tax_rates n where n.deleted_at is null and n.status='Approved' and n.rate_key=r.rate_key
     and n.effective_from=r.effective_to+1 and n.effective_to>r.effective_to)
  ) select count(*)::int total,coalesce((select jsonb_agg(x order by x.expires_on,x.rate_key) from (select * from visible order by expires_on,rate_key limit 25) x),'[]'::jsonb) rows from visible`;
  return {...r,today,scope:'Shared rate catalogue; effective dates only, not validation of legislative changes.'};
 }
 fail(400,'Choose an available operational control.');
}
