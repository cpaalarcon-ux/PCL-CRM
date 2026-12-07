CREATE TABLE erp_private.etims_purchase_differences (
 difference_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES erp_private.projects,
 document_id uuid NOT NULL REFERENCES erp_private.documents,
 sheet_name text NOT NULL,
 source_row integer NOT NULL CHECK (source_row > 0),
 period_start date NOT NULL,
 period_end date NOT NULL CHECK (period_end >= period_start),
 fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
 supplier_pin text NOT NULL,
 invoice_ref text NOT NULL,
 previous_rows jsonb NOT NULL CHECK (jsonb_typeof(previous_rows)='array'),
 incoming jsonb NOT NULL CHECK (jsonb_typeof(incoming)='object'),
 prepared_by uuid NOT NULL REFERENCES erp_private.staff_members,
 prepared_at timestamptz NOT NULL DEFAULT now(),
 decision text CHECK(decision IN ('Confirmed difference','Already in filed return','Dismissed')),
 reviewed_by uuid REFERENCES erp_private.staff_members,
 reviewed_at timestamptz,
 review_note text,
 filed_reference text,
 UNIQUE(project_id,fingerprint),
 CHECK(
  (decision IS NULL AND reviewed_by IS NULL AND reviewed_at IS NULL AND review_note IS NULL AND filed_reference IS NULL) OR
  (decision IS NOT NULL AND reviewed_by IS NOT NULL AND reviewed_by<>prepared_by AND reviewed_at IS NOT NULL
   AND length(btrim(coalesce(review_note,'')))>=10
   AND (decision<>'Already in filed return' OR length(btrim(coalesce(filed_reference,'')))>=3))
 )
);
CREATE INDEX etims_purchase_differences_project_queue ON erp_private.etims_purchase_differences(project_id,difference_id DESC);
ALTER TABLE erp_private.etims_purchase_differences ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.etims_purchase_differences FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.etims_purchase_differences FROM PUBLIC,anon,authenticated;
GRANT SELECT, INSERT ON erp_private.etims_purchase_differences TO erp_api;
GRANT USAGE ON SEQUENCE erp_private.etims_purchase_differences_difference_id_seq TO erp_api;
CREATE POLICY etims_purchase_differences_read ON erp_private.etims_purchase_differences FOR SELECT TO erp_api
 USING(erp_private.project_allowed(project_id));
CREATE POLICY etims_purchase_differences_add ON erp_private.etims_purchase_differences FOR INSERT TO erp_api
 WITH CHECK(erp_private.project_allowed(project_id) AND prepared_by=(erp_private.actor()).staff_id
  AND (erp_private.actor()).category_code IN ('ASSISTANT','SUPERVISOR','MANAGER','PARTNER') AND decision IS NULL
  AND EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=etims_purchase_differences.document_id AND d.project_id=etims_purchase_differences.project_id AND d.deleted_at IS NULL AND d.archived_at IS NULL));
CREATE TRIGGER etims_purchase_differences_audit AFTER INSERT OR UPDATE ON erp_private.etims_purchase_differences
 FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('difference_id');
CREATE TRIGGER etims_purchase_differences_no_delete BEFORE DELETE ON erp_private.etims_purchase_differences
 FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();

CREATE FUNCTION erp_private.review_etims_purchase_difference(p_id bigint,p_decision text,p_note text,p_filed_reference text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE reviewer uuid; role text; item erp_private.etims_purchase_differences;
BEGIN
 SELECT a.staff_id,a.category_code INTO reviewer,role FROM erp_private.actor() a;
 SELECT * INTO item FROM erp_private.etims_purchase_differences WHERE difference_id=p_id FOR UPDATE;
 IF reviewer IS NULL OR role NOT IN ('MANAGER','PARTNER') OR item.difference_id IS NULL
   OR NOT coalesce(erp_private.project_allowed(item.project_id),false) THEN
  RAISE EXCEPTION 'A Manager or Partner with project access must review this difference' USING ERRCODE='42501';
 END IF;
 IF reviewer=item.prepared_by THEN RAISE EXCEPTION 'A different person must review this difference' USING ERRCODE='42501'; END IF;
 IF item.decision IS NOT NULL THEN RAISE EXCEPTION 'This difference has already been reviewed' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.etims_purchase_differences
 SET decision=p_decision,reviewed_by=reviewer,reviewed_at=now(),review_note=p_note,filed_reference=p_filed_reference
 WHERE difference_id=p_id;
END;$$;
REVOKE ALL ON FUNCTION erp_private.review_etims_purchase_difference(bigint,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION erp_private.review_etims_purchase_difference(bigint,text,text,text) TO erp_api;
