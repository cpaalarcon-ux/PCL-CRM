-- Tax & Returns working area, step 2 (17 Dec 2026): the preparer's return note.
-- Submitting a return for review now needs a short note from the preparer (10 to 2,000 characters) saying what the return covers
-- and anything the reviewer should look at. Older returns keep a blank note.
ALTER TABLE erp_private.tax_cases ADD COLUMN IF NOT EXISTS return_note text
 CHECK (return_note IS NULL OR length(btrim(return_note)) BETWEEN 10 AND 2000);
COMMENT ON COLUMN erp_private.tax_cases.return_note IS 'Preparer''s note recorded when the return is submitted for review (10 to 2,000 characters).';
