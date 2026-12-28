-- A supplier credit note for the year before the opening balances, once approved as a prior-period adjustment, is settled: it is never mapped or posted in this year.
-- It was still counted as "not mapped", or as "VAT not confirmed", so the week, the month-end close and the filing check waited for a mapping that the database rightly refuses. Found on 28 Dec 2026.
-- A proposed adjustment is not settled yet and still counts.
CREATE FUNCTION erp_private.prior_year_settled(p_row uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM erp_private.prior_period_adjustments g WHERE g.row_id=p_row AND g.status='APPROVED')
$$;
REVOKE ALL ON FUNCTION erp_private.prior_year_settled(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.prior_year_settled(uuid) TO erp_api;
DO $patch$
DECLARE f record; d text;
BEGIN
 FOR f IN SELECT * FROM (VALUES
  ('erp_private.work_exceptions_now(uuid,date,date)','WHERE l.route IS NULL OR l.category_code IS NULL OR l.account_code IS NULL','WHERE (l.route IS NULL OR l.category_code IS NULL OR l.account_code IS NULL) AND NOT erp_private.prior_year_settled(l.row_id)'),
  ('erp_private.month_source_facts(uuid,date,date)','FROM cost WHERE route IS NULL OR category_code IS NULL OR account_code IS NULL)','FROM cost WHERE (route IS NULL OR category_code IS NULL OR account_code IS NULL) AND NOT erp_private.prior_year_settled(row_id))'),
  ('erp_private.month_outstanding(uuid)','AND (r.route IS NULL OR r.category_code IS NULL OR r.account_code IS NULL)','AND (r.route IS NULL OR r.category_code IS NULL OR r.account_code IS NULL) AND NOT erp_private.prior_year_settled(r.row_id)'),
  ('erp_private.etims_year(uuid,date,date)','AND (route IS NULL OR category_code IS NULL OR account_code IS NULL)) unmapped','AND (route IS NULL OR category_code IS NULL OR account_code IS NULL) AND NOT erp_private.prior_year_settled(row_id)) unmapped'),
  ('erp_private.work_exceptions_now(uuid,date,date)','WHERE l.dataset=''Purchases'' AND l.normalized->>''vat_category''=''Unconfirmed''','WHERE l.dataset=''Purchases'' AND l.normalized->>''vat_category''=''Unconfirmed'' AND NOT erp_private.prior_year_settled(l.row_id)'),
  ('erp_private.month_source_facts(uuid,date,date)','WHERE r.dataset=''Purchases'' AND r.normalized->>''vat_category''=''Unconfirmed''','WHERE r.dataset=''Purchases'' AND r.normalized->>''vat_category''=''Unconfirmed'' AND NOT erp_private.prior_year_settled(r.row_id)'),
  ('erp_private.month_outstanding(uuid)','r.dataset=''Purchases'' AND r.normalized->>''vat_category''=''Unconfirmed''','r.dataset=''Purchases'' AND r.normalized->>''vat_category''=''Unconfirmed'' AND NOT erp_private.prior_year_settled(r.row_id)'),
  ('erp_private.etims_year(uuid,date,date)','WHERE dataset=''Purchases'' AND vat=''Unconfirmed''','WHERE dataset=''Purchases'' AND vat=''Unconfirmed'' AND NOT erp_private.prior_year_settled(row_id)'),
  ('erp_private.unmapped_balance(uuid,uuid)','AND r.account_code IS NULL','AND r.account_code IS NULL AND NOT erp_private.prior_year_settled(r.row_id)'),
  ('erp_private.mapping_run_start(uuid,uuid,uuid,text)','AND x.account_code IS NULL','AND x.account_code IS NULL AND NOT erp_private.prior_year_settled(x.row_id)')
 ) v(fn,was,becomes) LOOP
  d:=pg_get_functiondef(f.fn::regprocedure);
  IF (length(d)-length(replace(d,f.was,'')))/length(f.was)<>1 THEN RAISE EXCEPTION '% does not read as expected',f.fn; END IF;
  EXECUTE replace(d,f.was,f.becomes);
 END LOOP;
END $patch$;
-- These checks read other tables once for every line that is mapped. Under the reader's own access each read worked out every project the person may open, which took about a third of a second a line.
-- They only refuse, so they now read as the owner: the same refusals, without that work.
ALTER FUNCTION erp_private.posted_source_mapping_guard() SECURITY DEFINER;
ALTER FUNCTION erp_private.import_period_guard() SECURITY DEFINER;
ALTER FUNCTION erp_private.split_totals_guard() SECURITY DEFINER;
ALTER FUNCTION erp_private.prior_period_row_lock() SECURITY DEFINER;
