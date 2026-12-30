-- Faster access checks, same rules (workspace, speed and access review of 30 Dec 2026, step 1).
--
-- Every row a person reads is checked by these helpers. They were written in LANGUAGE sql. A sql function that cannot be
-- inlined (SECURITY DEFINER, SET search_path) and calls other such functions makes PostgreSQL plan the inner ones again
-- for every row. plpgsql keeps each plan for the whole database session, so the same check costs a fraction of the time.
--
-- Who sees what does not change. Every body below is the previous expression word for word inside BEGIN RETURN (...); END,
-- with two exceptions that give the same answer:
--  * project_allowed no longer calls manages() for each assignment. manages() is true only for a Partner or a Manager, and
--    both are already allowed by the condition before it, so that call could only ever return false.
--  * discussion_allowed looks the signed-in person up once instead of up to three times.
-- Owners, grants, STABLE, SECURITY DEFINER and search_path are unchanged (CREATE OR REPLACE keeps the grants).
-- tests/access_checks_keep_plans.test.mjs compares every helper and every rule that uses them, before and after, for every
-- role, a signed-out person, an expired session, a pending second factor and both UAT settings.

CREATE OR REPLACE FUNCTION erp_private.actor()
 RETURNS erp_private.staff_members
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 RETURN (SELECT s FROM erp_private.staff_members s
 JOIN erp_private.pilot_sessions p ON p.staff_id=s.staff_id
 JOIN auth.sessions a ON a.id=p.session_id AND a.user_id=s.auth_user_id
 WHERE auth.uid() IS NOT NULL AND s.auth_user_id=auth.uid()
  AND p.session_id=(auth.jwt()->>'session_id')::uuid
  AND s.access_status='Active' AND s.deleted_at IS NULL
  AND (s.contract_end_date IS NULL OR s.contract_end_date >= (now() AT TIME ZONE 'Africa/Nairobi')::date)
  AND p.revoked_at IS NULL AND p.expires_at>now()
  AND p.last_seen_at>now()-interval '30 minutes'
  AND p.issued_at>=s.sessions_invalid_before
  AND CASE p.second_factor
   WHEN 'Passed' THEN true
   WHEN 'Pending' THEN false
   ELSE s.category_code NOT IN ('PARTNER','MANAGER') OR NOT EXISTS(
    SELECT 1 FROM erp_private.second_factor_policy f
    WHERE p.issued_at>=f.required_since OR now()>=f.required_since+interval '12 hours')
  END
 LIMIT 1);
END
$function$;

CREATE OR REPLACE FUNCTION erp_private.uat_scope_enabled()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 RETURN (SELECT coalesce((SELECT f.enabled FROM erp_private.workspace_features f WHERE f.feature_key='uat_client_scope'),false));
END
$function$;

CREATE OR REPLACE FUNCTION erp_private.is_leader()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 RETURN (SELECT coalesce((erp_private.actor()).category_code IN ('PARTNER','MANAGER'),false));
END
$function$;

CREATE OR REPLACE FUNCTION erp_private.is_admin()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 RETURN (SELECT coalesce((erp_private.actor()).category_code='ADMIN',false));
END
$function$;

CREATE OR REPLACE FUNCTION erp_private.firm_allowed_as(me_staff uuid, me_category text, f uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 RETURN (select coalesce(me_category='PARTNER',false) or exists(
  select 1 from erp_private.staff_firm_access a join erp_private.firms f0 on f0.firm_id=a.firm_id
  where a.staff_id=me_staff and a.firm_id=f and a.deleted_at is null and f0.deleted_at is null and f0.is_active));
END
$function$;

CREATE OR REPLACE FUNCTION erp_private.firm_allowed(f uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 RETURN (select erp_private.firm_allowed_as(me.staff_id,me.category_code,f) from erp_private.actor() me);
END
$function$;

CREATE OR REPLACE FUNCTION erp_private.manages(target uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 RETURN (WITH RECURSIVE chain AS (
 SELECT s.staff_id,s.manager_id,ARRAY[s.staff_id] AS path FROM erp_private.staff_members s WHERE s.staff_id=target AND s.deleted_at IS NULL
 UNION ALL SELECT s.staff_id,s.manager_id,c.path||s.staff_id FROM erp_private.staff_members s
 JOIN chain c ON s.staff_id=c.manager_id WHERE NOT s.staff_id=ANY(c.path) AND cardinality(c.path)<20
 ) SELECT coalesce((erp_private.actor()).category_code='PARTNER',false) OR
 (coalesce((erp_private.actor()).category_code='MANAGER',false) AND target<>(erp_private.actor()).staff_id AND
 EXISTS(SELECT 1 FROM chain WHERE manager_id=(erp_private.actor()).staff_id)));
END
$function$;

CREATE OR REPLACE FUNCTION erp_private.manager_staff_scope(target uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 RETURN (SELECT coalesce((erp_private.actor()).category_code='MANAGER',false) AND target<>(erp_private.actor()).staff_id AND EXISTS(
  SELECT 1 FROM erp_private.staff_members t
  WHERE t.staff_id=target AND t.deleted_at IS NULL AND t.category_code IN ('SUPERVISOR','ASSISTANT','INTERN')
   AND EXISTS(SELECT 1 FROM erp_private.staff_firm_access ta
    JOIN erp_private.staff_firm_access aa ON aa.firm_id=ta.firm_id AND aa.staff_id=(erp_private.actor()).staff_id AND aa.deleted_at IS NULL
    JOIN erp_private.firms f ON f.firm_id=ta.firm_id AND f.deleted_at IS NULL AND f.is_active
    WHERE ta.staff_id=t.staff_id AND ta.deleted_at IS NULL)));
END
$function$;

CREATE OR REPLACE FUNCTION erp_private.client_onboarding_allocated(c uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 RETURN (select coalesce(me.category_code in('ASSISTANT','SUPERVISOR'),false)
  and exists(select 1 from erp_private.client_onboarding_allocations a join erp_private.clients x on x.client_id=a.client_id
   where a.client_id=c and a.staff_id=me.staff_id and a.ended_at is null and x.deleted_at is null
   and (not erp_private.uat_scope_enabled() or x.is_uat_fixture)
   and (not exists(select 1 from erp_private.client_firm_links l where l.client_id=c and l.deleted_at is null)
    or exists(select 1 from erp_private.client_firm_links l where l.client_id=c and l.deleted_at is null and erp_private.firm_allowed_as(me.staff_id,me.category_code,l.firm_id))))
 from erp_private.actor() me);
END
$function$;

CREATE OR REPLACE FUNCTION erp_private.project_allowed(p uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 RETURN (select exists(select 1 from erp_private.actor() me, erp_private.projects e join erp_private.clients c on c.client_id=e.client_id
  where e.project_id=p and e.deleted_at is null and c.deleted_at is null
  and (not erp_private.uat_scope_enabled() or c.is_uat_fixture)
  and me.category_code<>'INTERN'
  and erp_private.firm_allowed_as(me.staff_id,me.category_code,e.handling_firm_id) and (me.category_code in('PARTNER','MANAGER','SUPERVISOR')
   or exists(select 1 from erp_private.project_assignments a where a.project_id=e.project_id and a.deleted_at is null
    and a.staff_id=me.staff_id))));
END
$function$;

CREATE OR REPLACE FUNCTION erp_private.client_allowed(c uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 RETURN (select exists(select 1 from erp_private.actor() me, erp_private.clients x where x.client_id=c and x.deleted_at is null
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
   erp_private.client_onboarding_allocated(c))));
END
$function$;

CREATE OR REPLACE FUNCTION erp_private.task_scope(pid uuid, assignee uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 RETURN (SELECT auth.uid() IS NOT NULL AND EXISTS(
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
 AND (NOT erp_private.uat_scope_enabled() OR c.is_uat_fixture)))));
END
$function$;

CREATE OR REPLACE FUNCTION erp_private.task_allowed(t uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 RETURN (SELECT EXISTS(SELECT 1 FROM erp_private.actor() me, erp_private.tasks x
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
 AND (NOT erp_private.uat_scope_enabled() OR c.is_uat_fixture)))));
END
$function$;

CREATE OR REPLACE FUNCTION erp_private.task_is_archived(tid uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 RETURN (SELECT EXISTS(SELECT 1 FROM erp_private.work_period_tasks l JOIN erp_private.project_work_periods w USING(work_period_id) WHERE l.task_id=tid AND w.status='Archived'));
END
$function$;

CREATE OR REPLACE FUNCTION erp_private.discussion_allowed(cid uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE me erp_private.staff_members:=erp_private.actor();
BEGIN
 RETURN (SELECT me.staff_id IS NOT NULL AND EXISTS(SELECT 1 FROM erp_private.discussion_channels c WHERE c.channel_id=cid AND
 CASE c.kind WHEN 'Direct' THEN me.staff_id IN(c.dm_low,c.dm_high)
 WHEN 'Group' THEN EXISTS(SELECT 1 FROM erp_private.discussion_group_members m WHERE m.channel_id=c.channel_id AND m.staff_id=me.staff_id AND m.removed_at IS NULL)
 WHEN 'Task' THEN erp_private.task_allowed(c.task_id) AND EXISTS(SELECT 1 FROM erp_private.tasks t WHERE t.task_id=c.task_id AND t.project_id=c.project_id)
 ELSE me.category_code<>'INTERN' AND EXISTS(SELECT 1 FROM erp_private.project_assignments a WHERE a.project_id=c.project_id AND a.staff_id=me.staff_id AND a.deleted_at IS NULL) END));
END
$function$;
