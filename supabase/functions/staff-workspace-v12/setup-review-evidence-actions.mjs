import {fail,uuid} from './validation.mjs';
import {batchRef,evidenceBatch,sameEvidenceRow} from './setup-review-evidence-rules.mjs';
import {SECTIONS} from './setup-review-rules.mjs';

const ACTIONS=['client_setup_evidence_list','client_setup_evidence_candidates','client_setup_evidence_preview','client_setup_evidence_record'];

// Only record evidence of existing actions. The setup sections and event history
// are never changed, even when the evidence register records an exception.
export async function setupReviewEvidenceAction(tx,a,p){
 if(!ACTIONS.includes(p.action))return undefined;
 if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'Only a Manager or Partner can access onboarding approval evidence.');
 if(p.action==='client_setup_evidence_list'){
  const cid=p.client_id?uuid(p.client_id):null,ref=p.batch_ref?batchRef(p.batch_ref):null;
  if(cid&&!(await tx`select 1 from erp_private.clients where client_id=${cid} and deleted_at is null`).length)fail(403,'This client is unavailable to your account.');
  const rows=await tx`select x.entry_id,x.batch_ref,x.review_date::text review_date,x.source_ref,x.section_id,x.event_id,x.client_id,x.section_code,x.outcome,x.basis,x.note,x.snapshot,x.recorded_at,erp_private.staff_name(x.recorded_by) recorded_by_name
    from erp_private.client_setup_review_evidence x where (${cid}::uuid is null or x.client_id=${cid}::uuid) and (${ref}::text is null or x.batch_ref=${ref})
    order by x.recorded_at desc,x.entry_id desc limit 201`;
  return {rows:rows.slice(0,200),more:rows.length>200};
 }
 if(p.action==='client_setup_evidence_candidates'){
  const cid=uuid(p.client_id),client=(await tx`select client_id,company_name from erp_private.clients where client_id=${cid} and deleted_at is null`)[0];
  if(!client)fail(403,'This client is unavailable to your account.');
  const rows=await tx`select s.section_id,s.section_code,s.status,s.revision::text expected_revision,s.content_digest,s.approved_digest,s.reviewed_by,
   erp_private.client_setup_section_digest(s.client_id,s.section_code) expected_section_digest,e.event_id,e.action,e.actor_id,e.occurred_at
   from erp_private.client_setup_sections s join lateral (select event_id,action,actor_id,occurred_at from erp_private.client_setup_section_events where section_id=s.section_id order by occurred_at desc,event_id desc limit 1) e on true
   where s.client_id=${cid} and s.status in('Approved','Pending Review') order by s.section_code`;
  const candidates=rows.flatMap((r)=>{
   const outcome=r.status==='Approved'&&r.action==='Approved'&&r.approved_digest===r.expected_section_digest&&(r.actor_id===a.staff_id||a.category_code==='PARTNER')?'approval_documented':
    r.status==='Pending Review'&&r.action==='Submitted'?(r.content_digest===r.expected_section_digest?'held':'edited_excluded'):null;
   return outcome?[{section_id:r.section_id,event_id:r.event_id,section_code:r.section_code,label:SECTIONS.find((s)=>s.code===r.section_code)?.label||r.section_code,expected_revision:r.expected_revision,expected_section_digest:r.expected_section_digest,outcome,event_at:r.occurred_at}]:[];
  });
  const kyc=(await tx`select revision::text revision,verified_at,review_due,risk_rating,erp_private.staff_name(verified_by) verified_by_name from erp_private.client_compliance where client_id=${cid} and deleted_at is null`)[0]||null;
  const evidence=await tx`select evidence_id,revision::text revision,document_type,evidence_form,document_reference,evidence_date,expires_on,copy_type,physical_location,erp_private.staff_name(sighted_by) sighted_by_name,sighted_at,online_source,online_reference,document_id from erp_private.client_kyc_evidence where client_id=${cid} and deleted_at is null order by document_type,evidence_date,evidence_id`;
  return {client,candidates,kyc,evidence};
 }
 const batch=evidenceBatch(p.batch);
 if(p.action==='client_setup_evidence_record'&&p.confirmed!==true)fail(400,'Preview and confirm the exact evidence register before recording it.');
 // Idempotent retries must match the original request byte-for-content, not merely the batch name.
 const old=await tx`select entry_id,section_id,review_date::text review_date,source_ref,request_row,snapshot from erp_private.client_setup_review_evidence where batch_ref=${batch.batch_ref}`;
 if(old.some((r)=>r.review_date!==batch.review_date||r.source_ref!==batch.source_ref))fail(409,'This batch reference already identifies a different working paper or review date.');
 const by=new Map(old.map((r)=>[r.section_id,r]));
 const duplicates=[],fresh=[];
 for(const row of batch.rows){
  const prev=by.get(row.section_id);
  if(!prev){fresh.push(row);continue;}
  if(!sameEvidenceRow(prev.request_row,row))fail(409,'An existing entry has different evidence. Preserve it and use a new addendum batch.');
  duplicates.push({section_id:row.section_id,entry_id:prev.entry_id,outcome:row.outcome,snapshot:prev.snapshot,already_recorded:true});
 }
 if(p.action==='client_setup_evidence_preview'){
  // Dry run: the database checks actual IDs, revision, digest, role and client scope.
  const rows=fresh.length?await tx`select erp_private.setup_review_evidence_snapshot(x.row,${batch.review_date}::date) snapshot,x.row->>'section_id' section_id,x.row->>'outcome' outcome from jsonb_array_elements(${tx.json(fresh)}::jsonb) x(row)`:[];
  return {preview:true,batch_ref:batch.batch_ref,rows:[...rows,...duplicates],new_count:fresh.length,existing_count:duplicates.length};
 }
 // One statement within the existing scoped transaction; the insert trigger repeats
 // every validation and constructs the canonical snapshot. Do not silently skip conflicts.
 const added=fresh.length?await tx`insert into erp_private.client_setup_review_evidence(batch_ref,review_date,source_ref,request_row)
  select ${batch.batch_ref},${batch.review_date}::date,${batch.source_ref},x.row from jsonb_array_elements(${tx.json(fresh)}::jsonb) x(row)
  returning entry_id,section_id,outcome,snapshot`:[];
 return {recorded:true,batch_ref:batch.batch_ref,rows:[...added,...duplicates],new_count:added.length,existing_count:duplicates.length};
}
