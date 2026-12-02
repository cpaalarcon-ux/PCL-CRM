-- Group conference calls inside a group chat. Anyone in the group can start a call or join one that is live; everyone in the group is told in
-- the chat. Audio and video go through Agora; this schema only records who is in the call. Nothing is recorded.
CREATE TABLE erp_private.chat_group_calls (
 call_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 channel_id uuid NOT NULL REFERENCES erp_private.discussion_channels,
 started_by uuid NOT NULL REFERENCES erp_private.staff_members,
 media text NOT NULL DEFAULT 'audio' CHECK (media IN ('audio','video')),
 created_at timestamptz NOT NULL DEFAULT now(),
 ended_at timestamptz
);
CREATE INDEX chat_group_calls_channel_idx ON erp_private.chat_group_calls(channel_id,created_at DESC);
CREATE TABLE erp_private.chat_group_call_members (
 call_id uuid NOT NULL REFERENCES erp_private.chat_group_calls,
 staff_id uuid NOT NULL REFERENCES erp_private.staff_members,
 uid integer NOT NULL CHECK (uid BETWEEN 1 AND 1000),
 joined_at timestamptz NOT NULL DEFAULT now(),
 last_seen_at timestamptz NOT NULL DEFAULT now(),
 left_at timestamptz,
 PRIMARY KEY (call_id,staff_id),UNIQUE (call_id,uid)
);
DO $$DECLARE x text;BEGIN
 FOREACH x IN ARRAY ARRAY['chat_group_calls','chat_group_call_members'] LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',x);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',x);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',x);EXECUTE format('GRANT SELECT ON erp_private.%I TO erp_api',x);
 END LOOP;
END$$;
CREATE POLICY group_call_read ON erp_private.chat_group_calls FOR SELECT TO erp_api USING (erp_private.discussion_allowed(channel_id));
CREATE POLICY group_call_member_read ON erp_private.chat_group_call_members FOR SELECT TO erp_api USING (
 EXISTS (SELECT 1 FROM erp_private.chat_group_calls c WHERE c.call_id=chat_group_call_members.call_id AND erp_private.discussion_allowed(c.channel_id)));

ALTER TABLE erp_private.discussion_messages ADD COLUMN group_call_id uuid REFERENCES erp_private.chat_group_calls;
ALTER TABLE erp_private.discussion_messages DROP CONSTRAINT discussion_messages_system_kind_check;
ALTER TABLE erp_private.discussion_messages ADD CONSTRAINT discussion_messages_system_kind_check
 CHECK (system_kind IN ('FOLLOWUP_REMINDER','FOLLOWUP_OVERDUE','FOLLOWUP_DONE','FOLLOWUP_MOVED','GROUP_CALL','GROUP_CALL_ENDED'));

-- A person is in a call while they have not left and their browser has checked in within the last 90 seconds.
CREATE FUNCTION erp_private.group_call_active(p_call uuid) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT count(*)::int FROM erp_private.chat_group_call_members WHERE call_id=p_call AND left_at IS NULL AND last_seen_at>now()-interval '90 seconds'
$$;
REVOKE ALL ON FUNCTION erp_private.group_call_active(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.group_call_active(uuid) TO erp_api;

CREATE FUNCTION erp_private.group_call_post(p_channel uuid,p_call uuid,p_kind text,p_body text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 INSERT INTO erp_private.discussion_messages(channel_id,request_id,author_id,body,system_kind,group_call_id) VALUES(p_channel,gen_random_uuid(),NULL,p_body,p_kind,p_call)
$$;
REVOKE ALL ON FUNCTION erp_private.group_call_post(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role,erp_api;

CREATE FUNCTION erp_private.group_call_join(p_call uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;c erp_private.chat_group_calls;u integer;
BEGIN
 IF me IS NULL THEN RAISE EXCEPTION 'Sign in again' USING ERRCODE='42501';END IF;
 SELECT * INTO c FROM erp_private.chat_group_calls WHERE call_id=p_call FOR UPDATE;
 IF NOT FOUND OR NOT erp_private.discussion_allowed(c.channel_id) THEN RAISE EXCEPTION 'This call is not available to your account' USING ERRCODE='42501';END IF;
 IF c.ended_at IS NOT NULL OR (erp_private.group_call_active(p_call)=0 AND c.started_by<>me AND NOT EXISTS(SELECT 1 FROM erp_private.chat_group_call_members m WHERE m.call_id=p_call AND m.staff_id=me)) THEN RAISE EXCEPTION 'This call has ended' USING ERRCODE='23514';END IF;
 SELECT uid INTO u FROM erp_private.chat_group_call_members WHERE call_id=p_call AND staff_id=me;
 IF u IS NULL THEN
  IF erp_private.group_call_active(p_call)>=20 THEN RAISE EXCEPTION 'This call is full (20 people)' USING ERRCODE='23514';END IF;
  SELECT coalesce(max(uid),0)+1 INTO u FROM erp_private.chat_group_call_members WHERE call_id=p_call;
  INSERT INTO erp_private.chat_group_call_members(call_id,staff_id,uid) VALUES(p_call,me,u);
 ELSE UPDATE erp_private.chat_group_call_members SET left_at=NULL,last_seen_at=now() WHERE call_id=p_call AND staff_id=me;
 END IF;
 RETURN u;
END $$;

-- Start a call in a group chat, or join the one already live there. The group is told in the chat and by notification.
CREATE FUNCTION erp_private.group_call_start(p_channel uuid,p_media text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;ch erp_private.discussion_channels;live uuid;cid uuid;who text;
BEGIN
 IF me IS NULL THEN RAISE EXCEPTION 'Sign in again' USING ERRCODE='42501';END IF;
 IF p_media NOT IN('audio','video') THEN RAISE EXCEPTION 'Choose voice or video' USING ERRCODE='22023';END IF;
 SELECT * INTO ch FROM erp_private.discussion_channels WHERE channel_id=p_channel;
 IF NOT FOUND OR ch.kind<>'Group' OR NOT erp_private.discussion_allowed(p_channel) THEN RAISE EXCEPTION 'Group calls are only available inside a group chat you belong to' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('group-call:'||p_channel::text,0));
 SELECT call_id INTO live FROM erp_private.chat_group_calls WHERE channel_id=p_channel AND ended_at IS NULL ORDER BY created_at DESC LIMIT 1;
 IF live IS NOT NULL AND erp_private.group_call_active(live)>0 THEN PERFORM erp_private.group_call_join(live);RETURN live;END IF;
 IF live IS NOT NULL THEN UPDATE erp_private.chat_group_calls SET ended_at=now() WHERE call_id=live;END IF;
 INSERT INTO erp_private.chat_group_calls(channel_id,started_by,media) VALUES(p_channel,me,p_media) RETURNING call_id INTO cid;
 INSERT INTO erp_private.chat_group_call_members(call_id,staff_id,uid) VALUES(cid,me,1);
 SELECT full_name INTO who FROM erp_private.staff_members WHERE staff_id=me;
 PERFORM erp_private.group_call_post(p_channel,cid,'GROUP_CALL',format('%s started a %s group call in "%s". Join Call.',coalesce(who,'Someone'),CASE p_media WHEN 'video' THEN 'video' ELSE 'voice' END,ch.title));
 INSERT INTO erp_private.notifications(recipient_id,message,event_key)
  SELECT g.staff_id,format('%s started a group call in "%s". Open the chat and join.',coalesce(who,'Someone'),ch.title),'groupcall:'||cid||':'||g.staff_id
  FROM erp_private.discussion_group_members g WHERE g.channel_id=p_channel AND g.removed_at IS NULL AND g.staff_id<>me ON CONFLICT DO NOTHING;
 RETURN cid;
END $$;

-- The browser checks in every 20 seconds while it is in the call; the answer is who is in it now.
CREATE FUNCTION erp_private.group_call_beat(p_call uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;c erp_private.chat_group_calls;people jsonb;
BEGIN
 SELECT * INTO c FROM erp_private.chat_group_calls WHERE call_id=p_call;
 IF me IS NULL OR NOT FOUND OR NOT erp_private.discussion_allowed(c.channel_id) THEN RAISE EXCEPTION 'This call is not available to your account' USING ERRCODE='42501';END IF;
 UPDATE erp_private.chat_group_call_members SET last_seen_at=now() WHERE call_id=p_call AND staff_id=me AND left_at IS NULL;
 SELECT coalesce(jsonb_agg(jsonb_build_object('staff_id',m.staff_id,'uid',m.uid,'name',s.full_name) ORDER BY m.joined_at),'[]'::jsonb) INTO people
  FROM erp_private.chat_group_call_members m JOIN erp_private.staff_members s USING(staff_id)
  WHERE m.call_id=p_call AND m.left_at IS NULL AND m.last_seen_at>now()-interval '90 seconds';
 RETURN jsonb_build_object('live',c.ended_at IS NULL AND jsonb_array_length(people)>0,'media',c.media,'participants',people,
  'me_in',EXISTS(SELECT 1 FROM erp_private.chat_group_call_members m WHERE m.call_id=p_call AND m.staff_id=me AND m.left_at IS NULL));
END $$;

CREATE FUNCTION erp_private.group_call_leave(p_call uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;c erp_private.chat_group_calls;mins integer;
BEGIN
 SELECT * INTO c FROM erp_private.chat_group_calls WHERE call_id=p_call FOR UPDATE;
 IF me IS NULL OR NOT FOUND OR NOT erp_private.discussion_allowed(c.channel_id) THEN RAISE EXCEPTION 'This call is not available to your account' USING ERRCODE='42501';END IF;
 UPDATE erp_private.chat_group_call_members SET left_at=now() WHERE call_id=p_call AND staff_id=me AND left_at IS NULL;
 IF c.ended_at IS NULL AND erp_private.group_call_active(p_call)=0 THEN
  UPDATE erp_private.chat_group_calls SET ended_at=now() WHERE call_id=p_call;
  mins:=greatest(1,round(extract(epoch FROM now()-c.created_at)/60));
  PERFORM erp_private.group_call_post(c.channel_id,p_call,'GROUP_CALL_ENDED',format('The group call ended after %s min.',mins));
 END IF;
END $$;

-- The token action asks this: is the caller in the call right now, and as which Agora number.
CREATE FUNCTION erp_private.group_call_seat(p_call uuid) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT m.uid FROM erp_private.chat_group_call_members m JOIN erp_private.chat_group_calls c USING(call_id)
 WHERE m.call_id=p_call AND m.staff_id=(erp_private.actor()).staff_id AND m.left_at IS NULL AND c.ended_at IS NULL AND erp_private.discussion_allowed(c.channel_id)
$$;
DO $$DECLARE f text;BEGIN
 FOREACH f IN ARRAY ARRAY['group_call_join(uuid)','group_call_start(uuid,text)','group_call_beat(uuid)','group_call_leave(uuid)','group_call_seat(uuid)'] LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION erp_private.%s FROM PUBLIC,anon,authenticated,service_role',f);EXECUTE format('GRANT EXECUTE ON FUNCTION erp_private.%s TO erp_api',f);
 END LOOP;
END$$;
