// Production-shaped *fictional* records, no production data or credentials.
// This checks the actual workspace SQL with a test RLS invoker and larger
// counts than the incident baseline (190 clients, 109 projects, 381 tasks,
// 472 documents and 9,058 notifications). Hosted UAT separately exercises
// the real staging RLS, authenticated identities and browser rendering.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readWorkspace,readWorkspaceHistory,readWorkspaceCoreSection,readWorkspaceDocumentPage,readSupervisorLeadClientIds,readPagedWorkspaceProjects} from '../supabase/functions/staff-workspace-v12/workspace-read.ts';
import {readWorkspaceAccessContext} from '../supabase/functions/staff-workspace-v12/workspace-access-context.ts';
import {scopeWorkspaceRecords,defaultStaffAreas,filterWorkspaceAccess,effectiveStaffAreas} from '../supabase/functions/staff-workspace-v12/staff-access-control.mjs';
const fixture=`
create schema erp_private;
create function erp_private.uat_scope_enabled() returns boolean language sql as $$ select true $$;
create function erp_private.sees_time_budget() returns boolean language sql stable as $$ select current_setting('pcl.test_role',true) in ('PARTNER','MANAGER') $$;
create function erp_private.client_status_of(text,text) returns text language sql as $$ select $2 $$;
create function erp_private.onboarding_project_hold(text) returns text language sql as $$ select null::text $$;
create function erp_private.task_logged_hours(text) returns numeric language sql stable as $$ select case when erp_private.sees_time_budget() then 4.25::numeric else null end $$;
create table erp_private.public_holidays(holiday_date date,is_working_day boolean);
-- The production helper's exact calculation, with the fixture's text task ID.
create function erp_private.working_seconds(p_from timestamptz,p_to timestamptz) returns numeric language sql stable set search_path to '' as $$
 select case when p_from is null or p_to is null or p_to<=p_from then 0 else coalesce((
 select sum(greatest(0,extract(epoch from least(p_to,(g.d+time '17:00') at time zone 'Africa/Nairobi')-greatest(p_from,(g.d+time '08:00') at time zone 'Africa/Nairobi'))))
 from (select x::date d from generate_series((p_from at time zone 'Africa/Nairobi')::date,(p_to at time zone 'Africa/Nairobi')::date,interval '1 day') x) g
 where extract(isodow from g.d)<6 and not exists(select 1 from erp_private.public_holidays h where h.holiday_date=g.d and not h.is_working_day)),0) end
 $$;
create function erp_private.assignment_candidates() returns table(staff_id text,full_name text) language sql as $$ select 'S1','Fictional staff' $$;
create table erp_private.legal_structure_types(structure text,subtype text,engine_family text,kyc_entity_type text,sort_order int,retired boolean,sacco_type text);
create table erp_private.firms(firm_id text,firm_code text,legal_name text,kra_pin text,email text,phone text,physical_address text,invoice_prefix text,invoice_numbering text,allow_invoice_reset_to_draft boolean,invoice_due_days integer,manager_discount_limit_pct numeric,payment_instructions text,bank_details text,payment_terms text,invoice_signatory_name text,deleted_at timestamptz);
create table erp_private.firm_logos(firm_id text);
create table erp_private.clients(client_id text primary key,firm_id text,company_name text,kra_pin text,primary_sector text,branch_location text,client_category text,accepts_new_engagements boolean,record_status text,service_status text,comm_access_level text,lifecycle_reason text,lifecycle_changed_at timestamptz,lifecycle_changed_by text,archive_reason text,archived_at timestamptz,doc_request_contact_id text,report_delivery_contact_id text,legal_entity_type text,legal_structure text,legal_subtype text,legal_structure_note text,legal_structure_changed_at timestamptz,legal_structure_changed_by text,entity_evidence text,year_end_month int,year_end_day int,predecessor_client_id text,incorporation_date date,is_pie boolean,sme_audit_exempt boolean,audit_requested boolean,missing_fields text[],opening_balance_status text,opening_balance_note text,revision int,deleted_at timestamptz);
create table erp_private.projects(project_id text primary key,client_id text,handling_firm_id text,project_name text,service_code text,status text,client_hold text,tax_master boolean,revision int,created_at timestamptz,deleted_at timestamptz);
create table erp_private.ledger_periods(period_id text,client_id text,starts_on date,ends_on date,firm_id text);
create table erp_private.ledger_journals(period_id text,kind text,status text,firm_id text);
create table erp_private.staff_members(staff_id text,staff_identifier text,login_id text,full_name text,category_code text,employment_type text,billing_status text,branch_location text,contract_start_date date,contract_end_date date,access_status text,revision int,deleted_at timestamptz);
create table erp_private.staff_area_restrictions(staff_id text,area_code text);
create table erp_private.staff_right_restrictions(staff_id text,right_code text);
create table erp_private.petty_cash_floats(float_id text,custodian_id text,status text);
create function erp_private.petty_cash_holder() returns boolean language sql stable as $$ select false $$;
create table erp_private.staff_firm_access(staff_id text,firm_id text,scope text,deleted_at timestamptz);
create table erp_private.tasks(task_id text primary key,project_id text,assigned_to text,task_name text,description text,due_at timestamptz,status text,blocked_reason text,revision int,requires_document boolean,period_start date,period_end date,template_key text,filing_date date,task_type_id text,iso_week_year int,iso_week_number int,deleted_at timestamptz,work_seconds int not null default 0,work_started_at timestamptz);
create function erp_private.task_work_seconds(p_task text) returns integer language sql stable set search_path to '' as $$
 select (t.work_seconds+case when t.status='In Progress' then round(erp_private.working_seconds(t.work_started_at,now())) else 0 end)::integer from erp_private.tasks t where t.task_id=p_task
 $$;
create table erp_private.task_expected_hours(task_id text primary key,expected_hours numeric);
create table erp_private.task_review_pool(task_id text,review_pool_status text);
create table erp_private.documents(document_id text,doc_ref text,client_id text,handling_firm_id text,project_id text,task_id text,category text,import_purpose text,file_name text,file_size_bytes int,version int,is_locked boolean,uploaded_at timestamptz,uploaded_by text,archived_at timestamptz,archive_reason text,retention_class text,keep_until date,file_removed_at timestamptz,source_type text,confidentiality text,communication_id text,deleted_at timestamptz,sha256 text);
create table erp_private.client_firm_links(client_id text,firm_id text,deleted_at timestamptz);
create table erp_private.project_assignments(project_id text,staff_id text,start_date date,end_date date,allocation_percentage numeric,deleted_at timestamptz);
create table erp_private.project_work_periods(work_period_id text,project_id text,status text,starts_on date);
create table erp_private.work_period_tasks(work_period_id text,task_id text);
create table erp_private.services(service_code text,service_name text,is_active boolean);
create table erp_private.sectors(sector_id text,name text,parent_id text,deleted_at timestamptz);
create table erp_private.project_schedules(project_id text,reviewer_id text,deleted_at timestamptz);
create table erp_private.timesheets(project_id text,staff_id text,work_date date,created_at timestamptz,deleted_at timestamptz);
create table erp_private.notifications(notification_id text,recipient_id text,task_id text,created_at timestamptz);
create table erp_private.notification_reads(notification_id text,staff_id text);
create table erp_private.task_procedures(task_id text,project_id text,profile text,stage text,case_id text,reviewer_id text,prepared_by text,closed_at timestamptz,closed_by text,revision int);
create table erp_private.sales_reconciliations(reconciliation_id text,project_id text,review_type text,starts_on date,ends_on date,status text,prepared_by text,revision int,result jsonb);
create table erp_private.task_events(task_id text,created_at timestamptz,event_type text);
create table erp_private.workbook_batches(batch_id text,document_id text,project_id text,archived_at timestamptz,created_at timestamptz,period_start date,period_end date);
create table erp_private.document_index(document_id text,client_id text,doc_type text,period_from date,period_to date,version_no int,replaced_by text,revision bigint);
insert into erp_private.firms(firm_id,firm_code,legal_name) select 'F'||n,'F'||n,'Fictional firm '||n from generate_series(1,3) n;
insert into erp_private.clients(client_id,firm_id,company_name,record_status,service_status,revision) select 'C'||n,'F'||(1+n%3),'Fictional client '||lpad(n::text,4,'0'),'Active','Active',1 from generate_series(1,212) n;
insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,status,created_at,revision) select 'P'||n,'C'||n,'F'||(1+n%3),'Fictional project '||n,'Active',now()-n*interval '1 second',1 from generate_series(1,126) n;
insert into erp_private.tasks(task_id,project_id,assigned_to,task_name,status,due_at,revision) select 'T'||n,'P'||(1+n%126),'S'||(1+n%5),'Fictional task '||n,'Pending',now()+n*interval '1 minute',1 from generate_series(1,1800) n;
insert into erp_private.task_expected_hours(task_id,expected_hours) select task_id,8 from erp_private.tasks where right(task_id,1) in ('2','5','8');
-- Procedures on some tasks, so deferring them for Partner/Manager is checked against real rows.
insert into erp_private.task_procedures(task_id,project_id,profile,stage,revision) select task_id,project_id,'Return','Preparation',1 from erp_private.tasks where right(task_id,1)='7';
-- Include varied running, stopped, future-start, null-start and removed tasks.
update erp_private.tasks set work_seconds=length(task_id)*137,status=case when right(task_id,1) in ('1','3','5') then 'In Progress' when right(task_id,1)='9' then 'Completed' else 'Pending' end,
 work_started_at=case when right(task_id,1)='1' then now()-interval '3 days' when right(task_id,1)='3' then now()+interval '1 hour' else null end;
update erp_private.tasks set deleted_at=now() where task_id='T15';
insert into erp_private.public_holidays values ((now() at time zone 'Africa/Nairobi')::date-1,false);
-- Active, historic, future, draft, duplicate Posted Opening journals and two
-- asymmetric RLS cases: visible period/hidden journal and the reverse.
insert into erp_private.ledger_periods select 'L'||n,'C'||n,current_date-180,current_date+180,'F'||(1+n%3) from generate_series(1,126) n;
update erp_private.ledger_periods set starts_on=current_date+30,ends_on=current_date+365 where period_id='L3';
update erp_private.ledger_periods set starts_on=current_date-365,ends_on=current_date-30 where period_id='L6';
update erp_private.ledger_periods set firm_id='F2' where period_id='L12';
insert into erp_private.ledger_journals select 'L'||n,'Opening',case when n=9 then 'Draft' else 'Posted' end,'F'||(1+n%3) from generate_series(1,126) n;
update erp_private.ledger_journals set firm_id='F2' where period_id='L15';
insert into erp_private.ledger_journals values ('L18','Opening','Posted','F1'),('L9','General','Posted','F1');
insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,category,file_name,uploaded_at) select 'D'||n,'C'||(1+n%126),'F'||(1+(1+n%126)%3),'P'||(1+n%126),'Evidence','Fictional %_ '||n||'.pdf',now()-n*interval '1 second' from generate_series(1,600) n;
insert into erp_private.project_assignments(project_id,staff_id,allocation_percentage) select 'P'||n,'S'||(1+n%5),100 from generate_series(1,126) n;
insert into erp_private.project_work_periods select 'W'||n,'P'||n,'Open',current_date-n from generate_series(1,126) n;
insert into erp_private.work_period_tasks select 'W'||(1+n%126),'T'||n from generate_series(1,1800) n;
insert into erp_private.task_events select 'T'||n,now()-n*interval '1 second','Fictional event' from generate_series(1,1800) n;
insert into erp_private.workbook_batches select 'B'||n,'D'||n,'P'||(1+n%126),null,now()-n*interval '1 second' from generate_series(1,250) n;
insert into erp_private.notifications select 'N'||n,'S'||(1+n%5),'T'||(1+n%1800),now()-n*interval '1 second' from generate_series(1,10000) n;
-- The test role cannot read a different firm or another person's notifications.
create role workspace_volume_reader;
grant usage on schema erp_private to workspace_volume_reader;
grant select on all tables in schema erp_private to workspace_volume_reader;
alter table erp_private.firms enable row level security;
create policy firm_scope on erp_private.firms for select using(current_setting('pcl.test_firm')='ALL' or firm_id=current_setting('pcl.test_firm'));
alter table erp_private.clients enable row level security;
create policy client_scope on erp_private.clients for select using(current_setting('pcl.test_firm')='ALL' or firm_id=current_setting('pcl.test_firm'));
alter table erp_private.projects enable row level security;
create policy project_scope on erp_private.projects for select using(current_setting('pcl.test_firm')='ALL' or handling_firm_id=current_setting('pcl.test_firm'));
alter table erp_private.tasks enable row level security;
create policy task_scope on erp_private.tasks for select using(deleted_at is null and exists(select 1 from erp_private.projects p where p.project_id=tasks.project_id) and (current_setting('pcl.test_role') not in ('ASSISTANT','INTERN') or assigned_to=current_setting('pcl.test_staff')));
alter table erp_private.ledger_periods enable row level security;
create policy opening_period_scope on erp_private.ledger_periods for select using(current_setting('pcl.test_role')<>'INTERN' and (current_setting('pcl.test_firm')='ALL' or firm_id=current_setting('pcl.test_firm')));
alter table erp_private.ledger_journals enable row level security;
create policy opening_journal_scope on erp_private.ledger_journals for select using(current_setting('pcl.test_role')<>'INTERN' and (current_setting('pcl.test_firm')='ALL' or firm_id=current_setting('pcl.test_firm')));
alter table erp_private.notifications enable row level security;
create policy notification_scope on erp_private.notifications for select using(recipient_id=current_setting('pcl.test_staff'));
create index fixture_tasks_project on erp_private.tasks(project_id);
create index fixture_projects_client on erp_private.projects(client_id);
create index fixture_ledger_period_client on erp_private.ledger_periods(client_id);
create index fixture_ledger_journal_period on erp_private.ledger_journals(period_id);
create index notification_recipient on erp_private.notifications(recipient_id,created_at desc);
`;
test('five fictional roles retain RLS, bounded data shapes, and on-demand histories at production-like volume',async()=>{
 const db=new PGlite();try{
  await db.exec(fixture);
  const sqlText=strings=>strings.reduce((query,part,i)=>query+(i?'$'+i:'')+part,'');
  const tx=async(strings,...parameters)=>(await db.query(sqlText(strings),parameters)).rows;tx.array=x=>'{'+x.map(v=>'"'+v+'"').join(',')+'}';
  // Reconstruct the previous expressions (and only those expressions). Compare
  // both actual SQL statements on the same fixture, role and transaction time.
  const legacy=async(strings,...parameters)=>{
   const sql=sqlText(strings);
   const original=sql.replace(/, workspace_opening_clients as materialized \([\s\S]*?\n \), workspace_projects/,', workspace_projects')
    .replace('exists(select 1 from workspace_opening_clients oc where oc.client_id=c.client_id)',"exists(select 1 from erp_private.ledger_periods lp join erp_private.ledger_journals lj using(period_id) where lp.client_id=c.client_id and lp.starts_on<=(now() at time zone 'Africa/Nairobi')::date and lp.ends_on>=(now() at time zone 'Africa/Nairobi')::date and lj.kind='Opening' and lj.status='Posted')")
    .replace("(t.work_seconds+case when t.status='In Progress' then round(erp_private.working_seconds(t.work_started_at,now())) else 0 end)::integer work_seconds",'erp_private.task_work_seconds(t.task_id) work_seconds')
    .replace(" and (select enabled from workspace_budget_access) then erp_private.task_logged_hours", " then erp_private.task_logged_hours")
    .replace(/select p\.\* from workspace_clients c cross join lateral \(\s*select p\.\* from erp_private\.projects p where p\.client_id=c\.client_id and p\.deleted_at is null offset 0\s*\) p/,'select p.* from erp_private.projects p join workspace_clients c using(client_id) where p.deleted_at is null')
    .replace(/select t\.\* from workspace_projects p cross join lateral \(\s*select t\.\* from erp_private\.tasks t where t\.project_id=p\.project_id and t\.deleted_at is null offset 0\s*\) t/,'select t.* from erp_private.tasks t join workspace_projects p using(project_id) where t.deleted_at is null');
   assert.notEqual(original,sql);assert.ok(!original.includes('workspace_opening_clients'));assert.ok(original.includes('erp_private.task_work_seconds(t.task_id)'));
   return (await db.query(original,parameters)).rows;
  };
  for(const [i,role] of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN'].entries()){
   const staffId='S'+(i+1),firm=role==='PARTNER'?'ALL':'F1';
   await db.exec(`reset role; select set_config('pcl.test_firm','${firm}',false); select set_config('pcl.test_staff','${staffId}',false); select set_config('pcl.test_role','${role}',false); set role workspace_volume_reader;`);
   const actor={staff_id:staffId,login_id:'fictional',full_name:'Fictional staff',category_code:role};
   await db.exec('begin');
   // Alternate execution order across roles to reduce cache-order bias.
   let previous,compact,legacyMs,optimizedMs;
   const before=async()=>{const t=performance.now();previous=await readWorkspace(legacy,actor,new Set());legacyMs=Math.round(performance.now()-t);};
   const after=async()=>{const t=performance.now();compact=await readWorkspace(tx,actor,new Set());optimizedMs=Math.round(performance.now()-t);};
   if(i%2){await after();await before();}else{await before();await after();}
   console.log(`WORKSPACE_SQL_FIXTURE ${role}: prior ${legacyMs}ms; optimized ${optimizedMs}ms`);
   // Every returned field of both changed datasets must be identical, not just counts.
   assert.deepEqual(compact.clients,previous.clients,role+' opening indicators and client scope');
   assert.deepEqual(compact.tasks,previous.tasks,role+' elapsed work and task scope');
   assert.ok(compact.tasks.every(t=>Number.isInteger(t.work_seconds)&&t.work_seconds>=0));
   if(!['PARTNER','MANAGER'].includes(role))assert.ok(compact.tasks.every(t=>t.logged_hours==null));else assert.ok(compact.tasks.some(t=>Number(t.logged_hours)===4.25));
   assert.ok(!compact.tasks.some(t=>t.task_id==='T15'));
   if(role==='INTERN')assert.ok(compact.clients.every(c=>!c.has_opening_balance));
   if(role==='MANAGER'){
    const has=id=>compact.clients.find(c=>c.client_id===id)?.has_opening_balance;
    for(const id of ['C3','C6','C9','C12','C15'])assert.equal(has(id),false,id);
    assert.equal(has('C18'),true,'duplicate posted journals must not duplicate client records');
   }
   const full=await readWorkspace(tx,actor,new Set(['work_history','document_history']));
   const work=scopeWorkspaceRecords(await readWorkspaceHistory(tx,actor,'work_history'),role,staffId);
   const documents=scopeWorkspaceRecords(await readWorkspaceHistory(tx,actor,'document_history'),role,staffId);
   const scopedFull=scopeWorkspaceRecords(full,role,staffId);
   const stable=rows=>rows.map(row=>JSON.stringify(row)).sort();
   for(const key of ['work_periods','work_period_tasks','task_events'])assert.deepEqual(stable(work[key]),stable(scopedFull[key]),role+' independent '+key);
   assert.deepEqual(stable(documents.workbook_batches),stable(scopedFull.workbook_batches),role+' independent document history');
   assert.deepEqual(work.workbook_batches,[]);assert.deepEqual(documents.task_events,[]);
   const areas=defaultStaffAreas(role),deferred=await readWorkspace(tx,actor,new Set(),areas,[],new Set());
   for(const k of ['documents','timesheets','staff_firms'])assert.deepEqual(deferred[k],[],role+' deferred '+k);
   const baseline=scopeWorkspaceRecords(filterWorkspaceAccess(await readWorkspace(tx,actor,new Set(),areas,[]),areas),role,staffId);
   const ref=['PARTNER','MANAGER'].includes(role)?{}:await readWorkspaceHistory(tx,actor,'scope_only');
   if(role==='SUPERVISOR'){
    const visible=scopeWorkspaceRecords(filterWorkspaceAccess({me:{},suite:{},...ref},areas),role,staffId);
    const baselineClientIds=[...new Set(visible.projects.map(p=>p.client_id))].sort();
    assert.deepEqual((await readSupervisorLeadClientIds(tx)).sort(),baselineClientIds,'fast lead scope matches the workspace project scope');
   }
   // Task procedures and logged hours: Partner/Manager defer them to task_detail_register; other roles never do.
   {
    const legacyFull=await readWorkspace(tx,actor,new Set(),areas,[]),lean=await readWorkspace(tx,actor,new Set(),areas,[],new Set());
    if(['PARTNER','MANAGER'].includes(role)){
     assert.ok(legacyFull.task_procedures.length>0&&legacyFull.tasks.some(t=>t.logged_hours!==null),role+' fixture has procedures and hours');
     assert.deepEqual(lean.task_procedures,[],role+' procedures deferred');
     assert.ok(lean.tasks.every(t=>t.logged_hours===null),role+' logged hours deferred');
     const withDetail=await readWorkspace(tx,actor,new Set(),areas,[],new Set(['task_detail_register']));
     assert.deepEqual(withDetail.tasks,legacyFull.tasks,role+' requested detail keeps tasks identical');
     assert.deepEqual(stable(withDetail.task_procedures),stable(legacyFull.task_procedures),role+' requested detail keeps procedures identical');
     const detail=await readWorkspaceCoreSection(tx,'task_detail_register',areas,[]);
     assert.deepEqual(stable(detail.task_procedures),stable(legacyFull.task_procedures),role+' independent procedures');
     const {applySectionData}=await import('../staff-section-data.mjs');
     const snap={me:{staff_id:staffId,category_code:role,allowed_areas:areas,restricted_rights:[]},firms:[],tasks:lean.tasks,task_procedures:[],workspace_sections:[]};
     applySectionData(snap,{section:'task_detail_register',staff_id:staffId,category_code:role,allowed_areas:areas,restricted_rights:[],firm_ids:[],core:detail},'task_detail_register');
     assert.deepEqual(snap.tasks.map(t=>Number(t.logged_hours||0)),legacyFull.tasks.map(t=>Number(t.logged_hours||0)),role+' hours applied onto the same tasks');
     assert.deepEqual(stable(snap.task_procedures),stable(legacyFull.task_procedures));
     assert.ok(lean.tasks.every(t=>t.logged_hours===null),'applying never edits the original task objects');
    }else{
     assert.deepEqual(lean.task_procedures,legacyFull.task_procedures,role+' keeps procedures in the shared read');
     assert.deepEqual(lean.tasks,legacyFull.tasks,role+' keeps tasks unchanged');
    }
   }
   for(const [section,key] of [['document_register','documents'],['timesheet_register','timesheets'],['staff_firm_register','staff_firms']]){
    const core=await readWorkspaceCoreSection(tx,section,areas,[]);
    const scoped=scopeWorkspaceRecords(filterWorkspaceAccess({...ref,...core,me:{},suite:{}},areas),role,staffId);
    assert.deepEqual(stable(scoped[key]),stable(baseline[key]),role+' independent '+key);
   }
   // Page every authorised document category before slicing; page sizes,
   // deterministic ordering, direct links and no cross-firm records.
   const docKey=d=>d.document_id,ids=rows=>rows.map(docKey).sort();
   // Uncapped reference data read under the same fixture RLS role; the
   // production's legacy 500-document snapshot is not the expected total.
   const allRefs={
    projects:await tx`select * from erp_private.projects where deleted_at is null`,
    tasks:await tx`select * from erp_private.tasks where deleted_at is null`,
    assignments:await tx`select * from erp_private.project_assignments where deleted_at is null`,
    schedules:await tx`select * from erp_private.project_schedules where deleted_at is null`,
    task_procedures:await tx`select * from erp_private.task_procedures`,
    documents:await tx`select d.*, (d.category='Import Sources' or exists(select 1 from erp_private.workbook_batches b where b.document_id=d.document_id)) is_import_source from erp_private.documents d join erp_private.clients c on c.client_id=d.client_id left join erp_private.projects p on p.project_id=d.project_id and p.client_id=d.client_id where (d.project_id is null or p.project_id is not null)`
   };
   const allScoped=scopeWorkspaceRecords(filterWorkspaceAccess({...allRefs,me:{},suite:{}},areas),role,staffId);
   if(['SUPERVISOR','ASSISTANT','INTERN'].includes(role)){
    const pagedScope=await readPagedWorkspaceProjects(tx,actor);
    assert.deepEqual(pagedScope.map(p=>p.project_id).sort(),allScoped.projects.map(p=>p.project_id).sort(),role+' page scope matches uncapped assignment scope');
    if(role==='INTERN'){
     assert.deepEqual(pagedScope,[],'an assigned task never grants parent-project visibility');
     const noQuery=()=>{throw Error('Intern parent-project query must not execute');};
     assert.deepEqual(await readPagedWorkspaceProjects(noQuery,actor,{project:'P102',client:'C102',firm}),[]);
    }
    if(pagedScope.length){
     const {project_id,client_id}=pagedScope[0];
     assert.deepEqual(await readPagedWorkspaceProjects(tx,actor,{project:project_id,client:client_id,firm}),[{project_id,client_id}]);
     assert.deepEqual(await readPagedWorkspaceProjects(tx,actor,{project:project_id,client:client_id,firm:'F2'}),[]);
    }
   }
   const allDocs=allScoped.documents;
   if(role==='PARTNER')assert.equal(allDocs.length,600,'full register exceeds legacy snapshot');
   for(const kind of ['Evidence','Import Sources','Archived sources']){
    const expected=allDocs.filter(d=>kind==='Archived sources'?!!d.archived_at:!d.archived_at&&!!d.is_import_source===(kind==='Import Sources'));
    const pages=[];let page=0,more;
    do{const result=await readWorkspaceDocumentPage(tx,actor,areas,[],page++,kind,null);assert.ok(result.documents.length<=25);assert.equal(result.total,expected.length);pages.push(...result.documents);more=result.has_more;assert.ok(page<30,'paging must terminate');}while(more);
    assert.equal(new Set(pages.map(docKey)).size,pages.length,role+' no duplicate document pages');
    assert.deepEqual(ids(pages),ids(expected),role+' exact authorised '+kind+' set');
    if(pages.length){
     const first=pages[0],direct=await readWorkspaceDocumentPage(tx,actor,areas,[],0,'Evidence',null,first.document_id);
     assert.deepEqual(ids(direct.documents),[first.document_id],role+' direct record read');
     const firmPage=await readWorkspaceDocumentPage(tx,actor,areas,[],0,kind,first.handling_firm_id);
     assert.ok(firmPage.documents.every(d=>d.handling_firm_id===first.handling_firm_id));
     const found=await readWorkspaceDocumentPage(tx,actor,areas,[],0,kind,null,null,{client:first.client_id,query:first.file_name});
     assert.ok(found.documents.some(record=>record.document_id===first.document_id),'literal search finds the scoped document');
     assert.ok(found.documents.every(record=>record.client_id===first.client_id),'scoped search cannot return another client');
    }
   }
   const deniedDocs=await readWorkspaceDocumentPage(tx,actor,areas,['files.view'],0,'Evidence',null);
   assert.deepEqual(deniedDocs.documents,[],role+' individual file right denied');
   const access=await readWorkspaceAccessContext(tx,actor),again=await readWorkspaceAccessContext(tx,actor);
   assert.equal(access.scope_stamp,again.scope_stamp);assert.match(access.scope_stamp,/^[a-f0-9]{32}$/);
   await tx`select set_config('pcl.test_firm',${firm==='F1'?'F2':'F1'},false)`;
   const changed=await readWorkspaceAccessContext(tx,actor);assert.notEqual(changed.scope_stamp,access.scope_stamp,role+' firm/record scope stamp changes');
   await tx`select set_config('pcl.test_firm',${firm},false)`;
   if(role==='ASSISTANT'){
    await db.exec('savepoint scope_change; reset role');
    await tx`update erp_private.project_assignments set end_date=current_date-1 where staff_id=${staffId}`;
    await tx`insert into erp_private.staff_right_restrictions(staff_id,right_code) values(${staffId},'client.view')`;
    await db.exec('set role workspace_volume_reader');
    const revoked=await readWorkspaceAccessContext(tx,actor);assert.notEqual(revoked.scope_stamp,access.scope_stamp,'revoked assignments invalidate scope');assert.ok(revoked.restricted_rights.includes('client.view'));
    await db.exec('rollback to savepoint scope_change; release savepoint scope_change');
   }
   await db.exec('commit');
   for(const key of ['work_periods','work_period_tasks','task_events','workbook_batches'])assert.deepEqual(compact[key],[],role+' '+key);
   assert.ok(full.work_periods.length>0&&full.task_events.length>0&&full.workbook_batches.length>0,role);
   assert.equal(full.clients.length,compact.clients.length);
   assert.ok(full.projects.every(p=>firm==='ALL'||p.handling_firm_id===firm));
   assert.ok(full.documents.every(p=>firm==='ALL'||p.handling_firm_id===firm));
   assert.ok(full.notifications.every(n=>n.recipient_id===staffId));
   assert.ok(full.notifications.length<=50&&full.tasks.length<=1000&&full.documents.length<=500);
   const scoped=scopeWorkspaceRecords(full,role,staffId);
   assert.ok(scoped.projects.every(p=>firm==='ALL'||p.handling_firm_id===firm));
   if(role==='INTERN')assert.ok(scoped.tasks.every(t=>t.assigned_to===staffId));
  }
 }finally{await db.close();}
});
test('a Partner can time each list of the same workspace read under the same access rules',async()=>{
 const db=new PGlite();try{
  await db.exec(fixture);
  const sqlText=strings=>strings.reduce((query,part,i)=>query+(i?'$'+i:'')+part,'');
  const seen=[];
  const tx=async(strings,...parameters)=>{const sql=sqlText(strings);seen.push(sql);return (await db.query(sql,parameters)).rows;};
  await db.exec(`reset role; select set_config('pcl.test_firm','ALL',false); select set_config('pcl.test_staff','S1',false); select set_config('pcl.test_role','PARTNER',false); set role workspace_volume_reader;`);
  const actor={staff_id:'S1',login_id:'fictional',full_name:'Fictional staff',category_code:'PARTNER'};
  const profile=await readWorkspace(tx,actor,new Set(['work_history']),null,[],null,{explain:true});
  assert.ok(seen[0].startsWith('explain (analyze, verbose, format json) with workspace_clients'));
  const lists=profile.lists.map(x=>x.list);
  for(const key of ['clients','projects','tasks','documents','notifications'])assert.ok(lists.includes(key),key);
  assert.ok(profile.lists.every(x=>Number.isInteger(x.ms)&&x.ms>=0));
  assert.ok(profile.lists.some(x=>x.ms>0),'at least one list takes measurable time');
  for(let i=1;i<profile.lists.length;i++)assert.ok(profile.lists[i-1].ms>=profile.lists[i].ms,'slowest first');
  assert.ok(profile.shared.some(x=>x.name==='workspace_clients'));
  assert.ok(Number.isInteger(profile.total_ms));
  // The normal read is unchanged by the option.
  const normal=await readWorkspace(tx,actor,new Set(['work_history']));
  assert.ok(Array.isArray(normal.clients)&&normal.clients.length>0);
 }finally{await db.close();}
});

// Compare the complete fingerprint and landing payload with the pre-optimization
// query, under the same invoker role and stable statement date.
async function legacyWorkspaceAccessContext(tx,a,includeLanding=false){
 const [g]=await tx`select
  array(select area_code from erp_private.staff_area_restrictions where staff_id=${a.staff_id} order by area_code) denied_areas,
  array(select right_code from erp_private.staff_right_restrictions where staff_id=${a.staff_id} order by right_code) denied_rights,
  array(select firm_id from erp_private.firms where deleted_at is null order by firm_id) firm_ids,
  case when ${includeLanding}::boolean then coalesce((select jsonb_agg(f order by f.firm_code)
   from (select firm_id,firm_code,legal_name from erp_private.firms where deleted_at is null) f),'[]'::jsonb) end landing_firms,
  case when ${includeLanding}::boolean then erp_private.uat_scope_enabled() end landing_uat_scope,
  md5(jsonb_build_array(
   (now() at time zone 'Africa/Nairobi')::date,
   erp_private.uat_scope_enabled(),
   (select coalesce(jsonb_agg(jsonb_build_array(firm_id,scope) order by firm_id,scope),'[]'::jsonb) from erp_private.staff_firm_access where staff_id=${a.staff_id} and deleted_at is null),
   (select coalesce(jsonb_agg(client_id order by client_id),'[]'::jsonb) from erp_private.clients where deleted_at is null),
   (select coalesce(jsonb_agg(jsonb_build_array(project_id,client_id,handling_firm_id) order by project_id),'[]'::jsonb) from erp_private.projects where deleted_at is null),
   (select coalesce(jsonb_agg(jsonb_build_array(project_id,start_date,end_date) order by project_id,start_date,end_date),'[]'::jsonb) from erp_private.project_assignments where staff_id=${a.staff_id} and deleted_at is null),
   (select coalesce(jsonb_agg(jsonb_build_array(task_id,project_id) order by task_id),'[]'::jsonb) from erp_private.tasks where assigned_to=${a.staff_id} and deleted_at is null),
   (select coalesce(jsonb_agg(jsonb_build_array(task_id,project_id,prepared_by) order by task_id),'[]'::jsonb) from erp_private.task_procedures where reviewer_id=${a.staff_id}),
   (select coalesce(jsonb_agg(project_id order by project_id),'[]'::jsonb) from erp_private.project_schedules where reviewer_id=${a.staff_id} and deleted_at is null),
   (select coalesce(jsonb_agg(jsonb_build_array(task_id,project_id) order by task_id),'[]'::jsonb) from erp_private.tasks where deleted_at is null and status='In Review' and exists(select 1 from erp_private.project_schedules ps where ps.project_id=erp_private.tasks.project_id and ps.reviewer_id=${a.staff_id} and ps.deleted_at is null))
  )::text) scope_stamp`;
 return {staff_id:a.staff_id,category_code:a.category_code,allowed_areas:effectiveStaffAreas(a.category_code,g.denied_areas),restricted_rights:g.denied_rights,firm_ids:g.firm_ids,scope_stamp:g.scope_stamp,...(includeLanding?{landing:{denied_areas:g.denied_areas,denied_rights:g.denied_rights,firms:g.landing_firms,uat_client_scope:g.landing_uat_scope}}:{})};
}

test('access-context deduplication preserves exact scope fingerprints and landing data for all five roles',async()=>{
 const db=new PGlite();try{
  await db.exec(fixture);
  await db.exec(`insert into erp_private.project_schedules(project_id,reviewer_id,deleted_at)
   select p,'S'||i,null from generate_series(1,5) i cross join (values('P3'),('P3'),('P1')) x(p);
   insert into erp_private.project_schedules values ('P6','S1',now());
   update erp_private.tasks set status='In Review' where project_id in ('P3','P1');
   insert into erp_private.staff_firm_access values ('S1','F1','Full',null),('S2','F2','Limited',null);
   insert into erp_private.staff_area_restrictions values ('S2','finance');
   insert into erp_private.staff_right_restrictions values ('S3','files.view');
   alter table erp_private.project_schedules enable row level security;
   create policy schedule_scope on erp_private.project_schedules for select using(exists(select 1 from erp_private.projects p where p.project_id=project_schedules.project_id));
  `);
  const tx=async(strings,...parameters)=>(await db.query(strings.reduce((q,part,i)=>q+(i?'$'+i:'')+part,''),parameters)).rows;
  for(const [i,role] of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN'].entries()){
   const staffId='S'+(i+1),firm=role==='PARTNER'?'ALL':'F1',actor={staff_id:staffId,category_code:role};
   await db.exec(`reset role; select set_config('pcl.test_firm','${firm}',false); select set_config('pcl.test_staff','${staffId}',false); select set_config('pcl.test_role','${role}',false); set role workspace_volume_reader; begin;`);
   for(const landing of [false,true]){
    const before=await legacyWorkspaceAccessContext(tx,actor,landing);
    const after=await readWorkspaceAccessContext(tx,actor,landing);
    assert.deepEqual(after,before,role+' exact payload and fingerprint');
    if(landing)assert.equal(after.landing.firms.length,role==='PARTNER'?3:1);
   }
   const before=await readWorkspaceAccessContext(tx,actor);
   await db.exec('savepoint change_schedule; reset role');
   await tx`delete from erp_private.project_schedules where reviewer_id=${staffId} and project_id='P3'`;
   await db.exec('set role workspace_volume_reader');
   const changed=await readWorkspaceAccessContext(tx,actor);
   assert.notEqual(changed.scope_stamp,before.scope_stamp,role+' schedule removal invalidates fingerprint');
   assert.deepEqual(changed,await legacyWorkspaceAccessContext(tx,actor));
   await db.exec('rollback to savepoint change_schedule; release savepoint change_schedule; commit');
  }
 }finally{await db.close();}
});
