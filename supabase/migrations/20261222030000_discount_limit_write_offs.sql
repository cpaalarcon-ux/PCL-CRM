-- Discounts and write-offs (Partner decision 4 Dec 2026).
-- 1. A Manager may issue a "Fee agreed down" credit note up to a firm limit (5% of the invoice net by default). Above it, or for any other reason, a Partner issues.
-- 2. Only a Partner writes off an unpaid balance. It lowers what the client owes, with a reason; it does not change VAT. It can be reversed by a Partner with a reason.
ALTER TABLE erp_private.firms ADD COLUMN manager_discount_limit_pct numeric(5,2) NOT NULL DEFAULT 5 CHECK(manager_discount_limit_pct BETWEEN 0 AND 100);

CREATE TABLE erp_private.invoice_write_offs(
 write_off_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL UNIQUE,
 invoice_id uuid NOT NULL,project_id uuid NOT NULL,client_id uuid NOT NULL,firm_id uuid NOT NULL,
 amount numeric(16,2) NOT NULL CHECK(amount>0),
 reason text NOT NULL CHECK(length(btrim(reason))>=10),
 status text NOT NULL DEFAULT 'Recorded' CHECK(status IN ('Recorded','Reversed')),
 written_off_by uuid NOT NULL REFERENCES erp_private.staff_members,written_off_at timestamptz NOT NULL DEFAULT now(),
 reversed_by uuid REFERENCES erp_private.staff_members,reversed_at timestamptz,reverse_reason text,
 FOREIGN KEY(invoice_id,project_id,client_id,firm_id) REFERENCES erp_private.invoices(invoice_id,project_id,client_id,firm_id),
 CHECK(status<>'Reversed' OR (reversed_by IS NOT NULL AND length(btrim(COALESCE(reverse_reason,'')))>=10))
);
CREATE INDEX invoice_write_offs_invoice_idx ON erp_private.invoice_write_offs(invoice_id);
CREATE INDEX invoice_write_offs_client_idx ON erp_private.invoice_write_offs(client_id,firm_id);
CREATE INDEX invoice_write_offs_by_idx ON erp_private.invoice_write_offs(written_off_by);
CREATE INDEX invoice_write_offs_rev_idx ON erp_private.invoice_write_offs(reversed_by);
ALTER TABLE erp_private.invoice_write_offs ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.invoice_write_offs FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.invoice_write_offs FROM PUBLIC,anon,authenticated,service_role;
CREATE POLICY write_offs_read ON erp_private.invoice_write_offs FOR SELECT TO erp_api USING(erp_private.finance_allowed(project_id));
CREATE POLICY write_offs_add ON erp_private.invoice_write_offs FOR INSERT TO erp_api WITH CHECK(erp_private.finance_allowed(project_id,true) AND written_off_by=(erp_private.actor()).staff_id AND status='Recorded');
CREATE POLICY write_offs_update ON erp_private.invoice_write_offs FOR UPDATE TO erp_api USING(erp_private.finance_allowed(project_id,true)) WITH CHECK(erp_private.finance_allowed(project_id,true));
GRANT SELECT,INSERT,UPDATE ON erp_private.invoice_write_offs TO erp_api;
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.invoice_write_offs FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.invoice_write_offs FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('write_off_id');

-- Credited now includes recorded write-offs, so every balance, ageing and statement that already subtracts "credited" subtracts them too.
CREATE OR REPLACE FUNCTION erp_private.invoice_credited(inv uuid) RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT COALESCE((SELECT sum(total_amount) FROM erp_private.invoice_credit_notes WHERE invoice_id=inv AND status='Issued' AND deleted_at IS NULL),0)
      + COALESCE((SELECT sum(amount) FROM erp_private.invoice_write_offs WHERE invoice_id=inv AND status='Recorded'),0)
$$;
CREATE FUNCTION erp_private.invoice_written_off(inv uuid) RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT COALESCE(sum(amount),0) FROM erp_private.invoice_write_offs WHERE invoice_id=inv AND status='Recorded'
$$;
GRANT EXECUTE ON FUNCTION erp_private.invoice_written_off(uuid) TO erp_api;

CREATE OR REPLACE FUNCTION erp_private.invoice_void_credit_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
 IF NEW.status='Void' AND OLD.status<>'Void' AND erp_private.invoice_credited(OLD.invoice_id)>0 THEN
  RAISE EXCEPTION 'This invoice has an issued credit note or a write-off. Void the credit note or reverse the write-off before voiding the invoice.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

-- The database repeats the rules: Partner only, posted invoice, never more than the client still owes, and a Partner reverses.
CREATE FUNCTION erp_private.invoice_write_off_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE inv erp_private.invoices;owed numeric;
BEGIN
 IF TG_OP='INSERT' THEN
  IF (erp_private.actor()).category_code IS DISTINCT FROM 'PARTNER' THEN RAISE EXCEPTION 'Only an Engagement Partner writes off a balance.' USING ERRCODE='42501'; END IF;
  SELECT * INTO inv FROM erp_private.invoices WHERE invoice_id=NEW.invoice_id FOR UPDATE;
  IF inv.status IS DISTINCT FROM 'Posted' THEN RAISE EXCEPTION 'Only a posted invoice can have a balance written off.' USING ERRCODE='23514'; END IF;
  owed:=inv.total_amount-COALESCE((SELECT sum(amount) FROM erp_private.payments WHERE invoice_id=NEW.invoice_id),0)-erp_private.invoice_credited(NEW.invoice_id);
  IF NEW.amount>owed THEN RAISE EXCEPTION 'A write-off cannot be more than the client still owes on the invoice (%).',to_char(owed,'FM999,999,999,990.00') USING ERRCODE='23514'; END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['status','reversed_by','reversed_at','reverse_reason']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','reversed_by','reversed_at','reverse_reason']) THEN RAISE EXCEPTION 'A write-off cannot be edited. Reverse it and record a new one.' USING ERRCODE='23514'; END IF;
  IF OLD.status='Reversed' THEN RAISE EXCEPTION 'This write-off is already reversed.' USING ERRCODE='23514'; END IF;
  IF (erp_private.actor()).category_code IS DISTINCT FROM 'PARTNER' THEN RAISE EXCEPTION 'Only an Engagement Partner reverses a write-off.' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER invoice_write_off_guard BEFORE INSERT OR UPDATE ON erp_private.invoice_write_offs FOR EACH ROW EXECUTE FUNCTION erp_private.invoice_write_off_guard();
REVOKE ALL ON FUNCTION erp_private.invoice_write_off_guard() FROM PUBLIC,anon,authenticated,service_role,erp_api;
