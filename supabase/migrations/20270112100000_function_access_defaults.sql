-- Two consistency rules for database functions. No screen, role or record rule changes.
-- 1. A SECURITY DEFINER function in erp_private is callable by the ERP's own role (erp_api), not by every database role.
--    Functions that were already granted to a named role keep that grant.
-- 2. The proposal guard names its search path, like the other guards.
DO $$
DECLARE f record;
BEGIN
 FOR f IN
  SELECT p.oid::regprocedure AS fn FROM pg_catalog.pg_proc p
  WHERE p.pronamespace='erp_private'::regnamespace AND p.prosecdef AND p.prokind='f'
   AND EXISTS(SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')
 LOOP
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO erp_api',f.fn);
  EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC',f.fn);
 END LOOP;
END $$;
ALTER FUNCTION erp_private.change_proposals_guard() SET search_path=pg_catalog;
