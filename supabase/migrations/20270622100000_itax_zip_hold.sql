-- The firm's rule of 2 Jan 2027: an iTax VAT ZIP is not kept. Its lines are saved as one workbook of the client while it is uploaded. The ZIP itself waits here until a
-- person confirms its deletion, and at the latest 12 hours after the upload, when the database deletes it by itself. Only the note that it existed stays.
CREATE TABLE erp_private.itax_zip_holds(
 document_id uuid PRIMARY KEY REFERENCES erp_private.documents ON DELETE RESTRICT,
 file_name text NOT NULL CHECK(char_length(btrim(file_name)) BETWEEN 1 AND 200),
 content bytea CHECK(octet_length(content) BETWEEN 1 AND 10485760),
 content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[0-9a-f]{64}$'),
 uploaded_by uuid NOT NULL REFERENCES erp_private.staff_members ON DELETE RESTRICT,
 uploaded_at timestamptz NOT NULL DEFAULT now(),
 delete_at timestamptz NOT NULL DEFAULT now()+interval '12 hours',
 deleted_at timestamptz,
 deleted_by uuid REFERENCES erp_private.staff_members ON DELETE RESTRICT,
 CONSTRAINT itax_zip_gone CHECK((content IS NULL)=(deleted_at IS NOT NULL)),
 CONSTRAINT itax_zip_time CHECK(delete_at=uploaded_at+interval '12 hours')
);
CREATE INDEX itax_zip_holds_due_idx ON erp_private.itax_zip_holds(delete_at) WHERE deleted_at IS NULL;
CREATE INDEX itax_zip_holds_uploaded_by_idx ON erp_private.itax_zip_holds(uploaded_by);
CREATE INDEX itax_zip_holds_deleted_by_idx ON erp_private.itax_zip_holds(deleted_by);
ALTER TABLE erp_private.itax_zip_holds ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.itax_zip_holds FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.itax_zip_holds FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT(document_id,file_name,uploaded_by,uploaded_at,delete_at,deleted_at,deleted_by) ON erp_private.itax_zip_holds TO erp_api;
-- Whoever can open the workbook can see that its ZIP waits or is gone.
CREATE POLICY itax_zip_holds_read ON erp_private.itax_zip_holds FOR SELECT TO erp_api USING(EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=itax_zip_holds.document_id));
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.itax_zip_holds FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();

CREATE FUNCTION erp_private.itax_zip_hold(p_doc uuid,p_name text,p_content bytea,p_sha text) RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me erp_private.staff_members:=erp_private.actor(); r timestamptz;
BEGIN
 IF me.staff_id IS NULL OR NOT EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=p_doc AND d.uploaded_by=me.staff_id AND d.deleted_at IS NULL) THEN RAISE EXCEPTION 'This file is unavailable to your account.' USING ERRCODE='42501'; END IF;
 INSERT INTO erp_private.itax_zip_holds(document_id,file_name,content,content_sha256,uploaded_by) VALUES(p_doc,p_name,p_content,p_sha,me.staff_id) ON CONFLICT(document_id) DO NOTHING;
 SELECT h.delete_at INTO r FROM erp_private.itax_zip_holds h WHERE h.document_id=p_doc AND h.deleted_at IS NULL;RETURN r;
END $$;
-- Confirmed by a person who works on the client. Pressing twice, or after the 12 hours, changes nothing.
CREATE FUNCTION erp_private.itax_zip_delete(p_doc uuid) RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me erp_private.staff_members:=erp_private.actor(); d erp_private.documents; r timestamptz;
BEGIN
 SELECT * INTO d FROM erp_private.documents WHERE document_id=p_doc AND deleted_at IS NULL;
 IF me.staff_id IS NULL OR me.category_code IN('INTERN','ADMIN') OR d.document_id IS NULL OR NOT erp_private.client_allowed(d.client_id) OR (d.project_id IS NOT NULL AND NOT erp_private.project_allowed(d.project_id)) THEN RAISE EXCEPTION 'This file is unavailable to your account.' USING ERRCODE='42501'; END IF;
 UPDATE erp_private.itax_zip_holds SET content=NULL,deleted_at=now(),deleted_by=me.staff_id WHERE document_id=p_doc AND deleted_at IS NULL;
 SELECT h.deleted_at INTO r FROM erp_private.itax_zip_holds h WHERE h.document_id=p_doc;RETURN r;
END $$;
CREATE FUNCTION erp_private.itax_zip_expire() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n integer;
BEGIN
 UPDATE erp_private.itax_zip_holds SET content=NULL,deleted_at=now() WHERE deleted_at IS NULL AND delete_at<=now();GET DIAGNOSTICS n=ROW_COUNT;RETURN n;
END $$;
REVOKE ALL ON FUNCTION erp_private.itax_zip_hold(uuid,text,bytea,text),erp_private.itax_zip_delete(uuid),erp_private.itax_zip_expire() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.itax_zip_hold(uuid,text,bytea,text),erp_private.itax_zip_delete(uuid) TO erp_api;
SELECT cron.schedule('pcl-itax-zip-expiry','* * * * *','select erp_private.itax_zip_expire();');
