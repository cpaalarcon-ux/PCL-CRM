-- Manual, Manager/Partner-assigned Intern tasks only. Do not extend client/project
-- RLS, recurring assignments, document writes, review, approval or posting rights.
-- Replace existing scope helpers using the same SECURITY DEFINER ownership and
-- fixed search_path; resolve actor once and avoid rechecking identical parent
-- policies on the leader branch (important for Manager workspace reads).
CREATE OR REPLACE FUNCTION erp_private.task_scope(pid uuid, assignee uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
 SELECT auth.uid() IS NOT NULL AND EXISTS(
 SELECT 1 FROM erp_private.actor() me, erp_private.projects p
 JOIN erp_private.clients c ON c.client_id=p.client_id
 WHERE p.project_id=pid AND p.deleted_at IS NULL AND c.deleted_at IS NULL
 AND erp_private.firm_allowed(p.handling_firm_id)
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
 AND p.deleted_at IS NULL AND c.deleted_at IS NULL AND erp_private.firm_allowed(p.handling_firm_id)
 AND (erp_private.is_leader() OR NOT EXISTS(SELECT 1 FROM erp_private.work_period_tasks l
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

CREATE OR REPLACE FUNCTION erp_private.task_assignee_guard()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE s erp_private.staff_members; me erp_private.staff_members; today date := (now() AT TIME ZONE 'Africa/Nairobi')::date;
BEGIN
 IF TG_OP='UPDATE' AND NEW.assigned_to IS NOT DISTINCT FROM OLD.assigned_to THEN RETURN NEW; END IF;
 IF NEW.deleted_at IS NOT NULL THEN RETURN NEW; END IF;
 IF NEW.assigned_to IS NULL THEN RAISE EXCEPTION 'Assign this task to an Assistant before saving it.' USING ERRCODE='23514'; END IF;
 SELECT * INTO s FROM erp_private.staff_members WHERE staff_id=NEW.assigned_to AND deleted_at IS NULL;
 IF s.category_code='INTERN' THEN
  SELECT * INTO me FROM erp_private.actor();
  IF TG_OP<>'INSERT' OR NEW.template_key IS NOT NULL OR s.access_status<>'Active'
   OR (s.contract_start_date IS NOT NULL AND s.contract_start_date>today)
   OR (s.contract_end_date IS NOT NULL AND s.contract_end_date<today)
   OR NOT EXISTS(SELECT 1 FROM erp_private.projects p JOIN erp_private.clients c ON c.client_id=p.client_id
    JOIN erp_private.project_assignments a ON a.project_id=p.project_id
    JOIN erp_private.staff_firm_access f ON f.staff_id=a.staff_id AND f.firm_id=p.handling_firm_id
    JOIN erp_private.firms firm ON firm.firm_id=f.firm_id
    WHERE p.project_id=NEW.project_id AND p.deleted_at IS NULL AND c.deleted_at IS NULL
      AND p.status<>'Archived' AND p.client_hold IS NULL AND a.staff_id=s.staff_id AND a.deleted_at IS NULL
      AND (a.start_date IS NULL OR a.start_date<=today) AND (a.end_date IS NULL OR a.end_date>=today)
      AND f.deleted_at IS NULL AND firm.deleted_at IS NULL AND firm.is_active
      AND ((me.category_code IN ('PARTNER','MANAGER') AND erp_private.project_allowed(p.project_id))
       OR (auth.uid() IS NULL AND current_setting('role',true) IN ('none','postgres') AND c.is_uat_fixture AND erp_private.uat_scope_enabled())))
  THEN RAISE EXCEPTION 'Tasks are assigned to Assistants only unless an active Intern is explicitly assigned by a Manager or Partner on an active allocation.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF s.staff_id IS NULL OR s.category_code<>'ASSISTANT' THEN
  RAISE EXCEPTION 'Tasks are assigned to Assistants only. Supervisors, Managers and Partners review, edit and reassign tasks; they do not hold them.' USING ERRCODE='23514';
 END IF;
 IF s.access_status<>'Active' THEN RAISE EXCEPTION 'Choose an Assistant whose account is active.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $function$;

-- The Intern can submit work, but cannot close it, file it or withdraw it from
-- independent review. Apply this at the database boundary, not only in the UI.
CREATE OR REPLACE FUNCTION erp_private.intern_task_review_guard()
 RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path TO ''
AS $function$
BEGIN
 IF (erp_private.actor()).category_code='INTERN' AND (
  NEW.filing_date IS DISTINCT FROM OLD.filing_date
  OR (NEW.status IS DISTINCT FROM OLD.status AND (NEW.status IN ('Completed','Cancelled') OR OLD.status='In Review')))
 THEN RAISE EXCEPTION 'Intern work requires independent review; submit for review instead.' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $function$;
REVOKE EXECUTE ON FUNCTION erp_private.intern_task_review_guard() FROM PUBLIC;
CREATE TRIGGER intern_task_review_guard BEFORE UPDATE ON erp_private.tasks
 FOR EACH ROW EXECUTE FUNCTION erp_private.intern_task_review_guard();

-- Evidence-lock policies must not turn an assigned document into a writable
-- document for Interns. The existing read and confidentiality policies remain.
CREATE POLICY intern_assigned_documents_read_only ON erp_private.documents
 AS RESTRICTIVE FOR UPDATE TO erp_api
 USING ((erp_private.actor()).category_code IS DISTINCT FROM 'INTERN')
 WITH CHECK ((erp_private.actor()).category_code IS DISTINCT FROM 'INTERN');
