-- Item 8 of the messenger plan, as bell notifications (no new conversation needed):
-- 1) the Monday digest for Managers and Partners also says how many filing deadlines fall in the coming week;
-- 2) a Tax planning status report that has waited more than two days for its Tax Lead confirmation is flagged to the people who can confirm it, once a week until it is confirmed.
-- The due-date table does not record whether a return was filed, so the Monday line counts deadlines, not unfiled returns.

CREATE OR REPLACE FUNCTION erp_private.waiting_items(p_staff uuid, p_today date) RETURNS TABLE(kind text, n integer) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 WITH me AS (SELECT staff_id, category_code FROM erp_private.staff_members WHERE staff_id = p_staff)
 SELECT 'tasks_overdue', count(*)::integer FROM erp_private.tasks t
  WHERE t.assigned_to = p_staff AND t.deleted_at IS NULL AND t.status NOT IN ('Completed','Cancelled') AND t.due_at IS NOT NULL AND NOT t.redate_needed
   AND (t.due_at AT TIME ZONE 'Africa/Nairobi')::date < p_today
 UNION ALL
 SELECT 'tasks_today', count(*)::integer FROM erp_private.tasks t
  WHERE t.assigned_to = p_staff AND t.deleted_at IS NULL AND t.status NOT IN ('Completed','Cancelled') AND t.due_at IS NOT NULL AND NOT t.redate_needed
   AND (t.due_at AT TIME ZONE 'Africa/Nairobi')::date = p_today
 UNION ALL
 SELECT 'journals_returned', count(*)::integer FROM erp_private.ledger_journals j
  WHERE j.status = 'Returned' AND p_staff IN (j.prepared_by, j.last_prepared_by)
 UNION ALL
 SELECT 'journals_to_review', count(*)::integer FROM erp_private.ledger_journals j
  JOIN erp_private.ledger_periods pr ON pr.period_id = j.period_id
  JOIN erp_private.projects p ON p.project_id = pr.project_id AND p.deleted_at IS NULL
  JOIN me ON me.category_code IN ('PARTNER','MANAGER')
  WHERE j.status = 'Submitted' AND p_staff NOT IN (j.prepared_by, j.last_prepared_by)
   AND (me.category_code = 'PARTNER' OR EXISTS (SELECT 1 FROM erp_private.staff_firm_access a WHERE a.staff_id = p_staff AND a.firm_id = p.handling_firm_id AND a.deleted_at IS NULL))
 UNION ALL
 SELECT 'deadlines_week', count(DISTINCT d.due_id)::integer FROM erp_private.period_due_dates d
  JOIN me ON me.category_code IN ('PARTNER','MANAGER')
  JOIN erp_private.clients c ON c.client_id = d.client_id AND c.deleted_at IS NULL
  WHERE extract(isodow FROM p_today) = 1
   AND coalesce(d.kra_due_date, d.suggested_due_date) BETWEEN p_today AND p_today + 6
   AND (me.category_code = 'PARTNER' OR EXISTS (SELECT 1 FROM erp_private.client_firm_links l JOIN erp_private.staff_firm_access a ON a.firm_id = l.firm_id AND a.staff_id = p_staff AND a.deleted_at IS NULL WHERE l.client_id = d.client_id AND l.deleted_at IS NULL))
$$;

CREATE OR REPLACE FUNCTION erp_private.waiting_digest_text(p_staff uuid, p_today date) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE parts text[] := '{}'; r record;
BEGIN
 FOR r IN SELECT * FROM erp_private.waiting_items(p_staff, p_today) WHERE n > 0 ORDER BY CASE kind WHEN 'journals_to_review' THEN 1 WHEN 'journals_returned' THEN 2 WHEN 'deadlines_week' THEN 3 WHEN 'tasks_overdue' THEN 4 ELSE 5 END LOOP
  parts := parts || (r.n::text || ' ' || CASE r.kind
   WHEN 'journals_to_review' THEN CASE WHEN r.n = 1 THEN 'journal to review' ELSE 'journals to review' END
   WHEN 'journals_returned' THEN CASE WHEN r.n = 1 THEN 'journal returned to you' ELSE 'journals returned to you' END
   WHEN 'deadlines_week' THEN CASE WHEN r.n = 1 THEN 'filing deadline this week' ELSE 'filing deadlines this week' END
   WHEN 'tasks_overdue' THEN CASE WHEN r.n = 1 THEN 'overdue task' ELSE 'overdue tasks' END
   ELSE CASE WHEN r.n = 1 THEN 'task due today' ELSE 'tasks due today' END END);
 END LOOP;
 IF array_length(parts, 1) IS NULL THEN RETURN NULL; END IF;
 RETURN 'Waiting on you: ' || array_to_string(parts, ', ') || '.';
END; $$;

-- Tax Lead confirmation reminder. The person who generated the report cannot confirm it, so they are not nagged.
CREATE FUNCTION erp_private.taxlead_reminder_scan(p_today date DEFAULT NULL) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r record; s record; n integer := 0; today date := coalesce(p_today, (now() AT TIME ZONE 'Africa/Nairobi')::date);
BEGIN
 IF extract(isodow FROM today) > 5 THEN RETURN 0; END IF;
 FOR r IN SELECT k.pack_id, k.generated_by, k.as_of, k.generated_at, k.project_id, c.company_name, p.handling_firm_id
  FROM erp_private.ledger_report_packs k
  JOIN erp_private.projects p ON p.project_id = k.project_id
  JOIN erp_private.clients c ON c.client_id = k.client_id
  WHERE k.pack_kind = 'Tax planning status' AND (k.generated_at AT TIME ZONE 'Africa/Nairobi')::date <= today - 2
   AND NOT EXISTS (SELECT 1 FROM erp_private.ledger_report_pack_events e WHERE e.pack_id = k.pack_id AND e.event = 'TaxLeadConfirmed')
 LOOP
  FOR s IN SELECT m.staff_id FROM erp_private.staff_members m
   WHERE m.deleted_at IS NULL AND m.access_status = 'Active' AND (m.contract_end_date IS NULL OR m.contract_end_date >= today)
    AND m.category_code IN ('PARTNER','MANAGER') AND m.staff_id <> r.generated_by
    AND (m.category_code = 'PARTNER' OR EXISTS (SELECT 1 FROM erp_private.staff_firm_access a WHERE a.staff_id = m.staff_id AND a.firm_id = r.handling_firm_id AND a.deleted_at IS NULL))
  LOOP
   INSERT INTO erp_private.notifications(recipient_id, message, event_key)
    VALUES (s.staff_id, 'Tax planning status report for ' || r.company_name || ' (as of ' || to_char(r.as_of, 'DD Mon YYYY') || ') has waited ' || (today - (r.generated_at AT TIME ZONE 'Africa/Nairobi')::date)::text || ' days for Tax Lead confirmation.',
     'taxlead:' || r.pack_id::text || ':' || s.staff_id::text || ':' || to_char(today, 'IYYY-IW'))
    ON CONFLICT (event_key) DO NOTHING;
   IF FOUND THEN n := n + 1; END IF;
  END LOOP;
 END LOOP;
 RETURN n;
END; $$;
REVOKE ALL ON FUNCTION erp_private.taxlead_reminder_scan(date) FROM PUBLIC, anon, authenticated, service_role, erp_api;
SELECT cron.schedule('pcl-taxlead-reminder','10 5 * * 1-5','select erp_private.taxlead_reminder_scan();');
