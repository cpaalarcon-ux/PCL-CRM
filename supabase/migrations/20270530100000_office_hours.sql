-- Working hours, grace and holidays by office and by person, with a start date for every change. Replaces the fixed "weekdays, 08:15" rule.
--  * The first rule is what Nexus did before: every office, Monday to Friday, 08:00 to 17:00, 15 minutes of grace. Nothing changes until a Partner adds a rule.
--  * For a day, a person's own rule is used first, then the rule of their office (Branch on the staff record), then the rule for all offices.
--  * A rule starts tomorrow or later, so a day that has passed is never judged by a rule made afterwards. Rules are never edited; one that has not started can be withdrawn.
--  * A late start needs a reason and is shown. It never changes pay.
CREATE TABLE erp_private.work_schedules(
 schedule_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid UNIQUE,
 office text NOT NULL CHECK(office IN('All offices','Nairobi','Bungoma','Kisii','Other','One person')),staff_id uuid REFERENCES erp_private.staff_members(staff_id),
 kind text NOT NULL DEFAULT 'Fixed hours' CHECK(kind IN('Fixed hours','Own hours','Follow the office')),
 days smallint[] NOT NULL DEFAULT '{1,2,3,4,5}' CHECK(cardinality(days) BETWEEN 1 AND 7 AND days<@'{1,2,3,4,5,6,7}'::smallint[]),
 starts time NOT NULL DEFAULT '08:00',ends time NOT NULL DEFAULT '17:00',grace_minutes integer NOT NULL DEFAULT 15 CHECK(grace_minutes BETWEEN 0 AND 120),
 effective_from date NOT NULL,reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 1000),
 set_by uuid REFERENCES erp_private.staff_members(staff_id),created_at timestamptz NOT NULL DEFAULT now(),
 withdrawn_by uuid REFERENCES erp_private.staff_members(staff_id),withdrawn_at timestamptz,
 CHECK(ends>starts),CHECK((office='One person')=(staff_id IS NOT NULL)),CHECK(kind<>'Follow the office' OR office<>'All offices'));
CREATE UNIQUE INDEX work_schedules_one_start ON erp_private.work_schedules(office,coalesce(staff_id,'00000000-0000-0000-0000-000000000000'::uuid),effective_from) WHERE withdrawn_at IS NULL;
CREATE INDEX work_schedules_staff_idx ON erp_private.work_schedules(staff_id) WHERE staff_id IS NOT NULL;
-- One office closed on a working day, or working on a weekend or holiday. Firm-wide holidays stay in public_holidays.
CREATE TABLE erp_private.office_days(
 day_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),office text NOT NULL CHECK(office IN('Nairobi','Bungoma','Kisii','Other')),work_date date NOT NULL,works boolean NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 1000),set_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),created_at timestamptz NOT NULL DEFAULT now(),
 withdrawn_by uuid REFERENCES erp_private.staff_members(staff_id),withdrawn_at timestamptz);
CREATE UNIQUE INDEX office_days_one ON erp_private.office_days(office,work_date) WHERE withdrawn_at IS NULL;
DO $$DECLARE r record;BEGIN FOR r IN SELECT * FROM (VALUES('work_schedules','schedule_id'),('office_days','day_id')) v(t,k) LOOP
 EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',r.t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',r.t);
 EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',r.t);
 EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',r.t);
END LOOP;END $$;
INSERT INTO erp_private.work_schedules(office,effective_from,reason) VALUES('All offices','2020-01-01','The hours Nexus used before rules by office: a start after 08:15 on a weekday is late.');
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.work_schedules FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('schedule_id');
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.office_days FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('day_id');

-- What one day is for one person. late_after is empty when nobody is late: a day off, a holiday, or a person who keeps their own hours.
CREATE FUNCTION erp_private.work_day(p_staff uuid,p_day date) RETURNS TABLE(working boolean,office text,kind text,starts time,ends time,late_after time,why text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH s AS (SELECT staff_id,branch_location office FROM erp_private.staff_members WHERE staff_id=p_staff),
  own AS (SELECT w.* FROM erp_private.work_schedules w WHERE w.staff_id=p_staff AND w.withdrawn_at IS NULL AND w.effective_from<=p_day ORDER BY w.effective_from DESC LIMIT 1),
  off AS (SELECT w.* FROM erp_private.work_schedules w JOIN s ON w.office=s.office WHERE w.withdrawn_at IS NULL AND w.effective_from<=p_day ORDER BY w.effective_from DESC LIMIT 1),
  firm AS (SELECT w.* FROM erp_private.work_schedules w WHERE w.office='All offices' AND w.withdrawn_at IS NULL AND w.effective_from<=p_day ORDER BY w.effective_from DESC LIMIT 1),
  r AS (SELECT q.* FROM (SELECT 1 n,own.* FROM own UNION ALL SELECT 2,off.* FROM off UNION ALL SELECT 3,firm.* FROM firm) q WHERE q.kind<>'Follow the office' ORDER BY q.n LIMIT 1),
  x AS (SELECT d.works,d.reason FROM erp_private.office_days d JOIN s USING(office) WHERE d.work_date=p_day AND d.withdrawn_at IS NULL),
  h AS (SELECT name FROM erp_private.public_holidays WHERE holiday_date=p_day AND NOT is_working_day),
  a AS (SELECT r.*,s.office home,coalesce((SELECT works FROM x),extract(isodow FROM p_day)::smallint=ANY(r.days) AND NOT EXISTS(SELECT 1 FROM h)) ok FROM s CROSS JOIN r)
 SELECT a.ok,coalesce(a.home,'All offices'),a.kind,a.starts,a.ends,CASE WHEN a.ok AND a.kind='Fixed hours' THEN a.starts+make_interval(mins=>a.grace_minutes) END,
  CASE WHEN a.ok THEN NULL ELSE coalesce((SELECT reason FROM x),(SELECT name FROM h),'Not a working day') END FROM a $$;
CREATE FUNCTION erp_private.work_dates(p_staff uuid,p_from date,p_to date) RETURNS SETOF date LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT g::date FROM generate_series(p_from::timestamp,least(p_to,p_from+400)::timestamp,interval '1 day') g WHERE (SELECT w.working FROM erp_private.work_day(p_staff,g::date) w) ORDER BY 1 $$;
-- To the minute, as before: 08:15:59 is still on time when the limit is 08:15.
CREATE FUNCTION erp_private.late_now(p_staff uuid) RETURNS TABLE(late boolean,late_after text,why text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(date_trunc('minute',now() AT TIME ZONE 'Africa/Nairobi')::time>w.late_after,false),to_char(w.late_after,'HH24:MI'),w.why FROM erp_private.work_day(p_staff,(now() AT TIME ZONE 'Africa/Nairobi')::date) w $$;

CREATE FUNCTION erp_private.work_hours_partner() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a record;BEGIN a:=erp_private.actor();IF a.category_code IS DISTINCT FROM 'PARTNER' THEN RAISE EXCEPTION 'A Partner sets working hours' USING ERRCODE='42501'; END IF;RETURN a.staff_id;END $$;
CREATE FUNCTION erp_private.work_schedule_add(p_request uuid,p_office text,p_staff uuid,p_kind text,p_days smallint[],p_starts time,p_ends time,p_grace integer,p_from date,p_reason text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=erp_private.work_hours_partner();made uuid;
BEGIN
 SELECT schedule_id INTO made FROM erp_private.work_schedules WHERE request_id=p_request AND set_by=me;IF FOUND THEN RETURN made; END IF;
 IF p_from IS NULL OR p_from<=(now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'New hours start tomorrow or later, so that staff can be told first' USING ERRCODE='23514'; END IF;
 IF p_ends<=p_starts THEN RAISE EXCEPTION 'The day must end after it starts' USING ERRCODE='23514'; END IF;
 IF p_staff IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.staff_members WHERE staff_id=p_staff AND deleted_at IS NULL) THEN RAISE EXCEPTION 'Choose a person' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('work_schedules',0));
 IF EXISTS(SELECT 1 FROM erp_private.work_schedules WHERE office=p_office AND staff_id IS NOT DISTINCT FROM p_staff AND effective_from=p_from AND withdrawn_at IS NULL) THEN RAISE EXCEPTION 'Hours already start on that day. Withdraw them first.' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.work_schedules(request_id,office,staff_id,kind,days,starts,ends,grace_minutes,effective_from,reason,set_by)
  VALUES(p_request,p_office,p_staff,p_kind,ARRAY(SELECT DISTINCT unnest(p_days) ORDER BY 1),p_starts,p_ends,p_grace,p_from,btrim(p_reason),me) RETURNING schedule_id INTO made;
 RETURN made;
END $$;
CREATE FUNCTION erp_private.office_day_add(p_office text,p_day date,p_works boolean,p_reason text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=erp_private.work_hours_partner();made uuid;
BEGIN
 IF p_day IS NULL OR p_day<=(now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'Choose tomorrow or a later day' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.office_days SET withdrawn_by=me,withdrawn_at=now() WHERE office=p_office AND work_date=p_day AND withdrawn_at IS NULL;
 INSERT INTO erp_private.office_days(office,work_date,works,reason,set_by) VALUES(p_office,p_day,p_works,btrim(p_reason),me) RETURNING day_id INTO made;
 RETURN made;
END $$;
CREATE FUNCTION erp_private.work_hours_withdraw(p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=erp_private.work_hours_partner();t date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;n integer;m integer;
BEGIN
 UPDATE erp_private.work_schedules SET withdrawn_by=me,withdrawn_at=now() WHERE schedule_id=p_id AND effective_from>t AND withdrawn_at IS NULL;GET DIAGNOSTICS n=ROW_COUNT;
 UPDATE erp_private.office_days SET withdrawn_by=me,withdrawn_at=now() WHERE day_id=p_id AND work_date>t AND withdrawn_at IS NULL;GET DIAGNOSTICS m=ROW_COUNT;
 IF n+m=0 THEN RAISE EXCEPTION 'This has started already. Add new hours with a later start instead.' USING ERRCODE='23514'; END IF;
END $$;
CREATE FUNCTION erp_private.work_hours_read() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE t date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;
BEGIN
 PERFORM erp_private.work_hours_partner();
 RETURN jsonb_build_object('today',t,
  'schedules',(SELECT coalesce(jsonb_agg(jsonb_build_object('schedule_id',w.schedule_id,'office',w.office,'staff',erp_private.staff_label(w.staff_id),'kind',w.kind,'days',w.days,'starts',to_char(w.starts,'HH24:MI'),'ends',to_char(w.ends,'HH24:MI'),'grace_minutes',w.grace_minutes,'effective_from',w.effective_from,'reason',w.reason,'set_by',erp_private.staff_label(w.set_by),'withdrawn',w.withdrawn_at IS NOT NULL,
    'state',CASE WHEN w.withdrawn_at IS NOT NULL THEN 'Withdrawn' WHEN w.effective_from>t THEN 'Starts later' WHEN EXISTS(SELECT 1 FROM erp_private.work_schedules n WHERE n.office=w.office AND n.staff_id IS NOT DISTINCT FROM w.staff_id AND n.withdrawn_at IS NULL AND n.effective_from<=t AND n.effective_from>w.effective_from) THEN 'Ended' ELSE 'In use' END)
    ORDER BY array_position(ARRAY['All offices','Nairobi','Bungoma','Kisii','Other','One person'],w.office),w.staff_id,w.effective_from DESC,w.created_at DESC),'[]') FROM erp_private.work_schedules w),
  'office_days',(SELECT coalesce(jsonb_agg(jsonb_build_object('day_id',d.day_id,'office',d.office,'work_date',d.work_date,'works',d.works,'reason',d.reason,'set_by',erp_private.staff_label(d.set_by)) ORDER BY d.work_date DESC,d.office),'[]') FROM erp_private.office_days d WHERE d.withdrawn_at IS NULL AND d.work_date>=t-365),
  'no_office',(SELECT coalesce(jsonb_agg(erp_private.staff_label(s.staff_id) ORDER BY s.full_name),'[]') FROM erp_private.staff_members s WHERE s.access_status='Active' AND s.deleted_at IS NULL AND s.branch_location IS NULL AND s.category_code<>'ADMIN'));
END $$;
DO $$DECLARE r record;BEGIN
 FOR r IN SELECT p.oid::regprocedure sig,p.proname FROM pg_proc p WHERE p.pronamespace='erp_private'::regnamespace AND p.proname IN('work_day','work_dates','late_now','work_hours_partner','work_schedule_add','office_day_add','work_hours_withdraw','work_hours_read') LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',r.sig);IF r.proname<>'work_hours_partner' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO erp_api',r.sig); END IF;
 END LOOP;END $$;
