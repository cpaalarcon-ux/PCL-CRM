import {fail,text,uuid} from './validation.mjs';
import {checkBulkFile,MAX_BULK_BYTES} from './bulk-file-rules.mjs';

export const attachmentLimit=8;
const maxBytes=10*1024*1024;
// Voice notes: recorded in the browser as WebM/Opus (Chrome, Firefox, Edge), Ogg, or MP4/M4A (Safari).
// The signature is checked, so a renamed file is refused. Other ERP uploads do not accept audio.
const audioTypes=new Set(['webm','ogg','m4a']);
export const EXPIRY_DAYS=30;
export function audioType(name:string,bytes:Uint8Array){
 const ext=name.toLowerCase().split('.').pop()||'';
 if(bytes.length<5||bytes.length>maxBytes)fail(400,'A voice note must be up to 10 MB.');
 if(ext==='webm'&&bytes[0]===0x1a&&bytes[1]===0x45&&bytes[2]===0xdf&&bytes[3]===0xa3)return 'audio/webm';
 if(ext==='ogg'&&new TextDecoder().decode(bytes.slice(0,4))==='OggS')return 'audio/ogg';
 if(ext==='m4a'&&bytes.length>=12&&new TextDecoder().decode(bytes.slice(4,8))==='ftyp')return 'audio/mp4';
 fail(400,'This voice note could not be read. Record it again.');
}
const objectKey=(row:any)=>`messenger/${row.channel_id}/${row.author_id}/${row.attachment_id}`;

export async function lockAttachment(tx:any,id:string){
 await tx`select pg_advisory_xact_lock(hashtextextended(${'discussion-attachment:'+id},0))`;
}

export async function readAttachmentUpload(form:FormData){
 const file=form.get('file');
 if(!(file instanceof File)||file.size<5||file.size>MAX_BULK_BYTES)fail(400,'Choose a file up to 25 MB.');
 const name=text(file.name,180).replace(/[\x00-\x1f/\\]/g,'_');
 const ext=name.toLowerCase().split('.').pop()||'';
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(audioTypes.has(ext))return {channel_id:uuid(form.get('channel_id')),attachment_id:uuid(form.get('attachment_id')),file_name:name,mime_type:audioType(name,bytes),size_bytes:bytes.length,bytes};
 let checked;try{checked=checkBulkFile(name,bytes);}catch(e:any){fail(400,e.message);}
 return {channel_id:uuid(form.get('channel_id')),attachment_id:uuid(form.get('attachment_id')),file_name:name,mime_type:checked.mime,size_bytes:bytes.length,bytes};
}

export async function storeAttachment(tx:any,a:any,file:any,digest:string,storage:any){
 const channel=(await tx`select channel_id from erp_private.discussion_channels where channel_id=${file.channel_id}::uuid`)[0];
 if(!channel)fail(403,'This conversation is unavailable.');
 await lockAttachment(tx,file.attachment_id);
 const old=(await tx`select * from erp_private.discussion_attachments where attachment_id=${file.attachment_id}::uuid`)[0];
 if(old){
  if(old.author_id!==a.staff_id||old.channel_id!==file.channel_id||old.file_name!==file.file_name||old.sha256!==digest)fail(409,'This upload reference is already in use.');
  return {attachment_id:old.attachment_id};
 }
 // A retry uses the same private object path even if the original response was lost.
 const key=objectKey({...file,author_id:a.staff_id});
 await tx`insert into erp_private.discussion_attachments(attachment_id,channel_id,author_id,file_name,mime_type,size_bytes,sha256)
  values(${file.attachment_id},${file.channel_id},${a.staff_id},${file.file_name},${file.mime_type},${file.size_bytes},${digest})`;
 const result=await storage.upload(key,file.bytes,{contentType:file.mime_type,upsert:true});
 if(result.error)fail(502,'The attachment could not be stored. Retry the upload.');
 return {attachment_id:file.attachment_id};
}

export async function downloadAttachment(tx:any,p:any,storage:any){
 const row=(await tx`select * from erp_private.discussion_attachments where attachment_id=${uuid(p.attachment_id)}::uuid and message_id is not null`)[0];
 if(!row)fail(403,'This attachment is unavailable to your account.');
 if(row.removed_at)fail(410,'This file was deleted after its 30 days. The message stays.');
 const result=await storage.download(objectKey(row));
 if(result.error||!result.data)fail(404,'The attachment is unavailable.');
 return {blob:result.data,name:row.file_name,mime:row.mime_type};
}

export async function discardAttachment(tx:any,a:any,p:any,storage:any){
 const id=uuid(p.attachment_id);
 await lockAttachment(tx,id);
 const row=(await tx`select * from erp_private.discussion_attachments where attachment_id=${id}::uuid and author_id=${a.staff_id} and message_id is null`)[0];
 if(!row)return {ok:true};
 const result=await storage.remove([objectKey(row)]);
 if(result.error)fail(502,'The attachment could not be removed. Try again.');
 await tx`delete from erp_private.discussion_attachments where attachment_id=${id}::uuid`;
 return {ok:true};
}

// Warnings and expiry. Anyone who opens Messenger can run this; it only acts on files whose time is up. Records stay; only the stored copy goes.
export async function sweepAttachments(tx:any,storage:any){
 const warned=Number((await tx`select erp_private.attachment_expiry_sweep() n`)[0].n);
 const due=await tx`select attachment_id,channel_id,author_id from erp_private.attachment_removals_due(25)`;
 let removed=0,failed=0;
 for(const f of due){
  const r=await storage.remove([objectKey(f)]);
  if(r.error){failed++;continue;}
  await tx`select erp_private.attachment_removal_done(${f.attachment_id}::uuid)`;removed++;
 }
 return {warned,removed,failed};
}
export async function extendAttachment(tx:any,p:any){
 const r=(await tx`select erp_private.attachment_extend(${uuid(p.attachment_id)}::uuid) at`)[0];
 return {expires_at:r.at,message:'Extended by 30 days. A file can be extended once.'};
}
// Keep a file: copy the stored file into the client's documents, then mark the chat file as kept. The sender chooses the client and a folder.
export async function keepAttachment(tx:any,a:any,p:any,storage:any,sha:(b:Uint8Array)=>Promise<string>){
 const id=uuid(p.attachment_id),client=uuid(p.client_id),category=String(p.category||'Correspondence');
 if(!['Correspondence','Working Papers','Tax Returns','PBC Documents'].includes(category))fail(400,'Choose Correspondence, Working Papers, Tax Returns or PBC Documents.');
 await lockAttachment(tx,id);
 const row=(await tx`select * from erp_private.discussion_attachments where attachment_id=${id}::uuid and author_id=${a.staff_id} and message_id is not null and removed_at is null and moved_document_id is null`)[0];
 if(!row)fail(409,'This file cannot be moved. It may already be kept or deleted.');
 const link=(await tx`select handling_firm_id from erp_private.client_firm_links where client_id=${client}::uuid order by handling_firm_id limit 1`)[0];
 if(!link)fail(403,'This client is unavailable to your account.');
 const got=await storage.download(objectKey(row));if(got.error||!got.data)fail(404,'The file is unavailable.');
 const bytes=new Uint8Array(await got.data.arrayBuffer()),digest=await sha(bytes);
 const doc=crypto.randomUUID(),ext=(row.file_name.toLowerCase().split('.').pop()||'bin').replace(/[^a-z0-9]/g,'').slice(0,8)||'bin',key=`clients/${client}/firms/${link.handling_firm_id}/${doc}.${ext}`;
 await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by)
  values(${doc},${client},${link.handling_firm_id},${category},${row.file_name},${key},${bytes.length},${digest},${row.mime_type},${a.staff_id})`;
 const up=await storage.upload(key,bytes,{contentType:row.mime_type,upsert:false});
 if(up.error)fail(502,'The file could not be copied to the client documents. Nothing was changed.');
 try{await tx`select erp_private.attachment_keep_mark(${id}::uuid,${doc}::uuid)`;}catch(e){await storage.remove([key]);throw e;}
 return {document_id:doc,message:'Moved to the client documents. It is no longer deleted after 30 days.'};
}
