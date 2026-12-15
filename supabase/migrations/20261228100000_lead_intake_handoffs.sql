ALTER TABLE erp_private.leads
 ADD COLUMN intake jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(intake)='object'),
 ADD COLUMN public_source_url text,
 ADD COLUMN public_source_reference text,
 ADD COLUMN public_source_seen_on date;
CREATE UNIQUE INDEX leads_firm_public_item_unique ON erp_private.leads(firm_id,public_source_url,lower(public_source_reference))
 WHERE deleted_at IS NULL AND public_source_url IS NOT NULL;

CREATE TABLE erp_private.lead_intake_handoffs (
 handoff_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 lead_id uuid NOT NULL UNIQUE REFERENCES erp_private.leads,
 client_id uuid NOT NULL REFERENCES erp_private.clients,
 project_id uuid NOT NULL UNIQUE REFERENCES erp_private.projects,
 acceptance_pack_id uuid NOT NULL REFERENCES erp_private.client_acceptance_packs,
 letter_record_id uuid REFERENCES erp_private.client_letter_records,
 letter_document_id uuid REFERENCES erp_private.documents,
 confirmed_details jsonb NOT NULL,
 confirmed_by uuid NOT NULL REFERENCES erp_private.staff_members,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK (num_nonnulls(letter_record_id,letter_document_id)=1)
);
CREATE INDEX lead_intake_handoffs_client ON erp_private.lead_intake_handoffs(client_id);
ALTER TABLE erp_private.lead_intake_handoffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.lead_intake_handoffs FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON erp_private.lead_intake_handoffs TO erp_api;
CREATE POLICY lead_intake_handoff_read ON erp_private.lead_intake_handoffs FOR SELECT TO erp_api
 USING (erp_private.client_allowed(client_id) AND erp_private.project_allowed(project_id));
CREATE POLICY lead_intake_handoff_insert ON erp_private.lead_intake_handoffs FOR INSERT TO erp_api
 WITH CHECK (erp_private.is_leader() AND erp_private.client_allowed(client_id)
  AND erp_private.project_allowed(project_id) AND confirmed_by=(erp_private.actor()).staff_id);
CREATE TRIGGER change_audit AFTER INSERT ON erp_private.lead_intake_handoffs
 FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('handoff_id');

CREATE OR REPLACE FUNCTION erp_private.lead_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 system_fields text[]:=ARRAY['deleted_at','updated_at','revision','potential_pie'];
 scoping_fields text[]:=ARRAY['expected_year_end','entity_type','registration_number','directors','activity_code',
  'engagement_scope','proposed_fee','fee_frequency','intake'];
BEGIN
 IF NEW.firm_id IS DISTINCT FROM OLD.firm_id OR NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.request_id IS DISTINCT FROM OLD.request_id THEN
  RAISE EXCEPTION 'Lead ownership and handling firm are fixed; create a separate lead' USING ERRCODE='23514';
 END IF;
 IF OLD.stage='Converted' AND (to_jsonb(NEW)-system_fields) IS DISTINCT FROM (to_jsonb(OLD)-system_fields) AND (
  (to_jsonb(NEW)-system_fields-scoping_fields) IS DISTINCT FROM (to_jsonb(OLD)-system_fields-scoping_fields)
  OR EXISTS(SELECT 1 FROM erp_private.lead_intake_handoffs h WHERE h.lead_id=OLD.lead_id)
 ) THEN
  RAISE EXCEPTION 'The linked lead identity and confirmed handoff are fixed; update the client through set-up' USING ERRCODE='23514';
 END IF;
 IF NEW.client_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.client_firm_links l
  WHERE l.client_id=NEW.client_id AND l.firm_id=NEW.firm_id AND l.deleted_at IS NULL) THEN
  RAISE EXCEPTION 'Client must be linked to the same handling firm' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;$$;
