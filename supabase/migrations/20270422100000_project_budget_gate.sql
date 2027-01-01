-- Project budgets with a line for each task, independent approval, and a check before a new project starts.
-- Partner decision paper of 29 December 2026, decision 2.
--  * A budget says what the fee pays for: each task has expected hours and a share of the fee; contingency and non-billable hours are lines of their own.
--  * It can be approved only when the lines add up to the budget hours and the fee shares add up to 100%.
--  * The preparer never approves it, except a sole practitioner with a written reason (the rule of 27 December 2026).
--  * A project created from now on starts only with an approved budget. Projects that already exist keep the earlier rule.
--  * A tax project with a filing due may start first, with a reason. It stays on the list of projects that still need a budget.
--  * An approved budget is never changed. A change is a new version with a date and a reason. Time worked is never blocked by a budget.

ALTER TABLE erp_private.projects ADD COLUMN budget_required boolean NOT NULL DEFAULT false;
ALTER TABLE erp_private.projects ALTER COLUMN budget_required SET DEFAULT true;

-- What is wrong with a set of lines, or NULL when they balance. A line: {line_id, kind, label, hours, share}.
CREATE FUNCTION erp_private.project_budget_problem(p_lines jsonb,p_hours numeric,p_fee numeric) RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE n integer;tasks integer;total numeric;share numeric;bad text;
BEGIN
 IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines)=0 THEN RETURN 'Add a line for each task.'; END IF;
 IF jsonb_array_length(p_lines)>60 THEN RETURN 'A budget holds at most 60 lines.'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_lines) l WHERE length(btrim(coalesce(l->>'label','')))<3) THEN RETURN 'Every line needs a name of at least 3 characters.'; END IF;
 SELECT min(l->>'label') INTO bad FROM jsonb_array_elements(p_lines) l WHERE coalesce(l->>'kind','') NOT IN('Task','Contingency','Non-billable')
  OR coalesce((l->>'hours')::numeric,0)<=0 OR coalesce((l->>'share')::numeric,0)<0 OR (l->>'line_id') IS NULL;
 IF bad IS NOT NULL THEN RETURN format('Check the line "%s": it needs hours above zero and a fee share of zero or more.',bad); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_lines) l WHERE l->>'kind'<>'Task' AND (l->>'share')::numeric<>0) THEN RETURN 'Contingency and non-billable lines carry no share of the fee.'; END IF;
 SELECT count(*),count(*) FILTER(WHERE l->>'kind'='Task'),sum((l->>'hours')::numeric),sum((l->>'share')::numeric) INTO n,tasks,total,share FROM jsonb_array_elements(p_lines) l;
 IF (SELECT count(DISTINCT lower(btrim(l->>'label')))<>n OR count(DISTINCT l->>'line_id')<>n FROM jsonb_array_elements(p_lines) l) THEN RETURN 'Two lines have the same name. Give each line its own name.'; END IF;
 IF tasks=0 THEN RETURN 'Add at least one task.'; END IF;
 IF total<>p_hours THEN RETURN format('The lines add up to %s hours and the budget is %s hours. They must be equal.',trim_scale(total),trim_scale(p_hours)); END IF;
 IF p_fee>0 AND share<>100 THEN RETURN format('The fee shares add up to %s%%. They must total 100%%.',trim_scale(share)); END IF;
 IF p_fee=0 AND share<>0 THEN RETURN 'A project with no fee has no fee shares. Enter 0 on every line.'; END IF;
 RETURN NULL;
END $$;

CREATE TABLE erp_private.project_budget_plans(
 plan_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL UNIQUE,
 project_id uuid NOT NULL REFERENCES erp_private.projects(project_id),version integer NOT NULL CHECK(version>0),
 status text NOT NULL DEFAULT 'Draft' CHECK(status IN('Draft','Submitted','Returned','Approved','Withdrawn')),
 agreed_fee numeric(16,2) NOT NULL CHECK(agreed_fee>=0),budgeted_hours numeric(12,2) NOT NULL CHECK(budgeted_hours>0),budgeted_cost numeric(16,2) NOT NULL CHECK(budgeted_cost>=0),
 effective_from date NOT NULL,lines jsonb NOT NULL,reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 1000),
 prepared_by uuid NOT NULL REFERENCES erp_private.staff_members,prepared_at timestamptz NOT NULL DEFAULT now(),submitted_at timestamptz,
 decided_by uuid REFERENCES erp_private.staff_members,decided_at timestamptz,decision_note text,override_reason text,
 budget_id uuid UNIQUE REFERENCES erp_private.project_budgets(budget_id),revision bigint NOT NULL DEFAULT 1,
 UNIQUE(project_id,version),CHECK((status='Approved')=(budget_id IS NOT NULL)));
CREATE UNIQUE INDEX project_budget_plans_one_open ON erp_private.project_budget_plans(project_id) WHERE status IN('Draft','Submitted','Returned');
CREATE INDEX project_budget_plans_prepared_idx ON erp_private.project_budget_plans(prepared_by);
CREATE INDEX project_budget_plans_decided_idx ON erp_private.project_budget_plans(decided_by) WHERE decided_by IS NOT NULL;

-- A tax project that starts before its budget is approved, because a return is due.
CREATE TABLE erp_private.project_budget_waivers(
 project_id uuid PRIMARY KEY REFERENCES erp_private.projects(project_id),reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 1000),
 granted_by uuid NOT NULL REFERENCES erp_private.staff_members,granted_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX project_budget_waivers_granted_idx ON erp_private.project_budget_waivers(granted_by);

-- The firm's usual budget for a service, offered when a budget is prepared. A Partner keeps it; the newest one counts.
CREATE TABLE erp_private.service_budget_standards(
 standard_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),service_code text NOT NULL REFERENCES erp_private.services(service_code),
 budgeted_hours numeric(12,2) NOT NULL CHECK(budgeted_hours>0),lines jsonb NOT NULL,from_plan uuid NOT NULL REFERENCES erp_private.project_budget_plans(plan_id),
 set_by uuid NOT NULL REFERENCES erp_private.staff_members,set_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX service_budget_standards_service_idx ON erp_private.service_budget_standards(service_code,set_at DESC);
CREATE INDEX service_budget_standards_plan_idx ON erp_private.service_budget_standards(from_plan);
CREATE INDEX service_budget_standards_set_idx ON erp_private.service_budget_standards(set_by);

DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['project_budget_plans','project_budget_waivers','service_budget_standards'] LOOP
 EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);EXECUTE format('GRANT SELECT ON erp_private.%I TO erp_api',t);
 EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
 EXECUTE format('CREATE TRIGGER keep_history AFTER INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.log_change(%L)',t,CASE t WHEN 'project_budget_plans' THEN 'plan_id' WHEN 'project_budget_waivers' THEN 'project_id' ELSE 'standard_id' END);
END LOOP;END $$;
-- The functions below write; everyone else only reads, and only leaders of the project.
CREATE POLICY plans_read ON erp_private.project_budget_plans FOR SELECT TO erp_api USING(erp_private.is_leader() AND erp_private.project_allowed(project_id));
CREATE POLICY waivers_read ON erp_private.project_budget_waivers FOR SELECT TO erp_api USING(erp_private.is_leader() AND erp_private.project_allowed(project_id));
CREATE POLICY standards_read ON erp_private.service_budget_standards FOR SELECT TO erp_api USING(erp_private.is_leader());

-- An approved version and its lines stay as they were approved.
CREATE FUNCTION erp_private.project_budget_plan_frozen() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF OLD.status IN('Approved','Withdrawn') THEN RAISE EXCEPTION 'This budget version is closed. Prepare a new version.' USING ERRCODE='23514'; END IF;
 NEW.revision:=OLD.revision+1;RETURN NEW;
END $$;
CREATE TRIGGER aa_frozen BEFORE UPDATE ON erp_private.project_budget_plans FOR EACH ROW EXECUTE FUNCTION erp_private.project_budget_plan_frozen();

-- Why a project cannot start yet on account of its budget, or NULL.
CREATE FUNCTION erp_private.project_budget_block(p_project uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN NOT p.budget_required OR EXISTS(SELECT 1 FROM erp_private.project_budget_plans b WHERE b.project_id=p.project_id AND b.status='Approved')
   OR EXISTS(SELECT 1 FROM erp_private.project_budget_waivers w WHERE w.project_id=p.project_id) THEN NULL
  ELSE CASE (SELECT b.status FROM erp_private.project_budget_plans b WHERE b.project_id=p.project_id AND b.status IN('Draft','Submitted','Returned'))
   WHEN 'Submitted' THEN 'The project budget is waiting for approval.' WHEN 'Returned' THEN 'The project budget was returned for correction.'
   WHEN 'Draft' THEN 'The project budget is still a draft. Send it for approval.' ELSE 'The project has no approved budget.' END END
 FROM erp_private.projects p WHERE p.project_id=p_project AND p.deleted_at IS NULL
$$;

CREATE FUNCTION erp_private.project_budget_gate() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE why text;
BEGIN
 IF current_user<>'erp_api' THEN RETURN NEW; END IF;
 IF TG_OP='INSERT' THEN NEW.budget_required:=true;RETURN NEW; END IF;
 IF NEW.budget_required IS DISTINCT FROM OLD.budget_required THEN RAISE EXCEPTION 'The budget rule of a project cannot be changed' USING ERRCODE='42501'; END IF;
 IF NEW.status='Active' AND OLD.status='Draft' THEN
  why:=erp_private.project_budget_block(NEW.project_id);
  IF why IS NOT NULL THEN RAISE EXCEPTION '%',why||' The project starts once its budget is approved.' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER zz_budget_gate BEFORE INSERT OR UPDATE ON erp_private.projects FOR EACH ROW EXECUTE FUNCTION erp_private.project_budget_gate();

-- The project, for a Manager or Partner who can open it.
CREATE FUNCTION erp_private.project_budget_leader(p_project uuid) RETURNS erp_private.projects LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p erp_private.projects;
BEGIN
 IF NOT erp_private.is_leader() THEN RAISE EXCEPTION 'A Manager or Partner keeps project budgets' USING ERRCODE='42501'; END IF;
 IF NOT erp_private.project_allowed(p_project) THEN RAISE EXCEPTION 'This project is not available to you' USING ERRCODE='42501'; END IF;
 SELECT * INTO p FROM erp_private.projects WHERE project_id=p_project AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'This project is not available to you' USING ERRCODE='42501'; END IF;
 IF p.status='Archived' THEN RAISE EXCEPTION 'An archived project keeps its budget as it is' USING ERRCODE='23514'; END IF;
 RETURN p;
END $$;

-- Saves the open version, or starts a new one. With p_submit it must balance and goes for approval.
CREATE FUNCTION erp_private.project_budget_save(p_request uuid,p_project uuid,p_revision bigint,p_fee numeric,p_hours numeric,p_cost numeric,p_from date,p_lines jsonb,p_reason text,p_submit boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid;o erp_private.project_budget_plans;why text;
BEGIN
 PERFORM erp_private.project_budget_leader(p_project);me:=(erp_private.actor()).staff_id;
 SELECT * INTO o FROM erp_private.project_budget_plans WHERE request_id=p_request;
 IF FOUND THEN
  IF o.project_id<>p_project OR o.prepared_by<>me THEN RAISE EXCEPTION 'This request was already used' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object('plan_id',o.plan_id,'status',o.status,'version',o.version);
 END IF;
 IF p_submit THEN
  why:=erp_private.project_budget_problem(p_lines,p_hours,p_fee);IF why IS NOT NULL THEN RAISE EXCEPTION '%',why USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM erp_private.project_budgets b WHERE b.project_id=p_project AND b.effective_from>=p_from) THEN
   RAISE EXCEPTION 'An approved budget already starts on or after this date. Choose a later start date.' USING ERRCODE='23514'; END IF;
 END IF;
 SELECT * INTO o FROM erp_private.project_budget_plans WHERE project_id=p_project AND status IN('Draft','Submitted','Returned') FOR UPDATE;
 IF FOUND THEN
  IF o.status='Submitted' THEN RAISE EXCEPTION 'This budget is waiting for approval. Withdraw it before changing it.' USING ERRCODE='23514'; END IF;
  IF o.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'Someone else changed this budget. Open it again first.' USING ERRCODE='40001'; END IF;
  -- Whoever saves last is the preparer, so nobody can change a budget and then approve it.
  UPDATE erp_private.project_budget_plans SET agreed_fee=p_fee,budgeted_hours=p_hours,budgeted_cost=p_cost,effective_from=p_from,lines=p_lines,reason=p_reason,prepared_by=me,prepared_at=now(),
   status=CASE WHEN p_submit THEN 'Submitted' ELSE 'Draft' END,submitted_at=CASE WHEN p_submit THEN now() END WHERE plan_id=o.plan_id RETURNING * INTO o;
 ELSE
  INSERT INTO erp_private.project_budget_plans(request_id,project_id,version,status,agreed_fee,budgeted_hours,budgeted_cost,effective_from,lines,reason,prepared_by,submitted_at)
  VALUES(p_request,p_project,(SELECT coalesce(max(version),0)+1 FROM erp_private.project_budget_plans WHERE project_id=p_project),CASE WHEN p_submit THEN 'Submitted' ELSE 'Draft' END,p_fee,p_hours,p_cost,p_from,p_lines,p_reason,me,CASE WHEN p_submit THEN now() END) RETURNING * INTO o;
 END IF;
 RETURN jsonb_build_object('plan_id',o.plan_id,'status',o.status,'version',o.version);
END $$;

CREATE FUNCTION erp_private.project_budget_decide(p_plan uuid,p_revision bigint,p_decision text,p_note text,p_override text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a record;b erp_private.project_budget_plans;p erp_private.projects;note text:=nullif(btrim(coalesce(p_note,'')),'');why text:=nullif(btrim(coalesce(p_override,'')),'');gap text;made uuid;
BEGIN
 a:=erp_private.actor();
 SELECT * INTO b FROM erp_private.project_budget_plans WHERE plan_id=p_plan;
 IF NOT FOUND THEN RAISE EXCEPTION 'This budget is not available to you' USING ERRCODE='42501'; END IF;
 p:=erp_private.project_budget_leader(b.project_id);
 SELECT * INTO b FROM erp_private.project_budget_plans WHERE plan_id=p_plan FOR UPDATE;
 IF p_decision='Withdraw' THEN
  IF b.prepared_by<>a.staff_id THEN RAISE EXCEPTION 'Only the person who prepared it can withdraw it. You can return it instead.' USING ERRCODE='42501'; END IF;
  IF b.status<>'Submitted' THEN RAISE EXCEPTION 'This budget is not waiting for approval' USING ERRCODE='23514'; END IF;
  UPDATE erp_private.project_budget_plans SET status='Draft',submitted_at=NULL WHERE plan_id=b.plan_id;RETURN 'Draft';
 END IF;
 IF b.status<>'Submitted' THEN RAISE EXCEPTION 'This budget was already decided. Refresh the page.' USING ERRCODE='23514'; END IF;
 IF b.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'This budget changed after you opened it. Open it again first.' USING ERRCODE='40001'; END IF;
 IF p_decision NOT IN('Approve','Return') THEN RAISE EXCEPTION 'Choose Approve or Return' USING ERRCODE='22023'; END IF;
 IF p_decision='Return' THEN
  IF coalesce(length(note),0)<10 THEN RAISE EXCEPTION 'Say what to correct in at least 10 characters' USING ERRCODE='22023'; END IF;
  IF b.prepared_by=a.staff_id THEN RAISE EXCEPTION 'You prepared this budget. Withdraw it instead.' USING ERRCODE='42501'; END IF;
  UPDATE erp_private.project_budget_plans SET status='Returned',decided_by=a.staff_id,decided_at=now(),decision_note=note WHERE plan_id=b.plan_id;RETURN 'Returned';
 END IF;
 IF b.prepared_by<>a.staff_id THEN why:=NULL;
 ELSE
  IF NOT erp_private.sole_practice(p.handling_firm_id) THEN RAISE EXCEPTION 'You prepared this budget. A different Manager or Partner approves it.' USING ERRCODE='42501'; END IF;
  IF coalesce(length(why),0)<10 THEN RAISE EXCEPTION 'Give the reason for approving your own budget in at least 10 characters' USING ERRCODE='22023'; END IF;
  INSERT INTO erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) VALUES(a.auth_user_id,current_user,'project_budget_plans','BUDGET_SELF_REVIEW_OVERRIDE',b.plan_id,jsonb_build_object('reason',why));
 END IF;
 gap:=erp_private.project_budget_problem(b.lines,b.budgeted_hours,b.agreed_fee);IF gap IS NOT NULL THEN RAISE EXCEPTION '%',gap USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.project_budgets x WHERE x.project_id=b.project_id AND x.effective_from>=b.effective_from) THEN
  RAISE EXCEPTION 'An approved budget already starts on or after this date. Return it for a later start date.' USING ERRCODE='23514'; END IF;
 -- The register the profitability report and invoices read.
 INSERT INTO erp_private.project_budgets(project_id,agreed_fee,budgeted_hours,budgeted_cost,effective_from,reason,created_by)
 VALUES(b.project_id,b.agreed_fee,b.budgeted_hours,b.budgeted_cost,b.effective_from,b.reason,b.prepared_by) RETURNING budget_id INTO made;
 UPDATE erp_private.project_budget_plans SET status='Approved',budget_id=made,decided_by=a.staff_id,decided_at=now(),decision_note=note,override_reason=why WHERE plan_id=b.plan_id;
 RETURN 'Approved';
END $$;

CREATE FUNCTION erp_private.project_budget_waive(p_project uuid,p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p erp_private.projects;
BEGIN
 p:=erp_private.project_budget_leader(p_project);
 IF p.service_code<>'TAX-COMP' THEN RAISE EXCEPTION 'Only a tax project with a filing due can start before its budget' USING ERRCODE='23514'; END IF;
 IF p.status<>'Draft' THEN RAISE EXCEPTION 'This project has already started' USING ERRCODE='23514'; END IF;
 IF length(btrim(coalesce(p_reason,'')))<10 THEN RAISE EXCEPTION 'Say which filing is due in at least 10 characters' USING ERRCODE='22023'; END IF;
 INSERT INTO erp_private.project_budget_waivers(project_id,reason,granted_by) VALUES(p_project,btrim(p_reason),(erp_private.actor()).staff_id) ON CONFLICT(project_id) DO NOTHING;
END $$;

CREATE FUNCTION erp_private.project_budget_standard_set(p_plan uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a record;b erp_private.project_budget_plans;id uuid;
BEGIN
 a:=erp_private.actor();IF a.category_code IS DISTINCT FROM 'PARTNER' THEN RAISE EXCEPTION 'A Partner sets the usual budget for a service' USING ERRCODE='42501'; END IF;
 SELECT * INTO b FROM erp_private.project_budget_plans WHERE plan_id=p_plan AND erp_private.project_allowed(project_id);
 IF NOT FOUND THEN RAISE EXCEPTION 'This budget is not available to you' USING ERRCODE='42501'; END IF;
 IF b.status<>'Approved' THEN RAISE EXCEPTION 'Only an approved budget can become the usual budget' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.service_budget_standards(service_code,budgeted_hours,lines,from_plan,set_by) SELECT p.service_code,b.budgeted_hours,b.lines,b.plan_id,a.staff_id FROM erp_private.projects p WHERE p.project_id=b.project_id RETURNING standard_id INTO id;
 RETURN id;
END $$;

REVOKE ALL ON FUNCTION erp_private.project_budget_problem(jsonb,numeric,numeric),erp_private.project_budget_plan_frozen(),erp_private.project_budget_block(uuid),erp_private.project_budget_gate(),erp_private.project_budget_leader(uuid),
 erp_private.project_budget_save(uuid,uuid,bigint,numeric,numeric,numeric,date,jsonb,text,boolean),erp_private.project_budget_decide(uuid,bigint,text,text,text),erp_private.project_budget_waive(uuid,text),erp_private.project_budget_standard_set(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.project_budget_block(uuid),
 erp_private.project_budget_save(uuid,uuid,bigint,numeric,numeric,numeric,date,jsonb,text,boolean),erp_private.project_budget_decide(uuid,bigint,text,text,text),erp_private.project_budget_waive(uuid,text),erp_private.project_budget_standard_set(uuid) TO erp_api;
