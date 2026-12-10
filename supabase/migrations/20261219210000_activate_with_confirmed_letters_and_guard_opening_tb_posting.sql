-- Match project review: the existing verified PDF route and an independently
-- confirmed physical letter are both valid. Keep the other activation checks.
CREATE OR REPLACE FUNCTION erp_private.project_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
 c erp_private.client_compliance;
 e erp_private.engagement_controls;
 owner_count integer;
 pending_count integer;
 current_day date := (now() AT TIME ZONE 'Africa/Nairobi')::date;
 letter_ok boolean;
BEGIN
 IF TG_OP='UPDATE' AND (NEW.handling_firm_id<>OLD.handling_firm_id OR NEW.client_id<>OLD.client_id) THEN
  RAISE EXCEPTION 'A different firm or client requires a new engagement' USING ERRCODE='23514';
 END IF;
 IF TG_OP='UPDATE' AND OLD.status='Active' AND NEW.status='Active' THEN
  IF NEW.service_code<>OLD.service_code THEN
   RAISE EXCEPTION 'An active engagement cannot change service; create another project' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
 END IF;
 IF NEW.status='Active' THEN
  SELECT * INTO c FROM erp_private.client_compliance WHERE client_id=NEW.client_id;
  SELECT * INTO e FROM erp_private.engagement_controls WHERE project_id=NEW.project_id;
  SELECT count(*) INTO owner_count FROM erp_private.beneficial_owners WHERE client_id=NEW.client_id AND deleted_at IS NULL;
  SELECT count(*) INTO pending_count FROM erp_private.client_kyc_change_versions WHERE client_id=NEW.client_id AND status='Pending review';
  IF erp_private.aml_gate_enforced() AND NOT erp_private.aml_cleared(NEW.client_id) THEN
   RAISE EXCEPTION 'POCAMLA: the MLRO has not approved this client (a current Accept or Accept with conditions decision, and enhanced due diligence where it applies, are required)' USING ERRCODE='23514';
  END IF;
  letter_ok := (e.signed_letter_id IS NOT NULL AND e.letter_verified_by IS NOT NULL
    AND (e.letter_expires_on IS NULL OR e.letter_expires_on>=current_day))
    OR EXISTS(SELECT 1 FROM erp_private.client_letter_records r
      WHERE r.client_id=NEW.client_id AND r.confirmed_by IS NOT NULL AND r.superseded_at IS NULL
       AND (r.expires_on IS NULL OR r.expires_on>=current_day));
  IF c.verified_by IS NULL OR c.review_due IS NULL OR c.review_due<current_day
     OR ((c.is_pep OR c.risk_rating='High') AND c.edd_approved_by IS NULL)
     OR NOT letter_ok OR pending_count>0 OR (c.entity_type='Company' AND owner_count<1) THEN
   RAISE EXCEPTION 'Verified current KYC, independent change review, beneficial owner evidence, enhanced review where required, and a verified signed engagement letter are required' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $$;

-- Posting, including posting through a database routine, must use the posted
-- Opening TB of this exact financial year. Preserve the existing exemptions.
CREATE FUNCTION erp_private.ledger_year_opening_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NEW.status<>'Posted' OR NEW.kind IN ('Opening','Year close') THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND OLD.status='Posted' THEN RETURN NEW; END IF;
 IF EXISTS(
   SELECT 1 FROM erp_private.projects p
   JOIN erp_private.clients c ON c.client_id=p.client_id
   JOIN erp_private.services s ON s.service_code=p.service_code
   WHERE p.project_id=NEW.project_id AND s.needs_opening_tb
    AND c.opening_balance_status IS DISTINCT FROM 'No opening balances'
 ) AND NOT EXISTS(
   SELECT 1 FROM erp_private.ledger_journals j
   WHERE j.period_id=NEW.period_id AND j.kind='Opening' AND j.status='Posted'
 ) THEN
  RAISE EXCEPTION 'Post the Opening Trial Balance for this financial year before posting transactions for this service' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION erp_private.ledger_year_opening_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER zz_ledger_year_opening_guard BEFORE INSERT OR UPDATE OF status ON erp_private.ledger_journals
FOR EACH ROW EXECUTE FUNCTION erp_private.ledger_year_opening_guard();

DROP TRIGGER zz_opening_gate ON erp_private.projects;
