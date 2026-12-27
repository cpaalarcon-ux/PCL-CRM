-- Bulk client onboarding and draft project creation (the Partner's request of 27 Dec 2026).
-- An uploaded workbook is matched to clients that are already in the ERP. Nothing here creates a client, overwrites a value or approves anything:
--  * a row is matched by KRA PIN. A row that matches on name only, or whose PIN and name disagree, is held until a Manager or Partner says which client it is;
--  * only a field that is empty is filled, only with evidence named in the file, and as an ordinary recorded fact that a different person still verifies;
--  * a value that differs from the one on file is kept beside it as an open difference until a Manager or Partner decides, with a reason.
-- The upload, each held row and each field are separate records. They cannot be deleted, and only the decision can be added to them.
CREATE TABLE erp_private.onboarding_match_batches(
 batch_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 batch_ref text NOT NULL UNIQUE CHECK(batch_ref ~ '^OM-[0-9]{8}-[A-Z0-9]{4}$'),
 file_name text NOT NULL CHECK(char_length(btrim(file_name)) BETWEEN 1 AND 200),
 file_sha256 text NOT NULL CHECK(file_sha256 ~ '^[0-9a-f]{64}$'),
 source_kind text NOT NULL CHECK(source_kind IN('Online register','Prior record','Import','Client statement')),
 row_count integer NOT NULL CHECK(row_count BETWEEN 1 AND 200),
 summary jsonb NOT NULL CHECK(jsonb_typeof(summary)='object'),
 uploaded_by uuid NOT NULL REFERENCES erp_private.staff_members,
 uploaded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX onboarding_match_batches_by_idx ON erp_private.onboarding_match_batches(uploaded_by,uploaded_at DESC);
CREATE INDEX onboarding_match_batches_sha_idx ON erp_private.onboarding_match_batches(file_sha256);
CREATE TABLE erp_private.onboarding_match_rows(
 row_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 batch_id uuid NOT NULL REFERENCES erp_private.onboarding_match_batches ON DELETE RESTRICT,
 row_no integer NOT NULL CHECK(row_no>=1),
 sheet_name text CHECK(char_length(sheet_name)<=200),
 sheet_pin text CHECK(char_length(sheet_pin)<=40),
 status text NOT NULL CHECK(status IN('Matched','Held','No client','Not this client')),
 reason text CHECK(char_length(reason)<=600),
 client_id uuid REFERENCES erp_private.clients ON DELETE RESTRICT,
 candidate_ids uuid[] NOT NULL DEFAULT '{}',
 file_values jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(file_values)='object'),
 filled integer NOT NULL DEFAULT 0,same integer NOT NULL DEFAULT 0,conflicts integer NOT NULL DEFAULT 0,left_out integer NOT NULL DEFAULT 0,
 decided_by uuid REFERENCES erp_private.staff_members,decided_at timestamptz,decision_note text CHECK(char_length(btrim(decision_note)) BETWEEN 5 AND 500),
 UNIQUE(batch_id,row_no),
 CHECK((status='Matched')=(client_id IS NOT NULL)),
 CHECK((decided_by IS NULL)=(decided_at IS NULL) AND (decided_by IS NULL)=(decision_note IS NULL)),
 CHECK(status NOT IN('Held','No client') OR decided_by IS NULL),
 CHECK(status<>'Not this client' OR decided_by IS NOT NULL)
);
CREATE INDEX onboarding_match_rows_client_idx ON erp_private.onboarding_match_rows(client_id) WHERE client_id IS NOT NULL;
CREATE INDEX onboarding_match_rows_held_idx ON erp_private.onboarding_match_rows(batch_id) WHERE status='Held';
CREATE INDEX onboarding_match_rows_decided_by_idx ON erp_private.onboarding_match_rows(decided_by) WHERE decided_by IS NOT NULL;
CREATE TABLE erp_private.onboarding_match_items(
 item_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 row_id uuid NOT NULL REFERENCES erp_private.onboarding_match_rows ON DELETE RESTRICT,
 client_id uuid NOT NULL REFERENCES erp_private.clients ON DELETE RESTRICT,
 field_key text NOT NULL CHECK(field_key ~ '^[a-z][a-z0-9_]{1,59}$'),
 file_value text NOT NULL CHECK(char_length(file_value) BETWEEN 1 AND 500),
 evidence text CHECK(char_length(evidence)<=300),
 outcome text NOT NULL CHECK(outcome IN('Filled','Conflict','No evidence','Not valid')),
 detail text CHECK(char_length(detail)<=600),
 current_value text CHECK(char_length(current_value)<=500),
 current_source text CHECK(current_source IN('Client record','Recorded fact','Verified fact')),
 decision text CHECK(decision IN('Keep current','Use the file','Corrected by hand')),
 decided_by uuid REFERENCES erp_private.staff_members,decided_at timestamptz,decision_reason text CHECK(char_length(btrim(decision_reason)) BETWEEN 5 AND 500),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(row_id,field_key),
 CHECK((decision IS NULL)=(decided_by IS NULL) AND (decision IS NULL)=(decided_at IS NULL) AND (decision IS NULL)=(decision_reason IS NULL)),
 CHECK(decision IS NULL OR outcome='Conflict'),
 CHECK(outcome<>'Conflict' OR (current_value IS NOT NULL AND current_source IS NOT NULL)),
 CHECK(outcome<>'Filled' OR evidence IS NOT NULL)
);
CREATE INDEX onboarding_match_items_client_idx ON erp_private.onboarding_match_items(client_id,field_key);
CREATE INDEX onboarding_match_items_open_idx ON erp_private.onboarding_match_items(client_id) WHERE outcome='Conflict' AND decision IS NULL;
CREATE INDEX onboarding_match_items_decided_by_idx ON erp_private.onboarding_match_items(decided_by) WHERE decided_by IS NOT NULL;

CREATE FUNCTION erp_private.onboarding_match_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
 IF TG_OP='DELETE' OR TG_TABLE_NAME='onboarding_match_batches' THEN RAISE EXCEPTION 'An onboarding upload is part of the audit trail and cannot be changed or removed.' USING ERRCODE='42501'; END IF;
 IF NEW.decided_by IS DISTINCT FROM (erp_private.actor()).staff_id THEN RAISE EXCEPTION 'A decision is recorded under your own name.' USING ERRCODE='42501'; END IF;
 IF TG_TABLE_NAME='onboarding_match_rows' THEN
  IF OLD.status<>'Held' OR NEW.status NOT IN('Matched','Not this client') THEN RAISE EXCEPTION 'Only a held row can be decided, and only once.' USING ERRCODE='42501'; END IF;
  IF (to_jsonb(NEW)-ARRAY['status','client_id','filled','same','conflicts','left_out','decided_by','decided_at','decision_note'])
   IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','client_id','filled','same','conflicts','left_out','decided_by','decided_at','decision_note'])
   THEN RAISE EXCEPTION 'What the file said cannot be changed.' USING ERRCODE='42501'; END IF;
  RETURN NEW;
 END IF;
 IF OLD.outcome<>'Conflict' OR OLD.decision IS NOT NULL OR NEW.decision IS NULL THEN RAISE EXCEPTION 'Only an open difference can be decided, and only once.' USING ERRCODE='42501'; END IF;
 IF (to_jsonb(NEW)-ARRAY['decision','decided_by','decided_at','decision_reason']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['decision','decided_by','decided_at','decision_reason'])
  THEN RAISE EXCEPTION 'What the file said cannot be changed.' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.onboarding_match_guard() FROM PUBLIC,anon,authenticated,service_role;
DO $x$
DECLARE t text;k text;
BEGIN
 FOREACH t IN ARRAY ARRAY['onboarding_match_batches','onboarding_match_rows','onboarding_match_items'] LOOP
  k:=CASE t WHEN 'onboarding_match_batches' THEN 'batch_id' WHEN 'onboarding_match_rows' THEN 'row_id' ELSE 'item_id' END;
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);
  EXECUTE format('CREATE TRIGGER guard BEFORE UPDATE OR DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.onboarding_match_guard()',t);
  EXECUTE format('CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.log_change(%L)',t,k);
 END LOOP;
END $x$;
GRANT SELECT,INSERT ON erp_private.onboarding_match_batches TO erp_api;
GRANT SELECT,INSERT,UPDATE ON erp_private.onboarding_match_rows,erp_private.onboarding_match_items TO erp_api;
CREATE POLICY omb_read ON erp_private.onboarding_match_batches FOR SELECT TO erp_api USING(erp_private.is_leader());
CREATE POLICY omb_add ON erp_private.onboarding_match_batches FOR INSERT TO erp_api WITH CHECK(erp_private.is_leader() AND uploaded_by=(erp_private.actor()).staff_id);
CREATE POLICY omr_read ON erp_private.onboarding_match_rows FOR SELECT TO erp_api USING(erp_private.is_leader() AND (client_id IS NULL OR erp_private.client_allowed(client_id)));
CREATE POLICY omr_add ON erp_private.onboarding_match_rows FOR INSERT TO erp_api WITH CHECK(erp_private.is_leader() AND status IN('Matched','Held','No client') AND decided_by IS NULL AND (client_id IS NULL OR erp_private.client_allowed(client_id))
 AND EXISTS(SELECT 1 FROM erp_private.onboarding_match_batches b WHERE b.batch_id=onboarding_match_rows.batch_id AND b.uploaded_by=(erp_private.actor()).staff_id));
CREATE POLICY omr_decide ON erp_private.onboarding_match_rows FOR UPDATE TO erp_api USING(erp_private.is_leader() AND (client_id IS NULL OR erp_private.client_allowed(client_id))) WITH CHECK(erp_private.is_leader() AND (client_id IS NULL OR erp_private.client_allowed(client_id)));
-- Staff who may open the client see its differences, so that the outstanding-items list is complete for them. Only a Manager or Partner decides.
CREATE POLICY omi_read ON erp_private.onboarding_match_items FOR SELECT TO erp_api USING((erp_private.actor()).category_code IN('PARTNER','MANAGER','SUPERVISOR','ASSISTANT') AND erp_private.client_allowed(client_id));
CREATE POLICY omi_add ON erp_private.onboarding_match_items FOR INSERT TO erp_api WITH CHECK(erp_private.is_leader() AND decision IS NULL AND erp_private.client_allowed(client_id)
 AND EXISTS(SELECT 1 FROM erp_private.onboarding_match_rows r WHERE r.row_id=onboarding_match_items.row_id AND r.client_id=onboarding_match_items.client_id));
CREATE POLICY omi_decide ON erp_private.onboarding_match_items FOR UPDATE TO erp_api USING(erp_private.is_leader() AND erp_private.client_allowed(client_id)) WITH CHECK(erp_private.is_leader() AND erp_private.client_allowed(client_id));

-- Every project of a client for one service, including one the caller cannot open, so that a second project is never made because the first was out of sight.
CREATE FUNCTION erp_private.client_service_projects(p_client uuid,p_service text) RETURNS TABLE(project_id uuid,project_name text,status text,handling_firm_id uuid,firm_name text,can_open boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT p.project_id,CASE WHEN erp_private.project_allowed(p.project_id) THEN p.project_name END,p.status,p.handling_firm_id,f.legal_name,erp_private.project_allowed(p.project_id)
 FROM erp_private.projects p JOIN erp_private.firms f ON f.firm_id=p.handling_firm_id
 WHERE p.client_id=p_client AND p.service_code=p_service AND p.deleted_at IS NULL AND erp_private.is_leader() AND erp_private.client_allowed(p_client)
 ORDER BY (p.status='Archived'),p.created_at
$$;
REVOKE ALL ON FUNCTION erp_private.client_service_projects(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.client_service_projects(uuid,text) TO erp_api;

ALTER TABLE erp_private.bulk_setup_runs DROP CONSTRAINT IF EXISTS bulk_setup_runs_operation_check;
ALTER TABLE erp_private.bulk_setup_runs ADD CONSTRAINT bulk_setup_runs_operation_check CHECK(operation IN('ENGAGEMENT','PROJECT_DRAFT','PAYROLL_RETURNS','CHART_PROPOSE','CHART_APPROVE','CHART_PROVISIONAL','CHART_FINALISE','ENGAGEMENT_ACTIVATE','KYC_VERIFY','SECTIONS_SEND','ENGAGEMENT_TEAM','ONBOARD_RUN'));
