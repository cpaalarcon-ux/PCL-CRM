import {workList} from './work-list-rules.mjs';
import {fail,uuid} from './validation.mjs';
import {cleanQuery,queryProblem,likePattern,monthRange,shiftMonth,calendarEvents,byDay,PER_KIND,noteHit} from './search-calendar-rules.mjs';
// Build 2835: one search box across clients, engagements, projects, tasks and trial-balance accounts, and a month calendar of due dates. Both are reads under the
// signed-in person's own row access: nothing here widens what a person can see.
const ACTIONS=['search_all','calendar_read','search_status'];
export const isSearchAction=(a:string)=>ACTIONS.includes(a);
const nairobiToday=()=>new Date(Date.now()+3*3600000).toISOString().slice(0,10);
export async function searchCalendarAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(p.action==='search_all'){
  const problem=queryProblem(p.q);if(problem)fail(400,problem);
  const q=cleanQuery(p.q),like=likePattern(q);
  const clients=await tx`select client_id,company_name,trading_name,kra_pin,record_status from erp_private.clients where deleted_at is null and (company_name ilike ${like} escape '\' or coalesce(trading_name,'') ilike ${like} escape '\' or coalesce(kra_pin,'') ilike ${like} escape '\') order by company_name limit ${PER_KIND}`;
  const projects=await tx`select p.project_id,p.project_name,p.service_code,p.status,c.company_name from erp_private.projects p join erp_private.clients c on c.client_id=p.client_id where p.deleted_at is null and (p.project_name ilike ${like} escape '\' or p.service_code ilike ${like} escape '\') order by p.project_name limit ${PER_KIND}`;
  const engagements=await tx`select e.setup_id,e.project_id,e.service_code,e.period_start,e.period_end,e.status,c.company_name,p.project_name from erp_private.engagement_setups e join erp_private.clients c on c.client_id=e.client_id join erp_private.projects p on p.project_id=e.project_id where p.deleted_at is null and (c.company_name ilike ${like} escape '\' or p.project_name ilike ${like} escape '\' or e.service_code ilike ${like} escape '\' or e.scope ilike ${like} escape '\') order by e.period_end desc limit ${PER_KIND}`;
  const tasks=await tx`select t.task_id,t.project_id,t.task_name,t.status,t.due_at,p.project_name,c.company_name from erp_private.tasks t join erp_private.projects p on p.project_id=t.project_id join erp_private.clients c on c.client_id=p.client_id where t.deleted_at is null and t.task_name ilike ${like} escape '\' order by t.due_at nulls last limit ${PER_KIND}`;
  const accounts=await tx`select ac.code,ac.name,ac.account_group,ac.statement,(select count(*)::int from erp_private.client_chart_versions v where v.status='Approved' and ac.code=any(v.accounts)) as clients_using from erp_private.account_catalog ac where ac.status='Active' and (ac.code like ${like} escape '\' or ac.name ilike ${like} escape '\') order by ac.code limit ${PER_KIND}`;
  const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):v?String(v).slice(0,10):null;
  // Messages, client notes and journals are searched under the same row access as everything else: a conversation, note or journal you cannot open never appears.
  const messages=await tx`select m.message_id,m.channel_id,c.kind,c.title,s.full_name author_name,m.created_at,left(m.body,160) snippet from erp_private.discussion_messages m join erp_private.discussion_channels c on c.channel_id=m.channel_id left join erp_private.staff_members s on s.staff_id=m.author_id where m.author_id is not null and m.body ilike ${like} escape '\\' order by m.sequence desc limit ${PER_KIND}`;
  const noteRows=await tx`select * from (select distinct on (v.client_id) v.client_id,v.sections,v.recorded_at,c.company_name from erp_private.client_working_note_versions v join erp_private.clients c on c.client_id=v.client_id and c.deleted_at is null order by v.client_id,v.version_no desc) n where n.sections::text ilike ${like} escape '\\' limit ${PER_KIND}`;
  const notes=noteRows.map((n:any)=>({client_id:n.client_id,company_name:n.company_name,recorded_at:n.recorded_at,...(noteHit(n.sections,q)||{section:'',snippet:''})}));
  const journals=await tx`select j.journal_id,j.kind,j.reference,j.status,left(coalesce(j.description,''),120) description,pr.project_id,p.project_name,c.company_name from erp_private.ledger_journals j join erp_private.ledger_periods pr on pr.period_id=j.period_id join erp_private.projects p on p.project_id=pr.project_id and p.deleted_at is null join erp_private.clients c on c.client_id=p.client_id where j.reference ilike ${like} escape '\\' or coalesce(j.description,'') ilike ${like} escape '\\' order by j.created_at desc limit ${PER_KIND}`;
  const groups={clients,messages:messages.map((m:any)=>({...m,created_at:new Date(m.created_at).toISOString()})),notes,journals,projects,engagements:engagements.map((e:any)=>({...e,period_start:day(e.period_start),period_end:day(e.period_end)})),tasks:tasks.map((t:any)=>({...t,due_at:t.due_at?new Date(t.due_at).toISOString():null})),accounts};
  return {query:q,per_kind:PER_KIND,groups,total:Object.values(groups).reduce((n:number,g:any)=>n+g.length,0)};
 }
 if(p.action==='search_status'){
  const problem=queryProblem(p.q);if(problem)fail(400,problem);
  const like=likePattern(cleanQuery(p.q));
  const found=await tx`select client_id,company_name,kra_pin,record_status from erp_private.clients where deleted_at is null and (company_name ilike ${like} escape '\\' or coalesce(trading_name,'') ilike ${like} escape '\\' or coalesce(kra_pin,'') ilike ${like} escape '\\') order by company_name limit 3`;
  const today=nairobiToday(),out=[];
  for(const c of found){
   const [r]=await tx`select
    (select count(*)::int from erp_private.projects p where p.client_id=${c.client_id} and p.deleted_at is null and p.status not in ('Archived','Closed')) active_projects,
    (select count(*)::int from erp_private.tasks t join erp_private.projects p on p.project_id=t.project_id where p.client_id=${c.client_id} and t.deleted_at is null and t.status not in ('Completed','Cancelled')) open_tasks,
    (select count(*)::int from erp_private.tasks t join erp_private.projects p on p.project_id=t.project_id where p.client_id=${c.client_id} and t.deleted_at is null and t.status not in ('Completed','Cancelled') and t.due_at is not null and (t.due_at at time zone 'Africa/Nairobi')::date<${today}::date) overdue_tasks,
    (select count(*)::int from erp_private.ledger_journals j join erp_private.ledger_periods pr on pr.period_id=j.period_id join erp_private.projects p on p.project_id=pr.project_id where p.client_id=${c.client_id} and j.status='Submitted') journals_waiting,
    (select count(*)::int from erp_private.ledger_journals j join erp_private.ledger_periods pr on pr.period_id=j.period_id join erp_private.projects p on p.project_id=pr.project_id where p.client_id=${c.client_id} and j.status='Returned') journals_returned,
    (select max(v.recorded_at) from erp_private.client_working_note_versions v where v.client_id=${c.client_id}) notes_updated`;
   out.push({...c,...r,notes_updated:r.notes_updated?new Date(r.notes_updated).toISOString():null});
  }
  return {query:cleanQuery(p.q),clients:out};
 }
 const today=nairobiToday(),month=String(p.month||today.slice(0,7)),range=monthRange(month);if(!range)fail(400,'Choose a month as YYYY-MM.');
 const taxOnly=p.kind==='tax';
 if(p.kind!==undefined&&!taxOnly)fail(400,'Choose an available calendar.');
 const client=taxOnly&&p.client_id?uuid(p.client_id):null,firm=taxOnly&&p.firm_id?uuid(p.firm_id):null;
 const look=workList('taxdue',taxOnly?p:{},'all',25),page=taxOnly&&!look.out&&p.page!==undefined?p.page:0,pageSize=look.size;
 if(!Number.isInteger(page)||page<0||page>10000)fail(400,'Choose a valid calendar page.');
 if(firm&&!(await tx`select erp_private.firm_allowed(${firm}) as permitted`)[0]?.permitted)fail(403,'This firm is not available to your account.');
 const tasks=taxOnly?[]:await tx`select t.task_id,t.project_id,t.task_name,t.status,t.due_at,c.company_name as client_name
  from erp_private.tasks t join erp_private.projects p on p.project_id=t.project_id join erp_private.clients c on c.client_id=p.client_id
  where t.deleted_at is null and t.due_at is not null and (t.due_at at time zone 'Africa/Nairobi')::date between ${range.from}::date and ${range.to}::date`;
 const dues=await tx`select d.*,c.company_name as client_name from erp_private.period_due_dates d join erp_private.clients c on c.client_id=d.client_id
  where coalesce(d.kra_due_date,d.suggested_due_date) between ${range.from}::date and ${range.to}::date
  and (${client}::uuid is null or d.client_id=${client}::uuid)
  and (${firm}::uuid is null or exists(select 1 from erp_private.client_firm_links l where l.client_id=c.client_id and l.firm_id=${firm} and l.deleted_at is null))`;
 const periods=await tx`select pr.*,c.company_name as client_name from erp_private.client_periods pr join erp_private.clients c on c.client_id=pr.client_id
  where (pr.return_due_date between ${range.from}::date and ${range.to}::date
   or (not ${taxOnly} and pr.internal_due_date between ${range.from}::date and ${range.to}::date)
   or pr.payment_due_date between ${range.from}::date and ${range.to}::date)
  and (${client}::uuid is null or pr.client_id=${client}::uuid)
  and (${firm}::uuid is null or exists(select 1 from erp_private.client_firm_links l where l.client_id=c.client_id and l.firm_id=${firm} and l.deleted_at is null))`;
 const taskRows=tasks.map((t:any)=>({...t,due_at:new Date(t.due_at).toLocaleString('sv-SE',{timeZone:'Africa/Nairobi'}).replace(' ','T')}));
 const found=calendarEvents({tasks:taskRows,dues,periods,today,range}).filter((event:any)=>!taxOnly||['kra','kra_suggested','return','payment'].includes(event.kind));
 const tests:Record<string,(e:any)=>boolean>={all:()=>true,overdue:e=>e.overdue,unconfirmed:e=>e.kind==='kra_suggested',payment:e=>e.kind==='payment'},events=taxOnly?found.filter(tests[look.view]):found;
 if(look.out){const {workListFile}=await import('./work-list-export.ts');return {file:await workListFile(tx,a,'taxdue',events.map((e:any)=>({...e,late:e.overdue?'Yes':''})),['Month: '+month,'View: '+look.view])};}
 const visible=taxOnly?events.slice(page*pageSize,(page+1)*pageSize):events;
 return {month,previous:shiftMonth(month,-1),next:shiftMonth(month,1),today,range,days:byDay(visible),
  count:events.length,overdue:events.filter((e:any)=>e.overdue).length,
  ...(taxOnly?{view:look.view,views:Object.fromEntries(Object.entries(tests).map(([k,test])=>[k,found.filter(test).length])),page,page_size:pageSize,has_more:(page+1)*pageSize<events.length}:{})};
}
