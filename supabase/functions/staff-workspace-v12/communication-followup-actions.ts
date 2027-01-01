import {choice,date,fail,text,uuid} from './validation.mjs';
import {workList} from './work-list-rules.mjs';
import {projectEditor} from './workspace-rules.mjs';

const actions=new Set(['communication_followup_list','communication_followup_options','communication_followup_create','communication_followup_complete','communication_followup_deadline']);
export const PRIORITIES=['Low','Medium','High','Critical'];
export const REMINDERS=[['SAME_DAY','On the due date'],['1_DAY','1 day before'],['2_DAYS','2 days before']];
const KIND_TEXT:Record<string,string>={task:'Task',request:'Follow-up request',correspondence:'Client correspondence',request_ticket:'Client request',letter:'Letter',party_log:'Lead or third party'};
const sourceRole=(a:any)=>['ASSISTANT','SUPERVISOR','MANAGER','PARTNER'].includes(a.category_code);
const one=(rows:any[])=>{
 if(!rows.length)fail(403,'This follow-up source or engagement is unavailable.');
 return rows[0];
};

export async function communicationFollowupAction(tx:any,a:any,p:any,run:(p:any)=>Promise<any>,can:(action:string)=>Promise<boolean>){
 if(!actions.has(p.action))return undefined;
 const [canDiscuss,canViewTasks,canCreate,canReadCorrespondence,canReadTickets,canReadLetters,canReadLog]=await Promise.all([
  can('discussion_messages'),can('task_types_list'),can('task_create'),can('communication_resolve'),can('client_support_list'),can('correspondence_list'),can('party_log_list'),
 ]);
 const create=projectEditor(a)&&canCreate&&canViewTasks;
 const sourceAllowed=canDiscuss&&canViewTasks&&['ASSISTANT','SUPERVISOR','MANAGER','PARTNER'].includes(a.category_code);

 if(p.action==='communication_followup_list'){
  const firm=p.firm_id?uuid(p.firm_id):null;
  const staff=a.staff_id;
  const lead=['PARTNER','MANAGER'].includes(a.category_code);
  // Start with invoker-visible follow-ups and resolve their indexed keys. Prevent
  // the planner from scanning the entire RLS-protected task register for an empty
  // or small queue. Preserve all original predicates, role checks and row shape.
  const [tasks,requests,correspondence,tickets,letters,log]=await Promise.all([
   canViewTasks?tx`
    select 'task' kind,t.task_id id,t.task_name title,c.company_name,t.status,s.full_name owner,
     case when not t.redate_needed then (t.due_at at time zone 'Africa/Nairobi')::date::text end due_on,
     (not t.redate_needed and t.due_at<now()) overdue,
     (t.status='Waiting on client' or w.stage in ('Pending client documents','Awaiting client approval')) waiting,
     review.awaiting_review,
     case when ${canDiscuss} and erp_private.discussion_allowed(f.channel_id) then f.message_id end message_id,
     case when ${canDiscuss} and erp_private.discussion_allowed(f.channel_id) then f.channel_id end channel_id
    from erp_private.communication_followups f
    cross join lateral (select t.* from erp_private.tasks t where t.task_id=f.task_id offset 0) t
    cross join lateral (select j.* from erp_private.projects j where j.project_id=t.project_id offset 0) j
    cross join lateral (select c.* from erp_private.clients c where c.client_id=j.client_id offset 0) c
    left join lateral (select w.* from erp_private.task_procedures w where w.task_id=t.task_id offset 0) w on true
    left join lateral (select s.* from erp_private.staff_members s where s.staff_id=t.assigned_to offset 0) s on true
    cross join lateral (select coalesce(${projectEditor(a)} and (
     (w.stage='Pending supervisor review' and w.prepared_by<>${staff} and (w.reviewer_id=${staff} or ${lead}))
     or (t.status='In Review' and t.assigned_to<>${staff} and exists (
      select 1 from erp_private.project_schedules s where s.project_id=t.project_id and s.reviewer_id=${staff}
     ))
    ),false) awaiting_review) review
    where t.deleted_at is null and j.deleted_at is null and j.status<>'Archived' and t.status not in ('Completed','Cancelled')
     and (${firm}::uuid is null or j.handling_firm_id=${firm})
     and (t.assigned_to=${staff} or review.awaiting_review)
    order by t.due_at nulls last,t.task_id
   `:[],
   sourceAllowed?tx`
    select 'request' kind,f.followup_id id,f.title,c.company_name,'Follow-up requested' status,s.full_name owner,
     f.requested_due_on::text due_on,
     (f.requested_due_on<(now() at time zone 'Africa/Nairobi')::date) overdue,
     (${create} and f.requested_by<>${staff}) awaiting_review,
     f.message_id,f.channel_id
    from erp_private.communication_followups f join erp_private.projects j using(project_id)
    join erp_private.clients c using(client_id) left join erp_private.staff_members s on s.staff_id=f.requested_by
    where f.task_id is null and j.deleted_at is null and j.status='Active'
     and j.client_hold is null and erp_private.client_is_active(j.client_id)
     and (${firm}::uuid is null or j.handling_firm_id=${firm})
     and erp_private.discussion_allowed(f.channel_id) and (f.requested_by=${staff} or ${create})
    order by f.requested_due_on,f.followup_id
   `:[],
   canReadCorrespondence?tx`
    select 'correspondence' kind,m.communication_id id,m.subject title,c.company_name,m.status,s.full_name owner,
     m.followup_date::text due_on,(m.followup_date<(now() at time zone 'Africa/Nairobi')::date) overdue,
     (m.status='Waiting' and m.channel<>'Internal note') waiting,m.opaque_reference
    from erp_private.communications m join erp_private.clients c using(client_id)
    left join erp_private.staff_members s on s.staff_id=m.owner_id
    where m.owner_id=${staff} and m.deleted_at is null and m.status<>'Closed' and m.followup_date is not null
     and (${firm}::uuid is null or m.firm_id=${firm})
    order by m.followup_date,m.communication_id
   `:[],
   canReadTickets?tx`
    select 'request_ticket' kind,t.ticket_id id,t.subject title,c.company_name,t.status,s.full_name owner,
     deadline.due_on::text due_on,(deadline.due_on<(now() at time zone 'Africa/Nairobi')::date) overdue,
     (t.status='Waiting on client') waiting
    from erp_private.client_support_tickets t join erp_private.clients c using(client_id)
    left join erp_private.staff_members s on s.staff_id=t.assigned_to
    cross join lateral (select case when t.status='Open' then least(t.response_due_on,t.resolution_due_on) else t.resolution_due_on end due_on) deadline
    where t.assigned_to=${staff} and t.status not in ('Closed','Cancelled') and (${firm}::uuid is null or t.firm_id=${firm})
    order by deadline.due_on nulls last,t.ticket_id
   `:[],
   canReadLetters&&sourceRole(a)?tx`
    select 'letter' kind,l.letter_id id,l.reference||' · '||l.subject title,coalesce(c.company_name,l.recipient_name) company_name,'Awaiting a response' status,s.full_name owner,
     l.followup_date::text due_on,(l.followup_date<(now() at time zone 'Africa/Nairobi')::date) overdue,true waiting
    from erp_private.letters l left join erp_private.clients c on c.client_id=l.client_id left join erp_private.staff_members s on s.staff_id=erp_private.letter_owner(l.prepared_by,l.issued_by)
    where erp_private.letter_owner(l.prepared_by,l.issued_by)=${staff} and l.status='Issued' and l.response_on is null and l.followup_date is not null and (${firm}::uuid is null or l.firm_id=${firm})
    order by l.followup_date,l.letter_id
   `:[],
   canReadLog&&sourceRole(a)?tx`
    select 'party_log' kind,e.entry_id id,e.reference||' · '||e.subject title,coalesce(l.company_name,x.organisation) company_name,e.status,s.full_name owner,
     e.followup_date::text due_on,(e.followup_date<(now() at time zone 'Africa/Nairobi')::date) overdue,(e.status='Waiting') waiting
    from erp_private.party_communications e left join erp_private.leads l on l.lead_id=e.lead_id left join erp_private.letter_directory x on x.directory_id=e.directory_id left join erp_private.staff_members s on s.staff_id=e.owner_id
    where e.owner_id=${staff} and e.status<>'Closed' and e.followup_date is not null and (${firm}::uuid is null or e.firm_id=${firm})
    order by e.followup_date,e.entry_id
   `:[],
  ]);
  const items=[...tasks,...requests,...correspondence,...tickets,...letters,...log];
  if(p.export===true){
   const look=workList('followups',p,'all',100),kind=p.kind?choice(p.kind,Object.keys(KIND_TEXT)):null,now=new Date(Date.now()+3*3600e3).toISOString().slice(0,10);
   const rows=items.filter((i:any)=>(!kind||i.kind===kind)&&(look.view==='all'||({today:i.due_on===now,overdue:i.overdue,waiting:i.waiting,review:i.awaiting_review} as Record<string,any>)[look.view]));
   const {workListFile}=await import('./work-list-export.ts');
   return {file:await workListFile(tx,a,'followups',rows.map((i:any)=>({...i,kind_text:KIND_TEXT[i.kind],holder:i.owner||'',late:i.overdue?'Yes':''})),['View: '+look.view,kind?'Kind: '+KIND_TEXT[kind]:''])};
  }
  return {items};
 }
 if(p.action==='communication_followup_deadline'){
  if(!await can('communication_followup_deadline'))fail(403,'Your account cannot change follow-up deadlines.');
  const old=(await tx`select erp_private.followup_deadline_push(${uuid(p.followup_id)}::uuid,${date(p.new_due_on)}::date,${text(p.reason||'',1000,false)}) old`)[0].old;
  return {ok:true,old_due_on:old};
 }
 if(p.action==='communication_followup_complete'){
  if(!await can('communication_followup_complete'))fail(403,'Your account cannot close follow-ups.');
  // Only the person the task is assigned to can close it here, and only a task with no review workflow. The task's own rules do the closing.
  const note=text(p.note||'',1000,false).trim();
  if(note.length<5)fail(400,'Add a completion note (at least 5 characters) saying how this was resolved.');
  const [row]=await tx`select f.followup_id,t.task_id,t.revision::text revision,t.assigned_to,t.status,coalesce(w.profile,'Supporting task') profile
   from erp_private.communication_followups f join erp_private.tasks t using(task_id) left join erp_private.task_procedures w on w.task_id=t.task_id
   where f.followup_id=${uuid(p.followup_id)} and t.deleted_at is null`;
  if(!row||row.assigned_to!==a.staff_id)fail(403,'Only the person this task is assigned to can mark it done here.');
  if(row.profile!=='Supporting task')fail(400,'This task has a review step. Open the task to submit it.');
  if(row.status==='Completed')return {ok:true,already:true};
  await run({action:'task_status',task_id:row.task_id,revision:row.revision,status:'Completed',blocked_reason:note});
  await tx`select erp_private.followup_done_post(${row.followup_id}::uuid,${note})`;
  return {ok:true};
 }
 if(!sourceAllowed)fail(403,'Your account cannot create or request a follow-up from Messenger.');
 const channel=uuid(p.channel_id),message=uuid(p.message_id);
 const source=one(await tx`
  select c.project_id,m.body
  from erp_private.discussion_messages m join erp_private.discussion_channels c using(channel_id)
  where m.message_id=${message} and m.channel_id=${channel}
 `);
 if(p.action==='communication_followup_options'){
  const [projects,staff,types,pending]=await Promise.all([
   tx`select j.project_id,j.project_name,j.handling_firm_id,c.company_name from erp_private.projects j join erp_private.clients c using(client_id)
    where j.status='Active' and j.deleted_at is null and j.client_hold is null
     and erp_private.client_is_active(j.client_id) and (${source.project_id}::uuid is null or j.project_id=${source.project_id})
    order by c.company_name,j.project_name,j.project_id`,
   create?tx`select staff_id,full_name,firm_id from erp_private.assignment_candidates() where category_code='ASSISTANT' order by full_name`:[],
   create?tx`select standard_id,label from erp_private.task_type_names() order by label`:[],
   p.followup_id?tx`select followup_id,project_id,title,summary,requested_due_on::text due_on,priority,remind_before from erp_private.communication_followups
    where followup_id=${uuid(p.followup_id)} and message_id=${message} and channel_id=${channel} and task_id is null
     and (requested_by=${a.staff_id} or ${create})`:[],
  ]);
  return {create,body:source.body,projects,staff,types,pending:p.followup_id?one(pending):null,locked:!!source.project_id,priorities:PRIORITIES,reminders:REMINDERS.map(([value,label])=>({value,label}))};
 }
 const projectId=uuid(p.project_id);
 if(source.project_id&&source.project_id!==projectId)fail(400,'Choose the engagement linked to this conversation.');
 one(await tx`select project_id from erp_private.projects where project_id=${projectId} and status='Active'
  and deleted_at is null and client_hold is null and erp_private.client_is_active(client_id)`);
 await tx`select pg_advisory_xact_lock(hashtextextended(${'communication-followup:'+message+':'+projectId},0))`;
 let entry=(await tx`select followup_id,task_id from erp_private.communication_followups where message_id=${message} and project_id=${projectId}`)[0];
 if(p.followup_id&&entry?.followup_id!==uuid(p.followup_id))fail(403,'This follow-up request is unavailable.');
 if(entry?.task_id){
  const [visible]=await tx`select task_id from erp_private.tasks where task_id=${entry.task_id} and deleted_at is null`;
  return {existing:true,task_id:visible?.task_id??null};
 }
 const priority=choice(p.priority??'Medium',PRIORITIES),remind=choice(p.remind_before??'1_DAY',REMINDERS.map(r=>r[0]));
 const title=text(p.title,200).trim(),summary=text(p.summary,2000).trim(),due=date(p.due_on);
 if(title.length<3||summary.length<3||!due)fail(400,'Enter a title, an action summary and a due date.');
 if(!entry)entry=one(await tx`
  insert into erp_private.communication_followups(channel_id,message_id,project_id,requested_by,title,summary,requested_due_on,priority,remind_before)
  values(${channel},${message},${projectId},${a.staff_id},${title},${summary},${due},${priority},${remind}) returning followup_id,task_id
 `);
 if(p.request_only===true)return {requested:true};
 if(!create)fail(403,'Ask an authorised reviewer to create this task.');
 const made=await run({action:'task_create',project_id:projectId,assigned_to:uuid(p.assigned_to),
  task_name:title,description:summary,due_date:due,task_type_id:p.task_type_id?uuid(p.task_type_id):null});
 one(await tx`update erp_private.communication_followups set task_id=${made.task_id} where followup_id=${entry.followup_id} returning followup_id`);
 return {task_id:made.task_id};
}
