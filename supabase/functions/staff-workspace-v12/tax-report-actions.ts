// Tax period reports (Tax & Returns working area, step 6, 17 Dec 2026): one read, tax_report_read.
// Week, month, quarter (of the client's year), financial year or custom dates, with This period and Year to date from the client's
// own financial year start. Figures come from posted ledger lines on tax accounts, the returns recorded in the ERP and the payments
// linked to them. It never writes, and it makes no comparison with KRA pre-filled returns.
import {fail,uuid} from './validation.mjs';
import {one} from './suite-actions.ts';
import {financialYear} from './tax-area-rules.mjs';
import {TAX_ACCOUNTS} from './tax-payment-rules.mjs';
import {reportWindow,taxHeadReport,returnsReport,latestVersions,BASIS_LABEL} from './tax-report-rules.mjs';

const nairobiToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());

export async function taxReportAction(tx:any,a:any,p:any):Promise<any>{
 if(p.action!=='tax_report_read')return undefined;
 const cid=uuid(p.client_id),today=nairobiToday(),basis=String(p.basis||'month');
 const c=one(await tx`select client_id,company_name,kra_pin,year_end_month,year_end_day from erp_private.clients where client_id=${cid} and deleted_at is null and erp_private.client_allowed(client_id)`);
 const ledgerYears=(await tx`select period_id,project_id,starts_on::text starts_on,ends_on::text ends_on,erp_private.project_allowed(project_id) allowed from erp_private.ledger_periods where client_id=${cid} order by starts_on desc`);
 const anchor=basis==='custom'?String(p.to||''):String(p.on||today);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(anchor))fail(400,basis==='custom'?'Enter the start and end dates.':'Choose a date for the report.');
 const fy=financialYear({yearEndMonth:c.year_end_month,yearEndDay:c.year_end_day,ledgerYears,onDate:anchor});
 const w=reportWindow({basis,on:p.on||today,from:p.from,to:p.to,fy,today});
 if(w.problem)fail(400,w.problem);
 const lines=await tx`select l.account_code,j.journal_date::text journal_date,j.kind,l.debit::float8 debit,l.credit::float8 credit
  from erp_private.ledger_lines l join erp_private.ledger_journals j on j.journal_id=l.journal_id join erp_private.ledger_periods lp on lp.period_id=j.period_id
  where lp.client_id=${cid} and j.status='Posted' and erp_private.project_allowed(j.project_id) and l.account_code=any(${TAX_ACCOUNTS}::text[])
   and j.journal_date<=${w.ends_on}::date and (j.journal_date>=${w.ytd_starts_on}::date or (j.kind='Opening' and lp.starts_on=${w.ytd_starts_on}::date))`;
 const cases=latestVersions(await tx`select tc.case_id,tc.project_id,tc.kind,tc.starts_on::text starts_on,tc.ends_on::text ends_on,tc.status,tc.amendment_no,coalesce(tc.review_snapshot->'result',tc.result) result,
   f.filed_on::text filed_on,(select d.kra_due_date::text from erp_private.period_due_dates d where d.client_id=pr.client_id and d.status='CONFIRMED' and d.starts_on=tc.starts_on and d.ends_on=tc.ends_on limit 1) due_on
  from erp_private.tax_cases tc join erp_private.projects pr on pr.project_id=tc.project_id left join erp_private.tax_filings f on f.case_id=tc.case_id
  where pr.client_id=${cid} and tc.deleted_at is null and erp_private.project_allowed(tc.project_id) and tc.ends_on between ${w.ytd_starts_on}::date and ${w.ends_on}::date`);
 const ids=cases.map((x:any)=>x.case_id);
 const paidRows=ids.length?await tx`select case_id,sum(amount)::float8 paid from erp_private.tax_payment_links where case_id=any(${ids}::uuid[]) and removed_at is null group by case_id`:[];
 const paid=Object.fromEntries(paidRows.map((r:any)=>[r.case_id,r.paid]));
 const ledger=ledgerYears.find((y:any)=>y.allowed&&y.starts_on===fy.starts_on&&y.ends_on===fy.ends_on)||null;
 return {ledger:ledger&&{project_id:ledger.project_id,period_id:ledger.period_id},client:{client_id:c.client_id,company_name:c.company_name,kra_pin:c.kra_pin},financial_year:fy,window:{...w,basis_label:BASIS_LABEL[basis]},today,
  tax_heads:taxHeadReport(lines,w),returns:returnsReport(cases,paid,w,today),
  note:'Two columns only: This period and Year to date from the start of the client’s own financial year. Figures come from posted ledger lines on tax accounts and the returns and payments recorded in the ERP.'};
}
