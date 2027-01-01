import {yearEndMonth,YEAR_END_MESSAGE} from './year-end-rules.mjs';
import {fail,text,uuid} from './validation.mjs';
import {isProposableAction} from './staff-rights-catalog.mjs';
import {requireAssistantEntryAuthorised} from './policy-actions.ts';
import {handlingFirmIds,readClientEntry} from './client-entry.ts';
import {validateNewClientStructure} from './legal-structure-actions.ts';
import {SECTION_CODES,planApproveOnce} from './setup-review-rules.mjs';
import {clientsWithUsableContact} from './client-contact-readiness.ts';
import {ACTION as READINESS_ACTION} from './readiness-queue-rules.mjs';
import {ACTION as ACTIVITY_DATE_ACTION,approveActivityDate} from './activity-date-actions.ts';
import {STOCK_DATE_ACTION,approveStockDate} from './stock-date-actions.ts';
import {recordReadinessApproval,requireCurrentReadiness} from './readiness-queue-actions.ts';
const deny=():never=>fail(403,'You do not have access to this action.');
const isLeader=(a:any)=>['PARTNER','MANAGER'].includes(a.category_code);
const canCheck=(a:any)=>['SUPERVISOR','MANAGER','PARTNER'].includes(a.category_code);
const MAX_PAYLOAD=20000;
// A short plain-language line for the review queue. It only repeats what the proposer typed.
export function proposalSummary(action:string,p:any):string{
 const v=(x:any)=>String(x??'').trim().slice(0,120);
 if(action==='client_save')return (p.client_id?'Change client details: ':'Add client: ')+(v(p.company_name)||'client');
 if(action==='contact_save')return 'Add client contact: '+(v(p.full_name)||'contact');
 if(action==='owner_add')return 'Add owner or controller: '+(v(p.full_name)||'person');
 if(action==='owner_share_amend')return 'Change owner share: '+(v(p.owner_name)||'owner')+(p.ownership_percentage!==undefined?' to '+v(p.ownership_percentage)+'%':'');
 if(action==='compliance_evidence_save')return 'Add KYC file: '+(v(p.document_type)||'evidence')+(p.file_name?' ('+v(p.file_name)+')':'');
 return 'Change: '+action.replace(/_/g,' ');
}
// Assistants and Supervisors do not change client onboarding records directly. Their entry is kept exactly as typed and waits for review.
export async function createProposal(tx:any,a:any,p:any){
 const action=String(p.action||'');
 if(!isProposableAction(action)||!['ASSISTANT','SUPERVISOR'].includes(a.category_code))deny();
 await requireAssistantEntryAuthorised(tx,a);
 if(p.tax_setup||p.purchase_setup)fail(409,'Project and schedule set-up is done by a Manager or Partner. Propose the client details on their own.');
 const reason=text(p.proposal_reason||'',1000,false);
 if(action==='compliance_evidence_save'){
  // Only a file this person uploaded for this client into the pending category can be proposed, and only as an uploaded file.
  if(p.evidence_form!=='upload')fail(400,'Propose a KYC file by uploading it. Physical and online evidence is recorded by a Manager or Partner.');
  const cid=uuid(p.client_id),name=(await tx`select erp_private.kyc_pending_file(${uuid(p.document_id)}::uuid,${cid}::uuid) n`)[0].n;
  if(!name)fail(400,'Upload the KYC file first, then propose it.');
  p={...p,file_name:name};
 }
 const {action:_a,proposal_reason:_r,file_name:_f,...payload}=p;
 if(JSON.stringify(payload).length>MAX_PAYLOAD)fail(413,'This entry is too large to propose.');
 let clientId:string|null=null;
 if(p.client_id){clientId=uuid(p.client_id);if(!(await tx`select client_id from erp_private.clients where client_id=${clientId}`).length)fail(403,'This record is not available to your account.');}
 if(action==='client_save'&&!clientId){
  await readClientEntry(tx,p);
  if(!p.batch_ref&&yearEndMonth(p.year_end_month)===null)fail(400,YEAR_END_MESSAGE);
  const firms=[...new Set(handlingFirmIds(p).map(id=>id.toLowerCase()))];
  const allowed=await tx`select firm_id from erp_private.firms where firm_id=any(${firms}::uuid[]) and is_active and deleted_at is null and erp_private.firm_allowed(firm_id)`;
  if(allowed.length!==firms.length)fail(403,'Choose a handling firm that your account can access.');
  await validateNewClientStructure(tx,p);
 }
 const summary=proposalSummary(action,p);
 const [row]=await tx`insert into erp_private.change_proposals(client_id,action,summary,payload,reason,proposed_by,proposed_role)
  values(${clientId},${action},${summary},${tx.json(payload)},${reason||null},${a.staff_id},${a.category_code}) returning proposal_id,status`;
 return {ok:true,proposed:true,proposal_id:row.proposal_id,status:row.status,message:'Proposal saved. A different Supervisor, Manager or Partner will check it, then a Manager or Partner who did not prepare or check it approves it. Nothing has changed on the client record yet.'};
}
export async function proposalsRead(tx:any){
 return await tx`select p.proposal_id,p.client_id,c.company_name,p.action,p.summary,p.reason,p.status,p.proposed_role,p.proposed_at,p.proposed_by,s.full_name proposed_by_name,
  p.checked_by,ck.full_name checked_by_name,p.checked_at,p.check_note,p.decided_by,d.full_name decided_by_name,p.decided_at,p.decision_note,p.payload,p.revision
  from erp_private.change_proposals p left join erp_private.staff_members s on s.staff_id=p.proposed_by left join erp_private.staff_members ck on ck.staff_id=p.checked_by
  left join erp_private.staff_members d on d.staff_id=p.decided_by left join erp_private.clients c on c.client_id=p.client_id
  where p.status in('Proposed','Checked') or p.proposal_id in(select x.proposal_id from erp_private.change_proposals x where x.status not in('Proposed','Checked') order by x.proposed_at desc limit 200)
  order by case when p.status in('Proposed','Checked') then 0 else 1 end,p.proposed_at desc`;
}
async function load(tx:any,p:any){
 const rows=await tx`select * from erp_private.change_proposals where proposal_id=${uuid(p.proposal_id)} for update`;
 if(!rows.length)fail(403,'This proposal is not available to your account.');
 const row=rows[0];if(p.revision!==undefined&&String(p.revision)!==String(row.revision))fail(409,'This proposal changed. Refresh and try again.');
 return row;
}
export async function proposalAction(tx:any,a:any,p:any,replay:(p:any)=>Promise<any>):Promise<any>{
 const action=String(p.action||'');
 if(action==='client_proposal_check'){
  if(!canCheck(a))deny();const row=await load(tx,p);
  if(row.status!=='Proposed')fail(409,'Only a proposal that has not been checked can be checked.');
  if(row.proposed_by===a.staff_id)fail(403,'You cannot check your own proposal.');
  const note=text(p.note||'',1000,false);if(note.length<10)fail(400,'Record your check conclusion in at least 10 characters.');
  if(row.action===READINESS_ACTION){
   const item=await requireCurrentReadiness(tx,a,row);
   await tx`update erp_private.change_proposals set status='Checked',check_note=${note},result=${tx.json({checked_baseline:item.baseline})} where proposal_id=${row.proposal_id}`;
  }else await tx`update erp_private.change_proposals set status='Checked',check_note=${note} where proposal_id=${row.proposal_id}`;
  return {ok:true,status:'Checked'};
 }
 if(action==='client_proposal_return'){
  if(!canCheck(a))deny();const row=await load(tx,p);
  if(!['Proposed','Checked'].includes(row.status))fail(409,'This proposal is already closed.');
  if(row.proposed_by===a.staff_id)fail(403,'You cannot return your own proposal. Withdraw it instead.');
  const note=text(p.note||'',1000,false);if(note.length<10)fail(400,'Say what needs to change in at least 10 characters.');
  await tx`update erp_private.change_proposals set status='Returned',decision_note=${note} where proposal_id=${row.proposal_id}`;
  return {ok:true,status:'Returned'};
 }
 if(action==='client_proposal_withdraw'){
  const row=await load(tx,p);if(row.proposed_by!==a.staff_id)deny();
  if(!['Proposed','Checked'].includes(row.status))fail(409,'This proposal is already closed.');
  await tx`update erp_private.change_proposals set status='Withdrawn' where proposal_id=${row.proposal_id}`;
  return {ok:true,status:'Withdrawn'};
 }
 if(action==='client_proposal_approve'){
  if(!isLeader(a))fail(403,'Only a Manager or Partner can approve a proposal.');const row=await load(tx,p);
  if(row.action!==READINESS_ACTION&&row.action!==ACTIVITY_DATE_ACTION&&row.action!==STOCK_DATE_ACTION&&!isProposableAction(row.action))fail(409,'This kind of proposal can no longer be applied.');
  if(!['Proposed','Checked'].includes(row.status))fail(409,'This proposal is already closed.');
  if(row.proposed_by===a.staff_id)fail(403,'You cannot approve your own proposal.');
  if(row.checked_by&&row.checked_by===a.staff_id)fail(403,'You checked this proposal, so another Manager or Partner must approve it.');
  if(row.status!=='Checked')fail(409,'A Supervisor, Manager or Partner other than the proposer must check this proposal first.');
  const approvalNote=text(p.note||'',1000,false);if(approvalNote.length<10)fail(400,'Record your approval note in at least 10 characters.');
  if(row.action===READINESS_ACTION)return recordReadinessApproval(tx,a,row,approvalNote);
  if(row.action===ACTIVITY_DATE_ACTION)return approveActivityDate(tx,a,row,approvalNote);
  if(row.action===STOCK_DATE_ACTION)return approveStockDate(tx,a,row,approvalNote);
  // Replayed under the approver's own name: every existing validation, scope and review rule runs exactly as if the approver had typed it.
  // A change proposed on an existing client is applied on top of the live record: it carries only what the proposer typed,
  // so the live version number and any field the proposer left out are taken from the client as it is now. Without this an
  // approval fails with "Refresh this record" and, once it passes, would blank the branch and every field not in the proposal.
  let applied={...row.payload};
  if(row.action==='client_save'&&row.client_id){
   const [live]=await tx`select revision,company_name,kra_pin,primary_sector,branch_location,client_category from erp_private.clients where client_id=${row.client_id} and deleted_at is null for update`;
   if(!live)fail(409,'This client is no longer available.');
   const blank=(v:any)=>v===undefined||v===null||String(v).trim()==='';
   for(const k of ['company_name','kra_pin','primary_sector','branch_location','client_category'])if(blank(applied[k])&&!blank((live as any)[k]))applied[k]=(live as any)[k];
   applied.revision=String(live.revision);
  }
  // Approve once: a set-up section that was already sent for review, and has not been touched since, is approved together with the change that
  // this proposal makes to it, because the approver has just seen exactly that change. Digests before and after show which sections the change reached.
  const secDigests=async()=>{const o:any={};if(!row.client_id)return o;for(const c of SECTION_CODES)o[c]=String((await tx`select erp_private.client_setup_section_digest(${row.client_id}::uuid,${c}) d`)[0].d);return o;};
  const before=await secDigests();
  const result=await replay({...applied,action:row.action,proposal_applied:row.proposal_id});
  const settled:string[]=[];
  if(row.client_id){
   const after=await secDigests();
   const sections=await tx`select section_id,section_code,status,content_digest,submitted_by,source_kind from erp_private.client_setup_sections where client_id=${row.client_id} and status='Pending Review' for update`;
   const open=Number((await tx`select count(*)::int n from erp_private.change_proposals where client_id=${row.client_id} and status in ('Proposed','Checked') and proposal_id<>${row.proposal_id}`)[0].n)>0;
   const sole=!!(await tx`select erp_private.sole_active_partner() as ok`)[0]?.ok;
   const eligible=sections.some((s:any)=>s.section_code==='contacts')&&!(await clientsWithUsableContact(tx,[row.client_id])).has(row.client_id)
    ?sections.filter((s:any)=>s.section_code!=='contacts'):sections;
   for(const x of planApproveOnce({before,after,sections:eligible,approver:a.staff_id,sole,otherOpenProposals:open})){
    await tx`update erp_private.client_setup_sections set status='Approved',content_digest=${x.digest},approved_digest=${x.digest},reviewed_by=${a.staff_id},reviewed_at=now(),review_note=${'Approved together with change proposal '+String(row.proposal_id).slice(0,8)},unchanged_approval=false where section_id=${x.section_id} and status='Pending Review'`;
    await tx`insert into erp_private.client_setup_section_events(section_id,client_id,section_code,action,status_after,actor_id,note,digest,source_kind) values(${x.section_id},${row.client_id},${x.section_code},'Approved','Approved',${a.staff_id},${'Approved together with change proposal '+String(row.proposal_id).slice(0,8)+': '+approvalNote},${x.digest},${x.source_kind})`;
    settled.push(x.section_code);
   }
  }
  await tx`update erp_private.change_proposals set status='Approved',decision_note=${approvalNote},result=${tx.json(JSON.parse(JSON.stringify(result??{ok:true})))} where proposal_id=${row.proposal_id}`;
  return {ok:true,status:'Approved',applied:result,sections_approved:settled};
 }
 return undefined;
}
