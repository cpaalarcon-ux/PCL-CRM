import ExcelJS from 'exceljs';
import {choice,fail,uuid} from './validation.mjs';
import {day,round,recurringFeePeriods} from './suite-rules.mjs';
import {today} from './suite-actions.ts';
import {executiveFileName} from './invoice-pdf.mjs';
// Every billing report, on screen or in Excel, is one list of rows with typed columns. The file holds every matching row, not the page on screen.
// Row security decides which invoices, clients and firms a person can see, so an export never holds more than the screens do.
export const REPORTS:Record<string,string>={invoices:'All client invoices',outstanding:'Outstanding invoices',ageing:'Debtors ageing',balances:'Balances by client',receipts:'Receipts',credit_notes:'Credit notes',
 firm_service:'Billing by firm and service',collections:'Collections by month',unused_credit:'Unused payments and credits',withholding:'Tax withheld',recurring:'Recurring invoices due',unbilled:'Work not yet invoiced'};
export const SETTLEMENTS=['Unpaid','Part paid','Part credited','Part paid and credited','Paid','Fully credited'];
export const BUCKETS=['Current','1-30','31-60','61-90','91+'];
export const bucketOf=(days:number)=>days<=0?BUCKETS[0]:days<=30?BUCKETS[1]:days<=60?BUCKETS[2]:days<=90?BUCKETS[3]:BUCKETS[4];
const MAX_ROWS=20000;
type Column={key:string,label:string,type?:'money'|'date'|'number',sum?:boolean};
const col=(key:string,label:string,type?:Column['type'],sum=type==='money'):Column=>({key,label,type,sum});
const both=(client:any,firm:any,f:any,tx:any)=>tx`(${f.firm}::uuid is null or ${firm}=${f.firm}::uuid) and (${f.client}::uuid is null or ${client}=${f.client}::uuid)`;
export async function reportFilters(tx:any,p:any){
 const on=p.as_at?day(p.as_at):today(),from=p.from?day(p.from):null,to=p.to?day(p.to):null;
 if(on>today())fail(400,'The balance date cannot be in the future.');if(from&&to&&to<from)fail(400,'The end date must be on or after the start date.');
 const query=String(p.query??'').trim();if(query.length>150)fail(400,'The search is too long.');
 return {on,from,to,query,firm:p.firm_id?uuid(p.firm_id):null,client:p.client_id?uuid(p.client_id):null,staff:p.staff_id?uuid(p.staff_id):null,service:String(p.service_code||'').slice(0,60)||null,
  source:p.source?choice(p.source,['Nexus','Previous system']):null,settlement:p.settlement?choice(p.settlement,SETTLEMENTS):null,bucket:p.bucket?choice(p.bucket,BUCKETS):null,overdue:p.overdue===true||p.overdue==='true',
  previous:(await tx`select erp_private.prior_billing_reader() ok`)[0]?.ok===true};
}
export type Filters=Awaited<ReturnType<typeof reportFilters>>;
// One row per posted invoice, whichever system issued it, with what had been taken off it by the balance date.
export async function invoiceFacts(tx:any,f:Filters):Promise<any[]>{
 const rows=await tx`with facts as materialized (
  select 'invoice' kind,i.invoice_id id,'Nexus' source,i.client_id,i.firm_id,i.invoice_number reference,i.invoice_date doc_date,i.due_date,i.total_amount total,erp_private.invoice_balance_at(i.invoice_id,${f.on}::date) balance,
   coalesce((select sum(p.amount) from erp_private.payments p where p.invoice_id=i.invoice_id and p.payment_date<=${f.on}::date),0) paid,
   coalesce((select sum(w.amount) from erp_private.client_withholdings w where w.invoice_id=i.invoice_id and w.status='Approved' and w.certificate_date<=${f.on}::date),0) withheld,
   array(select distinct l->>'service_code' from jsonb_array_elements(i.lines) l where l->>'service_code' is not null) services,i.description
  from erp_private.invoices i where i.status='Posted' and i.deleted_at is null and i.invoice_date<=${f.on}::date
  union all
  select 'previous',d.doc_id,'Previous system',d.client_id,d.firm_id,d.reference,d.doc_date,d.due_date,erp_private.prior_billing_total(d.doc_id),erp_private.prior_balance_at(d.doc_id,${f.on}::date),null::numeric,
   coalesce((select sum(w.amount) from erp_private.client_withholdings w where w.prior_doc_id=d.doc_id and w.status='Approved' and w.certificate_date<=${f.on}::date),0),
   case when d.source_detail->>'service_code' is null then '{}'::text[] else array[d.source_detail->>'service_code'] end,'Previous system'
  from erp_private.prior_billing_documents d where ${f.previous} and d.kind='Invoice' and d.firm_id is not null and erp_private.firm_allowed(d.firm_id) and d.doc_date<=${f.on}::date
 )
 select x.*,x.doc_date::text doc_date,coalesce(x.due_date,x.doc_date)::text due_date,c.company_name,c.legacy_client_key client_code,c.kra_pin,c.owner_staff_id,fm.firm_code,s.full_name responsible,
  coalesce((select string_agg(v.service_name,', ' order by v.service_name) from erp_private.services v where v.service_code=any(x.services)),x.description) service,
  coalesce((select -sum(j.owed_change) from erp_private.prior_billing_adjustments j where x.kind='previous' and j.doc_id=x.id and j.kind='Historical credit note' and j.effective_date<=${f.on}::date),0) historical_credit
 from facts x join erp_private.clients c using(client_id) join erp_private.firms fm on fm.firm_id=x.firm_id left join lateral (select erp_private.staff_name(c.owner_staff_id) full_name) s on true
 where x.total>0 and ${both(tx`x.client_id`,tx`x.firm_id`,f,tx)} and (${f.from}::date is null or x.doc_date>=${f.from}::date) and (${f.to}::date is null or x.doc_date<=${f.to}::date)
  and (${f.staff}::uuid is null or c.owner_staff_id=${f.staff}::uuid) and (${f.service}::text is null or ${f.service}=any(x.services)) and (${f.source}::text is null or x.source=${f.source})
  and (${f.query}='' or position(lower(${f.query}) in lower(concat_ws(' ',x.reference,c.company_name,c.kra_pin,c.legacy_client_key,fm.firm_code)))>0)
 order by x.doc_date desc,x.reference limit ${MAX_ROWS+1}`;
 if(rows.length>MAX_ROWS)fail(400,`More than ${MAX_ROWS} invoices match. Choose a firm or a shorter period.`);
 return rows.map((r:any)=>{
  const total=Number(r.total),balance=Number(r.balance),withheld=Number(r.withheld);
  const credited=r.kind==='invoice'?round(total-balance-Number(r.paid)-withheld):Number(r.historical_credit),paid=r.kind==='invoice'?Number(r.paid):round(total-balance-withheld-credited);
  const late=Math.round((Date.parse(f.on)-Date.parse(r.due_date))/86400000),settled=paid+withheld>0;
  const settlement=balance<=0?(credited>=total?'Fully credited':'Paid'):settled&&credited>0?'Part paid and credited':settled?'Part paid':credited>0?'Part credited':'Unpaid';
  return {...r,total,paid,withheld,credited,balance,settlement,posting:'Posted',days_overdue:balance>0?Math.max(0,late):0,bucket:bucketOf(late)};
 }).filter((r:any)=>(!f.settlement||r.settlement===f.settlement)&&(!f.bucket||r.balance>0&&r.bucket===f.bucket)&&(!f.overdue||r.balance>0&&r.days_overdue>0));
}
// Money that came in, once each: a shared receipt is one row, and using credit later is not new money.
const moneyRows=(tx:any,f:Filters)=>tx`select m.*,m.on_date::text on_date,c.company_name,c.kra_pin,fm.firm_code from (
  select 'Nexus' source,r.client_id,r.firm_id,r.receipt_number reference,r.received_date on_date,r.method,coalesce(r.evidence_reference,'Document on file') evidence,r.amount,case when r.reversed_on is null then 'Received' else 'Reversed later' end status,null::text nexus_reference from erp_private.client_receipts r
  union all select 'Nexus',r.client_id,r.firm_id,r.receipt_number||'/REV',r.reversed_on,r.method,'Reversal',-r.amount,'Reversal',null from erp_private.client_receipts r where r.reversed_on is not null
  union all select 'Nexus',p.client_id,p.firm_id,p.receipt_number,p.payment_date,p.method,p.reference,p.amount,case when p.reverses_id is null then 'Received' else 'Reversal' end,null from erp_private.payments p where p.client_receipt_id is null and p.advance_id is null
  union all select 'Nexus',q.client_id,q.firm_id,q.receipt_number,q.payment_date,q.method,q.reference,q.amount,case when q.reverses_id is null then 'Received' else 'Reversal' end,null from erp_private.prior_billing_receipts q where ${f.previous} and q.client_receipt_id is null and q.advance_id is null
  union all select 'Nexus',v.client_id,v.firm_id,v.receipt_number,v.received_date,v.method,v.reference,v.amount,'Received',null from erp_private.client_advances v where v.client_receipt_id is null and v.approval_id is null and v.method not in ('Transfer','Credit note')
  union all select 'Nexus',m.client_id,m.firm_id,m.voucher_number,m.movement_date,m.method,m.reference,-m.amount,'Refund',null from erp_private.advance_movements m where m.kind='Refund'
  union all select 'Previous system',d.client_id,d.firm_id,d.reference,d.doc_date,coalesce(d.method,''),coalesce(x.payment_reference,''),d.total_amount,'Received',x.nexus_reference from erp_private.prior_billing_documents d left join erp_private.payment_refs x on x.doc_id=d.doc_id where ${f.previous} and d.kind='Payment' and (d.firm_id is null or erp_private.firm_allowed(d.firm_id))
  union all select 'Previous system',j.client_id,j.firm_id,j.reference,j.effective_date,coalesce(j.method,''),j.evidence_type,-j.owed_change,'Received',null from erp_private.prior_billing_adjustments j where ${f.previous} and j.kind='Historical payment'
  ) m join erp_private.clients c using(client_id) left join erp_private.firms fm on fm.firm_id=m.firm_id
 where ${both(tx`m.client_id`,tx`m.firm_id`,f,tx)} and (${f.from}::date is null or m.on_date>=${f.from}::date) and (${f.to}::date is null or m.on_date<=${f.to}::date) and (${f.source}::text is null or m.source=${f.source}) and (${f.staff}::uuid is null or c.owner_staff_id=${f.staff}::uuid)
  and (${f.query}='' or position(lower(${f.query}) in lower(concat_ws(' ',m.reference,m.nexus_reference,m.evidence,c.company_name,c.kra_pin,fm.firm_code)))>0)
 order by m.on_date desc,m.reference limit ${MAX_ROWS}`;
export const heldRows=(tx:any,f:Filters)=>tx`select h.*,h.received_date::text received_date,c.company_name,c.kra_pin,fm.firm_code from (select a.advance_id,a.client_id,a.firm_id,a.receipt_number reference,a.received_date,a.method,a.purpose,a.amount,erp_private.advance_balance_at(a.advance_id,${f.on}::date) balance from erp_private.client_advances a) h
  join erp_private.clients c using(client_id) join erp_private.firms fm on fm.firm_id=h.firm_id where h.balance>0 and ${both(tx`h.client_id`,tx`h.firm_id`,f,tx)} and (${f.staff}::uuid is null or c.owner_staff_id=${f.staff}::uuid)
  and (${f.query}='' or position(lower(${f.query}) in lower(concat_ws(' ',h.reference,c.company_name,c.kra_pin,fm.firm_code)))>0) order by h.received_date,h.reference limit ${MAX_ROWS}`;
// Drafts a running schedule should already have, and completed tasks with no invoice line of their own on a project that bills by task.
export async function missedBilling(tx:any,f:Filters){
 const plans=await tx`select s.*,s.starts_on::text starts_on,s.ends_on::text ends_on,p.project_name,p.client_id,p.handling_firm_id firm_id,c.company_name,fm.firm_code,v.service_name,array(select i.recurring_period_start::text from erp_private.invoices i where i.recurring_fee_schedule_id=s.fee_schedule_id and i.deleted_at is null and i.status<>'Void') made
  from erp_private.recurring_fee_schedules s join erp_private.projects p using(project_id) join erp_private.clients c on c.client_id=p.client_id join erp_private.firms fm on fm.firm_id=p.handling_firm_id left join erp_private.services v on v.service_code=s.service_code
  where s.status='Active' and p.deleted_at is null and ${both(tx`p.client_id`,tx`p.handling_firm_id`,f,tx)} and (${f.staff}::uuid is null or c.owner_staff_id=${f.staff}::uuid) limit 2000`;
 return plans.flatMap((s:any)=>recurringFeePeriods(s.starts_on,s.ends_on,s.frequency,f.on,60).filter((x:any)=>!s.made.includes(x.period_start)).map((x:any)=>({what:'Recurring invoice not drafted',schedule_id:s.fee_schedule_id,project_id:s.project_id,client_id:s.client_id,firm_id:s.firm_id,company_name:s.company_name,firm_code:s.firm_code,
  project_name:s.project_name,service:s.service_name||s.description,frequency:s.frequency,on_date:x.period_start,period_end:x.period_end,amount:Number(s.amount_ex_vat)})));
}
const finishedWork=(tx:any,f:Filters)=>tx`select 'Completed task not invoiced' what,t.task_id,t.task_name,t.project_id,p.client_id,p.handling_firm_id firm_id,c.company_name,fm.firm_code,p.project_name,t.task_name service,coalesce(t.period_end,(t.updated_at at time zone 'Africa/Nairobi')::date)::text on_date,null::numeric amount
  from erp_private.tasks t join erp_private.projects p using(project_id) join erp_private.clients c on c.client_id=p.client_id join erp_private.firms fm on fm.firm_id=p.handling_firm_id
  where t.status='Completed' and t.deleted_at is null and p.deleted_at is null and erp_private.finance_allowed(p.project_id) and ${both(tx`p.client_id`,tx`p.handling_firm_id`,f,tx)} and (${f.staff}::uuid is null or c.owner_staff_id=${f.staff}::uuid)
   and coalesce(t.period_end,(t.updated_at at time zone 'Africa/Nairobi')::date) between coalesce(${f.from}::date,${f.on}::date-90) and coalesce(${f.to}::date,${f.on}::date)
   and not exists(select 1 from erp_private.recurring_fee_schedules s where s.project_id=p.project_id and s.status='Active')
   and not exists(select 1 from erp_private.invoices i where i.client_id=p.client_id and i.deleted_at is null and i.status<>'Void' and (exists(select 1 from jsonb_array_elements(i.lines) l where l->>'task_id'=t.task_id::text)
    or ((i.project_id=p.project_id or exists(select 1 from jsonb_array_elements(i.lines) l where l->>'project_id'=p.project_id::text)) and coalesce(t.period_end,(t.updated_at at time zone 'Africa/Nairobi')::date) between i.service_from and i.service_to)))
  order by 11 desc limit 2000`;
export async function clientBalances(tx:any,f:Filters){
 const open=(await invoiceFacts(tx,f)).filter(r=>r.balance>0),held=await heldRows(tx,f),map=new Map<string,any>();
 const at=(r:any)=>{const k=r.client_id+r.firm_id;if(!map.has(k))map.set(k,{client_id:r.client_id,firm_id:r.firm_id,company_name:r.company_name,firm_code:r.firm_code,kra_pin:r.kra_pin,open_count:0,open:0,overdue:0,oldest_days:0,unused_credit:0,...Object.fromEntries(BUCKETS.map(b=>[b,0]))});return map.get(k);};
 for(const r of open){const x=at(r);x.open_count++;x.open=round(x.open+r.balance);x[r.bucket]=round(x[r.bucket]+r.balance);if(r.days_overdue>0){x.overdue=round(x.overdue+r.balance);x.oldest_days=Math.max(x.oldest_days,r.days_overdue);}}
 for(const r of held){const x=at(r);x.unused_credit=round(x.unused_credit+Number(r.balance));}
 return [...map.values()].map(x=>({...x,not_yet_due:round(x.open-x.overdue),net_due:round(x.open-x.unused_credit)})).sort((x,y)=>y.net_due-x.net_due||x.company_name.localeCompare(y.company_name)||x.firm_code.localeCompare(y.firm_code));
}
const invoiceColumns=[col('firm_code','Firm'),col('company_name','Client'),col('client_code','Client code'),col('kra_pin','KRA PIN'),col('source','Source'),col('reference','Invoice'),col('doc_date','Invoice date','date'),col('due_date','Due date','date'),col('service','Service'),col('responsible','Responsible staff'),
 col('total','Invoice total','money'),col('paid','Paid','money'),col('withheld','Tax withheld','money'),col('credited','Credited','money'),col('balance','Balance','money'),col('posting','Status'),col('settlement','Settlement'),col('days_overdue','Days overdue','number',false)];
export async function billingReport(tx:any,kind:string,f:Filters):Promise<{title:string,columns:Column[],rows:any[]}>{
 const title=REPORTS[kind]||fail(400,'Choose a report.');
 if(kind==='invoices')return {title,columns:invoiceColumns,rows:await invoiceFacts(tx,f)};
 if(kind==='outstanding')return {title,columns:invoiceColumns,rows:(await invoiceFacts(tx,f)).filter(r=>r.balance>0).sort((x,y)=>y.days_overdue-x.days_overdue)};
 if(kind==='ageing')return {title,columns:[col('firm_code','Firm'),col('company_name','Client'),...BUCKETS.map(b=>col(b,b==='Current'?'Not yet due':b+' days','money')),col('open','Total owed','money'),col('unused_credit','Unused credit','money'),col('net_due','Net amount due','money')],rows:await clientBalances(tx,f)};
 if(kind==='balances')return {title,columns:[col('firm_code','Firm'),col('company_name','Client'),col('kra_pin','KRA PIN'),col('open_count','Open invoices','number',true),col('open','Total owed','money'),col('overdue','Overdue','money'),col('not_yet_due','Not yet due','money'),col('unused_credit','Unused credit','money'),col('net_due','Net amount due','money'),col('oldest_days','Oldest, days overdue','number',false)],rows:await clientBalances(tx,f)};
 if(kind==='receipts')return {title,columns:[col('firm_code','Firm'),col('company_name','Client'),col('source','Source'),col('reference','Receipt'),col('nexus_reference','Nexus reference'),col('on_date','Date','date'),col('method','Method'),col('evidence','Evidence'),col('status','Status'),col('amount','Amount','money')],rows:await moneyRows(tx,f)};
 if(kind==='collections'){
  const map=new Map<string,any>();for(const r of await moneyRows(tx,f)){const k=[r.on_date.slice(0,7),r.firm_code,r.source,r.method].join('|');const x=map.get(k)||{month:r.on_date.slice(0,7),firm_code:r.firm_code,source:r.source,method:r.method,count:0,amount:0};x.count++;x.amount=round(x.amount+Number(r.amount));map.set(k,x);}
  return {title,columns:[col('month','Month'),col('firm_code','Firm'),col('source','Source'),col('method','Method'),col('count','Entries','number',true),col('amount','Amount','money')],rows:[...map.values()].sort((x,y)=>y.month.localeCompare(x.month)||String(x.firm_code).localeCompare(String(y.firm_code)))};
 }
 if(kind==='credit_notes')return {title,columns:[col('firm_code','Firm'),col('company_name','Client'),col('source','Source'),col('reference','Credit note'),col('on_date','Date','date'),col('invoice','Invoice'),col('reason','Reason'),col('status','Status'),col('amount','Amount','money')],rows:await tx`
  select n.*,n.on_date::text on_date,c.company_name,fm.firm_code from (
   select 'Nexus' source,x.client_id,x.firm_id,coalesce(x.credit_note_number,'Draft') reference,x.credit_date on_date,i.invoice_number invoice,x.reason_code||': '||x.reason reason,x.status,x.total_amount amount from erp_private.invoice_credit_notes x left join erp_private.invoices i using(invoice_id) where x.deleted_at is null and x.status='Issued'
   union all select 'Previous system',d.client_id,d.firm_id,d.reference,d.doc_date,d.reverses_reference,'Previous system','Issued',d.total_amount from erp_private.prior_billing_documents d where ${f.previous} and d.kind='Credit note' and (d.firm_id is null or erp_private.firm_allowed(d.firm_id))
   union all select 'Previous system',j.client_id,j.firm_id,j.reference,j.effective_date,d.reference,j.reason,'Issued',-j.owed_change from erp_private.prior_billing_adjustments j join erp_private.prior_billing_documents d using(doc_id) where ${f.previous} and j.kind='Historical credit note') n
  join erp_private.clients c using(client_id) left join erp_private.firms fm on fm.firm_id=n.firm_id where ${both(tx`n.client_id`,tx`n.firm_id`,f,tx)} and (${f.from}::date is null or n.on_date>=${f.from}::date) and (${f.to}::date is null or n.on_date<=${f.to}::date) and (${f.source}::text is null or n.source=${f.source}) and (${f.staff}::uuid is null or c.owner_staff_id=${f.staff}::uuid)
   and (${f.query}='' or position(lower(${f.query}) in lower(concat_ws(' ',n.reference,n.invoice,c.company_name,fm.firm_code)))>0) order by n.on_date desc,n.reference limit ${MAX_ROWS}`};
 if(kind==='firm_service')return {title,columns:[col('firm_code','Firm'),col('service','Service'),col('invoices','Invoices','number',true),col('net','Billed before VAT','money'),col('credited','Credited before VAT','money'),col('left_net','After credits','money')],rows:(await tx`
  select fm.firm_code,coalesce(v.service_name,'No service recorded') service,count(distinct x.inv)::int invoices,sum(x.net) net,sum(x.credited) credited,sum(x.net)-sum(x.credited) left_net from (
   select i.firm_id,i.client_id,i.invoice_date d,i.invoice_id inv,l->>'service_code' code,(l->>'net')::numeric net,0::numeric credited from erp_private.invoices i cross join lateral jsonb_array_elements(i.lines) l where i.status='Posted' and i.deleted_at is null
   union all select n.firm_id,n.client_id,n.credit_date,null,l->>'service_code',0,(l->>'net')::numeric from erp_private.invoice_credit_notes n cross join lateral jsonb_array_elements(n.lines) l where n.status='Issued' and n.deleted_at is null) x
  join erp_private.firms fm on fm.firm_id=x.firm_id join erp_private.clients c on c.client_id=x.client_id left join erp_private.services v on v.service_code=x.code where ${both(tx`x.client_id`,tx`x.firm_id`,f,tx)} and (${f.from}::date is null or x.d>=${f.from}::date) and (${f.to}::date is null or x.d<=${f.to}::date) and (${f.service}::text is null or x.code=${f.service}) and (${f.staff}::uuid is null or c.owner_staff_id=${f.staff}::uuid) group by 1,2 order by 1,2`)};
 if(kind==='unused_credit')return {title,columns:[col('firm_code','Firm'),col('company_name','Client'),col('reference','Receipt'),col('received_date','Date','date'),col('method','Method'),col('purpose','Kept for'),col('amount','Received','money'),col('balance','Left','money')],rows:await heldRows(tx,f)};
 if(kind==='withholding')return {title,columns:[col('firm_code','Firm'),col('company_name','Client'),col('invoice','Invoice'),col('tax_kind','Tax'),col('certificate_number','Certificate'),col('on_date','Certificate date','date'),col('file','Certificate file'),col('status','Status'),col('amount','Amount','money')],rows:await tx`
  select w.client_id,w.firm_id,fm.firm_code,c.company_name,coalesce(i.invoice_number,d.reference) invoice,w.tax_kind,w.certificate_number,w.certificate_date::text on_date,case when w.evidence_document_id is null then 'Missing' else 'On file' end file,w.status,w.amount
  from erp_private.client_withholdings w join erp_private.clients c using(client_id) join erp_private.firms fm on fm.firm_id=w.firm_id left join erp_private.invoices i on i.invoice_id=w.invoice_id left join erp_private.prior_billing_documents d on d.doc_id=w.prior_doc_id
  where w.status in ('Submitted','Approved') and ${both(tx`w.client_id`,tx`w.firm_id`,f,tx)} and (${f.from}::date is null or w.certificate_date>=${f.from}::date) and (${f.to}::date is null or w.certificate_date<=${f.to}::date) and (${f.staff}::uuid is null or c.owner_staff_id=${f.staff}::uuid)
   and (${f.query}='' or position(lower(${f.query}) in lower(concat_ws(' ',w.certificate_number,i.invoice_number,d.reference,c.company_name)))>0) order by w.certificate_date desc limit ${MAX_ROWS}`};
 const match=(r:any)=>!f.query||[r.company_name,r.project_name,r.service,r.firm_code].join(' ').toLowerCase().includes(f.query.toLowerCase());
 const due=(await missedBilling(tx,f)).filter(match);
 if(kind==='recurring')return {title,columns:[col('firm_code','Firm'),col('company_name','Client'),col('project_name','Project'),col('service','Service'),col('frequency','Frequency'),col('on_date','Period from','date'),col('period_end','Period to','date'),col('amount','Fee before VAT','money')],rows:due};
 return {title,columns:[col('what','Finding'),col('firm_code','Firm'),col('company_name','Client'),col('project_name','Project'),col('service','Service or task'),col('on_date','Date','date'),col('amount','Fee before VAT','money')],rows:[...due,...(await finishedWork(tx,f)).filter(match)]};
}
export const totalsOf=(columns:Column[],rows:any[])=>Object.fromEntries(columns.filter(c=>c.sum).map(c=>[c.key,round(rows.reduce((s,r)=>s+Number(r[c.key]||0),0))]));
export async function filterWords(tx:any,f:Filters,dated=true){
 const out:string[]=[];
 const name=async(q:any)=>(await q)[0]?.n;
 out.push('Firm: '+(f.firm?await name(tx`select firm_code||' '||legal_name n from erp_private.firms where firm_id=${f.firm}`)||'':'All firms you can see'));
 if(f.client)out.push('Client: '+(await name(tx`select company_name n from erp_private.clients where client_id=${f.client}`)||''));
 if(f.from||f.to)out.push(`Dates: ${f.from||'start'} to ${f.to||f.on}`);
 if(f.service)out.push('Service: '+(await name(tx`select service_name n from erp_private.services where service_code=${f.service}`)||f.service));
 if(f.staff)out.push('Responsible staff: '+(await name(tx`select erp_private.staff_name(${f.staff}::uuid) n`)||''));
 if(f.source)out.push('Source: '+f.source);if(f.settlement)out.push('Settlement: '+f.settlement);if(f.bucket)out.push('Days past due: '+f.bucket);if(f.overdue)out.push('Overdue only');if(f.query)out.push('Search: '+f.query);
 if(dated)out.push('Balances as at '+f.on);
 return out;
}
const letters=(n:number):string=>n>26?letters(Math.floor((n-1)/26))+String.fromCharCode(65+(n-1)%26):String.fromCharCode(64+n);
export async function workbook(title:string,notes:string[],columns:Column[],rows:any[],foot:any[][]=[],currency='KES · '){
 const book=new ExcelJS.Workbook(),sheet=book.addWorksheet(title.slice(0,31).replace(/[\\/*?:[\]]/g,' ')),head=5;
 sheet.addRow([title]);sheet.addRow([notes.join(' · ')]);sheet.addRow([`${rows.length} row${rows.length===1?'':'s'} · ${currency}prepared ${today()}`]);sheet.addRow([]);sheet.addRow(columns.map(c=>c.label));
 // A real date and a real number, so Excel can sort, filter and add them.
 const cell=(c:Column,v:any)=>v===null||v===undefined||v===''?null:c.type==='date'?new Date(String(v).slice(0,10)+'T00:00:00Z'):c.type?Number(v):String(v);
 for(const r of rows)sheet.addRow(columns.map(c=>cell(c,r[c.key])));
 const last=head+rows.length,totals=totalsOf(columns,rows);
 if(rows.length){const line=sheet.addRow(columns.map((c,i)=>i===0?'Total':c.sum?{formula:`SUBTOTAL(109,${letters(i+1)}${head+1}:${letters(i+1)}${last})`,result:totals[c.key]}:null));line.font={bold:true};}
 for(const r of foot)sheet.addRow(r);
 columns.forEach((c,i)=>{const x=sheet.getColumn(i+1);x.width=c.type==='money'?16:c.type==='date'?13:c.type==='number'?12:['company_name','service','description','project_name','reason'].includes(c.key)?34:20;if(c.type==='money')x.numFmt='#,##0.00;(#,##0.00)';if(c.type==='date')x.numFmt='dd mmm yyyy';if(c.type==='number')x.numFmt='#,##0';});
 sheet.getRow(1).font={bold:true,size:14};const h=sheet.getRow(head);h.font={bold:true,color:{argb:'FFFFFFFF'}};h.eachCell((x:any)=>{x.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF0B3D2E'}};x.alignment={wrapText:true,vertical:'middle'};});
 sheet.views=[{state:'frozen',ySplit:head}];if(rows.length)sheet.autoFilter={from:{row:head,column:1},to:{row:last,column:columns.length}};
 const bytes=new Uint8Array(await book.xlsx.writeBuffer());let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));
 return btoa(s);
}
export const XLSX='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const ACTIONS=['billing_report','billing_report_export','billing_dashboard'];
export async function billingReportAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 const f=await reportFilters(tx,p);
 if(p.action==='billing_dashboard')return dashboard(tx,f);
 const kind=choice(p.report,Object.keys(REPORTS)),r=await billingReport(tx,kind,f),filters=await filterWords(tx,f,!['receipts','collections','credit_notes','firm_service','withholding'].includes(kind));
 if(p.action==='billing_report_export'){
  const base64=await workbook(r.title,filters,r.columns,r.rows);
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'invoices','BILLING_REPORT_EXPORT',${kind},${tx.json({report:kind,rows:r.rows.length,filters})})`;
  return {file_name:executiveFileName(r.title.toUpperCase(),'','PCL',f.from||f.on,f.to||f.on).replace(/\.pdf$/i,'')+'.xlsx',mime_type:XLSX,base64,rows:r.rows.length};
 }
 const page=p.page??0,size=50;if(!Number.isInteger(page)||page<0||page>10000)fail(400,'Invalid page.');
 return {report:kind,title:r.title,columns:r.columns,rows:r.rows.slice(page*size,(page+1)*size),total:r.rows.length,totals:totalsOf(r.columns,r.rows),filters,page,page_size:size,has_more:(page+1)*size<r.rows.length,as_at:f.on};
}
async function dashboard(tx:any,f:Filters){
 const month=f.on.slice(0,8)+'01',all=await invoiceFacts(tx,f),open=all.filter(r=>r.balance>0),late=open.filter(r=>r.days_overdue>0),sum=(l:any[],k:string)=>round(l.reduce((s,r)=>s+Number(r[k]||0),0));
 const held=await heldRows(tx,f),money=await moneyRows(tx,{...f,from:month,to:f.on,source:null}),billed=all.filter(r=>r.source==='Nexus'&&r.doc_date>=month),credits=(await billingReport(tx,'credit_notes',{...f,from:month,to:f.on})).rows.filter((r:any)=>r.source==='Nexus');
 const missed=await missedBilling(tx,f),work=await finishedWork(tx,f);
 return {as_at:f.on,month,billed:sum(billed,'total'),billed_count:billed.length,received:sum(money,'amount'),received_count:money.length,credited:sum(credits,'amount'),credited_count:credits.length,open:sum(open,'balance'),open_count:open.length,overdue:sum(late,'balance'),overdue_count:late.length,
  unused_credit:sum(held,'balance'),unused_count:held.length,net_due:round(sum(open,'balance')-sum(held,'balance')),ageing:BUCKETS.map(b=>({bucket:b,amount:sum(open.filter(r=>r.bucket===b),'balance'),count:open.filter(r=>r.bucket===b).length})),
  missed_count:missed.length,missed_amount:sum(missed,'amount'),work_count:work.length,
  firms:[...new Set(open.map(r=>r.firm_code))].sort().map(c=>({firm_code:c,firm_id:open.find(r=>r.firm_code===c).firm_id,open:sum(open.filter(r=>r.firm_code===c),'balance'),overdue:sum(late.filter(r=>r.firm_code===c),'balance')}))};
}
