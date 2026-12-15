-- iTax check (client file step 5b, decided 11 Dec 2026).
-- Staff read the client's iTax account (General Ledger and Consult and Reprint TCC) and record what they saw: a balance per tax head
-- split into main account, penalty and interest, and advance payment; refund, payment plan and legacy balances; and the current TCC.
-- The ERP never logs in to iTax and never files. Any staff member who can see the client may record a check; each check keeps who and when.
-- Evidence is the iTax reference (for example the TCC serial or ledger reference) OR an attached PDF from the client's documents.
-- The PDF is never mandatory. A check is never changed: a correction is a new check.
CREATE TABLE erp_private.itax_checks (
 itax_check_id uuid PRIMARY KEY,
 client_id uuid NOT NULL REFERENCES erp_private.clients,
 checked_on date NOT NULL,
 checked_by uuid NOT NULL REFERENCES erp_private.staff_members,
 created_at timestamptz NOT NULL DEFAULT now(),
 evidence_reference text CHECK (evidence_reference IS NULL OR length(btrim(evidence_reference)) BETWEEN 3 AND 120),
 document_id uuid REFERENCES erp_private.documents,
 refund_payable numeric(16,2),
 refund_application numeric(16,2),
 payment_plan numeric(16,2),
 legacy_balance numeric(16,2),
 tcc_status text NOT NULL CHECK (tcc_status IN ('Valid','Expired','None held','Application in process','Not checked')),
 tcc_serial text CHECK (tcc_serial IS NULL OR length(btrim(tcc_serial)) BETWEEN 3 AND 60),
 tcc_issued_on date,
 tcc_expires_on date,
 note text NOT NULL DEFAULT '' CHECK (length(note)<=1000),
 CHECK (evidence_reference IS NOT NULL OR document_id IS NOT NULL),
 CHECK (tcc_status NOT IN ('Valid','Expired') OR (tcc_serial IS NOT NULL AND tcc_issued_on IS NOT NULL AND tcc_expires_on IS NOT NULL)),
 CHECK (tcc_expires_on IS NULL OR tcc_issued_on IS NULL OR tcc_expires_on>tcc_issued_on)
);
CREATE INDEX itax_checks_client ON erp_private.itax_checks(client_id,checked_on DESC,created_at DESC);

CREATE TABLE erp_private.itax_check_balances (
 itax_check_id uuid NOT NULL REFERENCES erp_private.itax_checks,
 tax_head text NOT NULL CHECK (tax_head IN ('Income Tax Company','Income Tax Resident Individual','Income Tax Partnership','PAYE','VAT',
  'Rent Income (MRI)','Turnover Tax','Excise Duty','Withholding Tax','Other')),
 main_balance numeric(16,2) NOT NULL DEFAULT 0,
 penalty_interest numeric(16,2) NOT NULL DEFAULT 0,
 advance_payment numeric(16,2) NOT NULL DEFAULT 0,
 PRIMARY KEY (itax_check_id,tax_head)
);

-- Checks are a record of what was seen on a date: never changed or removed.
CREATE FUNCTION erp_private.itax_check_fixed() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 RAISE EXCEPTION 'An iTax check is never changed; record a new check with the corrected figures' USING ERRCODE='23514';
END $$;
CREATE TRIGGER itax_check_fixed BEFORE UPDATE OR DELETE ON erp_private.itax_checks FOR EACH ROW EXECUTE FUNCTION erp_private.itax_check_fixed();
CREATE TRIGGER itax_check_balance_fixed BEFORE UPDATE OR DELETE ON erp_private.itax_check_balances FOR EACH ROW EXECUTE FUNCTION erp_private.itax_check_fixed();

ALTER TABLE erp_private.itax_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.itax_checks FORCE ROW LEVEL SECURITY;
ALTER TABLE erp_private.itax_check_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.itax_check_balances FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON erp_private.itax_checks TO erp_api;
GRANT SELECT,INSERT ON erp_private.itax_check_balances TO erp_api;

-- Anyone who can see the client reads and records checks (client_allowed excludes Interns and System Administrators).
-- An attached PDF must be one of this client's own documents.
CREATE POLICY itax_checks_read ON erp_private.itax_checks FOR SELECT TO erp_api USING (erp_private.client_allowed(client_id));
CREATE POLICY itax_checks_add ON erp_private.itax_checks FOR INSERT TO erp_api
 WITH CHECK (checked_by=(erp_private.actor()).staff_id AND erp_private.client_allowed(client_id)
  AND checked_on<=(now() AT TIME ZONE 'Africa/Nairobi')::date
  AND (document_id IS NULL OR EXISTS (SELECT 1 FROM erp_private.documents d WHERE d.document_id=itax_checks.document_id
   AND d.client_id=itax_checks.client_id AND d.deleted_at IS NULL)));
CREATE POLICY itax_check_balances_read ON erp_private.itax_check_balances FOR SELECT TO erp_api
 USING (EXISTS (SELECT 1 FROM erp_private.itax_checks c WHERE c.itax_check_id=itax_check_balances.itax_check_id));
CREATE POLICY itax_check_balances_add ON erp_private.itax_check_balances FOR INSERT TO erp_api
 WITH CHECK (EXISTS (SELECT 1 FROM erp_private.itax_checks c WHERE c.itax_check_id=itax_check_balances.itax_check_id
  AND c.checked_by=(erp_private.actor()).staff_id AND c.created_at>=now()-interval '5 minutes'));

CREATE TRIGGER change_audit AFTER INSERT ON erp_private.itax_checks
 FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('itax_check_id');
