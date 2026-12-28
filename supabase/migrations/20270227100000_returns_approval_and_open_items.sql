-- Returns, version 2 of the purchase mapping document (28 Dec 2026).
-- 1. A Manager or a Partner approves (locks) a return. A Supervisor still reviews and may return it to the preparer.
-- 2. A return is recorded as filed only when the open items of its period are closed, or when a Partner has given a written reason that covers every one of them.
--    The reason closes nothing: the items stay on the exceptions list, the lines are not claimed, and nothing is posted.
-- Payroll returns (PAYE, housing levy, SHIF, NSSF, NITA, fringe benefit) are not touched by purchase items. The other Partner overrides are not changed.

-- 1. Who locks a return ------------------------------------------------------------------------------------------------------------------
DO $patch$ DECLARE d text; o text:=$q$  IF v_actor IS NOT NULL AND NEW.reviewed_by<>v_actor THEN$q$; BEGIN
 d:=pg_get_functiondef('erp_private.tax_case_reviewer_guard()'::regprocedure);
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'tax_case_reviewer_guard changed'; END IF;
 EXECUTE replace(d,o,$q$  IF NEW.status='Locked' AND v_actor IS NOT NULL AND (erp_private.actor()).category_code NOT IN('MANAGER','PARTNER') THEN
   RAISE EXCEPTION 'A Manager or a Partner approves a return. A Supervisor may return it to the preparer.' USING ERRCODE='42501'; END IF;
$q$||o);
END $patch$;

-- 2. Open items of a return's period -----------------------------------------------------------------------------------------------------
CREATE FUNCTION erp_private.filing_waits_for_items(p_kind text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT p_kind NOT IN('PAYE','Housing levy','SHIF','NSSF','NITA','Fringe benefit')
$$;
CREATE TABLE erp_private.filing_open_item_overrides(
 override_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 case_id uuid NOT NULL REFERENCES erp_private.tax_cases,
 project_id uuid NOT NULL REFERENCES erp_private.projects,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 20 AND 2000),
 items jsonb NOT NULL CHECK(jsonb_typeof(items)='array' AND jsonb_array_length(items)>0),
 given_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),
 given_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX filing_open_item_overrides_case_idx ON erp_private.filing_open_item_overrides(case_id,given_at DESC);
CREATE INDEX filing_open_item_overrides_project_idx ON erp_private.filing_open_item_overrides(project_id);
CREATE INDEX filing_open_item_overrides_given_by_idx ON erp_private.filing_open_item_overrides(given_by);
CREATE FUNCTION erp_private.filing_override_kept() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ BEGIN RAISE EXCEPTION 'A Partner''s filing reason is never changed. Give a new one.' USING ERRCODE='23514'; END $$;
CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON erp_private.filing_open_item_overrides FOR EACH ROW EXECUTE FUNCTION erp_private.filing_override_kept();
ALTER TABLE erp_private.filing_open_item_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.filing_open_item_overrides FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.filing_open_item_overrides FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON erp_private.filing_open_item_overrides TO erp_api;
CREATE POLICY filing_open_item_overrides_read ON erp_private.filing_open_item_overrides FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id));

-- The items open now, with the uploaded line each one belongs to (a waiting credit note has none).
CREATE FUNCTION erp_private.filing_items_now(p_case uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('kind',e.kind,'key',e.source_key,'severity',e.severity,'on',e.on_date,'amount',e.amount,'detail',e.detail,'row_id',r.row_id,'vat',round(erp_private.risk_amount(r.normalized->>'vat'),2)) ORDER BY e.on_date,e.kind,e.source_key),'[]'::jsonb)
 FROM erp_private.tax_cases c CROSS JOIN LATERAL erp_private.work_exceptions_now(c.project_id,c.starts_on,c.ends_on) e
 LEFT JOIN erp_private.etims_duplicate_decisions d ON e.kind='Duplicate waiting' AND d.decision_id::text=e.source_key
 LEFT JOIN erp_private.workbook_rows r ON r.row_id::text=coalesce(d.row_id::text,CASE WHEN e.kind IN('Line not mapped','VAT not confirmed','Stock valuation') THEN e.source_key END)
 WHERE c.case_id=p_case AND erp_private.filing_waits_for_items(c.kind)
$$;
-- One answer for the screen, the computation and the filing gate. "covered" = the latest Partner reason names every item that is open now.
CREATE FUNCTION erp_private.filing_items_state(p_case uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE c erp_private.tax_cases; o erp_private.filing_open_item_overrides; items jsonb; fresh integer; claimed integer;
BEGIN
 SELECT * INTO c FROM erp_private.tax_cases WHERE case_id=p_case;
 IF c.case_id IS NULL OR ((erp_private.actor()).staff_id IS NOT NULL AND NOT erp_private.project_allowed(c.project_id)) THEN RETURN NULL; END IF;
 IF NOT erp_private.filing_waits_for_items(c.kind) THEN RETURN NULL; END IF;
 SELECT * INTO o FROM erp_private.filing_open_item_overrides WHERE case_id=p_case ORDER BY given_at DESC,override_id LIMIT 1;
 items:=CASE WHEN c.status='Filed' THEN '[]'::jsonb ELSE erp_private.filing_items_now(p_case) END;
 SELECT count(*) INTO fresh FROM jsonb_array_elements(items) i WHERE o.override_id IS NULL OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(o.items) k WHERE k->>'kind'=i->>'kind' AND k->>'key'=i->>'key');
 -- A line already claimed in the approved figures cannot be left out by a reason: the return goes back to the preparer.
 SELECT count(*) INTO claimed FROM jsonb_array_elements(items) i JOIN jsonb_array_elements(CASE WHEN c.status='Locked' THEN coalesce(c.review_snapshot->'rows','[]'::jsonb) ELSE '[]'::jsonb END) r ON r->>'row_id'=i->>'row_id'
  WHERE i->>'severity'='Blocking' AND coalesce((r->>'claimed_vat')::numeric,0)<>0;
 RETURN jsonb_build_object('count',jsonb_array_length(items),'uncovered',fresh,'covered',jsonb_array_length(items)>0 AND fresh=0,'claimed',claimed,'items',items,
  'net',(SELECT coalesce(sum((i->>'amount')::numeric),0) FROM jsonb_array_elements(items) i),'vat',(SELECT coalesce(sum((i->>'vat')::numeric),0) FROM jsonb_array_elements(items) i WHERE i->>'severity'='Blocking'),
  'override',CASE WHEN o.override_id IS NULL THEN NULL ELSE jsonb_build_object('reason',o.reason,'given_by',erp_private.staff_name(o.given_by),'given_at',o.given_at,'count',jsonb_array_length(o.items)) END);
END $$;
CREATE FUNCTION erp_private.filing_items_override(p_case uuid,p_reason text) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); c erp_private.tax_cases; s jsonb;
BEGIN
 IF a.staff_id IS NULL OR a.category_code<>'PARTNER' THEN RAISE EXCEPTION 'Only a Partner can let a return go ahead with open items.' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM erp_private.tax_cases WHERE case_id=p_case AND deleted_at IS NULL FOR UPDATE;
 IF c.case_id IS NULL OR NOT erp_private.project_allowed(c.project_id) THEN RAISE EXCEPTION 'This return is unavailable to your account.' USING ERRCODE='42501'; END IF;
 IF c.status='Filed' THEN RAISE EXCEPTION 'This return is already filed. A filed period is not reopened here.' USING ERRCODE='23514'; END IF;
 IF length(btrim(coalesce(p_reason,''))) NOT BETWEEN 20 AND 2000 THEN RAISE EXCEPTION 'Give the reason (20 to 2,000 characters).' USING ERRCODE='23514'; END IF;
 s:=erp_private.filing_items_state(p_case);
 IF s IS NULL OR (s->>'count')::int=0 THEN RAISE EXCEPTION 'No item is open for this period, so no reason is needed.' USING ERRCODE='23514'; END IF;
 IF (s->>'claimed')::int>0 THEN RAISE EXCEPTION '% open line(s) are already claimed in the approved figures. Close them, or correct the return first.',s->>'claimed' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.filing_open_item_overrides(case_id,project_id,reason,items,given_by) VALUES(c.case_id,c.project_id,btrim(p_reason),s->'items',a.staff_id);
 INSERT INTO erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) VALUES(a.auth_user_id,'erp_api','filing_open_item_overrides','FILING_WITH_OPEN_ITEMS',c.case_id::text,jsonb_build_object('kind',c.kind,'starts_on',c.starts_on,'ends_on',c.ends_on,'items',s->'count','reason',btrim(p_reason)));
 RETURN (s->>'count')::int;
END $$;
CREATE FUNCTION erp_private.filing_open_items_gate() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s jsonb;
BEGIN
 IF NEW.status IS DISTINCT FROM 'Filed' OR OLD.status='Filed' THEN RETURN NEW; END IF;
 s:=erp_private.filing_items_state(NEW.case_id);
 IF s IS NULL OR (s->>'count')::int=0 THEN RETURN NEW; END IF;
 IF NOT (s->>'covered')::boolean THEN
  RAISE EXCEPTION '% open item(s) must be closed before this return is recorded as filed. Close them, or a Partner gives a written reason on the return.',s->>'uncovered' USING ERRCODE='23514'; END IF;
 IF (s->>'claimed')::int>0 THEN RAISE EXCEPTION '% open line(s) are claimed in the approved figures. Close them, or correct the return first.',s->>'claimed' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER zz_open_items_gate BEFORE UPDATE OF status ON erp_private.tax_cases FOR EACH ROW EXECUTE FUNCTION erp_private.filing_open_items_gate();

-- 3. A month filed with open items: they can still be settled afterwards, so the list follows the records although its weeks no longer move.
DO $patch$ DECLARE d text; o text; BEGIN
 d:=pg_get_functiondef('erp_private.month_weeks_auto(uuid,date)'::regprocedure);
 o:=$q$ IF erp_private.month_closed(p_period) THEN RETURN 0; END IF;$q$;
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'month_weeks_auto changed'; END IF;
 EXECUTE replace(d,o,$q$ IF erp_private.month_closed(p_period) THEN
  IF EXISTS(SELECT 1 FROM erp_private.work_exceptions e WHERE e.work_period_id=p_period AND e.status='Open') THEN PERFORM erp_private.work_exceptions_sync(p_period); END IF;
  RETURN 0; END IF;$q$);
 d:=pg_get_functiondef('erp_private.month_weeks_run()'::regprocedure);
 o:=$q$AND NOT erp_private.month_closed(m.work_period_id)$q$;
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'month_weeks_run changed'; END IF;
 EXECUTE replace(d,o,$q$AND (NOT erp_private.month_closed(m.work_period_id) OR EXISTS(SELECT 1 FROM erp_private.work_exceptions e WHERE e.work_period_id=m.work_period_id AND e.status='Open'))$q$);
END $patch$;

REVOKE ALL ON FUNCTION erp_private.filing_waits_for_items(text),erp_private.filing_override_kept(),erp_private.filing_items_now(uuid),erp_private.filing_items_state(uuid),erp_private.filing_items_override(uuid,text),erp_private.filing_open_items_gate() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.filing_items_state(uuid),erp_private.filing_items_override(uuid,text) TO erp_api;
