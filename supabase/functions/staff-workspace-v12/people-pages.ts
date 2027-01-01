// Each list keeps its own access rule. A view, a person or a date only narrows what that rule already allows.
import {WORK_VIEWS} from './work-list-rules.mjs';
export const peoplePageRights:Record<string,string> = {
 own_leave:'leave.view',
 leave_approvals:'leave.view',
 own_attendance:'attendance.view',
 team_attendance:'attendance.view',
 credentials:'credential.view',
 roster:'roster.view',
};

// The list each register belongs to, for its views and order.
export const peopleKind:Record<string,string>={own_leave:'leave',leave_approvals:'leave',own_attendance:'attendance',team_attendance:'attendance',credentials:'credentials',roster:'roster'};
// How many records of `filtered` each view holds. Every row carries the views it belongs to.
export const viewCounts=(tx:any,kind:string)=>tx`(select jsonb_object_agg(v,(select count(*)::int from filtered f where v='all' or v=any(f.in_views))) from unnest(${tx.array([...WORK_VIEWS[kind as keyof typeof WORK_VIEWS]])}::text[]) v)`;

export async function readPeoplePage(tx:any,a:any,{
 register,page,leader,includeClock,view='all',sort='newest',size=25,staff=null,from=null,to=null
}:{register:string,page:number,leader:boolean,includeClock:boolean,view?:string,sort?:string,size?:number,staff?:string|null,from?:string|null,to?:string|null}) {
 const today=tx`(now() at time zone 'Africa/Nairobi')::date`;
 let source;
 switch(register){
 case 'own_leave':
 case 'leave_approvals':
  source=tx`select l.*,starts_on sort_date,leave_id sort_id,starts_on span_from,ends_on span_to,
    array_remove(array[lower(l.status),case when l.status='Approved' and l.ends_on>=${today} then 'coming' end],null) in_views from erp_private.leave_requests l
   where l.deleted_at is null and (${register==='leave_approvals'} or l.staff_id=${a.staff_id})`;
  break;
 case 'own_attendance':
 case 'team_attendance':
  source=tx`select t.*,work_date sort_date,attendance_id sort_id,work_date span_from,work_date span_to,
    array_remove(array[case when t.clock_in is not null then 'present' end,case when t.location='Remote' then 'remote' when t.location='Client site' then 'site' end,case when t.clock_in is not null and t.clock_out is null then 'open' end,case when t.review_required or t.status='Missed punch' then 'review' end,case when t.status='Late' then 'late' end,case when t.status='On leave' then 'leave' end],null) in_views from erp_private.attendance t
   where t.deleted_at is null and (${register==='team_attendance'} or t.staff_id=${a.staff_id})`;
  break;
 case 'credentials':
  source=tx`select c.*,created_at sort_date,credential_id sort_id,c.expiry_date span_from,c.expiry_date span_to,
    array_remove(array[case when c.verified_by is null then 'verify' end,case when c.status='Expired' or c.expiry_date<${today} then 'expired' when c.expiry_date<=${today}+60 then 'expiring' end,case when c.status='In progress' then 'progress' end],null) in_views from erp_private.staff_credentials c
   where c.deleted_at is null and (${leader} or c.staff_id=${a.staff_id})`;
  break;
 case 'roster':
  source=tx`select pa.*,pa.start_date sort_date,pa.project_id::text||':'||staff_id::text sort_id,pa.start_date span_from,pa.end_date span_to,
    array[case when pa.start_date>${today} then 'coming' when pa.end_date<${today} then 'ended' else 'now' end] in_views
   from erp_private.project_assignments pa join erp_private.projects p using(project_id)
   where pa.deleted_at is null and p.deleted_at is null and pa.start_date is not null`;
  break;
 default:
  throw Error('Unknown people register');
 }
 const [result]=await tx`
  with visible as materialized (${source}), filtered as materialized (
   select * from visible where (${staff}::uuid is null or staff_id=${staff}::uuid) and (${from}::date is null or coalesce(span_to,'infinity'::date)>=${from}::date) and (${to}::date is null or span_from<=${to}::date)
  ), shown as (select * from filtered where ${view}::text='all' or ${view}::text=any(in_views)
  ), requested as (
   select s.*,row_number() over(order by case when ${sort}::text='staff' then lower(erp_private.staff_name(s.staff_id)) end,case when ${sort}::text='oldest' then sort_date end,case when ${sort}::text='expiry' then span_to end nulls last,sort_date desc,sort_id) at
   from shown s order by at limit ${size} offset ${page*size}
  )
  select (select count(*)::int from shown) total,${viewCounts(tx,peopleKind[register])} views,
   coalesce((select jsonb_agg(to_jsonb(r)-'sort_date'-'sort_id'-'span_from'-'span_to'-'in_views'-'at' order by r.at)
    from requested r),'[]'::jsonb) rows,
   (select jsonb_build_object('status',t.status,'clock_in',t.clock_in,'clock_out',t.clock_out)
    from erp_private.attendance t where ${includeClock} and t.staff_id=${a.staff_id} and t.deleted_at is null
     and t.work_date=(now() at time zone 'Africa/Nairobi')::date limit 1) clock`;
 return {...result,page,page_size:size,has_more:(page+1)*size<result.total};
}
