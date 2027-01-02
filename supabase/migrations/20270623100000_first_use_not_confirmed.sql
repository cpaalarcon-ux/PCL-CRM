-- An asset can be classified before anyone knows when it was first used. It has no first-use date, so depreciation and capital allowances wait, as for an asset not yet in use.
-- Until now staff had to say "Not yet in use", which states something they do not know. No existing line changes.
ALTER TABLE erp_private.workbook_rows DROP CONSTRAINT workbook_rows_first_use_status_check;
ALTER TABLE erp_private.workbook_rows ADD CONSTRAINT workbook_rows_first_use_status_check CHECK(first_use_status IN('In use','Not yet in use','Not confirmed yet'));
