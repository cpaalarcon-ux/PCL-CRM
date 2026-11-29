-- Bulk Import Setup Data (Partner decision 30 Nov 2026). The workbook is staged; nothing is approved by the upload.
-- A Manager (or the sole Partner) then confirms the rows. Confirmation records the year end with its source and creates the activity from the activity code.
CREATE TABLE erp_private.setup_import_batches(
 batch_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 batch_ref text NOT NULL UNIQUE,
 file_name text NOT NULL,
 row_count integer NOT NULL CHECK(row_count>0),
 uploaded_by uuid NOT NULL REFERENCES erp_private.staff_members,
 uploaded_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE erp_private.setup_import_rows(
 row_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 batch_id uuid NOT NULL REFERENCES erp_private.setup_import_batches,
 row_no integer NOT NULL,
 client_id uuid NOT NULL REFERENCES erp_private.clients,
 activity_code text REFERENCES erp_private.activity_codes(code),
 year_end_month smallint CHECK(year_end_month BETWEEN 1 AND 12),
 confirmation_source text CHECK(confirmation_source IN('BRS','KRA','CLIENT')),
 status text NOT NULL DEFAULT 'PENDING_MANAGER_CONFIRMATION' CHECK(status IN('PENDING_MANAGER_CONFIRMATION','CONFIRMED','SKIPPED')),
 confirmed_by uuid REFERENCES erp_private.staff_members,confirmed_at timestamptz,result_note text,
 UNIQUE(batch_id,row_no),
 CHECK(year_end_month IS NULL OR confirmation_source IS NOT NULL),
 CHECK(activity_code IS NOT NULL OR year_end_month IS NOT NULL),
 CHECK(status='PENDING_MANAGER_CONFIRMATION' OR confirmed_by IS NOT NULL)
);
CREATE INDEX setup_import_rows_status_idx ON erp_private.setup_import_rows(batch_id,status);
ALTER TABLE erp_private.setup_import_batches ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.setup_import_batches FORCE ROW LEVEL SECURITY;
ALTER TABLE erp_private.setup_import_rows ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.setup_import_rows FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON erp_private.setup_import_batches TO erp_api;
GRANT SELECT,INSERT,UPDATE ON erp_private.setup_import_rows TO erp_api;
CREATE POLICY setup_import_batches_read ON erp_private.setup_import_batches FOR SELECT TO erp_api USING(erp_private.is_leader());
CREATE POLICY setup_import_batches_add ON erp_private.setup_import_batches FOR INSERT TO erp_api WITH CHECK(erp_private.is_leader() AND uploaded_by=(erp_private.actor()).staff_id);
CREATE POLICY setup_import_rows_read ON erp_private.setup_import_rows FOR SELECT TO erp_api USING(erp_private.is_leader() AND erp_private.client_allowed(client_id));
CREATE POLICY setup_import_rows_add ON erp_private.setup_import_rows FOR INSERT TO erp_api WITH CHECK(erp_private.is_leader() AND erp_private.client_allowed(client_id) AND status='PENDING_MANAGER_CONFIRMATION');
CREATE POLICY setup_import_rows_confirm ON erp_private.setup_import_rows FOR UPDATE TO erp_api
 USING(erp_private.is_leader() AND status='PENDING_MANAGER_CONFIRMATION' AND erp_private.client_allowed(client_id))
 WITH CHECK(erp_private.is_leader() AND erp_private.client_allowed(client_id));
