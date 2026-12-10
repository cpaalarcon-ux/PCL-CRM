-- ICPAK alignment, build 4: movement in provisions and post-employment benefits are structured disclosures. Optional for a pack until a Partner decides to require them.
DO $$
DECLARE c text;
BEGIN
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='erp_private.period_disclosures'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%CONTINGENCIES%'
 LOOP EXECUTE format('ALTER TABLE erp_private.period_disclosures DROP CONSTRAINT %I',c); END LOOP;
END $$;
ALTER TABLE erp_private.period_disclosures ADD CONSTRAINT period_disclosures_code_check CHECK(code IN('PRINCIPAL_ACTIVITY','GOING_CONCERN','RELATED_PARTIES','EVENTS_AFTER','COMMITMENTS','CONTINGENCIES','DIVIDENDS','SHARE_CAPITAL','TAX_NOTE','PROVISIONS_MOVEMENT','POST_EMPLOYMENT','POLICY_REVENUE','POLICY_PPE','POLICY_INVENTORY','POLICY_INVPROP','POLICY_INTANG','POLICY_INVEST'));
ALTER TABLE erp_private.period_disclosures ADD CONSTRAINT period_disclosures_nothing_check CHECK(state='Text' OR code IN('RELATED_PARTIES','EVENTS_AFTER','COMMITMENTS','CONTINGENCIES','DIVIDENDS'));
CREATE OR REPLACE FUNCTION erp_private.period_disclosure_order_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE p erp_private.ledger_periods;
BEGIN
 SELECT * INTO p FROM erp_private.ledger_periods WHERE period_id=NEW.period_id;
 IF NOT FOUND OR (NEW.project_id,NEW.client_id) IS DISTINCT FROM (p.project_id,p.client_id) THEN RAISE EXCEPTION 'The order must belong to the same client and project as the ledger year.' USING ERRCODE='23514'; END IF;
 IF cardinality(NEW.codes)<>(SELECT count(DISTINCT c) FROM unnest(NEW.codes) c) THEN RAISE EXCEPTION 'List each disclosure once.' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(NEW.codes) c WHERE c NOT IN('PRINCIPAL_ACTIVITY','GOING_CONCERN','RELATED_PARTIES','EVENTS_AFTER','COMMITMENTS','CONTINGENCIES','DIVIDENDS','SHARE_CAPITAL','TAX_NOTE','PROVISIONS_MOVEMENT','POST_EMPLOYMENT','POLICY_REVENUE','POLICY_PPE','POLICY_INVENTORY','POLICY_INVPROP','POLICY_INTANG','POLICY_INVEST')) THEN RAISE EXCEPTION 'That is not a disclosure the pack uses.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
