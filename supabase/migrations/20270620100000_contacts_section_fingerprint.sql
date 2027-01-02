-- Approved Contacts sections read as "changed since approval" although nobody had changed them: the contacts release of
-- 30 December 2026 added four columns to client_contacts, and the section fingerprint covers every column of that table.
-- This replaces the fingerprint function only. It writes to no table, approves nothing, and every other section is unchanged.
CREATE OR REPLACE FUNCTION erp_private.client_setup_section_digest(p_client uuid,p_section text) RETURNS text LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE doc jsonb; full_digest text;
BEGIN
 IF p_section='identity' THEN
  SELECT jsonb_build_object('company_name',company_name,'legal_structure',legal_structure,'legal_subtype',legal_subtype,'legal_entity_type',legal_entity_type,'entity_evidence',entity_evidence,'predecessor',predecessor_client_id,'sector',primary_sector,'branch',branch_location) INTO doc FROM erp_private.clients WHERE client_id=p_client;
 ELSIF p_section='registration' THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('k',field_key,'v',value) ORDER BY field_key),'[]'::jsonb) INTO doc FROM erp_private.client_field_facts WHERE client_id=p_client AND status<>'Superseded' AND field_key IN('registration_number','national_id','incorporation_date','registered_address','registration_category','business_name');
 ELSIF p_section='tax' THEN
  SELECT jsonb_build_object('pin',(SELECT kra_pin FROM erp_private.clients WHERE client_id=p_client),
   'profiles',(SELECT coalesce(jsonb_agg(to_jsonb(t)-ARRAY['updated_at','revision'] ORDER BY t.profile_id::text),'[]'::jsonb) FROM erp_private.client_tax_profiles t WHERE t.client_id=p_client AND t.deleted_at IS NULL),
   'obligations',(SELECT coalesce(jsonb_agg(to_jsonb(o)-ARRAY['updated_at','revision'] ORDER BY o.obligation_id::text),'[]'::jsonb) FROM erp_private.client_tax_obligations o WHERE o.client_id=p_client)) INTO doc;
 ELSIF p_section='ownership' THEN
  SELECT jsonb_build_object('owners',(SELECT coalesce(jsonb_agg(to_jsonb(t)-ARRAY['updated_at','revision'] ORDER BY t.owner_id::text),'[]'::jsonb) FROM erp_private.beneficial_owners t WHERE t.client_id=p_client AND t.deleted_at IS NULL),
   'parties',(SELECT coalesce(jsonb_agg(to_jsonb(t)-ARRAY['updated_at','revision'] ORDER BY t.party_id::text),'[]'::jsonb) FROM erp_private.client_parties t WHERE t.client_id=p_client),
   'holders',(SELECT coalesce(jsonb_agg(to_jsonb(t)-ARRAY['updated_at','revision'] ORDER BY t.holder_id::text),'[]'::jsonb) FROM erp_private.client_office_holders t WHERE t.client_id=p_client)) INTO doc;
 ELSIF p_section='activities' THEN
  SELECT coalesce(jsonb_agg(to_jsonb(t)-ARRAY['updated_at','revision'] ORDER BY t.activity_id::text),'[]'::jsonb) INTO doc FROM erp_private.client_activities t WHERE t.client_id=p_client;
 ELSIF p_section='year_end' THEN
  SELECT jsonb_build_object('month',year_end_month,'day',year_end_day) INTO doc FROM erp_private.clients WHERE client_id=p_client;
 ELSIF p_section='contacts' THEN
  -- The four contact fields added on 30 December 2026 count only once someone has filled them in.
  SELECT jsonb_build_object('contacts',(SELECT coalesce(jsonb_agg(to_jsonb(t)-array_remove(ARRAY['updated_at','revision',
     CASE WHEN NOT t.is_primary THEN 'is_primary' END,CASE WHEN t.preferred_channel IS NULL THEN 'preferred_channel' END,
     CASE WHEN t.verified_on IS NULL THEN 'verified_on' END,CASE WHEN t.verified_source IS NULL THEN 'verified_source' END],NULL) ORDER BY t.contact_id::text),'[]'::jsonb) FROM erp_private.client_contacts t WHERE t.client_id=p_client AND t.deleted_at IS NULL),
   'facts',(SELECT coalesce(jsonb_agg(jsonb_build_object('k',field_key,'v',value) ORDER BY field_key),'[]'::jsonb) FROM erp_private.client_field_facts WHERE client_id=p_client AND status<>'Superseded' AND field_key IN('contact_person','contact_phone','contact_email'))) INTO doc;
  -- A section sent or approved between that release and this one was fingerprinted with the empty fields included.
  -- If that fingerprint still fits, nothing has changed, so it stays valid.
  SELECT md5(jsonb_set(doc,'{contacts}',(SELECT coalesce(jsonb_agg(to_jsonb(t)-ARRAY['updated_at','revision'] ORDER BY t.contact_id::text),'[]'::jsonb) FROM erp_private.client_contacts t WHERE t.client_id=p_client AND t.deleted_at IS NULL))::text) INTO full_digest;
  IF EXISTS(SELECT 1 FROM erp_private.client_setup_sections s WHERE s.client_id=p_client AND s.section_code='contacts'
    AND full_digest=CASE s.status WHEN 'Approved' THEN s.approved_digest ELSE s.content_digest END) THEN RETURN full_digest; END IF;
 ELSIF p_section='permanent_file' THEN
  SELECT coalesce(jsonb_agg(to_jsonb(t)-ARRAY['updated_at','revision'] ORDER BY t.evidence_id::text),'[]'::jsonb) INTO doc FROM erp_private.client_kyc_evidence t WHERE t.client_id=p_client AND t.deleted_at IS NULL;
 ELSIF p_section='engagement' THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('project',a.project_id,'staff',a.staff_id,'role',a.role_on_job) ORDER BY a.project_id::text,a.staff_id::text),'[]'::jsonb) INTO doc FROM erp_private.project_assignments a JOIN erp_private.projects p ON p.project_id=a.project_id WHERE p.client_id=p_client AND p.deleted_at IS NULL;
 ELSE
  RAISE EXCEPTION 'Unknown set-up section %.',p_section;
 END IF;
 RETURN md5(coalesce(doc,'null'::jsonb)::text);
END $$;
