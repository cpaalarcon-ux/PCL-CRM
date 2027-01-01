-- Official letters prepared in Word and sent outside Nexus (specification of 1 Jan 2027).
--  1. The draft PDF is uploaded before the review, so the reviewer reads the letter itself. It is locked with the review: a new draft needs a new review.
--  2. Proof of delivery (stamped copy, delivery note, acknowledgement, sent message) is attached to the sending it proves.
--  3. An Assistant whom a Partner allowed to send letters can open the issued letters they prepared, to record how they went out.
--  4. Reminders for letters that stand still and for sendings without proof.
--  5. Letters from before 2027 are recorded with their own reference and date. They take no Nexus number and are never issued or sent from here.
--  6. The public page says that a cancelled registration was never issued, instead of calling it a draft.
-- The numbering (kind COR, one sequence per firm and year) does not change.

-- 1. The draft that was reviewed ------------------------------------------------------------------------------------------------------
ALTER TABLE erp_private.letter_files ADD COLUMN kind text NOT NULL DEFAULT 'Signed' CHECK(kind IN('Draft','Signed'));
ALTER TABLE erp_private.letters ADD COLUMN draft_file_id uuid REFERENCES erp_private.letter_files;
CREATE INDEX letters_draft_file_idx ON erp_private.letters(draft_file_id) WHERE draft_file_id IS NOT NULL;
DROP POLICY letter_files_add ON erp_private.letter_files;
CREATE POLICY letter_files_add ON erp_private.letter_files FOR INSERT TO erp_api WITH CHECK(uploaded_by=(erp_private.actor()).staff_id
 AND EXISTS(SELECT 1 FROM erp_private.letters l WHERE l.letter_id=letter_files.letter_id AND l.status=CASE letter_files.kind WHEN 'Draft' THEN 'Draft' ELSE 'Reviewed' END));

-- The same rules as before (20270330100000), with the draft PDF.
CREATE OR REPLACE FUNCTION erp_private.letter_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;cat text:=(erp_private.actor()).category_code;signer text;old_row erp_private.letters;f erp_private.letter_files;
 after_issue text[]:=ARRAY['status','superseded_by','closed_by','closed_at','closed_reason','followup_date','response_on','response_note','legal_hold','legal_hold_reason','updated_at','revision'];
 content text[]:=ARRAY['contact_id','directory_id','recipient_category','recipient_name','recipient_person','recipient_designation','recipient_address','recipient_email','recipient_phone','recipient_checked_on','recipient_check_note','external_reference','previous_reference','subject','purpose','body','confidentiality','letter_date','signatory_id','cc','authority_note','draft_file_id'];
 n jsonb;o jsonb;today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'Draft' OR NEW.prepared_by IS DISTINCT FROM me OR NEW.final_file_id IS NOT NULL OR NEW.draft_file_id IS NOT NULL OR NEW.reviewed_by IS NOT NULL OR NEW.review_waived_reason IS NOT NULL THEN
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
 IF NEW.draft_file_id IS DISTINCT FROM OLD.draft_file_id AND NOT EXISTS(SELECT 1 FROM erp_private.letter_files x WHERE x.file_id=NEW.draft_file_id AND x.letter_id=NEW.letter_id AND x.kind='Draft') THEN
  RAISE EXCEPTION 'The draft must be a PDF uploaded for this letter.' USING ERRCODE='23514'; END IF;
 IF NEW.status=OLD.status THEN
  IF (NEW.reviewed_by,NEW.reviewed_at,NEW.review_waived_reason) IS DISTINCT FROM (OLD.reviewed_by,OLD.reviewed_at,OLD.review_waived_reason) AND NEW.status<>'Draft' THEN
   RAISE EXCEPTION 'The record of a review does not change.' USING ERRCODE='23514'; END IF;
  IF NEW.final_file_id IS DISTINCT FROM OLD.final_file_id AND NEW.status<>'Draft' AND (NEW.status<>'Reviewed' OR NOT EXISTS(SELECT 1 FROM erp_private.letter_files x WHERE x.file_id=NEW.final_file_id AND x.letter_id=NEW.letter_id AND x.kind='Signed')) THEN
   RAISE EXCEPTION 'The signed PDF is uploaded after the review.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.status IN('In review','Reviewed') AND OLD.status='Draft' THEN
  IF NEW.draft_file_id IS NULL AND length(btrim(coalesce(NEW.body,'')))=0 THEN
   RAISE EXCEPTION 'Upload the draft PDF, or type the letter text, before the review. The reviewer must read the letter itself.' USING ERRCODE='23514'; END IF;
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
  SELECT * INTO f FROM erp_private.letter_files WHERE file_id=NEW.final_file_id AND letter_id=NEW.letter_id AND kind='Signed';
  IF f.file_id IS NULL OR NEW.final_file_id IS DISTINCT FROM OLD.final_file_id OR f.sha256<>NEW.issued_sha256 THEN RAISE EXCEPTION 'Upload the final signed PDF before issuing the letter.' USING ERRCODE='23514'; END IF;
  IF NEW.letter_date>today THEN RAISE EXCEPTION 'The letter date is in the future.' USING ERRCODE='23514'; END IF;
  IF NEW.retention_until IS NULL OR NEW.retention_until<((NEW.issued_at AT TIME ZONE 'Africa/Nairobi')::date+interval '7 years')::date THEN RAISE EXCEPTION 'An issued letter is kept for at least seven years.' USING ERRCODE='23514'; END IF;
 ELSIF NEW.status='Cancelled' THEN
  IF NEW.closed_by IS DISTINCT FROM me THEN RAISE EXCEPTION 'Say who cancels the letter.' USING ERRCODE='23514'; END IF;
 ELSIF NEW.status<>'Draft' THEN RAISE EXCEPTION 'That step does not follow from this letter''s status.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;

-- 2. Proof of delivery -----------------------------------------------------------------------------------------------------------------
ALTER TABLE erp_private.letter_dispatches ADD COLUMN sent_time time;
CREATE TABLE erp_private.letter_dispatch_files(
 file_id uuid PRIMARY KEY,
 dispatch_id uuid NOT NULL REFERENCES erp_private.letter_dispatches,
 letter_id uuid NOT NULL REFERENCES erp_private.letters,
 object_key text NOT NULL UNIQUE,
 file_name text NOT NULL CHECK(length(file_name) BETWEEN 1 AND 200),
 mime_type text NOT NULL CHECK(mime_type IN('application/pdf','image/png','image/jpeg')),
 file_size_bytes bigint NOT NULL CHECK(file_size_bytes BETWEEN 5 AND 10485760),
 sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 note text CHECK(length(note)<=300),
 uploaded_by uuid NOT NULL REFERENCES erp_private.staff_members,
 uploaded_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(dispatch_id,sha256)
);
CREATE INDEX letter_dispatch_files_letter_idx ON erp_private.letter_dispatch_files(letter_id);
CREATE INDEX letter_dispatch_files_uploaded_by_idx ON erp_private.letter_dispatch_files(uploaded_by);
CREATE FUNCTION erp_private.letter_dispatch_file_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE c text;f uuid;
BEGIN
 SELECT d.channel,l.firm_id INTO c,f FROM erp_private.letter_dispatches d JOIN erp_private.letters l ON l.letter_id=d.letter_id WHERE d.dispatch_id=NEW.dispatch_id AND d.letter_id=NEW.letter_id;
 IF c IS NULL THEN RAISE EXCEPTION 'The proof must belong to a recorded sending of this letter.' USING ERRCODE='23514'; END IF;
 IF NOT erp_private.letter_may_send(f,c) THEN RAISE EXCEPTION 'You are not authorised to record sending by this channel for this firm. A Partner can allow it.' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
-- Paper and portals leave a document behind, so their proof is a file. Email and WhatsApp are followed by their own status and a note.
CREATE FUNCTION erp_private.letter_proof_missing(p_dispatch uuid,p_channel text,p_status text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT p_channel IN('Hand delivery','Courier','Client portal','Regulatory portal') AND p_status<>'Failed' AND NOT EXISTS(SELECT 1 FROM erp_private.letter_dispatch_files f WHERE f.dispatch_id=p_dispatch)
$$;
CREATE FUNCTION erp_private.letter_dispatch_proof_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF erp_private.letter_proof_missing(NEW.dispatch_id,NEW.channel,NEW.status) THEN
  RAISE EXCEPTION 'Attach the proof first: the stamped copy, the delivery note or the acknowledgement. Until then leave it as Sent or Unknown.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
-- Restricted links record their own opening through the server, which acts for nobody, and are not asked for a file.
CREATE TRIGGER letter_dispatch_proof BEFORE UPDATE OF status ON erp_private.letter_dispatches FOR EACH ROW
 WHEN (NEW.status IN('Delivered','Read','Acknowledged') AND NEW.status IS DISTINCT FROM OLD.status AND NEW.link_id IS NULL) EXECUTE FUNCTION erp_private.letter_dispatch_proof_guard();

-- 3. Assistants who may send ------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION erp_private.letter_allowed(p_letter uuid,p_firm uuid,p_client uuid,p_project uuid,p_prepared uuid,p_signatory uuid,p_status text,p_class text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT coalesce((SELECT a.category_code NOT IN('INTERN','ADMIN') AND erp_private.firm_allowed(p_firm)
  AND (p_client IS NULL OR erp_private.client_allowed(p_client)) AND (p_project IS NULL OR erp_private.project_allowed(p_project))
  AND CASE a.category_code WHEN 'PARTNER' THEN true WHEN 'MANAGER' THEN true
   WHEN 'SUPERVISOR' THEN CASE WHEN p_client IS NULL THEN p_class='Routine' OR p_prepared=a.staff_id OR p_signatory=a.staff_id ELSE erp_private.comm_external_allowed(p_client) END
   WHEN 'ASSISTANT' THEN p_signatory=a.staff_id OR (p_client IS NOT NULL AND
    EXISTS(SELECT 1 FROM erp_private.clients c WHERE c.client_id=p_client AND c.comm_access_level='SUPERVISORS_AND_ABOVE') AND (
    (p_prepared=a.staff_id AND p_status IN('Draft','In review','Reviewed','Cancelled')) OR
    (p_prepared=a.staff_id AND p_status='Issued' AND (erp_private.letter_permission(a.staff_id,p_firm,'Send by email') OR erp_private.letter_permission(a.staff_id,p_firm,'Send by WhatsApp') OR erp_private.letter_permission(a.staff_id,p_firm,'Send by other channels'))) OR
    (p_status IN('Issued','Superseded','Revoked') AND EXISTS(SELECT 1 FROM erp_private.letter_dispatches d WHERE d.letter_id=p_letter AND d.status<>'Failed'
     AND erp_private.letter_permission(a.staff_id,p_firm,CASE d.channel WHEN 'Email' THEN 'View letters sent by email' WHEN 'WhatsApp' THEN 'View letters sent by WhatsApp' ELSE 'View letters sent by other channels' END)))))
   ELSE false END FROM erp_private.actor() a),false)
$$;

-- 4. Reminders ------------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION erp_private.letter_watch(p_today date DEFAULT (now() AT TIME ZONE 'Africa/Nairobi')::date) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE l record;
BEGIN
 FOR l IN SELECT x.*,erp_private.letter_owner(x.prepared_by,x.issued_by) owner_id,(SELECT max(k.expires_at) FROM erp_private.letter_links k WHERE k.letter_id=x.letter_id AND k.opens=0 AND k.closed_at IS NULL AND NOT EXISTS(SELECT 1 FROM erp_private.letter_links o WHERE o.letter_id=x.letter_id AND (o.opens>0 OR o.expires_at>k.expires_at))) unopened
  FROM erp_private.letters x WHERE x.status='Issued' LOOP
  IF l.response_on IS NULL AND l.followup_date<=p_today THEN PERFORM erp_private.letter_tell(l.letter_id,l.owner_id,'is due for follow-up. Record the response, or set a new date.','due:'||l.followup_date::text); END IF;
  IF l.response_on IS NULL AND l.followup_date<=p_today-7 THEN PERFORM erp_private.letter_tell(l.letter_id,l.signatory_id,'has had no response for a week after its follow-up date.','late:'||l.followup_date::text); END IF;
  IF (l.issued_at AT TIME ZONE 'Africa/Nairobi')::date<=p_today-2 AND NOT EXISTS(SELECT 1 FROM erp_private.letter_dispatches d WHERE d.letter_id=l.letter_id AND d.status NOT IN('Failed','Awaiting dispatch')) THEN PERFORM erp_private.letter_tell(l.letter_id,l.owner_id,'was issued but has no sending record.','unsent'); END IF;
  IF l.unopened<=now() THEN PERFORM erp_private.letter_tell(l.letter_id,l.owner_id,'has a restricted link that ended before anyone opened it.','unopened:'||l.unopened::date::text); END IF;
 END LOOP;
 -- A letter registered a week ago and still not issued: its preparer finishes or cancels it.
 FOR l IN SELECT x.letter_id,x.prepared_by FROM erp_private.letters x WHERE x.status IN('Draft','In review','Reviewed') AND (x.created_at AT TIME ZONE 'Africa/Nairobi')::date<=p_today-7 LOOP
  PERFORM erp_private.letter_tell(l.letter_id,l.prepared_by,'was registered a week ago and is not issued yet. Finish it, or cancel it.','stalled');
 END LOOP;
 -- Delivered by hand, courier or portal, and two days later no proof is attached.
 FOR l IN SELECT d.letter_id,d.dispatch_id,d.sent_by FROM erp_private.letter_dispatches d JOIN erp_private.letters x ON x.letter_id=d.letter_id AND x.status='Issued' WHERE erp_private.letter_proof_missing(d.dispatch_id,d.channel,d.status) AND d.sent_on<=p_today-2 LOOP
  PERFORM erp_private.letter_tell(l.letter_id,l.sent_by,'has no proof of delivery attached. Add the stamped copy, delivery note or acknowledgement.','proof:'||l.dispatch_id::text);
 END LOOP;
END $$;

-- 5. Letters from before 2027 -----------------------------------------------------------------------------------------------------------
CREATE TABLE erp_private.letter_history(
 history_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 request_id uuid NOT NULL UNIQUE,
 firm_id uuid NOT NULL REFERENCES erp_private.firms,
 original_reference text CHECK(length(btrim(original_reference)) BETWEEN 1 AND 120),
 letter_date date NOT NULL CHECK(letter_date BETWEEN DATE '1990-01-01' AND DATE '2026-12-31'),
 recipient_kind text NOT NULL CHECK(recipient_kind IN('Client','Third party for a client','Third party for the firm','Prospective client')),
 client_id uuid,
 recipient_name text NOT NULL CHECK(length(btrim(recipient_name)) BETWEEN 2 AND 200),
 subject text NOT NULL CHECK(length(btrim(subject)) BETWEEN 1 AND 200),
 signatory_name text CHECK(length(signatory_name)<=160),
 confidentiality text NOT NULL DEFAULT 'Routine' CHECK(confidentiality IN('Routine','Sensitive','Legal')),
 disposition text NOT NULL CHECK(disposition IN('Sent','Not sent','Withdrawn','Replaced','Not known')),
 delivery_note text CHECK(length(delivery_note)<=500),
 original_kept text NOT NULL CHECK(length(btrim(original_kept)) BETWEEN 3 AND 300),
 object_key text UNIQUE,file_name text CHECK(length(file_name)<=200),file_size_bytes bigint,sha256 text CHECK(sha256 ~ '^[0-9a-f]{64}$'),page_count integer,
 recorded_by uuid NOT NULL REFERENCES erp_private.staff_members,
 removed_by uuid REFERENCES erp_private.staff_members,removed_at timestamptz,removed_reason text CHECK(length(removed_reason)<=500),
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1,
 FOREIGN KEY(client_id,firm_id) REFERENCES erp_private.client_firm_links,
 CHECK((recipient_kind IN('Client','Third party for a client'))=(client_id IS NOT NULL)),
 CHECK((object_key IS NULL)=(sha256 IS NULL) AND (object_key IS NULL)=(file_name IS NULL) AND (object_key IS NULL)=(file_size_bytes IS NULL) AND (object_key IS NULL)=(page_count IS NULL)),
 CHECK((removed_at IS NULL)=(removed_by IS NULL) AND (removed_at IS NULL OR length(btrim(coalesce(removed_reason,'')))>=10))
);
CREATE UNIQUE INDEX letter_history_reference_once ON erp_private.letter_history(firm_id,lower(btrim(original_reference)),letter_date) WHERE removed_at IS NULL AND original_reference IS NOT NULL;
CREATE UNIQUE INDEX letter_history_file_once ON erp_private.letter_history(firm_id,sha256) WHERE removed_at IS NULL AND sha256 IS NOT NULL;
CREATE INDEX letter_history_firm_idx ON erp_private.letter_history(firm_id,letter_date DESC);
CREATE INDEX letter_history_client_idx ON erp_private.letter_history(client_id) WHERE client_id IS NOT NULL;
CREATE INDEX letter_history_recorded_by_idx ON erp_private.letter_history(recorded_by);
CREATE FUNCTION erp_private.letter_history_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;ref text:=upper(btrim(NEW.original_reference));
BEGIN
 IF TG_OP='UPDATE' THEN
  IF OLD.removed_at IS NOT NULL OR NEW.removed_at IS NULL OR NEW.removed_by IS DISTINCT FROM me OR (to_jsonb(NEW)-ARRAY['removed_by','removed_at','removed_reason','updated_at','revision']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['removed_by','removed_at','removed_reason','updated_at','revision']) THEN
   RAISE EXCEPTION 'An earlier letter is not changed. Mark it as recorded in error, with a reason, and record it again.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.removed_at IS NOT NULL THEN RAISE EXCEPTION 'Record the letter first.' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.letters l WHERE upper(l.reference)=ref) THEN
  RAISE EXCEPTION 'This reference belongs to a letter registered in Nexus. Open that letter instead.' USING ERRCODE='23514'; END IF;
 -- A reference in the Nexus form that the sequence has not reached yet would meet a new letter later.
 IF ref ~ '^[A-Z0-9]+/COR/[0-9]{4}/[0-9]{5}$' THEN
  IF split_part(ref,'/',3)::int>=2026 AND EXISTS(SELECT 1 FROM erp_private.firms f WHERE upper(f.firm_code)=split_part(ref,'/',1)
    AND split_part(ref,'/',4)::int>coalesce((SELECT n.last_value FROM erp_private.number_sequences n WHERE n.firm_id=f.firm_id AND n.kind='COR' AND n.year=split_part(ref,'/',3)::int),0)) THEN
   RAISE EXCEPTION 'Nexus can still give this number to a new letter. Leave the reference empty and write it in the delivery note.' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;

-- 6. The public answer -----------------------------------------------------------------------------------------------------------------
-- As before (20270307100000), except for a letter cancelled before issue. The log keeps calling that check 'Draft'.
CREATE OR REPLACE FUNCTION erp_private.letter_verify(p_code text,p_sha256 text,p_visitor text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE l erp_private.letters;r text;out_ jsonb;file text;
BEGIN
 IF p_code ~ '^[0-9a-f]{48}$' THEN SELECT * INTO l FROM erp_private.letters WHERE verify_code=p_code; END IF;
 IF l.letter_id IS NULL THEN r:='Unverified';out_:=jsonb_build_object('status',r);
 ELSIF l.issued_at IS NULL THEN
  r:='Draft';out_:=jsonb_build_object('status',CASE l.status WHEN 'Cancelled' THEN 'Cancelled' ELSE r END,'reference',l.reference,'version',l.version,'firm',(SELECT f.legal_name FROM erp_private.firms f WHERE f.firm_id=l.firm_id));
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
 FOR t,k IN SELECT * FROM (VALUES('letter_dispatch_files','file_id'),('letter_history','history_id')) v(a,b) LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
  EXECUTE format('CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.log_change(%L)',t,k);
 END LOOP;
END $do$;
CREATE TRIGGER immutable BEFORE UPDATE ON erp_private.letter_dispatch_files FOR EACH ROW EXECUTE FUNCTION erp_private.reject_audit_change();
CREATE TRIGGER update_revision BEFORE UPDATE ON erp_private.letter_history FOR EACH ROW EXECUTE FUNCTION erp_private.touch_revision();
CREATE TRIGGER letter_dispatch_file_guard BEFORE INSERT ON erp_private.letter_dispatch_files FOR EACH ROW EXECUTE FUNCTION erp_private.letter_dispatch_file_guard();
CREATE TRIGGER letter_history_guard BEFORE INSERT OR UPDATE ON erp_private.letter_history FOR EACH ROW EXECUTE FUNCTION erp_private.letter_history_guard();
GRANT SELECT,INSERT ON erp_private.letter_dispatch_files TO erp_api;
GRANT SELECT,INSERT,UPDATE ON erp_private.letter_history TO erp_api;
CREATE POLICY letter_dispatch_files_read ON erp_private.letter_dispatch_files FOR SELECT TO erp_api USING(EXISTS(SELECT 1 FROM erp_private.letters l WHERE l.letter_id=letter_dispatch_files.letter_id));
CREATE POLICY letter_dispatch_files_add ON erp_private.letter_dispatch_files FOR INSERT TO erp_api WITH CHECK(uploaded_by=(erp_private.actor()).staff_id AND EXISTS(SELECT 1 FROM erp_private.letters l WHERE l.letter_id=letter_dispatch_files.letter_id));
-- Partners and Managers keep the list of earlier letters. A Supervisor reads routine ones about the clients and the firm they work for.
CREATE POLICY letter_history_read ON erp_private.letter_history FOR SELECT TO erp_api USING(erp_private.firm_allowed(firm_id) AND (client_id IS NULL OR erp_private.client_allowed(client_id))
 AND ((erp_private.actor()).category_code IN('PARTNER','MANAGER') OR ((erp_private.actor()).category_code='SUPERVISOR' AND confidentiality='Routine' AND recipient_kind<>'Prospective client' AND removed_at IS NULL AND (client_id IS NULL OR erp_private.comm_external_allowed(client_id)))));
CREATE POLICY letter_history_add ON erp_private.letter_history FOR INSERT TO erp_api WITH CHECK(recorded_by=(erp_private.actor()).staff_id AND (erp_private.actor()).category_code IN('PARTNER','MANAGER') AND erp_private.firm_allowed(firm_id) AND (client_id IS NULL OR erp_private.client_allowed(client_id)));
CREATE POLICY letter_history_update ON erp_private.letter_history FOR UPDATE TO erp_api USING((erp_private.actor()).category_code IN('PARTNER','MANAGER') AND erp_private.firm_allowed(firm_id) AND (client_id IS NULL OR erp_private.client_allowed(client_id)));

REVOKE ALL ON FUNCTION erp_private.letter_dispatch_file_guard(),erp_private.letter_proof_missing(uuid,text,text),erp_private.letter_dispatch_proof_guard(),erp_private.letter_history_guard() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.letter_proof_missing(uuid,text,text),erp_private.letter_dispatch_file_guard(),erp_private.letter_dispatch_proof_guard(),erp_private.letter_history_guard() TO erp_api;
