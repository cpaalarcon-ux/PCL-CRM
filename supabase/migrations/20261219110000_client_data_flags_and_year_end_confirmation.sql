-- Data flags (pending items staff must resolve) and the Manager's year-end confirmation (Partner decisions, 29 Nov 2026).
-- A flag never blocks anything by itself; it puts an item on a Manager's list. A year end is confirmed by a Manager or Partner
-- against a named source (BRS, KRA or the client) with a reference; each confirmation is kept, the latest one stands.

CREATE TABLE erp_private.client_data_flags(
 flag_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 client_id uuid REFERENCES erp_private.clients,
 flag_type text NOT NULL CHECK(flag_type IN('PENDING_PEP_SCREENER','PENDING_SCOPE','PENDING_OWNERSHIP_REVIEW','PENDING_ITAX_CHECK','PENDING_REVIEW','PENDING_COMPLIANCE_CONFIRMATION')),
 description text NOT NULL CHECK(length(btrim(description)) BETWEEN 3 AND 1000),
 status text NOT NULL DEFAULT 'OPEN' CHECK(status IN('OPEN','RESOLVED')),
 assigned_to uuid REFERENCES erp_private.staff_members,
 created_by uuid NOT NULL REFERENCES erp_private.staff_members,
 created_at timestamptz NOT NULL DEFAULT now(),
 resolved_by uuid REFERENCES erp_private.staff_members,resolved_at timestamptz,resolution_note text,
 CHECK((status='RESOLVED')=(resolved_by IS NOT NULL AND resolved_at IS NOT NULL AND length(btrim(coalesce(resolution_note,'')))>=5)),
 CHECK(client_id IS NOT NULL OR flag_type='PENDING_COMPLIANCE_CONFIRMATION')
);
CREATE UNIQUE INDEX client_data_flags_one_open ON erp_private.client_data_flags(coalesce(client_id,'00000000-0000-0000-0000-000000000000'::uuid),flag_type,md5(description)) WHERE status='OPEN';
CREATE INDEX client_data_flags_open_idx ON erp_private.client_data_flags(status,flag_type,created_at);
ALTER TABLE erp_private.client_data_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.client_data_flags FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON erp_private.client_data_flags TO erp_api;
CREATE POLICY client_data_flags_read ON erp_private.client_data_flags FOR SELECT TO erp_api
 USING(erp_private.is_leader() AND (client_id IS NULL OR erp_private.client_allowed(client_id)));
CREATE POLICY client_data_flags_add ON erp_private.client_data_flags FOR INSERT TO erp_api
 WITH CHECK(erp_private.is_leader() AND created_by=(erp_private.actor()).staff_id AND (client_id IS NULL OR erp_private.client_allowed(client_id)));
CREATE POLICY client_data_flags_resolve ON erp_private.client_data_flags FOR UPDATE TO erp_api
 USING(erp_private.is_leader() AND status='OPEN' AND (client_id IS NULL OR erp_private.client_allowed(client_id)))
 WITH CHECK(erp_private.is_leader() AND (client_id IS NULL OR erp_private.client_allowed(client_id)));

CREATE TABLE erp_private.client_year_end_confirmations(
 confirmation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 client_id uuid NOT NULL REFERENCES erp_private.clients,
 year_end_month smallint NOT NULL CHECK(year_end_month BETWEEN 1 AND 12),
 source text NOT NULL CHECK(source IN('BRS','KRA','CLIENT')),
 source_reference text NOT NULL CHECK(length(btrim(source_reference))>=5),
 confirmed_by uuid NOT NULL REFERENCES erp_private.staff_members,
 confirmed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX client_year_end_confirmations_idx ON erp_private.client_year_end_confirmations(client_id,confirmed_at DESC);
ALTER TABLE erp_private.client_year_end_confirmations ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.client_year_end_confirmations FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON erp_private.client_year_end_confirmations TO erp_api;
CREATE POLICY year_end_confirmations_read ON erp_private.client_year_end_confirmations FOR SELECT TO erp_api USING(erp_private.client_allowed(client_id));
CREATE POLICY year_end_confirmations_add ON erp_private.client_year_end_confirmations FOR INSERT TO erp_api
 WITH CHECK(erp_private.is_leader() AND confirmed_by=(erp_private.actor()).staff_id AND erp_private.client_allowed(client_id));
