-- ICPAK alignment, build 2: structured disclosure forms. A disclosure can now be declared from typed fields (form_data); the server writes the text (body) from them, so approval is unchanged.
-- Adds two disclosures (dividends, share capital) and allows them to be declared; both are optional for a pack until a Partner decides to require them.
ALTER TABLE erp_private.period_disclosures ADD COLUMN IF NOT EXISTS form_data jsonb CHECK(form_data IS NULL OR jsonb_typeof(form_data)='object');
COMMENT ON COLUMN erp_private.period_disclosures.form_data IS 'The fields the preparer entered, when the disclosure was declared from a form. The body is written from these by the server.';
DO $$
DECLARE c text;
BEGIN
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='erp_private.period_disclosures'::regclass AND contype='c'
   AND pg_get_constraintdef(oid) LIKE '%CONTINGENCIES%'
 LOOP EXECUTE format('ALTER TABLE erp_private.period_disclosures DROP CONSTRAINT %I',c); END LOOP;
END $$;
ALTER TABLE erp_private.period_disclosures ADD CONSTRAINT period_disclosures_code_check CHECK(code IN('PRINCIPAL_ACTIVITY','GOING_CONCERN','RELATED_PARTIES','EVENTS_AFTER','COMMITMENTS','CONTINGENCIES','DIVIDENDS','POLICY_REVENUE','POLICY_PPE','POLICY_INVENTORY','POLICY_INVPROP','POLICY_INTANG','POLICY_INVEST','SHARE_CAPITAL'));
ALTER TABLE erp_private.period_disclosures ADD CONSTRAINT period_disclosures_nothing_check CHECK(state='Text' OR code IN('RELATED_PARTIES','EVENTS_AFTER','COMMITMENTS','CONTINGENCIES','DIVIDENDS'));

-- The form data is part of what cannot be edited after a disclosure is declared, so the guard now compares it too.
CREATE OR REPLACE FUNCTION erp_private.period_disclosure_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE p erp_private.ledger_periods;DECLARE actor_cat text:=(erp_private.actor()).category_code;DECLARE actor_id uuid:=(erp_private.actor()).staff_id;
BEGIN
 SELECT * INTO p FROM erp_private.ledger_periods WHERE period_id=NEW.period_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'That ledger year does not exist.' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.period_audit_locks l WHERE l.period_id=NEW.period_id AND l.ended_at IS NULL) THEN RAISE EXCEPTION 'The pack is locked by an audit, so its disclosures cannot change. A Partner ends the lock first.' USING ERRCODE='23514'; END IF;
 IF p.status<>'Open' THEN RAISE EXCEPTION 'This ledger year is closed. Its disclosures can no longer be changed.' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
  IF (NEW.project_id,NEW.client_id) IS DISTINCT FROM (p.project_id,p.client_id) THEN RAISE EXCEPTION 'The disclosure must belong to the same client and project as the ledger year.' USING ERRCODE='23514'; END IF;
  IF NEW.version<>coalesce((SELECT max(version) FROM erp_private.period_disclosures d WHERE d.period_id=NEW.period_id AND d.code=NEW.code),0)+1 THEN RAISE EXCEPTION 'Refresh and try again: the version number is out of date.' USING ERRCODE='23514'; END IF;
  IF NEW.sole_partner_approval THEN RAISE EXCEPTION 'That flag is set only when a sole Partner approves.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF (NEW.disclosure_id,NEW.period_id,NEW.project_id,NEW.client_id,NEW.code,NEW.version,NEW.state,NEW.body,NEW.form_data,NEW.declared_by,NEW.declared_at)
    IS DISTINCT FROM (OLD.disclosure_id,OLD.period_id,OLD.project_id,OLD.client_id,OLD.code,OLD.version,OLD.state,OLD.body,OLD.form_data,OLD.declared_by,OLD.declared_at) THEN
  RAISE EXCEPTION 'A disclosure cannot be edited. Declare it again as a new version.' USING ERRCODE='23514';
 END IF;
 IF OLD.status='Draft' THEN
  IF NEW.status='Superseded' THEN NULL;
  ELSIF NEW.status IN('Approved','Returned') THEN
   IF actor_cat NOT IN('PARTNER','MANAGER') OR NEW.reviewed_by IS DISTINCT FROM actor_id THEN RAISE EXCEPTION 'A Manager or Partner must review the disclosure.' USING ERRCODE='23514'; END IF;
   IF NEW.status='Approved' THEN
    IF NEW.reviewed_by=OLD.declared_by THEN
     IF actor_cat<>'PARTNER' OR NOT NEW.sole_partner_approval OR NOT erp_private.sole_active_partner() THEN RAISE EXCEPTION 'Someone else approves a disclosure you declared, unless you are your firm''s only Partner.' USING ERRCODE='23514'; END IF;
    ELSIF NEW.sole_partner_approval THEN RAISE EXCEPTION 'That flag is set only when a sole Partner approves what they declared.' USING ERRCODE='23514';
    END IF;
   END IF;
   IF NEW.status='Returned' AND length(btrim(coalesce(NEW.review_note,'')))<10 THEN RAISE EXCEPTION 'Give a reason of at least 10 characters when returning the disclosure.' USING ERRCODE='23514'; END IF;
  ELSE RAISE EXCEPTION 'A draft can only be approved, returned or superseded.' USING ERRCODE='23514'; END IF;
 ELSIF OLD.status='Approved' THEN
  IF NEW.status<>'Superseded' OR (NEW.reviewed_by,NEW.reviewed_at,NEW.review_note,NEW.sole_partner_approval) IS DISTINCT FROM (OLD.reviewed_by,OLD.reviewed_at,OLD.review_note,OLD.sole_partner_approval) THEN RAISE EXCEPTION 'An approved disclosure can only be superseded by a newer approved one.' USING ERRCODE='23514'; END IF;
 ELSE RAISE EXCEPTION 'This disclosure is closed.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
-- The disclosure order accepts the new disclosures, including the three client facts the new policies use.
CREATE OR REPLACE FUNCTION erp_private.period_disclosure_order_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE p erp_private.ledger_periods;
BEGIN
 SELECT * INTO p FROM erp_private.ledger_periods WHERE period_id=NEW.period_id;
 IF NOT FOUND OR (NEW.project_id,NEW.client_id) IS DISTINCT FROM (p.project_id,p.client_id) THEN RAISE EXCEPTION 'The order must belong to the same client and project as the ledger year.' USING ERRCODE='23514'; END IF;
 IF cardinality(NEW.codes)<>(SELECT count(DISTINCT c) FROM unnest(NEW.codes) c) THEN RAISE EXCEPTION 'List each disclosure once.' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(NEW.codes) c WHERE c NOT IN('PRINCIPAL_ACTIVITY','GOING_CONCERN','RELATED_PARTIES','EVENTS_AFTER','COMMITMENTS','CONTINGENCIES','DIVIDENDS','SHARE_CAPITAL','POLICY_REVENUE','POLICY_PPE','POLICY_INVENTORY','POLICY_INVPROP','POLICY_INTANG','POLICY_INVEST')) THEN RAISE EXCEPTION 'That is not a disclosure the pack uses.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
