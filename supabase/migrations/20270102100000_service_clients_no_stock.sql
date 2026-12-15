-- Service clients that hold no stock (11 Dec 2026). Same rule as supabase/functions/staff-workspace-v12/no-stock-rules.mjs.
-- A client holds no stock on a date when at least one business activity is in force then and every one of them is in the Consultancy pack.
-- For such a client the stock route is closed: no purchase row may be mapped to a route 1 account (STOCK purchases and inventory balances),
-- no purchase routing mapping may point to one, and no stock policy may be set for a Consultancy activity. 50150 Cost of services supplied
-- stays open: it is where costs billed directly to a client go. Rows already mapped keep their account; only new mappings are checked.
CREATE FUNCTION erp_private.client_holds_no_stock(p_client uuid,p_on date) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT count(*)>0 AND bool_and(a.pack_code='Consultancy')
 FROM erp_private.client_activities a
 WHERE a.client_id=p_client AND a.effective_from<=p_on AND (a.effective_to IS NULL OR a.effective_to>=p_on)
$$;
REVOKE ALL ON FUNCTION erp_private.client_holds_no_stock(uuid,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.client_holds_no_stock(uuid,date) TO erp_api;

CREATE FUNCTION erp_private.no_stock_closed(p_code text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT route=1 FROM erp_private.account_catalog WHERE code=p_code),false) AND p_code<>'50150'
$$;
REVOKE ALL ON FUNCTION erp_private.no_stock_closed(text) FROM PUBLIC;

CREATE FUNCTION erp_private.no_stock_row_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cid uuid; d text; at date;
BEGIN
 IF NEW.account_code IS NULL OR (TG_OP='UPDATE' AND NEW.account_code IS NOT DISTINCT FROM OLD.account_code) THEN RETURN NEW; END IF;
 IF NOT erp_private.no_stock_closed(NEW.account_code) THEN RETURN NEW; END IF;
 SELECT client_id INTO cid FROM erp_private.projects WHERE project_id=NEW.project_id;
 d:=coalesce(NEW.normalized->>'date',NEW.normalized->>'return_month','');
 IF d ~ '^\d{4}-\d{2}-\d{2}' THEN at:=left(d,10)::date;
 ELSE SELECT period_start INTO at FROM erp_private.workbook_batches WHERE batch_id=NEW.batch_id; END IF;
 IF cid IS NOT NULL AND at IS NOT NULL AND erp_private.client_holds_no_stock(cid,at) THEN
  RAISE EXCEPTION 'This client is a service business with no stock on %, so account % (stock) cannot be used. Map it to an expense (EXP codes), a fixed asset (PPE codes), or 50150 Cost of services supplied for costs billed to a client.',at,NEW.account_code USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.no_stock_row_guard() FROM PUBLIC;
CREATE TRIGGER no_stock_row_guard BEFORE INSERT OR UPDATE OF account_code ON erp_private.workbook_rows FOR EACH ROW EXECUTE FUNCTION erp_private.no_stock_row_guard();

CREATE FUNCTION erp_private.no_stock_routing_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.module='Purchases' AND erp_private.no_stock_closed(NEW.erp_account_code) AND erp_private.client_holds_no_stock(NEW.client_id,NEW.effective_from) THEN
  RAISE EXCEPTION 'This client is a service business with no stock on %, so a purchase routing code cannot point to stock account %. Use an expense (EXP codes), a fixed asset (PPE codes), or 50150 Cost of services supplied.',NEW.effective_from,NEW.erp_account_code USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.no_stock_routing_guard() FROM PUBLIC;
CREATE TRIGGER no_stock_routing_guard BEFORE INSERT ON erp_private.client_routing_map FOR EACH ROW EXECUTE FUNCTION erp_private.no_stock_routing_guard();

CREATE FUNCTION erp_private.no_stock_policy_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM erp_private.client_activities a WHERE a.activity_id=NEW.activity_id AND a.pack_code='Consultancy') THEN
  RAISE EXCEPTION 'A Consultancy activity holds no stock, so it has no stock method or count. If the client also sells goods, add that business activity first.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.no_stock_policy_guard() FROM PUBLIC;
CREATE TRIGGER no_stock_policy_guard BEFORE INSERT ON erp_private.stock_policy_versions FOR EACH ROW EXECUTE FUNCTION erp_private.no_stock_policy_guard();
