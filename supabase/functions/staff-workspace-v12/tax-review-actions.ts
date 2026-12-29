import {pendingPurchases} from './purchase-pending.ts';
import {assertCreditApproval,assertCreditClaimLimit,creditDateConflicts,currentCreditCheck,priorPeriodCredit,readCreditClaimEvidence} from './purchase-credit-rules.mjs';
import {ageingReport} from './credit-ageing.mjs';
import {summarySalesRows,effectiveImports,confirmPeriodImport,salesSourceCoverage} from './period-import-actions.ts';
import {stagingRates,preferredRates} from './testing-rates.mjs';
import {sourceChecklist} from './source-checklist.mjs';
import {taxKinds,pickRate,profileIssues,keys,testRate,payrollFromRules,simpleTax,vatRuleCheck,legalReviewIssues} from './tax-registry.mjs';
import {fail,text,uuid,choice,revision,date} from './validation.mjs';
import {range,day,number,amount,round,filingKinds,vatCalculation,incomeCalculation,payrollCalculation} from './suite-rules.mjs';
import {creditCarry,creditMovement,pendingCarry,carryRegisterType} from './credit-carry-rules.mjs';
import {vatAccountingReconciliationIssues} from './vat3-rules.mjs';
import {supplyRatio,appliedRatio,apportionClaims,apportionmentSummary,apportionmentIssues,ATTRIBUTIONS,parseVatStatutoryReview,vatStatutoryReviewIssues,vat3Reconciliation,manualVatRatioReviewAllowed,apportionmentNeedsIndependentApproval} from './vat-apportionment-rules.mjs';
import {one,leader,today} from './suite-actions.ts';
import {assertSupportedPeriod} from './supported-period.ts';
import {annualTaxLedgerControl} from './ledger-actions.ts';
import {stockGateIssues} from './stock-vat.ts';
import {assertSummaryViewed} from './upload-summary-gate.ts';
import {sourceTotals,rulesStatus,rowFingerprint,appliedRateSummary} from './snapshot-rules.mjs';
import {overrideRequested,recordSelfApproval} from './self-approval.ts';
import {readPagedWorkspaceProjects} from './workspace-read.ts';
import {annualReturnWarnings} from './etims-week-actions.ts';
import {ANNUAL,addBack,afterSplit,basisCovers,strictYear} from './prefiling-rules.mjs';
// The latest comparison of the year's purchases with the client's eTIMS exports: the lines it did not find, and the revision they had then.
export async function missingFromExport(tx:any,projectId:string,start:string,end:string){
 const c=(await tx`select check_id,documents,months,missing,checked_at,erp_private.staff_name(checked_by) checked_by_name from erp_private.etims_support_checks where project_id=${projectId}::uuid and starts_on=${start}::date and ends_on=${end}::date order by checked_at desc limit 1`)[0]||null;
 return {check:c,missing:new Map((c?.missing||[]).map((x:any)=>[x.row_id,x.revision]))};
}
const dateText=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v).slice(0,10);
const editor=(a:any)=>{if(!['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code))fail(403,'A Supervisor, Manager or Partner must review this work.');};
const fresh=(r:any,p:any)=>{if(String(r.revision)!==revision(p.revision))fail(409,'This record changed. Refresh before saving.');};
const money2=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
export async function selfReturnAvailable(tx:any):Promise<boolean>{return !!(await tx`select erp_private.tax_return_self_approval_available() ok`)[0]?.ok;}
export async function taxSummary(tx:any,c:any){
 if(['Locked','Filed'].includes(c.status)&&c.review_snapshot){const x=c.review_snapshot;return {result:x.result,open_items:(await tx`select erp_private.filing_items_state(${c.case_id}::uuid) s`)[0]?.s||null,issues:[],rows:x.rows||[],batches:x.batches||[],findings:x.findings||[],rate:x.rate,applied_rates:x.applied_rates||[x.rate].filter(Boolean),profile:x.profile,reconciliation:x.reconciliation||null,source_application:x.source_application||null,source_count:(x.batches||[]).reduce((n:number,b:any)=>n+b.source_count,0),rejected_count:0,unreviewed:0,unmapped:0};}
 const project=one(await tx`select client_id from erp_private.projects where project_id=${c.project_id}`);
 const profiles=await tx`select * from erp_private.client_tax_profiles where client_id=${project.client_id} and status='Verified' and deleted_at is null and effective_from<=${c.starts_on} and effective_to>=${c.ends_on}`;
 const profile=profiles.length===1?profiles[0]:null;
 const available=stagingRates(await tx`select * from erp_private.tax_rates where status in('Approved','Testing') and deleted_at is null`,Deno.env.get('SUPABASE_URL')||'');
 const applied:any[]=[];const rules:any={};const ruleIssues:string[]=[];
 const use=(key:string,start=dateText(c.starts_on),end=dateText(c.ends_on))=>{try{const r=pickRate(preferredRates(available,key,start,end),key,start,end);if(!applied.some(x=>x.rate_id===r.rate_id))applied.push(r);return r;}catch(e){ruleIssues.push((e as Error).message);return null;}};
 const useSchedule=c.kind==='WHT'&&c.inputs.use_schedule===true;
 const whtLines=useSchedule?await tx`select payment_code,payment_label,rate,taxable_amount,tax_withheld,certificate_issued from erp_private.withholding_lines where project_id=${c.project_id} and status='Active' and payment_date between ${c.starts_on} and ${c.ends_on} order by payment_date,line_id`:[];
 const needed=[...((keys as any)[c.kind]||[])];if(c.kind==='WHT'){if(useSchedule){if(!whtLines.length)ruleIssues.push('No withholding lines are recorded for this period. Add them on the purchases screen or the withholding schedule.');for(const code of new Set(whtLines.map((x:any)=>x.payment_code)))needed.push(code as string);}else if(c.inputs.payment_code)needed.push(c.inputs.payment_code);else ruleIssues.push('Select a WHT payment category.');}
 for(const key of needed){const r=use(key);if(r){if(c.kind==='WHT'&&r.tax_type!=='Withholding tax')ruleIssues.push('Select a withholding-tax payment rule.');else rules[key]=r;}}

 const batches=await tx`select * from erp_private.workbook_batches where project_id=${c.project_id} and archived_at is null and period_start<=${c.ends_on} and period_end>=${c.starts_on}`;
 const rows=await tx`select r.*,v.decision,v.deductible_percentage,v.input_attribution,v.source_revision,v.reviewed_by,v.vat_rate_key,v.vat_difference_reason,v.income_treatment,v.credit_checked_by,v.credit_checked_revision,v.credit_claim_evidence,b.period_start,b.period_end,b.uploaded_by
  from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) left join erp_private.tax_row_reviews v on v.row_id=r.row_id
  where r.project_id=${c.project_id} and b.archived_at is null and not r.is_split_parent and r.dataset<>'POS' and b.period_start>=${c.starts_on} and b.period_end<=${c.ends_on} order by r.source_row limit 10001`;
 // VAT uses eTIMS evidence only. Z/POS imports remain in the bank comparison.
 const summaryRows=await summarySalesRows(tx,c.project_id,dateText(c.starts_on),dateText(c.ends_on),{includeSubmitted:true,sourceTypes:['ETIMS']});rows.push(...summaryRows);
 const summaryImports=effectiveImports(await tx`select * from erp_private.period_imports where project_id=${c.project_id} and kind='Sales' and source_type='ETIMS' and status in ('Confirmed','Submitted') and starts_on<=${c.ends_on} and ends_on>=${c.starts_on}`);
 for(const s of summaryImports)batches.push({batch_id:s.import_id,dataset:'Sales',period_start:s.starts_on,period_end:s.ends_on,source_count:Number(s.payload?.source_count||s.payload?.groups?.length||0),new_count:Number(s.payload?.groups?.length||0),rejected_count:0});
 if(rows.length>10000)fail(400,'Split the tax review into smaller periods (maximum 10,000 rows per case).');
 const issues:string[]=profileIssues(profile,{...c,starts_on:dateText(c.starts_on),ends_on:dateText(c.ends_on)});// Only the sources a tax actually reads can block it: PAYE reads the payroll summary alone, and WHT reads purchases and expenditure (finding 52).
 const crossingDatasets:string[]|null=c.kind==='PAYE'?[]:c.kind==='WHT'?['Purchases','Expenditure','Non-eTIMS']:null;
 if(batches.some((b:any)=>(!crossingDatasets||crossingDatasets.includes(b.dataset))&&(dateText(b.period_start)<dateText(c.starts_on)||dateText(b.period_end)>dateText(c.ends_on))))issues.push('An imported batch crosses this case period. Use matching period boundaries.');
 if(c.kind==='VAT'){
  const coverage=await salesSourceCoverage(tx,c.project_id,dateText(c.starts_on),dateText(c.ends_on),'ETIMS');
  const detailed=batches.some((b:any)=>b.dataset==='Sales'&&dateText(b.period_start)<=dateText(c.starts_on)&&dateText(b.period_end)>=dateText(c.ends_on));
  if(!coverage.complete&&!detailed)issues.push(`Complete eTIMS coverage is required for this VAT period: ${coverage.covered_days} of ${coverage.required_days} days are covered. Z/POS cannot satisfy the VAT sales-source check.`);
 }
 if(c.kind==='TOT'){
  const dailySales=rows.filter((r:any)=>r.dataset==='Sales'&&!r.is_period_summary),dailyPurchases=rows.filter((r:any)=>['Purchases','Expenditure','Non-eTIMS'].includes(r.dataset)&&!r.is_period_summary);
  if(c.inputs.gross_receipts==null||c.inputs.gross_receipts==='')issues.push('Enter the covered gross-sales base from the daily sales register; a missing amount is not zero.');
  if(!c.inputs.eligibility_confirmed)issues.push('Confirm that the client, covered income and period meet the reviewed TOT conditions.');
  if(!c.inputs.evidence_reference)issues.push('Link the dated TOT eligibility and gross-sales basis review.');
  if(!c.inputs.daily_sales_register_document_id)issues.push('Link the daily gross-sales register for this period.');
  if(!c.inputs.daily_purchases_register_document_id)issues.push('Link the daily purchases register for this period.');
  // KRA's simplified TOT record-keeping is daily sales and purchase records.
  // A small trader may keep daily totals rather than transaction-level books;
  // the attached registers are the evidence, while eTIMS invoicing remains a
  // separate obligation and is not duplicated as a second TOT bookkeeping step.
  for(const r of [...dailySales,...dailyPurchases]){
   const d=dateText(r.normalized?.date||'');
   if(!d||d<c.starts_on||d>c.ends_on)issues.push(`TOT daily-register row ${r.source_row}: enter a transaction date within the return period.`);
  }
  if(c.inputs.no_sales_for_period&&Number(c.inputs.gross_receipts||0)!==0)issues.push('A period marked no sales must have a zero covered gross-sales base.');
  for(const key of ['daily_sales_register_document_id','daily_purchases_register_document_id'])if(c.inputs[key]){const linked=await tx`select document_id from erp_private.documents where document_id=${uuid(c.inputs[key])} and project_id=${c.project_id} and archived_at is null and deleted_at is null`;if(!linked.length)issues.push('A selected daily register document is unavailable or belongs to another project.');}
 }
 // Items of this period that are still open (20270227100000). Only when a Partner's written reason names every one of them does the working go on without those lines: they are listed, never claimed and never posted.
 const open_items=(await tx`select erp_private.filing_items_state(${c.case_id}::uuid) s`)[0]?.s||null;
 const leftOpen=new Set<string>(open_items?.covered?open_items.items.filter((x:any)=>x.severity==='Blocking'&&x.row_id).map((x:any)=>x.row_id):[]);
 const pending_information=await pendingPurchases(tx,c.project_id,dateText(c.starts_on),dateText(c.ends_on));
 const pendingHistory=Number((await tx`select count(*)::int n from erp_private.workbook_rejections r join erp_private.workbook_batches b using(batch_id) where b.project_id=${c.project_id} and b.archived_at is null and b.period_start<=${c.ends_on} and b.period_end>=${c.starts_on} and r.raw_values ? '_pending_purchase'`)[0].n);
 const rejected=batches.reduce((s:number,b:any)=>s+b.rejected_count,0)-pendingHistory;
 // An upload whose every row was rejected staged nothing, so removing it loses nothing. It is listed so the reviewer can remove it in one step (the same removal as the Documents list: the file, rows and history stay in Archived sources, with a reason). An upload that holds rows, or pending credit notes, is never listed.
 const rejected_uploads=await tx`select b.batch_id,b.document_id,b.sheet_name,b.dataset,b.rejected_count,d.file_name from erp_private.workbook_batches b join erp_private.documents d on d.document_id=b.document_id
  where b.project_id=${c.project_id} and b.archived_at is null and d.archived_at is null and d.deleted_at is null and b.period_start<=${c.ends_on} and b.period_end>=${c.starts_on} and b.rejected_count>0
  and not exists(select 1 from erp_private.workbook_rows r where r.batch_id=b.batch_id) and not exists(select 1 from erp_private.workbook_rejections x where x.batch_id=b.batch_id and x.raw_values ? '_pending_purchase') order by b.created_at`;
 if(pending_information.total&&!open_items?.covered&&['VAT','Company','Individual','Partnership'].includes(c.kind)){const ag=ageingReport(pending_information.rows,new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date()));issues.push(`${pending_information.total} credit note(s) are Pending information and excluded from this working: net KES ${pending_information.net.toFixed(2)}, VAT KES ${pending_information.vat.toFixed(2)}, gross KES ${pending_information.gross.toFixed(2)}${ag.overdue.count?`; ${ag.overdue.count} older than ${ag.alert_days} days`:''}. Supply original invoice details and reupload before submitting this tax case; the totals are incomplete until then.`);}
 // From 2026 an annual return adds back each expense with no eTIMS support, so an unapproved ground does not hold it.
 const strict=ANNUAL.includes(c.kind)&&strictYear(dateText(c.ends_on));let unsupported:any=null;
 if(['VAT','Company','Individual','Partnership'].includes(c.kind)){
  const codes=[...new Set(rows.filter((r:any)=>r.dataset==='Non-eTIMS'&&r.review_details?.basis_code).map((r:any)=>String(r.review_details.basis_code)))];
  const grounds=new Map<string,any>(codes.length?(await tx`select basis_code,status,effective_from,effective_to from erp_private.non_etims_bases where basis_code=any(${tx.array(codes)}::text[])`).map((b:any)=>[b.basis_code,b]):[]);
  if(strict)unsupported=addBack(rows.filter((r:any)=>!leftOpen.has(r.row_id)),grounds,(await missingFromExport(tx,c.project_id,dateText(c.starts_on),dateText(c.ends_on))).missing);
  if(unsupported)unsupported=afterSplit(unsupported,(await tx`select stock_total,unsold,status from erp_private.stock_addback_splits where project_id=${c.project_id} and ends_on=${dateText(c.ends_on)}::date order by prepared_at desc limit 1`)[0]||null);
  else if(codes.length){
   const states=new Map((await tx`select basis_code,status from erp_private.non_etims_bases where basis_code=any(${tx.array(codes)}::text[])`).map((b:any)=>[b.basis_code,b.status]));
   const unapproved=rows.filter((r:any)=>r.dataset==='Non-eTIMS'&&r.review_details?.basis_code&&states.get(String(r.review_details.basis_code))!=='Active');
   if(unapproved.length){const net=unapproved.reduce((s:number,r:any)=>s+Number(r.normalized?.amount||0),0),vat=unapproved.reduce((s:number,r:any)=>s+Number(r.normalized?.vat||0),0);issues.push(`${unapproved.length} non-eTIMS row(s) rely on a legal basis a Partner has not approved (still in testing, or retired): net KES ${net.toFixed(2)}, VAT KES ${vat.toFixed(2)}. A Partner must approve the basis, or the rows must be mapped on an approved one.`);}
  }
 }
 if(rejected&&!c.inputs.rejection_resolution)issues.push(`${rejected} rejected source rows need a documented reconciliation.`);
 const findings=await tx`select * from erp_private.tax_findings where project_id=${c.project_id} and deleted_at is null and (case_id=${c.case_id} or case_id is null)`;
 if(findings.some((f:any)=>f.status==='Open'))issues.push('Open findings must be resolved.');
 // A credit note of the year before the opening balances, once its adjustment is approved, is never mapped in this year.
 const settled=new Set((await tx`select row_id from erp_private.prior_period_adjustments where project_id=${c.project_id} and status='APPROVED'`).map((x:any)=>x.row_id));
 let output=0,input=0,unreviewed=0,unmapped=0;const claimable:any[]=[];
 for(const r of rows){
  if(r.is_period_summary&&!Number(r.normalized.amount)&&!Number(r.normalized.vat))continue;
  if(leftOpen.has(r.row_id)){r.left_open=true;r.approved_for_return=false;r.claimed_vat=0;continue;}
  const priorCredit=priorPeriodCredit(r.dataset,r.normalized,r.period_start);
  r.prior_period_credit=priorCredit;
  r.credit_check_current=priorCredit&&currentCreditCheck(r,r.revision);
  const creditCleared=!priorCredit||currentCreditCheck(r,r.revision)&&r.credit_checked_by!==r.reviewed_by;
  const approved=r.source_revision===r.revision&&['Eligible','Excluded','Confirmed'].includes(r.decision)&&creditCleared;
  if(priorCredit&&!approved&&['VAT','Company','Individual','Partnership'].includes(c.kind))issues.push(`Row ${r.source_row}: prior-period purchase credit needs a Supervisor check and Manager or Partner approval.`);
  if(!approved)unreviewed++;
  r.approved_for_return=approved;
  if(c.kind==='VAT'&&r.dataset!=='Bank'){
   // Build 2898: non-eTIMS expenditure has no VAT (Partner decision), so no VAT treatment is asked for or checked on those rows.
   if(r.dataset==='Non-eTIMS'){/* no VAT */}
   else if(!r.vat_rate_key)issues.push(`Row ${r.source_row}: reviewer must select the VAT treatment.`);
   else {const rr=use(r.vat_rate_key,dateText(r.normalized.date)||dateText(c.starts_on),dateText(r.normalized.date)||dateText(c.starts_on));if(rr){if(rr.tax_type!=='VAT'||rr.parameters.treatment==='Withholding')issues.push(`Row ${r.source_row}: select a supply VAT rule.`);else {const issue=vatRuleCheck(r,rr);if(issue)issues.push(`Row ${r.source_row}: ${issue}`);r.applied_rate=rr;}}}
   if(['Purchases','Expenditure','Non-eTIMS'].includes(r.dataset)&&(!r.income_treatment||r.income_treatment==='Review'))issues.push(`Row ${r.source_row}: income-tax classification requires review.`);
  }
  if(['Purchases','Expenditure','Non-eTIMS'].includes(r.dataset)&&(!r.route||!r.category_code||!r.account_code)&&!settled.has(r.row_id))unmapped++;
  if(r.dataset==='Sales'&&approved&&r.decision==='Confirmed')output+=Number(r.normalized.vat||0);
  // Input VAT is claimed after apportionment (section 17(6)), worked out below once the period's sales ratio is known.
  if(['Purchases','Expenditure'].includes(r.dataset)&&approved&&r.decision==='Eligible')claimable.push(r);
 }
 let result:any={},pendingCredit:any=null,salesReview:any=null,source_application:any=null,annualLedger:any=null,rate=rules[needed[0]]||null;
 if(c.rate_id){const selected=available.find((r:any)=>r.rate_id===c.rate_id);if(!selected||testRate(selected))issues.push('The previously selected rate is unavailable or test-only. Preview and save the current applicable rules.');else if(rate&&selected.rate_id!==rate.rate_id)issues.push('The selected rate does not match the current client/period rules. Preview and save again.');}
 // The closing credit of the client's last locked or filed return of this tax opens this return, also when last year's work is another project. A return that is only
 // Submitted is shown as pending and never enters the calculation, so it cannot be counted twice once it is locked.
 let carried:any={opening:0,carry:null,issues:[]};
 const registerType=carryRegisterType(c.kind);
 if(registerType){
  const stages=await tx`select stage,ends_on,status,credit,same_project,project_name from erp_private.tax_previous_credit(${c.case_id}::uuid)`;
  const stage=(name:string)=>{const x=stages.find((r:any)=>r.stage===name);return x?{...x,ends_on:dateText(x.ends_on),credit:Number(x.credit)}:null;};
  const previous=stage('FINAL'),claims=Number((await tx`select count(*)::int n from erp_private.tax_credit_entries where claimed_in_case_id=${c.case_id} and credit_type=${registerType}`)[0].n);
  carried=creditCarry({kind:c.kind,startsOn:dateText(c.starts_on),previous,inputs:c.inputs,registerClaims:claims});
  pendingCredit=pendingCarry({kind:c.kind,previous,submitted:stage('SUBMITTED')});issues.push(...carried.issues);
 }
 if(c.kind==='VAT'){
  const reconciliation=await tx`select reconciliation_id,reviewed_by,review_note,inputs,result,source_fingerprint from erp_private.sales_reconciliations where project_id=${c.project_id} and review_type='Monthly' and starts_on=${c.starts_on} and ends_on=${c.ends_on} and status='Locked'`;salesReview=reconciliation[0]||null;if(!reconciliation.length)issues.push('Complete independent monthly sales and bank reconciliation before tax submission.');
  issues.push(...await stockGateIssues(tx,c.project_id,c.starts_on,c.ends_on));
  if(!batches.some((b:any)=>b.dataset==='Sales'))issues.push('Upload the sales source for this period.');
  if(!batches.some((b:any)=>['Purchases','Expenditure','Non-eTIMS'].includes(b.dataset)))issues.push('Upload the purchases/expenditure source for this period.');
  if(!batches.some((b:any)=>b.dataset==='Bank')&&salesReview?.result?.bank_status!=='Bank pending')issues.push('Upload the bank control source for this period.');
  if(unreviewed)issues.push(`${unreviewed} source rows require reviewer decisions.`);if(unmapped)issues.push(`${unmapped} purchase/expenditure rows need mapping.`);
  if(!c.inputs.bank_reconciliation)issues.push('Record the bank reconciliation explanation and resolved differences.');
  // Without a completed earlier return, the first period's opening credit is typed with its evidence.
  const opening=carried.carry?carried.opening:amount(c.inputs.opening_credit||0);
  if(!carried.carry&&opening&&!c.inputs.opening_credit_basis)issues.push('Provide evidence for the opening VAT credit.');
  const ratioInfo=supplyRatio(rows,(r:any)=>r.approved_for_return===true&&r.decision==='Confirmed');
  const applied=appliedRatio(ratioInfo.ratio,{startsOn:dateText(c.starts_on),endsOn:dateText(c.ends_on),supplyAmounts:ratioInfo,override:{ratio:c.inputs.apportionment_ratio}});
  const claimInfo=apportionClaims(claimable.map((r:any)=>({key:r.row_id,vat:r.normalized.vat,deductible_percentage:r.deductible_percentage,input_attribution:r.input_attribution})),applied.ratio_fraction??applied.ratio_applied);
  for(const r of claimable)r.claimed_vat=claimInfo.claims.get(r.row_id)??0;
  input=claimInfo.claimed;
  issues.push(...apportionmentIssues({ratioInfo,applied,claimInfo,purchaseRows:rows.filter((r:any)=>r.approved_for_return),overrideBasis:c.inputs.apportionment_basis}));
  result=vatCalculation({output:round(output),eligible_input:round(input),opening_credit:opening,withholding_credit:c.inputs.withholding_credit||0,reverse_charge:c.inputs.reverse_charge||0,adjustments:c.inputs.adjustments||0});
  result.credit_movement=creditMovement({opening,net:result.net,carry:carried.carry});
  result.apportionment=apportionmentSummary(ratioInfo,applied,claimInfo);
  const vat3Check=vat3Reconciliation(result,c.inputs);
  result.apportionment.template_review=vat3Check.record;
  issues.push(...vat3Check.issues);
  if(vat3Check.record&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(vat3Check.record.document_id)){
   const docs=await tx`select document_id from erp_private.documents where document_id=${uuid(vat3Check.record.document_id)} and project_id=${c.project_id} and archived_at is null and deleted_at is null`;
   if(!docs.length)issues.push('The linked reviewed VAT3 worksheet is unavailable or belongs to another project.');
  }
  const statutoryReview=parseVatStatutoryReview(c.inputs.adjustment_basis);
  issues.push(...vatStatutoryReviewIssues({endsOn:dateText(c.ends_on),inputs:c.inputs,sourceDocumentId:c.source_document_id}));
  if(['STOCK17A','BOTH'].includes(statutoryReview.review)&&c.source_document_id){
   const evidence=await tx`select document_id from erp_private.documents where document_id=${c.source_document_id} and project_id=${c.project_id} and archived_at is null and deleted_at is null`;
   if(!evidence.length)issues.push('The section 17A stock schedule is unavailable or belongs to another project.');
  }
  result.statutory_review=statutoryReview.review||null;
  if((result.withholding_credit||result.reverse_charge||result.adjustments)&&!statutoryReview.evidence)issues.push('Explain withholding certificates, reverse charge and adjustments with evidence references.');
 }else if(c.kind==='PAYE'){
  if(c.inputs.period_import_id){const imp=(await tx`select status,payload from erp_private.period_imports where import_id=${uuid(c.inputs.period_import_id)} and project_id=${c.project_id} and kind='Payroll' and starts_on=${c.starts_on} and ends_on=${c.ends_on}`)[0];if(!imp||!['Submitted','Confirmed'].includes(imp.status))issues.push('The linked payroll import is unavailable or superseded. Refresh the case from the current confirmed payroll.');}
  if(!c.inputs.employees?.length)issues.push('Add the payroll rows before submitting.');
  else if(needed.every(k=>rules[k])){try{result=payrollFromRules(c.inputs,rules);if(result.exceptions)issues.push(`${result.exceptions} employee PAYE differences need correction.`);}catch(e){issues.push((e as Error).message);}}
 }else if(['Company','Individual','Partnership'].includes(c.kind)){
  const identity=one(await tx`select legal_entity_type from erp_private.clients where client_id=${project.client_id}`),expectedType=({Company:'Limited company',Individual:'Sole proprietor',Partnership:'Partnership'} as any)[c.kind];
  if(identity.legal_entity_type!==expectedType)issues.push('Confirm the annual computation against the canonical legal entity type. Other individual income needs its supported recipient workflow.');
  if(!(await tx`select period_id from erp_private.client_periods where client_id=${project.client_id} and starts_on=${c.starts_on} and ends_on=${c.ends_on}`).length)issues.push('Record the exact verified annual reporting period and dated deadline rule.');
  if(c.kind==='Partnership'){
   const interests=await tx`select * from erp_private.partner_interests where client_id=${project.client_id} and effective_from<=${c.ends_on} and effective_to>=${c.starts_on}`;
   const groups=[...new Set(interests.map((x:any)=>x.group_id))];
   if(groups.length!==1||interests.some((x:any)=>dateText(x.effective_from)>dateText(c.starts_on)||dateText(x.effective_to)<dateText(c.ends_on)))issues.push('Dated partner agreements do not cover one complete annual window. Support subperiod profit allocation before annual submission.');
   else if(interests.some((x:any)=>!c.inputs.partners?.some((p:any)=>p.name===x.partner_name&&Math.abs(Number(p.share)-Number(x.profit_percentage))<0.00001)))issues.push('Tie each partner allocation to the dated agreement; preserve company recipients.');
  }
  const annualStock=await tx`select result,status from erp_private.stock_controls where project_id=${c.project_id} and starts_on>=${c.starts_on} and ends_on<=${c.ends_on}`;if(annualStock.some((s:any)=>s.status!=='Approved'||s.result?.provisional||s.result?.count_value==null))issues.push('Tie out supported stock counts and costs: provisional stock cannot certify annual stock.');
  if(!c.inputs.annual_bank_review_document_id)issues.push('Link the annual bank statements and completed bank-review evidence. Monthly Bank pending is not annual clearance.');
  else if(!(await tx`select document_id from erp_private.documents where document_id=${uuid(c.inputs.annual_bank_review_document_id)} and project_id=${c.project_id} and archived_at is null and deleted_at is null`).length)issues.push('Annual bank statement / review evidence is unavailable.');
  const outstanding=await tx`select d.reconciliation_id from erp_private.bank_deferrals d join erp_private.sales_reconciliations r using(reconciliation_id) where d.project_id=${c.project_id} and r.starts_on>=${c.starts_on} and r.ends_on<=${c.ends_on} and not exists(select 1 from erp_private.bank_supplements s where s.reconciliation_id=d.reconciliation_id and s.status='Approved' and not s.amendment_required)`;
  if(outstanding.length)issues.push('Complete deferred bank supplements and resolve any required amendments before annual completion.');
  annualLedger=await annualTaxLedgerControl(tx,c.project_id,dateText(c.starts_on),dateText(c.ends_on));source_application=annualLedger.source_application;
  if(!annualLedger.source_application)issues.push(...annualLedger.issues);
  else {for(const issue of annualLedger.issues)issues.push('Annual ledger: '+issue);}
  if(source_application){
   const evidenceFields:any={bank_statements:{id:c.inputs.annual_bank_review_document_id,notApplicable:false},loan_statements:{id:c.inputs.loan_statements_document_id,notApplicable:c.inputs.loan_statements_not_applicable_confirmed===true},other_expenses:{id:c.inputs.other_expenses_document_id,notApplicable:c.inputs.other_expenses_not_applicable_confirmed===true},stock_movement:{id:c.inputs.stock_movement_document_id,notApplicable:c.inputs.stock_movement_not_applicable_confirmed===true}};
   const ids=[...new Set(Object.values(evidenceFields).map((x:any)=>x.id).filter(Boolean).map((x:any)=>uuid(x)))],documents=ids.length?await tx`select document_id,file_name from erp_private.documents where project_id=${c.project_id} and document_id=any(${tx.array(ids)}::uuid[]) and archived_at is null and deleted_at is null`:[],linked=new Map(documents.map((d:any)=>[d.document_id,d.file_name]));
   source_application.requirements=source_application.requirements.map((requirement:any)=>{
    const evidence=evidenceFields[requirement.key]||{},documentId=evidence.id?uuid(evidence.id):null,fileName=documentId?linked.get(documentId):null;
    let status='';
    if(documentId&&!fileName){status='Selected file unavailable';issues.push(`${requirement.label}: selected evidence is unavailable or belongs to another project.`);}
    else if(fileName)status='Linked · '+fileName;
    else if(requirement.required){status='Missing';issues.push(`${requirement.label}: link the supporting evidence before submitting this annual tax review.`);}
    else if(evidence.notApplicable)status='Not applicable confirmed';
    else {status='Confirm not applicable';issues.push(`${requirement.label}: no activity appears in the posted TB. Confirm that no related activity or evidence exists outside the ERP.`);}
    return {...requirement,document_id:documentId,file_name:fileName||null,status};
   });
  }
  if(annualLedger.profit_before_tax===null||annualLedger.profit_before_tax===undefined)issues.push('Accounting profit is unavailable. Post the verified annual ledger before calculating income tax.');
  if(c.kind==='Partnership'&&!c.inputs.partners?.length)issues.push('Add partner profit-sharing percentages.');
  if(['addbacks','deductions','losses','credits','other_reliefs'].some(k=>Number(c.inputs[k]||0)!==0)&&!String(c.inputs.tax_adjustment_basis||'').trim())issues.push('Explain every nonzero tax adjustment, loss, relief or credit and cite the supporting evidence.');
  if(rate&&annualLedger.profit_before_tax!==null&&annualLedger.profit_before_tax!==undefined&&(c.kind!=='Partnership'||c.inputs.partners?.length)){const reliefs=c.kind==='Individual'?Number(rate.parameters.personal_relief||0)+Number(c.inputs.other_reliefs||0):0;const own=Number(c.inputs.addbacks||0),auto=unsupported?.net||0;result=incomeCalculation(c.kind,{...c.inputs,addbacks:round(own+auto),accounting_profit:annualLedger.profit_before_tax,reliefs,credit_brought_forward:carried.opening},rate.parameters);if(auto)result.etims_addback={total:auto,unsold:unsupported.unsold,other_addbacks:own,lines:unsupported.lines.length,stock_total:unsupported.stock_total};if(c.kind!=='Partnership')result.credit_movement=creditMovement({opening:carried.opening,net:result.balance,carry:carried.carry});if(c.kind==='Individual')result.personal_relief=Number(rate.parameters.personal_relief||0);}
 }else if(useSchedule){
  if(whtLines.length&&needed.every(k=>rules[k])){
   const groups=new Map<string,any>();for(const x of whtLines){const g=groups.get(x.payment_code)||{payment_code:x.payment_code,payment_label:x.payment_label,rate:Number(x.rate),lines:0,taxable_payment:0,gross_tax:0};g.lines++;g.taxable_payment=money2(g.taxable_payment+Number(x.taxable_amount));g.gross_tax=money2(g.gross_tax+Number(x.tax_withheld));groups.set(x.payment_code,g);}
   result={from_schedule:true,lines:whtLines.length,groups:[...groups.values()],taxable_payment:money2(whtLines.reduce((s:number,x:any)=>s+Number(x.taxable_amount),0)),gross_tax:money2(whtLines.reduce((s:number,x:any)=>s+Number(x.tax_withheld),0)),without_certificate:whtLines.filter((x:any)=>!x.certificate_issued).length};
  }
 }else if(needed.length&&needed.every(k=>rules[k])){try{result=simpleTax(c.kind,c.inputs,rules);}catch(e){issues.push((e as Error).message);}}
 if(['TOT','MRI','CGT','SEPT'].includes(c.kind)&&(!c.inputs.eligibility_confirmed||!c.inputs.evidence_reference))issues.push('Confirm tax-regime eligibility / exemptions and provide the evidence reference.');
 issues.push(...ruleIssues);
 if(['TOT','MRI'].includes(c.kind)&&profile?.regime!==c.kind)issues.push('The client income regime does not match this computation.');
 if(c.kind!=='VAT'&&!c.source_document_id)issues.push('Link the supporting working-paper document.');
 if(!c.inputs.return_tied)issues.push(c.kind==='VAT'?'Confirm that the reviewed VAT computation agrees to the KRA source data and internal supporting schedules.':'Confirm that the draft return agrees to the reviewed computation.');
 if(applied.some(r=>r.approval_scope==='Testing'))result.testing_only=true;
 if(open_items?.covered)result.open_items={count:open_items.count,lines_left_out:leftOpen.size,vat_not_claimed:money2(Number(open_items.vat)),reason:open_items.override.reason,given_by:open_items.override.given_by,given_at:open_items.override.given_at};
 issues.push(...legalReviewIssues(applied));
 // Credit register control: entries for this period that are not yet checked against iTax (or have an undecided difference) stop submission. It adds no figure to the computation.
 const creditOpen=Number((await tx`select erp_private.tax_credit_open_count(${c.case_id}::uuid) n`)[0].n);
 if(creditOpen>0)issues.push(`${creditOpen} tax credit ${creditOpen===1?'entry needs':'entries need'} the iTax check or a decision on a difference (Tax credits).`);
 const annualBankDocLinked=!!c.inputs.annual_bank_review_document_id&&!issues.includes('Annual bank statement / review evidence is unavailable.');
 const source_checklist=sourceChecklist({kind:c.kind,batches,bankPending:salesReview?.result?.bank_status==='Bank pending',annualBankDocLinked});
 // Build 2841: approved client-specific exceptions to the rules used here are shown beside them. They change no rate and no figure.
 const appliedKeys=new Set(applied.map((r:any)=>r.rate_key)),client_exceptions=(await tx`select exception_id,rate_key,kind,effective_from,effective_to,reason,legal_basis from erp_private.client_tax_exceptions where client_id=${project.client_id} and status='Active' and effective_from<=${c.ends_on} and coalesce(effective_to,'9999-12-31')>=${c.starts_on} order by rate_key`).filter((x:any)=>appliedKeys.has(x.rate_key)).map((x:any)=>({exception_id:x.exception_id,rate_key:x.rate_key,kind:x.kind,effective_from:dateText(x.effective_from),effective_to:x.effective_to?dateText(x.effective_to):null,reason:x.reason,legal_basis:x.legal_basis}));
 return {result,unsupported,open_items,credit_carry:carried.carry,pending_credit:pendingCredit,client_exceptions,source_checklist,pending_information,issues:[...new Set(issues)],rows,batches,findings,rate,applied_rates:applied,profile,reconciliation:salesReview,source_application,source_count:batches.reduce((s:number,b:any)=>s+b.source_count,0),rejected_count:rejected,rejected_uploads,unreviewed,unmapped};
}

// Numbered, immutable computation snapshots (20261110274000_computation_snapshots.sql). The server records what the reviewer is shown at the moment of submission and again at lock;
// the database refuses a lock when the source rows no longer match the submission. Nothing here changes a figure.
async function sha256Hex(textValue:string){const h=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(textValue));return [...new Uint8Array(h)].map(x=>x.toString(16).padStart(2,'0')).join('');}
async function takeSnapshot(tx:any,a:any,c:any,s:any,stage:'SUBMITTED'|'LOCKED'){
 const hash=await sha256Hex(JSON.stringify(rowFingerprint(s.rows)));
 const applied=appliedRateSummary(s.applied_rates);
 const credits=await tx`select credit_type,applies_to,entries,claim_total::text from erp_private.tax_credit_claimed(${c.case_id}::uuid)`;
 await tx`insert into erp_private.tax_computation_snapshots(case_id,project_id,stage,taken_by,inputs,result,applied_rates,rules_status,source_totals,source_row_count,source_hash,credits_claimed) values(${c.case_id},${c.project_id},${stage},${a.staff_id},${tx.json(c.inputs||{})},${tx.json(s.result||{})},${tx.json(applied)},${rulesStatus(s.applied_rates,s.result)},${tx.json(sourceTotals(s.rows))},${(s.rows||[]).length},${hash},${tx.json(credits)})`;
}
export async function taxAction(tx:any,a:any,p:any):Promise<any>{
 if(!String(p.action).startsWith('tax_'))return undefined;
 if(a.category_code==='INTERN')fail(403,'Tax compilation requires a staff preparer.');
 if(p.action==='tax_create'){
  const pid=uuid(p.project_id),proj=one(await tx`select project_id,client_id from erp_private.projects where project_id=${pid}`);const [start,end]=range(p.starts_on,p.ends_on),kind=choice(p.kind,taxKinds);await assertSupportedPeriod(tx,proj.client_id,start);
  await tx`select pg_advisory_xact_lock(hashtextextended(${pid+':tax'},0))`;
  if((await tx`select case_id from erp_private.tax_cases where project_id=${pid} and kind=${kind} and starts_on<=${end} and ends_on>=${start}`).length)fail(400,'A tax case already overlaps this period. Open the existing case.');
  // The Tax Team confirms the KRA due date (or explicitly chooses the task-date fallback) before the period is opened for work. The ERP only suggests a date.
  if(p.use_task_date_fallback===true||p.use_task_date_fallback==='on'){
   if(String(p.kra_due_date||'').trim())fail(400,'Clear the KRA due date to use the task-date fallback, or untick the fallback.');
   await tx`select erp_private.period_due_fallback(${proj.client_id}::uuid,${start}::date,${end}::date,${kind},${text(p.fallback_reason||'',500,false)})`;
  }else if(String(p.kra_due_date||'').trim()){
   await tx`select erp_private.period_due_confirm(${proj.client_id}::uuid,${start}::date,${end}::date,${kind},${day(p.kra_due_date)}::date,${p.itax_confirmed===true||p.itax_confirmed==='on'})`;
  }
  if(!one(await tx`select erp_private.period_due_ready(${proj.client_id}::uuid,${start}::date,${end}::date,${kind}) as ready`).ready)fail(400,'Confirm the KRA return due date for this period first: enter the date, tick that it matches the KRA iTax calendar, and confirm. If the date is not available, leave it blank and choose the task-date fallback.');
  return one(await tx`insert into erp_private.tax_cases(project_id,kind,starts_on,ends_on,prepared_by) values(${pid},${kind},${start},${end},${a.staff_id}) returning case_id`);
 }
 if(p.action==='tax_amend'){
  editor(a);if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'Only a Manager or a Partner can start an amendment of a filed return.');
  const target=one(await tx`select * from erp_private.tax_cases where case_id=${uuid(p.case_id)} for update`);
  await tx`select pg_advisory_xact_lock(hashtextextended(${target.project_id+':tax'},0))`;
  if(target.status!=='Filed')fail(400,'Only a filed return can be amended. Finish the current review or filing first.');
  const reason=text(p.reason,2000);if(reason.length<10)fail(400,'Explain what is being corrected and why (at least 10 characters).');
  const newer=await tx`select case_id from erp_private.tax_cases where project_id=${target.project_id} and kind=${target.kind} and starts_on=${target.starts_on} and ends_on=${target.ends_on} and amendment_no>${target.amendment_no}`;
  if(newer.length)fail(400,'A later version of this return exists. Amend the latest filed version.');
  // An amendment holds adjustments only. The filed source figures are carried over and cannot be edited; a tax with no adjustment fields cannot be amended yet.
  const adjustmentKeys=(await tx`select erp_private.tax_amendment_adjustment_keys(${target.kind}) as keys`)[0].keys as string[];
  if(!adjustmentKeys.length)fail(400,'This tax has no adjustment lines yet, and an amendment may only hold adjustments. Raise it with the Tax Lead before amending.');
  // The amendment starts from the filed inputs, but its approvals, tie-out and evidence start again.
  const inputs={...(target.inputs||{}),return_tied:false,eligibility_confirmed:false};
  return one(await tx`insert into erp_private.tax_cases(project_id,kind,starts_on,ends_on,prepared_by,inputs,amendment_no,amends_case_id,amendment_reason) values(${target.project_id},${target.kind},${target.starts_on},${target.ends_on},${a.staff_id},${tx.json(inputs)},${target.amendment_no+1},${target.case_id},${reason}) returning case_id,amendment_no`);
 }
 if(p.action==='tax_row_review'){
  editor(a);const target=one(await tx`select r.project_id from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.row_id=${uuid(p.row_id)} and b.archived_at is null`);await tx`select pg_advisory_xact_lock(hashtextextended(${target.project_id+':tax'},0))`;
  const r=one(await tx`select r.*,b.uploaded_by,b.period_start,b.period_end from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.row_id=${uuid(p.row_id)} and b.archived_at is null for update of r`);fresh(r,p);if(r.is_split_parent||r.dataset==='POS')fail(400,'Review the active posting allocations, not the source control.');
  if((p.credit_check||p.decision==='Eligible')&&(await tx`select 1 from erp_private.prior_period_adjustments
   where row_id=${r.row_id} and status='APPROVED' and treatment='RECONCILED_FILED_VAT'`).length)
   fail(409,'This credit is reconciled to a filed VAT return. See the approved replacement in Prior-period adjustments.');
  if(r.uploaded_by===a.staff_id)fail(403,'Another reviewer must review rows you imported.');
  if(r.review_details?.paper?.seen_by===a.staff_id)fail(403,'You confirmed the paper evidence of this line, so another reviewer must review it.');
  if(r.normalized?.vat_correction?.prepared_by===a.staff_id)fail(403,'Another reviewer must review the VAT correction you prepared.');
  if(!one(await tx`select erp_private.tax_period_open(${r.project_id}::uuid,${r.period_start}::date,${r.period_end}::date) as open`).open)fail(400,'Return the submitted case before changing a row decision. Locked cases cannot change.');
  const priorCredit=priorPeriodCredit(r.dataset,r.normalized,r.period_start);
  if(p.credit_check&&!priorCredit)fail(400,'Only prior-period purchase credits need this check.');
  if((p.credit_check||p.decision!=='Unresolved')&&r.dataset==='Purchases'&&Number(r.normalized?.amount)<0&&(!r.normalized.original_invoice||!r.normalized.original_invoice_date))fail(400,'Confirm the original invoice number and date before checking or approving this purchase credit.');
  if((p.credit_check||p.decision!=='Unresolved')&&r.dataset==='Purchases'&&Number(r.normalized?.amount)<0&&r.normalized?.original_invoice){
   const originals=await tx`select w.normalized from erp_private.workbook_rows w join erp_private.workbook_batches b using(batch_id)
    where w.client_id=${r.client_id} and w.dataset='Purchases' and b.archived_at is null and not w.is_split_parent
    and w.normalized->>'party_pin'=${r.normalized.party_pin}
    and upper(ltrim(w.normalized->>'invoice','|'))=${String(r.normalized.original_invoice).replace(/^\|/,'').toUpperCase()}
    and (w.normalized->>'amount')::numeric>0`;
   if(creditDateConflicts([{source_row:r.source_row,row:r.normalized}],originals.map((x:any)=>x.normalized)).length)fail(400,'The credit note’s original invoice date disagrees with the matching purchase. Verify the source and correct the date before sign-off.');
  }
  if(p.credit_check){
   if(a.category_code!=='SUPERVISOR')fail(403,'A Supervisor must record the prior-period credit check.');
   const review=(await tx`select * from erp_private.tax_row_reviews where row_id=${r.row_id}`)[0];
   if(currentCreditCheck(review,r.revision)&&String(review.source_revision)===String(r.revision)&&review.decision!=='Unresolved')fail(409,'This credit already has a current approval.');
   const reason=text(p.reason,2000);
   const evidence=readCreditClaimEvidence(p,r.period_start);
   await tx`insert into erp_private.tax_row_reviews(row_id,project_id,source_revision,decision,reason,reviewed_by,credit_checked_by,credit_checked_revision,credit_checked_at,credit_check_note,credit_claim_evidence)
    values(${r.row_id},${r.project_id},${r.revision},'Unresolved',${reason},${a.staff_id},${a.staff_id},${r.revision},now(),${reason},${tx.json(evidence)})
    on conflict(row_id) do update set source_revision=excluded.source_revision,decision='Unresolved',deductible_percentage=0,input_attribution=null,reason=excluded.reason,reviewed_by=excluded.reviewed_by,
    credit_checked_by=excluded.credit_checked_by,credit_checked_revision=excluded.credit_checked_revision,credit_checked_at=excluded.credit_checked_at,credit_check_note=excluded.credit_check_note,
    credit_claim_evidence=excluded.credit_claim_evidence`;
   return {ok:true,credit_checked:true};
  }
  const cost=['Purchases','Expenditure','Non-eTIMS'].includes(r.dataset),decision=choice(p.decision,cost?['Eligible','Excluded','Unresolved']:['Confirmed','Unresolved']),percent=decision==='Eligible'?number(p.deductible_percentage,0,100):0;
  if(priorCredit&&decision!=='Unresolved'){
   const checked=(await tx`select credit_checked_by,credit_checked_revision,credit_claim_evidence from erp_private.tax_row_reviews where row_id=${r.row_id}`)[0];
   assertCreditApproval(a,r,checked);
   const supplier=String(r.normalized.party_pin||'').trim().toUpperCase(),original=String(r.normalized.original_invoice).trim().replace(/^\|/,'').toUpperCase();
   await tx`select pg_advisory_xact_lock(hashtextextended(${[r.client_id,supplier,original,'credit-claim'].join(':')},0))`;
   const approvedCredits=await tx`select w.normalized->>'vat' vat,v.decision,v.deductible_percentage,v.credit_claim_evidence
    from erp_private.workbook_rows w join erp_private.workbook_batches b using(batch_id)
    join erp_private.tax_row_reviews v on v.row_id=w.row_id and v.source_revision=w.revision
    where w.client_id=${r.client_id} and w.row_id<>${r.row_id} and b.archived_at is null and not w.is_split_parent
    and w.dataset='Purchases' and (w.normalized->>'amount')::numeric<0 and v.decision in ('Eligible','Excluded')
    and upper(btrim(w.normalized->>'party_pin'))=${supplier}
    and upper(ltrim(btrim(w.normalized->>'original_invoice'),'|'))=${original}`;
   assertCreditClaimLimit({evidence:checked.credit_claim_evidence,vat:r.normalized.vat,percentage:percent,approvedCredits});
  }
  if(decision==='Eligible'&&r.dataset==='Purchases'&&r.normalized?.vat==null)fail(400,'VAT amount missing from source. Review the row as unresolved until the amount is supplied.');
  if(decision==='Eligible'&&(!r.route||!r.category_code))fail(400,'Map the purchase before deciding eligibility.');
  if(decision==='Eligible'&&r.dataset==='Non-eTIMS'&&(!r.review_details?.legal_basis||!r.review_details?.evidence))fail(400,'Complete the non-eTIMS legal basis and evidence before an eligibility decision.');
  // What the purchase is used for (section 17(6)): taxable supplies, exempt supplies, or both (apportioned). Left blank, it counts as taxable, as before.
  const attribution=cost&&r.dataset!=='Non-eTIMS'&&decision==='Eligible'&&p.input_attribution?choice(p.input_attribution,ATTRIBUTIONS as unknown as string[]):null;
  if(attribution==='Mixed'&&priorCredit)fail(400,'A credit on an earlier period’s invoice reverses what was actually claimed then. Enter that share as the deductible share and choose taxable supplies only, not apportion.');
  const noVat=r.dataset==='Bank'||r.dataset==='Non-eTIMS',vatKey=noVat?null:text(p.vat_rate_key||'',60,false),difference=noVat?'':text(p.vat_difference_reason||'',2000,false),income=cost?choice(p.income_treatment||'Review',['Allowable','Disallowable','Capital','Inventory','Review']):null;
  await tx`insert into erp_private.tax_row_reviews(row_id,project_id,source_revision,decision,deductible_percentage,input_attribution,reason,reviewed_by,vat_rate_key,vat_difference_reason,income_treatment) values(${r.row_id},${r.project_id},${r.revision},${decision},${percent},${attribution},${text(p.reason,2000)},${a.staff_id},${vatKey},${difference},${income}) on conflict(row_id) do update set source_revision=excluded.source_revision,decision=excluded.decision,deductible_percentage=excluded.deductible_percentage,input_attribution=excluded.input_attribution,reason=excluded.reason,reviewed_by=excluded.reviewed_by,vat_rate_key=excluded.vat_rate_key,vat_difference_reason=excluded.vat_difference_reason,income_treatment=excluded.income_treatment`;return {ok:true};
 }
 // Build 2895: review several source rows with one decision. Each row goes through exactly the same checks and writes as a single row review, in one transaction (all or none). Maker is not checker:
 // if the person pressing the button imported any selected row, nothing is reviewed and the source rows are named. The reviewer's own name is recorded on every row.
 if(p.action==='tax_row_review_batch'){
  editor(a);
  const items=Array.isArray(p.rows)?p.rows:[];if(!items.length||items.length>200)fail(400,'Select between 1 and 200 rows.');
  const ids=items.map((x:any)=>uuid(x.row_id));if(new Set(ids).size!==ids.length)fail(400,'A row was selected more than once.');
  const rows=await tx`select r.row_id,r.source_row,r.dataset,r.project_id,b.uploaded_by from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.row_id=any(${tx.array(ids)}::uuid[]) and b.archived_at is null`;
  if(rows.length!==ids.length)fail(403,'All selected rows must be available to your account.');
  if(new Set(rows.map((r:any)=>r.project_id)).size!==1)fail(400,'Select rows from one project.');
  const mine=rows.filter((r:any)=>r.uploaded_by===a.staff_id||r.review_details?.paper?.seen_by===a.staff_id);
  if(mine.length)fail(403,`Another reviewer must review rows you imported or whose paper evidence you confirmed. Nothing was reviewed. Your rows: ${mine.map((r:any)=>r.dataset+' '+r.source_row).slice(0,10).join(', ')}${mine.length>10?'…':''}. Remove them from the selection.`);
  const cost=(r:any)=>['Purchases','Expenditure','Non-eTIMS'].includes(r.dataset);
  if(rows.some(cost)&&rows.some((r:any)=>!cost(r)))fail(400,'Select purchase and expenditure rows together, or sales and other rows together: their decisions differ.');
  const byId=new Map(items.map((x:any)=>[String(x.row_id),x]));
  for(const r of [...rows].sort((x:any,y:any)=>x.source_row-y.source_row)){
   const it:any=byId.get(String(r.row_id));
   try{await taxAction(tx,a,{...p,action:'tax_row_review',row_id:r.row_id,revision:it.revision,rows:undefined});}
   catch(e:any){if(e&&e.status)e.message=`Source row ${r.source_row}: ${e.message} Nothing was reviewed.`;throw e;}
  }
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'tax_row_reviews','TAX_ROW_REVIEW_BATCH',${rows[0].project_id},${tx.json({count:rows.length,decision:p.decision,income_treatment:p.income_treatment||null,deductible_percentage:p.deductible_percentage??null,input_attribution:p.input_attribution||null})})`;
  return {ok:true,count:rows.length};
 }
 if(p.action==='tax_finding_add'){
  const pid=uuid(p.project_id),cid=p.case_id?uuid(p.case_id):null;if(cid)one(await tx`select case_id from erp_private.tax_cases where case_id=${cid} and project_id=${pid}`);
  await tx`insert into erp_private.tax_findings(project_id,case_id,summary,raised_by) values(${pid},${cid},${text(p.summary,2000)},${a.staff_id})`;return {ok:true};
 }
 if(p.action==='tax_finding_resolve'){
  editor(a);const f=one(await tx`select * from erp_private.tax_findings where finding_id=${uuid(p.finding_id)}`);fresh(f,p);
  await tx`update erp_private.tax_findings set status='Resolved',resolution=${text(p.resolution,2000)},resolved_by=${a.staff_id} where finding_id=${f.finding_id}`;return {ok:true};
 }
 const caseId=uuid(p.case_id);
 if(p.action==='tax_read'){
  const c=one(await tx`select * from erp_private.tax_cases where case_id=${caseId} and deleted_at is null`);
  if(!['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code)&&!(await readPagedWorkspaceProjects(tx,a,{project:c.project_id})).length)fail(403,'This return is outside your assigned work.');
  const sourcePage=p.source_page;
  if(sourcePage!==undefined&&(!Number.isInteger(sourcePage)||sourcePage<0||sourcePage>400))fail(400,'Choose a valid source-row page.');
  const {review_snapshot,...record}=c;
  const limit=25,summary=await taxSummary(tx,c),frozen=['Locked','Filed'].includes(c.status)?review_snapshot:null;
  const self_approval_available=c.status==='Submitted'&&c.prepared_by===a.staff_id?await selfReturnAvailable(tx):false;
  const self_approval=c.self_approval_override_id?(await tx`select reason,created_at,erp_private.staff_name(partner_staff_id) partner_name from erp_private.self_approval_overrides where override_id=${c.self_approval_override_id}`)[0]||null:null;
  const total=summary.rows.length,rows=sourcePage===undefined?summary.rows:summary.rows.slice(sourcePage*limit,(sourcePage+1)*limit);
  const paging=sourcePage===undefined?{}:{source_page:{page:sourcePage,page_size:limit,total,has_more:(sourcePage+1)*limit<total,
   has_non_etims:summary.rows.some((row:any)=>row.dataset==='Non-eTIMS')}};
  return {self_approval_available,...paging,self_approval,case:sourcePage===undefined?c:record,credits_claimed:await tx`select * from erp_private.tax_credit_claimed(${c.case_id}::uuid)`,snapshots:await tx`select snapshot_id,snapshot_no,stage,taken_by,taken_at,rules_status,source_totals,source_row_count,source_hash,credits_claimed from erp_private.tax_computation_snapshots where case_id=${c.case_id} order by snapshot_no`,...summary,open_items:summary.open_items?{...summary.open_items,items:summary.open_items.items.slice(0,100)}:null,...(frozen?{result:frozen.result||c.result,source_application:frozen.source_application||summary.source_application,applied_rates:frozen.applied_rates||summary.applied_rates,profile:frozen.profile||summary.profile,reconciliation:frozen.reconciliation||summary.reconciliation}:{}),rows:rows.map((r:any)=>({row_id:r.row_id,revision:r.revision,dataset:r.dataset,source_row:r.source_row,normalized:r.normalized,route:r.route,category_code:r.category_code,account_code:r.account_code,account_name:r.account_name,catalog_version:r.catalog_version,parent_row_id:r.parent_row_id,first_use_date:r.first_use_date,first_use_status:r.first_use_status,decision:r.decision,deductible_percentage:r.deductible_percentage,input_attribution:r.input_attribution??null,claimed_vat:r.claimed_vat??null,approved_for_return:r.approved_for_return===true,left_open:r.left_open===true,reviewed_by:r.reviewed_by,source_revision:r.source_revision,vat_rate_key:r.vat_rate_key,vat_difference_reason:r.vat_difference_reason,income_treatment:r.income_treatment,applied_rate:r.applied_rate,prior_period_credit:r.prior_period_credit,credit_check_current:r.credit_check_current,credit_claim_evidence:r.credit_claim_evidence}))};
 }
 const c=one(await tx`select * from erp_private.tax_cases where case_id=${caseId} and deleted_at is null for update`);
 await tx`select pg_advisory_xact_lock(hashtextextended(${c.project_id+':tax'},0))`;
 fresh(c,p);
 if(p.action==='tax_save'||p.action==='tax_preview'){
  if(!['Draft','Returned'].includes(c.status))fail(400,'Only a draft or returned case can be changed.');if(c.prepared_by!==a.staff_id&&(!ANNUAL.includes(c.kind)||c.amendment_no>0))fail(403,'The assigned preparer must update the computation.');
  let inputs=p.inputs;if(!inputs||typeof inputs!=='object'||Array.isArray(inputs)||JSON.stringify(inputs).length>20000)fail(400,'Invalid computation inputs.');
  // Strip arbitrary metadata; computed results and approvals never come from browser input.
  const allowed=c.kind==='VAT'?['apportionment_ratio','apportionment_basis','opening_credit','opening_credit_basis','credit_carry_excluded','credit_carry_reason','withholding_credit','reverse_charge','adjustments','adjustment_basis','bank_reconciliation','rejection_resolution','return_tied']:c.kind==='PAYE'?['employees','return_tied','period_import_id']:['addbacks','deductions','losses','credit_carry_excluded','credit_carry_reason','credit_carry_basis','partners','other_reliefs','credits','tax_adjustment_basis','return_tied','gross_receipts','proceeds','acquisition_cost','improvement_cost','transfer_cost','payment_code','taxable_payment','use_schedule','eligibility_confirmed','evidence_reference','loan_balance','actual_interest_rate','gross_pay','headcount','employees','annual_bank_review_document_id','loan_statements_document_id','loan_statements_not_applicable_confirmed','other_expenses_document_id','other_expenses_not_applicable_confirmed','stock_movement_document_id','stock_movement_not_applicable_confirmed','daily_sales_register_document_id','daily_purchases_register_document_id','no_sales_for_period','no_purchases_for_period'];
  inputs=Object.fromEntries(Object.entries(inputs).filter(([k])=>allowed.includes(k)));inputs.return_tied=inputs.return_tied===true;inputs.eligibility_confirmed=inputs.eligibility_confirmed===true;if(Object.hasOwn(inputs,'use_schedule'))inputs.use_schedule=c.kind==='WHT'&&inputs.use_schedule===true;
  for(const key of ['loan_statements_not_applicable_confirmed','other_expenses_not_applicable_confirmed','stock_movement_not_applicable_confirmed'])inputs[key]=inputs[key]===true;
  for(const key of ['no_sales_for_period','no_purchases_for_period'])inputs[key]=inputs[key]===true;
  for(const key of ['annual_bank_review_document_id','loan_statements_document_id','other_expenses_document_id','stock_movement_document_id','daily_sales_register_document_id','daily_purchases_register_document_id']){inputs[key]=inputs[key]?uuid(inputs[key]):null;if(inputs[key])one(await tx`select document_id from erp_private.documents where document_id=${inputs[key]} and project_id=${c.project_id} and archived_at is null and deleted_at is null`);}
  // Bringing the credit forward is the default, so only a decision to leave it out is stored.
  if(inputs.credit_carry_excluded===true)inputs.credit_carry_reason=text(inputs.credit_carry_reason||'',1000,false);else{delete inputs.credit_carry_excluded;delete inputs.credit_carry_reason;}
  if(inputs.credit_carry_basis)inputs.credit_carry_basis=text(inputs.credit_carry_basis,300,false);else delete inputs.credit_carry_basis;
  if(Object.hasOwn(inputs,'tax_adjustment_basis'))inputs.tax_adjustment_basis=text(inputs.tax_adjustment_basis||'',4000,false);
  if(c.kind==='VAT'){if(inputs.apportionment_ratio==null||inputs.apportionment_ratio==='')delete inputs.apportionment_ratio;else inputs.apportionment_ratio=number(inputs.apportionment_ratio,0,100);if(Object.hasOwn(inputs,'apportionment_basis'))inputs.apportionment_basis=text(inputs.apportionment_basis||'',2000,false);}
  const source=p.source_document_id?uuid(p.source_document_id):null;if(source)one(await tx`select document_id from erp_private.documents where document_id=${source} and project_id=${c.project_id} and archived_at is null and deleted_at is null`);
  if(c.amendment_no>0&&c.amends_case_id){
   // An amendment holds adjustments only: every other figure is the filed version's and cannot be edited here.
   const orig=one(await tx`select inputs from erp_private.tax_cases where case_id=${c.amends_case_id}`),base=orig.inputs||{};
   const adjustmentKeys=(await tx`select erp_private.tax_amendment_adjustment_keys(${c.kind}) as keys`)[0].keys as string[],confirmations=['return_tied','eligibility_confirmed'];
   const blank=(v:any)=>v===null||v===undefined||v===false||v===''||(Array.isArray(v)&&!v.length)?null:JSON.stringify(v);
   for(const k of Object.keys(inputs)){if(adjustmentKeys.includes(k)||confirmations.includes(k))continue;if(blank(inputs[k])!==blank(base[k]))fail(400,'An amendment changes adjustments only. The filed source figures cannot be edited; record the correction as an adjustment.');}
   const merged:any={};for(const [k,v] of Object.entries(base))if(!adjustmentKeys.includes(k)&&!confirmations.includes(k))merged[k]=v;
   for(const k of adjustmentKeys)if(Object.hasOwn(inputs,k))merged[k]=inputs[k];
   merged.return_tied=inputs.return_tied===true;merged.eligibility_confirmed=inputs.eligibility_confirmed===true;inputs=merged;
  }
  const rid=null; // Applicable versions are resolved on the server from client, tax and period.
  const next={...c,inputs,source_document_id:source,rate_id:rid};const s=await taxSummary(tx,next);
  if(p.action==='tax_preview')return {kind:c.kind,result:s.result,unsupported:s.unsupported||null,credit_carry:s.credit_carry||null,pending_credit:s.pending_credit||null,client_exceptions:s.client_exceptions||[],annual_warnings:await annualReturnWarnings(tx,c),issues:s.issues,applied_rates:s.applied_rates,profile:s.profile,source_application:s.source_application};
  // Until the client accepts the return in writing, the team can change the annual draft. The names are kept, and nobody who changed it can approve it.
  if(c.prepared_by!==a.staff_id){const was=c.inputs||{},changed=[...new Set([...Object.keys(was),...Object.keys(inputs)])].filter(k=>JSON.stringify(was[k]??null)!==JSON.stringify((inputs as any)[k]??null));if((c.source_document_id||null)!==source)changed.push('source_document_id');await tx`insert into erp_private.tax_case_edits(case_id,project_id,staff_id,changed) values(${c.case_id},${c.project_id},${a.staff_id},${tx.array(changed)}::text[])`;}
  await tx`update erp_private.tax_cases set inputs=${tx.json(inputs)},source_document_id=${source},rate_id=${s.rate?.rate_id||null},result=${tx.json(s.result)},status='Draft',review_note=null where case_id=${c.case_id}`;return {ok:true,issues:s.issues};
 }
 if(p.action==='tax_submit'){
  if(c.prepared_by!==a.staff_id||!['Draft','Returned'].includes(c.status))fail(403,'The preparer must submit a draft or returned case.');
  if(c.amendment_no>0&&c.amends_case_id){
   const orig=one(await tx`select inputs from erp_private.tax_cases where case_id=${c.amends_case_id}`),adjustmentKeys=(await tx`select erp_private.tax_amendment_adjustment_keys(${c.kind}) as keys`)[0].keys as string[];
   if(!adjustmentKeys.some((k:string)=>JSON.stringify(c.inputs?.[k]??null)!==JSON.stringify(orig.inputs?.[k]??null)))fail(400,'Record at least one adjustment before submitting an amendment. An amendment with no adjustment changes nothing.');
  }
  await assertSummaryViewed(tx,c);// Build 2901: the preparer must have opened the upload summary first.
  const s=await taxSummary(tx,c);if(s.issues.length)fail(400,s.issues.join(' '));
  if(c.kind==='VAT'){const issues=vatAccountingReconciliationIssues({rows:s.rows,result:s.result,inputs:c.inputs});if(issues.length)fail(400,issues.join(' '));}
  // Step 2 of the Tax & Returns working area: the preparer leaves a return note for the reviewer.
  const returnNote=typeof p.return_note==='string'?p.return_note.trim():'';
  if(returnNote.length<10||returnNote.length>2000)fail(400,'Add a return note for the reviewer (10 to 2,000 characters): what the return covers and anything to look at.');
  await takeSnapshot(tx,a,c,s,'SUBMITTED');
  const annual_warnings=await annualReturnWarnings(tx,c,true);
  await tx`update erp_private.tax_cases set status='Submitted',result=${tx.json(s.result)},return_note=${returnNote} where case_id=${c.case_id}`;return {ok:true,annual_warnings};
 }
 if(p.action==='tax_review'){
  editor(a);if(c.status!=='Submitted')fail(400,'Choose a submitted case.');const status=choice(p.status,['Locked','Returned']),note=text(p.review_note,2000);
  if(status==='Locked'&&a.category_code==='SUPERVISOR')fail(403,'A Manager or a Partner approves a return. You may return it to the preparer with your review note.');
  // Step 5: a sole Partner may lock a return they prepared, under the Sole Practitioner Exemption and a recorded override (never Return).
  const own=c.prepared_by===a.staff_id,selfReason=overrideRequested(p);
  if(own&&(!selfReason||status!=='Locked'))fail(403,(await selfReturnAvailable(tx))?'You prepared this return. To lock it yourself, give the Partner self-approval reason (at least 20 characters). It is recorded as a self-approval, not an independent review.':'Another reviewer must approve your computation.');
  const s=await taxSummary(tx,c);if(status==='Locked'&&s.issues.length)fail(400,s.issues.join(' '));
  if(status==='Locked'&&c.kind==='VAT'){
   // Apportioned/exempt input VAT requires an independent assigned Manager or Partner.
   // A Supervisor may return a case but may not lock it, and no self-approval override applies.
   if(apportionmentNeedsIndependentApproval(s.result.apportionment)){
    const assigned=(await tx`select 1 from erp_private.project_assignments pa where pa.project_id=${c.project_id} and pa.staff_id=${a.staff_id} and pa.deleted_at is null
     and (pa.start_date is null or pa.start_date<=${today()}::date) and (pa.end_date is null or pa.end_date>=${today()}::date) limit 1`).length>0;
    if(!manualVatRatioReviewAllowed({role:a.category_code,assigned,own}))fail(403,'VAT apportionment must be approved by an assigned Manager or Partner independent of the preparer.');
    if(note.trim().length<20)fail(400,'Explain your independent approval of the VAT apportionment and its documented basis (at least 20 characters).');
   }
   const issues=vatAccountingReconciliationIssues({rows:s.rows,result:s.result,inputs:c.inputs});if(issues.length)fail(400,issues.join(' '));
  }
  const snapshot={result:s.result,rate:s.rate,applied_rates:s.applied_rates,profile:s.profile,reconciliation:s.reconciliation,source_application:s.source_application,rows:s.rows.map((r:any)=>({row_id:r.row_id,source_row:r.source_row,revision:r.revision,batch_id:r.batch_id,dataset:r.dataset,normalized:r.normalized,raw_values:r.raw_values,account_code:r.account_code,account_name:r.account_name,catalog_version:r.catalog_version,parent_row_id:r.parent_row_id,decision:r.decision,deductible_percentage:r.deductible_percentage,input_attribution:r.input_attribution??null,claimed_vat:r.claimed_vat??null,...(r.left_open?{left_open:true}:{}),reviewed_by:r.reviewed_by,vat_rate_key:r.vat_rate_key,vat_difference_reason:r.vat_difference_reason,income_treatment:r.income_treatment,applied_rate:r.applied_rate,credit_claim_evidence:r.credit_claim_evidence})),batches:s.batches,findings:s.findings,inputs:c.inputs,reviewed_by:a.staff_id,reviewed_at:new Date().toISOString()};
  let confirmed=0;
  if(status==='Locked'){
   const ids=[...new Set([...s.rows.map((r:any)=>r.import_id).filter(Boolean),...(c.kind==='PAYE'&&c.inputs?.period_import_id?[uuid(c.inputs.period_import_id)]:[])])];
   const pending=ids.length?await tx`select * from erp_private.period_imports where import_id=any(${tx.array(ids)}::uuid[]) and project_id=${c.project_id} and status='Submitted' order by import_id for update`:[];
   if(!own&&pending.some((r:any)=>r.prepared_by===a.staff_id))fail(403,'You prepared a source summary used in this computation. A different Supervisor, Manager or Partner must approve it.');
   if(pending.length){const project=one(await tx`select project_id,client_id from erp_private.projects where project_id=${c.project_id}`);for(const r of pending)await confirmPeriodImport(tx,a,project,r,note||'Confirmed with the tax computation review',{exceptCaseId:c.case_id,selfReason:own&&r.prepared_by===a.staff_id?selfReason:''});confirmed=pending.length;}
  }
  const selfOverride:string|null=own?await recordSelfApproval(tx,a,'tax_cases',c.case_id,selfReason):null;
  if(status==='Locked')await takeSnapshot(tx,a,c,s,'LOCKED');
  await tx`update erp_private.tax_cases set status=${status},reviewed_by=${a.staff_id},reviewed_at=now(),review_note=${note},result=${tx.json(s.result)},review_snapshot=${status==='Locked'?tx.json(snapshot):null},self_approval_override_id=${selfOverride} where case_id=${c.case_id}`;return {ok:true,confirmed_import_count:confirmed};
 }
 // Partner only; the database checks the role, the reason and that no open line is claimed. It closes, posts and claims nothing.
 if(p.action==='tax_open_items'){const n=(await tx`select erp_private.filing_items_override(${c.case_id}::uuid,${text(p.reason,2000)}) n`)[0].n;return {ok:true,items:n};}
 if(p.action==='tax_file')fail(400,'Open the linked task workspace to log written client approval, acknowledgment PDF and PRN before recording filing.');
 fail(404,'Unknown tax action.');
}
