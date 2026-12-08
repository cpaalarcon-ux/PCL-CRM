CREATE VIEW erp_private.credit_note_review_sources WITH (security_invoker=true) AS
SELECT r.row_id,r.project_id,r.revision,b.uploaded_by,r.dataset,r.normalized,
 b.period_start,b.document_id,b.sheet_name,r.source_row,d.doc_ref,
 'CN-'||replace(r.row_id::text,'-','') AS reference,
 filed.filed_reference,
 CASE WHEN filed.difference_id IS NOT NULL
  THEN 'ETIMS-'||lpad(filed.difference_id::text,greatest(length(filed.difference_id::text),8),'0') END AS etims_reference,
 opening.reference AS opening_reference
FROM erp_private.workbook_rows r
JOIN erp_private.workbook_batches b USING(batch_id)
LEFT JOIN erp_private.documents d ON d.document_id=b.document_id
LEFT JOIN LATERAL (
 SELECT x.difference_id,x.filed_reference
 FROM erp_private.etims_purchase_differences x
 WHERE r.dataset='Purchases' AND x.project_id=r.project_id AND x.decision='Already in filed return'
  AND x.previous_rows @> jsonb_build_array(jsonb_build_object('row_id',r.row_id))
  AND x.invoice_ref=upper(ltrim(btrim(coalesce(r.normalized->>'invoice','')),'|'))
  AND x.supplier_pin=upper(btrim(coalesce(r.normalized->>'party_pin','')))
  AND (x.incoming->>'net_cents')::numeric=round((r.normalized->>'amount')::numeric*100)
  AND x.incoming->>'date'=r.normalized->>'date'
  AND x.incoming->>'original_invoice'=upper(ltrim(btrim(coalesce(r.normalized->>'original_invoice','')),'|'))
  AND x.incoming->>'original_invoice_date' IS NOT DISTINCT FROM r.normalized->>'original_invoice_date'
  AND (r.normalized->>'vat' IS NULL OR
   (x.incoming->>'vat_cents')::numeric=round((r.normalized->>'vat')::numeric*100))
 ORDER BY x.difference_id DESC LIMIT 1
) filed ON true
LEFT JOIN LATERAL (
 SELECT j.reference FROM erp_private.ledger_journals j
 WHERE j.project_id=r.project_id AND j.kind='Opening' AND j.status IN ('Draft','Submitted','Posted')
 ORDER BY j.journal_date DESC,j.journal_id LIMIT 1
) opening ON true
WHERE b.archived_at IS NULL AND r.dataset IN ('Purchases','Sales')
 AND r.parent_row_id IS NULL AND NOT r.is_split_parent AND (r.normalized->>'amount')::numeric<0;
GRANT SELECT ON erp_private.credit_note_review_sources TO erp_api;

CREATE TABLE erp_private.credit_note_review_events (
 event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES erp_private.projects,
 row_id uuid NOT NULL REFERENCES erp_private.workbook_rows,
 source_revision bigint NOT NULL,
 filed_difference text,
 stage text NOT NULL CHECK(stage IN ('Draft','Submitted','Checked','Returned','Approved')),
 actor_id uuid NOT NULL REFERENCES erp_private.staff_members,
 facts jsonb NOT NULL,
 evidence jsonb NOT NULL,
 note text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE erp_private.credit_note_review_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.credit_note_review_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.credit_note_review_events FROM PUBLIC,anon,authenticated;
GRANT SELECT ON erp_private.credit_note_review_events TO erp_api;
CREATE POLICY credit_note_review_events_read ON erp_private.credit_note_review_events FOR SELECT TO erp_api
 USING(erp_private.project_allowed(project_id));
CREATE INDEX credit_note_review_events_latest ON erp_private.credit_note_review_events(row_id,event_id DESC);
CREATE TRIGGER credit_note_review_events_no_delete BEFORE DELETE ON erp_private.credit_note_review_events
 FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();

CREATE FUNCTION erp_private.record_credit_note_review(p_row uuid,p_source_revision bigint,p_event bigint,
 p_stage text,p_evidence jsonb,p_note text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid; role text; src erp_private.credit_note_review_sources;
 last_event erp_private.credit_note_review_events; evidence jsonb;
 was_preparer boolean; submitted_by uuid; result bigint; active_stage text;
BEGIN
 SELECT a.staff_id,a.category_code INTO actor,role FROM erp_private.actor() a;
 IF actor IS NULL OR role NOT IN ('ASSISTANT','SUPERVISOR','MANAGER','PARTNER') THEN
  RAISE EXCEPTION 'A staff preparer or reviewer is required' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM erp_private.workbook_rows r JOIN erp_private.workbook_batches b USING(batch_id)
  WHERE r.row_id=p_row AND erp_private.project_allowed(r.project_id)
  AND b.archived_at IS NULL FOR UPDATE OF r FOR SHARE OF b;
 SELECT * INTO src FROM erp_private.credit_note_review_sources WHERE row_id=p_row;
 IF src.row_id IS NULL OR NOT coalesce(erp_private.project_allowed(src.project_id),false) THEN
  RAISE EXCEPTION 'Credit note unavailable' USING ERRCODE='42501'; END IF;
 SELECT * INTO last_event FROM erp_private.credit_note_review_events WHERE row_id=p_row ORDER BY event_id DESC LIMIT 1;
 IF p_source_revision IS DISTINCT FROM src.revision OR p_event IS DISTINCT FROM last_event.event_id THEN
  RAISE EXCEPTION 'The credit note or its review changed. Refresh and try again.' USING ERRCODE='23514'; END IF;
 active_stage:=CASE WHEN last_event.source_revision=src.revision
  AND last_event.filed_difference IS NOT DISTINCT FROM src.etims_reference THEN last_event.stage ELSE 'Draft' END;
 IF p_stage IN ('Draft','Submitted') THEN
  IF active_stage NOT IN ('Draft','Returned') THEN
   RAISE EXCEPTION 'Only a draft or returned credit note can be prepared' USING ERRCODE='23514'; END IF;
  evidence:=p_evidence || jsonb_build_object('filed_vat_reference',coalesce(src.filed_reference,p_evidence->>'filed_vat_reference'));
  IF p_stage='Submitted' AND (
   nullif(btrim(src.normalized->>'invoice'),'') IS NULL OR
   coalesce(nullif(btrim(src.normalized->>'original_invoice'),''),nullif(btrim(evidence->>'original_invoice'),'')) IS NULL OR
   nullif(btrim(evidence->>'entitlement_reference'),'') IS NULL OR
   nullif(btrim(evidence->>'entitlement_date'),'') IS NULL OR
   (evidence->>'entitlement_date')::date>current_date OR
   (evidence->>'entitlement_date')::date<nullif(src.normalized->>'original_invoice_date','')::date OR
   nullif(btrim(evidence->>'ledger_reference'),'') IS NULL OR
   nullif(btrim(evidence->>'net_treatment'),'') IS NULL OR
   nullif(btrim(evidence->>'vat_basis'),'') IS NULL
  ) THEN
   RAISE EXCEPTION 'Confirm the original invoice, dated entitlement evidence, ledger trace, and net and VAT treatment before submitting' USING ERRCODE='23514'; END IF;
 ELSE
  IF length(btrim(coalesce(p_note,'')))<10 THEN
   RAISE EXCEPTION 'Record the reason for your review decision' USING ERRCODE='23514'; END IF;
  SELECT e.actor_id INTO submitted_by FROM erp_private.credit_note_review_events e
   WHERE e.row_id=p_row AND e.stage='Submitted' ORDER BY e.event_id DESC LIMIT 1;
  SELECT EXISTS(SELECT 1 FROM erp_private.credit_note_review_events e
   WHERE e.row_id=p_row AND e.stage='Draft' AND e.actor_id=actor AND e.source_revision=src.revision
    AND e.filed_difference IS NOT DISTINCT FROM src.etims_reference
    AND e.event_id>coalesce((SELECT max(old.event_id) FROM erp_private.credit_note_review_events old
     WHERE old.row_id=p_row AND old.stage='Returned'),0)
  ) INTO was_preparer;
  IF actor IN (src.uploaded_by,submitted_by) OR was_preparer THEN
   RAISE EXCEPTION 'A different staff member must review this credit note' USING ERRCODE='42501'; END IF;
  IF active_stage='Submitted' AND p_stage IN ('Checked','Returned') AND role='SUPERVISOR' THEN
   NULL;
  ELSIF active_stage='Checked' AND p_stage IN ('Approved','Returned') AND role IN ('MANAGER','PARTNER') AND actor<>last_event.actor_id THEN
   NULL;
  ELSE
   RAISE EXCEPTION 'A Supervisor must check the submitted revision before an independent Manager or Partner decides' USING ERRCODE='42501'; END IF;
  evidence:=last_event.evidence;
 END IF;
 INSERT INTO erp_private.credit_note_review_events(project_id,row_id,source_revision,filed_difference,stage,actor_id,facts,evidence,note)
 VALUES(src.project_id,p_row,src.revision,src.etims_reference,p_stage,actor,to_jsonb(src),evidence,coalesce(p_note,''))
 RETURNING event_id INTO result;
 RETURN result;
END;$$;
REVOKE ALL ON FUNCTION erp_private.record_credit_note_review(uuid,bigint,bigint,text,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION erp_private.record_credit_note_review(uuid,bigint,bigint,text,jsonb,text) TO erp_api;
