-- Supervisors and Assistants prepare the returns, so they may read the tax obligations of the clients they can already open
-- (the person's decision, 2 January 2027). Until now only Partners and Managers could, so the Tax register was empty for them.
-- Reading only: adding and changing obligations stays with Partners and Managers through tax_obligations_scope.
--
-- Tax periods and filings are kept by project, and these roles see only the projects they are on. If part of a client's tax work
-- is in a project they cannot open, a filed return would look overdue. Such a client's obligations stay closed to them.
CREATE FUNCTION erp_private.tax_obligations_open(p_client uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 RETURN erp_private.client_allowed(p_client) AND NOT EXISTS(SELECT 1 FROM erp_private.projects e WHERE e.client_id=p_client AND e.deleted_at IS NULL
  AND (EXISTS(SELECT 1 FROM erp_private.tax_cases c WHERE c.project_id=e.project_id AND c.deleted_at IS NULL) OR EXISTS(SELECT 1 FROM erp_private.tax_filings f WHERE f.project_id=e.project_id))
  AND NOT erp_private.project_allowed(e.project_id));
END
$$;
REVOKE ALL ON FUNCTION erp_private.tax_obligations_open(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.tax_obligations_open(uuid) TO erp_api;
CREATE POLICY tax_obligations_read ON erp_private.client_tax_obligations FOR SELECT TO erp_api
 USING((SELECT (erp_private.actor()).category_code) IN ('SUPERVISOR','ASSISTANT') AND erp_private.tax_obligations_open(client_id));
