import {purchaseReference,purchaseMonthOf,validatedPurchaseRows} from './purchase-upload.mjs';
import {choice,fail,text,uuid} from './validation.mjs';

const moneyCents=(n:any)=>n==null?null:Math.round(Number(n)*100);
const pin=(value:any)=>String(value||'').trim().toUpperCase();
const ref=(value:any)=>purchaseReference(value).toUpperCase();
const key=(r:any)=>JSON.stringify([pin(r.party_pin),ref(r.invoice)]);
const reportRef=(n:any)=>'ETIMS-'+String(n).padStart(8,'0');
const decisions=['Confirmed difference','Already in filed return','Dismissed'];
const fingerprint=async (value:any)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))).map(x=>x.toString(16).padStart(2,'0')).join('');
const facts=(r:any,period:any)=>({
 period:purchaseMonthOf(period),date:r.date,net_cents:moneyCents(r.amount),vat_cents:moneyCents(r.vat),
 original_invoice:ref(r.original_invoice),original_invoice_date:r.original_invoice_date||null
});
const jsonView=(row:any)=>({...row,reference:reportRef(row.difference_id)});

export async function etimsReviewAction(tx:any,p:any){
 if(p.action==='workbook_etims_differences'){
  const projectId=uuid(p.project_id);
  const cursor=p.before==null?null:integerId(p.before);
  const rows=await tx`select x.*,d.doc_ref
   from erp_private.etims_purchase_differences x left join erp_private.documents d using(document_id)
   where x.project_id=${projectId} and (${cursor}::bigint is null or x.difference_id<${cursor}::bigint)
   order by x.difference_id desc limit 101`;
  return {items:rows.slice(0,100).map(jsonView),next_before:rows.length>100?String(rows[99].difference_id):null};
 }
 if(p.action==='workbook_etims_review'){
  await tx`select erp_private.review_etims_purchase_difference(${integerId(p.difference_id)}::bigint,
   ${choice(p.decision,decisions)}::text,${text(p.note,1000)}::text,${text(p.filed_reference||'',500,false)||null}::text)`;
  return {ok:true};
 }
}

function integerId(value:any){
 const id=String(value);
 if(!/^[1-9][0-9]{0,17}$/.test(id))fail(400,'Invalid eTIMS difference reference.');
 return id;
}

export async function compareEtimsPurchases(tx:any,a:any,{project,document,sheet,start,end,rate,records,prior}:any){
 const existing=new Map<string,any[]>();
 for(const row of prior){
  const id=key(row),matches=existing.get(id)||[];
  matches.push({row_id:row._row_id,...facts(row,row._period_start)});
  existing.set(id,matches);
 }
 for(const matches of existing.values())matches.sort((x,y)=>x.row_id.localeCompare(y.row_id));
 const differences=[];
 const invalid=[];
 let duplicateCount=0;
 const seen=new Set<string>();
 const input=validatedPurchaseRows(records,rate,start,end,[],undefined,'itax',prior);
 for(const row of input.rows){
  const notes=[...row.issues,...row.pending];
  if(!row.row.party_pin||!row.row.invoice)notes.push('Confirm the supplier PIN and invoice or credit note number.');
  if(notes.length){invalid.push({source_row:row.source_row,reason:notes.join(' ')});continue;}
  const id=key(row.row),incoming=facts(row.row,start),identity=JSON.stringify([id,incoming]);
  if(seen.has(identity)){duplicateCount++;continue;}
  seen.add(identity);
  const previous=existing.get(id)||[];
  if(previous.some(({row_id,...recorded})=>
   JSON.stringify(recorded)===JSON.stringify(incoming))){duplicateCount++;continue;}
  differences.push({source_row:row.source_row,supplier_pin:pin(row.row.party_pin),invoice_ref:ref(row.row.invoice),
   previous_rows:previous,incoming,fingerprint:await fingerprint([id,previous,incoming])});
 }
 let newCount=0;
 const items=[];
 for(let offset=0;offset<differences.length;offset+=500){
  const group=differences.slice(offset,offset+500);
  const inserted=await tx`insert into erp_private.etims_purchase_differences
   (project_id,document_id,sheet_name,period_start,period_end,prepared_by,source_row,supplier_pin,invoice_ref,previous_rows,incoming,fingerprint)
   select ${project.project_id}::uuid,${document.document_id}::uuid,${sheet},${start}::date,${end}::date,${a.staff_id}::uuid,
    x.source_row,x.supplier_pin,x.invoice_ref,x.previous_rows,x.incoming,x.fingerprint
   from jsonb_to_recordset(${tx.json(group)}::jsonb) x(source_row int,supplier_pin text,invoice_ref text,previous_rows jsonb,incoming jsonb,fingerprint text)
   on conflict(project_id,fingerprint) do nothing returning difference_id`;
  newCount+=inserted.length;
  if(items.length<100)items.push(...await tx`select difference_id,invoice_ref,decision from erp_private.etims_purchase_differences
   where project_id=${project.project_id} and fingerprint=any(${tx.array(group.map(x=>x.fingerprint))}::text[])
   order by difference_id limit ${100-items.length}`);
 }
 return {ok:true,source_count:records.length,duplicate_count:duplicateCount,difference_count:differences.length,
  new_difference_count:newCount,invalid_count:invalid.length,invalid:invalid.slice(0,100),items:items.map(jsonView)};
}
