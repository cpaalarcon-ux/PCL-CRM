-- Service gates (service catalogue specification v2.0, sections 4, 5, 8).
-- 1. Firm gate: a firm licence belongs to one of the firms. Before this, one firm's licence counted for all of them. An entry recorded without a firm does not
--    count until a Partner says which firm it is for (once; the entry itself stays as it was).
-- 2. Independence and the appointment belong to one project. An entry recorded for the service as a whole stays in the history and no longer opens a project.
-- 3. A restricted service (RST-) needs all four gates: firm, practitioner, independence, acceptance. Its template cannot be approved, by anyone, until the firm and
--    the practitioner gates are met; independence and acceptance are then checked on each project.
-- 4. When a gate expires or is ended, the project takes no new task, no new person and no reassignment until it is renewed. Work already given stays where it is.
-- 5. CPD: structured and unstructured hours. For a restricted service the practitioner in charge must meet the CPD requirement when the project is activated or handed
--    over. It never stops daily work. It is checked only for a person with a verified ICPAK membership.
-- 6. A refused attempt to open a document is kept.
-- 7. The legal form of a firm is declared with its number of practitioners. A licence to practise (services of the Audit & Assurance group) is given only to a sole
--    proprietorship, a partnership or an LLP, so it cannot be recorded for, or count for, any other form or a firm whose form is not declared.
--    It is renewed every year, like the practising licence of a person, so an entry covers at most 13 months (issued in December for the year that follows).
-- Nothing is approved, verified or activated here.

CREATE FUNCTION erp_private.service_restricted(p_service text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$ SELECT coalesce(p_service LIKE 'RST-%',false) $$;
REVOKE ALL ON FUNCTION erp_private.service_restricted(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.service_restricted(text) TO erp_api;

ALTER TABLE erp_private.firm_practice_declarations ADD COLUMN legal_form text CHECK(legal_form IS NULL OR legal_form IN('Sole proprietorship','Partnership','LLP','Limited company'));
-- Why a firm cannot hold the licence a service needs; NULL when it can. The latest declaration that gives a legal form decides.
CREATE FUNCTION erp_private.firm_licence_block(p_service text,p_firm uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT CASE WHEN s.service_group<>'Audit & Assurance' THEN NULL
  WHEN f.form IS NULL THEN 'Declare the legal form of this firm first, under Firm size.'
  WHEN f.form NOT IN('Sole proprietorship','Partnership','LLP') THEN 'A licence to practise is given only to a sole proprietorship, a partnership or an LLP. This firm is declared as: '||f.form||'.' END
 FROM erp_private.services s LEFT JOIN LATERAL(SELECT d.legal_form form FROM erp_private.firm_practice_declarations d WHERE d.firm_id=p_firm AND d.legal_form IS NOT NULL ORDER BY d.declared_at DESC,d.declaration_id DESC LIMIT 1) f ON true
 WHERE s.service_code=p_service
$$;

CREATE FUNCTION erp_private.licence_term_block(p_service text,p_kind text,p_from date,p_to date) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT 'A licence to practise is renewed every year, so one entry covers at most 13 months. Use the last day printed on the licence.' FROM erp_private.services s
 WHERE s.service_code=p_service AND s.service_group='Audit & Assurance' AND p_kind IN('Firm licence','Practitioner authorization') AND p_to>p_from+396
$$;

-- All four gates for every restricted service.
INSERT INTO erp_private.service_eligibility_requirements(service_code,kind)
 SELECT s.service_code,k.kind FROM erp_private.services s CROSS JOIN (VALUES('Firm licence'),('Practitioner authorization'),('Technical competence'),('Independence and conflicts'),('Appointment')) k(kind)
 WHERE s.service_code LIKE 'RST-%' ON CONFLICT DO NOTHING;

ALTER TABLE erp_private.service_eligibility_records
 ADD COLUMN firm_id uuid REFERENCES erp_private.firms ON DELETE RESTRICT,
 ADD COLUMN project_id uuid REFERENCES erp_private.projects ON DELETE RESTRICT,
 ADD COLUMN branches text CHECK(branches IS NULL OR (kind='Firm licence' AND char_length(btrim(branches)) BETWEEN 2 AND 300)),
 ADD CONSTRAINT service_eligibility_firm_kind CHECK(firm_id IS NULL OR kind='Firm licence'),
 ADD CONSTRAINT service_eligibility_project_kind CHECK(project_id IS NULL OR kind IN('Independence and conflicts','Appointment'));
CREATE INDEX service_eligibility_records_firm_idx ON erp_private.service_eligibility_records(firm_id) WHERE firm_id IS NOT NULL;
CREATE INDEX service_eligibility_records_project_idx ON erp_private.service_eligibility_records(project_id) WHERE project_id IS NOT NULL;
DROP POLICY sel_rec_read ON erp_private.service_eligibility_records;
CREATE POLICY sel_rec_read ON erp_private.service_eligibility_records FOR SELECT TO erp_api USING((erp_private.actor()).category_code NOT IN('INTERN','ADMIN') AND (project_id IS NULL OR erp_private.project_allowed(project_id)));
DROP POLICY sel_rec_insert ON erp_private.service_eligibility_records;
CREATE POLICY sel_rec_insert ON erp_private.service_eligibility_records FOR INSERT TO erp_api WITH CHECK((erp_private.actor()).category_code IN('PARTNER','MANAGER') AND recorded_by=(erp_private.actor()).staff_id
 AND (firm_id IS NULL OR erp_private.firm_allowed(firm_id)) AND (project_id IS NULL OR erp_private.project_allowed(project_id)));
DROP POLICY sel_rec_update ON erp_private.service_eligibility_records;
CREATE POLICY sel_rec_update ON erp_private.service_eligibility_records FOR UPDATE TO erp_api USING((erp_private.actor()).category_code IN('PARTNER','MANAGER') AND (project_id IS NULL OR erp_private.project_allowed(project_id)))
 WITH CHECK((erp_private.actor()).category_code IN('PARTNER','MANAGER') AND (firm_id IS NULL OR erp_private.firm_allowed(firm_id)) AND (project_id IS NULL OR erp_private.project_allowed(project_id)));

CREATE OR REPLACE FUNCTION erp_private.service_eligibility_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE me uuid; cat text; why text; api boolean:=current_user='erp_api';
BEGIN
 IF api THEN me:=(erp_private.actor()).staff_id; cat:=(erp_private.actor()).category_code; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'Recorded' OR NEW.verified_by IS NOT NULL OR NEW.ended_by IS NOT NULL OR NEW.sole_partner_verify THEN RAISE EXCEPTION 'Record the evidence first; a Partner verifies it afterwards.' USING ERRCODE='23514'; END IF;
  IF NEW.kind='Firm licence' AND NEW.firm_id IS NULL THEN RAISE EXCEPTION 'Say which firm holds the licence.' USING ERRCODE='23514'; END IF;
  why:=erp_private.licence_term_block(NEW.service_code,NEW.kind,NEW.valid_from,NEW.expires_on); IF why IS NOT NULL THEN RAISE EXCEPTION '%',why USING ERRCODE='23514'; END IF;
  IF NEW.kind='Firm licence' THEN why:=erp_private.firm_licence_block(NEW.service_code,NEW.firm_id); IF why IS NOT NULL THEN RAISE EXCEPTION '%',why USING ERRCODE='23514'; END IF; END IF;
  IF NEW.kind IN('Independence and conflicts','Appointment') AND NOT EXISTS(SELECT 1 FROM erp_private.projects p WHERE p.project_id=NEW.project_id AND p.service_code=NEW.service_code AND p.deleted_at IS NULL) THEN
   RAISE EXCEPTION 'Choose the project this is for. Independence and the appointment are recorded for each project.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF ROW(NEW.service_code,NEW.kind,NEW.staff_id,NEW.project_id,NEW.branches,NEW.authority,NEW.reference,NEW.evidence_note,NEW.valid_from,NEW.expires_on,NEW.recorded_by,NEW.recorded_at) IS DISTINCT FROM ROW(OLD.service_code,OLD.kind,OLD.staff_id,OLD.project_id,OLD.branches,OLD.authority,OLD.reference,OLD.evidence_note,OLD.valid_from,OLD.expires_on,OLD.recorded_by,OLD.recorded_at) THEN
  RAISE EXCEPTION 'A recorded eligibility entry is never edited. End it with a reason and record a new one.' USING ERRCODE='23514';
 END IF;
 IF OLD.status='Ended' THEN RAISE EXCEPTION 'An ended entry stays as it was.' USING ERRCODE='23514'; END IF;
 IF NEW.firm_id IS DISTINCT FROM OLD.firm_id THEN
  IF OLD.firm_id IS NOT NULL OR NEW.status<>OLD.status OR ROW(NEW.verified_by,NEW.verified_at,NEW.verification_note,NEW.sole_partner_verify,NEW.ended_by,NEW.ended_at,NEW.ended_reason) IS DISTINCT FROM ROW(OLD.verified_by,OLD.verified_at,OLD.verification_note,OLD.sole_partner_verify,OLD.ended_by,OLD.ended_at,OLD.ended_reason) THEN
   RAISE EXCEPTION 'The firm of an entry is set once. End it with a reason and record a new one.' USING ERRCODE='23514'; END IF;
  IF api AND cat<>'PARTNER' THEN RAISE EXCEPTION 'A Partner says which firm an earlier entry is for.' USING ERRCODE='42501'; END IF;
  why:=coalesce(erp_private.firm_licence_block(NEW.service_code,NEW.firm_id),erp_private.licence_term_block(NEW.service_code,NEW.kind,NEW.valid_from,NEW.expires_on)||' End this entry and record the current licence.'); IF why IS NOT NULL THEN RAISE EXCEPTION '%',why USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF OLD.status='Recorded' AND NEW.status='Verified' THEN
  IF api THEN
   IF cat<>'PARTNER' THEN RAISE EXCEPTION 'A Partner verifies eligibility evidence.' USING ERRCODE='42501'; END IF;
   IF NEW.verified_by IS DISTINCT FROM me THEN RAISE EXCEPTION 'Verification is recorded under your own name.' USING ERRCODE='42501'; END IF;
   IF OLD.recorded_by IS NOT DISTINCT FROM me THEN
    IF NOT erp_private.sole_active_partner() OR NOT NEW.sole_partner_verify THEN RAISE EXCEPTION 'A different Partner verifies evidence you recorded, unless you are your firm''s only Partner.' USING ERRCODE='42501'; END IF;
   ELSIF NEW.sole_partner_verify THEN RAISE EXCEPTION 'That flag is set only when a sole Partner verifies their own entry.' USING ERRCODE='23514';
   END IF;
  END IF;
  IF ROW(NEW.ended_by,NEW.ended_at,NEW.ended_reason) IS DISTINCT FROM ROW(OLD.ended_by,OLD.ended_at,OLD.ended_reason) THEN RAISE EXCEPTION 'That change is not allowed.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.status='Ended' THEN
  IF api AND NEW.ended_by IS DISTINCT FROM me THEN RAISE EXCEPTION 'Ending is recorded under your own name.' USING ERRCODE='42501'; END IF;
  IF ROW(NEW.verified_by,NEW.verified_at,NEW.verification_note,NEW.sole_partner_verify) IS DISTINCT FROM ROW(OLD.verified_by,OLD.verified_at,OLD.verification_note,OLD.sole_partner_verify) THEN RAISE EXCEPTION 'That change is not allowed.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 RAISE EXCEPTION 'That change is not allowed.' USING ERRCODE='23514';
END $$;

-- What is missing today (Nairobi) for one service, practitioner in charge, handling firm and project. Empty means every gate it needs is met.
CREATE FUNCTION erp_private.eligibility_gaps(p_service text,p_owner uuid,p_firm uuid,p_project uuid) RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT coalesce(array_agg(r.kind ORDER BY r.kind),ARRAY[]::text[]) FROM erp_private.service_eligibility_requirements r
 WHERE r.service_code=p_service AND NOT EXISTS(
  SELECT 1 FROM erp_private.service_eligibility_records e
  WHERE e.service_code=r.service_code AND e.kind=r.kind AND e.status='Verified'
   AND e.valid_from<=(now() AT TIME ZONE 'Africa/Nairobi')::date AND e.expires_on>=(now() AT TIME ZONE 'Africa/Nairobi')::date
   AND CASE WHEN e.kind IN('Practitioner authorization','Technical competence') THEN e.staff_id=p_owner
    WHEN e.kind='Firm licence' THEN e.firm_id=p_firm AND erp_private.firm_licence_block(e.service_code,e.firm_id) IS NULL
    WHEN e.kind IN('Independence and conflicts','Appointment') THEN e.project_id=p_project ELSE true END)
$$;

-- The firm and practitioner gates of a service, before any project exists: NULL when one firm is licensed and one active person holds everything a practitioner needs.
CREATE FUNCTION erp_private.service_template_gate(p_service text) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 WITH live AS(SELECT e.* FROM erp_private.service_eligibility_records e WHERE e.service_code=p_service AND e.status='Verified'
   AND e.valid_from<=(now() AT TIME ZONE 'Africa/Nairobi')::date AND e.expires_on>=(now() AT TIME ZONE 'Africa/Nairobi')::date),
 need AS(SELECT kind FROM erp_private.service_eligibility_requirements WHERE service_code=p_service),
 person AS(SELECT m.staff_id FROM erp_private.staff_members m WHERE m.access_status='Active' AND m.deleted_at IS NULL
   AND NOT EXISTS(SELECT 1 FROM need n WHERE n.kind IN('Practitioner authorization','Technical competence') AND NOT EXISTS(SELECT 1 FROM live l WHERE l.kind=n.kind AND l.staff_id=m.staff_id)))
 SELECT nullif(concat_ws('; ',
  CASE WHEN EXISTS(SELECT 1 FROM need WHERE kind='Firm licence') AND NOT EXISTS(SELECT 1 FROM live WHERE kind='Firm licence' AND firm_id IS NOT NULL AND erp_private.firm_licence_block(p_service,firm_id) IS NULL) THEN 'no firm has a verified licence in date' END,
  CASE WHEN EXISTS(SELECT 1 FROM need WHERE kind IN('Practitioner authorization','Technical competence')) AND NOT EXISTS(SELECT 1 FROM person) THEN 'no practitioner has verified authorization and competence in date' END),'')
$$;

-- CPD. Hours count once another person has verified the entry.
ALTER TABLE erp_private.staff_credentials
 ADD COLUMN cpd_kind text CHECK(cpd_kind IS NULL OR cpd_kind IN('Structured','Unstructured')),
 ADD COLUMN cpd_service_code text REFERENCES erp_private.services ON DELETE RESTRICT,
 ADD CONSTRAINT staff_credentials_cpd_only CHECK(credential_type='CPD' OR (cpd_kind IS NULL AND cpd_service_code IS NULL));
CREATE INDEX staff_credentials_cpd_service_idx ON erp_private.staff_credentials(cpd_service_code) WHERE cpd_service_code IS NOT NULL;
CREATE FUNCTION erp_private.cpd_standing(p_staff uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date; y integer; member boolean; tot numeric; str numeric; three numeric; met boolean;
BEGIN
 y:=extract(year FROM today)::integer-1;
 SELECT EXISTS(SELECT 1 FROM erp_private.staff_credentials c WHERE c.staff_id=p_staff AND c.credential_type='ICPAK membership' AND c.status='Passed' AND c.verified_by IS NOT NULL AND c.deleted_at IS NULL AND (c.expiry_date IS NULL OR c.expiry_date>=today)) INTO member;
 SELECT coalesce(sum(c.cpd_hours) FILTER(WHERE extract(year FROM c.issue_date)=y),0),coalesce(sum(c.cpd_hours) FILTER(WHERE extract(year FROM c.issue_date)=y AND c.cpd_kind='Structured'),0),coalesce(sum(c.cpd_hours) FILTER(WHERE extract(year FROM c.issue_date) BETWEEN y-2 AND y),0)
  INTO tot,str,three FROM erp_private.staff_credentials c WHERE c.staff_id=p_staff AND c.credential_type='CPD' AND c.status='Passed' AND c.verified_by IS NOT NULL AND c.deleted_at IS NULL;
 met:=(tot>=40 AND str>=25) OR three>=120;
 RETURN jsonb_build_object('member',member,'year',y,'hours',tot,'structured',str,'three_years',three,'met',met,'state',CASE WHEN NOT member THEN 'Not checked' WHEN met THEN 'Met' ELSE 'Not met' END);
END $$;
-- Yes or no only, so that whoever activates the project learns nothing else about the person.
CREATE FUNCTION erp_private.service_cpd_block(p_service text,p_owner uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT CASE WHEN erp_private.service_restricted(p_service) AND p_owner IS NOT NULL AND erp_private.cpd_standing(p_owner)->>'state'='Not met' THEN 'CPD hours of the practitioner in charge' END
$$;
-- For Managers and Partners on the eligibility page.
CREATE FUNCTION erp_private.cpd_standings() RETURNS TABLE(staff_id uuid,standing jsonb) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT m.staff_id,erp_private.cpd_standing(m.staff_id) FROM erp_private.staff_members m
 WHERE (erp_private.actor()).category_code IN('PARTNER','MANAGER') AND m.deleted_at IS NULL AND m.access_status='Active'
  AND EXISTS(SELECT 1 FROM erp_private.service_eligibility_records e WHERE e.staff_id=m.staff_id AND e.status<>'Ended')
$$;

CREATE OR REPLACE FUNCTION erp_private.project_eligibility_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE gaps text[]; cpd text;
BEGIN
 IF NEW.status='Active' AND (TG_OP='INSERT' OR ROW(OLD.status,OLD.owner_staff_id,OLD.service_code,OLD.handling_firm_id) IS DISTINCT FROM ROW(NEW.status,NEW.owner_staff_id,NEW.service_code,NEW.handling_firm_id)) THEN
  gaps:=erp_private.eligibility_gaps(NEW.service_code,NEW.owner_staff_id,NEW.handling_firm_id,NEW.project_id);
  cpd:=erp_private.service_cpd_block(NEW.service_code,NEW.owner_staff_id);
  IF cpd IS NOT NULL THEN gaps:=gaps||cpd; END IF;
  IF array_length(gaps,1)>0 THEN RAISE EXCEPTION 'This service cannot be active yet. Missing, unverified or expired: %.',array_to_string(gaps,', ') USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER project_eligibility_guard ON erp_private.projects;
CREATE TRIGGER project_eligibility_guard BEFORE INSERT OR UPDATE OF status,owner_staff_id,service_code,handling_firm_id ON erp_private.projects FOR EACH ROW EXECUTE FUNCTION erp_private.project_eligibility_guard();
DROP FUNCTION erp_private.eligibility_gaps(text,uuid);

-- Why a project may not take new work now: NULL for a service without gates.
CREATE FUNCTION erp_private.project_gate_block(pid uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT 'New work on this project is stopped. Missing, unverified or expired: '||array_to_string(g.gaps,', ')||'. See Settings, Service eligibility.'
 FROM erp_private.projects p CROSS JOIN LATERAL(SELECT erp_private.eligibility_gaps(p.service_code,p.owner_staff_id,p.handling_firm_id,p.project_id) gaps) g
 WHERE p.project_id=pid AND EXISTS(SELECT 1 FROM erp_private.service_eligibility_requirements r WHERE r.service_code=p.service_code) AND array_length(g.gaps,1)>0
$$;
CREATE OR REPLACE FUNCTION erp_private.project_task_release_block(pid uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE project record; held_on date;
BEGIN
 SELECT p.client_id,p.status,p.client_hold INTO project
 FROM erp_private.projects p JOIN erp_private.clients c ON c.client_id=p.client_id
 WHERE p.project_id=pid AND p.deleted_at IS NULL AND c.deleted_at IS NULL;
 IF NOT FOUND THEN RETURN 'This project is unavailable.'; END IF;
 IF project.status<>'Active' THEN RETURN 'Project is '||project.status||'. Complete the engagement checks and activate it.'; END IF;
 IF project.client_hold IS NOT NULL THEN RETURN 'This project is on a client hold.'; END IF;
 IF current_user='erp_api' THEN
  held_on:=erp_private.onboarding_project_hold(pid);
 ELSE
  -- The background scheduler runs without a staff session.
  held_on:=erp_private.onboarding_hold_on(project.client_id);
 END IF;
 IF held_on IS NOT NULL THEN RETURN 'Projects are on hold because client onboarding is incomplete.'; END IF;
 RETURN erp_private.project_gate_block(pid);
END;
$$;
CREATE FUNCTION erp_private.task_service_gate() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE why text;
BEGIN
 IF NEW.project_id IS NULL OR NEW.assigned_to IS NULL OR (TG_OP='UPDATE' AND NEW.assigned_to IS NOT DISTINCT FROM OLD.assigned_to AND NEW.project_id IS NOT DISTINCT FROM OLD.project_id) THEN RETURN NEW; END IF;
 why:=erp_private.project_gate_block(NEW.project_id);
 IF why IS NOT NULL THEN RAISE EXCEPTION '%',why USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER service_gate BEFORE INSERT OR UPDATE OF assigned_to,project_id ON erp_private.tasks FOR EACH ROW EXECUTE FUNCTION erp_private.task_service_gate();
-- A draft project may be given its team, so that the people who collect the evidence can open it.
CREATE FUNCTION erp_private.assignment_service_gate() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE why text;
BEGIN
 IF NEW.deleted_at IS NOT NULL OR (TG_OP='UPDATE' AND OLD.deleted_at IS NULL) OR NOT EXISTS(SELECT 1 FROM erp_private.projects p WHERE p.project_id=NEW.project_id AND p.status='Active') THEN RETURN NEW; END IF;
 why:=erp_private.project_gate_block(NEW.project_id);
 IF why IS NOT NULL THEN RAISE EXCEPTION '%',why USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER service_gate BEFORE INSERT OR UPDATE OF deleted_at ON erp_private.project_assignments FOR EACH ROW EXECUTE FUNCTION erp_private.assignment_service_gate();

-- A restricted service has a template of its own, and the template is approved only when the firm and the practitioner gates are met. This holds for every role.
CREATE FUNCTION erp_private.service_template_restricted_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE s text; why text;
BEGIN
 IF TG_TABLE_NAME='service_template_services' THEN
  IF EXISTS(SELECT 1 FROM erp_private.service_template_services x WHERE x.template_id=NEW.template_id AND x.service_code<>NEW.service_code AND (erp_private.service_restricted(x.service_code) OR erp_private.service_restricted(NEW.service_code))) THEN
   RAISE EXCEPTION 'A restricted service has a template of its own.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.status='Approved' AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM 'Approved') THEN
  FOR s IN SELECT x.service_code FROM erp_private.service_template_services x WHERE x.template_id=NEW.template_id AND erp_private.service_restricted(x.service_code) LOOP
   why:=erp_private.service_template_gate(s);
   IF why IS NOT NULL THEN RAISE EXCEPTION 'This restricted service stays a draft: %.',why USING ERRCODE='23514'; END IF;
  END LOOP;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER restricted_guard BEFORE INSERT ON erp_private.service_template_services FOR EACH ROW EXECUTE FUNCTION erp_private.service_template_restricted_guard();
CREATE TRIGGER restricted_guard BEFORE INSERT OR UPDATE OF status ON erp_private.service_templates FOR EACH ROW EXECUTE FUNCTION erp_private.service_template_restricted_guard();

-- Refused attempts to open a document. The id is what was asked for, so it is not a link: it may not exist.
CREATE TABLE erp_private.document_access_refusals(
 refusal_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 document_id uuid NOT NULL,
 staff_id uuid NOT NULL REFERENCES erp_private.staff_members ON DELETE RESTRICT,
 reason text NOT NULL CHECK(char_length(reason) BETWEEN 1 AND 300),
 occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX document_access_refusals_when_idx ON erp_private.document_access_refusals(occurred_at DESC);
CREATE INDEX document_access_refusals_staff_idx ON erp_private.document_access_refusals(staff_id,occurred_at DESC);
ALTER TABLE erp_private.document_access_refusals ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.document_access_refusals FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.document_access_refusals FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON erp_private.document_access_refusals TO erp_api;
CREATE POLICY refusals_read ON erp_private.document_access_refusals FOR SELECT TO erp_api USING((erp_private.actor()).category_code='PARTNER');
CREATE POLICY refusals_insert ON erp_private.document_access_refusals FOR INSERT TO erp_api WITH CHECK(staff_id=(erp_private.actor()).staff_id);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON erp_private.document_access_refusals FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();

-- The settings register tells entries of different firms and projects apart, so the licence of one firm does not replace the licence of another in the list.
DO $$
DECLARE def text:=pg_get_functiondef('erp_private.settings_register()'::regprocedure); was text:=$q$COALESCE(e.staff_id::text,'firm')$q$; now_is text:=$q$COALESCE(e.staff_id::text,e.project_id::text,e.firm_id::text,'firm')$q$;
BEGIN
 IF position(was IN def)=0 THEN RAISE EXCEPTION 'The settings register changed; update this migration.'; END IF;
 EXECUTE replace(def,was,now_is);
END $$;

REVOKE ALL ON FUNCTION erp_private.eligibility_gaps(text,uuid,uuid,uuid),erp_private.service_template_gate(text),erp_private.cpd_standing(uuid),erp_private.service_cpd_block(text,uuid),erp_private.cpd_standings(),erp_private.project_gate_block(uuid),erp_private.firm_licence_block(text,uuid),erp_private.licence_term_block(text,text,date,date),
 erp_private.task_service_gate(),erp_private.assignment_service_gate(),erp_private.service_template_restricted_guard() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.eligibility_gaps(text,uuid,uuid,uuid),erp_private.service_template_gate(text),erp_private.service_cpd_block(text,uuid),erp_private.cpd_standings(),erp_private.project_gate_block(uuid),erp_private.firm_licence_block(text,uuid),erp_private.licence_term_block(text,text,date,date) TO erp_api;
