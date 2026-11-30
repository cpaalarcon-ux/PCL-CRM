import {fail,fileType,uuid} from './validation.mjs';
import {readWorkbookSheet} from './workbook-reader.mjs';
import {checkWorkbookZip} from './workspace-rules.mjs';
import {attempt} from './owner-batch-actions.ts';
import {checkSetupRows,confirmerAllowed,headKey,COLUMNS,MAX_ROWS} from './setup-import-rules.mjs';
// Bulk Import Setup Data (Partner decision 30 Nov 2026). The upload only stages rows as PENDING_MANAGER_CONFIRMATION; it approves nothing.
// "Bulk Confirm Year Ends" by a Manager or Partner (a different person from the uploader, except the sole Partner) records each year end with the
// source named in the file and the batch and row as its reference, and creates the activity from the activity code.
const ACTIONS=['setup_import_list','setup_import_confirm'];
const audit=(tx:any,a:any,action:string,key:string,after:any)=>tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'setup_import_batches',${action},${key},${tx.json(after)})`;
const leader=(a:any)=>{if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'Only a Manager or Partner can use bulk set-up import.');};
const val=(c:any)=>{const v=c.value;return v&&typeof v==='object'&&!(v instanceof Date)&&'formula' in v?(v as any).result??'':v&&typeof v==='object'&&!(v instanceof Date)&&'richText' in v?(v as any).richText.map((t:any)=>t.text).join(''):v;};
export async function setupImportStage(tx:any,a:any,f:FormData){
 leader(a);
 const mode=String(f.get('mode')||'preview');if(!['preview','load'].includes(mode))fail(400,'Choose preview or load.');
 const file=f.get('file');if(!(file instanceof File))fail(400,'Choose an Excel workbook.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(fileType(file.name,bytes)!=='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')fail(400,'Use an XLSX workbook.');checkWorkbookZip(bytes);
 const sheet=(await readWorkbookSheet(bytes,null)).sheet;
 let headRow=0;for(let r=1;r<=Math.min(sheet.rowCount,15)&&!headRow;r++)if(headKey(val(sheet.getRow(r).getCell(1)))==='client_name')headRow=r;
 if(!headRow)fail(400,'The first sheet needs its heading row. The first heading is “Client Name”.');
 const heads=Array.from({length:sheet.columnCount},(_,i)=>headKey(val(sheet.getRow(headRow).getCell(i+1))));
 for(const h of ['kra_pin','activity_code','year_end_month','confirmation_source'])if(!heads.includes(h))fail(400,`The sheet needs a column named ${h.replaceAll('_',' ')}.`);
 const rows:any[]=[];
 for(let r=headRow+1;r<=sheet.rowCount&&rows.length<=MAX_ROWS;r++){
  const raw=heads.map((_,i)=>val(sheet.getRow(r).getCell(i+1)));if(raw.every(v=>v==null||String(v).trim()===''))continue;
  const values:any={};heads.forEach((h,i)=>{if(COLUMNS.includes(h))values[h]=raw[i];});rows.push({row:r,values});
 }
 const codes=new Set<string>((await tx`select code from erp_private.activity_codes where is_active`).map((x:any)=>x.code));
 const chk=checkSetupRows(rows,codes),errors:any[]=[...chk.errors],notices:any[]=[];
 const clients=await tx`select client_id,company_name,kra_pin,year_end_month from erp_private.clients where deleted_at is null and kra_pin=any(${tx.array(chk.records.map((r:any)=>r.pin))}) and erp_private.client_allowed(client_id)`;
 const byPin=new Map(clients.map((c:any)=>[String(c.kra_pin).toUpperCase(),c]));
 const jobs:any[]=[];
 for(const r of chk.records){
  const c=byPin.get(r.pin);
  if(!c){errors.push({row:r.row,column:'KRA PIN',issue:`${r.pin} is not a client you can open.`});continue;}
  if(r.name&&r.name.toLowerCase()!==String(c.company_name).trim().toLowerCase())notices.push({row:r.row,issue:`The name on the sheet (${r.name}) differs from ${c.company_name}. The PIN decides.`});
  if(r.year_end_month&&c.year_end_month&&Number(c.year_end_month)!==r.year_end_month)notices.push({row:r.row,issue:`${c.company_name} already has year-end month ${c.year_end_month} on its record; this row says ${r.year_end_month}. It will be skipped at confirmation.`});
  jobs.push({...r,client_id:c.client_id,client:c.company_name});
 }
 if(errors.length)return {status:'VALIDATION_FAILED',message:'Nothing was staged. Fix these rows in the workbook and upload it again.',errors,notices,checked:chk.records.length};
 if(!jobs.length)fail(400,'The workbook has no rows.');
 if(mode==='preview')return {status:'PREVIEW',would_stage:jobs.length,notices,clients:jobs.slice(0,400).map(j=>({row:j.row,client:j.client,activity_code:j.activity_code,year_end_month:j.year_end_month,source:j.confirmation_source})),message:`${jobs.length} row${jobs.length===1?'':'s'} are ready to stage for Manager confirmation. Nothing has been saved yet.`};
 const ref='SI-'+new Date().toISOString().slice(0,10).replaceAll('-','')+'-'+crypto.randomUUID().replace(/[^a-z0-9]/gi,'').slice(0,4).toUpperCase();
 const b=(await tx`insert into erp_private.setup_import_batches(batch_ref,file_name,row_count,uploaded_by) values(${ref},${String(file.name).slice(0,200)},${jobs.length},${a.staff_id}) returning batch_id`)[0];
 for(const j of jobs)await tx`insert into erp_private.setup_import_rows(batch_id,row_no,client_id,activity_code,year_end_month,confirmation_source) values(${b.batch_id},${j.row},${j.client_id},${j.activity_code},${j.year_end_month},${j.confirmation_source})`;
 await audit(tx,a,'SETUP_IMPORT_STAGED',b.batch_id,{batch_ref:ref,rows:jobs.length});
 return {status:'STAGED',batch_id:b.batch_id,batch_ref:ref,staged:jobs.length,notices,message:`${jobs.length} row${jobs.length===1?'':'s'} staged under ${ref}. Nothing is approved: a ${a.category_code==='PARTNER'?'Manager or Partner':'different Manager or Partner'} uses “Bulk Confirm Year Ends”.`};
}
export async function setupImportAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 leader(a);
 if(p.action==='setup_import_list'){
  const batches=await tx`select b.batch_id,b.batch_ref,b.file_name,b.row_count,b.uploaded_at,b.uploaded_by,coalesce(s.full_name,'') uploaded_by_name,
   (select count(*) from erp_private.setup_import_rows r where r.batch_id=b.batch_id and r.status='PENDING_MANAGER_CONFIRMATION')::int pending,
   (select count(*) from erp_private.setup_import_rows r where r.batch_id=b.batch_id and r.status='CONFIRMED')::int confirmed,
   (select count(*) from erp_private.setup_import_rows r where r.batch_id=b.batch_id and r.status='SKIPPED')::int skipped
   from erp_private.setup_import_batches b left join erp_private.active_staff_names() s on s.staff_id=b.uploaded_by order by b.uploaded_at desc limit 20`;
  return {batches};
 }
 const batch=(await tx`select batch_id,batch_ref,uploaded_by from erp_private.setup_import_batches where batch_id=${uuid(p.batch_id)}`)[0];
 if(!batch)fail(404,'This import batch was not found.');
 const partners=Number((await tx`select count(*)::int n from erp_private.staff_members where category_code='PARTNER' and access_status='Active'`)[0].n);
 const ok=confirmerAllowed({confirmerId:a.staff_id,uploaderId:batch.uploaded_by,confirmerCategory:a.category_code,activePartners:partners});
 if(!ok.ok)fail(403,ok.error);
 const rows=await tx`select r.row_id,r.row_no,r.client_id,r.activity_code,r.year_end_month,r.confirmation_source,c.company_name,c.year_end_month client_month,ac.label,ac.pack_code
  from erp_private.setup_import_rows r join erp_private.clients c using(client_id) left join erp_private.activity_codes ac on ac.code=r.activity_code
  where r.batch_id=${batch.batch_id} and r.status='PENDING_MANAGER_CONFIRMATION' order by r.row_no`;
 const year=new Date().getUTCFullYear(),from=`${year}-01-01`;
 const done:any[]=[],skipped:any[]=[];
 for(const r of rows){
  const note=`Bulk import ${batch.batch_ref} row ${r.row_no}`;
  const res=await attempt(tx,true,async(t:any)=>{
   if(r.year_end_month&&r.client_month&&Number(r.client_month)!==r.year_end_month)throw Object.assign(new Error(`The client record already has year-end month ${r.client_month}, not ${r.year_end_month}. Resolve it on the client file.`),{status:409});
   const parts:string[]=[];
   if(r.year_end_month){
    const same=await t`select 1 from erp_private.client_year_end_confirmations where client_id=${r.client_id} and year_end_month=${r.year_end_month} limit 1`;
    if(!same.length){await t`insert into erp_private.client_year_end_confirmations(client_id,year_end_month,source,source_reference,confirmed_by) values(${r.client_id},${r.year_end_month},${r.confirmation_source},${note},${a.staff_id})`;parts.push('year end confirmed');}else parts.push('year end already confirmed');
   }
   if(r.activity_code){
    const code=String(r.activity_code).toLowerCase();
    const has=await t`select 1 from erp_private.client_activities where client_id=${r.client_id} and activity_code=${code} and effective_to is null limit 1`;
    if(!has.length){
     const primary=(await t`select 1 from erp_private.client_activities where client_id=${r.client_id} and is_primary and effective_to is null limit 1`).length===0;
     await t`insert into erp_private.client_activities(client_id,activity_code,is_primary,pack_code,activity_name,income_stream,effective_from,evidence,created_by) values(${r.client_id},${code},${primary},${r.pack_code},${r.label},${r.label},${from},${note},${a.staff_id})`;parts.push('activity added');
    }else parts.push('activity already on file');
   }
   await t`update erp_private.setup_import_rows set status='CONFIRMED',confirmed_by=${a.staff_id},confirmed_at=now(),result_note=${parts.join('; ')} where row_id=${r.row_id}`;
   return parts;
  });
  if(res.ok)done.push({row:r.row_no,client:r.company_name,result:res.out});
  else{await tx`update erp_private.setup_import_rows set status='SKIPPED',confirmed_by=${a.staff_id},confirmed_at=now(),result_note=${String(res.reason||'Skipped').slice(0,400)} where row_id=${r.row_id}`;skipped.push({row:r.row_no,client:r.company_name,reason:res.reason});}
 }
 await audit(tx,a,'SETUP_IMPORT_CONFIRMED',batch.batch_id,{batch_ref:batch.batch_ref,confirmed:done.length,skipped:skipped.length,sole_partner:!!ok.sole});
 return {batch_ref:batch.batch_ref,confirmed:done.length,skipped,done,message:`${done.length} row${done.length===1?'':'s'} confirmed${skipped.length?`, ${skipped.length} skipped`:''}.`};
}
