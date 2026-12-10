import {fail,uuid} from './validation.mjs';
import {assign} from './workspace-actions.ts';
// Project team (Partner decision 3 Dec 2026): any number of staff, but at least one Assistant, Supervisor, Manager and Partner on every active project.
// The rules live in the database (20261221050000_project_team.sql). Activation is checked in engagement-actions.ts.
const ACTIONS=['project_team','project_team_add','project_team_remove'];
export const ROLE_NAMES:Record<string,string>={PARTNER:'Partner',MANAGER:'Manager',SUPERVISOR:'Supervisor',ASSISTANT:'Assistant'};
export const teamGapMessage=(gaps:string[])=>`Every project needs at least one Assistant, Supervisor, Manager and Partner. Still missing: ${gaps.map(g=>ROLE_NAMES[g]||g).join(', ')}. Add them under the project's Project team.`;
export async function projectTeamAction(tx:any,a:any,p:any){
 if(!ACTIONS.includes(p.action))return undefined;
 const pid=uuid(p.project_id);
 const project=(await tx`select project_id,handling_firm_id,status,project_name from erp_private.projects where project_id=${pid} and deleted_at is null`)[0];
 if(!project)fail(404,'This project is unavailable to your account.');
 const view=async()=>{
  const team=await tx`select * from erp_private.project_team_view(${pid}::uuid)`;
  const gaps=(await tx`select erp_private.project_team_gaps(${pid}::uuid) g`)[0].g as string[];
  return {team,gaps,complete:gaps.length===0,status:project.status};
 };
 if(p.action==='project_team'){
  const out=await view();
  const people=['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code)?await tx`select staff_id,full_name,category_code from erp_private.assignment_candidates() where firm_id=${project.handling_firm_id}::uuid and category_code<>'INTERN' and staff_id not in (select staff_id from erp_private.project_team_view(${pid}::uuid)) order by full_name`:[];
  return {...out,candidates:people};
 }
 if(!['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code))fail(403,'Only a Partner, Manager or Supervisor changes a project team.');
 if(project.status==='Archived')fail(400,'This project is archived.');
 const sid=uuid(p.staff_id);
 if(p.action==='project_team_add'){
  const who=(await tx`select staff_id,full_name,category_code from erp_private.assignment_candidates() where staff_id=${sid}::uuid and firm_id=${project.handling_firm_id}::uuid`)[0];
  if(!who)fail(400,'Choose an active staff member who works in this project\'s firm.');
  if(who.category_code==='INTERN')fail(400,'Interns cannot be assigned to projects.');
  await assign(tx,pid,project.handling_firm_id,sid);
  return {...(await view()),message:`${who.full_name} was added. They can open the project and its chat.`};
 }
 await tx`select erp_private.project_team_remove(${pid}::uuid,${sid}::uuid)`;
 return {...(await view()),message:'Removed from the project team.'};
}
