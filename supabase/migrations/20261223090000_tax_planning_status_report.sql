-- Tax planning status report: register, printed reference, Tax Lead confirmation and staff lookup.
-- Read-only status figures for any date (the month and the financial year to date): income, VAT, payroll and its taxes, withholding tax.
-- The report is registered in the existing pack register as pack kind 'Tax planning status' with a printed reference (TPS-<PIN>-<yyyymmdd>-<nn>).
-- A Tax Lead confirmation is a third, insert-only pack event. The printed report says only "Confirmed"; the name and time stay in the register.
-- The lookup is for signed-in staff only. Nothing here posts a journal, approves a report or changes a figure.

ALTER TABLE erp_private.ledger_report_packs DROP CONSTRAINT ledger_report_packs_pack_kind_check;
ALTER TABLE erp_private.ledger_report_packs ADD CONSTRAINT ledger_report_packs_pack_kind_check CHECK (pack_kind = ANY (ARRAY['Monthly filing pack','Annual filing pack','Point-in-time status','Tax planning status']));
ALTER TABLE erp_private.ledger_report_packs DROP CONSTRAINT ledger_report_packs_check3;
ALTER TABLE erp_private.ledger_report_packs ADD CONSTRAINT ledger_report_packs_check3 CHECK (pack_kind IN ('Annual filing pack','Tax planning status') OR file_format = 'xlsx');
ALTER TABLE erp_private.ledger_report_packs ADD COLUMN report_reference text;
ALTER TABLE erp_private.ledger_report_packs ADD CONSTRAINT ledger_report_packs_reference_check CHECK ((pack_kind = 'Tax planning status') = (report_reference IS NOT NULL) AND (report_reference IS NULL OR report_reference ~ '^TPS-[A-Z0-9]{6,20}-[0-9]{8}-[0-9]{2}$'));
ALTER TABLE erp_private.ledger_report_packs ADD CONSTRAINT ledger_report_packs_tps_kind_check CHECK (pack_kind <> 'Tax planning status' OR (report_kind = 'Year to date' AND file_format = 'pdf'));
CREATE UNIQUE INDEX ledger_report_packs_reference_uq ON erp_private.ledger_report_packs(report_reference) WHERE report_reference IS NOT NULL;
COMMENT ON COLUMN erp_private.ledger_report_packs.report_reference IS 'The reference printed in the footer of a Tax planning status report. Unique. The footer also prints the first 16 characters of the fingerprint.';

ALTER TABLE erp_private.ledger_report_pack_events DROP CONSTRAINT ledger_report_pack_events_event_check;
ALTER TABLE erp_private.ledger_report_pack_events ADD CONSTRAINT ledger_report_pack_events_event_check CHECK (event = ANY (ARRAY['Signed','Filed','TaxLeadConfirmed']));
ALTER TABLE erp_private.ledger_report_pack_events DROP CONSTRAINT ledger_report_pack_events_check1;
ALTER TABLE erp_private.ledger_report_pack_events ADD CONSTRAINT ledger_report_pack_events_check1 CHECK (event = 'Signed' OR NOT sole_partner_approval);

CREATE OR REPLACE FUNCTION erp_private.ledger_report_pack_event_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE k erp_private.ledger_report_packs;DECLARE actor_cat text:=(erp_private.actor()).category_code;
BEGIN
 IF TG_OP='UPDATE' THEN RAISE EXCEPTION 'A pack event is never edited.' USING ERRCODE='23514'; END IF;
 SELECT * INTO k FROM erp_private.ledger_report_packs WHERE pack_id=NEW.pack_id;
 IF NOT FOUND OR k.project_id<>NEW.project_id THEN RAISE EXCEPTION 'That pack does not belong to this project.' USING ERRCODE='23514'; END IF;
 IF NEW.event='TaxLeadConfirmed' THEN
  IF k.pack_kind<>'Tax planning status' THEN RAISE EXCEPTION 'Only a tax planning status report takes a Tax Lead confirmation.' USING ERRCODE='23514'; END IF;
  IF actor_cat NOT IN('PARTNER','MANAGER') THEN RAISE EXCEPTION 'A Manager or Partner confirms the tax positions.' USING ERRCODE='23514'; END IF;
  IF NEW.actor_id=k.generated_by THEN RAISE EXCEPTION 'Someone else confirms the tax positions of a report you generated.' USING ERRCODE='23514'; END IF;
  IF NEW.filed_on IS NOT NULL OR NEW.reference IS NOT NULL OR NEW.sole_partner_approval THEN RAISE EXCEPTION 'A Tax Lead confirmation carries no filing details.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NOT k.is_final THEN RAISE EXCEPTION 'A draft pack cannot be signed or filed. Generate it again once every check passes.' USING ERRCODE='23514'; END IF;
 IF NEW.event='Signed' THEN
  IF k.review_id IS NOT NULL OR k.lock_id IS NOT NULL THEN RAISE EXCEPTION 'This pack was signed off already, through its report review or its audit lock.' USING ERRCODE='23514'; END IF;
  IF actor_cat NOT IN('PARTNER','MANAGER') THEN RAISE EXCEPTION 'A Manager or Partner signs the pack.' USING ERRCODE='23514'; END IF;
  IF NEW.actor_id=k.generated_by THEN
   IF actor_cat<>'PARTNER' OR NOT NEW.sole_partner_approval OR NOT erp_private.sole_active_partner() THEN RAISE EXCEPTION 'Someone else signs a pack you generated, unless you are your firm''s only Partner.' USING ERRCODE='23514'; END IF;
  ELSIF NEW.sole_partner_approval THEN RAISE EXCEPTION 'That flag is set only when a sole Partner signs what they generated.' USING ERRCODE='23514';
  END IF;
 ELSE
  IF k.review_id IS NULL AND k.lock_id IS NULL AND NOT EXISTS(SELECT 1 FROM erp_private.ledger_report_pack_events e WHERE e.pack_id=NEW.pack_id AND e.event='Signed') THEN RAISE EXCEPTION 'A pack is filed only after it is signed.' USING ERRCODE='23514'; END IF;
  IF NEW.filed_on>(now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'The filing date cannot be in the future.' USING ERRCODE='23514'; END IF;
  IF NEW.filed_on<k.as_of THEN RAISE EXCEPTION 'A pack cannot be filed before the date it reports on.' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;

-- Status figures for one ledger year as at a date: the month containing it and the financial year to date. Posted journals only; opening journals are excluded.
CREATE OR REPLACE FUNCTION erp_private.tax_planning_status(p_period_id uuid, p_as_of date) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO '' AS $$
DECLARE p erp_private.ledger_periods; r jsonb;
BEGIN
 SELECT * INTO p FROM erp_private.ledger_periods WHERE period_id=p_period_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'That ledger year does not exist.' USING ERRCODE='23514'; END IF;
 IF NOT erp_private.project_allowed(p.project_id) OR (erp_private.actor()).category_code IN('INTERN','ADMIN') THEN RAISE EXCEPTION 'The tax planning status is for staff who prepare or review reports.' USING ERRCODE='42501'; END IF;
 IF p_as_of<p.starts_on OR p_as_of>p.ends_on THEN RAISE EXCEPTION 'Choose a date inside this financial year.' USING ERRCODE='23514'; END IF;
 SELECT jsonb_object_agg(w.label, w.v) INTO r FROM (
  SELECT x.label, jsonb_build_object('from',x.from_d,'to',p_as_of,
   'income',coalesce(sum(l.credit-l.debit) FILTER (WHERE l.account_code LIKE '4%'),0),
   'expenses',coalesce(sum(l.debit-l.credit) FILTER (WHERE l.account_code LIKE '6%'),0),
   'output_vat',coalesce(sum(l.credit-l.debit) FILTER (WHERE l.account_code='21020'),0),
   'input_vat',coalesce(sum(l.debit-l.credit) FILTER (WHERE l.account_code='10160'),0),
   'gross_pay',coalesce(sum(l.debit-l.credit) FILTER (WHERE l.account_code='60000'),0),
   'employer_nssf',coalesce(sum(l.debit-l.credit) FILTER (WHERE l.account_code='60050'),0),
   'employer_ahl',coalesce(sum(l.debit-l.credit) FILTER (WHERE l.account_code='60060'),0),
   'nita_cost',coalesce(sum(l.debit-l.credit) FILTER (WHERE l.account_code='60070'),0),
   'paye',coalesce(sum(l.credit-l.debit) FILTER (WHERE l.account_code='21600'),0),
   'shif',coalesce(sum(l.credit-l.debit) FILTER (WHERE l.account_code='21601'),0),
   'ahl',coalesce(sum(l.credit-l.debit) FILTER (WHERE l.account_code='21602'),0),
   'nssf',coalesce(sum(l.credit-l.debit) FILTER (WHERE l.account_code='21603'),0),
   'nita',coalesce(sum(l.credit-l.debit) FILTER (WHERE l.account_code='21604'),0),
   'net_wages',coalesce(sum(l.credit-l.debit) FILTER (WHERE l.account_code='21610'),0),
   'wht',coalesce(sum(l.credit-l.debit) FILTER (WHERE l.account_code='21606'),0)) v
  FROM (VALUES ('month',date_trunc('month',p_as_of)::date),('ytd',p.starts_on)) x(label,from_d)
  LEFT JOIN (SELECT j.journal_date d,ll.account_code,ll.debit,ll.credit FROM erp_private.ledger_lines ll JOIN erp_private.ledger_journals j ON j.journal_id=ll.journal_id WHERE j.period_id=p_period_id AND j.status='Posted' AND j.kind<>'Opening') l
   ON l.d BETWEEN x.from_d AND p_as_of
  GROUP BY x.label,x.from_d) w;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION erp_private.tax_planning_status(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.tax_planning_status(uuid,date) TO erp_api;

-- A staff member's sign-in ID, shown to signed-in staff only (same guard as erp_private.staff_name).
CREATE OR REPLACE FUNCTION erp_private.staff_login_id(p_staff_id uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT s.login_id FROM erp_private.staff_members s WHERE s.staff_id=p_staff_id AND s.deleted_at IS NULL AND (erp_private.actor()).staff_id IS NOT NULL AND (erp_private.actor()).category_code NOT IN('INTERN','ADMIN')
$$;
REVOKE ALL ON FUNCTION erp_private.staff_login_id(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.staff_login_id(uuid) TO erp_api;

-- Lookup by the printed reference, for signed-in staff only. Returns who generated the report, who confirmed the Tax Lead position, sign-off and filing events and the fingerprint.
CREATE OR REPLACE FUNCTION erp_private.tax_status_lookup(p_reference text) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO '' AS $$
DECLARE k erp_private.ledger_report_packs; r jsonb;
BEGIN
 IF (erp_private.actor()).category_code IN('INTERN','ADMIN') THEN RAISE EXCEPTION 'The report lookup is for staff who prepare or review reports.' USING ERRCODE='42501'; END IF;
 SELECT * INTO k FROM erp_private.ledger_report_packs WHERE report_reference=upper(btrim(p_reference));
 IF NOT FOUND OR NOT erp_private.project_allowed(k.project_id) THEN RAISE EXCEPTION 'Report reference not found.' USING ERRCODE='P0002'; END IF;
 SELECT jsonb_build_object('reference',k.report_reference,'as_of',k.as_of,'fingerprint',k.fingerprint,'generated_at',k.generated_at,
  'generated_by_name',erp_private.staff_name(k.generated_by),'generated_by_staff_id',erp_private.staff_login_id(k.generated_by),
  'events',coalesce((SELECT jsonb_agg(jsonb_build_object('event',e.event,'by',erp_private.staff_name(e.actor_id),'staff_id',erp_private.staff_login_id(e.actor_id),'at',e.occurred_at,'filed_on',e.filed_on,'reference',e.reference) ORDER BY e.occurred_at) FROM erp_private.ledger_report_pack_events e WHERE e.pack_id=k.pack_id),'[]'::jsonb),
  'tax_lead_confirmed',EXISTS(SELECT 1 FROM erp_private.ledger_report_pack_events e WHERE e.pack_id=k.pack_id AND e.event='TaxLeadConfirmed')) INTO r;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION erp_private.tax_status_lookup(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.tax_status_lookup(text) TO erp_api;
