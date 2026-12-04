-- Keep the imported row and its raw values. Only the audited correction below
-- may fill missing VAT and recompute gross for an unposted supplier credit.
CREATE OR REPLACE FUNCTION erp_private.workbook_row_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE permitted text[] := ARRAY['route','category_code','narration','asset_details','review_details','revision','updated_at','account_code','account_name','catalog_version','first_use_status','first_use_date','is_split_parent'];
BEGIN
 IF OLD.is_split_parent THEN RAISE EXCEPTION 'Split source is retained unchanged' USING ERRCODE='23514'; END IF;
 IF current_user='postgres' AND current_setting('pcl.purchase_credit_vat_row',true)=OLD.row_id::text
    AND OLD.normalized->>'vat' IS NULL AND NEW.normalized->>'vat' IS NOT NULL
    AND (NEW.normalized-ARRAY['vat','gross','calculated_gross','vat_basis','vat_correction']) = (OLD.normalized-ARRAY['vat','gross','calculated_gross','vat_basis','vat_correction']) THEN
   permitted:=array_append(permitted,'normalized');
 END IF;
 IF (to_jsonb(NEW)-permitted) IS DISTINCT FROM (to_jsonb(OLD)-permitted) THEN
   RAISE EXCEPTION 'Imported source rows are immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;$$;

CREATE FUNCTION erp_private.correct_purchase_credit_vat(p_row uuid,p_revision bigint,p_reference text,p_source_row integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor_id uuid; actor_category text; project uuid; start_date date; end_date date;
 saved erp_private.workbook_rows; evidence jsonb; source_id uuid; net numeric; vat numeric; gross numeric;
 corrected jsonb; audit_id bigint; current_revision bigint;
BEGIN
 SELECT a.staff_id,a.category_code INTO actor_id,actor_category FROM erp_private.actor() a;
 SELECT project_id INTO project FROM erp_private.workbook_rows WHERE row_id=p_row;
 IF actor_id IS NULL OR actor_category NOT IN ('MANAGER','PARTNER') OR NOT coalesce(erp_private.project_allowed(project),false) THEN
   RAISE EXCEPTION 'A Manager or Partner with project access must prepare the VAT correction' USING ERRCODE='42501';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(project::text||':tax',0));
 SELECT w.* INTO STRICT saved FROM erp_private.workbook_rows w JOIN erp_private.workbook_batches b USING(batch_id)
 WHERE w.row_id=p_row AND w.dataset='Purchases' AND w.parent_row_id IS NULL AND NOT w.is_split_parent AND b.archived_at IS NULL FOR UPDATE OF w;
 SELECT period_start,period_end INTO STRICT start_date,end_date FROM erp_private.workbook_batches WHERE batch_id=saved.batch_id AND archived_at IS NULL FOR SHARE;
 IF saved.revision IS DISTINCT FROM p_revision OR saved.normalized->>'vat' IS NOT NULL THEN
   RAISE EXCEPTION 'This row changed or already has a VAT amount. Refresh before continuing.' USING ERRCODE='23514';
 END IF;
 IF NOT erp_private.tax_period_open(project,start_date,end_date) OR EXISTS (
   SELECT 1 FROM erp_private.tax_row_reviews v WHERE v.row_id=p_row AND v.source_revision=saved.revision AND v.decision IN ('Eligible','Excluded','Confirmed')
 ) OR EXISTS (
   SELECT 1 FROM erp_private.ledger_sources l JOIN erp_private.ledger_journals j USING(journal_id)
   WHERE l.source_kind='Workbook row' AND l.source_key=p_row::text AND j.status IN ('Draft','Submitted','Posted')
 ) THEN RAISE EXCEPTION 'Return the review or remove the draft journal source before correcting VAT' USING ERRCODE='23514'; END IF;

 SELECT r.raw_values,d.document_id INTO STRICT evidence,source_id
 FROM erp_private.documents d JOIN erp_private.workbook_batches b USING(document_id)
 JOIN erp_private.workbook_rejections r USING(batch_id)
 WHERE d.doc_ref=p_reference AND d.project_id=project AND d.client_id=saved.client_id AND d.deleted_at IS NULL AND d.archived_at IS NULL
   AND b.archived_at IS NULL AND b.dataset='Purchases' AND b.period_start=start_date AND b.period_end=end_date
   AND upper(b.sheet_name) LIKE '%PURCHASES1.CSV' AND r.source_row=p_source_row FOR SHARE OF d,b;
 net:=(evidence->>'8: Net amount')::numeric; vat:=(evidence->>'9: VAT amount')::numeric;
 IF net IS NULL OR net>=0 OR net IS DISTINCT FROM (saved.normalized->>'amount')::numeric OR vat IS NULL OR vat>=0 OR vat<>round(vat,2)
   OR upper(btrim(evidence->>'2: Supplier PIN')) IS DISTINCT FROM upper(btrim(saved.normalized->>'party_pin'))
   OR upper(ltrim(btrim(evidence->>'5: Invoice number'),'|')) IS DISTINCT FROM upper(ltrim(btrim(saved.normalized->>'invoice'),'|'))
   OR nullif(ltrim(btrim(evidence->>'11: Original invoice number'),'|'),'') IS NULL
   OR upper(ltrim(btrim(evidence->>'11: Original invoice number'),'|')) IS DISTINCT FROM upper(ltrim(btrim(saved.normalized->>'original_invoice'),'|'))
   OR coalesce(evidence->>'4: Invoice date','') NOT IN (coalesce(saved.normalized->>'date','?'),coalesce(to_char((saved.normalized->>'date')::date,'DD/MM/YYYY'),'?'))
   OR coalesce(evidence->>'12: Original invoice date','') NOT IN (coalesce(saved.normalized->>'original_invoice_date','?'),coalesce(to_char((saved.normalized->>'original_invoice_date')::date,'DD/MM/YYYY'),'?')) THEN
   RAISE EXCEPTION 'The source does not match the credit, supplier, dates, net and original invoice' USING ERRCODE='23514';
 END IF;
 gross:=round(net+vat,2);
 corrected:=saved.normalized||jsonb_build_object('vat',vat,'gross',gross,'calculated_gross',gross,'vat_basis','Supplied',
   'vat_correction',jsonb_build_object('document_id',source_id,'reference',p_reference,'source_row',p_source_row,'prepared_by',actor_id,'prepared_at',now()));
 PERFORM set_config('pcl.purchase_credit_vat_row',p_row::text,true);
 UPDATE erp_private.workbook_rows SET normalized=corrected WHERE row_id=p_row RETURNING revision INTO current_revision;
 PERFORM set_config('pcl.purchase_credit_vat_row','',true);
 INSERT INTO erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,before_values,after_values)
 VALUES(auth.uid(),session_user,'workbook_rows','PURCHASE_CREDIT_VAT_CORRECTED',p_row::text,
   jsonb_build_object('vat',saved.normalized->'vat','gross',saved.normalized->'gross','revision',saved.revision),
   jsonb_build_object('vat',vat,'gross',gross,'revision',current_revision,'source',corrected->'vat_correction')) RETURNING event_id INTO audit_id;
 RETURN jsonb_build_object('row_id',p_row,'revision',current_revision,'vat',vat,'audit_reference','VAT-'||audit_id);
END;$$;
REVOKE ALL ON FUNCTION erp_private.correct_purchase_credit_vat(uuid,bigint,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION erp_private.correct_purchase_credit_vat(uuid,bigint,text,integer) TO erp_api;
