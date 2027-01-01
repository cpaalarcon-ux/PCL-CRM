import {ONE_FILE} from './document-index-rules.mjs';
import {effectiveStaffAreas} from './staff-access-control.mjs';
import {canUseAction,hasVisibleActionGroup} from './staff-action-rights.mjs';
import {measureWorkspaceRead} from './workspace-read-performance.mjs';
import {viewCounts} from './people-pages.ts';
import {explainTag,listTimings} from './workspace-read-profile.mjs';

export async function readWorkspaceLanding(tx:any,a:any,requestedFirm?:string,landingData?:any,deferMyWork=false){
 const base=landingData||(await measureWorkspaceRead(a.category_code,'landing_context',()=>tx`select
   erp_private.uat_scope_enabled() as uat_client_scope,
   array(select area_code from erp_private.staff_area_restrictions where staff_id=${a.staff_id}) as denied_areas,
   array(select right_code from erp_private.staff_right_restrictions where staff_id=${a.staff_id}) as denied_rights,
   coalesce((select jsonb_agg(f order by f.firm_code) from
     (select firm_id,firm_code,legal_name from erp_private.firms where deleted_at is null) f),'[]'::jsonb) as firms`))[0];
 const allowed_areas=effectiveStaffAreas(a.category_code,base.denied_areas)
   .filter(area=>hasVisibleActionGroup(a.category_code,area,base.denied_rights));
 const firm_id=base.firms.find((f:any)=>f.firm_id===requestedFirm)?.firm_id||null;
 let my_work=null;
 const canReadMyWork=allowed_areas.includes('projects')&&!base.denied_rights.includes('task.view');
 if(canReadMyWork&&!deferMyWork&&a.category_code==='INTERN'){
  // The Intern task scope is independent of client/project RLS. Show only own work across authorised firms.
  const tasks=await measureWorkspaceRead(a.category_code,'landing_tasks',()=>tx`select task_id,task_name,status,due_at,'Assigned task' project_name,count(*) over()::int open_count,count(*) filter(where (due_at at time zone 'Africa/Nairobi')::date < (now() at time zone 'Africa/Nairobi')::date) over()::int overdue_count from erp_private.tasks where assigned_to=${a.staff_id} and deleted_at is null and status not in ('Completed','Cancelled') order by due_at nulls last,task_id limit 5`);
  my_work={open_count:tasks[0]?.open_count??0,overdue_count:tasks[0]?.overdue_count??0,tasks:tasks.map(({open_count,overdue_count,...task}:any)=>task)};
 }else if(canReadMyWork&&!deferMyWork){
  const tasks=await measureWorkspaceRead(a.category_code,'landing_tasks',()=>tx`with assigned as materialized (
    select task_id,task_name,status,due_at,project_id from erp_private.tasks
    where assigned_to=${a.staff_id} and deleted_at is null and status not in ('Completed','Cancelled')
   ), project_ids as materialized (
    select distinct project_id from assigned
   ), visible_projects as materialized (
    -- Recheck each distinct assigned parent under the same invoker RLS.
    -- Bounded indexed lookups avoid re-evaluating the parent policies per task.
    select p.project_id,p.client_id,p.project_name from project_ids x
    cross join lateral (
     select p.project_id,p.client_id,p.project_name from erp_private.projects p
     where p.project_id=x.project_id and p.deleted_at is null
       and (${firm_id}::uuid is null or p.handling_firm_id=${firm_id}::uuid)
     offset 0
    ) p
   ), client_ids as materialized (
    select distinct client_id from visible_projects
   ), visible_clients as materialized (
    select c.client_id from client_ids x
    cross join lateral (
     select c.client_id from erp_private.clients c
     where c.client_id=x.client_id and c.deleted_at is null
     offset 0
    ) c
   )
   select t.task_id,t.task_name,t.status,t.due_at,p.project_name,
    count(*) over ()::int as open_count,
    count(*) filter (where (t.due_at at time zone 'Africa/Nairobi')::date < (now() at time zone 'Africa/Nairobi')::date) over ()::int as overdue_count
   from assigned t
   join visible_projects p using(project_id)
   join visible_clients c using(client_id)
   order by case
     when (t.due_at at time zone 'Africa/Nairobi')::date < (now() at time zone 'Africa/Nairobi')::date then 0
     when t.status in ('Returned','Blocked','Pending manager') then 1
     when t.status='In Review' then 2 else 3 end,
     t.due_at nulls last,t.task_id
   limit 5`);
  my_work={open_count:tasks[0]?.open_count??0,overdue_count:tasks[0]?.overdue_count??0,
   tasks:tasks.map(({open_count,overdue_count,...task}:any)=>task)};
 }
 const can_open_messenger=allowed_areas.includes('communications')&&canUseAction(base.denied_rights,{action:'discussion_list'});
 return {me:{staff_id:a.staff_id,login_id:a.login_id,full_name:a.full_name,category_code:a.category_code,allowed_areas,restricted_rights:base.denied_rights,can_open_messenger},
  uat_client_scope:base.uat_client_scope,firms:base.firms,firm_id,my_work,...(deferMyWork&&canReadMyWork?{my_work_pending:true}:{})};
}

// Materialize the *same* RLS-filtered active parent relations once. The
// old joins checked project/client scope repeatedly for every child dataset.
// Keep this an invoker query: never use a service-role snapshot or cached grants.
export async function readWorkspace(tx:any,a:any,modules:ReadonlySet<string>|null=null,areas:string[]|null=null,off:string[]=[],sections:ReadonlySet<string>|null=null,options:{explain?:boolean}={}){
 const allowed=(area:string,right?:string)=>(areas===null||areas.includes(area))&&(!right||!off.includes(right));
 const detail=(modules===null||modules.has('work_history'))&&allowed('projects');
 const history=(modules===null||modules.has('document_history'))&&allowed('projects');
 const staff=allowed('staff_access','staff.view'),staffFirms=staff&&(sections===null||sections.has('staff_firm_register')),documents=allowed('documents','files.view')&&(sections===null||sections.has('document_register')),time=allowed('time_hr','timesheet.view')&&(sections===null||sections.has('timesheet_register')),communications=allowed('communications');
 // Partner/Manager record scope does not use task procedures, so their procedures and logged hours
 // (per-row access checks, about 0.8 s on staging) load with the task screens: task_detail_register.
 const taskDetail=!['PARTNER','MANAGER'].includes(a.category_code)||sections===null||sections.has('task_detail_register');
 const q=options.explain?explainTag(tx):tx;
 const rows=await q`with workspace_clients as materialized (
   select c.* from erp_private.clients c where c.deleted_at is null
 ), workspace_opening_clients as materialized (
   -- Preserve the invoker's visibility on BOTH ledger relations. Resolve the
   -- existence check once for the authorized client set, not per client row.
   select distinct lp.client_id from erp_private.ledger_periods lp
   join workspace_clients c on c.client_id=lp.client_id
   where exists(select 1 from erp_private.ledger_journals lj where lj.period_id=lp.period_id and lj.kind='Opening' and lj.status='Posted')
     and lp.starts_on<=(now() at time zone 'Africa/Nairobi')::date
     and lp.ends_on>=(now() at time zone 'Africa/Nairobi')::date
 ), workspace_projects as materialized (
   select p.* from workspace_clients c cross join lateral (
    select p.* from erp_private.projects p where p.client_id=c.client_id and p.deleted_at is null offset 0
   ) p
 ), workspace_tasks as materialized (
   select t.* from workspace_projects p cross join lateral (
    select t.* from erp_private.tasks t where t.project_id=p.project_id and t.deleted_at is null and not ${a.category_code==='INTERN'}::boolean offset 0
   ) t
   union all
   select t.* from erp_private.tasks t where ${a.category_code==='INTERN'&&allowed('projects','task.view')}::boolean and t.assigned_to=${a.staff_id} and t.deleted_at is null
 ), workspace_budget_access as materialized (
   select erp_private.sees_time_budget() enabled
 ), workspace_periods as materialized (
   select w.* from erp_private.project_work_periods w join workspace_projects p using(project_id) where w.status='Open'
 ), workspace_batch_documents as materialized (
   select distinct b.document_id from erp_private.workbook_batches b where b.document_id is not null
 )
 select jsonb_build_object(
 'me',jsonb_build_object('staff_id',${a.staff_id}::text,'login_id',${a.login_id}::text,'full_name',${a.full_name}::text,'category_code',${a.category_code}::text,'sees_time_budget',(select enabled from workspace_budget_access)),
 'uat_client_scope',erp_private.uat_scope_enabled(),
 'legal_structure_types',(select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select structure,subtype,engine_family,kyc_entity_type,sort_order,retired,sacco_type from erp_private.legal_structure_types order by structure,sort_order) rows),
 'firms',(select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select firm_id,firm_code,legal_name,kra_pin,email,phone,physical_address,invoice_prefix,invoice_numbering,allow_invoice_reset_to_draft,manager_discount_limit_pct,invoice_due_days,
 case when ${a.category_code}::text='PARTNER' then payment_instructions end as payment_instructions,
 case when ${a.category_code}::text='PARTNER' then bank_details end as bank_details,
 case when ${a.category_code}::text='PARTNER' then payment_terms end as payment_terms,
 case when ${a.category_code}::text='PARTNER' then invoice_signatory_name end as invoice_signatory_name,
 exists(select 1 from erp_private.firm_logos l where l.firm_id=erp_private.firms.firm_id) as has_logo from erp_private.firms where deleted_at is null order by firm_code) rows),
 'clients',(select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select c.client_id,c.company_name,c.kra_pin,c.primary_sector,c.branch_location,c.client_category,c.accepts_new_engagements,c.record_status,c.service_status,erp_private.client_status_of(c.service_status,c.record_status) client_status,c.comm_access_level,c.lifecycle_reason,c.lifecycle_changed_at,(select m.full_name from erp_private.staff_members m where m.staff_id=c.lifecycle_changed_by) lifecycle_changed_by_name,c.archive_reason,c.archived_at,c.doc_request_contact_id,c.report_delivery_contact_id,c.legal_entity_type,c.legal_structure,c.legal_subtype,c.legal_structure_note,c.legal_structure_changed_at,(select m.full_name from erp_private.staff_members m where m.staff_id=c.legal_structure_changed_by) legal_structure_changed_by_name,c.entity_evidence,c.year_end_month,c.year_end_day,c.predecessor_client_id,c.incorporation_date,c.is_pie,c.sme_audit_exempt,c.audit_requested,c.missing_fields,c.opening_balance_status,c.opening_balance_note,
  exists(select 1 from workspace_opening_clients oc where oc.client_id=c.client_id) has_opening_balance, c.revision
  from workspace_clients c order by c.company_name limit 1000) rows),
 'projects',(select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select p.project_id,p.client_id,p.handling_firm_id,p.project_name,p.service_code,p.status,p.client_hold,erp_private.onboarding_project_hold(p.project_id)::text onboarding_hold_on,p.tax_master,p.revision from workspace_projects p order by p.created_at desc,p.project_id limit 500) rows),
 -- Match the existing STABLE, SECURITY INVOKER task_work_seconds(uuid)
 -- calculation exactly, using the already RLS-authorized task row instead of
 -- invoking another RLS-filtered tasks lookup for every returned task.
 'tasks',(select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select t.task_id,t.project_id,t.assigned_to,t.task_name,t.description,t.due_at,t.status,t.blocked_reason,t.revision,t.requires_document,t.period_start,t.period_end,t.template_key,t.filing_date,t.task_type_id,eh.expected_hours,(case when ${taskDetail}::boolean and eh.task_id is not null and (select enabled from workspace_budget_access) then erp_private.task_logged_hours(t.task_id) end) logged_hours,(t.work_seconds+case when t.status='In Progress' then round(erp_private.working_seconds(t.work_started_at,now())) else 0 end)::integer work_seconds,(select rp.review_pool_status from erp_private.task_review_pool rp where rp.task_id=t.task_id) review_pool_status,t.iso_week_year,t.iso_week_number from workspace_tasks t left join erp_private.task_expected_hours eh using(task_id) order by (t.status in ('Completed','Cancelled')),t.due_at nulls last limit 1000) rows),
 'documents',case when ${documents&&a.category_code==='INTERN'&&allowed('projects','task.view')}::boolean then (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select false is_import_source,false has_import_history,d.document_id,d.doc_ref,d.client_id,d.handling_firm_id,d.project_id,d.task_id,d.category,d.import_purpose,d.file_name,d.file_size_bytes,d.version,d.is_locked,d.uploaded_at,d.uploaded_by,d.archived_at,d.archive_reason,d.retention_class,d.keep_until,d.file_removed_at,d.source_type,d.confidentiality,d.communication_id from erp_private.documents d join workspace_tasks t on t.task_id=d.task_id and t.project_id=d.project_id where d.deleted_at is null and d.category='Working Papers' and d.archived_at is null and t.assigned_to=${a.staff_id} order by d.uploaded_at desc,d.document_id limit 500) rows) when ${documents&&a.category_code!=='INTERN'}::boolean then (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select (d.category='Import Sources' or bd.document_id is not null) is_import_source,(bd.document_id is not null) has_import_history,d.document_id,d.doc_ref,d.client_id,d.handling_firm_id,d.project_id,d.task_id,d.category,d.import_purpose,d.file_name,d.file_size_bytes,d.version,d.is_locked,d.uploaded_at,d.uploaded_by,d.archived_at,d.archive_reason,d.retention_class,d.keep_until,d.file_removed_at,d.source_type,d.confidentiality,d.communication_id from erp_private.documents d left join workspace_batch_documents bd on bd.document_id=d.document_id join workspace_clients c on c.client_id=d.client_id left join workspace_projects p on p.project_id=d.project_id and p.client_id=d.client_id where d.deleted_at is null and (d.project_id is null or p.project_id is not null) order by d.uploaded_at desc limit 500) rows) else '[]'::jsonb end,
 'staff',case when ${staff}::boolean then (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select staff_id,staff_identifier,login_id,full_name,category_code,employment_type,billing_status,branch_location,contract_start_date,contract_end_date,access_status,revision from erp_private.staff_members where deleted_at is null order by full_name limit 500) rows) else '[]'::jsonb end,
 'staff_firms',case when ${staffFirms}::boolean then (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select staff_id,firm_id,scope from erp_private.staff_firm_access where deleted_at is null) rows) else '[]'::jsonb end,
 'client_firms',(select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select l.client_id,l.firm_id from erp_private.client_firm_links l join workspace_clients c using(client_id) where l.deleted_at is null) rows),
 'assignments',(select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select a.project_id,a.staff_id,a.start_date,a.end_date,a.allocation_percentage from erp_private.project_assignments a join workspace_projects p using(project_id) where a.deleted_at is null) rows),
 'work_periods',case when ${detail}::boolean then (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select w.* from workspace_periods w order by w.starts_on desc limit 500) rows) else '[]'::jsonb end,
 'work_period_tasks',case when ${detail}::boolean then (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select l.* from erp_private.work_period_tasks l join workspace_periods w using(work_period_id)) rows) else '[]'::jsonb end,
 'services',(select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select service_code,service_name from erp_private.services where is_active order by service_name) rows),
 'sectors',(select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select sector_id,name,parent_id from erp_private.sectors where deleted_at is null order by name) rows),
 'candidates',(select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select * from erp_private.assignment_candidates()) rows),
 'schedules',(select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select s.* from erp_private.project_schedules s join workspace_projects p using(project_id) where s.deleted_at is null) rows),
 'timesheets',case when ${time}::boolean then (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select t.* from erp_private.timesheets t join workspace_projects p using(project_id) where t.deleted_at is null order by t.work_date desc,t.created_at desc limit 1000) rows) else '[]'::jsonb end,
 'notifications',case when ${communications}::boolean then (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select n.* from erp_private.notifications n where n.recipient_id=${a.staff_id} and (n.task_id is null or exists(select 1 from workspace_tasks nt where nt.task_id=n.task_id)) and not exists(select 1 from erp_private.notification_reads nr where nr.notification_id=n.notification_id and nr.staff_id=${a.staff_id}) order by n.created_at desc limit 50) rows) else '[]'::jsonb end,
 'task_procedures',case when ${taskDetail}::boolean then (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select w.task_id,w.project_id,w.profile,w.stage,w.case_id,w.reviewer_id,w.prepared_by,w.closed_at,w.closed_by,w.revision from erp_private.task_procedures w join workspace_projects p using(project_id)) rows) else '[]'::jsonb end,
 'sales_reviews',(select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select s.reconciliation_id,s.project_id,s.review_type,s.starts_on,s.ends_on,s.status,s.prepared_by,s.revision,s.result from erp_private.sales_reconciliations s join workspace_projects p using(project_id) order by s.ends_on desc limit 100) rows),
 'task_events',case when ${detail}::boolean then (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select e.* from erp_private.task_events e join workspace_tasks t using(task_id) order by e.created_at desc limit 200) rows) else '[]'::jsonb end,
 'workbook_batches',case when ${history}::boolean then (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select b.* from erp_private.workbook_batches b join workspace_projects p using(project_id) where b.archived_at is null order by b.created_at desc limit 200) rows) else '[]'::jsonb end) as workspace`;
 if(options.explain)return listTimings(rows);
 return rows[0].workspace;
}



// Read only the requested history, not the core/finance/proposal snapshots.
// Non-leaders require the same minimal role-scope relationships and limits
// that scopeWorkspaceRecords receives from readWorkspace. Never accept
// project/task IDs from the browser as evidence of an assignment.
export async function readWorkspaceHistory(tx:any,a:any,section:string){
 const work=section==='work_history',documents=section==='document_history';
 if(!work&&!documents&&section!=='scope_only')throw Error('Invalid history section.');
 const narrow=!['PARTNER','MANAGER'].includes(a.category_code);
 const [r]=await tx`with workspace_clients as materialized (
   select c.client_id from erp_private.clients c where c.deleted_at is null
 ), workspace_projects as materialized (
   select p.* from workspace_clients c cross join lateral (
    select p.project_id,p.client_id,p.created_at from erp_private.projects p where p.client_id=c.client_id and p.deleted_at is null offset 0
   ) p
 ), workspace_tasks as materialized (
   select t.* from workspace_projects p cross join lateral (
    select t.task_id,t.project_id,t.assigned_to,t.status,t.due_at from erp_private.tasks t where t.project_id=p.project_id and t.deleted_at is null and not ${a.category_code==='INTERN'}::boolean offset 0
   ) t
   union all select t.task_id,t.project_id,t.assigned_to,t.status,t.due_at from erp_private.tasks t where ${a.category_code==='INTERN'}::boolean and t.assigned_to=${a.staff_id} and t.deleted_at is null
 ), workspace_periods as materialized (
   select w.* from erp_private.project_work_periods w join workspace_projects p using(project_id) where w.status='Open'
 )
 select jsonb_build_object(
 'projects',case when ${narrow}::boolean then (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select project_id,client_id from workspace_projects order by created_at desc,project_id limit 500) rows) else '[]'::jsonb end,
 'tasks',case when ${narrow}::boolean then (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select task_id,project_id,assigned_to,status from workspace_tasks order by (status in ('Completed','Cancelled')),due_at nulls last limit 1000) rows) else '[]'::jsonb end,
 'assignments',case when ${narrow}::boolean then (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select a.project_id,a.staff_id,a.start_date,a.end_date,a.allocation_percentage from erp_private.project_assignments a join workspace_projects p using(project_id) where a.deleted_at is null) rows) else '[]'::jsonb end,
 'schedules',case when ${narrow}::boolean then (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select s.project_id,s.reviewer_id from erp_private.project_schedules s join workspace_projects p using(project_id) where s.deleted_at is null) rows) else '[]'::jsonb end,
 'task_procedures',case when ${narrow}::boolean then (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select w.task_id,w.project_id,w.reviewer_id,w.prepared_by from erp_private.task_procedures w join workspace_projects p using(project_id)) rows) else '[]'::jsonb end,
 'work_periods',case when ${work}::boolean then (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select w.* from workspace_periods w order by w.starts_on desc limit 500) rows) else '[]'::jsonb end,
 'work_period_tasks',case when ${work}::boolean then (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select l.* from erp_private.work_period_tasks l join workspace_periods w using(work_period_id)) rows) else '[]'::jsonb end,
 'task_events',case when ${work}::boolean then (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select e.* from erp_private.task_events e join workspace_tasks t using(task_id) order by e.created_at desc limit 200) rows) else '[]'::jsonb end,
 'workbook_batches',case when ${documents}::boolean then (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select b.* from erp_private.workbook_batches b join workspace_projects p using(project_id) where b.archived_at is null order by b.created_at desc limit 200) rows) else '[]'::jsonb end) as workspace`;
 return r.workspace;
}

// Independent core registers. Keep exactly the existing RLS parent joins and
// role/right filtering; the caller applies scopeWorkspaceRecords as before.
export async function readWorkspaceCoreSection(tx:any,section:string,areas:string[],off:string[],recordId:string|null=null,actor:any=null){
 const allowed=(area:string,right:string)=>areas.includes(area)&&!off.includes(right);
 if(section==='staff_firm_register'){
  if(!allowed('staff_access','staff.view'))return {staff_firms:[]};
  const [r]=await tx`select (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select staff_id,firm_id,scope from erp_private.staff_firm_access where deleted_at is null) rows) as rows`;return {staff_firms:r.rows};
 }
 if(section==='timesheet_register'){
  if(!allowed('time_hr','timesheet.view'))return {timesheets:[]};
  const [r]=await tx`with workspace_clients as materialized (select client_id from erp_private.clients where deleted_at is null),
  workspace_projects as materialized (select p.* from workspace_clients c cross join lateral (select p.project_id from erp_private.projects p where p.client_id=c.client_id and p.deleted_at is null offset 0) p)
  select (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select t.* from erp_private.timesheets t join workspace_projects p using(project_id) where t.deleted_at is null order by t.work_date desc,t.created_at desc limit 1000) rows) as rows`;return {timesheets:r.rows};
 }
 if(section==='document_register'){
  if(!allowed('documents','files.view'))return {documents:[]};
  if(actor?.category_code==='INTERN')return {documents:(await readWorkspaceDocumentPage(tx,actor,areas,off,0,'Evidence',null,recordId)).documents};
  const [r]=await tx`with workspace_clients as materialized (select client_id from erp_private.clients where deleted_at is null),
  workspace_projects as materialized (select p.* from workspace_clients c cross join lateral (
    select p.project_id,p.client_id from erp_private.projects p where p.client_id=c.client_id and p.deleted_at is null offset 0
   ) p),
  workspace_batch_documents as materialized (select distinct document_id from erp_private.workbook_batches where document_id is not null)
  select (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select (d.category='Import Sources' or bd.document_id is not null) is_import_source,(bd.document_id is not null) has_import_history,d.document_id,d.doc_ref,d.client_id,d.handling_firm_id,d.project_id,d.task_id,d.category,d.import_purpose,d.file_name,d.file_size_bytes,d.version,d.is_locked,d.uploaded_at,d.uploaded_by,d.archived_at,d.archive_reason,d.retention_class,d.keep_until,d.file_removed_at,d.source_type,d.confidentiality,d.communication_id from erp_private.documents d left join workspace_batch_documents bd on bd.document_id=d.document_id join workspace_clients c on c.client_id=d.client_id left join workspace_projects p on p.project_id=d.project_id and p.client_id=d.client_id where d.deleted_at is null and (${recordId===null}::boolean or d.document_id=${recordId}) and (d.project_id is null or p.project_id is not null) order by d.uploaded_at desc limit 500) rows) as rows`;return {documents:r.rows};
 }
 if(section==='task_detail_register'){
  // The same invoker queries as the shared read; the caller allows this for Partner/Manager only.
  if(!allowed('projects','task.view'))return {task_procedures:[],task_hours:[]};
  const [r]=await tx`with workspace_clients as materialized (select client_id from erp_private.clients where deleted_at is null),
  workspace_projects as materialized (select p.* from workspace_clients c cross join lateral (select p.project_id from erp_private.projects p where p.client_id=c.client_id and p.deleted_at is null offset 0) p),
  workspace_tasks as materialized (select t.* from workspace_projects p cross join lateral (select t.task_id from erp_private.tasks t where t.project_id=p.project_id and t.deleted_at is null offset 0) t),
  workspace_budget_access as materialized (select erp_private.sees_time_budget() enabled)
  select (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select w.task_id,w.project_id,w.profile,w.stage,w.case_id,w.reviewer_id,w.prepared_by,w.closed_at,w.closed_by,w.revision from erp_private.task_procedures w join workspace_projects p using(project_id)) rows) as procedures,
   (select coalesce(jsonb_agg(rows),'[]'::jsonb) from (select t.task_id,erp_private.task_logged_hours(t.task_id) logged_hours from workspace_tasks t join erp_private.task_expected_hours eh using(task_id) where (select enabled from workspace_budget_access)) rows) as hours`;
  return {task_procedures:r.procedures,task_hours:r.hours};
 }
 throw Error('Invalid core register.');
}

// A bounded standalone document register. Filter the invoker-visible set
// before paging, with the same assignment/reviewer/task rules as the workspace.
// No confidential file contents or storage URLs are read by this query.
export async function readWorkspaceDocumentPage(tx:any,a:any,areas:string[],off:string[],page:number,kind:string,firmId:string|null,recordId:string|null=null,{query='',client=null,project=null,index=null,view='all',sort='newest',size=25}:{query?:string,client?:string|null,project?:string|null,index?:{type:string|null,from:string|null,to:string|null,state:string|null}|null,view?:string,sort?:string,size?:number}={}){
 const role=a.category_code,full=['PARTNER','MANAGER'].includes(role),intern=role==='INTERN',supervisor=role==='SUPERVISOR',projectAccess=areas.includes('projects');
 if(!areas.includes('documents')||off.includes('files.view'))return {documents:[],total:0,has_more:false};
 if(intern){
  if(!projectAccess||off.includes('task.view')||client!==null||project!==null||(recordId===null&&kind!=='Evidence'))return {documents:[],total:0,has_more:false};
  const [result]=await tx`with filtered as materialized (
    select false is_import_source,false has_import_history,d.document_id,d.doc_ref,d.client_id,d.handling_firm_id,d.project_id,d.task_id,d.category,d.import_purpose,d.file_name,d.file_size_bytes,d.version,d.is_locked,d.uploaded_at,d.uploaded_by,d.archived_at,d.archive_reason,d.retention_class,d.keep_until,d.file_removed_at,d.source_type,d.confidentiality,d.communication_id
    from erp_private.documents d join erp_private.tasks t on t.task_id=d.task_id and t.project_id=d.project_id
    where d.deleted_at is null and d.archived_at is null and d.category='Working Papers' and t.deleted_at is null and t.assigned_to=${a.staff_id}
    and (${firmId===null}::boolean or d.handling_firm_id=${firmId})
    and (${recordId===null}::boolean or d.document_id=${recordId})
    and (${query}='' or position(lower(${query}) in lower(concat_ws(' ',d.file_name,d.doc_ref,d.category)))>0)
   ), requested as (select * from filtered order by uploaded_at desc,document_id limit ${size} offset ${page*size})
   select (select count(*)::int from filtered) total,coalesce((select jsonb_agg(d order by d.uploaded_at desc,d.document_id) from requested d),'[]'::jsonb) documents`;
  return {...result,has_more:(page+1)*size<result.total};
 }
 const [result]=await tx`with workspace_clients as materialized (
   select client_id,kra_pin,company_name from erp_private.clients where deleted_at is null
 ), workspace_projects as materialized (
   select p.* from workspace_clients c cross join lateral (
    select p.project_id,p.client_id from erp_private.projects p where p.client_id=c.client_id and p.deleted_at is null offset 0
   ) p
 ), workspace_tasks as materialized (
   select t.* from workspace_projects p cross join lateral (
    select t.task_id,t.project_id,t.assigned_to,t.status from erp_private.tasks t where t.project_id=p.project_id and t.deleted_at is null offset 0
   ) t
 ), allocated as materialized (
   select p.project_id from workspace_projects p
   where ${projectAccess&&!full}::boolean and (${supervisor}::boolean or (not ${intern}::boolean and exists (
    select 1 from erp_private.project_assignments a where a.project_id=p.project_id and a.deleted_at is null and a.staff_id=${a.staff_id}
    and (a.start_date is null or a.start_date<=(now() at time zone 'Africa/Nairobi')::date)
    and (a.end_date is null or a.end_date>=(now() at time zone 'Africa/Nairobi')::date)
   )))
 ), task_access as materialized (
   select t.task_id,t.project_id from workspace_tasks t where ${projectAccess&&!full}::boolean and (
    t.assigned_to=${a.staff_id} or (not ${intern}::boolean and (
     exists(select 1 from erp_private.task_procedures w where w.task_id=t.task_id and w.reviewer_id=${a.staff_id} and w.prepared_by is distinct from ${a.staff_id})
     or (t.status='In Review' and exists(select 1 from erp_private.project_schedules s where s.project_id=t.project_id and s.deleted_at is null and s.reviewer_id=${a.staff_id}))
    ))
   )
 ), visible_projects as materialized (
   select project_id from allocated union select project_id from task_access
 ), visible_tasks as materialized (
   select t.task_id from workspace_tasks t join allocated p using(project_id) union select task_id from task_access
 ), documents as (
   select (d.category='Import Sources' or coalesce(source.found,false)) is_import_source,
    coalesce(source.found,false) has_import_history,
    d.document_id,d.doc_ref,d.client_id,d.handling_firm_id,d.project_id,d.task_id,d.category,d.import_purpose,d.file_name,d.file_size_bytes,d.version,d.is_locked,d.uploaded_at,d.uploaded_by,d.archived_at,d.archive_reason,d.retention_class,d.keep_until,d.file_removed_at,d.source_type,d.confidentiality,d.communication_id,
    i.doc_type,i.period_from,i.period_to,i.version_no,i.replaced_by,i.revision::text index_revision,c.company_name sort_name
   from erp_private.documents d join workspace_clients c on c.client_id=d.client_id
   left join erp_private.document_index i on i.document_id=d.document_id
   left join workspace_projects p on p.project_id=d.project_id and p.client_id=d.client_id
   left join lateral (
    select true as found from erp_private.workbook_batches b where b.document_id=d.document_id limit 1
   ) source on true
   where d.deleted_at is null and (d.project_id is null or p.project_id is not null)
    and (${firmId===null}::boolean or d.handling_firm_id=${firmId})
    and (${recordId===null}::boolean or d.document_id=${recordId})
    and (${client===null}::boolean or d.client_id=${client})
    and (${project===null}::boolean or d.project_id=${project} or
      exists(select 1 from workspace_tasks t where t.task_id=d.task_id and t.project_id=${project}))
    and (${query}='' or position(lower(${query}) in lower(concat_ws(' ',d.file_name,d.doc_ref,d.category,c.kra_pin,c.company_name,i.doc_type)))>0)
    and (${!index?.type}::boolean or i.doc_type=${index?.type??null})
    and (${!index?.from}::boolean or (i.period_from<=${index?.to??null}::date and i.period_to>=${index?.from??null}::date)
      or (i.document_id is null and exists(select 1 from erp_private.workbook_batches b where b.document_id=d.document_id and b.period_start<=${index?.to??null}::date and b.period_end>=${index?.from??null}::date)))
    and (${index?.state!=='none'}::boolean or i.document_id is null)
    and (${full}::boolean or exists(select 1 from visible_projects v where v.project_id=d.project_id)
      or exists(select 1 from visible_tasks v where v.task_id=d.task_id)
      or (d.project_id is null and d.task_id is null and exists(select 1 from visible_projects v join workspace_projects p using(project_id) where p.client_id=d.client_id)))
 ), filtered as materialized (select * from documents where (${recordId!==null}::boolean or (${kind}='Archived sources' and archived_at is not null)
   or (archived_at is null and ((${kind}='Import Sources' and is_import_source) or (${kind}='Evidence' and not coalesce(is_import_source,false)))))
 ), conflicts as materialized (
  -- Two files in use for the same client, type and period, where one is expected. A file that was uploaded twice unchanged is not a conflict.
  select i.client_id,i.doc_type,i.period_from,i.period_to from erp_private.document_index i join erp_private.documents d on d.document_id=i.document_id
  where i.replaced_by is null and d.deleted_at is null and d.archived_at is null and i.doc_type=any(${tx.array(ONE_FILE)}::text[]) and i.client_id in(select client_id from filtered) group by 1,2,3,4 having count(distinct d.sha256)>1
 ), marked as materialized (
  select f.*,f.doc_type is not null and f.replaced_by is null and f.archived_at is null and exists(select 1 from conflicts c where c.client_id=f.client_id and c.doc_type=f.doc_type and c.period_from=f.period_from and c.period_to=f.period_to) index_conflict from filtered f
 ), shown as materialized (select * from marked where ${index?.state!=='conflict'}::boolean or index_conflict
 ), looked as materialized (
  -- The quick views of the register. Each count is the number of records its view opens.
  select *,uploaded_by=${a.staff_id} v_mine,(uploaded_at at time zone 'Africa/Nairobi')::date>(now() at time zone 'Africa/Nairobi')::date-7 v_recent,doc_type is null v_none,replaced_by is not null v_replaced from shown
 ), listed as materialized (
  select * from looked where case ${view}::text when 'mine' then v_mine when 'recent' then v_recent when 'none' then v_none when 'conflict' then index_conflict when 'replaced' then v_replaced else true end
 ), requested as (
  select *,row_number() over(order by case when ${sort}::text='oldest' then uploaded_at end,case when ${sort}::text='client' then lower(sort_name) when ${sort}::text='name' then lower(file_name) end,
   case when ${sort}::text='period' then period_to end desc nulls last,uploaded_at desc,document_id) place from listed order by place limit ${size} offset ${page*size}
 )
 select (select count(*)::int from listed) total,
  (select jsonb_build_object('all',count(*),'mine',count(*) filter(where v_mine),'recent',count(*) filter(where v_recent),'none',count(*) filter(where v_none),'conflict',count(*) filter(where index_conflict),'replaced',count(*) filter(where v_replaced)) from looked) view_counts,
  coalesce((select jsonb_agg(to_jsonb(d)-array['place','v_mine','v_recent','v_none','v_replaced','sort_name'] order by d.place) from requested d),'[]'::jsonb) documents`;
 return {...result,has_more:(page+1)*size<result.total};
}


// Apply the same assignment, task ownership and review rules used by the
// document register. A page or exact client lookup must not inherit the old
// workspace snapshot's project and task limits.
export async function readPagedWorkspaceProjects(tx:any,a:any,{client=null,firm=null,project=null}:{client?:string|null,firm?:string|null,project?:string|null}={}){
 // Ownership of an Intern task never grants its parent project or client.
 // Refuse the project register before querying, even if an upstream RLS policy changes.
 if(a.category_code==='INTERN')return [];
 const staffId=a.staff_id,supervisor=a.category_code==='SUPERVISOR',intern=a.category_code==='INTERN';
 return tx`select p.project_id,p.client_id from erp_private.projects p
  join erp_private.clients c on c.client_id=p.client_id and c.deleted_at is null
  where p.deleted_at is null
   and (${client===null} or p.client_id=${client})
   and (${firm===null} or p.handling_firm_id=${firm})
   and (${project===null} or p.project_id=${project})
   and (${supervisor} or (
    not ${intern} and exists(select 1 from erp_private.project_assignments pa
     where pa.project_id=p.project_id and pa.staff_id=${staffId} and pa.deleted_at is null
      and (pa.start_date is null or pa.start_date<=(now() at time zone 'Africa/Nairobi')::date)
      and (pa.end_date is null or pa.end_date>=(now() at time zone 'Africa/Nairobi')::date))
   ) or exists(select 1 from erp_private.tasks t where t.project_id=p.project_id and t.deleted_at is null
    and (t.assigned_to=${staffId} or not ${intern} and (
     exists(select 1 from erp_private.task_procedures w where w.task_id=t.task_id and w.reviewer_id=${staffId} and w.prepared_by is distinct from ${staffId})
     or t.status='In Review' and exists(select 1 from erp_private.project_schedules s where s.project_id=p.project_id and s.deleted_at is null and s.reviewer_id=${staffId})
    ))
   ))`;
}

// Supervisor lead visibility uses the same capped, invoker-visible projects.
// Task and reviewer histories cannot add to this role's project scope.
export async function readSupervisorLeadClientIds(tx:any){
 const rows=await tx`select distinct scoped.client_id from (
   select p.client_id from erp_private.clients c cross join lateral (
    select p.client_id,p.created_at,p.project_id from erp_private.projects p where p.client_id=c.client_id and p.deleted_at is null offset 0
   ) p where c.deleted_at is null order by p.created_at desc,p.project_id limit 500
 ) scoped`;
 return rows.map((row:{client_id:string})=>row.client_id);
}

// Paginate after invoker RLS, firm scope, existing lower-role client scope,
// stage and literal search. Stage counts are computed over the full
// authorized firm scope (not from the visible page).
export async function readWorkspaceLeadPage(tx:any,{page,stage,query,firmId,clientIds,view='all',sort='newest',size=25}:{page:number,stage:string,query:string,firmId:string|null,clientIds:string[]|null,view?:string,sort?:string,size?:number}){
 const stageName=stage==='Inbox'?'New Lead':stage;
 const [r]=await tx`with visible as materialized (
  select l.*,a.archived_at from erp_private.leads l left join erp_private.lead_archives a using(lead_id)
  where l.deleted_at is null and (${firmId}::uuid is null or l.firm_id=${firmId}::uuid)
    and (${clientIds===null}::boolean or l.client_id is null or l.client_id=any(${clientIds||[]}::uuid[]))
 ), staged as materialized (
  select v.*,v.archived_at is null and v.stage not in('Lost','Converted') working,(now() at time zone 'Africa/Nairobi')::date today from visible v where
   (${stage}='Archived' and v.archived_at is not null or ${stage}<>'Archived' and v.archived_at is null and (${stage}='All' or v.stage=${stageName}))
   and (${query}='' or position(lower(${query}) in lower(concat_ws(' ',v.company_name,v.contact_name,v.kra_pin,v.public_source_reference,v.public_source_url)))>0)
 ), tagged as materialized (
  select s.*,s.working and s.followup_date<=s.today due,s.working and s.followup_date between s.today+1 and s.today+7 week,s.working and s.followup_date is null no_date,s.working and s.temperature='Hot' hot from staged s
 ), filtered as materialized (
  select * from tagged where case ${view} when 'due' then due when 'week' then week when 'none' then no_date when 'hot' then hot else true end
 ), counts as (
  select case when archived_at is not null then 'Archived' else stage end stage,count(*)::int count from visible group by 1
 )
 select coalesce((select jsonb_agg(to_jsonb(x)-'place'-'working'-'today'-'due'-'week'-'no_date'-'hot' order by x.place) from (select f.*,row_number() over(order by case when ${sort}='client' then lower(f.company_name) end,case when ${sort}='followup' then f.followup_date end nulls last,f.created_at desc,f.lead_id desc) place from filtered f order by place limit ${size} offset ${page*size})x),'[]'::jsonb) leads,
  (select jsonb_build_object('all',count(*),'due',count(*) filter(where due),'week',count(*) filter(where week),'none',count(*) filter(where no_date),'hot',count(*) filter(where hot)) from tagged) views,
  (select count(*)::int from filtered) total,
  coalesce((select jsonb_object_agg(stage,count) from counts),'{}'::jsonb) counts`;
 const counts=r.counts||{},total=Number(r.total)||0;
 return {leads:r.leads,total,views:r.views,counts:{...counts,Inbox:counts['New Lead']||0,All:Object.entries(counts).reduce((n,[key,value])=>key==='Archived'?n:n+Number(value),0)},has_more:(page+1)*size<total};
}

export async function readWorkspaceTaxCasePage(tx:any, {
 page, query, firm, client, project, projects, view='all', sort='newest', size=25, kind=null
}:{page:number,query:string,firm:string|null,client:string|null,project:string|null,projects:string[]|null,view?:string,sort?:string,size?:number,kind?:string|null}) {
 const [result]=await tx`
  with filtered as materialized (
   select c.case_id,c.project_id,p.project_name,cl.company_name,c.kind,c.starts_on,c.ends_on,c.status,c.amendment_no,c.filing_date
   from erp_private.tax_cases c join erp_private.projects p using(project_id)
   join erp_private.clients cl using(client_id)
   where c.deleted_at is null and p.deleted_at is null and erp_private.project_allowed(p.project_id)
   and (${projects===null} or p.project_id=any(${projects||[]}::uuid[]))
   and (${firm}::uuid is null or p.handling_firm_id=${firm}::uuid)
   and (${client}::uuid is null or p.client_id=${client}::uuid)
   and (${project}::uuid is null or p.project_id=${project}::uuid)
   and (${kind}::text is null or c.kind=${kind}::text)
   and (${query}='' or position(lower(${query}) in lower(concat_ws(' ',c.kind,c.status,c.starts_on::text,c.ends_on::text,p.project_name,cl.company_name)))>0)
  ), shown as (select * from filtered where ${view}::text='all' or lower(status)=${view}::text
  ), requested as (
   select f.*,row_number() over(order by case when ${sort}::text='client' then lower(f.company_name) end,case when ${sort}::text='oldest' then f.ends_on end,f.ends_on desc,f.case_id) at,not exists(
    select 1 from erp_private.tax_cases x where x.deleted_at is null and x.project_id=f.project_id
     and x.kind=f.kind and x.starts_on=f.starts_on and x.ends_on=f.ends_on and x.amendment_no>f.amendment_no
   ) is_latest from shown f order by at limit ${size} offset ${page*size}
  )
  select (select count(*)::int from shown) total,
   (select jsonb_build_object('all',count(*),'draft',count(*) filter(where status='Draft'),'submitted',count(*) filter(where status='Submitted'),'returned',count(*) filter(where status='Returned'),'locked',count(*) filter(where status='Locked'),'filed',count(*) filter(where status='Filed')) from filtered) views,
   coalesce((select jsonb_agg(r order by r.at) from requested r),'[]'::jsonb) rows`;
 return {...result,page,page_size:size,has_more:(page+1)*size<result.total};
}

export async function readCommunicationPage(tx:any, {
 register, page, query, firm, projects, names, me=null, view='all', sort='newest', size=25, channel=null, from=null, to=null
}:{register:string,page:number,query:string,firm:string|null,projects:string[]|null,names:boolean,me?:string|null,view?:string,sort?:string,size?:number,channel?:string|null,from?:string|null,to?:string|null}) {
 const today=tx`(now() at time zone 'Africa/Nairobi')::date`;
 const source=register==='support'?tx`
  select t.*,t.created_at sort_date,t.ticket_id sort_id,t.sla_due_at due_sort,null::text name_sort,array_position(array['Critical','High','Medium','Low'],t.priority) rank_sort,
   array_remove(array[case when t.status not in('Resolved','Closed') then 'open' end,case when t.assigned_to=${me}::uuid and t.status not in('Resolved','Closed') then 'mine' end,case when t.requester_id=${me}::uuid then 'asked' end,
    case when t.first_response_at is null and t.sla_due_at<now() and t.status not in('Resolved','Closed') then 'late' end,case when t.status='Resolved' then 'resolved' when t.status='Closed' then 'closed' end],null) in_views
  from erp_private.support_tickets t
  where t.deleted_at is null and (${projects===null} or t.project_id is null or t.project_id=any(${projects||[]}::uuid[]))
  and (${query}='' or position(lower(${query}) in lower(concat_ws(' ',t.ticket_number::text,t.subject,t.status,t.priority)))>0)`:tx`
  select c.*,(select o.reference from erp_private.letters o where o.letter_id=c.letter_id) letter_reference,c.communication_date sort_date,c.communication_id sort_id,c.followup_date due_sort,case when ${names} then lower(cl.company_name) end name_sort,0 rank_sort,
   array_remove(array[lower(c.status),case when c.status<>'Closed' and c.followup_date<=${today} then 'due' end,case when c.owner_id=${me}::uuid and c.status<>'Closed' then 'mine' end],null) in_views
  from erp_private.communications c
  left join erp_private.clients cl using(client_id)
  where c.deleted_at is null and (${firm}::uuid is null or c.firm_id=${firm}::uuid)
  and (${register}<>'letters' or c.channel='Letter') and (${channel}::text is null or c.channel=${channel}::text)
  and (${from}::date is null or c.communication_date>=${from}::date) and (${to}::date is null or c.communication_date<=${to}::date)
  and (${projects===null} or c.project_id is null or c.project_id=any(${projects||[]}::uuid[]))
  and (${query}='' or position(lower(${query}) in lower(concat_ws(' ',c.reference,c.subject,c.purpose,c.channel,c.status,case when ${names} then cl.company_name end)))>0)`;
 const [result]=await tx`
  with filtered as materialized (${source}), shown as (select * from filtered where ${view}::text='all' or ${view}::text=any(in_views)
  ), requested as (
   select s.*,row_number() over(order by case when ${sort}::text='client' then name_sort end,case when ${sort}::text='priority' then rank_sort end,case when ${sort}::text='oldest' then sort_date end,case when ${sort}::text='due' then due_sort end nulls last,sort_date desc,sort_id) at
   from shown s order by at limit ${size} offset ${page*size}
  )
  select (select count(*)::int from shown) total,${viewCounts(tx,register==='support'?'support':'correspondence')} views,
   coalesce((select jsonb_agg(to_jsonb(r)-'sort_date'-'sort_id'-'due_sort'-'name_sort'-'rank_sort'-'in_views'-'at' order by r.at) from requested r),'[]'::jsonb) rows`;
 return {...result,page,page_size:size,has_more:(page+1)*size<result.total};
}

export async function readTimesheetPage(tx:any,a:any,{
 page, week, firm, approvals, projects, view='all', sort='newest', size=25, staff=null
}:{page:number,week:string,firm:string|null,approvals:boolean,projects:string[]|null,view?:string,sort?:string,size?:number,staff?:string|null}) {
 const [result]=await tx`
  with visible as materialized (
   select t.* from erp_private.timesheets t join erp_private.projects p using(project_id)
   join erp_private.clients c on c.client_id=p.client_id
   where t.deleted_at is null and p.deleted_at is null and c.deleted_at is null
    and (${firm}::uuid is null or p.handling_firm_id=${firm}::uuid)
    and (${projects===null} or p.project_id=any(${projects||[]}::uuid[]))
    and ((${approvals} and t.staff_id<>${a.staff_id} and t.status='Submitted') or
     (not ${approvals} and t.staff_id=${a.staff_id} and t.work_date between ${week}::date and ${week}::date+6))
  ), filtered as materialized (
   select v.*,array_remove(array[lower(v.status),case when v.billable then 'billable' else 'non_billable' end,case when v.work_date<(now() at time zone 'Africa/Nairobi')::date-7 then 'old' end],null) in_views from visible v where ${staff}::uuid is null or v.staff_id=${staff}::uuid
  ), shown as (select * from filtered where ${view}::text='all' or ${view}::text=any(in_views)
  ), requested as (
   select s.*,row_number() over(order by case when ${sort}::text='staff' then lower(erp_private.staff_name(s.staff_id)) end,case when ${sort}::text='oldest' then work_date end,case when ${sort}::text='hours' then hours end desc nulls last,work_date desc,created_at desc,timesheet_id) at
   from shown s order by at limit ${size} offset ${page*size}
  ), daily as (
   select work_date,sum(hours) hours from visible group by work_date
  )
  select (select count(*)::int from shown) total,(select coalesce(sum(hours),0)::float8 from shown) hours,${viewCounts(tx,'times')} views,
   coalesce((select jsonb_agg(to_jsonb(r)-'in_views'-'at' order by r.at) from requested r),'[]'::jsonb) rows,
   coalesce((select jsonb_object_agg(work_date,hours) from daily where work_date between ${week}::date and ${week}::date+6),'{}'::jsonb) hours_by_day`;
 return {...result,page,page_size:size,has_more:(page+1)*size<result.total};
}

export async function readClientActivityPage(tx:any,{
 client,page,communications,kyc,external
}:{client:string,page:number,communications:boolean,kyc:boolean,external:boolean}) {
 const size=25;
 const [result]=await tx`
  with events as materialized (
   select c.communication_id id,c.communication_date::timestamp at time zone 'Africa/Nairobi' occurred,c.channel kind,c.subject body,
    case when c.channel='Internal note' then 'Internal' else 'Client communication' end note
   from erp_private.communications c where ${communications} and c.client_id=${client}
    and c.deleted_at is null and (${external} or c.channel='Internal note')
   union all
   select l.letter_id,l.issued_at,'Letter',l.reference||' · '||l.subject,case l.status when 'Issued' then 'Client letter issued' when 'Superseded' then 'Client letter, replaced by a later version' else 'Client letter, withdrawn' end
   from erp_private.letters l where ${communications} and (l.client_id=${client} or l.lead_id in(select x.lead_id from erp_private.leads x where x.client_id=${client})) and l.issued_at is not null
   union all
   select v.version_id,v.recorded_at,'KYC change',coalesce(nullif(v.change_reason,''),'KYC record changed'),'Internal'
   from erp_private.client_kyc_change_versions v where ${kyc} and v.client_id=${client}
  ), requested as (
   select * from events order by occurred desc,id,kind limit ${size} offset ${page*size}
  )
  select (select count(*)::int from events) total,
   coalesce((select jsonb_agg(r order by r.occurred desc,r.id,r.kind) from requested r),'[]'::jsonb) rows`;
 return {...result,page,page_size:size,has_more:(page+1)*size<result.total};
}
