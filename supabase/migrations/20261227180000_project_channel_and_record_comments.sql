-- 1) Every active engagement gets its project conversation without anyone having to open it first.
CREATE FUNCTION erp_private.ensure_project_channel(p_project uuid) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE cid uuid; pr record;
BEGIN
 SELECT project_id, project_name INTO pr FROM erp_private.projects WHERE project_id = p_project AND deleted_at IS NULL;
 IF NOT FOUND THEN RETURN NULL; END IF;
 INSERT INTO erp_private.discussion_channels(kind, project_id, title, created_by)
  VALUES ('Project', pr.project_id, left(pr.project_name, 200), (erp_private.actor()).staff_id) ON CONFLICT DO NOTHING;
 SELECT channel_id INTO cid FROM erp_private.discussion_channels WHERE kind = 'Project' AND project_id = p_project;
 RETURN cid;
END; $$;
REVOKE ALL ON FUNCTION erp_private.ensure_project_channel(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION erp_private.ensure_project_channel(uuid) TO erp_api;

-- 2) Comment threads on a record, so review discussion stays beside what it is about. Insert-only: a comment is never edited or removed.
CREATE TABLE erp_private.record_comments (
 comment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 record_kind text NOT NULL CHECK (record_kind IN ('journal')),
 record_id uuid NOT NULL,
 project_id uuid NOT NULL REFERENCES erp_private.projects,
 author_id uuid NOT NULL REFERENCES erp_private.staff_members,
 request_id uuid NOT NULL,
 body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (author_id, request_id)
);
CREATE INDEX record_comments_record_idx ON erp_private.record_comments(record_kind, record_id, created_at);
ALTER TABLE erp_private.record_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.record_comments FORCE ROW LEVEL SECURITY;
REVOKE ALL ON FUNCTION erp_private.ensure_project_channel(uuid) FROM anon;
REVOKE ALL ON erp_private.record_comments FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON erp_private.record_comments TO erp_api;
CREATE POLICY record_comments_read ON erp_private.record_comments FOR SELECT TO erp_api USING (erp_private.project_allowed(project_id));
CREATE POLICY record_comments_add ON erp_private.record_comments FOR INSERT TO erp_api
 WITH CHECK (author_id = (erp_private.actor()).staff_id AND erp_private.project_allowed(project_id)
  AND (record_kind <> 'journal' OR EXISTS (SELECT 1 FROM erp_private.ledger_journals j JOIN erp_private.ledger_periods pr ON pr.period_id = j.period_id WHERE j.journal_id = record_id AND pr.project_id = record_comments.project_id)));

-- The people who prepared the journal are told when someone else comments, once per comment.
CREATE FUNCTION erp_private.record_comment_notify(p_comment uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c record; j record; who text;
BEGIN
 SELECT * INTO c FROM erp_private.record_comments WHERE comment_id = p_comment;
 IF NOT FOUND OR c.record_kind <> 'journal' THEN RETURN; END IF;
 SELECT j2.reference, j2.kind, j2.prepared_by, j2.last_prepared_by INTO j FROM erp_private.ledger_journals j2 WHERE j2.journal_id = c.record_id;
 SELECT full_name INTO who FROM erp_private.staff_members WHERE staff_id = c.author_id;
 INSERT INTO erp_private.notifications(recipient_id, message, event_key)
  SELECT s, coalesce(who, 'A colleague') || ' commented on ' || lower(j.kind) || ' journal ' || j.reference || '.', 'comment:' || p_comment::text || ':' || s::text
  FROM unnest(ARRAY[j.prepared_by, j.last_prepared_by]) s WHERE s IS NOT NULL AND s <> c.author_id GROUP BY s
  ON CONFLICT (event_key) DO NOTHING;
END; $$;
REVOKE ALL ON FUNCTION erp_private.record_comment_notify(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION erp_private.record_comment_notify(uuid) TO erp_api;
