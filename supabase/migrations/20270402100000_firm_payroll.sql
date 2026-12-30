-- The firm's own payroll and its consultants (review of 30 Dec 2026, part 4).
--  * Nobody may open pay because of a role. A Partner names each person, firm and duty; the list of permissions is open to every Partner of the firm.
--  * One person prepares, a second checks and a third approves. Nobody decides on their own record.
--  * An approved payroll, payslip, P9 card or fee is never edited. A payroll is corrected by a new revision that replaces the old one.
--  * Staff read their own payslips, P9 cards and fee confirmations through the firm_pay_own_* functions and nothing else.
--  * Independent consultants are paid through fee claims with withholding tax, never through the payroll.
--  * The firm's books stay apart from client books. A month is run once: here or as a client payroll, never both.

CREATE TABLE erp_private.firm_pay_grants(
 grant_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),firm_id uuid NOT NULL REFERENCES erp_private.firms,staff_id uuid NOT NULL REFERENCES erp_private.staff_members,
 permission text NOT NULL CHECK(permission IN('Records','Prepare','Check','Approve','Journal','Payment')),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 500),expires_on date,
 granted_by uuid NOT NULL REFERENCES erp_private.staff_members,granted_at timestamptz NOT NULL DEFAULT now(),
 ended_by uuid REFERENCES erp_private.staff_members,ended_at timestamptz,CHECK((ended_by IS NULL)=(ended_at IS NULL))
);
CREATE UNIQUE INDEX firm_pay_grants_one ON erp_private.firm_pay_grants(firm_id,staff_id,permission) WHERE ended_at IS NULL;
CREATE INDEX firm_pay_grants_staff_idx ON erp_private.firm_pay_grants(staff_id);

-- Does the signed-in person hold one of these permissions at this firm? Administrators and Interns never do.
CREATE FUNCTION erp_private.firm_pay_may(p_firm uuid,VARIADIC p_permissions text[]) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor();
BEGIN
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER','SUPERVISOR','ASSISTANT') OR NOT erp_private.firm_allowed(p_firm) THEN RETURN false; END IF;
 RETURN EXISTS(SELECT 1 FROM erp_private.firm_pay_grants g WHERE g.firm_id=p_firm AND g.staff_id=a.staff_id AND g.permission=ANY(p_permissions) AND g.ended_at IS NULL AND (g.expires_on IS NULL OR g.expires_on>=(now() AT TIME ZONE 'Africa/Nairobi')::date));
END $$;

CREATE TABLE erp_private.firm_pay_people(
 person_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),firm_id uuid NOT NULL REFERENCES erp_private.firms,
 staff_id uuid REFERENCES erp_private.staff_members,no_staff_reason text CHECK(length(no_staff_reason)<=300),
 payroll_number text NOT NULL CHECK(payroll_number ~ '^[A-Za-z0-9/-]{1,30}$'),
 surname text NOT NULL CHECK(length(btrim(surname)) BETWEEN 1 AND 80),other_names text NOT NULL CHECK(length(btrim(other_names)) BETWEEN 1 AND 120),
 employment_type text NOT NULL CHECK(employment_type IN('Permanent','Contract','Internship')),job_title text CHECK(length(job_title)<=120),
 contract_reference text NOT NULL CHECK(length(btrim(contract_reference)) BETWEEN 3 AND 200),
 classification_note text NOT NULL CHECK(length(btrim(classification_note)) BETWEEN 10 AND 1000),
 kra_pin text NOT NULL CHECK(kra_pin ~ '^[A-Z][0-9]{9}[A-Z]$'),id_type text NOT NULL CHECK(id_type IN('National ID','Passport','Alien ID')),national_id text NOT NULL CHECK(length(btrim(national_id)) BETWEEN 4 AND 30),
 resident boolean NOT NULL,nssf_number text CHECK(nssf_number ~ '^[A-Za-z0-9/-]{3,20}$'),sha_number text CHECK(sha_number ~ '^[A-Za-z0-9/-]{3,20}$'),phone text CHECK(phone ~ '^\+?[0-9]{9,13}$'),
 disability boolean NOT NULL DEFAULT false,exemption_certificate text CHECK(length(exemption_certificate)<=50),
 pay_method text NOT NULL CHECK(pay_method IN('Bank','M-Pesa')),pay_bank text CHECK(length(pay_bank)<=120),pay_account text NOT NULL CHECK(length(btrim(pay_account)) BETWEEN 5 AND 40),
 started_on date NOT NULL,left_on date,left_reason text CHECK(length(left_reason)<=500),
 state text NOT NULL DEFAULT 'To approve' CHECK(state IN('To approve','Approved')),
 changed_by uuid NOT NULL REFERENCES erp_private.staff_members,changed_at timestamptz NOT NULL DEFAULT now(),
 approved_by uuid REFERENCES erp_private.staff_members,approved_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1,
 CHECK(left_on IS NULL OR left_on>=started_on AND length(btrim(coalesce(left_reason,'')))>=3),CHECK(staff_id IS NOT NULL OR length(btrim(coalesce(no_staff_reason,'')))>=5),
 CHECK((state='Approved')=(approved_by IS NOT NULL)),CHECK(approved_by IS NULL OR approved_by<>changed_by),CHECK(pay_method<>'Bank' OR length(btrim(coalesce(pay_bank,'')))>=2),
 UNIQUE(firm_id,payroll_number)
);
CREATE UNIQUE INDEX firm_pay_people_staff ON erp_private.firm_pay_people(firm_id,staff_id) WHERE staff_id IS NOT NULL AND left_on IS NULL;
CREATE UNIQUE INDEX firm_pay_people_pin ON erp_private.firm_pay_people(firm_id,kra_pin) WHERE left_on IS NULL;
CREATE INDEX firm_pay_people_staff_idx ON erp_private.firm_pay_people(staff_id);

CREATE TABLE erp_private.firm_pay_rates(
 rate_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),person_id uuid NOT NULL REFERENCES erp_private.firm_pay_people,firm_id uuid NOT NULL REFERENCES erp_private.firms,
 effective_from date NOT NULL CHECK(extract(day FROM effective_from)=1),
 basic numeric(14,2) NOT NULL CHECK(basic>0),allowances jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(allowances)='array' AND jsonb_array_length(allowances)<=12),
 taxable_benefits numeric(14,2) NOT NULL DEFAULT 0 CHECK(taxable_benefits>=0),quarters numeric(14,2) NOT NULL DEFAULT 0 CHECK(quarters>=0),quarters_type text,
 other_pension numeric(14,2) NOT NULL DEFAULT 0 CHECK(other_pension>=0),mortgage_interest numeric(14,2) NOT NULL DEFAULT 0 CHECK(mortgage_interest>=0),
 postretirement_medical numeric(14,2) NOT NULL DEFAULT 0 CHECK(postretirement_medical>=0),insurance_premium numeric(14,2) NOT NULL DEFAULT 0 CHECK(insurance_premium>=0),
 evidence_reference text NOT NULL CHECK(length(btrim(evidence_reference)) BETWEEN 3 AND 300),reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 500),
 status text NOT NULL DEFAULT 'Proposed' CHECK(status IN('Proposed','Approved','Rejected','Replaced')),
 proposed_by uuid NOT NULL REFERENCES erp_private.staff_members,proposed_at timestamptz NOT NULL DEFAULT now(),
 decided_by uuid REFERENCES erp_private.staff_members,decided_at timestamptz,decision_note text CHECK(length(decision_note)<=500),revision bigint NOT NULL DEFAULT 1,
 CHECK(quarters<=taxable_benefits),CHECK((quarters=0)=(quarters_type IS NULL)),CHECK((status='Proposed')=(decided_by IS NULL)),CHECK(decided_by IS NULL OR decided_by<>proposed_by)
);
CREATE UNIQUE INDEX firm_pay_rates_one ON erp_private.firm_pay_rates(person_id,effective_from) WHERE status='Approved';
CREATE UNIQUE INDEX firm_pay_rates_open ON erp_private.firm_pay_rates(person_id) WHERE status='Proposed';
CREATE INDEX firm_pay_rates_firm_idx ON erp_private.firm_pay_rates(firm_id);

CREATE TABLE erp_private.firm_pay_runs(
 run_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),firm_id uuid NOT NULL REFERENCES erp_private.firms,month date NOT NULL CHECK(extract(day FROM month)=1),
 revision_no integer NOT NULL CHECK(revision_no>0),amends_run_id uuid REFERENCES erp_private.firm_pay_runs,amend_reason text CHECK(length(amend_reason)<=1000),
 status text NOT NULL DEFAULT 'Draft' CHECK(status IN('Draft','In review','Checked','Approved','Returned','Cancelled','Superseded')),
 inputs jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(inputs)='object'),payment_date date,
 totals jsonb,rules jsonb,journal jsonb,warnings jsonb,content_sha256 text CHECK(content_sha256 ~ '^[0-9a-f]{64}$'),prepare_note text CHECK(length(prepare_note)<=1000),
 prepared_by uuid NOT NULL REFERENCES erp_private.staff_members,prepared_at timestamptz NOT NULL DEFAULT now(),
 checked_by uuid REFERENCES erp_private.staff_members,checked_at timestamptz,check_note text CHECK(length(check_note)<=1000),
 approved_by uuid REFERENCES erp_private.staff_members,approved_at timestamptz,
 closed_by uuid REFERENCES erp_private.staff_members,closed_at timestamptz,closed_reason text CHECK(length(closed_reason)<=1000),
 paid_on date,paid_reference text CHECK(length(paid_reference)<=200),paid_by uuid REFERENCES erp_private.staff_members,
 journal_on date,journal_reference text CHECK(length(journal_reference)<=200),journal_by uuid REFERENCES erp_private.staff_members,
 revision bigint NOT NULL DEFAULT 1,
 CHECK(status IN('Draft','Cancelled') OR (content_sha256 IS NOT NULL AND payment_date IS NOT NULL AND totals IS NOT NULL)),
 CHECK(checked_by IS NULL OR checked_by<>prepared_by),CHECK(approved_by IS NULL OR approved_by<>prepared_by AND approved_by<>checked_by),
 CHECK((revision_no=1)=(amends_run_id IS NULL)),CHECK(amends_run_id IS NULL OR length(btrim(coalesce(amend_reason,'')))>=10)
);
CREATE UNIQUE INDEX firm_pay_runs_open ON erp_private.firm_pay_runs(firm_id,month) WHERE status IN('Draft','In review','Checked');
CREATE UNIQUE INDEX firm_pay_runs_approved ON erp_private.firm_pay_runs(firm_id,month) WHERE status='Approved';
CREATE INDEX firm_pay_runs_amends_idx ON erp_private.firm_pay_runs(amends_run_id);

CREATE TABLE erp_private.firm_pay_lines(
 line_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),run_id uuid NOT NULL REFERENCES erp_private.firm_pay_runs,firm_id uuid NOT NULL REFERENCES erp_private.firms,
 person_id uuid NOT NULL REFERENCES erp_private.firm_pay_people,staff_id uuid REFERENCES erp_private.staff_members,
 slip jsonb NOT NULL,employee jsonb NOT NULL,calculated jsonb NOT NULL,net numeric(14,2) NOT NULL CHECK(net>=0),UNIQUE(run_id,person_id)
);
CREATE INDEX firm_pay_lines_staff_idx ON erp_private.firm_pay_lines(staff_id);
CREATE INDEX firm_pay_lines_person_idx ON erp_private.firm_pay_lines(person_id);

-- What the month owes to KRA, NSSF and SHA, and when it was filed and paid.
CREATE TABLE erp_private.firm_pay_returns(
 return_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),run_id uuid NOT NULL REFERENCES erp_private.firm_pay_runs,firm_id uuid NOT NULL REFERENCES erp_private.firms,
 kind text NOT NULL CHECK(kind IN('PAYE','Housing levy','NITA','NSSF','SHIF')),amount numeric(14,2) NOT NULL CHECK(amount>=0),due_on date NOT NULL,
 filed_on date,filed_reference text CHECK(length(filed_reference)<=200),filed_by uuid REFERENCES erp_private.staff_members,
 paid_on date,paid_amount numeric(14,2) CHECK(paid_amount>=0),paid_reference text CHECK(length(paid_reference)<=200),paid_by uuid REFERENCES erp_private.staff_members,revision bigint NOT NULL DEFAULT 1,UNIQUE(run_id,kind)
);
CREATE INDEX firm_pay_returns_firm_idx ON erp_private.firm_pay_returns(firm_id);

CREATE TABLE erp_private.firm_p9_sets(
 set_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),firm_id uuid NOT NULL REFERENCES erp_private.firms,tax_year integer NOT NULL CHECK(tax_year BETWEEN 2015 AND 2100),
 version integer CHECK(version>0),status text NOT NULL DEFAULT 'In review' CHECK(status IN('In review','Returned','Released','Superseded')),
 change_reason text CHECK(length(change_reason)<=500),sources jsonb NOT NULL,empty_months jsonb NOT NULL DEFAULT '[]',coverage jsonb NOT NULL,employee_count integer NOT NULL CHECK(employee_count>0),
 total_chargeable_pay numeric(16,2) NOT NULL,total_paye numeric(16,2) NOT NULL,payroll_paye numeric(16,2) NOT NULL CHECK(payroll_paye=total_paye),content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[0-9a-f]{64}$'),
 prepared_by uuid NOT NULL REFERENCES erp_private.staff_members,prepared_at timestamptz NOT NULL DEFAULT now(),
 reviewed_by uuid REFERENCES erp_private.staff_members,reviewed_at timestamptz,review_note text CHECK(length(review_note)<=1000),keep_until date,revision bigint NOT NULL DEFAULT 1,
 CHECK((status IN('Released','Superseded'))=(version IS NOT NULL AND keep_until IS NOT NULL)),CHECK((status='In review')=(reviewed_by IS NULL)),CHECK(reviewed_by IS NULL OR reviewed_by<>prepared_by),UNIQUE(firm_id,tax_year,version)
);
CREATE UNIQUE INDEX firm_p9_sets_open ON erp_private.firm_p9_sets(firm_id,tax_year) WHERE status='In review';
CREATE UNIQUE INDEX firm_p9_sets_released ON erp_private.firm_p9_sets(firm_id,tax_year) WHERE status='Released';
CREATE TABLE erp_private.firm_p9_cards(
 card_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),set_id uuid NOT NULL REFERENCES erp_private.firm_p9_sets,firm_id uuid NOT NULL REFERENCES erp_private.firms,
 staff_id uuid REFERENCES erp_private.staff_members,employee_pin text NOT NULL,employee_name text NOT NULL,card jsonb NOT NULL,content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[0-9a-f]{64}$'),UNIQUE(set_id,employee_pin)
);
CREATE INDEX firm_p9_cards_staff_idx ON erp_private.firm_p9_cards(staff_id);

CREATE TABLE erp_private.firm_consultants(
 consultant_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),firm_id uuid NOT NULL REFERENCES erp_private.firms,staff_id uuid REFERENCES erp_private.staff_members,
 legal_name text NOT NULL CHECK(length(btrim(legal_name)) BETWEEN 3 AND 200),payee_kind text NOT NULL CHECK(payee_kind IN('Individual','Company or firm')),
 residency text NOT NULL CHECK(residency IN('Resident','Non-resident')),country text CHECK(length(country)<=80),tax_pin text CHECK(length(tax_pin)<=40),
 service_type text NOT NULL CHECK(length(btrim(service_type)) BETWEEN 3 AND 200),contract_reference text NOT NULL CHECK(length(btrim(contract_reference)) BETWEEN 3 AND 200),contract_from date NOT NULL,contract_to date,
 classification jsonb NOT NULL CHECK(jsonb_typeof(classification)='object'),classification_result text NOT NULL CHECK(classification_result IN('Independent','Refer to the Tax Lead')),
 classification_note text NOT NULL CHECK(length(btrim(classification_note)) BETWEEN 10 AND 1000),tax_lead_note text CHECK(length(tax_lead_note)<=1000),employment_note text CHECK(length(employment_note)<=500),
 pay_method text NOT NULL CHECK(pay_method IN('Bank','M-Pesa')),pay_bank text CHECK(length(pay_bank)<=120),pay_account text NOT NULL CHECK(length(btrim(pay_account)) BETWEEN 5 AND 40),
 state text NOT NULL DEFAULT 'To approve' CHECK(state IN('To approve','Approved','Ended')),
 changed_by uuid NOT NULL REFERENCES erp_private.staff_members,changed_at timestamptz NOT NULL DEFAULT now(),approved_by uuid REFERENCES erp_private.staff_members,approved_at timestamptz,ended_reason text CHECK(length(ended_reason)<=500),
 created_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1,
 CHECK(contract_to IS NULL OR contract_to>=contract_from),CHECK(residency='Non-resident' OR tax_pin ~ '^[A-Z][0-9]{9}[A-Z]$'),CHECK(residency='Resident' OR length(btrim(coalesce(country,'')))>=2),
 CHECK(state<>'Approved' OR approved_by IS NOT NULL AND approved_by<>changed_by),CHECK(pay_method<>'Bank' OR length(btrim(coalesce(pay_bank,'')))>=2)
);
CREATE INDEX firm_consultants_firm_idx ON erp_private.firm_consultants(firm_id);
CREATE INDEX firm_consultants_staff_idx ON erp_private.firm_consultants(staff_id);

CREATE TABLE erp_private.firm_fee_claims(
 claim_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),firm_id uuid NOT NULL REFERENCES erp_private.firms,consultant_id uuid NOT NULL REFERENCES erp_private.firm_consultants,
 invoice_number text NOT NULL CHECK(length(btrim(invoice_number)) BETWEEN 1 AND 60),invoice_date date NOT NULL,etims_number text CHECK(length(etims_number)<=60),no_etims_reason text CHECK(length(no_etims_reason)<=300),
 period_from date NOT NULL,period_to date NOT NULL,cost_centre text NOT NULL CHECK(length(btrim(cost_centre)) BETWEEN 2 AND 160),description text NOT NULL CHECK(length(btrim(description)) BETWEEN 10 AND 1000),
 currency text NOT NULL DEFAULT 'KES' CHECK(currency ~ '^[A-Z]{3}$'),kes_rate numeric(14,6) NOT NULL DEFAULT 1 CHECK(kes_rate>0),
 fee numeric(14,2) NOT NULL CHECK(fee>0),vat numeric(14,2) NOT NULL DEFAULT 0 CHECK(vat>=0),
 wht_treatment text NOT NULL CHECK(wht_treatment IN('Withhold','Treaty rate','Exempt','Below the threshold')),wht_basis text CHECK(length(wht_basis)<=500),
 wht_code text,wht_label text,wht_rate numeric(6,3) NOT NULL CHECK(wht_rate BETWEEN 0 AND 100),wht_base numeric(14,2) NOT NULL CHECK(wht_base>=0 AND wht_base<=fee),wht numeric(14,2) NOT NULL CHECK(wht>=0),
 adjustment numeric(14,2) NOT NULL DEFAULT 0 CHECK(adjustment>=0),adjustment_reason text CHECK(length(adjustment_reason)<=300),net numeric(14,2) NOT NULL,
 status text NOT NULL DEFAULT 'Draft' CHECK(status IN('Draft','In review','Checked','Approved','Paid','Cancelled')),
 prepared_by uuid NOT NULL REFERENCES erp_private.staff_members,prepared_at timestamptz NOT NULL DEFAULT now(),checked_by uuid REFERENCES erp_private.staff_members,checked_at timestamptz,check_note text CHECK(length(check_note)<=1000),
 approved_by uuid REFERENCES erp_private.staff_members,approved_at timestamptz,return_note text CHECK(length(return_note)<=1000),cancel_reason text CHECK(length(cancel_reason)<=1000),
 paid_on date,paid_reference text CHECK(length(paid_reference)<=200),paid_by uuid REFERENCES erp_private.staff_members,confirmed_at timestamptz,
 journal_on date,journal_reference text CHECK(length(journal_reference)<=200),journal_by uuid REFERENCES erp_private.staff_members,
 wht_due_on date,wht_paid_on date,wht_reference text CHECK(length(wht_reference)<=200),wht_paid_by uuid REFERENCES erp_private.staff_members,
 certificate_number text CHECK(length(certificate_number)<=60),certificate_on date,certificate_by uuid REFERENCES erp_private.staff_members,revision bigint NOT NULL DEFAULT 1,
 CHECK(period_to>=period_from),CHECK(net=fee+vat-wht-adjustment AND net>=0),CHECK(wht=round(wht_base*wht_rate/100,2)),CHECK(adjustment=0 OR length(btrim(coalesce(adjustment_reason,'')))>=5),
 CHECK(wht_treatment='Withhold' OR length(btrim(coalesce(wht_basis,'')))>=10),CHECK(wht_treatment IN('Withhold','Treaty rate') OR wht_rate=0),
 CHECK(length(btrim(coalesce(etims_number,'')))>=3 OR length(btrim(coalesce(no_etims_reason,'')))>=10),
 CHECK(checked_by IS NULL OR checked_by<>prepared_by),CHECK(approved_by IS NULL OR approved_by<>prepared_by AND approved_by<>checked_by),
 CHECK((status='Paid')=(paid_on IS NOT NULL AND paid_by IS NOT NULL AND confirmed_at IS NOT NULL)),CHECK(certificate_number IS NULL OR wht_paid_on IS NOT NULL)
);
CREATE UNIQUE INDEX firm_fee_claims_invoice ON erp_private.firm_fee_claims(consultant_id,lower(regexp_replace(invoice_number,'[^A-Za-z0-9]','','g'))) WHERE status<>'Cancelled';
CREATE INDEX firm_fee_claims_firm_idx ON erp_private.firm_fee_claims(firm_id);

-- The papers behind a payment: the contract, the invoice, the bank's proof of payment and the certificate KRA issued. Nexus never makes a KRA certificate.
CREATE TABLE erp_private.firm_pay_files(
 file_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),firm_id uuid NOT NULL REFERENCES erp_private.firms,
 consultant_id uuid REFERENCES erp_private.firm_consultants,claim_id uuid REFERENCES erp_private.firm_fee_claims,
 kind text NOT NULL CHECK(kind IN('Contract','Invoice','Payment evidence','KRA certificate')),file_name text NOT NULL CHECK(length(file_name)<=200),
 object_key text NOT NULL UNIQUE,sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),size_bytes bigint NOT NULL CHECK(size_bytes>0),
 uploaded_by uuid NOT NULL REFERENCES erp_private.staff_members,uploaded_at timestamptz NOT NULL DEFAULT now(),CHECK((kind='Contract')=(consultant_id IS NOT NULL) AND (kind<>'Contract')=(claim_id IS NOT NULL))
);
CREATE INDEX firm_pay_files_claim_idx ON erp_private.firm_pay_files(claim_id);
CREATE INDEX firm_pay_files_consultant_idx ON erp_private.firm_pay_files(consultant_id);

-- Who did what. It names the record and the fields that changed, never an amount or an account number.
CREATE TABLE erp_private.firm_pay_events(
 event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,firm_id uuid NOT NULL REFERENCES erp_private.firms,staff_id uuid NOT NULL REFERENCES erp_private.staff_members,
 subject text NOT NULL CHECK(length(subject)<=40),record_id uuid,action text NOT NULL CHECK(length(action)<=60),detail text CHECK(length(detail)<=300),created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX firm_pay_events_firm_idx ON erp_private.firm_pay_events(firm_id,created_at DESC);
CREATE FUNCTION erp_private.firm_pay_log() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE n jsonb:=to_jsonb(NEW);o jsonb:=CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) ELSE '{}' END;word text:=coalesce(n->>'status',n->>'state','');
BEGIN
 INSERT INTO erp_private.firm_pay_events(firm_id,staff_id,subject,record_id,action,detail) VALUES(NEW.firm_id,(erp_private.actor()).staff_id,TG_ARGV[1],(n->>TG_ARGV[0])::uuid,
  CASE WHEN TG_OP='INSERT' THEN 'Added' WHEN word<>coalesce(o->>'status',o->>'state','') THEN word ELSE 'Changed' END,
  CASE WHEN TG_OP='UPDATE' THEN left((SELECT string_agg(k,', ' ORDER BY k) FROM jsonb_object_keys(n) k WHERE k NOT IN('revision','status','state') AND n->k IS DISTINCT FROM o->k),300) END);
 RETURN NULL;
END $$;

-- The client record that stands for the firm itself, matched by KRA PIN.
CREATE FUNCTION erp_private.firm_pay_as_client(p_firm uuid,p_month date) RETURNS TABLE(client_name text,has_run boolean) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF NOT erp_private.firm_pay_may(p_firm,'Records','Prepare','Check','Approve','Journal','Payment') THEN RETURN; END IF;
 RETURN QUERY SELECT c.company_name,EXISTS(SELECT 1 FROM erp_private.period_imports i WHERE i.client_id=c.client_id AND i.kind='Payroll' AND i.status NOT IN('Discarded','Superseded') AND date_trunc('month',i.starts_on)=p_month)
  FROM erp_private.firms f JOIN erp_private.clients c ON upper(c.kra_pin)=f.kra_pin WHERE f.firm_id=p_firm;
END $$;
CREATE FUNCTION erp_private.firm_pay_one_run() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM erp_private.clients c JOIN erp_private.firms f ON f.kra_pin=upper(c.kra_pin) JOIN erp_private.firm_pay_runs r ON r.firm_id=f.firm_id
  WHERE c.client_id=NEW.client_id AND r.status NOT IN('Returned','Cancelled','Superseded') AND r.month BETWEEN date_trunc('month',NEW.starts_on)::date AND NEW.ends_on) THEN
  RAISE EXCEPTION 'This client is one of our own firms, and this month is already in the firm’s own payroll. A month is run once.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER firm_pay_one_run BEFORE INSERT ON erp_private.period_imports FOR EACH ROW WHEN(NEW.kind='Payroll') EXECUTE FUNCTION erp_private.firm_pay_one_run();

-- Leave already approved in the month, for the preparer. The reason of the leave is not shown.
CREATE FUNCTION erp_private.firm_pay_leave(p_firm uuid,p_from date,p_to date) RETURNS TABLE(staff_id uuid,leave_type text,starts_on date,ends_on date) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF NOT erp_private.firm_pay_may(p_firm,'Prepare','Check','Approve') THEN RETURN; END IF;
 RETURN QUERY SELECT l.staff_id,l.leave_type,l.starts_on,l.ends_on FROM erp_private.leave_requests l WHERE l.status='Approved' AND l.deleted_at IS NULL AND l.starts_on<=p_to AND l.ends_on>=p_from
  AND EXISTS(SELECT 1 FROM erp_private.firm_pay_people q WHERE q.firm_id=p_firm AND q.staff_id=l.staff_id) ORDER BY l.starts_on;
END $$;

-- Rules every write follows, whichever page or program makes it.
CREATE FUNCTION erp_private.firm_pay_grant_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor();s erp_private.staff_members;
BEGIN
 IF a.category_code IS DISTINCT FROM 'PARTNER' OR NOT EXISTS(SELECT 1 FROM erp_private.staff_firm_access x WHERE x.staff_id=a.staff_id AND x.firm_id=NEW.firm_id AND x.deleted_at IS NULL) THEN RAISE EXCEPTION 'A Partner of the firm gives and ends payroll permissions.' USING ERRCODE='42501'; END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.ended_at IS NOT NULL OR NEW.ended_by IS DISTINCT FROM a.staff_id OR to_jsonb(NEW)-ARRAY['ended_by','ended_at'] IS DISTINCT FROM to_jsonb(OLD)-ARRAY['ended_by','ended_at'] THEN RAISE EXCEPTION 'A permission is ended, not changed.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 SELECT * INTO s FROM erp_private.staff_members m WHERE m.staff_id=NEW.staff_id AND m.access_status='Active' AND m.deleted_at IS NULL;
 IF s.staff_id IS NULL OR s.category_code NOT IN('PARTNER','MANAGER','SUPERVISOR','ASSISTANT') OR NOT EXISTS(SELECT 1 FROM erp_private.staff_firm_access x WHERE x.staff_id=s.staff_id AND x.firm_id=NEW.firm_id AND x.deleted_at IS NULL) THEN RAISE EXCEPTION 'Payroll permission goes to an active person of this firm. Administrators and Interns cannot hold it.' USING ERRCODE='23514'; END IF;
 IF NEW.permission='Check' AND s.category_code='ASSISTANT' THEN RAISE EXCEPTION 'A Supervisor, Manager or Partner checks pay.' USING ERRCODE='23514'; END IF;
 IF NEW.permission='Approve' AND s.category_code NOT IN('PARTNER','MANAGER') THEN RAISE EXCEPTION 'A Manager or Partner approves pay.' USING ERRCODE='23514'; END IF;
 IF NEW.granted_by IS DISTINCT FROM a.staff_id OR NEW.ended_at IS NOT NULL THEN RAISE EXCEPTION 'Say who gives the permission.' USING ERRCODE='23514'; END IF;
 NEW.granted_at:=now();RETURN NEW;
END $$;

CREATE FUNCTION erp_private.firm_pay_record_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;done text[]:=ARRAY['state','approved_by','approved_at','revision'];
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.state<>'To approve' OR NEW.changed_by IS DISTINCT FROM me OR me IS NOT DISTINCT FROM NEW.staff_id OR NOT erp_private.firm_pay_may(NEW.firm_id,'Records') THEN RAISE EXCEPTION 'A new record waits for approval by another person, and nobody adds their own.' USING ERRCODE='42501'; END IF;
  NEW.changed_at:=now();RETURN NEW;
 END IF;
 IF (NEW.firm_id,NEW.created_at) IS DISTINCT FROM (OLD.firm_id,OLD.created_at) THEN RAISE EXCEPTION 'The firm of a record does not change.' USING ERRCODE='23514'; END IF;
 IF OLD.state='Ended' THEN RAISE EXCEPTION 'This engagement has ended.' USING ERRCODE='23514'; END IF;
 NEW.revision:=OLD.revision+1;
 IF NEW.state='Approved' AND OLD.state='To approve' THEN
  IF to_jsonb(NEW)-done-ARRAY['tax_lead_note'] IS DISTINCT FROM to_jsonb(OLD)-done-ARRAY['tax_lead_note'] OR NEW.approved_by IS DISTINCT FROM me OR me=OLD.changed_by OR me IS NOT DISTINCT FROM NEW.staff_id OR NOT erp_private.firm_pay_may(NEW.firm_id,'Approve') THEN
   RAISE EXCEPTION 'Another person with permission to approve decides, and nobody approves their own record.' USING ERRCODE='42501'; END IF;
  NEW.approved_at:=now();RETURN NEW;
 END IF;
 -- Any other change is a new version of the record: it waits for approval again.
 IF NEW.state NOT IN('To approve','Ended') OR NEW.changed_by IS DISTINCT FROM me OR me IS NOT DISTINCT FROM OLD.staff_id OR me IS NOT DISTINCT FROM NEW.staff_id OR NOT erp_private.firm_pay_may(NEW.firm_id,'Records') THEN RAISE EXCEPTION 'A changed record waits for approval again, and nobody changes their own record.' USING ERRCODE='42501'; END IF;
 NEW.changed_at:=now();NEW.approved_by:=NULL;NEW.approved_at:=NULL;RETURN NEW;
END $$;

CREATE FUNCTION erp_private.firm_pay_rate_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;q erp_private.firm_pay_people;
BEGIN
 SELECT * INTO q FROM erp_private.firm_pay_people x WHERE x.person_id=NEW.person_id;
 IF q.staff_id IS NOT DISTINCT FROM me THEN RAISE EXCEPTION 'Nobody proposes or approves their own pay.' USING ERRCODE='42501'; END IF;
 IF TG_OP='INSERT' THEN
  IF q.firm_id IS DISTINCT FROM NEW.firm_id OR NEW.status<>'Proposed' OR NEW.proposed_by IS DISTINCT FROM me OR NOT erp_private.firm_pay_may(NEW.firm_id,'Records') THEN RAISE EXCEPTION 'Pay is proposed first and approved by another person.' USING ERRCODE='42501'; END IF;
  NEW.proposed_at:=now();RETURN NEW;
 END IF;
 IF to_jsonb(NEW)-ARRAY['status','decided_by','decided_at','decision_note','revision'] IS DISTINCT FROM to_jsonb(OLD)-ARRAY['status','decided_by','decided_at','decision_note','revision'] THEN RAISE EXCEPTION 'Pay is never edited. Propose a new amount from a date.' USING ERRCODE='23514'; END IF;
 IF NOT erp_private.firm_pay_may(NEW.firm_id,'Approve') OR NOT (OLD.status='Proposed' AND NEW.status IN('Approved','Rejected') AND NEW.decided_by=me AND me<>OLD.proposed_by OR OLD.status='Approved' AND NEW.status='Replaced' AND me<>OLD.proposed_by) THEN RAISE EXCEPTION 'Another person with permission to approve decides on pay.' USING ERRCODE='42501'; END IF;
 IF OLD.status='Proposed' THEN NEW.decided_at:=now(); END IF;
 NEW.revision:=OLD.revision+1;RETURN NEW;
END $$;

CREATE FUNCTION erp_private.firm_pay_run_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;
 draft text[]:=ARRAY['status','inputs','payment_date','totals','rules','journal','warnings','content_sha256','prepare_note','revision'];
 done text[]:=ARRAY['status','checked_by','checked_at','check_note','approved_by','approved_at','closed_by','closed_at','closed_reason','revision'];
 pay text[]:=ARRAY['paid_on','paid_reference','paid_by','revision'];book text[]:=ARRAY['journal_on','journal_reference','journal_by','revision'];
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'Draft' OR NEW.prepared_by IS DISTINCT FROM me OR NOT erp_private.firm_pay_may(NEW.firm_id,'Prepare') OR NEW.paid_on IS NOT NULL OR NEW.journal_on IS NOT NULL OR NEW.checked_by IS NOT NULL OR NEW.approved_by IS NOT NULL THEN RAISE EXCEPTION 'A payroll starts as a draft by a person with permission to prepare it.' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT 1 FROM erp_private.firm_pay_as_client(NEW.firm_id,NEW.month) c WHERE c.has_run) THEN RAISE EXCEPTION 'This month is already in the payroll of the client record of this firm. A month is run once.' USING ERRCODE='23514'; END IF;
  NEW.revision_no:=1+coalesce((SELECT max(r.revision_no) FROM erp_private.firm_pay_runs r WHERE r.firm_id=NEW.firm_id AND r.month=NEW.month AND r.status IN('Approved','Superseded')),0);
  NEW.amends_run_id:=(SELECT r.run_id FROM erp_private.firm_pay_runs r WHERE r.firm_id=NEW.firm_id AND r.month=NEW.month AND r.status='Approved');
  NEW.prepared_at:=now();RETURN NEW;
 END IF;
 NEW.revision:=OLD.revision+1;
 IF OLD.status='Draft' THEN
  IF me<>OLD.prepared_by OR NOT erp_private.firm_pay_may(NEW.firm_id,'Prepare') THEN RAISE EXCEPTION 'The person who prepares a payroll completes it.' USING ERRCODE='42501'; END IF;
  IF NEW.status='Cancelled' THEN NEW.closed_by:=me;NEW.closed_at:=now(); ELSIF NEW.status NOT IN('Draft','In review') OR to_jsonb(NEW)-draft IS DISTINCT FROM to_jsonb(OLD)-draft THEN RAISE EXCEPTION 'That step does not follow from a draft.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.status=OLD.status AND OLD.status='Approved' THEN
  IF to_jsonb(NEW)-pay IS NOT DISTINCT FROM to_jsonb(OLD)-pay THEN
   IF OLD.paid_on IS NOT NULL OR NEW.paid_on IS NULL OR NEW.paid_on>today OR length(btrim(coalesce(NEW.paid_reference,'')))<3 OR NEW.paid_by IS DISTINCT FROM me OR me=OLD.prepared_by OR NOT erp_private.firm_pay_may(NEW.firm_id,'Payment') THEN RAISE EXCEPTION 'A person with permission to confirm payments, who did not prepare the payroll, records the payment once.' USING ERRCODE='42501'; END IF;
   RETURN NEW;
  ELSIF to_jsonb(NEW)-book IS NOT DISTINCT FROM to_jsonb(OLD)-book THEN
   IF OLD.journal_on IS NOT NULL OR NEW.journal_on IS NULL OR NEW.journal_on>today OR length(btrim(coalesce(NEW.journal_reference,'')))<3 OR NEW.journal_by IS DISTINCT FROM me OR NOT erp_private.firm_pay_may(NEW.firm_id,'Journal') THEN RAISE EXCEPTION 'A person with permission to post journals records the posting once.' USING ERRCODE='42501'; END IF;
   RETURN NEW;
  END IF;
 END IF;
 IF to_jsonb(NEW)-done IS DISTINCT FROM to_jsonb(OLD)-done THEN RAISE EXCEPTION 'A submitted payroll is never edited. Return it, or prepare a correction.' USING ERRCODE='23514'; END IF;
 IF OLD.status='In review' AND NEW.status='Checked' THEN
  IF NEW.checked_by IS DISTINCT FROM me OR me=OLD.prepared_by OR NOT erp_private.firm_pay_may(NEW.firm_id,'Check') OR length(btrim(coalesce(NEW.check_note,'')))<10 THEN RAISE EXCEPTION 'Another person with permission to check records what was checked.' USING ERRCODE='42501'; END IF;
  NEW.checked_at:=now();
 ELSIF OLD.status='Checked' AND NEW.status='Approved' THEN
  IF NEW.approved_by IS DISTINCT FROM me OR me IN(OLD.prepared_by,OLD.checked_by) OR NOT erp_private.firm_pay_may(NEW.firm_id,'Approve') THEN RAISE EXCEPTION 'A third person with permission to approve releases the payroll.' USING ERRCODE='42501'; END IF;
  NEW.approved_at:=now();
  UPDATE erp_private.firm_pay_runs r SET status='Superseded' WHERE r.run_id=OLD.amends_run_id AND r.status='Approved';
 ELSIF OLD.status IN('In review','Checked') AND NEW.status='Returned' THEN
  IF NEW.closed_by IS DISTINCT FROM me OR me=OLD.prepared_by OR NOT erp_private.firm_pay_may(NEW.firm_id,'Check','Approve') OR length(btrim(coalesce(NEW.closed_reason,'')))<10 THEN RAISE EXCEPTION 'A person who checks or approves returns a payroll, and says what must change.' USING ERRCODE='42501'; END IF;
  NEW.closed_at:=now();
 ELSIF OLD.status='Approved' AND NEW.status='Superseded' THEN
  IF NOT EXISTS(SELECT 1 FROM erp_private.firm_pay_runs r WHERE r.amends_run_id=OLD.run_id AND r.status='Checked') OR NOT erp_private.firm_pay_may(NEW.firm_id,'Approve') THEN RAISE EXCEPTION 'An approved payroll is replaced only by an approved correction.' USING ERRCODE='23514'; END IF;
  NEW.closed_by:=me;NEW.closed_at:=now();
 ELSE RAISE EXCEPTION 'That step does not follow from the status of this payroll.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

CREATE FUNCTION erp_private.firm_pay_part_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;r erp_private.firm_pay_runs;today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;files text[]:=ARRAY['filed_on','filed_reference','filed_by','revision'];pays text[]:=ARRAY['paid_on','paid_amount','paid_reference','paid_by','revision'];
BEGIN
 SELECT * INTO r FROM erp_private.firm_pay_runs x WHERE x.run_id=NEW.run_id;
 IF r.firm_id IS DISTINCT FROM NEW.firm_id THEN RAISE EXCEPTION 'The record belongs to another firm.' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='firm_pay_lines' THEN
  IF TG_OP='UPDATE' OR r.status<>'Draft' OR r.prepared_by<>me THEN RAISE EXCEPTION 'Payroll lines are written once, when the payroll is submitted.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF TG_OP='INSERT' THEN
  IF r.status<>'Approved' OR r.approved_by<>me OR NEW.filed_on IS NOT NULL OR NEW.paid_on IS NOT NULL THEN RAISE EXCEPTION 'The amounts due are set when the payroll is approved.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 NEW.revision:=OLD.revision+1;
 IF to_jsonb(NEW)-files IS NOT DISTINCT FROM to_jsonb(OLD)-files AND NEW.filed_on IS NOT NULL AND NEW.filed_on<=today AND OLD.filed_on IS NULL AND NEW.filed_by=me AND length(btrim(coalesce(NEW.filed_reference,'')))>=3 AND erp_private.firm_pay_may(NEW.firm_id,'Prepare','Approve') THEN RETURN NEW; END IF;
 IF to_jsonb(NEW)-pays IS NOT DISTINCT FROM to_jsonb(OLD)-pays AND NEW.paid_on IS NOT NULL AND NEW.paid_on<=today AND OLD.paid_on IS NULL AND NEW.paid_by=me AND NEW.paid_amount IS NOT NULL AND length(btrim(coalesce(NEW.paid_reference,'')))>=3 AND erp_private.firm_pay_may(NEW.firm_id,'Payment') THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'Record the filing or the payment once, with its date and reference, if you hold that permission.' USING ERRCODE='42501';
END $$;

CREATE FUNCTION erp_private.firm_p9_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;fixed text[]:=ARRAY['status','version','reviewed_by','reviewed_at','review_note','keep_until','revision'];
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'In review' OR NEW.prepared_by IS DISTINCT FROM me OR NOT erp_private.firm_pay_may(NEW.firm_id,'Prepare') THEN RAISE EXCEPTION 'P9 cards start in review, under the name of the person who prepared them.' USING ERRCODE='42501'; END IF;
  NEW.prepared_at:=now();RETURN NEW;
 END IF;
 IF to_jsonb(NEW)-fixed IS DISTINCT FROM to_jsonb(OLD)-fixed THEN RAISE EXCEPTION 'Prepared P9 cards are never edited. Prepare a new set.' USING ERRCODE='23514'; END IF;
 IF NOT erp_private.firm_pay_may(NEW.firm_id,'Approve') THEN RAISE EXCEPTION 'A person with permission to approve decides on the P9 cards.' USING ERRCODE='42501'; END IF;
 NEW.revision:=OLD.revision+1;
 IF OLD.status='In review' AND NEW.status IN('Released','Returned') THEN
  IF NEW.reviewed_by IS DISTINCT FROM me OR me=OLD.prepared_by OR length(btrim(coalesce(NEW.review_note,'')))<10 THEN RAISE EXCEPTION 'Another person checks the P9 cards and says what was checked.' USING ERRCODE='42501'; END IF;
  NEW.reviewed_at:=now();
  IF NEW.status='Released' THEN
   UPDATE erp_private.firm_p9_sets s SET status='Superseded' WHERE s.firm_id=OLD.firm_id AND s.tax_year=OLD.tax_year AND s.status='Released';
   SELECT coalesce(max(s.version),0)+1 INTO NEW.version FROM erp_private.firm_p9_sets s WHERE s.firm_id=OLD.firm_id AND s.tax_year=OLD.tax_year;
   NEW.keep_until:=(greatest((now() AT TIME ZONE 'Africa/Nairobi')::date,make_date(OLD.tax_year,12,31))+interval '5 years')::date;
  END IF;
 ELSIF NOT(OLD.status='Released' AND NEW.status='Superseded') THEN RAISE EXCEPTION 'P9 cards cannot move from % to %.',OLD.status,NEW.status USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION erp_private.firm_p9_card_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF TG_OP='UPDATE' OR NOT EXISTS(SELECT 1 FROM erp_private.firm_p9_sets s WHERE s.set_id=NEW.set_id AND s.firm_id=NEW.firm_id AND s.status='In review' AND s.prepared_by=(erp_private.actor()).staff_id) THEN RAISE EXCEPTION 'A P9 card is written once, with its set.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

CREATE FUNCTION erp_private.firm_fee_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;c erp_private.firm_consultants;today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;n jsonb:=to_jsonb(NEW);o jsonb;
 steps text[]:=ARRAY['status','checked_by','checked_at','check_note','approved_by','approved_at','return_note','cancel_reason','revision'];
BEGIN
 SELECT * INTO c FROM erp_private.firm_consultants x WHERE x.consultant_id=NEW.consultant_id;
 IF c.firm_id IS DISTINCT FROM NEW.firm_id THEN RAISE EXCEPTION 'This consultant is engaged by another firm.' USING ERRCODE='23514'; END IF;
 IF me IS NOT DISTINCT FROM c.staff_id THEN RAISE EXCEPTION 'Nobody prepares, checks or pays their own fee.' USING ERRCODE='42501'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'Draft' OR NEW.prepared_by IS DISTINCT FROM me OR NEW.checked_by IS NOT NULL OR NEW.approved_by IS NOT NULL OR NEW.wht_paid_on IS NOT NULL OR NEW.journal_on IS NOT NULL OR NOT erp_private.firm_pay_may(NEW.firm_id,'Prepare') THEN RAISE EXCEPTION 'A fee starts as a draft by a person with permission to prepare it.' USING ERRCODE='42501'; END IF;
  NEW.prepared_at:=now();RETURN NEW;
 END IF;
 o:=to_jsonb(OLD);NEW.revision:=OLD.revision+1;
 IF (NEW.claim_id,NEW.firm_id,NEW.consultant_id,NEW.prepared_by) IS DISTINCT FROM (OLD.claim_id,OLD.firm_id,OLD.consultant_id,OLD.prepared_by) THEN RAISE EXCEPTION 'The payee of a fee does not change.' USING ERRCODE='23514'; END IF;
 IF OLD.status='Draft' AND NEW.status IN('Draft','In review','Cancelled') THEN
  IF me<>OLD.prepared_by OR NOT erp_private.firm_pay_may(NEW.firm_id,'Prepare') OR NEW.checked_by IS NOT NULL OR NEW.approved_by IS NOT NULL OR NEW.wht_paid_on IS NOT NULL OR NEW.journal_on IS NOT NULL THEN RAISE EXCEPTION 'The person who prepares a fee completes it.' USING ERRCODE='42501'; END IF;
  IF NEW.status='In review' AND (c.state<>'Approved' OR NOT EXISTS(SELECT 1 FROM erp_private.firm_pay_files f WHERE f.claim_id=NEW.claim_id AND f.kind='Invoice')) THEN RAISE EXCEPTION 'The consultant must be approved and the invoice attached before the fee is sent for checking.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.status<>OLD.status AND NEW.status<>'Paid' THEN
  IF n-steps IS DISTINCT FROM o-steps THEN RAISE EXCEPTION 'A submitted fee is never edited. Return it to the preparer.' USING ERRCODE='23514'; END IF;
  IF me=OLD.prepared_by THEN RAISE EXCEPTION 'Another person checks and approves the fee you prepared.' USING ERRCODE='42501'; END IF;
  IF OLD.status='In review' AND NEW.status='Checked' AND NEW.checked_by=me AND length(btrim(coalesce(NEW.check_note,'')))>=10 AND erp_private.firm_pay_may(NEW.firm_id,'Check') THEN NEW.checked_at:=now();RETURN NEW; END IF;
  IF OLD.status='Checked' AND NEW.status='Approved' AND NEW.approved_by=me AND me<>OLD.checked_by AND c.state='Approved' AND erp_private.firm_pay_may(NEW.firm_id,'Approve') THEN NEW.approved_at:=now();RETURN NEW; END IF;
  IF OLD.status IN('In review','Checked') AND NEW.status='Draft' AND length(btrim(coalesce(NEW.return_note,'')))>=5 AND erp_private.firm_pay_may(NEW.firm_id,'Check','Approve') THEN NEW.checked_by:=NULL;NEW.checked_at:=NULL;NEW.check_note:=NULL;RETURN NEW; END IF;
  IF OLD.status='Approved' AND NEW.status='Cancelled' AND length(btrim(coalesce(NEW.cancel_reason,'')))>=10 AND erp_private.firm_pay_may(NEW.firm_id,'Approve') THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'That step does not follow from the status of this fee, or you do not hold the permission for it.' USING ERRCODE='42501';
 END IF;
 IF OLD.status='Approved' AND NEW.status='Paid' AND n-ARRAY['status','paid_on','paid_reference','paid_by','confirmed_at','wht_due_on','revision']=o-ARRAY['status','paid_on','paid_reference','paid_by','confirmed_at','wht_due_on','revision'] THEN
  IF NEW.paid_by IS DISTINCT FROM me OR me=OLD.prepared_by OR NOT erp_private.firm_pay_may(NEW.firm_id,'Payment') OR NEW.paid_on>today OR NEW.paid_on<OLD.invoice_date OR length(btrim(coalesce(NEW.paid_reference,'')))<3 THEN RAISE EXCEPTION 'A person with permission to confirm payments, who did not prepare the fee, records the payment.' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS(SELECT 1 FROM erp_private.firm_pay_files f WHERE f.claim_id=NEW.claim_id AND f.kind='Payment evidence') THEN RAISE EXCEPTION 'Attach the proof of payment first. The confirmation is issued only after it.' USING ERRCODE='23514'; END IF;
  IF OLD.wht>0 AND NEW.wht_due_on IS NULL THEN RAISE EXCEPTION 'Set the day the withholding tax is due.' USING ERRCODE='23514'; END IF;
  NEW.confirmed_at:=now();RETURN NEW;
 END IF;
 IF OLD.status IN('Approved','Paid') AND NEW.status=OLD.status THEN
  IF n-ARRAY['journal_on','journal_reference','journal_by','revision']=o-ARRAY['journal_on','journal_reference','journal_by','revision'] AND OLD.journal_on IS NULL AND NEW.journal_on<=today AND NEW.journal_by=me AND length(btrim(coalesce(NEW.journal_reference,'')))>=3 AND erp_private.firm_pay_may(NEW.firm_id,'Journal') THEN RETURN NEW; END IF;
  IF n-ARRAY['wht_paid_on','wht_reference','wht_paid_by','revision']=o-ARRAY['wht_paid_on','wht_reference','wht_paid_by','revision'] AND OLD.status='Paid' AND OLD.wht>0 AND OLD.wht_paid_on IS NULL AND NEW.wht_paid_on BETWEEN OLD.paid_on AND today AND NEW.wht_paid_by=me AND length(btrim(coalesce(NEW.wht_reference,'')))>=3 AND erp_private.firm_pay_may(NEW.firm_id,'Payment') THEN RETURN NEW; END IF;
  IF n-ARRAY['certificate_number','certificate_on','certificate_by','revision']=o-ARRAY['certificate_number','certificate_on','certificate_by','revision'] AND OLD.certificate_number IS NULL AND OLD.wht_paid_on IS NOT NULL AND length(btrim(coalesce(NEW.certificate_number,'')))>=5 AND NEW.certificate_on<=today AND NEW.certificate_by=me AND erp_private.firm_pay_may(NEW.firm_id,'Payment')
   AND EXISTS(SELECT 1 FROM erp_private.firm_pay_files f WHERE f.claim_id=NEW.claim_id AND f.kind='KRA certificate') THEN RETURN NEW; END IF;
 END IF;
 RAISE EXCEPTION 'That step does not follow from the status of this fee, or you do not hold the permission for it.' USING ERRCODE='42501';
END $$;
CREATE FUNCTION erp_private.firm_pay_file_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;f uuid;s text;own uuid;
BEGIN
 IF NEW.kind='Contract' THEN SELECT c.firm_id,c.state,c.staff_id INTO f,s,own FROM erp_private.firm_consultants c WHERE c.consultant_id=NEW.consultant_id;
 ELSE SELECT x.firm_id,x.status,c.staff_id INTO f,s,own FROM erp_private.firm_fee_claims x JOIN erp_private.firm_consultants c USING(consultant_id) WHERE x.claim_id=NEW.claim_id; END IF;
 IF f IS DISTINCT FROM NEW.firm_id OR NEW.uploaded_by IS DISTINCT FROM me OR me IS NOT DISTINCT FROM own THEN RAISE EXCEPTION 'This file cannot be added to that record.' USING ERRCODE='42501'; END IF;
 IF NOT (CASE NEW.kind WHEN 'Contract' THEN s<>'Ended' AND erp_private.firm_pay_may(f,'Records') WHEN 'Invoice' THEN s='Draft' AND erp_private.firm_pay_may(f,'Prepare')
  WHEN 'Payment evidence' THEN s='Approved' AND erp_private.firm_pay_may(f,'Payment') ELSE s='Paid' AND erp_private.firm_pay_may(f,'Payment') END) THEN RAISE EXCEPTION 'This file is added at another step, or by a person with that permission.' USING ERRCODE='42501'; END IF;
 NEW.uploaded_at:=now();RETURN NEW;
END $$;

-- What a person may see about themselves. Nothing here takes a name or a staff number, so it can only ever answer about the signed-in person.
CREATE FUNCTION erp_private.firm_pay_own_slips() RETURNS TABLE(line_id uuid,firm_id uuid,month date,payment_date date,net numeric,slip jsonb,revision_no integer,approved_at timestamptz) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN RETURN QUERY SELECT l.line_id,l.firm_id,r.month,r.payment_date,l.net,l.slip,r.revision_no,r.approved_at FROM erp_private.firm_pay_lines l JOIN erp_private.firm_pay_runs r USING(run_id) WHERE l.staff_id=(erp_private.actor()).staff_id AND r.status='Approved' ORDER BY r.month DESC; END $$;
CREATE FUNCTION erp_private.firm_pay_own_p9() RETURNS TABLE(card_id uuid,firm_id uuid,tax_year integer,version integer,released_at timestamptz,card jsonb) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN RETURN QUERY SELECT c.card_id,c.firm_id,s.tax_year,s.version,s.reviewed_at,c.card FROM erp_private.firm_p9_cards c JOIN erp_private.firm_p9_sets s USING(set_id) WHERE c.staff_id=(erp_private.actor()).staff_id AND s.status='Released' ORDER BY s.tax_year DESC; END $$;
CREATE FUNCTION erp_private.firm_pay_own_fees() RETURNS TABLE(claim_id uuid,fee jsonb) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN RETURN QUERY SELECT x.claim_id,to_jsonb(x)-ARRAY['prepared_by','checked_by','approved_by','paid_by','journal_by','wht_paid_by','certificate_by','check_note','return_note','journal_on','journal_reference','cost_centre','revision']||jsonb_build_object('consultant_name',c.legal_name,'consultant_pin',c.tax_pin,'residency',c.residency,'contract_reference',c.contract_reference,
  'certificate_file',(SELECT f.file_id FROM erp_private.firm_pay_files f WHERE f.claim_id=x.claim_id AND f.kind='KRA certificate' ORDER BY f.uploaded_at DESC LIMIT 1))
 FROM erp_private.firm_fee_claims x JOIN erp_private.firm_consultants c USING(consultant_id) WHERE c.staff_id=(erp_private.actor()).staff_id AND x.status='Paid' ORDER BY x.paid_on DESC; END $$;
-- The certificate KRA issued for the person's own fee.
CREATE FUNCTION erp_private.firm_pay_own_file(p_file uuid) RETURNS TABLE(object_key text,file_name text,firm_id uuid) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN RETURN QUERY SELECT f.object_key,f.file_name,f.firm_id FROM erp_private.firm_pay_files f JOIN erp_private.firm_fee_claims x USING(claim_id) JOIN erp_private.firm_consultants c ON c.consultant_id=x.consultant_id WHERE f.file_id=p_file AND f.kind='KRA certificate' AND x.certificate_number IS NOT NULL AND c.staff_id=(erp_private.actor()).staff_id; END $$;
CREATE FUNCTION erp_private.firm_pay_seen(p_firm uuid,p_subject text,p_record uuid,p_action text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF (erp_private.actor()).staff_id IS NULL OR p_action NOT IN('Opened','Downloaded') THEN RAISE EXCEPTION 'Not available.' USING ERRCODE='42501'; END IF;
 INSERT INTO erp_private.firm_pay_events(firm_id,staff_id,subject,record_id,action) VALUES(p_firm,(erp_private.actor()).staff_id,p_subject,p_record,p_action);
END $$;

DO $do$ DECLARE t text;k text;guard text;w text;reads text;adds text;edits text;
BEGIN
 FOR t,k,guard,w,reads,adds,edits IN SELECT * FROM (VALUES
  ('firm_pay_grants','grant_id','firm_pay_grant_guard','Permission','','',''),
  ('firm_pay_people','person_id','firm_pay_record_guard','Employee','''Records'',''Prepare'',''Check'',''Approve'',''Payment''','''Records''','''Records'',''Approve'''),
  ('firm_pay_rates','rate_id','firm_pay_rate_guard','Pay','''Records'',''Prepare'',''Check'',''Approve''','''Records''','''Approve'''),
  ('firm_pay_runs','run_id','firm_pay_run_guard','Payroll','''Prepare'',''Check'',''Approve'',''Journal'',''Payment''','''Prepare''','''Prepare'',''Check'',''Approve'',''Journal'',''Payment'''),
  ('firm_pay_lines','','firm_pay_part_guard','','''Prepare'',''Check'',''Approve'',''Payment''','''Prepare''',''),
  ('firm_pay_returns','return_id','firm_pay_part_guard','Statutory return','''Prepare'',''Check'',''Approve'',''Journal'',''Payment''','''Approve''','''Prepare'',''Approve'',''Payment'''),
  ('firm_p9_sets','set_id','firm_p9_guard','P9 cards','''Prepare'',''Check'',''Approve''','''Prepare''','''Approve'''),
  ('firm_p9_cards','','firm_p9_card_guard','','''Prepare'',''Check'',''Approve''','''Prepare''',''),
  ('firm_consultants','consultant_id','firm_pay_record_guard','Consultant','''Records'',''Prepare'',''Check'',''Approve'',''Journal'',''Payment''','''Records''','''Records'',''Approve'''),
  ('firm_fee_claims','claim_id','firm_fee_guard','Consultant fee','''Prepare'',''Check'',''Approve'',''Journal'',''Payment''','''Prepare''','''Prepare'',''Check'',''Approve'',''Journal'',''Payment'''),
  ('firm_pay_files','file_id','firm_pay_file_guard','File','''Records'',''Prepare'',''Check'',''Approve'',''Payment''','''Records'',''Prepare'',''Payment''','')) v(a,b,c,d,e,f,g) LOOP
  EXECUTE format('CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.%I()',t,guard);
  IF k<>'' THEN EXECUTE format('CREATE TRIGGER firm_pay_log AFTER INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.firm_pay_log(%L,%L)',t,k,w); END IF;
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
  EXECUTE format('GRANT SELECT,INSERT%s ON erp_private.%I TO erp_api',CASE WHEN t IN('firm_pay_lines','firm_p9_cards','firm_pay_files') THEN '' ELSE ',UPDATE' END,t);
  IF reads<>'' THEN
   EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR SELECT TO erp_api USING(erp_private.firm_pay_may(firm_id,%s))',t||'_read',t,reads);
   EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR INSERT TO erp_api WITH CHECK(erp_private.firm_pay_may(firm_id,%s))',t||'_add',t,adds);
   IF edits<>'' THEN EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR UPDATE TO erp_api USING(erp_private.firm_pay_may(firm_id,%s)) WITH CHECK(erp_private.firm_pay_may(firm_id,%s))',t||'_change',t,edits,edits); END IF;
  END IF;
 END LOOP;
 FOREACH t IN ARRAY ARRAY['firm_pay_grants','firm_pay_people','firm_pay_rates','firm_pay_runs','firm_pay_lines','firm_pay_returns','firm_p9_sets','firm_p9_cards','firm_consultants','firm_fee_claims','firm_pay_files','firm_pay_events'] LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);
 END LOOP;
END $do$;
CREATE FUNCTION erp_private.firm_pay_partner(p_firm uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN RETURN coalesce((erp_private.actor()).category_code='PARTNER',false) AND EXISTS(SELECT 1 FROM erp_private.staff_firm_access x WHERE x.staff_id=(erp_private.actor()).staff_id AND x.firm_id=p_firm AND x.deleted_at IS NULL); END $$;
CREATE POLICY firm_pay_grants_read ON erp_private.firm_pay_grants FOR SELECT TO erp_api USING(staff_id=(erp_private.actor()).staff_id OR erp_private.firm_pay_partner(firm_id));
CREATE POLICY firm_pay_grants_add ON erp_private.firm_pay_grants FOR INSERT TO erp_api WITH CHECK(erp_private.firm_pay_partner(firm_id));
CREATE POLICY firm_pay_grants_end ON erp_private.firm_pay_grants FOR UPDATE TO erp_api USING(erp_private.firm_pay_partner(firm_id));
GRANT SELECT ON erp_private.firm_pay_events TO erp_api;
CREATE POLICY firm_pay_events_read ON erp_private.firm_pay_events FOR SELECT TO erp_api USING(erp_private.firm_pay_partner(firm_id) OR erp_private.firm_pay_may(firm_id,'Approve'));
CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON erp_private.firm_pay_events FOR EACH ROW EXECUTE FUNCTION erp_private.reject_audit_change();

DO $do$ DECLARE f regprocedure;BEGIN
 FOR f IN SELECT p.oid::regprocedure FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='erp_private' AND (p.proname LIKE 'firm\_pay\_%' OR p.proname LIKE 'firm\_p9\_%' OR p.proname='firm_fee_guard') LOOP
  EXECUTE 'REVOKE ALL ON FUNCTION '||f||' FROM PUBLIC,anon,authenticated,service_role';EXECUTE 'GRANT EXECUTE ON FUNCTION '||f||' TO erp_api';
 END LOOP;
END $do$;
COMMENT ON TABLE erp_private.firm_pay_people IS 'Employees of our own firms. Changes are listed in firm_pay_events by field name only and are not copied into audit_events, because they hold pay and bank details.';
