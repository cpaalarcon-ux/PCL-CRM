// Pending credits remain immutable source exceptions until a corrected upload
// supplies the original reference/date. They never become posting sources here.
export async function pendingPurchases(tx:any,projectId:string,start:string|null=null,end:string|null=null,batchId:string|null=null,limit=200){
 const rows=await tx`with pending as materialized (
  select r.rejection_id,r.source_row,r.reason,b.document_id,b.sheet_name,b.period_start,b.period_end,d.file_name,b.created_at,
   r.raw_values->'_pending_purchase'->'row' as normalized,
   r.raw_values->'_pending_purchase'->>'key' as row_key,r.raw_values->'_pending_purchase'->'match' as match_values
  from erp_private.workbook_rejections r join erp_private.workbook_batches b using(batch_id)
  join erp_private.documents d using(document_id)
  where b.project_id=${projectId} and b.archived_at is null and d.archived_at is null and r.raw_values ? '_pending_purchase'
   and (${batchId}::text is null or b.batch_id=${batchId}::uuid)
   and (${start}::text is null or b.period_end>=${start}::date) and (${end}::text is null or b.period_start<=${end}::date)
 ), corrected as materialized (
  select w.row_key,w.normalized
  from erp_private.workbook_rows w join erp_private.workbook_batches wb using(batch_id)
  where wb.archived_at is null and w.project_id=${projectId} and w.dataset='Purchases' and w.parent_row_id is null
    and w.row_key in (select row_key from pending)
    and coalesce(w.normalized->>'original_invoice','')<>'' and coalesce(w.normalized->>'original_invoice_date','')<>''
 ), outstanding as (
  select distinct on (p.row_key,p.match_values)
   p.rejection_id,p.source_row,p.reason,p.document_id,p.sheet_name,p.period_start,p.period_end,p.file_name,p.normalized
  from pending p
  where not exists(select 1 from corrected c where c.row_key=p.row_key and c.normalized @> p.match_values)
  order by p.row_key,p.match_values,p.created_at desc
 ) select *,count(*) over()::int total,
  sum((normalized->>'amount')::numeric) over() net,sum((normalized->>'vat')::numeric) over() vat,sum((normalized->>'gross')::numeric) over() gross
 from outstanding order by period_start,source_row,rejection_id limit ${limit}`;
 return {total:rows[0]?.total||0,net:Number(rows[0]?.net||0),vat:Number(rows[0]?.vat||0),gross:Number(rows[0]?.gross||0),rows};
}
