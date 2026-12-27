-- Provisional approval of client charts of accounts (the Partner's request of 27 Dec 2026).
-- A chart can be approved while named set-up requirements are still outstanding. The chart is then in use like any approved chart (draft engagement,
-- opening TB, uploads, mapping, posting, tax working papers and statutory returns), but it is not final:
--  * what was outstanding is worked out here from the saved records, never typed, and kept for each client with the reason and a follow-up date;
--  * every step (approved provisionally, made final, withdrawn) is a separate event for that client, which cannot be edited or deleted;
--  * final client reports stay blocked until it is made final. Statutory filing is never held (rule of 17 and 27 Dec 2026);
--  * it is made final only when nothing is outstanding, by a Manager or Partner who did not prepare it (or by the Partner who did, with a recorded reason);
--  * it can be withdrawn with a reason only while nothing has been recorded with it. Once it is in use it is corrected by a new version.
-- Who may approve is unchanged: every approval still goes through the chart review and its guard.

-- What a client's set-up still needs for its chart to be final. One definition, used by the approval, the list, the finalising step and the report gate.
CREATE FUNCTION erp_private.chart_outstanding(p_client uuid,p_at date) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 WITH c AS (SELECT * FROM erp_private.clients WHERE client_id=p_client AND deleted_at IS NULL AND erp_private.client_allowed(p_client)),
 act AS (SELECT a.activity_id,a.activity_name FROM erp_private.client_activities a JOIN c USING(client_id)
  WHERE a.pack_code IN('Wholesale','Retail','Agriculture','Manufacturing','Construction','Hospitality') AND a.effective_from<=p_at AND (a.effective_to IS NULL OR a.effective_to>=p_at)),
 items(ord,code,label,detail) AS (
  SELECT 1,'STOCK_SETTINGS','Stock update method and count frequency','Not set from '||to_char(p_at,'FMDD Mon YYYY')||' for: '||string_agg(act.activity_name,', ' ORDER BY act.activity_name)
   FROM act WHERE NOT EXISTS(SELECT 1 FROM erp_private.stock_policy_versions s WHERE s.client_id=p_client AND s.activity_id=act.activity_id AND s.effective_from<=p_at) HAVING count(*)>0
  UNION ALL
  SELECT 2,'STOCK_CATEGORIES','Stock categories','None set for: '||string_agg(act.activity_name,', ' ORDER BY act.activity_name)
   FROM act WHERE NOT EXISTS(SELECT 1 FROM erp_private.stock_categories k WHERE k.client_id=p_client AND (k.activity_id=act.activity_id OR k.activity_id IS NULL)) HAVING count(*)>0
  UNION ALL
  SELECT 3,'VAT_CATEGORIES','VAT categories sold','Not set for this client.' FROM c WHERE coalesce(cardinality(c.vat_categories_sold),0)=0 AND EXISTS(SELECT 1 FROM act)
  UNION ALL
  SELECT 4,'TAX_PROFILE','Verified tax profile','No verified tax profile is in force on or after '||to_char(p_at,'FMDD Mon YYYY')||'.' FROM c
   WHERE NOT EXISTS(SELECT 1 FROM erp_private.client_tax_profiles t WHERE t.client_id=p_client AND t.status='Verified' AND t.deleted_at IS NULL AND t.effective_to>=p_at)
  UNION ALL
  SELECT 5,'KYC','Verified KYC file','The KYC file is not verified, or its review date has passed.' FROM c
   WHERE NOT EXISTS(SELECT 1 FROM erp_private.client_compliance k WHERE k.client_id=p_client AND k.deleted_at IS NULL AND k.verified_at IS NOT NULL AND k.review_due>=(now() AT TIME ZONE 'Africa/Nairobi')::date)
  UNION ALL
  SELECT 6,'LEGAL_IDENTITY','Legal identity evidence','The registration reference that supports the legal entity is not recorded.' FROM c WHERE length(btrim(coalesce(c.entity_evidence,'')))<10)
 SELECT coalesce(jsonb_agg(jsonb_build_object('code',code,'label',label,'detail',detail) ORDER BY ord),'[]'::jsonb) FROM items
$$;

CREATE TABLE erp_private.client_chart_provisional(
 version_id uuid PRIMARY KEY REFERENCES erp_private.client_chart_versions ON DELETE RESTRICT,
 client_id uuid NOT NULL REFERENCES erp_private.clients ON DELETE RESTRICT,
 outstanding jsonb NOT NULL CHECK(jsonb_typeof(outstanding)='array' AND jsonb_array_length(outstanding)>0),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 2000),
 follow_up_on date NOT NULL,
 status text NOT NULL DEFAULT 'Open' CHECK(status IN('Open','Final','Withdrawn')),
 approved_by uuid NOT NULL REFERENCES erp_private.staff_members,
 approved_at timestamptz NOT NULL DEFAULT now(),
 closed_by uuid REFERENCES erp_private.staff_members,
 closed_at timestamptz,
 CHECK((status='Open')=(closed_by IS NULL) AND (status='Open')=(closed_at IS NULL))
);
CREATE INDEX client_chart_provisional_client_idx ON erp_private.client_chart_provisional(client_id,status);
CREATE INDEX client_chart_provisional_approved_by_idx ON erp_private.client_chart_provisional(approved_by);
CREATE INDEX client_chart_provisional_closed_by_idx ON erp_private.client_chart_provisional(closed_by);
CREATE TABLE erp_private.client_chart_provisional_events(
 event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 version_id uuid NOT NULL REFERENCES erp_private.client_chart_provisional ON DELETE RESTRICT,
 client_id uuid NOT NULL REFERENCES erp_private.clients ON DELETE RESTRICT,
 event_type text NOT NULL CHECK(event_type IN('APPROVED_PROVISIONALLY','MADE_FINAL','WITHDRAWN')),
 actor_staff_id uuid NOT NULL REFERENCES erp_private.staff_members,
 note text NOT NULL CHECK(length(btrim(note)) BETWEEN 10 AND 2000),
 own_work_reason text,
 outstanding jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX client_chart_provisional_events_version_idx ON erp_private.client_chart_provisional_events(version_id,created_at);
CREATE INDEX client_chart_provisional_events_client_idx ON erp_private.client_chart_provisional_events(client_id,created_at DESC);
CREATE INDEX client_chart_provisional_events_actor_idx ON erp_private.client_chart_provisional_events(actor_staff_id);
ALTER TABLE erp_private.client_chart_provisional ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.client_chart_provisional FORCE ROW LEVEL SECURITY;
ALTER TABLE erp_private.client_chart_provisional_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.client_chart_provisional_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.client_chart_provisional,erp_private.client_chart_provisional_events FROM PUBLIC,anon,authenticated;
-- Staff read them for their own clients. Nobody writes to them directly: only the three functions below do.
GRANT SELECT ON erp_private.client_chart_provisional,erp_private.client_chart_provisional_events TO erp_api;
CREATE POLICY ccp_read ON erp_private.client_chart_provisional FOR SELECT TO erp_api USING(erp_private.client_allowed(client_id));
CREATE POLICY ccpe_read ON erp_private.client_chart_provisional_events FOR SELECT TO erp_api USING(erp_private.client_allowed(client_id));
CREATE FUNCTION erp_private.chart_provisional_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
 IF TG_TABLE_NAME='client_chart_provisional' AND TG_OP='UPDATE' THEN
  IF OLD.status='Open' AND NEW.status IN('Final','Withdrawn') AND (NEW.version_id,NEW.client_id,NEW.outstanding,NEW.reason,NEW.follow_up_on,NEW.approved_by,NEW.approved_at)
   IS NOT DISTINCT FROM (OLD.version_id,OLD.client_id,OLD.outstanding,OLD.reason,OLD.follow_up_on,OLD.approved_by,OLD.approved_at) THEN RETURN NEW; END IF;
 END IF;
 RAISE EXCEPTION 'A provisional chart approval is part of the audit trail and cannot be changed or removed' USING ERRCODE='42501';
END $$;
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON erp_private.client_chart_provisional FOR EACH ROW EXECUTE FUNCTION erp_private.chart_provisional_guard();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON erp_private.client_chart_provisional_events FOR EACH ROW EXECUTE FUNCTION erp_private.chart_provisional_guard();
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.client_chart_provisional FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('version_id');
CREATE TRIGGER change_audit AFTER INSERT ON erp_private.client_chart_provisional_events FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('event_id');

-- Records that the chart this person has just approved, in this transaction, is provisional. The outstanding list is worked out here.
CREATE FUNCTION erp_private.chart_provisional_record(p_version uuid,p_reason text,p_follow_up date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.staff_members;v erp_private.client_chart_versions;v_open jsonb;v_today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;
BEGIN
 a:=erp_private.actor();
 SELECT * INTO v FROM erp_private.client_chart_versions WHERE version_id=p_version;
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER') OR v.version_id IS NULL OR NOT erp_private.client_allowed(v.client_id) THEN RAISE EXCEPTION 'Only a Manager or Partner with access to this client can approve its chart provisionally' USING ERRCODE='42501'; END IF;
 IF v.status<>'Approved' OR v.reviewed_by IS DISTINCT FROM a.staff_id OR v.reviewed_at IS DISTINCT FROM now() THEN RAISE EXCEPTION 'A provisional approval is recorded only with the approval itself' USING ERRCODE='42501'; END IF;
 IF p_follow_up IS NULL OR p_follow_up<=v_today OR p_follow_up>v_today+90 THEN RAISE EXCEPTION 'Choose a follow-up date within the next 90 days' USING ERRCODE='23514'; END IF;
 v_open:=erp_private.chart_outstanding(v.client_id,v.effective_from);
 IF jsonb_array_length(v_open)=0 THEN RAISE EXCEPTION 'Nothing is outstanding for this client, so approve the chart in the ordinary way' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.client_chart_provisional(version_id,client_id,outstanding,reason,follow_up_on,approved_by) VALUES(v.version_id,v.client_id,v_open,btrim(p_reason),p_follow_up,a.staff_id);
 INSERT INTO erp_private.client_chart_provisional_events(version_id,client_id,event_type,actor_staff_id,note,own_work_reason,outstanding)
  VALUES(v.version_id,v.client_id,'APPROVED_PROVISIONALLY',a.staff_id,btrim(p_reason),(SELECT o.reason FROM erp_private.self_approval_overrides o WHERE o.override_id=v.self_approval_override_id),v_open);
 RETURN v_open;
END $$;

-- Makes it final: nothing outstanding, and not the preparer unless a Partner records why nobody else can.
CREATE FUNCTION erp_private.chart_provisional_finalise(p_version uuid,p_note text,p_own_reason text DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.staff_members;x erp_private.client_chart_provisional;v erp_private.client_chart_versions;v_open jsonb;v_own boolean;
BEGIN
 a:=erp_private.actor();
 SELECT * INTO x FROM erp_private.client_chart_provisional WHERE version_id=p_version FOR UPDATE;
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER') OR x.version_id IS NULL OR NOT erp_private.client_allowed(x.client_id) THEN RAISE EXCEPTION 'Only a Manager or Partner with access to this client can make its chart final' USING ERRCODE='42501'; END IF;
 IF x.status<>'Open' THEN RAISE EXCEPTION 'This provisional approval is already closed' USING ERRCODE='23514'; END IF;
 IF length(btrim(coalesce(p_note,'')))<10 THEN RAISE EXCEPTION 'Write what you checked, in at least 10 characters' USING ERRCODE='23514'; END IF;
 SELECT * INTO v FROM erp_private.client_chart_versions WHERE version_id=p_version;
 v_own:=v.prepared_by=a.staff_id;
 IF v_own AND (a.category_code<>'PARTNER' OR length(btrim(coalesce(p_own_reason,'')))<20) THEN
  RAISE EXCEPTION 'You prepared this chart, so a different Manager or Partner makes it final. A Partner may do it only with a recorded reason of at least 20 characters' USING ERRCODE='42501'; END IF;
 v_open:=erp_private.chart_outstanding(v.client_id,v.effective_from);
 IF jsonb_array_length(v_open)>0 THEN RAISE EXCEPTION 'Still outstanding: %',(SELECT string_agg(i->>'label',', ') FROM jsonb_array_elements(v_open) i) USING ERRCODE='23514'; END IF;
 UPDATE erp_private.client_chart_provisional SET status='Final',closed_by=a.staff_id,closed_at=now() WHERE version_id=p_version;
 INSERT INTO erp_private.client_chart_provisional_events(version_id,client_id,event_type,actor_staff_id,note,own_work_reason,outstanding)
  VALUES(p_version,x.client_id,'MADE_FINAL',a.staff_id,btrim(p_note),CASE WHEN v_own THEN btrim(p_own_reason) END,'[]'::jsonb);
END $$;

-- Withdraws it: only while nothing has been recorded with the chart. The version is kept with the status Withdrawn and a new one can be prepared.
CREATE FUNCTION erp_private.chart_provisional_withdraw(p_version uuid,p_note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.staff_members;x erp_private.client_chart_provisional;v_from date;
BEGIN
 a:=erp_private.actor();
 SELECT * INTO x FROM erp_private.client_chart_provisional WHERE version_id=p_version FOR UPDATE;
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER') OR x.version_id IS NULL OR NOT erp_private.client_allowed(x.client_id) THEN RAISE EXCEPTION 'Only a Manager or Partner with access to this client can withdraw its chart' USING ERRCODE='42501'; END IF;
 IF x.status<>'Open' THEN RAISE EXCEPTION 'This provisional approval is already closed' USING ERRCODE='23514'; END IF;
 IF length(btrim(coalesce(p_note,'')))<10 THEN RAISE EXCEPTION 'Write why you are withdrawing it, in at least 10 characters' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.ledger_periods l WHERE l.client_id=x.client_id)
  OR EXISTS(SELECT 1 FROM erp_private.client_account_mappings m WHERE m.client_id=x.client_id AND m.status IN('Draft','Active'))
  OR EXISTS(SELECT 1 FROM erp_private.workbook_rows r WHERE r.client_id=x.client_id AND r.account_code IS NOT NULL)
  OR EXISTS(SELECT 1 FROM erp_private.projects p WHERE p.client_id=x.client_id AND p.deleted_at IS NULL AND p.status='Active') THEN
  RAISE EXCEPTION 'This chart is already in use (a client year, account mapping, mapped line or active engagement exists), so it cannot be withdrawn. Propose a new chart version instead; it replaces this one when approved' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.client_chart_provisional SET status='Withdrawn',closed_by=a.staff_id,closed_at=now() WHERE version_id=p_version;
 SELECT effective_from INTO v_from FROM erp_private.client_chart_versions WHERE version_id=p_version;
 INSERT INTO erp_private.client_chart_provisional_events(version_id,client_id,event_type,actor_staff_id,note,outstanding)
  VALUES(p_version,x.client_id,'WITHDRAWN',a.staff_id,btrim(p_note),erp_private.chart_outstanding(x.client_id,v_from));
 UPDATE erp_private.client_chart_versions SET status='Withdrawn' WHERE version_id=p_version;
END $$;

-- Chart versions gain the status Withdrawn. The only way into it is the function above.
ALTER TABLE erp_private.client_chart_versions DROP CONSTRAINT client_chart_versions_status_check;
ALTER TABLE erp_private.client_chart_versions ADD CONSTRAINT client_chart_versions_status_check CHECK(status IN('Draft','Approved','Returned','Withdrawn'));
ALTER TABLE erp_private.client_chart_versions DROP CONSTRAINT client_chart_versions_check;
ALTER TABLE erp_private.client_chart_versions ADD CONSTRAINT client_chart_versions_check CHECK(status='Draft' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL
 AND (reviewed_by<>prepared_by OR (status IN('Approved','Withdrawn') AND self_approval_override_id IS NOT NULL)) AND length(btrim(coalesce(review_note,'')))>=10));
DO $patch$
DECLARE def text;patched text;
BEGIN
 def:=pg_get_functiondef('erp_private.client_chart_version_guard()'::regprocedure);
 patched:=replace(def,' IF OLD.status<>''Draft'' THEN RAISE EXCEPTION',
  ' IF OLD.status=''Approved'' AND NEW.status=''Withdrawn'' AND current_user<>''erp_api''
  AND (NEW.reviewed_by,NEW.reviewed_at,NEW.review_note,NEW.checked_by,NEW.self_approval_override_id) IS NOT DISTINCT FROM (OLD.reviewed_by,OLD.reviewed_at,OLD.review_note,OLD.checked_by,OLD.self_approval_override_id)
  AND EXISTS(SELECT 1 FROM erp_private.client_chart_provisional p WHERE p.version_id=OLD.version_id AND p.status=''Withdrawn'') THEN RETURN NEW; END IF;
 IF OLD.status<>''Draft'' THEN RAISE EXCEPTION');
 IF patched=def THEN RAISE EXCEPTION 'client_chart_version_guard: draft rule not found'; END IF;
 EXECUTE patched;
END
$patch$;

-- The report gate. The month-end close check already asks the database what is missing for a client report, so the provisional chart joins that list with its own
-- prefix; the report rules show it as a separate check. It applies to the chart in force on the report date, or to the client's only chart when it starts later.
CREATE FUNCTION erp_private.chart_provisional_gap(p_project uuid,p_to date) RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT coalesce(array_agg('CHART_PROVISIONAL: approved on '||to_char(x.approved_at AT TIME ZONE 'Africa/Nairobi','FMDD Mon YYYY')||'. '||
  coalesce('Still outstanding: '||(SELECT string_agg(i->>'label',', ') FROM jsonb_array_elements(erp_private.chart_outstanding(v.client_id,v.effective_from)) i)||'.','Nothing is outstanding now, so a Manager or Partner can make it final.')),'{}')
 FROM erp_private.projects p
 CROSS JOIN LATERAL(SELECT c.* FROM erp_private.client_chart_versions c WHERE c.client_id=p.client_id AND c.status='Approved' ORDER BY (c.effective_from<=p_to) DESC,CASE WHEN c.effective_from<=p_to THEN c.effective_from END DESC,c.effective_from,c.reviewed_at DESC LIMIT 1) v
 JOIN erp_private.client_chart_provisional x ON x.version_id=v.version_id AND x.status='Open'
 WHERE p.project_id=p_project AND erp_private.project_allowed(p_project)
$$;
ALTER FUNCTION erp_private.month_close_gaps(uuid,date,date) RENAME TO month_close_gaps_only;
CREATE FUNCTION erp_private.month_close_gaps(p_project uuid,p_from date,p_to date) RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT erp_private.month_close_gaps_only(p_project,p_from,p_to)||erp_private.chart_provisional_gap(p_project,p_to)
$$;

ALTER TABLE erp_private.bulk_setup_runs DROP CONSTRAINT IF EXISTS bulk_setup_runs_operation_check;
ALTER TABLE erp_private.bulk_setup_runs ADD CONSTRAINT bulk_setup_runs_operation_check CHECK(operation IN('ENGAGEMENT','PAYROLL_RETURNS','CHART_PROPOSE','CHART_APPROVE','CHART_PROVISIONAL','CHART_FINALISE','ENGAGEMENT_ACTIVATE','KYC_VERIFY','SECTIONS_SEND','ENGAGEMENT_TEAM','ONBOARD_RUN'));

REVOKE ALL ON FUNCTION erp_private.chart_outstanding(uuid,date),erp_private.chart_provisional_guard(),erp_private.chart_provisional_record(uuid,text,date),erp_private.chart_provisional_finalise(uuid,text,text),
 erp_private.chart_provisional_withdraw(uuid,text),erp_private.chart_provisional_gap(uuid,date),erp_private.month_close_gaps(uuid,date,date),erp_private.month_close_gaps_only(uuid,date,date) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION erp_private.month_close_gaps_only(uuid,date,date) FROM erp_api;
GRANT EXECUTE ON FUNCTION erp_private.chart_outstanding(uuid,date),erp_private.chart_provisional_record(uuid,text,date),erp_private.chart_provisional_finalise(uuid,text,text),
 erp_private.chart_provisional_withdraw(uuid,text),erp_private.month_close_gaps(uuid,date,date) TO erp_api;
