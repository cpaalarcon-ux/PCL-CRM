// Client tax area and firm compliance calendar (Tax & Returns working area, step 1, 17 Dec 2026).
// Two reads, nothing else: tax_area_read builds one client's iTax-style tax area (obligations register, period list by the client's own
// financial year, filing and amendment history, latest iTax check and open notices); tax_calendar_read builds the firm's month grid.
// Both read records that the existing screens already reviewed or posted. They never create, change or post anything, and they do not
// touch data intake (Excel imports, direct entry, the credit register). Access follows the client and project access rules.
import {fail,uuid} from './validation.mjs';
import {one} from './suite-actions.ts';
import {PERIOD_STATES,ITAX_TABS,financialYear,obligationRegister,periodList,areaSummary,complianceCalendar,iso} from './tax-area-rules.mjs';

const nairobiToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());

export async function clientRecords(tx:any,ids:string[],from:string,to:string){
 const cases=await tx`select tc.case_id,tc.project_id,p.client_id,tc.kind,tc.starts_on,tc.ends_on,tc.status,tc.amendment_no,tc.amends_case_id,tc.amendment_reason,tc.filing_date
  from erp_private.tax_cases tc join erp_private.projects p on p.project_id=tc.project_id
  where p.client_id=any(${ids}::uuid[]) and tc.deleted_at is null and erp_private.project_allowed(tc.project_id) and tc.ends_on>=${from}::date and tc.starts_on<=${to}::date`;
 const filings=await tx`select f.case_id,f.client_id,f.filed_on,f.itax_reference,f.prn,f.acknowledgement_status from erp_private.tax_filings f
  where f.client_id=any(${ids}::uuid[]) and f.ends_on>=${from}::date and f.starts_on<=${to}::date`;
 const dues=await tx`select client_id,filing_class,starts_on,ends_on,kra_due_date from erp_private.period_due_dates
  where client_id=any(${ids}::uuid[]) and status='CONFIRMED' and kra_due_date is not null and ends_on>=${from}::date and starts_on<=${to}::date`;
 const declarations=await tx`select client_id,obligation_code,period_month from erp_private.source_declarations
  where client_id=any(${ids}::uuid[]) and status='Active' and period_month between ${from}::date and ${to}::date`;
 return {cases,filings,dues,declarations};
}

export async function taxAreaAction(tx:any,a:any,p:any):Promise<any>{
 if(p.action==='tax_area_read'){
  const cid=uuid(p.client_id),today=nairobiToday();
  const c=one(await tx`select client_id,company_name,trading_name,kra_pin,legal_entity_type,year_end_month,year_end_day from erp_private.clients
   where client_id=${cid} and deleted_at is null and erp_private.client_allowed(client_id)`);
  const ledgerYears=await tx`select starts_on,ends_on from erp_private.ledger_periods where client_id=${cid} order by starts_on desc`;
  const endYear=p.year==null||p.year===''?null:Number(p.year);
  if(endYear!==null&&!(Number.isInteger(endYear)&&endYear>=2020&&endYear<=2100))fail(400,'Choose a financial year between 2020 and 2100.');
  const fy=financialYear({yearEndMonth:c.year_end_month,yearEndDay:c.year_end_day,ledgerYears,onDate:today,endYear});
  const profile=(await tx`select profile_id,entity_type,residency,regime,status,effective_from,effective_to from erp_private.client_tax_profiles
   where client_id=${cid} and deleted_at is null order by (status='Verified') desc,effective_to desc limit 1`)[0]||null;
  const obligations=await tx`select obligation_code,registered,applicable,client_status,effective_from,effective_to,evidence_reference,is_selected
   from erp_private.client_tax_obligations where client_id=${cid} and is_selected`;
  const r=await clientRecords(tx,[cid],fy.starts_on,fy.ends_on);
  const groups=periodList({obligations,...r,fy,today});
  const check=(await tx`select itax_check_id,checked_on,tcc_status,tcc_serial,tcc_expires_on,refund_payable,payment_plan from erp_private.itax_checks
   where client_id=${cid} order by checked_on desc,created_at desc limit 1`)[0]||null;
  const balances=check?await tx`select tax_head,main_balance,penalty_interest,advance_payment from erp_private.itax_check_balances where itax_check_id=${check.itax_check_id} order by tax_head`:[];
  const notices=await tx`select case_id,notice_type,tax_head,notice_reference,period_start,period_end,notice_date,deadline_date,status from erp_private.kra_cases
   where client_id=${cid} and (status in ('Open','Responded') or notice_date>=(${today}::date-interval '24 months')) order by notice_date desc limit 50`;
  const years=[...new Set([...ledgerYears.map((l:any)=>Number(iso(l.ends_on).slice(0,4))),Number(fy.ends_on.slice(0,4)),Number(today.slice(0,4))])].sort((x,y)=>y-x);
  return {today,tabs:ITAX_TABS,states:PERIOD_STATES,
   client:{client_id:c.client_id,company_name:c.company_name,trading_name:c.trading_name,kra_pin:c.kra_pin,legal_entity_type:c.legal_entity_type,year_end_month:c.year_end_month,year_end_day:c.year_end_day},
   financial_year:fy,years,profile:profile&&{...profile,effective_from:iso(profile.effective_from),effective_to:iso(profile.effective_to)},
   register:obligationRegister(obligations,today),groups,summary:areaSummary(groups,today),
   itax_check:check&&{checked_on:iso(check.checked_on),tcc_status:check.tcc_status,tcc_serial:check.tcc_serial,tcc_expires_on:iso(check.tcc_expires_on),
    refund_payable:check.refund_payable,payment_plan:check.payment_plan,balances},
   notices:notices.map((n:any)=>({...n,period_start:iso(n.period_start),period_end:iso(n.period_end),notice_date:iso(n.notice_date),deadline_date:iso(n.deadline_date)}))};
 }
 if(p.action==='tax_calendar_read'){
  const today=nairobiToday(),month=p.month?String(p.month).slice(0,7):today.slice(0,7);
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))fail(400,'Choose a month as YYYY-MM.');
  const clients=await tx`select c.client_id,c.company_name,c.kra_pin,c.year_end_month,c.year_end_day from erp_private.clients c
   where c.deleted_at is null and erp_private.client_allowed(c.client_id)
   and exists(select 1 from erp_private.client_tax_obligations o where o.client_id=c.client_id and o.is_selected)
   order by c.company_name limit 1000`;
  if(!clients.length)return {...complianceCalendar({month,clients:[],cases:[],filings:[],dues:[],declarations:[],today}),today,states:PERIOD_STATES};
  const ids=clients.map((c:any)=>c.client_id);
  const obligations=await tx`select client_id,obligation_code,registered,applicable,client_status,effective_from,effective_to,is_selected
   from erp_private.client_tax_obligations where client_id=any(${ids}::uuid[]) and is_selected`;
  const ledgers=await tx`select client_id,starts_on,ends_on from erp_private.ledger_periods where client_id=any(${ids}::uuid[])`;
  // Annual returns due this month cover a year that ended up to 7 months earlier; monthly returns cover the month before.
  const from=`${Number(month.slice(0,4))-2}-01-01`,to=`${month}-28`;
  const r=await clientRecords(tx,ids,from,to);
  const list=clients.map((c:any)=>({...c,obligations:obligations.filter((o:any)=>o.client_id===c.client_id),ledgerYears:ledgers.filter((l:any)=>l.client_id===c.client_id)}));
  return {...complianceCalendar({month,clients:list,...r,today}),today,states:PERIOD_STATES};
 }
 return undefined;
}
