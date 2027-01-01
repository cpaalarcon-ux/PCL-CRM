-- Attendance and time by person and month, for a Manager about the people they answer for and for a Partner about everyone. Totals only, and read only.
-- Days with no attendance count only from the start of the staff notice, never for Partners: before it, nobody was asked at sign-in.
CREATE FUNCTION erp_private.time_report(p_from date,p_to date) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE t date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;since date:=(SELECT min(n.starts_on) FROM erp_private.attendance_notices n);me uuid:=(erp_private.actor()).staff_id;staff uuid[];out jsonb;
BEGIN
 IF NOT coalesce(erp_private.is_leader(),false) THEN RAISE EXCEPTION 'A Manager or Partner opens this report' USING ERRCODE='42501'; END IF;
 IF p_from IS NULL OR p_to IS NULL OR p_from>p_to OR p_to-p_from>190 THEN RAISE EXCEPTION 'Choose a range up to 190 days' USING ERRCODE='23514'; END IF;
 SELECT coalesce(array_agg(s.staff_id),'{}') INTO staff FROM erp_private.staff_members s WHERE s.access_status='Active' AND s.deleted_at IS NULL AND s.category_code<>'ADMIN' AND (s.staff_id=me OR erp_private.manages(s.staff_id));
 WITH grid AS MATERIALIZED (SELECT s.staff_id,g::date d,date_trunc('month',g)::date m,w.working AND g::date>=s.created_at::date working,s.category_code FROM erp_private.staff_members s CROSS JOIN generate_series(p_from::timestamp,least(p_to,t)::timestamp,interval '1 day') g CROSS JOIN LATERAL erp_private.work_day(s.staff_id,g::date) w WHERE s.staff_id=ANY(staff)),
 att AS MATERIALIZED (SELECT a.*,CASE WHEN a.clock_in IS NOT NULL AND a.clock_out IS NOT NULL THEN greatest(0,(extract(epoch FROM a.clock_out-a.clock_in)/60)::integer-a.break_minutes) ELSE 0 END net FROM erp_private.attendance a WHERE a.staff_id=ANY(staff) AND a.work_date BETWEEN p_from AND p_to AND a.deleted_at IS NULL),
 days AS (SELECT g.staff_id,g.m,count(*) FILTER(WHERE g.working) working_days,count(*) FILTER(WHERE a.clock_in IS NOT NULL) present,count(*) FILTER(WHERE a.status='Late') late,count(*) FILTER(WHERE a.status='On leave') on_leave,
   count(*) FILTER(WHERE g.working AND a.attendance_id IS NULL AND g.d<t AND g.d>=since AND g.category_code<>'PARTNER') missing,count(*) FILTER(WHERE g.d<t AND (a.review_required OR a.clock_in IS NOT NULL AND a.clock_out IS NULL)) to_settle,count(*) FILTER(WHERE a.net>720) long_days,coalesce(sum(a.net) FILTER(WHERE NOT a.review_required),0) attended
   FROM grid g LEFT JOIN att a ON a.staff_id=g.staff_id AND a.work_date=g.d GROUP BY 1,2),
 tim AS (SELECT x.staff_id,date_trunc('month',x.work_date)::date m,sum(x.hours) hours,sum(x.hours) FILTER(WHERE x.status='Approved') approved,sum(x.hours) FILTER(WHERE x.status='Approved' AND x.billable) billable FROM erp_private.timesheets x WHERE x.staff_id=ANY(staff) AND x.work_date BETWEEN p_from AND p_to AND x.deleted_at IS NULL AND x.status<>'Rejected' GROUP BY 1,2),
 internal AS (SELECT x.staff_id,date_trunc('month',x.work_date)::date m,sum(x.hours) hours FROM erp_private.internal_time x WHERE x.staff_id=ANY(staff) AND x.work_date BETWEEN p_from AND p_to AND x.deleted_at IS NULL GROUP BY 1,2),
 fixed AS (SELECT c.staff_id,date_trunc('month',c.work_date)::date m,count(*) n FROM erp_private.attendance_corrections c WHERE c.staff_id=ANY(staff) AND c.work_date BETWEEN p_from AND p_to AND c.status='Approved' GROUP BY 1,2),
 extra AS (SELECT o.staff_id,date_trunc('month',o.work_date)::date m,sum(o.approved_hours) hours FROM erp_private.overtime_requests o WHERE o.staff_id=ANY(staff) AND o.work_date BETWEEN p_from AND p_to AND o.status='Approved' GROUP BY 1,2),
 rows AS (SELECT d.*,coalesce(x.hours,0) hours,coalesce(x.approved,0) approved,coalesce(x.billable,0) billable,coalesce(i.hours,0) internal,coalesce(f.n,0) corrected,coalesce(e.hours,0) overtime FROM days d LEFT JOIN tim x USING(staff_id,m) LEFT JOIN internal i USING(staff_id,m) LEFT JOIN fixed f USING(staff_id,m) LEFT JOIN extra e USING(staff_id,m))
 SELECT jsonb_build_object('from',p_from,'to',least(p_to,t),'notice',since,
  'rows',(SELECT coalesce(jsonb_agg(to_jsonb(r)||jsonb_build_object('staff',erp_private.staff_label(r.staff_id),'office',coalesce(s.branch_location,'No office')) ORDER BY r.m DESC,s.full_name),'[]') FROM rows r JOIN erp_private.staff_members s ON s.staff_id=r.staff_id),
  -- Time by the firm whose work it is. A firm the reader may not open is counted without its name.
  'firms',(SELECT coalesce(jsonb_agg(q ORDER BY q.firm),'[]') FROM (SELECT coalesce(f.firm_code,'Other firms') firm,sum(z.hours) hours,sum(z.approved) approved,sum(z.billable) billable,sum(z.internal) internal FROM (
     SELECT j.handling_firm_id firm_id,x.hours,CASE WHEN x.status='Approved' THEN x.hours ELSE 0 END approved,CASE WHEN x.status='Approved' AND x.billable THEN x.hours ELSE 0 END billable,0 internal FROM erp_private.timesheets x JOIN erp_private.projects j ON j.project_id=x.project_id WHERE x.staff_id=ANY(staff) AND x.work_date BETWEEN p_from AND p_to AND x.deleted_at IS NULL AND x.status<>'Rejected'
     UNION ALL SELECT x.firm_id,0,0,0,x.hours FROM erp_private.internal_time x WHERE x.staff_id=ANY(staff) AND x.work_date BETWEEN p_from AND p_to AND x.deleted_at IS NULL) z
    LEFT JOIN erp_private.firms f ON f.firm_id=z.firm_id AND EXISTS(SELECT 1 FROM erp_private.staff_firm_access v WHERE v.staff_id=me AND v.firm_id=f.firm_id AND v.deleted_at IS NULL) GROUP BY 1) q),
  'waiting',jsonb_build_object('weeks',(SELECT count(*) FROM erp_private.time_weeks w WHERE w.staff_id=ANY(staff) AND w.staff_id<>me AND w.status IN('Submitted','Checked')),
   'weeks_late',(SELECT count(*) FROM jsonb_array_elements(erp_private.time_week_list(t-55,t)) z WHERE (z->>'late')::boolean),
   'entries',(SELECT count(*) FROM erp_private.timesheets x WHERE x.staff_id=ANY(staff) AND x.staff_id<>me AND x.status='Submitted' AND x.deleted_at IS NULL),
   'corrections',(SELECT count(*) FROM erp_private.attendance_corrections c WHERE c.staff_id=ANY(staff) AND c.staff_id<>me AND c.status='Waiting'),
   'overtime',(SELECT count(*) FROM erp_private.overtime_requests o WHERE o.staff_id=ANY(staff) AND o.staff_id<>me AND o.status='Waiting'),
   'leave',(SELECT count(*) FROM erp_private.leave_requests l WHERE l.staff_id=ANY(staff) AND l.staff_id<>me AND l.status='Pending' AND l.deleted_at IS NULL)),
  -- Only for the firms whose payroll the reader may open: how many people have something to review in the last month of the range.
  'payroll',(SELECT coalesce(jsonb_agg(jsonb_build_object('firm',f.firm_code,'month',to_char(least(p_to,t),'YYYY-MM'),'people',n.people,'points',n.points) ORDER BY f.firm_code),'[]') FROM erp_private.firms f CROSS JOIN LATERAL (SELECT count(*) people,count(*) FILTER(WHERE y.overtime+y.overtime_waiting+y.overtime_late+y.overtime_undone+y.unpaid_days+y.weeks_open+y.days_to_settle+y.days_missing>0) points FROM erp_private.firm_pay_time(f.firm_id,date_trunc('month',least(p_to,t))::date,(date_trunc('month',least(p_to,t))+interval '1 month -1 day')::date) y) n
    WHERE f.deleted_at IS NULL AND n.people>0)) INTO out;
 RETURN out;
END $$;
REVOKE ALL ON FUNCTION erp_private.time_report(date,date) FROM PUBLIC,anon,authenticated,service_role;GRANT EXECUTE ON FUNCTION erp_private.time_report(date,date) TO erp_api;
