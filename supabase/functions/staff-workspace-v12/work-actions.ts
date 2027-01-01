import {choice,date,fail,revision,text,uuid} from './validation.mjs';
// The Work page: own work, team work, work nobody holds yet, and approvals. Row access and every change are decided by the database functions.
const ACTIONS=['work_read','work_review_stage','work_people','work_understanding','work_pull_request','work_pull_withdraw','work_pull_decide','work_reassign','work_release'];
const TABS=['mine','team','unassigned','approvals'];
const STAGES=['check','returned','client','closure','closed'];
const LEADS=['PARTNER','MANAGER','SUPERVISOR'];
const PAGE=50;
// A month (2026-12) as its first and last day, or nothing when no period is asked for.
const monthDays=(v:any):(string|null)[]=>{
 if(!v)return [null,null];
 if(typeof v!=='string'||!/^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(v))fail(400,'Choose a month for the period.');
 return [`${v}-01`,new Date(Date.UTC(Number(v.slice(0,4)),Number(v.slice(5,7)),0)).toISOString().slice(0,10)];
};
export async function workAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 const lead=LEADS.includes(a.category_code);
 if(!lead&&a.category_code!=='ASSISTANT')fail(403,'The Work page is for Partners, Managers, Supervisors and Assistants.');
 if(p.action==='work_read'){
  const tab=choice(p.tab||'mine',TABS);
  if(!lead&&!['mine','unassigned'].includes(tab))fail(403,'This list is for Supervisors, Managers and Partners.');
  const offset=Math.min(100000,Math.max(0,Number.parseInt(p.offset,10)||0));
  const search=text(p.search||'',140,false),service=text(p.service||'',40,false),staff=lead&&p.staff_id?uuid(p.staff_id):null,due=date(p.due_before),firm=p.firm_id?uuid(p.firm_id):null,[from,to]=monthDays(p.period);
  const cards=await tx`select * from erp_private.work_cards(${tab},${search},${staff}::uuid,${due}::date,${service},${offset},null::uuid,${firm}::uuid,${from}::date,${to}::date)`;
  // The numbers on the tabs follow the firm, and nothing else in the filters.
  const counts:any={};
  for(const t of lead?TABS:['mine','unassigned'])counts[t]=Number((await tx`select total_count from erp_private.work_cards(${t},'',null,null,'',0,null::uuid,${firm}::uuid,null::date,null::date) limit 1`)[0]?.total_count||0);
  const requests=lead?await tx`select q.* from erp_private.work_pull_requests(false) q where ${firm}::uuid is null or exists(select 1 from erp_private.tasks t join erp_private.projects p on p.project_id=t.project_id where t.task_id=q.task_id and p.handling_firm_id=${firm}::uuid) order by q.requested_at desc`:[];
  counts.approvals=(counts.approvals||0)+requests.length;
  const mine=lead?[]:await tx`select * from erp_private.work_pull_requests(true)`;
  const people=lead?await tx`select distinct staff_id,full_name from erp_private.assignment_candidates() c where category_code='ASSISTANT' or exists(select 1 from erp_private.tasks t where t.assigned_to=c.staff_id and t.deleted_at is null and t.status not in('Completed','Cancelled')) order by full_name,staff_id limit 300`:[];
  const services=await tx`select service_code,service_name from erp_private.services order by service_name`;
  // Everyone named on these lists, once each, so the page can show the staff number beside the name.
  const named=new Map<string,string>();for(const [id,name] of [...cards.flatMap((c:any)=>[[c.assigned_to,c.assignee_name],[c.reviewer_id,c.reviewer_name]]),...requests.map((q:any)=>[q.requested_by,q.requester_name])])if(id&&name)named.set(id,name);
  const names=[...named].map(([staff_id,full_name])=>({staff_id,full_name}));
  return {tab,lead,staff:names,cards,total:Number(cards[0]?.total_count||0),counts,requests,my_requests:mine,people,services,offset,page_size:PAGE};
 }
 if(p.action==='work_review_stage'){
  if(!lead)fail(403,'This list is for Supervisors, Managers and Partners.');
  const stage=choice(p.stage,STAGES),firm=p.firm_id?uuid(p.firm_id):null,counts:any={};
  for(const s of STAGES)counts[s]=Number((await tx`select total_count from erp_private.review_stage_cards(${s},${firm}::uuid) limit 1`)[0]?.total_count||0);
  return {stage,counts,cards:await tx`select * from erp_private.review_stage_cards(${stage},${firm}::uuid)`};
 }
 if(p.action==='work_pull_withdraw'){await tx`select erp_private.task_pull_withdraw(${uuid(p.request_id)}::uuid)`;return {ok:true};}
 if(p.action==='work_pull_decide'){
  const [r]=await tx`select erp_private.task_pull_decide(${uuid(p.request_id)}::uuid,${p.approve===true},${text(p.note||'',500,false)}) as status`;
  return r;
 }
 const task=uuid(p.task_id);
 if(p.action==='work_people')return {people:await tx`select * from erp_private.work_people(${task}::uuid)`};
 if(p.action==='work_understanding')return (await tx`select erp_private.work_understanding(${task}::uuid) as u`)[0].u;
 if(p.action==='work_pull_request')return (await tx`select erp_private.task_pull_request(${task}::uuid,${text(p.note||'',500,false)}) as request_id`)[0];
 const rev=revision(p.revision),reason=text(p.reason||'',500,false);
 if(p.action==='work_release'){await tx`select erp_private.task_release(${task}::uuid,${reason},${rev}::bigint)`;return {ok:true};}
 await tx`select erp_private.task_reassign(${task}::uuid,${uuid(p.staff_id)}::uuid,${reason},${rev}::bigint,${p.confirm_leave===true})`;
 return {ok:true};
}
