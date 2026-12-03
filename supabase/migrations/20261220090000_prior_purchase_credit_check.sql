ALTER TABLE erp_private.tax_row_reviews
  ADD COLUMN credit_checked_by uuid REFERENCES erp_private.staff_members(staff_id),
  ADD COLUMN credit_checked_revision bigint,
  ADD COLUMN credit_checked_at timestamptz,
  ADD COLUMN credit_check_note text;
