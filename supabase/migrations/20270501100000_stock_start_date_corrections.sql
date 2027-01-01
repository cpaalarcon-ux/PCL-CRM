-- Correcting a wrong start date on a client's stock settings (1 Jan 2027).
-- New stock settings can only start after the ones before them, so a start date typed too late could never be put right: the months before it stayed
-- without a stock method. The date can now be corrected through Proposed changes, like an activity's start date: one person proposes it with the record
-- that proves it, a second checks it and a third (a Manager or Partner) approves it. Only the date changes. Stock periods, journals, reports and
-- returns already approved, posted or filed stay as they are, and when any fall in the dates affected only a Partner may approve.

ALTER TABLE erp_private.change_proposals DROP CONSTRAINT change_proposals_proposed_role_check;
ALTER TABLE erp_private.change_proposals ADD CONSTRAINT change_proposals_proposed_role_check
 CHECK(proposed_role IN('ASSISTANT','SUPERVISOR') OR (action IN('activity_date_correct','stock_date_correct') AND proposed_role IN('MANAGER','PARTNER')));
CREATE UNIQUE INDEX change_proposals_stock_date_open ON erp_private.change_proposals(client_id)
 WHERE action='stock_date_correct' AND status IN('Proposed','Checked');

-- Stock settings stay unchangeable, with one exception: the start date, changed by stock_date_apply below, which runs as the database owner.
CREATE FUNCTION erp_private.stock_policy_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF current_user<>'erp_api' AND NEW.effective_from IS DISTINCT FROM OLD.effective_from
  AND (to_jsonb(NEW)-'effective_from')=(to_jsonb(OLD)-'effective_from')
  AND EXISTS(SELECT 1 FROM erp_private.change_proposals p WHERE p.proposal_id::text=current_setting('erp.stock_date_proposal',true)
   AND p.action='stock_date_correct' AND p.status='Checked' AND p.client_id=OLD.client_id
   AND (p.payload->>'new_from')::date=NEW.effective_from AND p.payload->>'policy_id'=OLD.policy_id::text) THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'Saved stock settings are not edited. Correct the start date through Proposed changes' USING ERRCODE='42501';
END $$;
REVOKE ALL ON FUNCTION erp_private.stock_policy_guard() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.stock_policy_guard() TO erp_api;
DROP TRIGGER immutable ON erp_private.stock_policy_versions;
CREATE TRIGGER immutable BEFORE UPDATE ON erp_private.stock_policy_versions FOR EACH ROW EXECUTE FUNCTION erp_private.stock_policy_guard();

-- What the correction touches. Used for the preview, and worked out again at approval. Raises when the new date is not possible.
CREATE FUNCTION erp_private.stock_date_impact(p_client uuid,p_policy uuid,p_from date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;s erp_private.stock_policy_versions;act erp_private.client_activities;before_on date;after_on date;
 g_from date;g_to date;filed jsonb;open_returns integer;journals integer;reports integer;closed integer;stock integer;sensitive boolean;warn text[]:='{}';
BEGIN
 IF (erp_private.actor()).staff_id IS NULL OR NOT erp_private.client_allowed(p_client) THEN RAISE EXCEPTION 'This client is not available to your account' USING ERRCODE='42501'; END IF;
 SELECT * INTO s FROM erp_private.stock_policy_versions WHERE policy_id=p_policy AND client_id=p_client;
 IF s.policy_id IS NULL THEN RAISE EXCEPTION 'These stock settings are no longer on this client. Refresh and try again' USING ERRCODE='22023'; END IF;
 SELECT * INTO act FROM erp_private.client_activities WHERE activity_id=s.activity_id;
 IF p_from IS NULL THEN RAISE EXCEPTION 'Enter the correct start date' USING ERRCODE='22023'; END IF;
 IF p_from>today THEN RAISE EXCEPTION 'The correct start date cannot be in the future' USING ERRCODE='22023'; END IF;
 IF p_from=s.effective_from THEN RAISE EXCEPTION 'These stock settings already start on %',to_char(p_from,'DD/MM/YYYY') USING ERRCODE='22023'; END IF;
 IF p_from<act.effective_from THEN RAISE EXCEPTION '% is recorded from %. Correct the activity''s start date first, then the stock settings',act.activity_name,to_char(act.effective_from,'DD/MM/YYYY') USING ERRCODE='23514'; END IF;
 IF act.effective_to<p_from THEN RAISE EXCEPTION '% ended on %, before the new start date',act.activity_name,to_char(act.effective_to,'DD/MM/YYYY') USING ERRCODE='22023'; END IF;
 SELECT max(x.effective_from) INTO before_on FROM erp_private.stock_policy_versions x WHERE x.activity_id=s.activity_id AND x.effective_from<s.effective_from;
 SELECT min(x.effective_from) INTO after_on FROM erp_private.stock_policy_versions x WHERE x.activity_id=s.activity_id AND x.effective_from>s.effective_from;
 IF p_from<=before_on THEN RAISE EXCEPTION 'Earlier stock settings start on %. The corrected date must be after it',to_char(before_on,'DD/MM/YYYY') USING ERRCODE='23514'; END IF;
 IF p_from>=after_on THEN RAISE EXCEPTION 'Later stock settings start on %. The corrected date must be before it',to_char(after_on,'DD/MM/YYYY') USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.stock_controls c WHERE c.policy_id=p_policy AND c.starts_on<p_from) THEN
  RAISE EXCEPTION 'Stock work under these settings is dated before %. The start date cannot move past it',to_char(p_from,'DD/MM/YYYY') USING ERRCODE='23514'; END IF;
 -- An approved stock period of the earlier settings stays under the settings it was approved with.
 IF EXISTS(SELECT 1 FROM erp_private.stock_controls c WHERE c.activity_id=s.activity_id AND c.policy_id<>p_policy AND c.status IN('Submitted','Approved') AND c.starts_on<s.effective_from AND c.ends_on>=p_from) THEN
  RAISE EXCEPTION 'A submitted or approved stock period under the earlier settings covers these dates' USING ERRCODE='23514'; END IF;
 g_from:=least(s.effective_from,p_from);g_to:=greatest(s.effective_from,p_from)-1;
 SELECT coalesce(jsonb_agg(jsonb_build_object('kind',t.kind,'starts_on',t.starts_on,'ends_on',t.ends_on,'status',t.status) ORDER BY t.starts_on,t.kind) FILTER(WHERE t.status IN('Locked','Filed')),'[]'::jsonb),
  count(*) FILTER(WHERE t.status NOT IN('Locked','Filed')) INTO filed,open_returns
  FROM erp_private.tax_cases t JOIN erp_private.projects p USING(project_id) WHERE p.client_id=p_client AND t.deleted_at IS NULL AND t.starts_on<=g_to AND t.ends_on>=g_from;
 SELECT count(*) INTO journals FROM erp_private.ledger_journals j JOIN erp_private.projects p USING(project_id) WHERE p.client_id=p_client AND j.status='Posted' AND j.kind<>'Opening' AND j.journal_date BETWEEN g_from AND g_to;
 SELECT count(*) INTO reports FROM erp_private.ledger_report_reviews r JOIN erp_private.projects p USING(project_id) WHERE p.client_id=p_client AND r.status='Approved' AND r.as_of>=g_from AND coalesce(r.starts_on,r.as_of)<=g_to;
 SELECT count(*) INTO closed FROM erp_private.ledger_periods l WHERE l.client_id=p_client AND l.closed_at IS NOT NULL AND l.starts_on<=g_to AND l.ends_on>=g_from;
 SELECT count(*) INTO stock FROM erp_private.stock_controls c WHERE c.activity_id=s.activity_id AND c.status IN('Submitted','Approved') AND c.starts_on<=g_to AND c.ends_on>=g_from;
 sensitive:=jsonb_array_length(filed)>0 OR journals>0 OR reports>0 OR closed>0 OR stock>0;
 IF p_from<s.effective_from THEN warn:=warn||'Opening stock is not created by this correction. Count or support the stock at the new start date, and enter it separately.'::text; END IF;
 IF sensitive THEN warn:=warn||'Approved, posted or filed records fall in these dates. They stay exactly as they are. Review them, and correct them separately if the new date changes them.'::text; END IF;
 RETURN jsonb_build_object('policy_id',s.policy_id,'activities',jsonb_build_array(jsonb_build_object('activity_id',act.activity_id,'activity_name','Stock settings for '||act.activity_name,'old_from',s.effective_from)),
  'method',s.inventory_method,'new_from',p_from,'affected_from',g_from,'affected_to',g_to,'locked_returns',filed,'open_returns',open_returns,'posted_journals',journals,
  'approved_reports',reports,'closed_periods',closed,'stock_controls',stock,'needs_partner',sensitive,'warnings',to_jsonb(warn));
END $$;

CREATE FUNCTION erp_private.stock_date_apply(p_proposal uuid,p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members;p erp_private.change_proposals;pol uuid;d date;impact jsonb;
BEGIN
 a:=erp_private.actor();
 IF auth.uid() IS NULL OR a.staff_id IS NULL OR NOT erp_private.is_leader() THEN RAISE EXCEPTION 'Only a Manager or Partner can approve a start-date correction' USING ERRCODE='42501'; END IF;
 SELECT * INTO p FROM erp_private.change_proposals WHERE proposal_id=p_proposal AND action='stock_date_correct' FOR UPDATE;
 IF p.proposal_id IS NULL OR NOT erp_private.client_allowed(p.client_id) THEN RAISE EXCEPTION 'This proposal is not available to your account' USING ERRCODE='42501'; END IF;
 IF p.status<>'Checked' THEN RAISE EXCEPTION 'Another person must check this correction before it is approved' USING ERRCODE='23514'; END IF;
 IF a.staff_id IN(p.proposed_by,p.checked_by) THEN RAISE EXCEPTION 'A Manager or Partner who neither prepared nor checked this correction must approve it' USING ERRCODE='42501'; END IF;
 IF length(btrim(coalesce(p_note,'')))<10 THEN RAISE EXCEPTION 'Record your approval note in at least 10 characters' USING ERRCODE='23514'; END IF;
 -- The same lock as adding stock settings.
 PERFORM pg_advisory_xact_lock(hashtextextended(p.client_id::text||':config',0));
 pol:=(p.payload->>'policy_id')::uuid;d:=(p.payload->>'new_from')::date;
 PERFORM 1 FROM erp_private.stock_policy_versions WHERE policy_id=pol FOR UPDATE;
 impact:=erp_private.stock_date_impact(p.client_id,pol,d);
 IF (impact->'activities') IS DISTINCT FROM (p.payload->'impact'->'activities') THEN RAISE EXCEPTION 'The stock settings changed after this correction was prepared. Return it and prepare a new one' USING ERRCODE='40001'; END IF;
 IF (impact->>'needs_partner')::boolean AND a.category_code<>'PARTNER' THEN RAISE EXCEPTION 'Approved, posted or filed records fall in these dates, so a Partner must approve this correction' USING ERRCODE='42501'; END IF;
 PERFORM set_config('erp.stock_date_proposal',p.proposal_id::text,true);
 UPDATE erp_private.stock_policy_versions SET effective_from=d WHERE policy_id=pol;
 PERFORM set_config('erp.stock_date_proposal','',true);
 UPDATE erp_private.change_proposals SET status='Approved',decision_note=btrim(p_note),result=jsonb_build_object('ok',true,'new_from',d,'impact',impact) WHERE proposal_id=p.proposal_id;
 RETURN impact;
END $$;
REVOKE ALL ON FUNCTION erp_private.stock_date_impact(uuid,uuid,date),erp_private.stock_date_apply(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.stock_date_impact(uuid,uuid,date),erp_private.stock_date_apply(uuid,text) TO erp_api;
