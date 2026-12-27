-- One firm-wide purchase mapping (person's decision, 27 Dec 2026). A routing code and TB code pair is proposed once by a Manager or Partner and approved once
-- by a Partner who did not propose it. It then serves every client. Each client's approved chart, business activity, stock rule and supplier blocks are still checked row by row.
-- A client's own record always wins: from the date its own approved mapping of the pair starts, only that mapping is used; an own mapping that was approved and then
-- withdrawn keeps the firm-wide one away on every date; and an exception keeps it away from a date. Like client mappings, a firm-wide mapping is dated, versioned,
-- never edited and never deleted. Nothing here posts anything.
CREATE TABLE erp_private.firm_routing_map(
 routing_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 version integer NOT NULL DEFAULT 1 CHECK(version>=1),
 routing_code text NOT NULL CHECK(routing_code=upper(btrim(routing_code)) AND routing_code ~ '^[A-Z][A-Z0-9_]{1,29}$'),
 item_code text NOT NULL CHECK(item_code ~ '^\d{5}$'),
 erp_account_code text NOT NULL REFERENCES erp_private.account_catalog(code) ON DELETE RESTRICT CHECK(erp_account_code=item_code),
 effective_from date NOT NULL,
 effective_to date CHECK(effective_to IS NULL OR effective_to>=effective_from),
 status text NOT NULL DEFAULT 'Draft' CHECK(status IN('Draft','Active','Inactive')),
 created_by uuid NOT NULL REFERENCES erp_private.staff_members,
 approved_by uuid REFERENCES erp_private.staff_members,
 approved_at timestamptz,
 closed_by uuid REFERENCES erp_private.staff_members,
 closed_at timestamptz,
 closed_reason text CHECK(closed_reason IS NULL OR char_length(btrim(closed_reason)) BETWEEN 10 AND 500),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 revision bigint NOT NULL DEFAULT 1,
 CHECK((approved_by IS NULL)=(approved_at IS NULL)),
 CHECK(approved_by IS NULL OR approved_by<>created_by),
 CHECK((status='Draft' AND approved_by IS NULL) OR (status='Active' AND approved_by IS NOT NULL) OR status='Inactive'),
 CHECK(status<>'Inactive' OR (closed_by IS NOT NULL AND closed_at IS NOT NULL AND closed_reason IS NOT NULL))
);
CREATE INDEX firm_routing_map_lookup_idx ON erp_private.firm_routing_map(routing_code,item_code,effective_from) WHERE status='Active';
CREATE INDEX firm_routing_map_account_idx ON erp_private.firm_routing_map(erp_account_code);
CREATE INDEX firm_routing_map_created_by_idx ON erp_private.firm_routing_map(created_by);
CREATE INDEX firm_routing_map_approved_by_idx ON erp_private.firm_routing_map(approved_by) WHERE approved_by IS NOT NULL;
CREATE INDEX firm_routing_map_closed_by_idx ON erp_private.firm_routing_map(closed_by) WHERE closed_by IS NOT NULL;

-- "Do not use the firm-wide mapping of this pair for this client, from this date."
CREATE TABLE erp_private.firm_routing_exceptions(
 exception_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 client_id uuid NOT NULL REFERENCES erp_private.clients ON DELETE RESTRICT,
 routing_code text NOT NULL CHECK(routing_code=upper(btrim(routing_code))),
 item_code text NOT NULL CHECK(item_code ~ '^\d{5}$'),
 effective_from date NOT NULL,
 reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 10 AND 500),
 created_by uuid NOT NULL REFERENCES erp_private.staff_members,
 created_at timestamptz NOT NULL DEFAULT now(),
 ended_by uuid REFERENCES erp_private.staff_members,
 ended_at timestamptz,
 end_reason text CHECK(end_reason IS NULL OR char_length(btrim(end_reason)) BETWEEN 10 AND 500),
 updated_at timestamptz NOT NULL DEFAULT now(),
 revision bigint NOT NULL DEFAULT 1,
 CHECK((ended_at IS NULL)=(ended_by IS NULL) AND (ended_at IS NULL)=(end_reason IS NULL))
);
CREATE UNIQUE INDEX firm_routing_exceptions_open_uidx ON erp_private.firm_routing_exceptions(client_id,routing_code,item_code) WHERE ended_at IS NULL;
CREATE INDEX firm_routing_exceptions_created_by_idx ON erp_private.firm_routing_exceptions(created_by);
CREATE INDEX firm_routing_exceptions_ended_by_idx ON erp_private.firm_routing_exceptions(ended_by) WHERE ended_by IS NOT NULL;

ALTER TABLE erp_private.firm_routing_map ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.firm_routing_map FORCE ROW LEVEL SECURITY;
ALTER TABLE erp_private.firm_routing_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_private.firm_routing_exceptions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.firm_routing_map,erp_private.firm_routing_exceptions FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON erp_private.firm_routing_map,erp_private.firm_routing_exceptions TO erp_api;
CREATE POLICY firm_routing_read ON erp_private.firm_routing_map FOR SELECT TO erp_api USING((erp_private.actor()).category_code NOT IN('INTERN','ADMIN'));
CREATE POLICY firm_routing_insert ON erp_private.firm_routing_map FOR INSERT TO erp_api WITH CHECK((erp_private.actor()).category_code IN('PARTNER','MANAGER') AND created_by=(erp_private.actor()).staff_id AND status='Draft');
CREATE POLICY firm_routing_update ON erp_private.firm_routing_map FOR UPDATE TO erp_api USING((erp_private.actor()).category_code IN('PARTNER','MANAGER')) WITH CHECK((erp_private.actor()).category_code IN('PARTNER','MANAGER'));
CREATE POLICY firm_routing_exception_read ON erp_private.firm_routing_exceptions FOR SELECT TO erp_api USING(erp_private.client_allowed(client_id) AND (erp_private.actor()).category_code NOT IN('INTERN','ADMIN'));
CREATE POLICY firm_routing_exception_insert ON erp_private.firm_routing_exceptions FOR INSERT TO erp_api WITH CHECK(erp_private.client_allowed(client_id) AND (erp_private.actor()).category_code IN('PARTNER','MANAGER') AND created_by=(erp_private.actor()).staff_id AND ended_at IS NULL);
CREATE POLICY firm_routing_exception_update ON erp_private.firm_routing_exceptions FOR UPDATE TO erp_api USING(erp_private.client_allowed(client_id) AND (erp_private.actor()).category_code='PARTNER') WITH CHECK(erp_private.client_allowed(client_id));
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.firm_routing_map FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.firm_routing_map FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('routing_id');
CREATE TRIGGER update_revision BEFORE UPDATE ON erp_private.firm_routing_map FOR EACH ROW EXECUTE FUNCTION erp_private.touch_revision();
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.firm_routing_exceptions FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.firm_routing_exceptions FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('exception_id');
CREATE TRIGGER update_revision BEFORE UPDATE ON erp_private.firm_routing_exceptions FOR EACH ROW EXECUTE FUNCTION erp_private.touch_revision();

CREATE FUNCTION erp_private.firm_routing_map_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE ac erp_private.account_catalog; me uuid:=(erp_private.actor()).staff_id; cat text:=(erp_private.actor()).category_code;
BEGIN
 IF me IS NULL OR cat NOT IN('PARTNER','MANAGER') THEN RAISE EXCEPTION 'A Manager or Partner maintains the firm-wide mappings.' USING ERRCODE='42501'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'Draft' OR NEW.created_by IS DISTINCT FROM me THEN RAISE EXCEPTION 'Propose a draft firm-wide mapping; approval is separate.' USING ERRCODE='42501'; END IF;
  SELECT coalesce(max(m.version),0)+1 INTO NEW.version FROM erp_private.firm_routing_map m WHERE m.routing_code=NEW.routing_code AND m.item_code=NEW.item_code;
 ELSE
  IF ROW(NEW.routing_code,NEW.item_code,NEW.erp_account_code,NEW.effective_from,NEW.created_by,NEW.created_at,NEW.version)
     IS DISTINCT FROM ROW(OLD.routing_code,OLD.item_code,OLD.erp_account_code,OLD.effective_from,OLD.created_by,OLD.created_at,OLD.version) THEN
   RAISE EXCEPTION 'A firm-wide mapping cannot be edited. Propose a new dated mapping instead.' USING ERRCODE='23514'; END IF;
  IF OLD.status='Inactive' THEN RAISE EXCEPTION 'A withdrawn firm-wide mapping cannot be changed.' USING ERRCODE='23514'; END IF;
  IF NEW.status='Inactive' THEN
   IF NEW.closed_by IS DISTINCT FROM me OR ROW(NEW.approved_by,NEW.approved_at,NEW.effective_to) IS DISTINCT FROM ROW(OLD.approved_by,OLD.approved_at,OLD.effective_to) THEN
    RAISE EXCEPTION 'Withdrawing records who withdrew it and changes nothing else.' USING ERRCODE='42501'; END IF;
  ELSIF OLD.status='Active' THEN
   IF NEW.status<>'Active' OR OLD.effective_to IS NOT NULL OR NEW.effective_to IS NULL OR NEW.closed_by IS DISTINCT FROM me OR NEW.closed_reason IS NULL
      OR ROW(NEW.approved_by,NEW.approved_at) IS DISTINCT FROM ROW(OLD.approved_by,OLD.approved_at) THEN
    RAISE EXCEPTION 'An approved firm-wide mapping can only be ended once on a date, or withdrawn, with a reason.' USING ERRCODE='23514'; END IF;
  ELSIF NEW.status='Draft' OR ROW(NEW.closed_by,NEW.closed_at,NEW.closed_reason,NEW.effective_to) IS DISTINCT FROM ROW(OLD.closed_by,OLD.closed_at,OLD.closed_reason,OLD.effective_to) THEN
   RAISE EXCEPTION 'A draft firm-wide mapping is approved or withdrawn, not edited.' USING ERRCODE='23514';
  END IF;
 END IF;
 IF NEW.status='Draft' OR (NEW.status='Active' AND OLD.status='Draft') THEN
  SELECT * INTO ac FROM erp_private.account_catalog WHERE code=NEW.erp_account_code;
  IF ac.code IS NULL OR ac.status<>'Active' OR ac.is_legacy OR coalesce(ac.route,0) NOT IN(1,2,3) THEN RAISE EXCEPTION 'Choose an active account that purchases post to (stock, expense or fixed asset).' USING ERRCODE='23514'; END IF;
  IF upper(btrim(coalesce(ac.category_code,'')))<>NEW.routing_code THEN RAISE EXCEPTION 'Account % belongs to routing code %, not %. A firm-wide mapping must follow the chart of accounts; approve anything else for the one client.',ac.code,ac.category_code,NEW.routing_code USING ERRCODE='23514'; END IF;
 END IF;
 IF NEW.status='Active' AND OLD.status='Draft' THEN
  IF cat<>'PARTNER' OR NEW.approved_by IS DISTINCT FROM me OR me=NEW.created_by THEN RAISE EXCEPTION 'A Partner who did not propose it must approve this firm-wide mapping.' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('firm-routing:'||NEW.routing_code||':'||NEW.item_code,0));
  IF EXISTS(SELECT 1 FROM erp_private.firm_routing_map m WHERE m.routing_code=NEW.routing_code AND m.item_code=NEW.item_code AND m.status='Active' AND m.routing_id<>NEW.routing_id
    AND m.effective_from<=coalesce(NEW.effective_to,'infinity'::date) AND coalesce(m.effective_to,'infinity'::date)>=NEW.effective_from) THEN
   RAISE EXCEPTION 'An approved firm-wide mapping already covers this pair on these dates. End it first, then approve the new one.' USING ERRCODE='23505'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER firm_routing_map_guard BEFORE INSERT OR UPDATE ON erp_private.firm_routing_map FOR EACH ROW EXECUTE FUNCTION erp_private.firm_routing_map_guard();

CREATE FUNCTION erp_private.firm_routing_exception_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;
BEGIN
 IF ROW(NEW.client_id,NEW.routing_code,NEW.item_code,NEW.effective_from,NEW.reason,NEW.created_by,NEW.created_at) IS DISTINCT FROM ROW(OLD.client_id,OLD.routing_code,OLD.item_code,OLD.effective_from,OLD.reason,OLD.created_by,OLD.created_at)
    OR OLD.ended_at IS NOT NULL THEN RAISE EXCEPTION 'A client exception is ended with a reason, never edited.' USING ERRCODE='23514'; END IF;
 IF (erp_private.actor()).category_code IS DISTINCT FROM 'PARTNER' OR NEW.ended_by IS DISTINCT FROM me THEN RAISE EXCEPTION 'A Partner lets a client use the firm-wide mapping again.' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER firm_routing_exception_guard BEFORE UPDATE ON erp_private.firm_routing_exceptions FOR EACH ROW EXECUTE FUNCTION erp_private.firm_routing_exception_guard();
REVOKE ALL ON FUNCTION erp_private.firm_routing_map_guard(),erp_private.firm_routing_exception_guard() FROM PUBLIC,anon,authenticated,service_role;

-- The approved purchase mappings a client uses: its own, then the firm-wide ones wherever the client has no record of its own for the pair. Every reader uses this one list.
-- It runs with the caller's rights, so nobody sees a client they cannot open.
CREATE FUNCTION erp_private.client_purchase_routing(p_client uuid)
RETURNS TABLE(routing_id uuid,version integer,module text,routing_code text,item_code text,erp_account_code text,side text,effective_from date,effective_to date,status text,scope text)
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT m.routing_id,m.version,m.module,m.routing_code,m.item_code,m.erp_account_code,m.side,m.effective_from,m.effective_to,m.status,'Client'
 FROM erp_private.client_routing_map m WHERE m.client_id=p_client AND m.module='Purchases' AND m.status='Active'
 UNION ALL
 SELECT q.routing_id,q.version,'Purchases',q.routing_code,q.item_code,q.erp_account_code,NULL,q.effective_from,q.last_day,'Active','Firm'
 FROM (SELECT f.*,least(f.effective_to,
    (SELECT min(m.effective_from)-1 FROM erp_private.client_routing_map m WHERE m.client_id=p_client AND m.module='Purchases' AND m.status='Active' AND m.routing_code=f.routing_code AND m.item_code=f.item_code),
    (SELECT min(x.effective_from)-1 FROM erp_private.firm_routing_exceptions x WHERE x.client_id=p_client AND x.ended_at IS NULL AND x.routing_code=f.routing_code AND x.item_code=f.item_code)) AS last_day
   FROM erp_private.firm_routing_map f WHERE f.status='Active') q
 WHERE erp_private.client_allowed(p_client) AND (q.last_day IS NULL OR q.last_day>=q.effective_from)
  AND NOT EXISTS(SELECT 1 FROM erp_private.client_routing_map m WHERE m.client_id=p_client AND m.module='Purchases' AND m.status='Inactive' AND m.approved_by IS NOT NULL AND m.routing_code=q.routing_code AND m.item_code=q.item_code)
$$;
REVOKE ALL ON FUNCTION erp_private.client_purchase_routing(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.client_purchase_routing(uuid) TO erp_api;

-- The settings register, My approvals and the change history list the firm-wide mappings beside the client ones.
CREATE OR REPLACE FUNCTION erp_private.settings_register()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.staff_members; r jsonb;
BEGIN
 a:=erp_private.actor();
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER') THEN RETURN '[]'::jsonb; END IF;
 SELECT COALESCE(jsonb_agg(x ORDER BY x->>'area',x->>'label'),'[]'::jsonb) INTO r FROM (
  SELECT jsonb_build_object('area','tax_rate','record_id',t.rate_id::text,'group_key',t.rate_key,'label',t.label,'code',t.rate_key,'native_status',t.status,'version',NULL,
   'effective_from',t.effective_from,'effective_to',t.effective_to,'expires_on',NULL,'approved_by',erp_private.staff_name(t.approved_by),'approved_at',t.approved_at,'prepared_by',erp_private.staff_name(t.created_by),'revision',t.revision,
   'extra',jsonb_build_object('has_figures',(t.parameters IS NOT NULL AND t.parameters<>'{}'::jsonb),'legal_review_status',t.legal_review_status,'has_source',(COALESCE(btrim(t.source_url),'')<>'' OR COALESCE(btrim(t.source_note),'')<>''),'tax_type',t.tax_type,'is_test',COALESCE(t.is_test,false))) x
   FROM erp_private.tax_rates t WHERE t.deleted_at IS NULL
  UNION ALL
  SELECT jsonb_build_object('area','service_template','record_id',s.template_id::text,'group_key',s.template_code,'label',s.name,'code',s.template_code,'native_status',s.status,'version',s.version,
   'effective_from',NULL,'effective_to',NULL,'expires_on',NULL,'approved_by',erp_private.staff_name(s.approved_by),'approved_at',s.approved_at,'prepared_by',erp_private.staff_name(s.proposed_by),'revision',s.revision,'extra','{}'::jsonb)
   FROM erp_private.service_templates s
  UNION ALL
  SELECT jsonb_build_object('area','export_profile','record_id',p.profile_id::text,'group_key',p.return_code,'label',p.return_code||' ('||p.authority||')','code',p.return_code,'native_status',p.status,'version',p.version,
   'effective_from',p.effective_from,'effective_to',p.effective_to,'expires_on',NULL,'approved_by',erp_private.staff_name(p.published_by),'approved_at',p.published_at,'prepared_by',erp_private.staff_name(p.created_by),'revision',p.revision,
   'extra',jsonb_build_object('layout_code',p.layout_code,'template_version',p.template_version,'verified_on',p.verified_on,'verified_against',p.verified_against,'ended',(p.ended_at IS NOT NULL)))
   FROM erp_private.statutory_export_profiles p
  UNION ALL
  SELECT jsonb_build_object('area','upload_template','record_id',i.template_id::text,'group_key',i.template_key,'label',i.name,'code',i.template_key,'native_status',i.status,'version',i.version,
   'effective_from',i.effective_from,'effective_to',i.effective_to,'expires_on',NULL,'approved_by',erp_private.staff_name(i.published_by),'approved_at',i.published_at,'prepared_by',erp_private.staff_name(i.created_by),'revision',i.revision,
   'extra',jsonb_build_object('importer_profile',i.importer_profile))
   FROM erp_private.import_templates i
  UNION ALL
  SELECT jsonb_build_object('area','routing_map','record_id',m.routing_id::text,'group_key',m.client_id::text||':'||m.module||':'||m.routing_code,'label',m.routing_code||' to '||m.erp_account_code||' ('||c.company_name||')','code',m.routing_code,'native_status',m.status,'version',m.version,
   'effective_from',m.effective_from,'effective_to',m.effective_to,'expires_on',NULL,'approved_by',erp_private.staff_name(m.approved_by),'approved_at',m.approved_at,'prepared_by',erp_private.staff_name(m.created_by),'revision',m.revision,
   'extra',jsonb_build_object('client_id',m.client_id,'client_name',c.company_name,'module',m.module,'account_code',m.erp_account_code,'side',m.side))
   FROM erp_private.client_routing_map m JOIN erp_private.clients c ON c.client_id=m.client_id
  UNION ALL
  SELECT jsonb_build_object('area','routing_map','record_id',f.routing_id::text,'group_key','firm:'||f.routing_code||':'||f.item_code,'label',f.routing_code||' / '||f.item_code||' (every client)','code',f.routing_code,'native_status',f.status,'version',f.version,
   'effective_from',f.effective_from,'effective_to',f.effective_to,'expires_on',NULL,'approved_by',erp_private.staff_name(f.approved_by),'approved_at',f.approved_at,'prepared_by',erp_private.staff_name(f.created_by),'revision',f.revision,
   'extra',jsonb_build_object('client_name','Every client','module','Purchases','account_code',f.erp_account_code))
   FROM erp_private.firm_routing_map f
  UNION ALL
  SELECT jsonb_build_object('area','eligibility','record_id',e.record_id::text,'group_key',e.service_code||':'||e.kind||':'||COALESCE(e.staff_id::text,'firm'),'label',e.service_code||' '||lower(e.kind)||' ('||e.authority||')','code',e.service_code,'native_status',e.status,'version',NULL,
   'effective_from',e.valid_from,'effective_to',NULL,'expires_on',e.expires_on,'approved_by',erp_private.staff_name(e.verified_by),'approved_at',e.verified_at,'prepared_by',erp_private.staff_name(e.recorded_by),'revision',e.revision,
   'extra',jsonb_build_object('kind',e.kind,'person',erp_private.staff_name(e.staff_id)))
   FROM erp_private.service_eligibility_records e
  UNION ALL
  SELECT jsonb_build_object('area','policy','record_id',y.policy_code,'group_key',y.policy_code,'label',y.policy_name,'code',y.policy_code,'native_status',y.status,'version',y.revision,
   'effective_from',NULL,'effective_to',NULL,'expires_on',y.review_due_date,'approved_by',erp_private.staff_name(y.signed_by),'approved_at',y.signed_at,'prepared_by',NULL,'revision',y.revision,'extra','{}'::jsonb)
   FROM erp_private.system_policies y
 ) q(x);
 RETURN r;
END; $$;
CREATE OR REPLACE FUNCTION erp_private.settings_changes(p_area text,p_record_id text,p_limit integer)
RETURNS TABLE(occurred_at timestamptz,area text,record_id text,action text,actor_name text,status_before text,status_after text,changed_fields text[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.staff_members;
BEGIN
 a:=erp_private.actor();
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER') THEN RETURN; END IF;
 RETURN QUERY
 SELECT e.occurred_at,m.area,e.record_key,e.action,(SELECT s.full_name FROM erp_private.staff_members s WHERE s.auth_user_id=e.actor_auth_id LIMIT 1),
  e.before_values->>'status',e.after_values->>'status',
  CASE WHEN e.action='UPDATE' THEN ARRAY(SELECT k FROM jsonb_object_keys(e.after_values) k WHERE k NOT IN('updated_at','revision') AND e.after_values->k IS DISTINCT FROM e.before_values->k ORDER BY k) ELSE ARRAY[]::text[] END
 FROM erp_private.audit_events e
 JOIN (VALUES('tax_rates','tax_rate'),('service_templates','service_template'),('statutory_export_profiles','export_profile'),('import_templates','upload_template'),('client_routing_map','routing_map'),('firm_routing_map','routing_map'),('service_eligibility_records','eligibility'),('system_policies','policy')) m(tbl,area) ON m.tbl=e.table_name
 WHERE (p_area IS NULL OR m.area=p_area) AND (p_record_id IS NULL OR e.record_key=p_record_id)
 ORDER BY e.occurred_at DESC
 LIMIT LEAST(GREATEST(COALESCE(p_limit,40),1),200);
END; $$;
