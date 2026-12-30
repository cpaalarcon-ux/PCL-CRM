import {fail,text,uuid,revision} from './validation.mjs';
import {one,leader} from './suite-actions.ts';
import {linkLeadContact} from './contact-index-actions.ts';
import {intakeChecklist,confirmedIntake,leadQualificationChecks} from './lead-intake-rules.mjs';

const actions=['lead_intake_read','lead_promotion_preview','lead_promotion_confirm','lead_archive'];
export async function leadIntakeAction(tx:any,a:any,p:any,run?:(input:any)=>Promise<any>):Promise<any>{
 if(!actions.includes(p.action))return undefined;
 if(p.action==='lead_intake_read'){
  const pid=p.project_id?uuid(p.project_id):null;
  const cid=pid?one(await tx`select client_id from erp_private.projects where project_id=${pid} and deleted_at is null`).client_id:uuid(p.client_id);
  one(await tx`select client_id from erp_private.clients where client_id=${cid} and deleted_at is null and erp_private.client_allowed(client_id)`);
  const handoffs=await tx`select h.*,p.project_name from erp_private.lead_intake_handoffs h join erp_private.projects p using(project_id)
   where h.client_id=${cid} and p.deleted_at is null and (${pid}::uuid is null or h.project_id=${pid}) order by h.created_at desc`;
  const leads=pid?[]:await tx`select lead_id,company_name,revision,kra_pin,entity_type,registration_number,contact_name,email,phone,
   primary_sector,activity_code,expected_year_end,directors,engagement_scope,service_code,proposed_fee,fee_frequency,intake
   from erp_private.leads where client_id=${cid} and deleted_at is null order by converted_at desc`;
  const canSeeRestricted=['PARTNER','MANAGER'].includes(a.category_code);
  const visibleRows=(rows:any[])=>canSeeRestricted?rows:rows.filter(row=>!['owners','kyc','aml','fee'].includes(row.key));
  return {client_id:cid,handoffs:handoffs.map((h:any)=>({...h,confirmed_details:{...h.confirmed_details,rows:visibleRows(h.confirmed_details.rows)}})),
   leads:leads.map((lead:any)=>({lead_id:lead.lead_id,company_name:lead.company_name,revision:lead.revision,rows:visibleRows(intakeChecklist(lead))}))};
 }
 leader(a);
 if(p.action==='lead_archive'){
  const id=uuid(p.lead_id);
  const lead=one(await tx`select client_id,stage from erp_private.leads where lead_id=${id} and deleted_at is null for update`);
  if(lead.stage!=='Converted'||!lead.client_id)fail(400,'Link the lead to a client before archiving it.');
  one(await tx`select client_id from erp_private.clients where client_id=${lead.client_id} and deleted_at is null and erp_private.client_allowed(client_id)`);
  await tx`insert into erp_private.lead_archives(lead_id,archived_by) values(${id},${a.staff_id}) on conflict(lead_id) do nothing`;
  return one(await tx`select lead_id,archived_at from erp_private.lead_archives where lead_id=${id}`);
 }
 const confirm=p.action==='lead_promotion_confirm',id=uuid(p.lead_id);
 const lead=one(confirm
  ?await tx`select * from erp_private.leads where lead_id=${id} and deleted_at is null for update`
  :await tx`select * from erp_private.leads where lead_id=${id} and deleted_at is null`);
 if(String(lead.revision)!==revision(p.revision))fail(409,'This lead changed. Refresh the promotion preview.');
 const rows=intakeChecklist(lead);
 if(!lead.client_id){
  if(confirm)fail(400,'Prepare or link the client profile first.');
  return {rows,projects:[],checks:[{label:'Client profile linked',ok:false},...leadQualificationChecks(lead)]};
 }
 const cid=lead.client_id;
 one(confirm
  ?await tx`select client_id from erp_private.clients where client_id=${cid} and deleted_at is null and erp_private.client_allowed(client_id) for update`
  :await tx`select client_id from erp_private.clients where client_id=${cid} and deleted_at is null and erp_private.client_allowed(client_id)`);
 const [existing]=await tx`select handoff_id,project_id from erp_private.lead_intake_handoffs where lead_id=${id}`;
 if(existing){
  if(confirm&&p.project_id!==existing.project_id)fail(409,'This lead already has a confirmed handoff.');
  return {handoff:existing};
 }
 const projects=await tx`select project_id,project_name from erp_private.projects
  where client_id=${cid} and handling_firm_id=${lead.firm_id} and service_code=${lead.service_code}
    and status='Draft' and deleted_at is null order by project_name,project_id`;
 const pid=p.project_id?uuid(p.project_id):null;
 if(pid&&!projects.some((item:any)=>item.project_id===pid))fail(400,'Choose a draft for this client, service and handling firm.');
 if(confirm&&!pid)fail(400,'Choose the draft project before confirming.');
 if(confirm)one(await tx`select project_id from erp_private.projects where project_id=${pid} and client_id=${cid}
   and handling_firm_id=${lead.firm_id} and service_code=${lead.service_code} and status='Draft' and deleted_at is null for update`);
 const [schedule]=pid?await tx`select starts_on::text,ends_on::text,version from erp_private.project_schedules where project_id=${pid} and deleted_at is null`:[];
 const [{state,as_of}]=await tx`select erp_private.acceptance_pack_state(${cid}::uuid) state,(now() at time zone 'Africa/Nairobi')::date::text as_of`;
 const pack=state?.pack;
 const accepted=pack?.status==='Accepted'&&!state.stale&&Array.isArray(pack.snapshot?.services)&&pack.snapshot.services.includes(lead.service_code);
 const physical=await tx`select record_id,reference,expires_on::text from erp_private.client_letter_records
  where client_id=${cid} and superseded_at is null and confirmed_by is not null
   and (expires_on is null or expires_on>=${as_of}::date) and (signed_on is null or signed_on<=${as_of}::date)
  order by signed_on desc nulls last,reference,record_id`;
 const [pdf]=pid?await tx`select d.document_id,d.file_name,e.letter_expires_on::text expires_on
  from erp_private.engagement_controls e join erp_private.documents d on d.document_id=e.signed_letter_id and d.project_id=e.project_id
  where e.project_id=${pid} and e.letter_verified_by is not null and d.deleted_at is null and d.archived_at is null
    and d.is_locked and d.category='Signed Engagement Letters' and d.mime_type='application/pdf'
    and (e.letter_expires_on is null or e.letter_expires_on>=${as_of}::date)`:[];
 const letters=[...physical.map((r:any)=>({id:r.record_id,label:r.reference,kind:'Physical reference',expires_on:r.expires_on})),
  ...(pdf?[{id:pdf.document_id,label:pdf.file_name,kind:'Verified project PDF',expires_on:pdf.expires_on}]:[])];
 const letter=p.letter_id?letters.find(r=>r.id===p.letter_id):null;
 const checks=[
  {label:'Linked draft project for this service',ok:!!pid},
  {label:'Current acceptance includes the service',ok:!!accepted},
  {label:'Draft has a start and end date',ok:!!(schedule?.starts_on&&schedule?.ends_on)},
  {label:'Engagement scope recorded in the checklist',ok:!!lead.engagement_scope},
  {label:'Current confirmed signed letter on file',ok:letters.length>0},
 ];
 const version=JSON.stringify({id,revision:String(lead.revision),pid,pack:pack?.pack_id,schedule,letters});
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(version))),b=>b.toString(16).padStart(2,'0')).join('');
 if(!confirm)return {client_id:cid,rows,checks,projects,letters,schedule,preview_token:hash};
 if(p.preview_token!==hash)fail(409,'Acceptance, dates or the letter changed. Reopen the promotion preview.');
 if(checks.some(c=>!c.ok)||!letter)fail(400,'Complete the checks and select the confirmed signed letter.');
 if(letter.expires_on&&letter.expires_on<schedule.ends_on)fail(400,'The selected letter expires before the project ends.');
 if(p.letter_covers_scope!==true)fail(400,'Confirm the signed letter covers this service, scope and dates.');
 const confirmed=confirmedIntake(rows,p.references);
 if(!confirmed)fail(400,'Supply a supporting reference for the scope and each detail you confirm.');
 const saved=one(await tx`insert into erp_private.lead_intake_handoffs(
  lead_id,client_id,project_id,acceptance_pack_id,letter_record_id,letter_document_id,confirmed_details,confirmed_by
 ) values(
  ${id},${cid},${pid},${pack.pack_id},${letter.kind==='Physical reference'?letter.id:null},${letter.kind==='Verified project PDF'?letter.id:null},
  ${tx.json({rows:confirmed,starts_on:schedule.starts_on,ends_on:schedule.ends_on,letter_reference:letter.label})},${a.staff_id}
 ) returning handoff_id,project_id`);
 const identity=confirmed.find(row=>row.key==='identity');
 if(identity&&lead.registration_number)await tx`insert into erp_private.client_field_facts(
   client_id,field_key,value,source_kind,source_reference,recorded_by
  ) values(${cid},'registration_number',${lead.registration_number},'Prior record',${identity.reference},${a.staff_id})
  on conflict (client_id,field_key) where status in ('Recorded','Verified') do nothing`;
 const contact=confirmed.find(row=>row.key==='contacts');
 if(run&&contact&&(lead.email||lead.phone)){
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
  await linkLeadContact(tx,a,lead,cid,async()=>(await run({action:'contact_save',client_id:cid,full_name:lead.contact_name,email_address:lead.email,phone_number:lead.phone,verified_on:day,verified_source:`Lead handoff: ${contact.reference}`.slice(0,300)}))?.contact_id||null);
 }
 return {handoff:saved};
}
