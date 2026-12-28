-- Post-filing VAT reconciliation, part 2 (person's request, 27 Dec 2026): every difference becomes a case with an owner, a treatment, a second person's check and, where the
-- specification asks for it, the approval of a Partner or a Tax Lead for VAT. Approved input VAT is reserved so that no invoice can be claimed twice, amended returns have their own
-- register, and reminders are sent inside Nexus. Nothing here files a return, posts a journal or changes a register, and every step is kept in vat_recon_events.
ALTER TABLE erp_private.vat_filed_returns ADD COLUMN credit_brought_forward numeric(16,2) CHECK(credit_brought_forward>=0),ADD COLUMN vat_withheld numeric(16,2) CHECK(vat_withheld>=0);
DO $patch$ DECLARE def text;patched text; BEGIN
 def:=pg_get_functiondef('erp_private.vat_return_record(uuid,jsonb,jsonb,jsonb)'::regprocedure);
 patched:=replace(replace(def,'claim_percentage,sections,note,prepared_by)','claim_percentage,sections,note,prepared_by,credit_brought_forward,vat_withheld)'),
  '''''),me.staff_id) RETURNING','''''),me.staff_id,(p_return->>''credit_brought_forward'')::numeric,(p_return->>''vat_withheld'')::numeric) RETURNING');
 IF patched NOT LIKE '%prepared_by,credit_brought_forward,vat_withheld)%' OR patched NOT LIKE '%''vat_withheld'')::numeric) RETURNING%' THEN RAISE EXCEPTION 'vat_return_record: insert not found'; END IF;EXECUTE patched;
END $patch$;

CREATE TABLE erp_private.vat_amendments(
 amendment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),client_id uuid NOT NULL REFERENCES erp_private.clients,project_id uuid NOT NULL REFERENCES erp_private.projects,
 period_month date NOT NULL CHECK(date_trunc('month',period_month)::date=period_month),
 status text NOT NULL DEFAULT 'Ready for approval' CHECK(status IN('Ready for approval','Waiting for tax agent','Approved','Submitted','Accepted','Rejected','Closed','Returned','Cancelled')),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 2000),comparison jsonb NOT NULL CHECK(jsonb_typeof(comparison)='object'),extra_vat numeric(16,2) NOT NULL,
 prepared_by uuid NOT NULL REFERENCES erp_private.staff_members,prepared_at timestamptz NOT NULL DEFAULT now(),
 checked_by uuid REFERENCES erp_private.staff_members,checked_at timestamptz,check_note text,agent_by uuid REFERENCES erp_private.staff_members,agent_at timestamptz,agent_note text,
 client_authorization text,sole_practitioner boolean NOT NULL DEFAULT false,
 submitted_by uuid REFERENCES erp_private.staff_members,submitted_on date,submission_reference text,outcome_by uuid REFERENCES erp_private.staff_members,outcome_on date,outcome_note text,assessment_reference text,
 payment_status text CHECK(payment_status IN('Not due','Unpaid','Paid')),payment_reference text,return_id uuid REFERENCES erp_private.vat_filed_returns,closed_by uuid REFERENCES erp_private.staff_members,closed_at timestamptz,closed_reason text,
 CHECK(sole_practitioner OR ((checked_by IS NULL OR checked_by<>prepared_by) AND (agent_by IS NULL OR (agent_by<>prepared_by AND agent_by<>checked_by)))),
 CHECK(status NOT IN('Approved','Submitted','Accepted','Closed') OR (checked_by IS NOT NULL AND agent_by IS NOT NULL)),
 CHECK(status NOT IN('Submitted','Accepted','Closed') OR (submitted_on IS NOT NULL AND length(btrim(submission_reference))>=3)),
 CHECK(status<>'Closed' OR (return_id IS NOT NULL AND outcome_on IS NOT NULL AND payment_status IN('Not due','Paid'))));
CREATE UNIQUE INDEX vat_amendments_one_open ON erp_private.vat_amendments(client_id,period_month) WHERE status IN('Ready for approval','Waiting for tax agent','Approved','Submitted','Accepted');
CREATE INDEX vat_amendments_client_idx ON erp_private.vat_amendments(client_id,period_month);
CREATE INDEX vat_amendments_project_idx ON erp_private.vat_amendments(project_id);

CREATE TABLE erp_private.vat_recon_cases(
 case_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),client_id uuid NOT NULL REFERENCES erp_private.clients,case_key text NOT NULL CHECK(length(case_key) BETWEEN 5 AND 400),
 side text NOT NULL CHECK(side IN('Sales','Purchases')),period_month date NOT NULL,rule text NOT NULL CHECK(rule ~ '^[SP]0[1-9]$'),title text NOT NULL,outcome text NOT NULL,severity text NOT NULL CHECK(severity IN('High','Medium','Low')),
 finding jsonb NOT NULL CHECK(jsonb_typeof(finding)='object'),facts text NOT NULL,state text NOT NULL,amount numeric(16,2) NOT NULL DEFAULT 0,target_month date,checkpoint_on date,limit_on date,
 status text NOT NULL DEFAULT 'New' CHECK(status IN('New','Assigned','Under review','Awaiting evidence','Ready for approval','Waiting for tax agent','Approved','Submitted','Reopened','Verified closed','No action','Expired')),
 owner_staff_id uuid REFERENCES erp_private.staff_members,waiting_for text,
 treatment text CHECK(treatment IN('Claim','Amend the return','Reverse in the open return','Declared in the lump sum','No action','Close as expired')),reason text,needs_agent boolean NOT NULL DEFAULT false,claim_amount numeric(16,2),
 allocation_section text,allocation_net numeric(16,2),allocation_vat numeric(16,2),
 proposed_by uuid REFERENCES erp_private.staff_members,proposed_at timestamptz,checked_by uuid REFERENCES erp_private.staff_members,checked_at timestamptz,agent_by uuid REFERENCES erp_private.staff_members,agent_at timestamptz,
 sole_practitioner boolean NOT NULL DEFAULT false,amendment_id uuid REFERENCES erp_private.vat_amendments,opened_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(client_id,case_key),
 CHECK(sole_practitioner OR ((checked_by IS NULL OR checked_by<>proposed_by) AND (agent_by IS NULL OR (agent_by<>proposed_by AND agent_by<>checked_by)))),
 CHECK(status NOT IN('Ready for approval','Waiting for tax agent','Approved','Submitted','No action','Expired') OR (treatment IS NOT NULL AND proposed_by IS NOT NULL)),
 CHECK(status NOT IN('Approved','No action','Expired') OR amendment_id IS NOT NULL OR (checked_by IS NOT NULL AND (agent_by IS NOT NULL OR NOT needs_agent))));
CREATE INDEX vat_recon_cases_work_idx ON erp_private.vat_recon_cases(client_id,status);
CREATE INDEX vat_recon_cases_owner_idx ON erp_private.vat_recon_cases(owner_staff_id) WHERE status NOT IN('Verified closed','No action','Expired');
CREATE INDEX vat_recon_cases_amendment_idx ON erp_private.vat_recon_cases(amendment_id) WHERE amendment_id IS NOT NULL;
-- One live reservation for one invoice (PIN, number and VAT category), whatever the month: the index itself refuses a second one when two people approve at the same moment.
CREATE TABLE erp_private.vat_claim_reservations(
 reservation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),client_id uuid NOT NULL REFERENCES erp_private.clients,case_id uuid NOT NULL REFERENCES erp_private.vat_recon_cases,invoice_key text NOT NULL,
 amount numeric(16,2) NOT NULL CHECK(amount>0),target_month date NOT NULL,status text NOT NULL DEFAULT 'Active' CHECK(status IN('Active','Filed','Released')),
 reserved_by uuid NOT NULL REFERENCES erp_private.staff_members,reserved_at timestamptz NOT NULL DEFAULT now(),ended_at timestamptz,filed_month date,CHECK((status='Active')=(ended_at IS NULL)),CHECK((status='Filed')=(filed_month IS NOT NULL)));
CREATE UNIQUE INDEX vat_claim_reservations_one ON erp_private.vat_claim_reservations(client_id,invoice_key) WHERE status='Active';
CREATE INDEX vat_claim_reservations_case_idx ON erp_private.vat_claim_reservations(case_id);
CREATE TABLE erp_private.vat_recon_evidence(
 evidence_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),client_id uuid NOT NULL REFERENCES erp_private.clients,case_id uuid REFERENCES erp_private.vat_recon_cases,amendment_id uuid REFERENCES erp_private.vat_amendments,return_id uuid REFERENCES erp_private.vat_filed_returns,
 kind text NOT NULL CHECK(kind IN('KRA acknowledgment','KRA assessment','Client authorization','Lump-sum working','Invoice or credit note','Letter or email','Payment slip','Other')),
 document_id uuid REFERENCES erp_private.documents,reference text,added_by uuid NOT NULL REFERENCES erp_private.staff_members,added_at timestamptz NOT NULL DEFAULT now(),
 CHECK(num_nonnulls(case_id,amendment_id,return_id)=1),CHECK(document_id IS NOT NULL OR length(btrim(coalesce(reference,'')))>=10),CHECK(length(reference)<=1000));
CREATE INDEX vat_recon_evidence_case_idx ON erp_private.vat_recon_evidence(case_id) WHERE case_id IS NOT NULL;
CREATE INDEX vat_recon_evidence_amendment_idx ON erp_private.vat_recon_evidence(amendment_id) WHERE amendment_id IS NOT NULL;
CREATE INDEX vat_recon_evidence_return_idx ON erp_private.vat_recon_evidence(return_id) WHERE return_id IS NOT NULL;
CREATE INDEX vat_recon_evidence_client_idx ON erp_private.vat_recon_evidence(client_id);
CREATE TABLE erp_private.vat_recon_events(
 event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,client_id uuid NOT NULL REFERENCES erp_private.clients,case_id uuid REFERENCES erp_private.vat_recon_cases,amendment_id uuid REFERENCES erp_private.vat_amendments,
 event text NOT NULL,status text,note text,details jsonb,actor_id uuid REFERENCES erp_private.staff_members,happened_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX vat_recon_events_case_idx ON erp_private.vat_recon_events(case_id) WHERE case_id IS NOT NULL;
CREATE INDEX vat_recon_events_amendment_idx ON erp_private.vat_recon_events(amendment_id) WHERE amendment_id IS NOT NULL;
CREATE INDEX vat_recon_events_client_idx ON erp_private.vat_recon_events(client_id,happened_at);
-- One reminder for one case, date and threshold, so that nothing is sent twice.
CREATE TABLE erp_private.vat_recon_alerts(
 case_id uuid NOT NULL REFERENCES erp_private.vat_recon_cases,client_id uuid NOT NULL REFERENCES erp_private.clients,kind text NOT NULL CHECK(kind IN('KRA six months','Legal limit','Escalated')),due_on date NOT NULL,threshold integer NOT NULL,sent_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(case_id,kind,due_on,threshold));
CREATE INDEX vat_recon_alerts_client_idx ON erp_private.vat_recon_alerts(client_id);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['vat_amendments','vat_recon_cases','vat_claim_reservations','vat_recon_evidence','vat_recon_events','vat_recon_alerts'] LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);EXECUTE format('GRANT SELECT ON erp_private.%I TO erp_api',t);
  EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR SELECT TO erp_api USING(client_id IN(SELECT x.client_id FROM erp_private.clients x WHERE erp_private.client_allowed(x.client_id)) AND (SELECT (erp_private.actor()).category_code) NOT IN(''INTERN'',''ADMIN''))',t||'_read',t);
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
 END LOOP;
END $$;
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.vat_amendments FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('amendment_id');
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.vat_claim_reservations FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('reservation_id');
CREATE FUNCTION erp_private.vat_recon_history_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ BEGIN RAISE EXCEPTION 'The history and evidence of a VAT case are never edited.' USING ERRCODE='23514'; END $$;
CREATE TRIGGER history_guard BEFORE UPDATE ON erp_private.vat_recon_events FOR EACH ROW EXECUTE FUNCTION erp_private.vat_recon_history_guard();
CREATE TRIGGER history_guard BEFORE UPDATE ON erp_private.vat_recon_evidence FOR EACH ROW EXECUTE FUNCTION erp_private.vat_recon_history_guard();
-- What was prepared for an amended return is kept as it was approved. Only the later steps are added.
CREATE FUNCTION erp_private.vat_amendment_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF (NEW.client_id,NEW.project_id,NEW.period_month,NEW.reason,NEW.comparison,NEW.extra_vat,NEW.prepared_by,NEW.prepared_at) IS DISTINCT FROM (OLD.client_id,OLD.project_id,OLD.period_month,OLD.reason,OLD.comparison,OLD.extra_vat,OLD.prepared_by,OLD.prepared_at) OR OLD.status IN('Closed','Returned','Cancelled','Rejected') THEN RAISE EXCEPTION 'This amended return is history and cannot be changed.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER vat_amendment_guard BEFORE UPDATE ON erp_private.vat_amendments FOR EACH ROW EXECUTE FUNCTION erp_private.vat_amendment_guard();

-- Who is acting, and one writer at a time for one client, so that figures are read and decided on in one step.
CREATE FUNCTION erp_private.vat_recon_enter(p_client uuid,p_checker boolean) RETURNS erp_private.staff_members LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me erp_private.staff_members:=erp_private.actor();
BEGIN
 IF me.staff_id IS NULL OR me.category_code NOT IN('PARTNER','MANAGER','SUPERVISOR','ASSISTANT') OR p_client IS NULL OR NOT erp_private.client_allowed(p_client) THEN RAISE EXCEPTION 'This client is unavailable to your account.' USING ERRCODE='42501'; END IF;
 IF p_checker AND me.category_code='ASSISTANT' THEN RAISE EXCEPTION 'A Supervisor, Manager or Partner decides on this.' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_client||':vat-recon',0));RETURN me;
END $$;
CREATE FUNCTION erp_private.vat_recon_alone(p_staff uuid,p_client uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM erp_private.client_firm_links l WHERE l.client_id=p_client AND l.deleted_at IS NULL AND erp_private.month_alone(p_staff,l.firm_id))
  AND NOT EXISTS(SELECT 1 FROM erp_private.client_firm_links l JOIN erp_private.staff_firm_access f ON f.firm_id=l.firm_id AND f.deleted_at IS NULL JOIN erp_private.staff_members s ON s.staff_id=f.staff_id WHERE l.client_id=p_client AND l.deleted_at IS NULL AND s.staff_id<>p_staff AND s.access_status='Active' AND s.deleted_at IS NULL)
$$;
-- Raises unless this person may decide on that person's work. Returns true when the only active Partner decides on their own work, which needs a written reason.
CREATE FUNCTION erp_private.vat_recon_second(p_client uuid,p_me uuid,p_others uuid[],p_note text) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT p_me=ANY(array_remove(p_others,NULL)) THEN RETURN false; END IF;
 IF NOT erp_private.vat_recon_alone(p_me,p_client) THEN RAISE EXCEPTION 'You already acted on this. A different person takes this step.' USING ERRCODE='42501'; END IF;
 IF length(btrim(coalesce(p_note,'')))<10 THEN RAISE EXCEPTION 'You are the only active staff member, so give the reason (at least 10 characters).' USING ERRCODE='23514'; END IF;
 RETURN true;
END $$;
CREATE FUNCTION erp_private.vat_recon_event(p_client uuid,p_case uuid,p_amendment uuid,p_event text,p_status text,p_note text,p_details jsonb,p_system boolean DEFAULT false) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 INSERT INTO erp_private.vat_recon_events(client_id,case_id,amendment_id,event,status,note,details,actor_id) VALUES(p_client,p_case,p_amendment,p_event,p_status,nullif(btrim(coalesce(p_note,'')),''),p_details,CASE WHEN p_system THEN NULL ELSE (erp_private.actor()).staff_id END)
$$;
-- Reminders stay inside Nexus. Team: the people in charge of the client's tax work. Lead: Partners and the Tax Leads for VAT who can reach the client's firm. Messages carry no PIN.
CREATE FUNCTION erp_private.vat_recon_notify(p_client uuid,p_lead boolean,p_also uuid[],p_message text,p_key text) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n integer; today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;
BEGIN
 WITH people AS(
  SELECT unnest(p_also) staff_id
  UNION SELECT c.owner_staff_id FROM erp_private.clients c WHERE c.client_id=p_client AND NOT p_lead
  UNION SELECT p.owner_staff_id FROM erp_private.projects p WHERE p.client_id=p_client AND p.service_code='TAX-COMP' AND p.deleted_at IS NULL AND p.status<>'Archived' AND NOT p_lead
  UNION SELECT m.staff_id FROM erp_private.staff_members m WHERE p_lead AND (m.category_code='PARTNER' OR m.category_code='MANAGER' AND EXISTS(SELECT 1 FROM erp_private.engagement_tax_managers t WHERE t.staff_id=m.staff_id AND t.project_id IS NULL AND t.ended_at IS NULL AND t.starts_on<=today AND (t.ends_on IS NULL OR t.ends_on>=today) AND (t.tax_types='{}' OR 'VAT'=ANY(t.tax_types))))
 ),live AS(SELECT p.staff_id FROM people p JOIN erp_private.staff_members m USING(staff_id) WHERE m.access_status='Active' AND m.deleted_at IS NULL
   AND EXISTS(SELECT 1 FROM erp_private.client_firm_links l JOIN erp_private.staff_firm_access f ON f.firm_id=l.firm_id AND f.deleted_at IS NULL WHERE l.client_id=p_client AND l.deleted_at IS NULL AND f.staff_id=p.staff_id)
 ),ins AS(INSERT INTO erp_private.notifications(recipient_id,message,event_key) SELECT staff_id,p_message,'vatrecon:'||p_key||':'||staff_id FROM live ON CONFLICT(event_key) DO NOTHING RETURNING 1)
 SELECT count(*) INTO n FROM ins;RETURN n;
END $$;
CREATE FUNCTION erp_private.vat_reservation_end(p_case uuid,p_status text,p_month date) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 UPDATE erp_private.vat_claim_reservations SET status=p_status,ended_at=now(),filed_month=p_month WHERE case_id=p_case AND status='Active'
$$;
CREATE FUNCTION erp_private.vat_case_reopen(p_case uuid,p_status text,p_event text,p_note text,p_system boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c erp_private.vat_recon_cases;
BEGIN
 SELECT * INTO c FROM erp_private.vat_recon_cases WHERE case_id=p_case FOR UPDATE;
 PERFORM erp_private.vat_reservation_end(p_case,'Released',NULL);
 -- The earlier proposal and approvals stay readable in the event.
 PERFORM erp_private.vat_recon_event(c.client_id,p_case,c.amendment_id,p_event,p_status,p_note,to_jsonb(c)-'finding'-'facts'-'state',p_system);
 UPDATE erp_private.vat_recon_cases SET status=p_status,treatment=NULL,reason=NULL,needs_agent=false,claim_amount=NULL,allocation_section=NULL,allocation_net=NULL,allocation_vat=NULL,proposed_by=NULL,proposed_at=NULL,checked_by=NULL,checked_at=NULL,agent_by=NULL,agent_at=NULL,sole_practitioner=false,amendment_id=NULL,waiting_for=NULL,updated_at=now() WHERE case_id=p_case;
END $$;
CREATE FUNCTION erp_private.vat_amendment_drop(p_amendment uuid,p_status text,p_event text,p_note text,p_system boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.vat_amendments;x uuid;
BEGIN
 UPDATE erp_private.vat_amendments SET status=p_status,closed_reason=p_note,closed_at=now(),closed_by=CASE WHEN p_system THEN NULL ELSE (erp_private.actor()).staff_id END WHERE amendment_id=p_amendment RETURNING * INTO a;
 PERFORM erp_private.vat_recon_event(a.client_id,NULL,p_amendment,p_event,p_status,p_note,NULL,p_system);
 FOR x IN SELECT case_id FROM erp_private.vat_recon_cases WHERE amendment_id=p_amendment LOOP PERFORM erp_private.vat_case_reopen(x,'Reopened',p_event,p_note,p_system); END LOOP;
END $$;

-- Brings the cases in line with the differences found now. The findings are worked out by the server from the records on file; a person never types them.
-- A listed row opens a case, refreshes it, or reopens it when its figures changed. A row that a confirmed return settles is closed. A case is never dropped because it is missing from a later file.
CREATE FUNCTION erp_private.vat_cases_sync(p_client uuid,p_rows jsonb,p_settled jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me erp_private.staff_members:=erp_private.vat_recon_enter(p_client,false);r record;o uuid;opened int:=0;reopened int:=0;closed int:=0;urgent int;ids uuid[];firm text;
BEGIN
 IF jsonb_array_length(p_rows)>10000 OR jsonb_array_length(p_settled)>20000 THEN RAISE EXCEPTION 'Too many differences for one update.' USING ERRCODE='23514'; END IF;
 SELECT c.owner_staff_id INTO o FROM erp_private.clients c JOIN erp_private.staff_members m ON m.staff_id=c.owner_staff_id AND m.access_status='Active' AND m.deleted_at IS NULL WHERE c.client_id=p_client;
 FOR r IN SELECT c.case_id,c.status,c.amendment_id,c.facts old_facts,c.state old_state,c.rule old_rule,x.*,a.status amendment_status FROM jsonb_to_recordset(p_rows) x(key text,facts text,state text,rule text,hold boolean) JOIN erp_private.vat_recon_cases c ON c.client_id=p_client AND c.case_key=x.key LEFT JOIN erp_private.vat_amendments a ON a.amendment_id=c.amendment_id LOOP
  IF r.status='Verified closed' OR (r.status IN('No action','Expired') AND r.old_facts<>r.facts) OR (r.amendment_id IS NULL AND NOT coalesce(r.hold,false) AND r.status IN('Ready for approval','Waiting for tax agent','Approved') AND r.old_state<>r.state) THEN
   PERFORM erp_private.vat_case_reopen(r.case_id,'Reopened','Reopened','The figures or the position changed since this was decided.',true);reopened:=reopened+1;
  ELSIF r.amendment_id IS NOT NULL AND r.amendment_status IN('Ready for approval','Waiting for tax agent','Approved') AND r.old_facts<>r.facts AND EXISTS(SELECT 1 FROM erp_private.vat_amendments a WHERE a.amendment_id=r.amendment_id AND a.status<>'Returned') THEN
   PERFORM erp_private.vat_amendment_drop(r.amendment_id,'Returned','Returned: figures changed','KRA or client figures behind this amended return changed. Prepare it again.',true);reopened:=reopened+1;
  ELSIF r.old_facts<>r.facts OR r.old_rule<>r.rule THEN PERFORM erp_private.vat_recon_event(p_client,r.case_id,NULL,'Figures updated',r.status,'Rule '||r.old_rule||' to '||r.rule,NULL,true);
  END IF;
 END LOOP;
 UPDATE erp_private.vat_recon_cases c SET rule=x.rule,title=x.title,outcome=x.outcome,severity=x.severity,finding=x.finding,facts=x.facts,state=x.state,period_month=x.period_month,amount=x.amount,target_month=x.target_month,checkpoint_on=x.checkpoint_on,limit_on=x.limit_on,updated_at=now()
  FROM jsonb_to_recordset(p_rows) x(key text,period_month date,rule text,title text,outcome text,severity text,finding jsonb,facts text,state text,amount numeric,target_month date,checkpoint_on date,limit_on date)
  WHERE c.client_id=p_client AND c.case_key=x.key AND c.state<>x.state AND c.status IN('New','Assigned','Under review','Awaiting evidence','Reopened');
 WITH ins AS(INSERT INTO erp_private.vat_recon_cases(client_id,case_key,side,period_month,rule,title,outcome,severity,finding,facts,state,amount,target_month,checkpoint_on,limit_on,owner_staff_id,status)
  SELECT p_client,x.key,x.side,x.period_month,x.rule,x.title,x.outcome,x.severity,x.finding,x.facts,x.state,x.amount,x.target_month,x.checkpoint_on,x.limit_on,o,CASE WHEN o IS NULL THEN 'New' ELSE 'Assigned' END
  FROM jsonb_to_recordset(p_rows) x(key text,side text,period_month date,rule text,title text,outcome text,severity text,finding jsonb,facts text,state text,amount numeric,target_month date,checkpoint_on date,limit_on date) ON CONFLICT(client_id,case_key) DO NOTHING RETURNING case_id,status,rule,severity),
 ev AS(INSERT INTO erp_private.vat_recon_events(client_id,case_id,event,status) SELECT p_client,case_id,'Opened',status FROM ins)
 SELECT count(*),count(*) FILTER(WHERE severity='High' AND rule IN('S02','P02','P07')),array_agg(case_id) INTO opened,urgent,ids FROM ins;
 FOR r IN SELECT c.case_id,c.client_id,x.month FROM jsonb_to_recordset(p_settled) x(key text,month date) JOIN erp_private.vat_recon_cases c ON c.client_id=p_client AND c.case_key=x.key WHERE c.status NOT IN('Verified closed','No action','Expired') AND c.amendment_id IS NULL LOOP
  PERFORM erp_private.vat_reservation_end(r.case_id,CASE WHEN r.month IS NULL THEN 'Released' ELSE 'Filed' END,r.month);
  UPDATE erp_private.vat_recon_cases SET status='Verified closed',updated_at=now() WHERE case_id=r.case_id;
  PERFORM erp_private.vat_recon_event(p_client,r.case_id,NULL,'Settled by the records','Verified closed',CASE WHEN r.month IS NULL THEN 'The records now agree with a confirmed return.' ELSE 'Claimed in the confirmed return for '||to_char(r.month,'Mon YYYY')||'.' END,NULL,true);closed:=closed+1;
 END LOOP;
 IF urgent>0 THEN SELECT company_name INTO firm FROM erp_private.clients WHERE client_id=p_client;
  PERFORM erp_private.vat_recon_notify(p_client,false,ARRAY[o],firm||': '||urgent||' urgent VAT '||CASE WHEN urgent=1 THEN 'difference' ELSE 'differences' END||' found after filing (missing sale, double claim or credit note). Open VAT reconciliation in the Tax working area.','urgent:'||p_client||':'||md5(ids::text)); END IF;
 RETURN jsonb_build_object('opened',opened,'reopened',reopened,'closed',closed);
END $$;

CREATE FUNCTION erp_private.vat_evidence_add(p_target text,p_id uuid,p_kind text,p_document uuid,p_reference text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cid uuid;me erp_private.staff_members;e uuid;
BEGIN
 IF p_target='case' THEN SELECT client_id INTO cid FROM erp_private.vat_recon_cases WHERE case_id=p_id; ELSIF p_target='amendment' THEN SELECT client_id INTO cid FROM erp_private.vat_amendments WHERE amendment_id=p_id; ELSIF p_target='return' THEN SELECT client_id INTO cid FROM erp_private.vat_filed_returns WHERE return_id=p_id; END IF;
 me:=erp_private.vat_recon_enter(cid,false);
 IF p_document IS NOT NULL AND NOT erp_private.kra_document_ok(p_document,cid) THEN RAISE EXCEPTION 'Choose a document of this client.' USING ERRCODE='42501'; END IF;
 IF p_document IS NULL AND length(btrim(coalesce(p_reference,'')))<10 THEN RAISE EXCEPTION 'Choose a document, or say where the evidence is kept (at least 10 characters).' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.vat_recon_evidence(client_id,case_id,amendment_id,return_id,kind,document_id,reference,added_by) VALUES(cid,CASE WHEN p_target='case' THEN p_id END,CASE WHEN p_target='amendment' THEN p_id END,CASE WHEN p_target='return' THEN p_id END,p_kind,p_document,nullif(btrim(coalesce(p_reference,'')),''),me.staff_id) RETURNING evidence_id INTO e;
 PERFORM erp_private.vat_recon_event(cid,CASE WHEN p_target='case' THEN p_id END,CASE WHEN p_target='amendment' THEN p_id END,'Evidence added',NULL,p_kind||coalesce(': '||nullif(btrim(p_reference),''),''),jsonb_build_object('evidence_id',e,'return_id',CASE WHEN p_target='return' THEN p_id END));
 RETURN e;
END $$;
-- The preparer's steps: assign, start, wait, propose, withdraw. Release takes back an approved claim or reversal and belongs to a checker.
CREATE FUNCTION erp_private.vat_case_step(p_case uuid,p_step text,p_data jsonb) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c erp_private.vat_recon_cases;me erp_private.staff_members;why text:=nullif(btrim(coalesce(p_data->>'note','')),'');who uuid;t text:=p_data->>'treatment';today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;
BEGIN
 SELECT client_id INTO who FROM erp_private.vat_recon_cases WHERE case_id=p_case;me:=erp_private.vat_recon_enter(who,p_step='release');
 SELECT * INTO c FROM erp_private.vat_recon_cases WHERE case_id=p_case FOR UPDATE;
 IF p_step='release' THEN
  IF c.status<>'Approved' OR c.amendment_id IS NOT NULL THEN RAISE EXCEPTION 'Only an approved claim or reversal can be released.' USING ERRCODE='23514'; END IF;
  IF length(coalesce(why,''))<10 THEN RAISE EXCEPTION 'Give the reason (at least 10 characters).' USING ERRCODE='23514'; END IF;
  PERFORM erp_private.vat_case_reopen(p_case,'Reopened','Released',why,false);RETURN 'Reopened';
 END IF;
 IF p_step='withdraw' THEN
  IF c.status NOT IN('Ready for approval','Waiting for tax agent') OR c.amendment_id IS NOT NULL THEN RAISE EXCEPTION 'There is no proposal to withdraw.' USING ERRCODE='23514'; END IF;
  IF c.proposed_by<>me.staff_id AND me.category_code='ASSISTANT' THEN RAISE EXCEPTION 'The person who proposed this, or a reviewer, withdraws it.' USING ERRCODE='42501'; END IF;
  PERFORM erp_private.vat_case_reopen(p_case,'Under review','Proposal withdrawn',why,false);RETURN 'Under review';
 END IF;
 IF c.status IN('Verified closed','No action','Expired') THEN RAISE EXCEPTION 'This case is closed.' USING ERRCODE='23514'; END IF;
 IF p_step='assign' THEN
  who:=(p_data->>'owner_staff_id')::uuid;
  IF me.category_code='ASSISTANT' AND who<>me.staff_id THEN RAISE EXCEPTION 'A Supervisor, Manager or Partner gives a case to someone else.' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS(SELECT 1 FROM erp_private.vat_case_people(c.client_id) x WHERE x.staff_id=who) THEN RAISE EXCEPTION 'Choose an active staff member who works on this client.' USING ERRCODE='23514'; END IF;
  UPDATE erp_private.vat_recon_cases SET owner_staff_id=who,status=CASE WHEN status='New' THEN 'Assigned' ELSE status END,updated_at=now() WHERE case_id=p_case RETURNING status INTO t;
  PERFORM erp_private.vat_recon_event(c.client_id,p_case,NULL,'Assigned to '||erp_private.staff_name(who),t,why,NULL);
  IF who<>me.staff_id THEN PERFORM erp_private.vat_recon_assigned(p_case,who); END IF;RETURN t;
 END IF;
 IF c.status NOT IN('New','Assigned','Under review','Awaiting evidence','Reopened') THEN RAISE EXCEPTION 'This case is with a reviewer or already approved.' USING ERRCODE='23514'; END IF;
 IF p_step='start' THEN UPDATE erp_private.vat_recon_cases SET status='Under review',waiting_for=NULL,updated_at=now() WHERE case_id=p_case;PERFORM erp_private.vat_recon_event(c.client_id,p_case,NULL,'Review started','Under review',why,NULL);RETURN 'Under review'; END IF;
 IF p_step='wait' THEN
  IF length(coalesce(why,''))<5 THEN RAISE EXCEPTION 'Say what you asked for and from whom.' USING ERRCODE='23514'; END IF;
  UPDATE erp_private.vat_recon_cases SET status='Awaiting evidence',waiting_for=why,updated_at=now() WHERE case_id=p_case;PERFORM erp_private.vat_recon_event(c.client_id,p_case,NULL,'Waiting for evidence','Awaiting evidence',why,NULL);RETURN 'Awaiting evidence';
 END IF;
 IF p_step<>'propose' THEN RAISE EXCEPTION 'Unknown step.' USING ERRCODE='23514'; END IF;
 IF t IS NULL OR t='Amend the return' THEN RAISE EXCEPTION 'An amended return is prepared from the month, with all its invoices together.' USING ERRCODE='23514'; END IF;
 IF length(coalesce(why,''))<10 THEN RAISE EXCEPTION 'Give the reason (at least 10 characters).' USING ERRCODE='23514'; END IF;
 IF t IN('No action','Declared in the lump sum') AND NOT EXISTS(SELECT 1 FROM erp_private.vat_recon_evidence WHERE case_id=p_case) THEN RAISE EXCEPTION 'Add the evidence first.' USING ERRCODE='23514'; END IF;
 IF t='Claim' AND (c.side<>'Purchases' OR coalesce((p_data->>'amount')::numeric,0)<=0 OR c.limit_on IS NULL OR c.limit_on<today OR p_data->>'target_month' IS NULL) THEN RAISE EXCEPTION 'This input VAT cannot be claimed.' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.vat_recon_cases SET status='Ready for approval',treatment=t,reason=why,needs_agent=coalesce((p_data->>'needs_agent')::boolean,true),claim_amount=(p_data->>'amount')::numeric,target_month=coalesce((p_data->>'target_month')::date,target_month),
  allocation_section=p_data->>'section',allocation_net=(p_data->>'allocation_net')::numeric,allocation_vat=(p_data->>'allocation_vat')::numeric,proposed_by=me.staff_id,proposed_at=now(),waiting_for=NULL,updated_at=now() WHERE case_id=p_case;
 PERFORM erp_private.vat_recon_event(c.client_id,p_case,NULL,'Proposed: '||t,'Ready for approval',why,p_data-'note');RETURN 'Ready for approval';
END $$;
CREATE FUNCTION erp_private.vat_case_people(p_client uuid) RETURNS TABLE(staff_id uuid,full_name text,category_code text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT m.staff_id,m.full_name,m.category_code FROM erp_private.staff_members m WHERE erp_private.client_allowed(p_client) AND (erp_private.actor()).category_code IN('PARTNER','MANAGER','SUPERVISOR','ASSISTANT') AND m.access_status='Active' AND m.deleted_at IS NULL AND m.category_code IN('PARTNER','MANAGER','SUPERVISOR','ASSISTANT')
  AND EXISTS(SELECT 1 FROM erp_private.client_firm_links l JOIN erp_private.staff_firm_access f ON f.firm_id=l.firm_id AND f.deleted_at IS NULL WHERE l.client_id=p_client AND l.deleted_at IS NULL AND f.staff_id=m.staff_id)
  AND (m.category_code<>'ASSISTANT' OR m.staff_id=(SELECT owner_staff_id FROM erp_private.clients WHERE client_id=p_client) OR EXISTS(SELECT 1 FROM erp_private.project_assignments x JOIN erp_private.projects p USING(project_id) WHERE p.client_id=p_client AND p.deleted_at IS NULL AND x.staff_id=m.staff_id AND x.deleted_at IS NULL)) ORDER BY m.full_name
$$;
CREATE FUNCTION erp_private.vat_recon_assigned(p_case uuid,p_staff uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 INSERT INTO erp_private.notifications(recipient_id,message,event_key) SELECT p_staff,cl.company_name||': a VAT case was given to you ('||c.title||', '||to_char(c.period_month,'Mon YYYY')||').','vatrecon:assign:'||p_case||':'||p_staff||':'||to_char(now(),'YYYYMMDD') FROM erp_private.vat_recon_cases c JOIN erp_private.clients cl USING(client_id) WHERE c.case_id=p_case ON CONFLICT(event_key) DO NOTHING
$$;
-- Puts an approved treatment into effect: a claim is reserved, a lump sum allocated within what was filed, or the case is closed.
CREATE FUNCTION erp_private.vat_case_finish(p_case uuid,p_cap jsonb) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c erp_private.vat_recon_cases;s text;n numeric;v numeric;
BEGIN
 SELECT * INTO c FROM erp_private.vat_recon_cases WHERE case_id=p_case;s:=CASE c.treatment WHEN 'Close as expired' THEN 'Expired' WHEN 'No action' THEN 'No action' WHEN 'Declared in the lump sum' THEN 'No action' ELSE 'Approved' END;
 IF c.treatment='Claim' THEN
  IF c.limit_on IS NULL OR c.limit_on<(now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'The ordinary legal limit has passed. No approval can go past it.' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM erp_private.vat_claim_reservations WHERE client_id=c.client_id AND invoice_key=c.finding->>'key' AND status='Active') THEN RAISE EXCEPTION 'This invoice is already reserved for a claim.' USING ERRCODE='23514'; END IF;
  INSERT INTO erp_private.vat_claim_reservations(client_id,case_id,invoice_key,amount,target_month,reserved_by) VALUES(c.client_id,p_case,c.finding->>'key',c.claim_amount,c.target_month,(erp_private.actor()).staff_id);
 ELSIF c.treatment='Declared in the lump sum' THEN
  SELECT coalesce(sum(allocation_net),0),coalesce(sum(allocation_vat),0) INTO n,v FROM erp_private.vat_recon_cases WHERE client_id=c.client_id AND period_month=c.period_month AND allocation_section=c.allocation_section AND status='No action' AND treatment='Declared in the lump sum';
  IF n+c.allocation_net>coalesce((p_cap->>'net')::numeric,0)+0.01 OR v+c.allocation_vat>coalesce((p_cap->>'vat')::numeric,0)+0.01 THEN RAISE EXCEPTION 'The invoices put into this lump sum would be more than the lump sum itself.' USING ERRCODE='23514'; END IF;
 END IF;
 UPDATE erp_private.vat_recon_cases SET status=s,updated_at=now() WHERE case_id=p_case;RETURN s;
END $$;
CREATE FUNCTION erp_private.vat_case_decide(p_case uuid,p_agent boolean,p_approve boolean,p_note text,p_cap jsonb) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c erp_private.vat_recon_cases;me erp_private.staff_members;alone boolean;cid uuid;s text;
BEGIN
 SELECT client_id INTO cid FROM erp_private.vat_recon_cases WHERE case_id=p_case;me:=erp_private.vat_recon_enter(cid,true);SELECT * INTO c FROM erp_private.vat_recon_cases WHERE case_id=p_case FOR UPDATE;
 IF c.amendment_id IS NOT NULL THEN RAISE EXCEPTION 'This case is decided with its amended return.' USING ERRCODE='23514'; END IF;
 IF c.status<>(CASE WHEN p_agent THEN 'Waiting for tax agent' ELSE 'Ready for approval' END) THEN RAISE EXCEPTION 'This case was already decided or is not ready.' USING ERRCODE='23514'; END IF;
 IF p_agent AND NOT erp_private.tax_rules_approver_for('VAT') THEN RAISE EXCEPTION 'A Partner, or a Manager named as a Tax Lead for VAT, takes this step.' USING ERRCODE='42501'; END IF;
 alone:=erp_private.vat_recon_second(cid,me.staff_id,CASE WHEN p_agent THEN ARRAY[c.proposed_by,c.checked_by] ELSE ARRAY[c.proposed_by] END,p_note);
 IF NOT p_approve THEN
  IF length(btrim(coalesce(p_note,'')))<10 THEN RAISE EXCEPTION 'Give the reason (at least 10 characters).' USING ERRCODE='23514'; END IF;
  PERFORM erp_private.vat_case_reopen(p_case,'Under review',CASE WHEN p_agent THEN 'Returned by the tax agent' ELSE 'Returned by the checker' END,p_note,false);RETURN 'Under review';
 END IF;
 IF p_agent THEN UPDATE erp_private.vat_recon_cases SET agent_by=me.staff_id,agent_at=now(),sole_practitioner=sole_practitioner OR alone WHERE case_id=p_case;
 ELSE UPDATE erp_private.vat_recon_cases SET checked_by=me.staff_id,checked_at=now(),sole_practitioner=sole_practitioner OR alone WHERE case_id=p_case; END IF;
 IF NOT p_agent AND c.needs_agent THEN s:='Waiting for tax agent';UPDATE erp_private.vat_recon_cases SET status=s,updated_at=now() WHERE case_id=p_case; ELSE s:=erp_private.vat_case_finish(p_case,p_cap); END IF;
 PERFORM erp_private.vat_recon_event(cid,p_case,NULL,CASE WHEN p_agent THEN 'Approved by the tax agent' ELSE 'Checked' END,s,p_note,jsonb_build_object('sole_practitioner',alone));RETURN s;
END $$;

CREATE FUNCTION erp_private.vat_amendment_prepare(p_client uuid,p_project uuid,p_month date,p_cases uuid[],p_reason text,p_comparison jsonb,p_extra numeric) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me erp_private.staff_members:=erp_private.vat_recon_enter(p_client,false);a uuid;
BEGIN
 IF NOT erp_private.project_allowed(p_project) OR NOT EXISTS(SELECT 1 FROM erp_private.projects WHERE project_id=p_project AND client_id=p_client AND deleted_at IS NULL AND status<>'Archived') THEN RAISE EXCEPTION 'Choose an open engagement of this client.' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.vat_amendments WHERE client_id=p_client AND period_month=p_month AND status IN('Ready for approval','Waiting for tax agent','Approved','Submitted','Accepted')) THEN RAISE EXCEPTION 'This month already has an amended return in progress.' USING ERRCODE='23514'; END IF;
 IF coalesce(cardinality(p_cases),0)=0 OR (SELECT count(*) FROM erp_private.vat_recon_cases WHERE case_id=ANY(p_cases) AND client_id=p_client AND period_month=p_month AND amendment_id IS NULL AND status IN('New','Assigned','Under review','Awaiting evidence','Reopened'))<>cardinality(p_cases) THEN RAISE EXCEPTION 'Choose open cases of this month that are not already with a reviewer.' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.vat_amendments(client_id,project_id,period_month,reason,comparison,extra_vat,prepared_by) VALUES(p_client,p_project,p_month,btrim(p_reason),p_comparison,p_extra,me.staff_id) RETURNING amendment_id INTO a;
 UPDATE erp_private.vat_recon_cases SET status='Ready for approval',treatment='Amend the return',reason=btrim(p_reason),needs_agent=true,proposed_by=me.staff_id,proposed_at=now(),amendment_id=a,waiting_for=NULL,updated_at=now() WHERE case_id=ANY(p_cases);
 INSERT INTO erp_private.vat_recon_events(client_id,case_id,amendment_id,event,status,note,actor_id) SELECT p_client,x,a,'Put on an amended return','Ready for approval',p_reason,me.staff_id FROM unnest(p_cases) x;
 PERFORM erp_private.vat_recon_event(p_client,NULL,a,'Prepared','Ready for approval',p_reason,NULL);RETURN a;
END $$;
-- check, agent, return, cancel, submit, outcome, payment, close: each once, in order, by the person allowed to take it.
CREATE FUNCTION erp_private.vat_amendment_step(p_amendment uuid,p_step text,p_data jsonb) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.vat_amendments;me erp_private.staff_members;cid uuid;why text:=nullif(btrim(coalesce(p_data->>'note','')),'');alone boolean:=false;d date:=(p_data->>'on')::date;today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;ref text:=nullif(btrim(coalesce(p_data->>'reference','')),'');s text;
BEGIN
 SELECT client_id INTO cid FROM erp_private.vat_amendments WHERE amendment_id=p_amendment;me:=erp_private.vat_recon_enter(cid,p_step NOT IN('submit','outcome','payment'));SELECT * INTO a FROM erp_private.vat_amendments WHERE amendment_id=p_amendment FOR UPDATE;
 IF p_step IN('check','agent') THEN
  IF a.status<>(CASE p_step WHEN 'check' THEN 'Ready for approval' ELSE 'Waiting for tax agent' END) THEN RAISE EXCEPTION 'This amended return was already decided or is not ready.' USING ERRCODE='23514'; END IF;
  IF p_step='agent' AND NOT erp_private.tax_rules_approver_for('VAT') THEN RAISE EXCEPTION 'A Partner, or a Manager named as a Tax Lead for VAT, takes this step.' USING ERRCODE='42501'; END IF;
  alone:=erp_private.vat_recon_second(cid,me.staff_id,CASE p_step WHEN 'check' THEN ARRAY[a.prepared_by] ELSE ARRAY[a.prepared_by,a.checked_by] END,why);
  IF p_step='check' THEN s:='Waiting for tax agent';UPDATE erp_private.vat_amendments SET status=s,checked_by=me.staff_id,checked_at=now(),check_note=why,sole_practitioner=sole_practitioner OR alone WHERE amendment_id=p_amendment;
  ELSE
   IF length(btrim(coalesce(p_data->>'client_authorization','')))<10 THEN RAISE EXCEPTION 'Record how the client agreed to the amended return, or why no agreement is needed (at least 10 characters).' USING ERRCODE='23514'; END IF;
   s:='Approved';UPDATE erp_private.vat_amendments SET status=s,agent_by=me.staff_id,agent_at=now(),agent_note=why,client_authorization=btrim(p_data->>'client_authorization'),sole_practitioner=sole_practitioner OR alone WHERE amendment_id=p_amendment;
  END IF;
  UPDATE erp_private.vat_recon_cases SET status=s,updated_at=now(),sole_practitioner=sole_practitioner OR alone,checked_by=CASE WHEN p_step='check' THEN me.staff_id ELSE checked_by END,checked_at=CASE WHEN p_step='check' THEN now() ELSE checked_at END,agent_by=CASE WHEN p_step='agent' THEN me.staff_id END,agent_at=CASE WHEN p_step='agent' THEN now() END WHERE amendment_id=p_amendment;
 ELSIF p_step IN('return','cancel') THEN
  IF a.status NOT IN('Ready for approval','Waiting for tax agent','Approved') THEN RAISE EXCEPTION 'Only an amended return that was not submitted can be sent back.' USING ERRCODE='23514'; END IF;
  IF length(coalesce(why,''))<10 THEN RAISE EXCEPTION 'Give the reason (at least 10 characters).' USING ERRCODE='23514'; END IF;
  s:=CASE p_step WHEN 'return' THEN 'Returned' ELSE 'Cancelled' END;PERFORM erp_private.vat_amendment_drop(p_amendment,s,CASE p_step WHEN 'return' THEN 'Returned by the reviewer' ELSE 'Cancelled' END,why,false);RETURN s;
 ELSIF p_step='submit' THEN
  IF a.status<>'Approved' THEN RAISE EXCEPTION 'The tax agent approves the amended return before it is submitted.' USING ERRCODE='23514'; END IF;
  IF d IS NULL OR d>today OR d<(a.agent_at AT TIME ZONE 'Africa/Nairobi')::date OR length(coalesce(ref,''))<3 THEN RAISE EXCEPTION 'Enter the KRA reference and the date it was submitted, on or after the approval and not in the future.' USING ERRCODE='23514'; END IF;
  s:='Submitted';UPDATE erp_private.vat_amendments SET status=s,submitted_by=me.staff_id,submitted_on=d,submission_reference=ref WHERE amendment_id=p_amendment;UPDATE erp_private.vat_recon_cases SET status=s,updated_at=now() WHERE amendment_id=p_amendment;
 ELSIF p_step='outcome' THEN
  IF a.status<>'Submitted' THEN RAISE EXCEPTION 'Record the submission first.' USING ERRCODE='23514'; END IF;
  IF d IS NULL OR d>today OR d<a.submitted_on THEN RAISE EXCEPTION 'Enter the date of KRA''s answer.' USING ERRCODE='23514'; END IF;
  s:=p_data->>'outcome';IF s IS NULL OR s NOT IN('Accepted','Rejected') THEN RAISE EXCEPTION 'Choose accepted or rejected.' USING ERRCODE='23514'; END IF;
  UPDATE erp_private.vat_amendments SET outcome_by=me.staff_id,outcome_on=d,outcome_note=why,assessment_reference=ref WHERE amendment_id=p_amendment;
  IF s='Rejected' THEN IF length(coalesce(why,''))<10 THEN RAISE EXCEPTION 'Record why KRA rejected it (at least 10 characters).' USING ERRCODE='23514'; END IF;PERFORM erp_private.vat_amendment_drop(p_amendment,'Rejected','Rejected by KRA',why,false);RETURN s; END IF;
  UPDATE erp_private.vat_amendments SET status=s WHERE amendment_id=p_amendment;
 ELSIF p_step='payment' THEN
  IF a.status NOT IN('Submitted','Accepted') THEN RAISE EXCEPTION 'Record the submission first.' USING ERRCODE='23514'; END IF;
  s:=a.status;IF p_data->>'payment_status'='Paid' AND length(coalesce(ref,''))<3 THEN RAISE EXCEPTION 'Enter the payment reference.' USING ERRCODE='23514'; END IF;
  IF p_data->>'payment_status'='Not due' AND coalesce((a.comparison->>'extra_payable')::numeric,1)>0 AND length(coalesce(why,''))<10 THEN RAISE EXCEPTION 'The comparison shows extra VAT to pay, or could not work it out. Say why nothing is due (at least 10 characters).' USING ERRCODE='23514'; END IF;
  UPDATE erp_private.vat_amendments SET payment_status=p_data->>'payment_status',payment_reference=ref WHERE amendment_id=p_amendment;why:=concat_ws(': ',p_data->>'payment_status',ref,why);
 ELSIF p_step='close' THEN
  IF a.status<>'Accepted' OR coalesce(a.payment_status,'Unpaid') NOT IN('Not due','Paid') THEN RAISE EXCEPTION 'Close it after KRA accepted it and the payment is recorded as paid or not due.' USING ERRCODE='23514'; END IF;
  SELECT return_id INTO cid FROM erp_private.vat_filed_returns r WHERE r.client_id=a.client_id AND r.period_month=a.period_month AND r.amendment_no>0 AND r.status='Confirmed' AND r.filed_on>=a.submitted_on ORDER BY r.amendment_no DESC LIMIT 1;
  IF cid IS NULL THEN RAISE EXCEPTION 'Record the amended return as filed, and have it confirmed, first.' USING ERRCODE='23514'; END IF;
  s:='Closed';UPDATE erp_private.vat_amendments SET status=s,return_id=cid,closed_by=me.staff_id,closed_at=now() WHERE amendment_id=p_amendment;UPDATE erp_private.vat_recon_cases SET status='Verified closed',updated_at=now() WHERE amendment_id=p_amendment;
 ELSE RAISE EXCEPTION 'Unknown step.' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.vat_recon_events(client_id,case_id,amendment_id,event,status,note,actor_id) SELECT a.client_id,c.case_id,p_amendment,'Amended return: '||p_step,c.status,why,me.staff_id FROM erp_private.vat_recon_cases c WHERE c.amendment_id=p_amendment AND p_step<>'payment';
 PERFORM erp_private.vat_recon_event(a.client_id,NULL,p_amendment,initcap(p_step),s,why,p_data-'note'||jsonb_build_object('sole_practitioner',alone));RETURN s;
END $$;
-- The credit brought forward and the VAT withheld on returns filed through Nexus, for the effect of an amendment on later months.
CREATE FUNCTION erp_private.vat_nexus_credits(p_client uuid) RETURNS TABLE(period_month date,amendment_no integer,brought_forward numeric,withheld numeric) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT c.starts_on,c.amendment_no::int,coalesce(c.review_snapshot->'result'->'credit_movement'->>'opening',c.result->'credit_movement'->>'opening')::numeric,coalesce(c.inputs->>'withholding_credit','0')::numeric
 FROM erp_private.tax_cases c JOIN erp_private.projects p USING(project_id) WHERE p.client_id=p_client AND c.kind='VAT' AND c.status='Filed' AND c.deleted_at IS NULL AND erp_private.client_allowed(p_client) AND (erp_private.actor()).category_code NOT IN('INTERN','ADMIN')
$$;

CREATE FUNCTION erp_private.vat_recon_workdays(p_from date,p_to date) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT count(*)::int FROM generate_series(p_from+1,p_to,interval '1 day') d WHERE extract(isodow FROM d)<6 AND NOT EXISTS(SELECT 1 FROM erp_private.public_holidays h WHERE h.holiday_date=d::date AND NOT h.is_working_day)
$$;
-- Once a day: 60, 30, 15, 7 and 1 day before KRA's six months; the legal limit goes to the Tax Lead; urgent cases untouched for 2 working days; and the check that is due after filing.
CREATE FUNCTION erp_private.vat_recon_scan(p_today date DEFAULT NULL) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r record;n integer:=0;today date:=coalesce(p_today,(now() AT TIME ZONE 'Africa/Nairobi')::date);
BEGIN
 FOR r IN WITH dates AS(
   SELECT case_id,client_id,'KRA six months' kind,checkpoint_on due_on,ARRAY[60,30,15,7,1] steps FROM erp_private.vat_recon_cases WHERE side='Purchases' AND amount>0 AND checkpoint_on>=today AND status NOT IN('Verified closed','No action','Expired')
   UNION ALL SELECT case_id,client_id,'Legal limit',limit_on,ARRAY[30,15,7,1] FROM erp_private.vat_recon_cases WHERE side='Purchases' AND amount>0 AND limit_on>=today AND status NOT IN('Verified closed','No action','Expired')),
  due AS(SELECT d.*,(SELECT min(x) FROM unnest(d.steps) x WHERE x>=d.due_on-today) threshold FROM dates d),
  ins AS(INSERT INTO erp_private.vat_recon_alerts(case_id,client_id,kind,due_on,threshold) SELECT case_id,client_id,kind,due_on,threshold FROM due WHERE threshold IS NOT NULL ON CONFLICT DO NOTHING RETURNING *)
  SELECT i.client_id,i.kind,i.threshold,count(*) cases,sum(c.amount) vat,min(i.due_on) first_due,array_agg(DISTINCT c.owner_staff_id) owners,min(cl.company_name) name FROM ins i JOIN erp_private.vat_recon_cases c USING(case_id) JOIN erp_private.clients cl ON cl.client_id=i.client_id WHERE cl.deleted_at IS NULL GROUP BY i.client_id,i.kind,i.threshold LOOP
  n:=n+erp_private.vat_recon_notify(r.client_id,r.kind='Legal limit',r.owners,r.name||': '||r.cases||' unclaimed '||CASE WHEN r.cases=1 THEN 'invoice' ELSE 'invoices' END||' (input VAT KES '||to_char(r.vat,'FM999,999,999,990.00')||') '||CASE WHEN r.kind='Legal limit' THEN 'reach the legal claim limit' ELSE 'reach KRA''s six months' END||' from '||to_char(r.first_due,'DD Mon YYYY')||'.','due:'||r.client_id||':'||r.kind||':'||r.threshold||':'||today);
 END LOOP;
 FOR r IN WITH ins AS(INSERT INTO erp_private.vat_recon_alerts(case_id,client_id,kind,due_on,threshold)
   SELECT case_id,client_id,'Escalated',(updated_at AT TIME ZONE 'Africa/Nairobi')::date,2 FROM erp_private.vat_recon_cases WHERE severity='High' AND rule IN('S02','P02','P07') AND status IN('New','Assigned','Reopened') AND (updated_at AT TIME ZONE 'Africa/Nairobi')::date<today AND erp_private.vat_recon_workdays((updated_at AT TIME ZONE 'Africa/Nairobi')::date,today)>=2 ON CONFLICT DO NOTHING RETURNING *)
  SELECT i.client_id,count(*) cases,min(cl.company_name) name FROM ins i JOIN erp_private.clients cl USING(client_id) WHERE cl.deleted_at IS NULL GROUP BY i.client_id LOOP
  n:=n+erp_private.vat_recon_notify(r.client_id,true,'{}',r.name||': '||r.cases||' urgent VAT '||CASE WHEN r.cases=1 THEN 'case has' ELSE 'cases have' END||' waited 2 working days without a start.','late:'||r.client_id||':'||today);
 END LOOP;
 FOR r IN WITH filed AS(
   SELECT client_id,period_month,max(filed_on) filed_on FROM (SELECT client_id,period_month,filed_on FROM erp_private.vat_filed_returns WHERE status='Confirmed'
    UNION ALL SELECT p.client_id,c.starts_on,f.filed_on FROM erp_private.tax_cases c JOIN erp_private.projects p USING(project_id) JOIN erp_private.tax_filings f USING(case_id) WHERE c.kind='VAT' AND c.status='Filed' AND c.deleted_at IS NULL AND c.starts_on=date_trunc('month',c.starts_on)::date AND c.ends_on=(c.starts_on+interval '1 month')::date-1) x GROUP BY 1,2)
  SELECT f.*,s.step,cl.company_name name FROM filed f JOIN erp_private.clients cl USING(client_id) CROSS JOIN LATERAL(SELECT max(x) step FROM unnest(ARRAY[7,28]) x WHERE f.filed_on+x<=today) s
  WHERE s.step IS NOT NULL AND f.filed_on>today-60 AND cl.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM erp_private.kra_csv_batches b WHERE b.client_id=f.client_id AND b.period_month=f.period_month AND (b.uploaded_at AT TIME ZONE 'Africa/Nairobi')::date>f.filed_on) LOOP
  n:=n+erp_private.vat_recon_notify(r.client_id,false,'{}',r.name||': the '||to_char(r.period_month,'Mon YYYY')||' VAT return was filed on '||to_char(r.filed_on,'DD Mon YYYY')||' and no later KRA file is on record. Add the KRA files under VAT reconciliation.','check:'||r.client_id||':'||r.period_month||':'||r.filed_on||':'||r.step);
 END LOOP;
 IF extract(month FROM today) IN(1,4,7,10) AND extract(day FROM today)<=5 THEN
  FOR r IN SELECT x.client_id,count(*) months,min(cl.company_name) name FROM (SELECT DISTINCT client_id,period_month FROM erp_private.vat_filed_returns WHERE status='Confirmed' AND period_month>=(date_trunc('month',today)-interval '7 months')::date) x JOIN erp_private.clients cl USING(client_id)
   WHERE cl.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM erp_private.kra_csv_batches b WHERE b.client_id=x.client_id AND b.period_month=x.period_month AND (b.uploaded_at AT TIME ZONE 'Africa/Nairobi')::date>today-90) GROUP BY x.client_id LOOP
   n:=n+erp_private.vat_recon_notify(r.client_id,false,'{}',r.name||': quarterly VAT check. '||r.months||' filed '||CASE WHEN r.months=1 THEN 'month has' ELSE 'months have' END||' no KRA file from the last 90 days.','quarter:'||r.client_id||':'||to_char(today,'YYYY-Q'));
  END LOOP;
 END IF;
 RETURN n;
END $$;
DO $$ DECLARE f regprocedure; BEGIN
 FOR f IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='erp_private' AND p.proname IN('vat_recon_history_guard','vat_amendment_guard','vat_recon_enter','vat_recon_alone','vat_recon_second','vat_recon_event','vat_recon_notify','vat_reservation_end','vat_case_reopen','vat_amendment_drop','vat_cases_sync','vat_evidence_add','vat_case_step','vat_case_people','vat_recon_assigned','vat_case_finish','vat_case_decide','vat_amendment_prepare','vat_amendment_step','vat_nexus_credits','vat_recon_workdays','vat_recon_scan') LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role,erp_api',f);
 END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION erp_private.vat_recon_enter(uuid,boolean),erp_private.vat_cases_sync(uuid,jsonb,jsonb),erp_private.vat_evidence_add(text,uuid,text,uuid,text),erp_private.vat_case_step(uuid,text,jsonb),erp_private.vat_case_people(uuid),erp_private.vat_case_decide(uuid,boolean,boolean,text,jsonb),erp_private.vat_amendment_prepare(uuid,uuid,date,uuid[],text,jsonb,numeric),erp_private.vat_amendment_step(uuid,text,jsonb),erp_private.vat_nexus_credits(uuid) TO erp_api;
SELECT cron.schedule('pcl-vat-recon-scan','20 3 * * *','select erp_private.vat_recon_scan();');
