import {choice,fail,revision,text,uuid} from './validation.mjs';

const leaders=['PARTNER','MANAGER'];

export async function clientSetupAssignmentAction(tx:any,a:any,p:any):Promise<any>{
 if(p.action==='client_setup_assignments_read'){
  const rows=await tx`select w.*, c.company_name,
    erp_private.aml_staff_name(w.preparer_id) as preparer_name,
    erp_private.aml_staff_name(w.reviewer_id) as reviewer_name
   from erp_private.client_setup_assignments w join erp_private.clients c using(client_id)
   where c.deleted_at is null and c.service_status='Active' and c.record_status<>'Archived'
   order by c.company_name,w.assignment_id`;
  return {rows,staff_id:a.staff_id,can_open:leaders.includes(a.category_code)};
 }
 if(p.action==='client_setup_assignments_open'){
  if(!leaders.includes(a.category_code))fail(403,'A Manager or Partner opens setup assignments.');
  const ids=[...new Set((Array.isArray(p.client_ids)?p.client_ids:[]).map((id:any)=>uuid(id)))];
  if(!ids.length||ids.length>100)fail(400,'Choose between 1 and 100 clients.');
  const prep=text(p.preparer_login,40).trim().toLowerCase(),rev=text(p.reviewer_login,40).trim().toLowerCase();
  if(prep===rev)fail(400,'Choose a different reviewer.');
  const instructions=text(p.instructions,1000).trim();
  if(!instructions)fail(400,'Enter preparation instructions.');
  const rows=await tx`select c.client_id,c.company_name, pp.staff_id preparer_id, rr.staff_id reviewer_id
    from erp_private.clients c
    join erp_private.client_team_members pm on pm.client_id=c.client_id and pm.project_id is null and pm.ended_at is null and pm.role='PREPARER'
    join erp_private.staff_members pp on pp.staff_id=pm.staff_id and lower(pp.login_id)=${prep}
      and pp.deleted_at is null and pp.access_status='Active' and pp.category_code='ASSISTANT'
    join erp_private.client_team_members rm on rm.client_id=c.client_id and rm.project_id is null and rm.ended_at is null and rm.role='REVIEWER'
    join erp_private.staff_members rr on rr.staff_id=rm.staff_id and lower(rr.login_id)=${rev}
      and rr.deleted_at is null and rr.access_status='Active' and rr.category_code in ('MANAGER','PARTNER')
    where c.client_id=any(${ids}::uuid[]) and c.deleted_at is null and c.service_status='Active' and c.record_status<>'Archived'
      and exists(select 1 from erp_private.client_onboarding_allocations o
        where o.client_id=c.client_id and o.staff_id=pp.staff_id and o.ended_at is null)
    order by c.company_name`;
  if(rows.length!==ids.length)fail(400,'Each selected client must be active and available with both staff already on its client team and the preparer allocated for onboarding. No assignments were opened.');
  const opened=[],already=[];
  for(const r of rows){
   const [made]=await tx`insert into erp_private.client_setup_assignments(client_id,preparer_id,reviewer_id,opened_by,instructions)
    values(${r.client_id},${r.preparer_id},${r.reviewer_id},${a.staff_id},${instructions})
    on conflict(client_id) do nothing returning assignment_id`;
   if(made)opened.push(r.company_name);
   else {
    const [current]=await tx`select 1 from erp_private.client_setup_assignments where client_id=${r.client_id}
      and preparer_id=${r.preparer_id} and reviewer_id=${r.reviewer_id}`;
    if(!current)fail(409,'A selected client already has a setup assignment with different staff. No assignments were opened.');
    already.push(r.company_name);
   }
  }
  return {opened,already};
 }
 if(p.action==='client_setup_assignment_progress'){
  const id=uuid(p.assignment_id), rev=revision(p.revision);
  const step=choice(p.step,['submit','return','complete']),note=text(p.note,1000).trim();
  if(!note)fail(400,'Record what was prepared, what needs correcting, or what was reviewed.');
  const [work]=await tx`select w.* from erp_private.client_setup_assignments w join erp_private.clients c using(client_id)
    where w.assignment_id=${id} and c.deleted_at is null and c.service_status='Active' and c.record_status<>'Archived'`;
  if(!work)fail(404,'This setup assignment is unavailable.');
  const prepare=step==='submit';
  if(prepare?work.preparer_id!==a.staff_id:work.reviewer_id!==a.staff_id||!leaders.includes(a.category_code))
   fail(403,'Only the named preparer or independent reviewer can take this step.');
  const from=prepare?'Prepare':'Review', to=prepare?'Review':step==='return'?'Prepare':'Complete';
  const [changed]=await tx`update erp_private.client_setup_assignments
    set state=${to}, revision=revision+1,
      preparation_note=case when ${prepare} then ${note} else preparation_note end,
      review_note=case when ${prepare} then review_note else ${note} end
    where assignment_id=${id} and state=${from} and revision=${rev} returning revision`;
  if(!changed)fail(409,'This assignment changed. Refresh the list.');
  return {ok:true,state:to};
 }
 return undefined;
}
