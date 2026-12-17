-- Tax & Returns working area, step 3 (17 Dec 2026): tax payments linked to returns.
-- A tax payment is already in the books: it is a bank statement line mapped to a tax account (for example 21020 Net VAT payable or
-- 21600 PAYE payable) and posted through the bank close. This table only links that bank line to the return it pays, with the KRA
-- payment reference (PRN). It never posts a journal, so a payment can never be counted twice in the ledger.
-- A link is never edited: a wrong link is removed with a reason (kept for the record) and a new one is added.
CREATE TABLE erp_private.tax_payment_links (
 link_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 client_id uuid NOT NULL REFERENCES erp_private.clients,
 case_id uuid NOT NULL REFERENCES erp_private.tax_cases,
 bank_row_id uuid NOT NULL REFERENCES erp_private.workbook_rows(row_id),
 amount numeric(16,2) NOT NULL CHECK (amount>0),
 prn text CHECK (prn IS NULL OR length(btrim(prn)) BETWEEN 3 AND 60),
 linked_by uuid NOT NULL REFERENCES erp_private.staff_members,
 linked_at timestamptz NOT NULL DEFAULT now(),
 removed_by uuid REFERENCES erp_private.staff_members,
 removed_at timestamptz,
 removed_reason text CHECK (removed_reason IS NULL OR length(btrim(removed_reason)) BETWEEN 10 AND 1000),
 CHECK ((removed_at IS NULL)=(removed_by IS NULL) AND (removed_at IS NULL)=(removed_reason IS NULL))
);
CREATE UNIQUE INDEX tax_payment_links_active ON erp_private.tax_payment_links(case_id,bank_row_id) WHERE removed_at IS NULL;
CREATE INDEX tax_payment_links_client ON erp_private.tax_payment_links(client_id);
CREATE INDEX tax_payment_links_row ON erp_private.tax_payment_links(bank_row_id);

-- The bank line must be a money-out statement line of the same client, and the return must belong to that client.
-- The amounts linked from one bank line can never exceed the money that left the bank on it.
CREATE FUNCTION erp_private.tax_payment_link_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE r record; linked numeric;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'A tax payment link is never deleted; remove it with a reason' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.removed_at IS NOT NULL THEN RAISE EXCEPTION 'This tax payment link was already removed' USING ERRCODE='23514'; END IF;
  IF (NEW.link_id,NEW.client_id,NEW.case_id,NEW.bank_row_id,NEW.amount,NEW.prn,NEW.linked_by,NEW.linked_at)
     IS DISTINCT FROM (OLD.link_id,OLD.client_id,OLD.case_id,OLD.bank_row_id,OLD.amount,OLD.prn,OLD.linked_by,OLD.linked_at)
     OR NEW.removed_at IS NULL THEN
   RAISE EXCEPTION 'A tax payment link is never changed; remove it with a reason and link again' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
 END IF;
 SELECT w.client_id,w.dataset,coalesce(nullif(w.normalized->>'debit','')::numeric,0) AS paid INTO r FROM erp_private.workbook_rows w WHERE w.row_id=NEW.bank_row_id;
 IF r IS NULL OR r.dataset<>'Bank' OR r.client_id<>NEW.client_id THEN
  RAISE EXCEPTION 'Choose a bank statement line of this client' USING ERRCODE='23514';
 END IF;
 IF r.paid<=0 THEN RAISE EXCEPTION 'Only money paid out of the bank can be linked as a tax payment' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS (SELECT 1 FROM erp_private.tax_cases c JOIN erp_private.projects p ON p.project_id=c.project_id
   WHERE c.case_id=NEW.case_id AND p.client_id=NEW.client_id AND c.deleted_at IS NULL) THEN
  RAISE EXCEPTION 'Choose a return of this client' USING ERRCODE='23514';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('tax_payment_link:'||NEW.bank_row_id::text,0));
 SELECT coalesce(sum(amount),0) INTO linked FROM erp_private.tax_payment_links WHERE bank_row_id=NEW.bank_row_id AND removed_at IS NULL;
 IF linked+NEW.amount>r.paid THEN
  RAISE EXCEPTION 'The amounts linked from this bank line would exceed the % paid out on it', r.paid USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tax_payment_link_guard BEFORE INSERT OR UPDATE OR DELETE ON erp_private.tax_payment_links
 FOR EACH ROW EXECUTE FUNCTION erp_private.tax_payment_link_guard();

ALTER TABLE erp_private.tax_payment_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.tax_payment_links FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON erp_private.tax_payment_links TO erp_api;
GRANT UPDATE (removed_by,removed_at,removed_reason) ON erp_private.tax_payment_links TO erp_api;

-- Anyone who can see the client reads the links; staff who can see the client and the return's project link and remove them
-- as themselves (client_allowed excludes Interns and System Administrators).
CREATE POLICY tax_payment_links_read ON erp_private.tax_payment_links FOR SELECT TO erp_api USING (erp_private.client_allowed(client_id));
CREATE POLICY tax_payment_links_add ON erp_private.tax_payment_links FOR INSERT TO erp_api
 WITH CHECK (linked_by=(erp_private.actor()).staff_id AND removed_at IS NULL AND erp_private.client_allowed(client_id)
  AND EXISTS (SELECT 1 FROM erp_private.tax_cases c WHERE c.case_id=tax_payment_links.case_id AND erp_private.project_allowed(c.project_id)));
CREATE POLICY tax_payment_links_remove ON erp_private.tax_payment_links FOR UPDATE TO erp_api
 USING (erp_private.client_allowed(client_id) AND removed_at IS NULL)
 WITH CHECK (removed_by=(erp_private.actor()).staff_id);

CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.tax_payment_links
 FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('link_id');
