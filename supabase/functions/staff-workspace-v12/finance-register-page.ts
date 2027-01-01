// Each query produces only the columns needed to display one register.
import {emptyList} from './finance-list-rules.mjs';
export const financeRegisterRights:Record<string,string> = {
 credit_notes:'creditnote.view',
 receipts:'receipt.view',
 advances:'receipt.view',
 advance_movements:'receipt.view',
 recurring_fees:'fee.view',
 project_budgets:'wip.view',
};

export async function readFinanceRegisterPage(tx:any, {
 register, page, query, firm, previous, names, invoiceReferences, client=null, project=null, filters=emptyList, dueFees=[], rowLimit=null,
}:{register:string,page:number,query:string,firm:string|null,previous:boolean,names:boolean,invoiceReferences:boolean,client?:string|null,project?:string|null,filters?:any,dueFees?:string[],rowLimit?:number|null}) {
 const size=rowLimit??filters.size,{view,sort,from,to,source:origin}=filters;
 const belongs=(firmColumn:any,clientColumn:any,projectColumn=tx`null::uuid`)=>tx`
  (${firm}::uuid is null or ${firmColumn}=${firm}::uuid)
  and (${client}::uuid is null or ${clientColumn}=${client}::uuid)
  and (${project}::uuid is null or ${projectColumn}=${project}::uuid)`;
 // Row security on earlier billing follows the client, so the firm is checked here, as the billing reports do.
 const ownFirm=(column:any)=>tx`(${column} is null or ${column} in (select x.firm_id from erp_private.firms x where erp_private.firm_allowed(x.firm_id)))`;
 let source;
 // The state of each record, as its own list names it. A record can be in more than one view, for example an active fee that is also due.
 const views:Record<string,any>={
  credit_notes:tx`array[lower(r.status)]`,
  receipts:tx`array[case when r.status='Received' then 'received' else 'reversed' end]`,
  advance_movements:tx`array[lower(r.status)]`,
  project_budgets:tx`'{}'::text[]`,
 };
 if(register==='advances')views.advances=tx`array_remove(array[case when r.balance>0 then 'left' else 'used' end,case when r.balance>0 and r.applied+r.moved>0 then 'part_used' end],null)`;
 if(register==='recurring_fees')views.recurring_fees=tx`array_remove(array[case when r.status='Active' and r.ends_on<(now() at time zone 'Africa/Nairobi')::date then 'ended' else lower(r.status) end,case when r.id=any(string_to_array(${dueFees.join(',')},',')::uuid[]) then 'due' end],null)`;
 switch(register){
 case 'credit_notes':
  source=tx`
   select c.credit_note_id id,c.credit_date record_date,c.credit_note_number reference,c.client_id,c.firm_id,
    case when ${names} then cl.company_name end company_name,c.status,c.total_amount amount,
    case when ${invoiceReferences} then i.invoice_number end related_reference,
    c.reason_code description,c.etims_credit_note_no extra,'erp' origin
   from erp_private.invoice_credit_notes c left join erp_private.clients cl using(client_id)
   left join erp_private.invoices i using(invoice_id)
   where c.deleted_at is null and ${belongs(tx`c.firm_id`,tx`c.client_id`,tx`c.project_id`)}
   union all
   select d.doc_id,d.doc_date,d.reference,d.client_id,d.firm_id,cl.company_name,'Issued',d.total_amount,
    d.reverses_reference,'Previous system',null,'historical'
   from erp_private.prior_billing_documents d join erp_private.clients cl using(client_id)
   where ${previous} and ${ownFirm(tx`d.firm_id`)} and d.kind='Credit note' and ${belongs(tx`d.firm_id`,tx`d.client_id`)}`;
  break;
 case 'receipts':
  source=tx`
   select p.payment_id id,p.payment_date record_date,p.receipt_number reference,p.client_id,p.firm_id,
    case when ${names} then cl.company_name end company_name,
    case when p.reverses_id is not null then 'Reversal'
         when exists(select 1 from erp_private.payments x where x.reverses_id=p.payment_id) then 'Reversed' else 'Received' end status,
    p.amount,case when ${invoiceReferences} then i.invoice_number end related_reference,p.method description,p.reference extra,'erp' origin,null::uuid source_id
   from erp_private.payments p left join erp_private.clients cl using(client_id)
   left join erp_private.invoices i using(invoice_id)
   where (p.client_receipt_id is null or ${project}::uuid is not null) and ${belongs(tx`p.firm_id`,tx`p.client_id`,tx`p.project_id`)}
   union all
   select r.receipt_id,r.payment_date,r.receipt_number,r.client_id,r.firm_id,cl.company_name,
    case when r.reverses_id is not null then 'Reversal'
         when exists(select 1 from erp_private.prior_billing_receipts x where x.reverses_id=r.receipt_id) then 'Reversed' else 'Received' end,
    r.amount,d.reference,r.method,r.reference,'historical_receipt',r.doc_id
   from erp_private.prior_billing_receipts r join erp_private.prior_billing_documents d using(doc_id)
   join erp_private.clients cl on cl.client_id=r.client_id where ${previous} and ${ownFirm(tx`r.firm_id`)} and r.client_receipt_id is null and ${belongs(tx`r.firm_id`,tx`r.client_id`)}
   union all
   select r.client_receipt_id,r.received_date,r.receipt_number,r.client_id,r.firm_id,case when ${names} then cl.company_name end,case when r.reversed_on is null then 'Received' else 'Reversed' end,r.amount,
    case when ${invoiceReferences} then (select string_agg(x.ref,', ' order by x.ref) from (select i.invoice_number ref from erp_private.payments p join erp_private.invoices i using(invoice_id) where p.client_receipt_id=r.client_receipt_id and p.reverses_id is null
     union all select d.reference from erp_private.prior_billing_receipts q join erp_private.prior_billing_documents d using(doc_id) where q.client_receipt_id=r.client_receipt_id and q.reverses_id is null) x) end,
    r.method,coalesce(r.evidence_reference,'Document on file'),'client_receipt',null::uuid
   from erp_private.client_receipts r left join erp_private.clients cl using(client_id) where ${belongs(tx`r.firm_id`,tx`r.client_id`)}
   union all
   select d.doc_id,d.doc_date,d.reference,d.client_id,d.firm_id,cl.company_name,'Received',
    d.total_amount,null,d.method,case when x.ref_id is not null then concat_ws(' · ','Nexus reference '||x.nexus_reference,x.payment_reference) end,'historical',d.doc_id
   from erp_private.prior_billing_documents d join erp_private.clients cl using(client_id) left join erp_private.payment_refs x on x.doc_id=d.doc_id
   where ${previous} and ${ownFirm(tx`d.firm_id`)} and d.kind='Payment' and ${belongs(tx`d.firm_id`,tx`d.client_id`)}`;
  break;
 case 'advances':
  source=tx`
   select ad.advance_id id,ad.received_date record_date,ad.receipt_number reference,ad.client_id,ad.firm_id,
    case when ${names} then cl.company_name end company_name,
    case when erp_private.advance_balance(ad.advance_id)>0 then 'Available' else 'Allocated' end status,
    ad.amount,p.project_name related_reference,ad.method description,ad.reference extra,'erp' origin,
    erp_private.advance_balance(ad.advance_id) balance,
    coalesce((select sum(p.amount) from erp_private.payments p where p.advance_id=ad.advance_id),0) applied,
    coalesce((select sum(m.amount) from erp_private.advance_movements m where m.advance_id=ad.advance_id),0) moved
   from erp_private.client_advances ad left join erp_private.clients cl using(client_id)
   left join erp_private.projects p on p.project_id=ad.project_id where ${belongs(tx`ad.firm_id`,tx`ad.client_id`,tx`ad.project_id`)}`;
  break;
 case 'advance_movements':
  source=tx`
   select m.movement_id id,m.movement_date record_date,m.voucher_number reference,ad.client_id,m.firm_id,
    case when ${names} then cl.company_name end company_name,m.kind status,m.amount,
    ad.receipt_number related_reference,m.reason description,m.reference extra,'erp' origin,m.method,t.receipt_number destination_receipt,t.firm_id destination_firm
   from erp_private.advance_movements m join erp_private.client_advances ad on ad.advance_id=m.advance_id
   left join erp_private.client_advances t on t.advance_id=m.to_advance_id
   left join erp_private.clients cl on cl.client_id=m.client_id where ${belongs(tx`m.firm_id`,tx`m.client_id`,tx`ad.project_id`)}`;
  break;
 case 'project_budgets':
  source=tx`
   select b.budget_id id,b.effective_from record_date,null::text reference,p.client_id,p.handling_firm_id firm_id,
    case when ${names} then cl.company_name end company_name,'Budget version' status,b.agreed_fee amount,
    p.project_name related_reference,b.reason description,null::text extra,'erp' origin,
    b.project_id,b.budgeted_hours,b.budgeted_cost
   from erp_private.project_budgets b join erp_private.projects p using(project_id)
   left join erp_private.clients cl using(client_id)
   where p.deleted_at is null and ${belongs(tx`p.handling_firm_id`,tx`p.client_id`,tx`p.project_id`)}`;
  break;
 case 'recurring_fees':
  source=tx`
   select s.fee_schedule_id id,s.starts_on record_date,null::text reference,p.client_id,p.handling_firm_id firm_id,
    case when ${names} then cl.company_name end company_name,s.status,s.amount_ex_vat amount,
    p.project_name related_reference,s.description,s.frequency extra,'erp' origin,
    s.ends_on,s.status_reason,s.vat_rate,
    case when ${invoiceReferences} then (select count(*)::int from erp_private.invoices i where i.recurring_fee_schedule_id=s.fee_schedule_id and i.deleted_at is null) end invoice_count
   from erp_private.recurring_fee_schedules s join erp_private.projects p using(project_id)
   left join erp_private.clients cl using(client_id)
   where p.deleted_at is null and ${belongs(tx`p.handling_firm_id`,tx`p.client_id`,tx`p.project_id`)}`;
  break;
 default:
  throw Error('Unknown Finance register');
 }
 const [result]=await tx`
  with source as (${source}), based as materialized (
   select r.*,f.firm_code,${views[register]} views from source r left join erp_private.firms f using(firm_id)
   where (${query}='' or position(lower(${query}) in lower(concat_ws(' ',reference,related_reference,company_name,description,extra,status,f.firm_code)))>0)
    and (${from}::date is null or r.record_date>=${from}::date) and (${to}::date is null or r.record_date<=${to}::date)
    and (${origin}::text is null or (r.origin like 'historical%')=(${origin}::text='Previous system'))
  ), filtered as materialized (select * from based where ${view}::text='all' or ${view}::text=any(views)
  ), page as (
   select p.*,row_number() over(order by case when ${sort}='oldest' then record_date end asc nulls last,case when ${sort}='amount' then amount end desc nulls last,
    case when ${sort}='client' then lower(company_name) end asc nulls last,record_date desc,id,origin) place
   from filtered p order by place limit ${size} offset ${page*size}
  )
  select (select count(*)::int from filtered) total,
   (select coalesce(jsonb_object_agg(code,n),'{}'::jsonb) from (select 'all' code,count(*)::int n from based union all select code,count(*)::int from based cross join lateral unnest(views) code group by code) k) counts,
   coalesce((select jsonb_agg(to_jsonb(p)-'views'-'place' order by place) from page p),'[]'::jsonb) rows`;
 return {...result,page,page_size:size,has_more:(page+1)*size<result.total};
}
