-- One monthly pack, version 2 of the purchase mapping document (28 Dec 2026). The one decision on the pack is the month-end close. Its approval already ends when lines, summaries or postings change.
-- From now on it also ends when the evidence behind the figures changes: an account mapping, a VAT decision, a stock count or the figures of a return. A close approved before this keeps the rule it was approved under.
ALTER TABLE erp_private.month_closes ADD COLUMN pack_print text;
CREATE FUNCTION erp_private.month_pack_print(p_period uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH m AS (SELECT w.project_id,w.starts_on,w.ends_on FROM erp_private.project_work_periods w WHERE w.work_period_id=p_period)
 SELECT md5(concat_ws('|',
  (SELECT md5(string_agg(concat_ws(':',r.row_id,r.route,r.category_code,r.account_code,v.decision,v.deductible_percentage,v.vat_rate_key,v.income_treatment,v.input_attribution),',' ORDER BY r.row_id)) FROM m JOIN erp_private.workbook_rows r ON r.project_id=m.project_id JOIN erp_private.workbook_batches b USING(batch_id) LEFT JOIN erp_private.tax_row_reviews v ON v.row_id=r.row_id
    WHERE b.archived_at IS NULL AND NOT r.is_split_parent AND coalesce(nullif(r.normalized->>'date',''),b.period_start::text) BETWEEN m.starts_on::text AND m.ends_on::text),
  (SELECT string_agg(s.control_id||':'||md5(s.result::text),',' ORDER BY s.control_id) FROM erp_private.stock_controls s,m WHERE s.project_id=m.project_id AND s.status='Approved' AND s.starts_on<=m.ends_on AND s.ends_on>=m.starts_on),
  -- Only the figures: a return that is approved and filed after the close changes its status, not its evidence. An amendment is its own later work.
  (SELECT string_agg(c.kind||':'||md5(c.result::text),',' ORDER BY c.kind) FROM erp_private.tax_cases c,m WHERE c.project_id=m.project_id AND c.deleted_at IS NULL AND c.amendment_no=0 AND c.starts_on=m.starts_on AND c.ends_on=m.ends_on)))
$$;
CREATE FUNCTION erp_private.month_pack_keep() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.status='Closed' AND OLD.status IS DISTINCT FROM 'Closed' THEN NEW.pack_print:=erp_private.month_pack_print(NEW.work_period_id); END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pack_print BEFORE UPDATE OF status ON erp_private.month_closes FOR EACH ROW EXECUTE FUNCTION erp_private.month_pack_keep();
CREATE OR REPLACE FUNCTION erp_private.month_close_state(p_period uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN c.status='Closed' AND (c.data_print<>erp_private.month_print(p_period) OR c.pack_print IS NOT NULL AND c.pack_print<>erp_private.month_pack_print(p_period)) THEN 'Changed after close' ELSE c.status END FROM erp_private.month_closes c WHERE c.work_period_id=p_period
$$;
-- The pack reads line amounts the same way as the checks do.
GRANT EXECUTE ON FUNCTION erp_private.risk_amount(text) TO erp_api;
REVOKE ALL ON FUNCTION erp_private.month_pack_print(uuid),erp_private.month_pack_keep() FROM PUBLIC,anon,authenticated,service_role;
