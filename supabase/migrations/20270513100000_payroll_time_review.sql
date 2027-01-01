-- Overtime that is asked and decided, unpaid leave, and what payroll looks at before pay: each as a point for a person to review. Nothing here changes pay.
--  * Recorded extra hours are not overtime until a Manager or Partner approves them, and approved overtime is not pay until the preparer enters an amount.
--  * Payroll sees hours and counts for the people on its own payroll, never reasons, tasks, clients or leave notes.
ALTER TABLE erp_private.leave_requests DROP CONSTRAINT leave_requests_leave_type_check;
ALTER TABLE erp_private.leave_requests ADD CONSTRAINT leave_requests_leave_type_check CHECK(leave_type IN('Annual','Sick','Study','Maternity / Paternity','Unpaid'));
CREATE TABLE erp_private.overtime_requests(
 overtime_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL UNIQUE,staff_id uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),firm_id uuid NOT NULL REFERENCES erp_private.firms(firm_id),
 work_date date NOT NULL,hours numeric(4,2) NOT NULL CHECK(hours>0 AND hours<=12),reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 1000),
 status text NOT NULL DEFAULT 'Waiting' CHECK(status IN('Waiting','Approved','Declined','Withdrawn','Cancelled')),approved_hours numeric(4,2) CHECK(approved_hours>0 AND approved_hours<=hours),outcome text CHECK(outcome IN('Pay','Time off')),
 asked_at timestamptz NOT NULL DEFAULT now(),decided_by uuid REFERENCES erp_private.staff_members(staff_id),decided_at timestamptz,decision_note text CHECK(length(decision_note)<=1000),
 CHECK(decided_by IS NULL OR decided_by<>staff_id),CHECK(status<>'Approved' OR decided_by IS NOT NULL AND approved_hours IS NOT NULL AND outcome IS NOT NULL));
CREATE UNIQUE INDEX overtime_one_a_day ON erp_private.overtime_requests(staff_id,work_date) WHERE status IN('Waiting','Approved');
CREATE INDEX overtime_firm_idx ON erp_private.overtime_requests(firm_id,work_date);
ALTER TABLE erp_private.overtime_requests ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.overtime_requests FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.overtime_requests FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.overtime_requests FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.overtime_requests FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('overtime_id');

CREATE FUNCTION erp_private.overtime_ask(p_request uuid,p_firm uuid,p_day date,p_hours numeric,p_reason text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;t date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;made uuid;
BEGIN
 SELECT overtime_id INTO made FROM erp_private.overtime_requests WHERE request_id=p_request AND staff_id=me;IF FOUND THEN RETURN made; END IF;
 IF p_day IS NULL OR p_day>t+31 OR p_day<t-31 THEN RAISE EXCEPTION 'Choose a day within 31 days of today' USING ERRCODE='23514'; END IF;
 IF length(btrim(coalesce(p_reason,'')))<10 THEN RAISE EXCEPTION 'Say what the extra time is for, in at least 10 characters' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM erp_private.staff_firm_access x WHERE x.staff_id=me AND x.firm_id=p_firm AND x.deleted_at IS NULL) THEN RAISE EXCEPTION 'Choose one of your firms' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(me||':overtime',0));
 IF EXISTS(SELECT 1 FROM erp_private.overtime_requests WHERE staff_id=me AND work_date=p_day AND status IN('Waiting','Approved')) THEN RAISE EXCEPTION 'Overtime for this day is asked already. Withdraw it first, or ask your Manager to cancel it.' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.overtime_requests(request_id,staff_id,firm_id,work_date,hours,reason) VALUES(p_request,me,p_firm,p_day,p_hours,btrim(p_reason)) RETURNING overtime_id INTO made;
 INSERT INTO erp_private.notifications(recipient_id,message,event_key) SELECT v,erp_private.staff_label(me)||' asks for '||trim_scale(p_hours)||' hours of overtime on '||to_char(p_day,'DD Mon YYYY')||'. Decide under People & Time, Weekly timesheets.','overtime:'||made||':'||v FROM erp_private.time_reviewers(me) v ON CONFLICT DO NOTHING;
 RETURN made;
END $$;
CREATE FUNCTION erp_private.overtime_withdraw(p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 UPDATE erp_private.overtime_requests SET status='Withdrawn' WHERE overtime_id=p_id AND staff_id=(erp_private.actor()).staff_id AND status='Waiting';
 IF NOT FOUND THEN RAISE EXCEPTION 'This request is no longer waiting' USING ERRCODE='23514'; END IF;
END $$;
-- Approve (all or fewer hours, as pay or as time off), decline, or cancel an approval. A cancelled one stays in the list with its reason.
CREATE FUNCTION erp_private.overtime_decide(p_id uuid,p_step text,p_hours numeric,p_outcome text,p_note text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;o erp_private.overtime_requests;
BEGIN
 SELECT * INTO o FROM erp_private.overtime_requests WHERE overtime_id=p_id FOR UPDATE;
 IF NOT FOUND OR NOT erp_private.may_review_time(o.staff_id) THEN RAISE EXCEPTION 'Another Manager or Partner decides on this overtime' USING ERRCODE='42501'; END IF;
 IF p_step NOT IN('Approved','Declined','Cancelled') THEN RAISE EXCEPTION 'Choose a decision' USING ERRCODE='23514'; END IF;
 IF o.status=p_step THEN RETURN o.status; END IF;
 IF o.status<>(CASE WHEN p_step='Cancelled' THEN 'Approved' ELSE 'Waiting' END) THEN RAISE EXCEPTION 'This overtime was decided already. Refresh first.' USING ERRCODE='23514'; END IF;
 IF length(btrim(coalesce(p_note,'')))<5 THEN RAISE EXCEPTION 'Write how you decided' USING ERRCODE='23514'; END IF;
 IF p_step='Approved' AND (p_hours IS NULL OR p_hours<=0 OR p_hours>o.hours) THEN RAISE EXCEPTION 'Approve at most the hours that were asked' USING ERRCODE='23514'; END IF;
 IF p_step='Approved' AND coalesce(p_outcome,'') NOT IN('Pay','Time off') THEN RAISE EXCEPTION 'Choose pay or time off' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.overtime_requests SET status=p_step,approved_hours=CASE WHEN p_step='Approved' THEN p_hours ELSE approved_hours END,outcome=CASE WHEN p_step='Approved' THEN p_outcome ELSE outcome END,decided_by=me,decided_at=now(),decision_note=btrim(p_note) WHERE overtime_id=p_id;
 INSERT INTO erp_private.notifications(recipient_id,message,event_key) VALUES(o.staff_id,'Your overtime of '||to_char(o.work_date,'DD Mon YYYY')||' was '||lower(p_step)||CASE WHEN p_step='Approved' THEN ', '||trim_scale(p_hours)||' hours as '||lower(p_outcome) ELSE '' END||'. '||btrim(p_note),'overtime-decided:'||p_id||':'||p_step) ON CONFLICT DO NOTHING;
 RETURN p_step;
END $$;
-- recorded: minutes at work that day. usual: the minutes between the start and the end of that day's hours, for the reviewer to compare.
CREATE FUNCTION erp_private.overtime_list(p_team boolean) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;
BEGIN
 IF p_team AND NOT coalesce(erp_private.is_leader(),false) THEN RAISE EXCEPTION 'A Manager or Partner decides on overtime' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(x ORDER BY (x->>'status')<>'Waiting',x->>'work_date' DESC),'[]') FROM (SELECT jsonb_build_object('overtime_id',o.overtime_id,'staff',erp_private.staff_label(o.staff_id),'firm',f.firm_code,'work_date',o.work_date,'hours',o.hours,'reason',o.reason,'status',o.status,'approved_hours',o.approved_hours,'outcome',o.outcome,
   'asked_before',(o.asked_at AT TIME ZONE 'Africa/Nairobi')::date<=o.work_date,'decided_by',erp_private.staff_label(o.decided_by),'decision_note',o.decision_note,'off_day',NOT d.working,'why',d.why,
   'usual',CASE WHEN d.working THEN (extract(epoch FROM d.ends-d.starts)/60)::integer ELSE 0 END,
   'recorded',(SELECT greatest(0,(extract(epoch FROM a.clock_out-a.clock_in)/60)::integer-a.break_minutes) FROM erp_private.attendance a WHERE a.staff_id=o.staff_id AND a.work_date=o.work_date AND a.deleted_at IS NULL AND a.clock_out IS NOT NULL)) x
  FROM erp_private.overtime_requests o JOIN erp_private.firms f ON f.firm_id=o.firm_id CROSS JOIN LATERAL erp_private.work_day(o.staff_id,o.work_date) d
  WHERE CASE WHEN p_team THEN o.staff_id<>me AND erp_private.may_review_time(o.staff_id) ELSE o.staff_id=me END AND (o.status='Waiting' OR o.work_date>=(now() AT TIME ZONE 'Africa/Nairobi')::date-190) ORDER BY o.work_date DESC LIMIT 300) q);
END $$;

-- What payroll looks at, one row for each person on this firm's payroll with something to look at. The same people who read approved leave read this.
CREATE FUNCTION erp_private.firm_pay_time(p_firm uuid,p_from date,p_to date) RETURNS TABLE(staff_id uuid,overtime numeric,overtime_days integer,time_off numeric,overtime_waiting integer,overtime_late numeric,overtime_undone numeric,unpaid_days integer,weeks_open integer,weeks_reopened integer,days_to_settle integer,days_missing integer) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE t date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;since date:=(SELECT min(n.starts_on) FROM erp_private.attendance_notices n);
BEGIN
 IF NOT (erp_private.firm_pay_may(p_firm,'Prepare','Check','Approve') OR erp_private.firm_pay_view(p_firm)) THEN RETURN; END IF;
 RETURN QUERY SELECT q.staff_id,coalesce(o.paid,0),coalesce(o.days,0)::integer,coalesce(o.off,0),coalesce(o.waiting,0)::integer,coalesce(l.added,0),coalesce(l.undone,0),coalesce(u.days,0)::integer,coalesce(w.open,0)::integer,coalesce(w.reopened,0)::integer,(coalesce(a.days,0))::integer,coalesce(m.days,0)::integer
 FROM (SELECT DISTINCT p.staff_id,greatest(p.started_on,p_from) from_on,least(coalesce(p.left_on,p_to),p_to) to_on,s.category_code,s.created_at::date known FROM erp_private.firm_pay_people p JOIN erp_private.staff_members s ON s.staff_id=p.staff_id WHERE p.firm_id=p_firm AND p.started_on<=p_to AND (p.left_on IS NULL OR p.left_on>=p_from)) q
 CROSS JOIN LATERAL (SELECT sum(r.approved_hours) FILTER(WHERE r.status='Approved' AND r.outcome='Pay') paid,count(*) FILTER(WHERE r.status='Approved' AND r.outcome='Pay') days,sum(r.approved_hours) FILTER(WHERE r.status='Approved' AND r.outcome='Time off') AS off,count(*) FILTER(WHERE r.status='Waiting') waiting FROM erp_private.overtime_requests r WHERE r.staff_id=q.staff_id AND r.firm_id=p_firm AND r.work_date BETWEEN p_from AND p_to) o
 -- Decided after the payroll of that earlier month was prepared, so that payroll did not show it.
 CROSS JOIN LATERAL (SELECT sum(r.approved_hours) FILTER(WHERE r.status='Approved') added,sum(r.approved_hours) FILTER(WHERE r.status='Cancelled') undone FROM erp_private.overtime_requests r JOIN erp_private.firm_pay_runs n ON n.firm_id=p_firm AND n.status='Approved' AND n.month=date_trunc('month',r.work_date)::date
   WHERE r.staff_id=q.staff_id AND r.firm_id=p_firm AND r.outcome='Pay' AND r.work_date>=p_from-93 AND r.work_date<p_from AND r.decided_at>n.approved_at) l
 CROSS JOIN LATERAL (SELECT count(DISTINCT d) days FROM erp_private.leave_requests v CROSS JOIN LATERAL erp_private.work_dates(v.staff_id,greatest(v.starts_on,q.from_on),least(v.ends_on,q.to_on)) d WHERE v.staff_id=q.staff_id AND v.leave_type='Unpaid' AND v.status='Approved' AND v.deleted_at IS NULL AND v.starts_on<=q.to_on AND v.ends_on>=q.from_on) u
 CROSS JOIN LATERAL (SELECT count(*) FILTER(WHERE coalesce(x.status,'Draft')<>'Approved') AS open,count(*) FILTER(WHERE x.status<>'Approved' AND x.version>1) reopened FROM generate_series(erp_private.week_of(q.from_on)::timestamp,least(q.to_on,t-1)::timestamp,interval '7 days') g LEFT JOIN erp_private.time_weeks x ON x.staff_id=q.staff_id AND x.week_start=g::date
   WHERE q.category_code NOT IN('PARTNER','ADMIN') AND g::date+6<t AND q.known<=g::date+6 AND coalesce((erp_private.time_week_rule(g::date)).active,false)) w
 CROSS JOIN LATERAL (SELECT count(*) days FROM (SELECT y.work_date FROM erp_private.attendance y WHERE y.staff_id=q.staff_id AND y.work_date BETWEEN q.from_on AND q.to_on AND y.work_date<t AND y.deleted_at IS NULL AND (y.review_required OR y.clock_in IS NOT NULL AND y.clock_out IS NULL)
   UNION SELECT c.work_date FROM erp_private.attendance_corrections c WHERE c.staff_id=q.staff_id AND c.work_date BETWEEN q.from_on AND q.to_on AND c.status='Waiting') z) a
 -- Only from the start of the staff notice: before it nobody is asked at sign-in.
 CROSS JOIN LATERAL (SELECT count(*) days FROM erp_private.work_dates(q.staff_id,greatest(q.from_on,since,q.known),least(q.to_on,t-1)) d WHERE since IS NOT NULL AND q.category_code<>'PARTNER' AND NOT EXISTS(SELECT 1 FROM erp_private.attendance y WHERE y.staff_id=q.staff_id AND y.work_date=d AND y.deleted_at IS NULL)) m
 WHERE q.staff_id IS NOT NULL;
END $$;
DO $$DECLARE r record;BEGIN
 FOR r IN SELECT p.oid::regprocedure sig FROM pg_proc p WHERE p.pronamespace='erp_private'::regnamespace AND p.proname IN('overtime_ask','overtime_withdraw','overtime_decide','overtime_list','firm_pay_time') LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',r.sig);EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO erp_api',r.sig);
 END LOOP;END $$;
