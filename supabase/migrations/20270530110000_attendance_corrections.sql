-- Corrections of a day: staff ask, another Manager or Partner decides, and the first entry always stays beside the corrected one.
--  * A day without any record can be added the same way, so a visit to a client or a lost connection never blocks work.
--  * A day on approved leave is changed through leave, not here. A day that is still open is finished first.
--  * A Manager's own correction (Staff attendance, Correct with reason) is written in the same history.
CREATE TABLE erp_private.attendance_corrections(
 correction_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid UNIQUE,staff_id uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),work_date date NOT NULL,
 attendance_id uuid REFERENCES erp_private.attendance(attendance_id),
 old_clock_in timestamptz,old_clock_out timestamptz,old_break_minutes integer,old_location text,old_status text,old_reason text,
 new_clock_in timestamptz NOT NULL,new_clock_out timestamptz NOT NULL,new_break_minutes integer NOT NULL CHECK(new_break_minutes BETWEEN 0 AND 1440),new_location text NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),evidence text CHECK(length(evidence)<=500),
 status text NOT NULL DEFAULT 'Waiting' CHECK(status IN('Waiting','Approved','Declined','Withdrawn')),
 requested_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),requested_at timestamptz NOT NULL DEFAULT now(),
 decided_by uuid REFERENCES erp_private.staff_members(staff_id),decided_at timestamptz,decision_note text,CHECK(new_clock_out>new_clock_in),
 CHECK(status NOT IN('Approved','Declined') OR decided_by IS NOT NULL AND decided_by<>staff_id));
CREATE UNIQUE INDEX attendance_corrections_one_waiting ON erp_private.attendance_corrections(staff_id,work_date) WHERE status='Waiting';
CREATE INDEX attendance_corrections_staff_idx ON erp_private.attendance_corrections(staff_id,work_date DESC);
CREATE INDEX attendance_corrections_waiting_idx ON erp_private.attendance_corrections(requested_at) WHERE status='Waiting';
ALTER TABLE erp_private.attendance_corrections ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.attendance_corrections FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.attendance_corrections FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.attendance_corrections FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.attendance_corrections FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('correction_id');

-- Who decides on a person's time: the first Manager or Partner above them, or every Partner when nobody is named.
CREATE FUNCTION erp_private.time_reviewers(p_staff uuid) RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH RECURSIVE up AS (SELECT s.manager_id id,1 n FROM erp_private.staff_members s WHERE s.staff_id=p_staff
   UNION ALL SELECT s.manager_id,up.n+1 FROM up JOIN erp_private.staff_members s ON s.staff_id=up.id WHERE up.n<20),
  lead AS (SELECT s.staff_id,min(up.n) n FROM up JOIN erp_private.staff_members s ON s.staff_id=up.id WHERE s.category_code IN('MANAGER','PARTNER') AND s.access_status='Active' AND s.deleted_at IS NULL AND s.staff_id<>p_staff GROUP BY 1)
 SELECT staff_id FROM lead WHERE n=(SELECT min(n) FROM lead)
 UNION SELECT s.staff_id FROM erp_private.staff_members s WHERE NOT EXISTS(SELECT 1 FROM lead) AND s.category_code='PARTNER' AND s.access_status='Active' AND s.deleted_at IS NULL AND s.staff_id<>p_staff $$;
-- The one rule for who may decide on another person's time.
CREATE FUNCTION erp_private.may_review_time(p_staff uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN RETURN coalesce(erp_private.is_leader(),false) AND p_staff<>(erp_private.actor()).staff_id AND coalesce(erp_private.manages(p_staff),false); END $$;

CREATE FUNCTION erp_private.correction_apply(p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c erp_private.attendance_corrections;r erp_private.attendance;w record;st text;aid uuid;
BEGIN
 SELECT * INTO c FROM erp_private.attendance_corrections WHERE correction_id=p_id;
 PERFORM pg_advisory_xact_lock(hashtextextended(c.staff_id||':attendance',0));
 SELECT * INTO r FROM erp_private.attendance WHERE staff_id=c.staff_id AND work_date=c.work_date FOR UPDATE;
 SELECT * INTO w FROM erp_private.work_day(c.staff_id,c.work_date);
 st:=CASE WHEN date_trunc('minute',c.new_clock_in AT TIME ZONE 'Africa/Nairobi')::time>w.late_after THEN 'Late' ELSE 'Present' END;
 IF r.attendance_id IS NULL THEN
  INSERT INTO erp_private.attendance(staff_id,work_date,clock_in,clock_out,break_minutes,location,status,reason,reviewed_by)
   VALUES(c.staff_id,c.work_date,c.new_clock_in,c.new_clock_out,c.new_break_minutes,c.new_location,st,'Added by correction: '||btrim(c.reason),c.decided_by) RETURNING attendance_id INTO aid;
 ELSE
  aid:=r.attendance_id;
  IF r.status='On leave' THEN RAISE EXCEPTION 'This day is approved leave. Change the leave first.' USING ERRCODE='23514'; END IF;
  IF r.clock_out IS NULL THEN RAISE EXCEPTION 'This day is still open. Finish it first.' USING ERRCODE='23514'; END IF;
  -- The corrected times replace what a time-out left open.
  UPDATE erp_private.attendance_gaps SET status='Counted',reviewed_by=c.decided_by,reviewed_at=now(),review_note='Settled by the approved correction of this day.' WHERE attendance_id=aid AND status IN('Open','To review');
  UPDATE erp_private.attendance_segments SET started_at=c.new_clock_in,ended_at=greatest(ended_at,c.new_clock_in) WHERE attendance_id=aid AND (started_at<c.new_clock_in OR segment_id=(SELECT segment_id FROM erp_private.attendance_segments WHERE attendance_id=aid ORDER BY started_at,ended_at LIMIT 1));
  UPDATE erp_private.attendance SET clock_in=c.new_clock_in,clock_out=c.new_clock_out,break_minutes=c.new_break_minutes,location=c.new_location,status=st,reason='Corrected: '||btrim(c.reason),review_required=false,reviewed_by=c.decided_by WHERE attendance_id=aid;
 END IF;
 UPDATE erp_private.attendance_corrections SET attendance_id=aid WHERE correction_id=p_id;
END $$;
CREATE FUNCTION erp_private.correction_note(p_request uuid,p_staff uuid,p_day date,p_in timestamptz,p_out timestamptz,p_break integer,p_location text,p_reason text,p_evidence text,p_by uuid,p_decided uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r erp_private.attendance;made uuid;
BEGIN
 SELECT * INTO r FROM erp_private.attendance WHERE staff_id=p_staff AND work_date=p_day AND deleted_at IS NULL;
 INSERT INTO erp_private.attendance_corrections(request_id,staff_id,work_date,attendance_id,old_clock_in,old_clock_out,old_break_minutes,old_location,old_status,old_reason,new_clock_in,new_clock_out,new_break_minutes,new_location,reason,evidence,requested_by,status,decided_by,decided_at)
  VALUES(p_request,p_staff,p_day,r.attendance_id,r.clock_in,r.clock_out,r.break_minutes,r.location,r.status,r.reason,p_in,p_out,coalesce(p_break,r.break_minutes,0),coalesce(p_location,r.location),btrim(p_reason),nullif(btrim(coalesce(p_evidence,'')),''),p_by,CASE WHEN p_decided IS NULL THEN 'Waiting' ELSE 'Approved' END,p_decided,CASE WHEN p_decided IS NOT NULL THEN now() END) RETURNING correction_id INTO made;
 RETURN made;
END $$;
CREATE FUNCTION erp_private.correction_check(p_day date,p_in timestamptz,p_out timestamptz,p_break integer) RETURNS void LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE t date:=erp_private.attendance_day();
BEGIN
 IF p_day IS NULL OR p_day>t OR p_day<t-62 THEN RAISE EXCEPTION 'Choose a day in the last 62 days' USING ERRCODE='23514'; END IF;
 IF p_in IS NULL OR p_out IS NULL OR p_out<=p_in OR p_out>now() OR p_out-p_in>interval '24 hours' OR erp_private.attendance_day(p_in)<>p_day THEN RAISE EXCEPTION 'Enter the start and the end of that day. The end must be later than the start and not in the future.' USING ERRCODE='23514'; END IF;
 IF p_break IS NOT NULL AND (p_break<0 OR p_break>extract(epoch FROM p_out-p_in)/60) THEN RAISE EXCEPTION 'The time away is longer than the day' USING ERRCODE='23514'; END IF;
END $$;
CREATE FUNCTION erp_private.correction_ask(p_request uuid,p_day date,p_in timestamptz,p_out timestamptz,p_break integer,p_location text,p_reason text,p_evidence text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;made uuid;
BEGIN
 SELECT correction_id INTO made FROM erp_private.attendance_corrections WHERE request_id=p_request AND staff_id=me;IF FOUND THEN RETURN made; END IF;
 PERFORM erp_private.correction_check(p_day,p_in,p_out,p_break);
 IF length(btrim(coalesce(p_reason,'')))<10 THEN RAISE EXCEPTION 'Say what was wrong, in at least 10 characters' USING ERRCODE='23514'; END IF;
 IF p_location IS NULL OR p_location NOT IN('Nairobi office','Bungoma office','Kisii office','Client site','Remote') THEN RAISE EXCEPTION 'Choose where you worked' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(me||':attendance',0));
 IF EXISTS(SELECT 1 FROM erp_private.attendance WHERE staff_id=me AND work_date=p_day AND deleted_at IS NULL AND (status='On leave' OR clock_out IS NULL)) THEN RAISE EXCEPTION 'This day is open or is approved leave. Finish the day, or ask your Manager to change the leave.' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.attendance_corrections WHERE staff_id=me AND work_date=p_day AND status='Waiting') THEN RAISE EXCEPTION 'A correction for this day is waiting already. Withdraw it first.' USING ERRCODE='23514'; END IF;
 made:=erp_private.correction_note(p_request,me,p_day,p_in,p_out,coalesce(p_break,0),p_location,p_reason,p_evidence,me,NULL);
 INSERT INTO erp_private.notifications(recipient_id,message,event_key) SELECT v,erp_private.staff_label(me)||' asks for a correction of '||to_char(p_day,'DD Mon YYYY')||'. Decide under People & Time, Team planner, Attendance.','attendance-correction:'||made||':'||v FROM erp_private.time_reviewers(me) v ON CONFLICT DO NOTHING;
 RETURN made;
END $$;
CREATE FUNCTION erp_private.correction_decide(p_id uuid,p_approve boolean,p_note text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;c erp_private.attendance_corrections;r erp_private.attendance;
BEGIN
 SELECT * INTO c FROM erp_private.attendance_corrections WHERE correction_id=p_id FOR UPDATE;
 IF NOT FOUND OR NOT erp_private.may_review_time(c.staff_id) THEN RAISE EXCEPTION 'Another Manager or Partner decides on this correction' USING ERRCODE='42501'; END IF;
 IF c.status<>'Waiting' THEN RETURN c.status; END IF;
 IF length(btrim(coalesce(p_note,'')))<5 THEN RAISE EXCEPTION 'Write how you decided' USING ERRCODE='23514'; END IF;
 SELECT * INTO r FROM erp_private.attendance WHERE staff_id=c.staff_id AND work_date=c.work_date AND deleted_at IS NULL;
 IF p_approve AND (r.clock_in,r.clock_out,r.break_minutes) IS DISTINCT FROM (c.old_clock_in,c.old_clock_out,c.old_break_minutes) THEN RAISE EXCEPTION 'The day changed after this was asked. Decline it, so that a new correction can be asked.' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.attendance_corrections SET status=CASE WHEN p_approve THEN 'Approved' ELSE 'Declined' END,decided_by=me,decided_at=now(),decision_note=btrim(p_note) WHERE correction_id=p_id;
 IF p_approve THEN PERFORM erp_private.correction_apply(p_id); END IF;
 INSERT INTO erp_private.notifications(recipient_id,message,event_key) VALUES(c.staff_id,'Your correction of '||to_char(c.work_date,'DD Mon YYYY')||' was '||CASE WHEN p_approve THEN 'approved' ELSE 'declined' END||'. '||btrim(p_note),'attendance-correction-decided:'||p_id) ON CONFLICT DO NOTHING;
 RETURN CASE WHEN p_approve THEN 'Approved' ELSE 'Declined' END;
END $$;
CREATE FUNCTION erp_private.correction_withdraw(p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 UPDATE erp_private.attendance_corrections SET status='Withdrawn',decided_at=now() WHERE correction_id=p_id AND staff_id=(erp_private.actor()).staff_id AND status='Waiting';
 IF NOT FOUND THEN RAISE EXCEPTION 'This correction is no longer waiting' USING ERRCODE='23514'; END IF;
END $$;
-- A Manager or Partner corrects a day of someone they manage without a request.
CREATE FUNCTION erp_private.correction_by_manager(p_attendance uuid,p_in timestamptz,p_out timestamptz,p_break integer,p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;r erp_private.attendance;made uuid;
BEGIN
 SELECT * INTO r FROM erp_private.attendance WHERE attendance_id=p_attendance AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND OR NOT erp_private.may_review_time(r.staff_id) THEN RAISE EXCEPTION 'Another Manager or Partner corrects this day' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.attendance_corrections WHERE staff_id=r.staff_id AND work_date=r.work_date AND status='Waiting') THEN RAISE EXCEPTION 'A correction asked by staff is waiting for this day. Decide on it first.' USING ERRCODE='23514'; END IF;
 IF p_out<=coalesce(p_in,r.clock_in) OR p_out>now() THEN RAISE EXCEPTION 'The end must be later than the start and not in the future' USING ERRCODE='23514'; END IF;
 made:=erp_private.correction_note(NULL,r.staff_id,r.work_date,coalesce(p_in,r.clock_in),p_out,p_break,NULL,p_reason,NULL,me,me);
 IF r.clock_out IS NULL THEN UPDATE erp_private.attendance SET clock_out=p_out,reason=btrim(p_reason),reviewed_by=me,review_required=false WHERE attendance_id=p_attendance;
 ELSE PERFORM erp_private.correction_apply(made); END IF;
END $$;
CREATE FUNCTION erp_private.correction_list(p_team boolean) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;
BEGIN
 IF p_team AND NOT coalesce(erp_private.is_leader(),false) THEN RAISE EXCEPTION 'A Manager or Partner decides on corrections' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(x ORDER BY (x->>'status')<>'Waiting',x->>'requested_at' DESC),'[]') FROM (SELECT jsonb_build_object('correction_id',c.correction_id,'staff',erp_private.staff_label(c.staff_id),'work_date',c.work_date,'status',c.status,'reason',c.reason,'evidence',c.evidence,
   'old',CASE WHEN c.old_clock_in IS NOT NULL THEN jsonb_build_object('clock_in',c.old_clock_in,'clock_out',c.old_clock_out,'break_minutes',c.old_break_minutes,'location',c.old_location,'estimated',c.old_status='Missed punch') END,
   'new',jsonb_build_object('clock_in',c.new_clock_in,'clock_out',c.new_clock_out,'break_minutes',c.new_break_minutes,'location',c.new_location),
   'asked_by',erp_private.staff_label(c.requested_by),'requested_at',c.requested_at,'decided_by',erp_private.staff_label(c.decided_by),'decided_at',c.decided_at,'decision_note',c.decision_note) x
  FROM erp_private.attendance_corrections c WHERE CASE WHEN p_team THEN erp_private.may_review_time(c.staff_id) ELSE c.staff_id=me END ORDER BY (c.status<>'Waiting'),c.requested_at DESC LIMIT 100) q);
END $$;
-- The latest of this person's own past days that still needs a correction, for the header. Nothing when it has been asked.
CREATE FUNCTION erp_private.attendance_to_fix() RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT a.work_date FROM erp_private.attendance a WHERE a.staff_id=(erp_private.actor()).staff_id AND a.deleted_at IS NULL AND a.auto_clocked_out AND a.review_required AND a.work_date BETWEEN erp_private.attendance_day()-62 AND erp_private.attendance_day()-1
  AND NOT EXISTS(SELECT 1 FROM erp_private.attendance_corrections c WHERE c.staff_id=a.staff_id AND c.work_date=a.work_date AND c.status='Waiting') ORDER BY a.work_date DESC LIMIT 1 $$;
DO $$DECLARE r record;BEGIN
 FOR r IN SELECT p.oid::regprocedure sig,p.proname FROM pg_proc p WHERE p.pronamespace='erp_private'::regnamespace AND p.proname IN('time_reviewers','may_review_time','correction_apply','correction_note','correction_check','correction_ask','correction_decide','correction_withdraw','correction_by_manager','correction_list','attendance_to_fix') LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',r.sig);
  IF r.proname NOT IN('correction_apply','correction_note','correction_check') THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO erp_api',r.sig); END IF;
 END LOOP;END $$;
