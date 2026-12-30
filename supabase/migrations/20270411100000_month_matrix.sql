-- The approval matrix (document "Intelligent Imports, Reconciliation and Approvals", 31 Dec 2026, sections 5.2 and 5.3): one row for each client and month.
-- It reads only. Open items follow the same rules as the exception register. A month without a source is reported as such and never as nil.
CREATE FUNCTION erp_private.month_matrix(p_year integer,p_drafts boolean DEFAULT false) RETURNS TABLE(project_id uuid,client_id uuid,client_name text,project_name text,project_status text,firm_id uuid,firm_name text,month date,purchase_lines integer,open_items jsonb,sales text[],payroll text[],declared text[],obligations text[],returns jsonb,work_open boolean,filed boolean,tasks_open integer,tasks_late integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH t AS (SELECT (now() AT TIME ZONE 'Africa/Nairobi')::date AS today),
 mine AS MATERIALIZED (SELECT p.project_id,p.client_id,p.project_name,p.status,p.handling_firm_id,c.company_name,f.legal_name FROM erp_private.projects p JOIN erp_private.clients c USING(client_id) JOIN erp_private.firms f ON f.firm_id=p.handling_firm_id
  WHERE p.deleted_at IS NULL AND p.service_code='TAX-COMP' AND (p.status='Active' OR p_drafts AND p.status='Draft') AND (erp_private.actor()).staff_id IS NOT NULL AND erp_private.project_allowed(p.project_id)),
 months AS (SELECT g::date AS m,(g+interval '1 month -1 day')::date AS e FROM t,generate_series(make_date(p_year,1,1)::timestamp,least(make_date(p_year,12,1),date_trunc('month',t.today)::date)::timestamp,interval '1 month') g),
 lines AS MATERIALIZED (SELECT r.project_id,left(coalesce(nullif(r.normalized->>'date',''),b.period_start::text),7) AS ym,count(*)::int AS n FROM mine JOIN erp_private.workbook_rows r USING(project_id) JOIN erp_private.workbook_batches b USING(batch_id)
  WHERE b.archived_at IS NULL AND NOT r.is_split_parent AND r.dataset='Purchases' GROUP BY 1,2),
 items AS MATERIALIZED (SELECT q.project_id,q.m,jsonb_object_agg(q.kind,q.n) AS open_items FROM (SELECT mine.project_id,date_trunc('month',x.on_date)::date AS m,x.kind,count(*)::int AS n FROM mine CROSS JOIN LATERAL erp_private.work_exceptions_now(mine.project_id,make_date(p_year,1,1),make_date(p_year,12,31)) x
   WHERE EXISTS(SELECT 1 FROM erp_private.workbook_batches b WHERE b.project_id=mine.project_id AND b.archived_at IS NULL) GROUP BY 1,2,3) q GROUP BY 1,2),
 work AS MATERIALIZED (SELECT w.project_id,k.month_start AS m,w.work_period_id FROM mine JOIN erp_private.project_work_periods w USING(project_id) JOIN erp_private.month_work_meta k USING(work_period_id))
 SELECT p.project_id,p.client_id,p.company_name,p.project_name,p.status,p.handling_firm_id,p.legal_name,months.m,coalesce(lines.n,0),coalesce(items.open_items,'{}'::jsonb),
  ARRAY(SELECT DISTINCT i.status FROM erp_private.period_imports i WHERE i.project_id=p.project_id AND i.kind='Sales' AND i.status IN('Draft','Submitted','Returned','Confirmed') AND i.starts_on<=months.e AND i.ends_on>=months.m ORDER BY 1),
  ARRAY(SELECT DISTINCT i.status FROM erp_private.period_imports i WHERE i.project_id=p.project_id AND i.kind='Payroll' AND i.status IN('Draft','Submitted','Returned','Confirmed') AND i.starts_on<=months.e AND i.ends_on>=months.m ORDER BY 1),
  ARRAY(SELECT DISTINCT d.source_key FROM erp_private.source_declarations d WHERE d.project_id=p.project_id AND d.status='Active' AND d.period_month=months.m ORDER BY 1),
  (SELECT array_agg(DISTINCT o) FROM erp_private.client_tax_profiles v CROSS JOIN LATERAL unnest(v.obligations) o WHERE v.client_id=p.client_id AND v.status='Verified' AND v.deleted_at IS NULL AND v.effective_from<=months.e AND v.effective_to>=months.m),
  (SELECT coalesce(jsonb_object_agg(k.kind,k.status),'{}'::jsonb) FROM (SELECT DISTINCT ON(c.kind) c.kind,c.status FROM erp_private.tax_cases c WHERE c.project_id=p.project_id AND c.deleted_at IS NULL AND c.kind IN('VAT','PAYE') AND c.starts_on=months.m AND c.ends_on=months.e ORDER BY c.kind,c.amendment_no DESC) k),
  work.work_period_id IS NOT NULL,coalesce(erp_private.month_closed(work.work_period_id),false),
  coalesce(k.n,0),coalesce(k.late,0)
 FROM mine p CROSS JOIN months LEFT JOIN lines ON lines.project_id=p.project_id AND lines.ym=to_char(months.m,'YYYY-MM') LEFT JOIN items ON items.project_id=p.project_id AND items.m=months.m LEFT JOIN work ON work.project_id=p.project_id AND work.m=months.m
 LEFT JOIN LATERAL (SELECT count(*)::int AS n,count(*) FILTER(WHERE (a.due_at AT TIME ZONE 'Africa/Nairobi')::date<(SELECT today FROM t))::int AS late FROM erp_private.tasks a WHERE a.project_id=p.project_id AND a.deleted_at IS NULL AND a.status NOT IN('Completed','Cancelled') AND a.period_start>=months.m AND a.period_end<=months.e) k ON true
$$;
REVOKE ALL ON FUNCTION erp_private.month_matrix(integer,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.month_matrix(integer,boolean) TO erp_api;
