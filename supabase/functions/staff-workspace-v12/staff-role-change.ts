import {fail} from './validation.mjs';
const count=(n:number,one:string,many:string)=>`${n} ${n===1?one:many}`;
// Tasks and schedules are prepared by Assistants only. When an Assistant gets another role, their open tasks stay with them and
// their schedules stop creating tasks, so the change needs a clear yes first. Nothing is moved here.
export async function checkRoleChange(tx:any,a:any,old:any,category:string,confirmed:boolean){
 if(!old||old.category_code!=='ASSISTANT'||category==='ASSISTANT'||confirmed)return;
 // A System administrator opens no task, so the work cannot be counted for them.
 if(a.category_code==='ADMIN')fail(409,'This Assistant may still hold tasks and schedules. Ask a Manager or Partner to check, or tick "Change the role anyway" to go on.');
 const [held]=await tx`select
  (select count(*)::int from erp_private.tasks t where t.assigned_to=${old.staff_id} and t.deleted_at is null and t.status not in('Completed','Cancelled')) as tasks,
  (select count(*)::int from erp_private.project_schedules s where s.assigned_to=${old.staff_id} and s.deleted_at is null and s.enabled) as schedules`;
 if(!held.tasks&&!held.schedules)return;
 const parts=[held.tasks&&count(held.tasks,'open task','open tasks'),held.schedules&&count(held.schedules,'work schedule','work schedules')].filter(Boolean).join(' and ');
 fail(409,`This Assistant still holds ${parts}. Only Assistants prepare work, so a schedule they hold creates no new tasks after the role changes. Give the work to another Assistant first, or tick "Change the role anyway" to go on.`);
}
