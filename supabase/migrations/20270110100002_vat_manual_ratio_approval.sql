-- A no-sales manual VAT ratio is not available to the purchase journal, accounting preview,
-- inventory/PPE cost or purchase ledger until the case has been independently locked.
-- The application verifies the reviewing Manager or Partner has an active project assignment at lock.
-- Keep the existing numeric contract and ordinary, historical and previously locked snapshots intact.
CREATE OR REPLACE FUNCTION erp_private.vat_apportionment_ratio(p_project uuid,p_on date) RETURNS numeric
LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT CASE WHEN c.result->'apportionment'->>'ratio_applied' ~ '^[0-9]+(\.[0-9]+)?$'
  AND (coalesce(c.result->'apportionment'->>'method','') NOT LIKE 'Recorded%'
   OR (c.status IN ('Locked','Filed') AND c.reviewed_by IS NOT NULL AND c.reviewed_by IS DISTINCT FROM c.prepared_by))
  THEN (c.result->'apportionment'->>'ratio_applied')::numeric END
 FROM erp_private.tax_cases c
 WHERE c.project_id=p_project AND c.kind='VAT' AND c.deleted_at IS NULL AND c.starts_on<=p_on AND c.ends_on>=p_on
 ORDER BY c.amendment_no DESC LIMIT 1
$$;
GRANT EXECUTE ON FUNCTION erp_private.vat_apportionment_ratio(uuid,date) TO erp_api;
