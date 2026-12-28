-- Sales keyed in by the staff: the sales of the month to a date, net of credit notes, with what informed the figure. They are kept as a sales summary like an uploaded
-- one, so the review by another person, the history, VAT and the ledger work as before. A supporting document is optional; the basis and the note are not.
ALTER TABLE erp_private.period_imports DROP CONSTRAINT period_import_entry_mode_check;
ALTER TABLE erp_private.period_imports ADD CONSTRAINT period_import_entry_mode_check CHECK(
 (entry_mode='File' AND document_id IS NOT NULL) OR (entry_mode='Manual' AND kind='Payroll' AND document_id IS NULL)
 OR (entry_mode='Manual' AND kind='Sales' AND source_type='ETIMS' AND length(btrim(coalesce(payload#>>'{entry,note}','')))>=15 AND coalesce(jsonb_typeof(payload#>'{entry,basis}')='array' AND payload#>'{entry,basis}'<>'[]'::jsonb,false)));
-- Which month a typed certificate was counted in is looked up by its line.
CREATE INDEX period_import_certificates_idx ON erp_private.period_imports USING gin((payload->'certificates') jsonb_path_ops) WHERE kind='Sales' AND payload ? 'certificates';
