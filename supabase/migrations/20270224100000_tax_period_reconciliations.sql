-- Tax & Returns, Ledger tab: monthly reconciliation of each return with the iTax ledger (approved design of 17 Dec 2026, section 7.4; built 28 Dec 2026).
-- A staff member reads the client's iTax ledger for one return period and records its principal, penalty and interest. Nexus keeps the tax due on the
-- approved return and the payments linked to it as they were at that moment. A different Manager or Partner signs it off or returns it.
-- A record is never edited: a later reading is a new record. Nothing here posts a journal, changes a return or links a payment.
CREATE TABLE erp_private.tax_period_reconciliations(
 recon_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),client_id uuid NOT NULL REFERENCES erp_private.clients,project_id uuid NOT NULL REFERENCES erp_private.projects,
 case_id uuid NOT NULL REFERENCES erp_private.tax_cases,kind text NOT NULL,starts_on date NOT NULL,ends_on date NOT NULL,CHECK(ends_on>=starts_on),
 tax_due numeric(16,2) NOT NULL,paid numeric(16,2) NOT NULL CHECK(paid>=0),nexus_balance numeric(16,2) GENERATED ALWAYS AS (tax_due-paid) STORED,
 read_on date NOT NULL,itax_principal numeric(16,2) NOT NULL,itax_penalty numeric(16,2) NOT NULL DEFAULT 0,itax_interest numeric(16,2) NOT NULL DEFAULT 0,
 difference numeric(16,2) GENERATED ALWAYS AS (tax_due-paid-itax_principal) STORED,
 itax_reference text NOT NULL CHECK(length(btrim(itax_reference)) BETWEEN 3 AND 120),
 explanation text CHECK(explanation IS NULL OR length(btrim(explanation)) BETWEEN 10 AND 1000),
 status text NOT NULL DEFAULT 'Recorded' CHECK(status IN('Recorded','Signed off','Returned')),
 prepared_by uuid NOT NULL REFERENCES erp_private.staff_members,prepared_at timestamptz NOT NULL DEFAULT now(),
 decided_by uuid REFERENCES erp_private.staff_members,decided_at timestamptz,decision_note text CHECK(length(decision_note)<=1000),sole_practitioner boolean NOT NULL DEFAULT false,
 CHECK((tax_due-paid=itax_principal AND itax_penalty=0 AND itax_interest=0) OR explanation IS NOT NULL),
 CHECK((status='Recorded')=(decided_by IS NULL)),CHECK((decided_by IS NULL)=(decided_at IS NULL)),
 CHECK(decided_by IS NULL OR decided_by<>prepared_by OR (sole_practitioner AND length(btrim(coalesce(decision_note,'')))>=10)),
 CHECK(status<>'Returned' OR length(btrim(coalesce(decision_note,'')))>=10));
CREATE UNIQUE INDEX tax_period_reconciliations_waiting ON erp_private.tax_period_reconciliations(client_id,kind,starts_on,ends_on) WHERE status='Recorded';
CREATE INDEX tax_period_reconciliations_period ON erp_private.tax_period_reconciliations(client_id,ends_on,kind,prepared_at DESC);
CREATE INDEX tax_period_reconciliations_project ON erp_private.tax_period_reconciliations(project_id);
CREATE INDEX tax_period_reconciliations_case ON erp_private.tax_period_reconciliations(case_id);
CREATE INDEX tax_period_reconciliations_prepared ON erp_private.tax_period_reconciliations(prepared_by);
CREATE INDEX tax_period_reconciliations_decided ON erp_private.tax_period_reconciliations(decided_by) WHERE decided_by IS NOT NULL;
ALTER TABLE erp_private.tax_period_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.tax_period_reconciliations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.tax_period_reconciliations FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON erp_private.tax_period_reconciliations TO erp_api;
CREATE POLICY tax_period_reconciliations_read ON erp_private.tax_period_reconciliations FOR SELECT TO erp_api
 USING(erp_private.client_allowed(client_id) AND erp_private.project_allowed(project_id) AND (erp_private.actor()).category_code NOT IN('INTERN','ADMIN'));
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.tax_period_reconciliations FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.tax_period_reconciliations FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('recon_id');
-- Only the decision can be added, once.
CREATE FUNCTION erp_private.tax_period_reconciliation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE free text[]:=ARRAY['status','decided_by','decided_at','decision_note','sole_practitioner','nexus_balance','difference'];
BEGIN
 IF OLD.status<>'Recorded' THEN RAISE EXCEPTION 'This reconciliation was already decided.' USING ERRCODE='23514'; END IF;
 IF NEW.status='Recorded' OR (to_jsonb(NEW)-free) IS DISTINCT FROM (to_jsonb(OLD)-free) THEN RAISE EXCEPTION 'A reconciliation is never edited. Record a new one.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tax_period_reconciliation_guard BEFORE UPDATE ON erp_private.tax_period_reconciliations FOR EACH ROW EXECUTE FUNCTION erp_private.tax_period_reconciliation_guard();

-- p carries the figures the server worked out (tax_due, paid) and the figures the staff member read on iTax.
CREATE FUNCTION erp_private.tax_period_reconciliation_record(p_case uuid,p jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me erp_private.staff_members:=erp_private.actor(); c erp_private.tax_cases; pr erp_private.projects; r uuid; seen date:=(p->>'read_on')::date;
BEGIN
 SELECT * INTO c FROM erp_private.tax_cases WHERE case_id=p_case AND deleted_at IS NULL;
 SELECT * INTO pr FROM erp_private.projects WHERE project_id=c.project_id AND deleted_at IS NULL;
 IF me.staff_id IS NULL OR me.category_code IN('INTERN','ADMIN') OR pr.project_id IS NULL OR NOT erp_private.project_allowed(pr.project_id) OR NOT erp_private.client_allowed(pr.client_id) THEN
  RAISE EXCEPTION 'This return is unavailable to your account.' USING ERRCODE='42501'; END IF;
 IF c.status NOT IN('Locked','Filed') THEN RAISE EXCEPTION 'Approve the return first. Only an approved return is reconciled with iTax.' USING ERRCODE='23514'; END IF;
 IF seen IS NULL OR seen>(now() AT TIME ZONE 'Africa/Nairobi')::date OR seen<=c.ends_on THEN RAISE EXCEPTION 'The day you read iTax must be after the period ended and not in the future.' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws(':','tax-recon',pr.client_id,c.kind,c.starts_on,c.ends_on),0));
 IF EXISTS(SELECT 1 FROM erp_private.tax_period_reconciliations x WHERE x.client_id=pr.client_id AND x.kind=c.kind AND x.starts_on=c.starts_on AND x.ends_on=c.ends_on AND x.status='Recorded') THEN
  RAISE EXCEPTION 'This period already has a reconciliation waiting for sign-off. A Manager or Partner decides on it first.' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.tax_period_reconciliations(client_id,project_id,case_id,kind,starts_on,ends_on,tax_due,paid,read_on,itax_principal,itax_penalty,itax_interest,itax_reference,explanation,prepared_by)
  VALUES(pr.client_id,pr.project_id,c.case_id,c.kind,c.starts_on,c.ends_on,(p->>'tax_due')::numeric,(p->>'paid')::numeric,seen,(p->>'itax_principal')::numeric,
   coalesce((p->>'itax_penalty')::numeric,0),coalesce((p->>'itax_interest')::numeric,0),btrim(p->>'itax_reference'),nullif(btrim(coalesce(p->>'explanation','')),''),me.staff_id) RETURNING recon_id INTO r;
 RETURN r;
END $$;
CREATE FUNCTION erp_private.tax_period_reconciliation_decide(p_recon uuid,p_decision text,p_note text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me erp_private.staff_members:=erp_private.actor(); r erp_private.tax_period_reconciliations; alone boolean:=false; why text:=nullif(btrim(coalesce(p_note,'')),'');
BEGIN
 IF me.staff_id IS NULL OR me.category_code NOT IN('PARTNER','MANAGER') THEN RAISE EXCEPTION 'A Manager or Partner signs off a tax reconciliation.' USING ERRCODE='42501'; END IF;
 SELECT * INTO r FROM erp_private.tax_period_reconciliations WHERE recon_id=p_recon FOR UPDATE;
 IF r.recon_id IS NULL OR NOT erp_private.project_allowed(r.project_id) OR NOT erp_private.client_allowed(r.client_id) THEN RAISE EXCEPTION 'This reconciliation is unavailable to your account.' USING ERRCODE='42501'; END IF;
 IF p_decision NOT IN('Signed off','Returned') THEN RAISE EXCEPTION 'Choose sign off or return.' USING ERRCODE='23514'; END IF;
 IF r.status<>'Recorded' THEN RAISE EXCEPTION 'This reconciliation was already decided.' USING ERRCODE='23514'; END IF;
 IF me.staff_id=r.prepared_by THEN
  alone:=erp_private.month_alone(me.staff_id,(SELECT handling_firm_id FROM erp_private.projects WHERE project_id=r.project_id));
  IF NOT alone THEN RAISE EXCEPTION 'A different Manager or Partner decides on this reconciliation.' USING ERRCODE='42501'; END IF;
 END IF;
 IF (alone OR p_decision='Returned') AND length(coalesce(why,''))<10 THEN RAISE EXCEPTION 'Give the reason (at least 10 characters).' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.tax_period_reconciliations SET status=p_decision,decided_by=me.staff_id,decided_at=now(),decision_note=why,sole_practitioner=alone WHERE recon_id=p_recon;
 RETURN p_decision;
END $$;
REVOKE ALL ON FUNCTION erp_private.tax_period_reconciliation_guard(),erp_private.tax_period_reconciliation_record(uuid,jsonb),erp_private.tax_period_reconciliation_decide(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.tax_period_reconciliation_record(uuid,jsonb),erp_private.tax_period_reconciliation_decide(uuid,text,text) TO erp_api;
