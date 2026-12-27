-- Faster document reads, same rules (ERP speed plan step 2; stacked on 20270110100006).
-- DRAFT: independent security review before any hosted database.
--
-- A timed production read (19 Dec 2026, Partner) spent 3.1 s on the documents list for about 470 documents.
-- documents_read calls document_allowed() for every row, and that helper looks up the signed-in staff member
-- (actor()) up to six times and runs client_allowed(), project_allowed() or task_allowed() for that row.
--
-- batch_read (upload batches) is deliberately left as project_allowed(project_id). The import_period_guard trigger
-- looks up one upload batch for every workbook row inserted or updated, so a list built per statement would be
-- rebuilt for every row: in review, updating 200 rows went from 1-3 s to 20-83 s.
--
-- This migration does not change any helper. It adds read-only helpers with NO arguments that return the signed-in
-- staff member's own allowed ids, each built by running the EXISTING helper over every candidate row:
--   my_allowed_client_ids()   = clients  where client_allowed(client_id)
--   my_allowed_project_ids()  = projects where project_allowed(project_id)
--   my_allowed_firm_ids()     = firms    where firm_allowed(firm_id)
--   my_document_task_ids()    = tasks assigned to me where task_allowed(task_id)   (the Assistant/Intern branch)
--   my_granted_document_ids() = documents where document_granted(document_id)
--   my_category()             = (actor()).category_code
-- The read rules then compare each row with those lists, wrapped in scalar subqueries so each list is built once per
-- statement instead of once per row (the pattern Supabase documents for RLS performance). Each helper only ever
-- answers for the caller, so a direct call reveals nothing the caller cannot already read.
--
-- documents_read keeps the exact conditions of document_allowed(c,f,p,t,cat,false) OR (document_granted AND
-- firm_allowed), AND the Restricted rule. The writing-only branch (KYC Pending uploads) is false for reads, as before.
-- Write, archive and lock rules keep calling document_allowed() unchanged.
-- tests/document_upload_access_single_lookup.test.mjs compares the rows every role reads, old against new.

create or replace function erp_private.my_category()
returns text language sql stable security definer set search_path to '' as $function$
 select (erp_private.actor()).category_code
$function$;

create or replace function erp_private.my_allowed_firm_ids()
returns uuid[] language sql stable security definer set search_path to '' as $function$
 select coalesce(array_agg(f.firm_id),'{}') from erp_private.firms f where erp_private.firm_allowed(f.firm_id)
$function$;

create or replace function erp_private.my_allowed_client_ids()
returns uuid[] language sql stable security definer set search_path to '' as $function$
 select coalesce(array_agg(c.client_id),'{}') from erp_private.clients c where erp_private.client_allowed(c.client_id)
$function$;

create or replace function erp_private.my_allowed_project_ids()
returns uuid[] language sql stable security definer set search_path to '' as $function$
 select coalesce(array_agg(p.project_id),'{}') from erp_private.projects p where erp_private.project_allowed(p.project_id)
$function$;

create or replace function erp_private.my_document_task_ids()
returns uuid[] language sql stable security definer set search_path to '' as $function$
 select coalesce(array_agg(x.task_id),'{}') from erp_private.tasks x
 where x.assigned_to=(erp_private.actor()).staff_id and erp_private.task_allowed(x.task_id)
$function$;

create or replace function erp_private.my_granted_document_ids()
returns uuid[] language sql stable security definer set search_path to '' as $function$
 select coalesce(array_agg(distinct g.document_id),'{}') from erp_private.document_access_grants g
 where erp_private.document_granted(g.document_id)
$function$;

revoke all on function erp_private.my_category() from public,anon,authenticated,service_role;
revoke all on function erp_private.my_allowed_firm_ids() from public,anon,authenticated,service_role;
revoke all on function erp_private.my_allowed_client_ids() from public,anon,authenticated,service_role;
revoke all on function erp_private.my_allowed_project_ids() from public,anon,authenticated,service_role;
revoke all on function erp_private.my_document_task_ids() from public,anon,authenticated,service_role;
revoke all on function erp_private.my_granted_document_ids() from public,anon,authenticated,service_role;
grant execute on function erp_private.my_category() to erp_api;
grant execute on function erp_private.my_allowed_firm_ids() to erp_api;
grant execute on function erp_private.my_allowed_client_ids() to erp_api;
grant execute on function erp_private.my_allowed_project_ids() to erp_api;
grant execute on function erp_private.my_document_task_ids() to erp_api;
grant execute on function erp_private.my_granted_document_ids() to erp_api;

-- firm_allowed(f) is true for a Partner whatever f is (even NULL), and otherwise only for a listed active firm.
ALTER POLICY documents_read ON erp_private.documents USING(deleted_at IS NULL
 AND (
  (
   (coalesce((SELECT erp_private.my_category())='PARTNER',false) OR handling_firm_id=ANY((SELECT erp_private.my_allowed_firm_ids())::uuid[]))
   AND (
    ((SELECT erp_private.is_leader()) AND client_id=ANY((SELECT erp_private.my_allowed_client_ids())::uuid[]))
    OR ((SELECT erp_private.my_category())='SUPERVISOR' AND project_id=ANY((SELECT erp_private.my_allowed_project_ids())::uuid[])
     AND category IN ('Current Year Audit','Tax Returns','Working Papers','PBC Documents','Import Sources','Correspondence','KRA Notices'))
    OR ((SELECT erp_private.my_category()) IN ('ASSISTANT','INTERN')
     AND (category='Working Papers' OR category='Import Sources' AND (SELECT erp_private.my_category())='ASSISTANT')
     AND task_id=ANY((SELECT erp_private.my_document_task_ids())::uuid[]))
   )
  )
  OR (document_id=ANY((SELECT erp_private.my_granted_document_ids())::uuid[])
   AND (coalesce((SELECT erp_private.my_category())='PARTNER',false) OR handling_firm_id=ANY((SELECT erp_private.my_allowed_firm_ids())::uuid[])))
 )
 AND (confidentiality='Normal' OR (SELECT erp_private.incoming_restricted_ok())));

-- Security review (23 Dec 2026): erp_api does not need to run firm_allowed_as() (added by 20270110100006) itself.
-- Only SECURITY DEFINER helpers call it, and they run as their owner. Called directly it would tell any signed-in
-- user which firms another staff member can open.
revoke execute on function erp_private.firm_allowed_as(uuid,text,uuid) from erp_api;
