-- Messenger record cards for journals, and review requests.
-- A message can point at one journal. The card is drawn live from the journal itself, so the message holds no figures.
-- A review request is an ordinary message by the preparer that is flagged, so the checker finds it in the project conversation.
ALTER TABLE erp_private.discussion_messages
 ADD COLUMN shared_journal_id uuid REFERENCES erp_private.ledger_journals,
 ADD COLUMN is_review_request boolean NOT NULL DEFAULT false,
 DROP CONSTRAINT discussion_messages_body_check,
 DROP CONSTRAINT discussion_single_shared_record,
 ADD CONSTRAINT discussion_messages_body_check CHECK (length(btrim(body)) <= 4000 AND (length(btrim(body)) > 0 OR has_attachments OR num_nonnulls(shared_task_id,shared_document_id,shared_journal_id) > 0)),
 ADD CONSTRAINT discussion_single_shared_record CHECK (num_nonnulls(shared_task_id,shared_document_id,shared_journal_id) <= 1),
 ADD CONSTRAINT discussion_review_request_needs_journal CHECK (NOT is_review_request OR shared_journal_id IS NOT NULL);
CREATE INDEX discussion_journal_idx ON erp_private.discussion_messages(shared_journal_id) WHERE shared_journal_id IS NOT NULL;
