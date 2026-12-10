CREATE INDEX workbook_cost_supplier_reference_idx ON erp_private.workbook_rows (
  upper(btrim(normalized->>'party_pin')),
  upper(ltrim(btrim(normalized->>'invoice'), '|'))
) WHERE dataset IN ('Purchases', 'Expenditure', 'Non-eTIMS') AND parent_row_id IS NULL;

-- Return only the incoming row numbers. A staff member must already have
-- project access and never receives details about a different client's invoice.
CREATE FUNCTION erp_private.purchase_reference_conflicts(p_project uuid, p_rows jsonb)
RETURNS TABLE(source_row integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE target_client uuid;
BEGIN
  IF NOT coalesce(erp_private.project_allowed(p_project), false)
     OR coalesce((erp_private.actor()).category_code, '') NOT IN ('PARTNER', 'MANAGER', 'SUPERVISOR', 'ASSISTANT') THEN
    RAISE EXCEPTION 'Project is unavailable for purchase imports' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) > 10000 THEN
    RAISE EXCEPTION 'Use at most 10,000 purchase references' USING ERRCODE = '22023';
  END IF;
  SELECT p.client_id INTO STRICT target_client
  FROM erp_private.projects p WHERE p.project_id = p_project AND p.deleted_at IS NULL;
  RETURN QUERY
    SELECT DISTINCT candidate.source_row
    FROM jsonb_to_recordset(p_rows) AS candidate(source_row integer, supplier_pin text, invoice text)
    WHERE upper(btrim(candidate.supplier_pin)) ~ '^[A-Z][0-9]{9}[A-Z]$'
      AND ltrim(btrim(candidate.invoice), '|') <> ''
      AND EXISTS (
        SELECT 1 FROM erp_private.workbook_rows r
        JOIN erp_private.workbook_batches b USING (batch_id)
        WHERE r.dataset IN ('Purchases', 'Expenditure', 'Non-eTIMS')
          AND r.parent_row_id IS NULL
          AND upper(btrim(r.normalized->>'party_pin')) = upper(btrim(candidate.supplier_pin))
          AND upper(ltrim(btrim(r.normalized->>'invoice'), '|')) = upper(ltrim(btrim(candidate.invoice), '|'))
          AND ((b.archived_at IS NULL AND r.client_id <> target_client) OR (
            b.archived_at IS NOT NULL AND EXISTS (
              SELECT 1 FROM erp_private.workbook_rows line
              JOIN erp_private.ledger_sources source
                ON source.source_kind = 'Workbook row' AND source.source_key = line.row_id::text
              JOIN erp_private.ledger_journals journal ON journal.journal_id = source.journal_id
              WHERE (line.row_id = r.row_id OR line.parent_row_id = r.row_id)
                AND journal.status = 'Posted'
                AND NOT EXISTS (
                  SELECT 1 FROM erp_private.ledger_journals reversal
                  WHERE reversal.reversal_of = journal.journal_id AND reversal.status = 'Posted'
                )
            )
          ))
      );
END;
$$;
REVOKE ALL ON FUNCTION erp_private.purchase_reference_conflicts(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION erp_private.purchase_reference_conflicts(uuid, jsonb) TO erp_api;
