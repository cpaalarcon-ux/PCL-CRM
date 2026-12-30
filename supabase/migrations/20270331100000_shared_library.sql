-- Shared PDF library (review of 30 Dec 2026, part 2): policies, guidance and restricted publications that staff read in Nexus.
--  * A Manager or Partner prepares a version, chooses who may read it, and another authorised person publishes it.
--  * Readers get page images with their own name on them, never the PDF. Downloading and printing each need a grant from a Partner.
--  * Who may read is decided here, for every request. Files stay in the private bucket.
--  * Client records and personal staff records do not belong here.

CREATE TABLE erp_private.library_items(
 item_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 firm_id uuid NOT NULL REFERENCES erp_private.firms,
 owner_id uuid NOT NULL REFERENCES erp_private.staff_members,
 state text NOT NULL DEFAULT 'Active' CHECK(state IN('Active','Archived')),state_reason text CHECK(length(state_reason)<=500),
 legal_hold boolean NOT NULL DEFAULT false,legal_hold_reason text CHECK(length(legal_hold_reason)<=500),
 created_by uuid NOT NULL REFERENCES erp_private.staff_members,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1
);
CREATE INDEX library_items_firm_idx ON erp_private.library_items(firm_id);
CREATE INDEX library_items_owner_idx ON erp_private.library_items(owner_id);

CREATE TABLE erp_private.library_versions(
 version_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL UNIQUE,
 item_id uuid NOT NULL REFERENCES erp_private.library_items,
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 3 AND 200),description text CHECK(length(description)<=1000),
 category text NOT NULL CHECK(category IN('Firm policies and procedures','Technical and professional guidance','Restricted internal publications')),
 classification text NOT NULL CHECK(classification IN('General','Internal','Confidential')),
 version_label text NOT NULL CHECK(length(btrim(version_label)) BETWEEN 1 AND 40),change_note text CHECK(length(change_note)<=1000),
 effective_on date NOT NULL,review_on date NOT NULL,
 audience jsonb NOT NULL CHECK(jsonb_typeof(audience)='array' AND jsonb_array_length(audience) BETWEEN 1 AND 200),
 status text NOT NULL DEFAULT 'Draft' CHECK(status IN('Draft','In review','Published','Superseded','Withdrawn','Cancelled')),
 object_key text UNIQUE,file_name text CHECK(length(file_name)<=200),sha256 text CHECK(sha256 ~ '^[0-9a-f]{64}$'),file_size_bytes bigint CHECK(file_size_bytes>0),
 page_count int CHECK(page_count BETWEEN 1 AND 300),
 uploaded_by uuid NOT NULL REFERENCES erp_private.staff_members,submitted_at timestamptz,return_note text CHECK(length(return_note)<=1000),
 approved_by uuid REFERENCES erp_private.staff_members,published_at timestamptz,self_approved_reason text CHECK(length(self_approved_reason)<=1000),
 closed_by uuid REFERENCES erp_private.staff_members,closed_at timestamptz,closed_reason text CHECK(length(closed_reason)<=1000),
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1,
 CHECK(review_on>effective_on),
 CHECK(category<>'Restricted internal publications' OR classification='Confidential'),
 CHECK((object_key IS NULL)=(sha256 IS NULL) AND (object_key IS NULL)=(page_count IS NULL)),
 CHECK(status NOT IN('Published','Superseded') OR (approved_by IS NOT NULL AND published_at IS NOT NULL AND object_key IS NOT NULL))
);
CREATE UNIQUE INDEX library_versions_label ON erp_private.library_versions(item_id,lower(btrim(version_label))) WHERE status<>'Cancelled';
CREATE UNIQUE INDEX library_versions_one_published ON erp_private.library_versions(item_id) WHERE status='Published';
CREATE UNIQUE INDEX library_versions_one_open ON erp_private.library_versions(item_id) WHERE status IN('Draft','In review');

-- One picture of each page. Readers see these; the PDF stays closed.
CREATE TABLE erp_private.library_pages(
 version_id uuid NOT NULL REFERENCES erp_private.library_versions,page_no int NOT NULL CHECK(page_no BETWEEN 1 AND 300),
 object_key text NOT NULL UNIQUE,source_sha256 text NOT NULL CHECK(source_sha256 ~ '^[0-9a-f]{64}$'),
 width int NOT NULL CHECK(width BETWEEN 200 AND 2600),height int NOT NULL CHECK(height BETWEEN 200 AND 2600),
 created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(version_id,page_no)
);
CREATE TABLE erp_private.library_grants(
 grant_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),item_id uuid NOT NULL REFERENCES erp_private.library_items,
 staff_id uuid NOT NULL REFERENCES erp_private.staff_members,permission text NOT NULL CHECK(permission IN('Download','Print')),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 5 AND 500),expires_on date,
 granted_by uuid NOT NULL REFERENCES erp_private.staff_members,granted_at timestamptz NOT NULL DEFAULT now(),
 ended_by uuid REFERENCES erp_private.staff_members,ended_at timestamptz,CHECK((ended_by IS NULL)=(ended_at IS NULL))
);
CREATE UNIQUE INDEX library_grants_one ON erp_private.library_grants(item_id,staff_id,permission) WHERE ended_at IS NULL;
CREATE TABLE erp_private.library_events(
 event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,item_id uuid NOT NULL REFERENCES erp_private.library_items,
 version_id uuid NOT NULL REFERENCES erp_private.library_versions,staff_id uuid NOT NULL REFERENCES erp_private.staff_members,
 action text NOT NULL CHECK(action IN('Opened','Page','Downloaded','Printed','Refused')),detail text CHECK(length(detail)<=200),page_no int,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX library_events_item_idx ON erp_private.library_events(item_id,created_at DESC);

-- Is this person in the audience? Roles count inside the issuing firm. A team is a person and everyone who reports to them.
CREATE FUNCTION erp_private.library_in_audience(p_staff uuid,p_firm uuid,p_audience jsonb) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE s erp_private.staff_members;x jsonb;in_firm boolean;v text;
BEGIN
 SELECT * INTO s FROM erp_private.staff_members m WHERE m.staff_id=p_staff AND m.access_status='Active' AND m.deleted_at IS NULL;
 IF s.staff_id IS NULL OR s.category_code NOT IN('PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN') THEN RETURN false; END IF;
 in_firm:=EXISTS(SELECT 1 FROM erp_private.staff_firm_access a WHERE a.staff_id=p_staff AND a.firm_id=p_firm AND a.deleted_at IS NULL);
 FOR x IN SELECT value FROM jsonb_array_elements(p_audience) LOOP
  v:=x->>'value';
  CASE x->>'kind'
   WHEN 'All staff' THEN RETURN true;
   WHEN 'Firm' THEN IF EXISTS(SELECT 1 FROM erp_private.staff_firm_access a WHERE a.staff_id=p_staff AND a.firm_id=v::uuid AND a.deleted_at IS NULL) THEN RETURN true; END IF;
   WHEN 'Role' THEN IF s.category_code=v AND in_firm THEN RETURN true; END IF;
   WHEN 'Person' THEN IF p_staff=v::uuid THEN RETURN true; END IF;
   WHEN 'Team' THEN IF EXISTS(WITH RECURSIVE up AS(SELECT p_staff staff_id,ARRAY[p_staff] path
      UNION ALL SELECT m.manager_id,u.path||m.manager_id FROM erp_private.staff_members m JOIN up u ON m.staff_id=u.staff_id WHERE m.manager_id IS NOT NULL AND NOT m.manager_id=ANY(u.path) AND cardinality(u.path)<20)
      SELECT 1 FROM up WHERE staff_id=v::uuid) THEN RETURN true; END IF;
   ELSE NULL;
  END CASE;
 END LOOP;
 RETURN false;
END $$;

-- Who may see a version. Partners, its owner and the person who uploaded it keep the history; a Manager of the issuing firm sees what waits
-- for review unless it is confidential; everyone else sees what is published to them. A replaced version stays readable until the new one takes effect.
CREATE FUNCTION erp_private.library_may_see(p_staff uuid,p_version uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v erp_private.library_versions;i erp_private.library_items;cat text;
BEGIN
 SELECT * INTO v FROM erp_private.library_versions x WHERE x.version_id=p_version;IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO i FROM erp_private.library_items x WHERE x.item_id=v.item_id;
 SELECT s.category_code INTO cat FROM erp_private.staff_members s WHERE s.staff_id=p_staff AND s.access_status='Active' AND s.deleted_at IS NULL;
 IF cat IS NULL OR cat='ADMIN' THEN RETURN false; END IF;
 IF cat='PARTNER' OR p_staff IN(v.uploaded_by,i.owner_id) THEN RETURN true; END IF;
 IF v.status='In review' THEN RETURN cat='MANAGER' AND v.classification<>'Confidential' AND EXISTS(SELECT 1 FROM erp_private.staff_firm_access a WHERE a.staff_id=p_staff AND a.firm_id=i.firm_id AND a.deleted_at IS NULL); END IF;
 IF i.state<>'Active' THEN RETURN false; END IF;
 IF v.status='Published' OR (v.status='Superseded' AND EXISTS(SELECT 1 FROM erp_private.library_versions n WHERE n.item_id=v.item_id AND n.status='Published' AND n.effective_on>(now() AT TIME ZONE 'Africa/Nairobi')::date AND n.published_at=v.closed_at))
  THEN RETURN erp_private.library_in_audience(p_staff,i.firm_id,v.audience); END IF;
 RETURN false;
END $$;
CREATE FUNCTION erp_private.library_item_open(p_staff uuid,p_item uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 RETURN EXISTS(SELECT 1 FROM erp_private.library_items i JOIN erp_private.staff_members s ON s.staff_id=p_staff AND s.access_status='Active' AND s.deleted_at IS NULL WHERE i.item_id=p_item AND (s.category_code='PARTNER' OR i.created_by=p_staff OR i.owner_id=p_staff))
  OR EXISTS(SELECT 1 FROM erp_private.library_versions v WHERE v.item_id=p_item AND erp_private.library_may_see(p_staff,v.version_id));
END $$;
-- The names behind an audience, shown before publishing.
CREATE FUNCTION erp_private.library_recipients(p_firm uuid,p_audience jsonb) RETURNS TABLE(staff_id uuid,full_name text,category_code text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF NOT erp_private.is_leader() OR NOT erp_private.firm_allowed(p_firm) THEN RETURN; END IF;
 RETURN QUERY SELECT s.staff_id,s.full_name,s.category_code FROM erp_private.staff_members s WHERE s.access_status='Active' AND s.deleted_at IS NULL AND erp_private.library_in_audience(s.staff_id,p_firm,p_audience) ORDER BY s.full_name,s.staff_id;
END $$;
CREATE FUNCTION erp_private.library_granted(p_staff uuid,p_item uuid,p_permission text) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 RETURN EXISTS(SELECT 1 FROM erp_private.library_grants g WHERE g.item_id=p_item AND g.staff_id=p_staff AND g.permission=p_permission AND g.ended_at IS NULL AND (g.expires_on IS NULL OR g.expires_on>=(now() AT TIME ZONE 'Africa/Nairobi')::date));
END $$;

CREATE FUNCTION erp_private.library_item_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;cat text:=(erp_private.actor()).category_code;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.created_by IS DISTINCT FROM me OR NEW.state<>'Active' OR NEW.legal_hold THEN RAISE EXCEPTION 'A new publication starts active, by the person who adds it.' USING ERRCODE='23514'; END IF;
 ELSE
  IF (NEW.item_id,NEW.firm_id,NEW.created_by,NEW.created_at) IS DISTINCT FROM (OLD.item_id,OLD.firm_id,OLD.created_by,OLD.created_at) THEN RAISE EXCEPTION 'The issuing firm of a publication does not change.' USING ERRCODE='23514'; END IF;
  IF (NEW.legal_hold,NEW.legal_hold_reason) IS DISTINCT FROM (OLD.legal_hold,OLD.legal_hold_reason) AND (cat IS DISTINCT FROM 'PARTNER' OR length(btrim(coalesce(NEW.legal_hold_reason,'')))<5) THEN RAISE EXCEPTION 'A Partner sets or lifts a legal hold, with a reason.' USING ERRCODE='42501'; END IF;
  IF NEW.state<>OLD.state THEN
   IF OLD.legal_hold THEN RAISE EXCEPTION 'This publication is under a legal hold. A Partner lifts the hold first.' USING ERRCODE='23514'; END IF;
   IF length(btrim(coalesce(NEW.state_reason,'')))<5 THEN RAISE EXCEPTION 'Give the reason.' USING ERRCODE='23514'; END IF;
  END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM erp_private.staff_members s WHERE s.staff_id=NEW.owner_id AND s.category_code IN('PARTNER','MANAGER') AND (TG_OP='UPDATE' AND NEW.owner_id=OLD.owner_id OR s.access_status='Active' AND s.deleted_at IS NULL)) THEN RAISE EXCEPTION 'The owner is an active Manager or Partner.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER library_item_guard BEFORE INSERT OR UPDATE ON erp_private.library_items FOR EACH ROW EXECUTE FUNCTION erp_private.library_item_guard();

CREATE FUNCTION erp_private.library_version_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;cat text:=(erp_private.actor()).category_code;i erp_private.library_items;x jsonb;v text;
 content text[]:=ARRAY['title','description','category','classification','version_label','change_note','effective_on','review_on','object_key','file_name','sha256','file_size_bytes','page_count'];
BEGIN
 SELECT * INTO i FROM erp_private.library_items z WHERE z.item_id=NEW.item_id;
 IF TG_OP='INSERT' OR NEW.audience IS DISTINCT FROM OLD.audience OR NEW.classification<>OLD.classification THEN
  FOR x IN SELECT value FROM jsonb_array_elements(NEW.audience) LOOP
   v:=x->>'value';
   IF NOT coalesce(CASE x->>'kind' WHEN 'All staff' THEN true WHEN 'Role' THEN v IN('PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN')
     WHEN 'Firm' THEN EXISTS(SELECT 1 FROM erp_private.firms f WHERE f.firm_id::text=v AND f.deleted_at IS NULL) WHEN 'Person' THEN EXISTS(SELECT 1 FROM erp_private.staff_members s WHERE s.staff_id::text=v AND s.deleted_at IS NULL)
     WHEN 'Team' THEN EXISTS(SELECT 1 FROM erp_private.staff_members s WHERE s.staff_id::text=v AND s.deleted_at IS NULL) ELSE false END,false) THEN RAISE EXCEPTION 'Choose the readers from the list.' USING ERRCODE='23514'; END IF;
   IF x->>'kind'='All staff' AND NEW.classification='Confidential' THEN RAISE EXCEPTION 'A confidential or restricted publication cannot go to all staff. Choose a firm, role, team or named people.' USING ERRCODE='23514'; END IF;
  END LOOP;
 END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'Draft' OR NEW.uploaded_by IS DISTINCT FROM me OR NEW.approved_by IS NOT NULL OR NEW.object_key IS NOT NULL OR i.state<>'Active' THEN RAISE EXCEPTION 'A version starts as a draft of an active publication.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF (NEW.version_id,NEW.request_id,NEW.item_id,NEW.uploaded_by,NEW.created_at) IS DISTINCT FROM (OLD.version_id,OLD.request_id,OLD.item_id,OLD.uploaded_by,OLD.created_at) THEN RAISE EXCEPTION 'The publication and uploader of a version do not change.' USING ERRCODE='23514'; END IF;
 IF OLD.status<>'Draft' AND EXISTS(SELECT 1 FROM unnest(content) k WHERE to_jsonb(NEW)->k IS DISTINCT FROM to_jsonb(OLD)->k) THEN RAISE EXCEPTION 'Only a draft can be changed. Prepare a new version.' USING ERRCODE='23514'; END IF;
 IF OLD.status='Draft' AND me IS DISTINCT FROM OLD.uploaded_by AND NEW.status<>'Cancelled' THEN RAISE EXCEPTION 'The person who added this draft completes it.' USING ERRCODE='42501'; END IF;
 IF NEW.audience IS DISTINCT FROM OLD.audience AND NOT (OLD.status='Draft' OR (OLD.status='Published' AND NEW.status='Published' AND cat='PARTNER')) THEN RAISE EXCEPTION 'After publication a Partner changes who may read it.' USING ERRCODE='42501'; END IF;
 IF (NEW.approved_by,NEW.published_at,NEW.self_approved_reason) IS DISTINCT FROM (OLD.approved_by,OLD.published_at,OLD.self_approved_reason) AND NOT (OLD.status='In review' AND NEW.status='Published') THEN RAISE EXCEPTION 'The record of an approval does not change.' USING ERRCODE='23514'; END IF;
 IF NEW.status=OLD.status THEN RETURN NEW; END IF;
 IF OLD.status='Draft' AND NEW.status='In review' THEN
  IF NEW.object_key IS NULL OR (SELECT count(*) FROM erp_private.library_pages p WHERE p.version_id=NEW.version_id AND p.source_sha256=NEW.sha256)<>NEW.page_count THEN RAISE EXCEPTION 'Upload the PDF and wait until every page is ready.' USING ERRCODE='23514'; END IF;
 ELSIF OLD.status='In review' AND NEW.status='Draft' THEN
  IF length(btrim(coalesce(NEW.return_note,'')))<3 THEN RAISE EXCEPTION 'Say what needs to change.' USING ERRCODE='23514'; END IF;
 ELSIF OLD.status='In review' AND NEW.status='Published' THEN
  IF NEW.approved_by IS DISTINCT FROM me OR cat NOT IN('PARTNER','MANAGER') OR (NEW.classification='Confidential' AND cat<>'PARTNER') THEN RAISE EXCEPTION 'A Manager or Partner publishes. A confidential publication needs a Partner.' USING ERRCODE='42501'; END IF;
  IF me=OLD.uploaded_by AND (cat<>'PARTNER' OR length(btrim(coalesce(NEW.self_approved_reason,'')))<10) THEN RAISE EXCEPTION 'Another person publishes what you uploaded. A Partner who is alone gives a written reason.' USING ERRCODE='42501'; END IF;
  IF i.state<>'Active' THEN RAISE EXCEPTION 'This publication is archived.' USING ERRCODE='23514'; END IF;
  IF me<>OLD.uploaded_by AND NEW.self_approved_reason IS NOT NULL THEN RAISE EXCEPTION 'A reason is only for a Partner’s own upload.' USING ERRCODE='23514'; END IF;
  NEW.published_at:=now();
  UPDATE erp_private.library_versions o SET status='Superseded',closed_by=me,closed_at=now(),closed_reason='Replaced by version '||NEW.version_label WHERE o.item_id=NEW.item_id AND o.status='Published';
 ELSIF OLD.status='Published' AND NEW.status='Superseded' OR OLD.status IN('Draft','In review') AND NEW.status='Cancelled' OR OLD.status IN('Published','Superseded') AND NEW.status='Withdrawn' THEN
  IF NEW.closed_by IS DISTINCT FROM me OR NEW.closed_at IS NULL OR (NEW.status<>'Superseded' AND length(btrim(coalesce(NEW.closed_reason,'')))<5) THEN RAISE EXCEPTION 'Give the reason.' USING ERRCODE='23514'; END IF;
  IF NEW.status='Withdrawn' AND i.legal_hold THEN RAISE EXCEPTION 'This publication is under a legal hold. A Partner lifts the hold first.' USING ERRCODE='23514'; END IF;
 ELSE RAISE EXCEPTION 'That step does not follow from this version''s status.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER library_version_guard BEFORE INSERT OR UPDATE ON erp_private.library_versions FOR EACH ROW EXECUTE FUNCTION erp_private.library_version_guard();

-- Page pictures belong to the draft and the file they were made from. A draft with another file gets new ones.
CREATE FUNCTION erp_private.library_page_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v erp_private.library_versions;
BEGIN
 SELECT * INTO v FROM erp_private.library_versions x WHERE x.version_id=NEW.version_id FOR UPDATE;
 IF v.status<>'Draft' OR v.uploaded_by IS DISTINCT FROM (erp_private.actor()).staff_id OR NEW.source_sha256 IS DISTINCT FROM v.sha256 OR NEW.page_no>v.page_count THEN RAISE EXCEPTION 'Pages are added to your own draft, for the file it holds.' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER library_page_guard BEFORE INSERT OR UPDATE ON erp_private.library_pages FOR EACH ROW EXECUTE FUNCTION erp_private.library_page_guard();
CREATE FUNCTION erp_private.library_grant_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF (erp_private.actor()).category_code IS DISTINCT FROM 'PARTNER' THEN RAISE EXCEPTION 'A Partner gives and ends permission to download or print.' USING ERRCODE='42501'; END IF;
 IF TG_OP='UPDATE' AND ((NEW.grant_id,NEW.item_id,NEW.staff_id,NEW.permission,NEW.reason,NEW.expires_on,NEW.granted_by,NEW.granted_at) IS DISTINCT FROM (OLD.grant_id,OLD.item_id,OLD.staff_id,OLD.permission,OLD.reason,OLD.expires_on,OLD.granted_by,OLD.granted_at) OR OLD.ended_at IS NOT NULL OR NEW.ended_by IS DISTINCT FROM (erp_private.actor()).staff_id) THEN
  RAISE EXCEPTION 'A permission is ended, not changed.' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' AND (NEW.granted_by IS DISTINCT FROM (erp_private.actor()).staff_id OR NEW.ended_at IS NOT NULL) THEN RAISE EXCEPTION 'Say who gives the permission.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER library_grant_guard BEFORE INSERT OR UPDATE ON erp_private.library_grants FOR EACH ROW EXECUTE FUNCTION erp_private.library_grant_guard();
-- Every opening, page, copy and refusal is recorded. A refusal can be recorded without seeing the publication, so the item is filled in here.
CREATE FUNCTION erp_private.library_event_item() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 SELECT v.item_id INTO NEW.item_id FROM erp_private.library_versions v WHERE v.version_id=NEW.version_id;
 IF NEW.item_id IS NULL THEN RAISE EXCEPTION 'This publication is not available to your account.' USING ERRCODE='42501'; END IF;
 NEW.created_at:=now();RETURN NEW;
END $$;
CREATE TRIGGER library_event_item BEFORE INSERT ON erp_private.library_events FOR EACH ROW EXECUTE FUNCTION erp_private.library_event_item();
CREATE TRIGGER library_events_immutable BEFORE UPDATE OR DELETE ON erp_private.library_events FOR EACH ROW EXECUTE FUNCTION erp_private.reject_audit_change();

DO $do$ DECLARE t text;k text;BEGIN
 FOR t,k IN SELECT * FROM (VALUES('library_items','item_id'),('library_versions','version_id'),('library_pages',''),('library_grants','grant_id'),('library_events','')) v(a,b) LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);
  IF t<>'library_events' THEN EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t); END IF;
  IF k<>'' THEN EXECUTE format('CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.log_change(%L)',t,k); END IF;
  IF t IN('library_items','library_versions') THEN EXECUTE format('CREATE TRIGGER update_revision BEFORE UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.touch_revision()',t); END IF;
 END LOOP;
END $do$;
GRANT SELECT,INSERT,UPDATE ON erp_private.library_items,erp_private.library_versions,erp_private.library_pages,erp_private.library_grants TO erp_api;
GRANT SELECT,INSERT ON erp_private.library_events TO erp_api;
CREATE POLICY library_items_read ON erp_private.library_items FOR SELECT TO erp_api USING(created_by=(erp_private.actor()).staff_id OR erp_private.library_item_open((erp_private.actor()).staff_id,item_id));
CREATE POLICY library_items_add ON erp_private.library_items FOR INSERT TO erp_api WITH CHECK(erp_private.is_leader() AND erp_private.firm_allowed(firm_id) AND created_by=(erp_private.actor()).staff_id);
CREATE POLICY library_items_update ON erp_private.library_items FOR UPDATE TO erp_api USING(erp_private.is_leader() AND ((erp_private.actor()).category_code='PARTNER' OR owner_id=(erp_private.actor()).staff_id)) WITH CHECK(erp_private.is_leader());
CREATE POLICY library_versions_read ON erp_private.library_versions FOR SELECT TO erp_api USING(uploaded_by=(erp_private.actor()).staff_id OR erp_private.library_may_see((erp_private.actor()).staff_id,version_id));
CREATE POLICY library_versions_add ON erp_private.library_versions FOR INSERT TO erp_api WITH CHECK(erp_private.is_leader() AND uploaded_by=(erp_private.actor()).staff_id
 AND EXISTS(SELECT 1 FROM erp_private.library_items i WHERE i.item_id=library_versions.item_id AND ((erp_private.actor()).category_code='PARTNER' OR (erp_private.actor()).staff_id IN(i.owner_id,i.created_by))));
CREATE POLICY library_versions_update ON erp_private.library_versions FOR UPDATE TO erp_api USING(erp_private.is_leader() AND (uploaded_by=(erp_private.actor()).staff_id OR erp_private.library_may_see((erp_private.actor()).staff_id,version_id))) WITH CHECK(erp_private.is_leader());
CREATE POLICY library_pages_read ON erp_private.library_pages FOR SELECT TO erp_api USING(erp_private.library_may_see((erp_private.actor()).staff_id,version_id));
CREATE POLICY library_pages_write ON erp_private.library_pages FOR INSERT TO erp_api WITH CHECK(erp_private.is_leader());
CREATE POLICY library_pages_change ON erp_private.library_pages FOR UPDATE TO erp_api USING(erp_private.is_leader());
CREATE POLICY library_grants_read ON erp_private.library_grants FOR SELECT TO erp_api USING(staff_id=(erp_private.actor()).staff_id OR (erp_private.actor()).category_code='PARTNER');
CREATE POLICY library_grants_add ON erp_private.library_grants FOR INSERT TO erp_api WITH CHECK((erp_private.actor()).category_code='PARTNER');
CREATE POLICY library_grants_end ON erp_private.library_grants FOR UPDATE TO erp_api USING((erp_private.actor()).category_code='PARTNER');
CREATE POLICY library_events_read ON erp_private.library_events FOR SELECT TO erp_api USING((erp_private.actor()).category_code='PARTNER' OR (erp_private.is_leader() AND EXISTS(SELECT 1 FROM erp_private.library_items i WHERE i.item_id=library_events.item_id AND i.owner_id=(erp_private.actor()).staff_id)));
CREATE POLICY library_events_add ON erp_private.library_events FOR INSERT TO erp_api WITH CHECK(staff_id=(erp_private.actor()).staff_id AND (action='Refused' OR erp_private.library_may_see((erp_private.actor()).staff_id,version_id)));

-- Staff on pages: one name and the staff number, such as "Esther · PCL0002", never a category. The same rule as staff-numbers.mjs.
CREATE FUNCTION erp_private.staff_label(p_staff_id uuid) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE full_name text:=erp_private.staff_name(p_staff_id);number text;one text;
BEGIN
 IF full_name IS NULL THEN RETURN NULL; END IF;
 SELECT upper(s.login_id) INTO number FROM erp_private.staff_members s WHERE s.staff_id=p_staff_id;
 IF coalesce(number,'')='' THEN RETURN full_name; END IF;
 SELECT w INTO one FROM regexp_split_to_table(btrim(full_name),'\s+') WITH ORDINALITY x(w,n) WHERE length(regexp_replace(w,'[.,]','','g'))>1
  AND regexp_replace(w,'[.,]','','g') !~* '^(CPA|FCPA|CPS|CS|CIFA|CISA|MR|MRS|MS|MISS|DR|PROF|ENG|ADV|HON|REV|PST|PASTOR|SIR|MADAM|MADAME)$' ORDER BY n LIMIT 1;
 RETURN coalesce(one,full_name)||' · '||number;
END $$;
REVOKE ALL ON FUNCTION erp_private.staff_label(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.staff_label(uuid) TO erp_api;

REVOKE ALL ON FUNCTION erp_private.library_in_audience(uuid,uuid,jsonb),erp_private.library_may_see(uuid,uuid),erp_private.library_item_open(uuid,uuid),erp_private.library_recipients(uuid,jsonb),erp_private.library_granted(uuid,uuid,text),
 erp_private.library_item_guard(),erp_private.library_version_guard(),erp_private.library_page_guard(),erp_private.library_grant_guard(),erp_private.library_event_item() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.library_may_see(uuid,uuid),erp_private.library_item_open(uuid,uuid),erp_private.library_recipients(uuid,jsonb),erp_private.library_granted(uuid,uuid,text),
 erp_private.library_item_guard(),erp_private.library_version_guard(),erp_private.library_page_guard(),erp_private.library_grant_guard(),erp_private.library_event_item() TO erp_api;
