-- Invoicing alignment, part 2: client accounts and money.
-- One numbered receipt can pay several invoices of one client and one firm (issued here or brought over); what is left stays as client credit.
-- Tax withheld by a client is recorded apart from money received. Crediting an invoice that is already paid leaves the surplus as client credit.
-- Reversing a receipt, refunding a client and cancelling a posted invoice are requested, and a Partner approves them.

ALTER TABLE erp_private.documents DROP CONSTRAINT documents_category_check;
ALTER TABLE erp_private.documents ADD CONSTRAINT documents_category_check CHECK(category IN ('Permanent File','Signed Engagement Letters','Current Year Audit','Tax Returns','Working Papers','PBC Documents','BRS Receipts','Final Reports','Import Sources','KYC Pending','Correspondence','KRA Notices','Billing Evidence'));

-- 1. Requests a Partner decides ----------------------------------------------------------------------------------------
CREATE TABLE erp_private.billing_approvals(
 approval_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 request_id uuid NOT NULL UNIQUE,
 kind text NOT NULL CHECK(kind IN('Receipt reversal','Refund','Invoice cancellation')),
 client_id uuid NOT NULL REFERENCES erp_private.clients(client_id),
 firm_id uuid NOT NULL REFERENCES erp_private.firms(firm_id),
 target_id uuid NOT NULL,
 target_label text NOT NULL,
 amount numeric(14,2) NOT NULL CHECK(amount>=0),
 details jsonb NOT NULL DEFAULT '{}',
 reason text NOT NULL CHECK(length(btrim(reason))>=10),
 status text NOT NULL DEFAULT 'Requested' CHECK(status IN('Requested','Approved','Rejected','Withdrawn')),
 requested_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),
 requested_at timestamptz NOT NULL DEFAULT now(),
 decided_by uuid REFERENCES erp_private.staff_members(staff_id),
 decided_at timestamptz,
 decision_note text,
 override_reason text,
 CHECK((status='Requested')=(decided_by IS NULL)),
 CHECK(status<>'Rejected' OR length(btrim(COALESCE(decision_note,'')))>=5)
);
CREATE UNIQUE INDEX billing_approvals_one_open ON erp_private.billing_approvals(kind,target_id) WHERE status='Requested';
CREATE INDEX billing_approvals_client_idx ON erp_private.billing_approvals(client_id,firm_id);
CREATE INDEX billing_approvals_firm_idx ON erp_private.billing_approvals(firm_id);
CREATE INDEX billing_approvals_requested_by_idx ON erp_private.billing_approvals(requested_by);
CREATE INDEX billing_approvals_decided_by_idx ON erp_private.billing_approvals(decided_by);
CREATE FUNCTION erp_private.billing_approval_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE me erp_private.staff_members;fixed text[]:=ARRAY['status','decided_by','decided_at','decision_note','override_reason'];
BEGIN
 me:=erp_private.actor();
 IF OLD.status<>'Requested' THEN RAISE EXCEPTION 'This request is already decided.' USING ERRCODE='23514'; END IF;
 IF (to_jsonb(NEW)-fixed) IS DISTINCT FROM (to_jsonb(OLD)-fixed) THEN RAISE EXCEPTION 'A request cannot be edited. Withdraw it and send a new one.' USING ERRCODE='23514'; END IF;
 IF NEW.decided_by IS DISTINCT FROM me.staff_id THEN RAISE EXCEPTION 'Record who decided the request.' USING ERRCODE='23514'; END IF;
 IF NEW.status='Withdrawn' THEN
  IF me.staff_id<>OLD.requested_by THEN RAISE EXCEPTION 'Only the person who sent a request can withdraw it.' USING ERRCODE='42501'; END IF;
  RETURN NEW;
 END IF;
 IF me.category_code IS DISTINCT FROM 'PARTNER' THEN RAISE EXCEPTION 'A Partner approves reversals, refunds and cancellations.' USING ERRCODE='42501'; END IF;
 IF NEW.status='Approved' AND me.staff_id=OLD.requested_by AND length(btrim(COALESCE(NEW.override_reason,'')))<10 THEN
  RAISE EXCEPTION 'You sent this request. Give a reason of at least 10 characters for approving it yourself.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER billing_approval_guard BEFORE UPDATE ON erp_private.billing_approvals FOR EACH ROW EXECUTE FUNCTION erp_private.billing_approval_guard();

CREATE FUNCTION erp_private.billing_approved(p_approval uuid,p_kind text,p_target uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT EXISTS(SELECT 1 FROM erp_private.billing_approvals x WHERE x.approval_id=p_approval AND x.kind=p_kind AND x.target_id=p_target AND x.status='Approved') $$;

-- 2. One receipt, several invoices -------------------------------------------------------------------------------------
CREATE TABLE erp_private.client_receipts(
 client_receipt_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 request_id uuid NOT NULL UNIQUE,
 client_id uuid NOT NULL,
 firm_id uuid NOT NULL REFERENCES erp_private.firms(firm_id),
 receipt_number text NOT NULL UNIQUE,
 received_date date NOT NULL,
 method text NOT NULL CHECK(method IN('Cash','M-Pesa','Bank','Cheque','Card','Other')),
 amount numeric(14,2) NOT NULL CHECK(amount>0),
 evidence_type text NOT NULL CHECK(evidence_type IN('M-Pesa reference','Cheque number','Bank transfer reference','Cash receipt number','Upload document')),
 evidence_reference text,
 evidence_document_id uuid REFERENCES erp_private.documents(document_id),
 duplicate_reason text,
 note text,
 created_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),
 created_at timestamptz NOT NULL DEFAULT now(),
 reversed_on date,
 reversal_approval_id uuid UNIQUE REFERENCES erp_private.billing_approvals(approval_id),
 UNIQUE(client_receipt_id,client_id,firm_id),
 FOREIGN KEY(client_id,firm_id) REFERENCES erp_private.client_firm_links(client_id,firm_id),
 CONSTRAINT client_receipt_one_evidence CHECK(CASE WHEN evidence_type='Upload document' THEN evidence_document_id IS NOT NULL AND evidence_reference IS NULL
  ELSE evidence_document_id IS NULL AND length(btrim(COALESCE(evidence_reference,'')))>=1 END),
 CHECK((reversed_on IS NULL)=(reversal_approval_id IS NULL))
);
CREATE INDEX client_receipts_client_idx ON erp_private.client_receipts(client_id,firm_id,received_date);
CREATE INDEX client_receipts_firm_idx ON erp_private.client_receipts(firm_id);
CREATE INDEX client_receipts_document_idx ON erp_private.client_receipts(evidence_document_id) WHERE evidence_document_id IS NOT NULL;
CREATE INDEX client_receipts_created_by_idx ON erp_private.client_receipts(created_by);

ALTER TABLE erp_private.payments DROP CONSTRAINT payments_method_check,
 ADD CONSTRAINT payments_method_check CHECK(method IN('Cash','M-Pesa','Bank','Cheque','Card','Other','Advance')),
 ADD COLUMN client_receipt_id uuid,ADD COLUMN approval_id uuid REFERENCES erp_private.billing_approvals(approval_id),
 ADD CONSTRAINT payments_client_receipt_fkey FOREIGN KEY(client_receipt_id,client_id,firm_id) REFERENCES erp_private.client_receipts(client_receipt_id,client_id,firm_id);
CREATE INDEX payments_client_receipt_idx ON erp_private.payments(client_receipt_id) WHERE client_receipt_id IS NOT NULL;
CREATE INDEX payments_approval_idx ON erp_private.payments(approval_id) WHERE approval_id IS NOT NULL;
ALTER TABLE erp_private.prior_billing_receipts DROP CONSTRAINT prior_billing_receipts_method_check,
 ADD CONSTRAINT prior_billing_receipts_method_check CHECK(method IN('Cash','M-Pesa','Bank','Cheque','Card','Other','Advance')),
 ADD COLUMN client_receipt_id uuid,ADD COLUMN approval_id uuid REFERENCES erp_private.billing_approvals(approval_id),ADD COLUMN advance_id uuid,
 ADD CONSTRAINT prior_receipts_client_receipt_fkey FOREIGN KEY(client_receipt_id,client_id,firm_id) REFERENCES erp_private.client_receipts(client_receipt_id,client_id,firm_id),
 ADD CONSTRAINT prior_receipts_advance_fkey FOREIGN KEY(advance_id,client_id,firm_id) REFERENCES erp_private.client_advances(advance_id,client_id,firm_id),
 ADD CONSTRAINT prior_receipts_advance_pair CHECK((method='Advance')=(advance_id IS NOT NULL));
CREATE INDEX prior_receipts_client_receipt_idx ON erp_private.prior_billing_receipts(client_receipt_id) WHERE client_receipt_id IS NOT NULL;
CREATE INDEX prior_receipts_approval_idx ON erp_private.prior_billing_receipts(approval_id) WHERE approval_id IS NOT NULL;
CREATE INDEX prior_receipts_advance_idx ON erp_private.prior_billing_receipts(advance_id) WHERE advance_id IS NOT NULL;
ALTER TABLE erp_private.client_advances DROP CONSTRAINT client_advances_method_check,
 ADD CONSTRAINT client_advances_method_check CHECK(method IN('Cash','M-Pesa','Bank','Cheque','Card','Other','Transfer','Credit note')),
 ADD COLUMN client_receipt_id uuid UNIQUE,ADD COLUMN source_credit_note_id uuid UNIQUE REFERENCES erp_private.invoice_credit_notes(credit_note_id),
 ADD CONSTRAINT client_advances_receipt_fkey FOREIGN KEY(client_receipt_id,client_id,firm_id) REFERENCES erp_private.client_receipts(client_receipt_id,client_id,firm_id),
 ADD CONSTRAINT client_advances_credit_pair CHECK((method='Credit note')=(source_credit_note_id IS NOT NULL));
-- A receipt or credit note that is taken back takes back the credit it left, as a movement of its own.
ALTER TABLE erp_private.advance_movements DROP CONSTRAINT advance_movements_kind_check,ADD CONSTRAINT advance_movements_kind_check CHECK(kind IN('Refund','Transfer','Reversal')),
 DROP CONSTRAINT advance_movements_method_check,ADD CONSTRAINT advance_movements_method_check CHECK(method IN('Cash','M-Pesa','Bank','Cheque','Card','Other')),
 ADD COLUMN approval_id uuid UNIQUE REFERENCES erp_private.billing_approvals(approval_id);

-- The receipt equals what it paid plus what was kept as credit, checked when the whole receipt has been written.
CREATE FUNCTION erp_private.client_receipt_balances() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE used numeric;
BEGIN
 used:=COALESCE((SELECT sum(amount) FROM erp_private.payments WHERE client_receipt_id=NEW.client_receipt_id AND reverses_id IS NULL),0)
  +COALESCE((SELECT sum(amount) FROM erp_private.prior_billing_receipts WHERE client_receipt_id=NEW.client_receipt_id AND reverses_id IS NULL),0)
  +COALESCE((SELECT sum(amount) FROM erp_private.client_advances WHERE client_receipt_id=NEW.client_receipt_id),0);
 IF used<>NEW.amount THEN RAISE EXCEPTION 'The receipt is % but % was shared out. The two must be equal.',NEW.amount,used USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER client_receipt_balances AFTER INSERT ON erp_private.client_receipts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION erp_private.client_receipt_balances();

-- Where the same payment reference (or the same file) was used before. A Cash receipt number is a firm's own series, so it is compared within the firm.
CREATE FUNCTION erp_private.payment_reference_matches(p_firm uuid,p_type text,p_reference text,p_document uuid) RETURNS TABLE(receipt_number text,received_date date,amount numeric) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 WITH wanted AS (SELECT upper(regexp_replace(COALESCE(p_reference,''),'\s','','g')) ref),
 used AS (
  SELECT r.receipt_number,r.received_date,r.amount,r.firm_id,r.evidence_reference ref,r.evidence_document_id doc FROM erp_private.client_receipts r WHERE r.reversed_on IS NULL
  UNION ALL SELECT p.receipt_number,p.payment_date,p.amount,p.firm_id,p.reference,NULL FROM erp_private.payments p WHERE p.reverses_id IS NULL AND p.client_receipt_id IS NULL AND p.advance_id IS NULL AND NOT EXISTS(SELECT 1 FROM erp_private.payments x WHERE x.reverses_id=p.payment_id)
  UNION ALL SELECT q.receipt_number,q.payment_date,q.amount,q.firm_id,q.reference,NULL FROM erp_private.prior_billing_receipts q WHERE q.reverses_id IS NULL AND q.client_receipt_id IS NULL AND q.advance_id IS NULL AND NOT EXISTS(SELECT 1 FROM erp_private.prior_billing_receipts x WHERE x.reverses_id=q.receipt_id)
  UNION ALL SELECT a.receipt_number,a.received_date,a.amount,a.firm_id,a.reference,NULL FROM erp_private.client_advances a WHERE a.client_receipt_id IS NULL AND a.method NOT IN('Transfer','Credit note'))
 SELECT u.receipt_number,u.received_date,u.amount FROM used u,wanted w
 WHERE (w.ref<>'' AND upper(regexp_replace(COALESCE(u.ref,''),'\s','','g'))=w.ref AND (p_type<>'Cash receipt number' OR u.firm_id=p_firm))
  OR (p_document IS NOT NULL AND u.doc IS NOT NULL AND (SELECT d.sha256 FROM erp_private.documents d WHERE d.document_id=u.doc)=(SELECT d.sha256 FROM erp_private.documents d WHERE d.document_id=p_document))
 ORDER BY u.received_date DESC LIMIT 5 $$;

CREATE FUNCTION erp_private.client_receipt_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE doc erp_private.documents;fixed text[]:=ARRAY['reversed_on','reversal_approval_id'];
BEGIN
 IF TG_OP='UPDATE' THEN
  IF OLD.reversed_on IS NOT NULL THEN RAISE EXCEPTION 'This receipt is already reversed.' USING ERRCODE='23514'; END IF;
  IF (to_jsonb(NEW)-fixed) IS DISTINCT FROM (to_jsonb(OLD)-fixed) THEN RAISE EXCEPTION 'A receipt cannot be edited. Reverse it and record a new one.' USING ERRCODE='23514'; END IF;
  IF NOT erp_private.billing_approved(NEW.reversal_approval_id,'Receipt reversal',NEW.client_receipt_id) THEN RAISE EXCEPTION 'A Partner approves a reversal first.' USING ERRCODE='42501'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.reversed_on IS NOT NULL THEN RAISE EXCEPTION 'Record the receipt before reversing it.' USING ERRCODE='23514'; END IF;
 IF NEW.received_date>(now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'The date received cannot be in the future.' USING ERRCODE='23514'; END IF;
 IF NEW.evidence_document_id IS NOT NULL THEN
  SELECT * INTO doc FROM erp_private.documents WHERE document_id=NEW.evidence_document_id AND deleted_at IS NULL;
  IF doc.document_id IS NULL OR doc.client_id<>NEW.client_id OR doc.handling_firm_id<>NEW.firm_id THEN RAISE EXCEPTION 'The uploaded file must belong to this client and firm.' USING ERRCODE='23514'; END IF;
 END IF;
 IF length(btrim(COALESCE(NEW.duplicate_reason,'')))<10 AND EXISTS(SELECT 1 FROM erp_private.payment_reference_matches(NEW.firm_id,NEW.evidence_type,NEW.evidence_reference,NEW.evidence_document_id)) THEN
  RAISE EXCEPTION 'This payment evidence is already on another receipt. Give a reason of at least 10 characters to record it again.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER client_receipt_guard BEFORE INSERT OR UPDATE ON erp_private.client_receipts FOR EACH ROW EXECUTE FUNCTION erp_private.client_receipt_guard();

-- 3. Tax withheld by the client ----------------------------------------------------------------------------------------
CREATE TABLE erp_private.client_withholdings(
 withholding_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 request_id uuid NOT NULL UNIQUE,
 invoice_id uuid,
 prior_doc_id uuid REFERENCES erp_private.prior_billing_documents(doc_id),
 project_id uuid,
 client_id uuid NOT NULL REFERENCES erp_private.clients(client_id),
 firm_id uuid NOT NULL REFERENCES erp_private.firms(firm_id),
 tax_kind text NOT NULL CHECK(tax_kind IN('Income tax','VAT')),
 amount numeric(14,2) NOT NULL CHECK(amount>0),
 certificate_number text NOT NULL CHECK(length(btrim(certificate_number)) BETWEEN 1 AND 100),
 certificate_date date NOT NULL,
 evidence_document_id uuid REFERENCES erp_private.documents(document_id),
 status text NOT NULL DEFAULT 'Submitted' CHECK(status IN('Submitted','Approved','Rejected','Reversed')),
 prepared_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),
 created_at timestamptz NOT NULL DEFAULT now(),
 decided_by uuid REFERENCES erp_private.staff_members(staff_id),
 decided_at timestamptz,
 decision_note text,
 override_reason text,
 reversed_by uuid REFERENCES erp_private.staff_members(staff_id),
 reversed_at timestamptz,
 reverse_reason text,
 CHECK((invoice_id IS NULL)<>(prior_doc_id IS NULL)),
 CHECK((status='Submitted')=(decided_by IS NULL)),
 CHECK((status='Reversed')=(reversed_by IS NOT NULL)),
 FOREIGN KEY(invoice_id,client_id,firm_id) REFERENCES erp_private.invoices(invoice_id,client_id,firm_id)
);
CREATE UNIQUE INDEX client_withholdings_certificate ON erp_private.client_withholdings(firm_id,client_id,tax_kind,upper(btrim(certificate_number)),COALESCE(invoice_id,prior_doc_id)) WHERE status IN('Submitted','Approved');
CREATE INDEX client_withholdings_invoice_idx ON erp_private.client_withholdings(invoice_id) WHERE invoice_id IS NOT NULL;
CREATE INDEX client_withholdings_prior_idx ON erp_private.client_withholdings(prior_doc_id) WHERE prior_doc_id IS NOT NULL;
CREATE INDEX client_withholdings_client_idx ON erp_private.client_withholdings(client_id,firm_id);
CREATE INDEX client_withholdings_firm_idx ON erp_private.client_withholdings(firm_id);
CREATE INDEX client_withholdings_document_idx ON erp_private.client_withholdings(evidence_document_id) WHERE evidence_document_id IS NOT NULL;
CREATE INDEX client_withholdings_prepared_idx ON erp_private.client_withholdings(prepared_by);
CREATE INDEX client_withholdings_decided_idx ON erp_private.client_withholdings(decided_by);
CREATE INDEX client_withholdings_reversed_idx ON erp_private.client_withholdings(reversed_by) WHERE reversed_by IS NOT NULL;

CREATE FUNCTION erp_private.invoice_withheld(inv uuid) RETURNS numeric LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT COALESCE(sum(amount),0) FROM erp_private.client_withholdings WHERE invoice_id=inv AND status='Approved' $$;
-- Credit from a credit note on an invoice already paid: it left the invoice and is held for the client.
CREATE FUNCTION erp_private.invoice_credit_released(inv uuid) RETURNS numeric LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT COALESCE(sum(a.amount),0) FROM erp_private.client_advances a JOIN erp_private.invoice_credit_notes c ON c.credit_note_id=a.source_credit_note_id
 WHERE c.invoice_id=inv AND c.status='Issued' AND c.deleted_at IS NULL $$;
CREATE OR REPLACE FUNCTION erp_private.invoice_credited(inv uuid) RETURNS numeric LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT COALESCE((SELECT sum(total_amount) FROM erp_private.invoice_credit_notes WHERE invoice_id=inv AND status='Issued' AND deleted_at IS NULL),0)
      + COALESCE((SELECT sum(amount) FROM erp_private.invoice_write_offs WHERE invoice_id=inv AND status='Recorded'),0)
      + erp_private.invoice_withheld(inv) - erp_private.invoice_credit_released(inv)
$$;
COMMENT ON FUNCTION erp_private.invoice_credited(uuid) IS 'Everything other than money that lowers an invoice: issued credit notes, write-offs and approved tax withheld, less credit moved to the client account.';
CREATE OR REPLACE FUNCTION erp_private.prior_billing_outstanding(p_doc uuid) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT round(d.amount_due-COALESCE((SELECT sum(r.amount) FROM erp_private.prior_billing_receipts r WHERE r.doc_id=d.doc_id),0)
  -COALESCE((SELECT sum(w.amount) FROM erp_private.client_withholdings w WHERE w.prior_doc_id=d.doc_id AND w.status='Approved'),0),2) FROM erp_private.prior_billing_documents d WHERE d.doc_id=p_doc $$;
CREATE OR REPLACE FUNCTION erp_private.advance_balance(adv uuid) RETURNS numeric LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT round(a.amount
  -coalesce((SELECT sum(p.amount) FROM erp_private.payments p WHERE p.advance_id=a.advance_id),0)
  -coalesce((SELECT sum(q.amount) FROM erp_private.prior_billing_receipts q WHERE q.advance_id=a.advance_id),0)
  -coalesce((SELECT sum(m.amount) FROM erp_private.advance_movements m WHERE m.advance_id=a.advance_id),0),2)
 FROM erp_private.client_advances a WHERE a.advance_id=adv $$;

CREATE FUNCTION erp_private.client_withholding_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me erp_private.staff_members;inv erp_private.invoices;d erp_private.prior_billing_documents;owed numeric;doc erp_private.documents;fixed text[]:=ARRAY['status','decided_by','decided_at','decision_note','override_reason','reversed_by','reversed_at','reverse_reason'];
BEGIN
 me:=erp_private.actor();
 IF NEW.invoice_id IS NOT NULL THEN
  SELECT * INTO inv FROM erp_private.invoices WHERE invoice_id=NEW.invoice_id FOR UPDATE;
  owed:=inv.total_amount-COALESCE((SELECT sum(amount) FROM erp_private.payments WHERE invoice_id=NEW.invoice_id),0)-erp_private.invoice_credited(NEW.invoice_id);
 ELSE
  SELECT * INTO d FROM erp_private.prior_billing_documents WHERE doc_id=NEW.prior_doc_id FOR UPDATE;
  owed:=erp_private.prior_billing_outstanding(NEW.prior_doc_id);
 END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'Submitted' THEN RAISE EXCEPTION 'Tax withheld is recorded first and approved by another person.' USING ERRCODE='23514'; END IF;
  IF NEW.invoice_id IS NOT NULL THEN
   IF inv.status IS DISTINCT FROM 'Posted' OR NEW.project_id IS DISTINCT FROM inv.project_id THEN RAISE EXCEPTION 'Record tax withheld on a posted invoice.' USING ERRCODE='23514'; END IF;
  ELSIF d.kind<>'Invoice' OR d.client_id<>NEW.client_id OR d.firm_id IS DISTINCT FROM NEW.firm_id THEN RAISE EXCEPTION 'Record tax withheld on an invoice of this client and firm.' USING ERRCODE='23514'; END IF;
  IF NEW.certificate_date<COALESCE(inv.invoice_date,d.doc_date) OR NEW.certificate_date>(now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'The certificate date must be on or after the invoice date and not in the future.' USING ERRCODE='23514'; END IF;
  IF NEW.evidence_document_id IS NOT NULL THEN
   SELECT * INTO doc FROM erp_private.documents WHERE document_id=NEW.evidence_document_id AND deleted_at IS NULL;
   IF doc.document_id IS NULL OR doc.client_id<>NEW.client_id OR doc.handling_firm_id<>NEW.firm_id THEN RAISE EXCEPTION 'The uploaded file must belong to this client and firm.' USING ERRCODE='23514'; END IF;
  END IF;
  IF NEW.amount>owed THEN RAISE EXCEPTION 'Tax withheld cannot be more than is still owed on the invoice.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF (to_jsonb(NEW)-fixed) IS DISTINCT FROM (to_jsonb(OLD)-fixed) THEN RAISE EXCEPTION 'A record of tax withheld cannot be edited. Reject or reverse it and record it again.' USING ERRCODE='23514'; END IF;
 IF OLD.status='Submitted' AND NEW.status IN('Approved','Rejected') THEN
  IF NEW.decided_by IS DISTINCT FROM me.staff_id OR me.category_code NOT IN('PARTNER','MANAGER') THEN RAISE EXCEPTION 'A Manager or Partner approves tax withheld.' USING ERRCODE='42501'; END IF;
  IF NEW.status='Rejected' THEN IF length(btrim(COALESCE(NEW.decision_note,'')))<5 THEN RAISE EXCEPTION 'Give the reason for rejecting it.' USING ERRCODE='23514'; END IF;RETURN NEW; END IF;
  IF me.staff_id=OLD.prepared_by AND (me.category_code<>'PARTNER' OR length(btrim(COALESCE(NEW.override_reason,'')))<10) THEN RAISE EXCEPTION 'The person who recorded tax withheld cannot approve it. A Partner may do so with a reason of at least 10 characters.' USING ERRCODE='23514'; END IF;
  IF inv.invoice_id IS NOT NULL AND inv.status<>'Posted' THEN RAISE EXCEPTION 'The invoice is no longer posted.' USING ERRCODE='23514'; END IF;
  IF NEW.amount>owed THEN RAISE EXCEPTION 'Tax withheld cannot be more than is still owed on the invoice.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF OLD.status='Approved' AND NEW.status='Reversed' THEN
  IF me.category_code IS DISTINCT FROM 'PARTNER' OR NEW.reversed_by IS DISTINCT FROM me.staff_id THEN RAISE EXCEPTION 'A Partner reverses approved tax withheld.' USING ERRCODE='42501'; END IF;
  IF length(btrim(COALESCE(NEW.reverse_reason,'')))<10 THEN RAISE EXCEPTION 'Give the reason for the reversal (at least 10 characters).' USING ERRCODE='23514'; END IF;
  IF (NEW.decided_by,NEW.decided_at,NEW.override_reason) IS DISTINCT FROM (OLD.decided_by,OLD.decided_at,OLD.override_reason) THEN RAISE EXCEPTION 'The approval record cannot change.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 RAISE EXCEPTION 'Invalid step for tax withheld.' USING ERRCODE='23514';
END $$;
CREATE TRIGGER client_withholding_guard BEFORE INSERT OR UPDATE ON erp_private.client_withholdings FOR EACH ROW EXECUTE FUNCTION erp_private.client_withholding_guard();

-- 4. Reversals, refunds and cancellations need the approval above -------------------------------------------------------
CREATE FUNCTION erp_private.payment_reversal_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE o erp_private.payments;
BEGIN
 IF NEW.reverses_id IS NULL THEN RETURN NEW; END IF;
 SELECT * INTO o FROM erp_private.payments WHERE payment_id=NEW.reverses_id;
 IF o.reverses_id IS NOT NULL OR o.invoice_id<>NEW.invoice_id OR o.amount+NEW.amount<>0 OR o.client_receipt_id IS DISTINCT FROM NEW.client_receipt_id THEN RAISE EXCEPTION 'A reversal takes back one whole payment on the same invoice.' USING ERRCODE='23514'; END IF;
 IF NOT erp_private.billing_approved(NEW.approval_id,'Receipt reversal',COALESCE(NEW.client_receipt_id,NEW.reverses_id)) THEN RAISE EXCEPTION 'A Partner approves a reversal first.' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER payment_reversal_guard BEFORE INSERT ON erp_private.payments FOR EACH ROW EXECUTE FUNCTION erp_private.payment_reversal_guard();
CREATE FUNCTION erp_private.prior_receipt_money_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.client_advances;o erp_private.prior_billing_receipts;
BEGIN
 IF NEW.reverses_id IS NOT NULL THEN
  SELECT * INTO o FROM erp_private.prior_billing_receipts WHERE receipt_id=NEW.reverses_id;
  IF o.client_receipt_id IS DISTINCT FROM NEW.client_receipt_id OR o.advance_id IS DISTINCT FROM NEW.advance_id THEN RAISE EXCEPTION 'A reversal takes back one whole receipt on the same invoice' USING ERRCODE='23514'; END IF;
  IF NOT erp_private.billing_approved(NEW.approval_id,'Receipt reversal',COALESCE(NEW.client_receipt_id,NEW.reverses_id)) THEN RAISE EXCEPTION 'A Partner approves a reversal first.' USING ERRCODE='42501'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.advance_id IS NOT NULL THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.advance_id::text,0));
  SELECT * INTO a FROM erp_private.client_advances WHERE advance_id=NEW.advance_id;
  IF a.project_id IS NOT NULL THEN RAISE EXCEPTION 'This advance is earmarked for a project' USING ERRCODE='23514'; END IF;
  IF NEW.payment_date<a.received_date THEN RAISE EXCEPTION 'An advance cannot be applied before the date it was received.' USING ERRCODE='23514'; END IF;
  IF NEW.amount>erp_private.advance_balance(NEW.advance_id) THEN RAISE EXCEPTION 'The advance credit is not enough' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER z_prior_receipt_money_guard BEFORE INSERT ON erp_private.prior_billing_receipts FOR EACH ROW EXECUTE FUNCTION erp_private.prior_receipt_money_guard();
CREATE FUNCTION erp_private.advance_source_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF NEW.source_credit_note_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.invoice_credit_notes c WHERE c.credit_note_id=NEW.source_credit_note_id AND c.client_id=NEW.client_id AND c.firm_id=NEW.firm_id AND c.status='Submitted' AND NEW.project_id IS NULL) THEN
  RAISE EXCEPTION 'Client credit comes from a credit note of the same client and firm as it is issued.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER advance_source_guard BEFORE INSERT ON erp_private.client_advances FOR EACH ROW EXECUTE FUNCTION erp_private.advance_source_guard();
CREATE FUNCTION erp_private.advance_movement_approval_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.client_advances;
BEGIN
 IF NEW.kind='Refund' THEN
  IF NOT erp_private.billing_approved(NEW.approval_id,'Refund',NEW.advance_id) OR (SELECT x.amount FROM erp_private.billing_approvals x WHERE x.approval_id=NEW.approval_id)<>NEW.amount THEN RAISE EXCEPTION 'A Partner approves a refund first.' USING ERRCODE='42501'; END IF;
 ELSIF NEW.kind='Reversal' THEN
  SELECT * INTO a FROM erp_private.client_advances WHERE advance_id=NEW.advance_id;
  IF NEW.amount<>a.amount OR NOT ((a.client_receipt_id IS NOT NULL AND erp_private.billing_approved(NEW.approval_id,'Receipt reversal',a.client_receipt_id))
    OR (a.source_credit_note_id IS NOT NULL AND (erp_private.actor()).category_code='PARTNER')) THEN RAISE EXCEPTION 'Credit is taken back only with the receipt or credit note it came from.' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER z_advance_movement_approval BEFORE INSERT ON erp_private.advance_movements FOR EACH ROW EXECUTE FUNCTION erp_private.advance_movement_approval_guard();
CREATE FUNCTION erp_private.invoice_cancel_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF OLD.status='Posted' AND NEW.status='Void' THEN
  IF NOT EXISTS(SELECT 1 FROM erp_private.billing_approvals x WHERE x.kind='Invoice cancellation' AND x.target_id=OLD.invoice_id AND x.status='Approved') THEN RAISE EXCEPTION 'A Partner approves the cancellation of a posted invoice first.' USING ERRCODE='42501'; END IF;
 END IF;
 IF OLD.status='Posted' AND NEW.status IN('Void','Draft') AND EXISTS(SELECT 1 FROM erp_private.client_withholdings w WHERE w.invoice_id=OLD.invoice_id AND w.status IN('Submitted','Approved')) THEN
  RAISE EXCEPTION 'Tax withheld is recorded on this invoice. Reject or reverse it first.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER zz_invoice_cancel_guard BEFORE UPDATE OF status ON erp_private.invoices FOR EACH ROW EXECUTE FUNCTION erp_private.invoice_cancel_guard();

-- A credit note may be more than is still owed: the part already paid becomes client credit in the same step.
DO $patch$
DECLARE def text;patched text;
BEGIN
 def:=pg_get_functiondef('erp_private.invoice_credit_note_guard()'::regprocedure);
 patched:=replace(replace(def,$a$IF (NEW.net_amount+NEW.vat_amount)>owed THEN RAISE EXCEPTION 'A credit note cannot exceed what the client still owes on the invoice. Reverse or refund the payment first.' USING ERRCODE='23514'; END IF;$a$,
  $b$IF greatest((NEW.net_amount+NEW.vat_amount)-owed,0)<>COALESCE((SELECT sum(a.amount) FROM erp_private.client_advances a WHERE a.source_credit_note_id=NEW.credit_note_id),0) THEN
   RAISE EXCEPTION 'The part of a credit note the client has already paid must be kept as client credit.' USING ERRCODE='23514'; END IF;$b$),
  $a$Reverse it in eTIMS instead of voiding it here.' USING ERRCODE='23514'; END IF;$a$,
  $b$Reverse it in eTIMS instead of voiding it here.' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM erp_private.client_advances a WHERE a.source_credit_note_id=OLD.credit_note_id AND NOT EXISTS(SELECT 1 FROM erp_private.advance_movements m WHERE m.advance_id=a.advance_id AND m.kind='Reversal')) THEN
   RAISE EXCEPTION 'Take back the client credit from this credit note first.' USING ERRCODE='23514'; END IF;$b$);
 IF patched NOT LIKE '%must be kept as client credit%' OR patched NOT LIKE '%Take back the client credit%' THEN RAISE EXCEPTION 'invoice_credit_note_guard: rule not found'; END IF;EXECUTE patched;

 def:=pg_get_functiondef('erp_private.advance_application_guard()'::regprocedure);
 patched:=replace(def,'IF used+NEW.amount>a.amount THEN','used:=used+coalesce((SELECT sum(amount) FROM erp_private.prior_billing_receipts WHERE advance_id=NEW.advance_id),0);
  IF used+NEW.amount>a.amount THEN');
 IF patched=def THEN RAISE EXCEPTION 'advance_application_guard: rule not found'; END IF;EXECUTE patched;
END $patch$;

-- 5. Files kept with an invoice, and its history ------------------------------------------------------------------------
CREATE TABLE erp_private.invoice_attachments(
 attachment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 invoice_id uuid REFERENCES erp_private.invoices(invoice_id),
 prior_doc_id uuid REFERENCES erp_private.prior_billing_documents(doc_id),
 document_id uuid NOT NULL REFERENCES erp_private.documents(document_id),
 label text NOT NULL CHECK(length(btrim(label)) BETWEEN 1 AND 200),
 created_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK((invoice_id IS NULL)<>(prior_doc_id IS NULL)),
 UNIQUE(invoice_id,document_id),UNIQUE(prior_doc_id,document_id)
);
CREATE INDEX invoice_attachments_document_idx ON erp_private.invoice_attachments(document_id);
CREATE INDEX invoice_attachments_created_by_idx ON erp_private.invoice_attachments(created_by);
CREATE FUNCTION erp_private.invoice_attachment_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=NEW.document_id AND d.deleted_at IS NULL AND (
   EXISTS(SELECT 1 FROM erp_private.invoices i WHERE i.invoice_id=NEW.invoice_id AND i.client_id=d.client_id AND i.firm_id=d.handling_firm_id) OR
   EXISTS(SELECT 1 FROM erp_private.prior_billing_documents p WHERE p.doc_id=NEW.prior_doc_id AND p.client_id=d.client_id AND p.firm_id=d.handling_firm_id))) THEN
  RAISE EXCEPTION 'The file must belong to the client and firm of this invoice.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER invoice_attachment_guard BEFORE INSERT ON erp_private.invoice_attachments FOR EACH ROW EXECUTE FUNCTION erp_private.invoice_attachment_guard();

-- The steps an invoice went through, read from the audit trail for a person who can open the invoice.
CREATE FUNCTION erp_private.invoice_steps(inv uuid) RETURNS TABLE(at timestamptz,step text,detail text,staff_name text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 WITH i AS (SELECT * FROM erp_private.invoices x WHERE x.invoice_id=inv AND erp_private.billing_allowed(x.project_id,x.client_id,x.firm_id)),
 e AS (SELECT a.occurred_at,a.action,a.actor_auth_id,a.before_values b,a.after_values n FROM erp_private.audit_events a WHERE a.table_name='invoices' AND a.record_key=inv::text AND a.action IN('INSERT','UPDATE') AND EXISTS(SELECT 1 FROM i))
 SELECT e.occurred_at,
  CASE WHEN e.action='INSERT' THEN 'Draft created'
   WHEN n->>'status'='Void' AND b->>'status'<>'Void' THEN 'Cancelled'
   WHEN b->>'status'='Posted' AND n->>'status'='Draft' THEN 'Reset to draft'
   WHEN n->>'status'='Posted' AND b->>'status'='Draft' THEN 'Posted'
   WHEN n->>'review_stage'='Submitted' AND b->>'review_stage'='Draft' THEN 'Submitted for check'
   WHEN n->>'review_stage'='Checked' AND b->>'review_stage'='Submitted' THEN 'Checked'
   WHEN n->>'review_stage'='Draft' AND b->>'review_stage'<>'Draft' THEN 'Returned to draft'
   WHEN n->'narration_changes' IS DISTINCT FROM b->'narration_changes' THEN 'Narration corrected'
   ELSE 'Draft edited' END,
  CASE WHEN n->>'status'='Void' THEN n->>'void_reason' WHEN b->>'status'='Posted' AND n->>'status'='Draft' THEN n->>'last_reset_reason'
   WHEN n->>'review_stage'='Draft' AND b->>'review_stage'<>'Draft' THEN n->>'return_note' WHEN n->>'status'='Posted' THEN n->>'invoice_number' END,
  (SELECT s.full_name FROM erp_private.staff_members s WHERE s.auth_user_id=e.actor_auth_id)
 FROM e WHERE e.action='INSERT' OR (n-ARRAY['revision','updated_at']) IS DISTINCT FROM (b-ARRAY['revision','updated_at']) ORDER BY e.occurred_at DESC LIMIT 200 $$;

-- 6. Access: the same rule as the invoice, or the client and firm when no project is involved ----------------------------
DO $access$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['billing_approvals','client_receipts','client_withholdings','invoice_attachments'] LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);EXECUTE format('GRANT SELECT,INSERT ON erp_private.%I TO erp_api',t);
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
 END LOOP;
END $access$;
GRANT UPDATE ON erp_private.billing_approvals,erp_private.client_receipts,erp_private.client_withholdings TO erp_api;
CREATE TRIGGER immutable BEFORE UPDATE ON erp_private.invoice_attachments FOR EACH ROW EXECUTE FUNCTION erp_private.reject_audit_change();
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.billing_approvals FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('approval_id');
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.client_receipts FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('client_receipt_id');
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.client_withholdings FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('withholding_id');
CREATE TRIGGER change_audit AFTER INSERT ON erp_private.invoice_attachments FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('attachment_id');
CREATE POLICY billing_approvals_read ON erp_private.billing_approvals FOR SELECT TO erp_api USING(erp_private.billing_allowed(NULL,client_id,firm_id));
CREATE POLICY billing_approvals_add ON erp_private.billing_approvals FOR INSERT TO erp_api WITH CHECK(erp_private.billing_allowed(NULL,client_id,firm_id,true) AND erp_private.is_leader() AND requested_by=(erp_private.actor()).staff_id AND status='Requested');
CREATE POLICY billing_approvals_decide ON erp_private.billing_approvals FOR UPDATE TO erp_api USING(erp_private.billing_allowed(NULL,client_id,firm_id,true)) WITH CHECK(erp_private.billing_allowed(NULL,client_id,firm_id,true));
CREATE POLICY client_receipts_read ON erp_private.client_receipts FOR SELECT TO erp_api USING(erp_private.billing_allowed(NULL,client_id,firm_id));
CREATE POLICY client_receipts_add ON erp_private.client_receipts FOR INSERT TO erp_api WITH CHECK(erp_private.billing_allowed(NULL,client_id,firm_id,true) AND created_by=(erp_private.actor()).staff_id);
CREATE POLICY client_receipts_reverse ON erp_private.client_receipts FOR UPDATE TO erp_api USING(erp_private.billing_allowed(NULL,client_id,firm_id,true)) WITH CHECK(erp_private.billing_allowed(NULL,client_id,firm_id,true));
CREATE POLICY client_withholdings_read ON erp_private.client_withholdings FOR SELECT TO erp_api USING(erp_private.billing_allowed(project_id,client_id,firm_id));
CREATE POLICY client_withholdings_add ON erp_private.client_withholdings FOR INSERT TO erp_api WITH CHECK(erp_private.billing_allowed(project_id,client_id,firm_id,true) AND prepared_by=(erp_private.actor()).staff_id AND status='Submitted');
CREATE POLICY client_withholdings_decide ON erp_private.client_withholdings FOR UPDATE TO erp_api USING(erp_private.billing_allowed(project_id,client_id,firm_id,true)) WITH CHECK(erp_private.billing_allowed(project_id,client_id,firm_id,true));
CREATE POLICY invoice_attachments_read ON erp_private.invoice_attachments FOR SELECT TO erp_api USING(EXISTS(SELECT 1 FROM erp_private.invoices i WHERE i.invoice_id=invoice_attachments.invoice_id) OR EXISTS(SELECT 1 FROM erp_private.prior_billing_documents p WHERE p.doc_id=invoice_attachments.prior_doc_id));
CREATE POLICY invoice_attachments_add ON erp_private.invoice_attachments FOR INSERT TO erp_api WITH CHECK(created_by=(erp_private.actor()).staff_id AND (
 EXISTS(SELECT 1 FROM erp_private.invoices i WHERE i.invoice_id=invoice_attachments.invoice_id AND erp_private.billing_allowed(i.project_id,i.client_id,i.firm_id,true)) OR
 EXISTS(SELECT 1 FROM erp_private.prior_billing_documents p WHERE p.doc_id=invoice_attachments.prior_doc_id AND erp_private.billing_allowed(NULL,p.client_id,p.firm_id,true))));
-- Billing evidence is locked once stored and kept for at least 7 years, like other evidence.
CREATE OR REPLACE FUNCTION erp_private.permanent_category(cat text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT cat IN ('Permanent File','Signed Engagement Letters','Current Year Audit','Working Papers','PBC Documents','BRS Receipts','Final Reports','Billing Evidence') $$;
REVOKE ALL ON FUNCTION erp_private.billing_approval_guard(),erp_private.client_receipt_balances(),erp_private.client_receipt_guard(),erp_private.client_withholding_guard(),erp_private.payment_reversal_guard(),erp_private.prior_receipt_money_guard(),erp_private.advance_source_guard(),erp_private.advance_movement_approval_guard(),erp_private.invoice_cancel_guard(),erp_private.invoice_attachment_guard() FROM PUBLIC,anon,authenticated,service_role,erp_api;
REVOKE ALL ON FUNCTION erp_private.billing_approved(uuid,text,uuid),erp_private.payment_reference_matches(uuid,text,text,uuid),erp_private.invoice_withheld(uuid),erp_private.invoice_credit_released(uuid),erp_private.invoice_steps(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.payment_reference_matches(uuid,text,text,uuid),erp_private.invoice_withheld(uuid),erp_private.invoice_credit_released(uuid),erp_private.invoice_steps(uuid) TO erp_api;
