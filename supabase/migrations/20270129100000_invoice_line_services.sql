-- Invoicing alignment, part 1: every invoice line names its service, narration, billing type and (optionally) its own project.
-- An invoice may stand without a project when a Manager or Partner gives a reason. The person checking an invoice or credit
-- note may correct each line's narration once. A Manager may reset a posted invoice. Recurring fees run per project and service.

ALTER TABLE erp_private.firms ADD COLUMN invoice_due_days integer CHECK(invoice_due_days BETWEEN 0 AND 365);
COMMENT ON COLUMN erp_private.firms.invoice_due_days IS 'Days from invoice date to due date. Empty means 14.';

-- 1. Invoices without a project ---------------------------------------------------------------------------------------
ALTER TABLE erp_private.invoices ALTER COLUMN project_id DROP NOT NULL;
ALTER TABLE erp_private.invoices ADD COLUMN no_project_reason text, ADD COLUMN narration_changes jsonb NOT NULL DEFAULT '[]',
 ADD CONSTRAINT invoice_project_or_reason CHECK((project_id IS NOT NULL AND no_project_reason IS NULL) OR (project_id IS NULL AND length(btrim(COALESCE(no_project_reason,'')))>=10)),
 ADD CONSTRAINT invoices_firm_only_fkey FOREIGN KEY(firm_id) REFERENCES erp_private.firms(firm_id),
 ADD CONSTRAINT invoices_client_only_fkey FOREIGN KEY(client_id) REFERENCES erp_private.clients(client_id),
 ADD CONSTRAINT invoices_invoice_client_firm_key UNIQUE(invoice_id,client_id,firm_id);
ALTER TABLE erp_private.invoice_credit_notes ADD COLUMN narration_changes jsonb NOT NULL DEFAULT '[]';

-- The project decides who sees an invoice. Without one, the firm and the client do.
CREATE FUNCTION erp_private.billing_allowed(p uuid,c uuid,f uuid,writing boolean DEFAULT false) RETURNS boolean LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT CASE WHEN p IS NOT NULL THEN erp_private.finance_allowed(p,writing)
  ELSE erp_private.firm_allowed(f) AND erp_private.client_allowed(c) AND (erp_private.has_capability('FINANCE') OR (NOT writing AND erp_private.is_leader())) END
$$;
REVOKE ALL ON FUNCTION erp_private.billing_allowed(uuid,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.billing_allowed(uuid,uuid,uuid,boolean) TO erp_api;

-- The same access rule on the invoice and on everything recorded against it.
ALTER POLICY invoices_read ON erp_private.invoices USING(erp_private.billing_allowed(project_id,client_id,firm_id));
ALTER POLICY invoices_add ON erp_private.invoices WITH CHECK(erp_private.billing_allowed(project_id,client_id,firm_id,true) AND created_by=(erp_private.actor()).staff_id AND status='Draft');
ALTER POLICY invoices_update ON erp_private.invoices USING(erp_private.billing_allowed(project_id,client_id,firm_id,true)) WITH CHECK(erp_private.billing_allowed(project_id,client_id,firm_id,true));
ALTER POLICY payments_read ON erp_private.payments USING(erp_private.billing_allowed(project_id,client_id,firm_id));
ALTER POLICY payments_add ON erp_private.payments WITH CHECK(erp_private.billing_allowed(project_id,client_id,firm_id,true) AND created_by=(erp_private.actor()).staff_id);
ALTER POLICY credit_notes_read ON erp_private.invoice_credit_notes USING(erp_private.billing_allowed(project_id,client_id,firm_id));
ALTER POLICY credit_notes_add ON erp_private.invoice_credit_notes WITH CHECK(erp_private.billing_allowed(project_id,client_id,firm_id,true) AND prepared_by=(erp_private.actor()).staff_id AND status='Draft');
ALTER POLICY credit_notes_update ON erp_private.invoice_credit_notes USING(erp_private.billing_allowed(project_id,client_id,firm_id,true)) WITH CHECK(erp_private.billing_allowed(project_id,client_id,firm_id,true));
ALTER POLICY write_offs_read ON erp_private.invoice_write_offs USING(erp_private.billing_allowed(project_id,client_id,firm_id));
ALTER POLICY write_offs_add ON erp_private.invoice_write_offs WITH CHECK(erp_private.billing_allowed(project_id,client_id,firm_id,true) AND written_off_by=(erp_private.actor()).staff_id AND status='Recorded');
ALTER POLICY write_offs_update ON erp_private.invoice_write_offs USING(erp_private.billing_allowed(project_id,client_id,firm_id,true)) WITH CHECK(erp_private.billing_allowed(project_id,client_id,firm_id,true));
-- An eTIMS reference carries no client of its own: it follows its invoice.
ALTER POLICY etims_read ON erp_private.invoice_etims USING(CASE WHEN project_id IS NOT NULL THEN erp_private.finance_allowed(project_id) ELSE EXISTS(SELECT 1 FROM erp_private.invoices i WHERE i.invoice_id=invoice_etims.invoice_id) END);
ALTER POLICY etims_add ON erp_private.invoice_etims WITH CHECK(recorded_by=(erp_private.actor()).staff_id AND CASE WHEN project_id IS NOT NULL THEN erp_private.finance_allowed(project_id,true)
 ELSE EXISTS(SELECT 1 FROM erp_private.invoices i WHERE i.invoice_id=invoice_etims.invoice_id AND erp_private.billing_allowed(i.project_id,i.client_id,i.firm_id,true)) END);

ALTER TABLE erp_private.payments ALTER COLUMN project_id DROP NOT NULL,
 ADD CONSTRAINT payments_invoice_client_firm_fkey FOREIGN KEY(invoice_id,client_id,firm_id) REFERENCES erp_private.invoices(invoice_id,client_id,firm_id);
ALTER TABLE erp_private.invoice_credit_notes ALTER COLUMN project_id DROP NOT NULL,
 ADD CONSTRAINT credit_notes_invoice_client_firm_fkey FOREIGN KEY(invoice_id,client_id,firm_id) REFERENCES erp_private.invoices(invoice_id,client_id,firm_id);
ALTER TABLE erp_private.invoice_write_offs ALTER COLUMN project_id DROP NOT NULL,
 ADD CONSTRAINT write_offs_invoice_client_firm_fkey FOREIGN KEY(invoice_id,client_id,firm_id) REFERENCES erp_private.invoices(invoice_id,client_id,firm_id);
ALTER TABLE erp_private.invoice_etims ALTER COLUMN project_id DROP NOT NULL;

-- A foreign key is not checked when the project is empty, so say it outright: the record carries the invoice's project, or none if it has none.
CREATE FUNCTION erp_private.invoice_child_project_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF NEW.project_id IS NULL AND EXISTS(SELECT 1 FROM erp_private.invoices i WHERE i.invoice_id=NEW.invoice_id AND i.project_id IS NOT NULL) THEN
  RAISE EXCEPTION 'This record must carry the project of its invoice.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.invoice_child_project_guard() FROM PUBLIC,anon,authenticated,service_role,erp_api;
CREATE TRIGGER a_invoice_child_project BEFORE INSERT ON erp_private.payments FOR EACH ROW EXECUTE FUNCTION erp_private.invoice_child_project_guard();
CREATE TRIGGER a_invoice_child_project BEFORE INSERT ON erp_private.invoice_credit_notes FOR EACH ROW EXECUTE FUNCTION erp_private.invoice_child_project_guard();
CREATE TRIGGER a_invoice_child_project BEFORE INSERT ON erp_private.invoice_write_offs FOR EACH ROW EXECUTE FUNCTION erp_private.invoice_child_project_guard();
CREATE TRIGGER a_invoice_child_project BEFORE INSERT ON erp_private.invoice_etims FOR EACH ROW EXECUTE FUNCTION erp_private.invoice_child_project_guard();

-- 2. What each line must say ------------------------------------------------------------------------------------------
-- Empty text means the line is complete. The server uses the same function before printing or sending.
CREATE FUNCTION erp_private.invoice_line_gaps(p_lines jsonb) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT COALESCE(string_agg(g.msg,' ' ORDER BY g.n),'') FROM (
  SELECT n,'Line '||n||': '||concat_ws(' and ',
    CASE WHEN NOT EXISTS(SELECT 1 FROM erp_private.services s WHERE s.service_code=l->>'service_code') THEN 'choose a service' END,
    CASE WHEN btrim(COALESCE(l->>'description',''))='' THEN 'write the narration' END,
    CASE WHEN COALESCE((l->>'net')::numeric,0)<=0 THEN 'enter an amount above zero' END)||'.' msg,
   NOT EXISTS(SELECT 1 FROM erp_private.services s WHERE s.service_code=l->>'service_code') OR btrim(COALESCE(l->>'description',''))='' OR COALESCE((l->>'net')::numeric,0)<=0 bad
  FROM jsonb_array_elements(p_lines) WITH ORDINALITY AS x(l,n)) g WHERE g.bad
$$;
REVOKE ALL ON FUNCTION erp_private.invoice_line_gaps(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.invoice_line_gaps(jsonb) TO erp_api;

-- True when one line changed, only in its narration, and the change is recorded as that line's first and only one.
CREATE FUNCTION erp_private.one_narration_change(o_lines jsonb,n_lines jsonb,o_log jsonb,n_log jsonb,p_actor uuid) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
 WITH d AS (SELECT (a.n-1)::int line_no,a.l o,b.l n FROM jsonb_array_elements(o_lines) WITH ORDINALITY a(l,n) JOIN jsonb_array_elements(n_lines) WITH ORDINALITY b(l,n) ON a.n=b.n WHERE a.l IS DISTINCT FROM b.l),
 e AS (SELECT n_log->-1 x)
 SELECT jsonb_array_length(o_lines)=jsonb_array_length(n_lines) AND (SELECT count(*) FROM d)=1
  AND (SELECT (o-'description')=(n-'description') AND btrim(COALESCE(n->>'description',''))<>'' FROM d)
  AND jsonb_array_length(n_log)=jsonb_array_length(o_log)+1 AND (n_log-(-1))=o_log
  AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(o_log) y WHERE (y->>'line_no')::int=(SELECT line_no FROM d))
  AND (SELECT (x->>'line_no')::int=d.line_no AND x->>'before'=d.o->>'description' AND x->>'after'=d.n->>'description' AND x->>'by'=p_actor::text FROM e,d)
$$;
REVOKE ALL ON FUNCTION erp_private.one_narration_change(jsonb,jsonb,jsonb,jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.one_narration_change(jsonb,jsonb,jsonb,jsonb,uuid) TO erp_api;

CREATE OR REPLACE FUNCTION erp_private.invoice_review_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE why text:=btrim(COALESCE(NEW.review_override_reason,''));gaps text;
BEGIN
 -- Back in Draft (returned or reset), every narration is open again. The audit trail keeps the earlier changes.
 IF NEW.status='Draft' AND NEW.review_stage='Draft' THEN NEW.narration_changes:='[]'; END IF;
 IF OLD.status<>'Draft' THEN RETURN NEW; END IF;
 IF NEW.status='Void' THEN RETURN NEW; END IF;
 IF NEW.status='Posted' THEN
  IF OLD.review_stage<>'Checked' THEN RAISE EXCEPTION 'Check the invoice before posting it.' USING ERRCODE='23514'; END IF;
  IF NEW.posted_by IN (OLD.created_by,OLD.submitted_by) AND length(why)<10 THEN
   RAISE EXCEPTION 'The person who prepared an invoice cannot post it.' USING ERRCODE='23514'; END IF;
 ELSIF NEW.review_stage<>OLD.review_stage THEN
  IF OLD.review_stage='Draft' AND NEW.review_stage='Submitted' THEN
   IF NEW.submitted_by IS NULL THEN RAISE EXCEPTION 'Record who submitted the invoice.' USING ERRCODE='23514'; END IF;
  ELSIF OLD.review_stage='Submitted' AND NEW.review_stage='Checked' THEN
   IF NEW.checked_by IS NULL THEN RAISE EXCEPTION 'Record who checked the invoice.' USING ERRCODE='23514'; END IF;
   IF NEW.checked_by IS NOT DISTINCT FROM OLD.submitted_by AND length(why)<10 THEN
    RAISE EXCEPTION 'The person who submitted an invoice cannot check it.' USING ERRCODE='23514'; END IF;
  ELSIF NEW.review_stage='Draft' AND OLD.review_stage IN ('Submitted','Checked') THEN
   IF length(btrim(COALESCE(NEW.return_note,'')))<3 THEN RAISE EXCEPTION 'Give a reason for returning the invoice.' USING ERRCODE='23514'; END IF;
  ELSE RAISE EXCEPTION 'Invalid invoice review step.' USING ERRCODE='23514'; END IF;
 END IF;
 IF NEW.status='Posted' OR (OLD.review_stage='Draft' AND NEW.review_stage='Submitted') THEN
  gaps:=erp_private.invoice_line_gaps(NEW.lines);
  IF gaps<>'' THEN RAISE EXCEPTION 'Complete the invoice lines first. %',gaps USING ERRCODE='23514'; END IF;
 END IF;
 IF OLD.review_stage<>'Draft' THEN
  IF (NEW.net_amount,NEW.vat_amount,NEW.description,NEW.invoice_date,NEW.due_date,NEW.external_reference,NEW.service_from,NEW.service_to,NEW.no_project_reason)
    IS DISTINCT FROM (OLD.net_amount,OLD.vat_amount,OLD.description,OLD.invoice_date,OLD.due_date,OLD.external_reference,OLD.service_from,OLD.service_to,OLD.no_project_reason) THEN
   RAISE EXCEPTION 'Return the invoice to Draft before changing it.' USING ERRCODE='23514'; END IF;
  IF NEW.lines IS DISTINCT FROM OLD.lines OR (NEW.narration_changes IS DISTINCT FROM OLD.narration_changes AND NEW.review_stage<>'Draft') THEN
   IF NEW.status<>'Draft' OR NEW.review_stage<>OLD.review_stage THEN RAISE EXCEPTION 'Return the invoice to Draft before changing it.' USING ERRCODE='23514'; END IF;
   IF NOT erp_private.is_leader() OR (erp_private.actor()).staff_id IS NOT DISTINCT FROM OLD.submitted_by THEN
    RAISE EXCEPTION 'Only the Manager or Partner checking the invoice can correct a narration at this stage.' USING ERRCODE='42501'; END IF;
   IF NOT erp_private.one_narration_change(OLD.lines,NEW.lines,OLD.narration_changes,NEW.narration_changes,(erp_private.actor()).staff_id) THEN
    RAISE EXCEPTION 'Each line''s narration can be corrected once at this stage, and nothing else can change. Return the invoice to Draft for other changes.' USING ERRCODE='23514'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;

-- 3. Same rules for credit notes; and a Manager may reset a posted invoice ---------------------------------------------
DO $patch$
DECLARE def text;patched text;
BEGIN
 def:=pg_get_functiondef('erp_private.invoice_credit_note_guard()'::regprocedure);
 patched:=replace(def,$a$ IF OLD.status<>'Draft' AND (NEW.reason_code,NEW.reason,NEW.credit_date,NEW.lines,NEW.net_amount,NEW.vat_amount) IS DISTINCT FROM (OLD.reason_code,OLD.reason,OLD.credit_date,OLD.lines,OLD.net_amount,OLD.vat_amount) THEN$a$,
 $b$ IF NEW.status='Draft' THEN NEW.narration_changes:='[]'; END IF;
 IF OLD.status='Draft' AND NEW.status='Submitted' AND erp_private.invoice_line_gaps(NEW.lines)<>'' THEN
  RAISE EXCEPTION 'Complete the credit note lines first. %',erp_private.invoice_line_gaps(NEW.lines) USING ERRCODE='23514'; END IF;
 IF OLD.status='Submitted' AND NEW.status='Submitted' AND (NEW.lines,NEW.narration_changes) IS DISTINCT FROM (OLD.lines,OLD.narration_changes) THEN
  IF NOT erp_private.is_leader() OR (erp_private.actor()).staff_id IS NOT DISTINCT FROM OLD.prepared_by THEN
   RAISE EXCEPTION 'Only the Manager or Partner checking the credit note can correct a narration at this stage.' USING ERRCODE='42501'; END IF;
  IF NOT erp_private.one_narration_change(OLD.lines,NEW.lines,OLD.narration_changes,NEW.narration_changes,(erp_private.actor()).staff_id)
    OR (to_jsonb(NEW)-ARRAY['lines','narration_changes','revision','updated_at','total_amount']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['lines','narration_changes','revision','updated_at','total_amount']) THEN
   RAISE EXCEPTION 'Each line''s narration can be corrected once at this stage, and nothing else can change. Return the credit note to Draft for other changes.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.status<>'Draft' AND NEW.narration_changes IS DISTINCT FROM OLD.narration_changes THEN RAISE EXCEPTION 'The record of narration changes cannot be edited.' USING ERRCODE='23514'; END IF;
 IF OLD.status<>'Draft' AND (NEW.reason_code,NEW.reason,NEW.credit_date,NEW.lines,NEW.net_amount,NEW.vat_amount) IS DISTINCT FROM (OLD.reason_code,OLD.reason,OLD.credit_date,OLD.lines,OLD.net_amount,OLD.vat_amount) THEN$b$);
 IF patched=def THEN RAISE EXCEPTION 'invoice_credit_note_guard: rule not found'; END IF;EXECUTE patched;

 def:=pg_get_functiondef('erp_private.invoice_reset_check(erp_private.invoices,erp_private.invoices)'::regprocedure);
 patched:=replace(replace(def,$a$IF (erp_private.actor()).category_code IS DISTINCT FROM 'PARTNER' THEN RAISE EXCEPTION 'Only an Engagement Partner can reset a posted invoice to draft.'$a$,
  $b$IF NOT erp_private.is_leader() THEN RAISE EXCEPTION 'Only a Manager or Partner can reset a posted invoice to draft.'$b$),
  $a$'revision','updated_at','total_amount']$a$,$b$'revision','updated_at','total_amount','narration_changes']$b$);
 IF patched NOT LIKE '%Only a Manager or Partner can reset%' OR patched NOT LIKE '%narration_changes%' THEN RAISE EXCEPTION 'invoice_reset_check: rule not found'; END IF;EXECUTE patched;
END $patch$;

-- A new invoice without a project is a Manager's or Partner's decision, for a client of that firm.
CREATE FUNCTION erp_private.invoice_no_project_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF NEW.project_id IS NOT NULL THEN RETURN NEW; END IF;
 IF NOT erp_private.is_leader() THEN RAISE EXCEPTION 'Only a Manager or Partner can raise an invoice without a project.' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM erp_private.client_firm_links l WHERE l.client_id=NEW.client_id AND l.firm_id=NEW.firm_id AND l.deleted_at IS NULL) THEN
  RAISE EXCEPTION 'The client is not linked to that firm. Link the client to the firm first.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.invoice_no_project_guard() FROM PUBLIC,anon,authenticated,service_role,erp_api;
CREATE TRIGGER a_invoice_no_project BEFORE INSERT ON erp_private.invoices FOR EACH ROW EXECUTE FUNCTION erp_private.invoice_no_project_guard();

-- 4. Recurring fees: one schedule for each project and service ---------------------------------------------------------
ALTER TABLE erp_private.recurring_fee_schedules ADD COLUMN service_code text REFERENCES erp_private.services(service_code),
 ADD COLUMN source_invoice_id uuid REFERENCES erp_private.invoices(invoice_id);
UPDATE erp_private.recurring_fee_schedules f SET service_code=p.service_code FROM erp_private.projects p WHERE p.project_id=f.project_id;
CREATE FUNCTION erp_private.recurring_fee_service_default() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF NEW.service_code IS NULL THEN SELECT service_code INTO NEW.service_code FROM erp_private.projects WHERE project_id=NEW.project_id; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.recurring_fee_service_default() FROM PUBLIC,anon,authenticated,service_role,erp_api;
CREATE TRIGGER a_recurring_fee_service BEFORE INSERT ON erp_private.recurring_fee_schedules FOR EACH ROW EXECUTE FUNCTION erp_private.recurring_fee_service_default();
ALTER TABLE erp_private.recurring_fee_schedules ALTER COLUMN service_code SET NOT NULL;
DROP INDEX erp_private.recurring_fee_one_current_per_project;
CREATE UNIQUE INDEX recurring_fee_one_current_per_service ON erp_private.recurring_fee_schedules(project_id,service_code) WHERE status IN('Active','Paused');
CREATE INDEX recurring_fee_service_fk_idx ON erp_private.recurring_fee_schedules(service_code);
CREATE INDEX recurring_fee_source_invoice_fk_idx ON erp_private.recurring_fee_schedules(source_invoice_id) WHERE source_invoice_id IS NOT NULL;

-- 5. Drafts the system makes itself carry the same line details --------------------------------------------------------
DO $patch$
DECLARE def text;patched text;
BEGIN
 def:=pg_get_functiondef('erp_private.run_recurring_fee_drafts()'::regprocedure);
 patched:=replace(replace(replace(def,'p.client_id,p.handling_firm_id,p.project_name,p.owner_staff_id FROM','p.client_id,p.handling_firm_id,p.project_name,p.owner_staff_id,(SELECT x.invoice_due_days FROM erp_private.firms x WHERE x.firm_id=p.handling_firm_id) due_days FROM'),
  'issue,issue+14,','issue,issue+COALESCE(s.due_days,14),'),
  $a$'line_type','Fee','vat_rate',16.0::float8,$a$,$b$'line_type','Fee','service_code',s.service_code,'billing_type','Recurring','recurrence_frequency',s.frequency,'next_billing_date',to_char(nxt,'YYYY-MM-DD'),'vat_rate',16.0::float8,$b$);
 IF patched NOT LIKE '%s.due_days,14%' OR patched NOT LIKE '%s.service_code%' OR patched NOT LIKE '%invoice_due_days%' THEN RAISE EXCEPTION 'run_recurring_fee_drafts: rule not found'; END IF;EXECUTE patched;

 -- An audit's agreed fee counts what was billed to that project, line by line, including on an invoice raised for another project.
 def:=pg_get_functiondef('erp_private.audit_file_billing()'::regprocedure);
 patched:=replace(replace(replace(def,'WHERE i.project_id=NEW.project_id AND i.status',$b$WHERE i.client_id=NEW.client_id AND COALESCE((l->>'project_id')::uuid,i.project_id)=NEW.project_id AND i.status$b$),
  $a$'line_type','Fee','quantity',1$a$,$b$'line_type','Fee','service_code',(SELECT p.service_code FROM erp_private.projects p WHERE p.project_id=NEW.project_id),'billing_type','Once-off','quantity',1$b$),
  'today,today+30,','today,today+COALESCE((SELECT x.invoice_due_days FROM erp_private.firms x WHERE x.firm_id=NEW.handling_firm_id),30),');
 IF patched NOT LIKE '%Once-off%' OR patched NOT LIKE '%invoice_due_days%' OR patched NOT LIKE '%i.client_id=NEW.client_id%' THEN RAISE EXCEPTION 'audit_file_billing: rule not found'; END IF;EXECUTE patched;

 def:=pg_get_functiondef('erp_private.audit_time_summary(uuid)'::regprocedure);
 patched:=replace(def,'WHERE i.project_id=f.project_id AND i.status=''Posted''','WHERE i.client_id=f.client_id AND COALESCE((l->>''project_id'')::uuid,i.project_id)=f.project_id AND i.status=''Posted''');
 IF patched=def THEN RAISE EXCEPTION 'audit_time_summary: rule not found'; END IF;EXECUTE patched;
END $patch$;

-- 6. When an invoice or credit note was printed or sent. These are dated events, never a status -------------------------
CREATE TABLE erp_private.invoice_events(
 event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 invoice_id uuid NOT NULL REFERENCES erp_private.invoices(invoice_id),
 credit_note_id uuid REFERENCES erp_private.invoice_credit_notes(credit_note_id),
 kind text NOT NULL CHECK(kind IN('PDF prepared','Printed','Sent by email','Sent by WhatsApp','Shared')),
 document_status text NOT NULL,detail text,
 created_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invoice_events_invoice_idx ON erp_private.invoice_events(invoice_id,created_at);
CREATE INDEX invoice_events_credit_idx ON erp_private.invoice_events(credit_note_id) WHERE credit_note_id IS NOT NULL;
CREATE INDEX invoice_events_created_by_idx ON erp_private.invoice_events(created_by);
ALTER TABLE erp_private.invoice_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.invoice_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.invoice_events FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON erp_private.invoice_events TO erp_api;
CREATE POLICY invoice_events_read ON erp_private.invoice_events FOR SELECT TO erp_api USING(EXISTS(SELECT 1 FROM erp_private.invoices i WHERE i.invoice_id=invoice_events.invoice_id));
CREATE POLICY invoice_events_add ON erp_private.invoice_events FOR INSERT TO erp_api WITH CHECK(created_by=(erp_private.actor()).staff_id AND EXISTS(SELECT 1 FROM erp_private.invoices i WHERE i.invoice_id=invoice_events.invoice_id));
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.invoice_events FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE TRIGGER immutable BEFORE UPDATE ON erp_private.invoice_events FOR EACH ROW EXECUTE FUNCTION erp_private.reject_audit_change();
