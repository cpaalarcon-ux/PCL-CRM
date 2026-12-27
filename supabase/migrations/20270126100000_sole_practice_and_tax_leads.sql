-- Release 2, part 2 (27 Dec 2026, approved by the Partner): who may approve.
-- 1. Sole practice: where a firm has declared one practitioner and has one active Partner, that Partner may prepare and approve ordinary journals,
--    source summaries and reports as well, always with a recorded reason. Staff never can. A firm that has declared two or more practitioners is a
--    partnership: nobody there approves their own work, including charts, tax profiles, opening balances and tax returns.
-- 2. Tax rules: any Partner approves; a Manager approves only while named as a Tax Lead for all clients, for the taxes and dates named.
--    This replaces the 2 Dec 2026 rule that every Manager is a Tax Lead. The person who prepared a rule still never approves it.

-- The firm's latest declared number of practitioners, or NULL when nothing is declared.
CREATE FUNCTION erp_private.firm_practitioners(p_firm uuid) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT d.practitioners FROM erp_private.firm_practice_declarations d WHERE d.firm_id=p_firm ORDER BY d.declared_at DESC,d.declaration_id DESC LIMIT 1
$$;
CREATE FUNCTION erp_private.sole_practice(p_firm uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((erp_private.actor()).category_code='PARTNER' AND erp_private.firm_practitioners(p_firm)=1 AND erp_private.firm_active_partners(p_firm)=1
  AND EXISTS(SELECT 1 FROM erp_private.staff_firm_access f WHERE f.firm_id=p_firm AND f.staff_id=(erp_private.actor()).staff_id AND f.deleted_at IS NULL),false)
$$;
CREATE FUNCTION erp_private.sole_practice_project(p_project uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT erp_private.project_allowed(p.project_id) AND erp_private.sole_practice(p.handling_firm_id) FROM erp_private.projects p WHERE p.project_id=p_project),false)
$$;
-- True when any firm handling this client has declared two or more practitioners.
CREATE FUNCTION erp_private.client_in_partnership(p_client uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM (SELECT l.firm_id FROM erp_private.client_firm_links l WHERE l.client_id=p_client AND l.deleted_at IS NULL
   UNION SELECT p.handling_firm_id FROM erp_private.projects p WHERE p.client_id=p_client AND p.deleted_at IS NULL) f WHERE erp_private.firm_practitioners(f.firm_id)>1)
$$;
REVOKE ALL ON FUNCTION erp_private.firm_practitioners(uuid),erp_private.sole_practice(uuid),erp_private.sole_practice_project(uuid),erp_private.client_in_partnership(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.sole_practice_project(uuid) TO erp_api;

ALTER TABLE erp_private.self_approval_overrides DROP CONSTRAINT self_approval_overrides_record_kind_check;
ALTER TABLE erp_private.self_approval_overrides ADD CONSTRAINT self_approval_overrides_record_kind_check CHECK(record_kind IN('CLIENT_CHART','TAX_PROFILE','OPENING_TB','TAX_RETURN','JOURNAL','SOURCE_SUMMARY','REPORT','CLIENT_TAX_REPORT'));
ALTER TABLE erp_private.self_approval_overrides DROP CONSTRAINT self_approval_overrides_table_name_check;
ALTER TABLE erp_private.self_approval_overrides ADD CONSTRAINT self_approval_overrides_table_name_check CHECK(table_name IN('client_chart_versions','client_tax_profiles','ledger_journals','tax_cases','period_imports','ledger_report_reviews','ledger_report_packs'));

ALTER TABLE erp_private.period_imports ADD COLUMN self_approval_override_id uuid REFERENCES erp_private.self_approval_overrides;
ALTER TABLE erp_private.ledger_report_reviews ADD COLUMN self_approval_override_id uuid REFERENCES erp_private.self_approval_overrides;
ALTER TABLE erp_private.ledger_report_pack_events DROP CONSTRAINT ledger_report_pack_events_check1;
ALTER TABLE erp_private.ledger_report_pack_events ADD CONSTRAINT ledger_report_pack_events_check1 CHECK(event IN('Signed','Confirmed') OR NOT sole_partner_approval);
CREATE INDEX period_imports_self_approval_idx ON erp_private.period_imports(self_approval_override_id) WHERE self_approval_override_id IS NOT NULL;
CREATE INDEX ledger_report_reviews_self_approval_idx ON erp_private.ledger_report_reviews(self_approval_override_id) WHERE self_approval_override_id IS NOT NULL;

DO $patch$
DECLARE def text;patched text;c record;n integer;
BEGIN
 -- The report review's own check: the preparer may be the reviewer only when approved under a recorded override.
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='erp_private.ledger_report_reviews'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%reviewed_by <> prepared_by%' LOOP
  EXECUTE format('ALTER TABLE erp_private.ledger_report_reviews DROP CONSTRAINT %I',c.conname);n:=coalesce(n,0)+1; END LOOP;
 IF n IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'ledger_report_reviews: reviewer check not found'; END IF;
 ALTER TABLE erp_private.ledger_report_reviews ADD CONSTRAINT ledger_report_reviews_reviewer_check CHECK(status='Submitted' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL
  AND (reviewed_by<>prepared_by OR (status='Approved' AND self_approval_override_id IS NOT NULL)) AND length(btrim(coalesce(review_note,'')))>=10));

 def:=pg_get_functiondef('erp_private.self_approval_flag_guard()'::regprocedure);
 patched:=replace(def,$a$ARRAY['Approved','Verified','Posted','Active','Locked']$a$,$a$ARRAY['Approved','Verified','Posted','Active','Locked','Confirmed']$a$);
 IF patched=def THEN RAISE EXCEPTION 'self_approval_flag_guard: status list not found'; END IF;EXECUTE patched;

 def:=pg_get_functiondef('erp_private.ledger_report_review_guard()'::regprocedure);
 patched:=replace(def,'OR a.staff_id=OLD.prepared_by OR','OR (a.staff_id=OLD.prepared_by AND NOT (NEW.status=''Approved'' AND erp_private.self_approval_allowed(''ledger_report_reviews'',OLD.review_id,NEW.self_approval_override_id))) OR');
 IF patched=def THEN RAISE EXCEPTION 'ledger_report_review_guard: reviewer rule not found'; END IF;EXECUTE patched;

 def:=pg_get_functiondef('erp_private.period_import_guard()'::regprocedure);
 patched:=replace(def,$a$'SUPERVISOR') OR a.staff_id=OLD.prepared_by OR$a$,$a$'SUPERVISOR') OR (a.staff_id=OLD.prepared_by AND NOT (NEW.status='Confirmed' AND erp_private.self_approval_allowed('period_imports',OLD.import_id,NEW.self_approval_override_id))) OR$a$);
 IF patched=def THEN RAISE EXCEPTION 'period_import_guard: reviewer rule not found'; END IF;EXECUTE patched;

 -- The override function decides which journals qualify, so the ledger guard only asks for a valid override.
 def:=pg_get_functiondef('erp_private.ledger_row_guard()'::regprocedure);
 patched:=replace(def,$a$NEW.status='Posted' AND NEW.kind='Opening' AND erp_private.self_approval_allowed$a$,$a$NEW.status='Posted' AND erp_private.self_approval_allowed$a$);
 IF patched=def THEN RAISE EXCEPTION 'ledger_row_guard: self-approval rule not found'; END IF;EXECUTE patched;

 def:=pg_get_functiondef('erp_private.ledger_report_pack_event_guard()'::regprocedure);
 patched:=replace(def,$a$  -- Always an independent confirmation: there is no sole-Partner exception for this report.
  IF NEW.actor_id=k.generated_by THEN RAISE EXCEPTION 'Someone else confirms a report you generated.' USING ERRCODE='23514'; END IF;
  IF NEW.sole_partner_approval THEN RAISE EXCEPTION 'A client tax report has no sole-Partner confirmation.' USING ERRCODE='23514'; END IF;$a$,
 $a$  -- An independent confirmation, except in a declared sole practice, where the Partner records a reason in the same step.
  IF NEW.actor_id=k.generated_by THEN
   IF NOT NEW.sole_partner_approval OR NOT EXISTS(SELECT 1 FROM erp_private.self_approval_overrides o WHERE o.table_name='ledger_report_packs' AND o.record_key=k.pack_id AND erp_private.self_approval_allowed('ledger_report_packs',k.pack_id,o.override_id)) THEN
    RAISE EXCEPTION 'Someone else confirms a report you generated.' USING ERRCODE='23514'; END IF;
  ELSIF NEW.sole_partner_approval THEN RAISE EXCEPTION 'That flag is set only when a sole practitioner confirms what they generated.' USING ERRCODE='23514'; END IF;$a$);
 IF patched=def THEN RAISE EXCEPTION 'ledger_report_pack_event_guard: confirmation rule not found'; END IF;EXECUTE patched;

 -- The override register: the new record kinds, and no self-approval at all in a declared partnership.
 def:=pg_get_functiondef('erp_private.record_self_approval_override(text,uuid,text)'::regprocedure);
 patched:=replace(def,$a$IF j.journal_id IS NULL OR j.kind<>'Opening' OR j.status<>'Submitted' THEN RAISE EXCEPTION 'Only a submitted opening TB can be approved and posted with an override' USING ERRCODE='23514'; END IF;$a$,
  $a$IF j.journal_id IS NULL OR j.status<>'Submitted' THEN RAISE EXCEPTION 'Only a submitted entry can be approved and posted with an override' USING ERRCODE='23514'; END IF;
  IF j.kind<>'Opening' AND NOT erp_private.sole_practice_project(j.project_id) THEN RAISE EXCEPTION 'A different Manager or Partner must review the submitted journal. Only the Partner of a firm declared as a sole practice may post their own.' USING ERRCODE='42501'; END IF;$a$);
 IF patched=def THEN RAISE EXCEPTION 'record_self_approval_override: opening rule not found'; END IF;def:=patched;
 patched:=replace(def,$a$v_kind:='OPENING_TB';v_preparer:=a.staff_id IN (j.prepared_by,j.last_prepared_by);v_label:='Opening TB '||j.reference;$a$,
  $a$v_kind:=CASE WHEN j.kind='Opening' THEN 'OPENING_TB' ELSE 'JOURNAL' END;v_preparer:=a.staff_id IN (j.prepared_by,j.last_prepared_by);v_label:=CASE WHEN j.kind='Opening' THEN 'Opening TB ' ELSE j.kind||' journal ' END||j.reference;$a$);
 IF patched=def THEN RAISE EXCEPTION 'record_self_approval_override: opening label not found'; END IF;def:=patched;
 patched:=replace(def,$a$ ELSE
  RAISE EXCEPTION 'This record cannot be self-approved'$a$,$a$ ELSIF p_table IN('period_imports','ledger_report_reviews','ledger_report_packs') THEN
  IF p_table='period_imports' THEN
   SELECT i.client_id,i.project_id,i.prepared_by=a.staff_id,i.kind||' summary '||i.starts_on::text||' to '||i.ends_on::text,'SOURCE_SUMMARY' INTO v_client,v_project,v_preparer,v_label,v_kind
    FROM erp_private.period_imports i WHERE i.import_id=p_key AND i.status='Submitted';
  ELSIF p_table='ledger_report_reviews' THEN
   SELECT p.client_id,r.project_id,r.prepared_by=a.staff_id,r.report_kind||' report as at '||r.as_of::text,'REPORT' INTO v_client,v_project,v_preparer,v_label,v_kind
    FROM erp_private.ledger_report_reviews r JOIN erp_private.projects p USING(project_id) WHERE r.review_id=p_key AND r.status='Submitted';
  ELSE
   SELECT k.client_id,k.project_id,k.generated_by=a.staff_id,'Client tax report '||k.report_reference,'CLIENT_TAX_REPORT' INTO v_client,v_project,v_preparer,v_label,v_kind
    FROM erp_private.ledger_report_packs k WHERE k.pack_id=p_key AND k.pack_kind='Client tax report'
     AND NOT EXISTS(SELECT 1 FROM erp_private.ledger_report_pack_events e WHERE e.pack_id=k.pack_id AND e.event='Confirmed');
  END IF;
  IF v_client IS NULL THEN RAISE EXCEPTION 'Only a record waiting for review can be approved' USING ERRCODE='23514'; END IF;
  IF NOT erp_private.sole_practice_project(v_project) THEN RAISE EXCEPTION 'A different Manager or Partner must review this. Only the Partner of a firm declared as a sole practice may approve their own.' USING ERRCODE='42501'; END IF;
 ELSE
  RAISE EXCEPTION 'This record cannot be self-approved'$a$);
 IF patched=def THEN RAISE EXCEPTION 'record_self_approval_override: record list not found'; END IF;def:=patched;
 patched:=replace(def,$a$v_preparer boolean;v_id uuid;$a$,$a$v_preparer boolean;v_id uuid;v_project uuid;$a$);
 IF patched=def THEN RAISE EXCEPTION 'record_self_approval_override: variables not found'; END IF;def:=patched;
 patched:=replace(def,$a$ IF NOT v_preparer THEN$a$,$a$ IF erp_private.client_in_partnership(v_client) THEN RAISE EXCEPTION 'This firm is a partnership, so a Partner or Manager who did not prepare the work approves it.' USING ERRCODE='42501'; END IF;
 IF NOT v_preparer THEN$a$);
 IF patched=def THEN RAISE EXCEPTION 'record_self_approval_override: preparer rule not found'; END IF;EXECUTE patched;
END $patch$;
CREATE TRIGGER aa_self_approval_flag BEFORE INSERT OR UPDATE ON erp_private.period_imports FOR EACH ROW EXECUTE FUNCTION erp_private.self_approval_flag_guard('import_id');
CREATE TRIGGER aa_self_approval_flag BEFORE INSERT OR UPDATE ON erp_private.ledger_report_reviews FOR EACH ROW EXECUTE FUNCTION erp_private.self_approval_flag_guard('review_id');

-- A tax return: the declaration of a sole practice is enough; the older firm policy switch still works for a firm that has declared nothing.
CREATE OR REPLACE FUNCTION erp_private.tax_return_self_approval_available() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(erp_private.sole_active_partner(),false) AND (
  coalesce((SELECT s.value='true' AND s.updated_by IS NOT NULL FROM erp_private.system_settings s WHERE s.key='SOLE_PRACTITIONER_EXEMPTION'),false)
  OR EXISTS(SELECT 1 FROM erp_private.staff_firm_access f WHERE f.staff_id=(erp_private.actor()).staff_id AND f.deleted_at IS NULL AND erp_private.sole_practice(f.firm_id)))
$$;

-- 2. Tax Leads: Partners or Managers, each with their taxes (none listed means every tax) and dates.
ALTER TABLE erp_private.engagement_tax_managers ADD COLUMN tax_types text[] NOT NULL DEFAULT '{}',
 ADD COLUMN starts_on date NOT NULL DEFAULT (now() AT TIME ZONE 'Africa/Nairobi')::date, ADD COLUMN ends_on date,
 ADD CONSTRAINT engagement_tax_managers_dates_check CHECK(ends_on IS NULL OR ends_on>=starts_on);
UPDATE erp_private.engagement_tax_managers SET starts_on=(assigned_at AT TIME ZONE 'Africa/Nairobi')::date;

-- p_type NULL asks whether the person may approve any tax rule at all. A rule applies to every client, so only a firm-wide lead approves rules.
CREATE FUNCTION erp_private.tax_rules_approver_for(p_type text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT a.category_code='PARTNER' OR (a.category_code='MANAGER' AND (
   EXISTS(SELECT 1 FROM erp_private.engagement_tax_managers m WHERE m.staff_id=a.staff_id AND m.project_id IS NULL AND m.ended_at IS NULL
     AND m.starts_on<=t.today AND (m.ends_on IS NULL OR m.ends_on>=t.today) AND (p_type IS NULL OR m.tax_types='{}' OR p_type=ANY(m.tax_types)))
   OR EXISTS(SELECT 1 FROM erp_private.staff_capabilities x WHERE x.staff_id=a.staff_id AND x.capability='APPROVE_TAX_RULES' AND x.deleted_at IS NULL AND (x.expires_on IS NULL OR x.expires_on>=t.today))))
  FROM (SELECT (erp_private.actor()).*) a,(SELECT (now() AT TIME ZONE 'Africa/Nairobi')::date AS today) t WHERE a.staff_id IS NOT NULL),false)
$$;
CREATE OR REPLACE FUNCTION erp_private.tax_rules_approver() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT erp_private.tax_rules_approver_for(NULL) $$;
REVOKE ALL ON FUNCTION erp_private.tax_rules_approver_for(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.tax_rules_approver_for(text) TO erp_api;

DO $patch$
DECLARE def text;patched text;
BEGIN
 def:=pg_get_functiondef('erp_private.tax_rule_lead_guard()'::regprocedure);
 patched:=replace(replace(def,'NOT erp_private.tax_rules_approver()','NOT erp_private.tax_rules_approver_for(NEW.tax_type)'),
  'by an Engagement Partner or by the designated Tax Manager who holds the APPROVE_TAX_RULES permission.','by a Partner, or by a Manager named as a Tax Lead for that tax.');
 IF patched NOT LIKE '%approver_for(NEW.tax_type)%' OR patched NOT LIKE '%named as a Tax Lead%' THEN RAISE EXCEPTION 'tax_rule_lead_guard: rule not found'; END IF;EXECUTE patched;
 def:=pg_get_functiondef('erp_private.suite_guard()'::regprocedure);
 patched:=replace(def,$a$AND NOT erp_private.tax_rules_approver() THEN RAISE EXCEPTION 'Partner approval required'$a$,$a$AND NOT erp_private.tax_rules_approver_for(NEW.tax_type) THEN RAISE EXCEPTION 'A Partner, or a Manager named as a Tax Lead for this tax, approves tax rules'$a$);
 IF patched=def THEN RAISE EXCEPTION 'suite_guard: tax rule not found'; END IF;EXECUTE patched;
END $patch$;

DROP FUNCTION erp_private.tax_manager_assign(uuid,uuid,text);
CREATE FUNCTION erp_private.tax_manager_assign(p_project uuid,p_staff uuid,p_reason text,p_taxes text[] DEFAULT '{}',p_from date DEFAULT NULL,p_to date DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members;t erp_private.staff_members;rid uuid;v_from date:=coalesce(p_from,(now() AT TIME ZONE 'Africa/Nairobi')::date);
BEGIN
 a:=erp_private.actor();
 IF a.staff_id IS NULL OR a.category_code<>'PARTNER' THEN RAISE EXCEPTION 'Only a Partner names a Tax Lead.' USING ERRCODE='42501'; END IF;
 IF p_project IS NOT NULL AND NOT erp_private.project_allowed(p_project) THEN RAISE EXCEPTION 'That engagement is unavailable to your account.' USING ERRCODE='42501'; END IF;
 SELECT * INTO t FROM erp_private.staff_members WHERE staff_id=p_staff AND deleted_at IS NULL;
 IF t.staff_id IS NULL OR t.access_status<>'Active' THEN RAISE EXCEPTION 'Choose an active staff member.' USING ERRCODE='23514'; END IF;
 IF t.category_code NOT IN('PARTNER','MANAGER') THEN RAISE EXCEPTION 'A Tax Lead is a Partner or a Manager. A Supervisor, Assistant or Intern cannot hold this role.' USING ERRCODE='23514'; END IF;
 IF char_length(btrim(coalesce(p_reason,'')))<10 THEN RAISE EXCEPTION 'Say why this person is the Tax Lead (at least 10 characters).' USING ERRCODE='23514'; END IF;
 IF p_to IS NOT NULL AND p_to<v_from THEN RAISE EXCEPTION 'The last date cannot be before the first date.' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.engagement_tax_managers WHERE staff_id=p_staff AND project_id IS NOT DISTINCT FROM p_project AND ended_at IS NULL) THEN RAISE EXCEPTION 'That person is already a Tax Lead for this scope. End the current entry first to change its taxes or dates.' USING ERRCODE='23505'; END IF;
 INSERT INTO erp_private.engagement_tax_managers(project_id,staff_id,assigned_by,reason,tax_types,starts_on,ends_on) VALUES(p_project,p_staff,a.staff_id,btrim(p_reason),coalesce(p_taxes,'{}'),v_from,p_to) RETURNING assignment_id INTO rid;
 RETURN rid;
END $$;
REVOKE ALL ON FUNCTION erp_private.tax_manager_assign(uuid,uuid,text,text[],date,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.tax_manager_assign(uuid,uuid,text,text[],date,date) TO erp_api;
-- One control unit invoice number belongs to one supplier invoice: the import looks it up across a client's earlier uploads.
create index if not exists workbook_rows_cu_invoice_idx on erp_private.workbook_rows(client_id,(normalized->>'cu_invoice')) where normalized->>'cu_invoice' is not null;
