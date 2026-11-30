-- Client PIN uniqueness includes soft-deleted records. Return only input PINs
-- that would collide, without disclosing client records or allowing this loader to restore them.
CREATE FUNCTION erp_private.client_import_reserved_pins(pins text[], firm uuid)
RETURNS TABLE(pin text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
 SELECT DISTINCT c.kra_pin
 FROM erp_private.clients c
 WHERE (erp_private.actor()).category_code IN ('ASSISTANT','SUPERVISOR')
   AND erp_private.firm_allowed(firm)
   AND cardinality(pins) <= 200
   AND c.kra_pin = ANY(pins)
   AND c.deleted_at IS NOT NULL
$$;
REVOKE ALL ON FUNCTION erp_private.client_import_reserved_pins(text[],uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.client_import_reserved_pins(text[],uuid) TO erp_api;
