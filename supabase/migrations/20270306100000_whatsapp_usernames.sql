-- WhatsApp usernames (28 Dec 2026). A person who uses a WhatsApp username may write to the firm without their phone number. Meta then sends
-- only a business-scoped user ID such as KE.13491208655302741918. Before this change the message was skipped. The ID is now kept on the
-- conversation, and is used as the contact when no phone number has ever been given.
ALTER TABLE erp_private.social_conversations DROP CONSTRAINT social_conversations_contact_id_check;
ALTER TABLE erp_private.social_conversations
 ADD CONSTRAINT social_conversations_contact_id_check CHECK (contact_id ~ '^([0-9]{5,30}|[A-Z]{2}[.](ENT[.])?[A-Za-z0-9]{1,128})$'),
 ADD COLUMN whatsapp_user_id text CHECK (whatsapp_user_id ~ '^[A-Z]{2}[.](ENT[.])?[A-Za-z0-9]{1,128}$');
CREATE UNIQUE INDEX social_conversations_whatsapp_user ON erp_private.social_conversations(account_id, whatsapp_user_id) WHERE whatsapp_user_id IS NOT NULL;

-- One person keeps one conversation: matched by phone number first, then by user ID. A phone number that arrives later replaces the ID.
DROP FUNCTION erp_private.social_inbound(text, text, text, text, text, text, text, timestamptz);
CREATE FUNCTION erp_private.social_inbound(p_channel text, p_account text, p_contact text, p_name text, p_meta_id text, p_kind text,
 p_body text, p_at timestamptz, p_user text DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE acc erp_private.social_accounts; conv uuid; mid uuid; at timestamptz := least(coalesce(p_at, now()), now()); who text := coalesce(p_contact, p_user);
BEGIN
 SELECT * INTO acc FROM erp_private.social_accounts WHERE channel = p_channel AND external_id = p_account AND is_active;
 IF acc.account_id IS NULL THEN RETURN NULL; END IF;
 IF EXISTS (SELECT 1 FROM erp_private.social_messages WHERE meta_message_id = p_meta_id) THEN RETURN NULL; END IF;
 IF p_user IS NOT NULL THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(acc.account_id::text || p_user, 0));
  SELECT conversation_id INTO conv FROM erp_private.social_conversations WHERE account_id = acc.account_id AND contact_id = p_contact;
  IF conv IS NULL THEN
   SELECT conversation_id INTO conv FROM erp_private.social_conversations WHERE account_id = acc.account_id AND whatsapp_user_id = p_user;
   IF conv IS NOT NULL AND p_contact IS NOT NULL THEN
    UPDATE erp_private.social_conversations SET contact_id = p_contact WHERE conversation_id = conv;
   END IF;
  END IF;
  IF conv IS NOT NULL THEN SELECT contact_id INTO who FROM erp_private.social_conversations WHERE conversation_id = conv; END IF;
  -- The ID belongs to one conversation only; the one that has the phone number keeps it.
  UPDATE erp_private.social_conversations SET whatsapp_user_id = NULL
   WHERE account_id = acc.account_id AND whatsapp_user_id = p_user AND contact_id <> who;
 END IF;
 INSERT INTO erp_private.social_conversations(account_id, firm_id, contact_id, contact_name, whatsapp_user_id)
 VALUES (acc.account_id, acc.firm_id, who, left(coalesce(p_name, ''), 120), p_user)
 ON CONFLICT (account_id, contact_id) DO UPDATE SET contact_name = CASE WHEN coalesce(p_name, '') <> '' AND erp_private.social_conversations.contact_name = ''
  THEN left(p_name, 120) ELSE erp_private.social_conversations.contact_name END,
  whatsapp_user_id = coalesce(p_user, erp_private.social_conversations.whatsapp_user_id)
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
REVOKE ALL ON FUNCTION erp_private.social_inbound(text, text, text, text, text, text, text, timestamptz, text) FROM PUBLIC, anon, authenticated, service_role, erp_api;

-- Meta gives a person a new user ID when they change phone number, and says which ID it replaces.
CREATE FUNCTION erp_private.social_user_changed(p_account text, p_old text, p_new text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
 UPDATE erp_private.social_conversations c SET whatsapp_user_id = p_new, contact_id = CASE WHEN c.contact_id = p_old THEN p_new ELSE c.contact_id END
 FROM erp_private.social_accounts a
 WHERE a.account_id = c.account_id AND a.channel = 'WhatsApp' AND a.external_id = p_account AND c.whatsapp_user_id = p_old
  AND NOT EXISTS (SELECT 1 FROM erp_private.social_conversations o WHERE o.account_id = c.account_id AND (o.whatsapp_user_id = p_new OR o.contact_id = p_new))
$$;
REVOKE ALL ON FUNCTION erp_private.social_user_changed(text, text, text) FROM PUBLIC, anon, authenticated, service_role, erp_api;
