-- Firm payroll, view only (1 Jan 2027). A Partner who is named for "View" opens every page of the firm's own payroll and can do nothing in it.
-- It is kept apart from Records, Prepare, Check, Approve, Journal and Payment: no write rule below names it, so no step can be taken with it.
ALTER TABLE erp_private.firm_pay_grants DROP CONSTRAINT firm_pay_grants_permission_check;
ALTER TABLE erp_private.firm_pay_grants ADD CONSTRAINT firm_pay_grants_permission_check CHECK(permission IN('View','Records','Prepare','Check','Approve','Journal','Payment'));

CREATE FUNCTION erp_private.firm_pay_view_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF NEW.ended_at IS NULL AND NOT EXISTS(SELECT 1 FROM erp_private.staff_members s WHERE s.staff_id=NEW.staff_id AND s.category_code='PARTNER') THEN
  RAISE EXCEPTION 'Only a Partner can be named to view all of the firm''s payroll.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.firm_pay_view_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER guard_view BEFORE INSERT ON erp_private.firm_pay_grants FOR EACH ROW WHEN(NEW.permission='View') EXECUTE FUNCTION erp_private.firm_pay_view_guard();

-- Reading only. The rules for adding and changing stay as they are. Someone who was made a Manager later loses the view with the role.
CREATE FUNCTION erp_private.firm_pay_view(p_firm uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN RETURN coalesce((erp_private.actor()).category_code='PARTNER',false) AND erp_private.firm_pay_may(p_firm,'View'); END $$;
REVOKE ALL ON FUNCTION erp_private.firm_pay_view(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.firm_pay_view(uuid) TO erp_api;
DO $do$ DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['firm_pay_people','firm_pay_rates','firm_pay_runs','firm_pay_lines','firm_pay_returns','firm_p9_sets','firm_p9_cards','firm_consultants','firm_fee_claims','firm_pay_files'] LOOP
  EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR SELECT TO erp_api USING(erp_private.firm_pay_view(firm_id))',t||'_view',t);
 END LOOP;
END $do$;

-- The two helpers the pages read through answer a viewer as well.
CREATE OR REPLACE FUNCTION erp_private.firm_pay_as_client(p_firm uuid,p_month date) RETURNS TABLE(client_name text,has_run boolean) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF NOT (erp_private.firm_pay_may(p_firm,'Records','Prepare','Check','Approve','Journal','Payment') OR erp_private.firm_pay_view(p_firm)) THEN RETURN; END IF;
 RETURN QUERY SELECT c.company_name,EXISTS(SELECT 1 FROM erp_private.period_imports i WHERE i.client_id=c.client_id AND i.kind='Payroll' AND i.status NOT IN('Discarded','Superseded') AND date_trunc('month',i.starts_on)=p_month)
  FROM erp_private.firms f JOIN erp_private.clients c ON upper(c.kra_pin)=f.kra_pin WHERE f.firm_id=p_firm;
END $$;
CREATE OR REPLACE FUNCTION erp_private.firm_pay_leave(p_firm uuid,p_from date,p_to date) RETURNS TABLE(staff_id uuid,leave_type text,starts_on date,ends_on date) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF NOT (erp_private.firm_pay_may(p_firm,'Prepare','Check','Approve') OR erp_private.firm_pay_view(p_firm)) THEN RETURN; END IF;
 RETURN QUERY SELECT l.staff_id,l.leave_type,l.starts_on,l.ends_on FROM erp_private.leave_requests l WHERE l.status='Approved' AND l.deleted_at IS NULL AND l.starts_on<=p_to AND l.ends_on>=p_from
  AND EXISTS(SELECT 1 FROM erp_private.firm_pay_people q WHERE q.firm_id=p_firm AND q.staff_id=l.staff_id) ORDER BY l.starts_on;
END $$;
