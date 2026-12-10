-- Client setup keeps its existing KYC evidence register. Physical audit evidence
-- is indexed separately on the engagement's workpaper and retained in its review snapshots.
ALTER TABLE erp_private.audit_workpapers
 ADD COLUMN evidence_storage text CHECK(evidence_storage IN ('Digital','Physical','Both')),
 ADD COLUMN evidence_box_ref text CHECK(length(evidence_box_ref)<=100),
 ADD COLUMN evidence_file_ref text CHECK(length(evidence_file_ref)<=100),
 ADD COLUMN evidence_location_ref text,
 ADD CONSTRAINT audit_workpaper_physical_evidence_located CHECK (
   status NOT IN ('Submitted','Approved') OR evidence_storage NOT IN ('Physical','Both')
   OR (coalesce(length(btrim(evidence_box_ref)),0)>0
       AND coalesce(length(btrim(evidence_file_ref)),0)>0
       AND coalesce(length(btrim(evidence_location_ref)),0)>0)),
 ADD CONSTRAINT audit_workpaper_digital_evidence_linked CHECK (
   status NOT IN ('Submitted','Approved') OR evidence_storage NOT IN ('Digital','Both')
   OR evidence_document_id IS NOT NULL);
