-- Document lifecycle, step 1: retention classes and the 7-year rule for KYC and audit evidence.
-- PERMANENT evidence (KYC and Permanent File, signed engagement letters, current-year audit, working papers, PBC documents, final reports and BRS receipts) is kept at least 7 years from filing.
-- Nobody deletes it. "Updating" it is a new version in the same version group; the old version stays. When the 7 years end the file is flagged for a Partner, who keeps it for longer or approves release.
-- A file is only ever removed after a recorded decision, and only the stored file goes: the document record, its fingerprint and history stay.
ALTER TABLE erp_private.documents
 ADD COLUMN retention_class text NOT NULL DEFAULT 'STANDARD' CHECK (retention_class IN ('STANDARD','PERMANENT','TRANSIENT','MESSENGER_BULK')),
 ADD COLUMN keep_until date;

CREATE FUNCTION erp_private.permanent_category(cat text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT cat IN ('Permanent File','Signed Engagement Letters','Current Year Audit','Working Papers','PBC Documents','BRS Receipts','Final Reports') $$;

-- Existing evidence is classed from the day it was filed. The guard trigger blocks changes to locked rows, so it is off for this one statement.
ALTER TABLE erp_private.documents DISABLE TRIGGER USER;
UPDATE erp_private.documents SET retention_class='PERMANENT',keep_until=(uploaded_at::date+interval '7 years')::date,is_locked=true WHERE erp_private.permanent_category(category);
UPDATE erp_private.documents SET retention_class='TRANSIENT' WHERE category='Import Sources';
ALTER TABLE erp_private.documents ENABLE TRIGGER USER;
ALTER TABLE erp_private.documents ADD CONSTRAINT documents_permanent_keep_until CHECK ((retention_class='PERMANENT')=(keep_until IS NOT NULL));

CREATE OR REPLACE FUNCTION erp_private.document_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF OLD.is_locked THEN RAISE EXCEPTION 'Locked evidence cannot be changed; create a new version' USING ERRCODE='23514'; END IF;
  IF (NEW.object_key,NEW.sha256,NEW.file_size_bytes,NEW.version_group,NEW.version,NEW.client_id,NEW.handling_firm_id,NEW.uploaded_by,NEW.uploaded_at)
     IS DISTINCT FROM (OLD.object_key,OLD.sha256,OLD.file_size_bytes,OLD.version_group,OLD.version,OLD.client_id,OLD.handling_firm_id,OLD.uploaded_by,OLD.uploaded_at) THEN
   RAISE EXCEPTION 'Original evidence identity cannot be overwritten; create a new version' USING ERRCODE='23514';
  END IF;
 END IF;
 IF erp_private.permanent_category(NEW.category) THEN
  NEW.is_locked:=true;NEW.retention_class:='PERMANENT';
  IF NEW.keep_until IS NULL THEN NEW.keep_until:=(current_date+interval '7 years')::date; END IF;
 ELSIF NEW.category='Import Sources' AND NEW.retention_class='STANDARD' THEN NEW.retention_class:='TRANSIENT';
 END IF;
 RETURN NEW;
END $$;

-- Partner decisions at the end of the 7 years. Append only. The effective keep-until date is the latest date any decision set.
CREATE TABLE erp_private.document_retention_reviews(
 review_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 document_id uuid NOT NULL REFERENCES erp_private.documents,
 decision text NOT NULL CHECK (decision IN ('Keep','Release approved')),
 keep_until date,
 note text NOT NULL CHECK (char_length(btrim(note)) BETWEEN 10 AND 500),
 decided_by uuid NOT NULL REFERENCES erp_private.staff_members,
 decided_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((decision='Keep')=(keep_until IS NOT NULL))
);
CREATE INDEX document_retention_reviews_doc_idx ON erp_private.document_retention_reviews(document_id,decided_at DESC);
CREATE INDEX document_retention_reviews_by_idx ON erp_private.document_retention_reviews(decided_by);
ALTER TABLE erp_private.document_retention_reviews ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.document_retention_reviews FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.document_retention_reviews FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON erp_private.document_retention_reviews TO erp_api;
CREATE POLICY document_retention_reviews_read ON erp_private.document_retention_reviews FOR SELECT TO erp_api USING(erp_private.is_leader() AND EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=document_retention_reviews.document_id AND erp_private.client_allowed(d.client_id)));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON erp_private.document_retention_reviews FOR EACH ROW EXECUTE FUNCTION erp_private.reject_audit_change();
CREATE TRIGGER audit AFTER INSERT ON erp_private.document_retention_reviews FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('review_id');

-- The queue of stored files to remove. A row is added only by a rule that has a recorded reason; the sweeper removes the stored file and stamps it. The document record is never removed.
CREATE TABLE erp_private.document_file_removals(
 document_id uuid PRIMARY KEY REFERENCES erp_private.documents,
 reason text NOT NULL CHECK (reason IN ('IMPORT_MAPPED','MESSENGER_EXPIRED','RELEASE_APPROVED')),
 queued_at timestamptz NOT NULL DEFAULT now(),
 remove_after timestamptz NOT NULL DEFAULT now(),
 removed_at timestamptz,
 attempts integer NOT NULL DEFAULT 0,
 last_error text,
 CHECK (removed_at IS NULL OR removed_at>=queued_at)
);
CREATE INDEX document_file_removals_due_idx ON erp_private.document_file_removals(remove_after) WHERE removed_at IS NULL;
ALTER TABLE erp_private.document_file_removals ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.document_file_removals FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.document_file_removals FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON erp_private.document_file_removals TO erp_api;
CREATE POLICY document_file_removals_read ON erp_private.document_file_removals FOR SELECT TO erp_api USING(erp_private.is_leader() AND EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=document_file_removals.document_id AND erp_private.client_allowed(d.client_id)));
CREATE TRIGGER audit AFTER INSERT OR UPDATE ON erp_private.document_file_removals FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('document_id');

CREATE FUNCTION erp_private.document_keep_until(p_doc uuid) RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT greatest(d.keep_until,(SELECT max(r.keep_until) FROM erp_private.document_retention_reviews r WHERE r.document_id=d.document_id))
 FROM erp_private.documents d WHERE d.document_id=p_doc $$;

-- Permanent files whose keep-until date has passed with no later decision. Partner only.
CREATE FUNCTION erp_private.documents_retention_due() RETURNS TABLE(document_id uuid,client_id uuid,client_name text,category text,file_name text,version integer,uploaded_at timestamptz,keep_until date,released boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT d.document_id,d.client_id,c.company_name,d.category,d.file_name,d.version,d.uploaded_at,erp_private.document_keep_until(d.document_id),
  EXISTS(SELECT 1 FROM erp_private.document_retention_reviews r WHERE r.document_id=d.document_id AND r.decision='Release approved')
 FROM erp_private.documents d JOIN erp_private.clients c ON c.client_id=d.client_id
 WHERE (erp_private.actor()).category_code='PARTNER' AND d.retention_class='PERMANENT' AND d.deleted_at IS NULL AND erp_private.client_allowed(d.client_id)
  AND erp_private.document_keep_until(d.document_id)<=current_date
  AND NOT EXISTS(SELECT 1 FROM erp_private.document_retention_reviews r WHERE r.document_id=d.document_id AND r.decision='Release approved')
 ORDER BY 8,c.company_name $$;

CREATE FUNCTION erp_private.document_retention_decide(p_doc uuid,p_decision text,p_keep_until date,p_note text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a record;d record;rid uuid;cur date;
BEGIN
 a:=erp_private.actor();
 IF a.category_code IS DISTINCT FROM 'PARTNER' THEN RAISE EXCEPTION 'Only a Partner decides what happens to a file at the end of its retention period' USING ERRCODE='42501'; END IF;
 SELECT * INTO d FROM erp_private.documents WHERE document_id=p_doc AND deleted_at IS NULL FOR SHARE;
 IF NOT FOUND OR NOT erp_private.client_allowed(d.client_id) THEN RAISE EXCEPTION 'The file was not found' USING ERRCODE='42501'; END IF;
 IF d.retention_class<>'PERMANENT' THEN RAISE EXCEPTION 'Only a file in the 7-year retention class has a retention decision' USING ERRCODE='23514'; END IF;
 cur:=erp_private.document_keep_until(p_doc);
 IF cur>current_date THEN RAISE EXCEPTION 'This file is kept until % and is not yet due for review',cur USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.document_retention_reviews WHERE document_id=p_doc AND decision='Release approved') THEN RAISE EXCEPTION 'Release has already been approved for this file' USING ERRCODE='23514'; END IF;
 IF p_decision='Keep' THEN
  IF p_keep_until IS NULL OR p_keep_until<=current_date OR p_keep_until>current_date+interval '10 years' THEN RAISE EXCEPTION 'Choose a keep-until date in the future, within 10 years' USING ERRCODE='23514'; END IF;
 ELSIF p_decision='Release approved' THEN p_keep_until:=NULL;
 ELSE RAISE EXCEPTION 'Choose Keep or Release approved' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.document_retention_reviews(document_id,decision,keep_until,note,decided_by) VALUES(p_doc,p_decision,p_keep_until,btrim(p_note),a.staff_id) RETURNING review_id INTO rid;
 IF p_decision='Release approved' THEN INSERT INTO erp_private.document_file_removals(document_id,reason,remove_after) VALUES(p_doc,'RELEASE_APPROVED',now()+interval '7 days') ON CONFLICT DO NOTHING; END IF;
 RETURN rid;
END $$;
REVOKE ALL ON FUNCTION erp_private.document_keep_until(uuid),erp_private.documents_retention_due(),erp_private.document_retention_decide(uuid,text,date,text),erp_private.permanent_category(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.document_keep_until(uuid),erp_private.documents_retention_due(),erp_private.document_retention_decide(uuid,text,date,text),erp_private.permanent_category(text) TO erp_api;
