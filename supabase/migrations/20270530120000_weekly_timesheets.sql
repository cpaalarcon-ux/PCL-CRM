-- Weekly timesheets: one week of one person, compared day by day with attendance, sent, optionally checked by a Supervisor, approved by a Manager or Partner, then locked.
--  * Attendance says when a person was at work; a timesheet says what the time was spent on. They are compared, never made equal by Nexus, and a gap is not misconduct.
--  * Nothing starts until a Partner sets the first week. Before that week everything works as before, entry by entry.
--  * Approving a week approves its entries under the rules that already exist: nobody approves their own time, and only for projects the approver may open.
--  * An approved week is locked with its attendance. Reopening needs a reason; the approved version stays in the history.
CREATE TABLE erp_private.time_week_rules(
 rule_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL UNIQUE,starts_on date NOT NULL CHECK(extract(isodow FROM starts_on)=1),active boolean NOT NULL DEFAULT true,
 supervisor_check boolean NOT NULL DEFAULT false,tolerance_minutes integer NOT NULL DEFAULT 60 CHECK(tolerance_minutes BETWEEN 0 AND 480),reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 1000),
 set_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),created_at timestamptz NOT NULL DEFAULT now(),withdrawn_by uuid REFERENCES erp_private.staff_members(staff_id),withdrawn_at timestamptz);
CREATE UNIQUE INDEX time_week_rules_one ON erp_private.time_week_rules(starts_on) WHERE withdrawn_at IS NULL;
-- Work that belongs to no client: meetings, training, administration. Never billable.
CREATE TABLE erp_private.internal_time(
 entry_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid UNIQUE,staff_id uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),firm_id uuid NOT NULL REFERENCES erp_private.firms(firm_id),work_date date NOT NULL,
 code text NOT NULL CHECK(code IN('Internal meeting','Training and CPD','Administration','Review and quality','Business development','Travel','Other internal work')),
 hours numeric(5,2) NOT NULL CHECK(hours>0 AND hours<=24),description text NOT NULL CHECK(length(btrim(description)) BETWEEN 2 AND 1000),
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1,deleted_at timestamptz);
CREATE INDEX internal_time_staff_idx ON erp_private.internal_time(staff_id,work_date) WHERE deleted_at IS NULL;
CREATE INDEX internal_time_firm_idx ON erp_private.internal_time(firm_id);
CREATE TABLE erp_private.time_weeks(
 week_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),staff_id uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),week_start date NOT NULL CHECK(extract(isodow FROM week_start)=1),
 status text NOT NULL DEFAULT 'Draft' CHECK(status IN('Draft','Submitted','Checked','Returned','Approved')),version integer NOT NULL DEFAULT 1,reasons jsonb NOT NULL DEFAULT '{}'::jsonb,totals jsonb,
 submitted_at timestamptz,checked_by uuid REFERENCES erp_private.staff_members(staff_id),checked_at timestamptz,check_note text,
 decided_by uuid REFERENCES erp_private.staff_members(staff_id),decided_at timestamptz,decision_note text,UNIQUE(staff_id,week_start),
 CHECK(status<>'Approved' OR decided_by IS NOT NULL AND decided_by<>staff_id),CHECK(checked_by IS NULL OR checked_by<>staff_id));
CREATE INDEX time_weeks_open_idx ON erp_private.time_weeks(week_start) WHERE status<>'Approved';
CREATE TABLE erp_private.time_week_events(
 event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),week_id uuid NOT NULL REFERENCES erp_private.time_weeks(week_id),version integer NOT NULL,action text NOT NULL CHECK(action IN('Sent','Taken back','Checked','Returned','Approved','Reopened')),
 by_staff uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),at timestamptz NOT NULL DEFAULT now(),note text,snapshot jsonb);
CREATE INDEX time_week_events_week_idx ON erp_private.time_week_events(week_id,at);
DO $$DECLARE r record;BEGIN FOR r IN SELECT * FROM (VALUES('time_week_rules','rule_id'),('internal_time','entry_id'),('time_weeks','week_id'),('time_week_events','event_id')) v(t,k) LOOP
 EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',r.t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',r.t);
 EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',r.t);
 EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',r.t);
 EXECUTE format('CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.log_change(%L)',r.t,r.k);
END LOOP;END $$;
CREATE FUNCTION erp_private.time_week_event_frozen() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$BEGIN RAISE EXCEPTION 'The history of a week is not edited' USING ERRCODE='23514'; END $$;
CREATE TRIGGER frozen BEFORE UPDATE ON erp_private.time_week_events FOR EACH ROW EXECUTE FUNCTION erp_private.time_week_event_frozen();

CREATE FUNCTION erp_private.week_of(p_day date) RETURNS date LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT p_day-(extract(isodow FROM p_day)::integer-1) $$;
CREATE FUNCTION erp_private.time_week_rule(p_week date) RETURNS erp_private.time_week_rules LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT r.* FROM erp_private.time_week_rules r WHERE r.withdrawn_at IS NULL AND r.starts_on<=p_week ORDER BY r.starts_on DESC LIMIT 1 $$;
CREATE FUNCTION erp_private.week_status(p_staff uuid,p_day date) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT w.status FROM erp_private.time_weeks w WHERE w.staff_id=p_staff AND w.week_start=erp_private.week_of(p_day) $$;
-- The Supervisors above a person. They may check a week; they never approve it.
CREATE FUNCTION erp_private.time_checkers(p_staff uuid) RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH RECURSIVE up AS (SELECT s.manager_id id,1 n FROM erp_private.staff_members s WHERE s.staff_id=p_staff UNION ALL SELECT s.manager_id,up.n+1 FROM up JOIN erp_private.staff_members s ON s.staff_id=up.id WHERE up.n<20)
 SELECT DISTINCT s.staff_id FROM up JOIN erp_private.staff_members s ON s.staff_id=up.id WHERE s.category_code='SUPERVISOR' AND s.access_status='Active' AND s.deleted_at IS NULL AND s.staff_id<>p_staff $$;
CREATE FUNCTION erp_private.may_check_time(p_staff uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;BEGIN RETURN EXISTS(SELECT 1 FROM erp_private.time_checkers(p_staff) c WHERE c=me); END $$;

-- ---- Comparison -------------------------------------------------------------------------------------------------------------------------
-- One row a day. flag says what to explain, when the week is sent: nothing is corrected by itself.
CREATE FUNCTION erp_private.time_week_days(p_staff uuid,p_week date,p_tolerance integer) RETURNS TABLE(day date,working boolean,why text,attendance text,attendance_id uuid,clock_in timestamptz,clock_out timestamptz,attended integer,tasks integer,approved integer,internal integer,to_review boolean,flag text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT d.day,w.working,w.why,a.status,a.attendance_id,a.clock_in,a.clock_out,a.net,t.mins,t.ok,i.mins,coalesce(a.review_required,false) OR EXISTS(SELECT 1 FROM erp_private.attendance_corrections c WHERE c.staff_id=p_staff AND c.work_date=d.day AND c.status='Waiting'),
  CASE WHEN a.clock_in IS NOT NULL AND a.clock_out IS NULL THEN 'Not finished'
   WHEN a.status='On leave' AND t.mins+i.mins>0 THEN 'Time on a leave day'
   WHEN a.clock_in IS NULL AND t.mins+i.mins>0 THEN 'Time without attendance'
   WHEN a.net IS NULL AND a.status IS DISTINCT FROM 'On leave' AND w.working AND d.day<(now() AT TIME ZONE 'Africa/Nairobi')::date THEN 'Nothing recorded'
   WHEN greatest(a.net,t.mins+i.mins)>720 THEN 'Very long day'
   WHEN a.net-t.mins-i.mins>p_tolerance THEN 'Attendance not on any work'
   WHEN t.mins+i.mins-a.net>p_tolerance THEN 'More time than attendance' END
 FROM (SELECT (p_week+n) AS day FROM generate_series(0,6) n) d
 CROSS JOIN LATERAL erp_private.work_day(p_staff,d.day) w
 LEFT JOIN LATERAL (SELECT x.*,CASE WHEN x.clock_in IS NOT NULL AND x.clock_out IS NOT NULL THEN greatest(0,(extract(epoch FROM x.clock_out-x.clock_in)/60)::integer-x.break_minutes) END net FROM erp_private.attendance x WHERE x.staff_id=p_staff AND x.work_date=d.day AND x.deleted_at IS NULL) a ON true
 CROSS JOIN LATERAL (SELECT round(coalesce(sum(s.hours),0)*60)::integer mins,round(coalesce(sum(s.hours) FILTER(WHERE s.status='Approved'),0)*60)::integer ok FROM erp_private.timesheets s WHERE s.staff_id=p_staff AND s.work_date=d.day AND s.deleted_at IS NULL AND s.status<>'Rejected') t
 CROSS JOIN LATERAL (SELECT round(coalesce(sum(n.hours),0)*60)::integer mins FROM erp_private.internal_time n WHERE n.staff_id=p_staff AND n.work_date=d.day AND n.deleted_at IS NULL) i $$;
CREATE FUNCTION erp_private.time_week_read(p_staff uuid,p_week date) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;rule erp_private.time_week_rules;w erp_private.time_weeks;t date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;days jsonb;reviewer boolean;checker boolean;
BEGIN
 reviewer:=erp_private.may_review_time(p_staff);checker:=erp_private.may_check_time(p_staff);
 IF p_staff<>me AND NOT reviewer AND NOT checker THEN RAISE EXCEPTION 'This week is not available to you' USING ERRCODE='42501'; END IF;
 IF extract(isodow FROM p_week)<>1 THEN RAISE EXCEPTION 'A week starts on a Monday' USING ERRCODE='23514'; END IF;
 rule:=erp_private.time_week_rule(p_week);SELECT * INTO w FROM erp_private.time_weeks WHERE staff_id=p_staff AND week_start=p_week;
 SELECT jsonb_agg(to_jsonb(d)||jsonb_build_object('reason',w.reasons->>d.day::text) ORDER BY d.day) INTO days FROM erp_private.time_week_days(p_staff,p_week,coalesce(rule.tolerance_minutes,60)) d;
 RETURN jsonb_build_object('staff_id',p_staff,'staff',erp_private.staff_label(p_staff),'mine',p_staff=me,'week_start',p_week,'week_end',p_week+6,'today',t,'required',coalesce(rule.active,false),'tolerance',coalesce(rule.tolerance_minutes,60),
  'status',coalesce(w.status,'Draft'),'week_id',w.week_id,'version',coalesce(w.version,1),'submitted_at',w.submitted_at,'checked_by',erp_private.staff_label(w.checked_by),'check_note',w.check_note,'decided_by',erp_private.staff_label(w.decided_by),'decided_at',w.decided_at,'decision_note',w.decision_note,
  'needs_check',coalesce(rule.supervisor_check,false) AND EXISTS(SELECT 1 FROM erp_private.time_checkers(p_staff)),'may_review',reviewer,'may_check',checker,'days',days,
  'entries',(SELECT coalesce(jsonb_agg(jsonb_build_object('timesheet_id',s.timesheet_id,'work_date',s.work_date,'hours',s.hours,'billable',s.billable,'status',s.status,'open',k.ok,'project',CASE WHEN k.ok THEN p.project_name ELSE 'A project you may not open' END,'client',CASE WHEN k.ok THEN c.company_name END,'task',CASE WHEN k.ok THEN x.task_name END,'description',CASE WHEN k.ok THEN s.description END) ORDER BY s.work_date,s.created_at),'[]')
    FROM erp_private.timesheets s JOIN erp_private.projects p USING(project_id) JOIN erp_private.clients c USING(client_id) JOIN erp_private.tasks x USING(task_id) CROSS JOIN LATERAL (SELECT p_staff=me OR coalesce(erp_private.project_allowed(s.project_id),false) ok) k
    WHERE s.staff_id=p_staff AND s.work_date BETWEEN p_week AND p_week+6 AND s.deleted_at IS NULL),
  'internal',(SELECT coalesce(jsonb_agg(jsonb_build_object('entry_id',n.entry_id,'work_date',n.work_date,'code',n.code,'hours',n.hours,'description',n.description,'firm_id',n.firm_id,'firm',f.firm_code,'revision',n.revision) ORDER BY n.work_date,n.created_at),'[]') FROM erp_private.internal_time n JOIN erp_private.firms f USING(firm_id) WHERE n.staff_id=p_staff AND n.work_date BETWEEN p_week AND p_week+6 AND n.deleted_at IS NULL),
  'history',(SELECT coalesce(jsonb_agg(jsonb_build_object('action',e.action,'version',e.version,'by',erp_private.staff_label(e.by_staff),'at',e.at,'note',e.note) ORDER BY e.at),'[]') FROM erp_private.time_week_events e WHERE e.week_id=w.week_id));
END $$;
CREATE FUNCTION erp_private.time_week_totals(p_staff uuid,p_week date) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('attended',coalesce(sum(attended),0),'tasks',sum(tasks),'internal',sum(internal),'flags',count(flag)) FROM erp_private.time_week_days(p_staff,p_week,coalesce((erp_private.time_week_rule(p_week)).tolerance_minutes,60)) $$;
CREATE FUNCTION erp_private.time_week_event(p_week uuid,p_action text,p_note text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 INSERT INTO erp_private.time_week_events(week_id,version,action,by_staff,note,snapshot) SELECT w.week_id,w.version,p_action,(erp_private.actor()).staff_id,nullif(btrim(coalesce(p_note,'')),''),CASE WHEN p_action IN('Sent','Approved') THEN erp_private.time_week_read(w.staff_id,w.week_start)-'history' END FROM erp_private.time_weeks w WHERE w.week_id=p_week $$;

-- ---- Internal work ------------------------------------------------------------------------------------------------------------------------
CREATE FUNCTION erp_private.time_week_open(p_staff uuid,p_day date) RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE s text:=erp_private.week_status(p_staff,p_day);
BEGIN
 IF s='Approved' THEN RAISE EXCEPTION 'The week of % is approved and locked. A Manager or Partner reopens it first.',to_char(erp_private.week_of(p_day),'DD Mon YYYY') USING ERRCODE='23514'; END IF;
 IF s IN('Submitted','Checked') THEN RAISE EXCEPTION 'The week of % was sent for approval. Take it back first.',to_char(erp_private.week_of(p_day),'DD Mon YYYY') USING ERRCODE='23514'; END IF;
END $$;
CREATE FUNCTION erp_private.internal_time_save(p_entry uuid,p_request uuid,p_firm uuid,p_day date,p_code text,p_hours numeric,p_description text,p_revision bigint,p_remove boolean) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;o erp_private.internal_time;made uuid;total numeric;
BEGIN
 IF p_entry IS NULL THEN SELECT entry_id INTO made FROM erp_private.internal_time WHERE request_id=p_request AND staff_id=me;IF FOUND THEN RETURN made; END IF;
 ELSE
  SELECT * INTO o FROM erp_private.internal_time WHERE entry_id=p_entry AND staff_id=me AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR o.revision<>p_revision THEN RAISE EXCEPTION 'This entry changed. Refresh first.' USING ERRCODE='23514'; END IF;
  PERFORM erp_private.time_week_open(me,o.work_date);
  IF p_remove THEN UPDATE erp_private.internal_time SET deleted_at=now(),updated_at=now(),revision=revision+1 WHERE entry_id=p_entry;RETURN p_entry; END IF;
 END IF;
 IF p_day IS NULL OR p_day>(now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'Time cannot be recorded in the future' USING ERRCODE='23514'; END IF;
 PERFORM erp_private.time_week_open(me,p_day);
 IF NOT EXISTS(SELECT 1 FROM erp_private.staff_firm_access WHERE staff_id=me AND firm_id=p_firm) THEN RAISE EXCEPTION 'Choose one of your firms' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(me||':'||p_day,0));
 SELECT coalesce((SELECT sum(hours) FROM erp_private.timesheets WHERE staff_id=me AND work_date=p_day AND deleted_at IS NULL AND status<>'Rejected'),0)+coalesce((SELECT sum(hours) FROM erp_private.internal_time WHERE staff_id=me AND work_date=p_day AND deleted_at IS NULL AND entry_id IS DISTINCT FROM p_entry),0) INTO total;
 IF total+p_hours>24 THEN RAISE EXCEPTION 'Total time for a day cannot exceed 24 hours' USING ERRCODE='23514'; END IF;
 IF p_entry IS NULL THEN INSERT INTO erp_private.internal_time(request_id,staff_id,firm_id,work_date,code,hours,description) VALUES(p_request,me,p_firm,p_day,p_code,p_hours,btrim(p_description)) RETURNING entry_id INTO made;RETURN made; END IF;
 UPDATE erp_private.internal_time SET firm_id=p_firm,work_date=p_day,code=p_code,hours=p_hours,description=btrim(p_description),updated_at=now(),revision=revision+1 WHERE entry_id=p_entry;RETURN p_entry;
END $$;
CREATE FUNCTION erp_private.internal_hours(p_staff uuid,p_day date) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(sum(hours),0) FROM erp_private.internal_time WHERE staff_id=p_staff AND work_date=p_day AND deleted_at IS NULL $$;

-- ---- Locks --------------------------------------------------------------------------------------------------------------------------------
CREATE FUNCTION erp_private.timesheet_week_lock() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s text:=erp_private.week_status(NEW.staff_id,NEW.work_date);
BEGIN
 IF TG_OP='UPDATE' AND OLD.status='Submitted' AND NEW.status IN('Approved','Rejected') AND s IN('Submitted','Checked') THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND OLD.work_date<>NEW.work_date THEN PERFORM erp_private.time_week_open(OLD.staff_id,OLD.work_date); END IF;
 PERFORM erp_private.time_week_open(NEW.staff_id,NEW.work_date);RETURN NEW;
END $$;
CREATE TRIGGER timesheet_week_lock BEFORE INSERT OR UPDATE ON erp_private.timesheets FOR EACH ROW EXECUTE FUNCTION erp_private.timesheet_week_lock();
-- One entry sent back sends the week back with it.
CREATE FUNCTION erp_private.timesheet_week_return() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE w uuid;
BEGIN
 UPDATE erp_private.time_weeks SET status='Returned',decided_by=NEW.reviewed_by,decided_at=now(),decision_note='An entry was sent back: '||coalesce(NEW.review_note,'') WHERE staff_id=NEW.staff_id AND week_start=erp_private.week_of(NEW.work_date) AND status IN('Submitted','Checked') RETURNING week_id INTO w;
 IF w IS NOT NULL THEN PERFORM erp_private.time_week_event(w,'Returned',NEW.review_note); END IF;RETURN NULL;
END $$;
CREATE TRIGGER timesheet_week_return AFTER UPDATE ON erp_private.timesheets FOR EACH ROW WHEN(NEW.status='Rejected' AND OLD.status='Submitted') EXECUTE FUNCTION erp_private.timesheet_week_return();
CREATE FUNCTION erp_private.attendance_week_lock() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF erp_private.week_status(NEW.staff_id,NEW.work_date)='Approved' THEN PERFORM erp_private.time_week_open(NEW.staff_id,NEW.work_date); END IF;RETURN NEW;
END $$;
CREATE TRIGGER attendance_week_lock BEFORE INSERT OR UPDATE ON erp_private.attendance FOR EACH ROW EXECUTE FUNCTION erp_private.attendance_week_lock();

-- ---- Sending, checking, deciding -------------------------------------------------------------------------------------------------------------
-- The entries themselves are moved to Submitted by the server just before, under the rules of each entry.
CREATE FUNCTION erp_private.time_week_send(p_week date,p_reasons jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;rule erp_private.time_week_rules;w erp_private.time_weeks;t date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;d record;clean jsonb:='{}';last date;
BEGIN
 rule:=erp_private.time_week_rule(p_week);
 IF extract(isodow FROM p_week)<>1 OR NOT coalesce(rule.active,false) THEN RAISE EXCEPTION 'Weekly timesheets do not apply to this week' USING ERRCODE='23514'; END IF;
 SELECT coalesce(max(x),p_week+4) INTO last FROM erp_private.work_dates(me,p_week,p_week+6) x;
 IF t<last THEN RAISE EXCEPTION 'Send the week on its last working day or later' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(me||':week:'||p_week,0));
 INSERT INTO erp_private.time_weeks(staff_id,week_start) VALUES(me,p_week) ON CONFLICT(staff_id,week_start) DO NOTHING;
 SELECT * INTO w FROM erp_private.time_weeks WHERE staff_id=me AND week_start=p_week FOR UPDATE;
 IF w.status IN('Submitted','Checked','Approved') THEN RETURN w.week_id; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.timesheets WHERE staff_id=me AND work_date BETWEEN p_week AND p_week+6 AND deleted_at IS NULL AND status IN('Draft','Rejected')) THEN RAISE EXCEPTION 'Correct or remove the entries that were sent back first' USING ERRCODE='23514'; END IF;
 FOR d IN SELECT * FROM erp_private.time_week_days(me,p_week,rule.tolerance_minutes) LOOP
  IF d.flag='Not finished' AND d.day<t THEN RAISE EXCEPTION '% is still open. Ask for a correction first.',to_char(d.day,'DD Mon YYYY') USING ERRCODE='23514'; END IF;
  IF d.flag IS NOT NULL AND d.flag<>'Not finished' THEN
   IF length(btrim(coalesce(p_reasons->>d.day::text,'')))<5 THEN RAISE EXCEPTION 'Explain %: %',to_char(d.day,'DD Mon'),lower(d.flag) USING ERRCODE='23514'; END IF;
   clean:=clean||jsonb_build_object(d.day::text,left(btrim(p_reasons->>d.day::text),500));
  END IF;
 END LOOP;
 UPDATE erp_private.time_weeks SET status='Submitted',submitted_at=now(),reasons=clean,totals=erp_private.time_week_totals(me,p_week),checked_by=NULL,checked_at=NULL,check_note=NULL,decided_by=NULL,decided_at=NULL,decision_note=NULL WHERE week_id=w.week_id;
 PERFORM erp_private.time_week_event(w.week_id,'Sent',NULL);
 INSERT INTO erp_private.notifications(recipient_id,message,event_key) SELECT v,erp_private.staff_label(me)||' sent the week of '||to_char(p_week,'DD Mon YYYY')||'. Open People & Time, Weekly timesheets.','time-week:'||w.week_id||':'||w.version||':'||extract(epoch FROM now())::bigint||':'||v
  FROM (SELECT c FROM erp_private.time_checkers(me) c WHERE rule.supervisor_check UNION SELECT r FROM erp_private.time_reviewers(me) r WHERE NOT rule.supervisor_check OR NOT EXISTS(SELECT 1 FROM erp_private.time_checkers(me))) q(v) ON CONFLICT DO NOTHING;
 RETURN w.week_id;
END $$;
CREATE FUNCTION erp_private.time_week_take_back(p_week date) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE id uuid;
BEGIN
 UPDATE erp_private.time_weeks SET status='Returned' WHERE staff_id=(erp_private.actor()).staff_id AND week_start=p_week AND status='Submitted' RETURNING week_id INTO id;
 IF id IS NULL THEN RAISE EXCEPTION 'Only a week that nobody has checked can be taken back' USING ERRCODE='23514'; END IF;
 PERFORM erp_private.time_week_event(id,'Taken back',NULL);
END $$;
CREATE FUNCTION erp_private.time_week_decide(p_week uuid,p_version integer,p_action text,p_note text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a record;w erp_private.time_weeks;rule erp_private.time_week_rules;n integer;d record;note text:=btrim(coalesce(p_note,''));
BEGIN
 a:=erp_private.actor();SELECT * INTO w FROM erp_private.time_weeks WHERE week_id=p_week FOR UPDATE;
 IF NOT FOUND OR NOT(erp_private.may_review_time(w.staff_id) OR p_action IN('Checked','Returned') AND erp_private.may_check_time(w.staff_id)) THEN RAISE EXCEPTION 'Another Manager or Partner decides on this week' USING ERRCODE='42501'; END IF;
 IF w.version<>p_version THEN RAISE EXCEPTION 'This week changed. Open it again.' USING ERRCODE='23514'; END IF;
 rule:=erp_private.time_week_rule(w.week_start);
 IF p_action='Reopened' THEN
  IF w.status<>'Approved' THEN RAISE EXCEPTION 'Only an approved week is reopened' USING ERRCODE='23514'; END IF;
  IF length(note)<10 THEN RAISE EXCEPTION 'Say why the week is reopened, in at least 10 characters' USING ERRCODE='23514'; END IF;
  UPDATE erp_private.time_weeks SET status='Returned',version=version+1,decided_by=a.staff_id,decided_at=now(),decision_note=note WHERE week_id=p_week;
 ELSE
  IF w.status NOT IN('Submitted','Checked') THEN RETURN w.status; END IF;
  IF p_action='Checked' THEN
   IF NOT erp_private.may_check_time(w.staff_id) THEN RAISE EXCEPTION 'The Supervisor of this person checks the week' USING ERRCODE='42501'; END IF;
   UPDATE erp_private.time_weeks SET status='Checked',checked_by=a.staff_id,checked_at=now(),check_note=nullif(note,'') WHERE week_id=p_week;
  ELSIF p_action='Returned' THEN
   IF length(note)<10 THEN RAISE EXCEPTION 'Say what to correct, in at least 10 characters' USING ERRCODE='23514'; END IF;
   UPDATE erp_private.time_weeks SET status='Returned',decided_by=a.staff_id,decided_at=now(),decision_note=note WHERE week_id=p_week;
  ELSIF p_action='Approved' THEN
   IF (now() AT TIME ZONE 'Africa/Nairobi')::date<=w.week_start+6 THEN RAISE EXCEPTION 'Approve the week after it has ended' USING ERRCODE='23514'; END IF;
   IF w.status='Submitted' AND coalesce(rule.supervisor_check,false) AND a.category_code<>'PARTNER' AND EXISTS(SELECT 1 FROM erp_private.time_checkers(w.staff_id)) THEN RAISE EXCEPTION 'The Supervisor checks this week first. A Partner can approve it without that check.' USING ERRCODE='23514'; END IF;
   FOR d IN SELECT * FROM erp_private.time_week_days(w.staff_id,w.week_start,coalesce(rule.tolerance_minutes,60)) LOOP
    IF d.to_review OR d.flag='Not finished' THEN RAISE EXCEPTION 'Decide on the attendance of % first',to_char(d.day,'DD Mon YYYY') USING ERRCODE='23514'; END IF;
    IF d.flag IS NOT NULL AND w.reasons->>d.day::text IS NULL THEN RAISE EXCEPTION '% changed after the week was sent (%). Return it, so that it can be explained.',to_char(d.day,'DD Mon'),lower(d.flag) USING ERRCODE='23514'; END IF;
   END LOOP;
   SELECT count(*) INTO n FROM erp_private.timesheets WHERE staff_id=w.staff_id AND work_date BETWEEN w.week_start AND w.week_start+6 AND deleted_at IS NULL AND status IN('Draft','Submitted');
   IF n>0 THEN RAISE EXCEPTION '% of the entries are on projects you may not open. A Manager or Partner of those projects approves them first.',n USING ERRCODE='23514'; END IF;
   UPDATE erp_private.time_weeks SET status='Approved',decided_by=a.staff_id,decided_at=now(),decision_note=nullif(note,''),totals=erp_private.time_week_totals(w.staff_id,w.week_start) WHERE week_id=p_week;
  ELSE RAISE EXCEPTION 'Unknown step' USING ERRCODE='23514'; END IF;
 END IF;
 PERFORM erp_private.time_week_event(p_week,p_action,note);
 IF p_action<>'Checked' THEN INSERT INTO erp_private.notifications(recipient_id,message,event_key) VALUES(w.staff_id,'Your week of '||to_char(w.week_start,'DD Mon YYYY')||' was '||lower(p_action)||'.'||CASE WHEN note='' THEN '' ELSE ' '||note END,'time-week-decided:'||p_week||':'||w.version||':'||p_action||':'||extract(epoch FROM now())::bigint) ON CONFLICT DO NOTHING;
 ELSE INSERT INTO erp_private.notifications(recipient_id,message,event_key) SELECT v,erp_private.staff_label(w.staff_id)||': the week of '||to_char(w.week_start,'DD Mon YYYY')||' is checked and waits for your approval.','time-week-checked:'||p_week||':'||w.version||':'||v FROM erp_private.time_reviewers(w.staff_id) v ON CONFLICT DO NOTHING; END IF;
 RETURN p_action;
END $$;

-- Every week of everyone this person answers for, sent or not. Partners are not asked for weeks.
CREATE FUNCTION erp_private.time_week_list(p_from date,p_to date) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE t date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;leads boolean:=coalesce(erp_private.is_leader(),false);
BEGIN
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('staff_id',s.staff_id,'staff',erp_private.staff_label(s.staff_id),'week_start',g::date,'status',coalesce(w.status,'Not sent'),'late',coalesce(w.status,'Draft') IN('Draft','Returned') AND g::date+6<t,'submitted_at',w.submitted_at,'totals',w.totals,'checked_by',erp_private.staff_label(w.checked_by),'decided_by',erp_private.staff_label(w.decided_by)) ORDER BY g DESC,s.full_name),'[]')
  FROM erp_private.staff_members s CROSS JOIN generate_series(erp_private.week_of(p_from)::timestamp,least(p_to,t)::timestamp,interval '7 days') g LEFT JOIN erp_private.time_weeks w ON w.staff_id=s.staff_id AND w.week_start=g::date
  WHERE s.access_status='Active' AND s.deleted_at IS NULL AND s.category_code NOT IN('PARTNER','ADMIN') AND s.created_at::date<=g::date+6 AND coalesce((erp_private.time_week_rule(g::date)).active,false)
   AND CASE WHEN leads THEN erp_private.may_review_time(s.staff_id) ELSE erp_private.may_check_time(s.staff_id) END);
END $$;

-- ---- The rule --------------------------------------------------------------------------------------------------------------------------------
CREATE FUNCTION erp_private.time_week_rule_save(p_request uuid,p_starts date,p_active boolean,p_check boolean,p_tolerance integer,p_reason text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=erp_private.work_hours_partner();made uuid;t date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;
BEGIN
 SELECT rule_id INTO made FROM erp_private.time_week_rules WHERE request_id=p_request AND set_by=me;IF FOUND THEN RETURN made; END IF;
 IF p_starts IS NULL OR extract(isodow FROM p_starts)<>1 OR p_starts<=t THEN RAISE EXCEPTION 'Choose a Monday after today, so that staff can be told first' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.time_week_rules SET withdrawn_by=me,withdrawn_at=now() WHERE starts_on=p_starts AND withdrawn_at IS NULL;
 INSERT INTO erp_private.time_week_rules(request_id,starts_on,active,supervisor_check,tolerance_minutes,reason,set_by) VALUES(p_request,p_starts,p_active,p_check,p_tolerance,btrim(p_reason),me) RETURNING rule_id INTO made;
 RETURN made;
END $$;
CREATE FUNCTION erp_private.time_week_rule_withdraw(p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=erp_private.work_hours_partner();
BEGIN
 UPDATE erp_private.time_week_rules SET withdrawn_by=me,withdrawn_at=now() WHERE rule_id=p_id AND withdrawn_at IS NULL AND starts_on>(now() AT TIME ZONE 'Africa/Nairobi')::date;
 IF NOT FOUND THEN RAISE EXCEPTION 'This has started already. Set a later week instead.' USING ERRCODE='23514'; END IF;
END $$;
CREATE FUNCTION erp_private.time_week_rule_list() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('rule_id',r.rule_id,'starts_on',r.starts_on,'active',r.active,'supervisor_check',r.supervisor_check,'tolerance_minutes',r.tolerance_minutes,'reason',r.reason,'set_by',erp_private.staff_label(r.set_by),'started',r.starts_on<=(now() AT TIME ZONE 'Africa/Nairobi')::date) ORDER BY r.starts_on DESC),'[]')
  FROM erp_private.time_week_rules r WHERE r.withdrawn_at IS NULL AND (erp_private.actor()).staff_id IS NOT NULL $$;

-- staff_label answers only to a signed-in person. A scheduled job has none, so it reads the same one name and number here.
CREATE FUNCTION erp_private.staff_label_for_jobs(p_staff uuid) RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce((SELECT w FROM regexp_split_to_table(btrim(s.full_name),'\s+') WITH ORDINALITY x(w,n) WHERE length(regexp_replace(w,'[.,]','','g'))>1
  AND regexp_replace(w,'[.,]','','g') !~* '^(CPA|FCPA|CPS|CS|CIFA|CISA|MR|MRS|MS|MISS|DR|PROF|ENG|ADV|HON|REV|PST|PASTOR|SIR|MADAM|MADAME)$' ORDER BY n LIMIT 1),s.full_name)||coalesce(' · '||upper(nullif(s.login_id,'')),'') FROM erp_private.staff_members s WHERE s.staff_id=p_staff $$;
REVOKE ALL ON FUNCTION erp_private.staff_label_for_jobs(uuid) FROM PUBLIC,anon,authenticated,service_role;
-- ---- Reminders, weekday mornings: once to the person, once to the reviewer after two working days, once to the Partners after five --------------------
CREATE FUNCTION erp_private.time_week_reminders() RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE t date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;n integer;m integer;
BEGIN
 IF NOT erp_private.is_working_day(t) THEN RETURN 0; END IF;
 INSERT INTO erp_private.notifications(recipient_id,message,event_key)
  SELECT s.staff_id,'Your week of '||to_char(g::date,'DD Mon YYYY')||' is not sent yet. Open People & Time, Weekly timesheets.','time-week-due:'||g::date||':'||s.staff_id
  FROM erp_private.staff_members s CROSS JOIN generate_series((erp_private.week_of(t)-28)::timestamp,(erp_private.week_of(t)-7)::timestamp,interval '7 days') g LEFT JOIN erp_private.time_weeks w ON w.staff_id=s.staff_id AND w.week_start=g::date
  WHERE s.access_status='Active' AND s.deleted_at IS NULL AND s.category_code NOT IN('PARTNER','ADMIN') AND s.created_at::date<=g::date+6 AND coalesce((erp_private.time_week_rule(g::date)).active,false) AND coalesce(w.status,'Draft') IN('Draft','Returned') ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT;
 INSERT INTO erp_private.notifications(recipient_id,message,event_key)
  SELECT v,erp_private.staff_label_for_jobs(w.staff_id)||': the week of '||to_char(w.week_start,'DD Mon YYYY')||CASE WHEN q.late THEN ' has waited more than five working days for a decision.' ELSE ' waits for a decision.' END,'time-week-wait:'||w.week_id||':'||w.version||':'||q.late||':'||v
  FROM erp_private.time_weeks w CROSS JOIN LATERAL (SELECT (w.submitted_at AT TIME ZONE 'Africa/Nairobi')::date d) x CROSS JOIN LATERAL (SELECT count(*) c FROM generate_series((x.d+1)::timestamp,t::timestamp,interval '1 day') g WHERE erp_private.is_working_day(g::date)) k
  CROSS JOIN LATERAL (SELECT r,false FROM erp_private.time_reviewers(w.staff_id) r WHERE k.c>2 UNION ALL SELECT p.staff_id,true FROM erp_private.staff_members p WHERE k.c>5 AND p.category_code='PARTNER' AND p.access_status='Active' AND p.deleted_at IS NULL AND p.staff_id<>w.staff_id) q(v,late)
  WHERE w.status IN('Submitted','Checked') ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS m=ROW_COUNT;RETURN n+m;
END $$;
SELECT cron.schedule('pcl-time-weeks','10 5 * * 1-5','select erp_private.time_week_reminders();');
DO $$DECLARE r record;BEGIN
 FOR r IN SELECT p.oid::regprocedure sig,p.proname,p.prorettype='trigger'::regtype trig FROM pg_proc p WHERE p.pronamespace='erp_private'::regnamespace AND p.proname IN('time_week_event_frozen','week_of','time_week_rule','week_status','time_checkers','may_check_time','time_week_days','time_week_read','time_week_totals','time_week_event','time_week_open','internal_time_save','internal_hours','timesheet_week_lock','timesheet_week_return','attendance_week_lock','time_week_send','time_week_take_back','time_week_decide','time_week_list','time_week_rule_save','time_week_rule_withdraw','time_week_rule_list','time_week_reminders') LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',r.sig);
  IF r.proname IN('week_of','internal_time_save','internal_hours','time_week_read','time_week_send','time_week_take_back','time_week_decide','time_week_list','time_week_rule_save','time_week_rule_withdraw','time_week_rule_list') THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO erp_api',r.sig); END IF;
 END LOOP;END $$;
-- Whose week it is, only for those who may decide on it.
CREATE FUNCTION erp_private.time_week_owner(p_week uuid) RETURNS TABLE(staff_id uuid,week_start text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT w.staff_id,w.week_start::text FROM erp_private.time_weeks w WHERE w.week_id=p_week AND erp_private.may_review_time(w.staff_id) $$;
REVOKE ALL ON FUNCTION erp_private.time_week_owner(uuid) FROM PUBLIC,anon,authenticated,service_role;GRANT EXECUTE ON FUNCTION erp_private.time_week_owner(uuid) TO erp_api;
