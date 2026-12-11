// Returns strip (client file step 5c, 11 Dec 2026): one read that builds Card 2 "Obligations and returns" on the client Overview
// from the client's tax obligations, our filing records, confirmed KRA due dates and logged KRA notices. It changes nothing.
// Filing records follow their own access rules: a staff member sees the filings of the work they can see.
import {uuid} from './validation.mjs';
import {one} from './suite-actions.ts';
import {returnsStrip,CELL_STATES} from './returns-strip-rules.mjs';

const nairobiToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());

export async function clientReturnsAction(tx:any,a:any,p:any):Promise<any>{
 if(p.action!=='client_returns_read')return undefined;
 const cid=uuid(p.client_id),today=nairobiToday();
 const c=one(await tx`select client_id,year_end_month from erp_private.clients where client_id=${cid} and deleted_at is null and erp_private.client_allowed(client_id)`);
 const obligations=await tx`select obligation_code,registered,applicable from erp_private.client_tax_obligations
  where client_id=${cid} and is_selected and effective_from<=${today}::date and effective_to>=${today}::date`;
 const filings=await tx`select f.kind,f.starts_on,f.ends_on,f.filed_on,f.itax_reference,(tc.amends_case_id is not null) amendment
  from erp_private.tax_filings f left join erp_private.tax_cases tc on tc.case_id=f.case_id
  where f.client_id=${cid} and f.ends_on>=(${today}::date-interval '30 months')`;
 const dues=await tx`select filing_class,starts_on,ends_on,kra_due_date from erp_private.period_due_dates
  where client_id=${cid} and status='CONFIRMED' and kra_due_date is not null and ends_on>=(${today}::date-interval '14 months')`;
 const notices=await tx`select notice_type,tax_head,period_start,period_end,notice_date,deadline_date,status,notice_reference from erp_private.kra_cases
  where client_id=${cid} and (status in ('Open','Responded') or notice_date>=(${today}::date-interval '24 months'))`;
 return {client_id:cid,today,states:CELL_STATES,...returnsStrip({obligations,filings,dues,notices,yearEndMonth:c.year_end_month,today})};
}
