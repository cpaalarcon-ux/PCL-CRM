-- What stands behind a journal (1 Jan 2027). A journal that balances is not yet supported. A sales file can hold net sales only; Nexus then works out the VAT itself,
-- so nothing in the file shows that the amount was net, or that VAT was charged at all. Such a journal is posted only when a colleague has recorded invoices, an eTIMS
-- list or a VAT return whose net and VAT agree with it. A journal typed by hand already needs a
-- written source before it is sent (ledger_row_guard); a document can now be recorded beside it. Posted journals are not touched.

CREATE TABLE erp_private.journal_evidence (
 evidence_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),journal_id uuid NOT NULL REFERENCES erp_private.ledger_journals,project_id uuid NOT NULL REFERENCES erp_private.projects,
 evidence_type text NOT NULL CHECK(evidence_type IN('Sales invoices or eTIMS list','VAT return or KRA acknowledgement','Withholding VAT certificates','Bank or payment record','Contract or agreement','Client schedule','Other document')),
 document_id uuid REFERENCES erp_private.documents,reference text NOT NULL DEFAULT '',net_cents bigint,vat_cents bigint,note text NOT NULL DEFAULT '',
 recorded_by uuid NOT NULL REFERENCES erp_private.staff_members,recorded_at timestamptz NOT NULL DEFAULT now(),
 withdrawn_by uuid REFERENCES erp_private.staff_members,withdrawn_at timestamptz,withdrawn_reason text,
 CHECK(document_id IS NOT NULL OR length(btrim(reference))>=10),CHECK((net_cents IS NULL)=(vat_cents IS NULL)),
 CHECK((withdrawn_by IS NULL)=(withdrawn_at IS NULL)),CHECK(withdrawn_by IS NULL OR length(btrim(coalesce(withdrawn_reason,'')))>=10));
CREATE INDEX journal_evidence_journal_idx ON erp_private.journal_evidence(journal_id);
CREATE INDEX journal_evidence_project_idx ON erp_private.journal_evidence(project_id);
CREATE INDEX journal_evidence_document_idx ON erp_private.journal_evidence(document_id) WHERE document_id IS NOT NULL;
CREATE INDEX journal_evidence_recorded_idx ON erp_private.journal_evidence(recorded_by);
CREATE INDEX journal_evidence_withdrawn_idx ON erp_private.journal_evidence(withdrawn_by) WHERE withdrawn_by IS NOT NULL;
ALTER TABLE erp_private.journal_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.journal_evidence FORCE ROW LEVEL SECURITY;
CREATE POLICY evidence_read ON erp_private.journal_evidence FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id));
CREATE POLICY evidence_add ON erp_private.journal_evidence FOR INSERT TO erp_api WITH CHECK(erp_private.project_allowed(project_id) AND recorded_by=(erp_private.actor()).staff_id AND withdrawn_by IS NULL
 AND (erp_private.actor()).category_code NOT IN('INTERN','ADMIN') AND EXISTS(SELECT 1 FROM erp_private.ledger_journals j WHERE j.journal_id=journal_evidence.journal_id AND j.project_id=journal_evidence.project_id));
CREATE POLICY evidence_withdraw ON erp_private.journal_evidence FOR UPDATE TO erp_api USING(erp_private.project_allowed(project_id) AND withdrawn_by IS NULL AND (recorded_by=(erp_private.actor()).staff_id OR erp_private.is_leader()))
 WITH CHECK(erp_private.project_allowed(project_id) AND withdrawn_by=(erp_private.actor()).staff_id);
REVOKE ALL ON erp_private.journal_evidence FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON erp_private.journal_evidence TO erp_api;
GRANT UPDATE(withdrawn_by,withdrawn_at,withdrawn_reason) ON erp_private.journal_evidence TO erp_api;
CREATE TRIGGER audit AFTER INSERT OR UPDATE ON erp_private.journal_evidence FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('evidence_id');
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.journal_evidence FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();

-- Evidence of a posted journal stays as it was when the journal was posted.
CREATE FUNCTION erp_private.journal_evidence_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM erp_private.ledger_journals j WHERE j.journal_id=NEW.journal_id AND j.status='Posted') THEN RAISE EXCEPTION 'This journal is posted, so its evidence can no longer be withdrawn' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER journal_evidence_guard BEFORE UPDATE ON erp_private.journal_evidence FOR EACH ROW EXECUTE FUNCTION erp_private.journal_evidence_guard();

-- Net sales and output VAT of a journal in cents, as they stand in its lines.
CREATE FUNCTION erp_private.journal_sales_figures(p_journal uuid,OUT net_cents bigint,OUT vat_cents bigint) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(round(sum(l.credit-l.debit) FILTER(WHERE l.account_code LIKE '4%')*100),0)::bigint,coalesce(round(sum(l.credit-l.debit) FILTER(WHERE l.account_code='21020')*100),0)::bigint FROM erp_private.ledger_lines l WHERE l.journal_id=p_journal
$$;

-- The reason a journal cannot be posted for want of evidence, or null. p_poster is the person posting it; p_self is set for a recorded Partner self-approval.
CREATE FUNCTION erp_private.journal_support_problem(p_journal uuid,p_poster uuid,p_self boolean) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE j erp_private.ledger_journals;src text;pay jsonb;n bigint;v bigint;e record;missing text;
BEGIN
 SELECT * INTO j FROM erp_private.ledger_journals WHERE journal_id=p_journal;
 IF j.journal_id IS NULL OR j.kind IN('Reversal','Year close') THEN RETURN NULL; END IF;
 src:=j.source_snapshot->>'kind';
 IF src='Period import' AND j.kind='Sales' THEN
  SELECT i.payload INTO pay FROM erp_private.period_imports i WHERE i.import_id::text=j.source_snapshot->>'import_id';
  IF coalesce(pay->>'vat_calculated','false')<>'true' THEN RETURN NULL; END IF;
  SELECT f.net_cents,f.vat_cents INTO n,v FROM erp_private.journal_sales_figures(p_journal) f;
  IF v=0 THEN RETURN NULL; END IF;
  SELECT string_agg(DISTINCT g->>'vat_category',' and ') INTO missing FROM jsonb_array_elements(pay->'groups') g
   WHERE g->>'vat_category' IN('16%','8%') AND (g->>'vat')::numeric<>0 AND coalesce(nullif(g->>'month',''),left(j.journal_date::text,7))=coalesce(j.source_snapshot->>'month',left(j.journal_date::text,7))
    AND NOT EXISTS(SELECT 1 FROM erp_private.tax_rates t WHERE t.rate_key=CASE g->>'vat_category' WHEN '16%' THEN 'KE_VAT_STANDARD' ELSE 'KE_VAT_PETROLEUM_8' END AND t.status='Approved' AND t.deleted_at IS NULL
     AND t.effective_from<=j.journal_date AND (t.effective_to IS NULL OR t.effective_to>=j.journal_date));
  IF missing IS NOT NULL THEN RETURN format('Nexus worked out the VAT at %s, and no approved VAT rate of %s covers %s. The Tax Lead approves the rate first.',missing,missing,j.journal_date); END IF;
  SELECT x.net_cents,x.vat_cents,x.recorded_by INTO e FROM erp_private.journal_evidence x WHERE x.journal_id=p_journal AND x.withdrawn_by IS NULL AND x.net_cents IS NOT NULL
   ORDER BY (abs(x.net_cents-n)<=100 AND abs(x.vat_cents-v)<=100) DESC,(p_self OR x.recorded_by IS DISTINCT FROM p_poster) DESC,x.recorded_at DESC LIMIT 1;
  IF NOT FOUND THEN RETURN format('The file had net sales only, so the VAT of KES %s was worked out by Nexus. Record the invoices, eTIMS list or VAT return that shows net and VAT for this month before it is posted.',to_char(v/100.0,'FM999,999,999,990.00')); END IF;
  IF abs(e.net_cents-n)>100 OR abs(e.vat_cents-v)>100 THEN RETURN format('The evidence shows net KES %s and VAT KES %s, but this journal has net KES %s and VAT KES %s. Return it and correct the sales summary.',
    to_char(e.net_cents/100.0,'FM999,999,999,990.00'),to_char(e.vat_cents/100.0,'FM999,999,999,990.00'),to_char(n/100.0,'FM999,999,999,990.00'),to_char(v/100.0,'FM999,999,999,990.00')); END IF;
  IF p_poster IS NOT NULL AND NOT p_self AND e.recorded_by=p_poster THEN RETURN 'You recorded the evidence of this journal, so a different Manager or Partner must post it.'; END IF;
  RETURN NULL;
 END IF;
 RETURN NULL;
END $$;

CREATE FUNCTION erp_private.journal_support_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE why text;
BEGIN
 IF NEW.status<>'Posted' OR OLD.status='Posted' THEN RETURN NEW; END IF;
 why:=erp_private.journal_support_problem(NEW.journal_id,NEW.reviewed_by,NEW.self_approval_override_id IS NOT NULL);
 IF why IS NOT NULL THEN RAISE EXCEPTION '%',why USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER zz_journal_support_guard BEFORE UPDATE OF status ON erp_private.ledger_journals FOR EACH ROW EXECUTE FUNCTION erp_private.journal_support_guard();

-- What the evidence panel reads. The first line keeps it to projects the signed-in person may open.
CREATE FUNCTION erp_private.journal_support_read(p_journal uuid,OUT problem text,OUT net_cents bigint,OUT vat_cents bigint) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM erp_private.ledger_journals j WHERE j.journal_id=p_journal AND erp_private.project_allowed(j.project_id)) THEN RAISE EXCEPTION 'This journal is not available to your account' USING ERRCODE='42501'; END IF;
 problem:=erp_private.journal_support_problem(p_journal,NULL,false);
 SELECT f.net_cents,f.vat_cents INTO net_cents,vat_cents FROM erp_private.journal_sales_figures(p_journal) f;
END $$;
REVOKE ALL ON FUNCTION erp_private.journal_evidence_guard(),erp_private.journal_sales_figures(uuid),erp_private.journal_support_problem(uuid,uuid,boolean),erp_private.journal_support_guard(),erp_private.journal_support_read(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.journal_support_read(uuid) TO erp_api;
