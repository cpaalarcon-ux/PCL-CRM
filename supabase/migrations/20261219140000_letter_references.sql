-- Engagement letters held in the physical file (Partner decision 29 Nov 2026): recorded by reference, confirmed by a different Manager or Partner.
-- The PDF is optional. A reference is not evidence that the document exists until a Manager who can see the record confirms it.
CREATE TABLE erp_private.client_letter_records(
 record_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 client_id uuid NOT NULL REFERENCES erp_private.clients,
 reference text NOT NULL CHECK(length(btrim(reference)) BETWEEN 3 AND 200),
 signed_on date,
 expires_on date,
 physical_location text CHECK(physical_location IS NULL OR length(physical_location)<=200),
 document_id uuid REFERENCES erp_private.documents,
 recorded_by uuid NOT NULL REFERENCES erp_private.staff_members,
 recorded_at timestamptz NOT NULL DEFAULT now(),
 confirmed_by uuid REFERENCES erp_private.staff_members,
 confirmed_at timestamptz,
 superseded_at timestamptz,
 CHECK((confirmed_by IS NULL)=(confirmed_at IS NULL)),
 CHECK(expires_on IS NULL OR signed_on IS NULL OR expires_on>=signed_on)
);
CREATE UNIQUE INDEX client_letter_one_open ON erp_private.client_letter_records(client_id,lower(btrim(reference))) WHERE superseded_at IS NULL;
CREATE INDEX client_letter_client_idx ON erp_private.client_letter_records(client_id);
ALTER TABLE erp_private.client_letter_records ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.client_letter_records FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON erp_private.client_letter_records TO erp_api;
CREATE POLICY client_letter_read ON erp_private.client_letter_records FOR SELECT TO erp_api USING(erp_private.is_leader() AND erp_private.client_allowed(client_id));
CREATE POLICY client_letter_add ON erp_private.client_letter_records FOR INSERT TO erp_api WITH CHECK(erp_private.is_leader() AND erp_private.client_allowed(client_id) AND recorded_by=(erp_private.actor()).staff_id AND confirmed_by IS NULL);
CREATE POLICY client_letter_confirm ON erp_private.client_letter_records FOR UPDATE TO erp_api USING(erp_private.is_leader() AND erp_private.client_allowed(client_id) AND confirmed_by IS NULL AND superseded_at IS NULL) WITH CHECK(erp_private.is_leader() AND erp_private.client_allowed(client_id));
