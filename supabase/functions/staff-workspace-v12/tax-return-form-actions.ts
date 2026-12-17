// Return form by iTax section (Tax & Returns working area, step 2, 17 Dec 2026): one read, tax_return_form_read.
// It lays out a tax period the way the iTax return reads, with internal checks and the blockers that stop Submit, using the same
// calculation (taxSummary) the filing pack uses. It never writes, and it does not touch the intake screens it points back to.
import {uuid} from './validation.mjs';
import {one} from './suite-actions.ts';
import {taxSummary} from './tax-review-actions.ts';
import {returnForm} from './tax-return-form-rules.mjs';

export async function taxReturnFormAction(tx:any,a:any,p:any):Promise<any>{
 if(p.action!=='tax_return_form_read')return undefined;
 const c=one(await tx`select * from erp_private.tax_cases where case_id=${uuid(p.case_id)} and deleted_at is null and erp_private.project_allowed(project_id)`);
 const s=await taxSummary(tx,c),locked=['Locked','Filed'].includes(c.status);
 const result=locked?(c.review_snapshot?.result||c.result):s.result;
 return {case_id:c.case_id,kind:c.kind,starts_on:c.starts_on,ends_on:c.ends_on,amendment_no:c.amendment_no,return_note:c.return_note||null,
  ...returnForm({kind:c.kind,rows:s.rows||[],result,inputs:c.inputs||{},issues:s.issues||[],status:c.status})};
}
