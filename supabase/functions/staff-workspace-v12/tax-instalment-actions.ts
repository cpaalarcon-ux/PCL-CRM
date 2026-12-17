// Instalment tax planner (Tax & Returns working area, step 8, 17 Dec 2026): one read, tax_instalment_plan_read.
// It reads the client's financial year, last year's income tax from its filed or approved return, and the posted payments to the
// instalment tax account (10140). It never writes.
import {fail,uuid} from './validation.mjs';
import {one} from './suite-actions.ts';
import {financialYear} from './tax-area-rules.mjs';
import {amountDue} from './tax-payment-rules.mjs';
import {instalmentPlan,INSTALMENT_STATES} from './tax-instalment-rules.mjs';

const nairobiToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
const addDays=(s:string,n:number)=>{const d=new Date(s+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};

export async function taxInstalmentAction(tx:any,a:any,p:any):Promise<any>{
 if(p.action!=='tax_instalment_plan_read')return undefined;
 const cid=uuid(p.client_id),today=nairobiToday();
 const c=one(await tx`select client_id,company_name,year_end_month,year_end_day from erp_private.clients where client_id=${cid} and deleted_at is null and erp_private.client_allowed(client_id)`);
 const ledgerYears=await tx`select starts_on::text starts_on,ends_on::text ends_on from erp_private.ledger_periods where client_id=${cid}`;
 const endYear=p.year==null||p.year===''?null:Number(p.year);
 if(endYear!==null&&!(Number.isInteger(endYear)&&endYear>=2020&&endYear<=2100))fail(400,'Choose a financial year between 2020 and 2100.');
 const fy=financialYear({yearEndMonth:c.year_end_month,yearEndDay:c.year_end_day,ledgerYears,onDate:today,endYear});
 const prev=financialYear({yearEndMonth:c.year_end_month,yearEndDay:c.year_end_day,ledgerYears,onDate:addDays(fy.starts_on,-1)});
 const estimate=p.estimate===undefined||p.estimate===null||p.estimate===''?null:Number(p.estimate);
 if(estimate!==null&&!(isFinite(estimate)&&estimate>=0&&estimate<1e13))fail(400,'Enter the estimated tax as an amount in KES.');
 const prior=(await tx`select tc.case_id,tc.kind,tc.status,tc.amendment_no,coalesce(tc.review_snapshot->'result',tc.result) result from erp_private.tax_cases tc join erp_private.projects pr on pr.project_id=tc.project_id
  where pr.client_id=${cid} and tc.kind in ('Company','Partnership','Individual') and tc.status in ('Locked','Filed') and tc.deleted_at is null and erp_private.project_allowed(tc.project_id)
   and tc.ends_on between ${prev.starts_on}::date and ${prev.ends_on}::date order by tc.amendment_no desc limit 1`)[0]||null;
 const priorTax=prior?amountDue(prior.kind,prior.result):null;
 const payments=await tx`select j.journal_date::text date,(l.debit-l.credit)::float8 amount from erp_private.ledger_lines l join erp_private.ledger_journals j on j.journal_id=l.journal_id
  join erp_private.ledger_periods lp on lp.period_id=j.period_id where lp.client_id=${cid} and j.status='Posted' and j.kind<>'Opening' and l.account_code='10140'
   and erp_private.project_allowed(j.project_id) and j.journal_date between ${fy.starts_on}::date and ${fy.ends_on}::date`;
 return {financial_year:fy,previous_year:prev,prior_return:prior&&{case_id:prior.case_id,kind:prior.kind,status:prior.status,amendment_no:prior.amendment_no,tax:priorTax},
  states:INSTALMENT_STATES,...instalmentPlan({fy,estimate,priorTax,payments,today}),today};
}
