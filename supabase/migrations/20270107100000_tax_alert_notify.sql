-- Tax & Returns working area, step 7 (17 Dec 2026, design v6 approved): compliance alert notifications.
-- A Manager or Partner sends the red alerts of the clients they can see. Each alert goes once a day to the client owner and the
-- client's tax leads: the owners of its tax compliance (TAX-COMP) projects and the active Managers and Partners assigned to them
-- (every Manager is a Tax Lead by default, decision of 2 Dec 2026). Notifications are in-app only. No alert compares the ERP with
-- KRA pre-filled returns or KRA CSV files.
CREATE OR REPLACE FUNCTION erp_private.tax_alert_notify(p_client uuid,p_key text,p_message text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.staff_members;v_day text:=to_char(now() AT TIME ZONE 'Africa/Nairobi','YYYY-MM-DD');v_n integer;
BEGIN
 a:=erp_private.actor();
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER') THEN RAISE EXCEPTION 'Only a Manager or Partner can send tax alerts' USING ERRCODE='42501'; END IF;
 IF NOT erp_private.client_allowed(p_client) THEN RAISE EXCEPTION 'You do not have access to this client' USING ERRCODE='42501'; END IF;
 IF length(btrim(coalesce(p_key,''))) NOT BETWEEN 5 AND 300 OR length(btrim(coalesce(p_message,''))) NOT BETWEEN 10 AND 1000 THEN RAISE EXCEPTION 'Alert text is missing or too long' USING ERRCODE='23514'; END IF;
 WITH recipients AS(
  SELECT c.owner_staff_id staff_id FROM erp_private.clients c WHERE c.client_id=p_client AND c.owner_staff_id IS NOT NULL
  UNION SELECT pr.owner_staff_id FROM erp_private.projects pr WHERE pr.client_id=p_client AND pr.service_code='TAX-COMP' AND pr.owner_staff_id IS NOT NULL
  UNION SELECT x.staff_id FROM erp_private.project_assignments x JOIN erp_private.projects pr ON pr.project_id=x.project_id
   JOIN erp_private.staff_members m ON m.staff_id=x.staff_id
   WHERE pr.client_id=p_client AND pr.service_code='TAX-COMP' AND m.category_code IN('PARTNER','MANAGER')
), live AS(
  SELECT r.staff_id FROM recipients r JOIN erp_private.staff_members m ON m.staff_id=r.staff_id WHERE m.access_status='Active' AND m.deleted_at IS NULL
), ins AS(
  INSERT INTO erp_private.notifications(recipient_id,message,event_key)
  SELECT l.staff_id,'Tax alert · '||btrim(p_message),'taxalert:'||btrim(p_key)||':'||v_day||':'||l.staff_id::text FROM live l
  ON CONFLICT(event_key) DO NOTHING RETURNING 1)
 SELECT count(*) INTO v_n FROM ins;
 RETURN v_n;
END $$;
REVOKE ALL ON FUNCTION erp_private.tax_alert_notify(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.tax_alert_notify(uuid,text,text) TO erp_api;
