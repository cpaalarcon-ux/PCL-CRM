import {fail,uuid,text,choice} from './validation.mjs';
import {readExport} from './etims-week-actions.ts';
import {taxAction} from './tax-review-actions.ts';
import {monthDays} from './month-journal-rules.mjs';
import {vatBatches,MAX_CONFIRM} from './month-vat-rules.mjs';
import {ATTRIBUTIONS} from './vat-apportionment-rules.mjs';
import {canUseAction} from './staff-action-rights.mjs';
// month_vat_read sorts the month's unreviewed purchases into batches that agree with the client's eTIMS export, and lines that need a person.
// month_vat_confirm records the reviewer's decision on the batches they ticked. Every line goes through the ordinary single-line review, so nobody confirms lines they imported.
const ACTIONS=['month_vat_read','month_vat_confirm'];
const reviewer=(a:any)=>['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code);
export async function monthVatAction(tx:any,a:any,p:any,storage:any,off:string[]=[]):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Accounting staff work on the month’s VAT.');
 const month=/^\d{4}-(0[1-9]|1[0-2])$/.test(String(p.month||''))?String(p.month):fail(400,'Choose the month.');
 const project=(await tx`select j.project_id,j.client_id,c.company_name,upper(btrim(coalesce(c.kra_pin,''))) pin from erp_private.projects j join erp_private.clients c on c.client_id=j.client_id where j.project_id=${uuid(p.project_id)} and j.deleted_at is null and erp_private.project_allowed(j.project_id)`)[0];
 if(!project)fail(403,'This engagement is unavailable to your account.');
 const pid=project.project_id,{start,end}=monthDays(month),confirming=p.action==='month_vat_confirm';
 if(confirming){
  if(!reviewer(a)||!canUseAction(off,{action:'tax_row_review_batch'}))fail(403,'A Supervisor, Manager or Partner confirms the VAT.');
  await tx`select pg_advisory_xact_lock(hashtextextended(${pid+':tax'},0))`;
 }
 const load=async()=>await tx`select r.row_id,r.revision,r.dataset,r.normalized,r.route,r.account_code,r.narration,r.source_row,b.period_start::text,b.uploaded_by,c.name account_name
  from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) left join erp_private.tax_row_reviews v using(row_id) left join erp_private.account_catalog c on c.code=r.account_code
  where r.project_id=${pid} and b.archived_at is null and not r.is_split_parent and r.dataset in ('Purchases','Expenditure','Non-eTIMS') and b.period_start<=${end}::date
   and greatest(coalesce(nullif(r.normalized->>'date',''),b.period_start::text),b.period_start::text) between ${start} and ${end}
   and not (v.source_revision is not distinct from r.revision and coalesce(v.decision,'') in ('Eligible','Excluded') and coalesce(v.income_treatment,'Review')<>'Review' and (r.dataset='Non-eTIMS' or coalesce(v.vat_rate_key,'')<>'')) order by r.source_row,r.row_id limit 10001`;
 const rows=await load();if(rows.length>10000)fail(400,'This month has more than 10,000 lines to confirm. Use the VAT review in the tax workspace.');
 // The latest export staff uploaded for this client that covers part of the month.
 const run=(await tx`select d.file_name,d.object_key,r.file_from::text,r.file_to::text,r.uploaded_at from erp_private.etims_week_runs r join erp_private.documents d using(document_id)
  where r.project_id=${pid} and d.deleted_at is null and d.archived_at is null and d.file_removed_at is null and r.file_from<=${end}::date and r.file_to>=${start}::date order by r.file_to desc,r.uploaded_at desc limit 1`)[0]||null;
 let lines:any[]=[],warning='';
 if(run&&rows.length){const file=await storage.download(run.object_key);if(file.error||!file.data)warning='The stored eTIMS export could not be opened. Upload it again.';else lines=await readExport(new Uint8Array(await file.data.arrayBuffer()),run.file_name,project.pin);}
 else if(!run)warning='Upload the eTIMS export for this month first (Monthly work, eTIMS update). Without it no line can be matched.';
 // A client that also makes exempt sales can claim only the share of VAT that belongs to its taxable sales, so the reviewer says what each batch is used for.
 const [mixed]=await tx`select exists(select 1 from erp_private.period_imports i,jsonb_array_elements(coalesce(i.payload->'groups','[]'::jsonb)) g where i.project_id=${pid} and i.kind='Sales' and i.status in ('Submitted','Confirmed') and i.ends_on>=${start}::date-interval '12 months' and i.starts_on<=${end}::date and g->>'vat_category'='Exempt' and coalesce(nullif(g->>'net',''),'0')::numeric<>0)
  or exists(select 1 from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) join erp_private.tax_row_reviews v using(row_id) where r.project_id=${pid} and b.archived_at is null and r.dataset='Sales' and v.vat_rate_key='KE_VAT_EXEMPT' and b.period_end>=${start}::date-interval '12 months' and b.period_start<=${end}::date) yes`;
 const mine=rows.filter((r:any)=>r.uploaded_by===a.staff_id),sorted=vatBatches(rows,lines);
 if(confirming){
  const keys=new Set((Array.isArray(p.batches)?p.batches:[]).map(String)),chosen=sorted.batches.filter((b:any)=>keys.has(b.key));
  if(!chosen.length||chosen.length!==keys.size)fail(409,'The batches changed since you opened them. Read them again.');
  if(p.confirm_reviewed!==true)fail(400,'Tick the box to confirm that you read these batches.');
  const note=text(p.note||'',1000,false).trim();if(note.length<10)fail(400,'Write what you checked, in at least 10 characters.');
  const used=p.input_attribution?choice(p.input_attribution,ATTRIBUTIONS as unknown as string[]):null;
  if(mixed.yes&&!used&&chosen.some((b:any)=>b.decision==='Eligible'&&b.vat))fail(400,'This client also makes exempt sales. Choose what these purchases are used for.');
  // What the reviewer saw must still be what is confirmed.
  for(const b of chosen){const seen=(p.seen||{})[b.key];if(!seen||Number(seen.vat)!==b.vat||Number(seen.n)!==b.n)fail(409,'A batch changed since you opened it. Read it again.');}
  const own=chosen.flatMap((b:any)=>b.rows).filter((r:any)=>r.uploaded_by===a.staff_id);if(own.length)fail(403,'You imported some of these lines. A different Supervisor, Manager or Partner confirms them.');
  const todo=chosen.flatMap((b:any)=>b.rows.map((r:any)=>({r,b}))),now=todo.slice(0,MAX_CONFIRM);
  for(const {r,b} of now)await taxAction(tx,a,{action:'tax_row_review',row_id:r.row_id,revision:String(r.revision),decision:b.decision,deductible_percentage:100,...(b.decision==='Eligible'&&used?{input_attribution:used}:{}),vat_rate_key:b.vat_rate_key,income_treatment:b.income,reason:`Batch confirmed against the eTIMS export ${run.file_name}: ${note}`});
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'tax_row_reviews','MONTH_VAT_BATCH',${pid},${tx.json({month,count:now.length,batches:chosen.map((b:any)=>({key:b.key,n:b.n,vat:b.vat})),note,input_attribution:used,export:run.file_name})})`;
  return {ok:true,confirmed:now.length,left:todo.length-now.length};
 }
 return {ok:true,project_id:pid,client_name:project.company_name,month,lines:rows.length,matched:sorted.batches.reduce((n:number,b:any)=>n+b.n,0),batches:sorted.batches.map(({rows:list,...b}:any)=>({...b,mine:list.some((r:any)=>r.uploaded_by===a.staff_id)})),held:sorted.held,
  export:run?{file_name:run.file_name,from:run.file_from,to:run.file_to,uploaded_at:run.uploaded_at}:null,warning,mixed:!!mixed.yes,can_confirm:reviewer(a)&&canUseAction(off,{action:'tax_row_review_batch'}),imported_by_me:mine.length};
}
