export const peoplePageRights:Record<string,string> = {
 own_leave:'leave.view',
 leave_approvals:'leave.view',
 own_attendance:'attendance.view',
 team_attendance:'attendance.view',
 credentials:'credential.view',
 roster:'roster.view',
};

export async function readPeoplePage(tx:any,a:any,{
 register,page,leader,includeClock
}:{register:string,page:number,leader:boolean,includeClock:boolean}) {
 const size=25;
 let source;
 switch(register){
 case 'own_leave':
 case 'leave_approvals':
  source=tx`select l.*,starts_on sort_date,leave_id sort_id from erp_private.leave_requests l
   where l.deleted_at is null and (${register==='leave_approvals'} or l.staff_id=${a.staff_id})`;
  break;
 case 'own_attendance':
 case 'team_attendance':
  source=tx`select t.*,work_date sort_date,attendance_id sort_id from erp_private.attendance t
   where t.deleted_at is null and (${register==='team_attendance'} or t.staff_id=${a.staff_id})`;
  break;
 case 'credentials':
  source=tx`select c.*,created_at sort_date,credential_id sort_id from erp_private.staff_credentials c
   where c.deleted_at is null and (${leader} or c.staff_id=${a.staff_id})`;
  break;
 case 'roster':
  source=tx`select pa.*,pa.start_date sort_date,pa.project_id::text||':'||staff_id::text sort_id
   from erp_private.project_assignments pa join erp_private.projects p using(project_id)
   where pa.deleted_at is null and p.deleted_at is null and pa.start_date is not null`;
  break;
 default:
  throw Error('Unknown people register');
 }
 const [result]=await tx`
  with visible as materialized (${source}), requested as (
   select * from visible order by sort_date desc,sort_id limit ${size} offset ${page*size}
  )
  select (select count(*)::int from visible) total,
   coalesce((select jsonb_agg(to_jsonb(r)-'sort_date'-'sort_id' order by r.sort_date desc,r.sort_id)
    from requested r),'[]'::jsonb) rows,
   (select jsonb_build_object('status',t.status,'clock_in',t.clock_in,'clock_out',t.clock_out)
    from erp_private.attendance t where ${includeClock} and t.staff_id=${a.staff_id} and t.deleted_at is null
     and t.work_date=(now() at time zone 'Africa/Nairobi')::date limit 1) clock`;
 return {...result,page,page_size:size,has_more:(page+1)*size<result.total};
}
