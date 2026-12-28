-- Purchase mapping, version 2 (person, 28 Dec 2026, 13:28 EAT).
-- 1. A standard pair needs no separate approval: the routing code is the one the approved master chart gives to the T.B. code. The client's approved chart on the invoice date is still checked line by line.
--    The approved pairs of 28 Dec 2026 stay and come first. A pair the firm or the client approved and then withdrew or ended does not come back through the chart.
-- 2. A stock line is classified before the stock method is set and marked as waiting for valuation. It cannot enter a journal until the method is set and fits its account.
-- 3. Every mapping run keeps each line with its reason before and after, and its lines and amounts are reconciled.
-- 4. A client whose stock method is missing or does not fit its purchases becomes a task for a Manager. Nexus never changes a method.

-- 1. Standard pairs ----------------------------------------------------------------------------------------------------------------------
-- 50100 to 50150 are stock adjustments and costs, not purchases, so they are never accepted from the chart alone.
CREATE OR REPLACE FUNCTION erp_private.client_purchase_routing(p_client uuid)
RETURNS TABLE(routing_id uuid,version integer,module text,routing_code text,item_code text,erp_account_code text,side text,effective_from date,effective_to date,status text,scope text)
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT m.routing_id,m.version,m.module,m.routing_code,m.item_code,m.erp_account_code,m.side,m.effective_from,m.effective_to,m.status,'Client'
 FROM erp_private.client_routing_map m WHERE m.client_id=p_client AND m.module='Purchases' AND m.status='Active'
 UNION ALL
 SELECT q.routing_id,q.version,'Purchases',q.routing_code,q.item_code,q.item_code,NULL,q.effective_from,q.last_day,'Active',q.scope
 FROM (SELECT f.*,least(f.effective_to,
    (SELECT min(m.effective_from)-1 FROM erp_private.client_routing_map m WHERE m.client_id=p_client AND m.module='Purchases' AND m.status='Active' AND m.routing_code=f.routing_code AND m.item_code=f.item_code),
    (SELECT min(x.effective_from)-1 FROM erp_private.firm_routing_exceptions x WHERE x.client_id=p_client AND x.ended_at IS NULL AND x.routing_code=f.routing_code AND x.item_code=f.item_code)) AS last_day
   FROM (SELECT g.routing_id,g.version,g.routing_code,g.item_code,g.effective_from,g.effective_to,'Firm'::text AS scope FROM erp_private.firm_routing_map g WHERE g.status='Active'
    UNION ALL
    SELECT md5('chart:'||upper(btrim(a.category_code))||':'||a.code)::uuid,1,upper(btrim(a.category_code)),a.code,date '2000-01-01',
      (SELECT min(g.effective_from)-1 FROM erp_private.firm_routing_map g WHERE g.status='Active' AND g.routing_code=upper(btrim(a.category_code)) AND g.item_code=a.code),'Chart'
     FROM erp_private.account_catalog a WHERE a.status='Active' AND NOT a.is_legacy AND a.route IN(1,2,3) AND btrim(coalesce(a.category_code,''))<>'' AND a.code NOT BETWEEN '50100' AND '50150'
      AND NOT EXISTS(SELECT 1 FROM erp_private.firm_routing_map g WHERE g.status='Inactive' AND g.approved_by IS NOT NULL AND g.routing_code=upper(btrim(a.category_code)) AND g.item_code=a.code)) f) q
 WHERE erp_private.client_allowed(p_client) AND (q.last_day IS NULL OR q.last_day>=q.effective_from)
  AND NOT EXISTS(SELECT 1 FROM erp_private.client_routing_map m WHERE m.client_id=p_client AND m.module='Purchases' AND m.status='Inactive' AND m.approved_by IS NOT NULL AND m.routing_code=q.routing_code AND m.item_code=q.item_code)
$$;

-- 2. Valuation pending -------------------------------------------------------------------------------------------------------------------
-- The stock method of a client on a date, chosen as the mapping screen does: the settings of its only business activity on that date, otherwise the older client-wide setting.
CREATE FUNCTION erp_private.stock_method_on(p_client uuid,p_on date) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH act AS (SELECT a.activity_id FROM erp_private.client_activities a WHERE a.client_id=p_client AND a.effective_from<=p_on AND (a.effective_to IS NULL OR a.effective_to>=p_on)),
 own AS (SELECT v.inventory_method,v.effective_from FROM erp_private.stock_policy_versions v WHERE v.activity_id=(SELECT CASE WHEN count(*)=1 THEN (array_agg(activity_id))[1] END FROM act))
 SELECT CASE WHEN EXISTS(SELECT 1 FROM own) THEN (SELECT inventory_method FROM own WHERE effective_from<=p_on ORDER BY effective_from DESC LIMIT 1) ELSE (SELECT p.inventory_method FROM erp_private.accounting_policies p WHERE p.client_id=p_client) END
$$;
-- Whether an account fits the method: Periodic uses the purchase accounts, Perpetual uses the stock (balance sheet) accounts.
CREATE FUNCTION erp_private.stock_account_fits(p_method text,p_account text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT (p_method='Perpetual')=(a.statement='Statement of financial position') FROM erp_private.account_catalog a WHERE a.code=p_account
$$;
-- Only lines classified before the method was set carry the mark. Empty means the line may be posted.
CREATE FUNCTION erp_private.line_valuation_state(p_client uuid,p_route integer,p_account text,p_details jsonb,p_on date) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE m text;
BEGIN
 IF p_route IS DISTINCT FROM 1 OR p_account IS NULL OR p_details->'valuation_pending' IS DISTINCT FROM 'true'::jsonb THEN RETURN NULL; END IF;
 m:=erp_private.stock_method_on(p_client,p_on);
 RETURN CASE WHEN m IS NULL THEN 'Valuation pending' WHEN NOT erp_private.stock_account_fits(m,p_account) THEN 'Method does not fit' END;
END $$;
CREATE FUNCTION erp_private.valuation_source_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s text; n integer;
BEGIN
 IF NEW.source_kind<>'Workbook row' OR NEW.source_key!~'^[0-9a-f-]{36}$' THEN RETURN NEW; END IF;
 SELECT erp_private.line_valuation_state(r.client_id,r.route,r.account_code,r.review_details,coalesce(nullif(r.normalized->>'date',''),b.period_start::text)::date),r.source_row INTO s,n
  FROM erp_private.workbook_rows r JOIN erp_private.workbook_batches b USING(batch_id) WHERE r.row_id=NEW.source_key::uuid;
 IF s='Valuation pending' THEN RAISE EXCEPTION 'Source row % is valuation pending. A Manager sets the client''s stock method first, then it can be posted.',n USING ERRCODE='23514'; END IF;
 IF s IS NOT NULL THEN RAISE EXCEPTION 'Source row % uses an account that does not fit the client''s stock method. Map it again first.',n USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER valuation_source_guard BEFORE INSERT ON erp_private.ledger_sources FOR EACH ROW EXECUTE FUNCTION erp_private.valuation_source_guard();

-- 3. The evidence register ---------------------------------------------------------------------------------------------------------------
CREATE TABLE erp_private.mapping_runs(
 run_id uuid PRIMARY KEY,project_id uuid NOT NULL REFERENCES erp_private.projects,client_id uuid NOT NULL REFERENCES erp_private.clients,
 started_by uuid NOT NULL REFERENCES erp_private.staff_members,started_at timestamptz NOT NULL DEFAULT now(),finished_at timestamptz,
 source text NOT NULL CHECK(source IN('Upload','Run again')),batch_id uuid REFERENCES erp_private.workbook_batches,rule_version text NOT NULL,
 opening_lines integer NOT NULL,opening_amount numeric(20,2) NOT NULL,new_lines integer NOT NULL DEFAULT 0,new_amount numeric(20,2) NOT NULL DEFAULT 0,
 closing_lines integer,closing_amount numeric(20,2),CHECK((finished_at IS NULL)=(closing_lines IS NULL AND closing_amount IS NULL)));
CREATE INDEX mapping_runs_project_idx ON erp_private.mapping_runs(project_id,started_at DESC);
CREATE INDEX mapping_runs_client_idx ON erp_private.mapping_runs(client_id);
CREATE INDEX mapping_runs_started_by_idx ON erp_private.mapping_runs(started_by);
CREATE INDEX mapping_runs_batch_idx ON erp_private.mapping_runs(batch_id) WHERE batch_id IS NOT NULL;
CREATE TABLE erp_private.mapping_run_lines(
 run_id uuid NOT NULL REFERENCES erp_private.mapping_runs,row_id uuid NOT NULL REFERENCES erp_private.workbook_rows,period_month date NOT NULL,amount numeric(20,2) NOT NULL,
 reason_before text,reason_after text NOT NULL,mapped boolean NOT NULL,account_code text,chart_version_id uuid,at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(run_id,row_id));
CREATE INDEX mapping_run_lines_row_idx ON erp_private.mapping_run_lines(row_id,at);

-- Purchase and expenditure lines of a project that still have no account. Split parents and removed uploads are not counted.
CREATE FUNCTION erp_private.unmapped_balance(p_project uuid,p_except_batch uuid DEFAULT NULL) RETURNS TABLE(lines integer,amount numeric) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT count(*)::int,coalesce(sum(round(erp_private.risk_amount(r.normalized->>'amount'),2)),0) FROM erp_private.workbook_rows r JOIN erp_private.workbook_batches b USING(batch_id)
 WHERE r.project_id=p_project AND b.archived_at IS NULL AND NOT r.is_split_parent AND r.parent_row_id IS NULL AND r.dataset IN('Purchases','Expenditure') AND r.account_code IS NULL AND (p_except_batch IS NULL OR r.batch_id<>p_except_batch)
$$;
CREATE FUNCTION erp_private.mapping_run_start(p_run uuid,p_project uuid,p_batch uuid,p_rule text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); o record; n record; r erp_private.mapping_runs;
BEGIN
 IF a.staff_id IS NULL OR NOT erp_private.project_allowed(p_project) THEN RAISE EXCEPTION 'This project is not available to your account.' USING ERRCODE='42501'; END IF;
 SELECT * INTO r FROM erp_private.mapping_runs WHERE run_id=p_run;
 IF r.run_id IS NOT NULL THEN
  IF r.project_id<>p_project OR r.started_by<>a.staff_id OR r.finished_at IS NOT NULL THEN RAISE EXCEPTION 'This mapping run has finished. Start a new one.' USING ERRCODE='23514'; END IF;
  RETURN;
 END IF;
 SELECT * INTO o FROM erp_private.unmapped_balance(p_project,p_batch);
 SELECT count(*)::int lines,coalesce(sum(round(erp_private.risk_amount(x.normalized->>'amount'),2)),0) amount INTO n FROM erp_private.workbook_rows x
  WHERE x.batch_id=p_batch AND NOT x.is_split_parent AND x.parent_row_id IS NULL AND x.dataset IN('Purchases','Expenditure') AND x.account_code IS NULL;
 INSERT INTO erp_private.mapping_runs(run_id,project_id,client_id,started_by,source,batch_id,rule_version,opening_lines,opening_amount,new_lines,new_amount)
  SELECT p_run,p_project,p.client_id,a.staff_id,CASE WHEN p_batch IS NULL THEN 'Run again' ELSE 'Upload' END,p_batch,p_rule,o.lines,o.amount,n.lines,n.amount FROM erp_private.projects p WHERE p.project_id=p_project;
END $$;
CREATE FUNCTION erp_private.mapping_run_save(p_run uuid,p_lines jsonb,p_finish boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); r erp_private.mapping_runs; c record;
BEGIN
 SELECT * INTO r FROM erp_private.mapping_runs WHERE run_id=p_run FOR UPDATE;
 IF r.run_id IS NULL OR a.staff_id IS NULL OR r.started_by<>a.staff_id OR r.finished_at IS NOT NULL OR NOT erp_private.project_allowed(r.project_id) THEN RAISE EXCEPTION 'This mapping run is not open for your account.' USING ERRCODE='42501'; END IF;
 -- The amount, month and result are read from the line itself, never from the caller.
 INSERT INTO erp_private.mapping_run_lines(run_id,row_id,period_month,amount,reason_before,reason_after,mapped,account_code,chart_version_id)
  SELECT p_run,x.row_id,date_trunc('month',coalesce(nullif(x.normalized->>'date',''),b.period_start::text)::date)::date,round(erp_private.risk_amount(x.normalized->>'amount'),2),left(v.before,60),left(v.after,60),x.account_code IS NOT NULL,x.account_code,v.chart
  FROM jsonb_to_recordset(p_lines) v(row_id uuid,before text,after text,chart uuid) JOIN erp_private.workbook_rows x ON x.row_id=v.row_id AND x.project_id=r.project_id JOIN erp_private.workbook_batches b USING(batch_id)
  ON CONFLICT(run_id,row_id) DO NOTHING;
 IF p_finish THEN
  SELECT * INTO c FROM erp_private.unmapped_balance(r.project_id);
  UPDATE erp_private.mapping_runs SET finished_at=now(),closing_lines=c.lines,closing_amount=c.amount WHERE run_id=p_run;
 END IF;
END $$;
-- opening + new - mapped = closing. Anything else (a line mapped by hand, corrected or removed while the run was open) shows as a difference to explain.
CREATE FUNCTION erp_private.mapping_run_list(p_project uuid,p_limit integer DEFAULT 20) RETURNS TABLE(run_id uuid,source text,started_at timestamptz,finished_at timestamptz,started_by text,rule_version text,opening_lines integer,opening_amount numeric,new_lines integer,new_amount numeric,
 mapped_lines integer,mapped_amount numeric,closing_lines integer,closing_amount numeric,line_difference integer,amount_difference numeric,reasons jsonb) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT r.run_id,r.source,r.started_at,r.finished_at,s.full_name,r.rule_version,r.opening_lines,r.opening_amount,r.new_lines,r.new_amount,m.n,m.amount,r.closing_lines,r.closing_amount,
  r.opening_lines+r.new_lines-m.n-r.closing_lines,r.opening_amount+r.new_amount-m.amount-r.closing_amount,m.reasons
 FROM erp_private.mapping_runs r JOIN erp_private.staff_members s ON s.staff_id=r.started_by
 CROSS JOIN LATERAL (SELECT coalesce(sum(q.n) FILTER(WHERE q.mapped),0)::int n,coalesce(sum(q.amount) FILTER(WHERE q.mapped),0) amount,coalesce(jsonb_agg(jsonb_build_object('before',q.reason_before,'after',q.reason_after,'mapped',q.mapped,'lines',q.n,'amount',q.amount) ORDER BY q.n DESC),'[]'::jsonb) reasons
  FROM (SELECT l.reason_before,l.reason_after,l.mapped,count(*) n,sum(l.amount) amount FROM erp_private.mapping_run_lines l WHERE l.run_id=r.run_id GROUP BY 1,2,3) q) m
 WHERE r.project_id=p_project AND erp_private.project_allowed(p_project) ORDER BY r.started_at DESC LIMIT least(greatest(p_limit,1),100)
$$;

-- 4. Stock methods to confirm --------------------------------------------------------------------------------------------------------------
CREATE TABLE erp_private.stock_method_tasks(
 item_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),client_id uuid NOT NULL REFERENCES erp_private.clients,owner_id uuid REFERENCES erp_private.staff_members,
 reason text NOT NULL CHECK(reason IN('No method set','Method does not fit the purchases')),lines integer NOT NULL,first_date date NOT NULL,due_on date NOT NULL,opened_at timestamptz NOT NULL DEFAULT now(),done_at timestamptz);
CREATE UNIQUE INDEX stock_method_one_open ON erp_private.stock_method_tasks(client_id) WHERE done_at IS NULL;
CREATE INDEX stock_method_tasks_client_idx ON erp_private.stock_method_tasks(client_id);
CREATE INDEX stock_method_tasks_owner_idx ON erp_private.stock_method_tasks(owner_id);
-- Clients with stock purchases whose method is missing, or set to Perpetual while the files use the Periodic purchase accounts (or the other way round).
CREATE FUNCTION erp_private.stock_method_gaps() RETURNS TABLE(client_id uuid,project_id uuid,reason text,lines integer,first_date date) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH line AS MATERIALIZED (SELECT r.client_id,r.project_id,a.code,coalesce(nullif(r.normalized->>'date',''),b.period_start::text)::date AS at FROM erp_private.workbook_rows r JOIN erp_private.workbook_batches b USING(batch_id)
   JOIN erp_private.account_catalog a ON a.code=coalesce(r.account_code,btrim(r.normalized->>'tb_code')) AND a.route=1 AND a.status='Active' AND NOT a.is_legacy AND a.code NOT BETWEEN '50100' AND '50150'
   WHERE b.archived_at IS NULL AND NOT r.is_split_parent AND r.parent_row_id IS NULL AND r.dataset='Purchases' AND (r.account_code IS NULL OR r.review_details->'valuation_pending'='true'::jsonb) AND coalesce((r.review_details->>'auto_map_blocked')::boolean,false)=false),
 day AS (SELECT q.client_id,q.at,erp_private.stock_method_on(q.client_id,q.at) AS method FROM (SELECT DISTINCT l.client_id,l.at FROM line l) q),
 bad AS (SELECT l.client_id,l.project_id,l.at,CASE WHEN d.method IS NULL THEN 'No method set' ELSE 'Method does not fit the purchases' END AS reason FROM line l JOIN day d USING(client_id,at)
   WHERE NOT erp_private.client_holds_no_stock(l.client_id,l.at) AND (d.method IS NULL OR NOT erp_private.stock_account_fits(d.method,l.code)))
 SELECT b.client_id,(array_agg(b.project_id ORDER BY b.at DESC,b.project_id))[1],min(b.reason),count(*)::int,min(b.at) FROM bad b GROUP BY b.client_id
$$;
-- Managers do not hold rows in the task list, so the item sits in Client Setup Tasks with its Manager and due date, and the Manager is notified once.
CREATE FUNCTION erp_private.stock_method_tasks_run() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g record; who uuid; item uuid; n integer:=0;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stock-method-tasks',0));
 CREATE TEMP TABLE IF NOT EXISTS pg_temp.stock_gap(client_id uuid,project_id uuid,reason text,lines integer,first_date date) ON COMMIT DROP;
 TRUNCATE pg_temp.stock_gap;
 INSERT INTO pg_temp.stock_gap SELECT * FROM erp_private.stock_method_gaps();
 UPDATE erp_private.stock_method_tasks t SET done_at=now() WHERE t.done_at IS NULL AND NOT EXISTS(SELECT 1 FROM pg_temp.stock_gap x WHERE x.client_id=t.client_id);
 UPDATE erp_private.stock_method_tasks t SET reason=x.reason,lines=x.lines,first_date=x.first_date FROM pg_temp.stock_gap x WHERE x.client_id=t.client_id AND t.done_at IS NULL AND (t.reason,t.lines,t.first_date) IS DISTINCT FROM (x.reason,x.lines,x.first_date);
 FOR g IN SELECT x.*,c.company_name,c.owner_staff_id,p.handling_firm_id FROM pg_temp.stock_gap x JOIN erp_private.clients c USING(client_id) JOIN erp_private.projects p ON p.project_id=x.project_id
   WHERE c.deleted_at IS NULL AND p.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM erp_private.stock_method_tasks t WHERE t.client_id=x.client_id AND t.done_at IS NULL) ORDER BY c.company_name LOOP
  -- The client's own Manager, then one on the project, then the one with the fewest open items.
  SELECT s.staff_id INTO who FROM erp_private.staff_members s WHERE s.category_code='MANAGER' AND s.access_status='Active' AND s.deleted_at IS NULL
   AND EXISTS(SELECT 1 FROM erp_private.staff_firm_access f WHERE f.staff_id=s.staff_id AND f.firm_id=g.handling_firm_id AND f.deleted_at IS NULL)
   ORDER BY s.staff_id=g.owner_staff_id DESC,EXISTS(SELECT 1 FROM erp_private.project_assignments x WHERE x.project_id=g.project_id AND x.staff_id=s.staff_id AND x.deleted_at IS NULL) DESC,
    (SELECT count(*) FROM erp_private.stock_method_tasks t WHERE t.done_at IS NULL AND t.owner_id=s.staff_id),s.staff_id LIMIT 1;
  INSERT INTO erp_private.stock_method_tasks(client_id,owner_id,reason,lines,first_date,due_on) VALUES(g.client_id,who,g.reason,g.lines,g.first_date,(now() AT TIME ZONE 'Africa/Nairobi')::date+7) RETURNING item_id INTO item;
  IF who IS NOT NULL THEN
   INSERT INTO erp_private.notifications(recipient_id,message,event_key) VALUES(who,'Confirm the stock method of '||g.company_name||': '||g.lines||' stock purchase line(s) wait for it. Open Client Setup Tasks.','stock-method:'||item) ON CONFLICT(event_key) DO NOTHING;
  END IF;
  n:=n+1;
 END LOOP;
 RETURN n;
END $$;
SELECT cron.schedule('pcl-stock-method-tasks','35 21 * * *','select erp_private.stock_method_tasks_run();');

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['mapping_runs','mapping_run_lines','stock_method_tasks'] LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);EXECUTE format('GRANT SELECT ON erp_private.%I TO erp_api',t);
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
 END LOOP;
END $$;
CREATE POLICY mapping_runs_read ON erp_private.mapping_runs FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id));
CREATE POLICY mapping_run_lines_read ON erp_private.mapping_run_lines FOR SELECT TO erp_api USING(EXISTS(SELECT 1 FROM erp_private.mapping_runs r WHERE r.run_id=mapping_run_lines.run_id AND erp_private.project_allowed(r.project_id)));
CREATE POLICY stock_method_tasks_read ON erp_private.stock_method_tasks FOR SELECT TO erp_api USING(erp_private.client_allowed(client_id));
REVOKE ALL ON FUNCTION erp_private.stock_method_on(uuid,date),erp_private.stock_account_fits(text,text),erp_private.line_valuation_state(uuid,integer,text,jsonb,date),erp_private.valuation_source_guard(),erp_private.unmapped_balance(uuid,uuid),erp_private.mapping_run_start(uuid,uuid,uuid,text),erp_private.mapping_run_save(uuid,jsonb,boolean),erp_private.mapping_run_list(uuid,integer),erp_private.stock_method_gaps(),erp_private.stock_method_tasks_run() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.line_valuation_state(uuid,integer,text,jsonb,date),erp_private.mapping_run_start(uuid,uuid,uuid,text),erp_private.mapping_run_save(uuid,jsonb,boolean),erp_private.mapping_run_list(uuid,integer) TO erp_api;
