import {fail} from './validation.mjs';
import {vat3Schedules} from './vat3-rules.mjs';
import {workbook} from './workbook-file.ts';
import {vatReviewedRows,vatAllocationRows,vatPreparationStatus} from './vat-workpaper-rules.mjs';
const dateText=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v).slice(0,10);
// Internal VAT working paper; drafts remain available while iTax validation is outstanding.
export async function vat3File(c:any,client:any,staffNames:Map<string,string>,rows:any[],calculated:any,locked:boolean,ledger:any,externalLinked:boolean,reviewIssues:string[]=[]){
 if(c.kind!=='VAT')fail(400,'The VAT3 schedules are only available for a VAT case.');
 const reviewed=vatReviewedRows(rows,locked),safeRows=reviewed.filter((r:any)=>['Sales','Purchases','Expenditure'].includes(r.dataset));
 const v=vat3Schedules({rows:safeRows,result:calculated,inputs:c.inputs||{}});
 const allocated=vatAllocationRows({rows:reviewed,result:calculated});
 const eligible=allocated.filter((r:any)=>['Purchases','Expenditure'].includes(r.dataset)&&r.decision==='Eligible'),sum=(key:string)=>eligible.some((r:any)=>r[key]===null)?null:eligible.reduce((t:number,r:any)=>t+Math.round(Number(r[key]||0)*100),0)/100;
 const prep=vatPreparationStatus({result:calculated,inputs:c.inputs,locked,linked:externalLinked});
 const issues=[...reviewIssues,...v.issues],label=calculated.testing_only===true?'TESTING - NOT FOR FILING':locked?'Reviewed internal working paper':'DRAFT - NOT APPROVED';
 const bytes=await workbook([
  ['Start Here',['Read before using','Instruction'],[
   ['Purpose','VAT apportionment and accounting working paper; KRA return preparation schedules are separate from the accounting allocation.'],
   ['Use status',label],['KRA upload readiness','BLOCKED — no official upload file generated'],
   ['Important','Do not upload this workbook to iTax. Original invoice values are preserved. Use one accepted method in the official return and validate it separately.'],
   ['Client',client.company_name],['KRA PIN',client.kra_pin||'Not recorded'],['Return period',`${dateText(c.starts_on)} to ${dateText(c.ends_on)}`],['ERP case status',c.status],['Case reference',c.case_id],
   ['Reviewed by',staffNames.get(c.reviewed_by)||'Not recorded'],['Only reviewed lines',`Sales lines are included when confirmed and claimable purchases when eligible. Skipped from VAT schedules: ${v.counts.skipped.sales} sales, ${v.counts.skipped.purchases} purchases. ${rows.length-reviewed.length} source row(s) not yet approved or outside the reviewed set.`],
   ['External VAT3 comparison',prep.comparison],['Filing method',prep.method],['Posted ledger reconciliation',ledger.status],
   ['Tie-out',issues.length?'REVIEW REQUIRED':'Reviewed source schedules agree to the tax computation'],...issues.map((x:string)=>['Action required',x])
  ]],
  ['Accounting VAT allocation',['Dataset','Source row ID','Invoice / reference','Supplier PIN','Supplier','Invoice date','Original invoice ref','Original invoice date','Account code','VAT source decision','Attribution','Original net KES','Original VAT KES','Original gross KES','Source gross difference KES','Input before apportionment KES','Recoverable VAT KES','VAT not claimed KES','Proposed net cost incl. disallowed VAT KES','Note'],allocated.map((r:any)=>[r.dataset,r.row_id,r.invoice,r.pin,r.supplier,r.date,r.original_invoice,r.original_invoice_date,r.account_code,r.decision,r.attribution,r.net,r.source_vat,r.source_gross,r.gross_difference,r.before,r.claim,r.not_claimed,r.allocated_cost,r.note])],
  ['KRA claim preparation',['Invoice / reference','Supplier PIN','Supplier','Invoice date','Original invoice ref','Original invoice date','VAT review decision','Original net KES','Original VAT KES','Input before apportionment KES','Eligible input VAT KES','VAT not claimed KES','Credit note','Applicable method — confirm in iTax'],allocated.filter((r:any)=>['Purchases','Expenditure'].includes(r.dataset)&&(r.decision==='Eligible'||r.credit_note)).map((r:any)=>[r.invoice,r.pin,r.supplier,r.date,r.original_invoice,r.original_invoice_date,r.decision,r.net,r.source_vat,r.before,r.claim,r.not_claimed,r.credit_note?'Yes — retain mandatory declaration':'No',prep.method])],
  ['Allocation summary',['Metric','KES'],[['Eligible source net',sum('net')],['Eligible source VAT',sum('source_vat')],['Claimable input VAT',sum('claim')],['VAT not claimed',sum('not_claimed')],['Eligible purchase cost incl. non-recoverable VAT',sum('allocated_cost')],['Eligible source gross',sum('source_gross')],['Claim less reviewed tax case',sum('claim')==null?null:Math.round((Number(sum('claim'))-Number(calculated.eligible_input||0))*100)/100]]],
  ['KRA filing control',['Control','Status / instruction'],[['External comparison',prep.comparison],['Method',prep.method],['If using Section O','Use full eligible input before apportionment and report the directly exempt and common input in Section O.'],['If using restricted invoice claims','Use approved reduced claims only where the applicable official template permits; Section O apportionment must not be applied again.'],['Mandatory credit notes','Retain and reconcile mandatory credit notes; never silently omit or modify source identifiers.'],['Upload readiness','BLOCKED — this is not a validated KRA upload template'],['Control',prep.note]]],
  ['VAT control accounts',['Account code','Account','Opening credit less debit KES','Posted debit movement KES','Posted credit movement KES','Closing credit less debit KES'],ledger.accounts.map((r:any)=>[r.code,r.label,r.opening,r.debit,r.credit,r.closing])],
  ['VAT return to TB',['Check','Expected KES','Posted / actual KES','Difference KES'],[...ledger.checks.map((r:any)=>[r.label,r.expected,r.actual,r.difference]),['Status',ledger.status],['Tax transfer journal',ledger.transferStatus],['Basis',ledger.note||'Complete accounting postings and choose the covering financial-year ledger.']]],
  ...v.sheets]);
 return {bytes,mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',name:`${calculated.testing_only===true?'TESTING':locked?'REVIEWED':'DRAFT'}_VAT_Working_Paper_NOT_FOR_UPLOAD_${dateText(c.starts_on)}_${dateText(c.ends_on)}_${String(c.case_id).slice(0,8)}.xlsx`};
}
