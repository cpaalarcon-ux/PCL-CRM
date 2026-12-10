-- Client onboarding work belongs to a client, even before there is an engagement or ledger.
CREATE TABLE erp_private.client_setup_assignments (
  assignment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL UNIQUE REFERENCES erp_private.clients(client_id),
  preparer_id uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),
  reviewer_id uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),
  opened_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),
  state text NOT NULL DEFAULT 'Prepare' CHECK (state IN ('Prepare','Review','Complete')),
  opened_at timestamptz NOT NULL DEFAULT now(),
  instructions text NOT NULL CHECK (length(instructions) BETWEEN 1 AND 1000),
  preparation_note text,
  review_note text,
  revision integer NOT NULL DEFAULT 1,
  CHECK (preparer_id <> reviewer_id)
);
CREATE INDEX setup_assignment_preparer ON erp_private.client_setup_assignments(preparer_id);
CREATE INDEX setup_assignment_reviewer ON erp_private.client_setup_assignments(reviewer_id);
ALTER TABLE erp_private.client_setup_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.client_setup_assignments FORCE ROW LEVEL SECURITY;
CREATE POLICY setup_assignment_read ON erp_private.client_setup_assignments FOR SELECT TO erp_api
  USING (erp_private.client_allowed(client_id)
    AND (erp_private.is_leader() OR (erp_private.actor()).staff_id IN (preparer_id,reviewer_id)));
CREATE POLICY setup_assignment_open ON erp_private.client_setup_assignments FOR INSERT TO erp_api
  WITH CHECK (erp_private.is_leader() AND erp_private.client_allowed(client_id)
    AND opened_by=(erp_private.actor()).staff_id AND state='Prepare');
CREATE POLICY setup_assignment_progress ON erp_private.client_setup_assignments FOR UPDATE TO erp_api
  USING (erp_private.client_allowed(client_id)
    AND ((state='Prepare' AND preparer_id=(erp_private.actor()).staff_id)
      OR (state='Review' AND reviewer_id=(erp_private.actor()).staff_id AND erp_private.is_leader())))
  WITH CHECK (erp_private.client_allowed(client_id)
    AND ((state='Review' AND preparer_id=(erp_private.actor()).staff_id)
      OR (state IN ('Prepare','Complete') AND reviewer_id=(erp_private.actor()).staff_id AND erp_private.is_leader())));
GRANT SELECT, INSERT ON erp_private.client_setup_assignments TO erp_api;
GRANT UPDATE (state, preparation_note, review_note, revision) ON erp_private.client_setup_assignments TO erp_api;
CREATE TRIGGER setup_assignment_audit AFTER INSERT OR UPDATE ON erp_private.client_setup_assignments
  FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('assignment_id');
