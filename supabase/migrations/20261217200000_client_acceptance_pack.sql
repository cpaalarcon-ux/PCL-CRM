-- Client acceptance pack: one versioned decision record per client, routed Manager -> MLRO -> Partner.
-- Acceptance is a separate decision from service readiness and from statement release: an accepted pack does not activate an engagement.
-- Each decision is an insert-only step. The pack is read against an exact data version (a digest of identity, risk, PEP status, owners and services):
-- if that data changes after submission, the pack is stale, no step can be given on it, and a new version is submitted. Old versions stay.
-- The MLRO may record "Not applicable" with a reason. A person who prepared or decided an earlier step cannot decide a later one, except the firm's only
-- active Partner, whose steps are each recorded and labelled dual-hat.

CREATE TABLE erp_private.client_acceptance_packs(
 pack_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 client_id uuid NOT NULL REFERENCES erp_private.clients ON DELETE RESTRICT,
 version integer NOT NULL,
 status text NOT NULL DEFAULT 'Pending Manager' CHECK(status IN('Pending Manager','Pending MLRO','Pending Partner','Accepted','Returned','Declined','Superseded')),
 snapshot jsonb NOT NULL,
 content_digest text NOT NULL,
 prepared_by uuid NOT NULL REFERENCES erp_private.staff_members ON DELETE RESTRICT,
 prepared_at timestamptz NOT NULL DEFAULT now(),
 prepare_note text,
 decided_at timestamptz,
 UNIQUE(client_id,version)
);
CREATE INDEX client_acceptance_packs_status_idx ON erp_private.client_acceptance_packs(status,client_id);
CREATE INDEX client_acceptance_packs_prepared_idx ON erp_private.client_acceptance_packs(prepared_by);
CREATE TABLE erp_private.client_acceptance_steps(
 step_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 pack_id uuid NOT NULL REFERENCES erp_private.client_acceptance_packs ON DELETE RESTRICT,
 client_id uuid NOT NULL REFERENCES erp_private.clients ON DELETE RESTRICT,
 step text NOT NULL CHECK(step IN('Manager','MLRO','Partner')),
 decision text NOT NULL CHECK(decision IN('Approved','Returned','Not applicable','Declined')),
 actor_id uuid NOT NULL REFERENCES erp_private.staff_members ON DELETE RESTRICT,
 note text,
 dual_hat boolean NOT NULL DEFAULT false,
 digest text NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT now(),
 CHECK(decision<>'Not applicable' OR (step='MLRO' AND length(btrim(coalesce(note,'')))>=20)),
 CHECK(decision NOT IN('Returned') OR length(btrim(coalesce(note,'')))>=10),
 CHECK(decision<>'Declined' OR length(btrim(coalesce(note,'')))>=20)
);
CREATE INDEX client_acceptance_steps_pack_idx ON erp_private.client_acceptance_steps(pack_id,occurred_at);
CREATE INDEX client_acceptance_steps_client_idx ON erp_private.client_acceptance_steps(client_id);
CREATE INDEX client_acceptance_steps_actor_idx ON erp_private.client_acceptance_steps(actor_id);
ALTER TABLE erp_private.client_acceptance_packs ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.client_acceptance_packs FORCE ROW LEVEL SECURITY;
ALTER TABLE erp_private.client_acceptance_steps ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.client_acceptance_steps FORCE ROW LEVEL SECURITY;
GRANT SELECT ON erp_private.client_acceptance_packs,erp_private.client_acceptance_steps TO erp_api;
CREATE POLICY acceptance_packs_read ON erp_private.client_acceptance_packs FOR SELECT TO erp_api USING(erp_private.client_allowed(client_id) AND (erp_private.actor()).category_code NOT IN('INTERN'));
CREATE POLICY acceptance_steps_read ON erp_private.client_acceptance_steps FOR SELECT TO erp_api USING(erp_private.client_allowed(client_id) AND (erp_private.actor()).category_code NOT IN('INTERN'));
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.client_acceptance_packs FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.client_acceptance_steps FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete();
CREATE FUNCTION erp_private.client_acceptance_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
 IF TG_TABLE_NAME='client_acceptance_steps' THEN RAISE EXCEPTION 'An acceptance step is never edited.' USING ERRCODE='23514'; END IF;
 IF NEW.snapshot IS DISTINCT FROM OLD.snapshot OR NEW.content_digest IS DISTINCT FROM OLD.content_digest OR NEW.client_id IS DISTINCT FROM OLD.client_id OR NEW.version IS DISTINCT FROM OLD.version OR NEW.prepared_by IS DISTINCT FROM OLD.prepared_by THEN
  RAISE EXCEPTION 'The submitted content of an acceptance pack is never edited. Submit a new version.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER immutable BEFORE UPDATE ON erp_private.client_acceptance_steps FOR EACH ROW EXECUTE FUNCTION erp_private.client_acceptance_immutable();
CREATE TRIGGER immutable BEFORE UPDATE ON erp_private.client_acceptance_packs FOR EACH ROW EXECUTE FUNCTION erp_private.client_acceptance_immutable();

-- The data version an approval is given against. Volatile outcomes (KYC verified, AML decided) are not in it: they are checked live, so the cascade itself does not make a pack stale.
CREATE FUNCTION erp_private.acceptance_snapshot(p_client uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT jsonb_build_object(
  'identity',(SELECT jsonb_build_object('legal_structure',c.legal_structure,'legal_subtype',c.legal_subtype,'legal_entity_type',c.legal_entity_type,'kra_pin',c.kra_pin,'year_end_month',c.year_end_month,'is_pie',COALESCE(c.is_pie,false)) FROM erp_private.clients c WHERE c.client_id=p_client),
  'risk',(SELECT jsonb_build_object('risk_rating',k.risk_rating,'pep_status',k.pep_status,'conflict_checked',COALESCE(k.conflict_checked,false)) FROM erp_private.client_compliance k WHERE k.client_id=p_client),
  'owners',(SELECT jsonb_build_object('count',count(*),'shares',COALESCE(sum(o.ownership_percentage),0)) FROM erp_private.beneficial_owners o WHERE o.client_id=p_client AND o.deleted_at IS NULL),
  'services',(SELECT COALESCE(jsonb_agg(DISTINCT p.service_code ORDER BY p.service_code),'[]'::jsonb) FROM erp_private.projects p WHERE p.client_id=p_client AND p.deleted_at IS NULL AND p.status IN('Draft','Active'))
 )
$$;
CREATE FUNCTION erp_private.acceptance_digest(p_client uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$ SELECT md5(erp_private.acceptance_snapshot(p_client)::text) $$;

-- What a reviewer looks at, worked out now. Nothing here is stored as passed.
CREATE FUNCTION erp_private.acceptance_checks(p_client uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE c erp_private.clients;k erp_private.client_compliance;m erp_private.client_aml_profiles;sh numeric;n integer;audit boolean;out jsonb:='[]'::jsonb;
BEGIN
 SELECT * INTO c FROM erp_private.clients WHERE client_id=p_client;
 SELECT * INTO k FROM erp_private.client_compliance WHERE client_id=p_client;
 SELECT * INTO m FROM erp_private.client_aml_profiles WHERE client_id=p_client;
 SELECT count(*),COALESCE(sum(ownership_percentage),0) INTO n,sh FROM erp_private.beneficial_owners WHERE client_id=p_client AND deleted_at IS NULL;
 audit:=EXISTS(SELECT 1 FROM erp_private.projects p WHERE p.client_id=p_client AND p.deleted_at IS NULL AND p.status IN('Draft','Active') AND p.service_code LIKE 'AUD%');
 out:=out||jsonb_build_array(
  jsonb_build_object('code','identity','label','Legal identity recorded','ok',c.legal_structure IS NOT NULL AND c.legal_subtype IS NOT NULL AND c.legal_entity_type IS NOT NULL,'blocking',true),
  jsonb_build_object('code','year_end','label','Financial year-end month recorded','ok',c.year_end_month IS NOT NULL,'blocking',true),
  jsonb_build_object('code','pep','label','PEP status recorded','ok',k.pep_status IS NOT NULL,'blocking',true),
  jsonb_build_object('code','conflict','label','Conflict and independence review completed','ok',COALESCE(k.conflict_checked,false),'blocking',false),
  jsonb_build_object('code','kyc','label','KYC file verified','ok',k.verified_by IS NOT NULL,'blocking',false),
  jsonb_build_object('code','owners','label','Owners recorded and total 100%','ok',n>0 AND abs(sh-100)<=0.02,'blocking',false),
  jsonb_build_object('code','aml','label','AML profile decided as Accept by the MLRO','ok',m.stage='Decided' AND m.decision IN('Accept','Accept with conditions'),'blocking',false));
 IF audit THEN out:=out||jsonb_build_array(jsonb_build_object('code','audit_qc','label','Audit engagement: integrity, prior-auditor clearance and EQCR are decided by the Partner on the audit file','ok',NULL,'blocking',false)); END IF;
 RETURN out;
END $$;

CREATE FUNCTION erp_private.acceptance_pack_submit(p_client uuid,p_note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.staff_members;chk jsonb;miss text;v integer;snap jsonb;id uuid;
BEGIN
 a:=erp_private.actor();
 IF a.staff_id IS NULL OR a.category_code='INTERN' THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE='42501'; END IF;
 IF NOT erp_private.client_allowed(p_client) THEN RAISE EXCEPTION 'This client is not available to your account' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM erp_private.clients WHERE client_id=p_client AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Client unavailable' USING ERRCODE='42501'; END IF;
 chk:=erp_private.acceptance_checks(p_client);
 SELECT string_agg(x->>'label',', ') INTO miss FROM jsonb_array_elements(chk) x WHERE (x->>'blocking')::boolean AND NOT COALESCE((x->>'ok')::boolean,false);
 IF miss IS NOT NULL THEN RAISE EXCEPTION 'Complete these before submitting: %', miss USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.client_acceptance_packs WHERE client_id=p_client AND status IN('Pending Manager','Pending MLRO','Pending Partner') AND content_digest=erp_private.acceptance_digest(p_client)) THEN
  RAISE EXCEPTION 'A pack for this exact information is already waiting for a decision' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.client_acceptance_packs SET status='Superseded' WHERE client_id=p_client AND status IN('Pending Manager','Pending MLRO','Pending Partner','Returned');
 SELECT COALESCE(max(version),0)+1 INTO v FROM erp_private.client_acceptance_packs WHERE client_id=p_client;
 snap:=erp_private.acceptance_snapshot(p_client);
 INSERT INTO erp_private.client_acceptance_packs(client_id,version,snapshot,content_digest,prepared_by,prepare_note) VALUES(p_client,v,snap,md5(snap::text),a.staff_id,NULLIF(btrim(COALESCE(p_note,'')),'')) RETURNING pack_id INTO id;
 RETURN jsonb_build_object('ok',true,'pack_id',id,'version',v);
END $$;

CREATE FUNCTION erp_private.acceptance_pack_decide(p_pack uuid,p_decision text,p_note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.staff_members;pk erp_private.client_acceptance_packs;stp text;sole boolean;dual boolean;note text:=btrim(COALESCE(p_note,''));nxt text;
BEGIN
 a:=erp_private.actor();
 IF a.staff_id IS NULL OR a.category_code='INTERN' THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE='42501'; END IF;
 SELECT * INTO pk FROM erp_private.client_acceptance_packs WHERE pack_id=p_pack FOR UPDATE;
 IF pk.pack_id IS NULL OR NOT erp_private.client_allowed(pk.client_id) THEN RAISE EXCEPTION 'Pack unavailable' USING ERRCODE='42501'; END IF;
 stp:=CASE pk.status WHEN 'Pending Manager' THEN 'Manager' WHEN 'Pending MLRO' THEN 'MLRO' WHEN 'Pending Partner' THEN 'Partner' ELSE NULL END;
 IF stp IS NULL THEN RAISE EXCEPTION 'This pack is not waiting for a decision (%)',pk.status USING ERRCODE='23514'; END IF;
 IF erp_private.acceptance_digest(pk.client_id)<>pk.content_digest THEN RAISE EXCEPTION 'The client information changed after this pack was submitted. Submit a new version.' USING ERRCODE='23514'; END IF;
 IF p_decision NOT IN('Approved','Returned','Not applicable','Declined') THEN RAISE EXCEPTION 'Choose a decision' USING ERRCODE='23514'; END IF;
 IF p_decision='Not applicable' AND stp<>'MLRO' THEN RAISE EXCEPTION 'Only the MLRO can record Not applicable' USING ERRCODE='23514'; END IF;
 IF p_decision='Declined' AND stp='Manager' THEN RAISE EXCEPTION 'A Manager approves or returns. The MLRO or the Partner can decline.' USING ERRCODE='23514'; END IF;
 sole:=erp_private.sole_active_partner();
 IF stp='Manager' AND a.category_code NOT IN('MANAGER','PARTNER') THEN RAISE EXCEPTION 'A Manager or Partner gives the first review' USING ERRCODE='42501'; END IF;
 IF stp='MLRO' AND NOT (erp_private.is_mlro() OR sole) THEN RAISE EXCEPTION 'Only the MLRO gives this step' USING ERRCODE='42501'; END IF;
 IF stp='Partner' AND a.category_code<>'PARTNER' THEN RAISE EXCEPTION 'Only a Partner gives the final decision' USING ERRCODE='42501'; END IF;
 dual:=a.staff_id=pk.prepared_by OR EXISTS(SELECT 1 FROM erp_private.client_acceptance_steps s WHERE s.pack_id=pk.pack_id AND s.actor_id=a.staff_id);
 IF dual AND NOT sole THEN RAISE EXCEPTION 'You prepared this pack or gave an earlier step. A different person gives this step.' USING ERRCODE='42501'; END IF;
 IF p_decision IN('Returned') AND length(note)<10 THEN RAISE EXCEPTION 'Record why, in at least 10 characters' USING ERRCODE='23514'; END IF;
 IF p_decision IN('Declined','Not applicable') AND length(note)<20 THEN RAISE EXCEPTION 'Record the reason, in at least 20 characters' USING ERRCODE='23514'; END IF;
 IF stp='MLRO' AND p_decision='Approved' AND NOT EXISTS(SELECT 1 FROM erp_private.client_aml_profiles m WHERE m.client_id=pk.client_id AND m.stage='Decided' AND m.decision IN('Accept','Accept with conditions')) THEN
  RAISE EXCEPTION 'The AML profile has not been decided as Accept. Decide it first, or record Not applicable with the reason.' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.client_acceptance_steps(pack_id,client_id,step,decision,actor_id,note,dual_hat,digest) VALUES(pk.pack_id,pk.client_id,stp,p_decision,a.staff_id,NULLIF(note,''),dual,pk.content_digest);
 nxt:=CASE WHEN p_decision='Returned' THEN 'Returned' WHEN p_decision='Declined' THEN 'Declined' WHEN stp='Manager' THEN 'Pending MLRO' WHEN stp='MLRO' THEN 'Pending Partner' ELSE 'Accepted' END;
 UPDATE erp_private.client_acceptance_packs SET status=nxt,decided_at=CASE WHEN nxt IN('Accepted','Declined','Returned') THEN now() ELSE NULL END WHERE pack_id=pk.pack_id;
 RETURN jsonb_build_object('ok',true,'status',nxt,'step',stp,'dual_hat',dual);
END $$;

-- One client's current position: the latest pack, its steps, the live checks, whether it is stale and what the signed-in person may do now.
CREATE FUNCTION erp_private.acceptance_pack_state(p_client uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.staff_members;pk erp_private.client_acceptance_packs;stale boolean;stp text;sole boolean;can boolean:=false;cur text;
BEGIN
 a:=erp_private.actor();
 IF a.staff_id IS NULL OR NOT erp_private.client_allowed(p_client) THEN RETURN NULL; END IF;
 SELECT * INTO pk FROM erp_private.client_acceptance_packs WHERE client_id=p_client ORDER BY version DESC LIMIT 1;
 cur:=erp_private.acceptance_digest(p_client);
 sole:=erp_private.sole_active_partner();
 IF pk.pack_id IS NOT NULL THEN
  stale:=pk.status IN('Pending Manager','Pending MLRO','Pending Partner','Accepted') AND pk.content_digest<>cur;
  stp:=CASE pk.status WHEN 'Pending Manager' THEN 'Manager' WHEN 'Pending MLRO' THEN 'MLRO' WHEN 'Pending Partner' THEN 'Partner' ELSE NULL END;
  can:=stp IS NOT NULL AND NOT stale AND a.category_code<>'INTERN'
   AND CASE stp WHEN 'Manager' THEN a.category_code IN('MANAGER','PARTNER') WHEN 'MLRO' THEN (erp_private.is_mlro() OR sole) ELSE a.category_code='PARTNER' END
   AND (sole OR (a.staff_id<>pk.prepared_by AND NOT EXISTS(SELECT 1 FROM erp_private.client_acceptance_steps s WHERE s.pack_id=pk.pack_id AND s.actor_id=a.staff_id)));
 END IF;
 RETURN jsonb_build_object('client_id',p_client,'company_name',(SELECT company_name FROM erp_private.clients WHERE client_id=p_client),
  'pack',CASE WHEN pk.pack_id IS NULL THEN NULL ELSE jsonb_build_object('pack_id',pk.pack_id,'version',pk.version,'status',pk.status,'prepared_at',pk.prepared_at,'prepare_note',pk.prepare_note,'decided_at',pk.decided_at,
    'prepared_by_name',(SELECT full_name FROM erp_private.staff_members WHERE staff_id=pk.prepared_by),'snapshot',pk.snapshot) END,
  'stale',COALESCE(stale,false),'next_step',stp,'can_decide',can,'sole_partner',sole,
  'steps',COALESCE((SELECT jsonb_agg(jsonb_build_object('step',s.step,'decision',s.decision,'note',s.note,'dual_hat',s.dual_hat,'at',s.occurred_at,'by_name',m.full_name) ORDER BY s.occurred_at) FROM erp_private.client_acceptance_steps s JOIN erp_private.staff_members m ON m.staff_id=s.actor_id WHERE pk.pack_id IS NOT NULL AND s.pack_id=pk.pack_id),'[]'::jsonb),
  'checks',erp_private.acceptance_checks(p_client),
  'history_versions',(SELECT count(*) FROM erp_private.client_acceptance_packs WHERE client_id=p_client));
END $$;

-- Every client's position at a glance, and the packs waiting on the signed-in person.
CREATE FUNCTION erp_private.acceptance_pack_queue() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.staff_members;res jsonb;
BEGIN
 a:=erp_private.actor();
 IF a.staff_id IS NULL OR a.category_code='INTERN' THEN RETURN NULL; END IF;
 WITH latest AS(
  SELECT DISTINCT ON (p.client_id) p.* FROM erp_private.client_acceptance_packs p ORDER BY p.client_id,p.version DESC),
 cl AS(
  SELECT c.client_id,c.company_name,l.pack_id,l.version,l.status,l.prepared_by,l.prepared_at,l.content_digest,
   CASE WHEN l.pack_id IS NULL THEN 'None'
    WHEN l.status IN('Pending Manager','Pending MLRO','Pending Partner','Accepted') AND l.content_digest<>erp_private.acceptance_digest(c.client_id) THEN 'Stale'
    ELSE l.status END AS state
  FROM erp_private.clients c LEFT JOIN latest l ON l.client_id=c.client_id
  WHERE c.deleted_at IS NULL AND erp_private.client_allowed(c.client_id))
 SELECT jsonb_build_object(
  'counts',(SELECT COALESCE(jsonb_object_agg(state,n),'{}'::jsonb) FROM (SELECT state,count(*) n FROM cl GROUP BY state) x),
  'waiting',COALESCE((SELECT jsonb_agg(jsonb_build_object('client_id',client_id,'company_name',company_name,'pack_id',pack_id,'version',version,'status',status,'prepared_at',prepared_at,
     'prepared_by_name',(SELECT full_name FROM erp_private.staff_members WHERE staff_id=cl.prepared_by)) ORDER BY prepared_at) FROM cl WHERE state IN('Pending Manager','Pending MLRO','Pending Partner')),'[]'::jsonb),
  'stale',COALESCE((SELECT jsonb_agg(jsonb_build_object('client_id',client_id,'company_name',company_name,'version',version,'status',status) ORDER BY company_name) FROM cl WHERE state='Stale'),'[]'::jsonb),
  'none',COALESCE((SELECT jsonb_agg(jsonb_build_object('client_id',client_id,'company_name',company_name) ORDER BY company_name) FROM (SELECT client_id,company_name FROM cl WHERE state IN('None','Returned','Declined') ORDER BY company_name LIMIT 300) y),'[]'::jsonb),
  'sole_partner',erp_private.sole_active_partner(),'is_mlro',erp_private.is_mlro(),'category',a.category_code) INTO res;
 RETURN res;
END $$;

REVOKE ALL ON FUNCTION erp_private.acceptance_snapshot(uuid),erp_private.acceptance_digest(uuid),erp_private.acceptance_checks(uuid),erp_private.acceptance_pack_submit(uuid,text),erp_private.acceptance_pack_decide(uuid,text,text),erp_private.acceptance_pack_state(uuid),erp_private.acceptance_pack_queue() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.acceptance_snapshot(uuid),erp_private.acceptance_digest(uuid),erp_private.acceptance_checks(uuid),erp_private.acceptance_pack_submit(uuid,text),erp_private.acceptance_pack_decide(uuid,text,text),erp_private.acceptance_pack_state(uuid),erp_private.acceptance_pack_queue() TO erp_api;
