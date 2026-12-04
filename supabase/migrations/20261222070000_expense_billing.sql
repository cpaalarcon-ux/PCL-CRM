-- Billing a recoverable cost (Partner plan 30 Nov 2026): an approved, billable cost paid by the firm is listed as unbilled for its client; a draft invoice picks it up as a Disbursement line (no VAT) carrying expense_id.
-- The cost is marked billed while an invoice that is not void holds the line, and is released if the line is removed or the invoice is voided or deleted. A cost can sit on one invoice at a time.
ALTER TABLE erp_private.firm_expenses ADD COLUMN billed_invoice_id uuid REFERENCES erp_private.invoices(invoice_id) ON DELETE RESTRICT;
CREATE INDEX firm_expenses_billed_idx ON erp_private.firm_expenses(billed_invoice_id) WHERE billed_invoice_id IS NOT NULL;

CREATE FUNCTION erp_private.invoice_expense_sync() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE l jsonb;e erp_private.firm_expenses;ids uuid[]:='{}';live boolean;
BEGIN
 live:=NEW.status<>'Void' AND NEW.deleted_at IS NULL;
 IF live THEN
  FOR l IN SELECT * FROM jsonb_array_elements(NEW.lines) LOOP
   IF l->>'expense_id' IS NULL THEN CONTINUE; END IF;
   SELECT * INTO e FROM erp_private.firm_expenses WHERE expense_id=(l->>'expense_id')::uuid FOR UPDATE;
   IF NOT FOUND OR e.status<>'Approved' OR NOT e.billable OR e.payment_method='Client paid directly' THEN RAISE EXCEPTION 'A cost on the invoice is not an approved recoverable cost.' USING ERRCODE='23514'; END IF;
   IF e.client_id IS DISTINCT FROM NEW.client_id OR e.firm_id<>NEW.firm_id THEN RAISE EXCEPTION 'A cost on the invoice belongs to another client or firm.' USING ERRCODE='23514'; END IF;
   IF coalesce(l->>'line_type','')<>'Disbursement' OR abs(coalesce((l->>'net')::numeric,0)-e.amount)>0.005 THEN RAISE EXCEPTION 'A recovered cost must be a Disbursement line for exactly its recorded amount.' USING ERRCODE='23514'; END IF;
   IF e.billed_invoice_id IS NOT NULL AND e.billed_invoice_id<>NEW.invoice_id THEN RAISE EXCEPTION 'A cost on the invoice is already billed on another invoice.' USING ERRCODE='23514'; END IF;
   IF e.expense_id=ANY(ids) THEN RAISE EXCEPTION 'The same cost is on the invoice twice.' USING ERRCODE='23514'; END IF;
   ids:=ids||e.expense_id;
   UPDATE erp_private.firm_expenses SET billed_invoice_id=NEW.invoice_id WHERE expense_id=e.expense_id AND billed_invoice_id IS DISTINCT FROM NEW.invoice_id;
  END LOOP;
 END IF;
 UPDATE erp_private.firm_expenses SET billed_invoice_id=NULL WHERE billed_invoice_id=NEW.invoice_id AND NOT (expense_id=ANY(ids));
 RETURN NEW;
END $$;
CREATE TRIGGER invoice_expense_sync AFTER INSERT OR UPDATE OF lines,status,deleted_at ON erp_private.invoices FOR EACH ROW EXECUTE FUNCTION erp_private.invoice_expense_sync();

-- A billed cost cannot be reversed: void the invoice or remove the line first.
CREATE FUNCTION erp_private.expense_billed_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.status='Reversed' AND OLD.status<>'Reversed' AND OLD.billed_invoice_id IS NOT NULL THEN RAISE EXCEPTION 'This cost is on an invoice. Remove the line or void the invoice first.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER expense_billed_guard BEFORE UPDATE ON erp_private.firm_expenses FOR EACH ROW EXECUTE FUNCTION erp_private.expense_billed_guard();
