-- Official letters, phases 6 to 9 of the approved correspondence design (29 Dec 2026).
--  6. Nexus can send an issued letter by email, or make a restricted link with an access code and an end date.
--  7. Nexus can send it by WhatsApp, once every line of the firm's WhatsApp checklist is recorded. A STOP message is an opt-out for all firms.
--  8. How the letter was signed is kept with the stored PDF (letter_files.checks), so nothing changes here.
--  9. Reminders for follow-ups, letters issued but not sent, failed sending and links nobody opened.
-- Both channels start switched off for every firm. The rules are enforced by the triggers below.

CREATE TABLE erp_private.letter_channels(
 firm_id uuid PRIMARY KEY REFERENCES erp_private.firms,
 email_on boolean NOT NULL DEFAULT false,
 email_from text CHECK(email_from IS NULL OR email_from ~ '^[^[:space:]<>,@]+@[^[:space:]<>,@]+\.[^[:space:]<>,@]+$'),
 email_reply_to text CHECK(email_reply_to IS NULL OR email_reply_to ~ '^[^[:space:]<>,@]+@[^[:space:]<>,@]+\.[^[:space:]<>,@]+$'),
 whatsapp_on boolean NOT NULL DEFAULT false,
 whatsapp_account_id uuid REFERENCES erp_private.social_accounts,
 help_phone text CHECK(help_phone IS NULL OR help_phone ~ '^\+?[0-9 ()-]{7,30}$'),
 document_template text CHECK(document_template IS NULL OR document_template ~ '^[a-z0-9_]+$' AND length(document_template)<=512),
 link_template text CHECK(link_template IS NULL OR link_template ~ '^[a-z0-9_]+$' AND length(link_template)<=512),
 template_language text CHECK(template_language IS NULL OR template_language ~ '^[a-z]{2,3}(_[A-Z]{2})?$'),
 templates_approved_on date,
 template_purpose text CHECK(length(template_purpose)<=300),
 updated_by uuid NOT NULL REFERENCES erp_private.staff_members,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1,
 CHECK(NOT email_on OR (email_from IS NOT NULL AND email_reply_to IS NOT NULL)),
 CONSTRAINT letter_channels_whatsapp_checklist CHECK(NOT whatsapp_on OR (whatsapp_account_id IS NOT NULL AND help_phone IS NOT NULL AND document_template IS NOT NULL AND link_template IS NOT NULL
  AND template_language IS NOT NULL AND templates_approved_on IS NOT NULL AND length(btrim(coalesce(template_purpose,'')))>=5))
);
CREATE INDEX letter_channels_account_idx ON erp_private.letter_channels(whatsapp_account_id) WHERE whatsapp_account_id IS NOT NULL;
CREATE INDEX letter_channels_updated_by_idx ON erp_private.letter_channels(updated_by);

-- A restricted link. Neither the link nor the access code is stored: only fingerprints of them.
CREATE TABLE erp_private.letter_links(
 link_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 letter_id uuid NOT NULL REFERENCES erp_private.letters,
 token_hash text NOT NULL UNIQUE CHECK(token_hash ~ '^[0-9a-f]{64}$'),
 code_hash text NOT NULL CHECK(code_hash ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz NOT NULL,
 wrong_codes integer NOT NULL DEFAULT 0,
 opens integer NOT NULL DEFAULT 0,last_opened_at timestamptz,acknowledged_at timestamptz,
 created_by uuid NOT NULL REFERENCES erp_private.staff_members,
 closed_by uuid REFERENCES erp_private.staff_members,closed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1,
 CHECK(expires_at>created_at AND expires_at<=created_at+interval '31 days'),
 CHECK((closed_at IS NULL)=(closed_by IS NULL))
);
CREATE INDEX letter_links_letter_idx ON erp_private.letter_links(letter_id);
CREATE INDEX letter_links_created_by_idx ON erp_private.letter_links(created_by);
CREATE TABLE erp_private.letter_link_events(
 event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 link_id uuid NOT NULL REFERENCES erp_private.letter_links,
 letter_id uuid NOT NULL REFERENCES erp_private.letters,
 result text NOT NULL CHECK(result IN('Opened','Acknowledged','Wrong code','Refused')),
 visitor_hash text NOT NULL CHECK(visitor_hash ~ '^[0-9a-f]{64}$'),
 at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX letter_link_events_link_idx ON erp_private.letter_link_events(link_id,at DESC);
CREATE INDEX letter_link_events_letter_idx ON erp_private.letter_link_events(letter_id);

ALTER TABLE erp_private.letter_dispatches
 ADD COLUMN sent_with text NOT NULL DEFAULT 'Staff' CHECK(sent_with IN('Staff','Nexus')),
 ADD COLUMN link_id uuid REFERENCES erp_private.letter_links,
 ADD COLUMN claimed_at timestamptz,ADD COLUMN finished_at timestamptz,
 ADD COLUMN provider_id text CHECK(length(provider_id)<=300),
 ADD COLUMN problem text CHECK(length(problem)<=300);
ALTER TABLE erp_private.letter_dispatches DROP CONSTRAINT letter_dispatches_status_check;
ALTER TABLE erp_private.letter_dispatches ADD CONSTRAINT letter_dispatches_status_check CHECK(status IN('Awaiting dispatch','Queued','Accepted','Sent','Delivered','Read','Acknowledged','Failed','Unknown'));
CREATE UNIQUE INDEX letter_dispatches_provider_idx ON erp_private.letter_dispatches(provider_id) WHERE provider_id IS NOT NULL;
CREATE INDEX letter_dispatches_link_idx ON erp_private.letter_dispatches(link_id) WHERE link_id IS NOT NULL;

-- A person known only by a WhatsApp username has an ID such as KE.1349 instead of a number. An opt-out can be recorded by the server itself.
ALTER TABLE erp_private.whatsapp_consents DROP CONSTRAINT whatsapp_consents_phone_digits_check;
ALTER TABLE erp_private.whatsapp_consents ADD CONSTRAINT whatsapp_consents_phone_digits_check CHECK(phone_digits ~ '^([1-9][0-9]{7,14}|[A-Z]{2}\.(ENT\.)?[A-Za-z0-9]{1,128})$');
ALTER TABLE erp_private.whatsapp_consents ALTER COLUMN recorded_by DROP NOT NULL;
ALTER TABLE erp_private.whatsapp_consents ADD CONSTRAINT whatsapp_consents_recorder CHECK(recorded_by IS NOT NULL OR kind='Opt-out');

CREATE FUNCTION erp_private.whatsapp_recipient(p_text text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
 SELECT CASE WHEN btrim(p_text) ~ '^[A-Z]{2}\.(ENT\.)?[A-Za-z0-9]{1,128}$' THEN btrim(p_text)
  WHEN regexp_replace(p_text,'[^0-9]','','g') ~ '^0[17][0-9]{8}$' THEN '254'||substr(regexp_replace(p_text,'[^0-9]','','g'),2)
  ELSE regexp_replace(coalesce(p_text,''),'[^0-9]','','g') END
$$;

CREATE FUNCTION erp_private.letter_channel_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF (erp_private.actor()).category_code IS DISTINCT FROM 'PARTNER' OR NEW.updated_by IS DISTINCT FROM (erp_private.actor()).staff_id THEN RAISE EXCEPTION 'Only a Partner changes how letters are sent.' USING ERRCODE='42501'; END IF;
 IF TG_OP='UPDATE' AND NEW.firm_id<>OLD.firm_id THEN RAISE EXCEPTION 'These settings belong to one firm.' USING ERRCODE='23514'; END IF;
 IF NEW.whatsapp_account_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.social_accounts a WHERE a.account_id=NEW.whatsapp_account_id AND a.firm_id=NEW.firm_id AND a.channel='WhatsApp') THEN
  RAISE EXCEPTION 'Choose a WhatsApp account of the same firm.' USING ERRCODE='23514'; END IF;
 IF NEW.templates_approved_on>(now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'The approval date of the templates cannot be in the future.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

CREATE FUNCTION erp_private.letter_link_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE l erp_private.letters;me uuid:=(erp_private.actor()).staff_id;
BEGIN
 SELECT * INTO l FROM erp_private.letters WHERE letter_id=NEW.letter_id;
 IF TG_OP='INSERT' THEN
  IF l.status IS DISTINCT FROM 'Issued' THEN RAISE EXCEPTION 'Only a letter that is issued and current can be sent.' USING ERRCODE='23514'; END IF;
  IF NOT (erp_private.letter_may_send(l.firm_id,'Email') OR erp_private.letter_may_send(l.firm_id,'WhatsApp') OR erp_private.letter_may_send(l.firm_id,'Client portal')) THEN RAISE EXCEPTION 'You are not authorised to send letters for this firm. A Partner can allow it.' USING ERRCODE='42501'; END IF;
  IF NEW.wrong_codes<>0 OR NEW.opens<>0 OR NEW.last_opened_at IS NOT NULL OR NEW.acknowledged_at IS NOT NULL OR NEW.closed_at IS NOT NULL THEN RAISE EXCEPTION 'A link starts unopened.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 -- Staff can only close a link. Openings are recorded by the server, which acts for nobody.
 IF me IS NOT NULL AND ((to_jsonb(NEW)-ARRAY['closed_by','closed_at','updated_at','revision']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['closed_by','closed_at','updated_at','revision']) OR OLD.closed_at IS NOT NULL OR NEW.closed_by IS DISTINCT FROM me) THEN
  RAISE EXCEPTION 'A link can only be closed. Make a new one for any change.' USING ERRCODE='23514'; END IF;
 IF me IS NULL AND (to_jsonb(NEW)-ARRAY['wrong_codes','opens','last_opened_at','acknowledged_at','updated_at','revision']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['wrong_codes','opens','last_opened_at','acknowledged_at','updated_at','revision']) THEN
  RAISE EXCEPTION 'A link does not change after it is made.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION erp_private.letter_dispatch_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE l erp_private.letters;c erp_private.letter_channels;me uuid:=(erp_private.actor()).staff_id;
 staff_may text[]:=ARRAY['status','evidence','updated_at','revision'];server_may text[]:=ARRAY['status','evidence','claimed_at','finished_at','provider_id','problem','updated_at','revision'];
BEGIN
 SELECT * INTO l FROM erp_private.letters WHERE letter_id=NEW.letter_id FOR SHARE;
 IF TG_OP='INSERT' THEN
  IF l.status IS DISTINCT FROM 'Issued' THEN RAISE EXCEPTION 'Only a letter that is issued and current can be sent.' USING ERRCODE='23514'; END IF;
  IF NOT erp_private.letter_may_send(l.firm_id,NEW.channel) THEN RAISE EXCEPTION 'You are not authorised to send letters by this channel for this firm. A Partner can allow it.' USING ERRCODE='42501'; END IF;
  IF NEW.channel='WhatsApp' AND erp_private.whatsapp_opt_in_state(erp_private.whatsapp_recipient(NEW.destination),l.firm_id) IS DISTINCT FROM 'Opted in' THEN
   RAISE EXCEPTION 'This person has no current WhatsApp opt-in for this firm. Record the opt-in first, or use another channel.' USING ERRCODE='23514'; END IF;
  IF NEW.sent_on<(l.issued_at AT TIME ZONE 'Africa/Nairobi')::date OR NEW.sent_on>(now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'The sending date is between the day of issue and today.' USING ERRCODE='23514'; END IF;
  IF NEW.claimed_at IS NOT NULL OR NEW.finished_at IS NOT NULL OR NEW.provider_id IS NOT NULL OR NEW.problem IS NOT NULL THEN RAISE EXCEPTION 'The result of sending is recorded by the server.' USING ERRCODE='23514'; END IF;
  IF NEW.link_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.letter_links k WHERE k.link_id=NEW.link_id AND k.letter_id=NEW.letter_id AND k.closed_at IS NULL AND k.expires_at>now()) THEN
   RAISE EXCEPTION 'The restricted link belongs to another letter or has ended.' USING ERRCODE='23514'; END IF;
  IF NEW.sent_with='Staff' THEN
   IF NEW.status NOT IN('Sent','Awaiting dispatch') OR (NEW.status='Awaiting dispatch')<>(NEW.link_id IS NOT NULL) THEN RAISE EXCEPTION 'Record what was sent first, then its delivery.' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
  SELECT * INTO c FROM erp_private.letter_channels WHERE firm_id=l.firm_id;
  IF NEW.status<>'Queued' OR NOT coalesce((NEW.channel='Email' AND c.email_on) OR (NEW.channel='WhatsApp' AND c.whatsapp_on),false) THEN RAISE EXCEPTION 'Sending from Nexus by this channel is switched off for this firm. A Partner switches it on.' USING ERRCODE='23514'; END IF;
  IF l.confidentiality<>'Routine' AND NEW.link_id IS NULL THEN RAISE EXCEPTION 'A sensitive or legal letter is sent as a restricted link, not as an attachment.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF me IS NULL THEN
  IF OLD.sent_with<>'Nexus' AND OLD.link_id IS NULL OR (to_jsonb(NEW)-server_may) IS DISTINCT FROM (to_jsonb(OLD)-server_may) THEN RAISE EXCEPTION 'Only the delivery status and its evidence change after sending.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF (to_jsonb(NEW)-staff_may) IS DISTINCT FROM (to_jsonb(OLD)-staff_may) THEN
  RAISE EXCEPTION 'Only the delivery status and its evidence change after sending.' USING ERRCODE='23514'; END IF;
 IF NOT erp_private.letter_may_send(l.firm_id,OLD.channel) THEN RAISE EXCEPTION 'You are not authorised to update sending by this channel.' USING ERRCODE='42501'; END IF;
 IF OLD.status='Queued' AND OLD.created_at>now()-interval '10 minutes' THEN RAISE EXCEPTION 'Nexus is still sending this letter. Wait for the result.' USING ERRCODE='23514'; END IF;
 IF NEW.status IN('Awaiting dispatch','Queued','Accepted') AND NEW.status<>OLD.status THEN RAISE EXCEPTION 'That status is set by the server only.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

-- The server's own steps. None of these can be called by a staff request --------------------------------------------------------------
-- Hands a queued letter out exactly once, with what is needed to send it.
CREATE FUNCTION erp_private.letter_send_claim(p_dispatch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE d erp_private.letter_dispatches;l erp_private.letters;c erp_private.letter_channels;a erp_private.social_accounts;f erp_private.letter_files;
BEGIN
 UPDATE erp_private.letter_dispatches x SET claimed_at=now() WHERE x.dispatch_id=p_dispatch AND x.sent_with='Nexus' AND x.status='Queued' AND x.claimed_at IS NULL RETURNING * INTO d;
 IF d.dispatch_id IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO l FROM erp_private.letters WHERE letter_id=d.letter_id;SELECT * INTO f FROM erp_private.letter_files WHERE file_id=l.final_file_id;SELECT * INTO c FROM erp_private.letter_channels WHERE firm_id=l.firm_id;
 IF d.channel='WhatsApp' THEN SELECT * INTO a FROM erp_private.social_accounts WHERE account_id=c.whatsapp_account_id AND is_active; END IF;
 RETURN jsonb_build_object('dispatch_id',d.dispatch_id,'channel',d.channel,'destination',d.destination,'reference',l.reference,'version',l.version,'firm_id',l.firm_id,'firm_name',l.issued_details->>'firm_name',
  'recipient',coalesce(l.recipient_person,l.recipient_name),'object_key',f.object_key,'sha256',l.issued_sha256,'as_link',d.link_id IS NOT NULL,'expires_at',(SELECT k.expires_at FROM erp_private.letter_links k WHERE k.link_id=d.link_id),
  'email_from',c.email_from,'email_reply_to',c.email_reply_to,'help_phone',coalesce(c.help_phone,l.issued_details->>'firm_phone'),'document_template',c.document_template,'link_template',c.link_template,'template_language',c.template_language,
  'external_id',a.external_id,'token_nonce',a.token_nonce,'token_ciphertext',a.token_ciphertext,'token_key_version',a.token_key_version,
  'window_open',EXISTS(SELECT 1 FROM erp_private.social_conversations v WHERE v.account_id=a.account_id AND v.contact_id=d.destination AND v.last_inbound_at>now()-interval '23 hours 55 minutes'));
END $$;
CREATE FUNCTION erp_private.letter_tell(p_letter uuid,p_staff uuid,p_text text,p_key text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $$
 INSERT INTO erp_private.notifications(recipient_id,message,event_key)
 SELECT s.staff_id,'Letter '||l.reference||' '||p_text||' Open Communications, Letters.','letter:'||l.letter_id::text||':'||p_key||':'||s.staff_id::text
 FROM erp_private.letters l JOIN erp_private.staff_members s ON s.staff_id=p_staff AND s.access_status='Active' AND s.deleted_at IS NULL WHERE l.letter_id=p_letter ON CONFLICT DO NOTHING
$$;
CREATE FUNCTION erp_private.letter_send_result(p_dispatch uuid,p_status text,p_provider text,p_problem text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE d erp_private.letter_dispatches;
BEGIN
 IF p_status NOT IN('Accepted','Sent','Failed','Unknown') THEN RAISE EXCEPTION 'Unknown result.' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.letter_dispatches SET status=p_status,provider_id=left(p_provider,300),problem=left(p_problem,300),finished_at=now() WHERE dispatch_id=p_dispatch AND status='Queued' AND claimed_at IS NOT NULL RETURNING * INTO d;
 IF d.status IN('Failed','Unknown') THEN PERFORM erp_private.letter_tell(d.letter_id,d.sent_by,CASE d.status WHEN 'Failed' THEN 'was not sent.' ELSE 'may not have been sent. Check with the recipient before you send it again.' END,'send:'||d.dispatch_id::text); END IF;
END $$;
-- WhatsApp's own receipts. A status only moves forward, and an unknown message ID changes nothing.
CREATE FUNCTION erp_private.letter_receipt(p_provider text,p_status text,p_problem text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE d erp_private.letter_dispatches;steps text[]:=ARRAY['Queued','Accepted','Sent','Delivered','Read','Acknowledged'];
BEGIN
 UPDATE erp_private.letter_dispatches SET status=p_status,problem=CASE WHEN p_status='Failed' THEN left(coalesce(p_problem,'WhatsApp could not deliver it.'),300) END,
  evidence=CASE WHEN p_status IN('Delivered','Read') THEN 'WhatsApp receipt: '||lower(p_status)||', '||to_char(now() AT TIME ZONE 'Africa/Nairobi','DD Mon YYYY HH24:MI')||' EAT' ELSE evidence END
 WHERE provider_id=p_provider AND sent_with='Nexus' AND channel='WhatsApp' AND ((p_status='Failed' AND status IN('Accepted','Sent')) OR (p_status IN('Sent','Delivered','Read') AND array_position(steps,status)<array_position(steps,p_status))) RETURNING * INTO d;
 IF d.status='Failed' THEN PERFORM erp_private.letter_tell(d.letter_id,d.sent_by,'was not delivered.','send:'||d.dispatch_id::text); END IF;
END $$;
-- The public side of a restricted link. Until the code is right, the answer says nothing about the letter.
CREATE FUNCTION erp_private.letter_link_open(p_token text,p_code text,p_visitor text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE k erp_private.letter_links;l erp_private.letters;f erp_private.letter_files;r text;
BEGIN
 SELECT * INTO k FROM erp_private.letter_links WHERE token_hash=p_token FOR UPDATE;
 IF k.link_id IS NULL THEN RETURN jsonb_build_object('state','Unavailable'); END IF;
 SELECT * INTO l FROM erp_private.letters WHERE letter_id=k.letter_id;
 r:=CASE WHEN k.closed_at IS NOT NULL OR k.expires_at<=now() OR k.wrong_codes>=5 THEN 'Unavailable' WHEN k.code_hash IS DISTINCT FROM p_code THEN 'Wrong code' WHEN l.status<>'Issued' THEN 'Not current' ELSE 'Open' END;
 IF r='Wrong code' THEN UPDATE erp_private.letter_links SET wrong_codes=wrong_codes+1 WHERE link_id=k.link_id; END IF;
 IF r<>'Open' THEN
  INSERT INTO erp_private.letter_link_events(link_id,letter_id,result,visitor_hash) VALUES(k.link_id,k.letter_id,CASE r WHEN 'Wrong code' THEN r ELSE 'Refused' END,p_visitor);
  IF r='Wrong code' AND k.wrong_codes=4 THEN PERFORM erp_private.letter_tell(k.letter_id,k.created_by,'has a restricted link that closed after five wrong codes.','link-locked:'||k.link_id::text);RETURN jsonb_build_object('state','Unavailable'); END IF;
  RETURN jsonb_build_object('state',r);
 END IF;
 IF k.wrong_codes>0 THEN UPDATE erp_private.letter_links SET wrong_codes=0 WHERE link_id=k.link_id; END IF;
 SELECT * INTO f FROM erp_private.letter_files WHERE file_id=l.final_file_id;
 RETURN jsonb_build_object('state','Open','link_id',k.link_id,'object_key',f.object_key,'sha256',l.issued_sha256,'reference',l.reference,'version',l.version,'firm',l.issued_details->>'firm_name','verify_code',l.verify_code);
END $$;
-- Called only after the file was read, matched its fingerprint and is on its way to the person who entered the code.
CREATE FUNCTION erp_private.letter_link_served(p_link uuid,p_visitor text,p_acknowledged boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE k erp_private.letter_links;at_ text:=to_char(now() AT TIME ZONE 'Africa/Nairobi','DD Mon YYYY HH24:MI')||' EAT';
BEGIN
 UPDATE erp_private.letter_links SET opens=opens+CASE WHEN p_acknowledged THEN 0 ELSE 1 END,last_opened_at=CASE WHEN p_acknowledged THEN last_opened_at ELSE now() END,acknowledged_at=CASE WHEN p_acknowledged THEN coalesce(acknowledged_at,now()) ELSE acknowledged_at END WHERE link_id=p_link RETURNING * INTO k;
 INSERT INTO erp_private.letter_link_events(link_id,letter_id,result,visitor_hash) VALUES(k.link_id,k.letter_id,CASE WHEN p_acknowledged THEN 'Acknowledged' ELSE 'Opened' END,p_visitor);
 UPDATE erp_private.letter_dispatches SET status=CASE WHEN p_acknowledged THEN 'Acknowledged' ELSE 'Read' END,problem=NULL,
  evidence=CASE WHEN p_acknowledged THEN 'Receipt confirmed on the restricted link with the access code, ' ELSE 'Opened through the restricted link with the access code, ' END||at_
 WHERE link_id=p_link AND status<>'Queued' AND status<>'Acknowledged' AND (p_acknowledged OR status<>'Read');
END $$;
-- "STOP" from any person to any of the firms' numbers stops WhatsApp from all of them. The same message is recorded once.
CREATE FUNCTION erp_private.whatsapp_stop(p_contact text,p_user text,p_meta_id text,p_at timestamptz) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $$
 INSERT INTO erp_private.whatsapp_consents(phone_digits,kind,method,given_on,evidence)
 SELECT x,'Opt-out','WhatsApp message to the firm',(least(coalesce(p_at,now()),now()) AT TIME ZONE 'Africa/Nairobi')::date,'Message '||left(p_meta_id,300) FROM unnest(ARRAY[p_contact,p_user]) x
 WHERE x ~ '^([1-9][0-9]{7,14}|[A-Z]{2}\.(ENT\.)?[A-Za-z0-9]{1,128})$' AND NOT EXISTS(SELECT 1 FROM erp_private.whatsapp_consents c WHERE c.phone_digits=x AND c.kind='Opt-out' AND c.evidence='Message '||left(p_meta_id,300))
$$;
-- A sending that never got its answer (the server stopped) becomes uncertain. It is never tried again by itself.
CREATE FUNCTION erp_private.letter_send_sweep() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE d record;n integer:=0;
BEGIN
 FOR d IN UPDATE erp_private.letter_dispatches SET status=CASE WHEN claimed_at IS NULL THEN 'Failed' ELSE 'Unknown' END,finished_at=now(),
   problem=CASE WHEN claimed_at IS NULL THEN 'Nexus stopped before it sent this letter. Nothing went out.' ELSE 'Nexus stopped while sending. Check with the recipient before you send it again.' END
  WHERE status='Queued' AND created_at<now()-interval '10 minutes' RETURNING * LOOP
  PERFORM erp_private.letter_tell(d.letter_id,d.sent_by,'may not have been sent. Check its sending record.','send:'||d.dispatch_id::text);n:=n+1;
 END LOOP;RETURN n;
END $$;
-- Who follows an issued letter up: the preparer, or the person who issued it when an Assistant prepared it (Assistants cannot open sent
-- letters by default) or the preparer has left.
CREATE FUNCTION erp_private.letter_owner(p_prepared uuid,p_issued uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT CASE WHEN EXISTS(SELECT 1 FROM erp_private.staff_members s WHERE s.staff_id=p_prepared AND s.category_code IN('PARTNER','MANAGER','SUPERVISOR') AND s.access_status='Active' AND s.deleted_at IS NULL) THEN p_prepared ELSE coalesce(p_issued,p_prepared) END
$$;
-- Reminders on working days. The person following it up hears first; the signatory hears once a follow-up is a week late.
CREATE FUNCTION erp_private.letter_watch(p_today date DEFAULT (now() AT TIME ZONE 'Africa/Nairobi')::date) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE l record;
BEGIN
 FOR l IN SELECT x.*,erp_private.letter_owner(x.prepared_by,x.issued_by) owner_id,(SELECT max(k.expires_at) FROM erp_private.letter_links k WHERE k.letter_id=x.letter_id AND k.opens=0 AND k.closed_at IS NULL AND NOT EXISTS(SELECT 1 FROM erp_private.letter_links o WHERE o.letter_id=x.letter_id AND (o.opens>0 OR o.expires_at>k.expires_at))) unopened
  FROM erp_private.letters x WHERE x.status='Issued' LOOP
  IF l.response_on IS NULL AND l.followup_date<=p_today THEN PERFORM erp_private.letter_tell(l.letter_id,l.owner_id,'is due for follow-up. Record the response, or set a new date.','due:'||l.followup_date::text); END IF;
  IF l.response_on IS NULL AND l.followup_date<=p_today-7 THEN PERFORM erp_private.letter_tell(l.letter_id,l.signatory_id,'has had no response for a week after its follow-up date.','late:'||l.followup_date::text); END IF;
  IF (l.issued_at AT TIME ZONE 'Africa/Nairobi')::date<=p_today-2 AND NOT EXISTS(SELECT 1 FROM erp_private.letter_dispatches d WHERE d.letter_id=l.letter_id AND d.status NOT IN('Failed','Awaiting dispatch')) THEN PERFORM erp_private.letter_tell(l.letter_id,l.owner_id,'was issued but has no sending record.','unsent'); END IF;
  IF l.unopened<=now() THEN PERFORM erp_private.letter_tell(l.letter_id,l.owner_id,'has a restricted link that ended before anyone opened it.','unopened:'||l.unopened::date::text); END IF;
 END LOOP;
END $$;

-- Row security -----------------------------------------------------------------------------------------------------------------------
DO $do$ DECLARE t text;k text;BEGIN
 FOR t,k IN SELECT * FROM (VALUES('letter_channels','firm_id'),('letter_links','link_id'),('letter_link_events','event_id')) v(a,b) LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
  IF t='letter_link_events' THEN EXECUTE format('CREATE TRIGGER immutable BEFORE UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_audit_change()',t);
  ELSE EXECUTE format('CREATE TRIGGER update_revision BEFORE UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.touch_revision()',t); END IF;
 END LOOP;
END $do$;
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.letter_channels FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('firm_id');
CREATE TRIGGER letter_channel_guard BEFORE INSERT OR UPDATE ON erp_private.letter_channels FOR EACH ROW EXECUTE FUNCTION erp_private.letter_channel_guard();
CREATE TRIGGER letter_link_guard BEFORE INSERT OR UPDATE ON erp_private.letter_links FOR EACH ROW EXECUTE FUNCTION erp_private.letter_link_guard();
GRANT SELECT,INSERT,UPDATE ON erp_private.letter_channels TO erp_api;
-- The fingerprints of the link and its code are never readable by a staff request.
GRANT SELECT(link_id,letter_id,expires_at,wrong_codes,opens,last_opened_at,acknowledged_at,created_by,closed_by,closed_at,created_at,revision),INSERT(letter_id,token_hash,code_hash,expires_at,created_by),UPDATE(closed_by,closed_at) ON erp_private.letter_links TO erp_api;
GRANT SELECT(link_id,letter_id,result,at) ON erp_private.letter_link_events TO erp_api;
CREATE POLICY letter_channels_read ON erp_private.letter_channels FOR SELECT TO erp_api USING(erp_private.firm_allowed(firm_id) AND (erp_private.actor()).category_code NOT IN('INTERN','ADMIN'));
CREATE POLICY letter_channels_add ON erp_private.letter_channels FOR INSERT TO erp_api WITH CHECK((erp_private.actor()).category_code='PARTNER' AND erp_private.firm_allowed(firm_id));
CREATE POLICY letter_channels_update ON erp_private.letter_channels FOR UPDATE TO erp_api USING((erp_private.actor()).category_code='PARTNER' AND erp_private.firm_allowed(firm_id));
CREATE POLICY letter_links_read ON erp_private.letter_links FOR SELECT TO erp_api USING(EXISTS(SELECT 1 FROM erp_private.letters l WHERE l.letter_id=letter_links.letter_id));
CREATE POLICY letter_links_add ON erp_private.letter_links FOR INSERT TO erp_api WITH CHECK(created_by=(erp_private.actor()).staff_id AND EXISTS(SELECT 1 FROM erp_private.letters l WHERE l.letter_id=letter_links.letter_id));
CREATE POLICY letter_links_update ON erp_private.letter_links FOR UPDATE TO erp_api USING(EXISTS(SELECT 1 FROM erp_private.letters l WHERE l.letter_id=letter_links.letter_id));
CREATE POLICY letter_link_events_read ON erp_private.letter_link_events FOR SELECT TO erp_api USING(EXISTS(SELECT 1 FROM erp_private.letters l WHERE l.letter_id=letter_link_events.letter_id));

REVOKE ALL ON FUNCTION erp_private.whatsapp_recipient(text),erp_private.letter_channel_guard(),erp_private.letter_link_guard(),erp_private.letter_send_claim(uuid),erp_private.letter_tell(uuid,uuid,text,text),erp_private.letter_send_result(uuid,text,text,text),
 erp_private.letter_receipt(text,text,text),erp_private.letter_link_open(text,text,text),erp_private.letter_link_served(uuid,text,boolean),erp_private.whatsapp_stop(text,text,text,timestamptz),erp_private.letter_send_sweep(),erp_private.letter_owner(uuid,uuid),erp_private.letter_watch(date) FROM PUBLIC,anon,authenticated,service_role,erp_api;
GRANT EXECUTE ON FUNCTION erp_private.whatsapp_recipient(text),erp_private.letter_owner(uuid,uuid),erp_private.letter_channel_guard(),erp_private.letter_link_guard() TO erp_api;
SELECT cron.schedule('pcl-letter-send-sweep','*/10 * * * *','select erp_private.letter_send_sweep();');
SELECT cron.schedule('pcl-letter-watch','20 5 * * 1-5','select erp_private.letter_watch();');
