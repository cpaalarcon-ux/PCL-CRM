-- Partner-managed access to the firm's external client-message inbox.
-- Internal staff chat and unrelated communications functions keep their existing access rules.

CREATE TABLE erp_private.social_staff_access (
 access_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 firm_id uuid NOT NULL REFERENCES erp_private.firms ON DELETE RESTRICT,
 staff_id uuid NOT NULL REFERENCES erp_private.staff_members ON DELETE RESTRICT,
 can_read boolean NOT NULL DEFAULT true,
 can_reply boolean NOT NULL DEFAULT false,
 reason text NOT NULL CHECK (length(btrim(reason)) >= 10),
 expires_on date NOT NULL,
 granted_by uuid NOT NULL REFERENCES erp_private.staff_members ON DELETE RESTRICT,
 granted_at timestamptz NOT NULL DEFAULT now(),
 revoked_at timestamptz,
 revoked_by uuid REFERENCES erp_private.staff_members ON DELETE RESTRICT,
 revoke_reason text,
 CHECK (can_read OR NOT can_reply),
 CHECK ((revoked_at IS NULL) = (revoked_by IS NULL)),
 CHECK (revoked_at IS NULL OR revoke_reason IS NOT NULL)
);
CREATE UNIQUE INDEX social_staff_access_one_active ON erp_private.social_staff_access(firm_id,staff_id) WHERE revoked_at IS NULL;
CREATE INDEX social_staff_access_by_staff ON erp_private.social_staff_access(staff_id,firm_id) WHERE revoked_at IS NULL;
ALTER TABLE erp_private.social_staff_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.social_staff_access FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.social_staff_access FROM PUBLIC,anon,authenticated,service_role,erp_api;

-- This helper is intentionally not exposed to the API role. RLS and SECURITY DEFINER functions use it
-- to enforce the same allowlist for reads, replies and notifications.
CREATE FUNCTION erp_private.social_staff_allowed(p_staff uuid,p_firm uuid,p_reply boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(EXISTS(
  SELECT 1 FROM erp_private.staff_members s
  JOIN erp_private.firms f ON f.firm_id=p_firm AND f.deleted_at IS NULL AND f.is_active
  WHERE s.staff_id=p_staff AND s.deleted_at IS NULL AND s.access_status='Active'
   AND (s.contract_end_date IS NULL OR s.contract_end_date >= (now() AT TIME ZONE 'Africa/Nairobi')::date)
   AND s.category_code IN ('PARTNER','MANAGER','SUPERVISOR','ASSISTANT')
   AND (s.category_code='PARTNER' OR EXISTS(
    SELECT 1 FROM erp_private.staff_firm_access fa WHERE fa.staff_id=s.staff_id AND fa.firm_id=p_firm AND fa.deleted_at IS NULL))
   AND (s.category_code='PARTNER' OR EXISTS(
    SELECT 1 FROM erp_private.social_staff_access g WHERE g.staff_id=s.staff_id AND g.firm_id=p_firm
     AND g.revoked_at IS NULL AND g.can_read AND (NOT p_reply OR g.can_reply)
     AND g.expires_on >= (now() AT TIME ZONE 'Africa/Nairobi')::date))
 ),false)
$$;
REVOKE ALL ON FUNCTION erp_private.social_staff_allowed(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role,erp_api;

CREATE OR REPLACE FUNCTION erp_private.social_visible(p_firm uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT coalesce(erp_private.firm_allowed(p_firm) AND erp_private.social_staff_allowed((erp_private.actor()).staff_id,p_firm,false),false)
$$;
CREATE OR REPLACE FUNCTION erp_private.social_can_reply(p_firm uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT coalesce(erp_private.firm_allowed(p_firm) AND erp_private.social_staff_allowed((erp_private.actor()).staff_id,p_firm,true),false)
$$;
REVOKE ALL ON FUNCTION erp_private.social_visible(uuid),erp_private.social_can_reply(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.social_visible(uuid),erp_private.social_can_reply(uuid) TO erp_api;

-- Only a Partner may manage the allowlist. Staff must be active members of the selected firm.
CREATE FUNCTION erp_private.social_access_read(p_firm uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE me erp_private.staff_members := erp_private.actor(); today date := (now() AT TIME ZONE 'Africa/Nairobi')::date;
BEGIN
 IF me.staff_id IS NULL OR me.category_code<>'PARTNER' THEN RAISE EXCEPTION 'Only a Partner can manage Social inbox access.' USING ERRCODE='42501'; END IF;
 IF NOT erp_private.firm_allowed(p_firm) THEN RAISE EXCEPTION 'This firm is not available to your account.' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('firm_id',p_firm,'today',today,'staff',coalesce((
  SELECT jsonb_agg(jsonb_build_object('staff_id',s.staff_id,'staff_identifier',s.staff_identifier,'full_name',s.full_name,
   'category_code',s.category_code,'access_status',s.access_status,'contract_end_date',s.contract_end_date,
   'can_read',coalesce(g.can_read,false),'can_reply',coalesce(g.can_reply,false),'access_id',g.access_id,
   'expires_on',g.expires_on,'reason',g.reason,'expired',g.access_id IS NOT NULL AND g.expires_on<today)
   ORDER BY s.staff_identifier)
  FROM erp_private.staff_firm_access fa JOIN erp_private.staff_members s ON s.staff_id=fa.staff_id
  LEFT JOIN erp_private.social_staff_access g ON g.staff_id=s.staff_id AND g.firm_id=fa.firm_id AND g.revoked_at IS NULL
  WHERE fa.firm_id=p_firm AND fa.deleted_at IS NULL AND s.deleted_at IS NULL
   AND s.category_code IN ('MANAGER','SUPERVISOR','ASSISTANT')
   AND s.access_status='Active' AND (s.contract_end_date IS NULL OR s.contract_end_date>=today)),'[]'::jsonb));
END $$;

CREATE FUNCTION erp_private.social_access_set(p_firm uuid,p_staff uuid,p_can_read boolean,p_can_reply boolean,p_reason text,p_expires date)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me erp_private.staff_members := erp_private.actor(); target erp_private.staff_members; current_id uuid; saved uuid;
 today date := (now() AT TIME ZONE 'Africa/Nairobi')::date; detail jsonb;
BEGIN
 IF me.staff_id IS NULL OR me.category_code<>'PARTNER' THEN RAISE EXCEPTION 'Only a Partner can manage Social inbox access.' USING ERRCODE='42501'; END IF;
 IF NOT erp_private.firm_allowed(p_firm) THEN RAISE EXCEPTION 'This firm is not available to your account.' USING ERRCODE='42501'; END IF;
 IF p_can_reply AND NOT p_can_read THEN RAISE EXCEPTION 'Reply access requires read access.' USING ERRCODE='23514'; END IF;
 IF NOT p_can_read THEN RAISE EXCEPTION 'Use the revoke action to remove access.' USING ERRCODE='23514'; END IF;
 IF length(btrim(coalesce(p_reason,'')))<10 THEN RAISE EXCEPTION 'Record a reason for access (at least 10 characters).' USING ERRCODE='23514'; END IF;
 IF p_expires IS NULL OR p_expires<today OR p_expires>today+365 THEN RAISE EXCEPTION 'Choose an access end date from today up to one year ahead.' USING ERRCODE='23514'; END IF;
 SELECT s.* INTO target FROM erp_private.staff_members s JOIN erp_private.staff_firm_access fa ON fa.staff_id=s.staff_id
  WHERE s.staff_id=p_staff AND fa.firm_id=p_firm AND fa.deleted_at IS NULL AND s.deleted_at IS NULL
   AND s.access_status='Active' AND s.category_code IN ('MANAGER','SUPERVISOR','ASSISTANT') FOR UPDATE OF s;
 IF target.staff_id IS NULL THEN RAISE EXCEPTION 'Choose active Manager, Supervisor or Assistant staff assigned to this firm.' USING ERRCODE='23514'; END IF;
 IF target.contract_end_date IS NOT NULL AND p_expires>target.contract_end_date THEN RAISE EXCEPTION 'Access cannot continue beyond the staff member’s contract end date.' USING ERRCODE='23514'; END IF;
 SELECT access_id INTO current_id FROM erp_private.social_staff_access WHERE firm_id=p_firm AND staff_id=p_staff AND revoked_at IS NULL FOR UPDATE;
 INSERT INTO erp_private.social_staff_access(firm_id,staff_id,can_read,can_reply,reason,expires_on,granted_by)
 VALUES(p_firm,p_staff,p_can_read,p_can_reply,btrim(p_reason),p_expires,me.staff_id)
 ON CONFLICT(firm_id,staff_id) WHERE revoked_at IS NULL DO UPDATE SET can_read=excluded.can_read,can_reply=excluded.can_reply,
  reason=excluded.reason,expires_on=excluded.expires_on,granted_by=me.staff_id,granted_at=now()
 RETURNING access_id INTO saved;
 detail:=jsonb_build_object('firm_id',p_firm,'staff_id',p_staff,'can_read',p_can_read,'can_reply',p_can_reply,'reason',btrim(p_reason),'expires_on',p_expires);
 INSERT INTO erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,before_values,after_values)
 VALUES(auth.uid(),current_user,'social_staff_access',CASE WHEN current_id IS NULL THEN 'SOCIAL_ACCESS_GRANTED' ELSE 'SOCIAL_ACCESS_UPDATED' END,
  saved::text,CASE WHEN current_id IS NULL THEN NULL ELSE jsonb_build_object('access_id',current_id) END,detail);
 RETURN saved;
END $$;

CREATE FUNCTION erp_private.social_access_revoke(p_access uuid,p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me erp_private.staff_members := erp_private.actor(); g erp_private.social_staff_access; revoke_note text:=btrim(coalesce(p_reason,''));
BEGIN
 IF me.staff_id IS NULL OR me.category_code<>'PARTNER' THEN RAISE EXCEPTION 'Only a Partner can manage Social inbox access.' USING ERRCODE='42501'; END IF;
 IF length(revoke_note)<3 THEN RAISE EXCEPTION 'Record why this access is being removed.' USING ERRCODE='23514'; END IF;
 SELECT * INTO g FROM erp_private.social_staff_access WHERE access_id=p_access AND revoked_at IS NULL FOR UPDATE;
 IF g.access_id IS NULL OR NOT erp_private.firm_allowed(g.firm_id) THEN RAISE EXCEPTION 'This access grant is not available.' USING ERRCODE='42501'; END IF;
 UPDATE erp_private.social_staff_access SET revoked_at=now(),revoked_by=me.staff_id,revoke_reason=revoke_note WHERE access_id=p_access;
 INSERT INTO erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,before_values,after_values)
 VALUES(auth.uid(),current_user,'social_staff_access','SOCIAL_ACCESS_REVOKED',p_access::text,
  jsonb_build_object('firm_id',g.firm_id,'staff_id',g.staff_id,'can_read',g.can_read,'can_reply',g.can_reply,'expires_on',g.expires_on),
  jsonb_build_object('reason',revoke_note,'revoked_by',me.staff_id));
END $$;
REVOKE ALL ON FUNCTION erp_private.social_access_read(uuid),erp_private.social_access_set(uuid,uuid,boolean,boolean,text,date),
 erp_private.social_access_revoke(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.social_access_read(uuid),erp_private.social_access_set(uuid,uuid,boolean,boolean,text,date),
 erp_private.social_access_revoke(uuid,text) TO erp_api;

-- A read-only recipient may see and mark a conversation read, but cannot reply or change the client association.
CREATE OR REPLACE FUNCTION erp_private.social_outbound_begin(p_conversation uuid,p_body text)
RETURNS TABLE(message_id uuid,channel text,external_id text,contact_id text,token_nonce text,token_ciphertext text,token_key_version text,firm_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
#variable_conflict use_column
DECLARE me uuid := (erp_private.actor()).staff_id; c erp_private.social_conversations; a erp_private.social_accounts; mid uuid;
BEGIN
 SELECT * INTO c FROM erp_private.social_conversations WHERE conversation_id=p_conversation FOR UPDATE;
 IF me IS NULL OR c.conversation_id IS NULL OR NOT erp_private.social_can_reply(c.firm_id) THEN
  RAISE EXCEPTION 'Reply access is not available for this conversation. Ask a Partner to grant Social reply access.' USING ERRCODE='42501';
 END IF;
 SELECT * INTO a FROM erp_private.social_accounts WHERE social_accounts.account_id=c.account_id;
 IF NOT a.is_active OR a.token_ciphertext IS NULL THEN RAISE EXCEPTION 'This account is switched off or has no access token. Ask a Partner to check Social > Connected accounts.' USING ERRCODE='P0001'; END IF;
 IF c.last_inbound_at IS NULL OR c.last_inbound_at<=now()-interval '24 hours' THEN
  RAISE EXCEPTION 'More than 24 hours have passed since this person last wrote. Meta only allows a free reply within 24 hours; ask them to message the firm again.' USING ERRCODE='P0001';
 END IF;
 INSERT INTO erp_private.social_messages(conversation_id,direction,body,status,sent_by) VALUES(c.conversation_id,'Outbound',p_body,'Sending',me)
  RETURNING social_messages.message_id INTO mid;
 UPDATE erp_private.social_conversations SET last_message_at=now(),last_body=left(p_body,200),last_direction='Outbound',unread=0 WHERE conversation_id=c.conversation_id;
 RETURN QUERY SELECT mid,a.channel,a.external_id,c.contact_id,a.token_nonce,a.token_ciphertext,a.token_key_version,a.firm_id;
END $$;
REVOKE ALL ON FUNCTION erp_private.social_outbound_begin(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.social_outbound_begin(uuid,text) TO erp_api;

CREATE OR REPLACE FUNCTION erp_private.social_conversation_update(p_conversation uuid,p_client uuid,p_name text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := (erp_private.actor()).staff_id; c erp_private.social_conversations;
BEGIN
 SELECT * INTO c FROM erp_private.social_conversations WHERE conversation_id=p_conversation FOR UPDATE;
 IF me IS NULL OR c.conversation_id IS NULL OR NOT erp_private.social_can_reply(c.firm_id) THEN
  RAISE EXCEPTION 'Reply access is required to change conversation details.' USING ERRCODE='42501';
 END IF;
 IF p_client IS NOT NULL AND NOT erp_private.client_allowed(p_client) THEN RAISE EXCEPTION 'This client is not available to your account.' USING ERRCODE='42501'; END IF;
 UPDATE erp_private.social_conversations SET contact_name=left(btrim(coalesce(p_name,contact_name)),120),client_id=p_client,
  linked_by=CASE WHEN p_client IS DISTINCT FROM c.client_id THEN me ELSE linked_by END,
  linked_at=CASE WHEN p_client IS DISTINCT FROM c.client_id THEN now() ELSE linked_at END WHERE conversation_id=p_conversation;
END $$;
REVOKE ALL ON FUNCTION erp_private.social_conversation_update(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.social_conversation_update(uuid,uuid,text) TO erp_api;

-- Notify only Partners and staff whose read grant is still active for this firm.
CREATE OR REPLACE FUNCTION erp_private.social_push_targets(p_message uuid) RETURNS TABLE(subscription_id uuid,endpoint text,p256dh text,auth text,
 app_path text,conversation_id uuid,channel text,contact_id text,contact_name text,body text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT p.subscription_id,p.endpoint,p.p256dh,p.auth,p.app_path,c.conversation_id,a.channel,c.contact_id,c.contact_name,left(m.body,400)
 FROM erp_private.social_messages m JOIN erp_private.social_conversations c ON c.conversation_id=m.conversation_id
 JOIN erp_private.social_accounts a ON a.account_id=c.account_id
 JOIN erp_private.staff_members s ON erp_private.social_staff_allowed(s.staff_id,c.firm_id,false)
 JOIN erp_private.push_subscriptions p ON p.staff_id=s.staff_id
 WHERE m.message_id=p_message AND m.direction='Inbound'
  AND NOT EXISTS(SELECT 1 FROM erp_private.messenger_focus f WHERE f.staff_id=s.staff_id AND f.active_until>now())
  AND (p.dnd_until IS NULL OR p.dnd_until<=now())
$$;
REVOKE ALL ON FUNCTION erp_private.social_push_targets(uuid) FROM PUBLIC,anon,authenticated,service_role,erp_api;
