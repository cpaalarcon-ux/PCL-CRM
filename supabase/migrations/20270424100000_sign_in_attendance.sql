-- Attendance from the first sign-in of the day, with stepping out, coming back and finishing work (Partner decision of 1 January 2027; paper, section 4.5).
--  * Nothing here starts until a Partner publishes the staff notice that says what is recorded, why, who sees it and for how long it is kept.
--  * Still one record for a person and a day. Work and time away are segments of it, kept by triggers, so every older way to clock in or out keeps them right.
--  * A session that times out is never counted silently as work: the gap is explained by the person and, if they say they worked, checked by a Manager.
--  * Hours everywhere stay "clock out less clock in less break minutes": time away is part of the break minutes.

CREATE TABLE erp_private.attendance_notices(
 notice_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL UNIQUE,body text NOT NULL CHECK(length(btrim(body)) BETWEEN 200 AND 6000),
 retention_months integer NOT NULL CHECK(retention_months BETWEEN 12 AND 120),starts_on date NOT NULL,
 published_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),published_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE erp_private.attendance_notice_reads(notice_id uuid NOT NULL REFERENCES erp_private.attendance_notices(notice_id),staff_id uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),read_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(notice_id,staff_id));
CREATE INDEX attendance_notice_reads_staff_idx ON erp_private.attendance_notice_reads(staff_id);
-- Signed in without starting work: asked once for each sign-in.
CREATE TABLE erp_private.attendance_skips(session_id uuid NOT NULL,staff_id uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),work_date date NOT NULL,reason text NOT NULL CHECK(reason IN('Not starting work','On leave','Only looking something up')),created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(session_id,staff_id));
CREATE INDEX attendance_skips_staff_idx ON erp_private.attendance_skips(staff_id,work_date);

ALTER TABLE erp_private.attendance ADD COLUMN away_since timestamptz,ADD COLUMN away_seconds integer NOT NULL DEFAULT 0 CHECK(away_seconds>=0);
-- Time away can be longer than the eight hours a break was limited to.
DO $$DECLARE c text;BEGIN
 SELECT conname INTO c FROM pg_constraint WHERE conrelid='erp_private.attendance'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%break_minutes%480%';
 IF c IS NULL THEN RAISE EXCEPTION 'attendance break limit not found'; END IF;
 EXECUTE format('ALTER TABLE erp_private.attendance DROP CONSTRAINT %I',c);
END $$;
ALTER TABLE erp_private.attendance ADD CONSTRAINT attendance_break_minutes_check CHECK(break_minutes BETWEEN 0 AND 1440);

CREATE TABLE erp_private.attendance_segments(
 segment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),attendance_id uuid NOT NULL REFERENCES erp_private.attendance(attendance_id),
 kind text NOT NULL CHECK(kind IN('Work','Away')),started_at timestamptz NOT NULL,ended_at timestamptz,CHECK(ended_at IS NULL OR ended_at>=started_at));
CREATE INDEX attendance_segments_day_idx ON erp_private.attendance_segments(attendance_id,started_at);
CREATE UNIQUE INDEX attendance_segments_one_open ON erp_private.attendance_segments(attendance_id) WHERE ended_at IS NULL;
CREATE TABLE erp_private.attendance_gaps(
 gap_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),attendance_id uuid NOT NULL REFERENCES erp_private.attendance(attendance_id),staff_id uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),
 from_at timestamptz NOT NULL,to_at timestamptz NOT NULL,status text NOT NULL DEFAULT 'Open' CHECK(status IN('Open','To review','Away','Counted')),note text,answered_at timestamptz,
 reviewed_by uuid REFERENCES erp_private.staff_members(staff_id),reviewed_at timestamptz,review_note text,CHECK(to_at>from_at));
CREATE UNIQUE INDEX attendance_gaps_one_open ON erp_private.attendance_gaps(attendance_id) WHERE status='Open';
CREATE INDEX attendance_gaps_staff_idx ON erp_private.attendance_gaps(staff_id,status);
CREATE INDEX attendance_gaps_day_idx ON erp_private.attendance_gaps(attendance_id);

DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['attendance_notices','attendance_notice_reads','attendance_skips','attendance_segments','attendance_gaps'] LOOP
 EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);
 EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
END LOOP;END $$;
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.attendance_notices FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('notice_id');
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.attendance_gaps FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('gap_id');
CREATE FUNCTION erp_private.attendance_notice_frozen() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$BEGIN RAISE EXCEPTION 'A published notice is not edited; publish a new one' USING ERRCODE='23514'; END $$;
CREATE TRIGGER notice_frozen BEFORE UPDATE ON erp_private.attendance_notices FOR EACH ROW EXECUTE FUNCTION erp_private.attendance_notice_frozen();

CREATE FUNCTION erp_private.attendance_day(p_at timestamptz DEFAULT now()) RETURNS date LANGUAGE sql STABLE SET search_path='' AS $$ SELECT (p_at AT TIME ZONE 'Africa/Nairobi')::date $$;
CREATE FUNCTION erp_private.attendance_notice_now() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT notice_id FROM erp_private.attendance_notices WHERE starts_on<=erp_private.attendance_day() ORDER BY starts_on DESC,published_at DESC LIMIT 1 $$;

-- ---- The day and its segments --------------------------------------------------------------------------------------------------------
-- Closing a day while the person is away ends it when they left. A gap nobody settled keeps the day in review, whoever closes it.
CREATE FUNCTION erp_private.attendance_close_rules() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.clock_out IS NOT NULL AND OLD.clock_out IS NULL THEN
  IF OLD.away_since IS NOT NULL THEN
   NEW.clock_out:=OLD.away_since;NEW.away_since:=NULL;
   IF NEW.auto_clocked_out THEN NEW.reason:='Stepped out and did not come back. Closed at the time of stepping out. Manager must confirm actual attendance.'; END IF;
  END IF;
  IF NEW.auto_clocked_out OR OLD.away_since IS NOT NULL THEN NEW.break_minutes:=(NEW.recorded_break_seconds+NEW.away_seconds)/60; END IF;
 END IF;
 IF NEW.clock_out IS NOT NULL THEN
  NEW.break_minutes:=least(NEW.break_minutes,greatest(0,floor(extract(epoch FROM NEW.clock_out-NEW.clock_in)/60))::integer);
  IF NOT NEW.review_required AND EXISTS(SELECT 1 FROM erp_private.attendance_gaps g WHERE g.attendance_id=NEW.attendance_id AND g.status IN('Open','To review')) THEN NEW.review_required:=true; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER attendance_close_rules BEFORE UPDATE ON erp_private.attendance FOR EACH ROW EXECUTE FUNCTION erp_private.attendance_close_rules();
CREATE FUNCTION erp_private.attendance_segments_sync() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n integer;
BEGIN
 IF NEW.clock_in IS NULL THEN RETURN NULL; END IF;
 IF TG_OP='INSERT' THEN INSERT INTO erp_private.attendance_segments(attendance_id,kind,started_at,ended_at) VALUES(NEW.attendance_id,'Work',NEW.clock_in,NEW.clock_out);RETURN NULL; END IF;
 -- A day that began before segments existed gets its first one now.
 IF NOT EXISTS(SELECT 1 FROM erp_private.attendance_segments WHERE attendance_id=NEW.attendance_id) THEN INSERT INTO erp_private.attendance_segments(attendance_id,kind,started_at,ended_at) VALUES(NEW.attendance_id,'Work',NEW.clock_in,OLD.clock_out); END IF;
 IF NEW.clock_out IS DISTINCT FROM OLD.clock_out THEN
  IF NEW.clock_out IS NULL THEN
   INSERT INTO erp_private.attendance_segments(attendance_id,kind,started_at,ended_at) VALUES(NEW.attendance_id,'Away',OLD.clock_out,now());
   INSERT INTO erp_private.attendance_segments(attendance_id,kind,started_at) VALUES(NEW.attendance_id,'Work',now());
  ELSE
   UPDATE erp_private.attendance_segments SET ended_at=greatest(started_at,NEW.clock_out) WHERE attendance_id=NEW.attendance_id AND (ended_at IS NULL OR ended_at>NEW.clock_out);
   GET DIAGNOSTICS n=ROW_COUNT;
   IF n=0 THEN UPDATE erp_private.attendance_segments SET ended_at=NEW.clock_out WHERE segment_id=(SELECT segment_id FROM erp_private.attendance_segments WHERE attendance_id=NEW.attendance_id ORDER BY started_at DESC,(kind='Work') DESC LIMIT 1); END IF;
  END IF;
 ELSIF NEW.clock_out IS NULL AND NEW.away_since IS DISTINCT FROM OLD.away_since THEN
  UPDATE erp_private.attendance_segments SET ended_at=coalesce(NEW.away_since,now()) WHERE attendance_id=NEW.attendance_id AND ended_at IS NULL;
  INSERT INTO erp_private.attendance_segments(attendance_id,kind,started_at) VALUES(NEW.attendance_id,CASE WHEN NEW.away_since IS NULL THEN 'Work' ELSE 'Away' END,coalesce(NEW.away_since,now()));
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER attendance_segments_sync AFTER INSERT OR UPDATE ON erp_private.attendance FOR EACH ROW EXECUTE FUNCTION erp_private.attendance_segments_sync();

-- Take a stretch of time out of a day: the work segment around it is cut in two.
CREATE FUNCTION erp_private.attendance_cut_away(p_attendance uuid,p_from timestamptz,p_to timestamptz) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s erp_private.attendance_segments;t timestamptz;
BEGIN
 SELECT * INTO s FROM erp_private.attendance_segments WHERE attendance_id=p_attendance AND kind='Work' AND started_at<=p_from AND (ended_at IS NULL OR ended_at>p_from) ORDER BY started_at DESC LIMIT 1;
 IF NOT FOUND THEN RETURN; END IF;
 t:=least(p_to,coalesce(s.ended_at,p_to));
 UPDATE erp_private.attendance_segments SET ended_at=p_from WHERE segment_id=s.segment_id;
 INSERT INTO erp_private.attendance_segments(attendance_id,kind,started_at,ended_at) VALUES(p_attendance,'Away',p_from,t);
 IF s.ended_at IS NULL OR s.ended_at>t THEN INSERT INTO erp_private.attendance_segments(attendance_id,kind,started_at,ended_at) VALUES(p_attendance,'Work',t,s.ended_at); END IF;
 UPDATE erp_private.attendance SET away_seconds=away_seconds+extract(epoch FROM t-p_from)::integer,break_minutes=CASE WHEN clock_out IS NULL THEN break_minutes ELSE least(1440,break_minutes+extract(epoch FROM t-p_from)::integer/60) END WHERE attendance_id=p_attendance;
END $$;

-- ---- Steps of the person ---------------------------------------------------------------------------------------------------------------
CREATE FUNCTION erp_private.attendance_own(p_staff uuid) RETURNS erp_private.attendance LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r erp_private.attendance;
BEGIN
 IF erp_private.attendance_notice_now() IS NULL THEN RAISE EXCEPTION 'Sign-in attendance starts once the staff notice is published' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_staff||':attendance',0));
 SELECT * INTO r FROM erp_private.attendance WHERE staff_id=p_staff AND work_date=erp_private.attendance_day() AND deleted_at IS NULL FOR UPDATE;
 RETURN r;
END $$;
-- Start, or come back: one call whichever it is, and pressing it twice or on two devices changes nothing the second time.
CREATE FUNCTION erp_private.attendance_start(p_location text,p_late boolean,p_reason text,p_resume_task boolean) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;r erp_private.attendance;why text:=nullif(btrim(coalesce(p_reason,'')),'');did text;
BEGIN
 r:=erp_private.attendance_own(me);
 INSERT INTO erp_private.attendance_notice_reads(notice_id,staff_id) VALUES(erp_private.attendance_notice_now(),me) ON CONFLICT DO NOTHING;
 IF r.attendance_id IS NULL THEN
  IF p_location IS NULL OR p_location NOT IN('Nairobi office','Bungoma office','Kisii office','Client site','Remote') THEN RAISE EXCEPTION 'Choose where you are working' USING ERRCODE='22023'; END IF;
  IF p_late AND length(coalesce(why,''))<3 THEN RAISE EXCEPTION 'Give the reason for starting late' USING ERRCODE='22023'; END IF;
  INSERT INTO erp_private.attendance(staff_id,work_date,clock_in,location,status,reason) VALUES(me,erp_private.attendance_day(),now(),p_location,CASE WHEN p_late THEN 'Late' ELSE 'Present' END,why);did:='Started';
 ELSIF r.status='On leave' THEN RAISE EXCEPTION 'You have approved leave today. Ask your Manager to change it before you start work.' USING ERRCODE='23514';
 ELSIF r.clock_out IS NOT NULL THEN
  UPDATE erp_private.attendance SET clock_out=NULL,away_seconds=away_seconds+extract(epoch FROM now()-r.clock_out)::integer,break_minutes=0,reason=concat_ws(' | ',reason,'Came back the same day'||coalesce(': '||why,'')) WHERE attendance_id=r.attendance_id;did:='Came back';
 ELSIF r.away_since IS NOT NULL THEN
  UPDATE erp_private.attendance SET away_since=NULL,away_seconds=away_seconds+extract(epoch FROM now()-r.away_since)::integer WHERE attendance_id=r.attendance_id;did:='Came back';
 ELSE did:='Already started'; END IF;
 IF did='Came back' AND p_resume_task THEN UPDATE erp_private.task_timers SET paused_seconds=paused_seconds+greatest(0,extract(epoch FROM now()-paused_at)::integer),paused_at=NULL WHERE staff_id=me AND status='Running' AND paused_at IS NOT NULL; END IF;
 IF did<>'Already started' THEN UPDATE erp_private.staff_presence SET manual_status='Auto',break_started_at=NULL WHERE staff_id=me; END IF;
 RETURN did;
END $$;
-- A break that is running ends where the person leaves.
CREATE FUNCTION erp_private.attendance_end_break(p_staff uuid,p_attendance uuid,p_at timestamptz) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 UPDATE erp_private.attendance a SET recorded_break_seconds=a.recorded_break_seconds+greatest(0,extract(epoch FROM p_at-p.break_started_at)::integer) FROM erp_private.staff_presence p WHERE a.attendance_id=p_attendance AND p.staff_id=p_staff AND p.break_started_at IS NOT NULL;
 UPDATE erp_private.staff_presence SET manual_status='Auto',break_started_at=NULL WHERE staff_id=p_staff;
END $$;
CREATE FUNCTION erp_private.attendance_step_out() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;r erp_private.attendance;
BEGIN
 r:=erp_private.attendance_own(me);
 IF r.clock_in IS NULL OR r.clock_out IS NOT NULL THEN RAISE EXCEPTION 'You have not started work today' USING ERRCODE='23514'; END IF;
 IF r.away_since IS NOT NULL THEN RETURN; END IF;
 PERFORM erp_private.attendance_end_break(me,r.attendance_id,now());
 UPDATE erp_private.task_timers SET paused_at=now() WHERE staff_id=me AND status='Running' AND paused_at IS NULL;
 UPDATE erp_private.attendance SET away_since=now() WHERE attendance_id=r.attendance_id;
END $$;
CREATE FUNCTION erp_private.attendance_finish() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;r erp_private.attendance;
BEGIN
 r:=erp_private.attendance_own(me);
 IF r.clock_in IS NULL THEN RAISE EXCEPTION 'You have not started work today' USING ERRCODE='23514'; END IF;
 IF r.clock_out IS NULL THEN
  PERFORM erp_private.attendance_end_break(me,r.attendance_id,now());
  UPDATE erp_private.attendance SET clock_out=now(),break_minutes=least(1440,(recorded_break_seconds+away_seconds)/60) WHERE attendance_id=r.attendance_id;
 END IF;
 RETURN erp_private.attendance_day_summary(r.attendance_id);
END $$;
CREATE FUNCTION erp_private.attendance_skip(p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 INSERT INTO erp_private.attendance_skips(session_id,staff_id,work_date,reason) VALUES((auth.jwt()->>'session_id')::uuid,(erp_private.actor()).staff_id,erp_private.attendance_day(),p_reason) ON CONFLICT DO NOTHING;
END $$;

-- ---- Gaps after a time-out --------------------------------------------------------------------------------------------------------------
-- Called when a new sign-in is seen, before presence is refreshed. Thirty minutes is how long a session lasts without activity.
CREATE FUNCTION erp_private.attendance_note_gap(p_session uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;p erp_private.staff_presence;r erp_private.attendance;since timestamptz;
BEGIN
 SELECT * INTO p FROM erp_private.staff_presence WHERE staff_id=me;
 IF NOT FOUND OR p.session_id=p_session OR least(p.last_seen_at,p.last_activity_at)>now()-interval '30 minutes' OR erp_private.attendance_notice_now() IS NULL THEN RETURN; END IF;
 r:=erp_private.attendance_own(me);
 IF r.clock_in IS NULL OR r.clock_out IS NOT NULL OR r.away_since IS NOT NULL OR EXISTS(SELECT 1 FROM erp_private.attendance_gaps WHERE attendance_id=r.attendance_id AND status='Open') THEN RETURN; END IF;
 SELECT greatest(coalesce(p.break_started_at,least(p.last_activity_at,p.last_seen_at)),max(started_at)) INTO since FROM erp_private.attendance_segments WHERE attendance_id=r.attendance_id AND ended_at IS NULL;
 since:=greatest(since,r.clock_in);IF since>now()-interval '30 minutes' THEN RETURN; END IF;
 INSERT INTO erp_private.attendance_gaps(attendance_id,staff_id,from_at,to_at) VALUES(r.attendance_id,me,since,now());
 UPDATE erp_private.staff_presence SET manual_status='Auto',break_started_at=NULL WHERE staff_id=me;
 UPDATE erp_private.task_timers SET stopped_at=coalesce(paused_at,since),status='Needs review',notes='The session ended while the timer ran. Enter the hours you worked on the task.' WHERE staff_id=me AND status='Running' AND started_at<=since;
END $$;
CREATE FUNCTION erp_private.attendance_gap_answer(p_gap uuid,p_worked boolean,p_note text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;g erp_private.attendance_gaps;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(me||':attendance',0));
 SELECT * INTO g FROM erp_private.attendance_gaps WHERE gap_id=p_gap AND staff_id=me FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'This gap is not available to you' USING ERRCODE='42501'; END IF;
 IF g.status<>'Open' THEN RETURN g.status; END IF;
 IF p_worked AND length(btrim(coalesce(p_note,'')))<10 THEN RAISE EXCEPTION 'Say what you worked on, in at least 10 characters' USING ERRCODE='22023'; END IF;
 IF NOT p_worked THEN PERFORM erp_private.attendance_cut_away(g.attendance_id,g.from_at,g.to_at); END IF;
 UPDATE erp_private.attendance_gaps SET status=CASE WHEN p_worked THEN 'To review' ELSE 'Away' END,note=nullif(btrim(coalesce(p_note,'')),''),answered_at=now() WHERE gap_id=p_gap;
 IF p_worked THEN UPDATE erp_private.attendance SET review_required=true WHERE attendance_id=g.attendance_id; END IF;
 RETURN CASE WHEN p_worked THEN 'To review' ELSE 'Away' END;
END $$;
CREATE FUNCTION erp_private.attendance_gap_review(p_gap uuid,p_count boolean,p_note text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;g erp_private.attendance_gaps;
BEGIN
 SELECT * INTO g FROM erp_private.attendance_gaps WHERE gap_id=p_gap;
 IF NOT FOUND OR NOT erp_private.is_leader() OR NOT coalesce(erp_private.manages(g.staff_id),false) THEN RAISE EXCEPTION 'This gap is not available to you' USING ERRCODE='42501'; END IF;
 IF g.staff_id=me THEN RAISE EXCEPTION 'Another Manager or Partner checks your own time' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(g.staff_id||':attendance',0));
 SELECT * INTO g FROM erp_private.attendance_gaps WHERE gap_id=p_gap FOR UPDATE;
 IF g.status NOT IN('Open','To review') THEN RETURN g.status; END IF;
 IF length(btrim(coalesce(p_note,'')))<5 THEN RAISE EXCEPTION 'Write how you decided' USING ERRCODE='22023'; END IF;
 IF NOT p_count THEN PERFORM erp_private.attendance_cut_away(g.attendance_id,g.from_at,g.to_at); END IF;
 UPDATE erp_private.attendance_gaps SET status=CASE WHEN p_count THEN 'Counted' ELSE 'Away' END,reviewed_by=me,reviewed_at=now(),review_note=btrim(p_note) WHERE gap_id=p_gap;
 -- An estimated clock-out is a separate question and stays in review.
 UPDATE erp_private.attendance SET review_required=(auto_clocked_out AND reviewed_by IS NULL) WHERE attendance_id=g.attendance_id AND NOT EXISTS(SELECT 1 FROM erp_private.attendance_gaps x WHERE x.attendance_id=g.attendance_id AND x.status IN('Open','To review'));
 INSERT INTO erp_private.notifications(recipient_id,message,event_key) VALUES(g.staff_id,'Your time from '||to_char(g.from_at AT TIME ZONE 'Africa/Nairobi','DD Mon HH24:MI')||' to '||to_char(g.to_at AT TIME ZONE 'Africa/Nairobi','HH24:MI')||CASE WHEN p_count THEN ' counts as work.' ELSE ' does not count as work.' END||' '||btrim(p_note),'attendance-gap:'||p_gap) ON CONFLICT DO NOTHING;
 RETURN CASE WHEN p_count THEN 'Counted' ELSE 'Away' END;
END $$;

-- ---- What the screen needs ---------------------------------------------------------------------------------------------------------------
-- What to ask this person now, if anything. Partners are never asked; they can still record their day themselves.
CREATE FUNCTION erp_private.attendance_prompt(p_session uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a record;n erp_private.attendance_notices;r erp_private.attendance;g erp_private.attendance_gaps;ask text;begun timestamptz;
BEGIN
 SELECT * INTO n FROM erp_private.attendance_notices WHERE notice_id=erp_private.attendance_notice_now();IF NOT FOUND THEN RETURN NULL; END IF;
 a:=erp_private.actor();
 SELECT * INTO r FROM erp_private.attendance WHERE staff_id=a.staff_id AND work_date=erp_private.attendance_day() AND deleted_at IS NULL;
 SELECT * INTO g FROM erp_private.attendance_gaps WHERE attendance_id=r.attendance_id AND status='Open';
 IF g.gap_id IS NOT NULL THEN ask:='gap';
 ELSIF r.away_since IS NOT NULL THEN ask:='return';
 ELSIF r.status IS DISTINCT FROM 'On leave' AND a.category_code<>'PARTNER' AND NOT EXISTS(SELECT 1 FROM erp_private.attendance_skips k WHERE k.session_id=p_session AND k.staff_id=a.staff_id AND k.work_date=erp_private.attendance_day()) THEN
  IF r.attendance_id IS NULL THEN ask:='start';
  ELSIF r.clock_out IS NOT NULL THEN SELECT issued_at INTO begun FROM erp_private.pilot_sessions WHERE session_id=p_session;IF begun>r.clock_out THEN ask:='again'; END IF; END IF;
 END IF;
 RETURN jsonb_build_object('ask',ask,'away_since',r.away_since,'clock_out',r.clock_out,'gap',CASE WHEN g.gap_id IS NOT NULL THEN jsonb_build_object('gap_id',g.gap_id,'from_at',g.from_at,'to_at',g.to_at) END,
  'notice_read',EXISTS(SELECT 1 FROM erp_private.attendance_notice_reads x WHERE x.notice_id=n.notice_id AND x.staff_id=a.staff_id),'notice',jsonb_build_object('body',n.body,'retention_months',n.retention_months,'starts_on',n.starts_on),
  'paused_task',(SELECT k.task_name FROM erp_private.task_timers t JOIN erp_private.tasks k USING(task_id) WHERE t.staff_id=a.staff_id AND t.status='Running' AND t.paused_at IS NOT NULL));
END $$;
CREATE FUNCTION erp_private.attendance_day_summary(p_attendance uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH d AS (SELECT *,coalesce(clock_out,away_since,now()) ends FROM erp_private.attendance WHERE attendance_id=p_attendance AND (staff_id=(erp_private.actor()).staff_id OR erp_private.manages(staff_id))),
  s AS (SELECT g.* FROM erp_private.attendance_segments g JOIN d USING(attendance_id)),
  m AS (SELECT round(extract(epoch FROM d.ends-d.clock_in)/60)::integer elapsed,d.away_seconds/60 away,d.recorded_break_seconds/60 breaks,CASE WHEN d.clock_out IS NULL THEN (d.away_seconds+d.recorded_break_seconds)/60 ELSE d.break_minutes END less FROM d)
 SELECT jsonb_build_object('attendance_id',d.attendance_id,'work_date',d.work_date,'staff',erp_private.staff_label(d.staff_id),'clock_in',d.clock_in,'clock_out',d.clock_out,'away_since',d.away_since,'location',d.location,'review_required',d.review_required,'reason',d.reason,
  'elapsed',m.elapsed,'away',m.away,'breaks',m.breaks,'attended',greatest(0,m.elapsed-m.less),
  'logged',(SELECT round(coalesce(sum(t.hours),0)*60)::integer FROM erp_private.timesheets t WHERE t.staff_id=d.staff_id AND t.work_date=d.work_date AND t.deleted_at IS NULL AND t.status<>'Rejected'),
  'segments',(SELECT coalesce(jsonb_agg(jsonb_build_object('kind',s.kind,'started_at',s.started_at,'ended_at',s.ended_at) ORDER BY s.started_at,s.ended_at),'[]') FROM s WHERE s.ended_at IS NULL OR s.ended_at>s.started_at),
  'gaps',(SELECT coalesce(jsonb_agg(jsonb_build_object('gap_id',g.gap_id,'from_at',g.from_at,'to_at',g.to_at,'status',g.status,'note',g.note,'review_note',g.review_note,'reviewed_by_name',erp_private.staff_label(g.reviewed_by)) ORDER BY g.from_at),'[]') FROM erp_private.attendance_gaps g WHERE g.attendance_id=d.attendance_id)) FROM d,m
$$;
CREATE FUNCTION erp_private.attendance_gap_list() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(x ORDER BY x->>'from_at'),'[]') FROM (SELECT jsonb_build_object('gap_id',g.gap_id,'staff',erp_private.staff_label(g.staff_id),'from_at',g.from_at,'to_at',g.to_at,'status',g.status,'note',g.note) x
  FROM erp_private.attendance_gaps g WHERE g.status IN('Open','To review') AND g.staff_id<>(erp_private.actor()).staff_id AND erp_private.is_leader() AND erp_private.manages(g.staff_id) ORDER BY g.from_at LIMIT 100) q
$$;

-- ---- The staff notice --------------------------------------------------------------------------------------------------------------------
CREATE FUNCTION erp_private.attendance_notice_publish(p_request uuid,p_body text,p_months integer,p_starts date) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a record;id uuid;
BEGIN
 a:=erp_private.actor();
 IF a.category_code IS DISTINCT FROM 'PARTNER' THEN RAISE EXCEPTION 'A Partner publishes the staff notice' USING ERRCODE='42501'; END IF;
 SELECT notice_id INTO id FROM erp_private.attendance_notices WHERE request_id=p_request AND published_by=a.staff_id;IF FOUND THEN RETURN id; END IF;
 IF p_starts<=erp_private.attendance_day() THEN RAISE EXCEPTION 'Staff must be told first: start tomorrow or later' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.attendance_notices(request_id,body,retention_months,starts_on,published_by) VALUES(p_request,btrim(p_body),p_months,p_starts,a.staff_id) RETURNING notice_id INTO id;
 INSERT INTO erp_private.notifications(recipient_id,message,event_key) SELECT s.staff_id,'Staff notice: from '||to_char(p_starts,'DD Mon YYYY')||' your first sign-in of the day starts your attendance. Read the notice under Time, Staff notice.','attendance-notice:'||id||':'||s.staff_id
  FROM erp_private.staff_members s WHERE s.access_status='Active' AND s.deleted_at IS NULL ON CONFLICT DO NOTHING;
 RETURN id;
END $$;
CREATE FUNCTION erp_private.attendance_notice_read() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('notices',(SELECT coalesce(jsonb_agg(jsonb_build_object('body',n.body,'retention_months',n.retention_months,'starts_on',n.starts_on,'published_by_name',erp_private.staff_label(n.published_by),'in_force',n.notice_id=erp_private.attendance_notice_now(),
   'readers',CASE WHEN erp_private.is_leader() THEN (SELECT count(*) FROM erp_private.attendance_notice_reads r WHERE r.notice_id=n.notice_id) END) ORDER BY n.starts_on DESC,n.published_at DESC),'[]') FROM erp_private.attendance_notices n WHERE (erp_private.actor()).staff_id IS NOT NULL))
$$;

DO $$DECLARE r record;BEGIN
 FOR r IN SELECT p.oid::regprocedure sig,p.prorettype='trigger'::regtype trig,p.proname FROM pg_proc p WHERE p.pronamespace='erp_private'::regnamespace AND p.proname IN('attendance_notice_frozen','attendance_day','attendance_notice_now','attendance_close_rules','attendance_segments_sync','attendance_cut_away','attendance_own','attendance_start','attendance_end_break','attendance_step_out','attendance_finish','attendance_skip','attendance_note_gap','attendance_gap_answer','attendance_gap_review','attendance_prompt','attendance_day_summary','attendance_gap_list','attendance_notice_publish','attendance_notice_read') LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',r.sig);
  IF NOT r.trig AND r.proname NOT IN('attendance_cut_away','attendance_own','attendance_end_break') THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO erp_api',r.sig); END IF;
 END LOOP;END $$;
