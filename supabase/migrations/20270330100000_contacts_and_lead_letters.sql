-- Correspondence, contacts, documents and payroll review (30 Dec 2026), part 1.
--  1. A letter can go to a prospective client. It is linked to the lead, so nobody has to create a client to send a proposal.
--  2. A letter to a third party for a client records the firm's authority to act before it is reviewed. A letter can name who gets a copy.
--  3. Client contacts carry a primary mark, a preferred channel and the date their details were checked. An unused contact is archived, not deleted.
--  4. When a lead becomes a client its contact is matched to the client's contacts; a difference waits for a Manager or Partner.
--  5. Calls, meetings and messages with leads and with third parties of the firm have their own log.

-- Who may open a lead: the rule of leads_read, for any staff member. plpgsql keeps its plan, so it stays cheap when it runs per row.
CREATE FUNCTION erp_private.lead_open_to(p_staff uuid,p_lead uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE cat text;l erp_private.leads;
BEGIN
 SELECT s.category_code INTO cat FROM erp_private.staff_members s WHERE s.staff_id=p_staff AND s.access_status='Active' AND s.deleted_at IS NULL;
 SELECT * INTO l FROM erp_private.leads x WHERE x.lead_id=p_lead AND x.deleted_at IS NULL;
 IF cat IS NULL OR l.lead_id IS NULL OR (erp_private.uat_scope_enabled() AND NOT l.is_uat_fixture) THEN RETURN false; END IF;
 IF cat='PARTNER' THEN RETURN true; END IF;
 IF cat NOT IN('MANAGER','SUPERVISOR','ASSISTANT') OR NOT EXISTS(SELECT 1 FROM erp_private.staff_firm_access a JOIN erp_private.firms f ON f.firm_id=a.firm_id
  WHERE a.staff_id=p_staff AND a.firm_id=l.firm_id AND a.deleted_at IS NULL AND f.deleted_at IS NULL AND f.is_active) THEN RETURN false; END IF;
 IF l.owner_id=p_staff OR EXISTS(SELECT 1 FROM erp_private.staff_firm_access a WHERE a.staff_id=p_staff AND a.firm_id=l.firm_id AND a.deleted_at IS NULL AND a.scope='Firm') THEN RETURN true; END IF;
 RETURN cat='MANAGER' AND EXISTS(WITH RECURSIVE chain AS(
   SELECT s.staff_id,s.manager_id,ARRAY[s.staff_id] path FROM erp_private.staff_members s WHERE s.staff_id=l.owner_id AND s.deleted_at IS NULL
   UNION ALL SELECT s.staff_id,s.manager_id,c.path||s.staff_id FROM erp_private.staff_members s JOIN chain c ON s.staff_id=c.manager_id WHERE NOT s.staff_id=ANY(c.path) AND cardinality(c.path)<20)
  SELECT 1 FROM chain WHERE manager_id=p_staff);
END $$;

-- 1 and 2. Letters ------------------------------------------------------------------------------------------------------------------
ALTER TABLE erp_private.letters ADD COLUMN lead_id uuid REFERENCES erp_private.leads,
 ADD COLUMN cc text CHECK(length(cc)<=300),ADD COLUMN authority_note text CHECK(length(authority_note)<=500);
DO $do$ DECLARE c record;n int:=0;BEGIN
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='erp_private.letters'::regclass AND contype='c'
   AND (pg_get_constraintdef(oid) LIKE '%recipient_kind = ANY%' OR pg_get_constraintdef(oid) LIKE '%(client_id IS NULL)%' AND pg_get_constraintdef(oid) LIKE '%recipient_kind%') LOOP
  EXECUTE format('ALTER TABLE erp_private.letters DROP CONSTRAINT %I',c.conname);n:=n+1;
 END LOOP;
 IF n<>2 THEN RAISE EXCEPTION 'Expected two recipient rules on letters, found %',n; END IF;
END $do$;
ALTER TABLE erp_private.letters ADD CONSTRAINT letters_recipient_kind_check CHECK(recipient_kind IN('Client','Third party for a client','Third party for the firm','Prospective client')),
 ADD CONSTRAINT letters_recipient_link_check CHECK((recipient_kind IN('Client','Third party for a client'))=(client_id IS NOT NULL) AND (recipient_kind='Prospective client')=(lead_id IS NOT NULL)),
 ADD CONSTRAINT letters_lead_directory_check CHECK(lead_id IS NULL OR directory_id IS NULL);
CREATE INDEX letters_lead_idx ON erp_private.letters(lead_id) WHERE lead_id IS NOT NULL;
CREATE POLICY letters_lead_scope ON erp_private.letters AS RESTRICTIVE FOR ALL TO erp_api USING(lead_id IS NULL OR erp_private.lead_open_to((erp_private.actor()).staff_id,lead_id))
 WITH CHECK(lead_id IS NULL OR erp_private.lead_open_to((erp_private.actor()).staff_id,lead_id));

-- The reviewer of a letter to a lead must be able to open that lead.
CREATE OR REPLACE FUNCTION erp_private.letter_reviewers(p_letter uuid) RETURNS TABLE(staff_id uuid,full_name text,category_code text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT s.staff_id,s.full_name,s.category_code FROM erp_private.letters l
 JOIN erp_private.staff_members g ON g.staff_id=l.signatory_id
 JOIN erp_private.staff_members s ON s.access_status='Active' AND s.deleted_at IS NULL AND s.staff_id NOT IN(l.prepared_by,l.signatory_id)
  AND s.category_code IN('PARTNER','MANAGER','SUPERVISOR') AND (s.category_code<>'SUPERVISOR' OR (l.confidentiality='Routine' AND g.category_code<>'PARTNER'
   AND (l.client_id IS NULL OR EXISTS(SELECT 1 FROM erp_private.clients c WHERE c.client_id=l.client_id AND c.comm_access_level='SUPERVISORS_AND_ABOVE'))))
  AND (s.category_code='PARTNER' OR EXISTS(SELECT 1 FROM erp_private.staff_firm_access f WHERE f.staff_id=s.staff_id AND f.firm_id=l.firm_id AND f.deleted_at IS NULL))
 WHERE l.letter_id=p_letter AND (l.lead_id IS NULL OR (erp_private.lead_open_to(s.staff_id,l.lead_id) AND erp_private.lead_open_to((erp_private.actor()).staff_id,l.lead_id))) AND erp_private.letter_allowed(l.letter_id,l.firm_id,l.client_id,l.project_id,l.prepared_by,l.signatory_id,l.status,l.confidentiality)
 ORDER BY s.full_name
$$;

-- The same rules as before (20270307100000), with the lead link, the authority to act and the checked details of a lead.
CREATE OR REPLACE FUNCTION erp_private.letter_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;cat text:=(erp_private.actor()).category_code;signer text;old_row erp_private.letters;f erp_private.letter_files;
 after_issue text[]:=ARRAY['status','superseded_by','closed_by','closed_at','closed_reason','followup_date','response_on','response_note','legal_hold','legal_hold_reason','updated_at','revision'];
 content text[]:=ARRAY['contact_id','directory_id','recipient_category','recipient_name','recipient_person','recipient_designation','recipient_address','recipient_email','recipient_phone','recipient_checked_on','recipient_check_note','external_reference','previous_reference','subject','purpose','body','confidentiality','letter_date','signatory_id','cc','authority_note'];
 n jsonb;o jsonb;today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'Draft' OR NEW.prepared_by IS DISTINCT FROM me OR NEW.final_file_id IS NOT NULL OR NEW.reviewed_by IS NOT NULL OR NEW.review_waived_reason IS NOT NULL THEN
   RAISE EXCEPTION 'A letter starts as a draft of the person who prepares it.' USING ERRCODE='23514'; END IF;
  IF cat='ASSISTANT' AND NEW.client_id IS NULL THEN RAISE EXCEPTION 'An Assistant prepares letters for assigned clients only.' USING ERRCODE='42501'; END IF;
  IF NEW.lead_id IS NOT NULL AND NEW.replaces_id IS NULL AND NOT EXISTS(SELECT 1 FROM erp_private.leads x WHERE x.lead_id=NEW.lead_id AND x.firm_id=NEW.firm_id AND x.deleted_at IS NULL AND x.stage NOT IN('Converted','Lost')) THEN
   RAISE EXCEPTION 'Choose an open lead of the issuing firm. Write to a lead that became a client as a client.' USING ERRCODE='23514'; END IF;
  IF NEW.replaces_id IS NOT NULL THEN
   SELECT * INTO old_row FROM erp_private.letters WHERE letter_id=NEW.replaces_id FOR UPDATE;
   IF old_row.status NOT IN('Issued','Revoked') OR old_row.superseded_by IS NOT NULL OR NEW.reference<>old_row.reference OR NEW.version<=old_row.version
    OR (NEW.firm_id,NEW.recipient_kind,NEW.client_id,NEW.project_id,NEW.lead_id) IS DISTINCT FROM (old_row.firm_id,old_row.recipient_kind,old_row.client_id,old_row.project_id,old_row.lead_id) THEN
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

 IF (NEW.letter_id,NEW.request_id,NEW.reference,NEW.version,NEW.replaces_id,NEW.verify_code,NEW.firm_id,NEW.recipient_kind,NEW.client_id,NEW.project_id,NEW.lead_id,NEW.prepared_by,NEW.created_at)
  IS DISTINCT FROM (OLD.letter_id,OLD.request_id,OLD.reference,OLD.version,OLD.replaces_id,OLD.verify_code,OLD.firm_id,OLD.recipient_kind,OLD.client_id,OLD.project_id,OLD.lead_id,OLD.prepared_by,OLD.created_at) THEN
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
 IF NEW.status IN('In review','Reviewed') AND OLD.status='Draft' THEN
  IF NEW.recipient_kind='Third party for a client' AND NEW.replaces_id IS NULL AND length(btrim(coalesce(NEW.authority_note,'')))<5 THEN
   RAISE EXCEPTION 'Record the firm''s authority to act for this client before the review.' USING ERRCODE='23514'; END IF;
  IF NEW.recipient_kind='Prospective client' AND (NEW.recipient_checked_on IS NULL OR length(btrim(coalesce(NEW.recipient_check_note,'')))<3) THEN
   RAISE EXCEPTION 'Record when and how the lead''s contact details were checked before the review.' USING ERRCODE='23514'; END IF;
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

-- 3. Client contacts ----------------------------------------------------------------------------------------------------------------
ALTER TABLE erp_private.client_contacts ADD COLUMN is_primary boolean NOT NULL DEFAULT false,
 ADD COLUMN preferred_channel text CHECK(preferred_channel IN('Email','WhatsApp','Phone call','Letter')),
 ADD COLUMN verified_on date,ADD COLUMN verified_source text CHECK(length(verified_source)<=300),
 ADD CONSTRAINT client_contacts_verified_check CHECK((verified_on IS NULL)=(verified_source IS NULL));
CREATE UNIQUE INDEX client_contacts_one_primary ON erp_private.client_contacts(client_id) WHERE is_primary AND deleted_at IS NULL;
-- A change of email or phone ends the earlier check, whoever makes it. A contact that a client's routing uses is not archived under it.
CREATE FUNCTION erp_private.client_contact_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF NEW.client_id<>OLD.client_id THEN RAISE EXCEPTION 'A contact stays with its client.' USING ERRCODE='23514'; END IF;
 IF (lower(btrim(coalesce(NEW.email_address,''))),erp_private.whatsapp_recipient(NEW.phone_number)) IS DISTINCT FROM (lower(btrim(coalesce(OLD.email_address,''))),erp_private.whatsapp_recipient(OLD.phone_number))
  AND NEW.verified_on IS NOT DISTINCT FROM OLD.verified_on AND NEW.verified_source IS NOT DISTINCT FROM OLD.verified_source THEN NEW.verified_on:=NULL;NEW.verified_source:=NULL; END IF;
 IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
  NEW.is_primary:=false;
  IF EXISTS(SELECT 1 FROM erp_private.clients c WHERE c.client_id=NEW.client_id AND NEW.contact_id IN(c.doc_request_contact_id,c.report_delivery_contact_id)) THEN
   RAISE EXCEPTION 'This contact receives document requests or reports for the client. Choose another contact under contact routing first.' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER client_contact_guard BEFORE UPDATE ON erp_private.client_contacts FOR EACH ROW EXECUTE FUNCTION erp_private.client_contact_guard();

-- 4. The contact of a lead that became a client ---------------------------------------------------------------------------------------
CREATE TABLE erp_private.lead_contact_links(
 lead_id uuid PRIMARY KEY REFERENCES erp_private.leads,
 client_id uuid NOT NULL REFERENCES erp_private.clients,
 contact_id uuid REFERENCES erp_private.client_contacts,
 state text NOT NULL CHECK(state IN('Linked','To review')),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 3 AND 300),
 created_by uuid NOT NULL REFERENCES erp_private.staff_members,
 decided_by uuid REFERENCES erp_private.staff_members,decided_at timestamptz,decision text CHECK(length(decision)<=100),
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1,
 CHECK(state='To review' OR contact_id IS NOT NULL)
);
CREATE INDEX lead_contact_links_client_idx ON erp_private.lead_contact_links(client_id);
CREATE INDEX lead_contact_links_contact_idx ON erp_private.lead_contact_links(contact_id) WHERE contact_id IS NOT NULL;
CREATE FUNCTION erp_private.lead_contact_link_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF NEW.contact_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.client_contacts c WHERE c.contact_id=NEW.contact_id AND c.client_id=NEW.client_id) THEN RAISE EXCEPTION 'The contact must belong to the client.' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM erp_private.leads l WHERE l.lead_id=NEW.lead_id AND (l.client_id=NEW.client_id OR l.client_id IS NULL)) THEN RAISE EXCEPTION 'The lead belongs to another client.' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND ((NEW.lead_id,NEW.client_id,NEW.created_by,NEW.created_at) IS DISTINCT FROM (OLD.lead_id,OLD.client_id,OLD.created_by,OLD.created_at) OR OLD.state<>'To review' OR NEW.decided_by IS DISTINCT FROM (erp_private.actor()).staff_id) THEN
  RAISE EXCEPTION 'This contact has already been decided.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER lead_contact_link_guard BEFORE INSERT OR UPDATE ON erp_private.lead_contact_links FOR EACH ROW EXECUTE FUNCTION erp_private.lead_contact_link_guard();

-- A client entry about an official letter names that letter.
ALTER TABLE erp_private.communications ADD COLUMN letter_id uuid REFERENCES erp_private.letters;
CREATE INDEX communications_letter_idx ON erp_private.communications(letter_id) WHERE letter_id IS NOT NULL;

-- 5. Calls, meetings and messages with leads and third parties of the firm --------------------------------------------------------------
CREATE TABLE erp_private.party_communications(
 entry_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL UNIQUE,
 reference text NOT NULL UNIQUE,
 firm_id uuid NOT NULL REFERENCES erp_private.firms,
 lead_id uuid REFERENCES erp_private.leads,
 directory_id uuid REFERENCES erp_private.letter_directory,
 contact_name text CHECK(length(contact_name)<=160),
 channel text NOT NULL CHECK(channel IN('Letter','Email','WhatsApp','Call','Meeting','Visit','Internal note')),
 direction text CHECK(direction IN('Incoming','Outgoing')),
 happened_at timestamptz NOT NULL,
 subject text NOT NULL CHECK(length(btrim(subject)) BETWEEN 1 AND 200),
 summary text NOT NULL CHECK(length(btrim(summary)) BETWEEN 1 AND 8000),
 letter_id uuid REFERENCES erp_private.letters,
 owner_id uuid NOT NULL REFERENCES erp_private.staff_members,
 followup_date date,
 status text NOT NULL DEFAULT 'Open' CHECK(status IN('Open','Waiting','Closed')),
 resolution text CHECK(length(resolution)<=1000),
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1,
 CHECK((lead_id IS NULL)<>(directory_id IS NULL)),
 CHECK(channel IN('Meeting','Visit','Internal note') OR direction IS NOT NULL),
 CHECK(status<>'Closed' OR length(btrim(coalesce(resolution,'')))>=3)
);
CREATE INDEX party_communications_firm_idx ON erp_private.party_communications(firm_id,happened_at DESC);
CREATE INDEX party_communications_lead_idx ON erp_private.party_communications(lead_id) WHERE lead_id IS NOT NULL;
CREATE INDEX party_communications_directory_idx ON erp_private.party_communications(directory_id) WHERE directory_id IS NOT NULL;
CREATE INDEX party_communications_letter_idx ON erp_private.party_communications(letter_id) WHERE letter_id IS NOT NULL;
CREATE INDEX party_communications_owner_idx ON erp_private.party_communications(owner_id,followup_date) WHERE status<>'Closed';
CREATE FUNCTION erp_private.party_communication_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM erp_private.leads l WHERE l.lead_id=NEW.lead_id AND l.firm_id=NEW.firm_id) AND NOT EXISTS(SELECT 1 FROM erp_private.letter_directory x WHERE x.directory_id=NEW.directory_id AND x.firm_id=NEW.firm_id) THEN
  RAISE EXCEPTION 'The lead or contact must belong to the handling firm.' USING ERRCODE='23514'; END IF;
 IF NEW.letter_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM erp_private.letters l WHERE l.letter_id=NEW.letter_id AND l.firm_id=NEW.firm_id AND (l.lead_id=NEW.lead_id OR l.directory_id=NEW.directory_id)) THEN
  RAISE EXCEPTION 'The letter must be to the same lead or contact.' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND (NEW.entry_id,NEW.request_id,NEW.reference,NEW.firm_id,NEW.lead_id,NEW.directory_id,NEW.owner_id,NEW.created_at) IS DISTINCT FROM (OLD.entry_id,OLD.request_id,OLD.reference,OLD.firm_id,OLD.lead_id,OLD.directory_id,OLD.owner_id,OLD.created_at) THEN
  RAISE EXCEPTION 'The reference, firm and party of an entry do not change. Record another entry.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER party_communication_guard BEFORE INSERT OR UPDATE ON erp_private.party_communications FOR EACH ROW EXECUTE FUNCTION erp_private.party_communication_guard();

DO $do$ DECLARE t text;k text;BEGIN
 FOR t,k IN SELECT * FROM (VALUES('lead_contact_links','lead_id'),('party_communications','entry_id')) v(a,b) LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
  EXECUTE format('CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.log_change(%L)',t,k);
  EXECUTE format('CREATE TRIGGER update_revision BEFORE UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.touch_revision()',t);
 END LOOP;
END $do$;
GRANT SELECT,INSERT,UPDATE ON erp_private.lead_contact_links,erp_private.party_communications TO erp_api;
CREATE POLICY lead_contact_links_read ON erp_private.lead_contact_links FOR SELECT TO erp_api USING(erp_private.client_allowed(client_id));
CREATE POLICY lead_contact_links_add ON erp_private.lead_contact_links FOR INSERT TO erp_api WITH CHECK(created_by=(erp_private.actor()).staff_id AND erp_private.is_leader() AND erp_private.client_allowed(client_id));
CREATE POLICY lead_contact_links_update ON erp_private.lead_contact_links FOR UPDATE TO erp_api USING(erp_private.is_leader() AND erp_private.client_allowed(client_id));
-- Supervisors and above see the firm's entries. An Assistant sees the entries they wrote. An entry about a lead follows the lead.
CREATE POLICY party_communications_read ON erp_private.party_communications FOR SELECT TO erp_api USING(erp_private.firm_allowed(firm_id)
 AND ((erp_private.actor()).category_code IN('PARTNER','MANAGER','SUPERVISOR') OR ((erp_private.actor()).category_code='ASSISTANT' AND owner_id=(erp_private.actor()).staff_id))
 AND (lead_id IS NULL OR erp_private.lead_open_to((erp_private.actor()).staff_id,lead_id)));
CREATE POLICY party_communications_add ON erp_private.party_communications FOR INSERT TO erp_api WITH CHECK(owner_id=(erp_private.actor()).staff_id AND erp_private.firm_allowed(firm_id)
 AND (erp_private.actor()).category_code IN('PARTNER','MANAGER','SUPERVISOR','ASSISTANT') AND (lead_id IS NULL OR erp_private.lead_open_to((erp_private.actor()).staff_id,lead_id)));
CREATE POLICY party_communications_update ON erp_private.party_communications FOR UPDATE TO erp_api USING(erp_private.firm_allowed(firm_id)
 AND (owner_id=(erp_private.actor()).staff_id OR (erp_private.actor()).category_code IN('PARTNER','MANAGER')) AND (lead_id IS NULL OR erp_private.lead_open_to((erp_private.actor()).staff_id,lead_id)));

REVOKE ALL ON FUNCTION erp_private.lead_open_to(uuid,uuid),erp_private.client_contact_guard(),erp_private.lead_contact_link_guard(),erp_private.party_communication_guard() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.lead_open_to(uuid,uuid),erp_private.client_contact_guard(),erp_private.lead_contact_link_guard(),erp_private.party_communication_guard() TO erp_api;
