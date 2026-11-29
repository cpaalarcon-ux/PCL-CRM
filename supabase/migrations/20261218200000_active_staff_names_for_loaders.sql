-- The Excel loaders match the colleague named in a workbook ("Prepared by", "Sighted by", "Checked by")
-- against the active staff list. They read that list as the signed-in person, and a Manager can only see
-- their own reports and the Supervisors, Assistants and Interns in their firms, so a Manager could not
-- name another Manager (for example SELLER KEMUNTO) and the whole file was refused.
--
-- This returns only the id and name of active staff, and only to a signed-in Manager or Partner, the same
-- people who can run the loaders. It exposes no other staff detail.
create or replace function erp_private.active_staff_names()
returns table(staff_id uuid, full_name text)
language sql stable security definer set search_path to '' as $function$
 select s.staff_id, s.full_name
 from erp_private.actor() me, erp_private.staff_members s
 where me.category_code in ('PARTNER','MANAGER')
  and s.deleted_at is null and s.access_status='Active'
$function$;
revoke all on function erp_private.active_staff_names() from public;
grant execute on function erp_private.active_staff_names() to erp_api;
