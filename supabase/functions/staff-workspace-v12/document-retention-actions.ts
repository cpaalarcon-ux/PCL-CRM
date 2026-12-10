import {fail,uuid,text,date} from './validation.mjs';
// Retention of permanent evidence (KYC, engagement letters, audit files): the 7-year rule lives in the database (20261221010000_document_retention.sql).
// These actions list the files whose keep-until date has passed and record the Partner's decision: keep for longer, or approve release. Release only queues the stored file for removal after 7 days; the record and its history stay.
const ACTIONS=['document_retention_due','document_retention_decide'];
export async function documentRetentionAction(tx:any,a:any,p:any){
 if(!ACTIONS.includes(p.action))return undefined;
 if(a.category_code!=='PARTNER')fail(403,'Only a Partner reviews files at the end of their retention period.');
 if(p.action==='document_retention_due'){
  const rows=await tx`select * from erp_private.documents_retention_due()`;
  return {files:rows.map((r:any)=>({document_id:r.document_id,client_name:r.client_name,category:r.category,file_name:r.file_name,version:r.version,uploaded_at:r.uploaded_at,keep_until:r.keep_until})),count:rows.length};
 }
 const decision=String(p.decision||'');if(!['Keep','Release approved'].includes(decision))fail(400,'Choose Keep or Release approved.');
 const note=text(p.note,500);if(note.trim().length<10)fail(400,'Say why, in at least 10 characters.');
 const keepUntil=decision==='Keep'?date(String(p.keep_until||'')):null;if(decision==='Keep'&&!keepUntil)fail(400,'Choose the date to keep the file until.');
 const r=(await tx`select erp_private.document_retention_decide(${uuid(p.document_id)}::uuid,${decision},${keepUntil}::date,${note}) id`)[0];
 return {review_id:r.id,decision,message:decision==='Keep'?'Kept. The file will come back for review on the new date.':'Release approved. The stored file is removed after 7 days; the record and its history stay.'};
}
