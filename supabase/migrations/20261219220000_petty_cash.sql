-- Petty cash floats, client and firm costs, and top-ups (imprest). Register only: no journals are posted (the firm has no ledger here, and invoices post none).
-- A float has a fixed amount. Its balance is the float amount, less approved petty cash costs, plus approved top-ups. A top-up restores exactly what was spent
-- since the last top-up, so the balance returns to the float amount. A Partner approves each cost and each top-up.
-- Client-paid costs are recorded for the project but never touch a float. Billable costs paid by the firm are listed as unbilled until an invoice picks them up (next build).

CREATE TABLE erp_private.petty_cash_floats(
 float_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 firm_id uuid NOT NULL REFERENCES erp_private.firms(firm_id) ON DELETE RESTRICT,
 custodian_id uuid NOT NULL REFERENCES erp_private.staff_members(staff_id) ON DELETE RESTRICT,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 3 AND 80),
 float_amount numeric(14,2) NOT NULL CHECK(float_amount>0),
 status text NOT NULL DEFAULT 'Active' CHECK(status IN('Active','Closed')),
 funding_reference text NOT NULL CHECK(length(btrim(funding_reference))>=3),
 opened_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id) ON DELETE RESTRICT, opened_at timestamptz NOT NULL DEFAULT now(),
 closed_by uuid REFERENCES erp_private.staff_members(staff_id) ON DELETE RESTRICT, closed_at timestamptz, close_note text,
 CHECK((status='Active')=(closed_at IS NULL)));
CREATE UNIQUE INDEX petty_cash_floats_one_active ON erp_private.petty_cash_floats(firm_id,custodian_id) WHERE status='Active';
CREATE INDEX petty_cash_floats_custodian_idx ON erp_private.petty_cash_floats(custodian_id);
CREATE INDEX petty_cash_floats_opened_idx ON erp_private.petty_cash_floats(opened_by);
CREATE INDEX petty_cash_floats_closed_idx ON erp_private.petty_cash_floats(closed_by);

CREATE TABLE erp_private.petty_cash_topups(
 topup_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL UNIQUE,
 float_id uuid NOT NULL REFERENCES erp_private.petty_cash_floats(float_id) ON DELETE RESTRICT,
 firm_id uuid NOT NULL REFERENCES erp_private.firms(firm_id) ON DELETE RESTRICT,
 amount numeric(14,2) NOT NULL CHECK(amount>0),
 status text NOT NULL DEFAULT 'Requested' CHECK(status IN('Requested','Approved','Rejected')),
 requested_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id) ON DELETE RESTRICT, requested_at timestamptz NOT NULL DEFAULT now(),
 decided_by uuid REFERENCES erp_private.staff_members(staff_id) ON DELETE RESTRICT, decided_at timestamptz, decision_note text,
 funding_reference text, override_reason text,
 CHECK((status='Requested')=(decided_by IS NULL)),
 CHECK(status<>'Approved' OR length(btrim(COALESCE(funding_reference,'')))>=3),
 CHECK(status<>'Rejected' OR length(btrim(COALESCE(decision_note,'')))>=10));
CREATE UNIQUE INDEX petty_cash_topups_one_open ON erp_private.petty_cash_topups(float_id) WHERE status='Requested';
CREATE INDEX petty_cash_topups_firm_idx ON erp_private.petty_cash_topups(firm_id);
CREATE INDEX petty_cash_topups_requested_idx ON erp_private.petty_cash_topups(requested_by);
CREATE INDEX petty_cash_topups_decided_idx ON erp_private.petty_cash_topups(decided_by);

CREATE TABLE erp_private.firm_expenses(
 expense_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL UNIQUE,
 firm_id uuid NOT NULL REFERENCES erp_private.firms(firm_id) ON DELETE RESTRICT,
 client_id uuid REFERENCES erp_private.clients(client_id) ON DELETE RESTRICT,
 project_id uuid REFERENCES erp_private.projects(project_id) ON DELETE RESTRICT,
 expense_date date NOT NULL,
 category text NOT NULL CHECK(category IN('Transport','Government fees and searches','Stamp duty','Stationery and printing','Courier and postage','Communication','Meals and refreshments','Other')),
 description text NOT NULL CHECK(length(btrim(description)) BETWEEN 3 AND 300),
 amount numeric(14,2) NOT NULL CHECK(amount>0),
 payment_method text NOT NULL CHECK(payment_method IN('Petty cash','Bank transfer','Cheque','Client paid directly')),
 float_id uuid REFERENCES erp_private.petty_cash_floats(float_id) ON DELETE RESTRICT,
 payment_reference text,
 billable boolean NOT NULL DEFAULT false,
 status text NOT NULL DEFAULT 'Submitted' CHECK(status IN('Submitted','Approved','Rejected','Reversed')),
 prepared_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id) ON DELETE RESTRICT, prepared_at timestamptz NOT NULL DEFAULT now(),
 decided_by uuid REFERENCES erp_private.staff_members(staff_id) ON DELETE RESTRICT, decided_at timestamptz, decision_note text, override_reason text,
 topup_id uuid REFERENCES erp_private.petty_cash_topups(topup_id) ON DELETE RESTRICT,
 reversed_by uuid REFERENCES erp_private.staff_members(staff_id) ON DELETE RESTRICT, reversed_at timestamptz, reverse_reason text,
 CHECK((payment_method='Petty cash')=(float_id IS NOT NULL)),
 CHECK(payment_method NOT IN('Bank transfer','Cheque') OR length(btrim(COALESCE(payment_reference,'')))>=2),
 CHECK(payment_method<>'Client paid directly' OR billable=false),
 CHECK(billable=false OR client_id IS NOT NULL),
 CHECK(status='Submitted' OR decided_by IS NOT NULL),
 CHECK(status<>'Rejected' OR length(btrim(COALESCE(decision_note,'')))>=10),
 CHECK(status<>'Reversed' OR (reversed_by IS NOT NULL AND length(btrim(COALESCE(reverse_reason,'')))>=10)));
CREATE INDEX firm_expenses_firm_idx ON erp_private.firm_expenses(firm_id,expense_date);
CREATE INDEX firm_expenses_client_idx ON erp_private.firm_expenses(client_id);
CREATE INDEX firm_expenses_project_idx ON erp_private.firm_expenses(project_id);
CREATE INDEX firm_expenses_float_idx ON erp_private.firm_expenses(float_id);
CREATE INDEX firm_expenses_topup_idx ON erp_private.firm_expenses(topup_id);
CREATE INDEX firm_expenses_prepared_idx ON erp_private.firm_expenses(prepared_by);
CREATE INDEX firm_expenses_decided_idx ON erp_private.firm_expenses(decided_by);
CREATE INDEX firm_expenses_reversed_idx ON erp_private.firm_expenses(reversed_by);

CREATE TABLE erp_private.petty_cash_counts(
 count_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 float_id uuid NOT NULL REFERENCES erp_private.petty_cash_floats(float_id) ON DELETE RESTRICT,
 counted_on date NOT NULL, counted_amount numeric(14,2) NOT NULL CHECK(counted_amount>=0),
 book_balance numeric(14,2) NOT NULL, variance numeric(14,2) GENERATED ALWAYS AS (counted_amount-book_balance) STORED,
 note text, counted_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id) ON DELETE RESTRICT, counted_at timestamptz NOT NULL DEFAULT now(),
 CHECK(counted_amount=book_balance OR length(btrim(COALESCE(note,'')))>=10));
CREATE INDEX petty_cash_counts_float_idx ON erp_private.petty_cash_counts(float_id,counted_on);
CREATE INDEX petty_cash_counts_by_idx ON erp_private.petty_cash_counts(counted_by);

-- Nothing is deleted. Rows change only through the functions below.
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.petty_cash_floats FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.petty_cash_topups FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.firm_expenses FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.petty_cash_counts FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.petty_cash_floats FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('float_id');
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.petty_cash_topups FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('topup_id');
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.firm_expenses FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('expense_id');
CREATE TRIGGER change_audit AFTER INSERT ON erp_private.petty_cash_counts FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('count_id');

-- Once decided, the content of a cost cannot change. Only the decision, top-up link and reversal columns move.
CREATE OR REPLACE FUNCTION erp_private.firm_expense_frozen() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
 IF (NEW.request_id,NEW.firm_id,NEW.client_id,NEW.project_id,NEW.expense_date,NEW.category,NEW.description,NEW.amount,NEW.payment_method,NEW.float_id,NEW.payment_reference,NEW.billable,NEW.prepared_by)
    IS DISTINCT FROM (OLD.request_id,OLD.firm_id,OLD.client_id,OLD.project_id,OLD.expense_date,OLD.category,OLD.description,OLD.amount,OLD.payment_method,OLD.float_id,OLD.payment_reference,OLD.billable,OLD.prepared_by)
 THEN RAISE EXCEPTION 'A recorded cost is not edited; reverse it with a reason and enter it again' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER firm_expense_frozen BEFORE UPDATE ON erp_private.firm_expenses FOR EACH ROW EXECUTE FUNCTION erp_private.firm_expense_frozen();

-- Float balance: float amount, less approved and not-reversed petty cash costs, plus approved top-ups.
CREATE OR REPLACE FUNCTION erp_private.petty_cash_balance(p_float uuid) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT round(f.float_amount
  -COALESCE((SELECT sum(e.amount) FROM erp_private.firm_expenses e WHERE e.float_id=f.float_id AND e.status='Approved'),0)
  +COALESCE((SELECT sum(t.amount) FROM erp_private.petty_cash_topups t WHERE t.float_id=f.float_id AND t.status='Approved'),0),2)
 FROM erp_private.petty_cash_floats f WHERE f.float_id=p_float $$;
-- Approved costs not yet covered by a top-up: what a top-up would restore.
CREATE OR REPLACE FUNCTION erp_private.petty_cash_unreplenished(p_float uuid) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT COALESCE(sum(e.amount),0) FROM erp_private.firm_expenses e WHERE e.float_id=p_float AND e.status='Approved' AND e.topup_id IS NULL $$;

CREATE OR REPLACE FUNCTION erp_private.petty_cash_reader(p_float uuid DEFAULT NULL) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT erp_private.is_leader() OR erp_private.has_capability('FINANCE')
  OR (p_float IS NOT NULL AND EXISTS(SELECT 1 FROM erp_private.petty_cash_floats f WHERE f.float_id=p_float AND f.custodian_id=(erp_private.actor()).staff_id)) $$;

ALTER TABLE erp_private.petty_cash_floats ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.petty_cash_floats FORCE ROW LEVEL SECURITY;
ALTER TABLE erp_private.petty_cash_topups ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.petty_cash_topups FORCE ROW LEVEL SECURITY;
ALTER TABLE erp_private.firm_expenses ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.firm_expenses FORCE ROW LEVEL SECURITY;
ALTER TABLE erp_private.petty_cash_counts ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.petty_cash_counts FORCE ROW LEVEL SECURITY;
CREATE POLICY petty_cash_floats_read ON erp_private.petty_cash_floats FOR SELECT TO erp_api USING(erp_private.firm_allowed(firm_id) AND erp_private.petty_cash_reader(float_id));
CREATE POLICY petty_cash_topups_read ON erp_private.petty_cash_topups FOR SELECT TO erp_api USING(erp_private.firm_allowed(firm_id) AND erp_private.petty_cash_reader(float_id));
CREATE POLICY firm_expenses_read ON erp_private.firm_expenses FOR SELECT TO erp_api USING(erp_private.firm_allowed(firm_id) AND (erp_private.is_leader() OR erp_private.has_capability('FINANCE') OR prepared_by=(erp_private.actor()).staff_id OR (float_id IS NOT NULL AND erp_private.petty_cash_reader(float_id))));
CREATE POLICY petty_cash_counts_read ON erp_private.petty_cash_counts FOR SELECT TO erp_api USING(erp_private.petty_cash_reader(float_id));
GRANT SELECT ON erp_private.petty_cash_floats,erp_private.petty_cash_topups,erp_private.firm_expenses,erp_private.petty_cash_counts TO erp_api;

-- Approval in billing is a Partner decision. A Partner may approve their own entry only with a written reason (10+ characters), which is audited
-- (a sole Partner has no one else to ask). A Manager prepares and records but does not approve.
CREATE OR REPLACE FUNCTION erp_private.petty_cash_self_check(p_maker uuid,p_override text,p_table text,p_key uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a record;why text:=btrim(COALESCE(p_override,''));
BEGIN
 a:=erp_private.actor();
 IF a.category_code<>'PARTNER' THEN RAISE EXCEPTION 'Only a Partner approves petty cash' USING ERRCODE='42501'; END IF;
 IF p_maker<>a.staff_id THEN RETURN NULL; END IF;
 IF length(why)<10 THEN RAISE EXCEPTION 'You prepared this yourself. Another Partner approves it, or a sole Partner gives a written reason of at least 10 characters.' USING ERRCODE='42501'; END IF;
 INSERT INTO erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) VALUES(a.auth_user_id,current_user,p_table,'PETTY_CASH_SELF_REVIEW_OVERRIDE',p_key,jsonb_build_object('reason',why));
 RETURN why;
END $$;

CREATE OR REPLACE FUNCTION erp_private.petty_cash_open_float(p_firm uuid,p_custodian uuid,p_name text,p_amount numeric,p_funding text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a record;id uuid;
BEGIN
 a:=erp_private.actor();
 IF NOT erp_private.is_leader() OR NOT erp_private.firm_allowed(p_firm) THEN RAISE EXCEPTION 'Only a Manager or Partner of this firm opens a petty cash float' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM erp_private.staff_members s WHERE s.staff_id=p_custodian AND s.access_status='Active') THEN RAISE EXCEPTION 'Choose an active member of staff as custodian' USING ERRCODE='22023'; END IF;
 INSERT INTO erp_private.petty_cash_floats(firm_id,custodian_id,name,float_amount,funding_reference,opened_by) VALUES(p_firm,p_custodian,btrim(p_name),p_amount,btrim(p_funding),a.staff_id) RETURNING float_id INTO id;
 RETURN id;
END $$;

CREATE OR REPLACE FUNCTION erp_private.petty_cash_close_float(p_float uuid,p_note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a record;f record;
BEGIN
 a:=erp_private.actor();SELECT * INTO f FROM erp_private.petty_cash_floats WHERE float_id=p_float FOR UPDATE;
 IF NOT FOUND OR NOT erp_private.is_leader() OR NOT erp_private.firm_allowed(f.firm_id) THEN RAISE EXCEPTION 'This float is not available to you' USING ERRCODE='42501'; END IF;
 IF f.status<>'Active' THEN RAISE EXCEPTION 'This float is already closed' USING ERRCODE='23514'; END IF;
 IF length(btrim(COALESCE(p_note,'')))<10 THEN RAISE EXCEPTION 'Give the reason for closing in at least 10 characters' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.firm_expenses WHERE float_id=p_float AND status='Submitted') OR EXISTS(SELECT 1 FROM erp_private.petty_cash_topups WHERE float_id=p_float AND status='Requested') THEN RAISE EXCEPTION 'Decide the waiting costs and top-up first' USING ERRCODE='23514'; END IF;
 IF erp_private.petty_cash_unreplenished(p_float)>0 THEN RAISE EXCEPTION 'Replenish the float before closing it, so every approved cost is covered' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.petty_cash_floats SET status='Closed',closed_by=a.staff_id,closed_at=now(),close_note=btrim(p_note) WHERE float_id=p_float;
END $$;

-- Record a cost. It waits for approval. A petty cash cost may not be more than the float balance now.
CREATE OR REPLACE FUNCTION erp_private.firm_expense_add(p_request uuid,p_firm uuid,p_client uuid,p_project uuid,p_date date,p_category text,p_description text,p_amount numeric,p_method text,p_float uuid,p_reference text,p_billable boolean) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a record;f record;id uuid;
BEGIN
 a:=erp_private.actor();
 IF NOT erp_private.firm_allowed(p_firm) THEN RAISE EXCEPTION 'This firm is not available to you' USING ERRCODE='42501'; END IF;
 IF p_date>(now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'The date cannot be in the future' USING ERRCODE='23514'; END IF;
 IF p_client IS NOT NULL AND NOT erp_private.client_allowed(p_client) THEN RAISE EXCEPTION 'This client is not available to you' USING ERRCODE='42501'; END IF;
 IF p_project IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.projects pr WHERE pr.project_id=p_project AND pr.client_id=p_client) THEN RAISE EXCEPTION 'That project does not belong to the client' USING ERRCODE='23514'; END IF;
 IF p_method='Petty cash' THEN
  SELECT * INTO f FROM erp_private.petty_cash_floats WHERE float_id=p_float;
  IF NOT FOUND OR f.firm_id<>p_firm OR f.status<>'Active' THEN RAISE EXCEPTION 'Choose an active petty cash float of this firm' USING ERRCODE='23514'; END IF;
  IF NOT (erp_private.is_leader() OR erp_private.has_capability('FINANCE') OR f.custodian_id=a.staff_id) THEN RAISE EXCEPTION 'Only the custodian, a person with the Finance right, a Manager or a Partner records a cost on this float' USING ERRCODE='42501'; END IF;
  IF p_amount>erp_private.petty_cash_balance(p_float) THEN RAISE EXCEPTION 'Insufficient petty cash. Balance is %',erp_private.petty_cash_balance(p_float) USING ERRCODE='23514'; END IF;
 ELSIF NOT (erp_private.is_leader() OR erp_private.has_capability('FINANCE')) THEN RAISE EXCEPTION 'This needs the Finance right' USING ERRCODE='42501';
 END IF;
 INSERT INTO erp_private.firm_expenses(request_id,firm_id,client_id,project_id,expense_date,category,description,amount,payment_method,float_id,payment_reference,billable,prepared_by)
  VALUES(p_request,p_firm,p_client,p_project,p_date,p_category,btrim(p_description),p_amount,p_method,CASE WHEN p_method='Petty cash' THEN p_float END,NULLIF(btrim(COALESCE(p_reference,'')),''),COALESCE(p_billable,false),a.staff_id) RETURNING expense_id INTO id;
 RETURN id;
END $$;

CREATE OR REPLACE FUNCTION erp_private.firm_expense_decide(p_expense uuid,p_decision text,p_note text,p_override text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a record;e record;why text;
BEGIN
 a:=erp_private.actor();
 IF a.category_code<>'PARTNER' THEN RAISE EXCEPTION 'Only a Partner approves petty cash' USING ERRCODE='42501'; END IF;
 SELECT * INTO e FROM erp_private.firm_expenses WHERE expense_id=p_expense FOR UPDATE;
 IF NOT FOUND OR NOT erp_private.firm_allowed(e.firm_id) THEN RAISE EXCEPTION 'This cost is not available to you' USING ERRCODE='42501'; END IF;
 IF e.status<>'Submitted' THEN RAISE EXCEPTION 'This cost is already %',lower(e.status) USING ERRCODE='23514'; END IF;
 why:=erp_private.petty_cash_self_check(e.prepared_by,p_override,'firm_expenses',e.expense_id);
 IF p_decision='Reject' THEN
  IF length(btrim(COALESCE(p_note,'')))<10 THEN RAISE EXCEPTION 'Give the reason for rejecting in at least 10 characters' USING ERRCODE='22023'; END IF;
  UPDATE erp_private.firm_expenses SET status='Rejected',decided_by=a.staff_id,decided_at=now(),decision_note=btrim(p_note),override_reason=why WHERE expense_id=e.expense_id;RETURN 'Rejected';
 ELSIF p_decision<>'Approve' THEN RAISE EXCEPTION 'Choose Approve or Reject' USING ERRCODE='22023'; END IF;
 IF e.payment_method='Petty cash' THEN
  IF NOT EXISTS(SELECT 1 FROM erp_private.petty_cash_floats f WHERE f.float_id=e.float_id AND f.status='Active') THEN RAISE EXCEPTION 'The float is closed' USING ERRCODE='23514'; END IF;
  IF e.amount>erp_private.petty_cash_balance(e.float_id) THEN RAISE EXCEPTION 'Insufficient petty cash. Balance is %',erp_private.petty_cash_balance(e.float_id) USING ERRCODE='23514'; END IF;
 END IF;
 UPDATE erp_private.firm_expenses SET status='Approved',decided_by=a.staff_id,decided_at=now(),decision_note=NULLIF(btrim(COALESCE(p_note,'')),''),override_reason=why WHERE expense_id=e.expense_id;
 RETURN 'Approved';
END $$;

-- Reverse an approved cost with a reason. A cost already covered by a top-up cannot be reversed; correct it in the next cash count instead.
CREATE OR REPLACE FUNCTION erp_private.firm_expense_reverse(p_expense uuid,p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a record;e record;
BEGIN
 a:=erp_private.actor();SELECT * INTO e FROM erp_private.firm_expenses WHERE expense_id=p_expense FOR UPDATE;
 IF NOT FOUND OR NOT erp_private.firm_allowed(e.firm_id) OR NOT erp_private.is_leader() THEN RAISE EXCEPTION 'Only a Manager or Partner of this firm reverses a cost' USING ERRCODE='42501'; END IF;
 IF e.status<>'Approved' THEN RAISE EXCEPTION 'Only an approved cost is reversed' USING ERRCODE='23514'; END IF;
 IF e.topup_id IS NOT NULL THEN RAISE EXCEPTION 'This cost is already covered by a top-up and cannot be reversed' USING ERRCODE='23514'; END IF;
 IF length(btrim(COALESCE(p_reason,'')))<10 THEN RAISE EXCEPTION 'Give the reason in at least 10 characters' USING ERRCODE='22023'; END IF;
 UPDATE erp_private.firm_expenses SET status='Reversed',reversed_by=a.staff_id,reversed_at=now(),reverse_reason=btrim(p_reason) WHERE expense_id=e.expense_id;
END $$;

-- Ask for a top-up: the amount is exactly the approved costs not yet covered. Those costs are tied to the request, so they cannot be claimed twice.
CREATE OR REPLACE FUNCTION erp_private.petty_cash_topup_request(p_request uuid,p_float uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a record;f record;due numeric;id uuid;
BEGIN
 a:=erp_private.actor();SELECT * INTO f FROM erp_private.petty_cash_floats WHERE float_id=p_float FOR UPDATE;
 IF NOT FOUND OR NOT erp_private.firm_allowed(f.firm_id) OR NOT erp_private.petty_cash_reader(p_float) THEN RAISE EXCEPTION 'This float is not available to you' USING ERRCODE='42501'; END IF;
 IF f.status<>'Active' THEN RAISE EXCEPTION 'The float is closed' USING ERRCODE='23514'; END IF;
 due:=erp_private.petty_cash_unreplenished(p_float);
 IF due<=0 THEN RAISE EXCEPTION 'Nothing to replenish: no approved cost is waiting for a top-up' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.petty_cash_topups(request_id,float_id,firm_id,amount,requested_by) VALUES(p_request,p_float,f.firm_id,due,a.staff_id) RETURNING topup_id INTO id;
 UPDATE erp_private.firm_expenses SET topup_id=id WHERE float_id=p_float AND status='Approved' AND topup_id IS NULL;
 RETURN id;
END $$;

CREATE OR REPLACE FUNCTION erp_private.petty_cash_topup_decide(p_topup uuid,p_decision text,p_funding text,p_note text,p_override text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a record;t record;why text;
BEGIN
 a:=erp_private.actor();
 IF a.category_code<>'PARTNER' THEN RAISE EXCEPTION 'Only a Partner approves petty cash' USING ERRCODE='42501'; END IF;
 SELECT * INTO t FROM erp_private.petty_cash_topups WHERE topup_id=p_topup FOR UPDATE;
 IF NOT FOUND OR NOT erp_private.firm_allowed(t.firm_id) THEN RAISE EXCEPTION 'This top-up is not available to you' USING ERRCODE='42501'; END IF;
 IF t.status<>'Requested' THEN RAISE EXCEPTION 'This top-up is already %',lower(t.status) USING ERRCODE='23514'; END IF;
 why:=erp_private.petty_cash_self_check(t.requested_by,p_override,'petty_cash_topups',t.topup_id);
 IF p_decision='Reject' THEN
  IF length(btrim(COALESCE(p_note,'')))<10 THEN RAISE EXCEPTION 'Give the reason for rejecting in at least 10 characters' USING ERRCODE='22023'; END IF;
  UPDATE erp_private.firm_expenses SET topup_id=NULL WHERE topup_id=t.topup_id;
  UPDATE erp_private.petty_cash_topups SET status='Rejected',decided_by=a.staff_id,decided_at=now(),decision_note=btrim(p_note),override_reason=why WHERE topup_id=t.topup_id;RETURN 'Rejected';
 ELSIF p_decision<>'Approve' THEN RAISE EXCEPTION 'Choose Approve or Reject' USING ERRCODE='22023'; END IF;
 IF length(btrim(COALESCE(p_funding,'')))<3 THEN RAISE EXCEPTION 'Enter the bank or cheque reference the money was drawn with' USING ERRCODE='22023'; END IF;
 UPDATE erp_private.petty_cash_topups SET status='Approved',decided_by=a.staff_id,decided_at=now(),funding_reference=btrim(p_funding),decision_note=NULLIF(btrim(COALESCE(p_note,'')),''),override_reason=why WHERE topup_id=t.topup_id;
 RETURN 'Approved';
END $$;

-- Cash count: what is physically in the box against the book balance. A difference needs an explanation.
CREATE OR REPLACE FUNCTION erp_private.petty_cash_count_add(p_float uuid,p_counted numeric,p_note text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a record;f record;id uuid;
BEGIN
 a:=erp_private.actor();SELECT * INTO f FROM erp_private.petty_cash_floats WHERE float_id=p_float;
 IF NOT FOUND OR NOT erp_private.firm_allowed(f.firm_id) OR NOT erp_private.petty_cash_reader(p_float) THEN RAISE EXCEPTION 'This float is not available to you' USING ERRCODE='42501'; END IF;
 INSERT INTO erp_private.petty_cash_counts(float_id,counted_on,counted_amount,book_balance,note,counted_by) VALUES(p_float,(now() AT TIME ZONE 'Africa/Nairobi')::date,p_counted,erp_private.petty_cash_balance(p_float),NULLIF(btrim(COALESCE(p_note,'')),''),a.staff_id) RETURNING count_id INTO id;
 RETURN id;
END $$;

REVOKE EXECUTE ON FUNCTION erp_private.petty_cash_open_float(uuid,uuid,text,numeric,text),erp_private.petty_cash_close_float(uuid,text),erp_private.firm_expense_add(uuid,uuid,uuid,uuid,date,text,text,numeric,text,uuid,text,boolean),erp_private.firm_expense_decide(uuid,text,text,text),erp_private.firm_expense_reverse(uuid,text),erp_private.petty_cash_topup_request(uuid,uuid),erp_private.petty_cash_topup_decide(uuid,text,text,text,text),erp_private.petty_cash_count_add(uuid,numeric,text),erp_private.petty_cash_balance(uuid),erp_private.petty_cash_unreplenished(uuid),erp_private.petty_cash_reader(uuid),erp_private.petty_cash_self_check(uuid,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.petty_cash_open_float(uuid,uuid,text,numeric,text),erp_private.petty_cash_close_float(uuid,text),erp_private.firm_expense_add(uuid,uuid,uuid,uuid,date,text,text,numeric,text,uuid,text,boolean),erp_private.firm_expense_decide(uuid,text,text,text),erp_private.firm_expense_reverse(uuid,text),erp_private.petty_cash_topup_request(uuid,uuid),erp_private.petty_cash_topup_decide(uuid,text,text,text,text),erp_private.petty_cash_count_add(uuid,numeric,text),erp_private.petty_cash_balance(uuid),erp_private.petty_cash_unreplenished(uuid),erp_private.petty_cash_reader(uuid) TO erp_api;
