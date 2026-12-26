import {vatLedgerBridge} from './vat-workpaper-rules.mjs';
export async function postedVatLedgerBridge(tx:any,c:any,result:any){
 const ledgers=await tx`select period_id from erp_private.ledger_periods where project_id=${c.project_id} and starts_on<=${c.starts_on} and ends_on>=${c.ends_on}`;
 if(ledgers.length!==1)return vatLedgerBridge({result,ledgerPresent:false});
 const period=ledgers[0].period_id;
 // Each posted line belongs to one journal: aggregate without joining the many-row ledger_sources.
 const rows=await tx`select ln.account_code,count(*)::int as line_count,
  coalesce(sum(ln.debit) filter(where j.journal_date<${c.starts_on}),0) as opening_debit,
  coalesce(sum(ln.credit) filter(where j.journal_date<${c.starts_on}),0) as opening_credit,
  coalesce(sum(ln.debit) filter(where j.journal_date>=${c.starts_on}),0) as movement_debit,
  coalesce(sum(ln.credit) filter(where j.journal_date>=${c.starts_on}),0) as movement_credit,
  coalesce(sum(ln.debit) filter(where j.journal_date>=${c.starts_on} and (j.kind='Sales' or (j.kind='Reversal' and prior.kind='Sales'))),0) as sales_debit,
  coalesce(sum(ln.credit) filter(where j.journal_date>=${c.starts_on} and (j.kind='Sales' or (j.kind='Reversal' and prior.kind='Sales'))),0) as sales_credit,
  coalesce(sum(ln.debit) filter(where j.journal_date>=${c.starts_on} and (j.kind='Purchases' or (j.kind='Reversal' and prior.kind='Purchases'))),0) as purchase_debit,
  coalesce(sum(ln.credit) filter(where j.journal_date>=${c.starts_on} and (j.kind='Purchases' or (j.kind='Reversal' and prior.kind='Purchases'))),0) as purchase_credit
  from erp_private.ledger_lines ln join erp_private.ledger_journals j using(journal_id)
  left join erp_private.ledger_journals prior on prior.journal_id=j.reversal_of
  where j.period_id=${period} and j.status='Posted' and j.journal_date<=${c.ends_on}
  group by ln.account_code`;
 const transfers=await tx`select j.status from erp_private.ledger_sources s join erp_private.ledger_journals j using(journal_id)
  where s.source_kind='Tax return transfer' and s.source_key=${c.case_id} and j.period_id=${period}`;
 const transferStatus=transfers.length===1?String(transfers[0].status):transfers.length>1?'Multiple transfers — review':Number(result?.eligible_input)||Number(result?.withholding_credit)?'Not recorded':'Not required';
 return vatLedgerBridge({result,accounts:rows,ledgerPresent:true,postedCount:rows.reduce((n:number,r:any)=>n+Number(r.line_count),0),transferStatus});
}
