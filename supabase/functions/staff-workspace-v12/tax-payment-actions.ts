// Tax payments linked to returns (Tax & Returns working area, step 3, 17 Dec 2026).
// tax_payments_read lists the client's bank lines mapped to tax accounts in the financial year (and the seven months after it, when
// annual tax is paid), the returns of the year and how much of each is paid. tax_payment_link and tax_payment_unlink record which return
// a bank line pays. A payment entered from the client's KRA ledger is linked there (kra-ledger-actions.ts) and counts in the returns here. Nothing here posts a journal or changes a bank line: the payment is already in the books through the bank close.
import {fail,uuid} from './validation.mjs';
import {one} from './suite-actions.ts';
import {financialYear,iso} from './tax-area-rules.mjs';
import {TAX_ACCOUNTS,paymentRegister,linkProblem} from './tax-payment-rules.mjs';

const nairobiToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
const plusMonths=(d:string,n:number)=>{const x=new Date(d+'T00:00:00Z');x.setUTCMonth(x.getUTCMonth()+n);return x.toISOString().slice(0,10);};

const paymentPageSize=25;
async function bankTaxRows(tx:any,cid:string,from:string,to:string,{ids=null,page=null}:{ids?:string[]|null,page?:number|null}={}){
 const [result]=await tx`with visible as materialized (
  select w.row_id,w.account_code,coalesce(nullif(w.normalized->>'date',''),b.period_end::text) as date,w.normalized->>'description' as description,
   w.normalized->>'reference' as reference,coalesce(nullif(w.normalized->>'debit','')::numeric,0) as debit
  from erp_private.workbook_rows w join erp_private.workbook_batches b using(batch_id)
  where w.client_id=${cid} and w.dataset='Bank' and b.archived_at is null and not w.is_split_parent
   and w.account_code=any(${tx.array([...TAX_ACCOUNTS])}::text[]) and coalesce(nullif(w.normalized->>'debit','')::numeric,0)>0
   and (${ids?tx.array(ids):null}::uuid[] is null or w.row_id=any(${ids?tx.array(ids):null}::uuid[]))
   and coalesce(nullif(w.normalized->>'date',''),b.period_end::text) between ${from} and ${to}
   and not exists(select 1 from erp_private.kra_payment_records k where k.bank_row_id=w.row_id and k.kind='Bank line' and k.withdrawn_at is null and erp_private.kra_payment_journal(k.line_id) is not null)
  ), requested as (
   select * from visible order by date desc,row_id limit ${page===null?2000:paymentPageSize} offset ${(page??0)*paymentPageSize}
  ), linked as (
   select sum(round(l.amount*100)) amount from (select bank_row_id,amount from erp_private.tax_payment_links where client_id=${cid} and removed_at is null
    union all select bank_row_id,amount from erp_private.wht_vat_remittances where client_id=${cid} and removed_at is null) l join visible v on v.row_id=l.bank_row_id
   where ${page!==null}
  ) select coalesce((select jsonb_agg(r order by r.date desc,r.row_id) from requested r),'[]'::jsonb) rows,
   case when ${page!==null} then (select count(*)::int from visible) end total,
   case when ${page!==null} then (select coalesce(sum(round(debit*100)),0)/100 from visible)::float8 end paid,
   case when ${page!==null} then (select (coalesce(sum(round(debit*100)),0)-coalesce((select amount from linked),0))/100 from visible)::float8 end unlinked`;
 return result;
}

export async function taxPaymentAction(tx:any,a:any,p:any):Promise<any>{
 if(p.action==='tax_payments_read'){
  const bankPage=p.bank_page??null,returnPage=p.return_page??null;
  for(const page of [bankPage,returnPage])if(page!==null&&(!Number.isInteger(page)||page<0||page>10000))fail(400,'Choose a valid Tax payments page.');
  const cid=uuid(p.client_id),today=nairobiToday();
  const c=one(await tx`select client_id,year_end_month,year_end_day from erp_private.clients where client_id=${cid} and deleted_at is null and erp_private.client_allowed(client_id)`);
  const ledgerYears=await tx`select starts_on,ends_on from erp_private.ledger_periods where client_id=${cid}`;
  const endYear=p.year==null||p.year===''?null:Number(p.year);
  if(endYear!==null&&!(Number.isInteger(endYear)&&endYear>=2020&&endYear<=2100))fail(400,'Choose a financial year between 2020 and 2100.');
  const fy=financialYear({yearEndMonth:c.year_end_month,yearEndDay:c.year_end_day,ledgerYears,onDate:today,endYear});
  const to=plusMonths(fy.ends_on,7);
  const bank=await bankTaxRows(tx,cid,fy.starts_on,to,{page:bankPage});
  const bankRows=bank.rows;
  const cases=await tx`select tc.case_id,tc.kind,tc.starts_on,tc.ends_on,tc.status,tc.amendment_no,case when tc.status in ('Locked','Filed') then coalesce(tc.review_snapshot->'result',tc.result) else tc.result end as result
   from erp_private.tax_cases tc join erp_private.projects pr on pr.project_id=tc.project_id
   where pr.client_id=${cid} and tc.deleted_at is null and erp_private.project_allowed(tc.project_id) and tc.ends_on>=${fy.starts_on}::date and tc.starts_on<=${fy.ends_on}::date`;
  const links=await tx`select link_id,case_id,bank_row_id,amount,prn,linked_at from erp_private.tax_payment_links where client_id=${cid} and removed_at is null
   and (case_id=any(${tx.array(cases.map((c:any)=>c.case_id))}::uuid[]) or bank_row_id=any(${tx.array(bankRows.map((row:any)=>row.row_id))}::uuid[]))`;
  // Payments of VAT withheld from suppliers are linked to a month of that schedule; the register shows them as linked and they pay no return.
  const schedule=bankRows.length?await tx`select link_id,bank_row_id,amount,prn,linked_at,to_char(period_month,'YYYY-MM') as month from erp_private.wht_vat_remittances where client_id=${cid} and removed_at is null and bank_row_id=any(${tx.array(bankRows.map((row:any)=>row.row_id))}::uuid[])`:[];
  const register=paymentRegister({bankRows,links:[...links,...schedule],cases}),allReturns=register.returns;
  const pagination=(page:number,total:number)=>({page,page_size:paymentPageSize,total,has_more:(page+1)*paymentPageSize<total});
  if(bankPage!==null)Object.assign(register.totals,{paid:bank.paid,unlinked:bank.unlinked});
  return {client_id:cid,financial_year:fy,window:{from:fy.starts_on,to},...register,
   ...(bankPage===null?{}:{bank_page:pagination(bankPage,bank.total)}),
   ...(returnPage===null?{}:{return_page:pagination(returnPage,allReturns.length),returns:allReturns.slice(returnPage*paymentPageSize,(returnPage+1)*paymentPageSize)}),
   cases:cases.map((x:any)=>({case_id:x.case_id,kind:x.kind,starts_on:iso(x.starts_on),ends_on:iso(x.ends_on),status:x.status,amendment_no:x.amendment_no}))};
 }
 if(p.action==='tax_payment_link'){
  const caseId=uuid(p.case_id),rowId=uuid(p.bank_row_id);
  const c=one(await tx`select tc.case_id,tc.kind,pr.client_id from erp_private.tax_cases tc join erp_private.projects pr on pr.project_id=tc.project_id
   where tc.case_id=${caseId} and tc.deleted_at is null and erp_private.project_allowed(tc.project_id) and erp_private.client_allowed(pr.client_id)`);
  const row=(await bankTaxRows(tx,c.client_id,'1900-01-01','2999-12-31',{ids:[rowId]})).rows[0];
  if(!row)fail(400,'Choose a bank line of this client that pays tax (mapped to a tax account and paid out).');
  const linked=(await tx`select coalesce((select sum(amount) from erp_private.tax_payment_links where bank_row_id=${rowId} and removed_at is null),0)+coalesce((select sum(amount) from erp_private.wht_vat_remittances where bank_row_id=${rowId} and removed_at is null),0) as s`)[0].s;
  const prn=typeof p.prn==='string'&&p.prn.trim()?p.prn.trim():null;
  const problem=linkProblem({kind:c.kind,accountCode:row.account_code,amount:p.amount,unlinked:Number(row.debit)-Number(linked),prn});
  if(problem)fail(400,problem);
  return one(await tx`insert into erp_private.tax_payment_links(client_id,case_id,bank_row_id,amount,prn,linked_by)
   values(${c.client_id},${caseId},${rowId},${Math.round(Number(p.amount)*100)/100},${prn},${a.staff_id}) returning link_id`);
 }
 if(p.action==='tax_payment_unlink'){
  const reason=typeof p.reason==='string'?p.reason.trim():'';
  if(reason.length<10||reason.length>1000)fail(400,'Say why this link is being removed (10 to 1,000 characters).');
  const l=one(await tx`select link_id from erp_private.tax_payment_links where link_id=${uuid(p.link_id)} and removed_at is null`);
  await tx`update erp_private.tax_payment_links set removed_by=${a.staff_id},removed_at=now(),removed_reason=${reason} where link_id=${l.link_id}`;
  return {ok:true};
 }
 return undefined;
}
