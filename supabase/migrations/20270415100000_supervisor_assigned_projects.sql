-- A Supervisor opens only the projects they are assigned to (decision of 30 Dec 2026). It returns to the rule of 23 Nov 2026
-- (20261210100000), which 20261214100000 had widened to every project in the Supervisor's firms.
-- A Supervisor's projects are those with a current assignment for them, and any project they own: whoever creates a project
-- owns it and is put on its team in the same step. Their clients follow from those projects, plus clients they own or are
-- allocated for onboarding. Tasks, documents, schedules, ledgers and chat follow the project.
-- Partners, Managers, Assistants and Interns keep the access they have. No record is changed.
-- Each function is patched in place, and the migration stops if one does not have the expected text.
DO $patch$
DECLARE d text; r record;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('erp_private.project_allowed(uuid)',
   $q$(me.category_code in('PARTNER','MANAGER','SUPERVISOR')$q$,
   $q$(me.category_code in('PARTNER','MANAGER') or (me.category_code='SUPERVISOR' and e.owner_staff_id=me.staff_id)$q$),
  ('erp_private.my_allowed_project_ids()',
   $q$(me.category_code in('PARTNER','MANAGER','SUPERVISOR')$q$,
   $q$(me.category_code in('PARTNER','MANAGER') or (me.category_code='SUPERVISOR' and e.owner_staff_id=me.staff_id)$q$),
  ('erp_private.task_scope(uuid,uuid)',
   $q$OR (me.category_code IN ('PARTNER','MANAGER','SUPERVISOR')$q$,
   $q$OR ((me.category_code IN ('PARTNER','MANAGER') OR (me.category_code='SUPERVISOR' AND (p.owner_staff_id=me.staff_id
  OR EXISTS(SELECT 1 FROM erp_private.project_assignments v WHERE v.project_id=p.project_id AND v.staff_id=me.staff_id AND v.deleted_at IS NULL))))$q$),
  ('erp_private.task_allowed(uuid)',
   $q$OR (me.category_code IN ('PARTNER','MANAGER','SUPERVISOR')$q$,
   $q$OR ((me.category_code IN ('PARTNER','MANAGER') OR (me.category_code='SUPERVISOR' AND (p.owner_staff_id=me.staff_id
  OR EXISTS(SELECT 1 FROM erp_private.project_assignments v WHERE v.project_id=p.project_id AND v.staff_id=me.staff_id AND v.deleted_at IS NULL))))$q$),
  -- The Work page lists read tasks directly, so they need the same limit.
  ('erp_private.work_cards(text,text,uuid,date,text,integer,uuid,uuid,date,date)',
   $q$AND erp_private.firm_allowed(p.handling_firm_id) AND (NOT erp_private.uat_scope_enabled() OR c.is_uat_fixture)$q$,
   $q$AND erp_private.firm_allowed(p.handling_firm_id) AND (me.category_code<>'SUPERVISOR' OR erp_private.project_allowed(p.project_id)) AND (NOT erp_private.uat_scope_enabled() OR c.is_uat_fixture)$q$),
  -- Work on hold for a client: a Supervisor sees the held projects and tasks that are theirs.
  ('erp_private.client_held_work(uuid)',
   $q$p.client_hold IS NOT NULL AND erp_private.firm_allowed(p.handling_firm_id)$q$,
   $q$p.client_hold IS NOT NULL AND erp_private.project_allowed(p.project_id)$q$),
  ('erp_private.client_held_work(uuid)',
   $q$t.client_hold IS NOT NULL AND erp_private.firm_allowed(p.handling_firm_id)$q$,
   $q$t.client_hold IS NOT NULL AND erp_private.project_allowed(p.project_id)$q$),
  ('erp_private.client_held_work(uuid)',
   $q$WHERE p.client_id=p_client AND t.deleted_at IS NULL AND t.redate_needed$q$,
   $q$WHERE p.client_id=p_client AND erp_private.project_allowed(p.project_id) AND t.deleted_at IS NULL AND t.redate_needed$q$),
  -- A handover note goes to the Supervisors of that project, not to every Supervisor in the firm.
  ('erp_private.handover_request(uuid,uuid,text)',
   $q$WHERE s.category_code IN('PARTNER','MANAGER','SUPERVISOR') AND s.deleted_at IS NULL$q$,
   $q$WHERE (s.category_code IN('PARTNER','MANAGER') OR (s.category_code='SUPERVISOR' AND (s.staff_id=proj.owner_staff_id
  OR EXISTS(SELECT 1 FROM erp_private.project_assignments v WHERE v.project_id=p_project AND v.staff_id=s.staff_id AND v.deleted_at IS NULL)))) AND s.deleted_at IS NULL$q$),
  -- The handover list, the choice of colleague, the decision and a direct move follow the same projects.
  ('erp_private.handover_queue(boolean,uuid,uuid,boolean)',
   $q$editor AND erp_private.firm_allowed(h.handling_firm_id)$q$,
   $q$editor AND erp_private.firm_allowed(h.handling_firm_id) AND ((erp_private.actor()).category_code<>'SUPERVISOR' OR erp_private.project_allowed(h.project_id))$q$),
  ('erp_private.handover_candidates(uuid,uuid)',
   $q$erp_private.project_editor() AND erp_private.firm_allowed(p.handling_firm_id)$q$,
   $q$erp_private.project_editor() AND erp_private.firm_allowed(p.handling_firm_id) AND ((erp_private.actor()).category_code<>'SUPERVISOR' OR erp_private.project_allowed(p.project_id))$q$),
  ('erp_private.handover_decide(uuid,text,uuid,text)',
   $q$NOT erp_private.firm_allowed(h.handling_firm_id)$q$,
   $q$NOT erp_private.firm_allowed(h.handling_firm_id) OR NOT ((erp_private.actor()).category_code<>'SUPERVISOR' OR erp_private.project_allowed(h.project_id))$q$),
  ('erp_private.handover_reallocate(uuid,uuid,uuid,uuid,text)',
   $q$NOT erp_private.firm_allowed(proj.handling_firm_id)$q$,
   $q$NOT erp_private.firm_allowed(proj.handling_firm_id) OR NOT ((erp_private.actor()).category_code<>'SUPERVISOR' OR erp_private.project_allowed(proj.project_id))$q$)
 ) AS x(fn,old_text,new_text) LOOP
  d:=pg_get_functiondef(r.fn::regprocedure);
  IF (length(d)-length(replace(d,r.old_text,'')))<>length(r.old_text) THEN RAISE EXCEPTION '% has an unexpected shape; the Supervisor scope was not changed.',r.fn; END IF;
  EXECUTE replace(d,r.old_text,r.new_text);
 END LOOP;
END $patch$;
