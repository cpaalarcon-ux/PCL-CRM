-- KYC verification requires the legal structure. The subcategory is optional, as in the client master and API.
CREATE OR REPLACE FUNCTION erp_private.kyc_verify_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE v_actor uuid;v_cat text;v_missing integer;v_struct text;
BEGIN
 IF NEW.verified_by IS NULL THEN RETURN NEW; END IF;
 IF OLD.verified_by IS NOT DISTINCT FROM NEW.verified_by AND OLD.verified_at IS NOT DISTINCT FROM NEW.verified_at THEN RETURN NEW; END IF;
 v_actor:=(erp_private.actor()).staff_id;v_cat:=(erp_private.actor()).category_code;
 IF v_actor IS NOT NULL THEN
  IF v_cat NOT IN ('PARTNER','MANAGER') THEN RAISE EXCEPTION 'Only a Manager or Partner can verify a KYC file' USING ERRCODE='42501'; END IF;
  IF NEW.verified_by<>v_actor THEN RAISE EXCEPTION 'The verifier must be the signed-in Manager or Partner' USING ERRCODE='42501'; END IF;
 END IF;
 IF NEW.last_edited_by IS NOT DISTINCT FROM NEW.verified_by THEN
  RAISE EXCEPTION 'The person who made the latest KYC change cannot verify it; a different Manager or Partner must' USING ERRCODE='42501';
 END IF;
 SELECT cardinality(c.missing_fields),c.legal_structure INTO v_missing,v_struct FROM erp_private.clients c WHERE c.client_id=NEW.client_id;
 IF COALESCE(v_missing,0)>0 OR v_struct IS NULL OR NOT COALESCE(NEW.conflict_checked,false) OR NEW.sanctions_date IS NULL OR NEW.sanctions_result IS NULL OR NEW.review_due IS NULL THEN
  RAISE EXCEPTION 'Complete the client fields, legal structure, conflict review, screening and next review date before verifying KYC' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
