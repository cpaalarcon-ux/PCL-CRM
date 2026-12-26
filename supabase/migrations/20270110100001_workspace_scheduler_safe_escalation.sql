-- The two maintenance jobs previously traversed projects in arbitrary order
-- and could deadlock on transaction-scoped project-period locks.
-- Take the same maintenance lock first, without skipping or disabling either
-- job, and traverse projects in a deterministic order. Individual project
-- locks, task/period guards, RLS and existing grants remain unchanged.
CREATE OR REPLACE FUNCTION erp_private.run_workspace_scheduler()
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE scheduled_project record; generated_count integer:=0; escalated integer:=0;
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('erp_private:workspace-maintenance:v1',0));
 FOR scheduled_project IN
  SELECT DISTINCT ps.project_id
  FROM erp_private.project_schedules ps JOIN erp_private.projects pr USING(project_id)
  JOIN erp_private.clients cl USING(client_id)
  WHERE ps.enabled AND ps.deleted_at IS NULL AND pr.deleted_at IS NULL AND pr.status='Active'
   AND cl.deleted_at IS NULL AND cl.service_status='Active' AND cl.record_status<>'Archived'
   AND pr.client_hold IS NULL AND erp_private.client_is_active(pr.client_id)
  ORDER BY ps.project_id
 LOOP
  generated_count:=generated_count+erp_private.generate_project_tasks(scheduled_project.project_id);
 END LOOP;

 INSERT INTO erp_private.notifications(recipient_id,task_id,message,event_key)
 SELECT DISTINCT r.staff_id,t.task_id,'Overdue task: '||t.task_name,'overdue:'||t.task_id::text||':'||r.staff_id::text
 FROM erp_private.tasks t JOIN erp_private.projects p ON p.project_id=t.project_id
 LEFT JOIN erp_private.project_schedules s ON s.project_id=p.project_id
 CROSS JOIN LATERAL(SELECT t.assigned_to staff_id UNION SELECT s.reviewer_id) r
 WHERE t.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status<>'Archived'
  AND t.due_at<now()-interval '5 minutes' AND t.status NOT IN ('Completed','Cancelled')
  AND t.client_hold IS NULL AND NOT t.redate_needed AND r.staff_id IS NOT NULL
 ON CONFLICT(event_key) DO NOTHING;

 -- Escalation is review work, not assignment: the task_assignee_guard
 -- deliberately allows only Assistants to hold tasks. Keep the existing task
 -- owner, status and any existing blocking reason. Record one reviewer
 -- notification and the matching immutable escalation event atomically.
 -- A reviewer with no active firm access cannot receive the escalation.
 WITH eligible AS MATERIALIZED (
  SELECT DISTINCT t.task_id,t.task_name,t.assigned_to,s.reviewer_id
  FROM erp_private.tasks t
  JOIN erp_private.projects p ON p.project_id=t.project_id
  JOIN erp_private.project_schedules s ON s.project_id=p.project_id
  JOIN erp_private.staff_members r ON r.staff_id=s.reviewer_id
  JOIN erp_private.staff_firm_access fa ON fa.staff_id=r.staff_id AND fa.firm_id=p.handling_firm_id AND fa.deleted_at IS NULL
  WHERE t.client_hold IS NULL AND t.requires_document AND t.status IN ('Pending','In Progress','Blocked')
   AND t.due_at<now() AND t.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status<>'Archived'
   AND s.enabled AND s.deleted_at IS NULL AND r.access_status='Active' AND r.deleted_at IS NULL
   AND r.category_code IN ('PARTNER','MANAGER','SUPERVISOR') AND t.assigned_to<>s.reviewer_id
   AND (r.contract_end_date IS NULL OR r.contract_end_date >= (now() AT TIME ZONE 'Africa/Nairobi')::date)
   AND NOT EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.task_id=t.task_id AND d.deleted_at IS NULL)
   AND NOT EXISTS(SELECT 1 FROM erp_private.notifications n WHERE n.event_key='missing-document:'||t.task_id::text)
 ), notified AS (
  INSERT INTO erp_private.notifications(recipient_id,task_id,message,event_key)
  SELECT reviewer_id,task_id,'Missing document: '||task_name,'missing-document:'||task_id::text
  FROM eligible ORDER BY task_id,reviewer_id
  ON CONFLICT(event_key) DO NOTHING
  RETURNING task_id,recipient_id
 )
 INSERT INTO erp_private.task_events(task_id,event_type,from_staff_id,to_staff_id,reason)
 SELECT e.task_id,'Missing documents',e.assigned_to,n.recipient_id,
  'Required upload is overdue; escalated to the reviewer. Assistant retains task ownership.'
 FROM notified n JOIN eligible e ON e.task_id=n.task_id AND e.reviewer_id=n.recipient_id;
 GET DIAGNOSTICS escalated=ROW_COUNT;
 RETURN jsonb_build_object('generated',generated_count,'escalated',escalated);
END; $$;

CREATE OR REPLACE FUNCTION erp_private.period_archive_tick()
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE p record;
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('erp_private:workspace-maintenance:v1',0));
 FOR p IN SELECT project_id FROM erp_private.projects
  WHERE tax_master AND deleted_at IS NULL AND status<>'Archived' ORDER BY project_id
 LOOP
  PERFORM erp_private.generate_project_tasks(p.project_id);
  PERFORM erp_private.archive_closed_periods(p.project_id);
 END LOOP;
END; $$;
