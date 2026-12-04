-- Messenger bulk files (step 3): files up to 25 MB (the Gmail attachment limit), kept 30 days after they are sent, with warnings to the sender and the
-- people in the chat at 7, 3 and 1 days. The sender can extend once by 30 days, or move the file into the client's documents to keep it.
-- Only the stored copy is removed at expiry; the attachment record stays. Files sent before this change have no expiry.
ALTER TABLE erp_private.discussion_attachments DROP CONSTRAINT IF EXISTS discussion_attachments_size_bytes_check;
ALTER TABLE erp_private.discussion_attachments ADD CONSTRAINT discussion_attachments_size_bytes_check CHECK (size_bytes BETWEEN 5 AND 26214400);
ALTER TABLE erp_private.discussion_attachments
 ADD COLUMN expires_at timestamptz,
 ADD COLUMN extended_at timestamptz,
 ADD COLUMN moved_document_id uuid REFERENCES erp_private.documents,
 ADD COLUMN removed_at timestamptz;
CREATE INDEX discussion_attachments_expiry_idx ON erp_private.discussion_attachments(expires_at) WHERE expires_at IS NOT NULL AND removed_at IS NULL AND moved_document_id IS NULL;

CREATE FUNCTION erp_private.attachment_expiry_stamp() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF OLD.message_id IS NULL AND NEW.message_id IS NOT NULL AND NEW.expires_at IS NULL THEN NEW.expires_at:=now()+interval '30 days'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER attachment_expiry BEFORE UPDATE OF message_id ON erp_private.discussion_attachments FOR EACH ROW EXECUTE FUNCTION erp_private.attachment_expiry_stamp();

-- Warnings: one notification per person per threshold (7, 3, 1 days), written by whoever opens Messenger. Safe to call repeatedly.
CREATE FUNCTION erp_private.attachment_expiry_sweep() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,erp_private AS $$
DECLARE n integer;
BEGIN
 IF (erp_private.actor()).staff_id IS NULL THEN RAISE EXCEPTION 'Sign in as staff' USING ERRCODE='42501'; END IF;
 WITH due AS (
  SELECT f.attachment_id,f.channel_id,f.author_id,f.file_name,
   ceil(extract(epoch FROM f.expires_at-now())/86400)::int AS days_left
  FROM erp_private.discussion_attachments f
  WHERE f.expires_at IS NOT NULL AND f.expires_at>now() AND f.removed_at IS NULL AND f.moved_document_id IS NULL AND f.message_id IS NOT NULL
   AND f.expires_at<=now()+interval '7 days'),
 pick AS (SELECT d.*,CASE WHEN d.days_left<=1 THEN 1 WHEN d.days_left<=3 THEN 3 ELSE 7 END AS threshold FROM due d),
 who AS (
  SELECT p.attachment_id,p.file_name,p.threshold,p.days_left,p.author_id AS recipient,p.author_id,c.title FROM pick p JOIN erp_private.discussion_channels c USING(channel_id)
  UNION
  SELECT p.attachment_id,p.file_name,p.threshold,p.days_left,r.staff_id,p.author_id,c.title FROM pick p JOIN erp_private.discussion_channels c USING(channel_id)
   JOIN LATERAL (
    SELECT c.dm_low AS staff_id WHERE c.kind='Direct'
    UNION SELECT c.dm_high WHERE c.kind='Direct'
    UNION SELECT m.staff_id FROM erp_private.discussion_group_members m WHERE m.channel_id=c.channel_id AND m.removed_at IS NULL
    UNION SELECT x.staff_id FROM erp_private.discussion_reads x WHERE x.channel_id=c.channel_id
   ) r ON true),
 ins AS (
  INSERT INTO erp_private.notifications(recipient_id,message,event_key)
  SELECT w.recipient,
   CASE WHEN w.recipient=w.author_id THEN 'Your file "'||w.file_name||'" in chat "'||w.title||'" will be deleted in '||w.threshold||CASE WHEN w.threshold=1 THEN ' day' ELSE ' days' END||'. Extend it once, or move it to the client''s documents to keep it.'
        ELSE 'The file "'||w.file_name||'" in chat "'||w.title||'" will be deleted in '||w.threshold||CASE WHEN w.threshold=1 THEN ' day' ELSE ' days' END||'. Download it or ask the sender to keep it.' END,
   'attexp:'||w.attachment_id||':'||w.threshold||':'||w.recipient
  FROM who w WHERE w.recipient IS NOT NULL
  ON CONFLICT (event_key) DO NOTHING RETURNING 1)
 SELECT count(*) INTO n FROM ins;
 RETURN n;
END $$;

CREATE FUNCTION erp_private.attachment_extend(p_att uuid) RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,erp_private AS $$
DECLARE f erp_private.discussion_attachments; r timestamptz;
BEGIN
 SELECT * INTO f FROM erp_private.discussion_attachments WHERE attachment_id=p_att FOR UPDATE;
 IF NOT FOUND OR f.author_id IS DISTINCT FROM (erp_private.actor()).staff_id THEN RAISE EXCEPTION 'Only the sender can extend this file' USING ERRCODE='42501'; END IF;
 IF f.expires_at IS NULL OR f.removed_at IS NOT NULL OR f.moved_document_id IS NOT NULL OR f.expires_at<=now() THEN RAISE EXCEPTION 'This file has no remaining time to extend' USING ERRCODE='23514'; END IF;
 IF f.extended_at IS NOT NULL THEN RAISE EXCEPTION 'This file was already extended once. Move it to the client''s documents to keep it.' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.discussion_attachments SET expires_at=expires_at+interval '30 days',extended_at=now() WHERE attachment_id=p_att RETURNING expires_at INTO r;
 RETURN r;
END $$;

-- Called by the server after it has copied the stored file into the client's documents and created the document record.
CREATE FUNCTION erp_private.attachment_keep_mark(p_att uuid,p_doc uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,erp_private AS $$
BEGIN
 UPDATE erp_private.discussion_attachments SET moved_document_id=p_doc,expires_at=NULL
  WHERE attachment_id=p_att AND author_id=(erp_private.actor()).staff_id AND removed_at IS NULL AND moved_document_id IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'This file cannot be moved' USING ERRCODE='23514'; END IF;
END $$;

CREATE FUNCTION erp_private.attachment_removals_due(p_limit integer DEFAULT 25) RETURNS TABLE(attachment_id uuid,channel_id uuid,author_id uuid) LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,erp_private AS $$
 SELECT f.attachment_id,f.channel_id,f.author_id FROM erp_private.discussion_attachments f
 WHERE f.expires_at<=now() AND f.removed_at IS NULL AND f.moved_document_id IS NULL AND (erp_private.actor()).staff_id IS NOT NULL
 ORDER BY f.expires_at LIMIT least(greatest(p_limit,1),100);
$$;
CREATE FUNCTION erp_private.attachment_removal_done(p_att uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,erp_private AS $$
BEGIN
 IF (erp_private.actor()).staff_id IS NULL THEN RAISE EXCEPTION 'Sign in as staff' USING ERRCODE='42501'; END IF;
 UPDATE erp_private.discussion_attachments SET removed_at=now() WHERE attachment_id=p_att AND expires_at<=now() AND removed_at IS NULL AND moved_document_id IS NULL;
END $$;
REVOKE ALL ON FUNCTION erp_private.attachment_expiry_sweep(),erp_private.attachment_extend(uuid),erp_private.attachment_keep_mark(uuid,uuid),erp_private.attachment_removals_due(integer),erp_private.attachment_removal_done(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION erp_private.attachment_expiry_sweep(),erp_private.attachment_extend(uuid),erp_private.attachment_keep_mark(uuid,uuid),erp_private.attachment_removals_due(integer),erp_private.attachment_removal_done(uuid) TO erp_api;
