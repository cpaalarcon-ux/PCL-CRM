-- Provisional tracking for charts that were approved before provisional approval existed (the Partner's decision of 28 Dec 2026).
-- Some charts were approved in the ordinary way with only a note that details were still missing. A Manager or Partner can now bring such a chart under the same
-- tracking: what is outstanding is worked out from the saved records, a reason and follow-up date are kept, and final client reports are held until it is made final.
-- The approval itself does not change: the reviewer, date and note stay as they were, and the provisional record names that reviewer and that date.
-- The step has its own event, TRACKED_LATER, with the person who took it. This migration changes no client record.
ALTER TABLE erp_private.client_chart_provisional_events DROP CONSTRAINT client_chart_provisional_events_event_type_check;
ALTER TABLE erp_private.client_chart_provisional_events ADD CONSTRAINT client_chart_provisional_events_event_type_check CHECK(event_type IN('APPROVED_PROVISIONALLY','TRACKED_LATER','MADE_FINAL','WITHDRAWN'));

CREATE FUNCTION erp_private.chart_provisional_track(p_version uuid,p_reason text,p_follow_up date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.staff_members;v erp_private.client_chart_versions;v_open jsonb;v_today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;
BEGIN
 a:=erp_private.actor();
 SELECT * INTO v FROM erp_private.client_chart_versions WHERE version_id=p_version FOR UPDATE;
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER') OR v.version_id IS NULL OR NOT erp_private.client_allowed(v.client_id) THEN RAISE EXCEPTION 'Only a Manager or Partner with access to this client can track its chart as provisional' USING ERRCODE='42501'; END IF;
 IF v.status<>'Approved' THEN RAISE EXCEPTION 'Only an approved chart can be tracked as provisional' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.client_chart_provisional x WHERE x.version_id=p_version) THEN RAISE EXCEPTION 'This chart already has a provisional record' USING ERRCODE='23514'; END IF;
 IF length(btrim(coalesce(p_reason,'')))<20 THEN RAISE EXCEPTION 'Write why this chart is tracked as provisional, in at least 20 characters' USING ERRCODE='23514'; END IF;
 IF p_follow_up IS NULL OR p_follow_up<=v_today OR p_follow_up>v_today+90 THEN RAISE EXCEPTION 'Choose a follow-up date within the next 90 days' USING ERRCODE='23514'; END IF;
 v_open:=erp_private.chart_outstanding(v.client_id,v.effective_from);
 IF jsonb_array_length(v_open)=0 THEN RAISE EXCEPTION 'Nothing is outstanding for this client, so its chart stays approved' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.client_chart_provisional(version_id,client_id,outstanding,reason,follow_up_on,approved_by,approved_at) VALUES(v.version_id,v.client_id,v_open,btrim(p_reason),p_follow_up,v.reviewed_by,v.reviewed_at);
 INSERT INTO erp_private.client_chart_provisional_events(version_id,client_id,event_type,actor_staff_id,note,outstanding) VALUES(v.version_id,v.client_id,'TRACKED_LATER',a.staff_id,btrim(p_reason),v_open);
 RETURN v_open;
END $$;
REVOKE ALL ON FUNCTION erp_private.chart_provisional_track(uuid,text,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.chart_provisional_track(uuid,text,date) TO erp_api;

ALTER TABLE erp_private.bulk_setup_runs DROP CONSTRAINT IF EXISTS bulk_setup_runs_operation_check;
ALTER TABLE erp_private.bulk_setup_runs ADD CONSTRAINT bulk_setup_runs_operation_check CHECK(operation IN('ENGAGEMENT','PROJECT_DRAFT','PAYROLL_RETURNS','CHART_PROPOSE','CHART_APPROVE','CHART_PROVISIONAL','CHART_TRACK','CHART_FINALISE','ENGAGEMENT_ACTIVATE','KYC_VERIFY','SECTIONS_SEND','ENGAGEMENT_TEAM','ONBOARD_RUN'));
