-- Client working notes (optional, never a gate; separate from the approved Understanding the Client) and the status of the client's KRA portal access.
-- Seen and updated by the staff who can open a project of the client. Every change is a new row: nothing is overwritten.
-- No password, PIN code or secret is stored here. The access table records only whether the login works, who holds it and when it was last checked.

CREATE OR REPLACE FUNCTION erp_private.project_staff_allowed(c uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM erp_private.projects p WHERE p.client_id=c AND p.deleted_at IS NULL AND erp_private.project_allowed(p.project_id))
$$;
REVOKE EXECUTE ON FUNCTION erp_private.project_staff_allowed(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.project_staff_allowed(uuid) TO erp_api;

CREATE TABLE erp_private.client_working_note_versions(
 version_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 client_id uuid NOT NULL REFERENCES erp_private.clients,
 version_no integer NOT NULL CHECK(version_no>=1),
 sections jsonb NOT NULL CHECK(jsonb_typeof(sections)='object' AND length(sections::text)<=12000),
 change_note text CHECK(change_note IS NULL OR length(change_note)<=300),
 recorded_by uuid NOT NULL REFERENCES erp_private.staff_members,
 recorded_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(client_id,version_no)
);
CREATE INDEX client_working_note_client_idx ON erp_private.client_working_note_versions(client_id,version_no DESC);
ALTER TABLE erp_private.client_working_note_versions ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.client_working_note_versions FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON erp_private.client_working_note_versions TO erp_api;
CREATE POLICY working_notes_read ON erp_private.client_working_note_versions FOR SELECT TO erp_api USING(erp_private.project_staff_allowed(client_id));
CREATE POLICY working_notes_add ON erp_private.client_working_note_versions FOR INSERT TO erp_api WITH CHECK(erp_private.project_staff_allowed(client_id) AND recorded_by=(erp_private.actor()).staff_id);

CREATE TABLE erp_private.client_portal_access(
 access_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 client_id uuid NOT NULL REFERENCES erp_private.clients,
 portal text NOT NULL CHECK(portal IN('KRA iTax','KRA eTIMS','Other portal')),
 status text NOT NULL CHECK(status IN('Working','Not checked','Reset needed','Locked','Client holds it','Not applicable')),
 held_by text NOT NULL CHECK(held_by IN('Firm','Client','Both','Not known')),
 note text CHECK(note IS NULL OR length(note)<=300),
 checked_on date,
 next_check_on date,
 recorded_by uuid NOT NULL REFERENCES erp_private.staff_members,
 recorded_at timestamptz NOT NULL DEFAULT now(),
 CHECK(next_check_on IS NULL OR checked_on IS NULL OR next_check_on>=checked_on),
 CHECK(note IS NULL OR note !~* '(password|passcode|pwd|pin code|otp)\s*[:=]')
);
CREATE INDEX client_portal_access_client_idx ON erp_private.client_portal_access(client_id,portal,recorded_at DESC);
ALTER TABLE erp_private.client_portal_access ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.client_portal_access FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON erp_private.client_portal_access TO erp_api;
CREATE POLICY portal_access_read ON erp_private.client_portal_access FOR SELECT TO erp_api USING(erp_private.project_staff_allowed(client_id));
CREATE POLICY portal_access_add ON erp_private.client_portal_access FOR INSERT TO erp_api WITH CHECK(erp_private.project_staff_allowed(client_id) AND recorded_by=(erp_private.actor()).staff_id);
