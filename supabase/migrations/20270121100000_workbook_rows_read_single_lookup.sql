-- Faster client row reads, same rules.
--
-- rows_read on erp_private.workbook_rows called project_allowed(project_id) for every row. That helper looks up the
-- signed-in staff member (actor()) and, for an Assistant, calls manages() for every assignment on the project, which
-- looks the staff member up twice more. A timed staging read of the client tax report (26 Dec 2026) spent most of its
-- 25 s (Partner) and 45 s (Assistant) re-checking the same handful of projects for every client row.
--
-- This migration:
--  1. Rewrites my_allowed_project_ids() (added by 20270110100007, used by documents_read) to build the caller's list
--     in ONE query: the staff member is looked up once, firms once, and assignments joined directly. It returns
--     exactly the projects where project_allowed() is true; tests/workbook_rows_read_single_lookup.test.mjs checks
--     this for every role, UAT setting and project of a generated dataset.
--     It leaves out project_allowed()'s manages() call: that branch is only reached for an Assistant (Partner,
--     Manager and Supervisor pass before it, Intern is refused before it), and manages() is only ever true for a
--     Partner or Manager, so for that caller it is always false.
--  2. Points rows_read at that list, wrapped in a scalar subquery so it is built once per statement.
--     A trigger or function that reads one workbook row at a time now builds the list once per lookup instead of
--     running project_allowed() once; because the list is a single query, that costs about the same (the 200-row
--     update in the test is timed before and after). The earlier slow list (one project_allowed() per project)
--     is why batch_read was left per row in 20270110100007; batch_read is still not changed here.
--
-- Not changed: project_allowed() and every other helper, rows_insert, rows_update, batch_read, and all triggers.

create or replace function erp_private.my_allowed_project_ids()
returns uuid[] language sql stable security definer set search_path to '' as $function$
 with me as materialized (
  select a.staff_id,a.category_code from erp_private.actor() a
  where a.staff_id is not null and a.category_code<>'INTERN'),
 my_firms as materialized (
  select a.firm_id from me join erp_private.staff_firm_access a on a.staff_id=me.staff_id
   join erp_private.firms f on f.firm_id=a.firm_id
  where a.deleted_at is null and f.deleted_at is null and f.is_active),
 uat as materialized (select erp_private.uat_scope_enabled() on_)
 select coalesce(array_agg(e.project_id),'{}')
 from me cross join uat, erp_private.projects e join erp_private.clients c on c.client_id=e.client_id
 where e.deleted_at is null and c.deleted_at is null
  and (not uat.on_ or c.is_uat_fixture)
  and (me.category_code='PARTNER' or e.handling_firm_id in (select firm_id from my_firms))
  and (me.category_code in('PARTNER','MANAGER','SUPERVISOR')
   or exists(select 1 from erp_private.project_assignments a
    where a.project_id=e.project_id and a.deleted_at is null and a.staff_id=me.staff_id))
$function$;
revoke all on function erp_private.my_allowed_project_ids() from public,anon,authenticated,service_role;
grant execute on function erp_private.my_allowed_project_ids() to erp_api;

ALTER POLICY rows_read ON erp_private.workbook_rows
 USING(project_id=ANY((SELECT erp_private.my_allowed_project_ids())::uuid[]));
