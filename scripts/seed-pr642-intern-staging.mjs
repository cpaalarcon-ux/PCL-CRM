// One idempotent, non-client-data fixture, shared staging only, after migration verification.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
const ref='yfjiculexbzpkvtapudk',repo='cpaalarcon-ux/PCL-CRM';
const event=JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,'utf8')),pr=event.pull_request;
if(process.env.PROJECT_REF!==ref||process.env.PCL_ISOLATED_STAGING==='true'||fs.readFileSync('supabase/.temp/project-ref','utf8').trim()!==ref||
 pr?.number!==642||pr.base.ref!=='claude/project-thread-579nfw'||pr.head.ref!=='codex/staging-coordination-vat-workpapers'||pr.base.repo.full_name!==repo||pr.head.repo.full_name!==repo)
import {publishedYearReadbackCandidate,approvedStackedCandidate} from './pr627-staging.mjs';
const ref='yfjiculexbzpkvtapudk';
const event=JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,'utf8')),pr=event.pull_request;
if(process.env.PROJECT_REF!==ref||process.env.PCL_ISOLATED_STAGING==='true'||fs.readFileSync('supabase/.temp/project-ref','utf8').trim()!==ref||
 !(publishedYearReadbackCandidate(event)||approvedStackedCandidate(event)))
 throw Error('Refusing to seed outside the approved shared staging candidate');
const token=process.env.SUPABASE_ACCESS_TOKEN;
const login=process.env.UAT_INTERN_LOGIN,manager=process.env.UAT_MANAGER_LOGIN;
if(!/^[a-z0-9._-]+$/i.test(login||'')||login.toLowerCase()!=='ep020'||!/^[a-z0-9._-]+$/i.test(manager||'')||manager.toLowerCase()!=='ep002')throw Error('Expected approved UAT logins');
const task='64200000-0000-4000-8000-000000000020',doc='64200000-0000-4000-8000-000000000021';
const project='f93f79f0-99a4-42f9-860e-2bd7611223dd',client='32438d58-4e19-4dd1-bee2-ac92cf3ed288';
const file='fictional-intern-evidence.csv',mime='text/csv',key='uat642/'+file;
const body='reference,note\nUAT642,Fictional staging-only Intern assignment evidence\n';
const sha=createHash('sha256').update(body).digest('hex');
async function query(sql){
 const r=await fetch('https://api.supabase.com/v1/projects/'+ref+'/database/query',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({query:sql})});
 if(!r.ok)throw Error('Shared staging fixture query failed HTTP '+r.status);
 return r.json();
}
const scope=`from erp_private.projects p join erp_private.clients c using(client_id)
 join erp_private.staff_firm_access f on f.firm_id=p.handling_firm_id and f.deleted_at is null
 join erp_private.staff_members s on s.staff_id=f.staff_id and s.deleted_at is null
 join erp_private.staff_firm_access mf on mf.firm_id=p.handling_firm_id and mf.deleted_at is null
 join erp_private.staff_members m on mf.staff_id=m.staff_id and m.deleted_at is null
 where p.project_id='${project}' and c.client_id='${client}' and c.is_uat_fixture and c.deleted_at is null
 and p.deleted_at is null and p.status='Active' and p.client_hold is null
 and lower(s.login_id)='${login.toLowerCase()}' and s.category_code='INTERN' and s.access_status='Active'
 and (s.contract_start_date is null or s.contract_start_date<=current_date)
 and (s.contract_end_date is null or s.contract_end_date>=current_date)
 and lower(m.login_id)='${manager.toLowerCase()}' and m.category_code='MANAGER' and m.access_status='Active'
 and erp_private.uat_scope_enabled()`;
let verified=await query('select count(*)::int n '+scope);
if(verified[0]?.n!==1)throw Error('Fictional scope or active UAT assignment preflight failed');
const storage=await query(`select count(*)::int n from storage.buckets where id='staff-pilot-private' and public=false and '${mime}'=any(allowed_mime_types) and (file_size_limit is null or file_size_limit>=${Buffer.byteLength(body)})`);
if(storage[0]?.n!==1)throw Error('Fictional evidence is not permitted by the existing private bucket policy');
// All four ordered acceptance candidates must verify the same existing fixture.
// Only the original #642 lane may provision an entirely absent fixture. Never
// re-upload or rewrite an existing fixture; partial or mismatching evidence fails closed.
const existing=await query(`with fixture_scope as (select p.project_id,p.client_id,p.handling_firm_id,s.staff_id,m.staff_id manager_id ${scope})
 select
 (select count(*)::int from erp_private.tasks where task_id='${task}') task_count,
 (select count(*)::int from erp_private.documents where document_id='${doc}') document_count,
 (select count(*)::int from storage.objects where bucket_id='staff-pilot-private' and name='${key}') object_count,
 (select count(*)::int from fixture_scope f
  join erp_private.project_assignments a on a.project_id=f.project_id and a.staff_id=f.staff_id and a.handling_firm_id=f.handling_firm_id and a.role_on_job='INTERN'
  join erp_private.tasks t on t.project_id=f.project_id and t.assigned_to=f.staff_id
  join erp_private.documents d on d.task_id=t.task_id and d.project_id=f.project_id and d.client_id=f.client_id and d.handling_firm_id=f.handling_firm_id
  join storage.objects o on o.bucket_id='staff-pilot-private' and o.name=d.object_key
  where t.task_id='${task}' and t.deleted_at is null and t.task_name='UAT642 fictional Intern task'
    and d.document_id='${doc}' and d.deleted_at is null and d.category='Working Papers' and d.file_name='${file}' and d.mime_type='${mime}' and d.object_key='${key}' and d.sha256='${sha}'
    and d.file_size_bytes=${Buffer.byteLength(body)} and d.uploaded_by=f.manager_id) verified_count`);
const proof=existing[0];
if(proof?.task_count===1&&proof.document_count===1&&proof.object_count===1&&proof.verified_count===1){
 console.log('Verified exactly one existing fictional Intern task, linked Working Papers document and private storage object; read-only reuse.');
 process.exit(0);
}
if(pr.number!==642||proof?.task_count!==0||proof?.document_count!==0||proof?.object_count!==0)
 throw Error('Existing fictional Intern fixture is missing, partial or mismatched; stop without writes');
const keysR=await fetch('https://api.supabase.com/v1/projects/'+ref+'/api-keys?reveal=true',{headers:{Authorization:'Bearer '+token}});
if(!keysR.ok)throw Error('Staging storage credential unavailable');
const keys=await keysR.json(),admin=keys.find(k=>k.name==='service_role')?.api_key||keys.find(k=>k.type==='secret'&&k.api_key?.startsWith('sb_secret_'))?.api_key;
if(!admin)throw Error('Staging-only storage credential unavailable');
console.log('::add-mask::'+admin);
const uploaded=await fetch('https://'+ref+'.supabase.co/storage/v1/object/staff-pilot-private/'+key,{method:'POST',headers:{Authorization:'Bearer '+admin,apikey:admin,'Content-Type':mime,'x-upsert':'true'},body});
if(!uploaded.ok)throw Error('Fictional evidence storage failed HTTP '+uploaded.status);
await query(`begin;
create temporary table uat642_scope on commit drop as select p.project_id,p.client_id,p.handling_firm_id,s.staff_id,m.staff_id manager_id ${scope};
do $$ begin if (select count(*) from uat642_scope)<>1 then raise exception 'Invalid fictional assignment scope'; end if; end $$;
insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job)
 select project_id,staff_id,handling_firm_id,'INTERN' from uat642_scope on conflict(project_id,staff_id) do nothing;
insert into erp_private.tasks(task_id,project_id,assigned_to,task_name,due_at)
 select '${task}',project_id,staff_id,'UAT642 fictional Intern task',now()+interval '7 days' from uat642_scope
 where not exists(select 1 from erp_private.tasks where task_id='${task}');
insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by)
 select '${doc}',client_id,handling_firm_id,project_id,'${task}','Working Papers','${file}','${key}',${Buffer.byteLength(body)},'${sha}','${mime}',manager_id from uat642_scope
 where not exists(select 1 from erp_private.documents where document_id='${doc}');
do $$ begin
 if not exists(select 1 from uat642_scope s join erp_private.tasks t on t.project_id=s.project_id and t.assigned_to=s.staff_id
  join erp_private.documents d on d.task_id=t.task_id and d.project_id=s.project_id and d.client_id=s.client_id
  where t.task_id='${task}' and t.deleted_at is null and d.document_id='${doc}' and d.deleted_at is null
  and d.category='Working Papers' and d.file_name='${file}' and d.mime_type='${mime}' and d.object_key='${key}' and d.sha256='${sha}')
 then raise exception 'Fictional task/evidence read-back failed'; end if;
end $$;
commit;`);
console.log('Verified exactly one fictional Intern task and linked Working Papers document on shared staging only.');
