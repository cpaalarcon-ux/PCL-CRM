import {choice,date,fail,revision,text,uuid} from './validation.mjs';
import {workList} from './work-list-rules.mjs';
import {staffTags} from './project-register-actions.ts';
// The Work page: own work, team work, work nobody holds yet, and approvals. Row access and every change are decided by the database functions.
const ACTIONS=['work_read','work_review_stage','work_people','work_understanding','work_pull_request','work_pull_withdraw','work_pull_decide','work_reassign','work_release'];
const TABS=['mine','team','unassigned','approvals'];
const STAGES=['check','returned','client','closure','closed'];
const LEADS=['PARTNER','MANAGER','SUPERVISOR'];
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
  const q=workList('tasks',p),offset=q.offset;
  const search=text(p.search||'',140,false),service=text(p.service||'',40,false),staff=lead&&p.staff_id?uuid(p.staff_id):null,due=date(p.due_before),firm=p.firm_id?uuid(p.firm_id):null,[from,to]=monthDays(p.period);
  // The list is read once; the views count inside the other filters, so a count always matches the list it opens.
  const rows=await tx`with every as materialized (select w.*,(w.due_at at time zone 'Africa/Nairobi')::date due_day from erp_private.work_cards(${tab},${search},${staff}::uuid,${due}::date,${service},0,null::uuid,${firm}::uuid,${from}::date,${to}::date,null::integer) with ordinality w(task_id,task_name,description,client_id,client_name,kra_pin,project_id,project_name,service_name,period_start,period_end,status,stage,due_at,overdue,assigned_to,assignee_name,reviewer_id,reviewer_name,revision,held_reason,can_reassign,my_request,total_count,place)),
    tagged as materialized (select e.*,case when e.status in ('Paused','Blocked') then 'blocked' when e.status='In Review' then 'in_review' when e.status='Waiting on client' or e.stage in ('Pending client documents','Awaiting client approval') then 'waiting' when e.status='Pending' then 'not_started' else 'in_progress' end grp,
     not e.overdue and e.due_day<=(now() at time zone 'Africa/Nairobi')::date+6 as soon from every e),
    counted as (select count(*)::int "all",count(*) filter(where overdue)::int overdue,count(*) filter(where soon)::int week,count(*) filter(where grp='not_started')::int not_started,count(*) filter(where grp='in_progress')::int in_progress,count(*) filter(where grp='waiting')::int waiting,
     count(*) filter(where grp='blocked')::int blocked,count(*) filter(where grp='in_review')::int in_review from tagged)
   select page.*,to_jsonb(counted) view_counts from counted left join lateral (select * from tagged g where case ${q.view} when 'all' then true when 'overdue' then g.overdue when 'week' then g.soon else g.grp=${q.view} end
     order by case when ${q.sort}='client' then lower(g.client_name) end,case when ${q.sort}='newest' then g.due_at end desc nulls last,g.place limit ${q.size} offset ${offset}) page on true
    order by case when ${q.sort}='client' then lower(page.client_name) end,case when ${q.sort}='newest' then page.due_at end desc nulls last,page.place`;
  const views=typeof rows[0].view_counts==='string'?JSON.parse(rows[0].view_counts):rows[0].view_counts;
  const cards=rows.filter((r:any)=>r.task_id).map(({view_counts,place,due_day,grp,soon,...c}:any)=>({...c,total_count:views[q.view]}));
  if(q.out){
   const {workListFile,plainDay,kenyaDay,tag}=await import('./work-list-export.ts'),names=await staffTags(tx,cards.flatMap((c:any)=>[c.assigned_to,c.reviewer_id]));
   return {file:await workListFile(tx,a,'tasks',cards.map((c:any)=>({...c,status:c.status==='Pending'?'Not started':c.status,period_start:plainDay(c.period_start),period_end:plainDay(c.period_end),due_on:kenyaDay(c.due_at),late:c.overdue?'Yes':'',preparer:tag(names.get(c.assigned_to)),reviewer:tag(names.get(c.reviewer_id))})),
    [({mine:'My work',team:'Team work',unassigned:'Unassigned work',approvals:'Work to review'} as any)[tab],'View: '+q.view.replaceAll('_',' '),p.period?'Period: '+p.period:'',due?'Due by '+due:'',service?'Service: '+service:'',search?'Search: '+search:''])};
  }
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
  return {tab,lead,staff:names,cards,total:views[q.view],views,view:q.view,sort:q.sort,counts,requests,my_requests:mine,people,services,offset,page_size:q.size};
 }
 if(p.action==='work_review_stage'){
  if(!lead)fail(403,'This list is for Supervisors, Managers and Partners.');
  const stage=choice(p.stage,STAGES),firm=p.firm_id?uuid(p.firm_id):null,counts:any={};
  for(const s of STAGES)counts[s]=Number((await tx`select total_count from erp_private.review_stage_cards(${s},${firm}::uuid) limit 1`)[0]?.total_count||0);
  // Every record of the stage can be reached: the list comes in pages, and the views count inside the search.
  const q=workList('stage',p),search=text(p.search||'',140,false);
  const rows=await tx`with every as materialized (select w.*,row_number() over() place from erp_private.review_stage_cards(${stage},${firm}::uuid) w where ${search}='' or strpos(lower(concat_ws(' ',w.client_name,w.kra_pin,w.task_name,w.service_name)),lower(${search}))>0),
    counted as (select count(*)::int "all",count(*) filter(where late)::int late,count(*) filter(where overdue)::int overdue from every)
   select page.*,to_jsonb(counted) view_counts from counted left join lateral (select * from every e where case ${q.view} when 'late' then e.late when 'overdue' then e.overdue else true end
     order by case when ${q.sort}='client' then lower(e.client_name) end,case when ${q.sort}='due' then e.due_at end nulls last,e.place limit ${q.size} offset ${q.offset}) page on true
    order by case when ${q.sort}='client' then lower(page.client_name) end,case when ${q.sort}='due' then page.due_at end nulls last,page.place`;
  const views=typeof rows[0].view_counts==='string'?JSON.parse(rows[0].view_counts):rows[0].view_counts,cards=rows.filter((r:any)=>r.task_id).map(({view_counts,place,...c}:any)=>({...c,total_count:views[q.view]}));
  if(q.out){
   const {workListFile,plainDay,kenyaDay,tag}=await import('./work-list-export.ts');
   return {file:await workListFile(tx,a,'stage',cards.map((c:any)=>({...c,period_start:plainDay(c.period_start),period_end:plainDay(c.period_end),due_on:kenyaDay(c.due_at),late:c.overdue?'Yes':'',preparer:tag(c.assignee_name),reviewer:tag(c.reviewer_name)})),
    [({check:'To check',returned:'Returned',client:'With the client',closure:'To close',closed:'Closed, last 30 days'} as any)[stage],'View: '+q.view,search?'Search: '+search:''])};
  }
  return {stage,counts,cards,total:views[q.view],views,view:q.view,sort:q.sort,offset:q.offset,page_size:q.size};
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
