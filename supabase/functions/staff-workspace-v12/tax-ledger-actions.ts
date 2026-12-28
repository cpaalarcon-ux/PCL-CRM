// Tax & Returns, Ledger tab (28 Dec 2026): the returns of the client's own financial year, by tax head and month, with the payments linked to
// them, what iTax shows and the sign-off. tax_ledger_record saves one reading; tax_ledger_decide signs it off or returns it. The database
// functions in 20270224100000_tax_period_reconciliations.sql check who may act. Nothing here posts, files or links a payment.
import {fail,uuid,text,choice,date} from './validation.mjs';
import {one} from './suite-actions.ts';
import {financialYear,iso} from './tax-area-rules.mjs';
import {parseAmount} from './itax-check-rules.mjs';
import {ledgerPeriods,reconProblem,LEDGER_HEADS} from './tax-ledger-rules.mjs';

const nairobiToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());

async function periodsOf(tx:any,cid:string,from:string,to:string){
 const cases=await tx`select tc.case_id,tc.kind,tc.starts_on,tc.ends_on,tc.status,tc.amendment_no,case when tc.status in ('Locked','Filed') then coalesce(tc.review_snapshot->'result',tc.result) else tc.result end as result
  from erp_private.tax_cases tc join erp_private.projects pr on pr.project_id=tc.project_id
  where pr.client_id=${cid} and tc.deleted_at is null and erp_private.project_allowed(tc.project_id) and tc.ends_on>=${from}::date and tc.starts_on<=${to}::date`;
 if(!cases.length)return [];
 const links=await tx`select link_id,case_id,bank_row_id,amount,prn from erp_private.tax_payment_links where client_id=${cid} and removed_at is null
  and case_id=any(${tx.array(cases.map((c:any)=>c.case_id))}::uuid[])`;
 const recons=await tx`select r.recon_id,r.kind,r.starts_on::text starts_on,r.ends_on::text ends_on,r.tax_due::float8 tax_due,r.paid::float8 paid,r.nexus_balance::float8 nexus_balance,
   r.read_on::text read_on,r.itax_principal::float8 itax_principal,r.itax_penalty::float8 itax_penalty,r.itax_interest::float8 itax_interest,r.difference::float8 difference,
   r.itax_reference,r.explanation,r.status,r.prepared_by,erp_private.staff_name(r.prepared_by) prepared_by_name,
   to_char(r.prepared_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') prepared_at,erp_private.staff_name(r.decided_by) decided_by_name,
   (r.decided_at at time zone 'Africa/Nairobi')::date::text decided_on,r.decision_note,r.sole_practitioner
  from erp_private.tax_period_reconciliations r where r.client_id=${cid} and r.ends_on>=${from}::date and r.starts_on<=${to}::date`;
 return ledgerPeriods({cases,links,recons});
}

export async function taxLedgerAction(tx:any,a:any,p:any):Promise<any>{
 if(!['tax_ledger_read','tax_ledger_record','tax_ledger_decide'].includes(p.action))return undefined;
 if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Tax registers require an authorised staff preparer.');
 const today=nairobiToday();
 if(p.action==='tax_ledger_read'){
  const cid=uuid(p.client_id);
  const c=one(await tx`select client_id,year_end_month,year_end_day from erp_private.clients where client_id=${cid} and deleted_at is null and erp_private.client_allowed(client_id)`);
  const ledgerYears=await tx`select starts_on,ends_on from erp_private.ledger_periods where client_id=${cid}`;
  const endYear=p.year==null||p.year===''?null:Number(p.year);
  if(endYear!==null&&!(Number.isInteger(endYear)&&endYear>=2020&&endYear<=2100))fail(400,'Choose a financial year between 2020 and 2100.');
  const fy=financialYear({yearEndMonth:c.year_end_month,yearEndDay:c.year_end_day,ledgerYears,onDate:today,endYear});
  const periods=await periodsOf(tx,cid,fy.starts_on,fy.ends_on);
  return {client_id:cid,today,financial_year:fy,heads:LEDGER_HEADS.map(h=>h.head).filter(h=>periods.some((x:any)=>x.head===h)),
   periods:periods.map((x:any)=>({...x,recon:x.recon&&{...x.recon,mine:x.recon.prepared_by===a.staff_id}})),can_sign:['PARTNER','MANAGER'].includes(a.category_code)};
 }
 if(p.action==='tax_ledger_record'){
  const caseId=uuid(p.case_id);
  const c=one(await tx`select tc.kind,tc.starts_on,tc.ends_on,pr.client_id from erp_private.tax_cases tc join erp_private.projects pr on pr.project_id=tc.project_id
   where tc.case_id=${caseId} and tc.deleted_at is null and erp_private.project_allowed(tc.project_id) and erp_private.client_allowed(pr.client_id)`);
  const period=(await periodsOf(tx,c.client_id,iso(c.starts_on)!,iso(c.ends_on)!)).find((x:any)=>x.case_id===caseId);
  const amount=(v:any,blank:any)=>{const n=parseAmount(v,{blank});return Number.isNaN(n)?null:n;};
  const values:any={read_on:date(p.read_on||''),itax_principal:amount(p.itax_principal,null),itax_penalty:amount(p.itax_penalty,0),itax_interest:amount(p.itax_interest,0),
   itax_reference:text(String(p.itax_reference??''),120,false),explanation:text(String(p.explanation??''),1000,false)};
  const problem=reconProblem(period,values,today);
  if(problem)fail(400,problem);
  const [r]=await tx`select erp_private.tax_period_reconciliation_record(${caseId}::uuid,${tx.json({...values,tax_due:period!.due,paid:period!.paid})}::jsonb) recon_id`;
  return {ok:true,recon_id:r.recon_id};
 }
 const id=uuid(p.recon_id),decision=choice(p.decision,['Signed off','Returned']);
 const r=one(await tx`select client_id,starts_on,ends_on from erp_private.tax_period_reconciliations where recon_id=${id}`);
 const live=(await periodsOf(tx,r.client_id,iso(r.starts_on)!,iso(r.ends_on)!)).find((x:any)=>x.recon?.recon_id===id);
 if(decision==='Signed off'&&(!live||live.recon.stale))fail(409,'The return or its payments changed after this was recorded. Return it so that it can be recorded again.');
 const [d]=await tx`select erp_private.tax_period_reconciliation_decide(${id}::uuid,${decision},${text(String(p.note??''),1000,false)||null}) status`;
 return {ok:true,status:d.status};
}
