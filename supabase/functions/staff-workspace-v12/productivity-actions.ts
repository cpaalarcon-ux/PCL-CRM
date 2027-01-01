import {fail,text,uuid,choice} from './validation.mjs';
import {day} from './suite-rules.mjs';
// Productivity and fees shared by task. The rules are in migration 20270425100000_fees_by_task.sql. Management information, not pay.
const ACTIONS=['productivity_read','fee_task_read','fee_task_check','fee_task_line','fee_task_people'];
export async function productivityAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'This page is for Managers and Partners.');
 if(p.action==='productivity_read'){
  const from=day(p.period_from),to=day(p.period_to),firm=p.firm_id?uuid(p.firm_id):null;
  await tx`select erp_private.fee_credit_sync()`;
  return (await tx`select erp_private.productivity_page(${from}::date,${to}::date,${firm}::uuid) r`)[0].r;
 }
 const task=uuid(p.task_id);
 if(p.action==='fee_task_check')await tx`select erp_private.fee_task_check(${task}::uuid,${choice(p.result,['Accepted','Rework','Cleared'])},${text(p.note||'',1000,false)||null})`;
 if(p.action==='fee_task_line')await tx`select erp_private.fee_task_line_set(${task}::uuid,${text(p.line_id||'',100,false)||null})`;
 if(p.action==='fee_task_people'){
  if(!Array.isArray(p.shares)||p.shares.length>10)fail(400,'Name one to ten people.');
  const shares=p.shares.map((s:any)=>{const share=Number(s?.share);if(!Number.isFinite(share)||share<=0||share>100)fail(400,'Each share is a number from 1 to 100.');return {staff_id:uuid(s.staff_id),share:Math.round(share*100)/100};});
  await tx`select erp_private.fee_task_people_set(${task}::uuid,${tx.json(shares)}::jsonb,${text(p.reason,1000)})`;
 }
 if(p.action!=='fee_task_read')await tx`select erp_private.fee_credit_sync()`;
 return (await tx`select erp_private.fee_task_detail(${task}::uuid) r`)[0].r;
}
