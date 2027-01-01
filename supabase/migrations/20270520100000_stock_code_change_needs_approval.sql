-- A change of stock code needs a Partner (1 Jan 2027). A file can use the stock code of the other stock method, such as 50000 for a client on Perpetual stock.
-- The line may use the other account only when a mapping approved by a Partner covers the code of the file on the invoice date. Before this, a person could map such
-- lines by hand as soon as the client had any account set up for the target. Lines already mapped keep their account; only a new or changed account is checked.
-- Same rule as stockChangeApproval in supabase/functions/staff-workspace-v12/import-control-rules.mjs.
CREATE FUNCTION erp_private.stock_code_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE tb text:=btrim(coalesce(NEW.normalized->>'tb_code',''));rc text;d text;at date;cid uuid;targets text[];
BEGIN
 IF NEW.account_code IS NULL OR (TG_OP='UPDATE' AND NEW.account_code IS NOT DISTINCT FROM OLD.account_code) THEN RETURN NEW; END IF;
 IF tb IN('50000','50010') AND NEW.account_code IN('10190','10200') THEN targets:=ARRAY['10190','10200'];
 ELSIF tb IN('10190','10200') AND NEW.account_code IN('50000','50010') THEN targets:=ARRAY['50000','50010'];
 ELSE RETURN NEW; END IF;
 SELECT client_id INTO cid FROM erp_private.projects WHERE project_id=NEW.project_id;
 rc:=upper(btrim(coalesce(NEW.normalized->>'routing_code','')));
 d:=coalesce(NEW.normalized->>'date','');
 IF d ~ '^\d{4}-\d{2}-\d{2}' THEN at:=left(d,10)::date; ELSE SELECT period_start INTO at FROM erp_private.workbook_batches WHERE batch_id=NEW.batch_id; END IF;
 IF NOT EXISTS(SELECT 1 FROM erp_private.client_purchase_routing(cid) m WHERE m.status='Active' AND m.erp_account_code=ANY(targets)
   AND (m.item_code=tb OR (m.item_code IS NULL AND upper(m.routing_code)=rc)) AND m.effective_from<=at AND (m.effective_to IS NULL OR m.effective_to>=at)) THEN
  RAISE EXCEPTION 'The file says %, and no approved change lets this client use % on %. A Manager proposes the change in the client''s routing map and a Partner approves it first.',tb,NEW.account_code,at USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.stock_code_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER stock_code_guard BEFORE INSERT OR UPDATE OF account_code ON erp_private.workbook_rows FOR EACH ROW EXECUTE FUNCTION erp_private.stock_code_guard();
