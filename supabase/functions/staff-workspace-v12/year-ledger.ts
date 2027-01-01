import {trialBalance,profitReport} from './ledger-rules.mjs';
// The posted ledger of one financial year for the checks before filing: the trial balance and the profit. Read only.
// asOf: only entries dated up to this day, for a part of the year. It works as the ledger's own report does. It is kept apart so that ledger-actions.ts, which saves a client's year, stays unchanged.
export async function yearLedger(tx:any,projectId:string,start:string,end:string,asOf=end):Promise<any>{
 const l=(await tx`select period_id from erp_private.ledger_periods where project_id=${projectId} and starts_on=${start} and ends_on=${end}`)[0];if(!l)return null;
 const posted=await tx`select x.*,j.kind,j.journal_date,j.reference,j.reversal_of from erp_private.ledger_lines x join erp_private.ledger_journals j using(journal_id) where j.period_id=${l.period_id} and j.status='Posted' and j.journal_date<=${asOf} order by j.journal_date,j.reference,x.line_no`;
 const accounts=await tx`select * from erp_private.account_catalog order by code`,closing=new Set((await tx`select journal_id from erp_private.ledger_journals where period_id=${l.period_id} and kind='Year close'`).map((j:any)=>j.journal_id));
 return {tb:trialBalance(accounts,posted.filter((r:any)=>r.kind==='Opening'),posted.filter((r:any)=>r.kind!=='Opening')),profit:profitReport(posted.filter((r:any)=>r.kind!=='Opening'&&r.kind!=='Year close'&&!closing.has(r.reversal_of)))};
}
