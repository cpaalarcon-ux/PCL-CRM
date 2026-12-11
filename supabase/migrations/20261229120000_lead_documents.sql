-- Lead documents (Partner decisions of 29 Nov 2026).
-- A lead can hold the identity documents gathered while scoping it (CR12, certificate of incorporation, KRA PIN certificate and similar).
-- They are attach-only: nothing is read from the file automatically. On conversion each document is COPIED, never moved, into the client's
-- Permanent File as a new document record with its own stored object. The lead keeps its originals; the client file is the source of truth.
CREATE TABLE erp_private.lead_documents (
 lead_document_id uuid PRIMARY KEY,
 lead_id uuid NOT NULL REFERENCES erp_private.leads,
 document_type text NOT NULL CHECK (document_type IN ('CR12','Certificate of incorporation or registration','KRA PIN certificate',
  'Business permit','Partnership deed','Other')),
 description text NOT NULL DEFAULT '' CHECK (length(description)<=200),
 file_name text NOT NULL CHECK (btrim(file_name)<>''),
 object_key text NOT NULL UNIQUE CHECK (object_key ~ '^leads/[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|png|jpg)$'),
 file_size_bytes bigint NOT NULL CHECK (file_size_bytes>0),
 sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
 mime_type text NOT NULL CHECK (mime_type IN ('application/pdf','image/png','image/jpeg')),
 uploaded_by uuid NOT NULL REFERENCES erp_private.staff_members,
 uploaded_at timestamptz NOT NULL DEFAULT now(),
 removed_at timestamptz,
 removed_by uuid REFERENCES erp_private.staff_members,
 remove_reason text,
 CHECK ((removed_at IS NULL)=(removed_by IS NULL) AND (removed_at IS NULL)=(remove_reason IS NULL)),
 CHECK (remove_reason IS NULL OR length(btrim(remove_reason)) BETWEEN 5 AND 500),
 CHECK (document_type<>'Other' OR length(btrim(description))>=3)
);
CREATE INDEX lead_documents_lead ON erp_private.lead_documents(lead_id);
CREATE UNIQUE INDEX lead_documents_one_copy_per_file ON erp_private.lead_documents(lead_id,sha256) WHERE removed_at IS NULL;

CREATE TABLE erp_private.lead_document_copies (
 lead_document_id uuid NOT NULL REFERENCES erp_private.lead_documents,
 client_id uuid NOT NULL REFERENCES erp_private.clients,
 document_id uuid NOT NULL UNIQUE REFERENCES erp_private.documents,
 copied_by uuid NOT NULL REFERENCES erp_private.staff_members,
 copied_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (lead_document_id,client_id)
);

-- A lead document can only change by being removed with a reason, and only while the lead is not yet linked to a client.
CREATE FUNCTION erp_private.lead_document_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF (to_jsonb(NEW)-ARRAY['removed_at','removed_by','remove_reason']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['removed_at','removed_by','remove_reason'])
  OR OLD.removed_at IS NOT NULL THEN
  RAISE EXCEPTION 'A lead document is never changed; remove it with a reason and upload the right file' USING ERRCODE='23514';
 END IF;
 IF EXISTS(SELECT 1 FROM erp_private.leads l WHERE l.lead_id=OLD.lead_id AND l.client_id IS NOT NULL) THEN
  RAISE EXCEPTION 'The lead is linked to a client; its documents are kept as they were copied' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER lead_document_guard BEFORE UPDATE ON erp_private.lead_documents FOR EACH ROW EXECUTE FUNCTION erp_private.lead_document_guard();

ALTER TABLE erp_private.lead_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.lead_documents FORCE ROW LEVEL SECURITY;
ALTER TABLE erp_private.lead_document_copies ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.lead_document_copies FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON erp_private.lead_documents TO erp_api;
GRANT UPDATE(removed_at,removed_by,remove_reason) ON erp_private.lead_documents TO erp_api;
GRANT SELECT,INSERT ON erp_private.lead_document_copies TO erp_api;

-- Visibility follows the lead (leads_read applies inside the subquery).
CREATE POLICY lead_documents_read ON erp_private.lead_documents FOR SELECT TO erp_api
 USING (EXISTS (SELECT 1 FROM erp_private.leads l WHERE l.lead_id=lead_documents.lead_id));
CREATE POLICY lead_documents_add ON erp_private.lead_documents FOR INSERT TO erp_api
 WITH CHECK (uploaded_by=(erp_private.actor()).staff_id AND removed_at IS NULL
  AND coalesce((erp_private.actor()).category_code IN ('PARTNER','MANAGER','SUPERVISOR'),false)
  AND EXISTS (SELECT 1 FROM erp_private.leads l WHERE l.lead_id=lead_documents.lead_id AND l.client_id IS NULL AND l.stage<>'Converted'));
CREATE POLICY lead_documents_remove ON erp_private.lead_documents FOR UPDATE TO erp_api
 USING (removed_at IS NULL AND coalesce((erp_private.actor()).category_code IN ('PARTNER','MANAGER','SUPERVISOR'),false)
  AND EXISTS (SELECT 1 FROM erp_private.leads l WHERE l.lead_id=lead_documents.lead_id AND l.client_id IS NULL))
 WITH CHECK (removed_by=(erp_private.actor()).staff_id);
CREATE POLICY lead_document_copies_read ON erp_private.lead_document_copies FOR SELECT TO erp_api
 USING (erp_private.client_allowed(client_id));
CREATE POLICY lead_document_copies_add ON erp_private.lead_document_copies FOR INSERT TO erp_api
 WITH CHECK (erp_private.is_leader() AND copied_by=(erp_private.actor()).staff_id AND erp_private.client_allowed(client_id)
  AND EXISTS (SELECT 1 FROM erp_private.lead_documents d JOIN erp_private.leads l USING(lead_id)
   WHERE d.lead_document_id=lead_document_copies.lead_document_id AND l.client_id=lead_document_copies.client_id));

CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.lead_documents
 FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('lead_document_id');
CREATE TRIGGER change_audit AFTER INSERT ON erp_private.lead_document_copies
 FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('document_id');
