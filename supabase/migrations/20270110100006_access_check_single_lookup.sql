-- Faster row access checks, same rules (DRAFT: independent security review before any hosted database).
--
-- Every row of clients, projects, tasks, procedures, assignments and client firm links is checked by a
-- SECURITY DEFINER helper. Each helper already looks the signed-in staff member up once (erp_private.actor()),
-- but then calls firm_allowed(), which looks them up again, and the tasks and assignments rules call
-- is_leader() / actor() again for every row. A timed staging read as the fictional Manager spent about
-- 2.1 s in these checks for 181 visible tasks.
--
-- This migration:
--  1. Adds firm_allowed_as(staff, category, firm): the body of firm_allowed() with the staff member passed in.
--     firm_allowed(f) keeps its signature and result, now as firm_allowed_as(actor) for other callers.
--  2. Makes client_allowed, client_onboarding_allocated, project_allowed, task_scope and task_allowed pass the
--     staff member they already looked up, instead of looking it up again inside firm_allowed().
--  3. Evaluates the row-independent parts of two rules once per statement instead of once per row, by
--     wrapping them in a scalar subquery (the pattern Supabase documents for RLS performance):
--     tasks_read: is_leader(); assignments_read: actor().staff_id.
--
-- Nothing else changes: same tables, same conditions, same owners, search_path, grants and policy roles.
-- tests/access_check_single_lookup.test.mjs compares every helper and both rules, old against new, for every
-- role and row of a generated dataset.

create or replace function erp_private.firm_allowed_as(me_staff uuid, me_category text, f uuid)
returns boolean language sql stable security definer set search_path to '' as $function$
 select coalesce(me_category='PARTNER',false) or exists(
  select 1 from erp_private.staff_firm_access a join erp_private.firms f0 on f0.firm_id=a.firm_id
  where a.staff_id=me_staff and a.firm_id=f and a.deleted_at is null and f0.deleted_at is null and f0.is_active)
$function$;
revoke all on function erp_private.firm_allowed_as(uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function erp_private.firm_allowed_as(uuid,text,uuid) to erp_api;

create or replace function erp_private.firm_allowed(f uuid)
returns boolean language sql stable security definer set search_path to '' as $function$
 select erp_private.firm_allowed_as(me.staff_id,me.category_code,f) from erp_private.actor() me
$function$;

create or replace function erp_private.client_onboarding_allocated(c uuid)
returns boolean language sql stable security definer set search_path to '' as $function$
 select coalesce(me.category_code in('ASSISTANT','SUPERVISOR'),false)
  and exists(select 1 from erp_private.client_onboarding_allocations a join erp_private.clients x on x.client_id=a.client_id
   where a.client_id=c and a.staff_id=me.staff_id and a.ended_at is null and x.deleted_at is null
   and (not erp_private.uat_scope_enabled() or x.is_uat_fixture)
   and (not exists(select 1 from erp_private.client_firm_links l where l.client_id=c and l.deleted_at is null)
    or exists(select 1 from erp_private.client_firm_links l where l.client_id=c and l.deleted_at is null and erp_private.firm_allowed_as(me.staff_id,me.category_code,l.firm_id))))
 from erp_private.actor() me
$function$;

create or replace function erp_private.project_allowed(p uuid)
returns boolean language sql stable security definer set search_path to '' as $function$
 select exists(select 1 from erp_private.actor() me, erp_private.projects e join erp_private.clients c on c.client_id=e.client_id
  where e.project_id=p and e.deleted_at is null and c.deleted_at is null
  and (not erp_private.uat_scope_enabled() or c.is_uat_fixture)
  and me.category_code<>'INTERN'
  and erp_private.firm_allowed_as(me.staff_id,me.category_code,e.handling_firm_id) and (me.category_code in('PARTNER','MANAGER','SUPERVISOR')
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
    exists(select 1 from erp_private.client_firm_links l where l.client_id=c and l.deleted_at is null and erp_private.firm_allowed_as(me.staff_id,me.category_code,l.firm_id)))) or
   (x.owner_staff_id=me.staff_id and (
    not exists(select 1 from erp_private.client_firm_links l where l.client_id=c and l.deleted_at is null) or
    exists(select 1 from erp_private.client_firm_links l where l.client_id=c and l.deleted_at is null and erp_private.firm_allowed_as(me.staff_id,me.category_code,l.firm_id)))) or
   exists(select 1 from erp_private.projects e where e.client_id=c and erp_private.project_allowed(e.project_id)) or
   erp_private.client_onboarding_allocated(c)))
$function$;

CREATE OR REPLACE FUNCTION erp_private.task_scope(pid uuid, assignee uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
 SELECT auth.uid() IS NOT NULL AND EXISTS(
 SELECT 1 FROM erp_private.actor() me, erp_private.projects p
 JOIN erp_private.clients c ON c.client_id=p.client_id
 WHERE p.project_id=pid AND p.deleted_at IS NULL AND c.deleted_at IS NULL
 AND erp_private.firm_allowed_as(me.staff_id,me.category_code,p.handling_firm_id)
 AND ((assignee=me.staff_id AND EXISTS(
 SELECT 1 FROM erp_private.project_assignments a
 WHERE a.project_id=pid AND a.staff_id=assignee AND a.deleted_at IS NULL
 AND (me.category_code<>'INTERN' OR (
 (a.start_date IS NULL OR a.start_date <= (now() AT TIME ZONE 'Africa/Nairobi')::date)
 AND (a.end_date IS NULL OR a.end_date >= (now() AT TIME ZONE 'Africa/Nairobi')::date)
 AND (NOT erp_private.uat_scope_enabled() OR c.is_uat_fixture)))))
 OR (me.category_code IN ('PARTNER','MANAGER','SUPERVISOR')
 AND (NOT erp_private.uat_scope_enabled() OR c.is_uat_fixture))))
$function$;

CREATE OR REPLACE FUNCTION erp_private.task_allowed(t uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
 SELECT EXISTS(SELECT 1 FROM erp_private.actor() me, erp_private.tasks x
 JOIN erp_private.projects p ON p.project_id=x.project_id
 JOIN erp_private.clients c ON c.client_id=p.client_id
 WHERE x.task_id=t AND x.client_hold IS NULL AND x.deleted_at IS NULL
 AND p.deleted_at IS NULL AND c.deleted_at IS NULL AND erp_private.firm_allowed_as(me.staff_id,me.category_code,p.handling_firm_id)
 AND (coalesce(me.category_code IN ('PARTNER','MANAGER'),false) OR NOT EXISTS(SELECT 1 FROM erp_private.work_period_tasks l
 JOIN erp_private.project_work_periods w USING(work_period_id) WHERE l.task_id=x.task_id AND w.status='Archived'))
 AND ((x.assigned_to=me.staff_id AND EXISTS(SELECT 1 FROM erp_private.project_assignments a
 WHERE a.project_id=x.project_id AND a.staff_id=x.assigned_to AND a.deleted_at IS NULL
 AND (me.category_code<>'INTERN' OR (
 (a.start_date IS NULL OR a.start_date <= (now() AT TIME ZONE 'Africa/Nairobi')::date)
 AND (a.end_date IS NULL OR a.end_date >= (now() AT TIME ZONE 'Africa/Nairobi')::date)
 AND (NOT erp_private.uat_scope_enabled() OR c.is_uat_fixture)))))
 OR (me.category_code IN ('PARTNER','MANAGER','SUPERVISOR')
 AND (NOT erp_private.uat_scope_enabled() OR c.is_uat_fixture))))
$function$;

ALTER POLICY tasks_read ON erp_private.tasks USING(deleted_at IS NULL AND erp_private.task_scope(project_id,assigned_to) AND ((SELECT erp_private.is_leader()) OR NOT erp_private.task_is_archived(task_id)));
ALTER POLICY assignments_read ON erp_private.project_assignments USING(deleted_at IS NULL AND (staff_id=(SELECT (erp_private.actor()).staff_id) OR erp_private.project_allowed(project_id)));
