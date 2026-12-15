-- iTax internal codes register (requested 14 Dec 2026).
-- Each client the firm handles tax compliance for keeps ONE internal code: the iTax password the firm uses for that client, stored in the
-- existing client credential vault row (credential_type KRA_ITAX, username = the client's KRA PIN). There is no second store, so a change
-- made from the register, from a compliance task or from the client file is the same record everywhere.
--
-- Access is granted at the compliance level, not per project: a Partner, Manager, Supervisor or Assistant can see and change the code of
-- every client that has a live Tax Compliance (TAX-COMP) project in a firm they belong to, whether or not they are on that project.
-- Interns and System Administrators never see codes. A Manager or Partner can switch off itaxcode.view or itaxcode.edit for one person,
-- and switching off the Projects & Tasks area removes the register too.
--
-- Every change and every reveal is written to client_credential_events (who and when, never the code). The code is held only as
-- AES-GCM ciphertext sealed in the edge function; it never reaches activity logs (client_credentials has no change-log trigger).
-- Saving here changes the ERP record only. The real iTax password is still changed on iTax.

CREATE FUNCTION erp_private.internal_code_scope(c uuid, editing boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH a AS (SELECT x.staff_id,x.category_code FROM erp_private.actor() x)
 SELECT EXISTS(
  SELECT 1 FROM a
  JOIN erp_private.clients cl ON cl.client_id=c AND cl.deleted_at IS NULL
  WHERE a.category_code IN ('PARTNER','MANAGER','SUPERVISOR','ASSISTANT')
   AND (NOT erp_private.uat_scope_enabled() OR cl.is_uat_fixture)
   AND EXISTS (
    SELECT 1 FROM erp_private.projects p
    JOIN erp_private.firms f ON f.firm_id=p.handling_firm_id AND f.is_active AND f.deleted_at IS NULL
    WHERE p.client_id=c AND p.service_code='TAX-COMP' AND p.status IN ('Draft','Active') AND p.deleted_at IS NULL
     AND erp_private.firm_allowed(p.handling_firm_id)
   )
   AND NOT EXISTS (SELECT 1 FROM erp_private.staff_area_restrictions r WHERE r.staff_id=a.staff_id AND r.area_code='projects')
   AND NOT EXISTS (SELECT 1 FROM erp_private.staff_right_restrictions r WHERE r.staff_id=a.staff_id
    AND (r.right_code='itaxcode.view' OR (editing AND r.right_code='itaxcode.edit')))
 )
$$;
REVOKE ALL ON FUNCTION erp_private.internal_code_scope(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.internal_code_scope(uuid,boolean) TO erp_api;

-- The vault policies now accept either the per-client vault permission (unchanged) or, for the iTax row only, the compliance-level scope.
DROP POLICY client_credential_read ON erp_private.client_credentials;
DROP POLICY client_credential_create ON erp_private.client_credentials;
DROP POLICY client_credential_update ON erp_private.client_credentials;
DROP POLICY client_credential_audit_insert ON erp_private.client_credential_events;
CREATE POLICY client_credential_read ON erp_private.client_credentials FOR SELECT TO erp_api
 USING (erp_private.client_credential_scope(client_id)
  OR (credential_type='KRA_ITAX' AND erp_private.internal_code_scope(client_id)));
CREATE POLICY client_credential_create ON erp_private.client_credentials FOR INSERT TO erp_api
 WITH CHECK ((erp_private.client_credential_scope(client_id,true)
   OR (credential_type='KRA_ITAX' AND erp_private.internal_code_scope(client_id,true)))
  AND updated_by=(erp_private.actor()).staff_id AND revision=1);
CREATE POLICY client_credential_update ON erp_private.client_credentials FOR UPDATE TO erp_api
 USING (erp_private.client_credential_scope(client_id,true)
  OR (credential_type='KRA_ITAX' AND erp_private.internal_code_scope(client_id,true)))
 WITH CHECK ((erp_private.client_credential_scope(client_id,true)
   OR (credential_type='KRA_ITAX' AND erp_private.internal_code_scope(client_id,true)))
  AND updated_by=(erp_private.actor()).staff_id);
CREATE POLICY client_credential_audit_insert ON erp_private.client_credential_events FOR INSERT TO erp_api
 WITH CHECK ((erp_private.client_credential_scope(client_id,action='UPDATE')
   OR (credential_type='KRA_ITAX' AND erp_private.internal_code_scope(client_id,action='UPDATE')))
  AND actor_id=(erp_private.actor()).staff_id
  AND actor_auth_id=auth.uid() AND EXISTS (
   SELECT 1 FROM erp_private.client_credentials c WHERE c.client_id=client_credential_events.client_id
    AND c.credential_type=client_credential_events.credential_type AND c.revision=credential_revision
 ));

-- The register: every compliance client the person can reach, searchable by name, trading name or KRA PIN. It returns whether a code is
-- saved and who last changed it, never the code itself.
CREATE FUNCTION erp_private.internal_code_register(q text DEFAULT '', only_client uuid DEFAULT NULL)
RETURNS TABLE (client_id uuid, company_name text, trading_name text, kra_pin text, has_code boolean, revision integer,
 updated_at timestamptz, updated_by_name text, can_edit boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT cl.client_id,cl.company_name,cl.trading_name,cl.kra_pin,(cr.client_id IS NOT NULL),coalesce(cr.revision,0),cr.updated_at,s.full_name,
  erp_private.internal_code_scope(cl.client_id,true)
 FROM erp_private.clients cl
 LEFT JOIN erp_private.client_credentials cr ON cr.client_id=cl.client_id AND cr.credential_type='KRA_ITAX'
 LEFT JOIN erp_private.staff_members s ON s.staff_id=cr.updated_by
 WHERE cl.deleted_at IS NULL AND (only_client IS NULL OR cl.client_id=only_client)
  AND (coalesce(btrim(q),'')='' OR strpos(lower(cl.company_name||' '||coalesce(cl.trading_name,'')||' '||coalesce(cl.kra_pin,'')),lower(btrim(q)))>0)
  AND erp_private.internal_code_scope(cl.client_id)
 ORDER BY lower(cl.company_name),cl.client_id
 LIMIT 200
$$;
REVOKE ALL ON FUNCTION erp_private.internal_code_register(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.internal_code_register(text,uuid) TO erp_api;
