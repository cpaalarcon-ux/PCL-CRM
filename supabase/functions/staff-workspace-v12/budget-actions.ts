import {fail,text,uuid,choice} from './validation.mjs';
import {day,amount} from './suite-rules.mjs';
import {budgetLines} from './budget-rules.mjs';
// Project budgets with a line for each task. The rules and the approval are in migration 20270420100000_project_budget_gate.sql.
const ACTIONS=['budget_board','budget_read','budget_save','budget_decide','budget_waive','budget_standard_set'];
export async function budgetAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'A Manager or Partner keeps project budgets.');
 if(p.action==='budget_board'){
  // What needs someone: budgets in progress, and projects that cannot start, or started, without one.
  const rows=await tx`select p.project_id,p.project_name,p.handling_firm_id firm_id,f.firm_code,p.status project_status,b.plan_id,b.version,b.status,b.prepared_by,erp_private.staff_label(b.prepared_by) prepared_by_name,b.submitted_at,b.agreed_fee,b.budgeted_hours,w.reason waiver_reason
   from erp_private.projects p join erp_private.firms f on f.firm_id=p.handling_firm_id
   left join erp_private.project_budget_plans b on b.project_id=p.project_id and b.status in('Draft','Submitted','Returned')
   left join erp_private.project_budget_waivers w on w.project_id=p.project_id
   where p.deleted_at is null and p.status<>'Archived' and erp_private.project_allowed(p.project_id)
    and (b.plan_id is not null or p.budget_required and not exists(select 1 from erp_private.project_budget_plans x where x.project_id=p.project_id and x.status='Approved'))
   order by array_position(array['Submitted','Returned','Draft'],b.status) nulls last,p.project_name limit 300`;
  return {me:a.staff_id,rows:rows.map((r:any)=>({...r,own:r.prepared_by===a.staff_id}))};
 }
 if(p.action==='budget_read'){
  const pid=uuid(p.project_id);
  const project=(await tx`select p.project_id,p.project_name,p.service_code,p.status,p.budget_required,erp_private.project_budget_block(p.project_id) blocked,erp_private.sole_practice_project(p.project_id) sole_practice from erp_private.projects p where p.project_id=${pid} and p.deleted_at is null and erp_private.project_allowed(p.project_id)`)[0];
  if(!project)fail(403,'This project is not available to you.');
  const versions=await tx`select b.plan_id,b.version,b.status,b.agreed_fee,b.budgeted_hours,b.budgeted_cost,b.effective_from::text effective_from,b.lines,b.reason,b.prepared_by,erp_private.staff_label(b.prepared_by) prepared_by_name,b.submitted_at,erp_private.staff_label(b.decided_by) decided_by_name,b.decided_at,b.decision_note,b.override_reason,b.revision::text revision
   from erp_private.project_budget_plans b where b.project_id=${pid} order by b.version desc limit 50`;
  const waiver=(await tx`select reason,erp_private.staff_label(granted_by) granted_by_name,granted_at from erp_private.project_budget_waivers where project_id=${pid}`)[0]||null;
  const standard=(await tx`select budgeted_hours,lines,erp_private.staff_label(set_by) set_by_name,set_at from erp_private.service_budget_standards where service_code=${project.service_code} order by set_at desc limit 1`)[0]||null;
  // A budget entered before lines existed: its figures are offered as the starting point.
  const earlier=versions.length?null:(await tx`select agreed_fee,budgeted_hours,budgeted_cost,effective_from::text effective_from from erp_private.project_budgets where project_id=${pid} order by effective_from desc limit 1`)[0]||null;
  return {project,versions,waiver,standard,earlier,me:a.staff_id,can_set_standard:a.category_code==='PARTNER'};
 }
 if(p.action==='budget_save'){
  const hours=Number(p.budgeted_hours);if(!Number.isFinite(hours)||hours<=0||hours>100000)fail(400,'Enter the budget hours as a number above zero.');
  const reason=text(p.reason,1000);if(reason.length<10)fail(400,'Give the scope or the reason for the change in at least 10 characters.');
  const lines=budgetLines(p.lines),rev=p.revision===undefined||p.revision===null||p.revision===''?null:Number(p.revision);
  return (await tx`select erp_private.project_budget_save(${uuid(p.request_id)}::uuid,${uuid(p.project_id)}::uuid,${rev}::bigint,${amount(p.agreed_fee)}::numeric,${Math.round(hours*100)/100}::numeric,${amount(p.budgeted_cost)}::numeric,${day(p.effective_from)}::date,${tx.json(lines)}::jsonb,${reason},${p.submit===true}::boolean) r`)[0].r;
 }
 if(p.action==='budget_decide')return {status:(await tx`select erp_private.project_budget_decide(${uuid(p.plan_id)}::uuid,${Number(p.revision)||0}::bigint,${choice(p.decision,['Approve','Return','Withdraw'])},${text(p.note||'',1000,false)||null},${text(p.override_reason||'',500,false)||null}) s`)[0].s};
 if(p.action==='budget_waive'){await tx`select erp_private.project_budget_waive(${uuid(p.project_id)}::uuid,${text(p.reason,1000)})`;return {ok:true};}
 return {standard_id:(await tx`select erp_private.project_budget_standard_set(${uuid(p.plan_id)}::uuid) id`)[0].id};
}
