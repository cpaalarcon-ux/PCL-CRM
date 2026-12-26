-- Change Desk, a separate tool, is retired. Its objects exist only in production; elsewhere this does nothing.
-- No ERP table or function uses them. No CASCADE: if anything else depended on one of them, this stops instead of removing it.
DROP TABLE IF EXISTS public.erp_change_audit;
DROP TABLE IF EXISTS public.erp_change_requests;
DROP TABLE IF EXISTS public.erp_editable_columns;
DROP TABLE IF EXISTS public.erp_editable_tables;
DROP TABLE IF EXISTS public.erp_role_invites;
DROP TABLE IF EXISTS public.user_roles;
DROP FUNCTION IF EXISTS public.erp_get_record(uuid,text,text);
DROP FUNCTION IF EXISTS public.erp_request_change(uuid,text,text,jsonb,text);
DROP FUNCTION IF EXISTS public.erp_approve_change(uuid,uuid,text);
DROP FUNCTION IF EXISTS public.erp_reject_change(uuid,uuid,text);
DROP FUNCTION IF EXISTS public.erp_claim_roles(uuid);
DROP FUNCTION IF EXISTS public.erp_search_records(uuid,text,text);
DROP FUNCTION IF EXISTS public.erp_tax_position(uuid,uuid);
DROP FUNCTION IF EXISTS public.erp__act_as(uuid);
DROP FUNCTION IF EXISTS public.erp__table_info(text);
DROP FUNCTION IF EXISTS public.is_erp_staff(uuid);
DO $$ BEGIN
 IF to_regtype('public.app_role') IS NOT NULL THEN
  DROP FUNCTION IF EXISTS public.has_role(uuid,public.app_role);
  DROP TYPE public.app_role;
 END IF;
END $$;
DROP FUNCTION IF EXISTS public.update_updated_at_column();
