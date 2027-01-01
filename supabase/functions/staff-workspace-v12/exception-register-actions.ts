import {fail,text,uuid} from './validation.mjs';
import {pendingPurchases} from './purchase-pending.ts';
import {matrixRow,matrixCounts} from './month-matrix-rules.mjs';
import {STEPS,nextSteps,rankInvoices} from './exception-register-rules.mjs';
// One register of the exceptions of every client the signed-in person may see. Row security decides which; the database function re-checks who records a step.
const PAGE=50;
export async function exceptionRegisterAction(tx:any,a:any,p:any):Promise<any>{
 if(p.action==='work_exception_register'){
  const firm=p.firm_id?uuid(p.firm_id):null,client=p.client_id?uuid(p.client_id):null,owner=p.owner_id?uuid(p.owner_id):null,kind=text(p.kind||'',80,false),step=text(p.step||'',40,false),severity=text(p.severity||'',40,false),find=text(p.search||'',100,false).trim().toLowerCase(),month=/^\d{4}-(0[1-9]|1[0-2])$/.test(p.month||'')?p.month:'',status=p.status==='Closed'?'Closed':'Open',from=Math.max(0,Math.min(100000,Number.parseInt(p.from)||0));
  const [r]=await tx`with who as materialized (select o.owner_id,erp_private.colleague_label(o.owner_id) owner_name from (select distinct owner_id from erp_private.work_exceptions) o),x as materialized (
    select e.exception_id,e.exception_no,e.project_id,e.work_period_id,e.kind,e.source_key,e.severity,e.on_date,e.amount,e.detail,e.current_task,e.carried,e.owner_id,e.status,e.opened_at,e.closed_at,e.step,e.step_note,e.step_by,e.step_at,k.month_start,p.client_id,p.project_name,p.handling_firm_id,c.company_name,f.legal_name,who.owner_name
    from erp_private.work_exceptions e join erp_private.month_work_meta k using(work_period_id) join erp_private.projects p on p.project_id=e.project_id join erp_private.clients c on c.client_id=p.client_id join erp_private.firms f on f.firm_id=p.handling_firm_id left join who on who.owner_id=e.owner_id
    where e.status=${status} and (${firm}::uuid is null or p.handling_firm_id=${firm}::uuid)
   ),hit as materialized (select * from x where (${client}::uuid is null or client_id=${client}::uuid) and (${owner}::uuid is null or owner_id=${owner}::uuid) and (${kind}='' or kind=${kind}) and (${step}='' or step=${step}) and (${severity}='' or severity=${severity}) and (${month}='' or to_char(month_start,'YYYY-MM')=${month})
     and (${find}='' or position(${find} in lower(concat_ws(' ',exception_no,company_name,project_name,kind,detail,owner_name,step_note)))>0)),
   page as (select * from hit order by array_position(array['Blocking','Valuation pending','Review'],severity),on_date,exception_no limit ${PAGE} offset ${from})
   select (select count(*)::int from hit) total,(select coalesce(sum(amount),0)::float8 from hit) amount,
    (select coalesce(jsonb_agg(jsonb_build_object('kind',g.kind,'severity',g.severity,'n',g.n,'clients',g.clients,'amount',g.amount) order by g.n desc,g.kind),'[]') from (select kind,min(severity) severity,count(*)::int n,count(distinct client_id)::int clients,sum(amount)::float8 amount from hit group by kind) g) causes,
    (select coalesce(jsonb_agg(jsonb_build_object('id',g.client_id,'name',g.company_name) order by g.company_name),'[]') from (select distinct client_id,company_name from x) g) clients,
    (select coalesce(jsonb_agg(jsonb_build_object('id',g.owner_id,'name',g.owner_name) order by g.owner_name),'[]') from (select distinct owner_id,owner_name from x where owner_name is not null) g) owners,
    (select coalesce(jsonb_agg(distinct to_char(month_start,'YYYY-MM')),'[]') from x) months,(select coalesce(jsonb_agg(distinct kind),'[]') from x) kinds,
    (select coalesce(jsonb_agg(to_jsonb(q) order by q.rank),'[]') from (select row_number() over(order by array_position(array['Blocking','Valuation pending','Review'],g.severity),g.on_date,g.exception_no) rank,g.exception_id,g.exception_no,g.project_id,g.work_period_id,g.kind,g.severity,g.on_date,g.amount,g.detail,g.carried,g.owner_id,g.owner_name,g.status,g.step,g.step_note,g.step_at,g.closed_at,g.client_id,g.company_name client_name,g.project_name,g.legal_name firm_name,to_char(g.month_start,'YYYY-MM') as month,
      (now() at time zone 'Africa/Nairobi')::date-(g.opened_at at time zone 'Africa/Nairobi')::date age_days,erp_private.colleague_label(g.step_by) step_by_name,t.task_name,src.sheet_name,src.source_row,src.file_name
     from page g left join erp_private.tasks t on t.task_id=g.current_task
     left join lateral (select wb.sheet_name,r.source_row,d.file_name from erp_private.workbook_rows r join erp_private.workbook_batches wb using(batch_id) left join erp_private.documents d on d.document_id=wb.document_id where g.source_key~'^[0-9a-f]{8}-[0-9a-f]{4}-' and r.row_id::text=g.source_key and r.project_id=g.project_id) src on true) q) items`;
  const json=(v:any)=>typeof v==='string'?JSON.parse(v):v;
  return {ok:true,status,from,page:PAGE,total:r.total,amount:r.amount,causes:json(r.causes),clients:json(r.clients),owners:json(r.owners),months:json(r.months),kinds:json(r.kinds),steps:STEPS,items:json(r.items).map((x:any)=>({...x,next_steps:nextSteps(x,a)}))};
 }
 if(p.action==='work_exception_history'){
  const rows=await tx`select e.event,e.step,e.note,e.at,f.task_name from_name,t.task_name to_name,erp_private.colleague_label(e.owner_id) owner_name,case when e.actor_id is null then 'Nexus' else erp_private.colleague_label(e.actor_id) end by_name from erp_private.work_exception_events e left join erp_private.tasks f on f.task_id=e.from_task left join erp_private.tasks t on t.task_id=e.to_task where e.exception_id=${uuid(p.exception_id)} order by e.event_no`;
  if(!rows.length)fail(404,'This exception is unavailable to your account.');
  return {ok:true,rows};
 }
 if(p.action==='work_exception_step'){
  await tx`select erp_private.work_exception_step(${uuid(p.exception_id)}::uuid,${text(p.step,40)},${text(p.note||'',1000,false)},${text(p.from_step,40)})`;
  return {ok:true};
 }
 if(p.action==='work_exception_unopened'){
  const year=Number(p.year);if(!Number.isInteger(year)||year<2015||year>2100)fail(400,'Choose a year.');
  const firm=p.firm_id?uuid(p.firm_id):null;
  const rows=await tx`select u.project_id,to_char(u.month,'YYYY-MM') as month,u.kind,u.lines,u.amount::float8 amount,p.project_name,p.client_id,c.company_name client_name from erp_private.work_exceptions_unopened(${year}::int) u join erp_private.projects p using(project_id) join erp_private.clients c on c.client_id=p.client_id where ${firm}::uuid is null or p.handling_firm_id=${firm}::uuid order by c.company_name,u.month,u.kind`;
  return {ok:true,year,rows};
 }
 if(p.action==='work_month_matrix'){
  const year=Number(p.year);if(!Number.isInteger(year)||year<2015||year>2100)fail(400,'Choose a year.');
  const firm=p.firm_id?uuid(p.firm_id):null;
  const rows=(await tx`select project_id,client_id,client_name,project_name,project_status,firm_id,firm_name,to_char(month,'YYYY-MM') as month,purchase_lines,open_items,sales,payroll,declared,obligations,returns,work_open,filed,tasks_open,tasks_late from erp_private.month_matrix(${year}::int,${p.drafts===true}) where ${firm}::uuid is null or firm_id=${firm}::uuid order by client_name,project_id,month`).map(matrixRow);
  return {ok:true,year,drafts:p.drafts===true,counts:matrixCounts(rows),rows};
 }
 // Possible original invoices for the credit notes that wait for one. A suggestion for a person to check against the credit note: nothing is linked or saved here.
 if(p.action==='work_credit_candidates'){
  const project=(await tx`select p.project_id,p.project_name,c.company_name client_name from erp_private.projects p join erp_private.clients c using(client_id) where p.project_id=${uuid(p.project_id)} and p.deleted_at is null and erp_private.project_allowed(p.project_id)`)[0];
  if(!project)fail(403,'This project is unavailable to your account.');
  const waiting=await pendingPurchases(tx,project.project_id,null,null,null,300);
  const pins=[...new Set(waiting.rows.map((r:any)=>String(r.normalized?.party_pin||'').trim().toUpperCase()).filter((x:string)=>/^[A-Z0-9]+$/.test(x)))];
  const invoices=pins.length?await tx`select upper(btrim(r.normalized->>'party_pin')) pin,btrim(r.normalized->>'invoice') invoice,min(left(r.normalized->>'date',10)) date,sum((r.normalized->>'amount')::numeric)::float8 net,sum(nullif(r.normalized->>'vat','')::numeric)::float8 vat,array_agg(distinct r.normalized->>'vat_category') vat_categories,max(l.credited_net)::float8 credited
    from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) left join erp_private.purchase_credit_links l on l.row_id=r.row_id and l.link_role='Invoice'
    where r.project_id=${project.project_id} and r.dataset='Purchases' and r.parent_row_id is null and b.archived_at is null and (r.normalized->>'amount')::numeric>0 and upper(btrim(r.normalized->>'party_pin'))=any(${tx.array(pins)}::text[]) group by 1,2`:[];
  const credits=waiting.rows.map((r:any)=>({rejection_id:r.rejection_id,file_name:r.file_name,sheet_name:r.sheet_name,source_row:Number(r.source_row),month:String(r.normalized?.date||'').slice(0,7),date:r.normalized?.date,invoice:r.normalized?.invoice,party:r.normalized?.party,net:Number(r.normalized?.amount),vat:r.normalized?.vat==null||r.normalized.vat===''?null:Number(r.normalized.vat),...rankInvoices(r.normalized,invoices)}));
  return {ok:true,project,total:waiting.total,credits};
 }
 return undefined;
}
