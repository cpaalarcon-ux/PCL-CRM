-- Temporary import files (step 2): the stored workbook/CSV is removed once its mapping is finished AND the tax return for that period is Locked or Filed.
-- The document record, fingerprint (sha256) and mapped rows stay. Drafts are never touched. Opening TB sources, files used by a recognised KRA period import, and audit sources are excluded.
ALTER TABLE erp_private.documents ADD COLUMN file_removed_at timestamptz;

CREATE FUNCTION erp_private.transient_removable(p_doc uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,erp_private AS $$
 SELECT EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=p_doc AND d.category='Import Sources' AND d.retention_class='TRANSIENT'
   AND d.import_purpose='General' AND d.deleted_at IS NULL AND d.file_removed_at IS NULL)
  AND EXISTS(SELECT 1 FROM erp_private.workbook_batches b WHERE b.document_id=p_doc AND b.archived_at IS NULL)
  AND NOT EXISTS(SELECT 1 FROM erp_private.workbook_batches b JOIN erp_private.workbook_rows r USING(batch_id) WHERE b.document_id=p_doc AND b.archived_at IS NULL AND r.account_code IS NULL)
  AND NOT EXISTS(SELECT 1 FROM erp_private.workbook_batches b WHERE b.document_id=p_doc AND b.archived_at IS NULL
   AND NOT EXISTS(SELECT 1 FROM erp_private.tax_cases c WHERE c.project_id=b.project_id AND c.status IN ('Locked','Filed') AND c.starts_on<=b.period_end AND c.ends_on>=b.period_start))
  AND NOT EXISTS(SELECT 1 FROM erp_private.period_imports i WHERE i.document_id=p_doc);
$$;

-- Queue every qualifying file (24-hour grace so a mistaken confirmation can be caught). Safe to call repeatedly; any signed-in staff member may trigger it, it only acts on files that meet the rule.
CREATE FUNCTION erp_private.document_transient_queue() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,erp_private AS $$
DECLARE n integer;
BEGIN
 IF (erp_private.actor()).staff_id IS NULL THEN RAISE EXCEPTION 'Sign in as staff' USING ERRCODE='42501'; END IF;
 WITH c AS (SELECT d.document_id FROM erp_private.documents d WHERE d.category='Import Sources' AND d.retention_class='TRANSIENT' AND d.file_removed_at IS NULL AND d.deleted_at IS NULL
   AND NOT EXISTS(SELECT 1 FROM erp_private.document_file_removals q WHERE q.document_id=d.document_id) AND erp_private.transient_removable(d.document_id) LIMIT 200),
 i AS (INSERT INTO erp_private.document_file_removals(document_id,reason,remove_after) SELECT document_id,'IMPORT_MAPPED',now()+interval '24 hours' FROM c RETURNING 1)
 SELECT count(*) INTO n FROM i;
 RETURN n;
END $$;

-- The sweeper reads the due list and reports each result. Nothing here deletes a record.
CREATE FUNCTION erp_private.document_removals_due(p_limit integer DEFAULT 25) RETURNS TABLE(document_id uuid,object_key text) LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,erp_private AS $$
 SELECT q.document_id,d.object_key FROM erp_private.document_file_removals q JOIN erp_private.documents d USING(document_id)
 WHERE q.removed_at IS NULL AND q.remove_after<=now() AND q.attempts<5 AND (erp_private.actor()).staff_id IS NOT NULL
 ORDER BY q.remove_after LIMIT least(greatest(p_limit,1),100);
$$;
CREATE FUNCTION erp_private.document_removal_done(p_doc uuid,p_ok boolean,p_error text DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,erp_private AS $$
BEGIN
 IF (erp_private.actor()).staff_id IS NULL THEN RAISE EXCEPTION 'Sign in as staff' USING ERRCODE='42501'; END IF;
 IF p_ok THEN
  UPDATE erp_private.document_file_removals SET removed_at=now(),last_error=NULL WHERE document_id=p_doc AND removed_at IS NULL;
  UPDATE erp_private.documents SET file_removed_at=now() WHERE document_id=p_doc AND file_removed_at IS NULL;
 ELSE
  UPDATE erp_private.document_file_removals SET attempts=attempts+1,last_error=left(coalesce(p_error,'Removal failed'),300) WHERE document_id=p_doc AND removed_at IS NULL;
 END IF;
END $$;
REVOKE ALL ON FUNCTION erp_private.transient_removable(uuid),erp_private.document_transient_queue(),erp_private.document_removals_due(integer),erp_private.document_removal_done(uuid,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION erp_private.document_transient_queue(),erp_private.document_removals_due(integer),erp_private.document_removal_done(uuid,boolean,text) TO erp_api;
