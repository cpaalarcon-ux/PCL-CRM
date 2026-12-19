-- Tax & Returns working area, step 5 (17 Dec 2026, design v6 approved): Partner self-approval of a tax return.
-- Maker-checker stays the rule: the preparer submits and a different person reviews and locks the return. The approved design
-- reuses the firm's existing controls instead of a new switch: a Partner may lock a return they prepared only when
--  * the firm's Sole Practitioner Exemption policy is switched on and confirmed by a Partner, and
--  * they are the firm's only active Partner (erp_private.sole_active_partner()), and
--  * they record a Partner self-approval override with a reason of at least 20 characters (the PR #597 register).
-- The override is written to erp_private.self_approval_overrides (kind TAX_RETURN), the case carries self_approval_override_id,
-- and the reviewer guard accepts reviewer = preparer only for Locked under that override, in the same transaction. Returning a
-- case to oneself is never allowed. Nothing in the intake screens changes.

CREATE OR REPLACE FUNCTION erp_private.tax_return_self_approval_available() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT coalesce((SELECT s.value='true' AND s.updated_by IS NOT NULL FROM erp_private.system_settings s WHERE s.key='SOLE_PRACTITIONER_EXEMPTION'),false)
  AND coalesce(erp_private.sole_active_partner(),false);
$$;
REVOKE ALL ON FUNCTION erp_private.tax_return_self_approval_available() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.tax_return_self_approval_available() TO erp_api;

ALTER TABLE erp_private.self_approval_overrides DROP CONSTRAINT IF EXISTS self_approval_overrides_record_kind_check;
ALTER TABLE erp_private.self_approval_overrides ADD CONSTRAINT self_approval_overrides_record_kind_check CHECK(record_kind IN('CLIENT_CHART','TAX_PROFILE','OPENING_TB','TAX_RETURN'));
ALTER TABLE erp_private.self_approval_overrides DROP CONSTRAINT IF EXISTS self_approval_overrides_table_name_check;
ALTER TABLE erp_private.self_approval_overrides ADD CONSTRAINT self_approval_overrides_table_name_check CHECK(table_name IN('client_chart_versions','client_tax_profiles','ledger_journals','tax_cases'));

ALTER TABLE erp_private.tax_cases ADD COLUMN IF NOT EXISTS self_approval_override_id uuid REFERENCES erp_private.self_approval_overrides;

CREATE OR REPLACE FUNCTION erp_private.record_self_approval_override(p_table text,p_key uuid,p_reason text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.staff_members;v_client uuid;v_label text;v_kind text;v_preparer boolean;v_id uuid;
 ch erp_private.client_chart_versions;tp erp_private.client_tax_profiles;j erp_private.ledger_journals;tc erp_private.tax_cases;
BEGIN
 a:=erp_private.actor();
 IF a.staff_id IS NULL OR a.category_code<>'PARTNER' THEN RAISE EXCEPTION 'Only a Partner can approve their own work with a recorded override' USING ERRCODE='42501'; END IF;
 IF length(btrim(coalesce(p_reason,'')))<20 THEN RAISE EXCEPTION 'Give the reason for approving your own work (at least 20 characters)' USING ERRCODE='23514'; END IF;
 IF length(btrim(p_reason))>2000 THEN RAISE EXCEPTION 'Keep the override reason to 2000 characters or fewer' USING ERRCODE='23514'; END IF;
 IF p_table='client_chart_versions' THEN
  SELECT * INTO ch FROM erp_private.client_chart_versions WHERE version_id=p_key;
  IF ch.version_id IS NULL OR ch.status<>'Draft' THEN RAISE EXCEPTION 'Only a chart waiting for review can be approved' USING ERRCODE='23514'; END IF;
  v_kind:='CLIENT_CHART';v_client:=ch.client_id;v_preparer:=ch.prepared_by=a.staff_id;v_label:='Client chart of accounts from '||ch.effective_from::text;
 ELSIF p_table='client_tax_profiles' THEN
  SELECT * INTO tp FROM erp_private.client_tax_profiles WHERE profile_id=p_key;
  IF tp.profile_id IS NULL OR tp.status<>'Draft' OR tp.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'Only a draft tax profile can be verified' USING ERRCODE='23514'; END IF;
  v_kind:='TAX_PROFILE';v_client:=tp.client_id;v_preparer:=tp.created_by=a.staff_id;v_label:='Tax profile '||tp.effective_from::text||' to '||tp.effective_to::text;
 ELSIF p_table='ledger_journals' THEN
  SELECT * INTO j FROM erp_private.ledger_journals WHERE journal_id=p_key;
  IF j.journal_id IS NULL OR j.kind<>'Opening' OR j.status<>'Submitted' THEN RAISE EXCEPTION 'Only a submitted opening TB can be approved and posted with an override' USING ERRCODE='23514'; END IF;
  SELECT lp.client_id INTO v_client FROM erp_private.ledger_periods lp WHERE lp.period_id=j.period_id;
  v_kind:='OPENING_TB';v_preparer:=a.staff_id IN (j.prepared_by,j.last_prepared_by);v_label:='Opening TB '||j.reference;
 ELSIF p_table='tax_cases' THEN
  SELECT * INTO tc FROM erp_private.tax_cases WHERE case_id=p_key AND deleted_at IS NULL;
  IF tc.case_id IS NULL OR tc.status<>'Submitted' THEN RAISE EXCEPTION 'Only a submitted tax return can be approved with an override' USING ERRCODE='23514'; END IF;
  IF NOT erp_private.tax_return_self_approval_available() THEN
   RAISE EXCEPTION 'A Partner may approve their own tax return only when the Sole Practitioner Exemption is switched on in firm policy and they are the firm''s only active Partner. Ask a different Manager or Partner to review it.' USING ERRCODE='42501'; END IF;
  SELECT pr.client_id INTO v_client FROM erp_private.projects pr WHERE pr.project_id=tc.project_id;
  v_kind:='TAX_RETURN';v_preparer:=tc.prepared_by=a.staff_id;
  v_label:=tc.kind||' return '||tc.starts_on::text||' to '||tc.ends_on::text||CASE WHEN tc.amendment_no>0 THEN ' (amendment '||tc.amendment_no::text||')' ELSE '' END;
 ELSE
  RAISE EXCEPTION 'This record cannot be self-approved' USING ERRCODE='42501';
 END IF;
 IF NOT erp_private.client_allowed(v_client) THEN RAISE EXCEPTION 'You do not have access to this client' USING ERRCODE='42501'; END IF;
 IF NOT v_preparer THEN RAISE EXCEPTION 'You did not prepare this item, so approve it through the ordinary independent review' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.self_approval_overrides(record_kind,table_name,record_key,client_id,record_label,partner_staff_id,reason)
  VALUES(v_kind,p_table,p_key,v_client,v_label,a.staff_id,btrim(p_reason)) RETURNING override_id INTO v_id;
 RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION erp_private.record_self_approval_override(text,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.record_self_approval_override(text,uuid,text) TO erp_api;

CREATE OR REPLACE FUNCTION erp_private.self_approval_flag_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE v_key uuid;v_ok boolean;v_done text[]:=ARRAY['Approved','Verified','Posted','Active','Locked'];
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.self_approval_override_id IS NOT NULL THEN RAISE EXCEPTION 'A new record cannot carry a self-approval' USING ERRCODE='42501'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.self_approval_override_id IS NOT DISTINCT FROM OLD.self_approval_override_id THEN RETURN NEW; END IF;
 IF OLD.self_approval_override_id IS NOT NULL THEN RAISE EXCEPTION 'A recorded Partner self-approval cannot be changed' USING ERRCODE='42501'; END IF;
 IF (to_jsonb(NEW)->>'status') IS NOT DISTINCT FROM (to_jsonb(OLD)->>'status') OR NOT ((to_jsonb(NEW)->>'status')=ANY(v_done)) THEN
  RAISE EXCEPTION 'A self-approval is recorded only in the update that approves the record' USING ERRCODE='42501';
 END IF;
 v_key:=(to_jsonb(NEW)->>TG_ARGV[0])::uuid;
 IF TG_TABLE_NAME='client_account_mappings' THEN v_ok:=erp_private.self_approval_mapping_allowed(NEW.client_id,NEW.self_approval_override_id);
 ELSE v_ok:=erp_private.self_approval_allowed(TG_TABLE_NAME,v_key,NEW.self_approval_override_id);
 END IF;
 IF NOT v_ok THEN RAISE EXCEPTION 'This self-approval has no matching Partner override' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER aa_self_approval_flag BEFORE INSERT OR UPDATE ON erp_private.tax_cases FOR EACH ROW EXECUTE FUNCTION erp_private.self_approval_flag_guard('case_id');

-- Tax case: preparer submits, a different signed-in person reviews; a sole Partner may lock their own return only under an override.
CREATE OR REPLACE FUNCTION erp_private.tax_case_reviewer_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE v_actor uuid;
BEGIN
 IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
 v_actor:=(erp_private.actor()).staff_id;
 IF NEW.status='Submitted' AND OLD.status IN ('Draft','Returned') AND v_actor IS NOT NULL AND v_actor IS DISTINCT FROM NEW.prepared_by THEN
  RAISE EXCEPTION 'Only the preparer can submit a tax case' USING ERRCODE='42501';
 END IF;
 IF OLD.status='Submitted' AND NEW.status IN ('Locked','Returned') THEN
  IF NEW.reviewed_by IS NULL THEN RAISE EXCEPTION 'Record the reviewer' USING ERRCODE='23514'; END IF;
  IF NEW.reviewed_by=NEW.prepared_by AND NOT (NEW.status='Locked' AND erp_private.self_approval_allowed('tax_cases',NEW.case_id,NEW.self_approval_override_id)) THEN
   RAISE EXCEPTION 'Another reviewer must approve or return this computation' USING ERRCODE='42501'; END IF;
  IF v_actor IS NOT NULL AND NEW.reviewed_by<>v_actor THEN RAISE EXCEPTION 'The reviewer must be the signed-in person' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION erp_private.tax_case_reviewer_guard() FROM PUBLIC,anon,authenticated,service_role;
