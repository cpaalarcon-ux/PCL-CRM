import {fail,fileType} from './validation.mjs';
import {readWorkbookSheet} from './workbook-reader.mjs';
import {checkWorkbookZip} from './workspace-rules.mjs';
import {today} from './suite-actions.ts';
import {addEvidence,kycRules,kycSnapshot,kycChanged} from './engagement-actions.ts';
import {attempt} from './owner-batch-actions.ts';
import {checkEvidenceRows,headKey,COLUMNS,MAX_EVIDENCE_ROWS} from './kyc-evidence-batch-rules.mjs';
// KYC evidence from the "KYC Evidence" sheet of the client workbook. A Manager or Partner uploads it.
// Physical and online evidence is recorded by a Manager or Partner only (a proposer can only propose an uploaded file), so this loader is for them too.
// Every row is checked first and one error stops the whole file. "preview" saves nothing and shows what would be recorded per client; "load" records it.
// The colleague who sighted or checked each document is named on the sheet and must be an active member of staff; the Manager or Partner who loads the file is recorded
// as the person who recorded it, so the person who looked and the person who recorded are both on the record. A client must already have its KYC profile saved.
// A document already on the client's file (same type, form and reference) is left alone. Nothing here verifies the KYC file: verification stays a separate step.
// A request has a limited amount of processing time, so documents are recorded in groups of whole clients (about this many documents).
// The caller sends the same file again until nothing remains; documents already on file are skipped each time. A group is saved all together or not at all.
export const EVIDENCE_GROUP=100;
export async function kycEvidenceBatchStage(tx:any,a:any,f:FormData){
 if(!['MANAGER','PARTNER'].includes(a.category_code))fail(403,'Only a Manager or Partner can record KYC evidence.');
 const mode=String(f.get('mode')||'preview');if(!['preview','load'].includes(mode))fail(400,'Choose preview or load.');
 const file=f.get('file');if(!(file instanceof File))fail(400,'Choose an Excel workbook.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(fileType(file.name,bytes)!=='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')fail(400,'Use an XLSX workbook.');checkWorkbookZip(bytes);
 const names=(await readWorkbookSheet(bytes,null)).sheets.map((s:any)=>String(s.name));
 if(!names.includes('KYC Evidence'))fail(400,'The workbook needs a sheet named “KYC Evidence”.');
 const sheet=(await readWorkbookSheet(bytes,'KYC Evidence')).sheet;
 const val=(c:any)=>{const v=c.value;return v&&typeof v==='object'&&!(v instanceof Date)&&'formula' in v?(v as any).result??'':v&&typeof v==='object'&&!(v instanceof Date)&&'richText' in v?(v as any).richText.map((t:any)=>t.text).join(''):v;};
 let headRow=0;for(let r=1;r<=Math.min(sheet.rowCount,15)&&!headRow;r++)if(headKey(val(sheet.getRow(r).getCell(1)))==='client_name')headRow=r;
 if(!headRow)fail(400,'The KYC Evidence sheet needs its heading row (the first heading is “Client name”).');
 const heads=Array.from({length:sheet.columnCount},(_,i)=>headKey(val(sheet.getRow(headRow).getCell(i+1))));
 for(const h of ['client_name','document_type','form'])if(!heads.includes(h))fail(400,`The KYC Evidence sheet needs a column named ${h.replaceAll('_',' ')}.`);
 const rows:any[]=[];
 for(let r=headRow+1;r<=sheet.rowCount&&rows.length<=MAX_EVIDENCE_ROWS;r++){
  const raw=heads.map((_,i)=>val(sheet.getRow(r).getCell(i+1)));if(raw.every(v=>v==null||String(v).trim()===''))continue;
  const values:any={};heads.forEach((h,i)=>{if(COLUMNS.includes(h))values[h]=raw[i];});rows.push({row:r,values});
 }
 const rules=await kycRules(tx),staff=await tx`select staff_id,full_name from erp_private.active_staff_names()`;
 const chk=checkEvidenceRows(rows,{rules,staff,today:today()}),errors:any[]=[...chk.errors],notices:any[]=[...chk.notices];
 const failed=(message:string)=>({status:'VALIDATION_FAILED',message,errors,notices,checked:chk.records.length});
 if(errors.length)return failed('Nothing was recorded. Fix these rows in the workbook and upload it again.');
 // Every client must be on file, visible to this person and named once. A PIN on the sheet must agree with the client.
 const clients=await tx`select c.client_id,c.company_name,c.kra_pin,(select count(*) from erp_private.client_compliance k where k.client_id=c.client_id)::int has_kyc from erp_private.clients c where c.deleted_at is null`;
 const byName=new Map<string,any[]>();for(const c of clients){const k=String(c.company_name).trim().replace(/\s+/g,' ').toLowerCase();byName.set(k,[...(byName.get(k)||[]),c]);}
 const given=String(f.get('batch_ref')||''),ref=/^KE-\d{8}-[A-Z0-9]{4}$/.test(given)?given:'KE-'+new Date().toISOString().slice(0,10).replaceAll('-','')+'-'+crypto.randomUUID().replace(/[^a-z0-9]/gi,'').slice(0,4).toUpperCase();
 // One query for what is already on file, instead of two queries for every row.
 const onFile=await tx`select client_id,document_type,evidence_form,lower(btrim(coalesce(document_reference,online_reference,''))) k1,lower(btrim(coalesce(online_reference,''))) k2 from erp_private.client_kyc_evidence where deleted_at is null`;
 const have=new Set<string>();for(const x of onFile){have.add(`${x.client_id}|${x.document_type}|${x.evidence_form}|${x.k1}`);if(x.evidence_form==='online')have.add(`${x.client_id}|${x.document_type}|online-ref|${x.k2}`);}
 const jobs:any[]=[],skipped:any[]=[];
 for(const r of chk.records){
  const m=byName.get(r.client_name.toLowerCase())||[];
  if(m.length!==1){errors.push({row:r.row,column:'KYC Evidence · Client name',issue:m.length?`${r.client_name} matches ${m.length} clients. Correct the client names first.`:`${r.client_name} is not a client you can open. Check the name against the Clients tab.`,suggestion:null});continue;}
  const c=m[0];
  if(r.pin&&c.kra_pin&&r.pin!==String(c.kra_pin).toUpperCase()){errors.push({row:r.row,column:'KYC Evidence · KRA PIN',issue:`${r.pin} does not match the PIN on file for ${c.company_name}.`,suggestion:'Check the client name and PIN on the sheet.'});continue;}
  if(!c.has_kyc){errors.push({row:r.row,column:'KYC Evidence · Client name',issue:`${c.company_name} has no KYC profile yet. Save the client’s KYC profile first, then record its evidence.`,suggestion:null});continue;}
  const dupKey=`${c.client_id}|${r.document_type}|${r.evidence_form}|${String(r.document_reference||r.online_reference||'').trim().toLowerCase()}`,dupOnlineKey=`${c.client_id}|${r.document_type}|online-ref|${String(r.online_reference||'').trim().toLowerCase()}`;
  const dup=have.has(dupKey),dupOnline=r.evidence_form==='online'&&have.has(dupOnlineKey);
  if(dup||dupOnline){skipped.push({row:r.row,client:c.company_name,document:r.label,reason:'Already recorded on this client’s KYC file.'});continue;}
  jobs.push({r,c,input:{document_type:r.document_type,evidence_form:r.evidence_form,document_reference:r.document_reference||null,evidence_date:r.evidence_date,expires_on:r.expires_on,physical_location:r.physical_location,copy_type:r.copy_type,online_source:r.online_source,online_reference:r.online_reference},extra:{by:r.by,on:r.on}});
 }
 if(errors.length)return failed('Nothing was recorded. Fix these rows and upload the workbook again.');
 const perClient=new Map<string,any>();
 for(const j of jobs){const e=perClient.get(j.c.client_id)||{client:j.c.company_name,documents:[]};e.documents.push({row:j.r.row,document:j.r.label,form:j.r.evidence_form,reference:j.r.document_reference||j.r.online_reference,date:j.r.evidence_date});perClient.set(j.c.client_id,e);}
 const summaryOf=(m:Map<string,any>)=>[...m.values()].sort((x,y)=>x.client.localeCompare(y.client));
 // Whole clients, in the order they first appear, up to about EVIDENCE_GROUP documents (always at least one client).
 const docLimit=Math.min(EVIDENCE_GROUP,Math.max(1,Math.floor(Number(f.get('limit'))||EVIDENCE_GROUP))),groupIds:string[]=[];let groupDocs=0;
 for(const [cid,e] of perClient){if(groupIds.length&&groupDocs+e.documents.length>docLimit)break;groupIds.push(cid);groupDocs+=e.documents.length;}
 const inGroup=new Set(groupIds),groupMap=new Map<string,any>(groupIds.map(id=>[id,perClient.get(id)])),remaining=jobs.length-groupDocs;
 if(mode==='preview'){
  // The rules above were checked for every row. The save itself is tried, without keeping it, on the first group only.
  for(const j of jobs.filter(j=>inGroup.has(j.c.client_id))){const res=await attempt(tx,false,t=>addEvidence(t,a,j.c.client_id,j.input,rules,j.extra));if(!res.ok)errors.push({row:j.r.row,column:'KYC Evidence',issue:`${j.c.company_name} · ${j.r.label}: ${res.reason}`,suggestion:null});}
  if(errors.length)return failed('Nothing was recorded. These rows cannot be recorded as they are.');
  const summary=summaryOf(perClient);
  return {status:'PREVIEW',batch_ref:null,recorded:0,would_record:jobs.length,remaining:jobs.length,group_size:EVIDENCE_GROUP,clients:summary,skipped_existing:skipped,notices,checked:chk.records.length,
   message:jobs.length?`${jobs.length} document${jobs.length===1?'':'s'} for ${summary.length} client${summary.length===1?'':'s'} are ready to record. Nothing has been saved yet.`+(jobs.length>EVIDENCE_GROUP?` They are recorded in groups of about ${EVIDENCE_GROUP} documents; the rest are checked as each group is saved.`:''):'Nothing new to record: every document in the workbook is already on the client files.'};
 }
 let recorded=0,failedJob:any=null;
 const res=await attempt(tx,true,async(t:any)=>{
  for(const cid of groupIds){
   const mine=jobs.filter(j=>j.c.client_id===cid),before=await kycSnapshot(t,cid),covered:string[]=[];
   for(const j of mine){try{const row=await addEvidence(t,a,cid,j.input,rules,j.extra);covered.push(...(row.covered_items||[]));recorded++;}catch(e){failedJob=j;throw e;}}
   await kycChanged(t,a,cid,before,[...new Set(covered)],`Evidence loaded from workbook, batch ${ref}`);
  }
 });
 if(!res.ok){errors.push({row:failedJob?.r.row??0,column:'KYC Evidence',issue:`${failedJob?.c.company_name||'A client'}${failedJob?` · ${failedJob.r.label}`:''}: ${res.reason}`,suggestion:null});return failed('This group was not recorded and nothing from it was saved. Fix the row and load the workbook again; documents already recorded are skipped.');}
 if(recorded)await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'kyc_evidence_batches','KYC_EVIDENCE_BATCH_LOADED',${crypto.randomUUID()},${tx.json({batch_ref:ref,file_name:String(file.name).slice(0,200),recorded,remaining,clients:groupIds.length,skipped_existing:skipped.length})})`;
 const summary=summaryOf(groupMap);
 return {status:'LOADED',batch_ref:recorded?ref:null,recorded,would_record:0,remaining,clients:summary,skipped_existing:skipped,notices,checked:chk.records.length,
  message:recorded?`${recorded} document${recorded===1?'':'s'} recorded for ${summary.length} client${summary.length===1?'':'s'} under ${ref}.`+(remaining?` ${remaining} more to record.`:' The KYC files still need verifying in the normal way.'):'Nothing new to record: every document in the workbook is already on the client files.'};
}
