import {date,fail,text,uuid} from './validation.mjs';
import {requireAssistantEntryAuthorised} from './policy-actions.ts';
import {notifyOutcome,notifyReviewers} from './review-queue.ts';
import {syncClientDependencyTasks} from './dependency-tasks.ts';
// Correcting the start date of a client's business activity. It is a proposed change like any other: prepared, checked by a second person and
// approved by a third. The rules (overlaps, linked records, who may approve) live in the database: activity_date_impact and activity_date_apply.
export const ACTION='activity_date_correct';
const ROLES=['ASSISTANT','SUPERVISOR','MANAGER','PARTNER'];
const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
const nice=(v:any)=>day(v).split('-').reverse().join('/');
export async function activityDateAction(tx:any,a:any,p:any):Promise<any>{
 if(!['v3_activities_dates_read','v3_activities_date_preview','v3_activities_date_propose'].includes(p.action))return undefined;
 if(!ROLES.includes(a.category_code))fail(403,'Client configuration is unavailable to your account.');
 const cid=uuid(p.client_id);
 const [client]=await tx`select client_id,company_name from erp_private.clients where client_id=${cid} and deleted_at is null`;
 if(!client)fail(403,'This record is not available to your account.');
 if(p.action==='v3_activities_dates_read'){
  const activities=await tx`select activity_id,activity_name,effective_from::text,effective_to::text,evidence from erp_private.client_activities where client_id=${cid} order by effective_from desc,activity_name`;
  const [open]=await tx`select p.proposal_id,p.summary,p.status,p.proposed_by,s.full_name proposed_by_name from erp_private.change_proposals p left join erp_private.staff_members s on s.staff_id=p.proposed_by where p.client_id=${cid} and p.action=${ACTION} and p.status in ('Proposed','Checked') limit 1`;
  return {client,activities,open:open||null};
 }
 const ids=[...new Set((Array.isArray(p.activity_ids)?p.activity_ids:[p.activity_ids]).filter(Boolean).map((x:any)=>uuid(x)))] as string[],from=date(p.new_from);
 if(!ids.length||ids.length>20)fail(400,'Choose the activity whose start date is wrong.');
 if(!from)fail(400,'Enter the correct start date.');
 const [{impact}]=await tx`select erp_private.activity_date_impact(${cid}::uuid,${tx.array(ids)}::uuid[],${from}::date) impact`;
 if(impact.needs_partner&&a.category_code==='PARTNER'){
  const [{n}]=await tx`select count(*)::int n from erp_private.staff_members where category_code='PARTNER' and access_status='Active' and deleted_at is null and staff_id<>${a.staff_id}`;
  if(!n)fail(409,'A Partner must approve this correction, and you are the only Partner. Ask a Manager to prepare it, so that you can approve it.');
 }
 if(p.action==='v3_activities_date_preview')return {ok:true,client:client.company_name,impact};
 await requireAssistantEntryAuthorised(tx,a);
 const reason=text(p.reason||'',1000,false).trim(),evidence=text(p.evidence||'',1000,false).trim();
 if(reason.length<10)fail(400,'Say why the recorded date is wrong, in at least 10 characters.');
 if(evidence.length<20)fail(400,'Name the record that proves the correct date, with its number or date, in at least 20 characters. The day it was typed into Nexus is not proof.');
 if(p.confirm_preview!==true)fail(400,'Confirm that you read what the correction affects.');
 const [waiting]=await tx`select proposal_id from erp_private.change_proposals where client_id=${cid} and action=${ACTION} and status in ('Proposed','Checked') limit 1`;
 if(waiting)fail(409,'A start-date correction for this client is already waiting. Finish or withdraw it first.');
 if((await tx`select change_id from erp_private.client_setup_change_sets where client_id=${cid} and status='Pending review' limit 1`).length)fail(409,'An activity change for this client is waiting for review. Finish it first, then correct the date.');
 const names=impact.activities.map((x:any)=>x.activity_name).join(', '),old=[...new Set(impact.activities.map((x:any)=>nice(x.old_from)))].join(', ');
 const summary=`Correct start date: ${names} from ${old} to ${nice(from)}`.slice(0,300);
 const [row]=await tx`insert into erp_private.change_proposals(client_id,action,summary,payload,reason,proposed_by,proposed_role)
  values(${cid},${ACTION},${summary},${tx.json({activity_ids:ids,new_from:from,evidence,impact})},${reason},${a.staff_id},${a.category_code}) returning proposal_id,status`;
 await notifyReviewers(tx,cid,'start-date correction ('+names.slice(0,120)+')','review:activity-date:'+row.proposal_id);
 return {ok:true,proposal_id:row.proposal_id,status:row.status,message:'Sent. A second person checks it, then a different Manager or Partner approves it. The date has not changed yet.'};
}
export async function approveActivityDate(tx:any,a:any,row:any,note:string):Promise<any>{
 const [{impact}]=await tx`select erp_private.activity_date_apply(${row.proposal_id}::uuid,${note}) impact`;
 await syncClientDependencyTasks(tx,a,row.client_id);
 await notifyOutcome(tx,row.proposed_by,row.client_id,'start-date correction','Approved',note,'outcome:activity-date:'+row.proposal_id);
 return {ok:true,status:'Approved',applied:{ok:true,new_from:impact.new_from},sections_approved:[]};
}
