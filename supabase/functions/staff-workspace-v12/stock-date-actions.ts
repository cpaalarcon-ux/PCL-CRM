import {date,fail,text,uuid} from './validation.mjs';
import {requireAssistantEntryAuthorised} from './policy-actions.ts';
import {notifyOutcome,notifyReviewers} from './review-queue.ts';
// Correcting the start date of a client's stock settings. Prepared, checked and approved by three different people, as for an activity's start date.
// The rules (the activity's own dates, the settings before and after, approved stock work, who may approve) live in the database: stock_date_impact and stock_date_apply.
export const STOCK_DATE_ACTION='stock_date_correct';
const ROLES=['ASSISTANT','SUPERVISOR','MANAGER','PARTNER'];
const nice=(v:any)=>String(v||'').slice(0,10).split('-').reverse().join('/');
export async function stockDateAction(tx:any,a:any,p:any):Promise<any>{
 if(!['v3_activities_stock_dates_read','v3_activities_stock_date_preview','v3_activities_stock_date_propose'].includes(p.action))return undefined;
 if(!ROLES.includes(a.category_code))fail(403,'Client configuration is unavailable to your account.');
 const cid=uuid(p.client_id);
 const [client]=await tx`select client_id,company_name from erp_private.clients where client_id=${cid} and deleted_at is null`;
 if(!client)fail(403,'This record is not available to your account.');
 if(p.action==='v3_activities_stock_dates_read'){
  const policies=await tx`select s.policy_id,s.inventory_method,s.count_frequency,s.effective_from::text,a.activity_name,a.effective_from::text activity_from from erp_private.stock_policy_versions s join erp_private.client_activities a using(activity_id) where s.client_id=${cid} order by a.activity_name,s.effective_from desc`;
  const [open]=await tx`select p.proposal_id,p.summary,p.status,p.proposed_by,s.full_name proposed_by_name from erp_private.change_proposals p left join erp_private.staff_members s on s.staff_id=p.proposed_by where p.client_id=${cid} and p.action=${STOCK_DATE_ACTION} and p.status in ('Proposed','Checked') limit 1`;
  return {client,policies,open:open||null};
 }
 const policy=uuid(p.policy_id),from=date(p.new_from);
 if(!from)fail(400,'Enter the correct start date.');
 const [{impact}]=await tx`select erp_private.stock_date_impact(${cid}::uuid,${policy}::uuid,${from}::date) impact`;
 if(impact.needs_partner&&a.category_code==='PARTNER'){
  const [{n}]=await tx`select count(*)::int n from erp_private.staff_members where category_code='PARTNER' and access_status='Active' and deleted_at is null and staff_id<>${a.staff_id}`;
  if(!n)fail(409,'A Partner must approve this correction, and you are the only Partner. Ask a Manager to prepare it, so that you can approve it.');
 }
 if(p.action==='v3_activities_stock_date_preview')return {ok:true,client:client.company_name,impact};
 await requireAssistantEntryAuthorised(tx,a);
 const reason=text(p.reason||'',1000,false).trim(),evidence=text(p.evidence||'',1000,false).trim();
 if(reason.length<10)fail(400,'Say why the recorded date is wrong, in at least 10 characters.');
 if(evidence.length<20)fail(400,'Name the record that proves the correct date, with its number or date, in at least 20 characters. The day it was typed into Nexus is not proof.');
 if(p.confirm_preview!==true)fail(400,'Confirm that you read what the correction affects.');
 if((await tx`select proposal_id from erp_private.change_proposals where client_id=${cid} and action=${STOCK_DATE_ACTION} and status in ('Proposed','Checked') limit 1`).length)fail(409,'A stock date correction for this client is already waiting. Finish or withdraw it first.');
 const what=impact.activities[0],summary=`Correct start date: ${what.activity_name} from ${nice(what.old_from)} to ${nice(from)}`.slice(0,300);
 const [row]=await tx`insert into erp_private.change_proposals(client_id,action,summary,payload,reason,proposed_by,proposed_role)
  values(${cid},${STOCK_DATE_ACTION},${summary},${tx.json({policy_id:policy,new_from:from,evidence,impact})},${reason},${a.staff_id},${a.category_code}) returning proposal_id,status`;
 await notifyReviewers(tx,cid,'stock date correction ('+String(what.activity_name).slice(0,120)+')','review:stock-date:'+row.proposal_id);
 return {ok:true,proposal_id:row.proposal_id,status:row.status,message:'Sent. A second person checks it, then a different Manager or Partner approves it. The date has not changed yet.'};
}
export async function approveStockDate(tx:any,a:any,row:any,note:string):Promise<any>{
 const [{impact}]=await tx`select erp_private.stock_date_apply(${row.proposal_id}::uuid,${note}) impact`;
 await notifyOutcome(tx,row.proposed_by,row.client_id,'stock date correction','Approved',note,'outcome:stock-date:'+row.proposal_id);
 return {ok:true,status:'Approved',applied:{ok:true,new_from:impact.new_from},sections_approved:[]};
}
