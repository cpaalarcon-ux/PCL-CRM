import {fail,fileType} from './validation.mjs';
import {readWorkbookSheet} from './workbook-reader.mjs';
import {checkWorkbookZip} from './workspace-rules.mjs';
import {checkCreditRows,creditKey,CREDIT_KEYS,MAX_CREDIT_ROWS} from './credit-batch-rules.mjs';
import {creditAction} from './credit-actions.ts';
// Tax credits brought forward, from the "Credits" sheet. A Manager or Partner uploads it. Each row is saved by the same tax_credit_add the register form uses, so every rule there applies,
// and each entry starts PENDING: a different person still checks it against iTax and a Manager or Partner still approves it. Nothing is approved or claimed here.
// A client is matched on KRA PIN with the name as a second check. The entry goes to the client's one open tax compilation engagement; a client with none or several is an error to fix.
// Preview saves nothing. One error stops the whole file, and a load saves every row or none.
const norm=(v:any)=>String(v??'').toLowerCase().replace(/[^a-z0-9]/g,'');
export async function creditBatchStage(tx:any,a:any,f:FormData){
 if(!['MANAGER','PARTNER'].includes(a.category_code))fail(403,'Only a Manager or Partner can load credits brought forward.');
 const mode=String(f.get('mode')||'preview');if(!['preview','load'].includes(mode))fail(400,'Choose preview or load.');
 const file=f.get('file');if(!(file instanceof File))fail(400,'Choose an Excel workbook.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(fileType(file.name,bytes)!=='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')fail(400,'Use an XLSX workbook.');checkWorkbookZip(bytes);
 const names=(await readWorkbookSheet(bytes,null)).sheets.map((s:any)=>String(s.name));
 if(!names.includes('Credits'))fail(400,'The workbook needs a sheet named “Credits”.');
 const sheet=(await readWorkbookSheet(bytes,'Credits')).sheet;
 const val=(c:any)=>{const v=c.value;return v&&typeof v==='object'&&!(v instanceof Date)&&'formula' in v?(v as any).result??'':v&&typeof v==='object'&&!(v instanceof Date)&&'richText' in v?(v as any).richText.map((t:any)=>t.text).join(''):v;};
 let headRow=0;for(let r=1;r<=Math.min(sheet.rowCount,15)&&!headRow;r++){const ks=Array.from({length:sheet.columnCount},(_,i)=>creditKey(val(sheet.getRow(r).getCell(i+1))));if(ks.includes('pin')&&ks.includes('type'))headRow=r;}
 if(!headRow)fail(400,'The Credits sheet needs its heading row (with “KRA PIN” and “Credit type”).');
 const heads=Array.from({length:sheet.columnCount},(_,i)=>creditKey(val(sheet.getRow(headRow).getCell(i+1))));
 for(const k of CREDIT_KEYS)if(!heads.includes(k))fail(400,`The Credits sheet is missing the ${({pin:'KRA PIN',name:'Client name',type:'Credit type',start:'Period start',end:'Period end',reference:'Reference',amount:'Amount'} as any)[k]} column.`);
 const rows:any[]=[];
 for(let r=headRow+1;r<=sheet.rowCount&&rows.length<=MAX_CREDIT_ROWS;r++){
  const raw=heads.map((_,i)=>val(sheet.getRow(r).getCell(i+1)));if(raw.every(v=>v==null||String(v).trim()===''))continue;
  const values:any={};heads.forEach((h,i)=>{if(h)values[h]=raw[i];});rows.push({row:r,values});
 }
 const chk=checkCreditRows(rows),errors:any[]=[...chk.errors];
 const clients=await tx`select c.client_id,c.company_name,c.kra_pin,(select array_agg(p.project_id) from erp_private.projects p where p.client_id=c.client_id and p.deleted_at is null and p.status in ('Draft','Active') and p.service_code='TAX-COMP') projects from erp_private.clients c where c.deleted_at is null and erp_private.client_allowed(c.client_id)`;
 const byPin=new Map<string,any[]>();for(const c of clients){const k=String(c.kra_pin||'').toUpperCase();if(k)byPin.set(k,[...(byPin.get(k)||[]),c]);}
 const jobs:any[]=[];
 for(const r of chk.records){
  const m=byPin.get(r.pin)||[];
  if(m.length!==1){errors.push({row:r.row,column:'Credits · KRA PIN',issue:m.length?`${r.pin} belongs to ${m.length} clients. Resolve the duplicate PIN first.`:`${r.pin} is not a client you can open.`,suggestion:null});continue;}
  const c=m[0];
  if(norm(c.company_name)!==norm(r.name)){errors.push({row:r.row,column:'Credits · Client name',issue:`${r.pin} is ${c.company_name} in the ERP, not ${r.name}.`,suggestion:'Check the PIN and the name on the sheet.'});continue;}
  const ps=c.projects||[];
  if(ps.length!==1){errors.push({row:r.row,column:'Credits · Client',issue:ps.length?`${c.company_name} has ${ps.length} open tax compilation engagements, so the credit cannot be placed.`:`${c.company_name} has no open tax compilation engagement to hold the credit.`,suggestion:ps.length?'Enter this credit one at a time in the register.':'Set the engagement up first.'});continue;}
  const dup=(await tx`select 1 from erp_private.tax_credit_entries where client_id=${c.client_id} and credit_type=${r.credit_type} and lower(btrim(source_reference))=lower(${r.source_reference}) and status<>'REJECTED'`).length;
  if(dup){errors.push({row:r.row,column:'Credits · Reference',issue:'This certificate or payment is already in the register.',suggestion:'Remove the row.'});continue;}
  jobs.push({r,c,project_id:ps[0]});
 }
 if(errors.length)return {status:'VALIDATION_FAILED',message:'Nothing was recorded. Fix these rows in the workbook and upload it again.',errors,checked:chk.records.length};
 const view=(list:any[])=>list.map(j=>({row:j.r.row,client:j.c.company_name,pin:j.r.pin,credit_type:j.r.credit_type,period_start:j.r.period_start,period_end:j.r.period_end,reference:j.r.source_reference,amount:j.r.erp_amount})).sort((x,y)=>x.client.localeCompare(y.client));
 const total=Math.round(jobs.reduce((n,j)=>n+j.r.erp_amount,0)*100)/100;
 if(mode==='preview')return {status:'PREVIEW',clients:view(jobs),recorded:0,would_record:jobs.length,total,checked:chk.records.length,message:jobs.length?`${jobs.length} credit${jobs.length===1?'':'s'} are ready to record, KES ${total.toLocaleString('en-KE')} in all. Nothing has been saved yet.`:'There are no credits to record in this file.'};
 const ref='CR-'+new Date().toISOString().slice(0,10).replaceAll('-','')+'-'+crypto.randomUUID().replace(/[^a-z0-9]/gi,'').slice(0,4).toUpperCase();
 for(const j of jobs)await creditAction(tx,a,{action:'tax_credit_add',project_id:j.project_id,credit_type:j.r.credit_type,period_start:j.r.period_start,period_end:j.r.period_end,source_reference:j.r.source_reference,erp_amount:j.r.erp_amount});
 if(jobs.length)await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'tax_credit_batches','TAX_CREDIT_BATCH_LOADED',${crypto.randomUUID()},${tx.json({batch_ref:ref,file_name:String(file.name).slice(0,200),recorded:jobs.length,total})})`;
 return {status:'LOADED',batch_ref:jobs.length?ref:null,clients:view(jobs),recorded:jobs.length,would_record:0,total,checked:chk.records.length,message:jobs.length?`${jobs.length} credit${jobs.length===1?'':'s'} recorded under ${ref}. Each now waits for its iTax check by a different person.`:'Nothing to record.'};
}
