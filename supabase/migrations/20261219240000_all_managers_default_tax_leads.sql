-- Partner decision of 2 Dec 2026: every Manager is a Tax Lead by default.
-- Until now a Manager could confirm or approve VAT, credit (withholding tax) and excise rules, annual due-date rules and tax exceptions only with the individual APPROVE_TAX_RULES
-- right, or as an assigned Tax Manager while the role's permission was switched on. Now any Manager passes this gate; a Partner already did.
-- Unchanged: the person who prepared a rule still cannot confirm or approve it (tax_rule_lead_guard), every approval is recorded under the approver's own name, a Supervisor or
-- below still cannot approve, and the individual right and the Tax Manager assignment still work and count the same way (they now only matter for non-Managers, which the right cannot
-- be granted to). The role assignment screens are kept so a Partner can still name a lead for a particular engagement.
CREATE OR REPLACE FUNCTION erp_private.tax_rules_approver() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT (erp_private.actor()).staff_id IS NOT NULL AND (
  (erp_private.actor()).category_code IN('PARTNER','MANAGER')
  OR EXISTS(SELECT 1 FROM erp_private.staff_capabilities x
         WHERE x.staff_id=(erp_private.actor()).staff_id AND x.capability='APPROVE_TAX_RULES' AND x.deleted_at IS NULL
          AND (x.expires_on IS NULL OR x.expires_on>=(now() AT TIME ZONE 'Africa/Nairobi')::date)))
$$;
