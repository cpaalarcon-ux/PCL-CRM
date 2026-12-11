// Lead documents (Partner decisions of 29 Nov 2026): attach-only identity documents on a lead, copied (never moved) into the
// client's Permanent File when the lead is linked to a client. Nothing is read from the files automatically.
import {fail,text,uuid,choice,fileType,documentObjectKey} from './validation.mjs';
import {one} from './suite-actions.ts';
import {clientFilingPrefix} from './engagement-setup-rules.mjs';

export const LEAD_DOCUMENT_TYPES=['CR12','Certificate of incorporation or registration','KRA PIN certificate','Business permit','Partnership deed','Other'];
const EXTENSIONS:Record<string,string>={'application/pdf':'pdf','image/png':'png','image/jpeg':'jpg'};
const editors=['PARTNER','MANAGER','SUPERVISOR'];

// Multipart upload. sha: the SHA-256 helper; storage: the private bucket.
export async function leadDocumentUpload(tx:any,a:any,form:FormData,storage:any,sha:(b:Uint8Array)=>Promise<string>,stored:string[]=[]){
 if(!editors.includes(a.category_code))fail(403,'A Supervisor, Manager or Partner adds documents to a lead.');
 const file=form.get('file');if(!(file instanceof File))fail(400,'Choose the document to attach.');
 const bytes=new Uint8Array(await file.arrayBuffer()),name=text(file.name,180).replace(/[\x00-\x1f/\\]/g,'_'),mime=fileType(name,bytes);
 if(!EXTENSIONS[mime])fail(400,'Attach a PDF, PNG or JPEG copy of the document.');
 const lid=uuid(form.get('lead_id')),type=choice(form.get('document_type'),LEAD_DOCUMENT_TYPES);
 const description=text(String(form.get('description')||''),200,false);
 if(type==='Other'&&description.length<3)fail(400,'Describe the document in at least 3 characters.');
 const lead=one(await tx`select lead_id,client_id,stage from erp_private.leads where lead_id=${lid} and deleted_at is null`);
 if(lead.client_id||lead.stage==='Converted')fail(409,'This lead is linked to a client. Add further documents in the client file.');
 const digest=await sha(bytes);
 const [same]=await tx`select lead_document_id from erp_private.lead_documents where lead_id=${lid} and sha256=${digest} and removed_at is null`;
 if(same)return {ok:true,lead_document_id:same.lead_document_id,already_uploaded:true};
 const id=crypto.randomUUID(),key=`leads/${lid}/${id}.${EXTENSIONS[mime]}`;
 await tx`insert into erp_private.lead_documents(lead_document_id,lead_id,document_type,description,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by)
  values(${id},${lid},${type},${description},${name},${key},${bytes.length},${digest},${mime},${a.staff_id})`;
 const result=await storage.upload(key,bytes,{contentType:mime,upsert:false});
 if(result.error)fail(502,'The document could not be stored. Nothing was saved. Try again.');
 stored.push(key);
 return {ok:true,lead_document_id:id};
}

export async function leadDocumentAction(tx:any,a:any,p:any){
 if(p.action==='lead_documents_read'){
  const lid=uuid(p.lead_id);
  one(await tx`select lead_id from erp_private.leads where lead_id=${lid} and deleted_at is null`);
  const rows=await tx`select d.lead_document_id,d.document_type,d.description,d.file_name,d.file_size_bytes,d.mime_type,d.uploaded_at,s.full_name uploaded_by_name,
    d.removed_at,d.remove_reason,(select count(*)::int from erp_private.lead_document_copies c where c.lead_document_id=d.lead_document_id) copies
   from erp_private.lead_documents d left join erp_private.staff_members s on s.staff_id=d.uploaded_by
   where d.lead_id=${lid} order by d.removed_at nulls first,d.uploaded_at`;
  return {lead_id:lid,documents:rows,types:LEAD_DOCUMENT_TYPES};
 }
 if(p.action==='lead_document_remove'){
  if(!editors.includes(a.category_code))fail(403,'A Supervisor, Manager or Partner removes lead documents.');
  const id=uuid(p.lead_document_id),reason=text(p.reason,500);
  if(reason.length<5)fail(400,'Give a reason of at least 5 characters.');
  const doc=one(await tx`select d.lead_document_id,d.removed_at,l.client_id from erp_private.lead_documents d join erp_private.leads l using(lead_id)
   where d.lead_document_id=${id}`);
  if(doc.client_id)fail(409,'This lead is linked to a client. Its documents are kept as they were copied.');
  if(doc.removed_at)return {lead_document_id:id,removed_at:doc.removed_at};
  return one(await tx`update erp_private.lead_documents set removed_at=now(),removed_by=${a.staff_id},remove_reason=${reason}
   where lead_document_id=${id} returning lead_document_id,removed_at`);
 }
 return undefined;
}

export async function leadDocumentFile(tx:any,p:any){
 return one(await tx`select object_key,file_name from erp_private.lead_documents where lead_document_id=${uuid(p.lead_document_id)}`);
}

// Copies each current lead document into the client's Permanent File as a new document with its own stored object.
// Runs inside the conversion transaction after the lead is linked. If one copy fails, the copies already made are removed and the
// conversion is rolled back.
export async function copyLeadDocuments(tx:any,a:any,lead:any,cid:string,storage:any){
 if(!storage)return 0;
 const docs=await tx`select d.* from erp_private.lead_documents d where d.lead_id=${lead.lead_id} and d.removed_at is null
  and not exists(select 1 from erp_private.lead_document_copies c where c.lead_document_id=d.lead_document_id and c.client_id=${cid})
  order by d.uploaded_at`;
 if(!docs.length)return 0;
 const client=one(await tx`select company_name from erp_private.clients where client_id=${cid}`);
 const prefix=clientFilingPrefix('Permanent File',client.company_name,cid);
 const copied:string[]=[];
 for(const d of docs){
  const doc=crypto.randomUUID(),key=documentObjectKey(cid,lead.firm_id,doc,d.mime_type,prefix);
  const label=d.document_type==='Other'?d.description:d.document_type;
  await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by)
   values(${doc},${cid},${lead.firm_id},'Permanent File',${d.file_name},${key},${d.file_size_bytes},${d.sha256},${d.mime_type},${a.staff_id})`;
  await tx`insert into erp_private.lead_document_copies(lead_document_id,client_id,document_id,copied_by) values(${d.lead_document_id},${cid},${doc},${a.staff_id})`;
  const result=await storage.copy(d.object_key,key);
  if(result.error){
   if(copied.length)await storage.remove(copied);
   fail(502,`“${label}” could not be copied to the client file. Nothing was converted. Try again.`);
  }
  copied.push(key);
 }
 return docs.length;
}
