-- The client's general ledger from KRA's iTax as the source of tax payments and credits (Partner's choice, 29 December 2026: "Build it, with payment journals").
-- KRA's ledger is itself the evidence of a payment: a matching bank line and a bank reference are optional. The journal is still approved by a different Manager or Partner.
-- When the same payment also comes in from a bank statement, the two are matched and it is entered once. The database refuses the second entry, whichever comes first.

CREATE TABLE erp_private.kra_ledger_uploads(
 upload_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),client_id uuid NOT NULL REFERENCES erp_private.clients,project_id uuid NOT NULL REFERENCES erp_private.projects,
 file_name text NOT NULL CHECK(length(btrim(file_name)) BETWEEN 1 AND 200),file_sha256 text NOT NULL CHECK(file_sha256 ~ '^[0-9a-f]{64}$'),kra_pin text NOT NULL CHECK(kra_pin ~ '^[A-Z][0-9]{9}[A-Z]$'),
 covers_from date NOT NULL,covers_to date NOT NULL CHECK(covers_to>=covers_from),line_count integer NOT NULL CHECK(line_count>0),new_count integer NOT NULL CHECK(new_count BETWEEN 0 AND line_count),
 uploaded_by uuid NOT NULL REFERENCES erp_private.staff_members,uploaded_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(client_id,file_sha256));
CREATE INDEX kra_ledger_upload_project_idx ON erp_private.kra_ledger_uploads(project_id);CREATE INDEX kra_ledger_upload_by_idx ON erp_private.kra_ledger_uploads(uploaded_by);
-- The file exactly as it was received, kept apart so that lists stay light and the change log does not copy it.
CREATE TABLE erp_private.kra_ledger_files(upload_id uuid PRIMARY KEY REFERENCES erp_private.kra_ledger_uploads,client_id uuid NOT NULL REFERENCES erp_private.clients,content_base64 text NOT NULL CHECK(length(content_base64) BETWEEN 16 AND 6000000));
CREATE INDEX kra_ledger_file_client_idx ON erp_private.kra_ledger_files(client_id);
-- Each entry of KRA's ledger once per client, however many times the ledger is downloaded again.
CREATE TABLE erp_private.kra_ledger_lines(
 line_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),client_id uuid NOT NULL REFERENCES erp_private.clients,upload_id uuid NOT NULL REFERENCES erp_private.kra_ledger_uploads,last_upload_id uuid NOT NULL REFERENCES erp_private.kra_ledger_uploads,
 line_key text NOT NULL,source_row integer NOT NULL CHECK(source_row>0),obligation text NOT NULL,head text NOT NULL CHECK(head IN('vat','whtvat','paye','company','individual','partnership','mri','tot','wht','other')),
 class text NOT NULL CHECK(class IN('payment','adjustment','penalty','interest','relief','credit','carry','transfer','assessed','credit return','other')),
 period_start date NOT NULL,period_end date NOT NULL CHECK(period_end>=period_start),txn_date date NOT NULL,reference text NOT NULL DEFAULT '',particulars text NOT NULL DEFAULT '',txn_type text NOT NULL,
 debit numeric(16,2) NOT NULL CHECK(debit>=0),credit numeric(16,2) NOT NULL CHECK(credit>=0),CHECK(debit=0 OR credit=0),CHECK(debit+credit>0),CHECK(class<>'payment' OR credit>0),UNIQUE(client_id,line_key));
CREATE INDEX kra_ledger_line_date_idx ON erp_private.kra_ledger_lines(client_id,txn_date);CREATE INDEX kra_ledger_line_period_idx ON erp_private.kra_ledger_lines(client_id,period_end);
CREATE INDEX kra_ledger_line_upload_idx ON erp_private.kra_ledger_lines(upload_id);CREATE INDEX kra_ledger_line_last_idx ON erp_private.kra_ledger_lines(last_upload_id);
-- How each payment got into the books: its own journal, the bank line that pays it, or an entry made before. "Not the same" answers a bank line that only looks like it.
CREATE TABLE erp_private.kra_payment_records(
 record_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),client_id uuid NOT NULL REFERENCES erp_private.clients,line_id uuid NOT NULL REFERENCES erp_private.kra_ledger_lines,
 kind text NOT NULL CHECK(kind IN('Journal','Bank line','In the books','Not the same')),journal_id uuid REFERENCES erp_private.ledger_journals,bank_row_id uuid REFERENCES erp_private.workbook_rows(row_id),
 penalty numeric(16,2) NOT NULL DEFAULT 0 CHECK(penalty>=0),interest numeric(16,2) NOT NULL DEFAULT 0 CHECK(interest>=0),reason text CHECK(length(btrim(reason)) BETWEEN 10 AND 1000),
 recorded_by uuid NOT NULL REFERENCES erp_private.staff_members,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),withdrawn_by uuid REFERENCES erp_private.staff_members,withdrawn_at timestamptz,withdrawn_reason text CHECK(length(btrim(withdrawn_reason)) BETWEEN 10 AND 1000),
 CHECK((kind='Journal')=(journal_id IS NOT NULL)),CHECK((kind IN('Bank line','Not the same'))=(bank_row_id IS NOT NULL)),CHECK(kind NOT IN('In the books','Not the same') OR reason IS NOT NULL),
 CHECK((withdrawn_at IS NULL)=(withdrawn_by IS NULL) AND (withdrawn_at IS NULL)=(withdrawn_reason IS NULL)));
CREATE INDEX kra_payment_record_line_idx ON erp_private.kra_payment_records(line_id,kind);CREATE INDEX kra_payment_record_client_idx ON erp_private.kra_payment_records(client_id);
CREATE INDEX kra_payment_record_journal_idx ON erp_private.kra_payment_records(journal_id) WHERE journal_id IS NOT NULL;CREATE INDEX kra_payment_record_row_idx ON erp_private.kra_payment_records(bank_row_id) WHERE bank_row_id IS NOT NULL;
CREATE INDEX kra_payment_record_by_idx ON erp_private.kra_payment_records(recorded_by);CREATE INDEX kra_payment_record_withdrawn_idx ON erp_private.kra_payment_records(withdrawn_by) WHERE withdrawn_by IS NOT NULL;
CREATE UNIQUE INDEX kra_payment_record_once ON erp_private.kra_payment_records(line_id,kind,coalesce(journal_id,bank_row_id,'00000000-0000-0000-0000-000000000000'::uuid)) WHERE withdrawn_at IS NULL;

-- The journal a payment is entered in now. A journal whose reversal is posted no longer counts.
CREATE FUNCTION erp_private.kra_payment_journal(p_line uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT r.journal_id FROM erp_private.kra_payment_records r WHERE r.line_id=p_line AND r.kind='Journal' AND NOT EXISTS(SELECT 1 FROM erp_private.ledger_journals x WHERE x.reversal_of=r.journal_id AND x.status='Posted') ORDER BY r.recorded_at DESC LIMIT 1 $$;
-- Bank lines that look like a KRA payment and that nobody has answered yet: the same amount, or the total of the entries KRA made under one reference on one day, paid within ten days.
CREATE FUNCTION erp_private.kra_payment_suspects(p_client uuid,p_rows uuid[] DEFAULT NULL,p_lines uuid[] DEFAULT NULL) RETURNS TABLE(bank_row_id uuid,line_id uuid,journal_id uuid,paid_on date,amount numeric,description text,bank_account_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH pay AS (SELECT l.line_id,l.txn_date,l.credit,CASE WHEN l.reference='' THEN l.credit ELSE sum(l.credit) OVER(PARTITION BY l.reference,l.txn_date,CASE WHEN l.reference='' THEN l.line_id END) END together
   FROM erp_private.kra_ledger_lines l WHERE l.client_id=p_client AND l.class='payment'),
 open AS (SELECT p.*,erp_private.kra_payment_journal(p.line_id) journal_id FROM pay p WHERE (p_lines IS NULL OR p.line_id=ANY(p_lines))
   AND NOT EXISTS(SELECT 1 FROM erp_private.kra_payment_records r WHERE r.line_id=p.line_id AND r.withdrawn_at IS NULL AND r.kind IN('Bank line','In the books'))),
 bank AS (SELECT w.row_id,erp_private.wht_vat_number(w.normalized->>'debit') paid,CASE WHEN w.normalized->>'date' ~ '^\d{4}-\d{2}-\d{2}$' THEN (w.normalized->>'date')::date ELSE b.period_start END at,concat_ws(' ',w.normalized->>'reference',w.normalized->>'description') said,b.bank_account_id
   FROM erp_private.workbook_rows w JOIN erp_private.workbook_batches b USING(batch_id) WHERE w.client_id=p_client AND w.dataset='Bank' AND b.archived_at IS NULL AND NOT w.is_split_parent AND (p_rows IS NULL OR w.row_id=ANY(p_rows))
    AND NOT EXISTS(SELECT 1 FROM erp_private.kra_payment_records r WHERE r.bank_row_id=w.row_id AND r.kind='Bank line' AND r.withdrawn_at IS NULL))
 SELECT b.row_id,o.line_id,o.journal_id,b.at,b.paid,left(b.said,300),b.bank_account_id FROM open o JOIN bank b ON b.paid IN(o.credit,o.together) AND b.at BETWEEN o.txn_date-10 AND o.txn_date+10
 WHERE b.paid>0 AND erp_private.client_allowed(p_client) AND NOT EXISTS(SELECT 1 FROM erp_private.kra_payment_records n WHERE n.line_id=o.line_id AND n.bank_row_id=b.row_id AND n.kind='Not the same' AND n.withdrawn_at IS NULL) $$;

CREATE FUNCTION erp_private.kra_payment_record_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); l erp_private.kra_ledger_lines; j erp_private.ledger_journals; w record; live uuid; holder text; total numeric; ref text;
BEGIN
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER','SUPERVISOR','ASSISTANT') THEN RAISE EXCEPTION 'Accounting staff enter tax payments.' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('kra_ledger:'||NEW.client_id::text,0));
 IF TG_OP='UPDATE' THEN
  IF OLD.withdrawn_at IS NOT NULL OR NEW.withdrawn_at IS NULL OR (to_jsonb(NEW)-ARRAY['withdrawn_by','withdrawn_at','withdrawn_reason']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['withdrawn_by','withdrawn_at','withdrawn_reason']) THEN RAISE EXCEPTION 'This record is not edited. Withdraw it with a reason and record it again.' USING ERRCODE='23514'; END IF;
  IF OLD.kind='Journal' THEN RAISE EXCEPTION 'A payment leaves its journal only when a Manager reverses the journal.' USING ERRCODE='23514'; END IF;
  IF OLD.kind='Bank line' AND EXISTS(SELECT 1 FROM erp_private.ledger_sources s JOIN erp_private.kra_payment_records r ON r.journal_id=s.journal_id AND r.line_id=OLD.line_id AND r.kind='Journal' WHERE s.source_kind='Workbook row' AND s.source_key=OLD.bank_row_id::text) THEN
   RAISE EXCEPTION 'This bank line was matched to the journal of the payment, and the ledger keeps that match.' USING ERRCODE='23514'; END IF;
  NEW.withdrawn_by:=a.staff_id;NEW.withdrawn_at:=clock_timestamp();RETURN NEW;
 END IF;
 NEW.recorded_by:=a.staff_id;NEW.recorded_at:=clock_timestamp();NEW.withdrawn_by:=NULL;NEW.withdrawn_at:=NULL;NEW.withdrawn_reason:=NULL;
 SELECT * INTO l FROM erp_private.kra_ledger_lines WHERE line_id=NEW.line_id;
 IF l.client_id IS DISTINCT FROM NEW.client_id OR l.class<>'payment' THEN RAISE EXCEPTION 'Choose a payment from this client''s KRA ledger.' USING ERRCODE='23514'; END IF;
 live:=erp_private.kra_payment_journal(NEW.line_id);
 IF NEW.kind='Journal' THEN
  SELECT * INTO j FROM erp_private.ledger_journals WHERE journal_id=NEW.journal_id;
  IF j.status NOT IN('Draft','Returned') OR NOT j.generated OR j.source_snapshot->>'kind'<>'KRA payments' OR NOT EXISTS(SELECT 1 FROM erp_private.projects p WHERE p.project_id=j.project_id AND p.client_id=NEW.client_id) THEN RAISE EXCEPTION 'A KRA payment enters only a draft KRA payment journal of this client.' USING ERRCODE='23514'; END IF;
  IF NEW.penalty+NEW.interest>l.credit THEN RAISE EXCEPTION 'The penalty and interest cannot be more than the payment.' USING ERRCODE='23514'; END IF;
  IF live IS NOT NULL THEN RAISE EXCEPTION 'The payment of % on % is already in a journal.',l.credit,l.txn_date USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM erp_private.kra_payment_records r WHERE r.line_id=NEW.line_id AND r.withdrawn_at IS NULL AND (r.kind='In the books' OR r.kind='Bank line' AND NOT EXISTS(
    SELECT 1 FROM erp_private.ledger_sources s JOIN erp_private.kra_payment_records k ON k.journal_id=s.journal_id AND k.line_id=r.line_id AND k.kind='Journal' WHERE s.source_kind='Workbook row' AND s.source_key=r.bank_row_id::text))) THEN
   RAISE EXCEPTION 'The payment of % on % is already in the books.',l.credit,l.txn_date USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM erp_private.kra_payment_suspects(NEW.client_id,NULL,ARRAY[NEW.line_id])) THEN RAISE EXCEPTION 'A bank line looks like the payment of % on %. Say first whether it is the same payment.',l.credit,l.txn_date USING ERRCODE='23514'; END IF;
 ELSIF NEW.kind='In the books' THEN
  IF live IS NOT NULL OR EXISTS(SELECT 1 FROM erp_private.kra_payment_records r WHERE r.line_id=NEW.line_id AND r.withdrawn_at IS NULL AND r.kind='Bank line') THEN RAISE EXCEPTION 'This payment is already entered.' USING ERRCODE='23514'; END IF;
 ELSE
  SELECT x.client_id,x.dataset,x.is_split_parent,b.archived_at,b.bank_account_id,erp_private.wht_vat_number(x.normalized->>'debit') paid INTO w FROM erp_private.workbook_rows x JOIN erp_private.workbook_batches b USING(batch_id) WHERE x.row_id=NEW.bank_row_id;
  IF w IS NULL OR w.client_id<>NEW.client_id OR w.dataset<>'Bank' OR w.archived_at IS NOT NULL OR w.is_split_parent OR coalesce(w.paid,0)<=0 THEN RAISE EXCEPTION 'Choose a payment from this client''s bank statement.' USING ERRCODE='23514'; END IF;
  IF NEW.kind='Bank line' THEN
   IF EXISTS(SELECT 1 FROM erp_private.kra_payment_records r WHERE r.line_id=NEW.line_id AND r.withdrawn_at IS NULL AND r.kind IN('Bank line','In the books')) THEN RAISE EXCEPTION 'This payment is already matched.' USING ERRCODE='23514'; END IF;
   SELECT coalesce(sum(k.credit),0) INTO total FROM erp_private.kra_payment_records r JOIN erp_private.kra_ledger_lines k USING(line_id) WHERE r.bank_row_id=NEW.bank_row_id AND r.kind='Bank line' AND r.withdrawn_at IS NULL;
   IF total+l.credit>w.paid THEN RAISE EXCEPTION 'The payments matched to this bank line would pass the % paid on it.',w.paid USING ERRCODE='23514'; END IF;
   SELECT s.journal_id::text,x.reference INTO holder,ref FROM erp_private.ledger_sources s JOIN erp_private.ledger_journals x USING(journal_id) WHERE s.source_kind='Workbook row' AND s.source_key=NEW.bank_row_id::text;
   IF live IS NOT NULL THEN
    IF holder IS NOT NULL AND holder<>live::text THEN RAISE EXCEPTION 'This payment is in the books twice: in its KRA journal and, from the bank line, in journal %. A Manager reverses the KRA journal first.',ref USING ERRCODE='23514'; END IF;
    IF NOT EXISTS(SELECT 1 FROM erp_private.ledger_lines x JOIN erp_private.client_bank_accounts c ON c.bank_account_id=w.bank_account_id AND c.gl_code::text=x.account_code WHERE x.journal_id=live AND x.source_reference=NEW.line_id::text AND x.credit>0) THEN
     RAISE EXCEPTION 'The journal says this payment left another account than this bank. Change the account while the journal is a draft; once it is posted, a Manager reverses it.' USING ERRCODE='23514'; END IF;
   END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER kra_payment_record_guard BEFORE INSERT OR UPDATE ON erp_private.kra_payment_records FOR EACH ROW EXECUTE FUNCTION erp_private.kra_payment_record_guard();

-- A bank line never enters a journal while its KRA payment is already in one: the two are matched first. This covers every way a bank line can be entered.
CREATE FUNCTION erp_private.kra_bank_line_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c uuid; r uuid:=NEW.source_key::uuid; live uuid;
BEGIN
 SELECT client_id INTO c FROM erp_private.workbook_rows WHERE row_id=r AND dataset='Bank';IF c IS NULL THEN RETURN NEW; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('kra_ledger:'||c::text,0));
 SELECT erp_private.kra_payment_journal(k.line_id) INTO live FROM erp_private.kra_payment_records k WHERE k.bank_row_id=r AND k.kind='Bank line' AND k.withdrawn_at IS NULL ORDER BY 1 NULLS LAST LIMIT 1;
 IF live IS NOT NULL AND live<>NEW.journal_id THEN RAISE EXCEPTION 'This bank line is a KRA payment that is already in its own journal.' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.kra_payment_suspects(c,ARRAY[r]) s WHERE s.journal_id IS NOT NULL) THEN RAISE EXCEPTION 'A bank line looks like a KRA payment that is already in a journal. Say in the client''s tax area, under KRA ledger, whether it is the same payment.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER kra_bank_line_guard BEFORE INSERT ON erp_private.ledger_sources FOR EACH ROW WHEN (NEW.source_kind='Workbook row') EXECUTE FUNCTION erp_private.kra_bank_line_guard();

-- Before the journal is sent for review or posted: it still agrees with its payments, and no bank line has come in meanwhile that looks like one of them.
CREATE FUNCTION erp_private.kra_payment_journal_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c uuid; ids uuid[]; owed numeric;
BEGIN
 SELECT array_agg(r.line_id),sum(l.credit),min(r.client_id::text)::uuid INTO ids,owed,c FROM erp_private.kra_payment_records r JOIN erp_private.kra_ledger_lines l USING(line_id) WHERE r.journal_id=NEW.journal_id AND r.kind='Journal';
 IF ids IS NULL OR owed IS DISTINCT FROM (SELECT sum(x.credit) FROM erp_private.ledger_lines x WHERE x.journal_id=NEW.journal_id) OR EXISTS(SELECT 1 FROM erp_private.kra_payment_records r JOIN erp_private.kra_ledger_lines l USING(line_id) WHERE r.journal_id=NEW.journal_id AND r.kind='Journal'
   AND l.credit IS DISTINCT FROM (SELECT sum(x.credit) FROM erp_private.ledger_lines x WHERE x.journal_id=NEW.journal_id AND x.source_reference=l.line_id::text)) THEN RAISE EXCEPTION 'This journal no longer agrees with the payments in KRA''s ledger.' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.kra_payment_suspects(c,NULL,ids)) THEN RAISE EXCEPTION 'A bank line now looks like a payment in this journal. Say in the client''s tax area, under KRA ledger, whether it is the same payment.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER kra_payment_journal_guard BEFORE UPDATE OF status ON erp_private.ledger_journals FOR EACH ROW WHEN (NEW.status IN('Submitted','Posted') AND OLD.status IS DISTINCT FROM NEW.status AND NEW.source_snapshot->>'kind'='KRA payments') EXECUTE FUNCTION erp_private.kra_payment_journal_guard();

CREATE FUNCTION erp_private.kra_ledger_keep_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor();
BEGIN
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER','SUPERVISOR','ASSISTANT') THEN RAISE EXCEPTION 'Accounting staff keep these records.' USING ERRCODE='42501'; END IF;
 IF TG_TABLE_NAME='kra_ledger_uploads' THEN
  IF TG_OP='UPDATE' THEN RAISE EXCEPTION 'An uploaded ledger is kept as it was received.' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS(SELECT 1 FROM erp_private.projects p JOIN erp_private.clients c USING(client_id) WHERE p.project_id=NEW.project_id AND p.client_id=NEW.client_id AND upper(btrim(c.kra_pin))=NEW.kra_pin) THEN RAISE EXCEPTION 'The KRA PIN in the ledger is not the PIN of this client.' USING ERRCODE='23514'; END IF;
  NEW.uploaded_by:=a.staff_id;NEW.uploaded_at:=clock_timestamp();RETURN NEW;
 END IF;
 IF TG_OP='UPDATE' AND (TG_TABLE_NAME<>'kra_ledger_lines' OR (to_jsonb(NEW)-'last_upload_id') IS DISTINCT FROM (to_jsonb(OLD)-'last_upload_id')) THEN RAISE EXCEPTION 'An entry of KRA''s ledger is not changed.' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM erp_private.kra_ledger_uploads u WHERE u.upload_id=NEW.upload_id AND u.client_id=NEW.client_id) THEN RAISE EXCEPTION 'The entry belongs to another client.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
DO $$ DECLARE t text; k text; BEGIN
 FOR t,k IN VALUES('kra_ledger_uploads','upload_id'),('kra_ledger_files',NULL),('kra_ledger_lines',NULL),('kra_payment_records','record_id') LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);EXECUTE format('GRANT SELECT,INSERT ON erp_private.%I TO erp_api',t);
  EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR SELECT TO erp_api USING(erp_private.client_allowed(client_id))',t||'_read',t);
  EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR INSERT TO erp_api WITH CHECK(erp_private.client_allowed(client_id))',t||'_add',t);
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
  IF t<>'kra_payment_records' THEN EXECUTE format('CREATE TRIGGER keep_guard BEFORE INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.kra_ledger_keep_guard()',t); END IF;
  IF k IS NOT NULL THEN EXECUTE format('CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.log_change(%L)',t,k); END IF;
 END LOOP;
END $$;
GRANT UPDATE(last_upload_id) ON erp_private.kra_ledger_lines TO erp_api;GRANT UPDATE(withdrawn_by,withdrawn_at,withdrawn_reason) ON erp_private.kra_payment_records TO erp_api;
CREATE POLICY kra_ledger_lines_seen ON erp_private.kra_ledger_lines FOR UPDATE TO erp_api USING(erp_private.client_allowed(client_id)) WITH CHECK(erp_private.client_allowed(client_id));
CREATE POLICY kra_payment_records_withdraw ON erp_private.kra_payment_records FOR UPDATE TO erp_api USING(erp_private.client_allowed(client_id)) WITH CHECK(erp_private.client_allowed(client_id));

-- A return can now be paid by an entry of KRA's ledger as well as by a bank line. KRA's ledger says which tax and month a payment is for, so the link needs no choice.
ALTER TABLE erp_private.tax_payment_links ALTER COLUMN bank_row_id DROP NOT NULL,ADD COLUMN kra_line_id uuid REFERENCES erp_private.kra_ledger_lines,ADD CONSTRAINT tax_payment_links_one_source CHECK(num_nonnulls(bank_row_id,kra_line_id)=1);
CREATE UNIQUE INDEX tax_payment_links_kra_active ON erp_private.tax_payment_links(kra_line_id) WHERE removed_at IS NULL AND kra_line_id IS NOT NULL;
CREATE FUNCTION erp_private.tax_payment_kra_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE l erp_private.kra_ledger_lines; c erp_private.tax_cases; parts numeric;
BEGIN
 IF NEW.kra_line_id IS NULL THEN
  IF EXISTS(SELECT 1 FROM erp_private.kra_payment_records r JOIN erp_private.tax_payment_links k ON k.kra_line_id=r.line_id AND k.removed_at IS NULL WHERE r.bank_row_id=NEW.bank_row_id AND r.kind='Bank line' AND r.withdrawn_at IS NULL) THEN
   RAISE EXCEPTION 'This bank line is a KRA payment that is already linked to its return.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 SELECT * INTO l FROM erp_private.kra_ledger_lines WHERE line_id=NEW.kra_line_id;SELECT x.* INTO c FROM erp_private.tax_cases x JOIN erp_private.projects p USING(project_id) WHERE x.case_id=NEW.case_id AND p.client_id=NEW.client_id AND x.deleted_at IS NULL;
 IF c.case_id IS NULL OR l.client_id IS DISTINCT FROM NEW.client_id OR l.class<>'payment' THEN RAISE EXCEPTION 'Choose a payment and a return of this client.' USING ERRCODE='23514'; END IF;
 IF c.kind IS DISTINCT FROM (CASE l.head WHEN 'vat' THEN 'VAT' WHEN 'paye' THEN 'PAYE' WHEN 'company' THEN 'Company' WHEN 'individual' THEN 'Individual' WHEN 'partnership' THEN 'Partnership' WHEN 'mri' THEN 'MRI' WHEN 'tot' THEN 'TOT' WHEN 'wht' THEN 'WHT' END) OR c.starts_on<>l.period_start OR c.ends_on<>l.period_end THEN
  RAISE EXCEPTION 'KRA''s ledger says this payment is for another tax or period.' USING ERRCODE='23514'; END IF;
 SELECT coalesce(r.penalty+r.interest,0) INTO parts FROM erp_private.kra_payment_records r WHERE r.line_id=l.line_id AND r.journal_id=erp_private.kra_payment_journal(l.line_id) AND r.kind='Journal' LIMIT 1;
 IF parts IS NULL THEN RAISE EXCEPTION 'Enter the payment in a journal first.' USING ERRCODE='23514'; END IF;
 IF NEW.amount>l.credit-parts THEN RAISE EXCEPTION 'Only the tax part of the payment pays the return.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tax_payment_kra_guard BEFORE INSERT ON erp_private.tax_payment_links FOR EACH ROW EXECUTE FUNCTION erp_private.tax_payment_kra_guard();
CREATE OR REPLACE FUNCTION erp_private.tax_payment_link_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE r record; linked numeric;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'A tax payment link is never deleted; remove it with a reason' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.removed_at IS NOT NULL THEN RAISE EXCEPTION 'This tax payment link was already removed' USING ERRCODE='23514'; END IF;
  IF (NEW.link_id,NEW.client_id,NEW.case_id,NEW.bank_row_id,NEW.kra_line_id,NEW.amount,NEW.prn,NEW.linked_by,NEW.linked_at)
     IS DISTINCT FROM (OLD.link_id,OLD.client_id,OLD.case_id,OLD.bank_row_id,OLD.kra_line_id,OLD.amount,OLD.prn,OLD.linked_by,OLD.linked_at)
     OR NEW.removed_at IS NULL THEN
   RAISE EXCEPTION 'A tax payment link is never changed; remove it with a reason and link again' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
 END IF;
 IF NOT EXISTS (SELECT 1 FROM erp_private.tax_cases c JOIN erp_private.projects p ON p.project_id=c.project_id
   WHERE c.case_id=NEW.case_id AND p.client_id=NEW.client_id AND c.deleted_at IS NULL) THEN
  RAISE EXCEPTION 'Choose a return of this client' USING ERRCODE='23514';
 END IF;
 IF NEW.kra_line_id IS NOT NULL THEN RETURN NEW; END IF; -- tax_payment_kra_guard checks an entry of KRA's ledger
 SELECT w.client_id,w.dataset,coalesce(nullif(w.normalized->>'debit','')::numeric,0) AS paid INTO r FROM erp_private.workbook_rows w WHERE w.row_id=NEW.bank_row_id;
 IF r IS NULL OR r.dataset<>'Bank' OR r.client_id<>NEW.client_id THEN
  RAISE EXCEPTION 'Choose a bank statement line of this client' USING ERRCODE='23514';
 END IF;
 IF r.paid<=0 THEN RAISE EXCEPTION 'Only money paid out of the bank can be linked as a tax payment' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('tax_payment_link:'||NEW.bank_row_id::text,0));
 SELECT coalesce(sum(amount),0) INTO linked FROM erp_private.tax_payment_links WHERE bank_row_id=NEW.bank_row_id AND removed_at IS NULL;
 IF linked+NEW.amount>r.paid THEN
  RAISE EXCEPTION 'The amounts linked from this bank line would exceed the % paid out on it', r.paid USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.kra_payment_journal(uuid),erp_private.kra_payment_suspects(uuid,uuid[],uuid[]),erp_private.kra_payment_record_guard(),erp_private.kra_bank_line_guard(),erp_private.kra_payment_journal_guard(),erp_private.kra_ledger_keep_guard(),erp_private.tax_payment_kra_guard() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.kra_payment_journal(uuid),erp_private.kra_payment_suspects(uuid,uuid[],uuid[]) TO erp_api;
