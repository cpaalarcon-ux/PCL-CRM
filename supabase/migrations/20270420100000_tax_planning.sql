-- 2027 tax planning (release 4): the monthly tax plan of each client, the figures staff adjust, losses brought forward, what the client was told, and dated payment plans for
-- payroll deductions that were not paid in full. Nothing here posts a journal, files a return, sends a message or changes a client's record.
-- The figures staff enter for a year, each with its reason. The latest entry counts; earlier entries stay.
CREATE TABLE erp_private.tax_plan_inputs(
 input_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL REFERENCES erp_private.projects,ends_on date NOT NULL CHECK(ends_on>=date '2027-01-01'),
 annual_profit numeric(16,2),prior_tax numeric(16,2) CHECK(prior_tax>=0),adjustments numeric(16,2) NOT NULL DEFAULT 0,nonresident_interest numeric(16,2) NOT NULL DEFAULT 0 CHECK(nonresident_interest>=0),
 interest_exempt boolean NOT NULL DEFAULT false,related_party numeric(16,2) NOT NULL DEFAULT 0 CHECK(related_party>=0),agricultural boolean NOT NULL DEFAULT false,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 2000),entered_by uuid NOT NULL REFERENCES erp_private.staff_members,entered_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX tax_plan_input_project_idx ON erp_private.tax_plan_inputs(project_id,ends_on,entered_at);CREATE INDEX tax_plan_input_staff_idx ON erp_private.tax_plan_inputs(entered_by);
-- What is left of a tax loss at the start of the planned year, by the year it arose. It lowers the estimate only after a different Manager or Partner approves it.
CREATE TABLE erp_private.tax_plan_losses(
 loss_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL REFERENCES erp_private.projects,ends_on date NOT NULL CHECK(ends_on>=date '2027-01-01'),arose_on date NOT NULL,amount numeric(16,2) NOT NULL CHECK(amount>=0),
 source_of_income text NOT NULL CHECK(source_of_income IN('Business','Rent','Farming','Other')),evidence text NOT NULL CHECK(length(btrim(evidence)) BETWEEN 5 AND 1000),document_id uuid REFERENCES erp_private.documents,
 status text NOT NULL DEFAULT 'Waiting' CHECK(status IN('Waiting','Approved','Refused')),prepared_by uuid NOT NULL REFERENCES erp_private.staff_members,prepared_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 decided_by uuid REFERENCES erp_private.staff_members,decided_at timestamptz,decision_note text CHECK(length(btrim(decision_note)) BETWEEN 10 AND 1000),
 CHECK(arose_on<ends_on),CHECK((status<>'Waiting')=(decided_by IS NOT NULL AND decided_at IS NOT NULL AND decision_note IS NOT NULL)));
CREATE INDEX tax_plan_loss_project_idx ON erp_private.tax_plan_losses(project_id,ends_on,prepared_at);CREATE INDEX tax_plan_loss_document_idx ON erp_private.tax_plan_losses(document_id) WHERE document_id IS NOT NULL;
CREATE INDEX tax_plan_loss_prepared_idx ON erp_private.tax_plan_losses(prepared_by);CREATE INDEX tax_plan_loss_decided_idx ON erp_private.tax_plan_losses(decided_by) WHERE decided_by IS NOT NULL;
-- The plan of one month as it was prepared. A different Manager or Partner reviews it. The latest plan of a month counts.
CREATE TABLE erp_private.tax_plan_months(
 plan_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL REFERENCES erp_private.projects,ends_on date NOT NULL CHECK(ends_on>=date '2027-01-01'),month date NOT NULL CHECK(extract(day FROM month)=1 AND month>=date '2027-01-01'),
 figures jsonb NOT NULL CHECK(jsonb_typeof(figures)='object'),fingerprint text NOT NULL,compliant boolean NOT NULL,actions text CHECK(length(btrim(actions)) BETWEEN 5 AND 4000),
 status text NOT NULL DEFAULT 'Waiting' CHECK(status IN('Waiting','Reviewed','Returned')),prepared_by uuid NOT NULL REFERENCES erp_private.staff_members,prepared_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 decided_by uuid REFERENCES erp_private.staff_members,decided_at timestamptz,decision_note text CHECK(length(btrim(decision_note)) BETWEEN 10 AND 1000),
 CHECK(month<=ends_on),CHECK((status<>'Waiting')=(decided_by IS NOT NULL AND decided_at IS NOT NULL AND decision_note IS NOT NULL)));
CREATE INDEX tax_plan_month_project_idx ON erp_private.tax_plan_months(project_id,month,prepared_at);CREATE INDEX tax_plan_month_prepared_idx ON erp_private.tax_plan_months(prepared_by);CREATE INDEX tax_plan_month_decided_idx ON erp_private.tax_plan_months(decided_by) WHERE decided_by IS NOT NULL;
-- What the client was told from a reviewed plan, by whom and how. Staff send it themselves; Nexus sends nothing.
CREATE TABLE erp_private.tax_plan_client_notes(
 note_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),plan_id uuid NOT NULL REFERENCES erp_private.tax_plan_months,project_id uuid NOT NULL REFERENCES erp_private.projects,message text NOT NULL CHECK(length(btrim(message)) BETWEEN 20 AND 6000),
 told_on date NOT NULL,told_to text NOT NULL CHECK(length(btrim(told_to)) BETWEEN 2 AND 160),channel text NOT NULL CHECK(channel IN('Email','WhatsApp','Phone','Meeting','Letter')),recorded_by uuid NOT NULL REFERENCES erp_private.staff_members,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX tax_plan_note_plan_idx ON erp_private.tax_plan_client_notes(plan_id);CREATE INDEX tax_plan_note_project_idx ON erp_private.tax_plan_client_notes(project_id);CREATE INDEX tax_plan_note_staff_idx ON erp_private.tax_plan_client_notes(recorded_by);
-- From the 2027 months a payroll shortfall is paid, or a Partner approves its payment plan. The plan is these dated amounts; the payments made under it are recorded beside them.
CREATE TABLE erp_private.payroll_plan_lines(
 line_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),payment_id uuid NOT NULL REFERENCES erp_private.payroll_payments,project_id uuid NOT NULL REFERENCES erp_private.projects,due_on date NOT NULL,amount numeric(16,2) NOT NULL CHECK(amount>0),
 added_by uuid NOT NULL REFERENCES erp_private.staff_members,added_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(payment_id,due_on));
CREATE INDEX payroll_plan_line_project_idx ON erp_private.payroll_plan_lines(project_id);CREATE INDEX payroll_plan_line_staff_idx ON erp_private.payroll_plan_lines(added_by);
CREATE TABLE erp_private.payroll_plan_payments(
 plan_payment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),payment_id uuid NOT NULL REFERENCES erp_private.payroll_payments,project_id uuid NOT NULL REFERENCES erp_private.projects,paid_on date NOT NULL,amount numeric(16,2) NOT NULL CHECK(amount>0),
 reference text NOT NULL CHECK(length(btrim(reference)) BETWEEN 3 AND 300),document_id uuid REFERENCES erp_private.documents,added_by uuid NOT NULL REFERENCES erp_private.staff_members,added_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX payroll_plan_payment_idx ON erp_private.payroll_plan_payments(payment_id);CREATE INDEX payroll_plan_payment_project_idx ON erp_private.payroll_plan_payments(project_id);CREATE INDEX payroll_plan_payment_staff_idx ON erp_private.payroll_plan_payments(added_by);
CREATE INDEX payroll_plan_payment_document_idx ON erp_private.payroll_plan_payments(document_id) WHERE document_id IS NOT NULL;

CREATE FUNCTION erp_private.tax_plan_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); k erp_private.payroll_payments; t date:=(now() AT TIME ZONE 'Africa/Nairobi')::date; decided text[]:=ARRAY['status','decided_by','decided_at','decision_note'];
BEGIN
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER','SUPERVISOR','ASSISTANT') THEN RAISE EXCEPTION 'Accounting staff keep the tax plan.' USING ERRCODE='42501'; END IF;
 IF TG_OP='UPDATE' THEN
  IF TG_TABLE_NAME NOT IN('tax_plan_months','tax_plan_losses') THEN RAISE EXCEPTION 'This record is kept as it was written. Add a new one.' USING ERRCODE='23514'; END IF;
  IF OLD.status<>'Waiting' OR NEW.status='Waiting' OR (to_jsonb(NEW)-decided) IS DISTINCT FROM (to_jsonb(OLD)-decided) THEN RAISE EXCEPTION 'This record is not edited. Add a new one.' USING ERRCODE='23514'; END IF;
  IF a.category_code NOT IN('PARTNER','MANAGER') OR OLD.prepared_by=a.staff_id THEN RAISE EXCEPTION 'A Manager or Partner who did not prepare this decides on it.' USING ERRCODE='42501'; END IF;
  NEW.decided_by:=a.staff_id;NEW.decided_at:=clock_timestamp();RETURN NEW;
 END IF;
 IF TG_TABLE_NAME='tax_plan_inputs' THEN NEW.entered_by:=a.staff_id;NEW.entered_at:=clock_timestamp();
 ELSIF TG_TABLE_NAME IN('tax_plan_months','tax_plan_losses') THEN
  NEW.prepared_by:=a.staff_id;NEW.prepared_at:=clock_timestamp();NEW.status:='Waiting';NEW.decided_by:=NULL;NEW.decided_at:=NULL;NEW.decision_note:=NULL;
  IF TG_TABLE_NAME='tax_plan_months' THEN IF NEW.month>t THEN RAISE EXCEPTION 'This month has not started.' USING ERRCODE='23514'; END IF;
  ELSIF NEW.document_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=NEW.document_id AND d.project_id=NEW.project_id AND d.deleted_at IS NULL) THEN RAISE EXCEPTION 'The document belongs to another project.' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='tax_plan_client_notes' THEN
  IF NOT EXISTS(SELECT 1 FROM erp_private.tax_plan_months m WHERE m.plan_id=NEW.plan_id AND m.project_id=NEW.project_id AND m.status='Reviewed') THEN RAISE EXCEPTION 'The client is told after a Manager or Partner has reviewed the plan.' USING ERRCODE='23514'; END IF;
  IF NEW.told_on>t THEN RAISE EXCEPTION 'The client cannot have been told in the future.' USING ERRCODE='23514'; END IF;
  NEW.recorded_by:=a.staff_id;NEW.recorded_at:=clock_timestamp();
 ELSE
  SELECT * INTO k FROM erp_private.payroll_payments WHERE payment_id=NEW.payment_id FOR UPDATE;
  IF k.project_id IS DISTINCT FROM NEW.project_id OR k.month<date '2027-01-01' THEN RAISE EXCEPTION 'A payment plan is for a payroll month from January 2027.' USING ERRCODE='23514'; END IF;
  NEW.added_by:=a.staff_id;NEW.added_at:=clock_timestamp();
  IF TG_TABLE_NAME='payroll_plan_lines' THEN
   IF k.status<>'Waiting' THEN RAISE EXCEPTION 'The payment plan is added before the Partner decides. Record the shortfall again to change it.' USING ERRCODE='23514'; END IF;
   IF k.prepared_by<>a.staff_id THEN RAISE EXCEPTION 'The person who recorded the shortfall adds its payment plan.' USING ERRCODE='42501'; END IF;
   IF NEW.due_on<t THEN RAISE EXCEPTION 'A payment plan starts today or later.' USING ERRCODE='23514'; END IF;
  ELSE
   IF k.status<>'Approved' THEN RAISE EXCEPTION 'Payments are recorded against an approved payment plan.' USING ERRCODE='23514'; END IF;
   IF NEW.paid_on>t THEN RAISE EXCEPTION 'The payment cannot be dated in the future.' USING ERRCODE='23514'; END IF;
   IF NEW.amount+coalesce((SELECT sum(x.amount) FROM erp_private.payroll_plan_payments x WHERE x.payment_id=NEW.payment_id),0)>k.due-k.paid THEN RAISE EXCEPTION 'This is more than is still owed under the plan.' USING ERRCODE='23514'; END IF;
   IF NEW.document_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=NEW.document_id AND d.project_id=NEW.project_id AND d.deleted_at IS NULL) THEN RAISE EXCEPTION 'The payment proof belongs to another project.' USING ERRCODE='23514'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
-- A Partner approves the shortfall of a 2027 month only with a payment plan that covers all of it.
CREATE FUNCTION erp_private.payroll_plan_needed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF coalesce((SELECT sum(l.amount) FROM erp_private.payroll_plan_lines l WHERE l.payment_id=NEW.payment_id),0)<>NEW.due-NEW.paid THEN
  RAISE EXCEPTION 'From 2027 a shortfall needs a payment plan whose dated amounts add up to what is owed. Ask the preparer to record it again with the plan.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER b_plan_needed BEFORE UPDATE OF status ON erp_private.payroll_payments FOR EACH ROW WHEN(NEW.status='Approved' AND OLD.status='Waiting' AND NEW.month>=date '2027-01-01') EXECUTE FUNCTION erp_private.payroll_plan_needed();
DO $$ DECLARE t text;k text; BEGIN
 FOR t,k IN SELECT * FROM (VALUES('tax_plan_inputs','input_id'),('tax_plan_losses','loss_id'),('tax_plan_months','plan_id'),('tax_plan_client_notes','note_id'),('payroll_plan_lines','line_id'),('payroll_plan_payments','plan_payment_id')) v LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);EXECUTE format('GRANT SELECT,INSERT ON erp_private.%I TO erp_api',t);
  EXECUTE format('CREATE TRIGGER a_guard BEFORE INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.tax_plan_guard()',t);
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
  EXECUTE format('CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.log_change(%L)',t,k);
  EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id))',t||'_read',t);
  EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR INSERT TO erp_api WITH CHECK(erp_private.project_allowed(project_id))',t||'_add',t);
 END LOOP;
END $$;
GRANT UPDATE(status,decided_by,decided_at,decision_note) ON erp_private.tax_plan_losses,erp_private.tax_plan_months TO erp_api;
CREATE POLICY tax_plan_losses_decide ON erp_private.tax_plan_losses FOR UPDATE TO erp_api USING(erp_private.project_allowed(project_id)) WITH CHECK(erp_private.project_allowed(project_id));
CREATE POLICY tax_plan_months_decide ON erp_private.tax_plan_months FOR UPDATE TO erp_api USING(erp_private.project_allowed(project_id)) WITH CHECK(erp_private.project_allowed(project_id));
REVOKE ALL ON FUNCTION erp_private.tax_plan_guard() FROM PUBLIC,anon,authenticated,service_role;REVOKE ALL ON FUNCTION erp_private.payroll_plan_needed() FROM PUBLIC,anon,authenticated,service_role;
