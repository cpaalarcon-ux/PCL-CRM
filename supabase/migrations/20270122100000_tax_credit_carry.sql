-- Credit carried from the client's previous return (VAT month to month, income tax year to year).
-- Each year's work can sit in its own project, and the person preparing the new year may not be assigned to last year's project. This read-only
-- function gives a return, to anyone allowed on that return's own project, only the closing credit of the same client's previous return of the
-- same tax: one row for the last Locked or Filed return and one for the last Submitted return. It stores nothing and changes no figure.
CREATE FUNCTION erp_private.tax_previous_credit(p_case uuid)
RETURNS TABLE(stage text,ends_on date,status text,credit numeric,same_project boolean,project_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 WITH me AS (
  SELECT c.case_id,c.project_id,c.kind,c.starts_on,p.client_id FROM erp_private.tax_cases c JOIN erp_private.projects p ON p.project_id=c.project_id
  WHERE c.case_id=p_case AND c.kind IN('VAT','Company','Individual') AND erp_private.project_allowed(c.project_id)
 ), earlier AS (
  SELECT CASE WHEN x.status='Submitted' THEN 'SUBMITTED' ELSE 'FINAL' END AS stage,x.ends_on,x.status::text AS status,
   GREATEST(0,COALESCE((x.result->>CASE WHEN x.kind='VAT' THEN 'carry_forward' ELSE 'overpayment' END)::numeric,0)) AS credit,
   x.project_id=me.project_id AS same_project,p.project_name::text AS project_name,x.amendment_no,x.case_id
  FROM me JOIN erp_private.projects p ON p.client_id=me.client_id AND p.deleted_at IS NULL
  JOIN erp_private.tax_cases x ON x.project_id=p.project_id AND x.kind=me.kind AND x.ends_on<me.starts_on AND x.deleted_at IS NULL AND x.status IN('Locked','Filed','Submitted')
 )
 SELECT DISTINCT ON(e.stage) e.stage,e.ends_on,e.status,e.credit,e.same_project,e.project_name
 FROM earlier e ORDER BY e.stage,e.ends_on DESC,e.same_project DESC,e.amendment_no DESC,e.case_id
$$;
REVOKE ALL ON FUNCTION erp_private.tax_previous_credit(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.tax_previous_credit(uuid) TO erp_api;
