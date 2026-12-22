-- Signed WhatsApp document/image messages create durable intake jobs. Raw
-- media IDs and token material never leave the server. Incoming files are
-- retrieved and logged by a real, independently authorised reviewer.
CREATE TABLE erp_private.social_attachment_jobs(
 message_id uuid PRIMARY KEY REFERENCES erp_private.social_messages,
 account_id uuid NOT NULL REFERENCES erp_private.social_accounts,
 media_id text NOT NULL CHECK(media_id ~ '^[0-9]{5,30}$'),
 file_name text NOT NULL CHECK(length(file_name)<=180),
 mime_type text NOT NULL CHECK(length(mime_type)<=120),
 expected_sha256 text NOT NULL CHECK(length(expected_sha256)<=100),
 imported_item_id uuid UNIQUE REFERENCES erp_private.incoming_items,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE erp_private.social_attachment_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.social_attachment_jobs FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.social_attachment_jobs FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT(message_id,account_id,file_name,mime_type,imported_item_id,created_at) ON erp_private.social_attachment_jobs TO erp_api;
CREATE POLICY social_attachment_read ON erp_private.social_attachment_jobs FOR SELECT TO erp_api USING(
 erp_private.incoming_my_rank()>=2 AND erp_private.social_account_allowed(account_id,false)
 AND NOT EXISTS(select 1 from erp_private.staff_area_restrictions x where x.staff_id=(erp_private.actor()).staff_id and x.area_code='communications')
 AND NOT EXISTS(select 1 from erp_private.staff_right_restrictions x where x.staff_id=(erp_private.actor()).staff_id and x.right_code='social.view')
);
CREATE INDEX social_attachment_pending ON erp_private.social_attachment_jobs(created_at,message_id) WHERE imported_item_id IS NULL;
-- Restrict initial import to an explicitly linked client belonging only to the
-- receiving firm. Shared/unlinked clients require manual review rather than
-- implicitly disclosing a firm's attachment to a second firm's reviewers.
CREATE FUNCTION erp_private.social_attachment_for_import(p_message uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j erp_private.social_attachment_jobs; a erp_private.social_accounts; c erp_private.social_conversations; m erp_private.social_messages;
BEGIN
 IF erp_private.incoming_my_rank()<2 OR EXISTS(select 1 from erp_private.staff_area_restrictions x where x.staff_id=(erp_private.actor()).staff_id and x.area_code in ('communications','documents')) OR EXISTS(select 1 from erp_private.staff_right_restrictions x where x.staff_id=(erp_private.actor()).staff_id and x.right_code='social.view') THEN RAISE EXCEPTION 'A Manager or Partner must retrieve an unclassified WhatsApp file.' USING ERRCODE='42501'; END IF;
 SELECT * INTO j FROM erp_private.social_attachment_jobs WHERE message_id=p_message FOR UPDATE;
 IF NOT FOUND OR NOT erp_private.social_account_allowed(j.account_id,false) THEN RAISE EXCEPTION 'This attachment is unavailable.' USING ERRCODE='42501'; END IF;
 IF j.imported_item_id IS NOT NULL THEN RETURN jsonb_build_object('imported_item_id',j.imported_item_id); END IF;
 SELECT * INTO m FROM erp_private.social_messages WHERE message_id=j.message_id AND direction='Inbound';
 SELECT * INTO c FROM erp_private.social_conversations WHERE conversation_id=m.conversation_id AND account_id=j.account_id;
 SELECT * INTO a FROM erp_private.social_accounts WHERE account_id=j.account_id AND is_active AND channel='WhatsApp';
 IF a.account_id IS NULL OR c.firm_id IS DISTINCT FROM a.firm_id OR c.client_id IS NULL
  OR NOT erp_private.client_allowed(c.client_id) OR NOT erp_private.comm_external_allowed(c.client_id)
  OR NOT EXISTS(select 1 from erp_private.client_firm_links l where l.client_id=c.client_id and l.firm_id=a.firm_id and l.deleted_at is null)
  OR EXISTS(select 1 from erp_private.client_firm_links l where l.client_id=c.client_id and l.firm_id<>a.firm_id and l.deleted_at is null) THEN
  RAISE EXCEPTION 'Confirm the client and receiving firm first. Shared or unlinked clients require manual handling.' USING ERRCODE='42501';
 END IF;
 RETURN jsonb_build_object('media_id',j.media_id,'file_name',j.file_name,'mime_type',j.mime_type,'expected_sha256',j.expected_sha256,
  'client_id',c.client_id,'firm_id',a.firm_id,'external_id',a.external_id,'contact_id',c.contact_id,'contact_name',c.contact_name,
  'received_at',m.sent_at,'body',m.body,'kind',m.kind,'token_nonce',a.token_nonce,'token_ciphertext',a.token_ciphertext,'token_key_version',a.token_key_version);
END $$;
REVOKE ALL ON FUNCTION erp_private.social_attachment_for_import(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.social_attachment_for_import(uuid) TO erp_api;

CREATE FUNCTION erp_private.social_attachment_finish(p_message uuid,p_item uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j erp_private.social_attachment_jobs;
BEGIN
 SELECT * INTO j FROM erp_private.social_attachment_jobs WHERE message_id=p_message FOR UPDATE;
 IF NOT FOUND OR erp_private.incoming_my_rank()<2 OR EXISTS(select 1 from erp_private.staff_area_restrictions x where x.staff_id=(erp_private.actor()).staff_id and x.area_code in ('communications','documents')) OR EXISTS(select 1 from erp_private.staff_right_restrictions x where x.staff_id=(erp_private.actor()).staff_id and x.right_code='social.view') OR NOT erp_private.social_account_allowed(j.account_id,false) OR j.imported_item_id IS NOT NULL THEN
  RAISE EXCEPTION 'This attachment is unavailable or already retrieved.' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(select 1 from erp_private.incoming_items i join erp_private.social_messages m on m.message_id=j.message_id
  join erp_private.social_conversations c on c.conversation_id=m.conversation_id and c.account_id=j.account_id
  where i.item_id=p_item and i.source_type='WhatsApp' and i.client_id=c.client_id and i.logged_by=(erp_private.actor()).staff_id
   and i.confidentiality='Restricted' and i.status in ('Received','Needs Review') and i.deleted_at is null) THEN
  RAISE EXCEPTION 'An authorised restricted Incoming Review record is required.' USING ERRCODE='42501'; END IF;
 UPDATE erp_private.social_attachment_jobs SET imported_item_id=p_item WHERE message_id=p_message;
END $$;
REVOKE ALL ON FUNCTION erp_private.social_attachment_finish(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.social_attachment_finish(uuid,uuid) TO erp_api;

-- A retrieved attachment cannot be reassigned to another client or filed by a
-- different receiving firm. Ordinary manually logged incoming items are unchanged.
CREATE FUNCTION erp_private.social_attachment_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE source_firm uuid;
BEGIN
 SELECT a.firm_id INTO source_firm FROM erp_private.social_attachment_jobs j
 JOIN erp_private.social_accounts a USING(account_id) WHERE j.imported_item_id=OLD.item_id;
 IF source_firm IS NOT NULL AND (NEW.client_id IS DISTINCT FROM OLD.client_id
  OR (NEW.handling_firm_id IS NOT NULL AND NEW.handling_firm_id<>source_firm)) THEN
  RAISE EXCEPTION 'The WhatsApp receiving client and firm cannot be changed by filing.' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.social_attachment_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER social_attachment_guard BEFORE UPDATE ON erp_private.incoming_items FOR EACH ROW EXECUTE FUNCTION erp_private.social_attachment_guard();
