-- One-page client tax report. It replaces the Tax planning status report: new reports are registered as pack kind 'Client tax report' with a
-- printed reference (CTR-<PIN>-<yyyymmdd>-<nn>) and the dates they cover. A Manager or Partner who did not generate the report confirms it;
-- a sole Partner in a firm with no active Manager may confirm their own, with a written reason that stays on record. Email and WhatsApp open only after that confirmation.
-- Tax planning status reports already issued stay in the register with their references and confirmations. Nothing here posts a journal,
-- changes a figure or edits an existing row.

ALTER TABLE erp_private.ledger_report_packs ADD COLUMN report_window jsonb;
COMMENT ON COLUMN erp_private.ledger_report_packs.report_window IS 'Client tax report only: basis, first day, period end, last day covered and financial year, so the same report can be rebuilt.';
ALTER TABLE erp_private.ledger_report_packs DROP CONSTRAINT ledger_report_packs_pack_kind_check;
ALTER TABLE erp_private.ledger_report_packs ADD CONSTRAINT ledger_report_packs_pack_kind_check CHECK (pack_kind = ANY (ARRAY['Monthly filing pack','Annual filing pack','Point-in-time status','Tax planning status','Client tax report']));
ALTER TABLE erp_private.ledger_report_packs DROP CONSTRAINT ledger_report_packs_report_kind_check;
ALTER TABLE erp_private.ledger_report_packs ADD CONSTRAINT ledger_report_packs_report_kind_check CHECK (report_kind IS NULL OR report_kind IN ('Month','Quarter','Year to date','Year end') OR (pack_kind = 'Client tax report' AND report_kind IN ('Week','Custom')));
ALTER TABLE erp_private.ledger_report_packs DROP CONSTRAINT ledger_report_packs_check3;
ALTER TABLE erp_private.ledger_report_packs ADD CONSTRAINT ledger_report_packs_check3 CHECK (pack_kind IN ('Annual filing pack','Tax planning status','Client tax report') OR file_format = 'xlsx');
ALTER TABLE erp_private.ledger_report_packs DROP CONSTRAINT ledger_report_packs_reference_check;
ALTER TABLE erp_private.ledger_report_packs ADD CONSTRAINT ledger_report_packs_reference_check CHECK (CASE pack_kind
 WHEN 'Tax planning status' THEN report_reference IS NOT NULL AND report_reference ~ '^TPS-[A-Z0-9]{6,20}-[0-9]{8}-[0-9]{2}$'
 WHEN 'Client tax report' THEN report_reference IS NOT NULL AND report_reference ~ '^CTR-[A-Z0-9]{6,20}-[0-9]{8}-[0-9]{2,}$'
 ELSE report_reference IS NULL END);
ALTER TABLE erp_private.ledger_report_packs ADD CONSTRAINT ledger_report_packs_client_report_check CHECK ((pack_kind = 'Client tax report') = (report_window IS NOT NULL) AND (pack_kind <> 'Client tax report' OR file_format = 'pdf'));

ALTER TABLE erp_private.ledger_report_pack_events DROP CONSTRAINT ledger_report_pack_events_event_check;
ALTER TABLE erp_private.ledger_report_pack_events ADD CONSTRAINT ledger_report_pack_events_event_check CHECK (event = ANY (ARRAY['Signed','Filed','TaxLeadConfirmed','Confirmed']));
ALTER TABLE erp_private.ledger_report_pack_events DROP CONSTRAINT ledger_report_pack_events_check1;
ALTER TABLE erp_private.ledger_report_pack_events ADD CONSTRAINT ledger_report_pack_events_check1 CHECK (event IN ('Signed','Confirmed') OR NOT sole_partner_approval);

-- True only when nobody else can confirm: the actor is the firm's only active Partner and the project's firm has no active Manager.
CREATE FUNCTION erp_private.sole_report_confirmer(p_project_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT erp_private.sole_active_partner() AND NOT EXISTS(
  SELECT 1 FROM erp_private.projects p JOIN erp_private.staff_firm_access f ON f.firm_id=p.handling_firm_id AND f.deleted_at IS NULL
  JOIN erp_private.staff_members m ON m.staff_id=f.staff_id AND m.category_code='MANAGER' AND m.access_status='Active' AND m.deleted_at IS NULL
  WHERE p.project_id=p_project_id)
$$;
REVOKE ALL ON FUNCTION erp_private.sole_report_confirmer(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.sole_report_confirmer(uuid) TO erp_api;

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
 IF NEW.event='Confirmed' THEN
  IF k.pack_kind<>'Client tax report' THEN RAISE EXCEPTION 'Only a client tax report takes this confirmation.' USING ERRCODE='23514'; END IF;
  IF actor_cat NOT IN('PARTNER','MANAGER') THEN RAISE EXCEPTION 'A Manager or Partner confirms the client tax report.' USING ERRCODE='23514'; END IF;
  IF NEW.actor_id=k.generated_by THEN
   IF actor_cat<>'PARTNER' OR NOT NEW.sole_partner_approval OR NOT erp_private.sole_report_confirmer(k.project_id) THEN RAISE EXCEPTION 'Someone else confirms a report you generated, unless you are the only Partner and the firm has no active Manager.' USING ERRCODE='23514'; END IF;
   IF char_length(btrim(coalesce(NEW.note,'')))<10 THEN RAISE EXCEPTION 'Write the reason for confirming your own report (at least 10 characters).' USING ERRCODE='23514'; END IF;
  ELSIF NEW.sole_partner_approval THEN RAISE EXCEPTION 'That flag is set only when a sole Partner confirms what they generated.' USING ERRCODE='23514';
  END IF;
  IF NEW.filed_on IS NOT NULL OR NEW.reference IS NOT NULL THEN RAISE EXCEPTION 'A confirmation carries no filing details.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF k.pack_kind='Client tax report' THEN RAISE EXCEPTION 'A client tax report is confirmed, not signed or filed.' USING ERRCODE='23514'; END IF;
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

-- The staff lookup finds both the new references and the ones already printed.
CREATE OR REPLACE FUNCTION erp_private.tax_status_lookup(p_reference text) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO '' AS $$
DECLARE k erp_private.ledger_report_packs; r jsonb;
BEGIN
 IF (erp_private.actor()).category_code IN('INTERN','ADMIN') THEN RAISE EXCEPTION 'The report lookup is for staff who prepare or review reports.' USING ERRCODE='42501'; END IF;
 SELECT * INTO k FROM erp_private.ledger_report_packs WHERE report_reference=upper(btrim(p_reference));
 IF NOT FOUND OR NOT erp_private.project_allowed(k.project_id) THEN RAISE EXCEPTION 'Report reference not found.' USING ERRCODE='P0002'; END IF;
 SELECT jsonb_build_object('reference',k.report_reference,'as_of',k.as_of,'fingerprint',k.fingerprint,'generated_at',k.generated_at,
  'generated_by_name',erp_private.staff_name(k.generated_by),'generated_by_staff_id',erp_private.staff_login_id(k.generated_by),
  'events',coalesce((SELECT jsonb_agg(jsonb_build_object('event',e.event,'by',erp_private.staff_name(e.actor_id),'staff_id',erp_private.staff_login_id(e.actor_id),'at',e.occurred_at,'filed_on',e.filed_on,'reference',e.reference) ORDER BY e.occurred_at) FROM erp_private.ledger_report_pack_events e WHERE e.pack_id=k.pack_id),'[]'::jsonb),
  'pack_kind',k.pack_kind,'report_window',k.report_window,
  'confirmed',EXISTS(SELECT 1 FROM erp_private.ledger_report_pack_events e WHERE e.pack_id=k.pack_id AND e.event IN('Confirmed','TaxLeadConfirmed')),
  'tax_lead_confirmed',EXISTS(SELECT 1 FROM erp_private.ledger_report_pack_events e WHERE e.pack_id=k.pack_id AND e.event='TaxLeadConfirmed')) INTO r;
 RETURN r;
END $$;

-- The weekday reminder keeps its schedule. It now covers client tax reports, and only the latest version for the same dates. The replaced
-- Tax planning status report no longer sends reminders, because it can no longer be generated again when its figures have moved on.
CREATE OR REPLACE FUNCTION erp_private.taxlead_reminder_scan(p_today date DEFAULT NULL) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r record; s record; n integer := 0; today date := coalesce(p_today, (now() AT TIME ZONE 'Africa/Nairobi')::date);
BEGIN
 IF extract(isodow FROM today) > 5 THEN RETURN 0; END IF;
 FOR r IN SELECT k.pack_id, k.generated_by, k.as_of, k.generated_at, k.project_id, c.company_name, p.handling_firm_id
  FROM erp_private.ledger_report_packs k
  JOIN erp_private.projects p ON p.project_id = k.project_id
  JOIN erp_private.clients c ON c.client_id = k.client_id
  WHERE k.pack_kind = 'Client tax report' AND (k.generated_at AT TIME ZONE 'Africa/Nairobi')::date <= today - 2
   AND NOT EXISTS (SELECT 1 FROM erp_private.ledger_report_pack_events e WHERE e.pack_id = k.pack_id AND e.event = 'Confirmed')
   AND NOT EXISTS (SELECT 1 FROM erp_private.ledger_report_packs n WHERE n.period_id = k.period_id AND n.pack_kind = k.pack_kind AND n.report_window = k.report_window AND n.generated_at > k.generated_at)
 LOOP
  FOR s IN SELECT m.staff_id FROM erp_private.staff_members m
   WHERE m.deleted_at IS NULL AND m.access_status = 'Active' AND (m.contract_end_date IS NULL OR m.contract_end_date >= today)
    AND m.category_code IN ('PARTNER','MANAGER') AND m.staff_id <> r.generated_by
    AND (m.category_code = 'PARTNER' OR EXISTS (SELECT 1 FROM erp_private.staff_firm_access a WHERE a.staff_id = m.staff_id AND a.firm_id = r.handling_firm_id AND a.deleted_at IS NULL))
  LOOP
   INSERT INTO erp_private.notifications(recipient_id, message, event_key)
    VALUES (s.staff_id, 'Client tax report for ' || r.company_name || ' (as of ' || to_char(r.as_of, 'DD Mon YYYY') || ') has waited ' || (today - (r.generated_at AT TIME ZONE 'Africa/Nairobi')::date)::text || ' days for a Manager or Partner to confirm it.',
     'taxlead:' || r.pack_id::text || ':' || s.staff_id::text || ':' || to_char(today, 'IYYY-IW'))
    ON CONFLICT (event_key) DO NOTHING;
   IF FOUND THEN n := n + 1; END IF;
  END LOOP;
 END LOOP;
 RETURN n;
END; $$;
