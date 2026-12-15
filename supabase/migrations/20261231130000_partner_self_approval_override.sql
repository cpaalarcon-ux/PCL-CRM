-- Partner self-approval override (15 Dec 2026, the Partner's decision of 14 Dec).
-- Maker-checker stays the rule: the person who prepares a client chart of accounts, a tax profile or an opening TB journal does not
-- approve it. When no other Manager or Partner can review, a PARTNER may approve an item they prepared themselves, as themselves,
-- with a written reason. That decision is never shown as an independent review:
--  * each one is written to erp_private.self_approval_overrides (who, what, when, why), which cannot be edited or deleted;
--  * the approved record carries self_approval_override_id, so the flag travels with the record;
--  * the database only accepts the self-approval when an override row for that exact record was recorded by the same Partner in the
--    same transaction, through erp_private.record_self_approval_override(). No other route relaxes the rule.
-- Covered: client chart versions (Approved), client tax profiles (Verified), Opening journals (Posted) and the Draft client account
-- mappings that the opening journal activates when it is posted. Everything else keeps the independent-review rule unchanged.

CREATE TABLE erp_private.self_approval_overrides(
 override_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 record_kind text NOT NULL CHECK(record_kind IN('CLIENT_CHART','TAX_PROFILE','OPENING_TB')),
 table_name text NOT NULL CHECK(table_name IN('client_chart_versions','client_tax_profiles','ledger_journals')),
 record_key uuid NOT NULL,
 client_id uuid NOT NULL REFERENCES erp_private.clients,
 record_label text NOT NULL,
 partner_staff_id uuid NOT NULL REFERENCES erp_private.staff_members,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 20 AND 2000),
 txid bigint NOT NULL DEFAULT txid_current(),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX self_approval_overrides_record_idx ON erp_private.self_approval_overrides(table_name,record_key);
CREATE INDEX self_approval_overrides_client_idx ON erp_private.self_approval_overrides(client_id,created_at DESC);
CREATE INDEX self_approval_overrides_partner_idx ON erp_private.self_approval_overrides(partner_staff_id,created_at DESC);
ALTER TABLE erp_private.self_approval_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.self_approval_overrides FORCE ROW LEVEL SECURITY;
-- Managers and Partners can list them for quality review. Nobody inserts directly: only the recording function below does.
GRANT SELECT ON erp_private.self_approval_overrides TO erp_api;
CREATE POLICY self_approval_overrides_read ON erp_private.self_approval_overrides FOR SELECT TO erp_api
 USING(erp_private.is_leader() AND erp_private.client_allowed(client_id));
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.self_approval_overrides FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE OR REPLACE FUNCTION erp_private.self_approval_overrides_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN RAISE EXCEPTION 'A recorded Partner self-approval cannot be changed' USING ERRCODE='42501'; END $$;
CREATE TRIGGER no_update BEFORE UPDATE ON erp_private.self_approval_overrides FOR EACH ROW EXECUTE FUNCTION erp_private.self_approval_overrides_immutable();
CREATE TRIGGER change_audit AFTER INSERT ON erp_private.self_approval_overrides FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('override_id');

-- The flag on each record.
ALTER TABLE erp_private.client_chart_versions ADD COLUMN self_approval_override_id uuid REFERENCES erp_private.self_approval_overrides;
ALTER TABLE erp_private.client_tax_profiles ADD COLUMN self_approval_override_id uuid REFERENCES erp_private.self_approval_overrides;
ALTER TABLE erp_private.ledger_journals ADD COLUMN self_approval_override_id uuid REFERENCES erp_private.self_approval_overrides;
ALTER TABLE erp_private.client_account_mappings ADD COLUMN self_approval_override_id uuid REFERENCES erp_private.self_approval_overrides;

-- Records the override for one waiting record. Only a Partner, only the person who prepared it, only while it waits for approval.
CREATE OR REPLACE FUNCTION erp_private.record_self_approval_override(p_table text,p_key uuid,p_reason text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.staff_members;v_client uuid;v_label text;v_kind text;v_preparer boolean;v_id uuid;
 ch erp_private.client_chart_versions;tp erp_private.client_tax_profiles;j erp_private.ledger_journals;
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

-- True only when this Partner recorded an override for this exact record in the current transaction.
CREATE OR REPLACE FUNCTION erp_private.self_approval_allowed(p_table text,p_key uuid,p_override uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT p_override IS NOT NULL AND coalesce((erp_private.actor()).category_code='PARTNER',false) AND EXISTS(
  SELECT 1 FROM erp_private.self_approval_overrides o
  WHERE o.override_id=p_override AND o.table_name=p_table AND o.record_key=p_key
   AND o.partner_staff_id=(erp_private.actor()).staff_id AND o.txid=txid_current());
$$;
-- A Draft mapping that the Partner set up is activated by their own opening TB posting only under that posting's override.
CREATE OR REPLACE FUNCTION erp_private.self_approval_mapping_allowed(p_client uuid,p_override uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT p_override IS NOT NULL AND coalesce((erp_private.actor()).category_code='PARTNER',false) AND EXISTS(
  SELECT 1 FROM erp_private.self_approval_overrides o
  WHERE o.override_id=p_override AND o.table_name='ledger_journals' AND o.record_kind='OPENING_TB' AND o.client_id=p_client
   AND o.partner_staff_id=(erp_private.actor()).staff_id AND o.txid=txid_current());
$$;
REVOKE ALL ON FUNCTION erp_private.self_approval_allowed(text,uuid,uuid),erp_private.self_approval_mapping_allowed(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.self_approval_allowed(text,uuid,uuid),erp_private.self_approval_mapping_allowed(uuid,uuid) TO erp_api;

-- The flag can only be set once, in the same update that approves the record, under a valid override. It is never removed.
CREATE OR REPLACE FUNCTION erp_private.self_approval_flag_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE v_key uuid;v_ok boolean;v_done text[]:=ARRAY['Approved','Verified','Posted','Active'];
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
CREATE TRIGGER aa_self_approval_flag BEFORE INSERT OR UPDATE ON erp_private.client_chart_versions FOR EACH ROW EXECUTE FUNCTION erp_private.self_approval_flag_guard('version_id');
CREATE TRIGGER aa_self_approval_flag BEFORE INSERT OR UPDATE ON erp_private.client_tax_profiles FOR EACH ROW EXECUTE FUNCTION erp_private.self_approval_flag_guard('profile_id');
CREATE TRIGGER aa_self_approval_flag BEFORE INSERT OR UPDATE ON erp_private.ledger_journals FOR EACH ROW EXECUTE FUNCTION erp_private.self_approval_flag_guard('journal_id');
CREATE TRIGGER aa_self_approval_flag BEFORE INSERT OR UPDATE ON erp_private.client_account_mappings FOR EACH ROW EXECUTE FUNCTION erp_private.self_approval_flag_guard('mapping_id');
REVOKE ALL ON FUNCTION erp_private.self_approval_flag_guard() FROM PUBLIC,anon,authenticated,service_role;

-- 1. Client chart: the table check and the review guard accept the preparer only under a valid override.
ALTER TABLE erp_private.client_chart_versions DROP CONSTRAINT client_chart_versions_check;
ALTER TABLE erp_private.client_chart_versions ADD CONSTRAINT client_chart_versions_check CHECK(status='Draft' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL
 AND (reviewed_by<>prepared_by OR (status='Approved' AND self_approval_override_id IS NOT NULL)) AND length(btrim(coalesce(review_note,'')))>=10));
DO $patch$
DECLARE def text;patched text;
BEGIN
 def:=pg_get_functiondef('erp_private.client_chart_version_guard()'::regprocedure);
 patched:=replace(def,'OR a.staff_id=OLD.prepared_by OR NEW.reviewed_by IS DISTINCT FROM a.staff_id',
  'OR (a.staff_id=OLD.prepared_by AND NOT (NEW.status=''Approved'' AND erp_private.self_approval_allowed(''client_chart_versions'',OLD.version_id,NEW.self_approval_override_id))) OR NEW.reviewed_by IS DISTINCT FROM a.staff_id');
 IF patched=def THEN RAISE EXCEPTION 'client_chart_version_guard: reviewer rule not found'; END IF;
 EXECUTE patched;
END
$patch$;

-- 2. Tax profile: the preparer verifies only under a valid override.
CREATE OR REPLACE FUNCTION erp_private.tax_profile_checker_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
 IF OLD.status<>'Verified' AND NEW.status='Verified' AND NEW.verified_by IS NOT DISTINCT FROM NEW.created_by
    AND NOT erp_private.self_approval_allowed('client_tax_profiles',NEW.profile_id,NEW.self_approval_override_id) THEN
  RAISE EXCEPTION 'The person who prepared a tax profile cannot verify it; a different Manager or Partner must' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION erp_private.tax_profile_checker_guard() FROM PUBLIC,anon,authenticated,service_role;

-- 3. Opening TB: the preparer posts an Opening journal only under a valid override. Every other journal kind is unchanged.
DO $patch$
DECLARE def text;patched text;
BEGIN
 def:=pg_get_functiondef('erp_private.ledger_row_guard()'::regprocedure);
 patched:=replace(def,
  $a$OR NEW.reviewed_by IS DISTINCT FROM a.staff_id OR a.staff_id IN (NEW.prepared_by,NEW.last_prepared_by)) THEN RAISE EXCEPTION 'A different Manager or Partner must review'$a$,
  $b$OR NEW.reviewed_by IS DISTINCT FROM a.staff_id OR (a.staff_id IN (NEW.prepared_by,NEW.last_prepared_by) AND NOT (NEW.status='Posted' AND NEW.kind='Opening' AND erp_private.self_approval_allowed('ledger_journals',NEW.journal_id,NEW.self_approval_override_id)))) THEN RAISE EXCEPTION 'A different Manager or Partner must review'$b$);
 IF patched=def THEN RAISE EXCEPTION 'ledger_row_guard: reviewer rule not found'; END IF;
 EXECUTE patched;
END
$patch$;

-- 4. Client account mappings activated by that opening TB posting.
DO $patch$
DECLARE def text;patched text;
BEGIN
 def:=pg_get_functiondef('erp_private.client_account_mapping_guard()'::regprocedure);
 patched:=replace(def,'OR NEW.approved_at IS NULL OR NEW.approved_by=NEW.created_by THEN',
  'OR NEW.approved_at IS NULL OR (NEW.approved_by=NEW.created_by AND NOT erp_private.self_approval_mapping_allowed(NEW.client_id,NEW.self_approval_override_id)) THEN');
 IF patched=def THEN RAISE EXCEPTION 'client_account_mapping_guard: approver rule not found'; END IF;
 EXECUTE patched;
END
$patch$;
