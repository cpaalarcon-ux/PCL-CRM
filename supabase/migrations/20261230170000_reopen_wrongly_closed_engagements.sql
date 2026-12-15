-- Clients wrongly left "closed to new engagements".
-- accepts_new_engagements=false should mean only one thing: a successor client has replaced this legal entity (v3_identity_save sets it on the
-- predecessor), or the client is archived. Two older paths left it false after the reason had gone:
--  * the Restore in 20261109150000_client_lifecycle_routing.sql brought an archived client back without turning the flag back on;
--  * client_status_set (20261215300000) brings a Dormant client back with COALESCE(dormant_prior_accepts, accepts_new_engagements), and for a
--    client archived before dormant_prior_accepts existed that is still false.
-- New projects for those clients fail with "This predecessor entity is closed to new engagements".
-- 1. Repair: reopen every client that is not archived and that no live client names as its predecessor. A real predecessor stays closed.
-- 2. Prevention: on return from Dormant, a missing dormant_prior_accepts falls back to "open unless a successor exists".

UPDATE erp_private.clients c SET accepts_new_engagements=true
 WHERE NOT c.accepts_new_engagements AND c.deleted_at IS NULL AND c.record_status<>'Archived'
   AND NOT EXISTS(SELECT 1 FROM erp_private.clients s WHERE s.predecessor_client_id=c.client_id AND s.deleted_at IS NULL);

CREATE OR REPLACE FUNCTION erp_private.client_status_set(p_client uuid,p_status text,p_reason text,p_resume boolean DEFAULT true) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a record;c record;why text:=btrim(COALESCE(p_reason,''));cur text;today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;
 np integer:=0;nt integer:=0;late jsonb:='[]'::jsonb;work text;
BEGIN
 a:=erp_private.actor();
 IF a.category_code NOT IN('PARTNER','MANAGER') THEN RAISE EXCEPTION 'Only a Manager or Partner can change a client''s status' USING ERRCODE='42501'; END IF;
 IF NOT erp_private.client_allowed(p_client) THEN RAISE EXCEPTION 'That client is not available to you' USING ERRCODE='42501'; END IF;
 IF p_status NOT IN('Active','Inactive','Dormant') THEN RAISE EXCEPTION 'Choose Active, Inactive or Dormant' USING ERRCODE='22023'; END IF;
 IF length(why)<10 THEN RAISE EXCEPTION 'Write the reason in at least 10 characters' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM erp_private.clients WHERE client_id=p_client AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'That client is not available' USING ERRCODE='22023'; END IF;
 cur:=erp_private.client_status_of(c.service_status,c.record_status);
 IF cur=p_status THEN RAISE EXCEPTION 'This client is already %',p_status USING ERRCODE='23514'; END IF;
 IF (cur='Dormant' OR p_status='Dormant') AND a.category_code<>'PARTNER' THEN RAISE EXCEPTION 'Only a Partner can make a client Dormant or bring a Dormant client back' USING ERRCODE='42501'; END IF;
 IF cur='Dormant' AND p_status='Inactive' THEN RAISE EXCEPTION 'A Dormant client comes back as Active' USING ERRCODE='23514'; END IF;
 PERFORM set_config('erp.lifecycle_ok','1',true);PERFORM set_config('erp.hold_ok','1',true);
 IF p_status='Inactive' THEN
  UPDATE erp_private.clients SET service_status='Paused',lifecycle_reason=why,lifecycle_changed_by=a.staff_id,lifecycle_changed_at=now() WHERE client_id=p_client;
 ELSIF p_status='Dormant' THEN
  UPDATE erp_private.clients SET record_status='Archived',archived_from_status=c.record_status,archive_reason=why,archived_by=a.staff_id,archived_at=now(),dormant_prior_accepts=c.accepts_new_engagements,accepts_new_engagements=false WHERE client_id=p_client;
 ELSIF cur='Dormant' THEN
  UPDATE erp_private.clients SET record_status=COALESCE(c.archived_from_status,'Existing'),archive_reason='',archived_by=NULL,archived_at=NULL,accepts_new_engagements=COALESCE(c.dormant_prior_accepts,NOT EXISTS(SELECT 1 FROM erp_private.clients s WHERE s.predecessor_client_id=c.client_id AND s.deleted_at IS NULL)),dormant_prior_accepts=NULL,
   service_status='Active',lifecycle_reason=why,lifecycle_changed_by=a.staff_id,lifecycle_changed_at=now() WHERE client_id=p_client;
 ELSE
  UPDATE erp_private.clients SET service_status='Active',lifecycle_reason=why,lifecycle_changed_by=a.staff_id,lifecycle_changed_at=now() WHERE client_id=p_client;
 END IF;
 UPDATE erp_private.client_hold_periods SET ended_on=today WHERE client_id=p_client AND ended_on IS NULL;
 IF p_status<>'Active' THEN
  INSERT INTO erp_private.client_hold_periods(client_id,status,started_on) VALUES(p_client,p_status,today);
  -- Put the open work on hold. Work left archived at an earlier return stays as it is.
  WITH u AS (UPDATE erp_private.projects SET client_hold=p_status WHERE client_id=p_client AND deleted_at IS NULL AND status<>'Archived' AND client_hold IS DISTINCT FROM 'Archived' RETURNING 1) SELECT count(*) INTO np FROM u;
  WITH u AS (UPDATE erp_private.tasks t SET client_hold=p_status,held_at=COALESCE(t.held_at,now()) FROM erp_private.projects p
   WHERE p.project_id=t.project_id AND p.client_id=p_client AND t.deleted_at IS NULL AND t.client_hold IS DISTINCT FROM 'Archived'
   AND (t.client_hold IS NOT NULL OR t.status NOT IN('Completed','Cancelled')) RETURNING 1) SELECT count(*) INTO nt FROM u;
 ELSIF cur='Dormant' AND NOT COALESCE(p_resume,true) THEN
  -- The client is back but the old work stays archived. It is kept, hidden and read-only; new projects carry the new engagement.
  work:='Left archived';
  WITH u AS (UPDATE erp_private.projects SET client_hold='Archived' WHERE client_id=p_client AND client_hold IN('Inactive','Dormant') RETURNING 1) SELECT count(*) INTO np FROM u;
  WITH u AS (UPDATE erp_private.tasks t SET client_hold='Archived' FROM erp_private.projects p WHERE p.project_id=t.project_id AND p.client_id=p_client AND t.client_hold IN('Inactive','Dormant') RETURNING 1) SELECT count(*) INTO nt FROM u;
 ELSE
  work:=CASE WHEN cur='Dormant' THEN 'Resumed' END;
  WITH u AS (UPDATE erp_private.projects SET client_hold=NULL WHERE client_id=p_client AND client_hold IN('Inactive','Dormant') RETURNING 1) SELECT count(*) INTO np FROM u;
  -- Tasks come back as they were. One whose due date passed meanwhile is marked for a new date; no overdue alert is sent for it until it is re-dated.
  WITH u AS (UPDATE erp_private.tasks t SET client_hold=NULL,held_at=NULL,redate_needed=(t.due_at IS NOT NULL AND t.due_at<now() AND t.status NOT IN('Completed','Cancelled'))
   FROM erp_private.projects p WHERE p.project_id=t.project_id AND p.client_id=p_client AND t.client_hold IN('Inactive','Dormant')
   RETURNING t.task_id,t.task_name,t.due_at,t.assigned_to,t.redate_needed)
  SELECT count(*),COALESCE(jsonb_agg(jsonb_build_object('task_id',task_id,'task_name',task_name,'due_at',due_at,'assigned_to',assigned_to)) FILTER(WHERE redate_needed),'[]'::jsonb) INTO nt,late FROM u;
 END IF;
 INSERT INTO erp_private.client_status_changes(client_id,from_status,to_status,reason,old_work,projects_affected,tasks_affected,changed_by) VALUES(p_client,cur,p_status,why,work,np,nt,a.staff_id);
 IF p_status='Dormant' THEN
  PERFORM erp_private.alert_partners('client-status:'||p_client||':Dormant:'||floor(extract(epoch FROM now()))::text,
   c.company_name||' was made Dormant by '||COALESCE((SELECT full_name FROM erp_private.staff_members WHERE staff_id=a.staff_id),'a Partner')||'. Reason: '||why);
 END IF;
 IF jsonb_array_length(late)>0 THEN
  INSERT INTO erp_private.notifications(recipient_id,message,event_key) VALUES(a.staff_id,c.company_name||' is Active again. '||jsonb_array_length(late)||' task(s) passed their due date while the client was not Active. Open the client and give them new dates.',
   'client-redate:'||p_client||':'||floor(extract(epoch FROM now()))::text) ON CONFLICT(event_key) DO NOTHING;
 END IF;
 RETURN jsonb_build_object('ok',true,'client_id',p_client,'from_status',cur,'status',p_status,'projects',np,'tasks',nt,'old_work',work,'to_redate',late);
END $$;
REVOKE EXECUTE ON FUNCTION erp_private.client_status_set(uuid,text,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.client_status_set(uuid,text,text,boolean) TO erp_api;
