-- Withholding VAT an appointed agent keeps back from its suppliers, taken from the original purchase invoice.
-- The KRA withholding VAT template is uploaded; each line finds its purchase by supplier PIN and invoice number, and the routing and TB codes stay the ones of that purchase. No code is typed,
-- stored or changed here: a line only points at its purchase rows. A line without a purchase waits, a doubtful one goes to the exceptions, and only an approved agent can record any.
-- 21030 is owed to KRA from the payment date, so a purchase that still waits for its codes does not hold back the liability. The codes are settled in the ordinary purchase mapping.

-- 21030 follows the agent appointment as well as VAT registration.
INSERT INTO erp_private.statutory_tag_obligations(tag,obligation_code) VALUES('WHTVAT','Withholding VAT agent');
UPDATE erp_private.account_catalog SET statutory_tags=ARRAY['VAT','WHTVAT'] WHERE code='21030';

-- An appointed agent on a date: a Verified tax profile and the obligation itself, both in force on that date.
CREATE FUNCTION erp_private.wht_vat_agent_on(p_client uuid,p_on date) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM erp_private.client_tax_obligations o JOIN erp_private.client_tax_profiles v USING(profile_id)
  WHERE o.client_id=p_client AND o.obligation_code='Withholding VAT agent' AND o.is_selected AND o.registered='YES' AND o.applicable='YES' AND o.client_status NOT IN('DEREGISTERED','NOT_REGISTERED')
   AND p_on BETWEEN o.effective_from AND o.effective_to AND v.status='Verified' AND v.deleted_at IS NULL AND p_on BETWEEN v.effective_from AND v.effective_to) $$;
CREATE FUNCTION erp_private.wht_vat_agent_dates(p_client uuid,p_dates date[]) RETURNS TABLE(on_date date,is_agent boolean) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT d,erp_private.wht_vat_agent_on(p_client,d) FROM unnest(p_dates) d WHERE erp_private.client_allowed(p_client) $$;

CREATE FUNCTION erp_private.wht_vat_number(p text) RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT CASE WHEN p ~ '^-?[0-9]+(\.[0-9]+)?$' THEN p::numeric ELSE 0 END $$;
-- Only a supply that carries VAT is withheld on: standard or reduced rate, or VAT shown while the category is still unconfirmed.
CREATE FUNCTION erp_private.wht_vat_taxable_row(n jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(n->>'vat_category','') IN('16%','8%') OR coalesce(n->>'vat_category','') NOT IN('0%','Exempt') AND erp_private.wht_vat_number(n->>'vat')<>0 $$;

-- Purchase rows of a client by invoice number (compared without spaces, signs, capitals or leading zeros), or by row. A credit note is listed under the invoice it corrects.
-- Reads only projects the person may open. Rows of a replaced file are returned by id only, marked archived.
CREATE FUNCTION erp_private.wht_vat_purchases(p_client uuid,p_invoices jsonb,p_rows jsonb) RETURNS TABLE(row_id uuid,project_id uuid,dataset text,source_row integer,invoice_key text,is_credit boolean,taxable boolean,
 net numeric,vat numeric,normalized jsonb,route integer,category_code text,account_code text,period_start date,archived boolean,posted boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH k AS MATERIALIZED (SELECT DISTINCT erp_private.sales_invoice_key(x) AS v FROM jsonb_array_elements_text(p_invoices) x),
 i AS MATERIALIZED (SELECT coalesce(array_agg(x::uuid),'{}') AS ids FROM jsonb_array_elements_text(p_rows) x),
 r AS MATERIALIZED (SELECT w.*,b.period_start AS starts,b.archived_at IS NOT NULL AS gone,coalesce(w.normalized->>'document_type','')='Credit note' OR erp_private.wht_vat_number(w.normalized->>'amount')<0 AS credit
  FROM erp_private.workbook_rows w JOIN erp_private.workbook_batches b USING(batch_id) WHERE w.client_id=p_client AND w.dataset IN('Purchases','Expenditure') AND NOT w.is_split_parent AND (b.archived_at IS NULL OR w.row_id=ANY((SELECT ids FROM i)::uuid[]))),
 q AS MATERIALIZED (SELECT r.*,erp_private.sales_invoice_key(CASE WHEN r.credit THEN r.normalized->>'original_invoice' ELSE r.normalized->>'invoice' END) AS key FROM r)
 SELECT q.row_id,q.project_id,q.dataset,q.source_row,q.key,q.credit,erp_private.wht_vat_taxable_row(q.normalized),erp_private.wht_vat_number(q.normalized->>'amount'),erp_private.wht_vat_number(q.normalized->>'vat'),
  q.normalized,q.route,q.category_code,q.account_code,q.starts,q.gone,
  EXISTS(SELECT 1 FROM erp_private.ledger_sources s JOIN erp_private.ledger_journals j USING(journal_id) WHERE s.source_kind='Workbook row' AND s.source_key=q.row_id::text AND j.status='Posted'
   AND NOT EXISTS(SELECT 1 FROM erp_private.ledger_journals x WHERE x.reversal_of=j.journal_id AND x.status='Posted'))
 FROM q WHERE (q.row_id=ANY((SELECT ids FROM i)::uuid[]) OR q.key<>'' AND q.key IN(SELECT v FROM k)) AND erp_private.project_allowed(q.project_id)
$$;
-- What can still be withheld on: the taxable amount of the rows less the credit notes against the same supplier invoice.
CREATE FUNCTION erp_private.wht_vat_taxable(p_client uuid,p_rows uuid[]) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH t AS MATERIALIZED (SELECT w.normalized AS n FROM erp_private.workbook_rows w WHERE w.row_id=ANY(p_rows) AND w.client_id=p_client AND erp_private.wht_vat_taxable_row(w.normalized))
 SELECT coalesce((SELECT sum(erp_private.wht_vat_number(n->>'amount')) FROM t),0)-coalesce((SELECT sum(abs(erp_private.wht_vat_number(c.normalized->>'amount'))) FROM erp_private.workbook_rows c JOIN erp_private.workbook_batches b USING(batch_id)
  WHERE c.client_id=p_client AND c.dataset IN('Purchases','Expenditure') AND b.archived_at IS NULL AND NOT c.is_split_parent AND (coalesce(c.normalized->>'document_type','')='Credit note' OR erp_private.wht_vat_number(c.normalized->>'amount')<0)
   AND erp_private.wht_vat_taxable_row(c.normalized) AND EXISTS(SELECT 1 FROM t WHERE erp_private.sales_invoice_key(t.n->>'invoice')<>'' AND erp_private.sales_invoice_key(t.n->>'invoice')=erp_private.sales_invoice_key(c.normalized->>'original_invoice')
    AND upper(btrim(coalesce(t.n->>'party_pin','')))=upper(btrim(coalesce(c.normalized->>'party_pin',''))))),0)
$$;

-- The recorded lines: linked to the purchase, and to the month's journal once drafted. The whole shilling is what KRA's workbook charges, so it is what is owed and what 21030 carries.
ALTER TABLE erp_private.wht_vat_agent_lines ADD COLUMN purchase_row_ids uuid[],ADD COLUMN journal_id uuid REFERENCES erp_private.ledger_journals ON DELETE RESTRICT,
 ADD COLUMN vat_whole numeric(16,0) GENERATED ALWAYS AS (ceil(invoice_net*rate/100)) STORED;
ALTER TABLE erp_private.wht_vat_agent_lines DROP CONSTRAINT wht_vat_agent_lines_vat_basis_check;
ALTER TABLE erp_private.wht_vat_agent_lines ADD CONSTRAINT wht_vat_agent_lines_vat_basis_check CHECK(vat_basis IN('KRA purchases CSV','Invoice sighted','Matched purchase')),
 ADD CONSTRAINT wht_vat_agent_lines_purchase_check CHECK((vat_basis='Matched purchase')=(coalesce(cardinality(purchase_row_ids),0)>0));
CREATE INDEX wht_vat_agent_journal_idx ON erp_private.wht_vat_agent_lines(journal_id) WHERE journal_id IS NOT NULL;
CREATE INDEX wht_vat_agent_purchase_idx ON erp_private.wht_vat_agent_lines USING gin(purchase_row_ids) WHERE status='Active';

CREATE FUNCTION erp_private.wht_vat_journal_state(p_journal uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN EXISTS(SELECT 1 FROM erp_private.ledger_journals x WHERE x.reversal_of=j.journal_id AND x.status='Posted') THEN 'Reversed' ELSE j.status END FROM erp_private.ledger_journals j WHERE j.journal_id=p_journal $$;

CREATE OR REPLACE FUNCTION erp_private.wht_vat_agent_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cap numeric; used numeric;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NOT EXISTS(SELECT 1 FROM erp_private.projects p WHERE p.project_id=NEW.project_id AND p.client_id=NEW.client_id AND p.deleted_at IS NULL AND p.status<>'Archived') THEN RAISE EXCEPTION 'Use the active project of this client.' USING ERRCODE='23514'; END IF;
  IF NEW.status<>'Active' OR NEW.journal_id IS NOT NULL THEN RAISE EXCEPTION 'A schedule line starts as active and outside any journal.' USING ERRCODE='23514'; END IF;
  IF NEW.vat_basis<>'Matched purchase' THEN RAISE EXCEPTION 'Withholding VAT is recorded from the original purchase invoice.' USING ERRCODE='23514'; END IF;
  IF NOT erp_private.wht_vat_agent_on(NEW.client_id,NEW.payment_date) THEN RAISE EXCEPTION 'This client has no verified appointment as a withholding VAT agent on %.',NEW.payment_date USING ERRCODE='23514'; END IF;
  IF (SELECT count(*) FROM erp_private.workbook_rows w JOIN erp_private.workbook_batches b USING(batch_id) WHERE w.row_id=ANY(NEW.purchase_row_ids) AND w.client_id=NEW.client_id AND w.dataset IN('Purchases','Expenditure') AND NOT w.is_split_parent AND b.archived_at IS NULL)
    <>cardinality(NEW.purchase_row_ids) THEN RAISE EXCEPTION 'The purchase invoice must be a current purchase of this client.' USING ERRCODE='23514'; END IF;
  -- Part payments of one invoice together never pass its taxable amount, so nothing is withheld twice.
  PERFORM pg_advisory_xact_lock(hashtextextended('wht_vat:'||NEW.client_id::text,0));
  cap:=erp_private.wht_vat_taxable(NEW.client_id,NEW.purchase_row_ids);
  SELECT coalesce(sum(l.invoice_net),0) INTO used FROM erp_private.wht_vat_agent_lines l WHERE l.client_id=NEW.client_id AND l.status='Active' AND (l.purchase_row_ids && NEW.purchase_row_ids
   OR l.purchase_row_ids IS NULL AND l.supplier_pin=NEW.supplier_pin AND erp_private.sales_invoice_key(l.invoice_no)=erp_private.sales_invoice_key(NEW.invoice_no));
  IF used+NEW.invoice_net>cap THEN RAISE EXCEPTION 'The payments of this invoice would pass its taxable amount of %.',cap USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF OLD.status='Voided' THEN RAISE EXCEPTION 'A voided schedule line is closed.' USING ERRCODE='23514'; END IF;
 IF ROW(NEW.client_id,NEW.project_id,NEW.period_month,NEW.supplier_pin,NEW.supplier_name,NEW.invoice_no,NEW.invoice_date,NEW.invoice_net,NEW.payment_date,NEW.rate_id,NEW.rate,NEW.vat_withheld,NEW.vat_basis,NEW.csv_line_id,NEW.evidence_reference,NEW.prepared_by,NEW.created_at,NEW.purchase_row_ids)
    IS DISTINCT FROM ROW(OLD.client_id,OLD.project_id,OLD.period_month,OLD.supplier_pin,OLD.supplier_name,OLD.invoice_no,OLD.invoice_date,OLD.invoice_net,OLD.payment_date,OLD.rate_id,OLD.rate,OLD.vat_withheld,OLD.vat_basis,OLD.csv_line_id,OLD.evidence_reference,OLD.prepared_by,OLD.created_at,OLD.purchase_row_ids)
 THEN RAISE EXCEPTION 'A schedule line is never edited: void it with a reason and enter it again.' USING ERRCODE='23514'; END IF;
 IF NEW.status='Active' THEN
  IF NEW.journal_id IS NOT DISTINCT FROM OLD.journal_id THEN RAISE EXCEPTION 'The only changes to a schedule line are voiding it and entering it in a journal.' USING ERRCODE='23514'; END IF;
  IF coalesce(erp_private.wht_vat_journal_state(OLD.journal_id),'Reversed')<>'Reversed' THEN RAISE EXCEPTION 'This line is already in a journal.' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS(SELECT 1 FROM erp_private.ledger_journals j JOIN erp_private.projects p USING(project_id) WHERE j.journal_id=NEW.journal_id AND p.client_id=NEW.client_id AND j.status IN('Draft','Returned') AND j.generated AND j.source_snapshot->>'kind'='Withholding VAT') THEN
   RAISE EXCEPTION 'A schedule line enters only a draft withholding VAT journal of this client.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.journal_id IS DISTINCT FROM OLD.journal_id THEN RAISE EXCEPTION 'The only changes to a schedule line are voiding it and entering it in a journal.' USING ERRCODE='23514'; END IF;
 IF erp_private.wht_vat_journal_state(OLD.journal_id) IN('Submitted','Posted') THEN RAISE EXCEPTION 'This line is in a submitted or posted journal. Return or reverse the journal first.' USING ERRCODE='23514'; END IF;
 IF NEW.voided_by IS DISTINCT FROM (erp_private.actor()).staff_id THEN RAISE EXCEPTION 'The voiding is recorded against the person who does it.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

-- The month's journal moves only what is owed to the supplier (20000) to what is owed to KRA (21030), and agrees with its lines when it is sent for review.
CREATE FUNCTION erp_private.wht_vat_journal_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE owed numeric;
BEGIN
 SELECT coalesce(sum(vat_whole),0) INTO owed FROM erp_private.wht_vat_agent_lines WHERE journal_id=NEW.journal_id AND status='Active';
 IF EXISTS(SELECT 1 FROM erp_private.ledger_lines WHERE journal_id=NEW.journal_id AND debit+credit>0 AND NOT (account_code='20000' AND debit>0 OR account_code='21030' AND credit>0))
   OR owed IS DISTINCT FROM (SELECT coalesce(sum(credit),0) FROM erp_private.ledger_lines WHERE journal_id=NEW.journal_id) THEN
  RAISE EXCEPTION 'The withholding VAT lines changed after this journal was drafted. Draft it again from the withholding VAT schedule.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER wht_vat_journal_guard BEFORE UPDATE OF status ON erp_private.ledger_journals FOR EACH ROW WHEN (NEW.status='Submitted' AND OLD.status<>'Submitted' AND NEW.source_snapshot->>'kind'='Withholding VAT') EXECUTE FUNCTION erp_private.wht_vat_journal_guard();

-- What was uploaded, line by line, and what became of it.
CREATE TABLE erp_private.wht_vat_uploads(
 upload_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),client_id uuid NOT NULL REFERENCES erp_private.clients ON DELETE RESTRICT,project_id uuid NOT NULL REFERENCES erp_private.projects ON DELETE RESTRICT,
 file_name text NOT NULL CHECK(length(btrim(file_name)) BETWEEN 1 AND 200),file_sha256 text CHECK(file_sha256 ~ '^[0-9a-f]{64}$'),line_count integer NOT NULL CHECK(line_count>0),duplicate_count integer NOT NULL DEFAULT 0 CHECK(duplicate_count>=0),
 uploaded_by uuid NOT NULL REFERENCES erp_private.staff_members ON DELETE RESTRICT,uploaded_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX wht_vat_uploads_client_idx ON erp_private.wht_vat_uploads(client_id,uploaded_at);
CREATE INDEX wht_vat_uploads_project_idx ON erp_private.wht_vat_uploads(project_id);
CREATE INDEX wht_vat_uploads_by_idx ON erp_private.wht_vat_uploads(uploaded_by);
CREATE TABLE erp_private.wht_vat_upload_lines(
 line_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),upload_id uuid NOT NULL REFERENCES erp_private.wht_vat_uploads ON DELETE RESTRICT,
 client_id uuid NOT NULL REFERENCES erp_private.clients ON DELETE RESTRICT,project_id uuid NOT NULL REFERENCES erp_private.projects ON DELETE RESTRICT,source_row integer NOT NULL CHECK(source_row>0),
 supplier_pin text NOT NULL CHECK(supplier_pin ~ '^[A-Z][0-9]{9}[A-Z]$'),supplier_name text NOT NULL DEFAULT '',invoice_no text NOT NULL CHECK(length(btrim(invoice_no)) BETWEEN 1 AND 40),invoice_date date NOT NULL,
 invoice_net numeric(16,2) NOT NULL CHECK(invoice_net>0),payment_date date NOT NULL CHECK(payment_date>=invoice_date),file_rate numeric(7,3),file_withheld numeric(16,2),
 state text NOT NULL CHECK(state IN('Recorded','Held','Exception','Awaiting confirmation','Withdrawn')),reason_code text NOT NULL DEFAULT '',reason text NOT NULL DEFAULT '',
 chosen_row_ids uuid[],chosen_by uuid REFERENCES erp_private.staff_members ON DELETE RESTRICT,chosen_reason text,
 agent_line_id uuid REFERENCES erp_private.wht_vat_agent_lines ON DELETE RESTRICT,settled_by uuid REFERENCES erp_private.staff_members ON DELETE RESTRICT,settled_at timestamptz,settled_note text,created_at timestamptz NOT NULL DEFAULT now(),
 CHECK((state='Recorded')=(agent_line_id IS NOT NULL)),CHECK(state<>'Awaiting confirmation' OR cardinality(chosen_row_ids)>0 AND chosen_by IS NOT NULL AND length(btrim(chosen_reason)) BETWEEN 10 AND 500),
 CHECK(state<>'Withdrawn' OR settled_by IS NOT NULL AND length(btrim(settled_note)) BETWEEN 10 AND 500),CHECK(state NOT IN('Held','Exception') OR length(reason)>0));
CREATE INDEX wht_vat_upload_lines_client_idx ON erp_private.wht_vat_upload_lines(client_id,state,payment_date);
CREATE INDEX wht_vat_upload_lines_project_idx ON erp_private.wht_vat_upload_lines(project_id,payment_date) WHERE state IN('Held','Exception','Awaiting confirmation');
CREATE INDEX wht_vat_upload_lines_upload_idx ON erp_private.wht_vat_upload_lines(upload_id);
CREATE UNIQUE INDEX wht_vat_upload_lines_agent_uidx ON erp_private.wht_vat_upload_lines(agent_line_id) WHERE agent_line_id IS NOT NULL;
CREATE INDEX wht_vat_upload_lines_chosen_idx ON erp_private.wht_vat_upload_lines(chosen_by) WHERE chosen_by IS NOT NULL;
CREATE INDEX wht_vat_upload_lines_settled_idx ON erp_private.wht_vat_upload_lines(settled_by) WHERE settled_by IS NOT NULL;
CREATE FUNCTION erp_private.wht_vat_upload_line_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); g erp_private.wht_vat_agent_lines;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.state NOT IN('Recorded','Held','Exception') OR NEW.chosen_by IS NOT NULL OR NEW.settled_by IS NOT NULL THEN RAISE EXCEPTION 'An uploaded line starts as recorded, held or an exception.' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS(SELECT 1 FROM erp_private.wht_vat_uploads u WHERE u.upload_id=NEW.upload_id AND u.client_id=NEW.client_id AND u.project_id=NEW.project_id) THEN RAISE EXCEPTION 'The line and its file belong to the same project.' USING ERRCODE='23514'; END IF;
 ELSE
  IF OLD.state IN('Recorded','Withdrawn') THEN RAISE EXCEPTION 'This uploaded line is settled.' USING ERRCODE='23514'; END IF;
  IF (NEW.line_id,NEW.upload_id,NEW.client_id,NEW.project_id,NEW.source_row,NEW.supplier_pin,NEW.supplier_name,NEW.invoice_no,NEW.invoice_date,NEW.invoice_net,NEW.payment_date,NEW.file_rate,NEW.file_withheld,NEW.created_at)
    IS DISTINCT FROM (OLD.line_id,OLD.upload_id,OLD.client_id,OLD.project_id,OLD.source_row,OLD.supplier_pin,OLD.supplier_name,OLD.invoice_no,OLD.invoice_date,OLD.invoice_net,OLD.payment_date,OLD.file_rate,OLD.file_withheld,OLD.created_at) THEN
   RAISE EXCEPTION 'An uploaded line stays as it was in the file.' USING ERRCODE='23514'; END IF;
  IF NEW.settled_by IS DISTINCT FROM OLD.settled_by AND NEW.settled_by IS DISTINCT FROM a.staff_id THEN RAISE EXCEPTION 'The decision is recorded against the person who takes it.' USING ERRCODE='23514'; END IF;
  IF OLD.state='Awaiting confirmation' THEN
   IF (NEW.chosen_row_ids,NEW.chosen_by,NEW.chosen_reason) IS DISTINCT FROM (OLD.chosen_row_ids,OLD.chosen_by,OLD.chosen_reason) THEN RAISE EXCEPTION 'The chosen purchase stays as proposed until it is decided.' USING ERRCODE='23514'; END IF;
   IF NEW.state<>'Withdrawn' AND (a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER') OR a.staff_id=OLD.chosen_by OR NEW.settled_by IS DISTINCT FROM a.staff_id) THEN
    RAISE EXCEPTION 'A Manager or Partner other than the person who chose the purchase confirms it.' USING ERRCODE='42501'; END IF;
  ELSIF NEW.state='Awaiting confirmation' AND NEW.chosen_by IS DISTINCT FROM a.staff_id THEN RAISE EXCEPTION 'The choice is recorded against the person who makes it.' USING ERRCODE='23514'; END IF;
 END IF;
 IF NEW.state='Recorded' THEN
  SELECT * INTO g FROM erp_private.wht_vat_agent_lines WHERE line_id=NEW.agent_line_id;
  IF (g.client_id,g.project_id,g.supplier_pin,g.invoice_net,g.payment_date) IS DISTINCT FROM (NEW.client_id,NEW.project_id,NEW.supplier_pin,NEW.invoice_net,NEW.payment_date) THEN RAISE EXCEPTION 'The recorded line differs from the uploaded one.' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER wht_vat_upload_line_guard BEFORE INSERT OR UPDATE ON erp_private.wht_vat_upload_lines FOR EACH ROW EXECUTE FUNCTION erp_private.wht_vat_upload_line_guard();

-- Which payment to KRA settles which month of withholding. The payment is a bank line mapped to 21030 and posts through the bank journal; this link posts nothing.
CREATE TABLE erp_private.wht_vat_remittances(
 link_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),client_id uuid NOT NULL REFERENCES erp_private.clients ON DELETE RESTRICT,project_id uuid NOT NULL REFERENCES erp_private.projects ON DELETE RESTRICT,
 period_month date NOT NULL CHECK(date_trunc('month',period_month)::date=period_month),bank_row_id uuid NOT NULL REFERENCES erp_private.workbook_rows(row_id) ON DELETE RESTRICT,amount numeric(16,2) NOT NULL CHECK(amount>0),
 prn text CHECK(prn ~ '^[A-Za-z0-9-]{3,60}$'),linked_by uuid NOT NULL REFERENCES erp_private.staff_members ON DELETE RESTRICT,linked_at timestamptz NOT NULL DEFAULT now(),
 removed_by uuid REFERENCES erp_private.staff_members ON DELETE RESTRICT,removed_at timestamptz,removed_reason text,
 CHECK((removed_at IS NULL)=(removed_by IS NULL)),CHECK(removed_at IS NULL AND removed_reason IS NULL OR length(btrim(removed_reason)) BETWEEN 10 AND 1000));
CREATE UNIQUE INDEX wht_vat_remittances_live ON erp_private.wht_vat_remittances(client_id,period_month,bank_row_id) WHERE removed_at IS NULL;
CREATE INDEX wht_vat_remittances_row_idx ON erp_private.wht_vat_remittances(bank_row_id);
CREATE INDEX wht_vat_remittances_project_idx ON erp_private.wht_vat_remittances(project_id);
CREATE INDEX wht_vat_remittances_by_idx ON erp_private.wht_vat_remittances(linked_by);
CREATE INDEX wht_vat_remittances_removed_idx ON erp_private.wht_vat_remittances(removed_by) WHERE removed_by IS NOT NULL;
CREATE FUNCTION erp_private.wht_vat_remittance_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r record; linked numeric; owed numeric;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF OLD.removed_at IS NOT NULL OR NEW.removed_at IS NULL OR (NEW.link_id,NEW.client_id,NEW.project_id,NEW.period_month,NEW.bank_row_id,NEW.amount,NEW.prn,NEW.linked_by,NEW.linked_at) IS DISTINCT FROM (OLD.link_id,OLD.client_id,OLD.project_id,OLD.period_month,OLD.bank_row_id,OLD.amount,OLD.prn,OLD.linked_by,OLD.linked_at)
    OR NEW.removed_by IS DISTINCT FROM (erp_private.actor()).staff_id THEN RAISE EXCEPTION 'A payment link is never changed: remove it with a reason and link again.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 SELECT w.client_id,w.dataset,w.account_code,w.is_split_parent,b.archived_at,erp_private.wht_vat_number(w.normalized->>'debit') AS paid INTO r FROM erp_private.workbook_rows w JOIN erp_private.workbook_batches b USING(batch_id) WHERE w.row_id=NEW.bank_row_id;
 IF r IS NULL OR r.dataset<>'Bank' OR r.client_id<>NEW.client_id OR r.archived_at IS NOT NULL OR r.is_split_parent OR r.account_code IS DISTINCT FROM '21030' OR r.paid<=0 THEN
  RAISE EXCEPTION 'Choose a payment from this client''s bank that is mapped to 21030.' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM erp_private.projects p WHERE p.project_id=NEW.project_id AND p.client_id=NEW.client_id) THEN RAISE EXCEPTION 'Use a project of this client.' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('wht_vat:'||NEW.client_id::text,0));PERFORM pg_advisory_xact_lock(hashtextextended('tax_payment_link:'||NEW.bank_row_id::text,0));
 SELECT coalesce((SELECT sum(amount) FROM erp_private.wht_vat_remittances WHERE bank_row_id=NEW.bank_row_id AND removed_at IS NULL),0)+coalesce((SELECT sum(amount) FROM erp_private.tax_payment_links WHERE bank_row_id=NEW.bank_row_id AND removed_at IS NULL),0) INTO linked;
 IF linked+NEW.amount>r.paid THEN RAISE EXCEPTION 'The amounts linked from this bank line would pass the % paid out on it.',r.paid USING ERRCODE='23514'; END IF;
 SELECT coalesce((SELECT sum(vat_whole) FROM erp_private.wht_vat_agent_lines WHERE client_id=NEW.client_id AND period_month=NEW.period_month AND status='Active'),0)
  -coalesce((SELECT sum(amount) FROM erp_private.wht_vat_remittances WHERE client_id=NEW.client_id AND period_month=NEW.period_month AND removed_at IS NULL),0) INTO owed;
 IF NEW.amount>owed THEN RAISE EXCEPTION 'Only % is still to be paid to KRA for this month.',owed USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER wht_vat_remittance_guard BEFORE INSERT OR UPDATE ON erp_private.wht_vat_remittances FOR EACH ROW EXECUTE FUNCTION erp_private.wht_vat_remittance_guard();

DO $$ DECLARE t text; k text; who text; BEGIN
 FOR t,k,who IN VALUES('wht_vat_uploads','upload_id','uploaded_by'),('wht_vat_upload_lines','line_id',NULL),('wht_vat_remittances','link_id','linked_by') LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);EXECUTE format('GRANT SELECT,INSERT ON erp_private.%I TO erp_api',t);
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
  EXECUTE format('CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.log_change(%L)',t,k);
  EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id) AND (erp_private.actor()).category_code NOT IN(''INTERN'',''ADMIN''))',t||'_read',t);
  EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR INSERT TO erp_api WITH CHECK(erp_private.project_allowed(project_id) AND (erp_private.actor()).category_code NOT IN(''INTERN'',''ADMIN'')%s)',t||'_add',t,CASE WHEN who IS NULL THEN '' ELSE format(' AND %I=(erp_private.actor()).staff_id',who) END);
  IF t<>'wht_vat_uploads' THEN
   EXECUTE format('GRANT UPDATE ON erp_private.%I TO erp_api',t);
   EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR UPDATE TO erp_api USING(erp_private.project_allowed(project_id) AND (erp_private.actor()).category_code NOT IN(''INTERN'',''ADMIN'')) WITH CHECK(erp_private.project_allowed(project_id))',t||'_change',t);
  END IF;
 END LOOP;
END $$;

-- The month's exceptions name every uploaded line that is still without its purchase. They are for review and hold nothing.
DO $do$ DECLARE d text; n text; BEGIN
 SELECT pg_get_functiondef('erp_private.work_reviews_now(uuid,date,date)'::regprocedure) INTO d;
 n:=replace(d,' UNION ALL SELECT k.kind,''risk:''',' UNION ALL SELECT CASE v.state WHEN ''Held'' THEN ''Withholding VAT without its purchase'' WHEN ''Exception'' THEN ''Withholding VAT line to settle'' ELSE ''Withholding VAT match to confirm'' END,''whtvat:''||v.line_id,''Review'',v.payment_date,v.invoice_net,
  ''Invoice ''||v.invoice_no||'' of ''||coalesce(nullif(v.supplier_name,''''),v.supplier_pin)||'': ''||v.reason FROM erp_private.wht_vat_upload_lines v WHERE v.project_id=p_project AND v.state IN(''Held'',''Exception'',''Awaiting confirmation'') AND v.payment_date BETWEEN p_from AND p_to
 UNION ALL SELECT k.kind,''risk:''');
 IF n=d THEN RAISE EXCEPTION 'work_reviews_now: the high-risk part was not found'; END IF;
 EXECUTE n;
END $do$;

REVOKE ALL ON FUNCTION erp_private.wht_vat_agent_on(uuid,date),erp_private.wht_vat_agent_dates(uuid,date[]),erp_private.wht_vat_number(text),erp_private.wht_vat_taxable_row(jsonb),erp_private.wht_vat_purchases(uuid,jsonb,jsonb),erp_private.wht_vat_taxable(uuid,uuid[]),
 erp_private.wht_vat_journal_state(uuid),erp_private.wht_vat_journal_guard(),erp_private.wht_vat_upload_line_guard(),erp_private.wht_vat_remittance_guard() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.wht_vat_agent_dates(uuid,date[]),erp_private.wht_vat_purchases(uuid,jsonb,jsonb) TO erp_api;
