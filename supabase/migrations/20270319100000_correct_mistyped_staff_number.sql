-- One mistyped staff number (approved by the Engagement Partner, 29 Dec 2026): PLC0013 becomes PCL0013, the same number the person signs in with.
-- The staff form keeps the number read-only on purpose, so the correction is made here, once. The change_audit trigger keeps the old value.
-- Login, role, access and allocated work are not touched. Nothing happens where the record is absent, already right, or PCL0013 is taken.
UPDATE erp_private.staff_members s SET staff_identifier='PCL0013'
 WHERE s.staff_identifier='PLC0013' AND lower(s.login_id)='pcl0013'
   AND NOT EXISTS(SELECT 1 FROM erp_private.staff_members x WHERE lower(x.staff_identifier)='pcl0013');
