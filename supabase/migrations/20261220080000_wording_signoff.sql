-- ICPAK alignment, build 7: Partner sign-off of the wording a year's pack carries.
-- The sign-off stores a fingerprint of the exact assembled wording (every section's text and its source) with the framework and edition it was written for. When the library, a disclosure or an
-- applicable policy changes afterwards, the fingerprint no longer matches and the pack shows "re-review needed". Rows are never changed or deleted: a new sign-off is a new row.
CREATE TABLE erp_private.period_wording_signoffs(
 signoff_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 period_id uuid NOT NULL REFERENCES erp_private.ledger_periods,
 project_id uuid NOT NULL REFERENCES erp_private.projects,
 client_id uuid NOT NULL REFERENCES erp_private.clients,
 digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),
 framework text NOT NULL CHECK(char_length(btrim(framework)) BETWEEN 3 AND 80),
 edition text NOT NULL CHECK(char_length(btrim(edition)) BETWEEN 3 AND 80),
 sections integer NOT NULL CHECK(sections>=1),
 note text CHECK(note IS NULL OR char_length(note)<=500),
 signed_by uuid NOT NULL REFERENCES erp_private.staff_members,
 signed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX period_wording_signoffs_period_idx ON erp_private.period_wording_signoffs(period_id,signed_at DESC);
CREATE INDEX period_wording_signoffs_project_idx ON erp_private.period_wording_signoffs(project_id);
CREATE INDEX period_wording_signoffs_client_idx ON erp_private.period_wording_signoffs(client_id);
CREATE INDEX period_wording_signoffs_by_idx ON erp_private.period_wording_signoffs(signed_by);
COMMENT ON TABLE erp_private.period_wording_signoffs IS 'Partner sign-off of the exact wording of a year''s pack, as a fingerprint. Append only.';
ALTER TABLE erp_private.period_wording_signoffs ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.period_wording_signoffs FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.period_wording_signoffs FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON erp_private.period_wording_signoffs TO erp_api;
CREATE POLICY period_wording_signoffs_read ON erp_private.period_wording_signoffs FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id) AND (erp_private.actor()).category_code<>'INTERN');
CREATE POLICY period_wording_signoffs_add ON erp_private.period_wording_signoffs FOR INSERT TO erp_api WITH CHECK(erp_private.project_allowed(project_id) AND (erp_private.actor()).category_code='PARTNER' AND signed_by=(erp_private.actor()).staff_id);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON erp_private.period_wording_signoffs FOR EACH ROW EXECUTE FUNCTION erp_private.reject_audit_change();
CREATE TRIGGER audit AFTER INSERT ON erp_private.period_wording_signoffs FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('signoff_id');

CREATE FUNCTION erp_private.period_wording_signoff_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE p erp_private.ledger_periods;
BEGIN
 SELECT * INTO p FROM erp_private.ledger_periods WHERE period_id=NEW.period_id;
 IF NOT FOUND OR (NEW.project_id,NEW.client_id) IS DISTINCT FROM (p.project_id,p.client_id) THEN RAISE EXCEPTION 'The sign-off must belong to the same client and project as the ledger year.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.period_wording_signoff_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER period_wording_signoff_guard BEFORE INSERT ON erp_private.period_wording_signoffs FOR EACH ROW EXECUTE FUNCTION erp_private.period_wording_signoff_guard();
