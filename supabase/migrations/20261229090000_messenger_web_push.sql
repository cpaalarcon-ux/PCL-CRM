-- PCL Messenger push notifications (Web Push through each browser's own push service).
-- A staff member turns on desktop notifications in the Messenger; their browser then gives a subscription (push-service address
-- and two keys) that is stored here against their staff record. When a colleague writes, the database queues one row per person who
-- can see that conversation and has at least one subscription. The Edge Function sends the queue straight after the message is saved,
-- so the sender's browser never asks for a push and never sees anyone's subscription.
-- No push is sent while the person is looking at the Messenger: their page reports that every 30 seconds (messenger_focus).
-- Mutes and Do Not Disturb are copied from the browser onto the subscription so a muted chat stays quiet in the background too.

CREATE TABLE erp_private.push_subscriptions (
 subscription_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 staff_id uuid NOT NULL REFERENCES erp_private.staff_members ON DELETE CASCADE,
 endpoint text NOT NULL UNIQUE CHECK (endpoint ~ '^https://' AND length(endpoint) <= 1000),
 p256dh text NOT NULL CHECK (length(p256dh) BETWEEN 80 AND 100),
 auth text NOT NULL CHECK (length(auth) BETWEEN 16 AND 40),
 app_path text NOT NULL DEFAULT '/' CHECK (app_path ~ '^/([A-Za-z0-9_-][A-Za-z0-9_./-]{0,79})?$'),
 user_agent text CHECK (length(user_agent) <= 300),
 muted_channels uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(muted_channels) <= 500),
 dnd_until timestamptz,
 failures integer NOT NULL DEFAULT 0,
 last_sent_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_subscriptions_staff_idx ON erp_private.push_subscriptions(staff_id);
COMMENT ON TABLE erp_private.push_subscriptions IS 'One row per browser that asked for PCL Messenger push notifications. Holds no message content.';

-- "I am looking at the Messenger right now." Renewed by the page while the Messenger is open and the tab is visible.
CREATE TABLE erp_private.messenger_focus (
 staff_id uuid PRIMARY KEY REFERENCES erp_private.staff_members ON DELETE CASCADE,
 active_until timestamptz NOT NULL
);

-- Messages waiting to be pushed. Server only; rows are removed as they are sent and anything older than an hour is dropped.
CREATE TABLE erp_private.push_outbox (
 message_id uuid NOT NULL REFERENCES erp_private.discussion_messages ON DELETE CASCADE,
 staff_id uuid NOT NULL REFERENCES erp_private.staff_members ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (message_id, staff_id)
);
CREATE INDEX push_outbox_created_idx ON erp_private.push_outbox(created_at);
CREATE INDEX push_outbox_staff_idx ON erp_private.push_outbox(staff_id);

-- Access: each person sees and changes only their own subscriptions and focus row. The outbox is never reachable from the API.
ALTER TABLE erp_private.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.push_subscriptions FORCE ROW LEVEL SECURITY;
ALTER TABLE erp_private.messenger_focus ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.messenger_focus FORCE ROW LEVEL SECURITY;
ALTER TABLE erp_private.push_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.push_outbox FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.push_subscriptions, erp_private.messenger_focus, erp_private.push_outbox FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, DELETE ON erp_private.push_subscriptions TO erp_api;
GRANT UPDATE (staff_id, p256dh, auth, app_path, user_agent, muted_channels, dnd_until, failures, updated_at) ON erp_private.push_subscriptions TO erp_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON erp_private.messenger_focus TO erp_api;
CREATE POLICY push_subscription_own ON erp_private.push_subscriptions FOR ALL TO erp_api
 USING (staff_id = (erp_private.actor()).staff_id) WITH CHECK (staff_id = (erp_private.actor()).staff_id);
CREATE POLICY messenger_focus_own ON erp_private.messenger_focus FOR ALL TO erp_api
 USING (staff_id = (erp_private.actor()).staff_id) WITH CHECK (staff_id = (erp_private.actor()).staff_id);
CREATE POLICY server_only_no_api_access ON erp_private.push_outbox AS RESTRICTIVE FOR ALL TO anon, authenticated, erp_api USING (false) WITH CHECK (false);

-- A browser can be shared: the same push address may move to whoever signs in next. Row security would hide the other person's row,
-- so this narrow function moves it. It only ever assigns the address to the caller.
CREATE FUNCTION erp_private.push_subscription_claim(p_endpoint text, p_p256dh text, p_auth text, p_app_path text, p_user_agent text,
 p_muted uuid[], p_dnd timestamptz) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := (erp_private.actor()).staff_id; sid uuid;
BEGIN
 IF me IS NULL THEN RAISE EXCEPTION 'Your account is not active.' USING ERRCODE = '42501'; END IF;
 INSERT INTO erp_private.push_subscriptions(staff_id, endpoint, p256dh, auth, app_path, user_agent, muted_channels, dnd_until)
 VALUES (me, p_endpoint, p_p256dh, p_auth, p_app_path, p_user_agent, coalesce(p_muted, '{}'), p_dnd)
 ON CONFLICT (endpoint) DO UPDATE SET staff_id = me, p256dh = excluded.p256dh, auth = excluded.auth, app_path = excluded.app_path,
  user_agent = excluded.user_agent, muted_channels = excluded.muted_channels, dnd_until = excluded.dnd_until, failures = 0, updated_at = now()
 RETURNING subscription_id INTO sid;
 -- Keep at most ten browsers per person; the oldest go first.
 DELETE FROM erp_private.push_subscriptions WHERE subscription_id IN (
  SELECT subscription_id FROM erp_private.push_subscriptions WHERE staff_id = me ORDER BY updated_at DESC OFFSET 10);
 RETURN sid;
END; $$;
REVOKE ALL ON FUNCTION erp_private.push_subscription_claim(text, text, text, text, text, uuid[], timestamptz) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION erp_private.push_subscription_claim(text, text, text, text, text, uuid[], timestamptz) TO erp_api;

-- Queue a push for everyone who can see the conversation, except the writer. System lines (calls, follow-ups) have no writer and are
-- not pushed. People with no subscription are skipped, so the queue stays empty until someone turns notifications on.
CREATE FUNCTION erp_private.push_enqueue() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF NEW.author_id IS NULL THEN RETURN NEW; END IF;
 INSERT INTO erp_private.push_outbox(message_id, staff_id)
 SELECT NEW.message_id, r.staff_id FROM erp_private.discussion_recipients(NEW.channel_id) r
 WHERE r.staff_id <> NEW.author_id AND EXISTS (SELECT 1 FROM erp_private.push_subscriptions p WHERE p.staff_id = r.staff_id)
 ON CONFLICT DO NOTHING;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION erp_private.push_enqueue() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER discussion_push_enqueue AFTER INSERT ON erp_private.discussion_messages FOR EACH ROW EXECUTE FUNCTION erp_private.push_enqueue();

-- Take up to p_limit queued pushes and return one row per browser to send to. Called by the Edge Function as the database owner after
-- the message is committed. Skips people who are in the Messenger now, Do Not Disturb, and muted chats (unless they were mentioned).
CREATE FUNCTION erp_private.push_take(p_limit integer DEFAULT 200) RETURNS TABLE(
 subscription_id uuid, endpoint text, p256dh text, auth text, app_path text, channel_id uuid, channel_kind text, channel_title text,
 sender_name text, body text, has_file boolean, shared_record boolean, mentioned boolean)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
 WITH due AS (
  DELETE FROM erp_private.push_outbox o WHERE (o.message_id, o.staff_id) IN (
   SELECT message_id, staff_id FROM erp_private.push_outbox ORDER BY created_at LIMIT greatest(1, least(p_limit, 500)) FOR UPDATE SKIP LOCKED)
  RETURNING o.message_id, o.staff_id, o.created_at)
 SELECT p.subscription_id, p.endpoint, p.p256dh, p.auth, p.app_path, m.channel_id, c.kind, c.title, a.full_name,
  left(m.body, 400), coalesce(m.has_attachments, false), (m.shared_task_id IS NOT NULL OR m.shared_document_id IS NOT NULL OR m.shared_journal_id IS NOT NULL),
  EXISTS (SELECT 1 FROM erp_private.discussion_mentions x WHERE x.message_id = m.message_id AND x.staff_id = d.staff_id)
 FROM due d
 JOIN erp_private.discussion_messages m ON m.message_id = d.message_id
 JOIN erp_private.discussion_channels c ON c.channel_id = m.channel_id
 LEFT JOIN erp_private.staff_members a ON a.staff_id = m.author_id
 JOIN erp_private.staff_members s ON s.staff_id = d.staff_id AND s.deleted_at IS NULL AND s.access_status = 'Active'
 JOIN erp_private.push_subscriptions p ON p.staff_id = d.staff_id
 WHERE d.created_at > now() - interval '1 hour'
  AND NOT EXISTS (SELECT 1 FROM erp_private.messenger_focus f WHERE f.staff_id = d.staff_id AND f.active_until > now())
  AND (p.dnd_until IS NULL OR p.dnd_until <= now())
  AND (NOT m.channel_id = ANY (p.muted_channels)
   OR EXISTS (SELECT 1 FROM erp_private.discussion_mentions x WHERE x.message_id = m.message_id AND x.staff_id = d.staff_id))
$$;
REVOKE ALL ON FUNCTION erp_private.push_take(integer) FROM PUBLIC, anon, authenticated, service_role, erp_api;

-- Record how a send went. A browser that has dropped its subscription (404 or 410), or that keeps failing, is removed.
CREATE FUNCTION erp_private.push_result(p_subscription uuid, p_ok boolean, p_gone boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF p_gone THEN DELETE FROM erp_private.push_subscriptions WHERE subscription_id = p_subscription; RETURN; END IF;
 IF p_ok THEN UPDATE erp_private.push_subscriptions SET failures = 0, last_sent_at = now() WHERE subscription_id = p_subscription;
 ELSE
  UPDATE erp_private.push_subscriptions SET failures = failures + 1 WHERE subscription_id = p_subscription;
  DELETE FROM erp_private.push_subscriptions WHERE subscription_id = p_subscription AND failures >= 20;
 END IF;
END; $$;
REVOKE ALL ON FUNCTION erp_private.push_result(uuid, boolean, boolean) FROM PUBLIC, anon, authenticated, service_role, erp_api;
