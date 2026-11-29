import {fail,fileType} from './validation.mjs';
import {readWorkbookSheet} from './workbook-reader.mjs';
import {checkWorkbookZip} from './workspace-rules.mjs';
import {today} from './suite-actions.ts';
import {engagementAction} from './engagement-actions.ts';
import {attempt} from './owner-batch-actions.ts';
import {checkProfileRows,profileKey,PROFILE_KEYS,MAX_PROFILE_ROWS,entityFor} from './kyc-profile-batch-rules.mjs';
// KYC profiles from the "Clients" sheet of the client workbook. A Manager or Partner uploads it.
// Each profile is saved by the same KYC save the client screen uses, so every rule on that screen applies: the PEP status is required, a PEP needs a note,
// the entity type follows the client's legal structure, and the client's own details (incorporation date, PIE and audit flags) are carried over unchanged.
// "preview" saves nothing and shows what would be recorded per client; "load" records it. One error stops the whole file.
// Clients are matched on the KRA PIN with the name as a second check. A client that already has a KYC profile is left alone, never overwritten.
// The screening date and the colleague who did the screening are recorded as the PEP screening date and screener; the Manager or Partner who loads the file is recorded as the editor.
// Nothing here verifies a KYC file. A different Manager or Partner verifies it later, a PEP or High-risk client still needs enhanced due diligence approval, and evidence is recorded separately.
// A request has a limited amount of processing time, and each profile goes through the full KYC save. A load therefore records one group at a time:
// the caller sends the same file again until nothing remains, and clients already recorded are skipped each time. A group is saved all together or not at all.
export const PROFILE_GROUP=40;
const norm=(v:any)=>String(v??'').toLowerCase().replace(/[^a-z0-9]/g,'');
const iso=(v:any)=>v?new Date(v).toISOString().slice(0,10):null;
export async function kycProfileBatchStage(tx:any,a:any,f:FormData){
 if(!['MANAGER','PARTNER'].includes(a.category_code))fail(403,'Only a Manager or Partner can record KYC profiles.');
 const mode=String(f.get('mode')||'preview');if(!['preview','load'].includes(mode))fail(400,'Choose preview or load.');
 const file=f.get('file');if(!(file instanceof File))fail(400,'Choose an Excel workbook.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(fileType(file.name,bytes)!=='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')fail(400,'Use an XLSX workbook.');checkWorkbookZip(bytes);
 const names=(await readWorkbookSheet(bytes,null)).sheets.map((s:any)=>String(s.name));
 if(!names.includes('Clients'))fail(400,'The workbook needs a sheet named “Clients”.');
 const sheet=(await readWorkbookSheet(bytes,'Clients')).sheet;
 const val=(c:any)=>{const v=c.value;return v&&typeof v==='object'&&!(v instanceof Date)&&'formula' in v?(v as any).result??'':v&&typeof v==='object'&&!(v instanceof Date)&&'richText' in v?(v as any).richText.map((t:any)=>t.text).join(''):v;};
 let headRow=0;for(let r=1;r<=Math.min(sheet.rowCount,15)&&!headRow;r++){const ks=Array.from({length:sheet.columnCount},(_,i)=>profileKey(val(sheet.getRow(r).getCell(i+1))));if(ks.includes('pin')&&ks.includes('risk'))headRow=r;}
 if(!headRow)fail(400,'The Clients sheet needs its heading row (with “KRA PIN” and “Risk rating”).');
 const heads=Array.from({length:sheet.columnCount},(_,i)=>profileKey(val(sheet.getRow(headRow).getCell(i+1))));
 for(const k of ['pin','name','risk','pep','conflict','date','result','by'])if(!heads.includes(k))fail(400,`The Clients sheet is missing the ${({pin:'KRA PIN',name:'Client name',risk:'Risk rating',pep:'PEP status',conflict:'Conflict and independence review',date:'Screening date',result:'Screening result and source',by:'Prepared by'} as any)[k]} column.`);
 const rows:any[]=[];
 for(let r=headRow+1;r<=sheet.rowCount&&rows.length<=MAX_PROFILE_ROWS;r++){
  const raw=heads.map((_,i)=>val(sheet.getRow(r).getCell(i+1)));if(raw.every(v=>v==null||String(v).trim()===''))continue;
  const values:any={};heads.forEach((h,i)=>{if(h&&PROFILE_KEYS.includes(h))values[h]=raw[i];});rows.push({row:r,values});
 }
 const clients=await tx`select c.client_id,c.company_name,c.kra_pin,c.legal_structure,c.incorporation_date,c.is_pie,c.sme_audit_exempt,c.audit_requested,(select count(*) from erp_private.client_compliance k where k.client_id=c.client_id and k.deleted_at is null)::int has_kyc from erp_private.clients c where c.deleted_at is null`;
 const byPin=new Map<string,any[]>();for(const c of clients){const k=String(c.kra_pin||'').toUpperCase();if(k)byPin.set(k,[...(byPin.get(k)||[]),c]);}
 // A client that already has a KYC profile is set aside before any row is checked, so an unfinished row for such a client cannot hold up the rest of the file.
 const skipped:any[]=[],todo:any[]=[];
 for(const r of rows){const m=byPin.get(String(r.values.pin||'').replace(/\s+/g,'').toUpperCase())||[];if(m.length===1&&m[0].has_kyc)skipped.push({row:r.row,client:m[0].company_name,reason:'Already has a KYC profile. Left unchanged.'});else todo.push(r);}
 if(!todo.length&&skipped.length)return {status:mode==='preview'?'PREVIEW':'LOADED',batch_ref:null,clients:[],skipped_existing:skipped,not_ready:0,notices:[],checked:0,recorded:0,would_record:0,remaining:0,message:'Nothing new to record: every client in the workbook already has a KYC profile.'};
 const staff=await tx`select staff_id,full_name from erp_private.active_staff_names()`;
 const chk=checkProfileRows(todo,{staff,today:today()}),errors:any[]=[...chk.errors],notices:any[]=[...chk.notices];
 const failed=(message:string)=>({status:'VALIDATION_FAILED',message,errors,notices,checked:chk.records.length});
 if(errors.length)return failed('Nothing was recorded. Fix these rows in the workbook and upload it again.');
 const given=String(f.get('batch_ref')||''),ref=/^KP-\d{8}-[A-Z0-9]{4}$/.test(given)?given:'KP-'+new Date().toISOString().slice(0,10).replaceAll('-','')+'-'+crypto.randomUUID().replace(/[^a-z0-9]/gi,'').slice(0,4).toUpperCase();
 const groupSize=Math.min(PROFILE_GROUP,Math.max(1,Math.floor(Number(f.get('limit'))||PROFILE_GROUP)));
 const jobs:any[]=[];
 for(const r of chk.records){
  const m=byPin.get(r.pin)||[];
  if(m.length!==1){errors.push({row:r.row,column:'Clients · KRA PIN',issue:m.length?`${r.pin} belongs to ${m.length} clients. Resolve the duplicate PIN first.`:`${r.pin} is not a client you can open.`,suggestion:null});continue;}
  const c=m[0];
  if(norm(c.company_name)!==norm(r.name)){errors.push({row:r.row,column:'Clients · Client name',issue:`${r.pin} is ${c.company_name} in the ERP, not ${r.name}.`,suggestion:'Check the PIN and the name on the sheet.'});continue;}
  jobs.push({r,c,input:{action:'compliance_save',client_id:c.client_id,entity_type:entityFor(c.legal_structure),risk_rating:r.risk,pep_status:r.pep_status,pep_note:r.pep_note,sanctions_date:r.screening_date,sanctions_result:r.result,conflict_checked:r.conflict_checked,review_due:r.review_due,
   notes:`Loaded from the client workbook, batch ${ref}. Screening prepared by ${r.by_name}.`,incorporation_date:iso(c.incorporation_date),is_pie:c.is_pie===true,sme_audit_exempt:c.sme_audit_exempt===true,audit_requested:c.audit_requested===true}});
 }
 if(errors.length)return failed('Nothing was recorded. Fix these rows and upload the workbook again.');
 const save=async(t:any,j:any)=>{await engagementAction(t,a,j.input);await t`update erp_private.client_compliance set pep_screened_on=${j.r.screening_date},pep_screened_by=${j.r.by} where client_id=${j.c.client_id}`;};
 const group=jobs.slice(0,groupSize),remaining=jobs.length-group.length;
 const view=(list:any[])=>list.map(j=>({row:j.r.row,client:j.c.company_name,pin:j.r.pin,risk:j.r.risk,pep_status:j.r.pep_status,screening_date:j.r.screening_date,review_due:j.r.review_due,screened_by:j.r.by_name})).sort((x,y)=>x.client.localeCompare(y.client));
 const base={batch_ref:null as any,skipped_existing:skipped,not_ready:chk.not_ready,notices,checked:chk.records.length};
 if(mode==='preview'){
  // The rules above were checked for every row. The save itself is tried, without keeping it, on the first group only.
  for(const j of group){const res=await attempt(tx,false,t=>save(t,j));if(!res.ok)errors.push({row:j.r.row,column:'Clients',issue:`${j.c.company_name}: ${res.reason}`,suggestion:null});}
  if(errors.length)return failed('Nothing was recorded. These rows cannot be recorded as they are.');
  return {status:'PREVIEW',...base,clients:view(jobs),recorded:0,would_record:jobs.length,remaining:jobs.length,group_size:PROFILE_GROUP,
   message:jobs.length?`${jobs.length} KYC profile${jobs.length===1?'':'s'} are ready to record. Nothing has been saved yet.`+(jobs.length>PROFILE_GROUP?` They are recorded in groups of ${PROFILE_GROUP}; the rest are checked as each group is saved.`:''):'Nothing new to record.'};
 }
 let failedJob:any=null;
 const res=await attempt(tx,true,async(t:any)=>{for(const j of group){try{await save(t,j);}catch(e){failedJob=j;throw e;}}});
 if(!res.ok){errors.push({row:failedJob?.r.row??0,column:'Clients',issue:`${failedJob?.c.company_name||'A client'}: ${res.reason}`,suggestion:null});return failed('This group was not recorded and nothing from it was saved. Fix the row and load the workbook again; clients already recorded are skipped.');}
 if(group.length)await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'kyc_profile_batches','KYC_PROFILE_BATCH_LOADED',${crypto.randomUUID()},${tx.json({batch_ref:ref,file_name:String(file.name).slice(0,200),recorded:group.length,remaining,skipped_existing:skipped.length,not_ready:chk.not_ready})})`;
 return {status:'LOADED',...base,batch_ref:group.length?ref:null,clients:view(group),recorded:group.length,would_record:0,remaining,
  message:group.length?`${group.length} KYC profile${group.length===1?'':'s'} recorded under ${ref}.`+(remaining?` ${remaining} more to record.`:' They still need verifying in the normal way by a different Manager or Partner.'):'Nothing new to record.'};
}
