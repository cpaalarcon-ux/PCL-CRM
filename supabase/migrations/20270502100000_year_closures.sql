-- Closing a client's financial year (1 Jan 2027). Until now nothing in Nexus could close a ledger year, although the year roll-over, the asset register and the
-- 2027 readiness page all wait for a closed year. A Supervisor, Manager or Partner asks for the year to be closed once every check is met; a different Manager or
-- Partner approves. The closing balances are read from the posted ledger here, in the database, and kept with the approval. Only a Partner reopens a year, with a
-- reason. Opening balances carried from an earlier year can be posted only when that year is closed and they agree with its approved closing.

CREATE TABLE erp_private.ledger_year_closures (
 closure_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),period_id uuid NOT NULL REFERENCES erp_private.ledger_periods,client_id uuid NOT NULL REFERENCES erp_private.clients,
 project_id uuid NOT NULL REFERENCES erp_private.projects,version integer NOT NULL,status text NOT NULL DEFAULT 'Submitted' CHECK(status IN('Submitted','Approved','Returned','Withdrawn','Reopened')),
 gates jsonb NOT NULL,needs_partner boolean NOT NULL,balances jsonb NOT NULL,balances_digest text NOT NULL,note text NOT NULL CHECK(length(btrim(note))>=10),
 prepared_by uuid NOT NULL REFERENCES erp_private.staff_members,prepared_at timestamptz NOT NULL DEFAULT now(),
 reviewed_by uuid REFERENCES erp_private.staff_members,reviewed_at timestamptz,review_note text,
 reopened_by uuid REFERENCES erp_private.staff_members,reopened_at timestamptz,reopen_reason text,
 UNIQUE(period_id,version),CHECK(reviewed_by IS DISTINCT FROM prepared_by OR reviewed_by IS NULL));
CREATE UNIQUE INDEX ledger_year_closures_live ON erp_private.ledger_year_closures(period_id) WHERE status IN('Submitted','Approved');
CREATE INDEX ledger_year_closures_client_idx ON erp_private.ledger_year_closures(client_id);
CREATE INDEX ledger_year_closures_project_idx ON erp_private.ledger_year_closures(project_id);
CREATE INDEX ledger_year_closures_prepared_idx ON erp_private.ledger_year_closures(prepared_by);
CREATE INDEX ledger_year_closures_reviewed_idx ON erp_private.ledger_year_closures(reviewed_by) WHERE reviewed_by IS NOT NULL;
CREATE INDEX ledger_year_closures_reopened_idx ON erp_private.ledger_year_closures(reopened_by) WHERE reopened_by IS NOT NULL;
ALTER TABLE erp_private.ledger_year_closures ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.ledger_year_closures FORCE ROW LEVEL SECURITY;
CREATE POLICY closure_read ON erp_private.ledger_year_closures FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id) AND (erp_private.actor()).category_code NOT IN('INTERN','ADMIN'));
CREATE TRIGGER audit AFTER INSERT OR UPDATE ON erp_private.ledger_year_closures FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('closure_id');
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.ledger_year_closures FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
REVOKE ALL ON erp_private.ledger_year_closures FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON erp_private.ledger_year_closures TO erp_api;

-- A year is closed and reopened only through the functions below. They run as the database owner; the application's own role can no longer set the status itself.
DO $patch$ DECLARE d text;o1 text;n1 text;o2 text;n2 text;o3 text;n3 text;o4 text;n4 text; BEGIN
 d:=pg_get_functiondef('erp_private.ledger_row_guard()'::regprocedure);
 o1:=$q$IF OLD.status='Closed' THEN RAISE EXCEPTION 'Closed ledger snapshot is immutable';END IF;$q$;
 n1:=$q$IF OLD.status='Closed' AND (current_user='erp_api' OR NEW.status<>'Open' OR NEW.closed_snapshot IS NOT NULL
    OR NOT EXISTS(SELECT 1 FROM erp_private.ledger_year_closures y WHERE y.period_id=OLD.period_id AND y.status='Reopened' AND y.closure_id::text=current_setting('erp.year_reopen',true))) THEN RAISE EXCEPTION 'Closed ledger snapshot is immutable';END IF;$q$;
 o2:=$q$IF current_user='erp_api' AND (a.category_code NOT IN ('PARTNER','MANAGER') OR NEW.closed_by IS DISTINCT FROM a.staff_id) THEN RAISE EXCEPTION 'Manager closure required' USING ERRCODE='42501';END IF;$q$;
 n2:=$q$IF current_user='erp_api' THEN RAISE EXCEPTION 'A financial year is closed from its closing checks, with a second person''s approval' USING ERRCODE='42501';END IF;$q$;
 o3:=$q$IF NOT EXISTS(SELECT 1 FROM erp_private.ledger_journals WHERE period_id=OLD.period_id AND kind='Opening' AND status='Posted') OR EXISTS($q$;
 n3:=$q$IF NOT (EXISTS(SELECT 1 FROM erp_private.ledger_journals WHERE period_id=OLD.period_id AND kind='Opening' AND status='Posted') OR EXISTS(SELECT 1 FROM erp_private.clients c WHERE c.client_id=OLD.client_id AND c.opening_balance_status='No opening balances')) OR EXISTS($q$;
 -- The balance check could never run: its table alias had the name of a variable, so closing any year stopped with an error.
 o4:=$q$FROM erp_private.ledger_lines l JOIN erp_private.ledger_journals j USING(journal_id) WHERE j.period_id=OLD.period_id AND j.status='Posted';$q$;
 n4:=$q$FROM erp_private.ledger_lines l JOIN erp_private.ledger_journals gj USING(journal_id) WHERE gj.period_id=OLD.period_id AND gj.status='Posted';$q$;
 IF position(o4 IN d)=0 OR position(o1 IN d)=0 OR position(o2 IN d)=0 OR position(o3 IN d)=0 THEN RAISE EXCEPTION 'ledger_row_guard changed'; END IF;
 EXECUTE replace(replace(replace(replace(d,o1,n1),o2,n2),o3,n3),o4,n4);
END $patch$;

-- The posted closing balance of every account, in cents (debit positive). Key order in jsonb is fixed, so the digest is the same for the same figures.
CREATE FUNCTION erp_private.ledger_year_balances(p_period uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_object_agg(q.account_code,q.net),'{}'::jsonb) FROM (SELECT l.account_code,round(sum(l.debit-l.credit)*100)::bigint AS net
  FROM erp_private.ledger_lines l JOIN erp_private.ledger_journals j USING(journal_id) WHERE j.period_id=p_period AND j.status='Posted' AND l.account_code IS NOT NULL GROUP BY 1 HAVING round(sum(l.debit-l.credit)*100)<>0) q
$$;
CREATE FUNCTION erp_private.ledger_year_digest(p_balances jsonb) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT encode(sha256(convert_to(p_balances::text,'UTF8')),'hex') $$;
-- What the next year opens with: balance-sheet accounts as they closed, and the net of income and expenses added to the retained account.
CREATE FUNCTION erp_private.ledger_year_opening_from(p_balances jsonb,p_retained text) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(jsonb_object_agg(q.k,q.net),'{}'::jsonb) FROM (SELECT CASE WHEN e.key>='40000' THEN p_retained ELSE e.key END AS k,sum(e.value::bigint) AS net FROM jsonb_each_text(p_balances) e GROUP BY 1 HAVING sum(e.value::bigint)<>0) q
$$;
-- True when no check of a gate is open. A check that does not apply carries the reason.
CREATE FUNCTION erp_private.ledger_year_gates_met(p_gates jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT jsonb_typeof(p_gates)='array' AND jsonb_array_length(p_gates)=6 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_gates) g CROSS JOIN LATERAL jsonb_array_elements(g->'checks') c
  WHERE coalesce(c->>'kind','') NOT IN('done','na') OR coalesce((c->>'claimed')::boolean,false) AND length(btrim(coalesce(c->>'reason','')))<20)
$$;

-- Letters are read by Managers and Partners only. The person preparing the closing needs just one answer: does a verified letter cover the year?
CREATE FUNCTION erp_private.client_letter_covers(p_client uuid,p_on date) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT erp_private.client_allowed(p_client) AND (EXISTS(SELECT 1 FROM erp_private.client_letter_records r WHERE r.client_id=p_client AND r.superseded_at IS NULL AND r.confirmed_by IS NOT NULL AND (r.expires_on IS NULL OR r.expires_on>=p_on))
  OR EXISTS(SELECT 1 FROM erp_private.engagement_controls e JOIN erp_private.projects p USING(project_id) WHERE p.client_id=p_client AND e.deleted_at IS NULL AND p.deleted_at IS NULL AND e.signed_letter_id IS NOT NULL AND e.letter_verified_by IS NOT NULL AND (e.letter_expires_on IS NULL OR e.letter_expires_on>=p_on)))
$$;

CREATE FUNCTION erp_private.ledger_year_close_submit(p_period uuid,p_gates jsonb,p_note text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members;l erp_private.ledger_periods;b jsonb;made uuid;
BEGIN
 a:=erp_private.actor();
 IF auth.uid() IS NULL OR a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER','SUPERVISOR') THEN RAISE EXCEPTION 'A Supervisor, Manager or Partner asks for a year to be closed' USING ERRCODE='42501'; END IF;
 SELECT * INTO l FROM erp_private.ledger_periods WHERE period_id=p_period FOR UPDATE;
 IF l.period_id IS NULL OR NOT erp_private.project_allowed(l.project_id) THEN RAISE EXCEPTION 'This financial year is not available to your account' USING ERRCODE='42501'; END IF;
 IF l.status<>'Open' THEN RAISE EXCEPTION 'This financial year is already closed' USING ERRCODE='23514'; END IF;
 IF l.ends_on>=(now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'The financial year has not ended yet' USING ERRCODE='23514'; END IF;
 IF NOT erp_private.ledger_year_gates_met(p_gates) THEN RAISE EXCEPTION 'A closing check is still open' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.ledger_year_closures WHERE period_id=p_period AND status='Submitted') THEN RAISE EXCEPTION 'This year is already waiting for approval' USING ERRCODE='23505'; END IF;
 b:=erp_private.ledger_year_balances(p_period);
 IF (SELECT coalesce(sum(value::bigint),0) FROM jsonb_each_text(b))<>0 THEN RAISE EXCEPTION 'The closing trial balance does not balance' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.ledger_year_closures(period_id,client_id,project_id,version,gates,needs_partner,balances,balances_digest,note,prepared_by)
 VALUES(p_period,l.client_id,l.project_id,(SELECT coalesce(max(version),0)+1 FROM erp_private.ledger_year_closures WHERE period_id=p_period),p_gates,
  EXISTS(SELECT 1 FROM jsonb_array_elements(p_gates) g CROSS JOIN LATERAL jsonb_array_elements(g->'checks') c WHERE coalesce((c->>'claimed')::boolean,false)),b,erp_private.ledger_year_digest(b),btrim(p_note),a.staff_id) RETURNING closure_id INTO made;
 RETURN made;
END $$;

CREATE FUNCTION erp_private.ledger_year_close_review(p_closure uuid,p_status text,p_note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members;c erp_private.ledger_year_closures;
BEGIN
 a:=erp_private.actor();
 IF auth.uid() IS NULL OR a.staff_id IS NULL OR NOT erp_private.is_leader() THEN RAISE EXCEPTION 'A Manager or Partner decides on closing a year' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM erp_private.ledger_year_closures WHERE closure_id=p_closure FOR UPDATE;
 IF c.closure_id IS NULL OR NOT erp_private.project_allowed(c.project_id) THEN RAISE EXCEPTION 'This request is not available to your account' USING ERRCODE='42501'; END IF;
 IF c.status<>'Submitted' THEN RAISE EXCEPTION 'This request was already decided' USING ERRCODE='23514'; END IF;
 IF a.staff_id=c.prepared_by THEN RAISE EXCEPTION 'A Manager or Partner who did not ask for the closing must decide' USING ERRCODE='42501'; END IF;
 IF p_status NOT IN('Approved','Returned') THEN RAISE EXCEPTION 'Choose to approve or return' USING ERRCODE='22023'; END IF;
 IF length(btrim(coalesce(p_note,'')))<10 THEN RAISE EXCEPTION 'Record what you checked, in at least 10 characters' USING ERRCODE='23514'; END IF;
 IF p_status='Approved' THEN
  IF c.needs_partner AND a.category_code<>'PARTNER' THEN RAISE EXCEPTION 'A check was marked as not applicable, so a Partner must approve this closing' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM erp_private.ledger_periods WHERE period_id=c.period_id FOR UPDATE;
  IF erp_private.ledger_year_digest(erp_private.ledger_year_balances(c.period_id))<>c.balances_digest THEN RAISE EXCEPTION 'The ledger changed after this closing was requested. Return it and ask again' USING ERRCODE='40001'; END IF;
  UPDATE erp_private.ledger_year_closures SET status='Approved',reviewed_by=a.staff_id,reviewed_at=now(),review_note=btrim(p_note) WHERE closure_id=p_closure;
  UPDATE erp_private.ledger_periods SET status='Closed',closed_by=a.staff_id,closed_at=now(),closed_snapshot=jsonb_build_object('closure_id',c.closure_id,'version',c.version,'digest',c.balances_digest) WHERE period_id=c.period_id;
 ELSE
  UPDATE erp_private.ledger_year_closures SET status='Returned',reviewed_by=a.staff_id,reviewed_at=now(),review_note=btrim(p_note) WHERE closure_id=p_closure;
 END IF;
END $$;

CREATE FUNCTION erp_private.ledger_year_close_withdraw(p_closure uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members;
BEGIN
 a:=erp_private.actor();
 UPDATE erp_private.ledger_year_closures SET status='Withdrawn' WHERE closure_id=p_closure AND status='Submitted' AND prepared_by=a.staff_id AND auth.uid() IS NOT NULL AND erp_private.project_allowed(project_id);
 IF NOT FOUND THEN RAISE EXCEPTION 'Only the person who asked can withdraw a request that still waits' USING ERRCODE='42501'; END IF;
END $$;

CREATE FUNCTION erp_private.ledger_year_reopen(p_period uuid,p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members;c erp_private.ledger_year_closures;
BEGIN
 a:=erp_private.actor();
 IF auth.uid() IS NULL OR a.staff_id IS NULL OR a.category_code<>'PARTNER' THEN RAISE EXCEPTION 'Only a Partner can reopen a closed year' USING ERRCODE='42501'; END IF;
 IF length(btrim(coalesce(p_reason,'')))<20 THEN RAISE EXCEPTION 'Say why the year must be reopened, in at least 20 characters' USING ERRCODE='23514'; END IF;
 SELECT * INTO c FROM erp_private.ledger_year_closures WHERE period_id=p_period AND status='Approved' FOR UPDATE;
 IF c.closure_id IS NULL OR NOT erp_private.project_allowed(c.project_id) THEN RAISE EXCEPTION 'This year has no approved closing to reopen' USING ERRCODE='42501'; END IF;
 UPDATE erp_private.ledger_year_closures SET status='Reopened',reopened_by=a.staff_id,reopened_at=now(),reopen_reason=btrim(p_reason) WHERE closure_id=c.closure_id;
 PERFORM set_config('erp.year_reopen',c.closure_id::text,true);
 UPDATE erp_private.ledger_periods SET status='Open',closed_snapshot=NULL,closed_by=NULL,closed_at=NULL WHERE period_id=p_period;
 PERFORM set_config('erp.year_reopen','',true);
END $$;

-- Balances carried from an earlier year are posted once that year is closed, and only when they agree with its approved closing.
CREATE FUNCTION erp_private.ledger_opening_basis_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c erp_private.ledger_year_closures;loaded jsonb;
BEGIN
 SELECT y.* INTO c FROM erp_private.ledger_year_closures y JOIN erp_private.ledger_periods l USING(period_id) WHERE y.period_id=(NEW.source_snapshot->>'source_period_id')::uuid AND y.status='Approved' AND l.status='Closed'
  AND y.client_id=(SELECT client_id FROM erp_private.ledger_periods WHERE period_id=NEW.period_id);
 IF c.closure_id IS NULL THEN RAISE EXCEPTION 'The year these opening balances come from is not closed yet. Close it first, then post them' USING ERRCODE='23514'; END IF;
 SELECT coalesce(jsonb_object_agg(q.account_code,q.net),'{}'::jsonb) INTO loaded FROM (SELECT account_code,round(sum(debit-credit)*100)::bigint AS net FROM erp_private.ledger_lines WHERE journal_id=NEW.journal_id GROUP BY 1 HAVING round(sum(debit-credit)*100)<>0) q;
 IF loaded IS DISTINCT FROM erp_private.ledger_year_opening_from(c.balances,NEW.source_snapshot->>'retained_account') THEN RAISE EXCEPTION 'These opening balances do not agree with the approved closing of the year before. Carry them forward again' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ledger_opening_basis BEFORE UPDATE OF status ON erp_private.ledger_journals FOR EACH ROW
 WHEN (NEW.status='Posted' AND OLD.status<>'Posted' AND NEW.kind='Opening' AND NEW.source_snapshot->>'kind'='Prior year closing') EXECUTE FUNCTION erp_private.ledger_opening_basis_guard();

REVOKE ALL ON FUNCTION erp_private.client_letter_covers(uuid,date),erp_private.ledger_year_balances(uuid),erp_private.ledger_year_digest(jsonb),erp_private.ledger_year_opening_from(jsonb,text),erp_private.ledger_year_gates_met(jsonb),erp_private.ledger_year_close_submit(uuid,jsonb,text),
 erp_private.ledger_year_close_review(uuid,text,text),erp_private.ledger_year_close_withdraw(uuid),erp_private.ledger_year_reopen(uuid,text),erp_private.ledger_opening_basis_guard() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.client_letter_covers(uuid,date),erp_private.ledger_year_close_submit(uuid,jsonb,text),erp_private.ledger_year_close_review(uuid,text,text),erp_private.ledger_year_close_withdraw(uuid),erp_private.ledger_year_reopen(uuid,text) TO erp_api;
