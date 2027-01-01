-- One petty cash box for each office, shared by the firms (Partner decision of 1 January 2027; decision paper of 29 December 2026, section 4.4).
--  * The box is a set of firm shares. Each share is a float of its firm, so approval, top-ups, budgets and the 7-day list keep working as they are.
--  * A payout names the firm that funds it and the firm that benefits. Neither is assumed. Where they differ, one firm owes the other.
--  * No share goes below zero, counting payouts that still wait for approval, so the box cannot either.
--  * The custodian never approves. Nobody approves their own payout, except a sole practitioner with a written reason.
--  * Cash is counted daily and at each handover. Somebody other than the custodian explains a difference.
--  * A locked period takes no new entry. It is corrected by a reversal.
-- Still a register: nothing here posts a journal, and what firms owe each other never touches a client's invoice or ledger.

CREATE TABLE erp_private.petty_cash_boxes(
 box_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL UNIQUE,
 office text NOT NULL CHECK(length(btrim(office)) BETWEEN 3 AND 80),
 custodian_id uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),deputy_id uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),
 status text NOT NULL DEFAULT 'Active' CHECK(status IN('Active','Closed')),locked_through date,
 opened_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),opened_at timestamptz NOT NULL DEFAULT now(),
 closed_by uuid REFERENCES erp_private.staff_members(staff_id),closed_at timestamptz,close_note text,
 CHECK(custodian_id<>deputy_id),CHECK((status='Active')=(closed_at IS NULL)));
CREATE UNIQUE INDEX petty_cash_boxes_office ON erp_private.petty_cash_boxes(lower(btrim(office))) WHERE status='Active';
CREATE INDEX petty_cash_boxes_custodian_idx ON erp_private.petty_cash_boxes(custodian_id);
CREATE INDEX petty_cash_boxes_deputy_idx ON erp_private.petty_cash_boxes(deputy_id);
-- The firms whose costs the box may pay. A firm can be on the list without putting cash in.
CREATE TABLE erp_private.petty_cash_box_firms(box_id uuid NOT NULL REFERENCES erp_private.petty_cash_boxes(box_id),firm_id uuid NOT NULL REFERENCES erp_private.firms(firm_id),PRIMARY KEY(box_id,firm_id));
CREATE INDEX petty_cash_box_firms_firm_idx ON erp_private.petty_cash_box_firms(firm_id);

ALTER TABLE erp_private.petty_cash_floats ADD COLUMN box_id uuid REFERENCES erp_private.petty_cash_boxes(box_id);
CREATE UNIQUE INDEX petty_cash_floats_box_firm ON erp_private.petty_cash_floats(box_id,firm_id) WHERE box_id IS NOT NULL;
-- firm_id stays the firm that paid. The firm that benefits is recorded beside it; empty means the same firm.
ALTER TABLE erp_private.firm_expenses ADD COLUMN benefit_firm_id uuid REFERENCES erp_private.firms(firm_id),ADD COLUMN voucher_id uuid,ADD COLUMN split_basis text,ADD COLUMN payee text;
CREATE INDEX firm_expenses_benefit_idx ON erp_private.firm_expenses(benefit_firm_id) WHERE benefit_firm_id IS NOT NULL;
CREATE INDEX firm_expenses_voucher_idx ON erp_private.firm_expenses(voucher_id) WHERE voucher_id IS NOT NULL;

CREATE TABLE erp_private.petty_cash_box_counts(
 count_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL UNIQUE,box_id uuid NOT NULL REFERENCES erp_private.petty_cash_boxes(box_id),
 kind text NOT NULL CHECK(kind IN('Daily','Handover')),counted_on date NOT NULL,counted_amount numeric(14,2) NOT NULL CHECK(counted_amount>=0),
 expected_amount numeric(14,2) NOT NULL,variance numeric(14,2) GENERATED ALWAYS AS (counted_amount-expected_amount) STORED,note text,
 counted_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),counted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 handed_to uuid REFERENCES erp_private.staff_members(staff_id),handover_status text CHECK(handover_status IN('Waiting','Received','Cancelled')),received_at timestamptz,
 reviewed_by uuid REFERENCES erp_private.staff_members(staff_id),reviewed_at timestamptz,review_note text,
 CHECK((kind='Handover')=(handed_to IS NOT NULL)),CHECK((kind='Handover')=(handover_status IS NOT NULL)),
 CHECK(counted_amount=expected_amount OR length(btrim(coalesce(note,'')))>=10));
CREATE INDEX petty_cash_box_counts_box_idx ON erp_private.petty_cash_box_counts(box_id,counted_at DESC);
CREATE INDEX petty_cash_box_counts_handed_idx ON erp_private.petty_cash_box_counts(handed_to) WHERE handover_status='Waiting';
CREATE UNIQUE INDEX petty_cash_box_counts_one_waiting ON erp_private.petty_cash_box_counts(box_id) WHERE handover_status='Waiting';
CREATE TABLE erp_private.petty_cash_box_locks(
 lock_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),box_id uuid NOT NULL REFERENCES erp_private.petty_cash_boxes(box_id),locked_through date NOT NULL,balance numeric(14,2) NOT NULL,
 count_id uuid NOT NULL REFERENCES erp_private.petty_cash_box_counts(count_id),locked_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),locked_at timestamptz NOT NULL DEFAULT now(),UNIQUE(box_id,locked_through));
CREATE INDEX petty_cash_box_locks_count_idx ON erp_private.petty_cash_box_locks(count_id);
-- Money one firm pays back to another for costs the box paid on its behalf.
CREATE TABLE erp_private.petty_cash_settlements(
 settlement_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL UNIQUE,
 debtor_firm_id uuid NOT NULL REFERENCES erp_private.firms(firm_id),creditor_firm_id uuid NOT NULL REFERENCES erp_private.firms(firm_id),
 amount numeric(14,2) NOT NULL CHECK(amount>0),settled_on date NOT NULL,reference text NOT NULL CHECK(length(btrim(reference)) BETWEEN 3 AND 120),
 recorded_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),recorded_at timestamptz NOT NULL DEFAULT now(),
 reversed_by uuid REFERENCES erp_private.staff_members(staff_id),reversed_at timestamptz,reverse_reason text,
 CHECK(debtor_firm_id<>creditor_firm_id),CHECK((reversed_at IS NULL)=(reversed_by IS NULL)));
CREATE INDEX petty_cash_settlements_debtor_idx ON erp_private.petty_cash_settlements(debtor_firm_id,creditor_firm_id);
CREATE INDEX petty_cash_settlements_creditor_idx ON erp_private.petty_cash_settlements(creditor_firm_id);

DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['petty_cash_boxes','petty_cash_box_firms','petty_cash_box_counts','petty_cash_box_locks','petty_cash_settlements'] LOOP
 EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);
 EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
END LOOP;END $$;
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.petty_cash_boxes FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('box_id');
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.petty_cash_box_counts FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('count_id');
CREATE TRIGGER change_audit AFTER INSERT ON erp_private.petty_cash_box_locks FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('lock_id');
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.petty_cash_settlements FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('settlement_id');

-- Who a box is open to: its custodian, somebody it is being handed to, and a Manager or Partner of any firm on its list.
CREATE FUNCTION erp_private.petty_cash_box_role(p_box uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN b.custodian_id=me.staff_id THEN 'Custodian'
  WHEN erp_private.is_leader() AND EXISTS(SELECT 1 FROM erp_private.petty_cash_box_firms f WHERE f.box_id=b.box_id AND erp_private.firm_allowed(f.firm_id)) THEN 'Leader'
  WHEN EXISTS(SELECT 1 FROM erp_private.petty_cash_box_counts c WHERE c.box_id=b.box_id AND c.handed_to=me.staff_id AND c.handover_status='Waiting') THEN 'Receiver' END
 FROM erp_private.petty_cash_boxes b,(SELECT (erp_private.actor()).staff_id) me WHERE b.box_id=p_box
$$;
-- Holds any petty cash, or is about to: this opens the Petty cash page to a person without the billing area.
CREATE FUNCTION erp_private.petty_cash_holder() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM erp_private.petty_cash_floats f WHERE f.custodian_id=(erp_private.actor()).staff_id AND f.status='Active')
  OR EXISTS(SELECT 1 FROM erp_private.petty_cash_box_counts c WHERE c.handed_to=(erp_private.actor()).staff_id AND c.handover_status='Waiting')
$$;
CREATE FUNCTION erp_private.petty_cash_waiting(p_float uuid) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(sum(e.amount),0) FROM erp_private.firm_expenses e WHERE e.float_id=p_float AND e.status='Submitted'
$$;
-- The cash that should be in the box: the shares, less payouts already made that still wait for approval.
CREATE FUNCTION erp_private.petty_cash_box_cash(p_box uuid) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(sum(erp_private.petty_cash_balance(f.float_id)-erp_private.petty_cash_waiting(f.float_id)),0) FROM erp_private.petty_cash_floats f WHERE f.box_id=p_box AND f.status='Active'
$$;
CREATE FUNCTION erp_private.petty_cash_box_use(p_box uuid,p_who text[]) RETURNS erp_private.petty_cash_boxes LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b erp_private.petty_cash_boxes;
BEGIN
 SELECT * INTO b FROM erp_private.petty_cash_boxes WHERE box_id=p_box FOR UPDATE;
 IF NOT FOUND OR NOT coalesce(erp_private.petty_cash_box_role(p_box)=ANY(p_who),false) THEN RAISE EXCEPTION 'This cash box is not available to you' USING ERRCODE='42501'; END IF;
 IF b.status<>'Active' THEN RAISE EXCEPTION 'This cash box is closed' USING ERRCODE='23514'; END IF;
 RETURN b;
END $$;

-- ---- Rules on every cost, top-up and share of a box, whichever function writes them ----------------------------------------------------------
CREATE FUNCTION erp_private.petty_cash_box_cost_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b erp_private.petty_cash_boxes;free numeric;
BEGIN
 IF TG_OP='UPDATE' AND OLD.voucher_id IS NOT NULL AND (NEW.benefit_firm_id,NEW.voucher_id,NEW.split_basis,NEW.payee) IS DISTINCT FROM (OLD.benefit_firm_id,OLD.voucher_id,OLD.split_basis,OLD.payee) THEN
  RAISE EXCEPTION 'A recorded payout is not edited; reverse it with a reason and enter it again' USING ERRCODE='23514'; END IF;
 IF NEW.float_id IS NULL THEN RETURN NEW; END IF;
 SELECT x.* INTO b FROM erp_private.petty_cash_boxes x JOIN erp_private.petty_cash_floats f ON f.box_id=x.box_id WHERE f.float_id=NEW.float_id FOR UPDATE OF x;
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF TG_OP='INSERT' THEN
  IF length(btrim(coalesce(NEW.payment_reference,'')))<2 THEN RAISE EXCEPTION 'Enter the receipt or voucher number' USING ERRCODE='23514'; END IF;
  IF NEW.expense_date<=b.locked_through THEN RAISE EXCEPTION 'This cash box is locked up to %. Use a later date, or reverse the earlier entry.',to_char(b.locked_through,'DD Mon YYYY') USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM erp_private.petty_cash_box_counts c WHERE c.box_id=b.box_id AND c.handover_status='Waiting') THEN RAISE EXCEPTION 'The box is being handed over. Record payouts once it is received.' USING ERRCODE='23514'; END IF;
  free:=erp_private.petty_cash_balance(NEW.float_id)-erp_private.petty_cash_waiting(NEW.float_id);
  IF NEW.amount>free THEN RAISE EXCEPTION 'Not enough cash in this firm''s share. % is left. Choose another firm to fund it, or top up first.',to_char(free,'FM999,999,990.00') USING ERRCODE='23514'; END IF;
 ELSIF NEW.status='Approved' AND OLD.status='Submitted' THEN
  IF NEW.decided_by=b.custodian_id THEN RAISE EXCEPTION 'The custodian of the box never approves a payout. Another Partner approves it.' USING ERRCODE='42501'; END IF;
  IF NEW.decided_by=NEW.prepared_by AND NOT erp_private.sole_practice(NEW.firm_id) THEN RAISE EXCEPTION 'You recorded this payout. Another Partner approves it.' USING ERRCODE='42501'; END IF;
 ELSIF NEW.status='Reversed' AND OLD.status='Approved' AND NEW.reversed_by=b.custodian_id THEN RAISE EXCEPTION 'The custodian of the box does not reverse a payout. A Partner or another Manager does.' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER box_cost_guard BEFORE INSERT OR UPDATE ON erp_private.firm_expenses FOR EACH ROW EXECUTE FUNCTION erp_private.petty_cash_box_cost_guard();
CREATE FUNCTION erp_private.petty_cash_box_topup_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b erp_private.petty_cash_boxes;
BEGIN
 SELECT x.* INTO b FROM erp_private.petty_cash_boxes x JOIN erp_private.petty_cash_floats f ON f.box_id=x.box_id WHERE f.float_id=NEW.float_id;
 IF FOUND THEN
  IF NEW.decided_by=b.custodian_id THEN RAISE EXCEPTION 'The custodian of the box never approves a top-up. Another Partner approves it.' USING ERRCODE='42501'; END IF;
  IF NEW.decided_by=NEW.requested_by AND NOT erp_private.sole_practice(NEW.firm_id) THEN RAISE EXCEPTION 'You asked for this top-up. Another Partner approves it.' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER box_topup_guard BEFORE UPDATE OF status ON erp_private.petty_cash_topups FOR EACH ROW WHEN(NEW.status='Approved' AND OLD.status<>'Approved') EXECUTE FUNCTION erp_private.petty_cash_box_topup_guard();
CREATE FUNCTION erp_private.petty_cash_box_share_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.box_id IS DISTINCT FROM OLD.box_id THEN RAISE EXCEPTION 'A share stays in its cash box' USING ERRCODE='23514'; END IF;
 IF NEW.box_id IS NOT NULL AND NEW.status='Closed' AND OLD.status='Active' AND EXISTS(SELECT 1 FROM erp_private.petty_cash_boxes b WHERE b.box_id=NEW.box_id AND b.status='Active') THEN
  RAISE EXCEPTION 'This is one firm''s share of a cash box. Close the whole box instead.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER box_share_guard BEFORE UPDATE ON erp_private.petty_cash_floats FOR EACH ROW EXECUTE FUNCTION erp_private.petty_cash_box_share_guard();

-- The box is counted as a whole, never one share of it.
CREATE FUNCTION erp_private.petty_cash_box_count_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM erp_private.petty_cash_floats f WHERE f.float_id=NEW.float_id AND f.box_id IS NOT NULL) THEN RAISE EXCEPTION 'Count the whole cash box, not one firm''s share' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER box_count_guard BEFORE INSERT ON erp_private.petty_cash_counts FOR EACH ROW EXECUTE FUNCTION erp_private.petty_cash_box_count_guard();

-- A cost paid for another firm is recovered by the firm that benefits, so that is the firm whose invoice takes it.
DO $patch$ DECLARE d text;o text:='e.firm_id<>NEW.firm_id'; BEGIN
 d:=pg_get_functiondef('erp_private.invoice_expense_sync()'::regprocedure);
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'invoice_expense_sync changed: shared petty cash patch not applied'; END IF;
 EXECUTE replace(d,o,'coalesce(e.benefit_firm_id,e.firm_id)<>NEW.firm_id');
END $patch$;

-- ---- Steps -------------------------------------------------------------------------------------------------------------------------------
-- A Partner opens the box once the cash is counted: the shares must add up to it. p_shares: [{firm_id, amount}], 0 for a firm that only benefits.
CREATE FUNCTION erp_private.petty_cash_box_open(p_request uuid,p_office text,p_custodian uuid,p_deputy uuid,p_counted numeric,p_shares jsonb,p_funding text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a record;b uuid;s record;total numeric;who uuid;
BEGIN
 a:=erp_private.actor();
 SELECT box_id INTO b FROM erp_private.petty_cash_boxes WHERE request_id=p_request AND opened_by=a.staff_id;IF FOUND THEN RETURN b; END IF;
 IF a.category_code IS DISTINCT FROM 'PARTNER' THEN RAISE EXCEPTION 'A Partner opens the cash box' USING ERRCODE='42501'; END IF;
 IF p_custodian=a.staff_id THEN RAISE EXCEPTION 'The custodian never approves payouts. Choose somebody other than yourself.' USING ERRCODE='23514'; END IF;
 IF p_custodian=p_deputy THEN RAISE EXCEPTION 'The deputy must be a different person' USING ERRCODE='23514'; END IF;
 IF jsonb_typeof(p_shares) IS DISTINCT FROM 'array' OR jsonb_array_length(p_shares)=0 THEN RAISE EXCEPTION 'Enter the share of each firm' USING ERRCODE='22023'; END IF;
 IF (SELECT count(DISTINCT x->>'firm_id')<>count(*) OR min((x->>'amount')::numeric)<0 FROM jsonb_array_elements(p_shares) x) THEN RAISE EXCEPTION 'List each firm once, with a share of zero or more' USING ERRCODE='22023'; END IF;
 SELECT sum((x->>'amount')::numeric) INTO total FROM jsonb_array_elements(p_shares) x;
 IF total<=0 OR total<>p_counted THEN RAISE EXCEPTION 'The shares add up to % and the cash counted is %. They must be equal.',to_char(total,'FM999,999,990.00'),to_char(p_counted,'FM999,999,990.00') USING ERRCODE='23514'; END IF;
 FOR s IN SELECT (x->>'firm_id')::uuid firm_id FROM jsonb_array_elements(p_shares) x LOOP
  IF NOT coalesce(erp_private.firm_allowed(s.firm_id),false) THEN RAISE EXCEPTION 'One of the firms is not available to you' USING ERRCODE='42501'; END IF;
  FOREACH who IN ARRAY ARRAY[p_custodian,p_deputy] LOOP PERFORM erp_private.petty_cash_box_person(who,s.firm_id); END LOOP;
 END LOOP;
 INSERT INTO erp_private.petty_cash_boxes(request_id,office,custodian_id,deputy_id,opened_by) VALUES(p_request,btrim(p_office),p_custodian,p_deputy,a.staff_id) RETURNING box_id INTO b;
 INSERT INTO erp_private.petty_cash_box_firms(box_id,firm_id) SELECT b,(x->>'firm_id')::uuid FROM jsonb_array_elements(p_shares) x;
 INSERT INTO erp_private.petty_cash_floats(firm_id,custodian_id,name,float_amount,funding_reference,opened_by,box_id)
  SELECT (x->>'firm_id')::uuid,p_custodian,left(btrim(p_office),60)||' cash box',(x->>'amount')::numeric,btrim(p_funding),a.staff_id,b FROM jsonb_array_elements(p_shares) x WHERE (x->>'amount')::numeric>0;
 INSERT INTO erp_private.petty_cash_box_counts(request_id,box_id,kind,counted_on,counted_amount,expected_amount,note,counted_by) VALUES(gen_random_uuid(),b,'Daily',erp_private.petty_cash_today(),p_counted,p_counted,'Opening count',a.staff_id);
 RETURN b;
END $$;
-- The person who holds the box sees every firm's share, so they need access to every firm on its list.
CREATE FUNCTION erp_private.petty_cash_box_person(p_staff uuid,p_firm uuid) RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM erp_private.staff_members s WHERE s.staff_id=p_staff AND s.access_status='Active' AND s.deleted_at IS NULL) THEN RAISE EXCEPTION 'Choose active members of staff' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM erp_private.staff_firm_access x WHERE x.staff_id=p_staff AND x.firm_id=p_firm AND x.deleted_at IS NULL) THEN
  RAISE EXCEPTION '% has no access to %. Give that access in Staff & Access first.',erp_private.staff_label(p_staff),(SELECT firm_code FROM erp_private.firms WHERE firm_id=p_firm) USING ERRCODE='23514'; END IF;
END $$;

-- One payout, for one firm or split between several. p_parts: [{fund_firm_id, benefit_firm_id, amount}]. Returns the voucher.
CREATE FUNCTION erp_private.petty_cash_box_pay(p_request uuid,p_box uuid,p_date date,p_category text,p_description text,p_payee text,p_voucher text,p_parts jsonb,p_basis text,p_client uuid,p_project uuid,p_billable boolean) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b erp_private.petty_cash_boxes;part record;share uuid;made uuid;n integer;
BEGIN
 b:=erp_private.petty_cash_box_use(p_box,ARRAY['Custodian','Leader']);
 IF EXISTS(SELECT 1 FROM erp_private.firm_expenses WHERE voucher_id=p_request) THEN RETURN p_request; END IF;
 IF length(btrim(coalesce(p_payee,'')))<2 THEN RAISE EXCEPTION 'Enter who was paid' USING ERRCODE='22023'; END IF;
 IF jsonb_typeof(p_parts) IS DISTINCT FROM 'array' OR jsonb_array_length(p_parts) NOT BETWEEN 1 AND 10 THEN RAISE EXCEPTION 'Enter the firm that pays and the firm that benefits' USING ERRCODE='22023'; END IF;
 n:=jsonb_array_length(p_parts);
 IF n>1 AND length(btrim(coalesce(p_basis,'')))<5 THEN RAISE EXCEPTION 'Say how the cost was split between the firms' USING ERRCODE='22023'; END IF;
 IF n>1 AND p_client IS NOT NULL THEN RAISE EXCEPTION 'A cost for a client belongs to one firm. Record it without a split.' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.firm_expenses e JOIN erp_private.petty_cash_floats f USING(float_id) WHERE f.box_id=p_box AND e.status IN('Submitted','Approved') AND lower(btrim(e.payment_reference))=lower(btrim(p_voucher))) THEN
  RAISE EXCEPTION 'Receipt or voucher % is already recorded in this box',btrim(p_voucher) USING ERRCODE='23514'; END IF;
 FOR part IN SELECT (x->>'fund_firm_id')::uuid fund,(x->>'benefit_firm_id')::uuid benefit,(x->>'amount')::numeric amount FROM jsonb_array_elements(p_parts) x LOOP
  IF part.benefit IS NULL OR NOT EXISTS(SELECT 1 FROM erp_private.petty_cash_box_firms f WHERE f.box_id=p_box AND f.firm_id=part.benefit) THEN RAISE EXCEPTION 'Choose the firm that benefits from the list of this box' USING ERRCODE='23514'; END IF;
  SELECT f.float_id INTO share FROM erp_private.petty_cash_floats f WHERE f.box_id=p_box AND f.firm_id=part.fund AND f.status='Active';
  IF NOT FOUND THEN RAISE EXCEPTION 'The paying firm has no cash in this box. Choose a firm that has a share.' USING ERRCODE='23514'; END IF;
  IF p_client IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.client_firm_links l WHERE l.client_id=p_client AND l.firm_id=part.benefit AND l.deleted_at IS NULL) THEN RAISE EXCEPTION 'This client does not belong to the firm that benefits' USING ERRCODE='23514'; END IF;
  made:=erp_private.firm_expense_add(gen_random_uuid(),part.fund,p_client,p_project,p_date,p_category,p_description,part.amount,'Petty cash',share,p_voucher,p_billable);
  UPDATE erp_private.firm_expenses SET voucher_id=p_request,benefit_firm_id=part.benefit,payee=btrim(p_payee),split_basis=CASE WHEN n>1 THEN btrim(p_basis) END WHERE expense_id=made;
 END LOOP;
 RETURN p_request;
END $$;
-- A split voucher is approved or rejected as a whole.
CREATE FUNCTION erp_private.petty_cash_voucher_decide(p_voucher uuid,p_decision text,p_note text,p_override text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e record;r text;
BEGIN
 FOR e IN SELECT expense_id FROM erp_private.firm_expenses WHERE voucher_id=p_voucher ORDER BY expense_id LOOP r:=erp_private.firm_expense_decide(e.expense_id,p_decision,p_note,p_override); END LOOP;
 IF r IS NULL THEN RAISE EXCEPTION 'This payout is not available to you' USING ERRCODE='42501'; END IF;
 RETURN r;
END $$;
CREATE FUNCTION erp_private.petty_cash_voucher_reverse(p_voucher uuid,p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e record;n integer:=0;
BEGIN
 FOR e IN SELECT expense_id FROM erp_private.firm_expenses WHERE voucher_id=p_voucher ORDER BY expense_id LOOP PERFORM erp_private.firm_expense_reverse(e.expense_id,p_reason);n:=n+1; END LOOP;
 IF n=0 THEN RAISE EXCEPTION 'This payout is not available to you' USING ERRCODE='42501'; END IF;
END $$;
-- An expected cost paid from a box needs the receipt number too.
CREATE FUNCTION erp_private.petty_cash_plan_pay(p_request uuid,p_plan uuid,p_amount numeric,p_date date,p_billable boolean,p_reference text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE x erp_private.petty_cash_plans;made uuid;
BEGIN
 x:=erp_private.petty_cash_plan_open(p_plan);
 IF EXISTS(SELECT 1 FROM erp_private.firm_expenses e JOIN erp_private.petty_cash_floats f USING(float_id) JOIN erp_private.petty_cash_floats mine ON mine.box_id=f.box_id AND mine.float_id=x.float_id WHERE e.status IN('Submitted','Approved') AND lower(btrim(e.payment_reference))=lower(btrim(p_reference))) THEN
  RAISE EXCEPTION 'Receipt or voucher % is already recorded in this box',btrim(p_reference) USING ERRCODE='23514'; END IF;
 made:=erp_private.firm_expense_add(p_request,x.firm_id,x.client_id,NULL,p_date,x.category,x.description||coalesce(' (paid to '||x.payee||')',''),p_amount,'Petty cash',x.float_id,p_reference,p_billable);
 IF EXISTS(SELECT 1 FROM erp_private.petty_cash_floats WHERE float_id=x.float_id AND box_id IS NOT NULL) THEN UPDATE erp_private.firm_expenses SET voucher_id=p_request,benefit_firm_id=x.firm_id,payee=x.payee WHERE expense_id=made AND voucher_id IS NULL; END IF;
 UPDATE erp_private.petty_cash_plans SET status='Requested',expense_id=made,handled_by=(erp_private.actor()).staff_id,handled_at=now() WHERE plan_id=x.plan_id;
 RETURN made;
END $$;

-- A count, daily or at a handover. The person taking over confirms the same cash before the box is theirs.
CREATE FUNCTION erp_private.petty_cash_box_count(p_request uuid,p_box uuid,p_counted numeric,p_note text,p_hand_to uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b erp_private.petty_cash_boxes;cash numeric;id uuid;f record;
BEGIN
 b:=erp_private.petty_cash_box_use(p_box,ARRAY['Custodian','Leader']);
 SELECT count_id INTO id FROM erp_private.petty_cash_box_counts WHERE request_id=p_request AND box_id=p_box;IF FOUND THEN RETURN id; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.petty_cash_box_counts WHERE box_id=p_box AND handover_status='Waiting') THEN RAISE EXCEPTION 'The box is already being handed over' USING ERRCODE='23514'; END IF;
 cash:=erp_private.petty_cash_box_cash(p_box);
 IF p_counted<>cash AND length(btrim(coalesce(p_note,'')))<10 THEN RAISE EXCEPTION 'The cash should be % and you counted %. Explain the difference in at least 10 characters.',to_char(cash,'FM999,999,990.00'),to_char(p_counted,'FM999,999,990.00') USING ERRCODE='23514'; END IF;
 IF p_hand_to IS NOT NULL THEN
  IF p_hand_to=b.custodian_id THEN RAISE EXCEPTION 'This person already holds the box' USING ERRCODE='23514'; END IF;
  IF p_hand_to<>b.deputy_id AND NOT erp_private.is_leader() THEN RAISE EXCEPTION 'You can hand the box to the deputy. A Manager or Partner chooses anybody else.' USING ERRCODE='42501'; END IF;
  FOR f IN SELECT firm_id FROM erp_private.petty_cash_box_firms WHERE box_id=p_box LOOP PERFORM erp_private.petty_cash_box_person(p_hand_to,f.firm_id); END LOOP;
 END IF;
 INSERT INTO erp_private.petty_cash_box_counts(request_id,box_id,kind,counted_on,counted_amount,expected_amount,note,counted_by,handed_to,handover_status)
  VALUES(p_request,p_box,CASE WHEN p_hand_to IS NULL THEN 'Daily' ELSE 'Handover' END,erp_private.petty_cash_today(),p_counted,cash,nullif(btrim(coalesce(p_note,'')),''),(erp_private.actor()).staff_id,p_hand_to,CASE WHEN p_hand_to IS NOT NULL THEN 'Waiting' END) RETURNING count_id INTO id;
 RETURN id;
END $$;
CREATE FUNCTION erp_private.petty_cash_box_receive(p_count uuid,p_counted numeric) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c erp_private.petty_cash_box_counts;b erp_private.petty_cash_boxes;me uuid:=(erp_private.actor()).staff_id;
BEGIN
 SELECT box_id INTO b.box_id FROM erp_private.petty_cash_box_counts WHERE count_id=p_count;
 b:=erp_private.petty_cash_box_use(b.box_id,ARRAY['Custodian','Leader','Receiver']);
 SELECT * INTO c FROM erp_private.petty_cash_box_counts WHERE count_id=p_count FOR UPDATE;
 IF c.handover_status IS DISTINCT FROM 'Waiting' THEN RAISE EXCEPTION 'This handover is already finished' USING ERRCODE='23514'; END IF;
 IF p_counted IS NULL THEN UPDATE erp_private.petty_cash_box_counts SET handover_status='Cancelled' WHERE count_id=p_count;RETURN 'Cancelled'; END IF;
 IF c.handed_to<>me THEN RAISE EXCEPTION 'Only the person taking over confirms the cash' USING ERRCODE='42501'; END IF;
 IF p_counted<>c.counted_amount THEN RAISE EXCEPTION 'You counted % and the other count is %. Count again together, or cancel the handover.',to_char(p_counted,'FM999,999,990.00'),to_char(c.counted_amount,'FM999,999,990.00') USING ERRCODE='23514'; END IF;
 UPDATE erp_private.petty_cash_box_counts SET handover_status='Received',received_at=now() WHERE count_id=p_count;
 UPDATE erp_private.petty_cash_boxes SET deputy_id=CASE WHEN deputy_id=me THEN custodian_id ELSE deputy_id END,custodian_id=me WHERE box_id=b.box_id;
 UPDATE erp_private.petty_cash_floats SET custodian_id=me WHERE box_id=b.box_id AND status='Active';
 RETURN 'Received';
END $$;
CREATE FUNCTION erp_private.petty_cash_box_review(p_count uuid,p_note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c erp_private.petty_cash_box_counts;b erp_private.petty_cash_boxes;me uuid:=(erp_private.actor()).staff_id;
BEGIN
 SELECT * INTO c FROM erp_private.petty_cash_box_counts WHERE count_id=p_count FOR UPDATE;
 IF NOT FOUND OR NOT erp_private.is_leader() OR erp_private.petty_cash_box_role(c.box_id) IS NULL THEN RAISE EXCEPTION 'A Manager or Partner looks into a cash difference' USING ERRCODE='42501'; END IF;
 SELECT * INTO b FROM erp_private.petty_cash_boxes WHERE box_id=c.box_id;
 IF me IN(c.counted_by,b.custodian_id) THEN RAISE EXCEPTION 'Somebody other than the custodian and the person who counted looks into the difference' USING ERRCODE='42501'; END IF;
 IF c.variance=0 OR c.reviewed_by IS NOT NULL THEN RAISE EXCEPTION 'This count has no open difference' USING ERRCODE='23514'; END IF;
 IF length(btrim(coalesce(p_note,'')))<10 THEN RAISE EXCEPTION 'Say what was found in at least 10 characters' USING ERRCODE='22023'; END IF;
 UPDATE erp_private.petty_cash_box_counts SET reviewed_by=me,reviewed_at=now(),review_note=btrim(p_note) WHERE count_id=p_count;
END $$;
CREATE FUNCTION erp_private.petty_cash_box_lock(p_box uuid,p_through date) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a record;b erp_private.petty_cash_boxes;c uuid;
BEGIN
 a:=erp_private.actor();b:=erp_private.petty_cash_box_use(p_box,ARRAY['Custodian','Leader']);
 IF a.category_code IS DISTINCT FROM 'PARTNER' OR a.staff_id=b.custodian_id THEN RAISE EXCEPTION 'A Partner who is not the custodian locks a period' USING ERRCODE='42501'; END IF;
 IF p_through>=erp_private.petty_cash_today() THEN RAISE EXCEPTION 'Lock a period that has ended' USING ERRCODE='23514'; END IF;
 IF p_through<=b.locked_through THEN RAISE EXCEPTION 'The box is already locked up to %',to_char(b.locked_through,'DD Mon YYYY') USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.firm_expenses e JOIN erp_private.petty_cash_floats f USING(float_id) WHERE f.box_id=p_box AND e.status='Submitted' AND e.expense_date<=p_through) THEN RAISE EXCEPTION 'Decide the payouts of this period first' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.petty_cash_box_counts x WHERE x.box_id=p_box AND x.variance<>0 AND x.reviewed_by IS NULL) THEN RAISE EXCEPTION 'A cash difference has not been looked into yet' USING ERRCODE='23514'; END IF;
 SELECT count_id INTO c FROM erp_private.petty_cash_box_counts WHERE box_id=p_box AND counted_on>=p_through ORDER BY counted_at DESC LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Count the cash first. The last count is before the end of this period.' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.petty_cash_box_locks(box_id,locked_through,balance,count_id,locked_by) VALUES(p_box,p_through,erp_private.petty_cash_box_cash(p_box),c,a.staff_id);
 UPDATE erp_private.petty_cash_boxes SET locked_through=p_through WHERE box_id=p_box;
END $$;
CREATE FUNCTION erp_private.petty_cash_box_close(p_box uuid,p_note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a record;f record;
BEGIN
 a:=erp_private.actor();PERFORM erp_private.petty_cash_box_use(p_box,ARRAY['Leader']);
 IF a.category_code IS DISTINCT FROM 'PARTNER' THEN RAISE EXCEPTION 'A Partner closes the cash box' USING ERRCODE='42501'; END IF;
 IF length(btrim(coalesce(p_note,'')))<10 THEN RAISE EXCEPTION 'Give the reason for closing in at least 10 characters' USING ERRCODE='22023'; END IF;
 UPDATE erp_private.petty_cash_boxes SET status='Closed',closed_by=a.staff_id,closed_at=now(),close_note=btrim(p_note) WHERE box_id=p_box;
 UPDATE erp_private.petty_cash_box_counts SET handover_status='Cancelled' WHERE box_id=p_box AND handover_status='Waiting';
 FOR f IN SELECT float_id FROM erp_private.petty_cash_floats WHERE box_id=p_box AND status='Active' LOOP PERFORM erp_private.petty_cash_close_float(f.float_id,p_note); END LOOP;
END $$;

-- What each firm owes another for costs the boxes paid, less what was paid back.
CREATE FUNCTION erp_private.petty_cash_between_firms() RETURNS TABLE(debtor_firm_id uuid,creditor_firm_id uuid,costs numeric,settled numeric,owed numeric) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH c AS (SELECT e.benefit_firm_id d,e.firm_id k,sum(e.amount) v FROM erp_private.firm_expenses e WHERE e.status='Approved' AND e.benefit_firm_id<>e.firm_id GROUP BY 1,2),
  s AS (SELECT x.debtor_firm_id d,x.creditor_firm_id k,sum(x.amount) v FROM erp_private.petty_cash_settlements x WHERE x.reversed_at IS NULL GROUP BY 1,2)
 SELECT d,k,coalesce(c.v,0),coalesce(s.v,0),coalesce(c.v,0)-coalesce(s.v,0) FROM c FULL JOIN s USING(d,k) WHERE erp_private.is_leader() AND (erp_private.firm_allowed(d) OR erp_private.firm_allowed(k))
$$;
CREATE FUNCTION erp_private.petty_cash_settle(p_request uuid,p_debtor uuid,p_creditor uuid,p_amount numeric,p_on date,p_reference text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a record;id uuid;due numeric;
BEGIN
 a:=erp_private.actor();
 IF a.category_code IS DISTINCT FROM 'PARTNER' OR NOT coalesce(erp_private.firm_allowed(p_debtor) AND erp_private.firm_allowed(p_creditor),false) THEN RAISE EXCEPTION 'A Partner of both firms records a settlement' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('petty-settle:'||p_debtor||p_creditor,0));
 SELECT settlement_id INTO id FROM erp_private.petty_cash_settlements WHERE request_id=p_request AND recorded_by=a.staff_id;IF FOUND THEN RETURN id; END IF;
 SELECT owed INTO due FROM erp_private.petty_cash_between_firms() WHERE debtor_firm_id=p_debtor AND creditor_firm_id=p_creditor;
 IF p_amount>coalesce(due,0) THEN RAISE EXCEPTION 'Only % is owed',to_char(coalesce(due,0),'FM999,999,990.00') USING ERRCODE='23514'; END IF;
 IF p_on>erp_private.petty_cash_today() THEN RAISE EXCEPTION 'The date cannot be in the future' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.petty_cash_settlements(request_id,debtor_firm_id,creditor_firm_id,amount,settled_on,reference,recorded_by) VALUES(p_request,p_debtor,p_creditor,p_amount,p_on,btrim(p_reference),a.staff_id) RETURNING settlement_id INTO id;RETURN id;
END $$;
CREATE FUNCTION erp_private.petty_cash_settle_reverse(p_settlement uuid,p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a record;s erp_private.petty_cash_settlements;
BEGIN
 a:=erp_private.actor();SELECT * INTO s FROM erp_private.petty_cash_settlements WHERE settlement_id=p_settlement FOR UPDATE;
 IF NOT FOUND OR a.category_code IS DISTINCT FROM 'PARTNER' OR NOT coalesce(erp_private.firm_allowed(s.debtor_firm_id) AND erp_private.firm_allowed(s.creditor_firm_id),false) THEN RAISE EXCEPTION 'This settlement is not available to you' USING ERRCODE='42501'; END IF;
 IF s.reversed_at IS NOT NULL THEN RAISE EXCEPTION 'This settlement is already reversed' USING ERRCODE='23514'; END IF;
 IF length(btrim(coalesce(p_reason,'')))<10 THEN RAISE EXCEPTION 'Give the reason in at least 10 characters' USING ERRCODE='22023'; END IF;
 UPDATE erp_private.petty_cash_settlements SET reversed_by=a.staff_id,reversed_at=now(),reverse_reason=btrim(p_reason) WHERE settlement_id=p_settlement;
END $$;

-- Everything the page shows about the boxes open to the person.
CREATE FUNCTION erp_private.petty_cash_box_list() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('box_id',b.box_id,'office',b.office,'status',b.status,'role',r.role,'custodian_id',b.custodian_id,'custodian_name',erp_private.staff_label(b.custodian_id),'deputy_id',b.deputy_id,'deputy_name',erp_private.staff_label(b.deputy_id),
  'locked_through',b.locked_through,'cash',erp_private.petty_cash_box_cash(b.box_id),
  'firms',(SELECT jsonb_agg(jsonb_build_object('firm_id',f.firm_id,'firm_code',f.firm_code,'float_id',s.float_id,'share',s.float_amount,'balance',erp_private.petty_cash_balance(s.float_id),'waiting',erp_private.petty_cash_waiting(s.float_id)) ORDER BY f.firm_code)
    FROM erp_private.petty_cash_box_firms x JOIN erp_private.firms f USING(firm_id) LEFT JOIN erp_private.petty_cash_floats s ON s.box_id=x.box_id AND s.firm_id=x.firm_id WHERE x.box_id=b.box_id),
  'counts',(SELECT coalesce(jsonb_agg(to_jsonb(k) ORDER BY k.counted_at DESC),'[]') FROM (SELECT c.count_id,c.kind,c.counted_on,c.counted_at,c.counted_amount,c.expected_amount,c.variance,c.note,c.counted_by,erp_private.staff_label(c.counted_by) counted_by_name,c.handed_to,erp_private.staff_label(c.handed_to) handed_to_name,c.handover_status,erp_private.staff_label(c.reviewed_by) reviewed_by_name,c.review_note
    FROM erp_private.petty_cash_box_counts c WHERE c.box_id=b.box_id ORDER BY c.counted_at DESC LIMIT 60) k)) ORDER BY b.status,b.office),'[]')
 FROM erp_private.petty_cash_boxes b CROSS JOIN LATERAL (SELECT erp_private.petty_cash_box_role(b.box_id) role) r WHERE r.role IS NOT NULL
$$;
CREATE FUNCTION erp_private.petty_cash_settlement_list() RETURNS SETOF erp_private.petty_cash_settlements LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT * FROM erp_private.petty_cash_settlements s WHERE erp_private.is_leader() AND (erp_private.firm_allowed(s.debtor_firm_id) OR erp_private.firm_allowed(s.creditor_firm_id)) ORDER BY s.recorded_at DESC LIMIT 100
$$;

DO $$DECLARE r record;BEGIN
 FOR r IN SELECT p.oid::regprocedure sig,p.prorettype='trigger'::regtype trig,p.proname FROM pg_proc p WHERE p.pronamespace='erp_private'::regnamespace AND (p.proname LIKE 'petty\_cash\_box\_%' OR p.proname LIKE 'petty\_cash\_settle%' OR p.proname LIKE 'petty\_cash\_voucher\_%' OR p.proname IN('petty_cash_holder','petty_cash_waiting','petty_cash_between_firms') OR p.proname='petty_cash_plan_pay' AND p.pronargs=6) LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',r.sig);
  IF NOT r.trig AND r.proname NOT IN('petty_cash_box_use','petty_cash_box_person','petty_cash_waiting','petty_cash_box_cash','petty_cash_box_role') THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO erp_api',r.sig); END IF;
 END LOOP;END $$;
