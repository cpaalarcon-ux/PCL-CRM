-- "Waiting on you" digest. One notification per person per weekday morning, built from work that is directly theirs.
-- It reuses the existing bell; mentions stay the only immediate interrupt. Each person can switch their own digest off.
CREATE TABLE erp_private.staff_digest_settings (
 staff_id uuid PRIMARY KEY REFERENCES erp_private.staff_members,
 digest_enabled boolean NOT NULL DEFAULT true,
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE erp_private.staff_digest_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.staff_digest_settings FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.staff_digest_settings FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON erp_private.staff_digest_settings TO erp_api;
CREATE POLICY digest_settings_own_read ON erp_private.staff_digest_settings FOR SELECT TO erp_api USING (staff_id = (erp_private.actor()).staff_id);
CREATE POLICY digest_settings_own_write ON erp_private.staff_digest_settings FOR INSERT TO erp_api WITH CHECK (staff_id = (erp_private.actor()).staff_id);
CREATE POLICY digest_settings_own_update ON erp_private.staff_digest_settings FOR UPDATE TO erp_api USING (staff_id = (erp_private.actor()).staff_id) WITH CHECK (staff_id = (erp_private.actor()).staff_id);

-- What is waiting on one person. Only work that is directly theirs or that they alone can decide:
-- their overdue and due-today tasks, journals returned to them, and (Managers and Partners) submitted journals they did not prepare.
CREATE FUNCTION erp_private.waiting_items(p_staff uuid, p_today date) RETURNS TABLE(kind text, n integer) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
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
$$;
REVOKE ALL ON FUNCTION erp_private.waiting_items(uuid, date) FROM PUBLIC, anon, authenticated, service_role, erp_api;

-- The wording of one digest, shared by the scan and the tests. Returns null when nothing is waiting.
CREATE FUNCTION erp_private.waiting_digest_text(p_staff uuid, p_today date) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE parts text[] := '{}'; r record;
BEGIN
 FOR r IN SELECT * FROM erp_private.waiting_items(p_staff, p_today) WHERE n > 0 ORDER BY CASE kind WHEN 'journals_to_review' THEN 1 WHEN 'journals_returned' THEN 2 WHEN 'tasks_overdue' THEN 3 ELSE 4 END LOOP
  parts := parts || (r.n::text || ' ' || CASE r.kind
   WHEN 'journals_to_review' THEN CASE WHEN r.n = 1 THEN 'journal to review' ELSE 'journals to review' END
   WHEN 'journals_returned' THEN CASE WHEN r.n = 1 THEN 'journal returned to you' ELSE 'journals returned to you' END
   WHEN 'tasks_overdue' THEN CASE WHEN r.n = 1 THEN 'overdue task' ELSE 'overdue tasks' END
   ELSE CASE WHEN r.n = 1 THEN 'task due today' ELSE 'tasks due today' END END);
 END LOOP;
 IF array_length(parts, 1) IS NULL THEN RETURN NULL; END IF;
 RETURN 'Waiting on you: ' || array_to_string(parts, ', ') || '.';
END; $$;
REVOKE ALL ON FUNCTION erp_private.waiting_digest_text(uuid, date) FROM PUBLIC, anon, authenticated, service_role, erp_api;

-- Weekday mornings at 08:00 Nairobi time (05:00 UTC). One digest per person per day; a person who switched it off gets none.
CREATE FUNCTION erp_private.waiting_digest_scan(p_today date DEFAULT NULL) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r record; msg text; n integer := 0; today date := coalesce(p_today, (now() AT TIME ZONE 'Africa/Nairobi')::date);
BEGIN
 IF extract(isodow FROM today) > 5 THEN RETURN 0; END IF;
 FOR r IN SELECT s.staff_id FROM erp_private.staff_members s
  LEFT JOIN erp_private.staff_digest_settings d ON d.staff_id = s.staff_id
  WHERE s.deleted_at IS NULL AND s.access_status = 'Active' AND (s.contract_end_date IS NULL OR s.contract_end_date >= today)
   AND coalesce(d.digest_enabled, true) AND s.category_code <> 'ADMIN'
 LOOP
  msg := erp_private.waiting_digest_text(r.staff_id, today);
  IF msg IS NOT NULL THEN
   INSERT INTO erp_private.notifications(recipient_id, message, event_key) VALUES (r.staff_id, msg, 'digest:' || today::text || ':' || r.staff_id::text) ON CONFLICT (event_key) DO NOTHING;
   IF FOUND THEN n := n + 1; END IF;
  END IF;
 END LOOP;
 RETURN n;
END; $$;
REVOKE ALL ON FUNCTION erp_private.waiting_digest_scan(date) FROM PUBLIC, anon, authenticated, service_role, erp_api;
SELECT cron.schedule('pcl-waiting-digest','0 5 * * 1-5','select erp_private.waiting_digest_scan();');
