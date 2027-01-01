// Migration 20270121100000 changes HOW the client row read rule (rows_read on workbook_rows) checks access, not WHO
// reads what. Starting from the state 20270110100007 leaves, it records, for every role, both UAT settings and signed
// out: project_allowed() for every project, my_allowed_project_ids(), and the workbook rows read through RLS; applies
// 20270121100000; and requires identical answers. It also times a 200-row update with two per-row triggers that look
// up workbook rows one at a time (as split_totals_guard and the period guard do), and single-row reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const mig=name=>fs.readFileSync(new URL('../supabase/migrations/'+name,import.meta.url),'utf8');
// The function definition that starts at the given header, up to its closing dollar quote.
function block(sql,header){
 const i=sql.indexOf(header);assert.ok(i>=0,'missing '+header);
 const quote=sql.slice(i).match(/AS (\$\w*\$)/i)[1],start=sql.indexOf(quote,i)+quote.length,end=sql.indexOf(quote,start)+quote.length;
 return sql.slice(i,end)+';';
}
const staffPilot=mig('20261022183641_staff_pilot_access.sql'),faster=mig('20261218100000_faster_client_access_checks.sql'),
 intern=mig('20270110100004_intern_assigned_task_scope.sql'),uat=mig('20261031203851_uat_scope_and_activation_gates.sql'),
 alerts=mig('20261024131627_actionable_dashboard_alerts.sql'),periods=mig('20261026124404_tax_work_periods_and_internal_chatter.sql'),
 single=mig('20270110100006_access_check_single_lookup.sql'),
 review=mig('20261110275000_document_review.sql'),incoming=mig('20261109265000_incoming_review.sql'),
 next=mig('20270110100007_document_upload_access_single_lookup.sql'),
 suite=mig('20261023200819_consolidated_testing_suite.sql');
const previous=[
 block(alerts,'CREATE OR REPLACE FUNCTION erp_private.actor()'),
 block(uat,'CREATE FUNCTION erp_private.uat_scope_enabled()'),
 block(staffPilot,'CREATE FUNCTION erp_private.is_leader()'),
 block(staffPilot,'CREATE FUNCTION erp_private.manages(target uuid)'),
 block(periods,'CREATE FUNCTION erp_private.task_is_archived(tid uuid)'),
 block(faster,'create or replace function erp_private.firm_allowed(f uuid)'),
 block(faster,'create or replace function erp_private.client_onboarding_allocated(c uuid)'),
 block(faster,'create or replace function erp_private.project_allowed(p uuid)'),
 block(faster,'create or replace function erp_private.client_allowed(c uuid)'),
 block(intern,'CREATE OR REPLACE FUNCTION erp_private.task_scope(pid uuid, assignee uuid)'),
 block(intern,'CREATE OR REPLACE FUNCTION erp_private.task_allowed(t uuid)'),
 // The policies as the earlier migrations left them.
 'CREATE POLICY assignments_read ON erp_private.project_assignments FOR SELECT TO erp_api USING(deleted_at IS NULL AND (staff_id=(erp_private.actor()).staff_id OR erp_private.project_allowed(project_id)));',
 'CREATE POLICY tasks_read ON erp_private.tasks FOR SELECT TO erp_api USING(deleted_at IS NULL AND erp_private.task_scope(project_id,assigned_to) AND (erp_private.is_leader() OR NOT erp_private.task_is_archived(task_id)));'
].join('\n');
assert.match(periods,/ALTER POLICY tasks_read ON erp_private\.tasks USING\(deleted_at IS NULL AND erp_private\.task_scope\(project_id,assigned_to\) AND \(erp_private\.is_leader\(\) OR NOT erp_private\.task_is_archived\(task_id\)\)\);/);
assert.match(staffPilot,/CREATE POLICY assignments_read ON erp_private\.project_assignments FOR SELECT TO erp_api USING\(deleted_at IS NULL AND \(staff_id=\(erp_private\.actor\(\)\)\.staff_id OR erp_private\.project_allowed\(project_id\)\)\);/);

const schema=`
create role anon;create role authenticated;create role service_role;create role erp_api;
create schema auth;create table auth.sessions(id uuid primary key,user_id uuid);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
create schema erp_private;grant usage on schema erp_private to erp_api;
create table erp_private.staff_members(staff_id uuid primary key,auth_user_id uuid,category_code text,access_status text default 'Active',deleted_at timestamptz,contract_end_date date,sessions_invalid_before timestamptz default '2000-01-01',manager_id uuid);
create table erp_private.pilot_sessions(session_id uuid primary key,staff_id uuid,revoked_at timestamptz,expires_at timestamptz,issued_at timestamptz default now());
create table erp_private.workspace_features(feature_key text primary key,enabled boolean);
create table erp_private.firms(firm_id uuid primary key,deleted_at timestamptz,is_active boolean);
create table erp_private.staff_firm_access(staff_id uuid,firm_id uuid,deleted_at timestamptz);
create table erp_private.clients(client_id uuid primary key,deleted_at timestamptz,is_uat_fixture boolean,owner_staff_id uuid);
create table erp_private.client_firm_links(client_id uuid,firm_id uuid,deleted_at timestamptz);
create table erp_private.client_onboarding_allocations(client_id uuid,staff_id uuid,ended_at timestamptz);
create table erp_private.projects(project_id uuid primary key,client_id uuid,handling_firm_id uuid,deleted_at timestamptz);
create table erp_private.project_assignments(project_id uuid,staff_id uuid,deleted_at timestamptz,start_date date,end_date date);
create table erp_private.tasks(task_id uuid primary key,project_id uuid,assigned_to uuid,deleted_at timestamptz,client_hold text);
create table erp_private.project_work_periods(work_period_id uuid primary key,status text);
create table erp_private.work_period_tasks(work_period_id uuid,task_id uuid);
grant select on all tables in schema erp_private to erp_api;
alter table erp_private.tasks enable row level security;alter table erp_private.project_assignments enable row level security;
`;
// Deterministic fictional data: every branch of the rules (owners, links, inactive firms, UAT fixtures,
// managed staff, dated Intern assignments, archived periods, client holds, deletions) is exercised.
const data=`
create function pg_temp.u(kind int,n int) returns uuid language sql immutable as $$ select (lpad(to_hex(kind),8,'0')||'-0000-4000-8000-'||lpad(to_hex(n),12,'0'))::uuid $$;
insert into erp_private.workspace_features values('uat_client_scope',false);
insert into erp_private.firms select pg_temp.u(1,n),case when n=4 then now() end,n<>3 from generate_series(1,4) n;
insert into erp_private.staff_members(staff_id,auth_user_id,category_code,manager_id) values
 (pg_temp.u(2,1),pg_temp.u(3,1),'PARTNER',null),(pg_temp.u(2,2),pg_temp.u(3,2),'MANAGER',null),(pg_temp.u(2,3),pg_temp.u(3,3),'MANAGER',null),
 (pg_temp.u(2,4),pg_temp.u(3,4),'SUPERVISOR',pg_temp.u(2,2)),(pg_temp.u(2,5),pg_temp.u(3,5),'ASSISTANT',pg_temp.u(2,4)),(pg_temp.u(2,6),pg_temp.u(3,6),'ASSISTANT',pg_temp.u(2,3)),
 (pg_temp.u(2,7),pg_temp.u(3,7),'INTERN',pg_temp.u(2,4));
insert into erp_private.pilot_sessions select pg_temp.u(4,n),pg_temp.u(2,n),null,now()+interval '1 hour' from generate_series(1,7) n;
insert into auth.sessions select pg_temp.u(4,n),pg_temp.u(3,n) from generate_series(1,7) n;
insert into erp_private.staff_firm_access select pg_temp.u(2,s),pg_temp.u(1,f),case when s=6 and f=2 then now() end from generate_series(2,7) s,generate_series(1,3) f where (s+f)%3<>0 or s=2;
insert into erp_private.clients select pg_temp.u(5,n),case when n%17=0 then now() end,n%4=0,case when n%5=0 then pg_temp.u(2,1+n%7) end from generate_series(1,60) n;
insert into erp_private.client_firm_links select pg_temp.u(5,n),pg_temp.u(1,1+(n+k)%4),case when n%11=0 then now() end from generate_series(1,60) n,generate_series(0,1) k where (n+k)%3<>0;
insert into erp_private.client_onboarding_allocations select pg_temp.u(5,n),pg_temp.u(2,4+n%3),case when n%9=0 then now() end from generate_series(1,60) n where n%4=1;
insert into erp_private.projects select pg_temp.u(6,n),pg_temp.u(5,1+n%60),pg_temp.u(1,1+n%4),case when n%23=0 then now() end from generate_series(1,120) n;
insert into erp_private.project_assignments select pg_temp.u(6,n),pg_temp.u(2,1+(n+k)%7),case when n%13=0 then now() end,
 case when n%6=0 then current_date+3 end,case when n%7=0 then current_date-2 end from generate_series(1,120) n,generate_series(0,2) k;
insert into erp_private.tasks select pg_temp.u(7,n),pg_temp.u(6,1+n%120),pg_temp.u(2,1+n%7),case when n%19=0 then now() end,case when n%29=0 then 'Hold' end from generate_series(1,600) n;
insert into erp_private.project_work_periods select pg_temp.u(8,n),case when n%2=0 then 'Archived' else 'Open' end from generate_series(1,10) n;
insert into erp_private.work_period_tasks select pg_temp.u(8,1+n%10),pg_temp.u(7,n) from generate_series(1,600) n where n%3=0;
`;
const v6=mig('20261023143757_connected_workspace_access_v6.sql');
const documentsRead=`CREATE POLICY documents_read ON erp_private.documents FOR SELECT TO erp_api USING(deleted_at IS NULL
 AND (erp_private.document_allowed(client_id,handling_firm_id,project_id,task_id,category,false) OR (erp_private.document_granted(document_id) AND erp_private.firm_allowed(handling_firm_id)))
 AND (confidentiality='Normal' OR erp_private.incoming_restricted_ok()));`;
// The read rules exactly as the earlier migrations left them.
assert.ok(review.includes(documentsRead.replace('CREATE POLICY documents_read ON erp_private.documents FOR SELECT TO erp_api USING(','ALTER POLICY documents_read ON erp_private.documents USING(')),'documents_read as left by 20261110275000');
assert.match(v6,/CREATE POLICY batch_read ON erp_private\.workbook_batches FOR SELECT TO erp_api USING\(erp_private\.project_allowed\(project_id\)\);/);
assert.doesNotMatch(single,/documents_read|batch_read|document_allowed|document_granted/,'20270110100006 does not touch these rules');

const documentSchema=`
create table erp_private.documents(document_id uuid primary key,client_id uuid,handling_firm_id uuid,project_id uuid,task_id uuid,category text,confidentiality text,deleted_at timestamptz);
create table erp_private.document_access_grants(document_id uuid,grantee_id uuid,revoked_at timestamptz,expires_at timestamptz);
create table erp_private.workbook_batches(batch_id uuid primary key,project_id uuid,period_start date,period_end date);
create table erp_private.workbook_rows(row_id uuid primary key,batch_id uuid,project_id uuid,narration text);
-- Stand-in for the period-lock check (unchanged by this migration): every period open.
create function erp_private.tax_period_open(p uuid,s date,e date) returns boolean language sql stable as $$ select true $$;
-- Stand-in for the incoming-review rank check (its own rule is unchanged and only wrapped): varies by role.
create table erp_private.restricted_roles(category_code text);
create function erp_private.incoming_restricted_ok() returns boolean language sql stable security definer set search_path to '' as $$
 select exists(select 1 from erp_private.restricted_roles r where r.category_code=(erp_private.actor()).category_code) $$;
grant select on all tables in schema erp_private to erp_api;grant update on erp_private.workbook_rows to erp_api;
alter table erp_private.documents enable row level security;alter table erp_private.workbook_batches enable row level security;
alter table erp_private.workbook_rows enable row level security;
`;
const documentPrevious=[
 block(incoming,'CREATE OR REPLACE FUNCTION erp_private.document_allowed(c uuid,f uuid,p uuid,t uuid,cat text,writing boolean DEFAULT false)'),
 block(review,'CREATE FUNCTION erp_private.document_granted(p_document uuid)'),
 documentsRead,
 'CREATE POLICY batch_read ON erp_private.workbook_batches FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id));',
 // Workbook rows and the trigger that looks up each updated row's upload batch, as the earlier migrations left them.
 'CREATE POLICY rows_read ON erp_private.workbook_rows FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id));',
 "CREATE POLICY rows_update ON erp_private.workbook_rows FOR UPDATE TO erp_api USING(erp_private.project_allowed(project_id) AND (erp_private.actor()).category_code<>'INTERN') WITH CHECK(erp_private.project_allowed(project_id) AND (erp_private.actor()).category_code<>'INTERN');",
 block(suite,'CREATE FUNCTION erp_private.import_period_guard()'),
 'CREATE TRIGGER import_period_guard BEFORE INSERT OR UPDATE ON erp_private.workbook_rows FOR EACH ROW EXECUTE FUNCTION erp_private.import_period_guard();'
].join('\n');
assert.ok(v6.includes(documentPrevious.split('\n').find(l=>l.startsWith('CREATE POLICY rows_update'))),'rows_update as left by v6');
assert.ok(suite.includes(documentPrevious.split('\n').at(-1)),'import_period_guard trigger as left by the testing suite');
// Every branch: each category, own and other tasks, no client/project/task/firm, deleted, Restricted, live,
// revoked and expired grants (to grant-eligible and ineligible roles), batches on allowed, deleted and unknown projects.
const documentData=`
insert into erp_private.restricted_roles values('PARTNER'),('SUPERVISOR');
-- Most documents follow their project's client and firm (as real uploads do); some break the pattern on purpose.
insert into erp_private.documents select pg_temp.u(9,n),
 case when n%13=0 then null when n%29=0 then pg_temp.u(5,1+n%60) else pr.client_id end,
 case when n%17=0 then null when n%19=0 then pg_temp.u(1,9) when n%31=0 then pg_temp.u(1,1+n%4) else pr.handling_firm_id end,
 case when n%7=0 then null else pr.project_id end,
 case when n%5=0 then null else pg_temp.u(7,(1+n%120)-1+120*(1+n%4)) end,
 (array['Working Papers','Import Sources','Tax Returns','KYC Pending','Correspondence','Permanent File','PBC Documents','Current Year Audit','KRA Notices','Payroll'])[1+n%10],
 case when n%6=0 then 'Restricted' else 'Normal' end,
 case when n%23=0 then now() end
 from generate_series(1,1200) n join erp_private.projects pr on pr.project_id=pg_temp.u(6,1+n%120);
-- One document of every category on every project, so each role's category list is fully exercised.
insert into erp_private.documents select pg_temp.u(12,(row_number() over(order by pr.project_id,c.k))::int),pr.client_id,pr.handling_firm_id,pr.project_id,null,c.cat,'Normal',null
 from erp_private.projects pr,unnest(array['Working Papers','Import Sources','Tax Returns','KYC Pending','Correspondence','Permanent File','PBC Documents','Current Year Audit','KRA Notices','Payroll']) with ordinality c(cat,k);
-- Working papers and import sources on every Assistant and Intern task, so their task branch is exercised.
insert into erp_private.documents select pg_temp.u(11,row_number() over(order by t.task_id,k)::int),pr.client_id,pr.handling_firm_id,pr.project_id,t.task_id,
 (array['Working Papers','Import Sources'])[k],'Normal',null
 from erp_private.tasks t join erp_private.projects pr using(project_id) join erp_private.staff_members m on m.staff_id=t.assigned_to,generate_series(1,2) k
 where m.category_code in('ASSISTANT','INTERN');
insert into erp_private.document_access_grants select pg_temp.u(9,n*3),pg_temp.u(2,1+n%7),case when n%4=0 then now() end,
 case when n%5=0 then now()-interval '1 day' else now()+interval '1 day' end from generate_series(1,200) n;
insert into erp_private.workbook_batches select pg_temp.u(10,n),case when n%31=0 then null when n%37=0 then pg_temp.u(6,999) else pg_temp.u(6,1+n%120) end,'2026-01-01','2026-01-31' from generate_series(1,500) n;
-- 200 uploaded rows, as in one sheet, spread over the batches.
insert into erp_private.workbook_rows select pg_temp.u(13,n),b.batch_id,b.project_id,'row '||n from generate_series(1,200) n
 cross join lateral(select * from erp_private.workbook_batches x where x.project_id in(select project_id from erp_private.projects) order by x.batch_id offset n%400 limit 1) b;
`;

const latest=mig('20270121100000_workbook_rows_read_single_lookup.sql');
// A stand-in for the invoker triggers that read one workbook row per changed row (split_totals_guard,
// accounting_row_guard): an AFTER trigger that reads the changed row again through RLS.
const rowGuard=`
create function erp_private.test_row_guard() returns trigger language plpgsql as $$
declare p erp_private.workbook_rows;
begin select * into p from erp_private.workbook_rows where row_id=NEW.row_id;
 if p.row_id is null then raise exception 'row not visible'; end if; return null; end $$;
create trigger test_row_guard after update on erp_private.workbook_rows for each row execute function erp_private.test_row_guard();`;
// The ledger tables the client tax report reads, with their read and add rules as 20261026084027 left them, and a
// stand-in for ledger_row_guard, which reads the journal of every inserted line.
const ledgerRule="erp_private.project_allowed(project_id) AND (erp_private.actor()).category_code<>'INTERN'";
const ledger=`
create table erp_private.ledger_periods(period_id uuid primary key,project_id uuid);
create table erp_private.ledger_journals(journal_id uuid primary key,period_id uuid,project_id uuid);
create table erp_private.ledger_lines(line_id uuid primary key default gen_random_uuid(),journal_id uuid,project_id uuid,debit numeric);
create table erp_private.ledger_sources(source_id uuid primary key,journal_id uuid,project_id uuid,source_key text);
create table erp_private.ledger_assets(asset_id uuid primary key,period_id uuid,project_id uuid);
grant select on all tables in schema erp_private to erp_api;grant insert on erp_private.ledger_lines to erp_api;
${['ledger_periods','ledger_journals','ledger_lines','ledger_sources','ledger_assets'].map(t=>`alter table erp_private.${t} enable row level security;
create policy ledger_read on erp_private.${t} for select to erp_api using(${ledgerRule});
create policy ledger_add on erp_private.${t} for insert to erp_api with check(${ledgerRule});`).join('\n')}
create function erp_private.test_line_guard() returns trigger language plpgsql as $$
declare j erp_private.ledger_journals; p erp_private.ledger_periods;
begin select * into j from erp_private.ledger_journals where journal_id=NEW.journal_id;
 select * into p from erp_private.ledger_periods where period_id=j.period_id;
 if j.project_id is distinct from NEW.project_id or p.period_id is null then raise exception 'Only open draft journal lines can change'; end if; return NEW; end $$;
create trigger test_line_guard before insert on erp_private.ledger_lines for each row execute function erp_private.test_line_guard();
insert into erp_private.ledger_periods select pg_temp.u(15,n),pg_temp.u(6,n) from generate_series(1,120) n;
insert into erp_private.ledger_journals select pg_temp.u(16,n),pg_temp.u(15,1+n%120),pg_temp.u(6,1+n%120) from generate_series(1,600) n;
insert into erp_private.ledger_lines(line_id,journal_id,project_id,debit) select pg_temp.u(17,n),pg_temp.u(16,1+n%600),pg_temp.u(6,1+(1+n%600)%120),n from generate_series(1,2400) n;
insert into erp_private.ledger_sources select pg_temp.u(18,n),pg_temp.u(16,1+n%600),case when n%41=0 then null else pg_temp.u(6,1+(1+n%600)%120) end,'k'||n from generate_series(1,900) n;
insert into erp_private.ledger_assets select pg_temp.u(19,n),pg_temp.u(15,1+n%120),pg_temp.u(6,1+n%120) from generate_series(1,200) n;`;
const ledgerTables=['ledger_periods','ledger_journals','ledger_lines','ledger_sources','ledger_assets'];
// Extra rows: no project, a deleted project, an unknown project.
const extraRows=`
insert into erp_private.workbook_rows select pg_temp.u(14,n),null,case n%3 when 0 then null when 1 then pg_temp.u(6,23) else pg_temp.u(6,999) end,'edge '||n from generate_series(1,30) n;`;
async function rowSnapshot(db){
 const out={};
 for(const uatOn of [false,true]){
  await db.exec(`reset role; update erp_private.workspace_features set enabled=${uatOn}`);
  for(let n=1;n<=8;n++){
   const claims=n<=7?JSON.stringify({sub:`00000003-0000-4000-8000-${n.toString(16).padStart(12,'0')}`,session_id:`00000004-0000-4000-8000-${n.toString(16).padStart(12,'0')}`}):'';
   await db.exec(`reset role; select set_config('request.jwt.claims','${claims}',false)`);
   const allowed=(await db.query('select project_id from erp_private.projects where erp_private.project_allowed(project_id) order by 1')).rows.map(x=>x.project_id);
   const list=(await db.query('select coalesce(array(select unnest(erp_private.my_allowed_project_ids()) order by 1),\'{}\') ids')).rows[0].ids;
   await db.exec('set role erp_api');
   const rows=(await db.query('select row_id from erp_private.workbook_rows order by 1')).rows.map(x=>x.row_id);
   const batches=(await db.query('select batch_id from erp_private.workbook_batches order by 1')).rows.map(x=>x.batch_id);
   const documents=(await db.query('select document_id from erp_private.documents order by 1')).rows.map(x=>x.document_id);
   const led={};for(const t of ledgerTables)led[t]=(await db.query(`select ${t==='ledger_lines'?'line_id':t.replace('ledger_','').replace(/s$/,'')+'_id'} id from erp_private.${t} order by 1`)).rows.map(x=>x.id);
   await db.exec('reset role');
   out[`${uatOn?'uat':'all'}:${n}`]={allowed,list,rows,batches,documents,...led};
  }
 }
 return out;
}
const signIn=n=>`reset role; select set_config('request.jwt.claims','${JSON.stringify({sub:`00000003-0000-4000-8000-${n.toString(16).padStart(12,'0')}`,session_id:`00000004-0000-4000-8000-${n.toString(16).padStart(12,'0')}`})}',false); set role erp_api`;
async function bulkUpdate(db){
 const out={};await db.exec('reset role; update erp_private.workspace_features set enabled=false');
 for(const n of [1,2,5]){
  await db.exec(signIn(n));await db.exec('begin');
  const t=performance.now();const r=await db.query("update erp_private.workbook_rows set narration=narration||'.'");
  out[n]={rows:r.affectedRows,ms:Math.round(performance.now()-t)};
  await db.exec('rollback');await db.exec('reset role');
 }
 return out;
}
// One 300-line journal insert per role (each line's guard reads its journal and period), rolled back.
async function journalInsert(db){
 const out={};await db.exec('reset role; update erp_private.workspace_features set enabled=false');
 for(const n of [1,2,5]){
  await db.exec('reset role');
  const j=(await db.query(`select set_config('request.jwt.claims','${JSON.stringify({sub:`00000003-0000-4000-8000-${n.toString(16).padStart(12,'0')}`,session_id:`00000004-0000-4000-8000-${n.toString(16).padStart(12,'0')}`})}',false), (select journal_id||'/'||project_id from erp_private.ledger_journals where erp_private.project_allowed(project_id) order by journal_id limit 1) j`)).rows[0].j.split('/');
  // The fastest of three tries: another test on the same machine can slow down one try, a slower rule slows down all three.
  for(let k=0;k<3;k++){
   await db.exec('set role erp_api');await db.exec('begin');
   const t=performance.now();const r=await db.query(`insert into erp_private.ledger_lines(journal_id,project_id,debit) select $1,$2,g from generate_series(1,300) g`,j);
   const ms=Math.round(performance.now()-t);out[n]={rows:r.affectedRows,ms:Math.min(ms,out[n]?.ms??ms)};
   await db.exec('rollback');await db.exec('reset role');
  }
 }
 return out;
}
async function fullRead(db){
 const out={};await db.exec('reset role; update erp_private.workspace_features set enabled=false');
 for(const n of [1,2,4,5]){
  await db.exec(signIn(n));const t=performance.now();
  for(let k=0;k<5;k++)await db.query('select (select count(*) from erp_private.workbook_rows)+(select count(*) from erp_private.ledger_lines)');
  out[n]=Math.round((performance.now()-t)/5);await db.exec('reset role');
 }
 return out;
}

test('client rows: every role reads exactly the same rows, and the project list matches project_allowed()',async()=>{
 const db=new PGlite();try{
  await db.exec(schema);await db.exec(previous);await db.exec(single);
  await db.exec(documentSchema);await db.exec(documentPrevious);await db.exec(data);await db.exec(documentData);
  await db.exec(next);await db.exec(extraRows);await db.exec(rowGuard);await db.exec(ledger);
  const before=await rowSnapshot(db);
  const bulkBefore=await bulkUpdate(db),readBefore=await fullRead(db),journalBefore=await journalInsert(db);
  const counts=key=>Object.values(before).map(r=>r[key].length);
  for(const key of ['allowed','rows','batches',...ledgerTables])assert.ok(Math.max(...counts(key))>0&&new Set(counts(key)).size>3,key+' differ by role');
  assert.deepEqual(before['all:8'].rows,[],'signed out reads nothing');
  assert.deepEqual(before['all:7'].rows,[],'Intern reads no client rows');
  for(const n of [5,6])assert.ok(before['all:'+n].rows.length>0,'Assistant branch reached for staff '+n);
  await db.exec(latest);
  const after=await rowSnapshot(db);
  const bulkAfter=await bulkUpdate(db),readAfter=await fullRead(db),journalAfter=await journalInsert(db);
  console.log(`LEDGER_JOURNAL_INSERT 300 lines (staff: rows, ms): before ${JSON.stringify(journalBefore)}; after ${JSON.stringify(journalAfter)}`);
  console.log(`WORKBOOK_ROWS_BULK_UPDATE 200+ rows, 2 per-row lookups (staff: rows, ms): before ${JSON.stringify(bulkBefore)}; after ${JSON.stringify(bulkAfter)}`);
  console.log(`WORKBOOK_ROWS_FULL_READ avg ms by staff: before ${JSON.stringify(readBefore)}; after ${JSON.stringify(readAfter)}`);
  for(const key of Object.keys(before)){
   assert.deepEqual(after[key].list,after[key].allowed,'new project list = project_allowed() for '+key);
   assert.deepEqual(after[key],before[key],key);
  }
  for(const n of [1,2,5]){
   assert.ok(bulkBefore[n].rows>0,'bulk update reaches rows for staff '+n);
   assert.equal(bulkAfter[n].rows,bulkBefore[n].rows,'same rows updated for staff '+n);
   assert.ok(bulkAfter[n].ms<=bulkBefore[n].ms*2+300,`bulk row update not slower for staff ${n}: ${bulkBefore[n].ms}ms -> ${bulkAfter[n].ms}ms`);
  }
  for(const n of [1,2,5]){
   assert.equal(journalAfter[n].rows,300,'journal lines inserted for staff '+n);
   assert.ok(journalAfter[n].ms<=journalBefore[n].ms*2+300,`journal insert not slower for staff ${n}: ${journalBefore[n].ms}ms -> ${journalAfter[n].ms}ms`);
  }
  const rules=(await db.query(`select tablename,policyname,qual from pg_policies where policyname in ('rows_read','batch_read','ledger_read')`)).rows;
  assert.equal(rules.length,7);
  for(const r of rules){
   assert.match(r.qual,/SELECT erp_private\.my_allowed_project_ids\(\)/,r.tablename);
   assert.doesNotMatch(r.qual,/project_allowed|actor\(\)/,r.tablename);
   if(r.policyname==='ledger_read')assert.match(r.qual,/SELECT erp_private\.my_category\(\).*<> 'INTERN'/,r.tablename);
  }
  // Insert rules are untouched.
  const adds=(await db.query(`select with_check from pg_policies where policyname='ledger_add'`)).rows;
  for(const a of adds)assert.match(a.with_check,/project_allowed\(project_id\)/);
 }finally{await db.close();}
});

test('20270121100000 only rewrites the project list and seven read rules',()=>{
 assert.match(latest,/create or replace function erp_private\.my_allowed_project_ids\(\)\s*returns uuid\[\] language sql stable security definer set search_path to ''/i);
 assert.match(latest,/revoke all on function erp_private\.my_allowed_project_ids\(\) from public,anon,authenticated,service_role;/);
 assert.match(latest,/grant execute on function erp_private\.my_allowed_project_ids\(\) to erp_api;/);
 assert.equal((latest.match(/create or replace function/gi)||[]).length,1);
 assert.equal((latest.match(/ALTER POLICY/gi)||[]).length,7);
 assert.match(latest,/ALTER POLICY rows_read ON erp_private\.workbook_rows/);
 assert.match(latest,/ALTER POLICY batch_read ON erp_private\.workbook_batches/);
 for(const t of ['ledger_journals','ledger_lines','ledger_sources','ledger_assets','ledger_periods'])assert.match(latest,new RegExp(`ALTER POLICY ledger_read ON erp_private\\.${t}\\n`));
 assert.doesNotMatch(latest,/ALTER POLICY (ledger_add|ledger_update|rows_update|rows_insert|batch_insert)/);
 assert.doesNotMatch(latest,/\b(drop|disable|grant select|grant all|bypassrls|create trigger|alter table)\b/i);
});
