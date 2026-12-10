-- A follow-up deadline can be moved, never silently: every move keeps the old date, the new date, who moved it and why.
-- A follow-up is closed with a note that stays in the chat and on the record.
CREATE TABLE erp_private.task_deadline_history (
 history_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 task_id uuid NOT NULL REFERENCES erp_private.tasks,
 followup_id uuid REFERENCES erp_private.communication_followups,
 old_due_on date,
 new_due_on date NOT NULL,
 reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 5 AND 1000),
 changed_by uuid NOT NULL REFERENCES erp_private.staff_members,
 changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX task_deadline_history_task_idx ON erp_private.task_deadline_history(task_id,changed_at DESC);
ALTER TABLE erp_private.task_deadline_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.task_deadline_history FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.task_deadline_history FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON erp_private.task_deadline_history TO erp_api;
CREATE POLICY deadline_history_read ON erp_private.task_deadline_history FOR SELECT TO erp_api USING (
 EXISTS (SELECT 1 FROM erp_private.tasks t WHERE t.task_id=task_deadline_history.task_id AND t.deleted_at IS NULL)
 OR EXISTS (SELECT 1 FROM erp_private.communication_followups f WHERE f.followup_id=task_deadline_history.followup_id AND erp_private.discussion_allowed(f.channel_id))
);
CREATE TRIGGER task_deadline_history_immutable BEFORE UPDATE OR DELETE ON erp_private.task_deadline_history FOR EACH ROW EXECUTE FUNCTION erp_private.reject_audit_change();
CREATE TRIGGER task_deadline_history_audit AFTER INSERT ON erp_private.task_deadline_history FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('history_id');

ALTER TABLE erp_private.discussion_messages DROP CONSTRAINT discussion_messages_system_kind_check;
ALTER TABLE erp_private.discussion_messages ADD CONSTRAINT discussion_messages_system_kind_check
 CHECK (system_kind IN ('FOLLOWUP_REMINDER','FOLLOWUP_OVERDUE','FOLLOWUP_DONE','FOLLOWUP_MOVED'));

ALTER TABLE erp_private.communication_followups
 ADD COLUMN completion_note text CHECK (completion_note IS NULL OR char_length(btrim(completion_note)) BETWEEN 5 AND 1000),
 ADD COLUMN completed_by uuid REFERENCES erp_private.staff_members;

-- Moving the date: the assignee, the person who asked for it, or a Manager or Partner on the engagement. Open work only.
CREATE FUNCTION erp_private.followup_deadline_push(p_followup uuid,p_new date,p_reason text) RETURNS date LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f erp_private.communication_followups;t erp_private.tasks;me uuid:=(erp_private.actor()).staff_id;old date;who text;hid uuid;
 today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;why text:=btrim(coalesce(p_reason,''));
BEGIN
 IF me IS NULL THEN RAISE EXCEPTION 'Sign in again' USING ERRCODE='42501';END IF;
 SELECT * INTO f FROM erp_private.communication_followups WHERE followup_id=p_followup FOR UPDATE;
 IF NOT FOUND OR f.task_id IS NULL THEN RAISE EXCEPTION 'This follow-up has no task to re-date' USING ERRCODE='42501';END IF;
 SELECT * INTO t FROM erp_private.tasks WHERE task_id=f.task_id AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND OR NOT (t.assigned_to=me OR f.requested_by=me OR (erp_private.is_leader() AND erp_private.project_allowed(f.project_id))) THEN
  RAISE EXCEPTION 'Only the assignee, the requester or a Manager or Partner on this engagement can change the deadline' USING ERRCODE='42501';END IF;
 IF t.status IN('Completed','Cancelled') OR EXISTS(SELECT 1 FROM erp_private.task_procedures w WHERE w.task_id=t.task_id AND w.stage='Closed') THEN RAISE EXCEPTION 'This task is already closed' USING ERRCODE='23514';END IF;
 IF p_new IS NULL OR p_new<today THEN RAISE EXCEPTION 'Choose a new deadline that is today or later' USING ERRCODE='23514';END IF;
 IF char_length(why)<5 THEN RAISE EXCEPTION 'Say why the deadline is moving (at least 5 characters)' USING ERRCODE='23514';END IF;
 old:=CASE WHEN t.redate_needed OR t.due_at IS NULL THEN NULL ELSE (t.due_at AT TIME ZONE 'Africa/Nairobi')::date END;
 IF old IS NOT DISTINCT FROM p_new THEN RAISE EXCEPTION 'That is already the deadline' USING ERRCODE='23514';END IF;
 UPDATE erp_private.tasks SET due_at=(p_new::text||'T17:00:00+03:00')::timestamptz WHERE task_id=t.task_id;
 INSERT INTO erp_private.task_deadline_history(task_id,followup_id,old_due_on,new_due_on,reason,changed_by) VALUES(t.task_id,f.followup_id,old,p_new,why,me) RETURNING history_id INTO hid;
 UPDATE erp_private.communication_followups SET reminder_sent_at=NULL,overdue_notified_at=NULL WHERE followup_id=f.followup_id;
 SELECT full_name INTO who FROM erp_private.staff_members WHERE staff_id=me;
 PERFORM erp_private.followup_post(f.channel_id,'FOLLOWUP_MOVED',format('Deadline changed: the follow-up task "%s" moved from %s to %s by %s. Reason: %s',f.title,coalesce(to_char(old,'DD/MM/YYYY'),'no date'),to_char(p_new,'DD/MM/YYYY'),coalesce(who,'staff'),why));
 INSERT INTO erp_private.notifications(recipient_id,task_id,message,event_key)
  SELECT x,t.task_id,format('Follow-up "%s" now due %s (was %s). Reason: %s',f.title,to_char(p_new,'DD/MM/YYYY'),coalesce(to_char(old,'DD/MM/YYYY'),'no date'),why),'followup-moved:'||hid||':'||x
  FROM unnest(ARRAY[t.assigned_to,f.requested_by]) x WHERE x IS NOT NULL AND x<>me ON CONFLICT DO NOTHING;
 RETURN old;
END $$;
REVOKE ALL ON FUNCTION erp_private.followup_deadline_push(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.followup_deadline_push(uuid,date,text) TO erp_api;

-- Closing note: kept on the follow-up and written into the conversation.
DROP FUNCTION erp_private.followup_done_post(uuid);
CREATE FUNCTION erp_private.followup_done_post(p_followup uuid,p_note text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f erp_private.communication_followups;t erp_private.tasks;who text;why text:=btrim(coalesce(p_note,''));
BEGIN
 IF char_length(why)<5 THEN RAISE EXCEPTION 'A completion note is required (at least 5 characters)' USING ERRCODE='23514';END IF;
 SELECT * INTO f FROM erp_private.communication_followups WHERE followup_id=p_followup FOR UPDATE;
 IF NOT FOUND OR f.task_id IS NULL OR f.done_posted_at IS NOT NULL THEN RETURN false;END IF;
 SELECT * INTO t FROM erp_private.tasks WHERE task_id=f.task_id;
 IF t.status<>'Completed' OR (erp_private.actor()).staff_id IS DISTINCT FROM t.assigned_to THEN RETURN false;END IF;
 SELECT full_name INTO who FROM erp_private.staff_members WHERE staff_id=t.assigned_to;
 PERFORM erp_private.followup_post(f.channel_id,'FOLLOWUP_DONE',format('Done: the follow-up task "%s" was marked as completed by %s. Note: %s',f.title,coalesce(who,'the assignee'),why));
 UPDATE erp_private.communication_followups SET done_posted_at=now(),completion_note=why,completed_by=t.assigned_to WHERE followup_id=f.followup_id;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION erp_private.followup_done_post(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.followup_done_post(uuid,text) TO erp_api;
