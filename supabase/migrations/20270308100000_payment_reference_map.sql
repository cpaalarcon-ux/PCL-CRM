-- Bulk mapping of previous-system (Odoo) payment references, 29 Dec 2026.
-- Each payment brought over from the previous system gets one Nexus reference, HPR/<firm>/<year>/00001, in order of payment date.
-- The Odoo reference stays on the loaded payment, which is frozen. Nothing here holds or changes an amount, a date, an allocation, VAT or a
-- ledger entry: these tables only add names to a payment, and the trigger prior_billing_frozen still refuses any change to the payment itself.
-- Clients are told only when a person schedules it for a date they choose. Nothing is scheduled by an upload.

CREATE TABLE erp_private.payment_ref_batches(
 batch_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 batch_ref text NOT NULL UNIQUE CHECK(batch_ref ~ '^RM-[0-9]{8}-[0-9A-F]{6}$'),
 file_name text NOT NULL CHECK(length(file_name) BETWEEN 1 AND 200),
 file_sha256 text NOT NULL CHECK(file_sha256 ~ '^[0-9a-f]{64}$'),
 line_count integer NOT NULL CHECK(line_count>0),
 created_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX payment_ref_batches_by_idx ON erp_private.payment_ref_batches(created_by);

CREATE TABLE erp_private.payment_refs(
 ref_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 doc_id uuid NOT NULL UNIQUE REFERENCES erp_private.prior_billing_documents(doc_id) ON DELETE RESTRICT,
 client_id uuid NOT NULL REFERENCES erp_private.clients(client_id) ON DELETE RESTRICT,
 firm_id uuid REFERENCES erp_private.firms(firm_id) ON DELETE RESTRICT,
 series text NOT NULL, seq integer NOT NULL CHECK(seq>0),
 nexus_reference text NOT NULL UNIQUE,
 payment_reference text CHECK(length(btrim(payment_reference)) BETWEEN 3 AND 100),
 duplicate_reason text CHECK(length(btrim(duplicate_reason))>=10),
 note text CHECK(length(note)<=500),
 batch_id uuid NOT NULL REFERENCES erp_private.payment_ref_batches(batch_id) ON DELETE RESTRICT,
 created_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_by uuid REFERENCES erp_private.staff_members(staff_id) ON DELETE RESTRICT,
 updated_at timestamptz, change_reason text,
 UNIQUE(series,seq));
CREATE INDEX payment_refs_client_idx ON erp_private.payment_refs(client_id);
CREATE INDEX payment_refs_firm_idx ON erp_private.payment_refs(firm_id);
CREATE INDEX payment_refs_batch_idx ON erp_private.payment_refs(batch_id);
CREATE INDEX payment_refs_created_by_idx ON erp_private.payment_refs(created_by);
CREATE INDEX payment_refs_updated_by_idx ON erp_private.payment_refs(updated_by);
CREATE INDEX payment_refs_payment_reference_idx ON erp_private.payment_refs(upper(regexp_replace(payment_reference,'[[:space:]]','','g'))) WHERE payment_reference IS NOT NULL;

-- One message to one client from one firm, on the date a person chose.
CREATE TABLE erp_private.payment_ref_notices(
 notice_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 client_id uuid NOT NULL REFERENCES erp_private.clients(client_id) ON DELETE RESTRICT,
 firm_id uuid NOT NULL REFERENCES erp_private.firms(firm_id) ON DELETE RESTRICT,
 contact_id uuid NOT NULL REFERENCES erp_private.client_contacts(contact_id) ON DELETE RESTRICT,
 email text NOT NULL CHECK(email ~ '^[^\s<>,@]+@[^\s<>,@]+\.[^\s<>,@]+$' AND length(email)<=200),
 ref_ids uuid[] NOT NULL CHECK(cardinality(ref_ids) BETWEEN 1 AND 500),
 subject text NOT NULL CHECK(length(subject) BETWEEN 3 AND 200),
 body text NOT NULL CHECK(length(body) BETWEEN 10 AND 60000),
 send_on date NOT NULL,
 status text NOT NULL DEFAULT 'Scheduled' CHECK(status IN('Scheduled','Sending','Sent','Failed','Cancelled')),
 sent_by_hand boolean NOT NULL DEFAULT false,
 claimed_at timestamptz, sent_at timestamptz, problem text CHECK(length(problem)<=300),
 created_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 decided_by uuid REFERENCES erp_private.staff_members(staff_id) ON DELETE RESTRICT, decided_at timestamptz, decision_note text,
 CHECK((status='Sent')=(sent_at IS NOT NULL)));
CREATE INDEX payment_ref_notices_client_idx ON erp_private.payment_ref_notices(client_id);
CREATE INDEX payment_ref_notices_firm_idx ON erp_private.payment_ref_notices(firm_id);
CREATE INDEX payment_ref_notices_contact_idx ON erp_private.payment_ref_notices(contact_id);
CREATE INDEX payment_ref_notices_created_by_idx ON erp_private.payment_ref_notices(created_by);
CREATE INDEX payment_ref_notices_decided_by_idx ON erp_private.payment_ref_notices(decided_by);
CREATE INDEX payment_ref_notices_refs_idx ON erp_private.payment_ref_notices USING gin(ref_ids);
CREATE INDEX payment_ref_notices_due_idx ON erp_private.payment_ref_notices(send_on) WHERE status IN('Scheduled','Sending');

-- Who may see: the same people as the rest of the previous-system billing, for clients and firms they can open.
-- Who may number payments, correct a bank reference or schedule a message: a Partner or Manager who holds the Finance right.
CREATE FUNCTION erp_private.payment_ref_reader(p_client uuid,p_firm uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT erp_private.prior_billing_reader() AND erp_private.client_allowed(p_client) AND (p_firm IS NULL OR erp_private.firm_allowed(p_firm)) $$;
CREATE FUNCTION erp_private.payment_ref_writer() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT COALESCE(erp_private.is_leader() AND erp_private.has_capability('FINANCE'),false) $$;

-- The number, the payment it belongs to and the file it came from never change. Only the bank reference and note can be corrected, with a reason.
CREATE FUNCTION erp_private.payment_ref_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE d record;open_ text[]:=ARRAY['payment_reference','duplicate_reason','note','updated_by','updated_at','change_reason'];
BEGIN
 IF TG_OP='UPDATE' THEN
  IF (to_jsonb(NEW)-open_)<>(to_jsonb(OLD)-open_) THEN RAISE EXCEPTION 'A Nexus payment reference is never changed once given' USING ERRCODE='23514'; END IF;
  IF length(btrim(COALESCE(NEW.change_reason,'')))<10 OR NEW.updated_by IS NULL THEN RAISE EXCEPTION 'Give the reason for the change in at least 10 characters' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 SELECT kind,client_id,firm_id INTO d FROM erp_private.prior_billing_documents WHERE doc_id=NEW.doc_id;
 IF d.kind IS DISTINCT FROM 'Payment' THEN RAISE EXCEPTION 'Only a payment from the previous system gets a payment reference' USING ERRCODE='23514'; END IF;
 NEW.client_id:=d.client_id;NEW.firm_id:=d.firm_id;
 RETURN NEW;
END $$;
CREATE TRIGGER payment_ref_guard BEFORE INSERT OR UPDATE ON erp_private.payment_refs FOR EACH ROW EXECUTE FUNCTION erp_private.payment_ref_guard();
CREATE TRIGGER immutable BEFORE UPDATE ON erp_private.payment_ref_batches FOR EACH ROW EXECUTE FUNCTION erp_private.reject_audit_change();

-- What a message says and who gets it are fixed when it is scheduled. A reference is told to the client once: not again while a message is waiting or sent.
CREATE FUNCTION erp_private.payment_ref_notice_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE open_ text[]:=ARRAY['status','sent_by_hand','claimed_at','sent_at','problem','decided_by','decided_at','decision_note'];
BEGIN
 IF TG_OP='UPDATE' THEN
  IF (to_jsonb(NEW)-open_)<>(to_jsonb(OLD)-open_) THEN RAISE EXCEPTION 'A scheduled message is not edited. Cancel it and schedule a new one' USING ERRCODE='23514'; END IF;
  IF OLD.status IN('Sent','Failed','Cancelled') THEN RAISE EXCEPTION 'This message is already %',lower(OLD.status) USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.client_id::text||NEW.firm_id::text||':payment-ref-notice',0));
 IF NEW.status<>'Scheduled' OR NEW.send_on<(now() AT TIME ZONE 'Africa/Nairobi')::date OR NEW.send_on>(now() AT TIME ZONE 'Africa/Nairobi')::date+366 THEN
  RAISE EXCEPTION 'Choose a sending date from today up to one year ahead' USING ERRCODE='23514'; END IF;
 IF (SELECT count(*) FROM erp_private.payment_refs r WHERE r.ref_id=ANY(NEW.ref_ids) AND r.client_id=NEW.client_id AND r.firm_id=NEW.firm_id)<>cardinality(NEW.ref_ids) THEN
  RAISE EXCEPTION 'Every payment in a message belongs to that client and firm' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM erp_private.client_contacts c WHERE c.contact_id=NEW.contact_id AND c.client_id=NEW.client_id AND c.deleted_at IS NULL AND lower(btrim(c.email_address))=lower(NEW.email)) THEN
  RAISE EXCEPTION 'Send to an email address saved on this client' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.payment_ref_notices n WHERE n.ref_ids&&NEW.ref_ids AND n.status IN('Scheduled','Sending','Sent')) THEN
  RAISE EXCEPTION 'A message about one of these payments is already waiting or sent' USING ERRCODE='23505'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER payment_ref_notice_guard BEFORE INSERT OR UPDATE ON erp_private.payment_ref_notices FOR EACH ROW EXECUTE FUNCTION erp_private.payment_ref_notice_guard();

DO $access$
DECLARE t record;
BEGIN
 FOR t IN SELECT * FROM (VALUES('payment_ref_batches','batch_id'),('payment_refs','ref_id'),('payment_ref_notices','notice_id')) x(name,id) LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t.name);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t.name);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t.name);EXECUTE format('GRANT SELECT ON erp_private.%I TO erp_api',t.name);
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t.name);
  EXECUTE format('CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.log_change(%L)',t.name,t.id);
 END LOOP;
END $access$;
CREATE POLICY payment_ref_batches_read ON erp_private.payment_ref_batches FOR SELECT TO erp_api USING(erp_private.prior_billing_reader());
CREATE POLICY payment_refs_read ON erp_private.payment_refs FOR SELECT TO erp_api USING(erp_private.payment_ref_reader(client_id,firm_id));
CREATE POLICY payment_ref_notices_read ON erp_private.payment_ref_notices FOR SELECT TO erp_api USING(erp_private.payment_ref_reader(client_id,firm_id));
GRANT INSERT ON erp_private.payment_ref_notices TO erp_api;
CREATE POLICY payment_ref_notices_add ON erp_private.payment_ref_notices FOR INSERT TO erp_api
 WITH CHECK(erp_private.payment_ref_writer() AND erp_private.payment_ref_reader(client_id,firm_id) AND created_by=(erp_private.actor()).staff_id AND status='Scheduled');

-- Give the next numbers. p_rows: [{doc_id, payment_reference, duplicate_reason, note}]. All rows are numbered, or none.
CREATE FUNCTION erp_private.payment_ref_assign(p_batch_ref text,p_file_name text,p_sha text,p_rows jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a record;b uuid;r record;s text;n integer;done integer:=0;
BEGIN
 a:=erp_private.actor();
 IF a.staff_id IS NULL OR NOT erp_private.payment_ref_writer() THEN RAISE EXCEPTION 'Only a Partner or Manager with the Finance right can number payments' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_rows)<>'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'The file has no payment to number' USING ERRCODE='22023'; END IF;
 -- One upload at a time, so no two people are given the same number.
 PERFORM pg_advisory_xact_lock(hashtextextended('payment-ref-assign',0));
 INSERT INTO erp_private.payment_ref_batches(batch_ref,file_name,file_sha256,line_count,created_by) VALUES(p_batch_ref,p_file_name,p_sha,jsonb_array_length(p_rows),a.staff_id) RETURNING batch_id INTO b;
 FOR r IN SELECT x->>'payment_reference' payment_reference,x->>'duplicate_reason' duplicate_reason,x->>'note' note,d.doc_id,d.client_id,d.firm_id,d.doc_date,f.firm_code
  FROM jsonb_array_elements(p_rows) x JOIN erp_private.prior_billing_documents d ON d.doc_id=(x->>'doc_id')::uuid LEFT JOIN erp_private.firms f ON f.firm_id=d.firm_id
  ORDER BY d.doc_date,d.reference LOOP
  IF NOT erp_private.payment_ref_reader(r.client_id,r.firm_id) THEN RAISE EXCEPTION 'The file has a payment you cannot open' USING ERRCODE='42501'; END IF;
  -- A payment the previous system gave no firm for is numbered under GEN.
  s:='HPR/'||COALESCE(r.firm_code,'GEN')||'/'||to_char(r.doc_date,'YYYY');
  SELECT COALESCE(max(seq),0)+1 INTO n FROM erp_private.payment_refs WHERE series=s;
  INSERT INTO erp_private.payment_refs(doc_id,client_id,firm_id,series,seq,nexus_reference,payment_reference,duplicate_reason,note,batch_id,created_by)
   VALUES(r.doc_id,r.client_id,r.firm_id,s,n,s||'/'||lpad(n::text,5,'0'),NULLIF(btrim(r.payment_reference),''),NULLIF(btrim(r.duplicate_reason),''),NULLIF(btrim(r.note),''),b,a.staff_id);
  done:=done+1;
 END LOOP;
 IF done<>jsonb_array_length(p_rows) THEN RAISE EXCEPTION 'The file has a payment that is not on record' USING ERRCODE='22023'; END IF;
 RETURN jsonb_build_object('batch_ref',p_batch_ref,'numbered',done);
END $$;

CREATE FUNCTION erp_private.payment_ref_correct(p_ref uuid,p_payment_reference text,p_duplicate_reason text,p_note text,p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a record;r erp_private.payment_refs;
BEGIN
 a:=erp_private.actor();
 IF a.staff_id IS NULL OR NOT erp_private.payment_ref_writer() THEN RAISE EXCEPTION 'Only a Partner or Manager with the Finance right can correct this' USING ERRCODE='42501'; END IF;
 SELECT * INTO r FROM erp_private.payment_refs WHERE ref_id=p_ref FOR UPDATE;
 IF NOT FOUND OR NOT erp_private.payment_ref_reader(r.client_id,r.firm_id) THEN RAISE EXCEPTION 'This record is not available' USING ERRCODE='42501'; END IF;
 UPDATE erp_private.payment_refs SET payment_reference=NULLIF(btrim(p_payment_reference),''),duplicate_reason=NULLIF(btrim(p_duplicate_reason),''),note=NULLIF(btrim(p_note),''),change_reason=btrim(p_reason),updated_by=a.staff_id,updated_at=now() WHERE ref_id=p_ref;
END $$;

-- Cancel a waiting message, or record that a person sent it from their own email.
CREATE FUNCTION erp_private.payment_ref_notice_decide(p_notice uuid,p_decision text,p_note text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a record;n erp_private.payment_ref_notices;
BEGIN
 a:=erp_private.actor();
 IF a.staff_id IS NULL OR NOT erp_private.payment_ref_writer() THEN RAISE EXCEPTION 'Only a Partner or Manager with the Finance right can do this' USING ERRCODE='42501'; END IF;
 SELECT * INTO n FROM erp_private.payment_ref_notices WHERE notice_id=p_notice FOR UPDATE;
 IF NOT FOUND OR NOT erp_private.payment_ref_reader(n.client_id,n.firm_id) THEN RAISE EXCEPTION 'This record is not available' USING ERRCODE='42501'; END IF;
 IF n.status<>'Scheduled' THEN RAISE EXCEPTION 'This message is already %',lower(n.status) USING ERRCODE='23514'; END IF;
 IF p_decision='Cancel' THEN UPDATE erp_private.payment_ref_notices SET status='Cancelled',decided_by=a.staff_id,decided_at=now(),decision_note=NULLIF(btrim(p_note),'') WHERE notice_id=p_notice;RETURN 'Cancelled';
 ELSIF p_decision='Sent by hand' THEN UPDATE erp_private.payment_ref_notices SET status='Sent',sent_by_hand=true,sent_at=now(),decided_by=a.staff_id,decided_at=now(),decision_note=NULLIF(btrim(p_note),'') WHERE notice_id=p_notice;RETURN 'Sent';
 END IF;
 RAISE EXCEPTION 'Choose Cancel or Sent by hand' USING ERRCODE='22023';
END $$;

-- Who did what to one payment's references, from the audit record.
CREATE FUNCTION erp_private.payment_ref_history(p_ref uuid) RETURNS TABLE(occurred_at timestamptz,staff_name text,action text,payment_reference text,note text,reason text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT e.occurred_at,s.full_name,CASE e.action WHEN 'INSERT' THEN 'Numbered' ELSE 'Corrected' END,e.after_values->>'payment_reference',e.after_values->>'note',e.after_values->>'change_reason'
 FROM erp_private.payment_refs r JOIN erp_private.audit_events e ON e.table_name='payment_refs' AND e.record_key=r.ref_id::text AND e.action IN('INSERT','UPDATE') LEFT JOIN erp_private.staff_members s ON s.auth_user_id=e.actor_auth_id
 WHERE r.ref_id=p_ref AND erp_private.payment_ref_reader(r.client_id,r.firm_id) ORDER BY e.occurred_at,e.event_id $$;

-- Hand over the messages that are due, 8 am to 8 pm Nairobi time. Called only by the server as the database owner, and only when client email is set up.
-- A message is taken once. If the server stops before saying how it went, the message is marked Failed after 15 minutes and is not sent again by itself.
CREATE FUNCTION erp_private.payment_ref_notice_take(p_limit integer DEFAULT 20) RETURNS TABLE(notice_id uuid,email text,subject text,body text) LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE local_ timestamp:=now() AT TIME ZONE 'Africa/Nairobi';
BEGIN
 UPDATE erp_private.payment_ref_notices n SET status='Failed',problem='The server stopped while sending. Check with the client before you send it again.' WHERE n.status='Sending' AND n.claimed_at<now()-interval '15 minutes';
 IF local_::time<'08:00' OR local_::time>='20:00' THEN RETURN; END IF;
 UPDATE erp_private.payment_ref_notices n SET status='Failed',problem='The client contact or its email address changed after this was scheduled.' WHERE n.status='Scheduled' AND n.send_on<=local_::date
  AND NOT EXISTS(SELECT 1 FROM erp_private.client_contacts c JOIN erp_private.clients k ON k.client_id=c.client_id WHERE c.contact_id=n.contact_id AND c.client_id=n.client_id AND c.deleted_at IS NULL AND k.deleted_at IS NULL AND lower(btrim(c.email_address))=lower(n.email));
 RETURN QUERY UPDATE erp_private.payment_ref_notices n SET status='Sending',claimed_at=now()
  WHERE n.notice_id IN(SELECT x.notice_id FROM erp_private.payment_ref_notices x WHERE x.status='Scheduled' AND x.send_on<=local_::date ORDER BY x.send_on,x.created_at LIMIT greatest(1,least(p_limit,50)) FOR UPDATE SKIP LOCKED)
  RETURNING n.notice_id,n.email,n.subject,n.body;
END $$;
-- p_result: Sent, Failed, or Later (the daily sending limit was reached, so it waits).
CREATE FUNCTION erp_private.payment_ref_notice_result(p_notice uuid,p_result text,p_problem text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $$
 UPDATE erp_private.payment_ref_notices SET status=CASE p_result WHEN 'Sent' THEN 'Sent' WHEN 'Later' THEN 'Scheduled' ELSE 'Failed' END,sent_at=CASE WHEN p_result='Sent' THEN now() END,
  claimed_at=CASE WHEN p_result='Later' THEN NULL ELSE claimed_at END,problem=CASE WHEN p_result='Sent' THEN NULL ELSE left(p_problem,300) END WHERE notice_id=p_notice AND status='Sending' $$;

REVOKE ALL ON FUNCTION erp_private.payment_ref_reader(uuid,uuid),erp_private.payment_ref_writer(),erp_private.payment_ref_guard(),erp_private.payment_ref_notice_guard(),erp_private.payment_ref_assign(text,text,text,jsonb),erp_private.payment_ref_correct(uuid,text,text,text,text),
 erp_private.payment_ref_notice_decide(uuid,text,text),erp_private.payment_ref_history(uuid),erp_private.payment_ref_notice_take(integer),erp_private.payment_ref_notice_result(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role,erp_api;
GRANT EXECUTE ON FUNCTION erp_private.payment_ref_reader(uuid,uuid),erp_private.payment_ref_writer(),erp_private.payment_ref_assign(text,text,text,jsonb),erp_private.payment_ref_correct(uuid,text,text,text,text),
 erp_private.payment_ref_notice_decide(uuid,text,text),erp_private.payment_ref_history(uuid) TO erp_api;
