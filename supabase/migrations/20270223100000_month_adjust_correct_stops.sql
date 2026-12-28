-- Monthly work, changes 6, 7 and 8. (6) Adjustment plans: accruals, prepayments, loan interest and similar entries typed once and drafted by Nexus every month,
-- with the reversal on the first day of the next month. (7) Line corrections: one imported line is corrected on screen with a reason and another person's approval;
-- the file's own values and the values before are kept. (8) High-risk items: a month-end close is not approved until a Manager or Partner has written a reason for
-- each one. Nothing here posts a journal or stops a return from being filed.

-- 6. Adjustment plans. The plan belongs to the client, because the next year's ledger can sit in another project.
CREATE TABLE erp_private.adjustment_plans(
 plan_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),client_id uuid NOT NULL REFERENCES erp_private.clients,project_id uuid NOT NULL REFERENCES erp_private.projects,
 template text NOT NULL CHECK(template IN('Accrued expense','Prepayment','Loan interest','Accrued income','Deferred income','Provision','Other')),
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 3 AND 200),
 debit_account text NOT NULL REFERENCES erp_private.account_catalog,credit_account text NOT NULL REFERENCES erp_private.account_catalog,
 amount numeric(18,2) NOT NULL CHECK(amount>0),yearly_rate numeric(7,4) CHECK(yearly_rate>0 AND yearly_rate<=200),
 first_month date NOT NULL CHECK(extract(day FROM first_month)=1),last_month date CHECK(last_month>=first_month AND extract(day FROM last_month)=1),
 reverse_next_month boolean NOT NULL DEFAULT false,evidence text NOT NULL CHECK(length(btrim(evidence)) BETWEEN 10 AND 2000),
 status text NOT NULL DEFAULT 'Active' CHECK(status IN('Active','Stopped')),stop_reason text,
 created_by uuid NOT NULL REFERENCES erp_private.staff_members,updated_by uuid NOT NULL REFERENCES erp_private.staff_members,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1,
 CHECK(debit_account<>credit_account),CHECK((template='Loan interest')=(yearly_rate IS NOT NULL)),
 -- The total of a prepayment or deferred income is spread over its months, so it needs a last month and never reverses.
 CHECK(template NOT IN('Prepayment','Deferred income') OR (last_month IS NOT NULL AND NOT reverse_next_month)),
 CHECK(status='Active' OR length(btrim(coalesce(stop_reason,'')))>=10));
CREATE UNIQUE INDEX adjustment_plan_once ON erp_private.adjustment_plans(client_id,template,lower(btrim(title)),first_month) WHERE status='Active';
CREATE INDEX adjustment_plan_project_idx ON erp_private.adjustment_plans(project_id);
CREATE INDEX adjustment_plan_debit_idx ON erp_private.adjustment_plans(debit_account);
CREATE INDEX adjustment_plan_credit_idx ON erp_private.adjustment_plans(credit_account);
CREATE INDEX adjustment_plan_created_idx ON erp_private.adjustment_plans(created_by);
CREATE INDEX adjustment_plan_updated_idx ON erp_private.adjustment_plans(updated_by);
CREATE FUNCTION erp_private.adjustment_plan_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor();
BEGIN
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER','SUPERVISOR','ASSISTANT') THEN RAISE EXCEPTION 'Accounting staff prepare the adjustments.' USING ERRCODE='42501'; END IF;
 NEW.updated_by:=a.staff_id;
 IF TG_OP='INSERT' THEN
  NEW.created_by:=a.staff_id;NEW.status:='Active';NEW.stop_reason:=NULL;
  IF NEW.client_id IS DISTINCT FROM (SELECT client_id FROM erp_private.projects WHERE project_id=NEW.project_id AND deleted_at IS NULL) THEN RAISE EXCEPTION 'The adjustment belongs to another client.' USING ERRCODE='23514'; END IF;
 ELSIF OLD.status='Stopped' THEN RAISE EXCEPTION 'A stopped adjustment is history. Add a new one.' USING ERRCODE='23514';
 ELSIF (NEW.plan_id,NEW.client_id,NEW.project_id,NEW.template,NEW.first_month,NEW.created_by,NEW.created_at) IS DISTINCT FROM (OLD.plan_id,OLD.client_id,OLD.project_id,OLD.template,OLD.first_month,OLD.created_by,OLD.created_at) THEN
  RAISE EXCEPTION 'The kind and first month of an adjustment do not change. Stop this one and add another.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER plan_guard BEFORE INSERT OR UPDATE ON erp_private.adjustment_plans FOR EACH ROW EXECUTE FUNCTION erp_private.adjustment_plan_guard();
CREATE TRIGGER revision BEFORE UPDATE ON erp_private.adjustment_plans FOR EACH ROW EXECUTE FUNCTION erp_private.touch_revision();

-- Which months of the client's plans already have a journal. source_key is plan:month:entry or plan:month:reversal.
CREATE FUNCTION erp_private.adjustment_plan_entries(p_project uuid) RETURNS TABLE(plan_id uuid,month text,part text,journal_id uuid,reference text,status text,reversed boolean,total numeric,lines jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT split_part(s.source_key,':',1)::uuid,split_part(s.source_key,':',2),split_part(s.source_key,':',3),j.journal_id,j.reference,j.status,
  EXISTS(SELECT 1 FROM erp_private.ledger_journals x WHERE x.reversal_of=j.journal_id AND x.status='Posted'),(SELECT coalesce(sum(l.debit),0) FROM erp_private.ledger_lines l WHERE l.journal_id=j.journal_id),
  (SELECT jsonb_agg(jsonb_build_object('account_code',l.account_code,'debit',l.debit,'credit',l.credit,'activity_id',l.activity_id) ORDER BY l.line_no) FROM erp_private.ledger_lines l WHERE l.journal_id=j.journal_id AND l.debit+l.credit>0)
 FROM erp_private.ledger_sources s JOIN erp_private.ledger_journals j USING(journal_id) JOIN erp_private.projects p ON p.project_id=s.project_id
 WHERE s.source_kind='Adjustment plan' AND erp_private.project_allowed(p_project) AND p.client_id=(SELECT client_id FROM erp_private.projects WHERE project_id=p_project)
$$;

-- 7. Line corrections.
CREATE TABLE erp_private.line_corrections(
 correction_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),client_id uuid NOT NULL REFERENCES erp_private.clients,project_id uuid NOT NULL REFERENCES erp_private.projects,
 row_id uuid NOT NULL REFERENCES erp_private.workbook_rows,
 before_values jsonb NOT NULL CHECK(jsonb_typeof(before_values)='object'),after_values jsonb NOT NULL CHECK(jsonb_typeof(after_values)='object' AND after_values<>'{}'::jsonb),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 1000),
 status text NOT NULL DEFAULT 'Waiting' CHECK(status IN('Waiting','Approved','Refused','Withdrawn')),
 requested_by uuid NOT NULL REFERENCES erp_private.staff_members,requested_at timestamptz NOT NULL DEFAULT now(),
 decided_by uuid REFERENCES erp_private.staff_members,decided_at timestamptz,decision_note text,sole_practitioner boolean NOT NULL DEFAULT false,
 CHECK((status='Waiting')=(decided_by IS NULL)),CHECK((decided_by IS NULL)=(decided_at IS NULL)),
 CHECK(status NOT IN('Approved','Refused') OR decided_by<>requested_by OR (sole_practitioner AND length(btrim(coalesce(decision_note,'')))>=10)));
CREATE UNIQUE INDEX line_correction_one_waiting ON erp_private.line_corrections(row_id) WHERE status='Waiting';
CREATE INDEX line_correction_row_idx ON erp_private.line_corrections(row_id);
CREATE INDEX line_correction_project_idx ON erp_private.line_corrections(project_id,status);
CREATE INDEX line_correction_client_idx ON erp_private.line_corrections(client_id);
CREATE INDEX line_correction_requested_idx ON erp_private.line_corrections(requested_by);
CREATE INDEX line_correction_decided_idx ON erp_private.line_corrections(decided_by) WHERE decided_by IS NOT NULL;

-- Empty when the line can be corrected here, otherwise what has to be done first. A line in a journal that is still a draft may be corrected: the draft then shows as out of
-- date and is refreshed. Once the journal was sent for review or posted, the line stays as it was entered, also after a reversal.
CREATE FUNCTION erp_private.line_correction_refusal(p_row uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN s IS NULL THEN 'This line is unavailable to your account.'
  WHEN dataset NOT IN('Purchases','Expenditure','Non-eTIMS','Sales') THEN 'Only purchase, expense and sales lines are corrected here. A bank line must agree with its statement.'
  WHEN s='Archived' THEN 'This line was removed.' WHEN s='Split' THEN 'This line was split. Undo the split first.'
  WHEN s='Posted' OR posted THEN 'This line is already in the ledger. Enter the difference as an adjustment instead.'
  WHEN submitted THEN 'This line is in a journal that was sent for review. Return that journal first.'
  WHEN s='Return submitted' OR NOT open THEN 'The return for this line is submitted or filed. It needs an amended return.'
  WHEN s='Used elsewhere' OR used THEN 'This line is used by an asset, a withholding tax, a receipt or a prior-period record. Correct that record first.' ELSE '' END
 FROM (SELECT erp_private.purchase_line_state(r.row_id) s,r.dataset,erp_private.tax_period_open(r.project_id,b.period_start,b.period_end) open,
   EXISTS(SELECT 1 FROM erp_private.ledger_sources g JOIN erp_private.ledger_journals j USING(journal_id) WHERE g.source_kind='Workbook row' AND g.source_key=r.row_id::text AND j.status='Posted') posted,
   EXISTS(SELECT 1 FROM erp_private.ledger_sources g JOIN erp_private.ledger_journals j USING(journal_id) WHERE g.source_kind='Workbook row' AND g.source_key=r.row_id::text AND j.status='Submitted') submitted,
   EXISTS(SELECT 1 FROM erp_private.customer_receipt_allocations g WHERE g.sales_row_id=r.row_id) OR EXISTS(SELECT 1 FROM erp_private.withholding_lines g WHERE g.row_id=r.row_id AND g.status='Active')
    OR EXISTS(SELECT 1 FROM erp_private.ledger_assets g WHERE g.source_row_id=r.row_id) OR EXISTS(SELECT 1 FROM erp_private.ppe_assets g WHERE g.source_row_id=r.row_id AND g.status NOT IN('Superseded','Ended'))
    OR EXISTS(SELECT 1 FROM erp_private.prior_period_adjustments g WHERE g.row_id=r.row_id AND g.status<>'REJECTED') used
  FROM erp_private.workbook_rows r JOIN erp_private.workbook_batches b USING(batch_id) WHERE r.row_id=p_row) q
$$;
-- Whether the signed-in person is the only one who can work in the firm of this engagement.
CREATE FUNCTION erp_private.line_correction_alone(p_project uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT erp_private.month_alone((erp_private.actor()).staff_id,(SELECT handling_firm_id FROM erp_private.projects WHERE project_id=p_project))
$$;
CREATE FUNCTION erp_private.line_correction_request(p_row uuid,p_revision bigint,p_after jsonb,p_reason text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); r erp_private.workbook_rows; why text; made uuid; bad text;
BEGIN
 SELECT * INTO r FROM erp_private.workbook_rows WHERE row_id=p_row;
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER','SUPERVISOR','ASSISTANT') OR r.row_id IS NULL OR NOT erp_private.project_allowed(r.project_id) THEN RAISE EXCEPTION 'This line is unavailable to your account.' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(r.project_id::text||':tax',0));
 SELECT * INTO r FROM erp_private.workbook_rows WHERE row_id=p_row FOR UPDATE;
 IF r.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'This line changed since you opened it. Find it again.' USING ERRCODE='23514'; END IF;
 why:=erp_private.line_correction_refusal(p_row);IF why<>'' THEN RAISE EXCEPTION '%',why USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.line_corrections WHERE row_id=p_row AND status='Waiting') THEN RAISE EXCEPTION 'A correction of this line is already waiting for approval.' USING ERRCODE='23514'; END IF;
 SELECT string_agg(k,', ') INTO bad FROM jsonb_object_keys(p_after) k WHERE k NOT IN('date','invoice','party','party_pin','description','amount','vat','vat_category') OR (r.dataset='Sales' AND k IN('invoice','party_pin'));
 IF bad IS NOT NULL THEN RAISE EXCEPTION 'These fields cannot be corrected here: %.',bad USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_each(p_after) e WHERE e.key IN('amount','vat') AND jsonb_typeof(e.value)<>'number') THEN RAISE EXCEPTION 'Enter the net and VAT as numbers.' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.line_corrections(client_id,project_id,row_id,before_values,after_values,reason,requested_by)
  SELECT r.client_id,r.project_id,p_row,jsonb_object_agg(k,coalesce(r.normalized->k,'null'::jsonb)),p_after,btrim(p_reason),a.staff_id FROM jsonb_object_keys(p_after) k RETURNING correction_id INTO made;
 RETURN made;
END $$;
CREATE FUNCTION erp_private.line_correction_decide(p_correction uuid,p_decision text,p_note text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); c erp_private.line_corrections; r erp_private.workbook_rows; alone boolean:=false; why text; n jsonb; net numeric; tax numeric; note text:=nullif(btrim(coalesce(p_note,'')),'');
BEGIN
 SELECT * INTO c FROM erp_private.line_corrections WHERE correction_id=p_correction;
 IF c.correction_id IS NULL OR a.staff_id IS NULL OR NOT erp_private.project_allowed(c.project_id) THEN RAISE EXCEPTION 'This correction is unavailable to your account.' USING ERRCODE='42501'; END IF;
 IF p_decision IS NULL OR p_decision NOT IN('Approved','Refused','Withdrawn') THEN RAISE EXCEPTION 'Choose approve, refuse or withdraw.' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(c.project_id::text||':tax',0));
 SELECT * INTO c FROM erp_private.line_corrections WHERE correction_id=p_correction FOR UPDATE;
 IF c.status<>'Waiting' THEN RAISE EXCEPTION 'This correction was already decided.' USING ERRCODE='23514'; END IF;
 IF p_decision='Withdrawn' THEN
  IF a.staff_id<>c.requested_by THEN RAISE EXCEPTION 'Only the person who asked for the correction withdraws it.' USING ERRCODE='42501'; END IF;
 ELSE
  PERFORM erp_private.month_lead();
  IF a.staff_id=c.requested_by THEN
   alone:=erp_private.month_alone(a.staff_id,(SELECT handling_firm_id FROM erp_private.projects WHERE project_id=c.project_id));
   IF NOT alone THEN RAISE EXCEPTION 'A different Supervisor, Manager or Partner decides this correction.' USING ERRCODE='42501'; END IF;
  END IF;
  IF (alone OR p_decision='Refused') AND length(coalesce(note,''))<10 THEN RAISE EXCEPTION 'Give the reason (at least 10 characters).' USING ERRCODE='23514'; END IF;
 END IF;
 IF p_decision='Approved' THEN
  SELECT * INTO r FROM erp_private.workbook_rows WHERE row_id=c.row_id FOR UPDATE;
  why:=erp_private.line_correction_refusal(c.row_id);IF why<>'' THEN RAISE EXCEPTION '%',why USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_each(c.before_values) b WHERE coalesce(r.normalized->b.key,'null'::jsonb) IS DISTINCT FROM b.value) THEN RAISE EXCEPTION 'The line changed after this correction was asked for. Refuse it and ask again.' USING ERRCODE='23514'; END IF;
 END IF;
 UPDATE erp_private.line_corrections SET status=p_decision,decided_by=a.staff_id,decided_at=now(),decision_note=note,sole_practitioner=alone WHERE correction_id=p_correction;
 IF p_decision='Approved' THEN
  n:=r.normalized||c.after_values;
  IF c.after_values ? 'vat_category' THEN n:=n-'source_vat_category'; END IF;
  IF c.after_values ?| ARRAY['amount','vat'] THEN
   net:=(n->>'amount')::numeric;tax:=(n->>'vat')::numeric;n:=n-ARRAY['gross_difference','vat_difference'];
   IF tax IS NOT NULL THEN n:=n||jsonb_build_object('gross',net+tax,'calculated_gross',net+tax,'gross_difference',0,'vat_basis','Corrected with approval'); ELSIF n ? 'gross' THEN n:=n||jsonb_build_object('gross',NULL); END IF;
  END IF;
  n:=n||jsonb_build_object('line_correction',jsonb_build_object('correction_id',c.correction_id,'requested_by',c.requested_by,'approved_by',a.staff_id,'approved_at',now()));
  PERFORM set_config('pcl.line_correction',c.correction_id::text,true);
  -- The row's revision moves on, so an earlier VAT confirmation no longer covers the line and it is confirmed again.
  UPDATE erp_private.workbook_rows w SET normalized=n,narration=CASE WHEN c.after_values ? 'description' AND coalesce(btrim(w.narration),'') IN('',coalesce(btrim(r.normalized->>'description'),'')) THEN c.after_values->>'description' ELSE w.narration END WHERE w.row_id=c.row_id;
  PERFORM set_config('pcl.line_correction','',true);
 END IF;
 RETURN p_decision;
END $$;

-- The imported values of a line change only through one approved correction of that line, and only the fields it names. raw_values, what the file said, never changes.
CREATE OR REPLACE FUNCTION erp_private.workbook_row_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE permitted text[] := ARRAY['route','category_code','narration','asset_details','review_details','revision','updated_at','account_code','account_name','catalog_version','first_use_status','first_use_date','is_split_parent'];
 worked text[] := ARRAY['gross','calculated_gross','gross_difference','vat_difference','vat_basis','source_vat_category','line_correction'];
BEGIN
 IF OLD.is_split_parent THEN RAISE EXCEPTION 'Split source is retained unchanged' USING ERRCODE='23514'; END IF;
 IF current_user='postgres' AND current_setting('pcl.purchase_credit_vat_row',true)=OLD.row_id::text
    AND OLD.normalized->>'vat' IS NULL AND NEW.normalized->>'vat' IS NOT NULL
    AND (NEW.normalized-ARRAY['vat','gross','calculated_gross','vat_basis','vat_correction']) = (OLD.normalized-ARRAY['vat','gross','calculated_gross','vat_basis','vat_correction']) THEN
   permitted:=array_append(permitted,'normalized');
 END IF;
 IF current_user='postgres' AND coalesce(current_setting('pcl.line_correction',true),'')<>'' AND EXISTS(SELECT 1 FROM erp_private.line_corrections c
    WHERE c.correction_id::text=current_setting('pcl.line_correction',true) AND c.row_id=OLD.row_id AND c.status='Approved' AND NEW.normalized @> c.after_values
     AND (NEW.normalized-worked-ARRAY(SELECT jsonb_object_keys(c.after_values)))=(OLD.normalized-worked-ARRAY(SELECT jsonb_object_keys(c.after_values)))) THEN
   permitted:=array_append(permitted,'normalized');
 END IF;
 -- The one move allowed: into the archived batch of a recorded eTIMS duplicate decision about this line.
 IF current_user='postgres' AND NEW.batch_id<>OLD.batch_id AND EXISTS(SELECT 1 FROM erp_private.etims_duplicate_decisions d JOIN erp_private.workbook_batches b ON b.batch_id=d.archived_batch_id
    WHERE d.row_id=OLD.row_id AND d.from_batch_id=OLD.batch_id AND d.archived_batch_id=NEW.batch_id AND b.archived_at IS NOT NULL) THEN
   permitted:=array_append(permitted,'batch_id');
 END IF;
 IF (to_jsonb(NEW)-permitted) IS DISTINCT FROM (to_jsonb(OLD)-permitted) THEN
   RAISE EXCEPTION 'Imported source rows are immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;$$;

-- 8. High-risk items. A reason belongs to the figures it was written for: when they change, the item asks again.
CREATE TABLE erp_private.month_risk_reasons(
 reason_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL REFERENCES erp_private.projects,month date NOT NULL CHECK(extract(day FROM month)=1),
 risk_key text NOT NULL,detail text NOT NULL,reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 1000),
 given_by uuid NOT NULL REFERENCES erp_private.staff_members,given_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX month_risk_reason_idx ON erp_private.month_risk_reasons(project_id,month,risk_key);
CREATE INDEX month_risk_reason_staff_idx ON erp_private.month_risk_reasons(given_by);
CREATE FUNCTION erp_private.month_risk_kept() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ BEGIN RAISE EXCEPTION 'A written reason is never edited. Write a new one.' USING ERRCODE='23514'; END $$;
CREATE TRIGGER kept BEFORE UPDATE ON erp_private.month_risk_reasons FOR EACH ROW EXECUTE FUNCTION erp_private.month_risk_kept();

CREATE FUNCTION erp_private.risk_amount(p text) RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT CASE WHEN p ~ '^-?[0-9]+([.][0-9]+)?$' THEN p::numeric ELSE 0 END $$;
CREATE FUNCTION erp_private.risk_money(p numeric) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT to_char(p,'FM999,999,999,999,990') $$;
-- The high-risk items of one month. The limits: a supplier the client never bought from before with KES 100,000 or more; an income or expense account that moved by
-- KES 100,000 and 50% against last month; lines with no description at all; a gross margin below zero, or 15 points away from the three months before.
CREATE FUNCTION erp_private.month_risks(p_project uuid,p_from date,p_to date) RETURNS TABLE(risk_key text,kind text,detail text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH cost AS MATERIALIZED (SELECT coalesce(nullif(upper(btrim(r.normalized->>'party_pin')),''),nullif(upper(btrim(r.normalized->>'party')),'')) supplier,coalesce(nullif(btrim(r.normalized->>'party'),''),r.normalized->>'party_pin') label,
    erp_private.risk_amount(r.normalized->>'amount') net,coalesce(nullif(r.normalized->>'date',''),b.period_start::text) at,r.project_id,btrim(coalesce(r.normalized->>'description',''))='' AND btrim(coalesce(r.narration,''))='' blank
   FROM erp_private.workbook_rows r JOIN erp_private.workbook_batches b USING(batch_id) WHERE r.client_id=(SELECT client_id FROM erp_private.projects WHERE project_id=p_project) AND b.archived_at IS NULL AND NOT r.is_split_parent AND r.dataset IN('Purchases','Expenditure','Non-eTIMS')),
 now_cost AS (SELECT * FROM cost WHERE project_id=p_project AND at BETWEEN p_from::text AND p_to::text),
 before_cost AS (SELECT DISTINCT supplier FROM cost WHERE at<p_from::text),
 line AS MATERIALIZED (SELECT l.account_code code,date_trunc('month',j.journal_date)::date m,sum(l.credit-l.debit) net FROM erp_private.ledger_lines l JOIN erp_private.ledger_journals j USING(journal_id) JOIN erp_private.ledger_periods p USING(period_id)
   WHERE p.client_id=(SELECT client_id FROM erp_private.projects WHERE project_id=p_project) AND j.kind NOT IN('Opening','Year close') AND l.account_code>='40000' AND j.journal_date BETWEEN (p_from-interval '3 months')::date AND p_to GROUP BY 1,2),
 moved AS (SELECT code,coalesce(sum(net) FILTER(WHERE m=p_from),0) n,coalesce(sum(net) FILTER(WHERE m=(p_from-interval '1 month')::date),0) b FROM line GROUP BY code),
 trade AS (SELECT m,sum(net) FILTER(WHERE code BETWEEN '40000' AND '40070' OR code='40100' OR code BETWEEN '40150' AND '40299') sales,-coalesce(sum(net) FILTER(WHERE code BETWEEN '50000' AND '50999'),0) cost FROM line GROUP BY m),
 margin AS (SELECT (SELECT round(100*(sales-cost)/sales,1) FROM trade WHERE m=p_from AND sales>0) n,(SELECT round(100*(sum(sales)-sum(cost))/nullif(sum(sales),0),1) FROM trade WHERE m<p_from AND sales>0 AND cost>0) b,
   (SELECT cost FROM trade WHERE m=p_from) cost,(SELECT coalesce(sales,0) FROM trade WHERE m=p_from) sales)
 SELECT 'supplier:'||supplier,'Unusual supplier',max(label)||' is new to this client: KES '||erp_private.risk_money(sum(net))||' in '||count(*)||' line(s)' FROM now_cost
  WHERE supplier IS NOT NULL AND EXISTS(SELECT 1 FROM before_cost) AND NOT EXISTS(SELECT 1 FROM before_cost b WHERE b.supplier=now_cost.supplier) GROUP BY supplier HAVING sum(net)>=100000
 UNION ALL SELECT 'account:'||v.code,'Large change from last month',v.code||' '||c.name||': KES '||erp_private.risk_money(CASE WHEN v.code<'50000' THEN v.n ELSE -v.n END)||', last month KES '||erp_private.risk_money(CASE WHEN v.code<'50000' THEN v.b ELSE -v.b END)
  FROM moved v JOIN erp_private.account_catalog c USING(code) WHERE abs(v.n-v.b)>=100000 AND abs(v.n-v.b)>=0.5*abs(v.b) AND EXISTS(SELECT 1 FROM line WHERE m=(p_from-interval '1 month')::date)
 UNION ALL SELECT 'description','Empty description',count(*)||' purchase or expense line(s) have no description: KES '||erp_private.risk_money(sum(net)) FROM now_cost WHERE blank HAVING count(*)>0
 UNION ALL SELECT 'margin','Unusual margin',CASE WHEN n IS NULL THEN 'Cost of sales of KES '||erp_private.risk_money(cost)||' with no sales' WHEN n<0 THEN 'Sales are below their cost: gross margin '||n||'%' ELSE 'Gross margin is '||n||'%, against '||b||'% in the months before' END
  FROM margin WHERE (n IS NULL AND cost>=100000) OR (cost>0 AND (n<0 OR abs(n-b)>=15))
$$;
-- The items with the reason written for exactly these figures, if there is one.
CREATE FUNCTION erp_private.month_risk_list(p_project uuid,p_month date) RETURNS TABLE(risk_key text,kind text,detail text,reason text,given_by text,given_at timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT k.risk_key,k.kind,k.detail,w.reason,w.full_name,w.given_at FROM erp_private.month_risks(p_project,date_trunc('month',p_month)::date,(date_trunc('month',p_month)+interval '1 month -1 day')::date) k
  LEFT JOIN LATERAL (SELECT x.reason,s.full_name,x.given_at FROM erp_private.month_risk_reasons x JOIN erp_private.staff_members s ON s.staff_id=x.given_by WHERE x.project_id=p_project AND x.month=date_trunc('month',p_month)::date AND x.risk_key=k.risk_key AND x.detail=k.detail ORDER BY x.given_at DESC LIMIT 1) w ON true
 WHERE erp_private.project_allowed(p_project) ORDER BY k.kind,k.risk_key
$$;
CREATE FUNCTION erp_private.month_risk_answer(p_project uuid,p_month date,p_key text,p_detail text,p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor();
BEGIN
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER') OR NOT erp_private.project_allowed(p_project) THEN RAISE EXCEPTION 'A Manager or Partner writes the reason for a high-risk item.' USING ERRCODE='42501'; END IF;
 IF length(btrim(coalesce(p_reason,'')))<10 THEN RAISE EXCEPTION 'Write the reason (at least 10 characters).' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM erp_private.month_risk_list(p_project,p_month) k WHERE k.risk_key=p_key AND k.detail=p_detail) THEN RAISE EXCEPTION 'The figures changed since you opened this. Read the item again.' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.month_risk_reasons(project_id,month,risk_key,detail,reason,given_by) VALUES(p_project,date_trunc('month',p_month)::date,p_key,p_detail,btrim(p_reason),a.staff_id);
END $$;

CREATE OR REPLACE FUNCTION erp_private.month_close_decide(p_task uuid,p_approve boolean,p_note text DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); c erp_private.month_closes; w erp_private.project_work_periods; own boolean; unchecked boolean; gaps text[]; note text:=NULLIF(btrim(coalesce(p_note,'')),'');
BEGIN
 SELECT * INTO c FROM erp_private.month_closes WHERE task_id=p_task FOR UPDATE;
 SELECT * INTO w FROM erp_private.project_work_periods WHERE work_period_id=c.work_period_id;
 IF c.task_id IS NULL OR a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER','SUPERVISOR') OR NOT erp_private.project_allowed(w.project_id) THEN RAISE EXCEPTION 'A Supervisor checks the month-end close, and a Partner or Manager approves it.' USING ERRCODE='42501'; END IF;
 IF c.status NOT IN('Submitted','Checked') THEN RAISE EXCEPTION 'The month-end close has not been submitted.' USING ERRCODE='23514'; END IF;
 own:=c.submitted_by=a.staff_id;
 IF NOT p_approve THEN
  IF note IS NULL OR length(note)<10 THEN RAISE EXCEPTION 'Say what must be corrected (at least 10 characters).' USING ERRCODE='23514'; END IF;
  UPDATE erp_private.month_closes SET status='Returned',return_note=note,checked_by=NULL,checked_at=NULL WHERE task_id=p_task;
  UPDATE erp_private.tasks SET status='In Progress' WHERE task_id=p_task;
  RETURN;
 END IF;
 gaps:=erp_private.month_outstanding(c.work_period_id);
 IF cardinality(gaps)>0 THEN RAISE EXCEPTION 'New work has come in since this was submitted: %. Return it to the preparer.',array_to_string(gaps,'; ') USING ERRCODE='23514'; END IF;
 gaps:=erp_private.month_unexplained(erp_private.month_close_items(c.work_period_id),c.explanations);
 IF cardinality(gaps)>0 THEN RAISE EXCEPTION 'The records no longer support this close: %. Return it to the preparer.',array_to_string(gaps,'; ') USING ERRCODE='23514'; END IF;
 IF a.category_code='SUPERVISOR' THEN
  IF own THEN RAISE EXCEPTION 'A Supervisor who did not prepare the close checks it.' USING ERRCODE='42501'; END IF;
  IF c.status='Checked' THEN RAISE EXCEPTION 'This close is already checked. A Partner or Manager approves it.' USING ERRCODE='23514'; END IF;
  UPDATE erp_private.month_closes SET status='Checked',checked_by=a.staff_id,checked_at=now() WHERE task_id=p_task;
  RETURN;
 END IF;
 IF own AND NOT (a.category_code='PARTNER' AND erp_private.sole_active_partner()) THEN RAISE EXCEPTION 'A Partner or Manager who did not prepare the close approves it.' USING ERRCODE='42501'; END IF;
 IF own AND (note IS NULL OR length(note)<20) THEN RAISE EXCEPTION 'Give the reason for approving your own work (at least 20 characters).' USING ERRCODE='23514'; END IF;
 unchecked:=NOT own AND c.status='Submitted' AND erp_private.month_has_supervisor(w.project_id);
 IF unchecked AND (note IS NULL OR length(note)<20) THEN RAISE EXCEPTION 'A Supervisor checks this close first. To approve without that check, give the reason (at least 20 characters).' USING ERRCODE='23514'; END IF;
 SELECT array_agg(k.kind||': '||k.detail) INTO gaps FROM erp_private.month_risk_list(w.project_id,w.starts_on) k WHERE k.reason IS NULL;
 IF cardinality(gaps)>0 THEN RAISE EXCEPTION '% high-risk item(s) need a written reason from a Manager or Partner first, on the Journals and VAT page of the month: %.',cardinality(gaps),array_to_string(gaps[1:3],'; ')||CASE WHEN cardinality(gaps)>3 THEN ' and more' ELSE '' END USING ERRCODE='23514'; END IF;
 UPDATE erp_private.month_closes SET status='Closed',closed_by=a.staff_id,closed_at=now(),data_print=erp_private.month_print(c.work_period_id),self_approval_reason=CASE WHEN own THEN note END,no_check_reason=CASE WHEN unchecked THEN note END WHERE task_id=p_task;
 UPDATE erp_private.tasks SET status='Completed' WHERE task_id=p_task;
END $$;

DO $$ DECLARE t text; k text; BEGIN
 FOR t,k IN VALUES('adjustment_plans','plan_id'),('line_corrections','correction_id'),('month_risk_reasons','reason_id') LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);EXECUTE format('GRANT SELECT ON erp_private.%I TO erp_api',t);
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
  EXECUTE format('CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.log_change(%L)',t,k);
 END LOOP;
END $$;
GRANT INSERT,UPDATE ON erp_private.adjustment_plans TO erp_api;
CREATE POLICY plans_read ON erp_private.adjustment_plans FOR SELECT TO erp_api USING(erp_private.client_allowed(client_id));
CREATE POLICY plans_add ON erp_private.adjustment_plans FOR INSERT TO erp_api WITH CHECK(erp_private.project_allowed(project_id));
CREATE POLICY plans_change ON erp_private.adjustment_plans FOR UPDATE TO erp_api USING(erp_private.client_allowed(client_id)) WITH CHECK(erp_private.client_allowed(client_id));
CREATE POLICY corrections_read ON erp_private.line_corrections FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id));
CREATE POLICY risk_reasons_read ON erp_private.month_risk_reasons FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id));
REVOKE ALL ON FUNCTION erp_private.adjustment_plan_guard(),erp_private.adjustment_plan_entries(uuid),erp_private.line_correction_refusal(uuid),erp_private.line_correction_alone(uuid),erp_private.line_correction_request(uuid,bigint,jsonb,text),erp_private.line_correction_decide(uuid,text,text),
 erp_private.month_risk_kept(),erp_private.risk_amount(text),erp_private.risk_money(numeric),erp_private.month_risks(uuid,date,date),erp_private.month_risk_list(uuid,date),erp_private.month_risk_answer(uuid,date,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.adjustment_plan_entries(uuid),erp_private.line_correction_refusal(uuid),erp_private.line_correction_alone(uuid),erp_private.line_correction_request(uuid,bigint,jsonb,text),erp_private.line_correction_decide(uuid,text,text),
 erp_private.month_risk_list(uuid,date),erp_private.month_risk_answer(uuid,date,text,text,text) TO erp_api;
