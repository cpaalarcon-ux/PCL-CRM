-- Controls review of 30 Dec 2026, part 3: a handover states what is done and left and is confirmed by the person who takes it,
-- a page shows how ready each group of settings is, and another shows whether the scheduled jobs ran. Nobody's approval rights change.

-- 1. Handover checklist and receipt ------------------------------------------------------------------------------------
ALTER TABLE erp_private.task_handovers
 ADD COLUMN checklist jsonb CHECK(checklist IS NULL OR jsonb_typeof(checklist)='object'),
 ADD COLUMN evidence jsonb,
 ADD COLUMN receipt_status text CHECK(receipt_status IN ('Waiting','Missing','Received','Passed on')),
 ADD COLUMN receipt_note text CHECK(receipt_note IS NULL OR length(receipt_note)<=1000),
 ADD COLUMN receipt_at timestamptz,
 ADD CONSTRAINT task_handover_receipt_check CHECK(receipt_status IS NULL OR status='Reallocated'),
 ADD CONSTRAINT task_handover_missing_check CHECK(receipt_status IS DISTINCT FROM 'Missing' OR length(btrim(coalesce(receipt_note,'')))>=10);
CREATE INDEX task_handovers_receipt_idx ON erp_private.task_handovers(new_assignee_id) WHERE receipt_status IN ('Waiting','Missing');

-- Every move from now on waits for the new person's receipt. Moves made before this release are left as they are.
CREATE FUNCTION erp_private.handover_receipt_start() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.status='Reallocated' AND (TG_OP='INSERT' OR OLD.status<>'Reallocated') THEN
  NEW.receipt_status:='Waiting';NEW.receipt_at:=NULL;
  -- The person giving the work away no longer has anything to confirm for it.
  UPDATE erp_private.task_handovers h SET receipt_status='Passed on',receipt_at=now()
   WHERE h.handover_id<>NEW.handover_id AND h.project_id=NEW.project_id AND h.new_assignee_id=NEW.requested_by AND h.receipt_status IN ('Waiting','Missing')
    AND (NEW.task_id IS NULL OR h.task_id=NEW.task_id);
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.handover_receipt_start() FROM PUBLIC,anon,authenticated,service_role,erp_api;
CREATE TRIGGER handover_receipt_start BEFORE INSERT OR UPDATE OF status ON erp_private.task_handovers FOR EACH ROW EXECUTE FUNCTION erp_private.handover_receipt_start();

-- The checklist of a request, with what Nexus itself holds for the work at that moment.
CREATE FUNCTION erp_private.handover_checklist_save(p_handover uuid,p_list jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;h erp_private.task_handovers;k text;
BEGIN
 SELECT * INTO h FROM erp_private.task_handovers WHERE handover_id=p_handover FOR UPDATE;
 IF me IS NULL OR h.handover_id IS NULL OR h.requested_by<>me OR h.status<>'Requested' OR h.checklist IS NOT NULL THEN RAISE EXCEPTION 'Handover unavailable' USING ERRCODE='42501'; END IF;
 FOREACH k IN ARRAY ARRAY['done','left'] LOOP
  IF length(btrim(coalesce(p_list->>k,'')))<10 OR length(p_list->>k)>400 THEN RAISE EXCEPTION 'Say what is done and what is left, 10 to 400 characters each' USING ERRCODE='22023'; END IF;
 END LOOP;
 IF length(btrim(coalesce(p_list->>'papers','')))<3 OR length(p_list->>'papers')>300 OR length(coalesce(p_list->>'client',''))>300 THEN RAISE EXCEPTION 'Say where the working papers are' USING ERRCODE='22023'; END IF;
 IF p_list->'files' IS DISTINCT FROM 'true'::jsonb OR p_list->'time' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Upload the working papers and record your time before you hand over' USING ERRCODE='22023'; END IF;
 UPDATE erp_private.task_handovers SET checklist=jsonb_build_object('done',btrim(p_list->>'done'),'left',btrim(p_list->>'left'),'papers',btrim(p_list->>'papers'),'client',nullif(btrim(coalesce(p_list->>'client','')),''),'files',true,'time',true),
  evidence=(SELECT jsonb_build_object('tasks',count(*),'next_due',min((t.due_at AT TIME ZONE 'Africa/Nairobi')::date),
    'documents',(SELECT count(DISTINCT l.document_id) FROM erp_private.document_links l WHERE l.removed_at IS NULL AND l.task_id=ANY(array_agg(t.task_id))),
    'hours',(SELECT coalesce(sum(s.hours),0) FROM erp_private.timesheets s WHERE s.deleted_at IS NULL AND s.task_id=ANY(array_agg(t.task_id))))
   FROM erp_private.tasks t WHERE t.project_id=h.project_id AND t.assigned_to=me AND t.deleted_at IS NULL AND t.client_hold IS NULL AND t.status NOT IN ('Completed','Cancelled') AND (h.task_id IS NULL OR t.task_id=h.task_id))
  WHERE handover_id=p_handover;
END $$;

-- A request without its checklist cannot be passed to somebody else. It can still be declined.
DO $patch$ DECLARE d text;o text:='moved:=erp_private.handover_apply(';BEGIN
 d:=pg_get_functiondef('erp_private.handover_decide(uuid,text,uuid,text)'::regprocedure);
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'handover_decide changed'; END IF;
 EXECUTE replace(d,o,'IF h.checklist IS NULL THEN RAISE EXCEPTION ''This handover has no checklist. Decline it and ask for a new one.'' USING ERRCODE=''22023''; END IF;'||chr(10)||' '||o);
END $patch$;

CREATE FUNCTION erp_private.handover_receipt(p_handover uuid,p_status text,p_note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members;h erp_private.task_handovers;who uuid;label text;
BEGIN
 a:=erp_private.actor();
 SELECT * INTO h FROM erp_private.task_handovers WHERE handover_id=p_handover FOR UPDATE;
 IF a.staff_id IS NULL OR h.handover_id IS NULL OR h.new_assignee_id IS DISTINCT FROM a.staff_id THEN RAISE EXCEPTION 'Only the person who received the work can confirm it' USING ERRCODE='42501'; END IF;
 IF h.receipt_status IS NULL OR h.receipt_status NOT IN ('Waiting','Missing') THEN RAISE EXCEPTION 'This handover does not wait for a receipt' USING ERRCODE='40001'; END IF;
 IF p_status IS NULL OR p_status NOT IN ('Received','Missing') THEN RAISE EXCEPTION 'Choose received or something missing' USING ERRCODE='22023'; END IF;
 IF p_status='Missing' AND length(btrim(coalesce(p_note,'')))<10 THEN RAISE EXCEPTION 'Say what is missing, at least 10 characters' USING ERRCODE='22023'; END IF;
 UPDATE erp_private.task_handovers SET receipt_status=p_status,receipt_note=coalesce(nullif(btrim(coalesce(p_note,'')),''),receipt_note),receipt_at=now() WHERE handover_id=p_handover;
 SELECT coalesce((SELECT t.task_name FROM erp_private.tasks t WHERE t.task_id=h.task_id),'the whole project') INTO label;
 FOREACH who IN ARRAY ARRAY[h.requested_by,h.decided_by] LOOP
  IF who IS NOT NULL AND who<>a.staff_id AND (who=h.requested_by OR h.decided_by<>h.requested_by) THEN
   INSERT INTO erp_private.notifications(recipient_id,task_id,message,event_key) VALUES(who,h.task_id,
    CASE WHEN p_status='Received' THEN 'Handover received: '||label ELSE 'Handover not complete: '||label||'. Missing: '||btrim(p_note) END,gen_random_uuid()::text);
  END IF;
 END LOOP;
END $$;

-- The list gains the checklist, what Nexus held, the receipt, and names with staff numbers. p_receipts: moves whose receipt is still open.
DROP FUNCTION erp_private.handover_queue(boolean,uuid,uuid);
CREATE FUNCTION erp_private.handover_queue(p_open_only boolean DEFAULT true,p_project uuid DEFAULT NULL,p_task uuid DEFAULT NULL,p_receipts boolean DEFAULT false)
RETURNS TABLE(handover_id uuid,project_id uuid,task_id uuid,project_name text,client_name text,task_name text,requested_by uuid,requester_name text,
 requester_category text,narration text,status text,new_assignee_name text,decided_by_name text,decision_note text,decided_at timestamptz,created_at timestamptz,revision bigint,
 checklist jsonb,evidence jsonb,receipt_status text,receipt_note text,receipt_at timestamptz,mine boolean,requester jsonb,new_assignee jsonb,decider jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE me uuid:=(erp_private.actor()).staff_id;editor boolean;
BEGIN
 IF me IS NULL THEN RETURN; END IF;
 editor:=erp_private.project_editor();
 RETURN QUERY SELECT h.handover_id,h.project_id,h.task_id,p.project_name,c.company_name,t.task_name,h.requested_by,r.full_name,r.category_code,h.narration,h.status,
  n.full_name,d.full_name,h.decision_note,h.decided_at,h.created_at,h.revision,h.checklist,h.evidence,h.receipt_status,h.receipt_note,h.receipt_at,h.new_assignee_id IS NOT DISTINCT FROM me,
  erp_private.staff_tag(h.requested_by),erp_private.staff_tag(h.new_assignee_id),erp_private.staff_tag(h.decided_by)
 FROM erp_private.task_handovers h
 JOIN erp_private.projects p ON p.project_id=h.project_id
 JOIN erp_private.clients c ON c.client_id=p.client_id
 JOIN erp_private.staff_members r ON r.staff_id=h.requested_by
 LEFT JOIN erp_private.tasks t ON t.task_id=h.task_id
 LEFT JOIN erp_private.staff_members n ON n.staff_id=h.new_assignee_id
 LEFT JOIN erp_private.staff_members d ON d.staff_id=h.decided_by
 WHERE (h.requested_by=me OR h.new_assignee_id=me OR editor AND erp_private.firm_allowed(h.handling_firm_id))
  AND CASE WHEN p_receipts THEN h.receipt_status IN ('Waiting','Missing') ELSE NOT p_open_only OR h.status='Requested' END
  AND (p_project IS NULL OR h.project_id=p_project) AND (p_task IS NULL OR h.task_id=p_task)
 ORDER BY (h.status='Requested') DESC,h.created_at DESC
 LIMIT 200;
END $$;

-- The weekday morning message also counts work a person has been handed and not confirmed.
ALTER FUNCTION erp_private.control_items(uuid,date) RENAME TO control_items_base;
CREATE FUNCTION erp_private.control_items(p_staff uuid,p_today date) RETURNS TABLE(kind text,n integer) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT b.kind,b.n FROM erp_private.control_items_base(p_staff,p_today) b
 UNION ALL SELECT 'receipts',count(*)::integer FROM erp_private.task_handovers h JOIN erp_private.projects p ON p.project_id=h.project_id AND p.deleted_at IS NULL AND p.client_hold IS NULL
  WHERE h.new_assignee_id=p_staff AND h.receipt_status='Waiting'
$$;
DO $patch$ DECLARE d text;o text:='WHEN ''actions'' THEN';BEGIN
 d:=pg_get_functiondef('erp_private.waiting_digest_text(uuid,date)'::regprocedure);
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'waiting_digest_text changed'; END IF;
 EXECUTE replace(d,o,'WHEN ''receipts'' THEN CASE WHEN r.n=1 THEN ''handover to confirm'' ELSE ''handovers to confirm'' END'||chr(10)||'   '||o);
END $patch$;

-- 2. Settings readiness: dates and firm facts only; counts and owners already have their own readers ----------------------
CREATE FUNCTION erp_private.settings_readiness_facts() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor();today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;
BEGIN
 IF a.staff_id IS NULL OR a.category_code NOT IN ('PARTNER','MANAGER') THEN RETURN '{}'::jsonb; END IF;
 RETURN jsonb_build_object('dates',(SELECT jsonb_object_agg(x.k,jsonb_build_object('changed',x.changed,'reviewed',x.reviewed)) FROM (
   SELECT 'kra_checks' k,max(updated_at) changed,max(confirmed_at) reviewed FROM erp_private.kra_check_settings
   UNION ALL SELECT 'deadline_windows',max(updated_at),max(confirmed_at) FROM erp_private.deadline_settings
   UNION ALL SELECT 'annual_due_rules',max(updated_at),max(confirmed_at) FROM erp_private.annual_due_rules
   UNION ALL SELECT 'incoming_review',max(updated_at),max(confirmed_at) FROM erp_private.incoming_settings
   UNION ALL SELECT 'aup_library',max(updated_at),max(confirmed_at) FROM erp_private.aup_procedure_library
   UNION ALL SELECT 'kyc_rules',max(updated_at),max(approved_at) FROM erp_private.kyc_evidence_rules
   UNION ALL SELECT 'approve_policies',max(updated_at),max(signed_at) FROM erp_private.system_policies
   UNION ALL SELECT 'approve_tax_rates',max(updated_at),max(approved_at) FROM erp_private.tax_rates WHERE deleted_at IS NULL
   UNION ALL SELECT 'approve_chart',max(updated_at),max(approved_at) FROM erp_private.account_catalog
   UNION ALL SELECT 'approve_statement_lines',max(proposed_at),max(reviewed_at) FROM erp_private.account_statement_map
   UNION ALL SELECT 'approve_bank_rules',max(r.updated_at),max(r.reviewed_at) FROM erp_private.bank_mapping_rules r WHERE erp_private.client_allowed(r.client_id)
   UNION ALL SELECT 'starter_confirmations',max(updated_at),max(recorded_at) FROM erp_private.starter_rule_confirmations
   UNION ALL SELECT 'svc_templates',max(updated_at),max(approved_at) FROM erp_private.service_templates
   UNION ALL SELECT 'export_profiles',max(updated_at),max(published_at) FROM erp_private.statutory_export_profiles
   UNION ALL SELECT 'upload_templates',max(updated_at),max(published_at) FROM erp_private.import_templates
   UNION ALL SELECT 'routing_maps',max(updated_at),max(approved_at) FROM erp_private.client_routing_map
   UNION ALL SELECT 'eligibility_records',max(updated_at),max(verified_at) FROM erp_private.service_eligibility_records) x),
  'firms',(SELECT coalesce(jsonb_agg(jsonb_build_object('code',f.firm_code,'named',length(btrim(coalesce(f.legal_name,'')))>2 AND length(btrim(coalesce(f.kra_pin,'')))>0,
    'size_declared',EXISTS(SELECT 1 FROM erp_private.firm_practice_declarations d WHERE d.firm_id=f.firm_id)) ORDER BY f.firm_code),'[]'::jsonb) FROM erp_private.firms f WHERE f.deleted_at IS NULL AND f.is_active),
  'holidays',(SELECT jsonb_agg(jsonb_build_object('year',y,'days',(SELECT count(*) FROM erp_private.public_holidays h WHERE extract(year FROM h.holiday_date)=y),
    'unconfirmed',(SELECT count(*) FROM erp_private.public_holidays h WHERE extract(year FROM h.holiday_date)=y AND NOT h.confirmed)) ORDER BY y) FROM generate_series(extract(year FROM today)::integer,extract(year FROM today)::integer+1) y),
  'go_live',(SELECT nullif(btrim(coalesce(g.value,'')),'') FROM erp_private.system_settings g WHERE g.key='GO_LIVE_DATE'),
  'no_backup_partner',(SELECT count(*)<2 FROM erp_private.staff_members s WHERE s.category_code='PARTNER' AND s.deleted_at IS NULL AND s.access_status='Active'));
END $$;

-- 3. Whether the scheduled jobs ran. Read from the scheduler's own log; the newest 60,000 lines cover about 25 days ---------
CREATE FUNCTION erp_private.scheduled_job_runs() RETURNS TABLE(jobname text,schedule text,active boolean,last_start timestamptz,last_status text,last_ok timestamptz,last_failed timestamptz,runs_7d bigint,failed_7d bigint,seconds numeric,failure text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor();
BEGIN
 IF a.staff_id IS NULL OR a.category_code NOT IN ('PARTNER','MANAGER') OR to_regclass('cron.job') IS NULL THEN RETURN; END IF;
 RETURN QUERY EXECUTE $q$
  WITH d AS MATERIALIZED (SELECT r.jobid,r.runid,r.status,r.start_time,r.end_time,r.return_message FROM cron.job_run_details r WHERE r.runid>(SELECT coalesce(max(runid),0)-60000 FROM cron.job_run_details)),
  s AS (SELECT d.jobid,max(d.runid) last_run,max(d.start_time) FILTER(WHERE d.status='succeeded') ok,max(d.start_time) FILTER(WHERE d.status='failed') bad,max(d.runid) FILTER(WHERE d.status='failed') bad_run,
   count(*) FILTER(WHERE d.start_time>now()-interval '7 days') runs,count(*) FILTER(WHERE d.status='failed' AND d.start_time>now()-interval '7 days') fails FROM d GROUP BY d.jobid)
  SELECT j.jobname::text,j.schedule::text,j.active,l.start_time,l.status::text,s.ok,s.bad,coalesce(s.runs,0),coalesce(s.fails,0),round(extract(epoch FROM l.end_time-l.start_time)::numeric,1),
   CASE WHEN $1 THEN left(b.return_message,200) END
  FROM cron.job j LEFT JOIN s ON s.jobid=j.jobid LEFT JOIN d l ON l.runid=s.last_run LEFT JOIN d b ON b.runid=s.bad_run ORDER BY j.jobname $q$ USING a.category_code='PARTNER';
END $$;

REVOKE ALL ON FUNCTION erp_private.control_items_base(uuid,date),erp_private.control_items(uuid,date) FROM PUBLIC,anon,authenticated,service_role,erp_api;
REVOKE ALL ON FUNCTION erp_private.handover_checklist_save(uuid,jsonb),erp_private.handover_receipt(uuid,text,text),erp_private.handover_queue(boolean,uuid,uuid,boolean),erp_private.settings_readiness_facts(),erp_private.scheduled_job_runs() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.handover_checklist_save(uuid,jsonb),erp_private.handover_receipt(uuid,text,text),erp_private.handover_queue(boolean,uuid,uuid,boolean),erp_private.settings_readiness_facts(),erp_private.scheduled_job_runs() TO erp_api;

-- 4. Annual work is checked by a Manager or Partner (chosen by the Partner on 30 Dec 2026). Other work keeps its checkers. Annual means a period of more than 95 days.
CREATE FUNCTION erp_private.annual_check_gate() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cat text:=(erp_private.actor()).category_code;
BEGIN
 IF OLD.stage='Pending supervisor review' AND NEW.stage<>OLD.stage AND NEW.profile<>'Supporting task' AND cat IS NOT NULL AND cat NOT IN ('PARTNER','MANAGER')
  AND EXISTS(SELECT 1 FROM erp_private.tasks t WHERE t.task_id=NEW.task_id AND erp_private.review_days(t.period_start,t.period_end)=3)
 THEN RAISE EXCEPTION 'Annual work is checked by a Manager or Partner.' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.annual_check_gate() FROM PUBLIC,anon,authenticated,service_role,erp_api;
CREATE TRIGGER annual_check_gate BEFORE UPDATE OF stage ON erp_private.task_procedures FOR EACH ROW EXECUTE FUNCTION erp_private.annual_check_gate();
DO $patch$ DECLARE d text;o text:='CASE y.grp WHEN ''check'' THEN y.mid IS DISTINCT FROM y.prepared_by AND ';BEGIN
 d:=pg_get_functiondef('erp_private.review_stage_cards(text)'::regprocedure);
 IF position(o IN d)=0 THEN RAISE EXCEPTION 'review_stage_cards changed'; END IF;
 EXECUTE replace(d,o,o||'(y.mcat<>''SUPERVISOR'' OR erp_private.review_days(y.period_start,y.period_end)<>3) AND ');
END $patch$;
