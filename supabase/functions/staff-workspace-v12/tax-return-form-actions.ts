// Return form by iTax section (Tax & Returns working area, step 2, 17 Dec 2026): one read, tax_return_form_read.
// It lays out a tax period the way the iTax return reads, with internal checks and the blockers that stop Submit, using the same
// calculation (taxSummary) the filing pack uses. It never writes, and it does not touch the intake screens it points back to.
import {uuid} from './validation.mjs';
import {one} from './suite-actions.ts';
import {taxSummary} from './tax-review-actions.ts';
import {returnForm} from './tax-return-form-rules.mjs';
import {tbEffect,TRANSFER_SOURCE} from './tax-tb-rules.mjs';

export async function taxReturnFormAction(tx:any,a:any,p:any):Promise<any>{
 if(p.action!=='tax_return_form_read')return undefined;
 const c=one(await tx`select * from erp_private.tax_cases where case_id=${uuid(p.case_id)} and deleted_at is null and erp_private.project_allowed(project_id)`);
 const s=await taxSummary(tx,c),locked=['Locked','Filed'].includes(c.status);
 const result=locked?(c.review_snapshot?.result||c.result):s.result;
 // TB effect (step 4): the transfer journal drafted from this return, if any, and the client year that holds the period end.
 const j=(await tx`select j.journal_id,j.reference,j.status,j.journal_date from erp_private.ledger_sources s join erp_private.ledger_journals j using(journal_id) where s.source_kind=${TRANSFER_SOURCE} and s.source_key=${c.case_id}`)[0]||null;
 const jl=j?await tx`select account_code,debit,credit,description from erp_private.ledger_lines where journal_id=${j.journal_id} order by debit desc,account_code`:[];
 const ledger=(await tx`select lp.period_id,lp.project_id from erp_private.ledger_periods lp join erp_private.projects pr on pr.project_id=${c.project_id}
  where lp.client_id=pr.client_id and lp.starts_on<=${c.ends_on} and lp.ends_on>=${c.ends_on} and erp_private.project_allowed(lp.project_id) order by lp.starts_on desc limit 1`)[0]||null;
 const tb={...tbEffect({kind:c.kind,status:c.status,result,journal:j,lines:jl.map((x:any)=>({...x,debit:Number(x.debit),credit:Number(x.credit)}))}),ledger_period_id:ledger?.period_id||null,ledger_project_id:ledger?.project_id||null};
 return {tb,case_id:c.case_id,kind:c.kind,starts_on:c.starts_on,ends_on:c.ends_on,amendment_no:c.amendment_no,return_note:c.return_note||null,
  ...returnForm({kind:c.kind,rows:s.rows||[],result,inputs:c.inputs||{},issues:s.issues||[],status:c.status})};
}
