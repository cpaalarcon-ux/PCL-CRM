-- Retire the firm-wide 90% / 10% de minimis switch added by 20270109100000_vat_input_apportionment.sql (corrected forward, not edited).
-- The rule was statutory and dated: the Tax Laws (Amendment) Act 2024 (No. 12), s.19(b), deleted former VAT Act s.17(7) from
-- 27 December 2024, and KRA's January 2025 iTax notice confirms the proportionate claim even below 10% or above 90%. The edge function
-- applies the rule by period date (historical periods only; a period spanning the date is blocked) and no longer reads this setting.
-- system_settings rows cannot be deleted, so the row stays as a retired, locked record (the change is audited by its trigger).

DROP FUNCTION IF EXISTS erp_private.vat_apportionment_policy_save(text,text);

UPDATE erp_private.system_settings
   SET value='false',
       note='Retired 2027: no longer read. The 90% / 10% rule (former VAT Act s.17(7)) applies by date only, to periods ending before 27 December 2024 (Tax Laws (Amendment) Act 2024, s.19(b)).'
 WHERE key='VAT_APPORTIONMENT_DE_MINIMIS';

ALTER TABLE erp_private.system_settings DROP CONSTRAINT IF EXISTS system_settings_vat_de_minimis;
ALTER TABLE erp_private.system_settings ADD CONSTRAINT system_settings_vat_de_minimis_retired CHECK(key<>'VAT_APPORTIONMENT_DE_MINIMIS' OR value='false');
