// The register page is separate from invoice details and workflow data.
// Historical documents and ERP invoices share the same sort, search and page.
// Settlement is worked out here exactly as in the billing reports (invoiceFacts), so a list, its counts and a report never disagree:
// "Posted" is the accounting step, "Paid" needs money or approved tax withheld, and a balance cleared by credit is "Fully credited".
// The counts use every filter except the view itself. Views overlap on purpose: an overdue invoice is also outstanding.
import {emptyList} from './finance-list-rules.mjs';
export async function readFinanceInvoicePage(tx:any, {
 page, query, firm, prior, receipts, credits, clientNames=true, client=null, project=null, summaryOnly=false, filters=emptyList, rowLimit=null
}:{page:number,query:string,firm:string|null,prior:boolean,receipts:boolean,credits:boolean,clientNames?:boolean,client?:string|null,project?:string|null,summaryOnly?:boolean,filters?:any,rowLimit?:number|null}) {
 const limit=rowLimit??filters.size,{view,sort,from,to,basis,billing,source}=filters;
 const [result]=await tx`
  with visible as materialized (
   select i.invoice_id id,i.invoice_date record_date,i.invoice_number reference,i.due_date,
    i.total_amount,i.net_amount,i.client_id,i.firm_id,i.status,coalesce(i.review_stage,'Draft') review_stage,
    false historical,case when ${clientNames} then c.company_name else null end company_name,f.firm_code,f.legal_name,
    (select e.etims_invoice_no from erp_private.invoice_etims e where e.invoice_id=i.invoice_id) etims_number,
    case when i.recurring_fee_schedule_id is not null or exists(select 1 from jsonb_array_elements(i.lines) l where l->>'billing_type'='Recurring') then 'Recurring' else 'One-off' end billing
   from erp_private.invoices i left join erp_private.clients c using(client_id) join erp_private.firms f on f.firm_id=i.firm_id
   where i.deleted_at is null and (${firm}::uuid is null or i.firm_id=${firm}::uuid)
    and (${client}::uuid is null or i.client_id=${client}::uuid) and (${project}::uuid is null or i.project_id=${project}::uuid)
   union all
   select d.doc_id,d.doc_date,d.reference,d.due_date,erp_private.prior_billing_total(d.doc_id),d.net_amount,d.client_id,d.firm_id,'Posted','',true,c.company_name,f.firm_code,f.legal_name,null,'Not recorded'
   from erp_private.prior_billing_documents d join erp_private.clients c using(client_id) left join erp_private.firms f on f.firm_id=d.firm_id
   -- Row security on earlier billing follows the client, so the firm is checked here, as the billing reports do.
   where ${prior} and (d.firm_id is null or d.firm_id in (select x.firm_id from erp_private.firms x where erp_private.firm_allowed(x.firm_id))) and d.kind='Invoice' and erp_private.prior_billing_total(d.doc_id)>0 and (${firm}::uuid is null or d.firm_id=${firm}::uuid)
    and (${client}::uuid is null or d.client_id=${client}::uuid) and ${project===null}
  ), clock as (select (now() at time zone 'Africa/Nairobi')::date today),
  posted as materialized (
   select id,historical,due_date,total_amount,
    case when historical then erp_private.prior_billing_outstanding(id) else round(total_amount-paid-erp_private.invoice_credited(id),2) end balance,
    paid,
    case when historical then coalesce((select sum(w.amount) from erp_private.client_withholdings w where w.prior_doc_id=m.id and w.status='Approved'),0) else erp_private.invoice_withheld(id) end withheld,
    case when historical then coalesce((select -sum(j.owed_change) from erp_private.prior_billing_adjustments j where j.doc_id=m.id and j.kind='Historical credit note'),0) end credited
   from (select v.*,case when historical then null else coalesce((select sum(p.amount) from erp_private.payments p where p.invoice_id=v.id),0) end paid from visible v where v.status='Posted') m
  ), settled as materialized (
   select id,historical,balance,due_date,
    case when balance<=0 then case when credit>=total_amount then 'Fully credited' else 'Paid' end
     when money+withheld>0 and credit>0 then 'Part paid and credited' when money+withheld>0 then 'Part paid' when credit>0 then 'Part credited' else 'Unpaid' end settlement
   from (select x.*,coalesce(paid,round(total_amount-balance-withheld-credited,2)) money,coalesce(credited,round(total_amount-balance-paid-withheld,2)) credit from posted x) y
  ), based as materialized (
   select v.*,coalesce(s.balance,0) balance,s.settlement,
    case when s.balance>0 and v.due_date<c.today then c.today-v.due_date else 0 end days_overdue,
    array_remove(array['all',
     case when s.balance>0 then 'outstanding' end,case when s.balance>0 and v.due_date<c.today then 'overdue' end,
     case when s.balance>0 and v.due_date>=c.today then 'not_due' end,case when s.balance>0 and v.due_date is null then 'no_due_date' end,
     case s.settlement when 'Unpaid' then 'unpaid' when 'Part paid' then 'part_paid' when 'Part paid and credited' then 'part_paid' when 'Part credited' then 'part_credited' when 'Paid' then 'paid' when 'Fully credited' then 'fully_credited' end,
     case when v.status='Draft' then case when v.review_stage='Draft' then 'draft' else 'pending' end when v.status='Void' then 'cancelled' end,
     case when v.billing='Recurring' then 'recurring' end],null) views
   from visible v cross join clock c left join settled s using(id,historical)
   where not ${summaryOnly} and (${query}='' or position(lower(${query}) in lower(concat_ws(' ',v.reference,v.company_name,v.firm_code,v.legal_name,v.etims_number,v.status,v.review_stage)))>0)
    and (${from}::date is null or case when ${basis}='due' then v.due_date else v.record_date end>=${from}::date)
    and (${to}::date is null or case when ${basis}='due' then v.due_date else v.record_date end<=${to}::date)
    and (${billing}::text is null or v.billing=${billing}::text) and (${source}::text is null or v.historical=(${source}::text='Previous system'))
  ), filtered as materialized (select * from based where ${view}::text=any(views)
  ), requested as materialized (
   select f.*,row_number() over(order by
     case when ${sort}='oldest' then f.record_date when ${sort}='due' then f.due_date end asc nulls last,
     case when ${sort}='balance' then f.balance when ${sort}='total' then f.total_amount end desc nulls last,
     case when ${sort}='client' then lower(f.company_name) end asc nulls last,f.record_date desc,f.id,f.historical) place
   from filtered f order by place limit ${limit} offset ${page*limit}
  ),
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
      where (r.firm_id is null or r.firm_id in (select x.firm_id from erp_private.firms x where erp_private.firm_allowed(x.firm_id))) and r.payment_date>=date_trunc('month',today) and r.payment_date<date_trunc('month',today)+interval '1 month'
      and (${firm}::uuid is null or r.firm_id=${firm}::uuid) and (${client}::uuid is null or r.client_id=${client}::uuid)
      and ${project===null}),0) else 0 end)) received
   from clock left join settled on true group by today
  )
  select (select count(*)::int from filtered) total,
   (select to_jsonb(summary) from summary) summary,
   (select coalesce(jsonb_object_agg(code,n),'{}'::jsonb) from (select code,count(*)::int n from based cross join lateral unnest(views) code group by code) k) counts,
   (select jsonb_build_object('invoiced',coalesce(sum(total_amount) filter(where status='Posted'),0),'balance',coalesce(sum(balance),0)) from filtered) matched,
   coalesce((select jsonb_agg(to_jsonb(r)-'views'-'place' order by place) from requested r),'[]'::jsonb) rows`;
 return {...result,page,page_size:limit,has_more:(page+1)*limit<result.total};
}
