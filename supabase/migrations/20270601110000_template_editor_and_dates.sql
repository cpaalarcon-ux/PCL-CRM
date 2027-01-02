-- Template editor and the three kinds of date (service catalogue specification v2.0, sections 2 and 5).
-- 1. Each template task says what kind of date it has: internal target, statutory deadline (with its legal source) or client-agreed date; and which tasks come first.
-- 2. A draft can be changed until it is approved. Whoever changed a draft does not approve it, unless they are the only practitioner. Every save is kept.
-- 3. A task made from a template keeps its kind of date. A statutory or client-agreed date moves only with a reason, which is kept; internal targets do not move with it.
-- 4. A statutory deadline of a yearly or one-off task goes to the Managers and Partners of the project 14 days before. Monthly filings keep the existing reminders. An internal target does not escalate.

ALTER TABLE erp_private.service_template_tasks
 ADD COLUMN date_type text NOT NULL DEFAULT 'Internal target' CHECK(date_type IN('Internal target','Statutory deadline','Client-agreed date')),
 ADD COLUMN legal_source text CHECK(legal_source IS NULL OR char_length(btrim(legal_source)) BETWEEN 5 AND 300),
 ADD COLUMN depends_on text[] NOT NULL DEFAULT '{}',
 ADD CONSTRAINT service_template_tasks_statutory_source CHECK(date_type<>'Statutory deadline' OR legal_source IS NOT NULL);

CREATE TABLE erp_private.service_template_edits(
 edit_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 template_id uuid NOT NULL REFERENCES erp_private.service_templates ON DELETE RESTRICT,
 edited_by uuid NOT NULL REFERENCES erp_private.staff_members ON DELETE RESTRICT,
 edited_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 before_values jsonb NOT NULL,
 after_values jsonb NOT NULL
);
CREATE INDEX service_template_edits_template_idx ON erp_private.service_template_edits(template_id,edited_at DESC);
CREATE INDEX service_template_edits_by_idx ON erp_private.service_template_edits(edited_by);
ALTER TABLE erp_private.service_template_edits ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.service_template_edits FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.service_template_edits FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON erp_private.service_template_edits TO erp_api;
CREATE POLICY ste_read ON erp_private.service_template_edits FOR SELECT TO erp_api USING((erp_private.actor()).category_code IN('PARTNER','MANAGER'));
CREATE POLICY ste_insert ON erp_private.service_template_edits FOR INSERT TO erp_api WITH CHECK((erp_private.actor()).category_code IN('PARTNER','MANAGER') AND edited_by=(erp_private.actor()).staff_id);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON erp_private.service_template_edits FOR EACH ROW EXECUTE FUNCTION erp_private.practice_records_immutable();

-- Tasks and services of a draft are replaced when it is saved. Once approved or retired, nothing leaves.
CREATE FUNCTION erp_private.service_template_child_delete_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
 IF (SELECT status FROM erp_private.service_templates WHERE template_id=OLD.template_id) IS DISTINCT FROM 'Draft' THEN RAISE EXCEPTION 'Only a draft service template can be changed. Propose a new version instead.' USING ERRCODE='23514'; END IF;
 RETURN OLD;
END $$;
DROP TRIGGER no_delete ON erp_private.service_template_tasks;
DROP TRIGGER no_delete ON erp_private.service_template_services;
CREATE TRIGGER draft_delete BEFORE DELETE ON erp_private.service_template_tasks FOR EACH ROW EXECUTE FUNCTION erp_private.service_template_child_delete_guard();
CREATE TRIGGER draft_delete BEFORE DELETE ON erp_private.service_template_services FOR EACH ROW EXECUTE FUNCTION erp_private.service_template_child_delete_guard();
GRANT DELETE ON erp_private.service_template_tasks,erp_private.service_template_services TO erp_api;
CREATE POLICY stt_delete ON erp_private.service_template_tasks FOR DELETE TO erp_api USING((erp_private.actor()).category_code IN('PARTNER','MANAGER'));
CREATE POLICY sts_delete ON erp_private.service_template_services FOR DELETE TO erp_api USING((erp_private.actor()).category_code IN('PARTNER','MANAGER'));

-- The name, group and description of a draft may change with it. Everything else of the guard stays as it was.
DO $$
DECLARE def text:=pg_get_functiondef('erp_private.service_templates_guard()'::regprocedure);
 was text:='IF ROW(NEW.template_code,NEW.version,NEW.name,NEW.service_group,NEW.description,NEW.source,NEW.proposed_by,NEW.proposed_at) IS DISTINCT FROM ROW(OLD.template_code,OLD.version,OLD.name,OLD.service_group,OLD.description,OLD.source,OLD.proposed_by,OLD.proposed_at) THEN';
BEGIN
 IF position(was IN def)=0 THEN RAISE EXCEPTION 'The service template guard changed; update this migration.'; END IF;
 EXECUTE replace(def,was,'IF ROW(NEW.template_code,NEW.version,NEW.source,NEW.proposed_by,NEW.proposed_at) IS DISTINCT FROM ROW(OLD.template_code,OLD.version,OLD.source,OLD.proposed_by,OLD.proposed_at)
  OR (ROW(NEW.name,NEW.service_group,NEW.description) IS DISTINCT FROM ROW(OLD.name,OLD.service_group,OLD.description) AND NOT (OLD.status=''Draft'' AND NEW.status=''Draft'')) THEN');
END $$;
CREATE OR REPLACE FUNCTION erp_private.service_templates_submitter_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
 IF OLD.status='Draft' AND NEW.status='Approved' AND current_user='erp_api'
  AND (EXISTS(SELECT 1 FROM erp_private.service_template_submissions s WHERE s.template_id=NEW.template_id AND s.submitted_by=(erp_private.actor()).staff_id)
   OR EXISTS(SELECT 1 FROM erp_private.service_template_edits s WHERE s.template_id=NEW.template_id AND s.edited_by=(erp_private.actor()).staff_id))
  AND NOT ((erp_private.actor()).category_code='PARTNER' AND erp_private.sole_active_partner()) THEN
  RAISE EXCEPTION 'A different Partner or Manager approves a template you put forward or changed, unless you are your firm''s only practitioner.' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END;$$;
-- A dependency names another task of the same template. Checked when it is approved, because the tasks of a draft arrive one by one.
CREATE FUNCTION erp_private.service_template_dependency_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE bad text;
BEGIN
 IF NEW.status='Approved' AND OLD.status='Draft' THEN
  SELECT t.task_name INTO bad FROM erp_private.service_template_tasks t CROSS JOIN LATERAL unnest(t.depends_on) k(key)
   WHERE t.template_id=NEW.template_id AND (k.key=t.task_key OR NOT EXISTS(SELECT 1 FROM erp_private.service_template_tasks o WHERE o.template_id=t.template_id AND o.task_key=k.key)) LIMIT 1;
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'The task "%" waits for a task that is not in this template.',bad USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER dependency_guard BEFORE UPDATE OF status ON erp_private.service_templates FOR EACH ROW EXECUTE FUNCTION erp_private.service_template_dependency_guard();

-- The task keeps the kind of date it was made with.
ALTER TABLE erp_private.tasks
 ADD COLUMN deadline_kind text NOT NULL DEFAULT 'Internal target' CHECK(deadline_kind IN('Internal target','Statutory deadline','Client-agreed date')),
 ADD COLUMN legal_source text CHECK(legal_source IS NULL OR char_length(legal_source)<=300);
CREATE INDEX tasks_statutory_due_idx ON erp_private.tasks(due_at) WHERE deadline_kind='Statutory deadline' AND deleted_at IS NULL;
CREATE TABLE erp_private.task_deadline_changes(
 change_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 task_id uuid NOT NULL REFERENCES erp_private.tasks ON DELETE RESTRICT,
 deadline_kind text NOT NULL,
 old_due_at timestamptz,
 new_due_at timestamptz NOT NULL,
 old_source text,
 new_source text,
 reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 10 AND 500),
 changed_by uuid NOT NULL REFERENCES erp_private.staff_members ON DELETE RESTRICT,
 changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX task_deadline_changes_task_idx ON erp_private.task_deadline_changes(task_id,changed_at DESC);
CREATE INDEX task_deadline_changes_by_idx ON erp_private.task_deadline_changes(changed_by);
ALTER TABLE erp_private.task_deadline_changes ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.task_deadline_changes FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.task_deadline_changes FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON erp_private.task_deadline_changes TO erp_api;
CREATE POLICY tdc_read ON erp_private.task_deadline_changes FOR SELECT TO erp_api USING(EXISTS(SELECT 1 FROM erp_private.tasks t WHERE t.task_id=task_deadline_changes.task_id));
CREATE POLICY tdc_insert ON erp_private.task_deadline_changes FOR INSERT TO erp_api WITH CHECK((erp_private.actor()).category_code IN('PARTNER','MANAGER') AND changed_by=(erp_private.actor()).staff_id AND EXISTS(SELECT 1 FROM erp_private.tasks t WHERE t.task_id=task_deadline_changes.task_id AND erp_private.project_allowed(t.project_id)));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON erp_private.task_deadline_changes FOR EACH ROW EXECUTE FUNCTION erp_private.practice_records_immutable();
CREATE FUNCTION erp_private.task_deadline_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
 IF NEW.deadline_kind IS DISTINCT FROM OLD.deadline_kind THEN RAISE EXCEPTION 'The kind of date of a task does not change.' USING ERRCODE='23514'; END IF;
 IF OLD.deadline_kind<>'Internal target' AND (NEW.due_at IS DISTINCT FROM OLD.due_at OR NEW.legal_source IS DISTINCT FROM OLD.legal_source)
  AND NOT EXISTS(SELECT 1 FROM erp_private.task_deadline_changes c WHERE c.task_id=NEW.task_id AND c.new_due_at=NEW.due_at AND c.new_source IS NOT DISTINCT FROM NEW.legal_source AND c.changed_at=now()) THEN
  RAISE EXCEPTION 'A Manager or Partner moves this % with a reason: open the task and choose Change the date.',lower(OLD.deadline_kind) USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER deadline_guard BEFORE UPDATE OF due_at,deadline_kind,legal_source ON erp_private.tasks FOR EACH ROW EXECUTE FUNCTION erp_private.task_deadline_guard();

-- What a task waits for. Written when the tasks of a set-up are made.
CREATE TABLE erp_private.task_prerequisites(
 task_id uuid NOT NULL REFERENCES erp_private.tasks ON DELETE RESTRICT,
 requires_task_id uuid NOT NULL REFERENCES erp_private.tasks ON DELETE RESTRICT,
 PRIMARY KEY(task_id,requires_task_id),CHECK(task_id<>requires_task_id)
);
CREATE INDEX task_prerequisites_requires_idx ON erp_private.task_prerequisites(requires_task_id);
ALTER TABLE erp_private.task_prerequisites ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.task_prerequisites FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.task_prerequisites FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON erp_private.task_prerequisites TO erp_api;
CREATE POLICY tpr_read ON erp_private.task_prerequisites FOR SELECT TO erp_api USING(EXISTS(SELECT 1 FROM erp_private.tasks t WHERE t.task_id=task_prerequisites.task_id));
CREATE POLICY tpr_insert ON erp_private.task_prerequisites FOR INSERT TO erp_api WITH CHECK(erp_private.project_editor() AND EXISTS(SELECT 1 FROM erp_private.tasks t WHERE t.task_id=task_prerequisites.task_id AND erp_private.project_allowed(t.project_id)));
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.task_prerequisites FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE FUNCTION erp_private.task_waits_for(p_task uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT string_agg(r.task_name,'; ' ORDER BY r.due_at,r.task_name) FROM erp_private.task_prerequisites p JOIN erp_private.tasks r ON r.task_id=p.requires_task_id
 WHERE p.task_id=p_task AND r.deleted_at IS NULL AND r.status NOT IN('Completed','Cancelled')
$$;
CREATE FUNCTION erp_private.task_prerequisite_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE w text;
BEGIN
 IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN('In progress','Completed') THEN
  w:=erp_private.task_waits_for(NEW.task_id);
  IF w IS NOT NULL THEN RAISE EXCEPTION 'This task starts after: %.',w USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER prerequisite_guard BEFORE UPDATE OF status ON erp_private.tasks FOR EACH ROW EXECUTE FUNCTION erp_private.task_prerequisite_guard();

CREATE FUNCTION erp_private.statutory_deadline_scan() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE n integer; today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;
BEGIN
 INSERT INTO erp_private.notifications(recipient_id,task_id,message,event_key)
 SELECT m.staff_id,t.task_id,'Statutory deadline '||to_char(t.due_at AT TIME ZONE 'Africa/Nairobi','DD Mon YYYY')||': '||t.task_name||' for '||c.company_name||' is not finished.','statutory14:'||t.task_id||':'||(t.due_at AT TIME ZONE 'Africa/Nairobi')::date||':'||m.staff_id
 FROM erp_private.tasks t JOIN erp_private.projects p ON p.project_id=t.project_id AND p.deleted_at IS NULL AND p.status='Active' JOIN erp_private.clients c ON c.client_id=p.client_id AND c.deleted_at IS NULL
 JOIN erp_private.project_assignments x ON x.project_id=p.project_id AND x.deleted_at IS NULL
 JOIN erp_private.staff_members m ON m.staff_id=x.staff_id AND m.category_code IN('MANAGER','PARTNER') AND m.access_status='Active' AND m.deleted_at IS NULL
 WHERE t.deadline_kind='Statutory deadline' AND t.deleted_at IS NULL AND t.status NOT IN('Completed','Cancelled')
  AND (t.due_at AT TIME ZONE 'Africa/Nairobi')::date BETWEEN today AND today+14
  AND (t.period_start IS NULL OR t.period_end-t.period_start>45)
 ON CONFLICT(event_key) DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN n;
END $$;
REVOKE ALL ON FUNCTION erp_private.service_template_child_delete_guard(),erp_private.service_template_dependency_guard(),erp_private.task_deadline_guard(),erp_private.task_prerequisite_guard(),erp_private.task_waits_for(uuid),erp_private.statutory_deadline_scan() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.task_waits_for(uuid) TO erp_api;
SELECT cron.schedule('pcl-statutory-deadline','25 4 * * *','select erp_private.statutory_deadline_scan();');
