-- Before filing (release 2, 2026 returns): the register of legal grounds gains its return row and dates, a draft annual return can be changed by the team until the client
-- accepts it in writing, and the checks made before a return is filed are written down. Nothing here posts, files or changes a client's record.
ALTER TABLE erp_private.non_etims_bases ADD COLUMN it2c_row text CHECK(it2c_row ~ '^[0-9]{1,2}(\.[0-9]{1,2}){1,2}$'),ADD COLUMN effective_from date,ADD COLUMN effective_to date,
 ADD COLUMN notice_reference text CHECK(length(btrim(notice_reference)) BETWEEN 5 AND 300),ADD CONSTRAINT non_etims_basis_dates CHECK(effective_to IS NULL OR effective_from IS NULL OR effective_to>=effective_from);
-- The row of KRA's company return (IT2C) each ground belongs to, from KRA's guide. A Partner or named Tax Lead still checks and approves every ground.
UPDATE erp_private.non_etims_bases b SET it2c_row=v.r FROM (VALUES('NE-PAYROLL','6.5'),('NE-BANKCHG','7.2'),('NE-INTEREST','7.1'),('NE-IMPORT','2.2.2'),('NE-TICKET','5.2'),('NE-FIFEE','7.2')) v(c,r) WHERE b.basis_code=v.c AND b.status='Testing' AND b.it2c_row IS NULL;
CREATE OR REPLACE FUNCTION erp_private.non_etims_basis_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'erp_private', 'pg_temp'
AS $function$
BEGIN
 NEW.updated_at:=now();
 IF NEW.basis_code IS DISTINCT FROM OLD.basis_code THEN RAISE EXCEPTION 'A basis code cannot change.' USING ERRCODE='42501'; END IF;
 IF OLD.status='Retired' THEN RAISE EXCEPTION 'A retired basis cannot be changed.' USING ERRCODE='42501'; END IF;
 IF OLD.status='Active' AND NEW.status='Testing' THEN RAISE EXCEPTION 'An approved basis cannot go back to testing. Retire it and add a new one.' USING ERRCODE='42501'; END IF;
 IF OLD.status='Active' AND NEW.status='Active' AND (NEW.label IS DISTINCT FROM OLD.label OR NEW.legal_category IS DISTINCT FROM OLD.legal_category OR NEW.legal_reference IS DISTINCT FROM OLD.legal_reference OR (NEW.it2c_row,NEW.effective_from,NEW.effective_to,NEW.notice_reference) IS DISTINCT FROM (OLD.it2c_row,OLD.effective_from,OLD.effective_to,OLD.notice_reference)) THEN
  RAISE EXCEPTION 'An approved basis cannot be edited. Retire it and add a new one.' USING ERRCODE='42501';
 END IF;
 IF OLD.status='Testing' AND NEW.status='Active' AND NOT ((erp_private.actor()).category_code='PARTNER' OR erp_private.tax_rules_approver()) THEN RAISE EXCEPTION 'A Partner or a named Tax Lead approves a legal ground.' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $function$;

CREATE TABLE erp_private.client_margin_ranges(
 range_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),client_id uuid NOT NULL REFERENCES erp_private.clients,low numeric(5,2) NOT NULL CHECK(low BETWEEN -100 AND 100),high numeric(5,2) NOT NULL CHECK(high BETWEEN -100 AND 100),
 basis text NOT NULL CHECK(length(btrim(basis)) BETWEEN 10 AND 1000),effective_from date NOT NULL,set_by uuid NOT NULL REFERENCES erp_private.staff_members,set_at timestamptz NOT NULL DEFAULT clock_timestamp(),CHECK(high>=low));
COMMENT ON TABLE erp_private.client_margin_ranges IS 'Expected gross margin of a client. A warning only: it never decides which sales or purchases are filed and never becomes stock or work in progress.';
CREATE INDEX client_margin_client_idx ON erp_private.client_margin_ranges(client_id,effective_from);CREATE INDEX client_margin_set_idx ON erp_private.client_margin_ranges(set_by);
CREATE TABLE erp_private.prefiling_notes(
 note_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL REFERENCES erp_private.projects,ends_on date NOT NULL,item text NOT NULL CHECK(item IN('return','missing','codes','etims','sales','stock','margin','payroll','client')),
 note text NOT NULL CHECK(length(btrim(note)) BETWEEN 10 AND 2000),written_by uuid NOT NULL REFERENCES erp_private.staff_members,written_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX prefiling_note_project_idx ON erp_private.prefiling_notes(project_id,ends_on);CREATE INDEX prefiling_note_staff_idx ON erp_private.prefiling_notes(written_by);
-- What the comparison of the year's purchases with the client's own eTIMS exports found. The latest one counts, and only for lines that have not changed since.
CREATE TABLE erp_private.etims_support_checks(
 check_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL REFERENCES erp_private.projects,starts_on date NOT NULL,ends_on date NOT NULL,documents jsonb NOT NULL CHECK(jsonb_typeof(documents)='array' AND jsonb_array_length(documents)>0),
 months jsonb NOT NULL CHECK(jsonb_typeof(months)='array'),missing jsonb NOT NULL CHECK(jsonb_typeof(missing)='array'),checked_by uuid NOT NULL REFERENCES erp_private.staff_members,checked_at timestamptz NOT NULL DEFAULT clock_timestamp(),CHECK(ends_on>=starts_on));
CREATE INDEX etims_support_project_idx ON erp_private.etims_support_checks(project_id,ends_on,checked_at);CREATE INDEX etims_support_staff_idx ON erp_private.etims_support_checks(checked_by);
CREATE TABLE erp_private.payroll_payments(
 payment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL REFERENCES erp_private.projects,month date NOT NULL CHECK(extract(day FROM month)=1),head text NOT NULL CHECK(head IN('paye','nssf','shif','ahl','nita')),
 due numeric(16,2) NOT NULL CHECK(due>=0),paid numeric(16,2) NOT NULL CHECK(paid>=0),document_id uuid REFERENCES erp_private.documents,reference text CHECK(length(btrim(reference)) BETWEEN 3 AND 300),
 reason text CHECK(length(btrim(reason)) BETWEEN 10 AND 1000),status text NOT NULL CHECK(status IN('Paid','Waiting','Approved','Refused')),prepared_by uuid NOT NULL REFERENCES erp_private.staff_members,prepared_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 decided_by uuid REFERENCES erp_private.staff_members,decided_at timestamptz,decision_note text CHECK(length(btrim(decision_note)) BETWEEN 10 AND 1000),
 -- The worker's share of a deduction applied to a month that was already paid in full: the client bears it, unless a Manager or Partner writes another basis with its evidence.
 worker_share text NOT NULL DEFAULT 'Client' CHECK(worker_share IN('Client','Other')),worker_share_basis text CHECK(length(btrim(worker_share_basis)) BETWEEN 10 AND 1000),
 CHECK(worker_share='Client' OR (worker_share_basis IS NOT NULL AND document_id IS NOT NULL)),
 CHECK((status='Paid')=(paid>=due)),CHECK(paid>=due OR reason IS NOT NULL),CHECK(paid=0 OR document_id IS NOT NULL OR reference IS NOT NULL),
 CHECK((status IN('Approved','Refused'))=(decided_by IS NOT NULL AND decided_at IS NOT NULL AND decision_note IS NOT NULL)));
CREATE INDEX payroll_payment_project_idx ON erp_private.payroll_payments(project_id,month,head,prepared_at);CREATE INDEX payroll_payment_document_idx ON erp_private.payroll_payments(document_id) WHERE document_id IS NOT NULL;
CREATE INDEX payroll_payment_prepared_idx ON erp_private.payroll_payments(prepared_by);CREATE INDEX payroll_payment_decided_idx ON erp_private.payroll_payments(decided_by) WHERE decided_by IS NOT NULL;
-- Stock bought without eTIMS and still held at the year end: the approved part leaves the add-back, so the cost is not taxed twice. The latest record counts, while the stock total is unchanged.
CREATE TABLE erp_private.stock_addback_splits(
 split_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL REFERENCES erp_private.projects,ends_on date NOT NULL,stock_total numeric(16,2) NOT NULL CHECK(stock_total>0),unsold numeric(16,2) NOT NULL,
 explanation text NOT NULL CHECK(length(btrim(explanation)) BETWEEN 10 AND 2000),document_id uuid NOT NULL REFERENCES erp_private.documents,status text NOT NULL CHECK(status IN('Waiting','Approved','Refused')),
 prepared_by uuid NOT NULL REFERENCES erp_private.staff_members,prepared_at timestamptz NOT NULL DEFAULT clock_timestamp(),decided_by uuid REFERENCES erp_private.staff_members,decided_at timestamptz,
 decision_note text CHECK(length(btrim(decision_note)) BETWEEN 10 AND 1000),CHECK(unsold>=0 AND unsold<=stock_total),CHECK((status<>'Waiting')=(decided_by IS NOT NULL AND decided_at IS NOT NULL AND decision_note IS NOT NULL)));
CREATE INDEX stock_split_project_idx ON erp_private.stock_addback_splits(project_id,ends_on,prepared_at);CREATE INDEX stock_split_document_idx ON erp_private.stock_addback_splits(document_id);
CREATE INDEX stock_split_prepared_idx ON erp_private.stock_addback_splits(prepared_by);CREATE INDEX stock_split_decided_idx ON erp_private.stock_addback_splits(decided_by) WHERE decided_by IS NOT NULL;
-- Two tests of the 2026 return (Partner's rule, version 3.2, 29 December 2026). Made-up: a fictional client on the test system, before the year ends; it checks the logic and opens nothing.
-- Real pilot: after the year end, one client's own 2026 return, accepted by the client and chosen by a Partner. The other 2026 returns wait for its reviewed result. Staff file on iTax, never Nexus.
CREATE TABLE erp_private.kra_return_tests(
 test_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL REFERENCES erp_private.projects,ends_on date NOT NULL CHECK(extract(year FROM ends_on)=2026),test_type text NOT NULL CHECK(test_type IN('Made-up','Real pilot')),fit jsonb NOT NULL,
 status text NOT NULL DEFAULT 'Prepared' CHECK(status IN('Prepared','Submitted','Accepted','Rejected','Flagged')),kra_response text CHECK(length(btrim(kra_response)) BETWEEN 10 AND 4000),document_id uuid REFERENCES erp_private.documents,
 prepared_by uuid NOT NULL REFERENCES erp_private.staff_members,prepared_at timestamptz NOT NULL DEFAULT clock_timestamp(),tested_on date,tested_by uuid REFERENCES erp_private.staff_members,
 reviewed_by uuid REFERENCES erp_private.staff_members,reviewed_at timestamptz,review_note text CHECK(length(btrim(review_note)) BETWEEN 10 AND 1000),
 CHECK(status='Prepared' OR (tested_on IS NOT NULL AND tested_by IS NOT NULL)),CHECK(status IN('Prepared','Submitted') OR kra_response IS NOT NULL),
 CHECK((reviewed_by IS NULL)=(reviewed_at IS NULL) AND (reviewed_by IS NULL)=(review_note IS NULL)),CHECK(reviewed_by IS NULL OR (status IN('Accepted','Rejected','Flagged') AND reviewed_by<>tested_by)));
CREATE UNIQUE INDEX kra_return_test_open_idx ON erp_private.kra_return_tests(test_type) WHERE reviewed_by IS NULL;
CREATE INDEX kra_return_test_project_idx ON erp_private.kra_return_tests(project_id);CREATE INDEX kra_return_test_document_idx ON erp_private.kra_return_tests(document_id) WHERE document_id IS NOT NULL;
CREATE INDEX kra_return_test_prepared_idx ON erp_private.kra_return_tests(prepared_by);CREATE INDEX kra_return_test_tested_idx ON erp_private.kra_return_tests(tested_by) WHERE tested_by IS NOT NULL;CREATE INDEX kra_return_test_reviewed_idx ON erp_private.kra_return_tests(reviewed_by) WHERE reviewed_by IS NOT NULL;
-- The Partner's approval of the pre-filing pack. Until then every page of the pack says DRAFT, NOT FOR FILING. The fingerprint is of the figures and checks the Partner saw.
CREATE TABLE erp_private.prefiling_packs(
 pack_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL REFERENCES erp_private.projects,ends_on date NOT NULL,case_id uuid NOT NULL REFERENCES erp_private.tax_cases,fingerprint text NOT NULL CHECK(fingerprint ~ '^[0-9a-f]{64}$'),
 open_items jsonb NOT NULL CHECK(jsonb_typeof(open_items)='array'),note text NOT NULL CHECK(length(btrim(note)) BETWEEN 10 AND 2000),approved_by uuid NOT NULL REFERENCES erp_private.staff_members,approved_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX prefiling_pack_project_idx ON erp_private.prefiling_packs(project_id,ends_on,approved_at);CREATE INDEX prefiling_pack_case_idx ON erp_private.prefiling_packs(case_id);CREATE INDEX prefiling_pack_staff_idx ON erp_private.prefiling_packs(approved_by);
-- Who, other than the preparer, changed a draft annual computation. A person listed here cannot be its reviewer.
CREATE TABLE erp_private.tax_case_edits(
 edit_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),case_id uuid NOT NULL REFERENCES erp_private.tax_cases,project_id uuid NOT NULL REFERENCES erp_private.projects,staff_id uuid NOT NULL REFERENCES erp_private.staff_members,changed text[] NOT NULL,edited_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX tax_case_edit_case_idx ON erp_private.tax_case_edits(case_id,staff_id);CREATE INDEX tax_case_edit_project_idx ON erp_private.tax_case_edits(project_id);CREATE INDEX tax_case_edit_staff_idx ON erp_private.tax_case_edits(staff_id);
CREATE TABLE erp_private.tax_client_changes(
 change_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),case_id uuid NOT NULL REFERENCES erp_private.tax_cases,task_id uuid NOT NULL REFERENCES erp_private.tasks,project_id uuid NOT NULL REFERENCES erp_private.projects,
 request text NOT NULL CHECK(length(btrim(request)) BETWEEN 10 AND 2000),recorded_by uuid NOT NULL REFERENCES erp_private.staff_members,requested_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX tax_client_change_case_idx ON erp_private.tax_client_changes(case_id);CREATE INDEX tax_client_change_task_idx ON erp_private.tax_client_changes(task_id);CREATE INDEX tax_client_change_project_idx ON erp_private.tax_client_changes(project_id);CREATE INDEX tax_client_change_staff_idx ON erp_private.tax_client_changes(recorded_by);

-- NSSF and SHIF of a true casual worker are not settled in law, so a Manager or Partner decides (Partner's rule, 29 December 2026). "Apply" can cover every casual worker of the
-- client for a year; an exemption needs the written confirmation of NSSF or the Social Health Authority, its scope and the file. The latest decision that names a worker counts; a worker who
-- joins later takes the client's last default, and an exemption becomes a default only when the letter covers every short-term casual of the client. Workers left out of a selection stay undecided.
CREATE TABLE erp_private.casual_statutory_decisions(
 decision_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),client_id uuid NOT NULL REFERENCES erp_private.clients,project_id uuid NOT NULL REFERENCES erp_private.projects,scheme text NOT NULL CHECK(scheme IN('NSSF','SHIF')),
 decision text NOT NULL CHECK(decision IN('Apply','Exempt')),worker_ids text[] NOT NULL DEFAULT '{}',left_out text[] NOT NULL DEFAULT '{}',covers_new boolean NOT NULL,scope text CHECK(length(btrim(scope)) BETWEEN 5 AND 300),effective_from date NOT NULL,effective_to date NOT NULL,confirmation_ref text CHECK(length(btrim(confirmation_ref)) BETWEEN 5 AND 300),confirmation_date date,
 document_id uuid REFERENCES erp_private.documents,note text NOT NULL CHECK(length(btrim(note)) BETWEEN 10 AND 1000),decided_by uuid NOT NULL REFERENCES erp_private.staff_members,decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(effective_to>=effective_from AND effective_to<=effective_from+366),CHECK(cardinality(worker_ids)<=500 AND (covers_new OR cardinality(worker_ids)>0)),
 CHECK(decision='Apply' OR (scope IS NOT NULL AND document_id IS NOT NULL AND confirmation_ref IS NOT NULL AND confirmation_date IS NOT NULL)));
CREATE INDEX casual_decision_client_idx ON erp_private.casual_statutory_decisions(client_id,scheme,decided_at);CREATE INDEX casual_decision_project_idx ON erp_private.casual_statutory_decisions(project_id);
CREATE INDEX casual_decision_document_idx ON erp_private.casual_statutory_decisions(document_id) WHERE document_id IS NOT NULL;CREATE INDEX casual_decision_staff_idx ON erp_private.casual_statutory_decisions(decided_by);

-- A client whose deadline is close, while the pilot has no result yet. For that client and year only; acceptance, the Partner's approval of the pack and the year end still apply.
CREATE TABLE erp_private.filing_deadline_overrides(
 override_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL REFERENCES erp_private.projects,ends_on date NOT NULL CHECK(extract(year FROM ends_on)=2026),case_id uuid NOT NULL UNIQUE REFERENCES erp_private.tax_cases,deadline_date date NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 20 AND 2000),rules_confirmed boolean NOT NULL CHECK(rules_confirmed),acceptance_confirmed boolean NOT NULL CHECK(acceptance_confirmed),
 approved_by uuid NOT NULL REFERENCES erp_private.staff_members,approved_at timestamptz NOT NULL DEFAULT clock_timestamp(),CHECK(deadline_date>ends_on));
CREATE INDEX filing_override_project_idx ON erp_private.filing_deadline_overrides(project_id,ends_on);CREATE INDEX filing_override_staff_idx ON erp_private.filing_deadline_overrides(approved_by);
CREATE FUNCTION erp_private.annual_return_accepted(p_project uuid,p_ends date) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM erp_private.tax_cases c JOIN erp_private.task_procedures w ON w.case_id=c.case_id WHERE c.project_id=p_project AND c.ends_on=p_ends AND c.kind IN('Company','Individual','Partnership') AND c.deleted_at IS NULL AND c.status='Locked' AND w.approval_document_id IS NOT NULL)
$$;
CREATE FUNCTION erp_private.kra_pilot_result() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT status FROM erp_private.kra_return_tests WHERE test_type='Real pilot' AND reviewed_by IS NOT NULL ORDER BY reviewed_at DESC LIMIT 1),'None')
$$;
CREATE FUNCTION erp_private.prefiling_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); c erp_private.tax_cases; w erp_private.task_procedures; lead boolean:=coalesce(a.category_code IN('PARTNER','MANAGER'),false);
BEGIN
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER','SUPERVISOR','ASSISTANT') THEN RAISE EXCEPTION 'Accounting staff keep these records.' USING ERRCODE='42501'; END IF;
 IF TG_TABLE_NAME IN('payroll_payments','stock_addback_splits') AND TG_OP='UPDATE' THEN
  IF OLD.status<>'Waiting' OR NEW.status NOT IN('Approved','Refused') OR (to_jsonb(NEW)-ARRAY['status','decided_by','decided_at','decision_note']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','decided_by','decided_at','decision_note']) THEN
   RAISE EXCEPTION 'This record is not edited. Record it again.' USING ERRCODE='23514'; END IF;
  IF NOT lead OR OLD.prepared_by=a.staff_id THEN RAISE EXCEPTION 'A Manager or Partner who did not make this record decides on it.' USING ERRCODE='42501'; END IF;
  IF TG_TABLE_NAME='payroll_payments' THEN IF NEW.status='Approved' AND OLD.month>=date '2027-01-01' AND a.category_code<>'PARTNER' THEN
   RAISE EXCEPTION 'From 2027 a shortfall is paid before the return is filed, or a Partner approves its payment plan.' USING ERRCODE='42501'; END IF; END IF;
  NEW.decided_by:=a.staff_id;NEW.decided_at:=now();RETURN NEW;
 END IF;
 IF TG_TABLE_NAME='kra_return_tests' AND TG_OP='UPDATE' THEN
  IF OLD.reviewed_by IS NOT NULL THEN RAISE EXCEPTION 'This test was reviewed. Start a new test.' USING ERRCODE='23514'; END IF;
  IF (NEW.test_id,NEW.project_id,NEW.ends_on,NEW.test_type,NEW.fit,NEW.prepared_by,NEW.prepared_at) IS DISTINCT FROM (OLD.test_id,OLD.project_id,OLD.ends_on,OLD.test_type,OLD.fit,OLD.prepared_by,OLD.prepared_at) THEN RAISE EXCEPTION 'The test client is not changed. Start a new test.' USING ERRCODE='23514'; END IF;
  IF NEW.reviewed_by IS NOT NULL THEN
   IF NOT lead OR OLD.tested_by=a.staff_id THEN RAISE EXCEPTION 'A Manager or Partner who did not record KRA''s answer reviews it.' USING ERRCODE='42501'; END IF;
   IF (NEW.status,NEW.kra_response,NEW.document_id,NEW.tested_on,NEW.tested_by) IS DISTINCT FROM (OLD.status,OLD.kra_response,OLD.document_id,OLD.tested_on,OLD.tested_by) THEN RAISE EXCEPTION 'The review does not change KRA''s answer.' USING ERRCODE='23514'; END IF;
   NEW.reviewed_by:=a.staff_id;NEW.reviewed_at:=clock_timestamp();
  ELSE
   IF NEW.status='Prepared' THEN RAISE EXCEPTION 'Record that the return was submitted, or KRA''s answer.' USING ERRCODE='23514'; END IF;
   IF NEW.tested_on>(now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'The test cannot be dated in the future.' USING ERRCODE='23514'; END IF;
   IF NEW.document_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=NEW.document_id AND d.project_id=NEW.project_id AND d.deleted_at IS NULL) THEN RAISE EXCEPTION 'The KRA file belongs to another project.' USING ERRCODE='23514'; END IF;
   NEW.tested_by:=a.staff_id;
  END IF;
  RETURN NEW;
 END IF;
 IF TG_OP='UPDATE' THEN RAISE EXCEPTION 'This record is kept as it was written. Add a new one.' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='client_margin_ranges' THEN
  IF NOT lead THEN RAISE EXCEPTION 'A Manager or Partner sets the expected margin.' USING ERRCODE='42501'; END IF;
  NEW.set_by:=a.staff_id;NEW.set_at:=clock_timestamp();
 ELSIF TG_TABLE_NAME='casual_statutory_decisions' THEN
  IF NOT lead THEN RAISE EXCEPTION 'A Manager or Partner decides NSSF and SHIF for casual workers.' USING ERRCODE='42501'; END IF;
  IF NEW.client_id IS DISTINCT FROM (SELECT client_id FROM erp_private.projects WHERE project_id=NEW.project_id) THEN RAISE EXCEPTION 'The project belongs to another client.' USING ERRCODE='23514'; END IF;
  IF NEW.confirmation_date>(now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'The written confirmation cannot be dated in the future.' USING ERRCODE='23514'; END IF;
  IF NEW.document_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=NEW.document_id AND d.project_id=NEW.project_id AND d.deleted_at IS NULL) THEN RAISE EXCEPTION 'The written confirmation belongs to another project.' USING ERRCODE='23514'; END IF;
  NEW.decided_by:=a.staff_id;NEW.decided_at:=clock_timestamp();
 ELSIF TG_TABLE_NAME='prefiling_notes' THEN NEW.written_by:=a.staff_id;NEW.written_at:=clock_timestamp();
 ELSIF TG_TABLE_NAME='etims_support_checks' THEN NEW.checked_by:=a.staff_id;NEW.checked_at:=clock_timestamp();
 ELSIF TG_TABLE_NAME='stock_addback_splits' THEN
  NEW.prepared_by:=a.staff_id;NEW.prepared_at:=clock_timestamp();NEW.decided_by:=NULL;NEW.decided_at:=NULL;NEW.decision_note:=NULL;NEW.status:='Waiting';
  IF NOT EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=NEW.document_id AND d.project_id=NEW.project_id AND d.deleted_at IS NULL) THEN RAISE EXCEPTION 'The stock schedule belongs to another project.' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='kra_return_tests' THEN
  IF NOT lead THEN RAISE EXCEPTION 'A Manager or Partner chooses the test client.' USING ERRCODE='42501'; END IF;
  IF NEW.test_type='Real pilot' THEN
   IF a.category_code<>'PARTNER' THEN RAISE EXCEPTION 'A Partner chooses the client whose real return is the pilot.' USING ERRCODE='42501'; END IF;
   IF NEW.ends_on>=(now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'The pilot is a real return, so it starts after the client''s year has ended.' USING ERRCODE='23514'; END IF;
   -- Version 3.3: no test with complete real data before the December returns are filed.
   IF (now() AT TIME ZONE 'Africa/Nairobi')::date<date '2027-01-15' THEN RAISE EXCEPTION 'The pilot starts from 15 January 2027, after the December returns are filed.' USING ERRCODE='23514'; END IF;
   IF NOT erp_private.annual_return_accepted(NEW.project_id,NEW.ends_on) THEN RAISE EXCEPTION 'The client accepts the reviewed return in writing before it becomes the pilot.' USING ERRCODE='23514'; END IF;
  END IF;
  NEW.status:='Prepared';NEW.kra_response:=NULL;NEW.document_id:=NULL;NEW.tested_on:=NULL;NEW.tested_by:=NULL;NEW.reviewed_by:=NULL;NEW.reviewed_at:=NULL;NEW.review_note:=NULL;NEW.prepared_by:=a.staff_id;NEW.prepared_at:=clock_timestamp();
 ELSIF TG_TABLE_NAME='filing_deadline_overrides' THEN
  SELECT * INTO c FROM erp_private.tax_cases WHERE case_id=NEW.case_id;
  IF a.category_code<>'PARTNER' THEN RAISE EXCEPTION 'Only a Partner lets a return go ahead before the pilot has a result.' USING ERRCODE='42501'; END IF;
  IF c.project_id IS DISTINCT FROM NEW.project_id OR c.ends_on IS DISTINCT FROM NEW.ends_on OR NOT erp_private.annual_return_accepted(NEW.project_id,NEW.ends_on) THEN RAISE EXCEPTION 'The client accepts the reviewed return in writing first.' USING ERRCODE='23514'; END IF;
  IF erp_private.kra_pilot_result()<>'None' THEN RAISE EXCEPTION 'The pilot has a result, so the deadline override is not used. Follow the result.' USING ERRCODE='23514'; END IF;
  NEW.approved_by:=a.staff_id;NEW.approved_at:=clock_timestamp();
 ELSIF TG_TABLE_NAME='prefiling_packs' THEN
  SELECT * INTO c FROM erp_private.tax_cases WHERE case_id=NEW.case_id;
  IF a.category_code<>'PARTNER' THEN RAISE EXCEPTION 'A Partner approves the pre-filing pack.' USING ERRCODE='42501'; END IF;
  IF c.project_id IS DISTINCT FROM NEW.project_id OR c.ends_on IS DISTINCT FROM NEW.ends_on OR c.kind NOT IN('Company','Individual','Partnership') OR c.status<>'Locked' THEN RAISE EXCEPTION 'The income tax return is reviewed and locked before the Partner approves its pack.' USING ERRCODE='23514'; END IF;
  IF c.prepared_by=a.staff_id AND c.self_approval_override_id IS NULL THEN RAISE EXCEPTION 'You prepared this return, so another Partner approves its pack.' USING ERRCODE='42501'; END IF;
  NEW.approved_by:=a.staff_id;NEW.approved_at:=clock_timestamp();
 ELSIF TG_TABLE_NAME='payroll_payments' THEN
  IF NEW.worker_share='Other' AND NOT lead THEN RAISE EXCEPTION 'A Manager or Partner records another basis for the worker''s share.' USING ERRCODE='42501'; END IF;
  NEW.prepared_by:=a.staff_id;NEW.prepared_at:=clock_timestamp();NEW.decided_by:=NULL;NEW.decided_at:=NULL;NEW.decision_note:=NULL;NEW.status:=CASE WHEN NEW.paid>=NEW.due THEN 'Paid' ELSE 'Waiting' END;
  IF NEW.document_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=NEW.document_id AND d.project_id=NEW.project_id AND d.deleted_at IS NULL) THEN RAISE EXCEPTION 'The payment proof belongs to another project.' USING ERRCODE='23514'; END IF;
 ELSE
  SELECT * INTO c FROM erp_private.tax_cases WHERE case_id=NEW.case_id;
  IF c.project_id IS DISTINCT FROM NEW.project_id OR c.kind NOT IN('Company','Individual','Partnership') THEN RAISE EXCEPTION 'Only an annual income tax return is changed this way.' USING ERRCODE='23514'; END IF;
  IF TG_TABLE_NAME='tax_case_edits' THEN
   IF c.status NOT IN('Draft','Returned') THEN RAISE EXCEPTION 'Only a draft or returned computation can be changed.' USING ERRCODE='23514'; END IF;
   NEW.staff_id:=a.staff_id;NEW.edited_at:=clock_timestamp();
  ELSE
   SELECT * INTO w FROM erp_private.task_procedures WHERE task_id=NEW.task_id;
   IF NOT lead THEN RAISE EXCEPTION 'A Manager or Partner records the change the client asked for.' USING ERRCODE='42501'; END IF;
   IF c.status<>'Locked' OR w.case_id IS DISTINCT FROM NEW.case_id OR w.stage<>'Awaiting client approval' OR w.approval_document_id IS NOT NULL THEN RAISE EXCEPTION 'The client has accepted this return, or it is not waiting for the client. After acceptance a change is an amendment.' USING ERRCODE='23514'; END IF;
   NEW.recorded_by:=a.staff_id;NEW.requested_at:=now();
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.annual_return_accepted(uuid,date) FROM PUBLIC,anon,authenticated,service_role;REVOKE ALL ON FUNCTION erp_private.kra_pilot_result() FROM PUBLIC,anon,authenticated,service_role;
-- What the real pilot says now. Every staff member may know whether 2026 returns can be filed; the name of the test client is only for those who work on it.
CREATE FUNCTION erp_private.kra_return_test_state() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT jsonb_build_object('state',CASE WHEN t.reviewed_by IS NULL AND t.status NOT IN('Prepared','Submitted') THEN 'Waiting for review' ELSE t.status END,'result',erp_private.kra_pilot_result(),
  'project_id',CASE WHEN erp_private.project_allowed(t.project_id) THEN t.project_id END,'client_name',CASE WHEN erp_private.project_allowed(t.project_id) THEN (SELECT x.company_name FROM erp_private.projects p JOIN erp_private.clients x USING(client_id) WHERE p.project_id=t.project_id) END)
  FROM erp_private.kra_return_tests t WHERE t.test_type='Real pilot' ORDER BY t.prepared_at DESC LIMIT 1),'{"state":"None","result":"None"}'::jsonb) WHERE (erp_private.actor()).category_code IN('PARTNER','MANAGER','SUPERVISOR','ASSISTANT')
$$;
REVOKE ALL ON FUNCTION erp_private.kra_return_test_state() FROM PUBLIC,anon,authenticated,service_role;GRANT EXECUTE ON FUNCTION erp_private.kra_return_test_state() TO erp_api;
-- An annual return for a year of income from 2026 is recorded as filed only after the client's own year has ended and with the Partner's approval of its pack, given after the review; and a 2026 return
-- only once KRA accepted the pilot, except for the pilot itself and a client with a Partner's deadline override. The client's written acceptance has its own stop. Computations made with testing rates are not real filings and are left out.
CREATE FUNCTION erp_private.annual_filing_gate() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.kind NOT IN('Company','Individual','Partnership') OR NEW.ends_on<date '2026-01-01' OR NEW.result->>'testing_only'='true' THEN RETURN NEW; END IF;
 IF NEW.ends_on>=(now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'This client''s year ends on %. Its income tax return is filed after that day.',to_char(NEW.ends_on,'DD Mon YYYY') USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM erp_private.prefiling_packs k WHERE k.case_id=NEW.case_id AND k.approved_at>=coalesce(NEW.reviewed_at,'-infinity')) THEN
  RAISE EXCEPTION 'A Partner approves the pre-filing pack of this return first. Open Before filing.' USING ERRCODE='23514'; END IF;
 IF extract(year FROM NEW.ends_on)=2026 AND erp_private.kra_pilot_result()<>'Accepted' AND NOT EXISTS(SELECT 1 FROM erp_private.filing_deadline_overrides o WHERE o.case_id=NEW.case_id)
  AND NOT EXISTS(SELECT 1 FROM erp_private.kra_return_tests t WHERE t.project_id=NEW.project_id AND t.ends_on=NEW.ends_on AND t.test_type='Real pilot' AND t.reviewed_by IS NULL) THEN
  RAISE EXCEPTION 'The other 2026 returns wait until KRA accepted the pilot return and the result is reviewed. If this client''s deadline is close, a Partner can record a deadline override.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.annual_filing_gate() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER annual_filing_gate BEFORE UPDATE OF status ON erp_private.tax_cases FOR EACH ROW WHEN(NEW.status='Filed' AND OLD.status IS DISTINCT FROM 'Filed') EXECUTE FUNCTION erp_private.annual_filing_gate();
CREATE OR REPLACE FUNCTION erp_private.suite_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
 IF TG_TABLE_NAME='tax_rates' THEN
  IF OLD.status='Approved' THEN RAISE EXCEPTION 'Approved rate versions are immutable' USING ERRCODE='23514';END IF;
  IF NEW.status='Approved' AND (erp_private.actor()).category_code IS DISTINCT FROM 'PARTNER' AND NOT erp_private.tax_rules_approver_for(NEW.tax_type) THEN RAISE EXCEPTION 'A Partner, or a Manager named as a Tax Lead for this tax, approves tax rules' USING ERRCODE='42501';END IF;
 ELSIF TG_TABLE_NAME='invoices' THEN
  IF OLD.status='Posted' AND NEW.status='Draft' THEN PERFORM erp_private.invoice_reset_check(OLD,NEW); RETURN NEW; END IF;
  IF OLD.status<>'Draft' AND (to_jsonb(NEW)-ARRAY['status','void_reason','revision','updated_at','total_amount']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','void_reason','revision','updated_at','total_amount']) THEN RAISE EXCEPTION 'Posted invoice is immutable' USING ERRCODE='23514';END IF;
  IF OLD.status='Void' OR (OLD.status='Posted' AND NEW.status<>'Void') THEN RAISE EXCEPTION 'Invalid invoice transition' USING ERRCODE='23514';END IF;
  IF (NEW.client_id,NEW.firm_id,NEW.project_id,NEW.created_by,NEW.request_id) IS DISTINCT FROM (OLD.client_id,OLD.firm_id,OLD.project_id,OLD.created_by,OLD.request_id) THEN RAISE EXCEPTION 'Invoice identity is immutable' USING ERRCODE='23514';END IF;
 ELSIF TG_TABLE_NAME='tax_cases' THEN
  -- The client asked for a change before accepting the return in writing (20270320100000): the reviewed draft goes back to the preparer, once, for the request written in this transaction.
  IF OLD.status='Locked' AND NEW.status='Returned' AND (to_jsonb(NEW)-ARRAY['status','revision','updated_at']) IS NOT DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','revision','updated_at'])
   AND EXISTS(SELECT 1 FROM erp_private.tax_client_changes x WHERE x.case_id=NEW.case_id AND x.requested_at=now()) THEN RETURN NEW;END IF;
  IF OLD.status IN ('Locked','Filed') AND (to_jsonb(NEW)-ARRAY['status','filing_date','revision','updated_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','filing_date','revision','updated_at']) THEN RAISE EXCEPTION 'Locked tax snapshot cannot change' USING ERRCODE='23514';END IF;
  IF OLD.status='Filed' OR (OLD.status='Locked' AND NEW.status<>'Filed') THEN RAISE EXCEPTION 'Tax file is locked' USING ERRCODE='23514';END IF;
  IF (NEW.project_id,NEW.kind,NEW.starts_on,NEW.ends_on,NEW.prepared_by) IS DISTINCT FROM (OLD.project_id,OLD.kind,OLD.starts_on,OLD.ends_on,OLD.prepared_by) THEN RAISE EXCEPTION 'Tax period identity is immutable' USING ERRCODE='23514';END IF;
 END IF;RETURN NEW;
END; $function$;
CREATE OR REPLACE FUNCTION erp_private.tax_case_reviewer_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE v_actor uuid;
BEGIN
 IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
 v_actor:=(erp_private.actor()).staff_id;
 IF NEW.status='Submitted' AND OLD.status IN ('Draft','Returned') AND v_actor IS NOT NULL AND v_actor IS DISTINCT FROM NEW.prepared_by THEN
  RAISE EXCEPTION 'Only the preparer can submit a tax case' USING ERRCODE='42501';
 END IF;
 IF OLD.status='Submitted' AND NEW.status IN ('Locked','Returned') THEN
  IF NEW.reviewed_by IS NULL THEN RAISE EXCEPTION 'Record the reviewer' USING ERRCODE='23514'; END IF;
  IF NEW.reviewed_by=NEW.prepared_by AND NOT (NEW.status='Locked' AND erp_private.self_approval_allowed('tax_cases',NEW.case_id,NEW.self_approval_override_id)) THEN
   RAISE EXCEPTION 'Another reviewer must approve or return this computation' USING ERRCODE='42501'; END IF;
  IF NEW.status='Locked' AND NEW.reviewed_by IS DISTINCT FROM NEW.prepared_by AND EXISTS(SELECT 1 FROM erp_private.tax_case_edits e WHERE e.case_id=NEW.case_id AND e.staff_id=NEW.reviewed_by) THEN
   RAISE EXCEPTION 'You changed this computation, so another Manager or Partner must approve it.' USING ERRCODE='42501'; END IF;
  IF NEW.status='Locked' AND v_actor IS NOT NULL AND (erp_private.actor()).category_code NOT IN('MANAGER','PARTNER') THEN
   RAISE EXCEPTION 'A Manager or a Partner approves a return. A Supervisor may return it to the preparer.' USING ERRCODE='42501'; END IF;
  IF v_actor IS NOT NULL AND NEW.reviewed_by<>v_actor THEN RAISE EXCEPTION 'The reviewer must be the signed-in person' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END $function$;

DO $$ DECLARE t text;k text; BEGIN
 FOR t,k IN SELECT * FROM (VALUES('client_margin_ranges','range_id'),('prefiling_notes','note_id'),('etims_support_checks','check_id'),('payroll_payments','payment_id'),('tax_case_edits','edit_id'),('tax_client_changes','change_id'),('casual_statutory_decisions','decision_id'),('stock_addback_splits','split_id'),('kra_return_tests','test_id'),('prefiling_packs','pack_id'),('filing_deadline_overrides','override_id')) v LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);EXECUTE format('GRANT SELECT,INSERT ON erp_private.%I TO erp_api',t);
  EXECUTE format('CREATE TRIGGER a_guard BEFORE INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.prefiling_guard()',t);
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
  EXECUTE format('CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.log_change(%L)',t,k);
  IF t<>'client_margin_ranges' THEN
   EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id))',t||'_read',t);
   EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR INSERT TO erp_api WITH CHECK(erp_private.project_allowed(project_id))',t||'_add',t);
  END IF;
 END LOOP;
END $$;
GRANT UPDATE(status,decided_by,decided_at,decision_note) ON erp_private.payroll_payments TO erp_api;
GRANT UPDATE(status,decided_by,decided_at,decision_note) ON erp_private.stock_addback_splits TO erp_api;
GRANT UPDATE(status,kra_response,document_id,tested_on,tested_by,reviewed_by,reviewed_at,review_note) ON erp_private.kra_return_tests TO erp_api;
CREATE POLICY stock_addback_splits_decide ON erp_private.stock_addback_splits FOR UPDATE TO erp_api USING(erp_private.project_allowed(project_id)) WITH CHECK(erp_private.project_allowed(project_id));
CREATE POLICY kra_return_tests_change ON erp_private.kra_return_tests FOR UPDATE TO erp_api USING(erp_private.project_allowed(project_id)) WITH CHECK(erp_private.project_allowed(project_id));
CREATE POLICY payroll_payments_decide ON erp_private.payroll_payments FOR UPDATE TO erp_api USING(erp_private.project_allowed(project_id)) WITH CHECK(erp_private.project_allowed(project_id));
CREATE POLICY client_margin_ranges_read ON erp_private.client_margin_ranges FOR SELECT TO erp_api USING(erp_private.client_allowed(client_id));
CREATE POLICY client_margin_ranges_add ON erp_private.client_margin_ranges FOR INSERT TO erp_api WITH CHECK(erp_private.client_allowed(client_id));
REVOKE ALL ON FUNCTION erp_private.prefiling_guard() FROM PUBLIC,anon,authenticated,service_role;
