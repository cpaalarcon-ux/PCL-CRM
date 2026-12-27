-- Invoicing alignment, part 3: balances as at a date, previous-system reconciliation, debt collection and receiving accounts.
-- Nothing here numbers an invoice, sends anything to KRA or enters the VAT or ledger figures.

-- 1. Previous-system corrections -----------------------------------------------------------------------------------------
-- A loaded document is never edited. A correction is a separate dated line that a Partner approves; balances add it up.
ALTER TABLE erp_private.billing_approvals DROP CONSTRAINT billing_approvals_kind_check,
 ADD CONSTRAINT billing_approvals_kind_check CHECK(kind IN('Receipt reversal','Refund','Invoice cancellation','Previous-system correction','Reconciliation','Reconciliation reopening'));
CREATE OR REPLACE FUNCTION erp_private.billing_approval_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE me erp_private.staff_members;fixed text[]:=ARRAY['status','decided_by','decided_at','decision_note','override_reason'];
BEGIN
 me:=erp_private.actor();
 IF OLD.status<>'Requested' THEN RAISE EXCEPTION 'This request is already decided.' USING ERRCODE='23514'; END IF;
 IF (to_jsonb(NEW)-fixed) IS DISTINCT FROM (to_jsonb(OLD)-fixed) THEN RAISE EXCEPTION 'A request cannot be edited. Withdraw it and send a new one.' USING ERRCODE='23514'; END IF;
 IF NEW.decided_by IS DISTINCT FROM me.staff_id THEN RAISE EXCEPTION 'Record who decided the request.' USING ERRCODE='23514'; END IF;
 IF NEW.status='Withdrawn' THEN
  IF me.staff_id<>OLD.requested_by THEN RAISE EXCEPTION 'Only the person who sent a request can withdraw it.' USING ERRCODE='42501'; END IF;
  RETURN NEW;
 END IF;
 IF me.category_code IS DISTINCT FROM 'PARTNER' THEN RAISE EXCEPTION 'A Partner approves this request.' USING ERRCODE='42501'; END IF;
 IF NEW.status='Approved' AND me.staff_id=OLD.requested_by AND length(btrim(COALESCE(NEW.override_reason,'')))<10 THEN
  RAISE EXCEPTION 'You sent this request. Give a reason of at least 10 characters for approving it yourself.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

ALTER TABLE erp_private.prior_billing_documents ALTER COLUMN batch_id DROP NOT NULL,
 ADD COLUMN approval_id uuid UNIQUE REFERENCES erp_private.billing_approvals(approval_id),
 ADD CONSTRAINT prior_billing_documents_origin CHECK((batch_id IS NULL)<>(approval_id IS NULL));
ALTER TABLE erp_private.client_advances ADD COLUMN approval_id uuid UNIQUE REFERENCES erp_private.billing_approvals(approval_id);
CREATE TABLE erp_private.prior_billing_adjustments(
 adjustment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 approval_id uuid NOT NULL UNIQUE REFERENCES erp_private.billing_approvals(approval_id),
 doc_id uuid NOT NULL REFERENCES erp_private.prior_billing_documents(doc_id),
 client_id uuid NOT NULL REFERENCES erp_private.clients(client_id),
 firm_id uuid NOT NULL REFERENCES erp_private.firms(firm_id),
 kind text NOT NULL CHECK(kind IN('Historical payment','Historical credit note','Corrected amounts','Cancelled','Moved to another client')),
 effective_date date NOT NULL,
 reference text NOT NULL CHECK(length(btrim(reference)) BETWEEN 1 AND 100),
 total_change numeric(14,2) NOT NULL DEFAULT 0,
 owed_change numeric(14,2) NOT NULL,
 method text,
 evidence_type text NOT NULL CHECK(evidence_type IN('M-Pesa reference','Cheque number','Bank transfer reference','Cash receipt number','Upload document')),
 evidence_document_id uuid REFERENCES erp_private.documents(document_id),
 reason text NOT NULL CHECK(length(btrim(reason))>=10),
 created_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(kind NOT IN('Historical payment','Historical credit note') OR (owed_change<0 AND total_change=0)));
CREATE INDEX prior_billing_adjustments_doc_idx ON erp_private.prior_billing_adjustments(doc_id);
CREATE INDEX prior_billing_adjustments_client_idx ON erp_private.prior_billing_adjustments(client_id,firm_id);
CREATE INDEX prior_billing_adjustments_firm_idx ON erp_private.prior_billing_adjustments(firm_id);
CREATE INDEX prior_billing_adjustments_by_idx ON erp_private.prior_billing_adjustments(created_by);
CREATE INDEX prior_billing_adjustments_document_idx ON erp_private.prior_billing_adjustments(evidence_document_id) WHERE evidence_document_id IS NOT NULL;

CREATE OR REPLACE FUNCTION erp_private.prior_billing_outstanding(p_doc uuid) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT round(d.amount_due+COALESCE((SELECT sum(x.owed_change) FROM erp_private.prior_billing_adjustments x WHERE x.doc_id=d.doc_id),0)
  -COALESCE((SELECT sum(r.amount) FROM erp_private.prior_billing_receipts r WHERE r.doc_id=d.doc_id),0)
  -COALESCE((SELECT sum(w.amount) FROM erp_private.client_withholdings w WHERE w.prior_doc_id=d.doc_id AND w.status='Approved'),0),2) FROM erp_private.prior_billing_documents d WHERE d.doc_id=p_doc $$;
CREATE FUNCTION erp_private.prior_billing_total(p_doc uuid) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT round(d.total_amount+COALESCE((SELECT sum(x.total_change) FROM erp_private.prior_billing_adjustments x WHERE x.doc_id=d.doc_id),0),2) FROM erp_private.prior_billing_documents d WHERE d.doc_id=p_doc $$;
-- What was owed at the end of a date. Money, credit and corrections dated later leave it as it was.
CREATE FUNCTION erp_private.prior_balance_at(p_doc uuid,p_on date) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT CASE WHEN d.doc_date>p_on THEN 0 ELSE round(d.amount_due+COALESCE((SELECT sum(x.owed_change) FROM erp_private.prior_billing_adjustments x WHERE x.doc_id=d.doc_id AND x.effective_date<=p_on),0)
  -COALESCE((SELECT sum(r.amount) FROM erp_private.prior_billing_receipts r WHERE r.doc_id=d.doc_id AND r.payment_date<=p_on),0)
  -COALESCE((SELECT sum(w.amount) FROM erp_private.client_withholdings w WHERE w.prior_doc_id=d.doc_id AND w.status='Approved' AND w.certificate_date<=p_on),0),2) END FROM erp_private.prior_billing_documents d WHERE d.doc_id=p_doc $$;
CREATE FUNCTION erp_private.invoice_balance_at(p_inv uuid,p_on date) RETURNS numeric LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT CASE WHEN i.invoice_date>p_on OR i.status<>'Posted' THEN 0 ELSE round(i.total_amount
  -COALESCE((SELECT sum(p.amount) FROM erp_private.payments p WHERE p.invoice_id=i.invoice_id AND p.payment_date<=p_on),0)
  -COALESCE((SELECT sum(c.total_amount) FROM erp_private.invoice_credit_notes c WHERE c.invoice_id=i.invoice_id AND c.status='Issued' AND c.deleted_at IS NULL AND c.credit_date<=p_on),0)
  -COALESCE((SELECT sum(o.amount) FROM erp_private.invoice_write_offs o WHERE o.invoice_id=i.invoice_id AND o.status='Recorded' AND (o.written_off_at AT TIME ZONE 'Africa/Nairobi')::date<=p_on),0)
  -COALESCE((SELECT sum(w.amount) FROM erp_private.client_withholdings w WHERE w.invoice_id=i.invoice_id AND w.status='Approved' AND w.certificate_date<=p_on),0)
  +COALESCE((SELECT sum(a.amount) FROM erp_private.client_advances a JOIN erp_private.invoice_credit_notes c ON c.credit_note_id=a.source_credit_note_id WHERE c.invoice_id=i.invoice_id AND c.status='Issued' AND c.deleted_at IS NULL AND a.received_date<=p_on),0),2) END FROM erp_private.invoices i WHERE i.invoice_id=p_inv $$;
CREATE FUNCTION erp_private.advance_balance_at(p_adv uuid,p_on date) RETURNS numeric LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT CASE WHEN a.received_date>p_on THEN 0 ELSE round(a.amount
  -COALESCE((SELECT sum(p.amount) FROM erp_private.payments p WHERE p.advance_id=a.advance_id AND p.payment_date<=p_on),0)
  -COALESCE((SELECT sum(q.amount) FROM erp_private.prior_billing_receipts q WHERE q.advance_id=a.advance_id AND q.payment_date<=p_on),0)
  -COALESCE((SELECT sum(m.amount) FROM erp_private.advance_movements m WHERE m.advance_id=a.advance_id AND m.movement_date<=p_on),0),2) END FROM erp_private.client_advances a WHERE a.advance_id=p_adv $$;

-- 2. Reconciling one client with one firm --------------------------------------------------------------------------------
CREATE TABLE erp_private.prior_reconciliations(
 reconciliation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 approval_id uuid NOT NULL UNIQUE REFERENCES erp_private.billing_approvals(approval_id),
 client_id uuid NOT NULL REFERENCES erp_private.clients(client_id),
 firm_id uuid NOT NULL REFERENCES erp_private.firms(firm_id),
 cutoff_date date NOT NULL,
 original_balance numeric(14,2) NOT NULL,
 nexus_balance numeric(14,2) NOT NULL,
 difference numeric(14,2) GENERATED ALWAYS AS (original_balance-nexus_balance) STORED,
 lines jsonb NOT NULL DEFAULT '[]',
 note text NOT NULL,
 prepared_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),
 prepared_at timestamptz NOT NULL,
 approved_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),
 approved_at timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'Locked' CHECK(status IN('Locked','Reopened')),
 reopen_approval_id uuid UNIQUE REFERENCES erp_private.billing_approvals(approval_id),
 CHECK((status='Reopened')=(reopen_approval_id IS NOT NULL)));
CREATE UNIQUE INDEX prior_reconciliations_locked ON erp_private.prior_reconciliations(client_id,firm_id) WHERE status='Locked';
CREATE INDEX prior_reconciliations_firm_idx ON erp_private.prior_reconciliations(firm_id);
CREATE INDEX prior_reconciliations_prepared_idx ON erp_private.prior_reconciliations(prepared_by);
CREATE INDEX prior_reconciliations_approved_idx ON erp_private.prior_reconciliations(approved_by);
CREATE FUNCTION erp_private.prior_account_locked(p_client uuid,p_firm uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT EXISTS(SELECT 1 FROM erp_private.prior_reconciliations r WHERE r.client_id=p_client AND r.firm_id=p_firm AND r.status='Locked') $$;
CREATE FUNCTION erp_private.prior_account_balance_at(p_client uuid,p_firm uuid,p_on date) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT COALESCE(sum(erp_private.prior_balance_at(d.doc_id,p_on)),0) FROM erp_private.prior_billing_documents d WHERE d.kind='Invoice' AND d.client_id=p_client AND d.firm_id=p_firm $$;

-- Carries out one approved request about previous-system billing, once. The request is the only input, so what the Partner saw is what is written.
CREATE FUNCTION erp_private.prior_request_apply(p_approval uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me erp_private.staff_members;q erp_private.billing_approvals;j jsonb;d erp_private.prior_billing_documents;ev erp_private.documents;act text;owed numeric;tot numeric;change numeric;tchange numeric:=0;on_ date;new_id uuid;label text;today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;r erp_private.prior_reconciliations;
BEGIN
 me:=erp_private.actor();
 SELECT * INTO q FROM erp_private.billing_approvals WHERE approval_id=p_approval FOR UPDATE;
 IF q.approval_id IS NULL OR q.status<>'Approved' OR q.decided_by IS DISTINCT FROM me.staff_id OR me.category_code IS DISTINCT FROM 'PARTNER' THEN RAISE EXCEPTION 'A Partner approves this request first.' USING ERRCODE='42501'; END IF;
 IF NOT erp_private.billing_allowed(NULL,q.client_id,q.firm_id,true) THEN RAISE EXCEPTION 'This record is not available.' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.prior_billing_adjustments x WHERE x.approval_id=p_approval) OR EXISTS(SELECT 1 FROM erp_private.prior_billing_documents x WHERE x.approval_id=p_approval)
  OR EXISTS(SELECT 1 FROM erp_private.client_advances x WHERE x.approval_id=p_approval) OR EXISTS(SELECT 1 FROM erp_private.prior_reconciliations x WHERE p_approval IN(x.approval_id,x.reopen_approval_id)) THEN RAISE EXCEPTION 'This request was already carried out.' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(q.client_id::text||q.firm_id::text||':previous',0));
 j:=q.details;act:=j->>'step';
 IF q.kind='Reconciliation' THEN
  IF erp_private.prior_account_locked(q.client_id,q.firm_id) THEN RAISE EXCEPTION 'This account is already reconciled and locked.' USING ERRCODE='23514'; END IF;
  IF (j->>'cutoff_date')::date>today THEN RAISE EXCEPTION 'The cut-off date cannot be in the future.' USING ERRCODE='23514'; END IF;
  owed:=erp_private.prior_account_balance_at(q.client_id,q.firm_id,(j->>'cutoff_date')::date);
  IF owed<>(j->>'nexus_balance')::numeric THEN RAISE EXCEPTION 'The balance in Nexus changed after this was sent. Reject it and prepare the comparison again.' USING ERRCODE='23514'; END IF;
  INSERT INTO erp_private.prior_reconciliations(approval_id,client_id,firm_id,cutoff_date,original_balance,nexus_balance,lines,note,prepared_by,prepared_at,approved_by,approved_at)
   VALUES(p_approval,q.client_id,q.firm_id,(j->>'cutoff_date')::date,(j->>'original_balance')::numeric,owed,COALESCE(j->'lines','[]'),q.reason,q.requested_by,q.requested_at,me.staff_id,now()) RETURNING reconciliation_id INTO new_id;
  RETURN jsonb_build_object('reconciliation_id',new_id,'locked',true);
 ELSIF q.kind='Reconciliation reopening' THEN
  UPDATE erp_private.prior_reconciliations SET status='Reopened',reopen_approval_id=p_approval WHERE reconciliation_id=q.target_id AND client_id=q.client_id AND firm_id=q.firm_id AND status='Locked';
  IF NOT FOUND THEN RAISE EXCEPTION 'This account is not locked.' USING ERRCODE='23514'; END IF;
  RETURN jsonb_build_object('reopened',true);
 ELSIF q.kind<>'Previous-system correction' THEN RAISE EXCEPTION 'This request is carried out elsewhere.' USING ERRCODE='23514'; END IF;

 IF erp_private.prior_account_locked(q.client_id,q.firm_id) THEN RAISE EXCEPTION 'This account is reconciled and locked. Ask a Partner to reopen it first.' USING ERRCODE='23514'; END IF;
 on_:=(j->>'date')::date;IF on_ IS NULL OR on_>today THEN RAISE EXCEPTION 'The date cannot be in the future.' USING ERRCODE='23514'; END IF;
 IF NULLIF(j->>'evidence_document_id','') IS NOT NULL THEN
  SELECT * INTO ev FROM erp_private.documents WHERE document_id=(j->>'evidence_document_id')::uuid AND deleted_at IS NULL;
  IF ev.document_id IS NULL OR ev.client_id<>q.client_id OR ev.handling_firm_id<>q.firm_id THEN RAISE EXCEPTION 'The uploaded file must belong to this client and firm.' USING ERRCODE='23514'; END IF;
 ELSIF length(btrim(COALESCE(j->>'evidence_reference','')))=0 THEN RAISE EXCEPTION 'Give the evidence for this correction.' USING ERRCODE='23514'; END IF;

 IF act='invoice' THEN
  label:=btrim(j->>'reference');
  IF EXISTS(SELECT 1 FROM erp_private.prior_billing_documents x WHERE x.kind='Invoice' AND upper(x.reference)=upper(label) AND erp_private.prior_billing_total(x.doc_id)>0) THEN RAISE EXCEPTION 'Invoice % is already here. It is counted once.',label USING ERRCODE='23514'; END IF;
  INSERT INTO erp_private.prior_billing_documents(approval_id,source,kind,reference,client_id,firm_id,doc_date,due_date,total_amount,amount_due,prior_status,source_detail)
   VALUES(p_approval,'Added '||to_char(clock_timestamp(),'YYMMDDHH24MISSMS'),'Invoice',label,q.client_id,q.firm_id,on_,NULLIF(j->>'due_date','')::date,(j->>'total')::numeric,(j->>'owed')::numeric,'Added after the move',
    jsonb_build_object('evidence_type',j->>'evidence_type','evidence_reference',j->>'evidence_reference','reason',q.reason)) RETURNING doc_id INTO new_id;
  RETURN jsonb_build_object('doc_id',new_id);
 ELSIF act='advance' THEN
  INSERT INTO erp_private.client_advances(request_id,client_id,firm_id,receipt_number,received_date,method,reference,amount,purpose,approval_id,created_by)
   VALUES(q.request_id,q.client_id,q.firm_id,'PREV/'||(SELECT f.firm_code FROM erp_private.firms f WHERE f.firm_id=q.firm_id)||'/'||btrim(j->>'reference'),on_,j->>'method',COALESCE(NULLIF(btrim(j->>'evidence_reference'),''),'Uploaded document'),(j->>'amount')::numeric,'Unused credit brought over from the previous system',p_approval,q.requested_by) RETURNING advance_id INTO new_id;
  RETURN jsonb_build_object('advance_id',new_id);
 END IF;

 SELECT * INTO d FROM erp_private.prior_billing_documents WHERE doc_id=q.target_id AND kind='Invoice' FOR UPDATE;
 IF d.doc_id IS NULL OR d.client_id<>q.client_id OR d.firm_id IS DISTINCT FROM q.firm_id THEN RAISE EXCEPTION 'This invoice is not on this client account.' USING ERRCODE='23514'; END IF;
 owed:=erp_private.prior_billing_outstanding(d.doc_id);tot:=erp_private.prior_billing_total(d.doc_id);
 IF tot<=0 THEN RAISE EXCEPTION 'This invoice was already cancelled or moved.' USING ERRCODE='23514'; END IF;
 IF act IN('payment','credit') THEN
  change:=-(j->>'amount')::numeric;IF on_<d.doc_date THEN RAISE EXCEPTION 'The date must be on or after the invoice date.' USING ERRCODE='23514'; END IF;
  IF change>=0 OR owed+change<0 THEN RAISE EXCEPTION 'Only KES % is still owed on %.',owed,d.reference USING ERRCODE='23514'; END IF;
  label:=CASE act WHEN 'payment' THEN 'Historical payment' ELSE 'Historical credit note' END;
 ELSE
  on_:=d.doc_date;
  IF act='amounts' THEN
   tchange:=(j->>'total')::numeric-tot;change:=(j->>'owed')::numeric-owed;
   IF (j->>'total')::numeric<=0 OR (j->>'owed')::numeric<0 OR (j->>'owed')::numeric>(j->>'total')::numeric THEN RAISE EXCEPTION 'The amount owed must be between nil and the invoice total.' USING ERRCODE='23514'; END IF;
   IF tchange=0 AND change=0 THEN RAISE EXCEPTION 'Nothing changes.' USING ERRCODE='23514'; END IF;label:='Corrected amounts';
  ELSIF act IN('cancel','move') THEN
   IF COALESCE((SELECT sum(x.amount) FROM erp_private.prior_billing_receipts x WHERE x.doc_id=d.doc_id),0)<>0 OR EXISTS(SELECT 1 FROM erp_private.client_withholdings w WHERE w.prior_doc_id=d.doc_id AND w.status IN('Submitted','Approved')) THEN
    RAISE EXCEPTION 'Money or tax withheld is recorded on this invoice. Reverse it first.' USING ERRCODE='23514'; END IF;
   tchange:=-tot;change:=-owed;label:=CASE act WHEN 'cancel' THEN 'Cancelled' ELSE 'Moved to another client' END;
  ELSE RAISE EXCEPTION 'Choose what to correct.' USING ERRCODE='22023'; END IF;
 END IF;
 IF act='move' THEN
  IF (j->>'to_client_id')::uuid=q.client_id OR NOT erp_private.billing_allowed(NULL,(j->>'to_client_id')::uuid,q.firm_id,true) OR NOT EXISTS(SELECT 1 FROM erp_private.client_firm_links l WHERE l.client_id=(j->>'to_client_id')::uuid AND l.firm_id=q.firm_id) THEN RAISE EXCEPTION 'Choose another client of the same firm.' USING ERRCODE='23514'; END IF;
  IF erp_private.prior_account_locked((j->>'to_client_id')::uuid,q.firm_id) THEN RAISE EXCEPTION 'The other client''s account is reconciled and locked. Reopen it first.' USING ERRCODE='23514'; END IF;
 END IF;
 INSERT INTO erp_private.prior_billing_adjustments(approval_id,doc_id,client_id,firm_id,kind,effective_date,reference,total_change,owed_change,method,evidence_type,evidence_document_id,reason,created_by)
  VALUES(p_approval,d.doc_id,d.client_id,d.firm_id,label,on_,COALESCE(NULLIF(btrim(j->>'reference'),''),NULLIF(btrim(j->>'evidence_reference'),''),'Uploaded document'),tchange,change,NULLIF(j->>'method',''),j->>'evidence_type',NULLIF(j->>'evidence_document_id','')::uuid,q.reason,q.requested_by) RETURNING adjustment_id INTO new_id;
 IF act='move' THEN
  INSERT INTO erp_private.prior_billing_documents(approval_id,source,kind,reference,client_id,firm_id,doc_date,due_date,net_amount,vat_amount,total_amount,amount_due,prior_status,source_detail)
   VALUES(p_approval,'Moved '||to_char(clock_timestamp(),'YYMMDDHH24MISSMS'),'Invoice',d.reference,(j->>'to_client_id')::uuid,d.firm_id,d.doc_date,d.due_date,NULL,NULL,tot,owed,d.prior_status,d.source_detail);
 END IF;
 RETURN jsonb_build_object('adjustment_id',new_id);
END $$;

-- 3. Following up what clients owe ---------------------------------------------------------------------------------------
-- Each contact, promise, dispute or reminder is a line that stays. The account row is only the latest position, kept by the database.
CREATE TABLE erp_private.billing_follow_ups(
 follow_up_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 request_id uuid NOT NULL UNIQUE,
 client_id uuid NOT NULL REFERENCES erp_private.clients(client_id),
 firm_id uuid NOT NULL REFERENCES erp_private.firms(firm_id),
 kind text NOT NULL CHECK(kind IN('Contact','Reminder','Assignment')),
 on_date date NOT NULL,
 channel text CHECK(channel IN('Phone','Email','WhatsApp','Meeting','Letter','Other')),
 contact_name text CHECK(length(contact_name)<=200),
 response text CHECK(length(response)<=2000),
 dispute text CHECK(dispute IN('Open','Resolved')),
 promise_amount numeric(14,2) CHECK(promise_amount>0),
 promise_date date,
 next_action text CHECK(length(next_action)<=500),
 next_action_on date,
 collector_id uuid REFERENCES erp_private.staff_members(staff_id),
 message text CHECK(length(message)<=5000),
 balance numeric(14,2),
 invoices jsonb NOT NULL DEFAULT '[]',
 created_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK((promise_amount IS NULL)=(promise_date IS NULL)),
 CHECK(kind<>'Reminder' OR (channel IN('Email','WhatsApp') AND length(btrim(COALESCE(message,'')))>0)),
 CHECK(kind<>'Assignment' OR collector_id IS NOT NULL),
 CHECK(kind<>'Contact' OR (channel IS NOT NULL AND length(btrim(COALESCE(response,'')))>=3)));
CREATE INDEX billing_follow_ups_client_idx ON erp_private.billing_follow_ups(client_id,firm_id,created_at DESC);
CREATE INDEX billing_follow_ups_firm_idx ON erp_private.billing_follow_ups(firm_id);
CREATE INDEX billing_follow_ups_collector_idx ON erp_private.billing_follow_ups(collector_id) WHERE collector_id IS NOT NULL;
CREATE INDEX billing_follow_ups_by_idx ON erp_private.billing_follow_ups(created_by);
CREATE TABLE erp_private.billing_collections(
 client_id uuid NOT NULL REFERENCES erp_private.clients(client_id),
 firm_id uuid NOT NULL REFERENCES erp_private.firms(firm_id),
 collector_id uuid REFERENCES erp_private.staff_members(staff_id),
 last_contact_on date,last_reminder_on date,last_response text,
 disputed boolean NOT NULL DEFAULT false,
 promise_amount numeric(14,2),promise_date date,
 next_action text,next_action_on date,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(client_id,firm_id));
CREATE INDEX billing_collections_firm_idx ON erp_private.billing_collections(firm_id);
CREATE INDEX billing_collections_collector_idx ON erp_private.billing_collections(collector_id);
CREATE FUNCTION erp_private.billing_follow_up_added() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;
BEGIN
 IF NEW.on_date>today THEN RAISE EXCEPTION 'The contact date cannot be in the future.' USING ERRCODE='23514'; END IF;
 IF NEW.promise_date<NEW.on_date THEN RAISE EXCEPTION 'The promised date must be on or after the contact date.' USING ERRCODE='23514'; END IF;
 IF NEW.collector_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.staff_members s WHERE s.staff_id=NEW.collector_id AND s.access_status='Active' AND s.deleted_at IS NULL AND s.category_code NOT IN('ADMIN','INTERN')) THEN
  RAISE EXCEPTION 'Choose an active member of staff to follow up.' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.billing_collections AS b(client_id,firm_id,collector_id,last_contact_on,last_reminder_on,last_response,disputed,promise_amount,promise_date,next_action,next_action_on)
  VALUES(NEW.client_id,NEW.firm_id,NEW.collector_id,CASE WHEN NEW.kind<>'Assignment' THEN NEW.on_date END,CASE WHEN NEW.kind='Reminder' THEN NEW.on_date END,NEW.response,COALESCE(NEW.dispute='Open',false),NEW.promise_amount,NEW.promise_date,NEW.next_action,NEW.next_action_on)
 ON CONFLICT(client_id,firm_id) DO UPDATE SET collector_id=COALESCE(EXCLUDED.collector_id,b.collector_id),last_contact_on=GREATEST(b.last_contact_on,EXCLUDED.last_contact_on),last_reminder_on=GREATEST(b.last_reminder_on,EXCLUDED.last_reminder_on),
  last_response=COALESCE(EXCLUDED.last_response,b.last_response),disputed=CASE WHEN NEW.dispute IS NULL THEN b.disputed ELSE NEW.dispute='Open' END,
  promise_amount=COALESCE(EXCLUDED.promise_amount,b.promise_amount),promise_date=COALESCE(EXCLUDED.promise_date,b.promise_date),
  next_action=CASE WHEN NEW.kind='Contact' THEN EXCLUDED.next_action ELSE COALESCE(EXCLUDED.next_action,b.next_action) END,next_action_on=CASE WHEN NEW.kind='Contact' THEN EXCLUDED.next_action_on ELSE COALESCE(EXCLUDED.next_action_on,b.next_action_on) END,updated_at=now();
 RETURN NULL;
END $$;
CREATE TRIGGER billing_follow_up_added AFTER INSERT ON erp_private.billing_follow_ups FOR EACH ROW EXECUTE FUNCTION erp_private.billing_follow_up_added();

-- 4. The accounts a firm is paid into ------------------------------------------------------------------------------------
CREATE TABLE erp_private.firm_receiving_accounts(
 account_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 firm_id uuid NOT NULL REFERENCES erp_private.firms(firm_id),
 label text NOT NULL CHECK(length(btrim(label)) BETWEEN 3 AND 100),
 is_active boolean NOT NULL DEFAULT true,
 created_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(account_id,firm_id));
CREATE UNIQUE INDEX firm_receiving_accounts_label ON erp_private.firm_receiving_accounts(firm_id,lower(btrim(label)));
CREATE INDEX firm_receiving_accounts_by_idx ON erp_private.firm_receiving_accounts(created_by);
ALTER TABLE erp_private.client_receipts ADD COLUMN receiving_account_id uuid,
 ADD CONSTRAINT client_receipts_account_fkey FOREIGN KEY(receiving_account_id,firm_id) REFERENCES erp_private.firm_receiving_accounts(account_id,firm_id);
CREATE INDEX client_receipts_account_idx ON erp_private.client_receipts(receiving_account_id) WHERE receiving_account_id IS NOT NULL;

-- 5. Access --------------------------------------------------------------------------------------------------------------
DO $access$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['prior_billing_adjustments','prior_reconciliations','billing_follow_ups','billing_collections','firm_receiving_accounts'] LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);EXECUTE format('GRANT SELECT ON erp_private.%I TO erp_api',t);
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
  IF t<>'firm_receiving_accounts' THEN EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR SELECT TO erp_api USING(erp_private.billing_allowed(NULL,client_id,firm_id))',t||'_read',t); END IF;
 END LOOP;
END $access$;
GRANT INSERT ON erp_private.billing_follow_ups,erp_private.firm_receiving_accounts TO erp_api;
GRANT UPDATE(is_active) ON erp_private.firm_receiving_accounts TO erp_api;
CREATE POLICY billing_follow_ups_add ON erp_private.billing_follow_ups FOR INSERT TO erp_api WITH CHECK(erp_private.billing_allowed(NULL,client_id,firm_id,true) AND created_by=(erp_private.actor()).staff_id);
CREATE POLICY firm_receiving_accounts_read ON erp_private.firm_receiving_accounts FOR SELECT TO erp_api USING(erp_private.firm_allowed(firm_id));
CREATE POLICY firm_receiving_accounts_add ON erp_private.firm_receiving_accounts FOR INSERT TO erp_api WITH CHECK((erp_private.actor()).category_code='PARTNER' AND erp_private.firm_allowed(firm_id) AND created_by=(erp_private.actor()).staff_id);
CREATE POLICY firm_receiving_accounts_change ON erp_private.firm_receiving_accounts FOR UPDATE TO erp_api USING((erp_private.actor()).category_code='PARTNER' AND erp_private.firm_allowed(firm_id)) WITH CHECK((erp_private.actor()).category_code='PARTNER' AND erp_private.firm_allowed(firm_id));
CREATE TRIGGER immutable BEFORE UPDATE ON erp_private.prior_billing_adjustments FOR EACH ROW EXECUTE FUNCTION erp_private.reject_audit_change();
CREATE TRIGGER immutable BEFORE UPDATE ON erp_private.billing_follow_ups FOR EACH ROW EXECUTE FUNCTION erp_private.reject_audit_change();
CREATE TRIGGER change_audit AFTER INSERT ON erp_private.prior_billing_adjustments FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('adjustment_id');
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.prior_reconciliations FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('reconciliation_id');
CREATE TRIGGER change_audit AFTER INSERT ON erp_private.billing_follow_ups FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('follow_up_id');
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.firm_receiving_accounts FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('account_id');
REVOKE ALL ON FUNCTION erp_private.prior_request_apply(uuid),erp_private.prior_account_locked(uuid,uuid),erp_private.prior_account_balance_at(uuid,uuid,date),erp_private.prior_billing_total(uuid),erp_private.prior_balance_at(uuid,date),erp_private.invoice_balance_at(uuid,date),erp_private.advance_balance_at(uuid,date),erp_private.billing_follow_up_added() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.prior_request_apply(uuid),erp_private.prior_account_locked(uuid,uuid),erp_private.prior_account_balance_at(uuid,uuid,date),erp_private.prior_billing_total(uuid),erp_private.prior_balance_at(uuid,date),erp_private.invoice_balance_at(uuid,date),erp_private.advance_balance_at(uuid,date) TO erp_api;
