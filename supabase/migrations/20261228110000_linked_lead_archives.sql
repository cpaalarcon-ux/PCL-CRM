-- Archive the pipeline entry while retaining lead identity and its linked records.
CREATE TABLE erp_private.lead_archives (
 lead_id uuid PRIMARY KEY REFERENCES erp_private.leads,
 archived_by uuid NOT NULL REFERENCES erp_private.staff_members,
 archived_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE erp_private.lead_archives ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.lead_archives FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON erp_private.lead_archives TO erp_api;

CREATE POLICY lead_archives_read ON erp_private.lead_archives FOR SELECT TO erp_api
 USING (EXISTS (SELECT 1 FROM erp_private.leads l WHERE l.lead_id=lead_archives.lead_id));
CREATE POLICY lead_archives_add ON erp_private.lead_archives FOR INSERT TO erp_api
 WITH CHECK (erp_private.is_leader() AND archived_by=(erp_private.actor()).staff_id
  AND EXISTS (SELECT 1 FROM erp_private.leads l WHERE l.lead_id=lead_archives.lead_id
   AND l.stage='Converted' AND erp_private.client_allowed(l.client_id)));

CREATE TRIGGER change_audit AFTER INSERT ON erp_private.lead_archives
 FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('lead_id');
