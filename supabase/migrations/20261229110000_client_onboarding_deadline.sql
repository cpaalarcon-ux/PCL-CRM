-- A project-only onboarding hold keeps project status, history and billing access intact.
ALTER TABLE erp_private.clients
 ADD COLUMN onboarding_started_on date,
 ADD COLUMN onboarding_extended_at timestamptz,
 ADD COLUMN onboarding_extended_by uuid REFERENCES erp_private.staff_members,
 ADD COLUMN onboarding_extension_reason text,
 ADD CONSTRAINT onboarding_extension_complete CHECK (
   (onboarding_extended_at IS NULL AND onboarding_extended_by IS NULL AND onboarding_extension_reason IS NULL)
   OR (onboarding_started_on IS NOT NULL AND onboarding_extended_at IS NOT NULL
       AND onboarding_extended_by IS NOT NULL AND length(btrim(coalesce(onboarding_extension_reason,'')))>=10)
 );

CREATE FUNCTION erp_private.onboarding_client_clock() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  NEW.onboarding_started_on:=CASE WHEN NEW.record_status='Existing' THEN (now() at time zone 'Africa/Nairobi')::date END;
  NEW.onboarding_extended_at:=NULL;
  NEW.onboarding_extended_by:=NULL;
  NEW.onboarding_extension_reason:=NULL;
 ELSE
  IF current_user='erp_api' AND
    (NEW.onboarding_started_on,NEW.onboarding_extended_at,NEW.onboarding_extended_by,NEW.onboarding_extension_reason)
    IS DISTINCT FROM
    (OLD.onboarding_started_on,OLD.onboarding_extended_at,OLD.onboarding_extended_by,OLD.onboarding_extension_reason) THEN
   RAISE EXCEPTION 'Use the Partner extension action to change the onboarding deadline.' USING ERRCODE='42501';
  END IF;
  IF OLD.record_status='Lead' AND NEW.record_status='Existing' AND OLD.onboarding_started_on IS NULL THEN
   NEW.onboarding_started_on:=(now() at time zone 'Africa/Nairobi')::date;
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER onboarding_client_clock BEFORE INSERT OR UPDATE ON erp_private.clients
 FOR EACH ROW EXECUTE FUNCTION erp_private.onboarding_client_clock();

-- A signed-letter handoff is the formal promotion event for a linked lead.
CREATE FUNCTION erp_private.onboarding_start_on_handoff() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 UPDATE erp_private.clients SET record_status='Existing'
 WHERE client_id=NEW.client_id AND record_status='Lead' AND deleted_at IS NULL;
 RETURN NEW;
END $$;
CREATE TRIGGER onboarding_start_on_handoff AFTER INSERT ON erp_private.lead_intake_handoffs
 FOR EACH ROW EXECUTE FUNCTION erp_private.onboarding_start_on_handoff();

CREATE FUNCTION erp_private.onboarding_missing(p_client uuid) RETURNS text[]
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT ARRAY(
   SELECT required.code
   FROM unnest(ARRAY['identity','tax','activities','year_end','contacts','permanent_file','engagement'] ||
     CASE WHEN c.legal_entity_type IN ('Limited company','Partnership','Non-profit organisation','Foreign branch')
       THEN ARRAY['registration','ownership'] ELSE ARRAY[]::text[] END) required(code)
   WHERE NOT EXISTS (
     SELECT 1 FROM erp_private.client_setup_sections s
     WHERE s.client_id=p_client AND s.section_code=required.code AND s.status='Approved'
       AND s.approved_digest=erp_private.client_setup_section_digest(p_client,required.code)
   )
 ) ||
 CASE WHEN EXISTS (SELECT 1 FROM erp_private.projects p
    WHERE p.client_id=p_client AND p.service_code='ACC-BOOK' AND p.deleted_at IS NULL AND p.status<>'Archived')
 THEN ARRAY(
   SELECT 'chart' WHERE NOT EXISTS (SELECT 1 FROM erp_private.client_chart_versions v
     WHERE v.client_id=p_client AND v.status='Approved'
      AND v.effective_from<=(now() at time zone 'Africa/Nairobi')::date)
   UNION ALL
   SELECT 'opening' WHERE c.opening_balance_status IS DISTINCT FROM 'No opening balances'
    AND EXISTS (SELECT 1 FROM erp_private.projects p
      LEFT JOIN erp_private.project_schedules s ON s.project_id=p.project_id AND s.deleted_at IS NULL
      WHERE p.client_id=p_client AND p.service_code='ACC-BOOK' AND p.deleted_at IS NULL AND p.status<>'Archived'
      AND NOT EXISTS (SELECT 1 FROM erp_private.ledger_periods lp JOIN erp_private.ledger_journals j USING(period_id)
        WHERE lp.client_id=p_client AND j.kind='Opening' AND j.status='Posted'
        AND coalesce(s.starts_on,(now() at time zone 'Africa/Nairobi')::date) BETWEEN lp.starts_on AND lp.ends_on))
 ) ELSE ARRAY[]::text[] END
 FROM erp_private.clients c WHERE c.client_id=p_client
$$;

-- Start a fresh window on rollout only for active existing clients with open setup.
UPDATE erp_private.clients c SET onboarding_started_on=(now() at time zone 'Africa/Nairobi')::date
 WHERE c.record_status<>'Archived' AND c.service_status='Active' AND c.deleted_at IS NULL AND NOT c.is_uat_fixture
 AND (c.record_status='Existing' OR EXISTS (
   SELECT 1 FROM erp_private.projects p WHERE p.client_id=c.client_id AND p.status='Active' AND p.deleted_at IS NULL
 ) OR EXISTS (SELECT 1 FROM erp_private.lead_intake_handoffs h WHERE h.client_id=c.client_id))
 AND c.onboarding_started_on IS NULL AND cardinality(erp_private.onboarding_missing(c.client_id))>0;

-- The hold starts at the beginning of the day after the 60-day window (90 if extended).
CREATE FUNCTION erp_private.onboarding_hold_on(p_client uuid) RETURNS date
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE hold_on date;
BEGIN
 SELECT onboarding_started_on + CASE WHEN onboarding_extended_at IS NULL THEN 60 ELSE 90 END
 INTO hold_on FROM erp_private.clients WHERE client_id=p_client;
 IF hold_on IS NULL OR hold_on>=(now() at time zone 'Africa/Nairobi')::date THEN RETURN NULL; END IF;
 IF cardinality(erp_private.onboarding_missing(p_client))=0 THEN RETURN NULL; END IF;
 RETURN hold_on+1;
END $$;

CREATE FUNCTION erp_private.onboarding_state(p_client uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE c erp_private.clients%rowtype; missing text[]; stop_on date; today date:=(now() at time zone 'Africa/Nairobi')::date;
BEGIN
 IF NOT erp_private.client_allowed(p_client) THEN RAISE EXCEPTION 'Client is unavailable.' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM erp_private.clients WHERE client_id=p_client AND deleted_at IS NULL;
 IF c.onboarding_started_on IS NULL THEN RETURN NULL; END IF;
 missing:=erp_private.onboarding_missing(p_client);
 stop_on:=c.onboarding_started_on+CASE WHEN c.onboarding_extended_at IS NULL THEN 60 ELSE 90 END;
 RETURN jsonb_build_object('started_on',c.onboarding_started_on,'original_due_on',c.onboarding_started_on+60,
   'due_on',stop_on,'hold_on',CASE WHEN cardinality(missing)>0 AND today>stop_on THEN stop_on+1 END,
   'days_left',greatest(stop_on-today,0),'missing',missing,'extended_at',c.onboarding_extended_at,
   'extended_by',c.onboarding_extended_by,'extension_reason',c.onboarding_extension_reason,
   'can_extend',coalesce((erp_private.actor()).category_code='PARTNER' AND c.onboarding_extended_at IS NULL
      AND today<=c.onboarding_started_on+90 AND cardinality(missing)>0,false),
   'status',CASE WHEN cardinality(missing)=0 THEN 'Complete' WHEN today>stop_on THEN 'Inactive for Projects'
      WHEN c.onboarding_extended_at IS NOT NULL THEN 'Extended' ELSE 'Onboarding Ongoing' END);
END $$;

CREATE FUNCTION erp_private.onboarding_extend(p_client uuid,p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE snapshot jsonb; actor_id uuid;
BEGIN
 IF (erp_private.actor()).category_code IS DISTINCT FROM 'PARTNER' OR NOT erp_private.client_allowed(p_client) THEN
  RAISE EXCEPTION 'Only a Partner with access to this client can extend onboarding.' USING ERRCODE='42501';
 END IF;
 IF length(btrim(coalesce(p_reason,''))) NOT BETWEEN 10 AND 1000 THEN
  RAISE EXCEPTION 'Give the extension reason in 10 to 1,000 characters.' USING ERRCODE='22023';
 END IF;
 PERFORM 1 FROM erp_private.clients WHERE client_id=p_client AND deleted_at IS NULL FOR UPDATE;
 snapshot:=erp_private.onboarding_state(p_client);
 IF NOT coalesce((snapshot->>'can_extend')::boolean,false) THEN
  RAISE EXCEPTION 'This client cannot receive a further onboarding extension.' USING ERRCODE='23514';
 END IF;
 actor_id:=(erp_private.actor()).staff_id;
 UPDATE erp_private.clients SET onboarding_extended_at=now(),onboarding_extended_by=actor_id,
  onboarding_extension_reason=btrim(p_reason) WHERE client_id=p_client;
 INSERT INTO erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,before_values,after_values)
 VALUES ((erp_private.actor()).auth_user_id,current_user,'clients','ONBOARDING_EXTENDED',p_client,snapshot,erp_private.onboarding_state(p_client));
 RETURN erp_private.onboarding_state(p_client);
END $$;

CREATE FUNCTION erp_private.onboarding_project_hold(p_project uuid) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT erp_private.onboarding_hold_on(p.client_id)
 FROM erp_private.projects p WHERE p.project_id=p_project AND p.deleted_at IS NULL
 AND erp_private.project_allowed(p.project_id)
$$;

CREATE FUNCTION erp_private.onboarding_project_work_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cid uuid; held_on date;
BEGIN
 IF TG_TABLE_NAME='projects' THEN
  cid:=NEW.client_id;
  IF TG_OP='UPDATE' AND ((NEW.status='Archived' AND OLD.status<>'Archived')
    OR NEW.client_hold IS DISTINCT FROM OLD.client_hold) THEN RETURN NEW; END IF;
 ELSE
  SELECT client_id INTO cid FROM erp_private.projects WHERE project_id=NEW.project_id;
 END IF;
 held_on:=erp_private.onboarding_hold_on(cid);
 IF held_on IS NULL THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='tasks' AND TG_OP='UPDATE' THEN
  IF NEW.client_hold IS DISTINCT FROM OLD.client_hold OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN RETURN NEW; END IF;
 END IF;
 IF TG_TABLE_NAME='timesheets' THEN
  IF NEW.reverses_id IS NOT NULL OR NEW.work_date<held_on THEN RETURN NEW; END IF;
 END IF;
 IF TG_TABLE_NAME='ledger_journals' THEN
  IF NEW.kind='Opening' THEN RETURN NEW; END IF;
 END IF;
 RAISE EXCEPTION 'Projects are on hold from % because client onboarding is incomplete.',held_on USING ERRCODE='23514';
END $$;
CREATE TRIGGER zz_onboarding_project_work BEFORE INSERT OR UPDATE ON erp_private.projects
 FOR EACH ROW EXECUTE FUNCTION erp_private.onboarding_project_work_guard();
CREATE TRIGGER zz_onboarding_task_work BEFORE INSERT OR UPDATE ON erp_private.tasks
 FOR EACH ROW EXECUTE FUNCTION erp_private.onboarding_project_work_guard();
CREATE TRIGGER zz_onboarding_schedule BEFORE INSERT OR UPDATE ON erp_private.project_schedules
 FOR EACH ROW EXECUTE FUNCTION erp_private.onboarding_project_work_guard();
CREATE TRIGGER zz_onboarding_work_period BEFORE INSERT OR UPDATE ON erp_private.project_work_periods
 FOR EACH ROW EXECUTE FUNCTION erp_private.onboarding_project_work_guard();
CREATE TRIGGER zz_onboarding_time BEFORE INSERT OR UPDATE ON erp_private.timesheets
 FOR EACH ROW EXECUTE FUNCTION erp_private.onboarding_project_work_guard();
CREATE TRIGGER zz_onboarding_ledger BEFORE INSERT OR UPDATE ON erp_private.ledger_journals
 FOR EACH ROW EXECUTE FUNCTION erp_private.onboarding_project_work_guard();
CREATE TRIGGER zz_onboarding_tax_work BEFORE INSERT OR UPDATE ON erp_private.tax_cases
 FOR EACH ROW EXECUTE FUNCTION erp_private.onboarding_project_work_guard();
CREATE TRIGGER zz_onboarding_procedure BEFORE INSERT OR UPDATE ON erp_private.task_procedures
 FOR EACH ROW EXECUTE FUNCTION erp_private.onboarding_project_work_guard();
CREATE TRIGGER zz_onboarding_period_import BEFORE INSERT OR UPDATE ON erp_private.period_imports
 FOR EACH ROW EXECUTE FUNCTION erp_private.onboarding_project_work_guard();
CREATE TRIGGER zz_onboarding_workbook BEFORE INSERT OR UPDATE ON erp_private.workbook_batches
 FOR EACH ROW EXECUTE FUNCTION erp_private.onboarding_project_work_guard();
CREATE TRIGGER zz_onboarding_workbook_row BEFORE INSERT OR UPDATE ON erp_private.workbook_rows
 FOR EACH ROW EXECUTE FUNCTION erp_private.onboarding_project_work_guard();
CREATE TRIGGER zz_onboarding_sales_review BEFORE INSERT OR UPDATE ON erp_private.sales_reconciliations
 FOR EACH ROW EXECUTE FUNCTION erp_private.onboarding_project_work_guard();

CREATE FUNCTION erp_private.onboarding_invoice_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE held_on date;
BEGIN
 IF NEW.status='Void' THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND OLD.status='Posted' THEN RETURN NEW; END IF;
 held_on:=erp_private.onboarding_hold_on(NEW.client_id);
 IF held_on IS NULL THEN RETURN NEW; END IF;
 IF NEW.recurring_fee_schedule_id IS NOT NULL AND TG_OP='INSERT' THEN
  RAISE EXCEPTION 'Recurring invoices pause during the onboarding hold.' USING ERRCODE='23514';
 END IF;
 IF NEW.service_from IS NULL OR NEW.service_to IS NULL OR NEW.service_to>=held_on THEN
  RAISE EXCEPTION 'Enter the service dates for completed work. The service period must end before the onboarding hold began on %.',held_on USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER zz_onboarding_invoice BEFORE INSERT OR UPDATE OF service_from,service_to,status ON erp_private.invoices
 FOR EACH ROW EXECUTE FUNCTION erp_private.onboarding_invoice_guard();

CREATE OR REPLACE FUNCTION erp_private.client_is_active(p_client uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM erp_private.clients c WHERE c.client_id=p_client AND c.deleted_at IS NULL
  AND erp_private.client_status_of(c.service_status,c.record_status)='Active')
  AND erp_private.onboarding_hold_on(p_client) IS NULL
$$;

-- The scheduler skips a held client so that its work does not abort another client's run.
DO $migration$
DECLARE definition text; patched text;
BEGIN
 definition:=pg_get_functiondef('erp_private.run_workspace_scheduler()'::regprocedure);
 patched:=replace(definition,'AND pr.client_hold IS NULL LOOP',
  'AND pr.client_hold IS NULL AND erp_private.client_is_active(pr.client_id) LOOP');
 IF definition=patched THEN RAISE EXCEPTION 'Onboarding hold was not applied to the task scheduler.'; END IF;
 EXECUTE patched;
END $migration$;

CREATE FUNCTION erp_private.notify_overdue_onboarding() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 INSERT INTO erp_private.notifications(recipient_id,message,event_key)
 SELECT recipient.staff_id,
   c.company_name || ': onboarding is overdue. Project work is paused. Open Setup review for the outstanding items.',
   'onboarding-hold:' || c.client_id || ':' || cutoff.held_on || ':' || recipient.staff_id
 FROM erp_private.clients c
 JOIN erp_private.staff_members owner ON owner.staff_id=c.owner_staff_id
 CROSS JOIN LATERAL (SELECT erp_private.onboarding_hold_on(c.client_id) held_on) cutoff
 CROSS JOIN LATERAL (
   SELECT s.staff_id FROM erp_private.staff_members s
   WHERE s.staff_id IN (owner.staff_id,owner.manager_id) AND s.access_status='Active' AND s.deleted_at IS NULL
   AND (s.staff_id=owner.staff_id OR s.category_code='PARTNER' OR EXISTS (
     SELECT 1 FROM erp_private.client_firm_links l JOIN erp_private.staff_firm_access f USING(firm_id)
     WHERE l.client_id=c.client_id AND l.deleted_at IS NULL AND f.staff_id=s.staff_id AND f.deleted_at IS NULL
   ))
 ) recipient
 WHERE c.deleted_at IS NULL AND c.record_status<>'Archived' AND c.service_status='Active' AND c.onboarding_started_on IS NOT NULL
   AND c.onboarding_started_on+60<(now() at time zone 'Africa/Nairobi')::date AND cutoff.held_on IS NOT NULL
 ON CONFLICT(event_key) DO NOTHING
$$;
SELECT cron.schedule('pcl-onboarding-overdue','5 21 * * *','select erp_private.notify_overdue_onboarding();');

REVOKE ALL ON FUNCTION erp_private.onboarding_client_clock(),erp_private.onboarding_start_on_handoff(),
 erp_private.onboarding_missing(uuid),erp_private.onboarding_hold_on(uuid),erp_private.onboarding_state(uuid),
 erp_private.onboarding_extend(uuid,text),erp_private.onboarding_project_hold(uuid),
 erp_private.onboarding_project_work_guard(),erp_private.onboarding_invoice_guard(),erp_private.notify_overdue_onboarding()
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.onboarding_state(uuid),erp_private.onboarding_extend(uuid,text),
 erp_private.onboarding_project_hold(uuid) TO erp_api;

