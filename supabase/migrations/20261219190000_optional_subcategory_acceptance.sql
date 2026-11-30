-- A recorded legal structure and accounting family satisfy the identity check.
-- Subcategory remains available for more specific classification.
CREATE OR REPLACE FUNCTION erp_private.acceptance_checks(p_client uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE c erp_private.clients;k erp_private.client_compliance;m erp_private.client_aml_profiles;sh numeric;n integer;audit boolean;out jsonb:='[]'::jsonb;
BEGIN
 SELECT * INTO c FROM erp_private.clients WHERE client_id=p_client;
 SELECT * INTO k FROM erp_private.client_compliance WHERE client_id=p_client;
 SELECT * INTO m FROM erp_private.client_aml_profiles WHERE client_id=p_client;
 SELECT count(*),COALESCE(sum(ownership_percentage),0) INTO n,sh FROM erp_private.beneficial_owners WHERE client_id=p_client AND deleted_at IS NULL;
 audit:=EXISTS(SELECT 1 FROM erp_private.projects p WHERE p.client_id=p_client AND p.deleted_at IS NULL AND p.status IN('Draft','Active') AND p.service_code LIKE 'AUD%');
 out:=out||jsonb_build_array(
  jsonb_build_object('code','identity','label','Legal identity recorded','ok',c.legal_structure IS NOT NULL AND c.legal_entity_type IS NOT NULL,'blocking',true),
  jsonb_build_object('code','year_end','label','Financial year-end month recorded','ok',c.year_end_month IS NOT NULL,'blocking',true),
  jsonb_build_object('code','pep','label','PEP status recorded','ok',k.pep_status IS NOT NULL,'blocking',true),
  jsonb_build_object('code','conflict','label','Conflict and independence review completed','ok',COALESCE(k.conflict_checked,false),'blocking',false),
  jsonb_build_object('code','kyc','label','KYC file verified','ok',k.verified_by IS NOT NULL,'blocking',false),
  jsonb_build_object('code','owners','label','Owners recorded and total 100%','ok',n>0 AND abs(sh-100)<=0.02,'blocking',false),
  jsonb_build_object('code','aml','label','AML profile decided as Accept by the MLRO','ok',m.stage='Decided' AND m.decision IN('Accept','Accept with conditions'),'blocking',false));
 IF audit THEN out:=out||jsonb_build_array(jsonb_build_object('code','audit_qc','label','Audit engagement: integrity, prior-auditor clearance and EQCR are decided by the Partner on the audit file','ok',NULL,'blocking',false)); END IF;
 RETURN out;
END $$;
