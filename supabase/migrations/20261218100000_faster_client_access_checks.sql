-- Faster client and project access checks.
--
-- Every row-level rule on clients, proposals and many other tables calls client_allowed() once per row.
-- client_allowed() looked up the signed-in staff member (erp_private.actor()) up to six times per client,
-- and project_allowed(), firm_allowed() and client_onboarding_allocated() did the same. Opening the workspace
-- with 189 clients therefore took about 4 seconds in the database, and 16-28 seconds under load.
--
-- Each function below now looks the staff member up ONCE per call. The rules are unchanged: the same
-- people see the same clients, projects and firms as before. Only the number of lookups changes.

create or replace function erp_private.firm_allowed(f uuid)
returns boolean language sql stable security definer set search_path to '' as $function$
 select coalesce(me.category_code='PARTNER',false) or exists(
  select 1 from erp_private.staff_firm_access a join erp_private.firms f0 on f0.firm_id=a.firm_id
  where a.staff_id=me.staff_id and a.firm_id=f and a.deleted_at is null and f0.deleted_at is null and f0.is_active)
 from erp_private.actor() me
$function$;

create or replace function erp_private.client_onboarding_allocated(c uuid)
returns boolean language sql stable security definer set search_path to '' as $function$
 select coalesce(me.category_code in('ASSISTANT','SUPERVISOR'),false)
  and exists(select 1 from erp_private.client_onboarding_allocations a join erp_private.clients x on x.client_id=a.client_id
   where a.client_id=c and a.staff_id=me.staff_id and a.ended_at is null and x.deleted_at is null
   and (not erp_private.uat_scope_enabled() or x.is_uat_fixture)
   and (not exists(select 1 from erp_private.client_firm_links l where l.client_id=c and l.deleted_at is null)
    or exists(select 1 from erp_private.client_firm_links l where l.client_id=c and l.deleted_at is null and erp_private.firm_allowed(l.firm_id))))
 from erp_private.actor() me
$function$;

create or replace function erp_private.project_allowed(p uuid)
returns boolean language sql stable security definer set search_path to '' as $function$
 select exists(select 1 from erp_private.actor() me, erp_private.projects e join erp_private.clients c on c.client_id=e.client_id
  where e.project_id=p and e.deleted_at is null and c.deleted_at is null
  and (not erp_private.uat_scope_enabled() or c.is_uat_fixture)
  and me.category_code<>'INTERN'
  and erp_private.firm_allowed(e.handling_firm_id) and (me.category_code in('PARTNER','MANAGER','SUPERVISOR')
   or exists(select 1 from erp_private.project_assignments a where a.project_id=e.project_id and a.deleted_at is null
    and (a.staff_id=me.staff_id or erp_private.manages(a.staff_id)))))
$function$;

create or replace function erp_private.client_allowed(c uuid)
returns boolean language sql stable security definer set search_path to '' as $function$
 select exists(select 1 from erp_private.actor() me, erp_private.clients x where x.client_id=c and x.deleted_at is null
  and (not erp_private.uat_scope_enabled() or x.is_uat_fixture)
  and me.category_code<>'INTERN' and
  (me.category_code='PARTNER' or
   -- Cheap checks first so a Manager is settled before the project and allocation lookups run.
   (me.category_code='MANAGER' and (
    not exists(select 1 from erp_private.client_firm_links l where l.client_id=c and l.deleted_at is null) or
    exists(select 1 from erp_private.client_firm_links l where l.client_id=c and l.deleted_at is null and erp_private.firm_allowed(l.firm_id)))) or
   (x.owner_staff_id=me.staff_id and (
    not exists(select 1 from erp_private.client_firm_links l where l.client_id=c and l.deleted_at is null) or
    exists(select 1 from erp_private.client_firm_links l where l.client_id=c and l.deleted_at is null and erp_private.firm_allowed(l.firm_id)))) or
   exists(select 1 from erp_private.projects e where e.client_id=c and erp_private.project_allowed(e.project_id)) or
   erp_private.client_onboarding_allocated(c)))
$function$;
