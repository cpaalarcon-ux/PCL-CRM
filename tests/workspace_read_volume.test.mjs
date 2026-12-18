// Production-shaped *fictional* records, no production data or credentials.
// This checks the actual workspace SQL with a test RLS invoker and larger
// counts than the incident baseline (190 clients, 109 projects, 381 tasks,
// 472 documents and 9,058 notifications). Hosted UAT separately exercises
// the real staging RLS, authenticated identities and browser rendering.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readWorkspace} from '../supabase/functions/staff-workspace-v12/workspace-read.ts';
import {scopeWorkspaceRecords} from '../supabase/functions/staff-workspace-v12/staff-access-control.mjs';
const fixture=`
create schema erp_private;
create function erp_private.uat_scope_enabled() returns boolean language sql as $$ select true $$;
create function erp_private.sees_time_budget() returns boolean language sql as $$ select false $$;
create function erp_private.client_status_of(text,text) returns text language sql as $$ select $2 $$;
create function erp_private.onboarding_project_hold(text) returns text language sql as $$ select null::text $$;
create function erp_private.task_logged_hours(text) returns numeric language sql as $$ select 0::numeric $$;
create function erp_private.task_work_seconds(text) returns integer language sql as $$ select 0 $$;
create function erp_private.assignment_candidates() returns table(staff_id text,full_name text) language sql as $$ select 'S1','Fictional staff' $$;
create table erp_private.legal_structure_types(structure text,subtype text,engine_family text,kyc_entity_type text,sort_order int,retired boolean,sacco_type text);
create table erp_private.firms(firm_id text,firm_code text,legal_name text,kra_pin text,email text,phone text,physical_address text,invoice_prefix text,invoice_numbering text,allow_invoice_reset_to_draft boolean,manager_discount_limit_pct numeric,payment_instructions text,bank_details text,payment_terms text,invoice_signatory_name text,deleted_at timestamptz);
create table erp_private.firm_logos(firm_id text);
create table erp_private.clients(client_id text primary key,firm_id text,company_name text,kra_pin text,primary_sector text,branch_location text,client_category text,accepts_new_engagements boolean,record_status text,service_status text,comm_access_level text,lifecycle_reason text,lifecycle_changed_at timestamptz,lifecycle_changed_by text,archive_reason text,archived_at timestamptz,doc_request_contact_id text,report_delivery_contact_id text,legal_entity_type text,legal_structure text,legal_subtype text,legal_structure_note text,legal_structure_changed_at timestamptz,legal_structure_changed_by text,entity_evidence text,year_end_month int,year_end_day int,predecessor_client_id text,incorporation_date date,is_pie boolean,sme_audit_exempt boolean,audit_requested boolean,missing_fields text[],opening_balance_status text,opening_balance_note text,revision int,deleted_at timestamptz);
create table erp_private.projects(project_id text primary key,client_id text,handling_firm_id text,project_name text,service_code text,status text,client_hold text,tax_master boolean,revision int,created_at timestamptz,deleted_at timestamptz);
create table erp_private.ledger_periods(period_id text,client_id text,starts_on date,ends_on date);
create table erp_private.ledger_journals(period_id text,kind text,status text);
create table erp_private.staff_members(staff_id text,staff_identifier text,login_id text,full_name text,category_code text,employment_type text,billing_status text,branch_location text,contract_start_date date,contract_end_date date,access_status text,revision int,deleted_at timestamptz);
create table erp_private.staff_firm_access(staff_id text,firm_id text,scope text,deleted_at timestamptz);
create table erp_private.tasks(task_id text primary key,project_id text,assigned_to text,task_name text,description text,due_at timestamptz,status text,blocked_reason text,revision int,requires_document boolean,period_start date,period_end date,template_key text,filing_date date,task_type_id text,iso_week_year int,iso_week_number int,deleted_at timestamptz);
create table erp_private.task_expected_hours(task_id text primary key,expected_hours numeric);
create table erp_private.task_review_pool(task_id text,review_pool_status text);
create table erp_private.documents(document_id text,doc_ref text,client_id text,handling_firm_id text,project_id text,task_id text,category text,import_purpose text,file_name text,file_size_bytes int,version int,is_locked boolean,uploaded_at timestamptz,uploaded_by text,archived_at timestamptz,archive_reason text,retention_class text,keep_until date,file_removed_at timestamptz,source_type text,confidentiality text,communication_id text,deleted_at timestamptz);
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
create table erp_private.workbook_batches(batch_id text,document_id text,project_id text,archived_at timestamptz,created_at timestamptz);
insert into erp_private.firms(firm_id,firm_code,legal_name) select 'F'||n,'F'||n,'Fictional firm '||n from generate_series(1,3) n;
insert into erp_private.clients(client_id,firm_id,company_name,record_status,service_status,revision) select 'C'||n,'F'||(1+n%3),'Fictional client '||lpad(n::text,4,'0'),'Active','Active',1 from generate_series(1,212) n;
insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,status,created_at,revision) select 'P'||n,'C'||n,'F'||(1+n%3),'Fictional project '||n,'Active',now()-n*interval '1 second',1 from generate_series(1,126) n;
insert into erp_private.tasks(task_id,project_id,assigned_to,task_name,status,due_at,revision) select 'T'||n,'P'||(1+n%126),'S'||(1+n%5),'Fictional task '||n,'Pending',now()+n*interval '1 minute',1 from generate_series(1,1800) n;
insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,category,uploaded_at) select 'D'||n,'C'||(1+n%126),'F'||(1+(1+n%126)%3),'P'||(1+n%126),'Evidence',now()-n*interval '1 second' from generate_series(1,600) n;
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
alter table erp_private.notifications enable row level security;
create policy notification_scope on erp_private.notifications for select using(recipient_id=current_setting('pcl.test_staff'));
create index notification_recipient on erp_private.notifications(recipient_id,created_at desc);
`;
test('five fictional roles retain RLS, bounded data shapes, and on-demand histories at production-like volume',async()=>{
 const db=new PGlite();try{
  await db.exec(fixture);
  const tx=async(strings,...parameters)=>(await db.query(strings.reduce((query,part,i)=>query+(i?'$'+i:'')+part,''),parameters)).rows;
  for(const [i,role] of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN'].entries()){
   const staffId='S'+(i+1),firm=role==='PARTNER'?'ALL':'F1';
   await db.exec(`reset role; select set_config('pcl.test_firm','${firm}',false); select set_config('pcl.test_staff','${staffId}',false); set role workspace_volume_reader;`);
   const actor={staff_id:staffId,login_id:'fictional',full_name:'Fictional staff',category_code:role};
   const compact=await readWorkspace(tx,actor,new Set());
   const full=await readWorkspace(tx,actor,new Set(['work_history','document_history']));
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
