import {effectiveStaffAreas} from './staff-access-control.mjs';

// This is a freshness fingerprint, never an authorization credential. All rows
// below are read as the authenticated erp_api invoker, under existing RLS.
// Include ownership/review/assignment relationships and date boundaries because
// the visible client/project/task IDs alone do not encode the team's UI scope.
export async function readWorkspaceAccessContext(tx:any,a:any,includeLanding=false){
 const [g]=await tx`select
  array(select area_code from erp_private.staff_area_restrictions where staff_id=${a.staff_id} order by area_code) denied_areas,
  array(select right_code from erp_private.staff_right_restrictions where staff_id=${a.staff_id} order by right_code) denied_rights,
  array(select firm_id from erp_private.firms where deleted_at is null order by firm_id) firm_ids,
  case when ${includeLanding}::boolean then coalesce((select jsonb_agg(f order by f.firm_code)
   from (select firm_id,firm_code,legal_name from erp_private.firms where deleted_at is null) f),'[]'::jsonb) end landing_firms,
  case when ${includeLanding}::boolean then erp_private.uat_scope_enabled() end landing_uat_scope,
  md5(jsonb_build_array(
   (now() at time zone 'Africa/Nairobi')::date,
   erp_private.uat_scope_enabled(),
   (select coalesce(jsonb_agg(jsonb_build_array(firm_id,scope) order by firm_id,scope),'[]'::jsonb) from erp_private.staff_firm_access where staff_id=${a.staff_id} and deleted_at is null),
   (select coalesce(jsonb_agg(client_id order by client_id),'[]'::jsonb) from erp_private.clients where deleted_at is null),
   (select coalesce(jsonb_agg(jsonb_build_array(project_id,client_id,handling_firm_id) order by project_id),'[]'::jsonb) from erp_private.projects where deleted_at is null),
   (select coalesce(jsonb_agg(jsonb_build_array(project_id,start_date,end_date) order by project_id,start_date,end_date),'[]'::jsonb) from erp_private.project_assignments where staff_id=${a.staff_id} and deleted_at is null),
   (select coalesce(jsonb_agg(jsonb_build_array(task_id,project_id) order by task_id),'[]'::jsonb) from erp_private.tasks where assigned_to=${a.staff_id} and deleted_at is null),
   (select coalesce(jsonb_agg(jsonb_build_array(task_id,project_id,prepared_by) order by task_id),'[]'::jsonb) from erp_private.task_procedures where reviewer_id=${a.staff_id}),
   (select coalesce(jsonb_agg(project_id order by project_id),'[]'::jsonb) from erp_private.project_schedules where reviewer_id=${a.staff_id} and deleted_at is null),
   (select coalesce(jsonb_agg(jsonb_build_array(task_id,project_id) order by task_id),'[]'::jsonb) from erp_private.tasks where deleted_at is null and status='In Review' and exists(select 1 from erp_private.project_schedules ps where ps.project_id=erp_private.tasks.project_id and ps.reviewer_id=${a.staff_id} and ps.deleted_at is null))
  )::text) scope_stamp`;
 return {staff_id:a.staff_id,category_code:a.category_code,allowed_areas:effectiveStaffAreas(a.category_code,g.denied_areas),restricted_rights:g.denied_rights,firm_ids:g.firm_ids,scope_stamp:g.scope_stamp,...(includeLanding?{landing:{denied_areas:g.denied_areas,denied_rights:g.denied_rights,firms:g.landing_firms,uat_client_scope:g.landing_uat_scope}}:{})};
}
