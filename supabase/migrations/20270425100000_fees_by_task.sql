-- Fees shared by task, and the productivity page.
-- Decision of 1 January 2027: a fee that was collected is shared by the approved share of each task, once the work is accepted and the client
-- has paid. Hours never change it. It is management information, not pay. Nothing here touches invoices, payments or timesheets.

-- Which budget line a task belongs to, when the name does not say so. The newest row counts; line_id NULL = the task has no part of the fee.
CREATE TABLE erp_private.task_fee_lines(
 choice_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,task_id uuid NOT NULL REFERENCES erp_private.tasks(task_id),line_id text,
 set_by uuid NOT NULL REFERENCES erp_private.staff_members,set_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX task_fee_lines_task_idx ON erp_private.task_fee_lines(task_id,choice_id DESC);CREATE INDEX task_fee_lines_by_idx ON erp_private.task_fee_lines(set_by);
-- Who did the task, in percent, when it was more than the person assigned. The newest row counts.
CREATE TABLE erp_private.task_fee_people(
 choice_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,task_id uuid NOT NULL REFERENCES erp_private.tasks(task_id),shares jsonb NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 1000),set_by uuid NOT NULL REFERENCES erp_private.staff_members,set_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX task_fee_people_task_idx ON erp_private.task_fee_people(task_id,choice_id DESC);CREATE INDEX task_fee_people_by_idx ON erp_private.task_fee_people(set_by);
-- Accepted, sent back for rework, and rework cleared. The newest row counts.
CREATE TABLE erp_private.task_fee_checks(
 check_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,task_id uuid NOT NULL REFERENCES erp_private.tasks(task_id),
 result text NOT NULL CHECK(result IN('Accepted','Rework','Cleared')),note text,checked_by uuid NOT NULL REFERENCES erp_private.staff_members,checked_at timestamptz NOT NULL DEFAULT now(),
 CHECK(result<>'Rework' OR length(btrim(coalesce(note,'')))>=10));
CREATE INDEX task_fee_checks_task_idx ON erp_private.task_fee_checks(task_id,check_id DESC);CREATE INDEX task_fee_checks_by_idx ON erp_private.task_fee_checks(checked_by);
-- What each person was credited. Nothing is changed or removed: a refund or a credit note adds a row that takes it back.
CREATE TABLE erp_private.fee_credits(
 credit_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,invoice_id uuid NOT NULL REFERENCES erp_private.invoices(invoice_id),project_id uuid NOT NULL REFERENCES erp_private.projects(project_id),
 task_id uuid NOT NULL REFERENCES erp_private.tasks(task_id),staff_id uuid NOT NULL REFERENCES erp_private.staff_members,amount numeric(16,2) NOT NULL CHECK(amount<>0),
 credited_on date NOT NULL DEFAULT (now() AT TIME ZONE 'Africa/Nairobi')::date,reason text NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX fee_credits_key_idx ON erp_private.fee_credits(invoice_id,project_id,task_id,staff_id);CREATE INDEX fee_credits_staff_idx ON erp_private.fee_credits(staff_id,credited_on);
CREATE INDEX fee_credits_project_idx ON erp_private.fee_credits(project_id,credited_on);CREATE INDEX fee_credits_task_idx ON erp_private.fee_credits(task_id);

CREATE FUNCTION erp_private.fee_record_kept() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'This record stays as it was written. Add a new one.' USING ERRCODE='23514'; END $$;
DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['task_fee_lines','task_fee_people','task_fee_checks','fee_credits'] LOOP
 EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);EXECUTE format('GRANT SELECT ON erp_private.%I TO erp_api',t);
 EXECUTE format('CREATE TRIGGER kept BEFORE UPDATE OR DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.fee_record_kept()',t);
END LOOP;END $$;
CREATE POLICY fee_lines_read ON erp_private.task_fee_lines FOR SELECT TO erp_api USING(erp_private.is_leader() AND erp_private.task_allowed(task_id));
CREATE POLICY fee_people_read ON erp_private.task_fee_people FOR SELECT TO erp_api USING(erp_private.is_leader() AND erp_private.task_allowed(task_id));
CREATE POLICY fee_checks_read ON erp_private.task_fee_checks FOR SELECT TO erp_api USING(erp_private.is_leader() AND erp_private.task_allowed(task_id));
CREATE POLICY fee_credits_read ON erp_private.fee_credits FOR SELECT TO erp_api USING(erp_private.is_leader() AND erp_private.project_allowed(project_id));

-- The budget version that applies on a date: the newest approved one that had started, or else the first.
CREATE FUNCTION erp_private.fee_plan(p_project uuid,p_on date) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT b.lines FROM erp_private.project_budget_plans b WHERE b.project_id=p_project AND b.status='Approved'
 ORDER BY (b.effective_from<=p_on) DESC,CASE WHEN b.effective_from<=p_on THEN b.effective_from-date '2000-01-01' ELSE date '2000-01-01'-b.effective_from END DESC,b.version DESC LIMIT 1
$$;

-- The line of a task: the one chosen, or the longest line name the task name starts with, or the only task line there is.
CREATE FUNCTION erp_private.fee_task_line(p_task uuid,p_name text,p_lines jsonb) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE c erp_private.task_fee_lines;found_line text;
BEGIN
 SELECT * INTO c FROM erp_private.task_fee_lines WHERE task_id=p_task ORDER BY choice_id DESC LIMIT 1;
 IF FOUND THEN RETURN (SELECT l->>'line_id' FROM jsonb_array_elements(p_lines) l WHERE l->>'kind'='Task' AND l->>'line_id'=c.line_id); END IF;
 SELECT l->>'line_id' INTO found_line FROM jsonb_array_elements(p_lines) l WHERE l->>'kind'='Task' AND starts_with(lower(btrim(p_name)),lower(btrim(l->>'label'))) ORDER BY length(l->>'label') DESC LIMIT 1;
 IF found_line IS NOT NULL THEN RETURN found_line; END IF;
 RETURN (SELECT min(l->>'line_id') FROM jsonb_array_elements(p_lines) l WHERE l->>'kind'='Task' HAVING count(*)=1);
END $$;

-- Where the acceptance of a task stands. Work that is closed through its review steps is accepted by that; a supporting task needs a check.
CREATE FUNCTION erp_private.fee_task_state(p_task uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN t.status<>'Completed' THEN 'Not finished' WHEN c.result='Rework' THEN 'Sent back'
  WHEN c.result IS NOT NULL OR (w.profile<>'Supporting task' AND w.closed_by IS NOT NULL) THEN 'Accepted' ELSE 'Waiting for acceptance' END
 FROM erp_private.tasks t LEFT JOIN erp_private.task_procedures w ON w.task_id=t.task_id
  LEFT JOIN LATERAL(SELECT x.result FROM erp_private.task_fee_checks x WHERE x.task_id=t.task_id ORDER BY x.check_id DESC LIMIT 1) c ON true WHERE t.task_id=p_task
$$;
-- Everyone with a part in a task: {staff_id, share}. Without a record it is the preparer, in full.
CREATE FUNCTION erp_private.fee_task_people(p_task uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT x.shares FROM erp_private.task_fee_people x WHERE x.task_id=p_task ORDER BY x.choice_id DESC LIMIT 1),
  (SELECT jsonb_build_array(jsonb_build_object('staff_id',coalesce(w.prepared_by,t.assigned_to),'share',100)) FROM erp_private.tasks t LEFT JOIN erp_private.task_procedures w ON w.task_id=t.task_id WHERE t.task_id=p_task AND coalesce(w.prepared_by,t.assigned_to) IS NOT NULL),'[]')
$$;

-- The fee on each posted invoice, by project and, where the line names one, by task. VAT, recovered costs and credited lines are left out.
-- collected = the part of it the client has paid in money. An advance counts once it is applied to an invoice; tax withheld is not money received.
CREATE FUNCTION erp_private.fee_invoiced() RETURNS TABLE(invoice_id uuid,invoice_date date,from_on date,to_on date,client_id uuid,firm_id uuid,project_id uuid,task_id uuid,invoiced numeric,collected numeric) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH cr AS(SELECT n.invoice_id,(l->>'line_no')::integer line_no,sum((l->>'net')::numeric) net,sum((l->>'vat')::numeric) vat FROM erp_private.invoice_credit_notes n CROSS JOIN LATERAL jsonb_array_elements(n.lines) l
   WHERE n.status='Issued' AND n.deleted_at IS NULL GROUP BY 1,2),
 pay AS(SELECT y.invoice_id,greatest(0,sum(y.amount)) paid FROM erp_private.payments y GROUP BY 1),
 li AS(SELECT i.invoice_id,i.invoice_date,i.client_id,i.firm_id,
   coalesce(i.recurring_period_start,i.service_from) from_on,
   CASE WHEN i.recurring_period_start IS NOT NULL THEN (i.recurring_period_start+CASE s.frequency WHEN 'Monthly' THEN interval '1 month' WHEN 'Quarterly' THEN interval '3 months' ELSE interval '1 year' END-interval '1 day')::date ELSE i.service_to END to_on,
   coalesce(nullif(x.l->>'project_id','')::uuid,i.project_id) project_id,nullif(x.l->>'task_id','')::uuid task_id,
   coalesce(x.l->>'line_type','Fee')<>'Disbursement' AND nullif(x.l->>'expense_id','') IS NULL fee,
   (x.l->>'net')::numeric-coalesce(cr.net,0) net,coalesce((x.l->>'vat')::numeric,0)-coalesce(cr.vat,0) vat
  FROM erp_private.invoices i LEFT JOIN erp_private.recurring_fee_schedules s ON s.fee_schedule_id=i.recurring_fee_schedule_id
   CROSS JOIN LATERAL jsonb_array_elements(i.lines) WITH ORDINALITY x(l,n) LEFT JOIN cr ON cr.invoice_id=i.invoice_id AND cr.line_no=x.n-1
  WHERE i.status='Posted' AND i.deleted_at IS NULL),
 tot AS(SELECT li.invoice_id,sum(net+vat) due FROM li GROUP BY 1),
 g AS(SELECT li.invoice_id,li.invoice_date,li.from_on,li.to_on,li.client_id,li.firm_id,li.project_id,li.task_id,sum(li.net) net FROM li WHERE li.fee AND li.project_id IS NOT NULL GROUP BY 1,2,3,4,5,6,7,8)
 SELECT g.invoice_id,g.invoice_date,g.from_on,g.to_on,g.client_id,g.firm_id,g.project_id,g.task_id,g.net,
  CASE WHEN tot.due>0 THEN g.net*least(coalesce(pay.paid,0),tot.due)/tot.due ELSE 0 END
 FROM g JOIN tot USING(invoice_id) LEFT JOIN pay USING(invoice_id) WHERE g.net>0
$$;

-- Each invoice fee down to the person, for projects with an approved budget.
-- A line's share is split equally over its tasks of the invoice's period; an invoice without a period takes the tasks begun by its date.
CREATE FUNCTION erp_private.fee_positions() RETURNS TABLE(invoice_id uuid,invoice_date date,client_id uuid,firm_id uuid,project_id uuid,line_id text,task_id uuid,staff_id uuid,invoiced numeric,collected numeric,state text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH g AS MATERIALIZED(SELECT f.*,erp_private.fee_plan(f.project_id,f.invoice_date) lines FROM erp_private.fee_invoiced() f
   WHERE EXISTS(SELECT 1 FROM erp_private.project_budget_plans b WHERE b.project_id=f.project_id AND b.status='Approved')),
 pl AS MATERIALIZED(SELECT DISTINCT project_id,lines FROM g),
 tk AS MATERIALIZED(SELECT pl.project_id,pl.lines,t.task_id,erp_private.fee_task_line(t.task_id,t.task_name,pl.lines) line_id,t.period_start,coalesce(t.period_start,(t.due_at AT TIME ZONE 'Africa/Nairobi')::date,t.created_at::date) placed
   FROM pl JOIN erp_private.tasks t ON t.project_id=pl.project_id WHERE t.deleted_at IS NULL AND t.status<>'Cancelled'),
 ln AS(SELECT g.*,l->>'line_id' line_id,(l->>'share')::numeric share FROM g CROSS JOIN LATERAL jsonb_array_elements(g.lines) l WHERE g.task_id IS NULL AND l->>'kind'='Task' AND (l->>'share')::numeric>0),
 cand AS(SELECT ln.invoice_id,ln.project_id,ln.line_id,tk.task_id,ln.from_on IS NULL no_period,
   CASE WHEN ln.from_on IS NULL THEN tk.period_start IS NULL OR tk.period_start<=ln.invoice_date ELSE tk.placed BETWEEN ln.from_on AND ln.to_on END fits
   FROM ln JOIN tk ON tk.project_id=ln.project_id AND tk.lines=ln.lines AND tk.line_id=ln.line_id),
 pick AS(SELECT c.*,bool_or(fits) OVER w any_fits FROM cand c WINDOW w AS(PARTITION BY invoice_id,project_id,line_id)),
 chosen AS(SELECT p.invoice_id,p.project_id,p.line_id,p.task_id,count(*) OVER(PARTITION BY p.invoice_id,p.project_id,p.line_id) n FROM pick p WHERE p.fits OR (p.no_period AND NOT p.any_fits)),
 per_task AS(
  SELECT g.invoice_id,g.invoice_date,g.client_id,g.firm_id,g.project_id,NULL::text line_id,g.task_id,g.invoiced,g.collected FROM g WHERE g.task_id IS NOT NULL
  UNION ALL SELECT ln.invoice_id,ln.invoice_date,ln.client_id,ln.firm_id,ln.project_id,ln.line_id,c.task_id,ln.invoiced*ln.share/(100*coalesce(c.n,1)),ln.collected*ln.share/(100*coalesce(c.n,1))
   FROM ln LEFT JOIN chosen c ON c.invoice_id=ln.invoice_id AND c.project_id=ln.project_id AND c.line_id=ln.line_id),
 per AS(SELECT p.invoice_id,p.invoice_date,p.client_id,p.firm_id,p.project_id,min(p.line_id) line_id,p.task_id,sum(p.invoiced) invoiced,sum(p.collected) collected FROM per_task p GROUP BY p.invoice_id,p.invoice_date,p.client_id,p.firm_id,p.project_id,p.task_id,CASE WHEN p.task_id IS NULL THEN p.line_id END)
 SELECT per.invoice_id,per.invoice_date,per.client_id,per.firm_id,per.project_id,per.line_id,per.task_id,(w.s->>'staff_id')::uuid,
  per.invoiced*coalesce((w.s->>'share')::numeric,100)/100,per.collected*coalesce((w.s->>'share')::numeric,100)/100,
  CASE WHEN per.task_id IS NULL THEN 'No task' WHEN w.s IS NULL THEN 'Nobody named' ELSE erp_private.fee_task_state(per.task_id) END
 FROM per LEFT JOIN LATERAL jsonb_array_elements(erp_private.fee_task_people(per.task_id)) w(s) ON per.task_id IS NOT NULL
$$;

-- Brings the credits up to date. It only adds the difference, so running it twice adds nothing. Rounded down, so credits never pass the money collected.
CREATE FUNCTION erp_private.fee_credit_sync() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n integer;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('erp_private.fee_credit_sync'));
 WITH due AS(SELECT p.invoice_id,p.project_id,p.task_id,p.staff_id,trunc(round(sum(p.collected),6),2) amount FROM erp_private.fee_positions() p WHERE p.state='Accepted' GROUP BY 1,2,3,4),
 had AS(SELECT c.invoice_id,c.project_id,c.task_id,c.staff_id,sum(c.amount) amount FROM erp_private.fee_credits c GROUP BY 1,2,3,4)
 INSERT INTO erp_private.fee_credits(invoice_id,project_id,task_id,staff_id,amount,reason)
 SELECT invoice_id,project_id,task_id,staff_id,coalesce(due.amount,0)-coalesce(had.amount,0),
  CASE WHEN coalesce(due.amount,0)>coalesce(had.amount,0) THEN 'Work accepted and fee collected' ELSE 'Taken back: refund, credit note, rework or a changed share' END
 FROM due FULL JOIN had USING(invoice_id,project_id,task_id,staff_id) WHERE coalesce(due.amount,0)<>coalesce(had.amount,0);
 GET DIAGNOSTICS n=ROW_COUNT;RETURN n;
END $$;

-- ---- What a Manager or Partner records on a task ------------------------------------------------------------------------------------
CREATE FUNCTION erp_private.fee_task_leader(p_task uuid,p_people jsonb DEFAULT NULL) RETURNS erp_private.tasks LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t erp_private.tasks;me uuid:=(erp_private.actor()).staff_id;
BEGIN
 IF NOT erp_private.is_leader() THEN RAISE EXCEPTION 'A Manager or Partner records this' USING ERRCODE='42501'; END IF;
 SELECT * INTO t FROM erp_private.tasks WHERE task_id=p_task AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND OR NOT erp_private.project_allowed(t.project_id) THEN RAISE EXCEPTION 'This task is not available to you' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM erp_private.project_budget_plans b WHERE b.project_id=t.project_id AND b.status='Approved') THEN RAISE EXCEPTION 'The project needs an approved budget first' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(erp_private.fee_task_people(p_task)||coalesce(p_people,'[]')) s WHERE s->>'staff_id'=me::text) AND NOT erp_private.sole_practice_project(t.project_id) THEN
  RAISE EXCEPTION 'You have a share in this task. A different Manager or Partner records this.' USING ERRCODE='42501'; END IF;
 RETURN t;
END $$;
CREATE FUNCTION erp_private.fee_task_check(p_task uuid,p_result text,p_note text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE st text;note text:=nullif(btrim(coalesce(p_note,'')),'');
BEGIN
 PERFORM erp_private.fee_task_leader(p_task);st:=erp_private.fee_task_state(p_task);
 IF p_result NOT IN('Accepted','Rework','Cleared') THEN RAISE EXCEPTION 'Choose what you decided' USING ERRCODE='22023'; END IF;
 IF st='Not finished' THEN RAISE EXCEPTION 'The task is not finished yet' USING ERRCODE='23514'; END IF;
 IF p_result='Accepted' AND st<>'Waiting for acceptance' OR p_result='Cleared' AND st<>'Sent back' OR p_result='Rework' AND st='Sent back' THEN RAISE EXCEPTION 'This task was already decided. Refresh the page.' USING ERRCODE='23514'; END IF;
 IF p_result='Rework' AND coalesce(length(note),0)<10 THEN RAISE EXCEPTION 'Say what must be redone in at least 10 characters' USING ERRCODE='22023'; END IF;
 INSERT INTO erp_private.task_fee_checks(task_id,result,note,checked_by) VALUES(p_task,p_result,note,(erp_private.actor()).staff_id);
 RETURN erp_private.fee_task_state(p_task);
END $$;
CREATE FUNCTION erp_private.fee_task_line_set(p_task uuid,p_line text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t erp_private.tasks;
BEGIN
 t:=erp_private.fee_task_leader(p_task);
 IF p_line IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.project_budget_plans b CROSS JOIN LATERAL jsonb_array_elements(b.lines) l WHERE b.project_id=t.project_id AND b.status='Approved' AND l->>'kind'='Task' AND l->>'line_id'=p_line) THEN
  RAISE EXCEPTION 'Choose a task line of the approved budget' USING ERRCODE='22023'; END IF;
 INSERT INTO erp_private.task_fee_lines(task_id,line_id,set_by) VALUES(p_task,p_line,(erp_private.actor()).staff_id);
END $$;
CREATE FUNCTION erp_private.fee_task_people_set(p_task uuid,p_shares jsonb,p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n integer;total numeric;
BEGIN
 IF jsonb_typeof(p_shares) IS DISTINCT FROM 'array' OR jsonb_array_length(p_shares) NOT BETWEEN 1 AND 10 THEN RAISE EXCEPTION 'Name one to ten people' USING ERRCODE='22023'; END IF;
 PERFORM erp_private.fee_task_leader(p_task,p_shares);
 SELECT count(DISTINCT s->>'staff_id'),sum((s->>'share')::numeric) INTO n,total FROM jsonb_array_elements(p_shares) s WHERE (s->>'share')::numeric>0;
 IF n<>jsonb_array_length(p_shares) THEN RAISE EXCEPTION 'Name each person once, with a share above zero' USING ERRCODE='22023'; END IF;
 IF total<>100 THEN RAISE EXCEPTION '%',format('The shares add up to %s%%. They must total 100%%.',trim_scale(total)) USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_shares) s WHERE NOT EXISTS(SELECT 1 FROM erp_private.staff_members m WHERE m.staff_id=(s->>'staff_id')::uuid AND m.deleted_at IS NULL)) THEN RAISE EXCEPTION 'Choose people from the staff list' USING ERRCODE='22023'; END IF;
 IF length(btrim(coalesce(p_reason,'')))<10 THEN RAISE EXCEPTION 'Say what each person did in at least 10 characters' USING ERRCODE='22023'; END IF;
 INSERT INTO erp_private.task_fee_people(task_id,shares,reason,set_by) VALUES(p_task,(SELECT jsonb_agg(jsonb_build_object('staff_id',s->>'staff_id','share',(s->>'share')::numeric)) FROM jsonb_array_elements(p_shares) s),btrim(p_reason),(erp_private.actor()).staff_id);
END $$;

-- ---- The page ------------------------------------------------------------------------------------------------------------------------
-- A Partner sees the firms; a Manager the clients they oversee. Only a Partner sees what a person's time cost.
CREATE FUNCTION erp_private.productivity_page(p_from date,p_to date,p_firm uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a record;partner boolean;today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;res jsonb;
BEGIN
 a:=erp_private.actor();
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER') THEN RAISE EXCEPTION 'Managers and Partners only' USING ERRCODE='42501'; END IF;
 IF p_from IS NULL OR p_to IS NULL OR p_to<p_from OR p_to-p_from>400 THEN RAISE EXCEPTION 'Choose a period of up to a year' USING ERRCODE='22023'; END IF;
 partner:=a.category_code='PARTNER';
 WITH pr AS MATERIALIZED(SELECT p.project_id,p.project_name,p.client_id,p.handling_firm_id firm_id,c.company_name client,f.firm_code,EXISTS(SELECT 1 FROM erp_private.project_budget_plans b WHERE b.project_id=p.project_id AND b.status='Approved') planned
   FROM erp_private.projects p JOIN erp_private.oversight_clients(a.staff_id,a.category_code) o ON o.client_id=p.client_id JOIN erp_private.clients c ON c.client_id=p.client_id JOIN erp_private.firms f ON f.firm_id=p.handling_firm_id
   WHERE p.deleted_at IS NULL AND (p_firm IS NULL OR p.handling_firm_id=p_firm)),
 pos AS MATERIALIZED(SELECT x.* FROM erp_private.fee_positions() x JOIN pr USING(project_id)),
 cr AS MATERIALIZED(SELECT c.* FROM erp_private.fee_credits c JOIN pr USING(project_id)),
 -- Finished work. A supporting task without a budget line to answer for is counted once it is completed.
 done AS MATERIALIZED(SELECT t.task_id,t.project_id,coalesce(w.prepared_by,t.assigned_to) staff_id,coalesce(t.filing_date,(coalesce(w.closed_at,t.updated_at) AT TIME ZONE 'Africa/Nairobi')::date) finished,(t.due_at AT TIME ZONE 'Africa/Nairobi')::date due,
   CASE WHEN pr.planned THEN erp_private.fee_task_state(t.task_id) ELSE 'Accepted' END state,
   EXISTS(SELECT 1 FROM erp_private.procedure_events e WHERE e.task_id=t.task_id AND e.action='return') OR EXISTS(SELECT 1 FROM erp_private.task_fee_checks k WHERE k.task_id=t.task_id AND k.result='Rework') redone,x.expected_hours
   FROM erp_private.tasks t JOIN pr USING(project_id) LEFT JOIN erp_private.task_procedures w ON w.task_id=t.task_id LEFT JOIN erp_private.task_expected_hours x ON x.task_id=t.task_id
   WHERE t.deleted_at IS NULL AND t.status='Completed' AND coalesce(t.filing_date,(coalesce(w.closed_at,t.updated_at) AT TIME ZONE 'Africa/Nairobi')::date) BETWEEN p_from AND p_to),
 ts AS MATERIALIZED(SELECT t.*,pr.project_id IS NOT NULL mine,r.cost_rate FROM erp_private.timesheets t LEFT JOIN pr ON pr.project_id=t.project_id
   LEFT JOIN LATERAL(SELECT x.cost_rate FROM erp_private.staff_rates x WHERE x.staff_id=t.staff_id AND t.work_date BETWEEN x.effective_from AND x.effective_to ORDER BY x.effective_from DESC LIMIT 1) r ON true
   WHERE t.deleted_at IS NULL AND t.status<>'Rejected' AND t.work_date BETWEEN p_from AND p_to),
 redo AS(SELECT k.task_id,(k.checked_at AT TIME ZONE 'Africa/Nairobi')::date from_on,coalesce((SELECT (n.checked_at AT TIME ZONE 'Africa/Nairobi')::date FROM erp_private.task_fee_checks n WHERE n.task_id=k.task_id AND n.check_id>k.check_id ORDER BY n.check_id LIMIT 1),today) to_on FROM erp_private.task_fee_checks k WHERE k.result='Rework'),
 who AS(SELECT staff_id FROM done WHERE staff_id IS NOT NULL UNION SELECT staff_id FROM ts WHERE mine UNION SELECT staff_id FROM cr WHERE credited_on BETWEEN p_from AND p_to UNION SELECT staff_id FROM pos WHERE staff_id IS NOT NULL),
 people AS(SELECT who.staff_id,erp_private.staff_label(who.staff_id) name,d.*,h.*,
   CASE WHEN partner OR erp_private.manages(who.staff_id) THEN (SELECT round(coalesce(sum(greatest(0,extract(epoch FROM t.clock_out-t.clock_in)/3600-t.break_minutes/60.0)),0)::numeric,2) FROM erp_private.attendance t WHERE t.staff_id=who.staff_id AND t.deleted_at IS NULL AND t.clock_out IS NOT NULL AND t.work_date BETWEEN p_from AND p_to) END attended,
   CASE WHEN partner OR erp_private.manages(who.staff_id) THEN (SELECT round(coalesce(sum(t.hours),0),2) FROM ts t WHERE t.staff_id=who.staff_id) END all_hours,
   CASE WHEN partner OR erp_private.manages(who.staff_id) THEN (SELECT count(DISTINCT g::date) FROM erp_private.leave_requests l CROSS JOIN LATERAL generate_series(greatest(l.starts_on,p_from)::timestamp,least(l.ends_on,p_to)::timestamp,interval '1 day') g
     WHERE l.staff_id=who.staff_id AND l.status='Approved' AND l.deleted_at IS NULL AND extract(isodow FROM g)<6 AND NOT EXISTS(SELECT 1 FROM erp_private.public_holidays y WHERE y.holiday_date=g::date)) END leave_days,
   (SELECT coalesce(sum(c.amount),0) FROM cr c WHERE c.staff_id=who.staff_id AND c.credited_on BETWEEN p_from AND p_to) credited,
   (SELECT trunc(round(coalesce(sum(x.collected),0),6),2) FROM pos x WHERE x.staff_id=who.staff_id AND x.state<>'Accepted') waiting
  FROM who
   CROSS JOIN LATERAL(SELECT count(*) FILTER(WHERE state='Accepted') accepted,count(*) FILTER(WHERE state='Accepted' AND due IS NOT NULL) dated,count(*) FILTER(WHERE state='Accepted' AND finished<=due) on_time,count(*) FILTER(WHERE state='Accepted' AND NOT redone) first_pass,
     count(*) FILTER(WHERE state='Sent back') sent_back,sum(expected_hours) FILTER(WHERE state='Accepted') expected FROM done x WHERE x.staff_id=who.staff_id) d
   CROSS JOIN LATERAL(SELECT coalesce(sum(hours),0) hours,coalesce(sum(hours) FILTER(WHERE status='Approved'),0) approved,coalesce(sum(hours) FILTER(WHERE billable),0) billable,coalesce(sum(hours) FILTER(WHERE NOT billable),0) non_billable,
     coalesce(sum(hours) FILTER(WHERE EXISTS(SELECT 1 FROM redo r WHERE r.task_id=x.task_id AND x.work_date BETWEEN r.from_on AND r.to_on)),0) rework,CASE WHEN partner THEN round(coalesce(sum(hours*cost_rate) FILTER(WHERE status='Approved'),0),2) END cost FROM ts x WHERE x.staff_id=who.staff_id AND x.mine) h),
 fees AS(SELECT f.project_id,sum(f.invoiced) invoiced,sum(f.collected) collected FROM erp_private.fee_invoiced() f JOIN pr USING(project_id) WHERE f.invoice_date BETWEEN p_from AND p_to GROUP BY 1),
 shared AS(SELECT x.project_id,sum(x.invoiced) FILTER(WHERE x.state='Accepted') accepted_value,sum(x.collected) FILTER(WHERE x.state='Accepted') credited,sum(x.collected) FILTER(WHERE x.state<>'Accepted') waiting FROM pos x WHERE x.invoice_date BETWEEN p_from AND p_to GROUP BY 1),
 cost AS(SELECT x.project_id,sum(x.hours) hours,sum(x.hours*x.cost_rate) FILTER(WHERE x.status='Approved') cost,coalesce(sum(x.hours) FILTER(WHERE x.status='Approved' AND x.cost_rate IS NULL),0) no_rate FROM ts x WHERE x.mine GROUP BY 1),
 finished AS(SELECT x.project_id,count(*) FILTER(WHERE x.state='Accepted') tasks FROM done x GROUP BY 1),
 projects AS(SELECT pr.project_id,pr.project_name,pr.client_id,pr.client,pr.firm_id,pr.firm_code,pr.planned,coalesce(n.tasks,0) tasks,round(coalesce(f.invoiced,0),2) invoiced,round(coalesce(f.collected,0),2) collected,
   CASE WHEN pr.planned THEN round(coalesce(s.accepted_value,0),2) END accepted_value,CASE WHEN pr.planned THEN trunc(round(coalesce(s.credited,0),6),2) END credited,CASE WHEN pr.planned THEN round(coalesce(s.waiting,0),2) END waiting,
   coalesce(c.hours,0) hours,round(coalesce(c.cost,0),2) cost,coalesce(c.no_rate,0) no_rate
   FROM pr LEFT JOIN fees f USING(project_id) LEFT JOIN shared s USING(project_id) LEFT JOIN cost c USING(project_id) LEFT JOIN finished n USING(project_id) WHERE f.project_id IS NOT NULL OR c.project_id IS NOT NULL OR n.tasks>0),
 months AS(SELECT to_char(m,'YYYY-MM') AS month,(SELECT count(*) FROM done x WHERE x.state='Accepted' AND date_trunc('month',x.finished)=m) tasks,(SELECT coalesce(sum(x.hours),0) FROM ts x WHERE x.mine AND date_trunc('month',x.work_date)=m) hours,
   (SELECT coalesce(sum(c.amount),0) FROM cr c WHERE date_trunc('month',c.credited_on)=m AND c.credited_on BETWEEN p_from AND p_to) credited FROM generate_series(date_trunc('month',p_from::timestamp),p_to::timestamp,interval '1 month') m),
 -- What needs a Manager or Partner before the fee can be shared.
 open_tasks AS(SELECT t.task_id,t.task_name,pr.project_name,pr.client,t.status,erp_private.fee_task_state(t.task_id) state,erp_private.staff_label(coalesce(w.prepared_by,t.assigned_to)) who_name,
   erp_private.fee_task_line(t.task_id,t.task_name,erp_private.fee_plan(pr.project_id,today)) line_id,(SELECT true FROM erp_private.task_fee_lines z WHERE z.task_id=t.task_id LIMIT 1) line_chosen,
   coalesce((SELECT sum(x.collected) FROM pos x WHERE x.task_id=t.task_id),0) collected
   FROM pr JOIN erp_private.tasks t USING(project_id) LEFT JOIN erp_private.task_procedures w ON w.task_id=t.task_id WHERE pr.planned AND t.deleted_at IS NULL AND t.status<>'Cancelled'),
 todo AS(SELECT o.*,CASE WHEN o.line_id IS NULL THEN 'Which part of the fee?' ELSE o.state END need FROM open_tasks o WHERE o.line_id IS NULL AND o.line_chosen IS NULL OR o.line_id IS NOT NULL AND o.state IN('Waiting for acceptance','Sent back')),
 no_task AS(SELECT x.project_id,pr.project_name,pr.client,coalesce((SELECT l->>'label' FROM jsonb_array_elements(erp_private.fee_plan(x.project_id,x.invoice_date)) l WHERE l->>'line_id'=x.line_id),'') label,x.state,round(sum(x.collected),2) collected FROM pos x JOIN pr USING(project_id) WHERE x.state IN('No task','Nobody named') AND x.collected>0 GROUP BY 1,2,3,4,5)
 SELECT jsonb_build_object('from',p_from,'to',p_to,'partner',partner,
  'people',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.name),'[]') FROM people p),
  'projects',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.client,p.project_name),'[]') FROM projects p),
  'months',(SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.month),'[]') FROM months m),
  'todo',(SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (SELECT * FROM todo ORDER BY collected DESC,client,task_name LIMIT 200) q),'todo_count',(SELECT count(*) FROM todo),
  'no_task',(SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.client),'[]') FROM no_task q)) INTO res;
 RETURN res;
END $$;

CREATE FUNCTION erp_private.fee_task_detail(p_task uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE t erp_private.tasks;me uuid:=(erp_private.actor()).staff_id;plan jsonb;ppl jsonb;
BEGIN
 SELECT * INTO t FROM erp_private.tasks WHERE task_id=p_task AND deleted_at IS NULL;
 IF NOT FOUND OR NOT erp_private.is_leader() OR NOT erp_private.project_allowed(t.project_id) THEN RAISE EXCEPTION 'This task is not available to you' USING ERRCODE='42501'; END IF;
 plan:=erp_private.fee_plan(t.project_id,(now() AT TIME ZONE 'Africa/Nairobi')::date);ppl:=erp_private.fee_task_people(p_task);
 RETURN jsonb_build_object('task_id',t.task_id,'task_name',t.task_name,'project_name',(SELECT project_name FROM erp_private.projects WHERE project_id=t.project_id),'status',t.status,'state',erp_private.fee_task_state(p_task),
  'lines',(SELECT coalesce(jsonb_agg(jsonb_build_object('line_id',l->>'line_id','label',l->>'label','share',(l->>'share')::numeric)),'[]') FROM jsonb_array_elements(plan) l WHERE l->>'kind'='Task'),
  'line_id',erp_private.fee_task_line(t.task_id,t.task_name,plan),'line_chosen',EXISTS(SELECT 1 FROM erp_private.task_fee_lines WHERE task_id=p_task),
  'people',(SELECT coalesce(jsonb_agg(s||jsonb_build_object('name',erp_private.staff_label((s->>'staff_id')::uuid))),'[]') FROM jsonb_array_elements(ppl) s),'people_recorded',EXISTS(SELECT 1 FROM erp_private.task_fee_people WHERE task_id=p_task),
  'team',(SELECT coalesce(jsonb_agg(jsonb_build_object('staff_id',q.staff_id,'name',erp_private.staff_label(q.staff_id)) ORDER BY erp_private.staff_label(q.staff_id)),'[]') FROM (SELECT x.staff_id FROM erp_private.project_assignments x WHERE x.project_id=t.project_id AND x.deleted_at IS NULL UNION SELECT (s->>'staff_id')::uuid FROM jsonb_array_elements(ppl) s UNION SELECT h.staff_id FROM erp_private.timesheets h WHERE h.task_id=p_task) q),
  'mine',EXISTS(SELECT 1 FROM jsonb_array_elements(ppl) s WHERE s->>'staff_id'=me::text) AND NOT erp_private.sole_practice_project(t.project_id),
  'amounts',(SELECT coalesce(jsonb_agg(jsonb_build_object('invoice',i.invoice_number,'name',erp_private.staff_label(x.staff_id),'invoiced',round(x.invoiced,2),'collected',round(x.collected,2),'credited',coalesce((SELECT sum(c.amount) FROM erp_private.fee_credits c WHERE c.invoice_id=x.invoice_id AND c.task_id=x.task_id AND c.staff_id=x.staff_id),0)) ORDER BY i.invoice_date,i.invoice_number),'[]') FROM erp_private.fee_positions() x JOIN erp_private.invoices i USING(invoice_id) WHERE x.task_id=p_task),
  'history',(SELECT coalesce(jsonb_agg(jsonb_build_object('at',q.at,'who',erp_private.staff_label(q.who),'text',q.words) ORDER BY q.at DESC),'[]') FROM (
   SELECT checked_at at,checked_by who,CASE result WHEN 'Rework' THEN 'Sent back' WHEN 'Cleared' THEN 'Rework accepted' ELSE result END||coalesce(': '||note,'') words FROM erp_private.task_fee_checks WHERE task_id=p_task
   UNION ALL SELECT set_at,set_by,'Shares recorded: '||(SELECT string_agg(erp_private.staff_label((s->>'staff_id')::uuid)||' '||(s->>'share')||'%',', ') FROM jsonb_array_elements(shares) s)||'. '||reason FROM erp_private.task_fee_people WHERE task_id=p_task
   UNION ALL SELECT set_at,set_by,CASE WHEN line_id IS NULL THEN 'Marked as having no part of the fee' ELSE 'Part of the fee chosen' END FROM erp_private.task_fee_lines WHERE task_id=p_task) q));
END $$;

REVOKE ALL ON FUNCTION erp_private.fee_record_kept(),erp_private.fee_plan(uuid,date),erp_private.fee_task_line(uuid,text,jsonb),erp_private.fee_task_state(uuid),erp_private.fee_task_people(uuid),erp_private.fee_invoiced(),erp_private.fee_positions(),erp_private.fee_credit_sync(),
 erp_private.fee_task_leader(uuid,jsonb),erp_private.fee_task_check(uuid,text,text),erp_private.fee_task_line_set(uuid,text),erp_private.fee_task_people_set(uuid,jsonb,text),erp_private.productivity_page(date,date,uuid),erp_private.fee_task_detail(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.fee_credit_sync(),erp_private.fee_task_check(uuid,text,text),erp_private.fee_task_line_set(uuid,text),erp_private.fee_task_people_set(uuid,jsonb,text),erp_private.productivity_page(date,date,uuid),erp_private.fee_task_detail(uuid) TO erp_api;
SELECT cron.schedule('pcl-fee-credits','25 21 * * *','select erp_private.fee_credit_sync();');
