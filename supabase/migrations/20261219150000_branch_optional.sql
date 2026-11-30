-- Branch location is optional. It is held on the Branches sheet and is no longer a required client field,
-- so a client without a branch is not listed as incomplete and is not stopped at activation.
alter table erp_private.clients drop column missing_fields;
alter table erp_private.clients add column missing_fields text[] generated always as
 (array_remove(array[
  case when kra_pin is null then 'KRA PIN' end,
  case when primary_sector is null then 'Primary Sector' end,
  case when client_category is null then 'Client Category' end
 ], null)) stored;
