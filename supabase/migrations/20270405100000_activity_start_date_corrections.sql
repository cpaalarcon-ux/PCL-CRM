-- Correcting a wrong start date on a client's business activity (30 Dec 2026).
-- An activity was often recorded with the day it was typed instead of the day the business began it. Stock settings cannot start before the
-- activity, so the client could not be set up. The start date can now be corrected through Proposed changes: one person proposes it with the
-- record that proves the date, a second checks it, and a third (a Manager or Partner) approves it. When returns, posted journals, approved
-- reports, approved stock or closed periods fall in the dates affected, only a Partner may approve. Nothing already filed, approved or posted is changed.

-- 1. Managers and Partners may also prepare this one kind of proposal. Every other kind stays with Assistants and Supervisors.
DO $$ DECLARE c text; BEGIN
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='erp_private.change_proposals'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%proposed_role%' LOOP
  EXECUTE format('ALTER TABLE erp_private.change_proposals DROP CONSTRAINT %I',c);
 END LOOP;
END $$;
ALTER TABLE erp_private.change_proposals ADD CONSTRAINT change_proposals_proposed_role_check
 CHECK(proposed_role IN('ASSISTANT','SUPERVISOR') OR (action='activity_date_correct' AND proposed_role IN('MANAGER','PARTNER')));
CREATE UNIQUE INDEX change_proposals_activity_date_open ON erp_private.change_proposals(client_id)
 WHERE action='activity_date_correct' AND status IN('Proposed','Checked');

-- 2. The history rule stays: nobody edits an activity. The one exception is a start date changed by activity_date_apply below, which runs as the
--    database owner; the application's own role can never take this path.
DO $patch$ DECLARE d text;o text;n text; BEGIN
 d:=pg_get_functiondef('erp_private.client_activity_guard()'::regprocedure);
 o:=$q$ IF TG_OP='UPDATE' THEN$q$;
 n:=$q$ IF TG_OP='UPDATE' AND current_user<>'erp_api' AND NEW.effective_from IS DISTINCT FROM OLD.effective_from
   AND (to_jsonb(NEW)-ARRAY['effective_from','updated_at','revision'])=(to_jsonb(OLD)-ARRAY['effective_from','updated_at','revision'])
   AND EXISTS(SELECT 1 FROM erp_private.change_proposals p WHERE p.proposal_id::text=current_setting('erp.activity_date_proposal',true)
    AND p.action='activity_date_correct' AND p.status='Checked' AND p.client_id=OLD.client_id
    AND (p.payload->>'new_from')::date=NEW.effective_from AND p.payload->'activity_ids' ? OLD.activity_id::text) THEN
  NEW.updated_at:=now();NEW.revision:=OLD.revision+1;
 ELSIF TG_OP='UPDATE' THEN$q$;
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'client_activity_guard changed'; END IF;
 EXECUTE replace(d,o,n);
END $patch$;

-- 3. What the correction touches. Used for the preview, and worked out again at approval. Raises when the new date is not possible.
CREATE FUNCTION erp_private.activity_date_impact(p_client uuid,p_ids uuid[],p_from date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;n integer;x record;g_from date;g_to date;total numeric;warn text[]:='{}';born date;
 acts jsonb;filed jsonb;open_returns integer;journals integer;reports integer;closed integer;stock integer;sensitive boolean;
BEGIN
 IF (erp_private.actor()).staff_id IS NULL OR NOT erp_private.client_allowed(p_client) THEN RAISE EXCEPTION 'This client is not available to your account' USING ERRCODE='42501'; END IF;
 IF p_from IS NULL OR coalesce(cardinality(p_ids),0)=0 THEN RAISE EXCEPTION 'Choose at least one activity and the correct start date' USING ERRCODE='22023'; END IF;
 IF p_from>today THEN RAISE EXCEPTION 'The correct start date cannot be in the future' USING ERRCODE='22023'; END IF;
 SELECT count(*),jsonb_agg(jsonb_build_object('activity_id',a.activity_id,'activity_name',a.activity_name,'old_from',a.effective_from,'effective_to',a.effective_to,'revision',a.revision::text) ORDER BY a.activity_name,a.activity_id),
  least(min(a.effective_from),p_from),greatest(max(a.effective_from),p_from)-1
  INTO n,acts,g_from,g_to FROM erp_private.client_activities a WHERE a.client_id=p_client AND a.activity_id=ANY(p_ids);
 IF n<>(SELECT count(DISTINCT i) FROM unnest(p_ids) i) THEN RAISE EXCEPTION 'An activity you chose is no longer on this client. Refresh and try again' USING ERRCODE='22023'; END IF;
 FOR x IN SELECT a.* FROM erp_private.client_activities a WHERE a.client_id=p_client AND a.activity_id=ANY(p_ids) LOOP
  IF x.effective_from=p_from THEN RAISE EXCEPTION '% already starts on %',x.activity_name,to_char(p_from,'DD/MM/YYYY') USING ERRCODE='22023'; END IF;
  IF x.effective_to<p_from THEN RAISE EXCEPTION '% ended on %, before the new start date',x.activity_name,to_char(x.effective_to,'DD/MM/YYYY') USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM erp_private.client_activities o WHERE o.client_id=p_client AND o.activity_id<>x.activity_id AND o.activity_code=x.activity_code
    AND CASE WHEN o.activity_id=ANY(p_ids) THEN p_from ELSE o.effective_from END<=coalesce(x.effective_to,'infinity'::date) AND coalesce(o.effective_to,'infinity'::date)>=p_from) THEN
   RAISE EXCEPTION '% already has an earlier dated row that covers this date. Two rows of one activity cannot overlap',x.activity_name USING ERRCODE='23505'; END IF;
  IF x.is_primary AND EXISTS(SELECT 1 FROM erp_private.client_activities o WHERE o.client_id=p_client AND o.activity_id<>x.activity_id AND o.is_primary
    AND CASE WHEN o.activity_id=ANY(p_ids) THEN p_from ELSE o.effective_from END<=coalesce(x.effective_to,'infinity'::date) AND coalesce(o.effective_to,'infinity'::date)>=p_from) THEN
   RAISE EXCEPTION 'Another main activity already covers this date. Only one main activity may apply at a time' USING ERRCODE='23505'; END IF;
 END LOOP;
 -- Moving a start date later must not leave stock settings, stock work or ledger lines outside the activity.
 IF EXISTS(SELECT 1 FROM erp_private.stock_policy_versions s WHERE s.activity_id=ANY(p_ids) AND s.effective_from<p_from)
  OR EXISTS(SELECT 1 FROM erp_private.stock_controls s WHERE s.activity_id=ANY(p_ids) AND s.starts_on<p_from)
  OR EXISTS(SELECT 1 FROM erp_private.period_imports i WHERE i.activity_id=ANY(p_ids) AND i.starts_on<p_from AND i.discarded_at IS NULL)
  OR EXISTS(SELECT 1 FROM erp_private.ledger_lines l JOIN erp_private.ledger_journals j USING(journal_id) WHERE l.activity_id=ANY(p_ids) AND j.journal_date<p_from) THEN
  RAISE EXCEPTION 'Stock settings, stock work or ledger entries for this activity are dated before %. The start date cannot move past them',to_char(p_from,'DD/MM/YYYY') USING ERRCODE='23514'; END IF;
 -- Turnover shares, when they are used, must total 100% on every day an activity starts.
 FOR x IN SELECT DISTINCT d FROM (SELECT CASE WHEN a.activity_id=ANY(p_ids) THEN p_from ELSE a.effective_from END d FROM erp_private.client_activities a WHERE a.client_id=p_client) q WHERE d>=p_from LOOP
  SELECT sum(a.turnover_share) INTO total FROM erp_private.client_activities a WHERE a.client_id=p_client AND a.turnover_share IS NOT NULL
   AND CASE WHEN a.activity_id=ANY(p_ids) THEN p_from ELSE a.effective_from END<=x.d AND coalesce(a.effective_to,'infinity'::date)>=x.d;
  IF total IS NOT NULL AND abs(total-100)>0.0001 THEN RAISE EXCEPTION 'Turnover shares would total % percent from %. Correct the activities that share the turnover together',trim(to_char(total,'FM990.99'),'.'),to_char(x.d,'DD/MM/YYYY') USING ERRCODE='23514'; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM erp_private.client_dependency_sources s JOIN erp_private.dependency_map_versions v USING(version_id) WHERE s.source_type='ACTIVITY' AND s.source_id=ANY(p_ids) AND (v.effective_from>p_from OR v.effective_to<p_from)) THEN
  RAISE EXCEPTION 'The set-up rules in force on % are different. Ask a Partner to review the activity instead',to_char(p_from,'DD/MM/YYYY') USING ERRCODE='23514'; END IF;
 SELECT c.incorporation_date INTO born FROM erp_private.clients c WHERE c.client_id=p_client;
 IF born IS NOT NULL AND p_from<born THEN warn:=warn||('The new date is before the client was registered ('||to_char(born,'DD/MM/YYYY')||').'); END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('kind',t.kind,'starts_on',t.starts_on,'ends_on',t.ends_on,'status',t.status) ORDER BY t.starts_on,t.kind) FILTER(WHERE t.status IN('Locked','Filed')),'[]'::jsonb),
  count(*) FILTER(WHERE t.status NOT IN('Locked','Filed'))
  INTO filed,open_returns FROM erp_private.tax_cases t JOIN erp_private.projects p USING(project_id)
  WHERE p.client_id=p_client AND t.deleted_at IS NULL AND t.starts_on<=g_to AND t.ends_on>=g_from;
 SELECT count(*) INTO journals FROM erp_private.ledger_journals j JOIN erp_private.projects p USING(project_id) WHERE p.client_id=p_client AND j.status='Posted' AND j.kind<>'Opening' AND j.journal_date BETWEEN g_from AND g_to;
 SELECT count(*) INTO reports FROM erp_private.ledger_report_reviews r JOIN erp_private.projects p USING(project_id) WHERE p.client_id=p_client AND r.status='Approved' AND r.as_of>=g_from AND coalesce(r.starts_on,r.as_of)<=g_to;
 SELECT count(*) INTO closed FROM erp_private.ledger_periods l WHERE l.client_id=p_client AND l.closed_at IS NOT NULL AND l.starts_on<=g_to AND l.ends_on>=g_from;
 SELECT count(*) INTO stock FROM erp_private.stock_controls s JOIN erp_private.projects p USING(project_id) WHERE p.client_id=p_client AND s.status IN('Submitted','Approved') AND s.starts_on<=g_to AND s.ends_on>=g_from;
 sensitive:=jsonb_array_length(filed)>0 OR journals>0 OR reports>0 OR closed>0 OR stock>0;
 IF sensitive THEN warn:=warn||'Approved, posted or filed records fall in these dates. They stay exactly as they are. Review them, and correct them separately if the new date changes them.'::text; END IF;
 RETURN jsonb_build_object('activities',acts,'new_from',p_from,'affected_from',g_from,'affected_to',g_to,'locked_returns',filed,'open_returns',open_returns,'posted_journals',journals,
  'approved_reports',reports,'closed_periods',closed,'stock_controls',stock,'needs_partner',sensitive,'warnings',to_jsonb(warn));
END $$;

-- 4. Approval. The person who approves is neither the preparer nor the checker (the guard on change_proposals enforces it again).
CREATE FUNCTION erp_private.activity_date_apply(p_proposal uuid,p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members;p erp_private.change_proposals;ids uuid[];d date;impact jsonb;before_digest text;after_digest text;sec record;x record;
BEGIN
 a:=erp_private.actor();
 IF auth.uid() IS NULL OR a.staff_id IS NULL OR NOT erp_private.is_leader() THEN RAISE EXCEPTION 'Only a Manager or Partner can approve a start-date correction' USING ERRCODE='42501'; END IF;
 SELECT * INTO p FROM erp_private.change_proposals WHERE proposal_id=p_proposal AND action='activity_date_correct' FOR UPDATE;
 IF p.proposal_id IS NULL OR NOT erp_private.client_allowed(p.client_id) THEN RAISE EXCEPTION 'This proposal is not available to your account' USING ERRCODE='42501'; END IF;
 IF p.status<>'Checked' THEN RAISE EXCEPTION 'Another person must check this correction before it is approved' USING ERRCODE='23514'; END IF;
 IF a.staff_id IN(p.proposed_by,p.checked_by) THEN RAISE EXCEPTION 'A Manager or Partner who neither prepared nor checked this correction must approve it' USING ERRCODE='42501'; END IF;
 IF length(btrim(coalesce(p_note,'')))<10 THEN RAISE EXCEPTION 'Record your approval note in at least 10 characters' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p.client_id::text||':client-setup',0));
 ids:=ARRAY(SELECT jsonb_array_elements_text(p.payload->'activity_ids')::uuid);d:=(p.payload->>'new_from')::date;
 PERFORM 1 FROM erp_private.client_activities WHERE client_id=p.client_id AND activity_id=ANY(ids) FOR UPDATE;
 impact:=erp_private.activity_date_impact(p.client_id,ids,d);
 IF (impact->'activities') IS DISTINCT FROM (p.payload->'impact'->'activities') THEN RAISE EXCEPTION 'An activity changed after this correction was prepared. Return it and prepare a new one' USING ERRCODE='40001'; END IF;
 IF (impact->>'needs_partner')::boolean AND a.category_code<>'PARTNER' THEN RAISE EXCEPTION 'Approved, posted or filed records fall in these dates, so a Partner must approve this correction' USING ERRCODE='42501'; END IF;
 before_digest:=erp_private.client_setup_section_digest(p.client_id,'activities');
 PERFORM set_config('erp.activity_date_proposal',p.proposal_id::text,true);
 UPDATE erp_private.client_activities SET effective_from=d WHERE client_id=p.client_id AND activity_id=ANY(ids);
 UPDATE erp_private.client_dependency_sources SET effective_from=d WHERE client_id=p.client_id AND source_type='ACTIVITY' AND source_id=ANY(ids);
 PERFORM set_config('erp.activity_date_proposal','',true);
 -- The activities section was approved with the old date. This correction had its own check and approval, so the section stays approved.
 after_digest:=erp_private.client_setup_section_digest(p.client_id,'activities');
 FOR sec IN SELECT * FROM erp_private.client_setup_sections WHERE client_id=p.client_id AND section_code='activities' AND status='Approved' AND approved_digest=before_digest FOR UPDATE LOOP
  UPDATE erp_private.client_setup_sections SET content_digest=after_digest,approved_digest=after_digest,review_note='Start date corrected through proposal '||left(p.proposal_id::text,8) WHERE section_id=sec.section_id;
  INSERT INTO erp_private.client_setup_section_events(section_id,client_id,section_code,action,status_after,actor_id,note,digest,source_kind)
  VALUES(sec.section_id,p.client_id,'activities','Approved','Approved',a.staff_id,'Start date corrected through proposal '||left(p.proposal_id::text,8)||': '||btrim(p_note),after_digest,sec.source_kind);
 END LOOP;
 UPDATE erp_private.change_proposals SET status='Approved',decision_note=btrim(p_note),result=jsonb_build_object('ok',true,'new_from',d,'impact',impact) WHERE proposal_id=p.proposal_id;
 RETURN impact;
END $$;
REVOKE ALL ON FUNCTION erp_private.activity_date_impact(uuid,uuid[],date),erp_private.activity_date_apply(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.activity_date_impact(uuid,uuid[],date),erp_private.activity_date_apply(uuid,text) TO erp_api;
