// The register page is separate from invoice details and workflow data.
// Historical documents and ERP invoices share the same sort, search and page.
export async function readFinanceInvoicePage(tx:any, {
 page, query, firm, prior, receipts, credits, clientNames=true, client=null, project=null, summaryOnly=false
}:{page:number,query:string,firm:string|null,prior:boolean,receipts:boolean,credits:boolean,clientNames?:boolean,client?:string|null,project?:string|null,summaryOnly?:boolean}) {
 const limit=25;
 const [result]=await tx`
  with visible as materialized (
   select i.invoice_id id,i.invoice_date record_date,i.invoice_number reference,i.due_date,
    i.total_amount,i.net_amount,i.client_id,i.firm_id,i.status,coalesce(i.review_stage,'Draft') review_stage,
    false historical,case when ${clientNames} then c.company_name else null end company_name,f.firm_code,f.legal_name,
    (select e.etims_invoice_no from erp_private.invoice_etims e where e.invoice_id=i.invoice_id) etims_number
   from erp_private.invoices i left join erp_private.clients c using(client_id) join erp_private.firms f on f.firm_id=i.firm_id
   where i.deleted_at is null and (${firm}::uuid is null or i.firm_id=${firm}::uuid)
    and (${client}::uuid is null or i.client_id=${client}::uuid) and (${project}::uuid is null or i.project_id=${project}::uuid)
   union all
   select d.doc_id,d.doc_date,d.reference,d.due_date,erp_private.prior_billing_total(d.doc_id),d.net_amount,d.client_id,d.firm_id,'Posted','',true,c.company_name,f.firm_code,f.legal_name,null
   from erp_private.prior_billing_documents d join erp_private.clients c using(client_id) left join erp_private.firms f on f.firm_id=d.firm_id
   where ${prior} and d.kind='Invoice' and erp_private.prior_billing_total(d.doc_id)>0 and (${firm}::uuid is null or d.firm_id=${firm}::uuid)
    and (${client}::uuid is null or d.client_id=${client}::uuid) and ${project===null}
  ), filtered as materialized (
   select * from visible
   where ${query}='' or position(lower(${query}) in lower(concat_ws(' ',reference,company_name,firm_code,legal_name,etims_number,status,review_stage)))>0
  ), requested as materialized (
   select * from filtered where not ${summaryOnly} order by record_date desc,id,historical limit ${limit} offset ${page*limit}
  ), posted as materialized (
   select id,historical,
    case when historical then erp_private.prior_billing_outstanding(id)
         else round(total_amount-coalesce((select sum(p.amount) from erp_private.payments p where p.invoice_id=visible.id),0)-erp_private.invoice_credited(id),2)
    end balance,due_date
   from visible where status='Posted'
  ), clock as (select (now() at time zone 'Africa/Nairobi')::date today),
  summary as (
   select
    (select coalesce(sum(total_amount),0) from visible where status='Posted')::numeric "postedGross",
    (select case when count(*) filter(where net_amount is null)>0 then null else coalesce(sum(net_amount),0) end from visible
     where status='Posted' and record_date between date_trunc('year',today)::date and today) "billedNetYtd",
    coalesce(sum(balance) filter (where balance>0),0) outstanding,count(*) filter (where balance>0)::int "openCount",
    coalesce(sum(balance) filter (where balance>0 and due_date<today),0) overdue,count(*) filter (where balance>0 and due_date<today)::int "overdueCount",
    (select count(*)::int from visible where status='Draft' and review_stage='Draft') drafts,
    ((select count(*)::int from visible where status='Draft' and review_stage='Submitted')
     + case when ${credits} then (select count(*)::int from erp_private.invoice_credit_notes c where c.deleted_at is null and c.status='Submitted'
       and (${firm}::uuid is null or c.firm_id=${firm}::uuid)
       and (${client}::uuid is null or c.client_id=${client}::uuid) and (${project}::uuid is null or c.project_id=${project}::uuid)) else 0 end) "awaitingCheck",
    ((case when ${receipts} then coalesce((select sum(p.amount) from erp_private.payments p
      where p.payment_date>=date_trunc('month',today) and p.payment_date<date_trunc('month',today)+interval '1 month'
      and (${firm}::uuid is null or p.firm_id=${firm}::uuid)
      and (${client}::uuid is null or p.client_id=${client}::uuid) and (${project}::uuid is null or p.project_id=${project}::uuid)),0) else 0 end)
     + (case when ${prior} then coalesce((select sum(r.amount) from erp_private.prior_billing_receipts r
      where r.payment_date>=date_trunc('month',today) and r.payment_date<date_trunc('month',today)+interval '1 month'
      and (${firm}::uuid is null or r.firm_id=${firm}::uuid) and (${client}::uuid is null or r.client_id=${client}::uuid)
      and ${project===null}),0) else 0 end)) received
   from clock left join posted on true group by today
  )
  select (select count(*)::int from filtered) total,
   (select to_jsonb(summary) from summary) summary,
   coalesce((select jsonb_agg(to_jsonb(r)||jsonb_build_object('balance',coalesce(p.balance,0)) order by r.record_date desc,r.id,r.historical)
    from requested r left join posted p using(id,historical)),'[]'::jsonb) rows`;
 return {...result,page,page_size:limit,has_more:(page+1)*limit<result.total};
}
