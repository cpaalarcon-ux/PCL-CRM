-- Append-only evidence of a review already performed. Never updates the setup section
-- or its immutable event history, and never approves a section.
CREATE TABLE erp_private.client_setup_review_evidence(
 entry_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 batch_ref text NOT NULL CHECK(batch_ref ~ '^[A-Z0-9][A-Z0-9._-]{2,79}$'),
 review_date date NOT NULL,
 source_ref text NOT NULL CHECK(length(btrim(source_ref)) BETWEEN 5 AND 500),
 section_id uuid NOT NULL REFERENCES erp_private.client_setup_sections(section_id) ON DELETE RESTRICT,
 event_id uuid NOT NULL REFERENCES erp_private.client_setup_section_events(event_id) ON DELETE RESTRICT,
 client_id uuid NOT NULL REFERENCES erp_private.clients(client_id) ON DELETE RESTRICT,
 section_code text NOT NULL,
 outcome text NOT NULL CHECK(outcome IN('approval_documented','held','edited_excluded')),
 basis text NOT NULL CHECK(basis IN('verified_existing_records','reviewer_source_statement','insufficient_evidence','excluded_no_review')),
 note text NOT NULL CHECK(length(btrim(note)) BETWEEN 10 AND 2000),
 request_row jsonb NOT NULL CHECK(jsonb_typeof(request_row)='object'),
 snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
 recorded_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id) ON DELETE RESTRICT,
 recorded_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(batch_ref,section_id)
);
CREATE INDEX setup_review_evidence_client_idx ON erp_private.client_setup_review_evidence(client_id,recorded_at DESC);
CREATE INDEX setup_review_evidence_event_idx ON erp_private.client_setup_review_evidence(event_id);
ALTER TABLE erp_private.client_setup_review_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.client_setup_review_evidence FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.client_setup_review_evidence FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON erp_private.client_setup_review_evidence TO erp_api;
CREATE POLICY setup_review_evidence_read ON erp_private.client_setup_review_evidence FOR SELECT TO erp_api
 USING(erp_private.is_leader() AND erp_private.client_allowed(client_id));
CREATE POLICY setup_review_evidence_insert ON erp_private.client_setup_review_evidence FOR INSERT TO erp_api
 WITH CHECK(erp_private.is_leader() AND erp_private.client_allowed(client_id) AND recorded_by=(erp_private.actor()).staff_id);
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.client_setup_review_evidence FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE TRIGGER setup_review_evidence_immutable BEFORE UPDATE ON erp_private.client_setup_review_evidence FOR EACH ROW EXECUTE FUNCTION erp_private.client_setup_section_events_immutable();

-- The same invoker-scoped function runs for preview and insertion; all factual
-- metadata is read from the actual records, not accepted from the import.
CREATE FUNCTION erp_private.setup_review_evidence_snapshot(p_row jsonb,p_date date) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE a record; s record; e record; k record; proof jsonb; kyc_snapshot jsonb; n int; distinct_n int; total_n int;
 section_ref uuid; event_ref uuid; expected_revision bigint; expected_digest text; current_digest text;
 outcome text; basis text; refs jsonb; expected_kyc_revision bigint;
BEGIN
 a:=erp_private.actor();
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER') THEN
  RAISE EXCEPTION 'Only a Manager or Partner can record review evidence.' USING ERRCODE='42501';
 END IF;
 IF p_date IS NULL OR p_date>(now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'Review date must not be in the future.'; END IF;
 section_ref:=(p_row->>'section_id')::uuid; event_ref:=(p_row->>'event_id')::uuid;
 expected_revision:=(p_row->>'expected_revision')::bigint; expected_digest:=p_row->>'expected_section_digest';
 outcome:=p_row->>'outcome'; basis:=p_row->>'basis'; refs:=p_row->'evidence';
 expected_kyc_revision:=(p_row->>'expected_kyc_revision')::bigint;
 IF section_ref IS NULL OR event_ref IS NULL OR expected_revision IS NULL OR expected_digest IS NULL OR
    outcome IS NULL OR basis IS NULL OR jsonb_typeof(refs) IS DISTINCT FROM 'array' OR jsonb_array_length(refs)>20 THEN
  RAISE EXCEPTION 'Invalid evidence register row.';
 END IF;
 SELECT x.*,c.company_name,c.legal_structure,c.legal_entity_type,c.legal_subtype INTO s FROM erp_private.client_setup_sections x
 JOIN erp_private.clients c ON c.client_id=x.client_id AND c.deleted_at IS NULL WHERE x.section_id=section_ref;
 IF NOT FOUND OR NOT erp_private.client_allowed(s.client_id) THEN RAISE EXCEPTION 'A review record is unavailable to your account.' USING ERRCODE='42501'; END IF;
 SELECT * INTO e FROM erp_private.client_setup_section_events x WHERE x.section_id=section_ref ORDER BY x.occurred_at DESC,x.event_id DESC LIMIT 1;
 IF NOT FOUND OR e.event_id IS DISTINCT FROM event_ref OR e.client_id IS DISTINCT FROM s.client_id OR e.section_code IS DISTINCT FROM s.section_code
  OR s.revision IS DISTINCT FROM expected_revision OR (e.occurred_at AT TIME ZONE 'Africa/Nairobi')::date>p_date THEN
  RAISE EXCEPTION 'The section or review event changed. Refresh the review before recording evidence.' USING ERRCODE='40001';
 END IF;
 current_digest:=erp_private.client_setup_section_digest(s.client_id,s.section_code);
 IF current_digest IS DISTINCT FROM expected_digest THEN RAISE EXCEPTION 'Section contents changed since the evidence review. Refresh before recording.' USING ERRCODE='40001'; END IF;
 IF outcome='approval_documented' THEN
  IF basis NOT IN('verified_existing_records','reviewer_source_statement') OR s.status<>'Approved' OR e.action<>'Approved'
   OR e.status_after<>'Approved' OR e.digest IS DISTINCT FROM s.approved_digest OR e.digest IS DISTINCT FROM current_digest OR
   e.actor_id IS DISTINCT FROM s.reviewed_by OR (a.category_code<>'PARTNER' AND e.actor_id IS DISTINCT FROM a.staff_id) THEN
   RAISE EXCEPTION 'Only a current existing approval may be documented; a Manager may document only their own approval.';
  END IF;
 ELSIF outcome='held' THEN
  IF basis<>'insufficient_evidence' OR s.status<>'Pending Review' OR e.action<>'Submitted' OR e.status_after<>'Pending Review'
    OR e.digest IS DISTINCT FROM s.content_digest OR current_digest IS DISTINCT FROM s.content_digest THEN
   RAISE EXCEPTION 'A held entry must link to its unchanged pending submission.';
  END IF;
 ELSIF outcome='edited_excluded' THEN
  IF basis<>'excluded_no_review' OR s.status<>'Pending Review' OR e.action<>'Submitted' OR e.status_after<>'Pending Review'
    OR e.digest IS DISTINCT FROM s.content_digest OR current_digest IS NOT DISTINCT FROM s.content_digest
    OR jsonb_array_length(refs)<>0 OR expected_kyc_revision IS NOT NULL THEN
   RAISE EXCEPTION 'An edited exclusion must link to a changed pending submission and contain no reviewed evidence.';
  END IF;
 ELSE RAISE EXCEPTION 'Unknown review outcome.';
 END IF;
 IF outcome<>'edited_excluded' THEN
  SELECT * INTO k FROM erp_private.client_compliance x WHERE x.client_id=s.client_id AND x.deleted_at IS NULL;
  IF k.revision IS DISTINCT FROM expected_kyc_revision THEN RAISE EXCEPTION 'The KYC record changed since the evidence review.' USING ERRCODE='40001'; END IF;
  SELECT count(*)::int,count(DISTINCT x.evidence_id)::int INTO total_n,distinct_n
   FROM jsonb_to_recordset(refs) x(evidence_id uuid,revision bigint);
  SELECT count(*)::int,coalesce(jsonb_agg(jsonb_build_object(
    'evidence_id',v.evidence_id,'revision',v.revision,'document_type',v.document_type,'covered_items',v.covered_items,
    'evidence_form',v.evidence_form,'document_id',v.document_id,'document_reference',v.document_reference,
    'evidence_date',v.evidence_date,'expires_on',v.expires_on,'copy_type',v.copy_type,'physical_location',v.physical_location,
    'sighted_by',v.sighted_by,'sighted_by_name',erp_private.staff_name(v.sighted_by),'sighted_at',v.sighted_at,
    'online_source',v.online_source,'online_reference',v.online_reference,'checked_by',v.checked_by,'checked_at',v.checked_at,
    'recorded_at',v.created_at,'updated_at',v.updated_at
   ) ORDER BY v.evidence_id),'[]'::jsonb) INTO n,proof
   FROM jsonb_to_recordset(refs) x(evidence_id uuid,revision bigint)
   JOIN erp_private.client_kyc_evidence v ON v.evidence_id=x.evidence_id AND v.revision=x.revision AND v.client_id=s.client_id AND v.deleted_at IS NULL;
  IF n<>total_n OR total_n<>distinct_n THEN RAISE EXCEPTION 'An evidence reference is duplicated, missing, changed or belongs to another client.' USING ERRCODE='40001'; END IF;
  kyc_snapshot:=jsonb_build_object('revision',k.revision,'entity_type',k.entity_type,'verified_by',k.verified_by,'verified_by_name',erp_private.staff_name(k.verified_by),
    'verified_at',k.verified_at,'review_due',k.review_due,'risk_rating',k.risk_rating,'is_pep',k.is_pep,'pep_status',k.pep_status,'conflict_checked',k.conflict_checked,'edd_approved_at',k.edd_approved_at);
  IF basis='verified_existing_records' THEN
   IF s.section_code NOT IN('identity','permanent_file') OR NOT EXISTS(SELECT 1 FROM jsonb_to_recordset(refs) x(evidence_id uuid,revision bigint) JOIN erp_private.client_kyc_evidence v ON v.evidence_id=x.evidence_id AND v.revision=x.revision WHERE 'REGISTRATION_IDENTITY'=ANY(v.covered_items)) THEN
    RAISE EXCEPTION 'The selected KYC evidence must cover the identity or permanent-file section; use a reviewer source statement for other sections.';
   END IF;
   IF s.section_code='permanent_file' AND NOT EXISTS(SELECT 1 FROM jsonb_to_recordset(refs) x(evidence_id uuid,revision bigint) JOIN erp_private.client_kyc_evidence v ON v.evidence_id=x.evidence_id AND v.revision=x.revision WHERE 'KRA_PIN'=ANY(v.covered_items)) THEN
    RAISE EXCEPTION 'Permanent-file KYC evidence must also include the PIN reference.';
   END IF;
   IF n=0 OR k.verified_by IS NULL OR k.verified_at IS NULL OR (k.verified_at AT TIME ZONE 'Africa/Nairobi')::date>p_date
     OR (k.updated_at AT TIME ZONE 'Africa/Nairobi')::date>p_date OR k.review_due IS NULL OR k.review_due<p_date OR k.conflict_checked IS DISTINCT FROM true OR k.verified_by=s.submitted_by
     OR ((k.risk_rating='High' OR k.is_pep) AND (k.edd_approved_at IS NULL OR (k.edd_approved_at AT TIME ZONE 'Africa/Nairobi')::date>p_date)) THEN
    RAISE EXCEPTION 'The selected records do not establish current independent KYC verification.';
   END IF;
   IF EXISTS(SELECT 1 FROM jsonb_to_recordset(refs) x(evidence_id uuid,revision bigint)
    JOIN erp_private.client_kyc_evidence v ON v.evidence_id=x.evidence_id AND v.revision=x.revision
    WHERE v.evidence_form<>'physical' OR v.copy_type NOT IN('Original','Certified copy') OR v.sighted_by IS NULL OR v.sighted_by=k.verified_by
    OR v.sighted_at IS NULL OR v.sighted_at>p_date OR v.evidence_date>p_date OR (v.expires_on IS NOT NULL AND v.expires_on<p_date)
    OR (v.updated_at AT TIME ZONE 'Africa/Nairobi')::date>p_date) THEN
    RAISE EXCEPTION 'A selected physical-file reference is not independently verified, is expired or changed after the review.';
   END IF;
  END IF;
 ELSE proof:='[]'::jsonb; kyc_snapshot:=NULL;
 END IF;
 RETURN jsonb_build_object('client_id',s.client_id,'company_name',s.company_name,'section_id',s.section_id,'section_code',s.section_code,
   'legal_structure',s.legal_structure,'legal_entity_type',s.legal_entity_type,'legal_subtype',s.legal_subtype,'section_status',s.status,'revision',s.revision,'section_digest',current_digest,'submitted_digest',s.content_digest,
   'approved_digest',s.approved_digest,'source_kind',s.source_kind,'source_note',s.source_note,'submitted_by',s.submitted_by,'submitted_at',s.submitted_at,
   'event_id',e.event_id,'event_action',e.action,'event_actor',e.actor_id,'event_actor_name',erp_private.staff_name(e.actor_id),'event_at',e.occurred_at,
   'event_digest',e.digest,'event_note',e.note,'evidence',proof,
   'kyc',kyc_snapshot);
END $$;
REVOKE ALL ON FUNCTION erp_private.setup_review_evidence_snapshot(jsonb,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION erp_private.setup_review_evidence_snapshot(jsonb,date) TO erp_api;

-- The API supplies identifiers and a statement, not an asserted factual snapshot.
-- Revalidate inside the write and derive all redundant keys from the reviewed records.
CREATE FUNCTION erp_private.setup_review_evidence_insert_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
BEGIN
 NEW.snapshot:=erp_private.setup_review_evidence_snapshot(NEW.request_row,NEW.review_date);
 NEW.section_id:=(NEW.snapshot->>'section_id')::uuid;
 NEW.event_id:=(NEW.snapshot->>'event_id')::uuid;
 NEW.client_id:=(NEW.snapshot->>'client_id')::uuid;
 NEW.section_code:=NEW.snapshot->>'section_code';
 NEW.outcome:=NEW.request_row->>'outcome';
 NEW.basis:=NEW.request_row->>'basis';
 NEW.note:=NEW.request_row->>'note';
 NEW.recorded_by:=(erp_private.actor()).staff_id;
 NEW.recorded_at:=now();
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.setup_review_evidence_insert_guard() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER setup_review_evidence_guard BEFORE INSERT ON erp_private.client_setup_review_evidence
 FOR EACH ROW EXECUTE FUNCTION erp_private.setup_review_evidence_insert_guard();
