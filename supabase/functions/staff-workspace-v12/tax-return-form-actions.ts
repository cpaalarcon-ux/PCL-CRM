// Return form by iTax section (Tax & Returns working area, step 2, 17 Dec 2026): one read, tax_return_form_read.
// It lays out a tax period the way the iTax return reads, with internal checks and the blockers that stop Submit, using the same
// calculation (taxSummary) the filing pack uses. It never writes, and it does not touch the intake screens it points back to.
import {uuid} from './validation.mjs';
import {one} from './suite-actions.ts';
import {taxSummary} from './tax-review-actions.ts';
import {returnForm,internalRef,packWatermark,statutoryHistory,amendmentChain} from './tax-return-form-rules.mjs';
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
 // Filing pack identity and history (step 5): internal reference, SHA-256 of the locked snapshot, who did what, the iTax filing,
 // the amendment chain, sales/payroll amendments over the period and the statutory files (an earlier file is marked replaced).
 const info=one(await tx`select cl.client_id,cl.kra_pin,to_char(c.starts_on,'YYYY-MM') period_month,cl.company_name,erp_private.staff_name(${c.prepared_by}::uuid) preparer,erp_private.staff_name(${c.reviewed_by}::uuid) reviewer,
  case when ${locked} and c.review_snapshot is not null then encode(sha256(convert_to(c.review_snapshot::text,'UTF8')),'hex') end snapshot_sha256
  from erp_private.tax_cases c join erp_private.projects pr on pr.project_id=c.project_id join erp_private.clients cl on cl.client_id=pr.client_id where c.case_id=${c.case_id}`);
 const filing=(await tx`select filed_on::text filed_on,itax_reference,prn,acknowledgement_status from erp_private.tax_filings where case_id=${c.case_id}`)[0]||null;
 const self=c.self_approval_override_id?(await tx`select reason,created_at,erp_private.staff_name(partner_staff_id) partner_name from erp_private.self_approval_overrides where override_id=${c.self_approval_override_id}`)[0]||null:null;
 const chain=await tx`select c.case_id,c.amendment_no,c.amends_case_id,c.status,c.amendment_reason reason,c.reviewed_at,f.filed_on::text filed_on,f.itax_reference from erp_private.tax_cases c left join erp_private.tax_filings f on f.case_id=c.case_id
  where c.project_id=${c.project_id} and c.kind=${c.kind} and c.starts_on=${c.starts_on} and c.ends_on=${c.ends_on} and c.deleted_at is null`;
 const source=await tx`select amendment_id,kind,outcome,reason_type,reason,status,starts_on::text starts_on,ends_on::text ends_on,requested_at::text requested_at from erp_private.import_amendments
  where client_id=${info.client_id} and starts_on<=${c.ends_on} and ends_on>=${c.starts_on} order by requested_at`;
 const files=['PAYE','NSSF','SHIF'].includes(c.kind)?await tx`select export_id,file_kind,month::text month,row_count,content_sha256,generated_at::text generated_at,erp_private.staff_name(generated_by) generated_by_name from erp_private.statutory_file_exports
  where client_id=${info.client_id} and month between date_trunc('month',${c.starts_on}::date)::date and ${c.ends_on}::date order by generated_at`:[];
 const pack={internal_ref:internalRef({pin:info.kra_pin,kind:c.kind,starts_on:info.period_month,amendment_no:c.amendment_no}),snapshot_sha256:info.snapshot_sha256||null,
  watermark:packWatermark(c.status),client_name:info.company_name,kra_pin:info.kra_pin||null,status:c.status,prepared_by:info.preparer,submitted_at:c.submitted_at||null,
  reviewed_by:info.reviewer,reviewed_at:c.reviewed_at||null,review_note:c.review_note||null,self_approval:self,filing};
 const history={chain:amendmentChain(chain),source_amendments:source,statutory_files:statutoryHistory(files)};
 return {pack,history,tb,case_id:c.case_id,kind:c.kind,starts_on:c.starts_on,ends_on:c.ends_on,amendment_no:c.amendment_no,return_note:c.return_note||null,
  ...returnForm({kind:c.kind,rows:s.rows||[],result,inputs:c.inputs||{},issues:s.issues||[],status:c.status})};
}
