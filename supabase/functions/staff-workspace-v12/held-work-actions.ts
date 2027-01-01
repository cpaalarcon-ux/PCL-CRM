import {fail,text,uuid} from './validation.mjs';
import {assign} from './workspace-actions.ts';

// Decision of 1 Jan 2027: a role change goes through, and the work the person already holds stays theirs until they finish it or it is
// handed over. Only an active Assistant gets new tasks from a work schedule, so a schedule needs a handover before it creates more.
const STEP=100;
export async function heldWork(tx:any,staff:string){
 const [held]=await tx`select
  (select count(*)::int from erp_private.tasks t where t.assigned_to=${staff} and t.deleted_at is null and t.status not in('Completed','Cancelled')) as tasks,
  (select count(*)::int from erp_private.project_schedules s join erp_private.projects p on p.project_id=s.project_id where s.assigned_to=${staff} and s.deleted_at is null and s.enabled and p.deleted_at is null and p.status<>'Archived') as schedules`;
 return held;
}
// A System administrator opens no task or project, so there is no count for them, only the rule.
export async function heldAfterRoleChange(tx:any,a:any,old:any,category:string){
 if(!old||old.category_code!=='ASSISTANT'||category==='ASSISTANT')return null;
 return a.category_code==='ADMIN'?{tasks:null,schedules:null}:await heldWork(tx,old.staff_id);
}
export async function heldWorkAction(tx:any,a:any,p:any):Promise<any>{
 if(!['task_held_read','task_held_move'].includes(p.action))return undefined;
 if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'A Manager or Partner hands over work after a role change.');
 if(p.action==='task_held_read'){
  // An Intern may hold tasks of their own, so only their work schedules count here.
  const people=await tx`select s.staff_id,s.full_name,coalesce(t.n,0)::int as tasks,coalesce(t.started,0)::int as started,coalesce(w.n,0)::int as schedules
   from erp_private.staff_members s
   left join (select assigned_to,count(*) n,count(*) filter(where status<>'Pending') started from erp_private.tasks where deleted_at is null and status not in('Completed','Cancelled') group by assigned_to) t on t.assigned_to=s.staff_id and s.category_code<>'INTERN'
   left join (select x.assigned_to,count(*) n from erp_private.project_schedules x join erp_private.projects p on p.project_id=x.project_id where x.deleted_at is null and x.enabled and p.deleted_at is null and p.status<>'Archived' group by x.assigned_to) w on w.assigned_to=s.staff_id
   where s.deleted_at is null and s.category_code<>'ASSISTANT' and (t.n>0 or w.n>0) order by s.full_name,s.staff_id`;
  const assistants=people.length?await tx`select distinct c.staff_id,c.full_name from erp_private.assignment_candidates() c join erp_private.staff_members s on s.staff_id=c.staff_id where c.category_code='ASSISTANT' and s.access_status='Active' order by c.full_name,c.staff_id`:[];
  return {people,assistants};
 }
 const from=uuid(p.from_staff_id),to=uuid(p.staff_id),reason=text(p.reason,1000,false);
 if(reason.length<10)fail(400,'Write a reason of at least 10 characters.');
 if(from===to)fail(400,'Choose another person.');
 if(p.schedules!==true&&p.tasks!==true)fail(400,'Choose what to hand over.');
 const [holder]=await tx`select category_code from erp_private.staff_members where staff_id=${from} and deleted_at is null`;
 if(!holder||holder.category_code==='ASSISTANT')fail(400,'This list is for work held after a role change. Use the Work Queue for an Assistant.');
 const firms=(await tx`select c.firm_id from erp_private.assignment_candidates() c join erp_private.staff_members s on s.staff_id=c.staff_id where c.staff_id=${to} and c.category_code='ASSISTANT' and s.access_status='Active'`).map((x:any)=>x.firm_id);
 if(!firms.length)fail(400,'Choose an active Assistant.');
 const moved={schedules:0,tasks:0};let left=0;
 if(p.schedules===true){
  const rows=await tx`select s.project_id,p.handling_firm_id from erp_private.project_schedules s join erp_private.projects p on p.project_id=s.project_id
   where s.assigned_to=${from} and s.enabled and s.deleted_at is null and p.deleted_at is null and p.status<>'Archived' and p.handling_firm_id=any(${firms}::uuid[]) and erp_private.project_allowed(p.project_id)
   order by s.project_id limit ${STEP} for update of s`;
  for(const r of rows){
   await assign(tx,r.project_id,r.handling_firm_id,to);
   // The start of the schedule does not move: a period that got no task while nobody prepared it goes to the new Assistant, and tasks already created stay as they are.
   await tx`update erp_private.project_schedules set assigned_to=${to},version=version+1,updated_at=now() where project_id=${r.project_id}`;
   await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,before_values,after_values)
    values(${a.auth_user_id},current_user,'project_schedules','HAND_OVER_SCHEDULE',${r.project_id},${tx.json({assigned_to:from})},${tx.json({assigned_to:to,reason})})`;
  }
  moved.schedules=rows.length;if(rows.length===STEP)left++;
 }
 if(p.tasks===true&&!left){
  // Only work nobody has started. Started work stays with the person, who finishes it or hands it over from the task with a checklist.
  const rows=await tx`select t.task_id as id,t.revision::text as revision,t.project_id,p.handling_firm_id from erp_private.tasks t join erp_private.projects p on p.project_id=t.project_id
   left join erp_private.task_procedures w on w.task_id=t.task_id
   where t.assigned_to=${from} and t.deleted_at is null and t.status='Pending' and coalesce(w.stage,'Pending preparer')='Pending preparer' and w.reviewer_id is distinct from ${to}::uuid
    and p.deleted_at is null and p.status='Active' and p.handling_firm_id=any(${firms}::uuid[]) and erp_private.project_allowed(p.project_id) and not erp_private.task_is_archived(t.task_id)
   order by t.task_id limit ${STEP}`;
  if(rows.length){
   for(const [project,firm] of new Map<string,string>(rows.map((r:any)=>[r.project_id,r.handling_firm_id])))await assign(tx,project,firm,to);
   const items=rows.map((r:any)=>({id:r.id,revision:r.revision}));
   await tx`select erp_private.workload_apply(${tx.json(items)}::jsonb,'assign',${to}::uuid,${reason},null,null::date,${p.confirm_leave===true})`;
  }
  moved.tasks=rows.length;if(rows.length===STEP)left++;
 }
 return {ok:true,moved,more:left>0,held:await heldWork(tx,from)};
}
