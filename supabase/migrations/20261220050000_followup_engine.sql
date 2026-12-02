-- Follow-up engine: priority and reminder choice on the request, system messages in the chat,
-- and an hourly scan that reminds, then escalates, using the task's own status and deadline.
ALTER TABLE erp_private.communication_followups
 ADD COLUMN priority text NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low','Medium','High','Critical')),
 ADD COLUMN remind_before text NOT NULL DEFAULT '1_DAY' CHECK (remind_before IN ('SAME_DAY','1_DAY','2_DAYS')),
 ADD COLUMN reminder_sent_at timestamptz,
 ADD COLUMN overdue_notified_at timestamptz;

-- A system message has no staff author. People can never write one: the insert policy needs their own author id.
ALTER TABLE erp_private.discussion_messages ALTER COLUMN author_id DROP NOT NULL;
ALTER TABLE erp_private.discussion_messages
 ADD COLUMN system_kind text CHECK (system_kind IN ('FOLLOWUP_REMINDER','FOLLOWUP_OVERDUE','FOLLOWUP_DONE')),
 ADD CONSTRAINT discussion_author_or_system CHECK ((author_id IS NOT NULL AND system_kind IS NULL) OR (author_id IS NULL AND system_kind IS NOT NULL));

CREATE OR REPLACE FUNCTION erp_private.discussion_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE c erp_private.discussion_channels;
BEGIN
 IF NEW.system_kind IS NOT NULL THEN
  IF current_user='erp_api' THEN RAISE EXCEPTION 'Internal conversation unavailable' USING ERRCODE='42501';END IF;
  RETURN NEW;
 END IF;
 SELECT * INTO c FROM erp_private.discussion_channels WHERE channel_id=NEW.channel_id;
 IF NOT erp_private.discussion_allowed(NEW.channel_id) OR NEW.author_id IS DISTINCT FROM (erp_private.actor()).staff_id THEN RAISE EXCEPTION 'Internal conversation unavailable' USING ERRCODE='42501';END IF;
 IF NEW.reply_to IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.discussion_messages WHERE message_id=NEW.reply_to AND channel_id=NEW.channel_id) THEN RAISE EXCEPTION 'Reply must stay in this conversation';END IF;
 IF c.project_id IS NOT NULL AND (EXISTS(SELECT 1 FROM erp_private.projects WHERE project_id=c.project_id AND status='Archived') OR c.task_id IS NOT NULL AND (EXISTS(SELECT 1 FROM erp_private.task_procedures WHERE task_id=c.task_id AND stage='Closed') OR EXISTS(SELECT 1 FROM erp_private.tasks WHERE task_id=c.task_id AND status IN('Completed','Cancelled')))) THEN RAISE EXCEPTION 'Closed work is read only; open a linked correction task';END IF;
 IF NEW.document_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.documents d WHERE d.document_id=NEW.document_id AND d.deleted_at IS NULL AND c.project_id IS NOT NULL AND d.project_id=c.project_id) THEN RAISE EXCEPTION 'Attachment must be an authorised private document in this project';END IF;
 RETURN NEW;
END;$$;

CREATE OR REPLACE FUNCTION erp_private.discussion_signal() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r record;
BEGIN
 IF to_regprocedure('realtime.send(jsonb,text,text,boolean)') IS NOT NULL THEN
  PERFORM realtime.send(jsonb_build_object('sequence', NEW.sequence), 'changed', 'pcl-discussion:' || NEW.channel_id::text, true);
  FOR r IN SELECT staff_id FROM erp_private.discussion_recipients(NEW.channel_id) WHERE staff_id IS DISTINCT FROM NEW.author_id LOOP
   PERFORM realtime.send(jsonb_build_object('channel_id', NEW.channel_id), 'chat', 'pcl-user:' || r.staff_id::text, true);
  END LOOP;
 END IF;
 RETURN NEW;
END; $$;

-- Wording of one reminder, shared by the scan and the tests.
CREATE FUNCTION erp_private.followup_post(p_channel uuid,p_kind text,p_body text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 INSERT INTO erp_private.discussion_messages(channel_id,request_id,author_id,body,system_kind) VALUES(p_channel,gen_random_uuid(),NULL,p_body,p_kind)
$$;
REVOKE ALL ON FUNCTION erp_private.followup_post(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role,erp_api;

-- Hourly. Reminds once before the deadline (from 08:00 Nairobi time on the chosen day) and flags once when it is missed.
-- The task's own status is the only state: a completed or cancelled task is never reminded about.
CREATE FUNCTION erp_private.followup_scan() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r record;n integer:=0;today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;hr integer:=extract(hour FROM now() AT TIME ZONE 'Africa/Nairobi');
 lead integer;label text;who text;
BEGIN
 FOR r IN SELECT f.followup_id,f.channel_id,f.title,f.priority,f.remind_before,f.reminder_sent_at,f.overdue_notified_at,f.requested_by,
   t.task_id,t.assigned_to,(t.due_at AT TIME ZONE 'Africa/Nairobi')::date due_on,s.full_name assignee,c.company_name
  FROM erp_private.communication_followups f JOIN erp_private.tasks t USING(task_id)
  JOIN erp_private.projects j ON j.project_id=t.project_id JOIN erp_private.clients c ON c.client_id=j.client_id
  LEFT JOIN erp_private.staff_members s ON s.staff_id=t.assigned_to
  WHERE t.deleted_at IS NULL AND t.status NOT IN('Completed','Cancelled') AND t.due_at IS NOT NULL AND NOT t.redate_needed AND t.client_hold IS NULL AND NOT EXISTS(SELECT 1 FROM erp_private.task_procedures w WHERE w.task_id=t.task_id AND w.stage='Closed')
 LOOP
  who:=coalesce(r.assignee,'the assignee');
  IF r.due_on<today THEN
   IF r.overdue_notified_at IS NULL THEN
    PERFORM erp_private.followup_post(r.channel_id,'FOLLOWUP_OVERDUE',format('Overdue: the follow-up task "%s" assigned to %s was due on %s (%s priority).',r.title,who,to_char(r.due_on,'DD/MM/YYYY'),lower(r.priority)));
    INSERT INTO erp_private.notifications(recipient_id,task_id,message,event_key)
     SELECT x,r.task_id,format('Overdue follow-up: "%s" for %s was due on %s.',r.title,r.company_name,to_char(r.due_on,'DD/MM/YYYY')),'followup-overdue:'||r.followup_id||':'||x
     FROM unnest(ARRAY[r.assigned_to,r.requested_by]) x WHERE x IS NOT NULL ON CONFLICT DO NOTHING;
    IF r.priority='Critical' THEN PERFORM erp_private.alert_partners('followup-overdue-partner:'||r.followup_id,format('Critical follow-up "%s" for %s is overdue (due %s, assigned to %s).',r.title,r.company_name,to_char(r.due_on,'DD/MM/YYYY'),who));END IF;
    UPDATE erp_private.communication_followups SET overdue_notified_at=now() WHERE followup_id=r.followup_id;n:=n+1;
   END IF;
  ELSIF r.reminder_sent_at IS NULL THEN
   lead:=CASE r.remind_before WHEN 'SAME_DAY' THEN 0 WHEN '1_DAY' THEN 1 ELSE 2 END;
   IF today>=r.due_on-lead AND (hr>=8 OR today>r.due_on-lead) THEN
    label:=CASE WHEN r.due_on=today THEN 'today' WHEN r.due_on=today+1 THEN 'tomorrow' ELSE 'on '||to_char(r.due_on,'DD/MM/YYYY') END;
    PERFORM erp_private.followup_post(r.channel_id,'FOLLOWUP_REMINDER',format('Reminder: the follow-up task "%s" assigned to %s is due %s (%s priority).',r.title,who,label,lower(r.priority)));
    INSERT INTO erp_private.notifications(recipient_id,task_id,message,event_key)
     SELECT x,r.task_id,format('Follow-up "%s" for %s is due %s.',r.title,r.company_name,label),'followup-remind:'||r.followup_id||':'||x
     FROM unnest(ARRAY[r.assigned_to,r.requested_by]) x WHERE x IS NOT NULL ON CONFLICT DO NOTHING;
    UPDATE erp_private.communication_followups SET reminder_sent_at=now() WHERE followup_id=r.followup_id;n:=n+1;
   END IF;
  END IF;
 END LOOP;
 RETURN n;
END $$;
REVOKE ALL ON FUNCTION erp_private.followup_scan() FROM PUBLIC,anon,authenticated,service_role,erp_api;

-- The assignee closes a follow-up from the chat card through the normal task path; this only records it once in the conversation.
ALTER TABLE erp_private.communication_followups ADD COLUMN done_posted_at timestamptz;
CREATE FUNCTION erp_private.followup_done_post(p_followup uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f erp_private.communication_followups;t erp_private.tasks;who text;
BEGIN
 SELECT * INTO f FROM erp_private.communication_followups WHERE followup_id=p_followup FOR UPDATE;
 IF NOT FOUND OR f.task_id IS NULL OR f.done_posted_at IS NOT NULL THEN RETURN false;END IF;
 SELECT * INTO t FROM erp_private.tasks WHERE task_id=f.task_id;
 IF t.status<>'Completed' OR (erp_private.actor()).staff_id IS DISTINCT FROM t.assigned_to THEN RETURN false;END IF;
 SELECT full_name INTO who FROM erp_private.staff_members WHERE staff_id=t.assigned_to;
 PERFORM erp_private.followup_post(f.channel_id,'FOLLOWUP_DONE',format('Done: the follow-up task "%s" was marked as completed by %s.',f.title,coalesce(who,'the assignee')));
 UPDATE erp_private.communication_followups SET done_posted_at=now() WHERE followup_id=f.followup_id;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION erp_private.followup_done_post(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.followup_done_post(uuid) TO erp_api;
SELECT cron.schedule('pcl-followup-scan','5 * * * *','select erp_private.followup_scan();');
