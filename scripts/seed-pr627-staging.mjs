import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {branchRef,stagingTarget,usesIsolatedStaging} from './pr627-staging.mjs';

const target=stagingTarget();
if(!target.isolated)throw Error('Fictional role seeding requires the isolated branch');
if(fs.readFileSync('supabase/.temp/project-ref','utf8').trim()!==branchRef)throw Error('Unexpected linked UAT database');
const api=`https://${branchRef}.supabase.co`;
const admin=process.env.PCL_STAGING_AUTH_ADMIN;
const roles=['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN'];
const staffPrefix='62700000-0000-4000-8000-00000000000';
const fixtureFile='pr627/fictional-evidence.csv';
const evidence='reference,note\nUAT627,Fictional staging evidence\n';

async function query(sql,vars={}){
 const query=sql.replace(/:'([a-z]+)'/g,(_match,name)=>{
  if(!Object.hasOwn(vars,name))throw Error('Missing fictional fixture value');
  return `'${String(vars[name]).replaceAll("'","''")}'`;
 });
 const response=await fetch(`https://api.supabase.com/v1/projects/${branchRef}/database/query`,{
  method:'POST',headers:{Authorization:`Bearer ${process.env.SUPABASE_ACCESS_TOKEN}`,'Content-Type':'application/json'},
  body:JSON.stringify({query})
 });
 if(!response.ok){const err=await response.json().catch(()=>({}));throw Error(`Isolated staging fixture SQL failed (HTTP ${response.status}): ${String(err.message||'no detail').slice(0,400)}`);}
 const result=await response.json();
 return result[0]?String(Object.values(result[0])[0]):'';
}
if(await query(`select count(*) from erp_private.clients where not is_uat_fixture;`) !== '0')throw Error('Isolated staging unexpectedly contains non-fixture clients');
// Keep the original PR #627 boundary for all other events. Only the exact
// trusted #630 PR may use the verified, complete three-migration suffix.
// Fail closed for missing, extra or unexpected versions, before any writes.
const event=process.env.GITHUB_EVENT_PATH?JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,'utf8')):{};
const expectedSuffix=event.pull_request?.number===630&&usesIsolatedStaging(event)
 ?'20270109100000,20270110100000,20270110100001':'';
const actualSuffix=await query(`select coalesce(string_agg(version, ',' order by version),'') from supabase_migrations.schema_migrations where version>'20270108100000';`);
if(actualSuffix!==expectedSuffix)throw Error('Isolated staging migration suffix does not match the authorized candidate');
const headers={Authorization:`Bearer ${admin}`,apikey:admin,'Content-Type':'application/json'};
const rows=[];
for(const [i,role] of roles.entries()){
 const staff=staffPrefix+(i+1),email=`${staff}@staff.pcl.invalid`;
 const login=process.env[`UAT_${role}_LOGIN`],password=process.env[`UAT_${role}_PASSWORD`];
 if(!/^[A-Za-z0-9][A-Za-z0-9._-]{2,79}$/.test(login||'')||!password)throw Error(`Missing fictional ${role} credentials`);
 let auth=await query(`select id from auth.users where email=:'email';`,{email});
 if(!auth){
  const response=await fetch(`${api}/auth/v1/admin/users`,{method:'POST',headers,body:JSON.stringify({email,password,email_confirm:true})});
  if(!response.ok)throw Error(`Could not create isolated ${role} user (HTTP ${response.status})`);
  const created=await response.json();auth=created.id||created.user?.id;
 }
 if(!/^[0-9a-f-]{36}$/.test(auth||''))throw Error(`Missing isolated ${role} Auth identity`);
 rows.push({staff,auth,role,login});
}

const upload=await fetch(`${api}/storage/v1/object/staff-pilot-private/${fixtureFile}`,{
 method:'POST',headers:{...headers,'Content-Type':'text/csv','x-upsert':'true'},body:evidence
});
if(!upload.ok)throw Error(`Could not seed isolated evidence file (HTTP ${upload.status})`);

await query(`begin;
insert into erp_private.workspace_features(feature_key,enabled) values ('uat_client_scope',true)
 on conflict (feature_key) do update set enabled=excluded.enabled;

insert into erp_private.firms(firm_id,firm_code,legal_name)
 values ('62700000-0000-4000-8000-000000000010','UAT627','UAT Fictional Firm'),
 ('62700000-0000-4000-8000-000000000011','UAT627X','UAT Fictional Other Firm') on conflict (firm_id) do nothing;

insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status)
 select staff,auth,'UAT627-'||role,login,'UAT Fictional '||role,role,case when role='INTERN' then 'Internship' else 'Permanent' end,
 case when role='INTERN' then date '2035-12-31' end,'Active'
 from jsonb_to_recordset(:'roles'::jsonb) as u(staff uuid,auth uuid,role text,login text) on conflict (staff_id) do nothing;

insert into erp_private.staff_firm_access(staff_id,firm_id,scope)
 select staff,'62700000-0000-4000-8000-000000000010',case when role in ('PARTNER','MANAGER','SUPERVISOR') then 'Firm' else 'Assigned' end
 from jsonb_to_recordset(:'roles'::jsonb) as u(staff uuid,role text) on conflict do nothing;

insert into erp_private.staff_capabilities(staff_id,capability)
 select staff,'FINANCE' from jsonb_to_recordset(:'roles'::jsonb) as u(staff uuid,role text)
 where role in ('PARTNER','MANAGER') on conflict do nothing;

insert into erp_private.clients(client_id,company_name,record_status,service_status,client_category,legal_structure,legal_subtype,
 legal_entity_type,entity_evidence,year_end_month,year_end_day,owner_staff_id,is_uat_fixture)
 values ('f1c4538f-f94f-4834-86e2-223ad034082d','UAT Fictional Mlima Hardware Limited','Existing','Active','Corporate',
 'Limited Company','Private Limited Company','Limited company','Fictional staging fixture',12,31,'62700000-0000-4000-8000-000000000001',true),
 ('62700000-0000-4000-8000-000000000031','UAT Fictional Other Firm Client','Existing','Active','Corporate',
 'Limited Company','Private Limited Company','Limited company','Fictional staging fixture',12,31,'62700000-0000-4000-8000-000000000001',true) on conflict (client_id) do nothing;

insert into erp_private.client_firm_links(client_id,firm_id)
 values ('f1c4538f-f94f-4834-86e2-223ad034082d','62700000-0000-4000-8000-000000000010'),
 ('62700000-0000-4000-8000-000000000031','62700000-0000-4000-8000-000000000011') on conflict do nothing;

insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,status,owner_staff_id)
 values ('5de54ecc-7972-40d4-8ab9-1de0b5b950f1','f1c4538f-f94f-4834-86e2-223ad034082d','62700000-0000-4000-8000-000000000010',
 'UAT Fictional Mlima bookkeeping','ACC-BOOK','Draft','62700000-0000-4000-8000-000000000001'),
 ('62700000-0000-4000-8000-000000000032','62700000-0000-4000-8000-000000000031','62700000-0000-4000-8000-000000000011',
 'UAT Fictional Other Firm bookkeeping','ACC-BOOK','Draft','62700000-0000-4000-8000-000000000001') on conflict (project_id) do nothing;

insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job)
 select '5de54ecc-7972-40d4-8ab9-1de0b5b950f1',staff,'62700000-0000-4000-8000-000000000010',role
 from jsonb_to_recordset(:'roles'::jsonb) as u(staff uuid,role text) where role<>'INTERN' on conflict do nothing;

insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,status,owner_staff_id)
 values ('62700000-0000-4000-8000-000000000045','f1c4538f-f94f-4834-86e2-223ad034082d','62700000-0000-4000-8000-000000000010',
 'UAT Fictional audit engagement','AUD-STAT','Draft','62700000-0000-4000-8000-000000000001') on conflict (project_id) do nothing;

insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job)
 select '62700000-0000-4000-8000-000000000045',staff,'62700000-0000-4000-8000-000000000010',role
 from jsonb_to_recordset(:'roles'::jsonb) as u(staff uuid,role text) where role<>'INTERN' on conflict do nothing;

insert into erp_private.audit_files(audit_file_id,project_id,client_id,handling_firm_id,starts_on,ends_on,file_type,reporting_framework,created_by)
 values ('62700000-0000-4000-8000-000000000046','62700000-0000-4000-8000-000000000045','f1c4538f-f94f-4834-86e2-223ad034082d',
 '62700000-0000-4000-8000-000000000010',date '2026-01-01',date '2026-12-31','First-year','Fictional staging reporting framework',
 '62700000-0000-4000-8000-000000000001') on conflict (audit_file_id) do nothing;

insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,status,owner_staff_id)
 values ('62700000-0000-4000-8000-000000000036','f1c4538f-f94f-4834-86e2-223ad034082d','62700000-0000-4000-8000-000000000010',
 'UAT Fictional assignment test','ACC-BOOK','Draft','62700000-0000-4000-8000-000000000001') on conflict (project_id) do nothing;

insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job,start_date,end_date,allocation_percentage)
 values ('62700000-0000-4000-8000-000000000036','62700000-0000-4000-8000-000000000004','62700000-0000-4000-8000-000000000010',
 'ASSISTANT',(now() at time zone 'Africa/Nairobi')::date,(now() at time zone 'Africa/Nairobi')::date+1,25)
 on conflict (project_id,staff_id) do update set start_date=excluded.start_date,end_date=excluded.end_date,allocation_percentage=excluded.allocation_percentage;

insert into erp_private.tasks(task_id,project_id,assigned_to,task_name,due_at)
 values ('62700000-0000-4000-8000-000000000020','5de54ecc-7972-40d4-8ab9-1de0b5b950f1','62700000-0000-4000-8000-000000000004',
 'UAT Fictional bookkeeping task',now()+interval '7 days') on conflict (task_id) do nothing;

insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by)
 values ('62700000-0000-4000-8000-000000000021','f1c4538f-f94f-4834-86e2-223ad034082d','62700000-0000-4000-8000-000000000010',
 '5de54ecc-7972-40d4-8ab9-1de0b5b950f1','62700000-0000-4000-8000-000000000020','Working Papers','fictional-evidence.csv',
 :'file',:'bytes'::bigint,:'sha','text/csv','62700000-0000-4000-8000-000000000001') on conflict (document_id) do nothing;

insert into erp_private.ledger_periods(project_id,client_id,handling_firm_id,starts_on,ends_on,entity_type,entity_evidence,created_by)
 select '5de54ecc-7972-40d4-8ab9-1de0b5b950f1','f1c4538f-f94f-4834-86e2-223ad034082d','62700000-0000-4000-8000-000000000010',
 make_date(y,1,1),make_date(y,12,31),'Limited company','Fictional staging fixture','62700000-0000-4000-8000-000000000001'
 from generate_series(2026,2028) y
 where not exists(select 1 from erp_private.ledger_periods lp
  where lp.project_id='5de54ecc-7972-40d4-8ab9-1de0b5b950f1' and lp.starts_on=make_date(y,1,1) and lp.ends_on=make_date(y,12,31))
 on conflict (project_id,starts_on,ends_on) do nothing;

insert into erp_private.invoices(invoice_id,request_id,project_id,client_id,firm_id,description,invoice_date,due_date,lines,net_amount,vat_amount,created_by)
 values ('62700000-0000-4000-8000-000000000022','62700000-0000-4000-8000-000000000023','5de54ecc-7972-40d4-8ab9-1de0b5b950f1',
 'f1c4538f-f94f-4834-86e2-223ad034082d','62700000-0000-4000-8000-000000000010','UAT Fictional draft invoice',current_date,current_date,
 '[{"description":"UAT Fictional bookkeeping","line_type":"Fee","quantity":1,"unit_price":100,"net":100,"vat_rate":16,"vat":16}]',100,16,'62700000-0000-4000-8000-000000000001') on conflict (invoice_id) do nothing;
insert into erp_private.invoices(invoice_id,request_id,project_id,client_id,firm_id,invoice_number,description,invoice_date,due_date,lines,net_amount,vat_amount,created_by)
 select ('62700000-0000-4001-8000-'||lpad(n::text,12,'0'))::uuid,('62700000-0000-4002-8000-'||lpad(n::text,12,'0'))::uuid,
 '5de54ecc-7972-40d4-8ab9-1de0b5b950f1','f1c4538f-f94f-4834-86e2-223ad034082d','62700000-0000-4000-8000-000000000010',
 'UAT627-PAGED-'||n,'UAT fictional invoice pagination',date '2026-02-01'+n,date '2026-03-31',
 '[{"description":"UAT Fictional bookkeeping","line_type":"Fee","quantity":1,"unit_price":100,"net":100,"vat_rate":16,"vat":16}]',100,16,'62700000-0000-4000-8000-000000000001'
 from generate_series(1,30) n on conflict (invoice_id) do nothing;

insert into erp_private.invoices(invoice_id,request_id,project_id,client_id,firm_id,invoice_number,description,invoice_date,due_date,lines,net_amount,vat_amount,created_by)
 values ('62700000-0000-4000-8000-000000000033','62700000-0000-4000-8000-000000000034','62700000-0000-4000-8000-000000000032',
 '62700000-0000-4000-8000-000000000031','62700000-0000-4000-8000-000000000011','UAT627-OUTSIDE','Fictional cross-firm invoice',
 date '2026-03-31',date '2026-03-31','[{"description":"UAT Fictional bookkeeping","line_type":"Fee","quantity":1,"unit_price":100,"net":100,"vat_rate":16,"vat":16}]',
 100,16,'62700000-0000-4000-8000-000000000001') on conflict (invoice_id) do nothing;
insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,prepared_by)
 select '62700000-0000-4000-8000-000000000035','5de54ecc-7972-40d4-8ab9-1de0b5b950f1','VAT',date '2026-11-01',date '2026-11-30',
 '62700000-0000-4000-8000-000000000004'
 where not exists(select 1 from erp_private.tax_cases where case_id='62700000-0000-4000-8000-000000000035');

insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,prepared_by)
 select ('62700000-0000-4003-8000-'||lpad(f.n::text,12,'0'))::uuid,p.project_id,f.kind,f.starts_on,
  (f.starts_on + interval '1 month - 1 day')::date,'62700000-0000-4000-8000-000000000004'
 from erp_private.projects p join erp_private.clients c using(client_id)
 cross join lateral (
  select row_number() over(order by m.period_start,k.kind) n,m.period_start::date as starts_on,k.kind
  from generate_series(date '2026-01-01',date '2026-10-01',interval '1 month') m(period_start)
  cross join (values ('VAT'),('PAYE'),('TOT')) k(kind)
 ) f
 where p.project_id='5de54ecc-7972-40d4-8ab9-1de0b5b950f1' and c.is_uat_fixture and p.deleted_at is null
 and not exists(select 1 from erp_private.tax_cases prev
  where prev.project_id=p.project_id and prev.kind=f.kind and prev.starts_on=f.starts_on
    and prev.ends_on=(f.starts_on + interval '1 month - 1 day')::date and prev.amendment_no=0)
 on conflict (case_id) do nothing;
commit;`,{roles:JSON.stringify(rows),file:fixtureFile,bytes:Buffer.byteLength(evidence),sha:createHash('sha256').update(evidence).digest('hex')});
console.log('Five fictional roles and record-link fixtures verified on isolated staging.');
