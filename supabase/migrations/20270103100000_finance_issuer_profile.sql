-- Optional invoice defaults belong to the issuing legal entity. Existing payment instructions remain intact.
ALTER TABLE erp_private.firms
  ADD COLUMN bank_details text CHECK (char_length(bank_details) <= 500),
  ADD COLUMN payment_terms text CHECK (char_length(payment_terms) <= 300),
  ADD COLUMN invoice_signatory_name text CHECK (char_length(invoice_signatory_name) <= 120);
