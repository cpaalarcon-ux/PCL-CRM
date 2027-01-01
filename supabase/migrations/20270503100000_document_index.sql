-- What a document is, which months it covers and which version of it is used (1 Jan 2027), so that a file can be found by KRA PIN, period and type.
-- One row for each document, confirmed by a person. The file itself and its history never change. A newer version names the one it replaces; nothing is deleted.
CREATE TABLE erp_private.document_index (
 document_id uuid PRIMARY KEY REFERENCES erp_private.documents,client_id uuid NOT NULL REFERENCES erp_private.clients,
 doc_type text NOT NULL CHECK(doc_type IN('Opening trial balance','Purchases','Sales','Payroll','Bank statement','Stock count','Fixed assets','VAT return','PAYE return','Income tax return','KRA acknowledgement','KRA notice','Withholding certificate','Financial statements','Engagement letter','Identity and registration','Contract','Correspondence','Other')),
 period_from date,period_to date,version_no integer NOT NULL DEFAULT 1 CHECK(version_no BETWEEN 1 AND 99),
 replaced_by uuid REFERENCES erp_private.documents,replaced_reason text,
 confirmed_by uuid NOT NULL REFERENCES erp_private.staff_members,confirmed_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1,
 CHECK((period_from IS NULL)=(period_to IS NULL) AND (period_from IS NULL OR period_to>=period_from)),
 CHECK(replaced_by IS DISTINCT FROM document_id),CHECK((replaced_by IS NULL)=(replaced_reason IS NULL)),CHECK(replaced_reason IS NULL OR length(btrim(replaced_reason)) BETWEEN 10 AND 500));
CREATE INDEX document_index_key_idx ON erp_private.document_index(client_id,doc_type,period_from,period_to);
CREATE INDEX document_index_replaced_idx ON erp_private.document_index(replaced_by) WHERE replaced_by IS NOT NULL;
CREATE INDEX document_index_confirmed_idx ON erp_private.document_index(confirmed_by);
ALTER TABLE erp_private.document_index ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.document_index FORCE ROW LEVEL SECURITY;
-- Whoever may see the document sees its index, and nobody else: the inner read follows the document's own row security.
CREATE POLICY index_read ON erp_private.document_index FOR SELECT TO erp_api USING(EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=document_index.document_id));
CREATE POLICY index_add ON erp_private.document_index FOR INSERT TO erp_api WITH CHECK((erp_private.actor()).category_code NOT IN('INTERN','ADMIN') AND confirmed_by=(erp_private.actor()).staff_id AND EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=document_index.document_id));
CREATE POLICY index_change ON erp_private.document_index FOR UPDATE TO erp_api USING((erp_private.actor()).category_code NOT IN('INTERN','ADMIN') AND EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=document_index.document_id))
 WITH CHECK(EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=document_index.document_id));
CREATE FUNCTION erp_private.document_index_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members;
BEGIN
 SELECT d.client_id INTO NEW.client_id FROM erp_private.documents d WHERE d.document_id=NEW.document_id;
 IF TG_OP='UPDATE' THEN
  IF NEW.document_id<>OLD.document_id THEN RAISE EXCEPTION 'The document of an index entry does not change' USING ERRCODE='23514'; END IF;
  NEW.revision:=OLD.revision+1;
 END IF;
 IF NEW.replaced_by IS NOT NULL AND (TG_OP='INSERT' OR NEW.replaced_by IS DISTINCT FROM OLD.replaced_by) THEN
  a:=erp_private.actor();
  IF auth.uid() IS NOT NULL AND coalesce(a.category_code,'') NOT IN('PARTNER','MANAGER','SUPERVISOR') THEN RAISE EXCEPTION 'A Supervisor, Manager or Partner chooses the version that is used' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS(SELECT 1 FROM erp_private.document_index x WHERE x.document_id=NEW.replaced_by AND x.client_id=NEW.client_id AND x.doc_type=NEW.doc_type AND x.replaced_by IS NULL) THEN RAISE EXCEPTION 'The version that is used must be of the same client and type' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER index_guard BEFORE INSERT OR UPDATE ON erp_private.document_index FOR EACH ROW EXECUTE FUNCTION erp_private.document_index_guard();
CREATE TRIGGER audit AFTER INSERT OR UPDATE ON erp_private.document_index FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('document_id');
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.document_index FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
REVOKE ALL ON erp_private.document_index FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON erp_private.document_index TO erp_api;
REVOKE ALL ON FUNCTION erp_private.document_index_guard() FROM PUBLIC,anon,authenticated,service_role;
