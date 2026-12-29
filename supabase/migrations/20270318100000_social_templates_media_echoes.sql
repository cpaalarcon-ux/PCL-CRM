-- Client Inbox, second part (29 Dec 2026).
--  1. WhatsApp templates: restart a chat after Meta's 24-hour window with a Utility template that Meta approved and a Partner switched on.
--     Uses the opt-in and STOP records of the letters module, so one STOP covers letters and chats.
--  2. Photos, voice notes, videos and documents can be opened from the chat. They are fetched from WhatsApp when opened and not stored.
--     Every opening is recorded. Voice notes and videos: anyone who may read the chat. Photos and documents: a Manager or Partner, because
--     they may be identity papers (the rule of 20270114130000).
--  3. Replies sent from Meta's own apps are shown in the conversation.

ALTER TABLE erp_private.social_messages DROP CONSTRAINT social_messages_status_check;
ALTER TABLE erp_private.social_messages ADD CONSTRAINT social_messages_status_check
 CHECK (status IN ('Received','Sending','Sent','Delivered','Read','Failed','Unknown'));
ALTER TABLE erp_private.social_messages ADD COLUMN sent_from text NOT NULL DEFAULT 'Nexus' CHECK (sent_from IN ('Nexus','Meta app'));
ALTER TABLE erp_private.social_messages DROP CONSTRAINT social_messages_check;
ALTER TABLE erp_private.social_messages ADD CONSTRAINT social_messages_sender CHECK (direction = 'Inbound' OR sent_by IS NOT NULL OR sent_from = 'Meta app');

CREATE TABLE erp_private.social_templates (
 template_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES erp_private.social_accounts,
 name text NOT NULL CHECK (name ~ '^[a-z0-9_]+$' AND length(name) <= 512),
 language text NOT NULL CHECK (language ~ '^[a-z]{2,3}(_[A-Za-z]{2,4})?$'),
 category text NOT NULL CHECK (length(category) <= 40),
 meta_status text NOT NULL CHECK (length(meta_status) <= 40),
 header text NOT NULL DEFAULT '' CHECK (length(header) <= 200),
 body text NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
 footer text NOT NULL DEFAULT '' CHECK (length(footer) <= 200),
 -- The blanks in the text, in order: ["1","2"] or ["client_name","subject"].
 variables jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(variables) = 'array'),
 named boolean NOT NULL DEFAULT false,
 -- Why Nexus cannot send this one (for example it needs a file), or NULL.
 problem text CHECK (length(problem) <= 300),
 is_on boolean NOT NULL DEFAULT false,
 switched_by uuid REFERENCES erp_private.staff_members,
 switched_at timestamptz,
 refreshed_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (account_id, name, language),
 CONSTRAINT social_templates_on CHECK (NOT is_on OR (meta_status = 'APPROVED' AND category = 'UTILITY' AND problem IS NULL AND switched_by IS NOT NULL))
);
CREATE INDEX social_templates_switched_by_idx ON erp_private.social_templates(switched_by) WHERE switched_by IS NOT NULL;
ALTER TABLE erp_private.social_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.social_templates FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.social_templates FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON erp_private.social_templates TO erp_api;
CREATE POLICY social_templates_read ON erp_private.social_templates FOR SELECT TO erp_api USING (erp_private.social_account_allowed(account_id, false));
ALTER TABLE erp_private.social_messages ADD COLUMN template_id uuid REFERENCES erp_private.social_templates;
CREATE INDEX social_messages_template_idx ON erp_private.social_messages(template_id) WHERE template_id IS NOT NULL;

-- Who opened which file, and when.
CREATE TABLE erp_private.social_media_opens (
 open_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 message_id uuid NOT NULL REFERENCES erp_private.social_messages,
 staff_id uuid NOT NULL REFERENCES erp_private.staff_members,
 opened_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX social_media_opens_message_idx ON erp_private.social_media_opens(message_id);
CREATE INDEX social_media_opens_staff_idx ON erp_private.social_media_opens(staff_id);
ALTER TABLE erp_private.social_media_opens ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.social_media_opens FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.social_media_opens FROM PUBLIC, anon, authenticated, service_role;

-- The sealed token of a WhatsApp account, for reading its templates from Meta. Partner only.
CREATE FUNCTION erp_private.social_template_source(p_account uuid) RETURNS TABLE(firm_id uuid, external_id text, business_account_id text, token_nonce text,
 token_ciphertext text, token_key_version text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF (erp_private.actor()).category_code IS DISTINCT FROM 'PARTNER' OR NOT erp_private.social_account_allowed(p_account, false) THEN
  RAISE EXCEPTION 'Only a Partner can manage WhatsApp templates.' USING ERRCODE = '42501'; END IF;
 RETURN QUERY SELECT a.firm_id, a.external_id, a.business_account_id, a.token_nonce, a.token_ciphertext, a.token_key_version
  FROM erp_private.social_accounts a WHERE a.account_id = p_account AND a.channel = 'WhatsApp' AND a.is_active AND a.token_ciphertext IS NOT NULL;
END $$;

-- Save the list Meta returned. A template whose text or approval changed is switched off until a Partner looks at it again.
CREATE FUNCTION erp_private.social_templates_store(p_account uuid, p_list jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF (erp_private.actor()).category_code IS DISTINCT FROM 'PARTNER' OR NOT erp_private.social_account_allowed(p_account, false) THEN
  RAISE EXCEPTION 'Only a Partner can manage WhatsApp templates.' USING ERRCODE = '42501'; END IF;
 INSERT INTO erp_private.social_templates AS t(account_id, name, language, category, meta_status, header, body, footer, variables, named, problem)
 SELECT p_account, x.name, x.language, x.category, x.meta_status, x.header, x.body, x.footer, x.variables, x.named, x.problem
 FROM jsonb_to_recordset(p_list) x(name text, language text, category text, meta_status text, header text, body text, footer text, variables jsonb, named boolean, problem text)
 ON CONFLICT (account_id, name, language) DO UPDATE SET category = excluded.category, meta_status = excluded.meta_status, header = excluded.header,
  body = excluded.body, footer = excluded.footer, variables = excluded.variables, named = excluded.named, problem = excluded.problem, refreshed_at = now(),
  is_on = t.is_on AND excluded.meta_status = 'APPROVED' AND excluded.category = 'UTILITY' AND excluded.problem IS NULL
   AND (t.header, t.body, t.footer, t.variables) = (excluded.header, excluded.body, excluded.footer, excluded.variables);
 UPDATE erp_private.social_templates t SET meta_status = 'REMOVED', is_on = false, refreshed_at = now()
 WHERE t.account_id = p_account AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset(p_list) x(name text, language text) WHERE x.name = t.name AND x.language = t.language);
END $$;

CREATE FUNCTION erp_private.social_template_switch(p_template uuid, p_on boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE t erp_private.social_templates; me erp_private.staff_members := erp_private.actor();
BEGIN
 SELECT * INTO t FROM erp_private.social_templates WHERE template_id = p_template FOR UPDATE;
 IF me.category_code IS DISTINCT FROM 'PARTNER' OR t.template_id IS NULL OR NOT erp_private.social_account_allowed(t.account_id, false) THEN
  RAISE EXCEPTION 'Only a Partner can manage WhatsApp templates.' USING ERRCODE = '42501'; END IF;
 IF p_on AND (t.meta_status <> 'APPROVED' OR t.category <> 'UTILITY' OR t.problem IS NOT NULL) THEN
  RAISE EXCEPTION 'Only a Utility template that Meta has approved, and that Nexus can fill in, can be switched on.' USING ERRCODE = '23514'; END IF;
 IF p_on AND EXISTS (SELECT 1 FROM erp_private.letter_channels c WHERE c.whatsapp_account_id = t.account_id AND t.name IN (c.document_template, c.link_template)) THEN
  RAISE EXCEPTION 'This template belongs to official letters. Send letters from the Letters page.' USING ERRCODE = '23514'; END IF;
 UPDATE erp_private.social_templates SET is_on = p_on, switched_by = me.staff_id, switched_at = now() WHERE template_id = p_template;
END $$;

-- The person's opt-in for this firm, by phone number and by WhatsApp user ID. The latest STOP under either one wins.
CREATE FUNCTION erp_private.social_opt_in_state(p_conversation uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT CASE WHEN o.at IS NOT NULL AND (i.at IS NULL OR i.at < o.at) THEN 'Opted out' WHEN i.at IS NOT NULL THEN 'Opted in' ELSE 'No opt-in recorded' END
 FROM erp_private.social_conversations c
 CROSS JOIN LATERAL (SELECT max(w.recorded_at) at FROM erp_private.whatsapp_consents w WHERE w.phone_digits IN (c.contact_id, c.whatsapp_user_id) AND w.kind = 'Opt-out') o
 CROSS JOIN LATERAL (SELECT max(w.recorded_at) at FROM erp_private.whatsapp_consents w WHERE w.phone_digits IN (c.contact_id, c.whatsapp_user_id) AND w.kind = 'Opt-in' AND w.firm_id = c.firm_id) i
 WHERE c.conversation_id = p_conversation AND erp_private.social_account_allowed(c.account_id, false)
$$;

CREATE FUNCTION erp_private.social_opt_in_add(p_conversation uuid, p_method text, p_given date, p_evidence text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me erp_private.staff_members := erp_private.actor(); c erp_private.social_conversations;
BEGIN
 SELECT v.* INTO c FROM erp_private.social_conversations v JOIN erp_private.social_accounts a USING(account_id) WHERE v.conversation_id = p_conversation AND a.channel = 'WhatsApp';
 IF c.conversation_id IS NULL OR NOT erp_private.social_account_allowed(c.account_id, true) OR coalesce(me.category_code, '') NOT IN ('PARTNER','MANAGER','SUPERVISOR') THEN
  RAISE EXCEPTION 'A Supervisor, Manager or Partner with reply access records an opt-in.' USING ERRCODE = '42501'; END IF;
 IF p_given > (now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'The date cannot be in the future.' USING ERRCODE = '23514'; END IF;
 INSERT INTO erp_private.whatsapp_consents(phone_digits, kind, firm_id, method, given_on, evidence, recorded_by)
 SELECT x, 'Opt-in', c.firm_id, btrim(p_method), p_given, btrim(p_evidence), me.staff_id FROM unnest(ARRAY[c.contact_id, c.whatsapp_user_id]) x
 WHERE x ~ '^([1-9][0-9]{7,14}|[A-Z]{2}\.(ENT\.)?[A-Za-z0-9]{1,128})$' GROUP BY x;
 IF NOT FOUND THEN RAISE EXCEPTION 'This chat has no WhatsApp number to record the opt-in for.' USING ERRCODE = '23514'; END IF;
END $$;

-- Template, step 1: the same record-then-send steps as a free reply. Step 2 is social_outbound_result or social_outbound_unknown.
CREATE FUNCTION erp_private.social_template_begin(p_conversation uuid, p_template uuid, p_body text) RETURNS TABLE(message_id uuid, channel text, external_id text,
 contact_id text, token_nonce text, token_ciphertext text, token_key_version text, firm_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
#variable_conflict use_column
DECLARE me uuid := (erp_private.actor()).staff_id; c erp_private.social_conversations; a erp_private.social_accounts; t erp_private.social_templates; mid uuid;
BEGIN
 SELECT * INTO c FROM erp_private.social_conversations WHERE conversation_id = p_conversation FOR UPDATE;
 IF me IS NULL OR c.conversation_id IS NULL OR NOT erp_private.social_account_allowed(c.account_id, true) THEN
  RAISE EXCEPTION 'Reply access is not available for this account. Ask a Partner to grant access.' USING ERRCODE = '42501'; END IF;
 SELECT * INTO a FROM erp_private.social_accounts WHERE social_accounts.account_id = c.account_id;
 IF a.channel <> 'WhatsApp' THEN RAISE EXCEPTION 'Templates are for WhatsApp only.' USING ERRCODE = '23514'; END IF;
 IF NOT a.is_active OR a.token_ciphertext IS NULL THEN RAISE EXCEPTION 'This account is switched off or has no access token. Ask a Partner to check Apps & Channels.' USING ERRCODE = 'P0001'; END IF;
 IF c.last_inbound_at > now() - interval '24 hours' THEN RAISE EXCEPTION 'This person wrote in the last 24 hours. Send a normal reply; it is free.' USING ERRCODE = 'P0001'; END IF;
 SELECT * INTO t FROM erp_private.social_templates WHERE social_templates.template_id = p_template AND social_templates.account_id = c.account_id FOR SHARE;
 IF t.template_id IS NULL OR NOT t.is_on THEN RAISE EXCEPTION 'This template is not switched on. A Partner switches templates on under Apps & Channels.' USING ERRCODE = 'P0001'; END IF;
 IF erp_private.social_opt_in_state(p_conversation) IS DISTINCT FROM 'Opted in' THEN
  RAISE EXCEPTION 'This person has no current WhatsApp opt-in for this firm.' USING ERRCODE = '23514'; END IF;
 IF EXISTS (SELECT 1 FROM erp_private.social_messages m WHERE m.conversation_id = p_conversation AND m.template_id IS NOT NULL AND m.status <> 'Failed'
  AND m.sent_at > now() - interval '24 hours') THEN
  RAISE EXCEPTION 'A template was already sent to this person in the last 24 hours. Wait for the answer.' USING ERRCODE = 'P0001'; END IF;
 INSERT INTO erp_private.social_messages(conversation_id, direction, kind, body, status, sent_by, template_id)
 VALUES (c.conversation_id, 'Outbound', 'template', p_body, 'Sending', me, t.template_id) RETURNING social_messages.message_id INTO mid;
 UPDATE erp_private.social_conversations SET last_message_at = now(), last_body = left(p_body, 200), last_direction = 'Outbound', unread = 0 WHERE conversation_id = c.conversation_id;
 RETURN QUERY SELECT mid, a.channel, a.external_id, c.contact_id, a.token_nonce, a.token_ciphertext, a.token_key_version, a.firm_id;
END $$;

-- Meta did not answer: the message may or may not have gone, and the record says so.
CREATE FUNCTION erp_private.social_outbound_unknown(p_message uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 UPDATE erp_private.social_messages SET status = 'Unknown', status_at = now(), error = 'Meta did not answer, so this may or may not have gone. Check with the person before sending it again.'
 WHERE message_id = p_message AND status = 'Sending' AND sent_by = (erp_private.actor()).staff_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'This reply is not yours to update.' USING ERRCODE = '42501'; END IF;
END $$;

-- What the chat screen needs to know about the files in one conversation. Media IDs are never returned.
CREATE FUNCTION erp_private.social_media_list(p_conversation uuid) RETURNS TABLE(message_id uuid, file_name text, mime_type text, available_until timestamptz, may_open boolean, imported boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT m.message_id, j.file_name, j.mime_type, m.sent_at + interval '7 days', m.kind IN ('audio','video') OR erp_private.incoming_my_rank() >= 2, j.imported_item_id IS NOT NULL
 FROM erp_private.social_attachment_jobs j JOIN erp_private.social_messages m USING(message_id) JOIN erp_private.social_conversations c USING(conversation_id)
 WHERE c.conversation_id = p_conversation AND erp_private.social_account_allowed(c.account_id, false)
$$;

CREATE FUNCTION erp_private.social_media_open(p_message uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE j erp_private.social_attachment_jobs; m erp_private.social_messages; a erp_private.social_accounts;
BEGIN
 SELECT * INTO j FROM erp_private.social_attachment_jobs WHERE message_id = p_message;
 IF j.message_id IS NULL OR NOT erp_private.social_account_allowed(j.account_id, false) THEN RAISE EXCEPTION 'This file is not available to your account.' USING ERRCODE = '42501'; END IF;
 SELECT * INTO m FROM erp_private.social_messages WHERE message_id = p_message;
 IF m.kind NOT IN ('audio','video') AND erp_private.incoming_my_rank() < 2 THEN
  RAISE EXCEPTION 'A Manager or Partner opens photos and documents, because they may be identity papers.' USING ERRCODE = '42501'; END IF;
 SELECT * INTO a FROM erp_private.social_accounts WHERE account_id = j.account_id AND is_active AND token_ciphertext IS NOT NULL;
 IF a.account_id IS NULL THEN RAISE EXCEPTION 'This account is switched off or has no access token. Ask a Partner to check Apps & Channels.' USING ERRCODE = 'P0001'; END IF;
 IF m.sent_at < now() - interval '7 days' THEN RAISE EXCEPTION 'WhatsApp keeps a file for 7 days, and this one is older. Ask the person to send it again.' USING ERRCODE = 'P0001'; END IF;
 INSERT INTO erp_private.social_media_opens(message_id, staff_id) VALUES (p_message, (erp_private.actor()).staff_id);
 RETURN jsonb_build_object('media_id', j.media_id, 'file_name', j.file_name, 'expected_sha256', j.expected_sha256, 'kind', m.kind, 'firm_id', a.firm_id,
  'external_id', a.external_id, 'token_nonce', a.token_nonce, 'token_ciphertext', a.token_ciphertext, 'token_key_version', a.token_key_version);
END $$;

-- Webhook: a reply the firm sent from the WhatsApp Business app, Meta Business Suite or the Page inbox. Replies sent from Nexus come back as echoes
-- too on Facebook and Instagram. Taking the conversation lock first waits for a sending that is still under way, so its own echo is recognised.
CREATE FUNCTION erp_private.social_echo(p_channel text, p_account text, p_contact text, p_user text, p_meta_id text, p_kind text, p_body text, p_at timestamptz) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE acc erp_private.social_accounts; conv uuid; at timestamptz := least(coalesce(p_at, now()), now()); done uuid; txt text := left(coalesce(p_body, ''), 4096);
BEGIN
 SELECT * INTO acc FROM erp_private.social_accounts WHERE channel = p_channel AND external_id = p_account AND is_active;
 IF acc.account_id IS NULL THEN RETURN; END IF;
 SELECT conversation_id INTO conv FROM erp_private.social_conversations WHERE account_id = acc.account_id AND (contact_id = p_contact OR whatsapp_user_id = p_user)
  ORDER BY (contact_id = p_contact) DESC NULLS LAST LIMIT 1 FOR UPDATE;
 IF conv IS NULL THEN
  INSERT INTO erp_private.social_conversations(account_id, firm_id, contact_id, whatsapp_user_id, last_message_at) VALUES (acc.account_id, acc.firm_id, coalesce(p_contact, p_user), p_user, at)
  ON CONFLICT (account_id, contact_id) DO UPDATE SET contact_id = excluded.contact_id RETURNING conversation_id INTO conv;
 END IF;
 IF EXISTS (SELECT 1 FROM erp_private.social_messages WHERE meta_message_id = p_meta_id) THEN RETURN; END IF;
 -- The echo of a reply that Meta never confirmed settles that reply.
 UPDATE erp_private.social_messages SET meta_message_id = p_meta_id, status = 'Sent', status_at = now(), error = NULL WHERE message_id = (
  SELECT message_id FROM erp_private.social_messages WHERE conversation_id = conv AND status = 'Unknown' AND meta_message_id IS NULL AND body = txt
   AND sent_at BETWEEN at - interval '15 minutes' AND at + interval '15 minutes' ORDER BY sent_at LIMIT 1) RETURNING message_id INTO done;
 IF done IS NOT NULL THEN RETURN; END IF;
 INSERT INTO erp_private.social_messages(conversation_id, direction, kind, body, meta_message_id, status, sent_from, sent_at)
 VALUES (conv, 'Outbound', p_kind, txt, p_meta_id, 'Sent', 'Meta app', at) ON CONFLICT (meta_message_id) DO NOTHING RETURNING message_id INTO done;
 IF done IS NULL THEN RETURN; END IF;
 -- Whoever answered in Meta's app has read what came before.
 UPDATE erp_private.social_conversations SET unread = CASE WHEN last_inbound_at IS NULL OR last_inbound_at <= at THEN 0 ELSE unread END,
  last_body = CASE WHEN at >= last_message_at THEN left(txt, 200) ELSE last_body END, last_direction = CASE WHEN at >= last_message_at THEN 'Outbound' ELSE last_direction END,
  last_message_at = greatest(last_message_at, at) WHERE conversation_id = conv;
END $$;

REVOKE ALL ON FUNCTION erp_private.social_template_source(uuid), erp_private.social_templates_store(uuid, jsonb), erp_private.social_template_switch(uuid, boolean),
 erp_private.social_opt_in_state(uuid), erp_private.social_opt_in_add(uuid, text, date, text), erp_private.social_template_begin(uuid, uuid, text), erp_private.social_outbound_unknown(uuid),
 erp_private.social_media_list(uuid), erp_private.social_media_open(uuid),
 erp_private.social_echo(text, text, text, text, text, text, text, timestamptz) FROM PUBLIC, anon, authenticated, service_role, erp_api;
GRANT EXECUTE ON FUNCTION erp_private.social_template_source(uuid), erp_private.social_templates_store(uuid, jsonb), erp_private.social_template_switch(uuid, boolean),
 erp_private.social_opt_in_state(uuid), erp_private.social_opt_in_add(uuid, text, date, text), erp_private.social_template_begin(uuid, uuid, text), erp_private.social_outbound_unknown(uuid),
 erp_private.social_media_list(uuid), erp_private.social_media_open(uuid) TO erp_api;
