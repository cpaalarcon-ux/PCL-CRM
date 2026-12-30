// Escalation to a Manager. A Supervisor or Assistant who cannot handle something on a project or task asks a Manager or Partner to decide.
// The named Manager (or any Partner) resolves it with a note. The rules live in the database (erp_private.escalation_*).
import {choice,date,fail,revision,text,uuid} from './validation.mjs';
import {CATEGORIES,SEVERITIES} from './escalation-rules.mjs';
export async function escalationAction(tx:any,a:any,p:any){
 if(String(p.action||'').startsWith('partner_escalation_'))return await partnerEscalation(tx,a,p);
 if(String(p.action||'').startsWith('task_case_'))return await caseAction(tx,a,p);
 if(!String(p.action||'').startsWith('task_escalation_'))return undefined;
 if(p.action==='task_escalation_raise'){
  const reason=text(p.reason,1000,false).trim();if(reason.length<10)fail(400,'Say what you cannot handle and what you need decided, in at least 10 characters.');
  const [r]=await tx`select erp_private.escalation_raise(${uuid(p.project_id)}::uuid,${p.task_id?uuid(p.task_id):null}::uuid,${reason},${p.manager_id?uuid(p.manager_id):null}::uuid) id`;
  return {ok:true,escalation_id:r.id};
 }
 if(p.action==='task_escalation_list')return {escalations:await tx`select * from erp_private.escalation_list(${p.history===true})`};
 if(p.action==='task_escalation_resolve'){
  const note=text(p.note,1000,false).trim();if(note.length<10)fail(400,'Write the decision or instruction in at least 10 characters.');
  await tx`select erp_private.escalation_resolve(${uuid(p.escalation_id)}::uuid,${note})`;
  return {ok:true};
 }
 fail(400,'Unknown escalation action.');
}

// Escalate to Partner. Supervisors, Managers and Partners raise; any Partner except the person who raised it answers. The rules live in the database.
async function partnerEscalation(tx:any,a:any,p:any){
 if(p.action==='partner_escalation_raise'){
  if(!['SUPERVISOR','MANAGER','PARTNER'].includes(a.category_code))fail(403,'Only a Supervisor, Manager or Partner can escalate to a Partner.');
  const reason=text(p.reason,1000,false).trim();if(reason.length<10)fail(400,'Say what needs a Partner and why, in at least 10 characters.');
  const [r]=await tx`select erp_private.partner_escalation_raise(${uuid(p.project_id)}::uuid,${p.task_id?uuid(p.task_id):null}::uuid,${reason}) id`;
  return {ok:true,escalation_id:r.id};
 }
 if(p.action==='partner_escalation_list')return {escalations:await tx`select * from erp_private.partner_escalation_list(${p.history===true})`};
 if(p.action==='partner_escalation_answer'){
  if(a.category_code!=='PARTNER')fail(403,'Only a Partner can answer an escalation to the Partners.');
  const note=text(p.note,1000,false).trim();if(note.length<10)fail(400,'Write the decision or instruction in at least 10 characters.');
  await tx`select erp_private.partner_escalation_answer(${uuid(p.escalation_id)}::uuid,${note})`;
  return {ok:true};
 }
 fail(400,'Unknown escalation action.');
}

// The register: one case for every escalation, by either route, followed until somebody confirms the decision was carried out. The task never moves and its due
// date never changes. Who sees a case and who may take each step is decided by the database.
async function caseAction(tx:any,a:any,p:any){
 if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Escalations are for Partners, Managers, Supervisors and Assistants.');
 if(p.action==='task_case_list'){
  const cases=await tx`select * from erp_private.escalation_case_list(${p.closed===true},${p.firm_id?uuid(p.firm_id):null}::uuid)`;
  return {cases,closed:p.closed===true};
 }
 if(p.action==='task_case_events')return {events:await tx`select e.step,e.note,e.created_at,erp_private.staff_tag(e.actor_id) actor from erp_private.escalation_case_events e where e.case_id=${uuid(p.case_id)} order by e.created_at,e.event_id limit 200`};
 if(p.action==='task_case_owners')return {people:await tx`select distinct c.staff_id,c.full_name from erp_private.assignment_candidates() c join erp_private.projects p on p.handling_firm_id=c.firm_id where p.project_id=${uuid(p.project_id)} and c.category_code in ('PARTNER','MANAGER','SUPERVISOR','ASSISTANT') order by c.full_name,c.staff_id limit 300`};
 if(p.action==='task_case_people'){
  const people=await tx`select * from erp_private.escalation_people(${uuid(p.project_id)}::uuid)`,[s]=await tx`select erp_private.sole_active_partner() sole`;
  return {people,sole_partner:s.sole===true};
 }
 if(p.action==='task_case_open'){
  const reason=text(p.reason,1000,false).trim();if(reason.length<10)fail(400,'Say what you need decided and why, in at least 10 characters.');
  const route=choice(p.route,['Manager','Partner']);
  if(route==='Partner'&&a.category_code==='ASSISTANT')fail(403,'An Assistant asks a Supervisor or Manager first, or names a Partner in the list.');
  const [r]=await tx`select erp_private.escalation_open(${uuid(p.project_id)}::uuid,${p.task_id?uuid(p.task_id):null}::uuid,${route},${route==='Manager'&&p.send_to?uuid(p.send_to):null}::uuid,${choice(p.category,CATEGORIES)},${choice(p.severity,SEVERITIES)},${reason}) id`;
  return {ok:true,case_id:r.id};
 }
 if(p.action==='task_case_act'){
  const step=choice(p.step,['acknowledge','decide','assign','resolve','reopen','duplicate']),note=text(p.note||'',1000,false).trim();
  if(step!=='acknowledge'&&note.length<10)fail(400,'Write a note of at least 10 characters.');
  if(step==='assign'&&!p.owner_id)fail(400,'Choose who carries out the action.');
  const same=step==='duplicate'?Number(p.same_as):null;if(step==='duplicate'&&!Number.isInteger(same))fail(400,'Enter the number of the other escalation.');
  const [r]=await tx`select erp_private.escalation_case_act(${uuid(p.case_id)}::uuid,${step},${revision(p.revision)}::bigint,${note},${step==='assign'?uuid(p.owner_id):null}::uuid,${step==='assign'?date(p.due_on):null}::date,${same}::bigint) status`;
  return {ok:true,status:r.status};
 }
 fail(400,'Unknown escalation action.');
}
