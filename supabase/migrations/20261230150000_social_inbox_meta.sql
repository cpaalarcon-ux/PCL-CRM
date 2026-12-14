-- PCL Messenger "Social" inbox (14 Dec 2026): the firm's WhatsApp Business number, Facebook Page and Instagram professional account,
-- connected through Meta's official APIs. Messages from the public arrive by webhook; staff reply from the ERP inside Meta's 24-hour window.
--
-- Accounts belong to a firm (the firm's own number and pages), not to a client. A conversation can be linked to a client by staff, so the
-- exchange sits against that client's record.
-- Access tokens are encrypted with the client credential vault key (AES-GCM, PCL_CLIENT_VAULT_KEY_<version>) by the Edge Function before
-- they reach the database; the database never holds a token in plain text and no screen ever shows it again.
-- The Meta app secret and webhook verify token are Edge Function secrets (META_APP_SECRET, META_WEBHOOK_VERIFY_TOKEN), not table rows.
-- Every write goes through the functions below; the API role can only read, and only for firms it may see.

CREATE TABLE erp_private.social_accounts (
 account_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 firm_id uuid NOT NULL REFERENCES erp_private.firms,
 channel text NOT NULL CHECK (channel IN ('WhatsApp','Facebook','Instagram')),
 -- WhatsApp: phone number ID. Facebook: Page ID. Instagram: Instagram professional account ID (as sent in the webhook entry id).
 external_id text NOT NULL CHECK (external_id ~ '^[0-9]{5,30}$'),
 -- WhatsApp Business Account (WABA) ID, or for Instagram the linked Facebook Page ID. For reference only.
 business_account_id text CHECK (business_account_id IS NULL OR business_account_id ~ '^[0-9]{5,30}$'),
 display_name text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 2 AND 120),
 token_nonce text,
 token_ciphertext text,
 token_key_version text CHECK (token_key_version IS NULL OR token_key_version ~ '^[A-Z0-9_]{1,20}$'),
 token_set_at timestamptz,
 token_set_by uuid REFERENCES erp_private.staff_members,
 is_active boolean NOT NULL DEFAULT true,
 revision integer NOT NULL DEFAULT 1,
 created_by uuid NOT NULL REFERENCES erp_private.staff_members,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (channel, external_id),
 CHECK ((token_ciphertext IS NULL) = (token_nonce IS NULL) AND (token_ciphertext IS NULL) = (token_key_version IS NULL))
);

CREATE TABLE erp_private.social_conversations (
 conversation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES erp_private.social_accounts,
 firm_id uuid NOT NULL REFERENCES erp_private.firms,
 -- WhatsApp: the person's number in international form without "+". Facebook / Instagram: the page-scoped or Instagram-scoped ID.
 contact_id text NOT NULL CHECK (contact_id ~ '^[0-9]{5,30}$'),
 contact_name text NOT NULL DEFAULT '' CHECK (length(contact_name) <= 120),
 client_id uuid REFERENCES erp_private.clients,
 linked_by uuid REFERENCES erp_private.staff_members,
 linked_at timestamptz,
 last_inbound_at timestamptz,
 last_message_at timestamptz NOT NULL DEFAULT now(),
 last_body text NOT NULL DEFAULT '' CHECK (length(last_body) <= 200),
 last_direction text CHECK (last_direction IN ('Inbound','Outbound')),
 unread integer NOT NULL DEFAULT 0 CHECK (unread >= 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (account_id, contact_id)
);
CREATE INDEX social_conversations_recent ON erp_private.social_conversations(firm_id, last_message_at DESC);
CREATE INDEX social_conversations_client ON erp_private.social_conversations(client_id) WHERE client_id IS NOT NULL;

CREATE TABLE erp_private.social_messages (
 message_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 conversation_id uuid NOT NULL REFERENCES erp_private.social_conversations,
 direction text NOT NULL CHECK (direction IN ('Inbound','Outbound')),
 kind text NOT NULL DEFAULT 'text' CHECK (kind ~ '^[a-z]{2,20}$'),
 body text NOT NULL DEFAULT '' CHECK (length(body) <= 4096),
 meta_message_id text UNIQUE CHECK (meta_message_id IS NULL OR length(meta_message_id) BETWEEN 1 AND 300),
 status text NOT NULL CHECK (status IN ('Received','Sending','Sent','Delivered','Read','Failed')),
 error text CHECK (error IS NULL OR length(error) <= 300),
 sent_by uuid REFERENCES erp_private.staff_members,
 sent_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(),
 status_at timestamptz,
 CHECK (direction = 'Inbound' OR sent_by IS NOT NULL)
);
CREATE INDEX social_messages_thread ON erp_private.social_messages(conversation_id, sent_at DESC, created_at DESC);

-- Who may use the Social inbox for a firm: Partners, Managers, Supervisors and Assistants of that firm. Interns and System
-- Administrators do not see the public's messages.
CREATE FUNCTION erp_private.social_visible(p_firm uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT coalesce((erp_private.actor()).category_code IN ('PARTNER','MANAGER','SUPERVISOR','ASSISTANT'), false) AND erp_private.firm_allowed(p_firm)
$$;
REVOKE ALL ON FUNCTION erp_private.social_visible(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION erp_private.social_visible(uuid) TO erp_api;

ALTER TABLE erp_private.social_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.social_accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE erp_private.social_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.social_conversations FORCE ROW LEVEL SECURITY;
ALTER TABLE erp_private.social_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.social_messages FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.social_accounts, erp_private.social_conversations, erp_private.social_messages FROM PUBLIC, anon, authenticated, service_role;
-- The token columns are not readable by the API role at all; sending reads them through social_outbound_begin only.
GRANT SELECT (account_id, firm_id, channel, external_id, business_account_id, display_name, token_set_at, token_set_by, is_active, revision,
 created_by, created_at, updated_at) ON erp_private.social_accounts TO erp_api;
GRANT SELECT ON erp_private.social_conversations, erp_private.social_messages TO erp_api;
CREATE POLICY social_accounts_read ON erp_private.social_accounts FOR SELECT TO erp_api USING (erp_private.social_visible(firm_id));
CREATE POLICY social_conversations_read ON erp_private.social_conversations FOR SELECT TO erp_api USING (erp_private.social_visible(firm_id));
CREATE POLICY social_messages_read ON erp_private.social_messages FOR SELECT TO erp_api USING (EXISTS (
 SELECT 1 FROM erp_private.social_conversations c WHERE c.conversation_id = social_messages.conversation_id AND erp_private.social_visible(c.firm_id)));

-- A Partner connects or updates an account. The token arrives already encrypted (or NULL to keep the saved one).
CREATE FUNCTION erp_private.social_account_save(p_account uuid, p_firm uuid, p_channel text, p_external text, p_business text, p_name text,
 p_active boolean, p_nonce text, p_ciphertext text, p_key_version text, p_revision integer) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me erp_private.staff_members := erp_private.actor(); aid uuid; cur erp_private.social_accounts;
BEGIN
 IF me.staff_id IS NULL OR me.category_code <> 'PARTNER' THEN RAISE EXCEPTION 'Only a Partner can connect WhatsApp, Facebook or Instagram accounts.' USING ERRCODE = '42501'; END IF;
 IF NOT erp_private.firm_allowed(p_firm) THEN RAISE EXCEPTION 'This firm is not available to your account.' USING ERRCODE = '42501'; END IF;
 IF p_account IS NULL THEN
  IF p_ciphertext IS NULL THEN RAISE EXCEPTION 'Paste the permanent access token for this account.' USING ERRCODE = '23514'; END IF;
  INSERT INTO erp_private.social_accounts(firm_id, channel, external_id, business_account_id, display_name, token_nonce, token_ciphertext,
   token_key_version, token_set_at, token_set_by, is_active, created_by)
  VALUES (p_firm, p_channel, p_external, nullif(p_business, ''), btrim(p_name), p_nonce, p_ciphertext, p_key_version, now(), me.staff_id,
   coalesce(p_active, true), me.staff_id)
  RETURNING account_id INTO aid;
  RETURN aid;
 END IF;
 SELECT * INTO cur FROM erp_private.social_accounts WHERE account_id = p_account FOR UPDATE;
 IF cur.account_id IS NULL OR NOT erp_private.firm_allowed(cur.firm_id) THEN RAISE EXCEPTION 'This account is not available to your account.' USING ERRCODE = '42501'; END IF;
 IF cur.revision <> p_revision THEN RAISE EXCEPTION 'This account changed. Refresh before saving.' USING ERRCODE = '40001'; END IF;
 IF cur.channel <> p_channel OR cur.external_id <> p_external OR cur.firm_id <> p_firm THEN
  -- Conversations hang off the account; moving the ID would put old chats under a different number or page.
  IF EXISTS (SELECT 1 FROM erp_private.social_conversations WHERE account_id = p_account) THEN
   RAISE EXCEPTION 'This account already has conversations. Deactivate it and connect the new number or page as a new account.' USING ERRCODE = '23514';
  END IF;
 END IF;
 UPDATE erp_private.social_accounts SET firm_id = p_firm, channel = p_channel, external_id = p_external, business_account_id = nullif(p_business, ''),
  display_name = btrim(p_name), is_active = coalesce(p_active, true), revision = revision + 1, updated_at = now(),
  token_nonce = coalesce(p_nonce, token_nonce), token_ciphertext = coalesce(p_ciphertext, token_ciphertext),
  token_key_version = coalesce(p_key_version, token_key_version),
  token_set_at = CASE WHEN p_ciphertext IS NULL THEN token_set_at ELSE now() END,
  token_set_by = CASE WHEN p_ciphertext IS NULL THEN token_set_by ELSE me.staff_id END
 WHERE account_id = p_account;
 RETURN p_account;
END; $$;
REVOKE ALL ON FUNCTION erp_private.social_account_save(uuid, uuid, text, text, text, text, boolean, text, text, text, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION erp_private.social_account_save(uuid, uuid, text, text, text, text, boolean, text, text, text, integer) TO erp_api;

-- Webhook: store one incoming message. Called by the Edge Function as the database owner after the Meta signature is checked.
-- Returns the new message ID, or NULL for an account that is not connected (or switched off) or a message already stored.
CREATE FUNCTION erp_private.social_inbound(p_channel text, p_account text, p_contact text, p_name text, p_meta_id text, p_kind text,
 p_body text, p_at timestamptz) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE acc erp_private.social_accounts; conv uuid; mid uuid; at timestamptz := least(coalesce(p_at, now()), now());
BEGIN
 SELECT * INTO acc FROM erp_private.social_accounts WHERE channel = p_channel AND external_id = p_account AND is_active;
 IF acc.account_id IS NULL THEN RETURN NULL; END IF;
 IF EXISTS (SELECT 1 FROM erp_private.social_messages WHERE meta_message_id = p_meta_id) THEN RETURN NULL; END IF;
 INSERT INTO erp_private.social_conversations(account_id, firm_id, contact_id, contact_name)
 VALUES (acc.account_id, acc.firm_id, p_contact, left(coalesce(p_name, ''), 120))
 ON CONFLICT (account_id, contact_id) DO UPDATE SET contact_name = CASE WHEN coalesce(p_name, '') <> '' AND erp_private.social_conversations.contact_name = ''
  THEN left(p_name, 120) ELSE erp_private.social_conversations.contact_name END
 RETURNING conversation_id INTO conv;
 INSERT INTO erp_private.social_messages(conversation_id, direction, kind, body, meta_message_id, status, sent_at)
 VALUES (conv, 'Inbound', p_kind, left(coalesce(p_body, ''), 4096), p_meta_id, 'Received', at)
 ON CONFLICT (meta_message_id) DO NOTHING
 RETURNING message_id INTO mid;
 IF mid IS NULL THEN RETURN NULL; END IF;
 UPDATE erp_private.social_conversations SET last_inbound_at = greatest(coalesce(last_inbound_at, at), at),
  last_message_at = greatest(last_message_at, at), last_body = left(coalesce(p_body, ''), 200), last_direction = 'Inbound', unread = unread + 1
 WHERE conversation_id = conv;
 RETURN mid;
END; $$;
REVOKE ALL ON FUNCTION erp_private.social_inbound(text, text, text, text, text, text, text, timestamptz) FROM PUBLIC, anon, authenticated, service_role, erp_api;

-- Webhook: delivery receipts for replies (WhatsApp sends sent, delivered, read and failed). A receipt never moves a status backwards.
CREATE FUNCTION erp_private.social_status(p_meta_id text, p_status text, p_error text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
 UPDATE erp_private.social_messages SET status = p_status, status_at = now(), error = CASE WHEN p_status = 'Failed' THEN left(p_error, 300) ELSE error END
 WHERE meta_message_id = p_meta_id AND direction = 'Outbound' AND (
  (p_status = 'Failed' AND status IN ('Sending','Sent'))
  OR (p_status <> 'Failed' AND status <> 'Failed'
   AND array_position(ARRAY['Sending','Sent','Delivered','Read'], status) < array_position(ARRAY['Sending','Sent','Delivered','Read'], p_status)))
$$;
REVOKE ALL ON FUNCTION erp_private.social_status(text, text, text) FROM PUBLIC, anon, authenticated, service_role, erp_api;

-- Staff reply, step 1: record the reply as Sending and hand back what the Edge Function needs to call Meta (including the encrypted token).
-- Refuses when the conversation is not visible, the account is off or has no token, or Meta's 24-hour window has closed.
CREATE FUNCTION erp_private.social_outbound_begin(p_conversation uuid, p_body text) RETURNS TABLE(message_id uuid, channel text, external_id text,
 contact_id text, token_nonce text, token_ciphertext text, token_key_version text, firm_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
#variable_conflict use_column
DECLARE me uuid := (erp_private.actor()).staff_id; c erp_private.social_conversations; a erp_private.social_accounts; mid uuid;
BEGIN
 SELECT * INTO c FROM erp_private.social_conversations WHERE conversation_id = p_conversation FOR UPDATE;
 IF me IS NULL OR c.conversation_id IS NULL OR NOT erp_private.social_visible(c.firm_id) THEN
  RAISE EXCEPTION 'This conversation is not available to your account.' USING ERRCODE = '42501';
 END IF;
 SELECT * INTO a FROM erp_private.social_accounts WHERE social_accounts.account_id = c.account_id;
 IF NOT a.is_active OR a.token_ciphertext IS NULL THEN
  RAISE EXCEPTION 'This account is switched off or has no access token. Ask a Partner to check Social > Connected accounts.' USING ERRCODE = 'P0001';
 END IF;
 IF c.last_inbound_at IS NULL OR c.last_inbound_at <= now() - interval '24 hours' THEN
  RAISE EXCEPTION 'More than 24 hours have passed since this person last wrote. Meta only allows a free reply within 24 hours; ask them to message the firm again.' USING ERRCODE = 'P0001';
 END IF;
 INSERT INTO erp_private.social_messages(conversation_id, direction, body, status, sent_by)
 VALUES (c.conversation_id, 'Outbound', p_body, 'Sending', me) RETURNING social_messages.message_id INTO mid;
 UPDATE erp_private.social_conversations SET last_message_at = now(), last_body = left(p_body, 200), last_direction = 'Outbound', unread = 0
 WHERE conversation_id = c.conversation_id;
 RETURN QUERY SELECT mid, a.channel, a.external_id, c.contact_id, a.token_nonce, a.token_ciphertext, a.token_key_version, a.firm_id;
END; $$;
REVOKE ALL ON FUNCTION erp_private.social_outbound_begin(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION erp_private.social_outbound_begin(uuid, text) TO erp_api;

-- Staff reply, step 2: what Meta answered. Only the person who started the reply can record its result.
CREATE FUNCTION erp_private.social_outbound_result(p_message uuid, p_meta_id text, p_ok boolean, p_error text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 UPDATE erp_private.social_messages SET status = CASE WHEN p_ok THEN 'Sent' ELSE 'Failed' END, meta_message_id = CASE WHEN p_ok THEN p_meta_id END,
  error = CASE WHEN p_ok THEN NULL ELSE left(p_error, 300) END, status_at = now()
 WHERE message_id = p_message AND status = 'Sending' AND sent_by = (erp_private.actor()).staff_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'This reply is not yours to update.' USING ERRCODE = '42501'; END IF;
END; $$;
REVOKE ALL ON FUNCTION erp_private.social_outbound_result(uuid, text, boolean, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION erp_private.social_outbound_result(uuid, text, boolean, text) TO erp_api;

-- Opening a conversation clears its unread count for the whole firm inbox.
CREATE FUNCTION erp_private.social_mark_read(p_conversation uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
 UPDATE erp_private.social_conversations SET unread = 0 WHERE conversation_id = p_conversation AND unread > 0 AND erp_private.social_visible(firm_id)
$$;
REVOKE ALL ON FUNCTION erp_private.social_mark_read(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION erp_private.social_mark_read(uuid) TO erp_api;

-- Link a conversation to a client (or clear the link) and name the contact. The client must be one the person may see.
CREATE FUNCTION erp_private.social_conversation_update(p_conversation uuid, p_client uuid, p_name text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := (erp_private.actor()).staff_id; c erp_private.social_conversations;
BEGIN
 SELECT * INTO c FROM erp_private.social_conversations WHERE conversation_id = p_conversation FOR UPDATE;
 IF me IS NULL OR c.conversation_id IS NULL OR NOT erp_private.social_visible(c.firm_id) THEN
  RAISE EXCEPTION 'This conversation is not available to your account.' USING ERRCODE = '42501';
 END IF;
 IF p_client IS NOT NULL AND NOT erp_private.client_allowed(p_client) THEN
  RAISE EXCEPTION 'This client is not available to your account.' USING ERRCODE = '42501';
 END IF;
 UPDATE erp_private.social_conversations SET contact_name = left(btrim(coalesce(p_name, contact_name)), 120),
  client_id = p_client,
  linked_by = CASE WHEN p_client IS DISTINCT FROM c.client_id THEN me ELSE linked_by END,
  linked_at = CASE WHEN p_client IS DISTINCT FROM c.client_id THEN now() ELSE linked_at END
 WHERE conversation_id = p_conversation;
END; $$;
REVOKE ALL ON FUNCTION erp_private.social_conversation_update(uuid, uuid, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION erp_private.social_conversation_update(uuid, uuid, text) TO erp_api;

-- Background notifications for a new social message: every browser of the firm's Social staff that turned on Messenger push,
-- except people looking at the Messenger now or in Do Not Disturb. Server only.
CREATE FUNCTION erp_private.social_push_targets(p_message uuid) RETURNS TABLE(subscription_id uuid, endpoint text, p256dh text, auth text,
 app_path text, conversation_id uuid, channel text, contact_id text, contact_name text, body text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT p.subscription_id, p.endpoint, p.p256dh, p.auth, p.app_path, c.conversation_id, a.channel, c.contact_id, c.contact_name, left(m.body, 400)
 FROM erp_private.social_messages m
 JOIN erp_private.social_conversations c ON c.conversation_id = m.conversation_id
 JOIN erp_private.social_accounts a ON a.account_id = c.account_id
 JOIN erp_private.staff_members s ON s.deleted_at IS NULL AND s.access_status = 'Active'
  AND s.category_code IN ('PARTNER','MANAGER','SUPERVISOR','ASSISTANT')
  AND (s.category_code = 'PARTNER' OR EXISTS (SELECT 1 FROM erp_private.staff_firm_access f WHERE f.staff_id = s.staff_id AND f.firm_id = c.firm_id AND f.deleted_at IS NULL))
 JOIN erp_private.push_subscriptions p ON p.staff_id = s.staff_id
 WHERE m.message_id = p_message AND m.direction = 'Inbound'
  AND NOT EXISTS (SELECT 1 FROM erp_private.messenger_focus f WHERE f.staff_id = s.staff_id AND f.active_until > now())
  AND (p.dnd_until IS NULL OR p.dnd_until <= now())
$$;
REVOKE ALL ON FUNCTION erp_private.social_push_targets(uuid) FROM PUBLIC, anon, authenticated, service_role, erp_api;
