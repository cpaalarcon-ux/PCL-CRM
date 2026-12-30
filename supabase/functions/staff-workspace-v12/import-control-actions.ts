import {fail,uuid} from './validation.mjs';
import {readSourceSheet} from './source-reader.mjs';
import {purchaseUploadProfile,purchaseUploadRows,purchaseReference,purchaseDate,purchaseMonthOf} from './purchase-upload.mjs';
import {detectImportProfile,profilePurchase} from './import-profiles.mjs';
import {normalizeImport,money} from './workspace-rules.mjs';
import {detectTemplate,sheetValues} from './workbook-templates.mjs';
import {workbookAction} from './workbook-actions.ts';
import {pendingPurchases} from './purchase-pending.ts';
import {registerState,monthSummary,compareSource} from './import-control-rules.mjs';
// Import control (31 Dec 2026). Three answers a preparer and a reviewer need before they trust a month: what was imported from each file, whether a file agrees with Nexus line by line,
// and what an upload would do before it is done. All three only read: they import, map, approve and post nothing.
const ACTIONS=['workbook_import_register','workbook_source_compare','workbook_dry_run'];
const one=(r:any[],message='This project is not available to your account.')=>{if(!r.length)fail(403,message);return r[0];};
const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
const ref=(v:any)=>purchaseReference(v).toUpperCase();
const pinOf=(v:any)=>String(v||'').trim().toUpperCase();
const SOURCE_TYPES=['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/csv','application/zip'];
class Rehearsed extends Error{result:any;constructor(result:any){super('Rehearsal finished');this.result=result;}}

export async function importControlAction(tx:any,a:any,p:any,storage:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(a.category_code==='INTERN')fail(403,'A staff preparer must import and map working papers.');

 // 1. What would this upload do? The real import runs inside a savepoint and is taken back, so the answer is the import's own answer and nothing is kept.
 if(p.action==='workbook_dry_run'){
  // The sheets of one file are rehearsed together, in the order they would be imported, so a line that is on two sheets is seen.
  const sheets=Array.isArray(p.sheets)?p.sheets:[{sheet_name:p.sheet_name,vat_category:p.vat_category}],{sheets:_s,...base}=p;if(!sheets.length||sheets.length>8)fail(400,'Check between one and eight sheets at a time.');
  let result:any=null;
  try{await tx.savepoint(async(t:any)=>{const done:any[]=[];
   for(const x of sheets){
    let out:any;try{out=await workbookAction(t,a,{...base,sheet_name:x.sheet_name,vat_category:x.vat_category,action:'workbook_commit'},storage);}catch(e:any){if(e?.status&&sheets.length>1)e.message=`${x.sheet_name}: ${e.message}`;throw e;}
    // Lines that were in Nexus once, from a source that was removed since. They would be imported again, and the preparer should know why they look familiar.
    const removed=out.duplicate_upload?[]:await t`select d.file_name,o.archive_reason,count(*)::int lines from erp_private.workbook_rows n join erp_private.workbook_rows r on r.client_id=n.client_id and r.row_key=n.row_key and r.dataset=n.dataset and r.batch_id<>n.batch_id and r.parent_row_id is null
      join erp_private.workbook_batches o on o.batch_id=r.batch_id and o.archived_at is not null join erp_private.documents d on d.document_id=o.document_id where n.batch_id=${out.batch_id} group by 1,2 order by 3 desc limit 20`;
    const {batch_id:_b,ok:_o,...figures}=out;done.push({sheet_name:x.sheet_name,...figures,removed_before:removed});
   }
   throw new Rehearsed(done);});}
  catch(e:any){if(!(e instanceof Rehearsed))throw e;result=e.result;}
  await tx`insert into erp_private.document_access_events(document_id,actor_auth_id,action) values(${uuid(p.document_id)},${a.auth_user_id},'DOWNLOAD')`;
  return {ok:true,rehearsal:true,sheets:result};
 }

 // 2. One source sheet against Nexus, line by line, from the stored file itself.
 if(p.action==='workbook_source_compare'){
  const b=one(await tx`select b.*,d.file_name,d.object_key,d.archived_at document_archived_at,d.deleted_at document_deleted_at from erp_private.workbook_batches b join erp_private.documents d using(document_id) where b.batch_id=${uuid(p.batch_id)}`,'This import is not available to your account.');
  if(!['Purchases','Expenditure','Non-eTIMS'].includes(b.dataset))fail(400,'Only purchase and expense files are compared line by line.');
  if(b.archived_at||b.document_archived_at||b.document_deleted_at)fail(409,'This import was removed. Its lines are not used.');
  const stored=await storage.download(b.object_key);if(stored.error||!stored.data)fail(404,'The original workbook is unavailable.');
  const {sheet}:any=await readSourceSheet(new Uint8Array(await stored.data.arrayBuffer()),b.file_name,b.sheet_name);
  if(detectTemplate(sheet))fail(400,'This working paper has its own totals check. Open it from the project’s files.');
  await tx`insert into erp_private.document_access_events(document_id,actor_auth_id,action) values(${b.document_id},${a.auth_user_id},'DOWNLOAD')`;
  const standard=purchaseUploadProfile(sheet),start=day(b.period_start),end=day(b.period_end);
  let file:any[];
  if(standard)file=purchaseUploadRows(sheet,standard).rows.map((r:any)=>({row:r.source_row,invoice:purchaseReference(r.values[4]),pin:pinOf(r.values[1]),party:String(r.values[2]??'').trim(),date:purchaseDate(r.values[3])||null,net:money(r.values[7]),vat:String(r.values[8]??'').trim()===''?null:money(r.values[8])}));
  else{const profile=detectImportProfile(sheet),map=typeof b.column_map==='string'?JSON.parse(b.column_map):b.column_map;file=[];
   for(let i=Number(b.header_row)+1;i<=sheet.rowCount;i++){const v=sheetValues(sheet,i),n:any=profile?.recognised&&b.dataset==='Purchases'?profilePurchase(v,profile,start,end):normalizeImport(v,map,b.dataset,start,end);
    if(n)file.push({row:i,invoice:purchaseReference(n.row.invoice),pin:pinOf(n.row.party_pin),party:n.row.party||'',date:n.row.date||null,net:n.row.amount,vat:n.row.vat??null});}}
  const active=await tx`select source_row,normalized->>'amount' net,normalized->>'vat' vat from erp_private.workbook_rows where batch_id=${b.batch_id} and parent_row_id is null`;
  const refused=await tx`select source_row,reason,raw_values ? '_pending_purchase' pending from erp_private.workbook_rejections where batch_id=${b.batch_id}`;
  // Lines of the file that are in Nexus from another file of the same client: the same supplier and invoice number.
  const known=new Set([...active,...refused].map((r:any)=>Number(r.source_row))),open=file.filter(f=>!known.has(f.row)&&f.invoice),refs=[...new Set(open.map(f=>ref(f.invoice)))],found=new Map<string,any[]>();
  for(let i=0;i<refs.length;i+=500)for(const r of await tx`select r.normalized->>'invoice' invoice,r.normalized->>'party_pin' pin,r.normalized->>'amount' net,o.period_start,d.file_name from erp_private.workbook_rows r join erp_private.workbook_batches o using(batch_id) join erp_private.documents d using(document_id)
   where r.client_id=(select client_id from erp_private.projects where project_id=${b.project_id}) and r.batch_id<>${b.batch_id} and o.archived_at is null and r.parent_row_id is null and r.dataset in ('Purchases','Expenditure','Non-eTIMS') and upper(ltrim(btrim(r.normalized->>'invoice'),'|'))=any(${tx.array(refs.slice(i,i+500))}::text[])`){
   const k=pinOf(r.pin)+'|'+ref(r.invoice);if(!found.has(k))found.set(k,[]);found.get(k)!.push(r);}
  const elsewhere=open.flatMap(f=>{const hits=found.get(f.pin+'|'+ref(f.invoice))||[],hit=hits.find(h=>Number(h.net)===Number(f.net))||hits[0];
   return hit?[{source_row:f.row,net:hit.net,reason:`Already in Nexus from ${hit.file_name}, for ${purchaseMonthOf(hit.period_start)}.`+(Number(hit.net)===Number(f.net)?'':' The amount there is different.')}]:[];});
  return {ok:true,batch_id:b.batch_id,project_id:b.project_id,file_name:b.file_name,sheet_name:b.sheet_name,period_start:start,period_end:end,...compareSource({file,active,refused,elsewhere})};
 }

 // 3. The import register of a project for its year: every source file and worksheet, with what came of it.
 const project=one(await tx`select p.project_id,p.client_id,p.project_name,c.company_name from erp_private.projects p join erp_private.clients c using(client_id) where p.project_id=${uuid(p.project_id)} and p.deleted_at is null`);
 // An Assistant cannot open a file kept under another person's task. The import is still listed, without its name, so that the register never looks complete when it is not.
 const batches=await tx`with b as materialized (select b.*,d.file_name,d.archived_at document_archived_at,d.deleted_at document_deleted_at from erp_private.workbook_batches b left join erp_private.documents d using(document_id) where b.project_id=${project.project_id}),
  rows as materialized (select r.batch_id,count(*) filter (where r.parent_row_id is null)::int active,
    coalesce(sum(nullif(r.normalized->>'amount','')::numeric) filter (where r.parent_row_id is null),0) net,coalesce(sum(nullif(r.normalized->>'vat','')::numeric) filter (where r.parent_row_id is null),0) vat,
    count(*) filter (where r.parent_row_id is null and coalesce(r.normalized->>'vat','')='')::int no_vat
   from erp_private.workbook_rows r where r.project_id=${project.project_id} and r.dataset in ('Purchases','Expenditure','Non-eTIMS') group by 1),
  -- What the lines are used for is read from the parts of a split line, not from the line that was split.
  used as materialized (select r.batch_id,
    coalesce(sum(nullif(r.normalized->>'amount','')::numeric) filter (where r.account_code is not null and r.route=1),0) stock_net,coalesce(sum(nullif(r.normalized->>'amount','')::numeric) filter (where r.account_code is not null and r.route=2),0) expense_net,
    coalesce(sum(nullif(r.normalized->>'amount','')::numeric) filter (where r.account_code is not null and r.route=3),0) asset_net,
    coalesce(sum(nullif(r.normalized->>'amount','')::numeric) filter (where r.account_code is null and not erp_private.prior_year_settled(r.row_id)),0) unmapped_net,count(*) filter (where r.account_code is null and not erp_private.prior_year_settled(r.row_id))::int unmapped
   from erp_private.workbook_rows r where r.project_id=${project.project_id} and r.dataset in ('Purchases','Expenditure','Non-eTIMS') and not r.is_split_parent group by 1),
  no as materialized (select x.batch_id,upper(btrim(x.raw_values->>'2: Supplier PIN')) pin,upper(ltrim(btrim(x.raw_values->>'5: Invoice number'),'|')) invoice,erp_private.risk_amount(replace(x.raw_values->>'8: Net amount',',','')) net
   from erp_private.workbook_rejections x join b using(batch_id) where b.archived_at is null and not x.raw_values ? '_pending_purchase'
    -- A total or an empty line of the sheet (no supplier, number or date) is not a purchase that still has to come in.
    and (not x.raw_values ? '5: Invoice number' or btrim(concat(x.raw_values->>'2: Supplier PIN',x.raw_values->>'3: Supplier name',x.raw_values->>'4: Invoice date',x.raw_values->>'5: Invoice number'))<>'')),
  mine as materialized (select distinct upper(btrim(r.normalized->>'party_pin')) pin,upper(ltrim(btrim(r.normalized->>'invoice'),'|')) invoice,(r.normalized->>'amount')::numeric net from erp_private.workbook_rows r join erp_private.workbook_batches w using(batch_id)
   where r.client_id=${project.client_id} and w.archived_at is null and r.parent_row_id is null and r.dataset in ('Purchases','Expenditure','Non-eTIMS') and exists(select 1 from no) and coalesce(r.normalized->>'amount','')<>''),
  refused as materialized (select no.batch_id,count(*) filter (where mine.invoice is null)::int refused_open from no left join mine on mine.pin=no.pin and mine.invoice=no.invoice and mine.net=no.net group by 1)
  select b.batch_id,b.document_id,coalesce(b.file_name,'File of another task') file_name,b.file_name is null file_hidden,(select count(*)::int from erp_private.workbook_rejections q where b.file_name is null and q.batch_id=b.batch_id and q.raw_values ? '_pending_purchase') hidden_pending,b.sheet_name,b.dataset,b.period_start,b.period_end,b.source_count,b.new_count,b.duplicate_count,b.rejected_count,b.created_at,b.archived_at,b.archive_reason,b.document_archived_at,b.document_deleted_at,erp_private.colleague_label(b.uploaded_by) uploaded_by_name,
   coalesce(rows.active,0) active,coalesce(rows.net,0) net,coalesce(rows.vat,0) vat,coalesce(rows.no_vat,0) no_vat,coalesce(used.stock_net,0) stock_net,coalesce(used.expense_net,0) expense_net,coalesce(used.asset_net,0) asset_net,coalesce(used.unmapped_net,0) unmapped_net,coalesce(used.unmapped,0) unmapped,coalesce(refused.refused_open,0) refused_open
  from b left join rows using(batch_id) left join used using(batch_id) left join refused using(batch_id) where b.dataset in ('Purchases','Expenditure','Non-eTIMS') order by b.period_start,b.file_name,b.sheet_name,b.created_at limit 1000`;
 const pending=await pendingPurchases(tx,project.project_id,null,null,null,5000),waiting=new Map<string,number>();
 for(const r of pending.rows){const k=r.document_id+'|'+r.sheet_name+'|'+day(r.period_start);waiting.set(k,(waiting.get(k)||0)+1);}
 // Files stored in this project that look like a source and were never imported. A file already used for another kind of import (sales, payroll, bank) is not listed.
 const files=await tx`select d.document_id,d.file_name,d.uploaded_at,erp_private.colleague_label(d.uploaded_by) uploaded_by_name from erp_private.documents d where d.project_id=${project.project_id} and d.deleted_at is null and d.archived_at is null and d.mime_type=any(${tx.array(SOURCE_TYPES)}::text[])
  and d.category='Import Sources' and d.import_purpose='General' and not exists(select 1 from erp_private.workbook_batches b where b.document_id=d.document_id) and not exists(select 1 from erp_private.period_imports i where i.document_id=d.document_id) order by d.uploaded_at limit 200`;
 const num=['net','vat','stock_net','expense_net','asset_net','unmapped_net'],rows=batches.map((b:any)=>{const {document_archived_at,document_deleted_at,hidden_pending,...x}=b,row={...x,...Object.fromEntries(num.map(k=>[k,Number(b[k])])),period_start:day(b.period_start),period_end:day(b.period_end),pending:waiting.get(b.document_id+'|'+b.sheet_name+'|'+day(b.period_start))||hidden_pending||0};
  return {...row,...registerState({...row,document_archived:!!(document_archived_at||document_deleted_at),batch_archived:!!b.archived_at})};});
 // The twelve months of one year. A year is offered when it has an import; the latest one opens first.
 const years=[...new Set(rows.filter((r:any)=>r.state!=='Removed').map((r:any)=>purchaseMonthOf(r.period_start).slice(0,4)))].sort(),year=/^20\d\d$/.test(String(p.year||''))?String(p.year):years.at(-1)||new Date().toISOString().slice(0,4);
 const months=Array.from({length:12},(_,i)=>`${year}-${String(i+1).padStart(2,'0')}`);
 const unused=files.map((f:any)=>({...f,...registerState({})}));
 return {ok:true,project:{project_id:project.project_id,project_name:project.project_name,client_name:project.company_name},rows,unused,year,years,months:monthSummary(rows,months)};
}
