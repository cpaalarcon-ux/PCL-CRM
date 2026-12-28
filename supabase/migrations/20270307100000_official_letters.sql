-- Official letters, phases 1 to 5 of the approved correspondence design (28 Dec 2026).
--  1. A register of outgoing letters with its own number per firm and year (ACPA/COR/2026/00001). A letter may have no client.
--  2. A directory of third-party contacts, kept per firm, with purpose, lawful basis, notice and accuracy date; WhatsApp opt-in and opt-out.
--  3. A public check of a letter by a long random code. It never returns the recipient's name or the subject.
--  4. The final signed PDF is stored, hashed and locked; the evidence certificate is prepared at issue.
--  5. A review step (the reviewer is neither the preparer nor the signatory) and named permissions per person and firm.
-- The rules that matter are enforced by the triggers below, so no screen or action can go round them.

CREATE TABLE erp_private.letter_directory(
 directory_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 firm_id uuid NOT NULL REFERENCES erp_private.firms,
 category text NOT NULL CHECK(category IN('Government or regulator','Bank','Legal practitioner','Supplier or customer','Professional adviser','Other')),
 organisation text NOT NULL CHECK(length(btrim(organisation)) BETWEEN 2 AND 200),
 contact_name text CHECK(length(contact_name)<=160),
 designation text CHECK(length(designation)<=120),
 postal_address text CHECK(length(postal_address)<=300),
 email text CHECK(email IS NULL OR email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
 phone text CHECK(phone IS NULL OR phone ~ '^\+?[0-9 ()-]{7,30}$'),
 client_id uuid REFERENCES erp_private.clients,
 source text NOT NULL CHECK(length(btrim(source)) BETWEEN 3 AND 300),
 reuse_purpose text NOT NULL CHECK(length(btrim(reuse_purpose)) BETWEEN 5 AND 500),
 lawful_basis text NOT NULL CHECK(lawful_basis IN('Consent','Contract','Legal obligation','Vital interests','Public interest task','Public authority task','Legitimate interests','Historical, statistical or research purpose')),
 notice_given text NOT NULL CHECK(length(btrim(notice_given)) BETWEEN 5 AND 500),
 notice_on date NOT NULL,
 verified_on date NOT NULL,
 next_check_on date NOT NULL,
 status text NOT NULL DEFAULT 'Active' CHECK(status IN('Active','Archived')),
 created_by uuid NOT NULL REFERENCES erp_private.staff_members,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1,
 CHECK(next_check_on>verified_on)
);
CREATE INDEX letter_directory_firm_idx ON erp_private.letter_directory(firm_id,status);
CREATE INDEX letter_directory_client_idx ON erp_private.letter_directory(client_id) WHERE client_id IS NOT NULL;
CREATE INDEX letter_directory_created_by_idx ON erp_private.letter_directory(created_by);

CREATE TABLE erp_private.letters(
 letter_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 request_id uuid NOT NULL UNIQUE,
 reference text NOT NULL,
 version integer NOT NULL DEFAULT 1 CHECK(version BETWEEN 1 AND 999),
 replaces_id uuid REFERENCES erp_private.letters,
 superseded_by uuid REFERENCES erp_private.letters,
 -- Printed in the QR. Separate from every staff reference, and long enough that it cannot be guessed.
 verify_code text NOT NULL UNIQUE DEFAULT substr(replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),1,48) CHECK(verify_code ~ '^[0-9a-f]{48}$'),
 firm_id uuid NOT NULL REFERENCES erp_private.firms,
 recipient_kind text NOT NULL CHECK(recipient_kind IN('Client','Third party for a client','Third party for the firm')),
 client_id uuid,project_id uuid,
 contact_id uuid REFERENCES erp_private.client_contacts,
 directory_id uuid REFERENCES erp_private.letter_directory,
 recipient_category text,
 recipient_name text NOT NULL CHECK(length(btrim(recipient_name)) BETWEEN 2 AND 200),
 recipient_person text CHECK(length(recipient_person)<=160),
 recipient_designation text CHECK(length(recipient_designation)<=120),
 recipient_address text CHECK(length(recipient_address)<=300),
 recipient_email text CHECK(length(recipient_email)<=200),
 recipient_phone text CHECK(length(recipient_phone)<=40),
 recipient_checked_on date,
 recipient_check_note text CHECK(length(recipient_check_note)<=300),
 external_reference text CHECK(length(external_reference)<=120),
 previous_reference text CHECK(length(previous_reference)<=120),
 subject text NOT NULL CHECK(length(btrim(subject)) BETWEEN 1 AND 200),
 purpose text NOT NULL CHECK(length(btrim(purpose)) BETWEEN 1 AND 1000),
 body text CHECK(length(body)<=8000),
 confidentiality text NOT NULL DEFAULT 'Routine' CHECK(confidentiality IN('Routine','Sensitive','Legal')),
 letter_date date NOT NULL,
 followup_date date,response_on date,response_note text CHECK(length(response_note)<=500),
 signatory_id uuid NOT NULL REFERENCES erp_private.staff_members,
 prepared_by uuid NOT NULL REFERENCES erp_private.staff_members,
 status text NOT NULL DEFAULT 'Draft' CHECK(status IN('Draft','In review','Reviewed','Issued','Superseded','Revoked','Cancelled')),
 reviewer_id uuid REFERENCES erp_private.staff_members,
 submitted_at timestamptz,
 reviewed_by uuid REFERENCES erp_private.staff_members,reviewed_at timestamptz,
 review_waived_reason text CHECK(length(review_waived_reason)<=1000),
 return_note text CHECK(length(return_note)<=1000),
 final_file_id uuid,
 signed_on date,
 issued_at timestamptz,issued_by uuid REFERENCES erp_private.staff_members,
 issued_sha256 text CHECK(issued_sha256 IS NULL OR issued_sha256 ~ '^[0-9a-f]{64}$'),
 issued_details jsonb,certificate jsonb,
 retention_until date,legal_hold boolean NOT NULL DEFAULT false,legal_hold_reason text CHECK(length(legal_hold_reason)<=500),
 closed_by uuid REFERENCES erp_private.staff_members,closed_at timestamptz,closed_reason text CHECK(length(closed_reason)<=1000),
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1,
 UNIQUE(reference,version),
 FOREIGN KEY(client_id,firm_id) REFERENCES erp_private.client_firm_links,
 FOREIGN KEY(project_id,client_id,firm_id) REFERENCES erp_private.projects(project_id,client_id,handling_firm_id),
 CHECK((recipient_kind='Third party for the firm')=(client_id IS NULL)),
 CHECK(project_id IS NULL OR client_id IS NOT NULL),
 CHECK((version=1)=(replaces_id IS NULL)),
 CHECK(contact_id IS NULL OR recipient_kind='Client'),
 CHECK(directory_id IS NULL OR recipient_kind<>'Client'),
 CHECK((issued_at IS NULL)=(issued_by IS NULL) AND (issued_at IS NULL)=(issued_sha256 IS NULL) AND (issued_at IS NULL)=(issued_details IS NULL) AND (issued_at IS NULL)=(certificate IS NULL)),
 CHECK((status IN('Issued','Superseded','Revoked'))=(issued_at IS NOT NULL)),
 CHECK(status NOT IN('Revoked','Cancelled') OR (closed_by IS NOT NULL AND closed_at IS NOT NULL AND length(btrim(closed_reason))>=10)),
 CHECK((status='Superseded')<=(superseded_by IS NOT NULL))
);
CREATE INDEX letters_firm_idx ON erp_private.letters(firm_id,status,letter_date DESC);
CREATE INDEX letters_client_idx ON erp_private.letters(client_id,firm_id);
CREATE INDEX letters_project_idx ON erp_private.letters(project_id) WHERE project_id IS NOT NULL;
CREATE INDEX letters_prepared_idx ON erp_private.letters(prepared_by);
CREATE INDEX letters_signatory_idx ON erp_private.letters(signatory_id);
CREATE INDEX letters_replaces_idx ON erp_private.letters(replaces_id) WHERE replaces_id IS NOT NULL;
CREATE INDEX letters_directory_idx ON erp_private.letters(directory_id) WHERE directory_id IS NOT NULL;

-- Each uploaded final PDF. Rows are never changed; the letter points to the one that counts.
CREATE TABLE erp_private.letter_files(
 file_id uuid PRIMARY KEY,
 letter_id uuid NOT NULL REFERENCES erp_private.letters,
 object_key text NOT NULL UNIQUE,
 file_name text NOT NULL CHECK(length(file_name) BETWEEN 1 AND 200),
 file_size_bytes bigint NOT NULL CHECK(file_size_bytes BETWEEN 5 AND 10485760),
 sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 page_count integer NOT NULL CHECK(page_count>0),
 checks jsonb NOT NULL,
 device text CHECK(length(device)<=400),
 uploaded_by uuid NOT NULL REFERENCES erp_private.staff_members,
 uploaded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX letter_files_letter_idx ON erp_private.letter_files(letter_id);
CREATE INDEX letter_files_uploaded_by_idx ON erp_private.letter_files(uploaded_by);
ALTER TABLE erp_private.letters ADD CONSTRAINT letters_final_file_fk FOREIGN KEY(final_file_id) REFERENCES erp_private.letter_files;
CREATE INDEX letters_final_file_idx ON erp_private.letters(final_file_id) WHERE final_file_id IS NOT NULL;

-- How an issued letter went out. Nexus does not send it yet: staff record what they did and what evidence they hold.
CREATE TABLE erp_private.letter_dispatches(
 dispatch_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 request_id uuid NOT NULL UNIQUE,
 letter_id uuid NOT NULL REFERENCES erp_private.letters,
 channel text NOT NULL CHECK(channel IN('Email','WhatsApp','Client portal','Hand delivery','Courier','Regulatory portal')),
 destination text NOT NULL CHECK(length(btrim(destination)) BETWEEN 3 AND 300),
 sent_on date NOT NULL,
 status text NOT NULL DEFAULT 'Sent' CHECK(status IN('Sent','Delivered','Read','Acknowledged','Failed','Unknown')),
 evidence text CHECK(length(evidence)<=500),
 override_reason text CHECK(length(override_reason)<=500),
 sent_by uuid NOT NULL REFERENCES erp_private.staff_members,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1,
 CHECK(status NOT IN('Delivered','Read','Acknowledged') OR length(btrim(evidence))>=3)
);
CREATE INDEX letter_dispatches_letter_idx ON erp_private.letter_dispatches(letter_id);
CREATE INDEX letter_dispatches_sent_by_idx ON erp_private.letter_dispatches(sent_by);

-- Opt-in names one firm. Opt-out has no firm: it stops every account of every firm.
CREATE TABLE erp_private.whatsapp_consents(
 consent_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 phone_digits text NOT NULL CHECK(phone_digits ~ '^[1-9][0-9]{7,14}$'),
 kind text NOT NULL CHECK(kind IN('Opt-in','Opt-out')),
 firm_id uuid REFERENCES erp_private.firms,
 method text NOT NULL CHECK(length(btrim(method)) BETWEEN 3 AND 200),
 given_on date NOT NULL,
 evidence text NOT NULL CHECK(length(btrim(evidence)) BETWEEN 3 AND 500),
 recorded_by uuid NOT NULL REFERENCES erp_private.staff_members,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((kind='Opt-in')=(firm_id IS NOT NULL))
);
CREATE INDEX whatsapp_consents_phone_idx ON erp_private.whatsapp_consents(phone_digits,recorded_at DESC);
CREATE INDEX whatsapp_consents_firm_idx ON erp_private.whatsapp_consents(firm_id) WHERE firm_id IS NOT NULL;
CREATE INDEX whatsapp_consents_recorded_by_idx ON erp_private.whatsapp_consents(recorded_by);

-- What a named person may do with letters beyond their role. A Partner gives it, for one firm, with an end date if wanted.
CREATE TABLE erp_private.letter_permissions(
 permission_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 staff_id uuid NOT NULL REFERENCES erp_private.staff_members,
 firm_id uuid NOT NULL REFERENCES erp_private.firms,
 permission text NOT NULL CHECK(permission IN('Sign letters','Issue routine letters','Issue sensitive and legal letters','Send by email','Send by WhatsApp','Send by other channels','View letters sent by email','View letters sent by WhatsApp','View letters sent by other channels')),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 5 AND 500),
 expires_on date,
 granted_by uuid NOT NULL REFERENCES erp_private.staff_members,
 granted_at timestamptz NOT NULL DEFAULT now(),
 revoked_by uuid REFERENCES erp_private.staff_members,revoked_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1,
 CHECK((revoked_at IS NULL)=(revoked_by IS NULL))
);
CREATE UNIQUE INDEX letter_permissions_open_once ON erp_private.letter_permissions(staff_id,firm_id,permission) WHERE revoked_at IS NULL;
CREATE INDEX letter_permissions_firm_idx ON erp_private.letter_permissions(firm_id);
CREATE INDEX letter_permissions_granted_by_idx ON erp_private.letter_permissions(granted_by);

CREATE TABLE erp_private.letter_settings(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 -- The one Partner or Manager responsible for Nexus, who signs evidence certificates.
 certificate_signatory_id uuid REFERENCES erp_private.staff_members,
 updated_by uuid REFERENCES erp_private.staff_members,
 updated_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1
);
INSERT INTO erp_private.letter_settings DEFAULT VALUES;

-- Every public check. The visitor's network address is kept only as a hash.
CREATE TABLE erp_private.letter_checks(
 check_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 letter_id uuid REFERENCES erp_private.letters,
 result text NOT NULL,
 file_compared boolean NOT NULL,
 visitor_hash text NOT NULL CHECK(visitor_hash ~ '^[0-9a-f]{64}$'),
 checked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX letter_checks_letter_idx ON erp_private.letter_checks(letter_id,checked_at DESC);

-- Who may do what --------------------------------------------------------------------------------------------------------------------
CREATE FUNCTION erp_private.letter_permission(p_staff uuid,p_firm uuid,p_permission text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT EXISTS(SELECT 1 FROM erp_private.letter_permissions p JOIN erp_private.staff_members s ON s.staff_id=p.staff_id
  WHERE p.staff_id=p_staff AND p.firm_id=p_firm AND p.permission=p_permission AND p.revoked_at IS NULL
  AND (p.expires_on IS NULL OR p.expires_on>=(now() AT TIME ZONE 'Africa/Nairobi')::date)
  AND s.access_status='Active' AND s.deleted_at IS NULL AND s.category_code NOT IN('INTERN','ADMIN'))
$$;
CREATE FUNCTION erp_private.letter_may_sign(p_staff uuid,p_firm uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT EXISTS(SELECT 1 FROM erp_private.staff_members s WHERE s.staff_id=p_staff AND s.category_code='PARTNER' AND s.access_status='Active' AND s.deleted_at IS NULL)
  OR erp_private.letter_permission(p_staff,p_firm,'Sign letters')
$$;
CREATE FUNCTION erp_private.letter_may_issue(p_firm uuid,p_class text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT coalesce(CASE (erp_private.actor()).category_code WHEN 'PARTNER' THEN true
  WHEN 'MANAGER' THEN p_class='Routine' OR erp_private.letter_permission((erp_private.actor()).staff_id,p_firm,'Issue sensitive and legal letters')
  WHEN 'SUPERVISOR' THEN p_class='Routine' AND erp_private.letter_permission((erp_private.actor()).staff_id,p_firm,'Issue routine letters')
  ELSE false END,false) AND erp_private.firm_allowed(p_firm)
$$;
CREATE FUNCTION erp_private.letter_may_send(p_firm uuid,p_channel text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT coalesce(erp_private.firm_allowed(p_firm) AND CASE (erp_private.actor()).category_code WHEN 'PARTNER' THEN true WHEN 'INTERN' THEN false WHEN 'ADMIN' THEN false
  ELSE erp_private.letter_permission((erp_private.actor()).staff_id,p_firm,CASE p_channel WHEN 'Email' THEN 'Send by email' WHEN 'WhatsApp' THEN 'Send by WhatsApp' ELSE 'Send by other channels' END)
   OR (p_channel NOT IN('Email','WhatsApp') AND (erp_private.actor()).category_code IN('MANAGER','SUPERVISOR')) END,false)
$$;
-- Assistants: their own drafts, on clients assigned to them. A letter that has gone out is closed to them unless the channel was granted.
CREATE FUNCTION erp_private.letter_allowed(p_letter uuid,p_firm uuid,p_client uuid,p_project uuid,p_prepared uuid,p_signatory uuid,p_status text,p_class text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT coalesce((SELECT a.category_code NOT IN('INTERN','ADMIN') AND erp_private.firm_allowed(p_firm)
  AND (p_client IS NULL OR erp_private.client_allowed(p_client)) AND (p_project IS NULL OR erp_private.project_allowed(p_project))
  AND CASE a.category_code WHEN 'PARTNER' THEN true WHEN 'MANAGER' THEN true
   WHEN 'SUPERVISOR' THEN CASE WHEN p_client IS NULL THEN p_class='Routine' OR p_prepared=a.staff_id OR p_signatory=a.staff_id ELSE erp_private.comm_external_allowed(p_client) END
   WHEN 'ASSISTANT' THEN p_signatory=a.staff_id OR (p_client IS NOT NULL AND
    EXISTS(SELECT 1 FROM erp_private.clients c WHERE c.client_id=p_client AND c.comm_access_level='SUPERVISORS_AND_ABOVE') AND (
    (p_prepared=a.staff_id AND p_status IN('Draft','In review','Reviewed','Cancelled')) OR
    (p_status IN('Issued','Superseded','Revoked') AND EXISTS(SELECT 1 FROM erp_private.letter_dispatches d WHERE d.letter_id=p_letter AND d.status<>'Failed'
     AND erp_private.letter_permission(a.staff_id,p_firm,CASE d.channel WHEN 'Email' THEN 'View letters sent by email' WHEN 'WhatsApp' THEN 'View letters sent by WhatsApp' ELSE 'View letters sent by other channels' END)))))
   ELSE false END FROM erp_private.actor() a),false)
$$;
CREATE FUNCTION erp_private.letter_signatories(p_firm uuid) RETURNS TABLE(staff_id uuid,full_name text,category_code text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT s.staff_id,s.full_name,s.category_code FROM erp_private.staff_members s
 WHERE erp_private.firm_allowed(p_firm) AND (erp_private.actor()).category_code NOT IN('INTERN','ADMIN') AND s.deleted_at IS NULL AND erp_private.letter_may_sign(s.staff_id,p_firm) ORDER BY s.full_name
$$;
-- Names shown on letters: staff rows are otherwise limited to oneself and one's reports.
CREATE FUNCTION erp_private.letter_people(p_letter uuid) RETURNS TABLE(staff_id uuid,full_name text,category_code text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT DISTINCT s.staff_id,s.full_name,s.category_code FROM erp_private.letters l
 JOIN erp_private.staff_members s ON s.staff_id IN(l.prepared_by,l.signatory_id,l.reviewer_id,l.reviewed_by,l.issued_by,l.closed_by)
  OR s.staff_id IN(SELECT f.uploaded_by FROM erp_private.letter_files f WHERE f.letter_id=l.letter_id) OR s.staff_id IN(SELECT d.sent_by FROM erp_private.letter_dispatches d WHERE d.letter_id=l.letter_id)
 WHERE l.letter_id=p_letter AND erp_private.letter_allowed(l.letter_id,l.firm_id,l.client_id,l.project_id,l.prepared_by,l.signatory_id,l.status,l.confidentiality)
$$;
-- People who could review one letter: not its preparer, not its signatory, senior enough, and with access to the client and firm.
CREATE FUNCTION erp_private.letter_reviewers(p_letter uuid) RETURNS TABLE(staff_id uuid,full_name text,category_code text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT s.staff_id,s.full_name,s.category_code FROM erp_private.letters l
 JOIN erp_private.staff_members g ON g.staff_id=l.signatory_id
 JOIN erp_private.staff_members s ON s.access_status='Active' AND s.deleted_at IS NULL AND s.staff_id NOT IN(l.prepared_by,l.signatory_id)
  AND s.category_code IN('PARTNER','MANAGER','SUPERVISOR') AND (s.category_code<>'SUPERVISOR' OR (l.confidentiality='Routine' AND g.category_code<>'PARTNER'
   AND (l.client_id IS NULL OR EXISTS(SELECT 1 FROM erp_private.clients c WHERE c.client_id=l.client_id AND c.comm_access_level='SUPERVISORS_AND_ABOVE'))))
  AND (s.category_code='PARTNER' OR EXISTS(SELECT 1 FROM erp_private.staff_firm_access f WHERE f.staff_id=s.staff_id AND f.firm_id=l.firm_id AND f.deleted_at IS NULL))
 WHERE l.letter_id=p_letter AND erp_private.letter_allowed(l.letter_id,l.firm_id,l.client_id,l.project_id,l.prepared_by,l.signatory_id,l.status,l.confidentiality)
 ORDER BY s.full_name
$$;
CREATE FUNCTION erp_private.whatsapp_opt_in_state(p_phone text,p_firm uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT CASE WHEN o.at IS NOT NULL AND (i.at IS NULL OR i.at<o.at) THEN 'Opted out' WHEN i.at IS NOT NULL THEN 'Opted in' ELSE 'No opt-in recorded' END
 FROM (SELECT max(recorded_at) at FROM erp_private.whatsapp_consents WHERE phone_digits=p_phone AND kind='Opt-out') o,
      (SELECT max(recorded_at) at FROM erp_private.whatsapp_consents WHERE phone_digits=p_phone AND kind='Opt-in' AND firm_id=p_firm) i
 WHERE erp_private.firm_allowed(p_firm)
$$;
CREATE FUNCTION erp_private.letter_notify(p_letter uuid,p_recipient uuid,p_event text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE l erp_private.letters;m text;
BEGIN
 SELECT * INTO l FROM erp_private.letters x WHERE x.letter_id=p_letter AND erp_private.letter_allowed(x.letter_id,x.firm_id,x.client_id,x.project_id,x.prepared_by,x.signatory_id,x.status,x.confidentiality);
 IF l.letter_id IS NULL OR p_recipient IS NULL OR p_recipient=(erp_private.actor()).staff_id THEN RETURN; END IF;
 IF p_recipient NOT IN(l.prepared_by,l.signatory_id,coalesce(l.reviewer_id,l.prepared_by)) THEN RETURN; END IF;
 -- The reference only: a notification can appear on a locked phone.
 m:=CASE p_event WHEN 'review' THEN 'is waiting for your review.' WHEN 'returned' THEN 'was returned to you with a note.' WHEN 'reviewed' THEN 'has been reviewed. Print, sign and upload the signed PDF.'
  WHEN 'issued' THEN 'has been issued.' WHEN 'withdrawn' THEN 'has been withdrawn.' END;
 IF m IS NULL THEN RETURN; END IF;
 INSERT INTO erp_private.notifications(recipient_id,message,event_key) VALUES(p_recipient,'Letter '||l.reference||' '||m||' Open Communications, Letters.','letter:'||l.letter_id::text||':'||p_event||':'||l.revision::text||':'||p_recipient::text)
 ON CONFLICT DO NOTHING;
END $$;

-- The rules of a letter's life ------------------------------------------------------------------------------------------------------
CREATE FUNCTION erp_private.letter_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;cat text:=(erp_private.actor()).category_code;signer text;old_row erp_private.letters;f erp_private.letter_files;
 after_issue text[]:=ARRAY['status','superseded_by','closed_by','closed_at','closed_reason','followup_date','response_on','response_note','legal_hold','legal_hold_reason','updated_at','revision'];
 content text[]:=ARRAY['contact_id','directory_id','recipient_category','recipient_name','recipient_person','recipient_designation','recipient_address','recipient_email','recipient_phone','recipient_checked_on','recipient_check_note','external_reference','previous_reference','subject','purpose','body','confidentiality','letter_date','signatory_id'];
 n jsonb;o jsonb;today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'Draft' OR NEW.prepared_by IS DISTINCT FROM me OR NEW.final_file_id IS NOT NULL OR NEW.reviewed_by IS NOT NULL OR NEW.review_waived_reason IS NOT NULL THEN
   RAISE EXCEPTION 'A letter starts as a draft of the person who prepares it.' USING ERRCODE='23514'; END IF;
  IF cat='ASSISTANT' AND NEW.client_id IS NULL THEN RAISE EXCEPTION 'An Assistant prepares letters for assigned clients only.' USING ERRCODE='42501'; END IF;
  IF NEW.replaces_id IS NOT NULL THEN
   SELECT * INTO old_row FROM erp_private.letters WHERE letter_id=NEW.replaces_id FOR UPDATE;
   IF old_row.status NOT IN('Issued','Revoked') OR old_row.superseded_by IS NOT NULL OR NEW.reference<>old_row.reference OR NEW.version<=old_row.version
    OR (NEW.firm_id,NEW.recipient_kind,NEW.client_id,NEW.project_id) IS DISTINCT FROM (old_row.firm_id,old_row.recipient_kind,old_row.client_id,old_row.project_id) THEN
    RAISE EXCEPTION 'Only an issued letter can be replaced, by one new version for the same firm and client.' USING ERRCODE='23514'; END IF;
   IF EXISTS(SELECT 1 FROM erp_private.letters x WHERE x.reference=NEW.reference AND x.status IN('Draft','In review','Reviewed')) THEN
    RAISE EXCEPTION 'A new version of this letter is already being prepared.' USING ERRCODE='23514'; END IF;
  END IF;
 END IF;
 IF NOT erp_private.letter_may_sign(NEW.signatory_id,NEW.firm_id) AND (TG_OP='INSERT' OR NEW.signatory_id<>OLD.signatory_id OR (NEW.status<>OLD.status AND NEW.status IN('In review','Reviewed','Issued'))) THEN
  RAISE EXCEPTION 'The signatory must be a Partner, or a person a Partner has allowed to sign letters for this firm.' USING ERRCODE='23514'; END IF;
 IF NEW.directory_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.letter_directory d WHERE d.directory_id=NEW.directory_id AND d.firm_id=NEW.firm_id) THEN
  RAISE EXCEPTION 'The contact must be in the issuing firm''s own directory.' USING ERRCODE='23514'; END IF;
 IF NEW.contact_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.client_contacts c WHERE c.contact_id=NEW.contact_id AND c.client_id=NEW.client_id) THEN
  RAISE EXCEPTION 'The contact must belong to the client.' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN RETURN NEW; END IF;

 IF (NEW.letter_id,NEW.request_id,NEW.reference,NEW.version,NEW.replaces_id,NEW.verify_code,NEW.firm_id,NEW.recipient_kind,NEW.client_id,NEW.project_id,NEW.prepared_by,NEW.created_at)
  IS DISTINCT FROM (OLD.letter_id,OLD.request_id,OLD.reference,OLD.version,OLD.replaces_id,OLD.verify_code,OLD.firm_id,OLD.recipient_kind,OLD.client_id,OLD.project_id,OLD.prepared_by,OLD.created_at) THEN
  RAISE EXCEPTION 'The reference, firm, client and preparer of a letter do not change. Cancel it and prepare another.' USING ERRCODE='23514'; END IF;
 IF extract(year FROM NEW.letter_date)<>extract(year FROM OLD.letter_date) THEN
  RAISE EXCEPTION 'The reference carries the year of the letter date. Cancel this letter and prepare another for a different year.' USING ERRCODE='23514'; END IF;
 n:=to_jsonb(NEW);o:=to_jsonb(OLD);
 IF OLD.status='Cancelled' THEN RAISE EXCEPTION 'This letter was cancelled and is locked.' USING ERRCODE='23514'; END IF;

 IF OLD.issued_at IS NOT NULL THEN
  IF (n-after_issue) IS DISTINCT FROM (o-after_issue) THEN RAISE EXCEPTION 'This letter has been issued and is locked. Prepare a new version for any change.' USING ERRCODE='23514'; END IF;
  IF (NEW.legal_hold,NEW.legal_hold_reason) IS DISTINCT FROM (OLD.legal_hold,OLD.legal_hold_reason) AND (cat IS DISTINCT FROM 'PARTNER' OR length(btrim(coalesce(NEW.legal_hold_reason,'')))<5) THEN
   RAISE EXCEPTION 'A Partner sets or lifts a legal hold, with a reason.' USING ERRCODE='42501'; END IF;
  IF NEW.superseded_by IS DISTINCT FROM OLD.superseded_by AND (OLD.superseded_by IS NOT NULL OR NOT EXISTS(SELECT 1 FROM erp_private.letters x WHERE x.letter_id=NEW.superseded_by AND x.replaces_id=OLD.letter_id AND x.issued_at IS NOT NULL)) THEN
   RAISE EXCEPTION 'A letter is superseded only by its own issued new version.' USING ERRCODE='23514'; END IF;
  IF NEW.status<>OLD.status THEN
   IF NEW.status='Superseded' AND OLD.status='Issued' AND NEW.superseded_by IS NOT NULL THEN NULL;
   ELSIF NEW.status='Revoked' AND OLD.status IN('Issued','Superseded') THEN
    IF NEW.closed_by IS DISTINCT FROM me OR NOT coalesce(cat='PARTNER' OR (cat='MANAGER' AND OLD.confidentiality='Routine' AND OLD.issued_by=me),false) THEN
     RAISE EXCEPTION 'A Partner withdraws an issued letter. A Manager may withdraw a routine letter they issued themselves.' USING ERRCODE='42501'; END IF;
   ELSE RAISE EXCEPTION 'An issued letter can only be superseded or withdrawn.' USING ERRCODE='23514'; END IF;
  ELSIF (NEW.closed_by,NEW.closed_at,NEW.closed_reason) IS DISTINCT FROM (OLD.closed_by,OLD.closed_at,OLD.closed_reason) THEN
   RAISE EXCEPTION 'The record of a withdrawal does not change.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;

 -- Before issue
 IF NEW.legal_hold THEN RAISE EXCEPTION 'A legal hold applies to an issued letter.' USING ERRCODE='23514'; END IF;
 IF NEW.superseded_by IS NOT NULL THEN RAISE EXCEPTION 'Only an issued letter can be superseded.' USING ERRCODE='23514'; END IF;
 IF NEW.status<>'Draft' AND EXISTS(SELECT 1 FROM unnest(content) k WHERE n->k IS DISTINCT FROM o->k) THEN
  RAISE EXCEPTION 'Return the letter to draft before changing it. It then needs a new review.' USING ERRCODE='23514'; END IF;
 IF NEW.status='Draft' THEN NEW.reviewed_by:=NULL;NEW.reviewed_at:=NULL;NEW.review_waived_reason:=NULL;NEW.final_file_id:=NULL;NEW.signed_on:=NULL;NEW.submitted_at:=NULL; END IF;
 IF NEW.status=OLD.status THEN
  IF (NEW.reviewed_by,NEW.reviewed_at,NEW.review_waived_reason) IS DISTINCT FROM (OLD.reviewed_by,OLD.reviewed_at,OLD.review_waived_reason) AND NEW.status<>'Draft' THEN
   RAISE EXCEPTION 'The record of a review does not change.' USING ERRCODE='23514'; END IF;
  IF NEW.final_file_id IS DISTINCT FROM OLD.final_file_id AND NEW.status<>'Draft' AND (NEW.status<>'Reviewed' OR NOT EXISTS(SELECT 1 FROM erp_private.letter_files x WHERE x.file_id=NEW.final_file_id AND x.letter_id=NEW.letter_id)) THEN
   RAISE EXCEPTION 'The signed PDF is uploaded after the review.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 SELECT category_code INTO signer FROM erp_private.staff_members WHERE staff_id=NEW.signatory_id;
 IF NEW.status='In review' THEN
  IF OLD.status<>'Draft' THEN RAISE EXCEPTION 'Only a draft is sent for review.' USING ERRCODE='23514'; END IF;
 ELSIF NEW.status='Reviewed' THEN
  IF NEW.review_waived_reason IS NOT NULL THEN
   IF OLD.status NOT IN('Draft','In review') OR cat IS DISTINCT FROM 'PARTNER' OR NEW.reviewed_by IS DISTINCT FROM me OR me NOT IN(OLD.prepared_by,OLD.signatory_id) OR length(btrim(NEW.review_waived_reason))<10 THEN
    RAISE EXCEPTION 'Only a Partner may proceed without a second person, on their own letter, with a written reason.' USING ERRCODE='42501'; END IF;
  ELSE
   IF OLD.status<>'In review' OR NEW.reviewed_by IS DISTINCT FROM me OR me IS NULL THEN RAISE EXCEPTION 'Send the letter for review first.' USING ERRCODE='23514'; END IF;
   IF me IN(OLD.prepared_by,OLD.signatory_id) THEN RAISE EXCEPTION 'The reviewer cannot be the person who prepared or signs the letter.' USING ERRCODE='42501'; END IF;
   IF NOT coalesce(cat IN('PARTNER','MANAGER') OR (cat='SUPERVISOR' AND NEW.confidentiality='Routine' AND signer<>'PARTNER'),false) THEN
    RAISE EXCEPTION 'A Manager or Partner reviews this letter: it is signed by a Partner, or it is sensitive or legal.' USING ERRCODE='42501'; END IF;
  END IF;
  IF NEW.final_file_id IS NOT NULL OR NEW.reviewed_at IS NULL THEN RAISE EXCEPTION 'The signed PDF is uploaded after the review.' USING ERRCODE='23514'; END IF;
 ELSIF NEW.status='Issued' THEN
  IF OLD.status<>'Reviewed' OR NEW.issued_by IS DISTINCT FROM me THEN RAISE EXCEPTION 'The letter must be reviewed before it is issued.' USING ERRCODE='23514'; END IF;
  IF NOT erp_private.letter_may_issue(NEW.firm_id,NEW.confidentiality) THEN RAISE EXCEPTION 'You are not authorised to issue this letter. A sensitive or legal letter needs a Partner or a Manager a Partner has allowed.' USING ERRCODE='42501'; END IF;
  IF me=NEW.prepared_by AND cat<>'PARTNER' THEN RAISE EXCEPTION 'Another authorised person issues a letter you prepared.' USING ERRCODE='42501'; END IF;
  SELECT * INTO f FROM erp_private.letter_files WHERE file_id=NEW.final_file_id AND letter_id=NEW.letter_id;
  IF f.file_id IS NULL OR NEW.final_file_id IS DISTINCT FROM OLD.final_file_id OR f.sha256<>NEW.issued_sha256 THEN RAISE EXCEPTION 'Upload the final signed PDF before issuing the letter.' USING ERRCODE='23514'; END IF;
  IF NEW.letter_date>today THEN RAISE EXCEPTION 'The letter date is in the future.' USING ERRCODE='23514'; END IF;
  IF NEW.retention_until IS NULL OR NEW.retention_until<((NEW.issued_at AT TIME ZONE 'Africa/Nairobi')::date+interval '7 years')::date THEN RAISE EXCEPTION 'An issued letter is kept for at least seven years.' USING ERRCODE='23514'; END IF;
 ELSIF NEW.status='Cancelled' THEN
  IF NEW.closed_by IS DISTINCT FROM me THEN RAISE EXCEPTION 'Say who cancels the letter.' USING ERRCODE='23514'; END IF;
 ELSIF NEW.status<>'Draft' THEN RAISE EXCEPTION 'That step does not follow from this letter''s status.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION erp_private.letter_dispatch_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE l erp_private.letters;
BEGIN
 SELECT * INTO l FROM erp_private.letters WHERE letter_id=NEW.letter_id FOR SHARE;
 IF TG_OP='INSERT' THEN
  IF l.status IS DISTINCT FROM 'Issued' THEN RAISE EXCEPTION 'Only a letter that is issued and current can be sent.' USING ERRCODE='23514'; END IF;
  IF NOT erp_private.letter_may_send(l.firm_id,NEW.channel) THEN RAISE EXCEPTION 'You are not authorised to send letters by this channel for this firm. A Partner can allow it.' USING ERRCODE='42501'; END IF;
  IF NEW.channel='WhatsApp' AND erp_private.whatsapp_opt_in_state(regexp_replace(NEW.destination,'[^0-9]','','g'),l.firm_id) IS DISTINCT FROM 'Opted in' THEN
   RAISE EXCEPTION 'This number has no current WhatsApp opt-in for this firm. Record the opt-in first, or use another channel.' USING ERRCODE='23514'; END IF;
  IF NEW.sent_on<(l.issued_at AT TIME ZONE 'Africa/Nairobi')::date OR NEW.sent_on>(now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'The sending date is between the day of issue and today.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF (to_jsonb(NEW)-ARRAY['status','evidence','updated_at','revision']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','evidence','updated_at','revision']) THEN
  RAISE EXCEPTION 'Only the delivery status and its evidence change after sending.' USING ERRCODE='23514'; END IF;
 IF NOT erp_private.letter_may_send(l.firm_id,OLD.channel) THEN RAISE EXCEPTION 'You are not authorised to update sending by this channel.' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION erp_private.letter_permission_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF (erp_private.actor()).category_code IS DISTINCT FROM 'PARTNER' THEN RAISE EXCEPTION 'Only a Partner gives or ends letter permissions.' USING ERRCODE='42501'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.granted_by<>(erp_private.actor()).staff_id OR NOT EXISTS(SELECT 1 FROM erp_private.staff_members s JOIN erp_private.staff_firm_access f ON f.staff_id=s.staff_id AND f.firm_id=NEW.firm_id AND f.deleted_at IS NULL
   WHERE s.staff_id=NEW.staff_id AND s.deleted_at IS NULL AND s.access_status='Active' AND (s.category_code IN('MANAGER','SUPERVISOR') OR (s.category_code='ASSISTANT' AND NEW.permission NOT LIKE 'Issue%'))) THEN
   RAISE EXCEPTION 'Choose an active Manager, Supervisor or Assistant of this firm. An Assistant cannot issue letters.' USING ERRCODE='23514'; END IF;
 ELSIF OLD.revoked_at IS NOT NULL OR (to_jsonb(NEW)-ARRAY['revoked_at','revoked_by','updated_at','revision']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['revoked_at','revoked_by','updated_at','revision']) THEN
  RAISE EXCEPTION 'End this permission and give a new one instead of changing it.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION erp_private.letter_settings_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF (erp_private.actor()).category_code IS DISTINCT FROM 'PARTNER' OR NEW.updated_by IS DISTINCT FROM (erp_private.actor()).staff_id THEN RAISE EXCEPTION 'Only a Partner names the certificate signatory.' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM erp_private.staff_members s WHERE s.staff_id=NEW.certificate_signatory_id AND s.category_code IN('PARTNER','MANAGER') AND s.access_status='Active' AND s.deleted_at IS NULL) THEN
  RAISE EXCEPTION 'The certificate signatory is an active Partner or Manager.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

CREATE FUNCTION erp_private.certificate_signatory() RETURNS TABLE(full_name text,category_code text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT s.full_name,s.category_code FROM erp_private.letter_settings x JOIN erp_private.staff_members s ON s.staff_id=x.certificate_signatory_id
 WHERE s.category_code IN('PARTNER','MANAGER') AND s.access_status='Active' AND s.deleted_at IS NULL AND ((erp_private.actor()).category_code='PARTNER' OR s.staff_id=(erp_private.actor()).staff_id)
$$;
-- The public answer. It says nothing about a code that does not exist, and never names the recipient or the subject.
CREATE FUNCTION erp_private.letter_verify(p_code text,p_sha256 text,p_visitor text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE l erp_private.letters;r text;out_ jsonb;file text;
BEGIN
 IF p_code ~ '^[0-9a-f]{48}$' THEN SELECT * INTO l FROM erp_private.letters WHERE verify_code=p_code; END IF;
 IF l.letter_id IS NULL THEN r:='Unverified';out_:=jsonb_build_object('status',r);
 ELSIF l.issued_at IS NULL THEN
  r:='Draft';out_:=jsonb_build_object('status',r,'reference',l.reference,'version',l.version,'firm',(SELECT f.legal_name FROM erp_private.firms f WHERE f.firm_id=l.firm_id));
 ELSE
  r:=CASE l.status WHEN 'Issued' THEN 'Issued' ELSE l.status END;
  IF p_sha256 ~ '^[0-9a-f]{64}$' THEN file:=CASE WHEN p_sha256=l.issued_sha256 THEN 'Match' ELSE 'Integrity mismatch' END; END IF;
  out_:=jsonb_build_object('status',r,'reference',l.reference,'version',l.version,'firm',l.issued_details->>'firm_name','issued_on',(l.issued_at AT TIME ZONE 'Africa/Nairobi')::date);
  IF l.confidentiality='Routine' THEN out_:=out_||jsonb_build_object('signatory',l.issued_details->>'signatory_name','designation',l.issued_details->>'signatory_role','recipient_category',CASE WHEN l.recipient_kind='Client' THEN 'Client' ELSE 'Third party' END); END IF;
  IF file IS NOT NULL THEN out_:=out_||jsonb_build_object('file',file); END IF;
 END IF;
 INSERT INTO erp_private.letter_checks(letter_id,result,file_compared,visitor_hash) VALUES(l.letter_id,coalesce(NULLIF(file,'Match'),r),file IS NOT NULL,p_visitor);
 RETURN out_;
END $$;

-- Row security -----------------------------------------------------------------------------------------------------------------------
DO $do$ DECLARE t text;k text;BEGIN
 FOR t,k IN SELECT * FROM (VALUES('letter_directory','directory_id'),('letters','letter_id'),('letter_files','file_id'),('letter_dispatches','dispatch_id'),('whatsapp_consents','consent_id'),('letter_permissions','permission_id'),('letter_settings','singleton'),('letter_checks','check_id')) v(a,b) LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
  IF t<>'letter_checks' THEN EXECUTE format('CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.log_change(%L)',t,k); END IF;
  IF t IN('letter_files','whatsapp_consents','letter_checks') THEN EXECUTE format('CREATE TRIGGER immutable BEFORE UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_audit_change()',t);
  ELSE EXECUTE format('CREATE TRIGGER update_revision BEFORE UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.touch_revision()',t); END IF;
 END LOOP;
END $do$;
CREATE TRIGGER letter_guard BEFORE INSERT OR UPDATE ON erp_private.letters FOR EACH ROW EXECUTE FUNCTION erp_private.letter_guard();
CREATE TRIGGER letter_dispatch_guard BEFORE INSERT OR UPDATE ON erp_private.letter_dispatches FOR EACH ROW EXECUTE FUNCTION erp_private.letter_dispatch_guard();
CREATE TRIGGER letter_permission_guard BEFORE INSERT OR UPDATE ON erp_private.letter_permissions FOR EACH ROW EXECUTE FUNCTION erp_private.letter_permission_guard();
CREATE TRIGGER letter_settings_guard BEFORE UPDATE ON erp_private.letter_settings FOR EACH ROW EXECUTE FUNCTION erp_private.letter_settings_guard();

GRANT SELECT,INSERT,UPDATE ON erp_private.letter_directory,erp_private.letters,erp_private.letter_dispatches,erp_private.letter_permissions TO erp_api;
GRANT SELECT,INSERT ON erp_private.letter_files,erp_private.whatsapp_consents TO erp_api;
GRANT SELECT,UPDATE ON erp_private.letter_settings TO erp_api;
GRANT SELECT ON erp_private.letter_checks TO erp_api;

CREATE POLICY letters_read ON erp_private.letters FOR SELECT TO erp_api USING(erp_private.letter_allowed(letter_id,firm_id,client_id,project_id,prepared_by,signatory_id,status,confidentiality));
CREATE POLICY letters_add ON erp_private.letters FOR INSERT TO erp_api WITH CHECK(prepared_by=(erp_private.actor()).staff_id AND erp_private.letter_allowed(letter_id,firm_id,client_id,project_id,prepared_by,signatory_id,status,confidentiality));
CREATE POLICY letters_update ON erp_private.letters FOR UPDATE TO erp_api USING(erp_private.letter_allowed(letter_id,firm_id,client_id,project_id,prepared_by,signatory_id,status,confidentiality)) WITH CHECK(erp_private.firm_allowed(firm_id));
CREATE POLICY letter_files_read ON erp_private.letter_files FOR SELECT TO erp_api USING(EXISTS(SELECT 1 FROM erp_private.letters l WHERE l.letter_id=letter_files.letter_id));
CREATE POLICY letter_files_add ON erp_private.letter_files FOR INSERT TO erp_api WITH CHECK(uploaded_by=(erp_private.actor()).staff_id AND EXISTS(SELECT 1 FROM erp_private.letters l WHERE l.letter_id=letter_files.letter_id AND l.status='Reviewed'));
CREATE POLICY letter_dispatches_read ON erp_private.letter_dispatches FOR SELECT TO erp_api USING(EXISTS(SELECT 1 FROM erp_private.letters l WHERE l.letter_id=letter_dispatches.letter_id));
CREATE POLICY letter_dispatches_add ON erp_private.letter_dispatches FOR INSERT TO erp_api WITH CHECK(sent_by=(erp_private.actor()).staff_id AND EXISTS(SELECT 1 FROM erp_private.letters l WHERE l.letter_id=letter_dispatches.letter_id));
CREATE POLICY letter_dispatches_update ON erp_private.letter_dispatches FOR UPDATE TO erp_api USING(EXISTS(SELECT 1 FROM erp_private.letters l WHERE l.letter_id=letter_dispatches.letter_id));
CREATE POLICY letter_checks_read ON erp_private.letter_checks FOR SELECT TO erp_api USING(letter_id IS NOT NULL AND EXISTS(SELECT 1 FROM erp_private.letters l WHERE l.letter_id=letter_checks.letter_id));
-- Everyone who prepares letters can choose a saved contact; Supervisors and above keep the directory.
CREATE POLICY letter_directory_read ON erp_private.letter_directory FOR SELECT TO erp_api USING(erp_private.firm_allowed(firm_id) AND (erp_private.actor()).category_code NOT IN('INTERN','ADMIN'));
CREATE POLICY letter_directory_add ON erp_private.letter_directory FOR INSERT TO erp_api WITH CHECK(created_by=(erp_private.actor()).staff_id AND erp_private.firm_allowed(firm_id) AND (erp_private.actor()).category_code IN('PARTNER','MANAGER','SUPERVISOR') AND (client_id IS NULL OR erp_private.client_allowed(client_id)));
CREATE POLICY letter_directory_update ON erp_private.letter_directory FOR UPDATE TO erp_api USING(erp_private.firm_allowed(firm_id) AND (erp_private.actor()).category_code IN('PARTNER','MANAGER','SUPERVISOR')) WITH CHECK(erp_private.firm_allowed(firm_id));
CREATE POLICY whatsapp_consents_read ON erp_private.whatsapp_consents FOR SELECT TO erp_api USING((erp_private.actor()).category_code IN('PARTNER','MANAGER','SUPERVISOR') AND (firm_id IS NULL OR erp_private.firm_allowed(firm_id)));
CREATE POLICY whatsapp_consents_add ON erp_private.whatsapp_consents FOR INSERT TO erp_api WITH CHECK(recorded_by=(erp_private.actor()).staff_id AND (erp_private.actor()).category_code IN('PARTNER','MANAGER','SUPERVISOR') AND (firm_id IS NULL OR erp_private.firm_allowed(firm_id)));
CREATE POLICY letter_permissions_read ON erp_private.letter_permissions FOR SELECT TO erp_api USING((erp_private.actor()).category_code='PARTNER' OR staff_id=(erp_private.actor()).staff_id);
CREATE POLICY letter_permissions_add ON erp_private.letter_permissions FOR INSERT TO erp_api WITH CHECK((erp_private.actor()).category_code='PARTNER');
CREATE POLICY letter_permissions_update ON erp_private.letter_permissions FOR UPDATE TO erp_api USING((erp_private.actor()).category_code='PARTNER');
CREATE POLICY letter_settings_read ON erp_private.letter_settings FOR SELECT TO erp_api USING((erp_private.actor()).category_code NOT IN('INTERN','ADMIN'));
CREATE POLICY letter_settings_update ON erp_private.letter_settings FOR UPDATE TO erp_api USING((erp_private.actor()).category_code='PARTNER');

REVOKE ALL ON FUNCTION erp_private.letter_permission(uuid,uuid,text),erp_private.letter_may_sign(uuid,uuid),erp_private.letter_may_issue(uuid,text),erp_private.letter_may_send(uuid,text),
 erp_private.letter_allowed(uuid,uuid,uuid,uuid,uuid,uuid,text,text),erp_private.letter_signatories(uuid),erp_private.letter_people(uuid),erp_private.letter_reviewers(uuid),erp_private.whatsapp_opt_in_state(text,uuid),
 erp_private.certificate_signatory(),erp_private.letter_notify(uuid,uuid,text),erp_private.letter_guard(),erp_private.letter_dispatch_guard(),erp_private.letter_permission_guard(),erp_private.letter_settings_guard(),erp_private.letter_verify(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.letter_may_issue(uuid,text),erp_private.letter_may_send(uuid,text),erp_private.letter_allowed(uuid,uuid,uuid,uuid,uuid,uuid,text,text),erp_private.letter_signatories(uuid),
 erp_private.letter_people(uuid),erp_private.letter_reviewers(uuid),erp_private.whatsapp_opt_in_state(text,uuid),erp_private.certificate_signatory(),erp_private.letter_notify(uuid,uuid,text),
 erp_private.letter_guard(),erp_private.letter_dispatch_guard(),erp_private.letter_permission_guard(),erp_private.letter_settings_guard() TO erp_api;
