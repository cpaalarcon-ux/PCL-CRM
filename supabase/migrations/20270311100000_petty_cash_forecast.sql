-- Petty cash: what is expected to be paid in the next 7 days, and recurring budgets (29 Dec 2026).
-- Planning only. Nothing here changes a balance, a top-up or a ledger. Cash moves only when a cost is recorded and a Partner approves it, as before:
-- "Record the payment" on a planned item calls firm_expense_add, so every existing check (balance, custodian, firm, client) still applies.
-- Each row carries its own firm_id beside the float, so the rows still hold if one shared pool with firm balances is approved later.
-- A change never overwrites: it adds a new version that points to the one before (supersedes_id).

CREATE TABLE erp_private.petty_cash_budgets(
 budget_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL UNIQUE,
 series_id uuid NOT NULL REFERENCES erp_private.petty_cash_budgets(budget_id) ON DELETE RESTRICT,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 supersedes_id uuid REFERENCES erp_private.petty_cash_budgets(budget_id) ON DELETE RESTRICT,
 float_id uuid NOT NULL REFERENCES erp_private.petty_cash_floats(float_id) ON DELETE RESTRICT,
 firm_id uuid NOT NULL REFERENCES erp_private.firms(firm_id) ON DELETE RESTRICT,
 client_id uuid REFERENCES erp_private.clients(client_id) ON DELETE RESTRICT,
 category text NOT NULL CHECK(category IN('Transport','Government fees and searches','Stamp duty','Stationery and printing','Courier and postage','Communication','Meals and refreshments','Other')),
 description text NOT NULL CHECK(length(btrim(description)) BETWEEN 3 AND 200),
 payee text CHECK(length(payee)<=80),
 amount numeric(14,2) NOT NULL CHECK(amount>0),
 frequency text NOT NULL CHECK(frequency IN('Monthly','Quarterly','Annually')),
 first_due date NOT NULL, ends_on date, raised_through date,
 status text NOT NULL DEFAULT 'Waiting' CHECK(status IN('Waiting','Active','Paused','Ended','Rejected','Replaced')),
 change_reason text,
 prepared_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id) ON DELETE RESTRICT, prepared_at timestamptz NOT NULL DEFAULT now(),
 decided_by uuid REFERENCES erp_private.staff_members(staff_id) ON DELETE RESTRICT, decided_at timestamptz, decision_note text, override_reason text,
 state_by uuid REFERENCES erp_private.staff_members(staff_id) ON DELETE RESTRICT, state_at timestamptz, state_reason text,
 UNIQUE(series_id,version),
 CHECK(ends_on IS NULL OR ends_on>=first_due),
 CHECK((version=1)=(supersedes_id IS NULL)),
 CHECK(version=1 OR length(btrim(coalesce(change_reason,'')))>=10),
 CHECK(status NOT IN('Active','Paused','Replaced','Rejected') OR decided_by IS NOT NULL),
 CHECK(status<>'Rejected' OR length(btrim(coalesce(decision_note,'')))>=10),
 CHECK(decided_by IS NULL OR decided_by<>prepared_by OR length(btrim(coalesce(override_reason,'')))>=10));
CREATE UNIQUE INDEX petty_cash_budgets_one_waiting ON erp_private.petty_cash_budgets(series_id) WHERE status='Waiting';
CREATE UNIQUE INDEX petty_cash_budgets_one_live ON erp_private.petty_cash_budgets(series_id) WHERE status IN('Active','Paused');
CREATE INDEX petty_cash_budgets_float_idx ON erp_private.petty_cash_budgets(float_id);
CREATE INDEX petty_cash_budgets_firm_idx ON erp_private.petty_cash_budgets(firm_id);
CREATE INDEX petty_cash_budgets_client_idx ON erp_private.petty_cash_budgets(client_id);
CREATE INDEX petty_cash_budgets_supersedes_idx ON erp_private.petty_cash_budgets(supersedes_id);
CREATE INDEX petty_cash_budgets_prepared_idx ON erp_private.petty_cash_budgets(prepared_by);
CREATE INDEX petty_cash_budgets_decided_idx ON erp_private.petty_cash_budgets(decided_by);
CREATE INDEX petty_cash_budgets_state_idx ON erp_private.petty_cash_budgets(state_by);

-- One expected payment. Items raised from a budget carry its series and the date it fell due; created_by is empty when the daily run raised it.
CREATE TABLE erp_private.petty_cash_plans(
 plan_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 float_id uuid NOT NULL REFERENCES erp_private.petty_cash_floats(float_id) ON DELETE RESTRICT,
 firm_id uuid NOT NULL REFERENCES erp_private.firms(firm_id) ON DELETE RESTRICT,
 client_id uuid REFERENCES erp_private.clients(client_id) ON DELETE RESTRICT,
 category text NOT NULL CHECK(category IN('Transport','Government fees and searches','Stamp duty','Stationery and printing','Courier and postage','Communication','Meals and refreshments','Other')),
 description text NOT NULL CHECK(length(btrim(description)) BETWEEN 3 AND 200),
 payee text CHECK(length(payee)<=80),
 amount numeric(14,2) NOT NULL CHECK(amount>0), due_date date NOT NULL,
 series_id uuid REFERENCES erp_private.petty_cash_budgets(budget_id) ON DELETE RESTRICT, occurrence_date date,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 supersedes_id uuid REFERENCES erp_private.petty_cash_plans(plan_id) ON DELETE RESTRICT, change_reason text,
 status text NOT NULL DEFAULT 'Planned' CHECK(status IN('Planned','Requested','Skipped','Replaced')),
 expense_id uuid UNIQUE REFERENCES erp_private.firm_expenses(expense_id) ON DELETE RESTRICT,
 created_by uuid REFERENCES erp_private.staff_members(staff_id) ON DELETE RESTRICT, created_at timestamptz NOT NULL DEFAULT now(),
 handled_by uuid REFERENCES erp_private.staff_members(staff_id) ON DELETE RESTRICT, handled_at timestamptz, skip_reason text,
 CHECK((series_id IS NULL)=(occurrence_date IS NULL)),
 CHECK((version=1)=(supersedes_id IS NULL)),
 CHECK(version=1 OR length(btrim(coalesce(change_reason,'')))>=10),
 CHECK((status='Requested')=(expense_id IS NOT NULL)),
 CHECK(status<>'Skipped' OR length(btrim(coalesce(skip_reason,'')))>=10));
-- The same due date of a budget is raised once only.
CREATE UNIQUE INDEX petty_cash_plans_one_per_due ON erp_private.petty_cash_plans(series_id,occurrence_date) WHERE status<>'Replaced';
CREATE INDEX petty_cash_plans_open_idx ON erp_private.petty_cash_plans(float_id,due_date) WHERE status='Planned';
CREATE INDEX petty_cash_plans_float_idx ON erp_private.petty_cash_plans(float_id);
CREATE INDEX petty_cash_plans_firm_idx ON erp_private.petty_cash_plans(firm_id);
CREATE INDEX petty_cash_plans_client_idx ON erp_private.petty_cash_plans(client_id);
CREATE INDEX petty_cash_plans_supersedes_idx ON erp_private.petty_cash_plans(supersedes_id);
CREATE INDEX petty_cash_plans_created_idx ON erp_private.petty_cash_plans(created_by);
CREATE INDEX petty_cash_plans_handled_idx ON erp_private.petty_cash_plans(handled_by);

CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.petty_cash_budgets FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.petty_cash_plans FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.petty_cash_budgets FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('budget_id');
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.petty_cash_plans FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('plan_id');
-- What was planned is not edited. Only the state columns move.
CREATE FUNCTION erp_private.petty_cash_plan_frozen() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE free text[]:=ARRAY['status','expense_id','handled_by','handled_at','skip_reason','raised_through','decided_by','decided_at','decision_note','override_reason','state_by','state_at','state_reason'];
BEGIN
 IF to_jsonb(NEW)-free IS DISTINCT FROM to_jsonb(OLD)-free THEN RAISE EXCEPTION 'A planned item is not edited; a change adds a new version' USING ERRCODE='23514'; END IF;
 IF OLD.status IN('Replaced','Skipped','Rejected','Ended') THEN RAISE EXCEPTION 'This item is already %',lower(OLD.status) USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER petty_cash_plan_frozen BEFORE UPDATE ON erp_private.petty_cash_budgets FOR EACH ROW EXECUTE FUNCTION erp_private.petty_cash_plan_frozen();
CREATE TRIGGER petty_cash_plan_frozen BEFORE UPDATE ON erp_private.petty_cash_plans FOR EACH ROW EXECUTE FUNCTION erp_private.petty_cash_plan_frozen();

ALTER TABLE erp_private.petty_cash_budgets ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.petty_cash_budgets FORCE ROW LEVEL SECURITY;
ALTER TABLE erp_private.petty_cash_plans ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.petty_cash_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY petty_cash_budgets_read ON erp_private.petty_cash_budgets FOR SELECT TO erp_api USING(erp_private.firm_allowed(firm_id) AND erp_private.petty_cash_reader(float_id));
CREATE POLICY petty_cash_plans_read ON erp_private.petty_cash_plans FOR SELECT TO erp_api USING(erp_private.firm_allowed(firm_id) AND erp_private.petty_cash_reader(float_id));
GRANT SELECT ON erp_private.petty_cash_budgets,erp_private.petty_cash_plans TO erp_api;

CREATE FUNCTION erp_private.petty_cash_today() RETURNS date LANGUAGE sql STABLE SET search_path='' AS $$ SELECT (now() AT TIME ZONE 'Africa/Nairobi')::date $$;

-- The same people who record a cost on the float plan for it: its custodian, a person with the Finance right, a Manager or a Partner.
CREATE FUNCTION erp_private.petty_cash_planner(p_float uuid) RETURNS erp_private.petty_cash_floats LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f erp_private.petty_cash_floats;
BEGIN
 SELECT * INTO f FROM erp_private.petty_cash_floats WHERE float_id=p_float FOR UPDATE;
 IF NOT FOUND OR NOT coalesce(erp_private.firm_allowed(f.firm_id),false) OR NOT coalesce(erp_private.petty_cash_reader(p_float),false) THEN RAISE EXCEPTION 'This float is not available to you' USING ERRCODE='42501'; END IF;
 IF f.status<>'Active' THEN RAISE EXCEPTION 'The float is closed' USING ERRCODE='23514'; END IF;
 RETURN f;
END $$;

-- Put the budget's payments that fall due within 7 days into the list, once each. Dates count from the first due date, so 31 January is followed by
-- 28 February and then 31 March.
CREATE FUNCTION erp_private.petty_cash_budget_raise(p_budget uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b erp_private.petty_cash_budgets;step integer;n integer:=0;due date;last date;made integer:=0;got integer;
BEGIN
 SELECT * INTO b FROM erp_private.petty_cash_budgets WHERE budget_id=p_budget FOR UPDATE;
 IF NOT FOUND OR b.status<>'Active' THEN RETURN 0; END IF;
 step:=CASE b.frequency WHEN 'Monthly' THEN 1 WHEN 'Quarterly' THEN 3 ELSE 12 END;
 last:=least(erp_private.petty_cash_today()+7,coalesce(b.ends_on,'infinity'::date));
 LOOP
  due:=(b.first_due+make_interval(months=>step*n))::date;EXIT WHEN due>last;n:=n+1;
  CONTINUE WHEN due<=b.raised_through;
  INSERT INTO erp_private.petty_cash_plans(float_id,firm_id,client_id,category,description,payee,amount,due_date,series_id,occurrence_date)
   VALUES(b.float_id,b.firm_id,b.client_id,b.category,b.description,b.payee,b.amount,due,b.series_id,due) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS got=ROW_COUNT;made:=made+got;
 END LOOP;
 IF last>coalesce(b.raised_through,'-infinity'::date) THEN UPDATE erp_private.petty_cash_budgets SET raised_through=last WHERE budget_id=p_budget; END IF;
 RETURN made;
END $$;
-- Only budgets with something to raise are touched, so a quiet day writes nothing.
CREATE FUNCTION erp_private.petty_cash_raise_due() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b record;made integer:=0;
BEGIN
 FOR b IN SELECT x.budget_id FROM erp_private.petty_cash_budgets x WHERE x.status='Active' AND x.first_due<=erp_private.petty_cash_today()+7
   AND EXISTS(SELECT 1 FROM generate_series(0,1200) n CROSS JOIN LATERAL (SELECT (x.first_due+make_interval(months=>n*CASE x.frequency WHEN 'Monthly' THEN 1 WHEN 'Quarterly' THEN 3 ELSE 12 END))::date due) d
     WHERE d.due<=least(erp_private.petty_cash_today()+7,coalesce(x.ends_on,'infinity'::date)) AND d.due>coalesce(x.raised_through,'-infinity'::date)) ORDER BY x.budget_id LOOP
  made:=made+erp_private.petty_cash_budget_raise(b.budget_id);
 END LOOP;
 RETURN made;
END $$;

-- An expected payment in the next 7 days, or a recurring budget starting on any date in the next year. A budget waits for a Partner.
-- When the first payment of a new budget falls within 7 days it is also listed straight away, because the cash is needed whether or not it repeats.
CREATE FUNCTION erp_private.petty_cash_plan_add(p_request uuid,p_float uuid,p_client uuid,p_category text,p_description text,p_payee text,p_amount numeric,p_due date,p_frequency text,p_ends date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a record;f erp_private.petty_cash_floats;budget uuid;plan uuid;soon boolean;today date:=erp_private.petty_cash_today();who text:=nullif(btrim(coalesce(p_payee,'')),'');
BEGIN
 a:=erp_private.actor();f:=erp_private.petty_cash_planner(p_float);soon:=p_due<=today+7;
 IF p_due<today THEN RAISE EXCEPTION 'The expected date cannot be in the past' USING ERRCODE='23514'; END IF;
 IF p_frequency IS NULL AND NOT soon THEN RAISE EXCEPTION 'The expected date must be within the next 7 days' USING ERRCODE='23514'; END IF;
 IF p_due>today+366 THEN RAISE EXCEPTION 'The first payment must be within the next year' USING ERRCODE='23514'; END IF;
 IF p_client IS NOT NULL AND NOT coalesce(erp_private.client_allowed(p_client),false) THEN RAISE EXCEPTION 'This client is not available to you' USING ERRCODE='42501'; END IF;
 IF p_frequency IS NOT NULL THEN
  budget:=gen_random_uuid();
  INSERT INTO erp_private.petty_cash_budgets(budget_id,series_id,request_id,float_id,firm_id,client_id,category,description,payee,amount,frequency,first_due,ends_on,prepared_by)
   VALUES(budget,budget,p_request,p_float,f.firm_id,p_client,p_category,btrim(p_description),who,p_amount,p_frequency,p_due,p_ends,a.staff_id);
 END IF;
 IF soon THEN
  INSERT INTO erp_private.petty_cash_plans(request_id,float_id,firm_id,client_id,category,description,payee,amount,due_date,series_id,occurrence_date,created_by)
   VALUES(p_request,p_float,f.firm_id,p_client,p_category,btrim(p_description),who,p_amount,p_due,budget,CASE WHEN budget IS NOT NULL THEN p_due END,a.staff_id) RETURNING plan_id INTO plan;
 END IF;
 RETURN jsonb_build_object('plan_id',plan,'budget_id',budget);
END $$;

-- The planned item, locked, if this person may work on it and it is still open. The float is locked first, as everywhere else.
CREATE FUNCTION erp_private.petty_cash_plan_open(p_plan uuid) RETURNS erp_private.petty_cash_plans LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE x erp_private.petty_cash_plans;
BEGIN
 SELECT * INTO x FROM erp_private.petty_cash_plans WHERE plan_id=p_plan;
 IF NOT FOUND THEN RAISE EXCEPTION 'This item is not available to you' USING ERRCODE='42501'; END IF;
 PERFORM erp_private.petty_cash_planner(x.float_id);
 SELECT * INTO x FROM erp_private.petty_cash_plans WHERE plan_id=p_plan FOR UPDATE;
 IF x.status<>'Planned' THEN RAISE EXCEPTION 'This item was already dealt with. Refresh the page.' USING ERRCODE='23514'; END IF;
 RETURN x;
END $$;

CREATE FUNCTION erp_private.petty_cash_plan_change(p_request uuid,p_plan uuid,p_category text,p_description text,p_payee text,p_amount numeric,p_due date,p_reason text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE x erp_private.petty_cash_plans;me uuid:=(erp_private.actor()).staff_id;today date:=erp_private.petty_cash_today();made uuid;
BEGIN
 x:=erp_private.petty_cash_plan_open(p_plan);
 IF length(btrim(coalesce(p_reason,'')))<10 THEN RAISE EXCEPTION 'Give the reason for the change in at least 10 characters' USING ERRCODE='22023'; END IF;
 IF p_due<today OR p_due>today+7 THEN RAISE EXCEPTION 'The expected date must be within the next 7 days' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.petty_cash_plans SET status='Replaced',handled_by=me,handled_at=now() WHERE plan_id=x.plan_id;
 INSERT INTO erp_private.petty_cash_plans(request_id,float_id,firm_id,client_id,category,description,payee,amount,due_date,series_id,occurrence_date,version,supersedes_id,change_reason,created_by)
  VALUES(p_request,x.float_id,x.firm_id,x.client_id,p_category,btrim(p_description),nullif(btrim(coalesce(p_payee,'')),''),p_amount,p_due,x.series_id,x.occurrence_date,x.version+1,x.plan_id,btrim(p_reason),me) RETURNING plan_id INTO made;
 RETURN made;
END $$;

CREATE FUNCTION erp_private.petty_cash_plan_skip(p_plan uuid,p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE x erp_private.petty_cash_plans;
BEGIN
 x:=erp_private.petty_cash_plan_open(p_plan);
 IF length(btrim(coalesce(p_reason,'')))<10 THEN RAISE EXCEPTION 'Give the reason for skipping in at least 10 characters' USING ERRCODE='22023'; END IF;
 UPDATE erp_private.petty_cash_plans SET status='Skipped',skip_reason=btrim(p_reason),handled_by=(erp_private.actor()).staff_id,handled_at=now() WHERE plan_id=x.plan_id;
END $$;

-- Turn the item into a cost that waits for a Partner. firm_expense_add refuses an amount above the balance.
CREATE FUNCTION erp_private.petty_cash_plan_pay(p_request uuid,p_plan uuid,p_amount numeric,p_date date,p_billable boolean) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE x erp_private.petty_cash_plans;made uuid;
BEGIN
 x:=erp_private.petty_cash_plan_open(p_plan);
 made:=erp_private.firm_expense_add(p_request,x.firm_id,x.client_id,NULL,p_date,x.category,x.description||coalesce(' (paid to '||x.payee||')',''),p_amount,'Petty cash',x.float_id,NULL,p_billable);
 UPDATE erp_private.petty_cash_plans SET status='Requested',expense_id=made,handled_by=(erp_private.actor()).staff_id,handled_at=now() WHERE plan_id=x.plan_id;
 RETURN made;
END $$;
-- A rejected cost puts the item back in the list, to correct, record again or skip.
CREATE FUNCTION erp_private.petty_cash_plan_reopen() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 UPDATE erp_private.petty_cash_plans SET status='Planned',expense_id=NULL,handled_by=NULL,handled_at=NULL WHERE expense_id=NEW.expense_id;RETURN NULL;
END $$;
CREATE TRIGGER petty_cash_plan_reopen AFTER UPDATE OF status ON erp_private.firm_expenses FOR EACH ROW WHEN(NEW.status='Rejected' AND OLD.status<>'Rejected') EXECUTE FUNCTION erp_private.petty_cash_plan_reopen();

-- A new version of a budget. The present version runs on until a Partner approves the new one.
CREATE FUNCTION erp_private.petty_cash_budget_change(p_request uuid,p_budget uuid,p_category text,p_description text,p_payee text,p_amount numeric,p_frequency text,p_next date,p_ends date,p_reason text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b erp_private.petty_cash_budgets;made uuid;today date:=erp_private.petty_cash_today();
BEGIN
 SELECT * INTO b FROM erp_private.petty_cash_budgets WHERE budget_id=p_budget;
 IF NOT FOUND THEN RAISE EXCEPTION 'This budget is not available to you' USING ERRCODE='42501'; END IF;
 PERFORM erp_private.petty_cash_planner(b.float_id);
 SELECT * INTO b FROM erp_private.petty_cash_budgets WHERE budget_id=p_budget FOR UPDATE;
 IF b.status NOT IN('Active','Paused') THEN RAISE EXCEPTION 'Only an approved budget is changed' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.petty_cash_budgets w WHERE w.series_id=b.series_id AND w.status='Waiting') THEN RAISE EXCEPTION 'A change to this budget is already waiting for approval' USING ERRCODE='23514'; END IF;
 IF length(btrim(coalesce(p_reason,'')))<10 THEN RAISE EXCEPTION 'Give the reason for the change in at least 10 characters' USING ERRCODE='22023'; END IF;
 IF p_next<today OR p_next>today+366 THEN RAISE EXCEPTION 'The next payment must be from today to one year ahead' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.petty_cash_budgets(request_id,series_id,version,supersedes_id,float_id,firm_id,client_id,category,description,payee,amount,frequency,first_due,ends_on,change_reason,prepared_by)
  VALUES(p_request,b.series_id,(SELECT max(v.version)+1 FROM erp_private.petty_cash_budgets v WHERE v.series_id=b.series_id),b.budget_id,b.float_id,b.firm_id,b.client_id,p_category,btrim(p_description),nullif(btrim(coalesce(p_payee,'')),''),p_amount,p_frequency,p_next,p_ends,btrim(p_reason),(erp_private.actor()).staff_id) RETURNING budget_id INTO made;
 RETURN made;
END $$;

-- A Partner approves. In a partnership it is a different Partner from the one who prepared it; in a sole practice the Partner may approve their own
-- with a written reason, which is audited.
CREATE FUNCTION erp_private.petty_cash_budget_decide(p_budget uuid,p_decision text,p_note text,p_override text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a record;b erp_private.petty_cash_budgets;why text;note text:=nullif(btrim(coalesce(p_note,'')),'');
BEGIN
 a:=erp_private.actor();
 IF a.category_code IS DISTINCT FROM 'PARTNER' THEN RAISE EXCEPTION 'Only a Partner approves a petty cash budget' USING ERRCODE='42501'; END IF;
 SELECT * INTO b FROM erp_private.petty_cash_budgets WHERE budget_id=p_budget;
 IF NOT FOUND THEN RAISE EXCEPTION 'This budget is not available to you' USING ERRCODE='42501'; END IF;
 PERFORM erp_private.petty_cash_planner(b.float_id);
 SELECT * INTO b FROM erp_private.petty_cash_budgets WHERE budget_id=p_budget FOR UPDATE;
 IF b.status<>'Waiting' THEN RAISE EXCEPTION 'This budget was already decided. Refresh the page.' USING ERRCODE='23514'; END IF;
 IF p_decision NOT IN('Approve','Reject') THEN RAISE EXCEPTION 'Choose Approve or Reject' USING ERRCODE='22023'; END IF;
 IF b.prepared_by=a.staff_id AND NOT erp_private.sole_practice(b.firm_id) THEN RAISE EXCEPTION 'You prepared this budget. A different Partner decides it, unless the firm is declared a sole practice.' USING ERRCODE='42501'; END IF;
 why:=erp_private.petty_cash_self_check(b.prepared_by,p_override,'petty_cash_budgets',b.budget_id);
 IF p_decision='Reject' THEN
  IF coalesce(length(note),0)<10 THEN RAISE EXCEPTION 'Give the reason for rejecting in at least 10 characters' USING ERRCODE='22023'; END IF;
  UPDATE erp_private.petty_cash_budgets SET status='Rejected',decided_by=a.staff_id,decided_at=now(),decision_note=note,override_reason=why WHERE budget_id=b.budget_id;RETURN 'Rejected';
 END IF;
 IF b.version>1 THEN
  -- Payments the earlier version already listed for today or later give way to the new amounts. Overdue ones stay until someone deals with them.
  UPDATE erp_private.petty_cash_budgets SET status='Replaced' WHERE series_id=b.series_id AND status IN('Active','Paused');
  UPDATE erp_private.petty_cash_plans SET status='Replaced',handled_by=a.staff_id,handled_at=now() WHERE series_id=b.series_id AND status='Planned' AND occurrence_date>=least(b.first_due,erp_private.petty_cash_today());
 END IF;
 UPDATE erp_private.petty_cash_budgets SET status='Active',decided_by=a.staff_id,decided_at=now(),decision_note=note,override_reason=why WHERE budget_id=b.budget_id;
 PERFORM erp_private.petty_cash_budget_raise(b.budget_id);
 RETURN 'Active';
END $$;

-- Pause, resume, end or withdraw. Items already in the 7-day list stay there, to be paid or skipped one by one.
CREATE FUNCTION erp_private.petty_cash_budget_state(p_budget uuid,p_step text,p_reason text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b erp_private.petty_cash_budgets;me uuid:=(erp_private.actor()).staff_id;why text:=btrim(coalesce(p_reason,''));s text;
BEGIN
 SELECT * INTO b FROM erp_private.petty_cash_budgets WHERE budget_id=p_budget;
 IF NOT FOUND THEN RAISE EXCEPTION 'This budget is not available to you' USING ERRCODE='42501'; END IF;
 PERFORM erp_private.petty_cash_planner(b.float_id);
 SELECT * INTO b FROM erp_private.petty_cash_budgets WHERE budget_id=p_budget FOR UPDATE;
 IF length(why)<10 THEN RAISE EXCEPTION 'Give the reason in at least 10 characters' USING ERRCODE='22023'; END IF;
 s:=CASE WHEN p_step='Pause' AND b.status='Active' THEN 'Paused' WHEN p_step='Resume' AND b.status='Paused' THEN 'Active'
  WHEN p_step='End' AND b.status IN('Active','Paused') THEN 'Ended' WHEN p_step='Withdraw' AND b.status='Waiting' THEN 'Ended' END;
 IF s IS NULL THEN RAISE EXCEPTION 'That is not possible for this budget now. Refresh the page.' USING ERRCODE='23514'; END IF;
 -- Payments that fell due while the budget was paused are not listed afterwards.
 UPDATE erp_private.petty_cash_budgets SET status=s,state_by=me,state_at=now(),state_reason=why,
  raised_through=CASE WHEN p_step='Resume' THEN greatest(raised_through,erp_private.petty_cash_today()-1) ELSE raised_through END WHERE budget_id=b.budget_id;
 IF p_step='End' THEN UPDATE erp_private.petty_cash_budgets SET status='Ended',state_by=me,state_at=now(),state_reason=why WHERE series_id=b.series_id AND status='Waiting'; END IF;
 IF p_step='Resume' THEN PERFORM erp_private.petty_cash_budget_raise(b.budget_id); END IF;
 RETURN s;
END $$;

-- Closing a float ends its budgets and clears its list.
CREATE FUNCTION erp_private.petty_cash_float_closed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 UPDATE erp_private.petty_cash_budgets SET status='Ended',state_by=NEW.closed_by,state_at=now(),state_reason='The float was closed' WHERE float_id=NEW.float_id AND status IN('Waiting','Active','Paused');
 UPDATE erp_private.petty_cash_plans SET status='Skipped',skip_reason='The float was closed',handled_by=NEW.closed_by,handled_at=now() WHERE float_id=NEW.float_id AND status='Planned';
 RETURN NULL;
END $$;
CREATE TRIGGER petty_cash_float_closed AFTER UPDATE OF status ON erp_private.petty_cash_floats FOR EACH ROW WHEN(NEW.status='Closed' AND OLD.status<>'Closed') EXECUTE FUNCTION erp_private.petty_cash_float_closed();

REVOKE ALL ON FUNCTION erp_private.petty_cash_plan_frozen(),erp_private.petty_cash_today(),erp_private.petty_cash_planner(uuid),erp_private.petty_cash_budget_raise(uuid),erp_private.petty_cash_raise_due(),erp_private.petty_cash_plan_open(uuid),erp_private.petty_cash_plan_reopen(),erp_private.petty_cash_float_closed(),
 erp_private.petty_cash_plan_add(uuid,uuid,uuid,text,text,text,numeric,date,text,date),erp_private.petty_cash_plan_change(uuid,uuid,text,text,text,numeric,date,text),erp_private.petty_cash_plan_skip(uuid,text),erp_private.petty_cash_plan_pay(uuid,uuid,numeric,date,boolean),
 erp_private.petty_cash_budget_change(uuid,uuid,text,text,text,numeric,text,date,date,text),erp_private.petty_cash_budget_decide(uuid,text,text,text),erp_private.petty_cash_budget_state(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.petty_cash_plan_add(uuid,uuid,uuid,text,text,text,numeric,date,text,date),erp_private.petty_cash_plan_change(uuid,uuid,text,text,text,numeric,date,text),erp_private.petty_cash_plan_skip(uuid,text),erp_private.petty_cash_plan_pay(uuid,uuid,numeric,date,boolean),
 erp_private.petty_cash_budget_change(uuid,uuid,text,text,text,numeric,text,date,date,text),erp_private.petty_cash_budget_decide(uuid,text,text,text),erp_private.petty_cash_budget_state(uuid,text,text) TO erp_api;

-- Every day at 00:10 in Nairobi.
SELECT cron.schedule('pcl-petty-cash-budgets','10 21 * * *','select erp_private.petty_cash_raise_due();');
