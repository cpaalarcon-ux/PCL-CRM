-- Lead scoping fields (Partner decision 29 Nov 2026) and the firm's activity code list.
-- The nine scoping fields are service (already on the lead), expected year end, entity type, registration number, directors,
-- activity code, engagement scope, proposed fee and fee frequency. Nothing here is a confirmed fact: conversion carries
-- values to the client only as unverified "Client statement" facts, and the year end stays with its own Manager confirmation.

CREATE TABLE erp_private.activity_codes(
 code text PRIMARY KEY CHECK(code ~ '^[A-Z]{3}$'),
 label text NOT NULL CHECK(length(btrim(label))>0),
 pack_code text NOT NULL CHECK(pack_code IN ('Wholesale','Retail','Hospitality','Consultancy','Construction','Agriculture','Transport','Technology','Manufacturing','MSME','Other')),
 pack_mapping_confirmed boolean NOT NULL DEFAULT false,
 is_active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE erp_private.activity_codes IS 'The firm''s activity codes, taken from the Client alignment 281 workbook (Source Activities, activity_code). pack_code is the ERP industry pack each code maps to; pack_mapping_confirmed stays false until the Partner confirms the mapping.';
-- Mapping to an ERP pack is a proposal: categories the ERP has no pack for are held under Other until confirmed.
INSERT INTO erp_private.activity_codes(code,label,pack_code) VALUES
 ('AGR','Agriculture','Agriculture'),('CON','Construction','Construction'),('EDU','Education','Other'),('HLT','Healthcare','Other'),
 ('HSP','Hospitality','Hospitality'),('MFG','Manufacturing','Manufacturing'),('PET','Petroleum & LPG','Other'),('PRF','Professional','Consultancy'),
 ('RNT','Rental','Other'),('RTL','Retail','Retail'),('SRV','Services','Other'),('WHL','Wholesale','Wholesale');
ALTER TABLE erp_private.activity_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.activity_codes FORCE ROW LEVEL SECURITY;
GRANT SELECT ON erp_private.activity_codes TO erp_api;
CREATE POLICY activity_codes_read ON erp_private.activity_codes FOR SELECT TO erp_api USING((erp_private.actor()).staff_id IS NOT NULL AND is_active);

ALTER TABLE erp_private.leads
 ADD COLUMN expected_year_end smallint CHECK(expected_year_end BETWEEN 1 AND 12),
 ADD COLUMN entity_type text CHECK(entity_type IS NULL OR length(btrim(entity_type)) BETWEEN 2 AND 80),
 ADD COLUMN registration_number text CHECK(registration_number IS NULL OR length(btrim(registration_number)) BETWEEN 3 AND 60),
 ADD COLUMN directors text[] NOT NULL DEFAULT '{}' CHECK(cardinality(directors)<=20),
 ADD COLUMN activity_code text REFERENCES erp_private.activity_codes(code),
 ADD COLUMN engagement_scope text NOT NULL DEFAULT '' CHECK(length(engagement_scope)<=8000),
 ADD COLUMN proposed_fee numeric(15,2) CHECK(proposed_fee IS NULL OR proposed_fee>=0),
 ADD COLUMN fee_frequency text CHECK(fee_frequency IS NULL OR fee_frequency IN ('MONTHLY','QUARTERLY','ANNUAL')),
 ADD CONSTRAINT lead_fee_needs_frequency CHECK(proposed_fee IS NULL OR fee_frequency IS NOT NULL);
