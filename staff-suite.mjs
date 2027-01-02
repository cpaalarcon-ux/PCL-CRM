import {numberOf,shortName,nameAndNumber} from './staff-numbers.mjs';
import {openItemsPanel,openItemsForm} from './staff-open-items.mjs?v=20270227-open-items-v1';
import {reviewTabsHtml,bindReviewTabs,rowBarHtml} from './staff-review-tabs.mjs?v=20261228-v1';
import {sectionForSuiteAction} from './staff-section-data.mjs';
import {createFollowupsUI} from './staff-communication-followups.mjs?v=5';
import {staffNamesView,canSeeStaffNames} from './staff-names-list.mjs';
import {AREA_NAMES as NAV_NAMES} from './staff-nav.mjs?v=20261211-people-v1&codes=1&tp=1';
import {workspaceRecordMatches} from './staff-workspace-navigation.mjs?v=20261125-v1&tax=1';
import {canUseAction} from './staff-action-rights.mjs?v=20261227-followup&vat=2&taxrecon=1&typed=1&letters=2&social=2&refs=1&petty=1&pf=1&kl=1&tp=1&itax=1';
import {formatDay} from './invoice-narration.mjs?v=20261107-annualpack-v3';
import {createInvoiceForm} from './staff-invoice-form.mjs?v=20261227-copy';
import {createClientAccountsUI,METHODS as PAYMENT_METHODS} from './staff-client-accounts.mjs?v=20261229-refs&tp=1';
import {siblingTabs,listFrame,listLabel} from './staff-section-front.mjs?v=20261229-refs&tp=1';
import {createBillingOfficeUI,OFFICE_TABS} from './staff-billing-office.mjs?v=20261229-refs&tp=1';
import {defaults as listDefaults,clean as cleanList,toRequest as listRequest,toAddress as listAddress,fromAddress as listFromAddress,readPrefs as listPrefs,writePrefs as saveListPrefs,quickViews,createListKit,filterBar,activeFilters,sizePicker,showColumns,changed as listChanges} from './staff-list-controls.mjs?v=1';
import {pettyCashOnly} from './staff-petty-access.mjs?v=1';
import {createPettyCashUI} from './staff-petty-cash.mjs?v=2';
import {createProjectBudgetUI} from './staff-project-budget.mjs?v=1';
import {createProductivityUI} from './staff-productivity.mjs?v=1';
import {createPaymentRefsUI,REFS_TAB} from './staff-payment-refs.mjs?v=1&tp=1';
import {exceptionsNotice} from './staff-client-choices.mjs?v=20261116-choices-v1';
import {configureLinksHtml} from './staff-configure-links.mjs?v=20261117-links-v1';
import {sourceChecklistPanel} from './staff-source-checklist.mjs?v=20261111-srcchk-v1';
import {createDiscussionUI} from './staff-discussion.mjs?v=20261026-v4&rev=20261119-nav';
import {communicationQr,letterDetails,letterDetailsQr} from './staff-communication-qr.mjs?v=20261104-letter-details';
import {partiesSection,partyFormFields,groupFormFields} from './staff-parties.mjs?v=20261110-taxrole-v3';
import {serviceFileSection,referenceAddFields} from './staff-service-file.mjs?v=20261110-taxrole-v3';
import {createAupUI,AUP_SERVICES} from './staff-aup.mjs?v=20261110-taxrole-v3';
import {letterStatus,defaultMode,letterPanelHtml} from './staff-letter-panel.mjs?v=20261224-letter-v1';
import {pageFrame} from './staff-page-frame.mjs?v=20261227-r3';
import {createKraUI} from './staff-kra.mjs?v=20261111-kraprog-v1&review=20261122-v1&calm=1&page=1';
import {createIncomingUI} from './staff-incoming.mjs?v=20261110-taxrole-v3&letters=1&social=2&tp=1';
import {createComplianceUI} from './staff-compliance.mjs?v=20261121-comply-v1&groups=1&tp=1';
import {createDeadlineUI} from './staff-deadlines.mjs?v=20261112-resources-v1&groups=1';
import {createSettingsHubUI} from './staff-settings-hub.mjs?v=20261117-actions-v1&review=20261227-v1&groups=1';
import {createStarterConfirmUI} from './staff-starter-confirm.mjs?v=20261112-resources-v1&groups=1';
import {createRoutingMapUI} from './staff-routing-map.mjs?v=20261119-alias-v1&firm=20270410';
import {createTemplateLibraryUI} from './staff-template-library.mjs?v=20261116-library-v1&groups=1';
import {createExportProfilesUI} from './staff-export-profiles.mjs?v=20261116-profiles-v1&groups=1';
import {createEligibilityUI} from './staff-eligibility.mjs?v=20261116-elig-v1&groups=1';
import {createToolsUI,calendarDays} from './staff-tools.mjs?v=20261116-tools-v1&srch=2&groups=1&tp=1';
import {createRolloverUI} from './staff-rollover.mjs?v=20261116-roll-v1';
import {createTaxRolesUI} from './staff-tax-roles.mjs?v=20261227-leads-v1&groups=1';
import {settingsCard} from './staff-settings-cards.mjs?v=20261112-resources-v1&groups=1';
import {resolveTab,tabForCard,CARD_HUB_KEY,PAGE_TITLES,ELSEWHERE,settingRows,elsewhereRows,layoutView,bindSettingsPage,rightsView} from './staff-settings-layout.mjs?v=20261228-groups&letters=1&hours=1';
import {createAuditRulesUI} from './staff-settings-audit-rules.mjs?v=20261228-groups';
import {createSettingsFrameUI} from './staff-settings-frame.mjs?v=20261118-approval-board-v1&groups=1';
import {createStatementReviewUI} from './staff-statement-review.mjs?v=20261118-approval-board-v1&bulk=20261122-v1';
import {createReadinessUI} from './staff-settings-readiness.mjs';
import {correctionsView,nairobiInput} from './staff-attendance-control.mjs?v=1';
import {createOfficeHoursUI} from './staff-office-hours.mjs?v=1';
import {createOwnerMatrixUI} from './staff-owner-matrix.mjs?v=20261117-actions-v1';
import {createMyApprovalsUI} from './staff-my-approvals.mjs?v=20261118-approval-board-v1&tax=20261125-v1&rev=20261119-nav&bf=20261210-starter-proposals&review=20261122-v1&bulk=20261122-v1&groups=1';
import {createResourcesUI} from './staff-resources.mjs?v=20261214-codes-v1&item-search=1&template=2&guides=3&groups=1&tp=1';
import {createInternalCodesUI} from './staff-internal-codes.mjs?v=20261214-v1&tp=1';
import {createTaxPlanUI} from './staff-tax-plan.mjs?v=20270420-v2&tp=2';
import {SELF_APPROVAL_WARNING} from './staff-self-approval.mjs?v=20261215-v1';
import {createDueBacklogUI} from './staff-due-backlog.mjs?v=20261112-resources-v1&groups=1';
import {createCreditUI,snapshotsView} from './staff-credits.mjs?v=20261116-whtvat-v1&cn=20261229';
import {createDocumentReviewUI} from './staff-document-review.mjs?v=20261110-taxrole-v3&retention=2';
import {createClientSupportUI} from './staff-client-support.mjs?v=20261111-physfile-v1&followups=1';
import {licencesSection,licenceFormFields} from './staff-licences.mjs?v=20261110-taxrole-v3';
import {createTaxConfigUI} from './staff-tax-config.mjs?v=20261119-fixes-v1&rev=20261119-legal&review=20261122-v1&starter=20261211-historical-vat&self-approval=1&sept=1&vatapp=1&leads=1&limit=1&groups=1&pf=1';
import {financeSummary,clientRecipients,shareMessage,mailtoLink,whatsappLink,whatsappNumber,pdfFromBase64,downloadBlob,printBlob,canSharePdf,sharePdf} from './staff-finance-records.mjs?v=20261227-followup';
import {carryFields,movementPanel,pendingNote} from './staff-credit-carry.mjs?v=1';
import {pdfFromDefinition} from './staff-list-pdf.mjs?v=2';
import {defaultTaxReportingPeriod,suggestedKraDueDate} from './staff-tax-period-defaults.mjs?v=20261110-taxrole-v3';
const suitePermissions={
 'petty-cash':'petty_cash_overview','petty-float-new':'petty_cash_float_open','petty-float-close':'petty_cash_float_close','petty-expense-new':'firm_expense_add','petty-expense-decide':'firm_expense_decide','petty-expense-reverse':'firm_expense_reverse','petty-topup':'petty_cash_topup_request','petty-topup-decide':'petty_cash_topup_decide','petty-count':'petty_cash_count_add','petty-plan-new':'petty_cash_plan_add','petty-plan-change':'petty_cash_plan_change','petty-plan-pay':'petty_cash_plan_pay','petty-plan-skip':'petty_cash_plan_skip','petty-budget-change':'petty_cash_budget_change','petty-budget-state':'petty_cash_budget_state','petty-budget-decide':'petty_cash_budget_decide','petty-box-open':'petty_cash_box_open','petty-box-pay':'petty_cash_box_pay','petty-box-decide':'petty_cash_box_decide','petty-box-reverse':'petty_cash_box_reverse','petty-box-count':'petty_cash_box_count','petty-box-handover':'petty_cash_box_count','petty-box-receive':'petty_cash_box_receive','petty-box-cancel':'petty_cash_box_receive','petty-box-review':'petty_cash_box_review','petty-box-lock':'petty_cash_box_lock','petty-box-close':'petty_cash_box_close','petty-box-settle':'petty_cash_box_settle','petty-box-settle-reverse':'petty_cash_box_settle_reverse',
 'invoice-view':'invoice_pdf','invoice-pdf':'invoice_pdf','invoice-new':'invoice_save','invoice-edit':'invoice_edit',
 'credit-new':'credit_note_save','credit-edit':'credit_note_save','credit-submit':'credit_note_submit','credit-issue':'credit_note_issue','credit-return':'credit_note_return','credit-void':'credit_note_void','credit-etims':'credit_note_etims_record','credit-pdf':'credit_note_pdf',
 'invoice-submit':'invoice_submit','invoice-check':'invoice_check','invoice-narration':'invoice_narration','credit-narration':'credit_note_narration','invoice-return':'invoice_check','invoice-post':'invoice_post','invoice-void':'invoice_void','invoice-reset':'invoice_reset_to_draft','invoice-writeoff':'invoice_write_off','etims-record':'invoice_etims_record',
 'invoice-duplicate':'invoice_save','acct-open':'billing_client_account','acct-receive':'billing_receipt_add','acct-receipt-open':'billing_receipt_read','acct-receipt-pdf':'billing_receipt_pdf','acct-receipt-print':'billing_receipt_pdf','acct-receipt-reverse':'billing_receipt_reverse','acct-refund':'advance_refund','acct-use-credit':'billing_credit_apply','acct-previous':'prior_billing_client','acct-wht-new':'billing_withholding_add','acct-attach':'billing_attachment_add','acct-invoice-new':'invoice_save','acct-statement':'statement','acct-excel':'statement',
 'list-export':'billing_report_export','bill-report':'billing_report','bill-export':'billing_report_export','bill-export-all':'billing_report_export','bill-follow':'billing_follow_ups','bill-contact':'billing_follow_up_add','bill-assign':'billing_follow_up_add','bill-remind':'billing_reminder_prepare','bill-statement':'statement','bill-prior':'billing_prior_compare','bill-prior-fix':'billing_prior_correct','bill-prior-add':'billing_prior_correct','bill-prior-reconcile':'billing_prior_reconcile','bill-prior-reopen':'billing_prior_reopen','bill-account-new':'billing_account_add','bill-account-state':'billing_account_state',
 'pref-open':'payment_ref_read','pref-correct':'payment_ref_correct','pref-upload':'payment_ref_upload','pref-template':'payment_ref_template','pref-export':'payment_ref_export','pref-tell':'payment_ref_notice_schedule','pref-messages':'payment_ref_notices','pref-send':'payment_ref_notice_decide','pref-cancel':'payment_ref_notice_decide',
 'payment-new':'billing_receipt_add','payment-reverse':'payment_reverse','advance-new':'advance_receive','advance-apply':'advance_apply',
 'advance-refund':'advance_refund','advance-transfer':'advance_transfer','fee-new':'fee_schedule_add','fee-generate':'fee_schedule_generate_due',
 'fee-pause':'fee_schedule_state','fee-resume':'fee_schedule_state','fee-cancel':'fee_schedule_state',
 budget:'budget_save','budget-open':'budget_read','budget-revise':'budget_save','budget-standard':'budget_standard_set','budget-waive':'budget_waive','fee-task':'fee_task_read','staff-rate':'staff_rate_add',wip:'wip_report',statement:'statement','prior-billing':'prior_billing_batches','prior-client':'prior_billing_client','task-billing':'billing_by_task',
 'letter-new':'correspondence_save','communication-new':'communication_save','communication-edit':{action:'communication_save',communication_id:true},
 'communication-view':'communication_resolve','communication-qr':'communication_qr','letter-pdf':'communication_letter_pdf',
 'olt-new':'correspondence_save','olt-edit':{action:'correspondence_save',letter_id:true},'olt-replace':'correspondence_save','olt-open':'correspondence_open','olt-file':'correspondence_file','olt-draft':'correspondence_draft_pdf','olt-draft-upload':'correspondence_draft_upload','olt-draft-file':'correspondence_file','olt-proof':'correspondence_proof_upload','olt-proof-file':'correspondence_proof','olt-export':'correspondence_export','olt-history':'correspondence_history_list','olt-history-add':'correspondence_history_save','olt-history-remove':'correspondence_history_remove','olt-history-file':'correspondence_history_file','olt-for-client':'correspondence_list','olt-for-project':'correspondence_list','olt-new-for':'correspondence_save','olt-directory':'correspondence_contacts',
 'olt-submit':'correspondence_submit','olt-return':'correspondence_return','olt-cancel':'correspondence_cancel','olt-response':'correspondence_response','olt-review':'correspondence_review','olt-waive':'correspondence_waive_review','olt-upload':'correspondence_upload','olt-issue':'correspondence_issue',
 'olt-withdraw':'correspondence_withdraw','olt-hold':'correspondence_hold','olt-send':'correspondence_dispatch','olt-delivery':'correspondence_dispatch_status','olt-link-close':'correspondence_link_close','olt-monitor':'correspondence_monitor','olt-channels':'correspondence_channels','olt-channel':'correspondence_channel_save','olt-certificate':'correspondence_certificate','olt-contact':'correspondence_contact_save','olt-contact-check':'correspondence_contact_check','olt-contact-archive':'correspondence_contact_archive','olt-consent':'correspondence_consent',
 'olt-permissions':'correspondence_permissions','olt-permission-add':'correspondence_permission_add','olt-permission-end':'correspondence_permission_end','olt-signatory':'correspondence_settings_save',
 'slib-open':'library_list','slib-item':'library_open','slib-new':'library_save','slib-next':'library_save','slib-edit':'library_save','slib-file':'library_upload','slib-submit':'library_submit','slib-cancel':'library_cancel','slib-return':'library_return','slib-publish':'library_publish','slib-withdraw':'library_withdraw','slib-archive':'library_archive','slib-owner':'library_owner','slib-history':'library_history','slib-readers':'library_readers','slib-hold':'library_hold','slib-grant':'library_grant','slib-grant-end':'library_grant_end','slib-print':'library_print','slib-download':'library_download',
 'fpay-open':'firm_pay_home','fpay-my-slip':'firm_pay_own_slip','fpay-my-slip-pdf':'firm_pay_own_slip','fpay-my-p9':'firm_pay_own_p9','fpay-my-fee':'firm_pay_own_fee','fpay-my-cert':'firm_pay_own_file','fpay-file':'firm_pay_file','fpay-person-new':'firm_pay_person_save','fpay-person-edit':'firm_pay_person_save','fpay-person-approve':'firm_pay_person_approve','fpay-rate-new':'firm_pay_rate_propose','fpay-rate-yes':'firm_pay_rate_decide','fpay-rate-no':'firm_pay_rate_decide','fpay-run-new':'firm_pay_run_start','fpay-run-amend':'firm_pay_run_start','fpay-line':'firm_pay_run','fpay-line-edit':'firm_pay_run_save','fpay-line-pdf':'firm_pay_slip','fpay-run-send':'firm_pay_run_submit','fpay-run-cancel':'firm_pay_run_cancel','fpay-run-check':'firm_pay_run_check','fpay-run-approve':'firm_pay_run_approve','fpay-run-return':'firm_pay_run_return','fpay-run-paid':'firm_pay_run_paid','fpay-run-journal':'firm_pay_run_journal','fpay-return-file':'firm_pay_return_file','fpay-filed':'firm_pay_return_record','fpay-taxpaid':'firm_pay_return_record','fpay-p9-check':'firm_pay_p9_prepare','fpay-p9-send':'firm_pay_p9_submit','fpay-p9-release':'firm_pay_p9_decide','fpay-p9-return':'firm_pay_p9_decide','fpay-p9-card':'firm_pay_p9_card','fpay-grant':'firm_pay_grant','fpay-grant-end':'firm_pay_grant_end','fpay-con-new':'firm_pay_consultant_save','fpay-con-edit':'firm_pay_consultant_save','fpay-con-file':'firm_pay_file_upload','fpay-con-approve':'firm_pay_consultant_approve','fpay-con-end':'firm_pay_consultant_end','fpay-claim-new':'firm_pay_claim_save','fpay-claim-edit':'firm_pay_claim_save','fpay-claim-invoice':'firm_pay_file_upload','fpay-claim-proof':'firm_pay_file_upload','fpay-claim-certfile':'firm_pay_file_upload','fpay-claim-confirm':'firm_pay_claim_confirmation','fpay-claim-send':'firm_pay_claim_step','fpay-claim-check':'firm_pay_claim_step','fpay-claim-approve':'firm_pay_claim_step','fpay-claim-return':'firm_pay_claim_step','fpay-claim-cancel':'firm_pay_claim_step','fpay-claim-paid':'firm_pay_claim_record','fpay-claim-posted':'firm_pay_claim_record','fpay-claim-tax':'firm_pay_claim_record','fpay-claim-cert':'firm_pay_claim_record',
 'contact-new':'contact_save','contact-edit':'contact_save','contacts-open':'contact_index_list','ctc-archive':'contact_index_archive','ctc-restore':'contact_index_restore','ctc-decide':'contact_index_decide','ctc-letter':'correspondence_save',
 'plg-new':'party_log_save','plg-edit':'party_log_save','plg-lead':'party_log_list','plg-letter':'correspondence_save','owner-new':'owner_add','owner-pin-edit':'owner_pin_amend',
 'correction-new':'attendance_correction_request','correction-withdraw':'attendance_correction_withdraw','correction-decide':'attendance_correction_decide',
 'weeks-open':'timesheet_week_read','weeks-rule':'timesheet_week_rule_save','weeks-rule-withdraw':'timesheet_week_rule_withdraw','week-internal':'timesheet_week_entry','week-internal-remove':'timesheet_week_entry','week-send':'timesheet_week_submit','week-back':'timesheet_week_take_back','week-decide':'timesheet_week_decide','weeks-report-excel':'timesheet_report_read','weeks-ot-new':'timesheet_overtime_request','weeks-ot-withdraw':'timesheet_overtime_withdraw','weeks-ot-decide':'timesheet_overtime_decide','weeks-ot-cancel':'timesheet_overtime_decide',
 'hours-new':'firm_hours_save','hours-day':'firm_hours_day','hours-withdraw':'firm_hours_withdraw',
 'internal-codes-open':'internal_code_list','tax-plan-open':'tax_plan_list','tax-plan-client':'tax_plan_read',
 'invoice-print':'invoice_pdf','invoice-email':'invoice_pdf','invoice-whatsapp':'invoice_pdf','invoice-share':'invoice_pdf',
 'credit-open':'credit_note_pdf','credit-print':'credit_note_pdf','credit-email':'credit_note_pdf','credit-whatsapp':'credit_note_pdf','credit-share':'credit_note_pdf',
 'prior-list':'prior_billing_list','prior-open':'prior_billing_list','prior-receipt-open':'prior_billing_list','priorreceipt-print':'prior_billing_list','priorreceipt-pdf':'prior_billing_list','priorreceipt-email':'prior_billing_list','priorreceipt-whatsapp':'prior_billing_list','priorreceipt-share':'prior_billing_list',
 'priordoc-print':'prior_billing_pdf','priordoc-email':'prior_billing_pdf','priordoc-whatsapp':'prior_billing_pdf','priordoc-share':'prior_billing_pdf','internal-code':'internal_code_list','tax-payment-link':'tax_payment_link','tax-penalty-create':'ledger_tax_penalty_create',
};
const financeSections=[['Dashboard','billingreport.view'],['Invoices','invoice.view'],['Client accounts','receipt.view'],['Credit notes','creditnote.view'],['Payments','receipt.view'],['Recurring fees','fee.view'],['Statements','statement.view'],['Debt collection','collection.view'],['Reports','billingreport.view'],['Previous system','priorbilling.view'],['Payment references','paymentref.view'],['Petty cash','pettycash.view'],['Budgets & WIP','wip.view'],['Productivity','wip.view']];
const financeRecordActions={
 'invoice-edit':'invoice','invoice-submit':'invoice','invoice-check':'invoice','invoice-return':'invoice','invoice-post':'invoice',
 'invoice-void':'invoice','invoice-reset':'invoice','invoice-narration':'invoice','credit-narration':'creditnote','invoice-writeoff':'invoice','etims-record':'invoice','invoice-print':'invoice',
 'invoice-email':'invoice','invoice-whatsapp':'invoice','invoice-share':'invoice','payment-new':'invoice','invoice-duplicate':'invoice','credit-new':'invoice','advance-apply':'invoice',
 'credit-edit':'creditnote','credit-submit':'creditnote','credit-issue':'creditnote','credit-return':'creditnote','credit-void':'creditnote',
 'credit-etims':'creditnote','credit-print':'creditnote','credit-email':'creditnote','credit-whatsapp':'creditnote','credit-share':'creditnote',
 'payment-reverse':'receipt','payment-print':'receipt','payment-pdf':'receipt','payment-email':'receipt','payment-whatsapp':'receipt','payment-share':'receipt',
 'advance-refund':'advance','advance-transfer':'advance','fee-pause':'fee','fee-resume':'fee','fee-cancel':'fee','fee-generate':'fee',
};
const standaloneFinanceActions=new Set(['invoice-new','invoice-pdf','credit-pdf','advance-new','fee-new']);
const pagedFinanceWrites=new Set(['invoice_submit','invoice_check','invoice_narration','credit_note_narration','invoice_write_off','invoice_reset_to_draft','invoice_post','invoice_void',
 'invoice_etims_record','advance_receive','advance_apply','advance_refund','advance_transfer','payment_add','payment_reverse','fee_schedule_state',
 'fee_schedule_add','credit_note_submit','credit_note_return','credit_note_void','credit_note_etims_record','credit_note_issue','budget_save','budget_decide','budget_waive','budget_standard_set']);
export function createSuiteUI(ctx){
 const {$,esc,field,select,form,modal,request,load,notice,shortDate,badge,clientName,projectName,staffName,firmName,today,empty}=ctx;
 let exactInvoice=null,exactRegister=null;
 const d=()=>ctx.data();
 const s=()=>{
  const snapshot=d(),suite=snapshot.suite;
  const invoice=exactInvoice?.snapshot===snapshot?exactInvoice:null;
  const entry=exactRegister?.snapshot===snapshot?exactRegister:null;
  if(!invoice&&!entry)return suite;
  const combine=(key,id)=>{
   const rows=new Map((suite[key]||[]).map(row=>[row[id],row]));
   for(const row of [...(invoice?.related?.[key]||[]),...(entry?.related?.[key]||[])])rows.set(row[id],row);
   if(invoice&&key==='invoices')rows.set(invoice.record.invoice_id,invoice.record);
   if(entry?.key===key)rows.set(entry.record[id],entry.record);
   return [...rows.values()];
  };
  return {...suite,invoices:combine('invoices','invoice_id'),payments:combine('payments','payment_id'),
   credit_notes:combine('credit_notes','credit_note_id'),advances:combine('advances','advance_id'),
   recurring_fees:combine('recurring_fees','fee_schedule_id')};
 };
 const financeRecordKeys={creditnote:'credit_notes',receipt:'payments',advance:'advances',fee:'recurring_fees'};
 function adoptFinanceRecord(kind,record,related){
  const snapshot=d();
  exactInvoice=kind==='invoice'?{snapshot,record,related}:null;
  exactRegister=kind==='invoice'?null:{snapshot,key:financeRecordKeys[kind],record,related};
 }
 const financeWrite=()=>d().me.finance_enabled??d().me.category_code==='PARTNER',leader=()=>['PARTNER','MANAGER'].includes(d().me.category_code),partner=()=>d().me.category_code==='PARTNER',editor=()=>['PARTNER','MANAGER','SUPERVISOR'].includes(d().me.category_code);
 const suiteAllowed=action=>{
  const right=suitePermissions[action];
  return !right||canUseAction(d().me.restricted_rights,typeof right==='string'?{action:right}:right);
 };
 const money=n=>new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(Number(n||0)),date=v=>v?.slice(0,10)||'',button=(action,label,id='',extra='')=>suiteAllowed(action)?`<button type="button" data-suite="${action}" data-id="${esc(id)}" ${extra}>${esc(label)}</button>`:'',table=(heads,rows,group)=>`<div class="scroll"><table${group===undefined?'':` data-views="${esc(group)}"`}><thead><tr>${heads.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c??''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
 const area=(name,label,value='',required=false)=>`<label class="full">${esc(label)}<textarea name="${name}" ${required?'required':''}>${esc(value)}</textarea></label>`,check=(name,label,yes=false)=>`<label class="full"><input type="checkbox" name="${name}" ${yes?'checked':''}>${esc(label)}</label>`;
 const val=f=>Object.fromEntries(f),submit=action=>f=>request({action,...val(f)}),holdLabel=p=>p.client_hold==='Inactive'?' (client Inactive)':p.client_hold==='Dormant'?' (client Dormant)':p.client_hold==='Archived'?' (left archived)':'',projectOptions=()=>ctx.filtered().projects.map(p=>[p.project_id,`${clientName(p.client_id)}${holdLabel(p)} · ${p.project_name} · ${firmName(p.handling_firm_id)}`]),clientOptions=()=>ctx.filtered().clients.map(c=>[c.client_id,c.company_name]);
 function financeForm(title,html,submit,afterSave,options={}){
  const paged=Array.isArray(d().workspace_sections)&&!!$('[data-invoice-register],[data-client-accounts],[data-billing-office],[data-payment-refs]');
  if(!paged){modal(title,html,submit,afterSave,options);return;}
  modal(title,html,submit,result=>{ctx.render();return afterSave?.(result);},{...options,refreshWorkspace:false});
 }
 function actionForm(title,body,action,extra={},label='Save',onBack){
  const open=pagedFinanceWrites.has(action)?financeForm:modal;
  open(title,form(body,label),f=>request({action,...extra,...val(f)}),onBack,{onBack});
 }
 const chat=createDiscussionUI(ctx);
 const taxConfig=createTaxConfigUI({...ctx,table,button,area,check});
 const aup=createAupUI({...ctx,button,area,check});
 const kra=createKraUI({...ctx,button,area,check});
 const incoming=createIncomingUI({...ctx,button,area,check});
 // Forensic screens are downloaded only the first time a forensic button is pressed.
 let forensicUI=null;
 const forensic={async handle(action,id){
  if(!String(action||'').startsWith('forensic-'))return false;
  forensicUI??=import('./staff-forensic.mjs?v=20261110-taxrole-v3&tp=1').then(({createForensicUI})=>createForensicUI({...ctx,button,area,check})).catch(error=>{forensicUI=null;throw error;});
  return (await forensicUI).handle(action,id);
 }};
 // Official letters are downloaded the first time the Letters tab is opened.
 let lettersUI=null,lettersLoad=null;
 const loadLetters=()=>lettersLoad??=import('./staff-letters.mjs?v=4').then(({createLettersUI})=>lettersUI=createLettersUI({ctx,button,area,check,table,clientOptions})).catch(error=>{lettersLoad=null;throw error;});
 const compose=async to=>(await loadLetters()).compose(to);
 // Contacts and the log of calls with leads and third parties are downloaded the first time they are opened.
 let contactsLoad=null,partyLogUI=null,partyLogLoad=null;
 const loadContacts=()=>contactsLoad??=import('./staff-contacts.mjs?v=1&tp=1').then(({createContactsUI})=>createContactsUI({ctx,button,table,check,clientOptions,compose})).catch(error=>{contactsLoad=null;throw error;});
 let libraryLoad=null;const loadLibrary=()=>libraryLoad??=import('./staff-library.mjs?v=1&tp=1').then(({createLibraryUI})=>createLibraryUI({ctx,button,table,area,check})).catch(error=>{libraryLoad=null;throw error;});
 let weeksLoad=null;const loadWeeks=()=>weeksLoad??=import('./staff-time-weeks.mjs?v=3').then(({createTimeWeeksUI})=>createTimeWeeksUI({ctx,button,table,area})).catch(error=>{weeksLoad=null;throw error;});
 let firmPayLoad=null;const loadFirmPay=()=>firmPayLoad??=import('./staff-firm-pay.mjs?v=1&tp=1&since=1').then(({createFirmPayUI})=>createFirmPayUI({ctx,button,table,area,check})).catch(error=>{firmPayLoad=null;throw error;});
 const loadPartyLog=()=>partyLogLoad??=import('./staff-party-log.mjs?v=1').then(({createPartyLogUI})=>partyLogUI=createPartyLogUI({ctx,button,area,table})).catch(error=>{partyLogLoad=null;throw error;});
 const complianceUi=createComplianceUI({...ctx,button,area,check});
 const deadlines=createDeadlineUI({...ctx,button,area,check});
 const hubCtx={...ctx,openSection:(o,s)=>openSection(o,s)};
 const settingsHub=createSettingsHubUI(hubCtx);
 const stmtReview=createStatementReviewUI(ctx);
 const ownerMatrix=createOwnerMatrixUI({...ctx,hubRefresh:()=>{settingsHub.refresh();}});
 const readiness=createReadinessUI(hubCtx);
 const officeHours=createOfficeHoursUI({...ctx,button,table,area});
 const myApprovals=createMyApprovalsUI({...ctx,openSection,canEditTax:()=>canUseAction(d().me.restricted_rights,{action:'rate_save'},'settings'),openTaxRule:taxConfig.openReviewRule,openStatementReview:stmtReview.open});
 // Where an Open button goes (build 2839): a Settings tab, the grouped statement-line review, or the area that holds the setting.
 const AREA_NAMES={projects:NAV_NAMES.projects,clients:NAV_NAMES.clients,documents:NAV_NAMES.documents,audit:NAV_NAMES.audit};
 async function openSection(o,s){
  if(o.review==='statement')return stmtReview.open();
  if(o.review==='kra-settings')return act('kra-settings-page','');
  if(o.open)return act(o.open,'');
  if(o.tab){setSettingsTab(o.tab,o.item);await ctx.navigate('firms');return;}
  if(o.view&&await ctx.navigate(o.view,o.at))ctx.notice(`Opened ${AREA_NAMES[o.view]||o.view}. ${s.title}: ${s.where}.`);
 }
 const frame=createSettingsFrameUI({...ctx,setSettingsTab:(code,item)=>setSettingsTab(code,item)});
 const starterConfirm=createStarterConfirmUI({...ctx,button,area,check});
 const routingMap=createRoutingMapUI({...ctx,button,area,check});
 const templateLibrary=createTemplateLibraryUI({...ctx,button,area,check});
 const auditRules=createAuditRulesUI({...ctx});
 const exportProfiles=createExportProfilesUI({...ctx,button,area,check});
 const eligibility=createEligibilityUI({...ctx,button,area,check});
 const tools=createToolsUI({...ctx,button,area,check});
 const rollover=createRolloverUI({...ctx,button,area,check});
 const taxRoles=createTaxRolesUI({...ctx,button,area,check});
 const dueBacklog=createDueBacklogUI({...ctx,button,area,check});
 const resources=createResourcesUI(ctx);
 const internalCodes=createInternalCodesUI({request,esc,modal,page:ctx.page});const taxPlan=createTaxPlanUI({request,esc,modal,notice,page:ctx.page,openPayroll:(...a)=>ctx.openBeforeFiling?.(...a)});
 // Tax & Returns working area, step 1 (17 Dec 2026): compliance calendar and the iTax-style client tax area (read only).
 // "Prepare this return" opens the existing New tax period form, filled in for the chosen client, obligation and period.
 let taxArea=null,taxAreaLoad=null;
 function prepareTaxArea(){
  if(taxArea)return Promise.resolve(taxArea);
  taxAreaLoad??=import('./staff-tax-area.mjs?v=20261217-taxarea-v16&tp=1&itax=1').then(({createTaxAreaUI})=>{
   taxArea=createTaxAreaUI({
    request,esc,button,clientOptions,firm:ctx.firm,onRouteChange:state=>{ctx.saveTaxLocation?.(state);showTaxPane(state.tab,true);},
    canPrepare:()=>d().me.category_code!=='INTERN',canAmend:leader,
    // The client tax report uses the same print, email, WhatsApp and Communications steps as invoices and receipts.
    reportOutputs:{toBlob:pdfFromBase64,print:printBlob,download:downloadBlob,canShare:canSharePdf,
     send:async(channel,r)=>{await ctx.ensureWorkspaceSection?.('contact_register');sendShare(r,channel);},
     share:async(r,file)=>{const m=shareMessage(r.messageKind,{...r.text,money});try{await sharePdf(file.blob,file.fileName,{title:m.subject,text:m.body});}catch(error){if(error?.name!=='AbortError')throw Error('This device could not share the PDF. Use Email or WhatsApp instead.');}}},
    kitWith:{person:()=>d().me.staff_id,modal,form},
    canVat:action=>canUseAction(d().me.restricted_rights,{action}),
    canPayroll:()=>!['INTERN','ADMIN'].includes(d().me.category_code)&&canUseAction(d().me.restricted_rights,{action:'statutory_file_payroll_overview'},'projects'),canPayrollAction:action=>canUseAction(d().me.restricted_rights,{action},'projects'),payrollScope:()=>taxScope?.kind==='project'?{project_id:taxScope.id}:taxScope?.kind==='client'?{client_id:taxScope.id}:null,notice,
    canLink:()=>!['INTERN','ADMIN'].includes(d().me.category_code)&&suiteAllowed('tax-payment-link'),
    canItaxCheck:()=>canUseAction(d().me.restricted_rights,{action:'itax_check_save'}),canKraLedger:()=>!['INTERN','ADMIN'].includes(d().me.category_code)&&canUseAction(d().me.restricted_rights,{action:'kra_ledger_draft'}),canReconcile:()=>canUseAction(d().me.restricted_rights,{action:'tax_ledger_record'}),
    canSignOff:()=>leader()&&canUseAction(d().me.restricted_rights,{action:'tax_ledger_decide'}),
    canPenalty:()=>!['INTERN','ADMIN'].includes(d().me.category_code)&&suiteAllowed('tax-penalty-create'),
    prepare:async period=>{
     await act('tax-new');
     const form=$('#editForm');if(!form)return;
     const matches=ctx.filtered().projects.filter(project=>project.client_id===period.client_id);
     const project=matches.find(row=>row.service_code==='TAX-COMP')||matches[0];
     if(project&&[...form.elements.project_id.options].some(option=>option.value===project.project_id))form.elements.project_id.value=project.project_id;
     if([...form.elements.kind.options].some(option=>option.value===period.kind))form.elements.kind.value=period.kind;
     form.elements.kind.dispatchEvent(new Event('change'));
     form.elements.starts_on.value=period.starts_on;form.elements.ends_on.value=period.ends_on;
     form.elements.ends_on.dispatchEvent(new Event('change'));
    },
   });
   return taxArea;
  }).finally(()=>{taxAreaLoad=null;});
  return taxAreaLoad;
 }
 const docReview=createDocumentReviewUI({...ctx,button,area,check});
 const clientSupport=createClientSupportUI({...ctx,button,area,check});
 const credits=createCreditUI({...ctx,button,area,check,openTax:id=>taxOpen(id)});
 let settingsTab='firm',settingsItem='',settingsQuery='',settingsRowsNow=[],financeTab='Invoices',timeTab='My HR',commsTab='My Follow-ups',taxPage=0,reviewCase='',reviewTab='summary';
 const tabs=(name,values,current,labels={})=>`<div class="actions subnav">${values.map(v=>button(name,labels[v]||v,v,`class="${v===current?'primary':''}"`)).join('')}</div>`;
 const creditFor=i=>(s().advances||[]).filter(a=>a.client_id===i.client_id&&a.firm_id===i.firm_id&&Number(a.balance)>0&&(!a.project_id||a.project_id===i.project_id)),creditTotal=i=>round(creditFor(i).reduce((t,a)=>t+Number(a.balance),0));
 // Finance & Billing (build: finance records). One list per record type, each record opens a detail view with
 // Print, Download PDF, Email and WhatsApp. Workflow buttons and rights are unchanged: they moved from the list rows
 // into the detail view, the way Communications and Projects open a record before acting on it.
 const invBalance=i=>round(Math.max(0,Number(i.total_amount)-Number(i.paid_amount||0)-Number(i.credited_amount||0)-Number(i.written_off_amount||0)-Number(i.withheld_amount||0)));
 const reviewNote=i=>i.status!=='Draft'?'':i.review_stage==='Submitted'?`<small>Submitted by ${esc(staffName(i.submitted_by))}</small>`:i.review_stage==='Checked'?`<small>Checked by ${esc(staffName(i.checked_by))}${i.review_override_reason?' (Partner override recorded)':''}</small>`:i.return_note?`<small class="error">Returned: ${esc(i.return_note)}</small>`:'';
 const managerCanIssue=(c,inv)=>d().me.category_code==='MANAGER'&&c.status==='Submitted'&&c.reason_code==='Fee agreed down'&&c.prepared_by!==d().me.staff_id&&String(c.reason||'').trim().length>=10&&Number(c.net_amount)<=round(Number(inv.net_amount||0)*Number(d().firms.find(f=>f.firm_id===c.firm_id)?.manager_discount_limit_pct??5)/100);
 const canReset=i=>financeWrite()&&leader()&&i.status==='Posted'&&!i.etims&&Number(i.paid_amount)===0&&!Number(i.credited_amount||0)&&!Number(i.written_off_amount||0)&&!Number(i.withheld_amount||0)&&!i.has_active_credit_note&&!(s().credit_notes||[]).some(c=>c.invoice_id===i.invoice_id&&c.status!=='Void')&&!!d().firms.find(f=>f.firm_id===i.firm_id)?.allow_invoice_reset_to_draft;
 const invoiceStage=i=>i.status==='Draft'&&i.review_stage&&i.review_stage!=='Draft'?`Pending approval (${i.review_stage.toLowerCase()})`:i.status==='Void'?'Cancelled':i.status;
 // The person checking may correct each line's narration once; the button goes once it is used.
 const narrationFix=(kind,r,n)=>{
  const open=kind==='invoice'?r.status==='Draft'&&['Submitted','Checked'].includes(r.review_stage):r.status==='Submitted',changed=(r.narration_changes||[]).find(x=>Number(x.line_no)===n);
  if(changed)return `<small>Corrected by ${esc(staffName(changed.by))}. It was: ${esc(changed.before)}</small>`;
  const id=kind==='invoice'?r.invoice_id:r.credit_note_id;
  return open&&financeWrite()&&leader()&&(kind==='invoice'?r.submitted_by:r.prepared_by)!==d().me.staff_id?`<div>${button(kind==='invoice'?'invoice-narration':'credit-narration','Correct narration',id,`data-line-no="${n}"`)}</div>`:'';
 };
 const serviceOf=l=>esc(d().services.find(x=>x.service_code===l.service_code)?.service_name||'Not given');
 const lineDetail=l=>`${l.project_id?`<small>Project: ${esc(projectName(l.project_id))}</small>`:''}${l.billing_type==='Recurring'?`<small>Recurring, ${esc(String(l.recurrence_frequency||'').toLowerCase())} · next bill ${shortDate(l.next_billing_date)}</small>`:''}`;
 const invoiceActions=i=>(financeWrite()&&i.status==='Draft'&&(i.review_stage||'Draft')==='Draft'?button('invoice-edit','Edit draft',i.invoice_id)+button('invoice-submit','Submit for check',i.invoice_id):'')+(financeWrite()&&i.status==='Draft'&&i.review_stage==='Submitted'?button('invoice-check','Check / return',i.invoice_id):'')+(financeWrite()&&i.status==='Draft'&&i.review_stage==='Checked'?button('invoice-post','Post',i.invoice_id)+button('invoice-return','Return to draft',i.invoice_id):'')+(financeWrite()&&i.status==='Posted'&&invBalance(i)>0?button('payment-new','Receive money',i.invoice_id):'')+(financeWrite()&&i.status==='Posted'&&round(Number(i.total_amount)-Number(i.credited_amount||0))>0?button('credit-new','Credit note',i.invoice_id):'')+(financeWrite()&&i.status==='Posted'&&invBalance(i)>0&&creditTotal(i)>0?button('advance-apply',`Apply advance (${money(creditTotal(i))})`,i.invoice_id):'')+(financeWrite()&&i.status==='Posted'&&!i.etims?button('etims-record','Record eTIMS number',i.invoice_id):'')+((canReset(i)?button('invoice-reset','Reset to draft',i.invoice_id):'')+(partner()&&financeWrite()&&i.status==='Posted'&&invBalance(i)>0?button('invoice-writeoff','Write off balance',i.invoice_id):''))+(financeWrite()?button('invoice-duplicate','Duplicate',i.invoice_id):'')+(financeWrite()&&i.status!=='Void'?button('invoice-void','Cancel invoice',i.invoice_id,'class="danger"'):'');
 const creditActions=(c,inv)=>(financeWrite()&&c.status==='Draft'?button('credit-edit','Edit draft',c.credit_note_id)+button('credit-submit','Submit',c.credit_note_id):'')+(partner()&&c.status==='Submitted'?button('credit-issue','Issue',c.credit_note_id)+button('credit-return','Return to draft',c.credit_note_id):managerCanIssue(c,inv)?button('credit-issue','Issue (discount within your limit)',c.credit_note_id):'')+(financeWrite()&&c.status==='Issued'&&!c.etims_credit_note_no?button('credit-etims','Record eTIMS number',c.credit_note_id):'')+(partner()&&['Draft','Submitted'].includes(c.status)||partner()&&c.status==='Issued'&&!c.etims_credit_note_no?button('credit-void','Void',c.credit_note_id,'class="danger"'):'');
 // Billing from the previous system (Odoo), read once per sign-in so it sits in the same lists as ERP records.
 let priorList=null,priorLoading=null;
 const loadPrior=()=>{if(priorList||priorLoading||!suiteAllowed('prior-list'))return;priorLoading=request({action:'prior_billing_list'}).then(r=>{priorList=r;},()=>{priorList={documents:[],receipts:[],denied:true};}).finally(()=>{priorLoading=null;if(document.querySelector('.finance-area'))ctx.render();});};
 const priorDocs=(kind,keep)=>(priorList?.documents||[]).filter(x=>x.kind===kind&&keep(x));
 const searchBox=label=>`<label class="finance-search"><span class="sr-only">Search ${esc(label)}</span><input type="search" data-finance-search placeholder="Search ${esc(label)} by number, client or reference" autocomplete="off"></label>`;
 const searchable=(...parts)=>parts.filter(Boolean).join(' ').toLowerCase();
 // Amounts line up on the right, so they can be compared down the column.
 const AMOUNTS=new Set(['Total','Balance','Amount','Applied','Refunded / moved','Credit left','Fee before VAT','Agreed fee','Budget hours','Budget cost']),amountHead=h=>AMOUNTS.has(h)?' class="amount"':'';
 const listTable=(heads,rows,emptyText)=>rows.length?`<div class="scroll"><table data-views="Status" data-finance-list aria-label="${esc(heads[0])} list"><thead><tr>${heads.map(h=>`<th${amountHead(h)}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr data-search="${esc(r.search)}">${r.cells.map((c,i)=>`<td${amountHead(heads[i])}>${c??''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:empty(emptyText);
 const fromPrior='<small>Previous system</small>';
 function financeKpis(invoices,payments,creditNotes,prior,serverSummary){
  const k=serverSummary||financeSummary({invoices,payments,creditNotes,today:today()});
  const priorOpen=prior.filter(x=>Number(x.outstanding||0)>0),priorOver=priorOpen.filter(x=>x.due_date&&String(x.due_date).slice(0,10)<today());
  const add=(a,b)=>round(a+b),month=today().slice(0,7),priorReceived=(serverSummary?[]:priorList?.receipts||[]).filter(r=>String(r.payment_date).slice(0,7)===month).reduce((t,r)=>t+Number(r.amount||0),0);
  const tile=(label,value,note)=>`<div><small>${esc(label)}</small><strong>${value}</strong>${note?`<small class="muted">${esc(note)}</small>`:''}</div>`;
  return `<div class="finance-kpis" aria-label="Finance summary">${tile('Owed by clients',money(add(k.outstanding,priorOpen.reduce((t,x)=>t+Number(x.outstanding),0))),`${k.openCount+priorOpen.length} open invoice(s)`)}${tile('Overdue',money(add(k.overdue,priorOver.reduce((t,x)=>t+Number(x.outstanding),0))),`${k.overdueCount+priorOver.length} past the due date`)}${tile('Received this month',money(add(k.received,priorReceived)),'')}${tile('Waiting for a check',String(k.awaitingCheck),`${k.drafts} draft invoice(s)`)}</div>`;
 }
 const financeRegisterKeys={Invoices:'invoices','Credit notes':'credit_notes','Recurring fees':'recurring_fees','Budgets & WIP':'project_budgets'};
 const paymentTabs={'Receipts':'receipts','Advances received':'advances','Refunds and transfers':'advance_movements'};
 let paymentTab='Receipts',financeScope=null;
 // Opened from the section's front page, a list shows only the tabs of its own group. One client's or project's billing has no front page, so it keeps them all.
 // A tab, the page title and the front page use one name for one list.
 const tabNames=(view,list)=>Object.fromEntries(list.map(t=>[t,listLabel(view,t)||t]));
 // The top of every finance list: its own name, the firm it covers, one main button and a More menu.
 const financeHead=(firm,{primary='',more='',note=''}={})=>listFrame('finance',financeTab,{title:NAV_NAMES.finance,esc,summary:`KES · ${firm?firmName(firm):'All firms you can see'}${note}`,primaryHtml:primary,moreHtml:more});
 const financeTabs=allowed=>{const shown=financeScope?allowed:siblingTabs('finance',financeTab,allowed);return shown.length>1?tabs('finance-tab',shown,financeTab,tabNames('finance',shown)):'';};
 const financeRegisterKey=()=>financeTab==='Payments'?paymentTabs[paymentTab]:financeRegisterKeys[financeTab];
 let invoiceRegister=null,priorDetail=null,legacyFinanceLoading=null;
 function invoiceRegisterState(){
  const snapshot=d(),firm=ctx.firm()||null,register=financeRegisterKey(),scope=financeScope;
  const scopeKey=scope?`${scope.kind}.${scope.id}`:'';
  if(invoiceRegister?.snapshot!==snapshot||invoiceRegister.firm!==firm||invoiceRegister.register!==register||invoiceRegister.scopeKey!==scopeKey){
   // A list keeps its filters, search and page while the person moves between lists or the workspace is read again. Another firm starts on its first page.
   const place=register+'/'+scopeKey,staff=d().me.staff_id,kept=listPlaces.get(place),prefs=listPrefs(globalThis.localStorage,staff,register);
   const filters=kept?.staff===staff?kept.filters:(!scope&&listFromAddress(register,ctx.readListLocation?.()))||{...listDefaults(),size:prefs.size};
   invoiceRegister={snapshot,firm,register,scope,scopeKey,place,prefs,filters,page:kept?.staff===staff&&kept.firm===firm?kept.page:0,query:kept?.staff===staff?kept.query:'',result:null,pending:false,error:''};
  }
  return invoiceRegister;
 }
 const listPlaces=new Map();
 const keepPlace=state=>listPlaces.set(state.place,{staff:d().me.staff_id,firm:state.firm,page:state.page,query:state.query,filters:state.filters});
 const reloadList=change=>{const state=invoiceRegisterState();invoiceRegister={...state,...change,result:null,pending:false,error:''};keepPlace(invoiceRegister);ctx.render();};
 const filterList=change=>{const state=invoiceRegisterState();reloadList({page:0,filters:cleanList(state.register,{...state.filters,...change})});};
 // The controls above and below a list are the same for every Finance list. `columns` are its headings.
 function listTop(state,columns,label){
  return `${quickViews(state.register,state.filters,state.result?.counts||null,esc)}
   <form class="filters" data-invoice-register-search><label>Search ${esc(label)}<input type="search" name="query" value="${esc(state.query)}" maxlength="150" placeholder="Number, client or reference"></label><button type="submit">Search</button></form>
   ${filterBar(state.register,state.filters,{saved:state.prefs.saved,hidden:state.prefs.hidden,columns},esc)}${activeFilters(state.register,state.filters,state.query,esc)}`;
 }
 function listBottom(state,what,label){
  const page=state.result,range=page.rows.length?`${page.page*page.page_size+1}–${page.page*page.page_size+page.rows.length}`:'0',pages=Math.max(1,Math.ceil(page.total/page.page_size));
  return `<div class="actions list-pages" aria-label="${label}"><span>${range} of ${page.total} ${what}</span>${button('invoice-register-page','Previous page',page.page-1,page.page===0?'disabled':'')}<span>Page ${page.page+1} of ${pages}</span>${button('invoice-register-page','Next page',page.page+1,page.has_more?'':'disabled')}${sizePicker(state.filters,esc)}${button('list-export','Export to Excel','',page.total?'':'disabled')}</div>`;
 }
 const listRows=(state,heads,rows,emptyText)=>{const shown=showColumns(heads,rows,state.prefs.hidden);return `<div class="list-rows" data-unfolded>${listTable(shown.heads,shown.rows,listChanges(state.filters).some(k=>!['size','sort'].includes(k))||state.query?'Nothing matches these filters.':emptyText)}</div>`;};
 function invalidateInvoicePage(){
  if(invoiceRegister)invoiceRegister={...invoiceRegister,result:null,pending:false,error:''};
  priorDetail=null;priorList=null;exactInvoice=null;exactRegister=null;accounts.invalidate();office.invalidate();paymentRefs.invalidate();
 }
 function invoiceRegisterHtml(tabsAllowed){
  const state=invoiceRegisterState(),page=state.result;
  const primary=!state.scope&&financeWrite()?button('invoice-new','+ New invoice','','class="primary"'):state.scope?.kind==='client'?button('acct-open','Client account',state.scope.id):'';
  const rows=(page?.rows||[]).map(row=>({search:'',cells:[
   `<b>${esc(row.reference||'Draft')}</b>${row.historical?fromPrior:row.etims_number?`<small>eTIMS ${esc(row.etims_number)}</small>`:row.status==='Posted'?'<small class="error">eTIMS number not recorded</small>':''}`,
   `${esc(row.company_name)}<small>${esc(row.firm_code||'Firm not given')}</small>`,
   `${shortDate(row.record_date)}<small>Due ${row.due_date?shortDate(row.due_date):'date not given'}</small>${row.billing==='Recurring'?'<small>Recurring</small>':''}`,
   money(row.total_amount),row.status==='Posted'?money(row.balance):'—',
   // Posted is the accounting step. Whether the client has paid is said separately, so one is never read as the other.
   row.status==='Posted'?`${badge(row.settlement||(Number(row.balance)>0?'Unpaid':'Paid'))}<small>Posted</small>${row.days_overdue>0?`<small class="overdue-text">${row.days_overdue} day${row.days_overdue===1?'':'s'} overdue</small>`:''}`:badge(invoiceStage(row)),
   button(row.historical?'prior-invoice-page-open':'invoice-view','Open',row.id)
  ]}));
  const heads=['Invoice','Client / firm','Date','Total','Balance','Status',''];
  return `<section class="card finance-area" data-invoice-register>${financeHead(state.firm,{primary})}
   ${financeTabs(tabsAllowed)}${page?financeKpis([],[],[],[],page.summary):''}
   ${page?'<p class="muted list-note">The figures above are for every invoice you can see here, as at today. The list below follows your filters.</p>':''}
   ${listTop(state,heads,'invoices')}
   ${state.error?`<p role="alert">${esc(state.error)}</p>${button('invoice-register-retry','Retry')}`:page?`<p class="list-sum">${page.total} invoice${page.total===1?'':'s'} in this list · Posted value <b>${money(page.matched.invoiced)}</b> · Still owed <b>${money(page.matched.balance)}</b></p>`+listRows(state,heads,rows,'No invoices yet.')+listBottom(state,'invoices','Invoice pages'):'<p role="status">Loading invoices…</p>'}</section>`;
 }
 function otherFinanceRegisterHtml(tabsAllowed){
  const state=invoiceRegisterState(),page=state.result;
  const firmNameOrCode=row=>esc(row.firm_code||firmName(row.firm_id)||'Firm not given');
  const party=row=>`${esc(row.company_name||'') }<small>${firmNameOrCode(row)}</small>`;
  const open=(row,action)=>button(row.origin==='erp'?action:'prior-invoice-page-open','Open',row.id);
  const layouts=new Map([
   ['credit_notes',{heads:['Credit note','Client / firm','Date','Reason','Amount','Status',''],cells:r=>[
    `<b>${esc(r.reference||'Draft credit note')}</b><small>Against ${esc(r.related_reference||'—')}</small>${r.origin==='erp'?'':fromPrior}`,
    party(r),shortDate(r.record_date),esc(r.description),money(r.amount),badge(r.status),open(r,'credit-open')
   ]}],
   ['receipts',{heads:['Receipt','Client / firm','Invoice','Date / method','Amount','Status',''],cells:r=>[
    `<b>${esc(r.reference)}</b>${['erp','client_receipt'].includes(r.origin)?'':fromPrior}`,party(r),esc(r.related_reference||''),
    `${shortDate(r.record_date)}<small>${esc(r.description||'')}${r.extra?' · '+esc(r.extra):''}</small>`,money(r.amount),badge(r.status),r.origin==='client_receipt'?button('acct-receipt-open','Open',r.id):open(r,'payment-open')
   ]}],
   ['advances',{heads:['Receipt','Client / firm','Project','Received','Reference','Amount','Applied','Refunded / moved','Credit left','Action'],cells:r=>[
    esc(r.reference),party(r),esc(r.related_reference||'Any project'),`${shortDate(r.record_date)}<small>${esc(r.description)}</small>`,
    esc(r.extra),money(r.amount),money(r.applied),money(r.moved),money(r.balance),
    leader()&&Number(r.balance)>0?button('advance-refund','Refund',r.id)+button('advance-transfer','Move to another firm',r.id):''
   ]}],
   ['advance_movements',{heads:['Voucher','Date','Type','From advance','Amount','Reference','Reason'],cells:r=>[
    esc(r.reference),shortDate(r.record_date),`${esc(r.status)}<small>${esc(r.method||'')}</small>`,
    `${esc(r.related_reference||'')}<small>${firmNameOrCode(r)}</small>`,money(r.amount),esc(r.extra),
    esc(r.description)+(r.destination_receipt?`<small>To ${esc(r.destination_receipt)} · ${esc(firmName(r.destination_firm))}</small>`:'')
   ]}],
   ['project_budgets',{heads:['Project','Effective date','Agreed fee','Budget hours','Budget cost','Billing'],cells:r=>[
    esc(r.related_reference),shortDate(r.record_date),money(r.amount),esc(r.budgeted_hours),money(r.budgeted_cost),button('task-billing','Billed by task',r.project_id)
   ]}],
   ['recurring_fees',{heads:['Project / invoice description','Fee before VAT','VAT rate','Frequency / dates','Status','Actions'],cells:r=>[
    `${esc(r.related_reference)}<small>${esc(r.description)}</small>`,money(r.amount),`${Number(r.vat_rate)}%`,
    `${esc(r.extra)}<small>${shortDate(r.record_date)} – ${r.ends_on?shortDate(r.ends_on):'No end date'}</small>`,
    badge(r.status)+(r.invoice_count==null?'':`<small>${r.invoice_count} invoice draft(s) created</small>`),
    (leader()&&r.status==='Active'?button('fee-generate','Create due drafts',r.id)+button('fee-pause','Pause',r.id):'')
    +(leader()&&r.status==='Paused'?button('fee-resume','Resume',r.id):'')
    +(leader()&&['Active','Paused'].includes(r.status)?button('fee-cancel','Cancel future fees',r.id):'')
   ]}]
  ]);
  const {heads,cells}=layouts.get(state.register);
  const primary=!state.scope&&state.register==='recurring_fees'&&partner()?button('fee-new','+ Set up recurring fee','','class="primary"')
   :!state.scope&&financeTab==='Payments'&&financeWrite()?button('acct-receive','+ Receive money','','class="primary"')
   :!state.scope&&state.register==='project_budgets'&&leader()?button('budget','+ Prepare a budget','','class="primary"'):'';
  const more=state.scope?'':financeTab==='Payments'&&financeWrite()?button('advance-new','Record advance for a project'):state.register==='project_budgets'?button('wip','Open profitability report'):'';
  return `<section class="card finance-area" data-invoice-register data-finance-register="${esc(state.register)}">
   ${financeHead(state.firm,{primary,more})}
   ${financeTabs(tabsAllowed)}${financeTab==='Payments'?tabs('finance-payment-tab',Object.keys(paymentTabs),paymentTab):''}
   ${!state.scope&&state.register==='project_budgets'?'<div id="projectBudgets" data-unfolded><p role="status">Loading budgets to finish…</p></div><h3>Budgets in force</h3>':''}
   ${listTop(state,heads,financeTab.toLowerCase())}
   ${state.error?`<p role="alert">${esc(state.error)}</p>${button('invoice-register-retry','Retry')}`:page?listRows(state,heads,page.rows.map(row=>({search:'',cells:cells(row)})),'No records yet.')+listBottom(state,'records','Finance register pages'):'<p role="status">Loading finance register…</p>'}</section>`;
 }
 async function paintFinance(){
  const bar=$('.finance-area>.subnav'),on=bar?.querySelector('.primary');if(on&&bar.scrollWidth>bar.clientWidth)bar.scrollLeft=Math.max(0,on.offsetLeft-bar.offsetLeft-20);
  const listed=$('[data-invoice-register]')&&!financeScope?invoiceRegisterState():null;
  if(!financeScope)ctx.saveListLocation?.(listed?listAddress(listed.register,listed.filters):'');
  const petty=$('#pettyCash');
  if(petty){if(!petty.dataset.state)await pettyCash().catch(error=>{petty.dataset.state='failed';petty.innerHTML=`<p class="error" role="alert">${esc(error.message)}</p>${button('petty-cash','Try again')}`;});return;}
  if($('[data-client-accounts]')){await accounts.paint();return;}
  if($('[data-billing-office]')){await office.paint();return;}
  if($('[data-payment-refs]')){await paymentRefs.paint();return;}
  if($('#projectBudgets'))budgetUi.paint(ctx.firm());
  if($('#productivityPage'))void productivityUi.paint();
  if($('[data-invoice-register]')){
   const state=invoiceRegisterState();
   if(state.pending||state.result||state.error)return;
   state.pending=true;
   try{const result=await ctx.readFinanceInvoicePage({page:state.page,query:state.query,firmId:state.firm,register:state.register,scope:state.scope,filters:listRequest(state.filters,today())});
    if(invoiceRegister===state)state.result=result;
   }catch(error){if(invoiceRegister===state)state.error=error.message;}
   finally{state.pending=false;if(invoiceRegister===state&&$('[data-invoice-register]')&&d()===state.snapshot)ctx.render();}
   return;
  }
  const host=$('[data-finance-register-loading]'),snapshot=d();
  if(!host||legacyFinanceLoading===snapshot)return;
  legacyFinanceLoading=snapshot;
  try{await ctx.ensureWorkspaceSection('finance_registers');if(d()===snapshot&&$('[data-finance-register-loading]'))ctx.render();}
  catch(error){if(d()===snapshot&&host.isConnected){host.setAttribute('role','alert');host.textContent=error.message;}}
  finally{if(legacyFinanceLoading===snapshot)legacyFinanceLoading=null;}
 }
 function finance(scope=null){
  financeScope=scope;
  const inScope=record=>workspaceRecordMatches(record,scope,d());
  const tabsAllowed=financeSections.filter(([label,right])=>!(scope&&['Statements','Productivity',REFS_TAB,'Client accounts',...OFFICE_TABS].includes(label))&&!d().me.restricted_rights?.includes(right)&&(!pettyCashOnly(d().me)||label==='Petty cash')).map(([label])=>label);
  if(!tabsAllowed.length)return '<section class="card"><h2>Finance &amp; Reports</h2><p>No finance sections are available to this account.</p></section>';
  if(!tabsAllowed.includes(financeTab))financeTab=tabsAllowed[0];
  if(financeTab===REFS_TAB)return paymentRefs.html(financeTabs(tabsAllowed));
  if(OFFICE_TABS.includes(financeTab))return office.html(financeTab,financeTabs(tabsAllowed));
  if(financeTab==='Client accounts')return accounts.html(financeTabs(tabsAllowed));
  if(financeRegisterKey()&&ctx.readFinanceInvoicePage&&Array.isArray(d().workspace_sections))return financeTab==='Invoices'?invoiceRegisterHtml(tabsAllowed):otherFinanceRegisterHtml(tabsAllowed);
  const hasFinancialRecords=['Invoices','Credit notes','Payments','Recurring fees'].includes(financeTab);
  if(hasFinancialRecords&&Array.isArray(d().workspace_sections)&&!d().workspace_sections.includes('finance_registers')){
   return `<section class="card finance-area">${financeHead(ctx.firm())}${financeTabs(tabsAllowed)}<p data-finance-register-loading role="status">Loading finance register…</p></section>`;
  }
  if(['Invoices','Credit notes','Payments'].includes(financeTab))loadPrior();
  const firm=ctx.firm(),invoices=s().invoices.filter(i=>(!firm||i.firm_id===firm)&&inScope(i));
  const invoiceIds=scope?new Set(invoices.map(i=>i.invoice_id)):null;
  const payments=s().payments.filter(p=>(!firm||p.firm_id===firm)&&(!invoiceIds||invoiceIds.has(p.invoice_id)));
  const feeSchedules=(s().recurring_fees||[]).filter(x=>inScope(x)&&ctx.filtered().projects.some(p=>p.project_id===x.project_id&&(!firm||p.handling_firm_id===firm)));
  const creditNotes=(s().credit_notes||[]).filter(c=>(!firm||c.firm_id===firm)&&(!invoiceIds||invoiceIds.has(c.invoice_id)));
  const priorKeep=x=>(!firm||x.firm_id===firm)&&(!scope||inScope(x));
  const priorInvoices=priorDocs('Invoice',priorKeep),priorCredits=priorDocs('Credit note',priorKeep),priorPaid=priorDocs('Payment',priorKeep),priorReceipts=(priorList?.receipts||[]).filter(priorKeep);
  const creditSection=()=>{
   const rows=[...creditNotes.map(c=>{const inv=s().invoices.find(x=>x.invoice_id===c.invoice_id)||{};return {date:c.credit_date,search:searchable(c.credit_note_number,clientName(c.client_id),inv.invoice_number,c.reason_code,c.etims_credit_note_no),cells:[`<b>${esc(c.credit_note_number||'Draft credit note')}</b><small>against ${esc(inv.invoice_number||'')}</small>${c.status==='Issued'&&!c.etims_credit_note_no?'<small class="error">eTIMS number not recorded</small>':''}`,`${esc(clientName(c.client_id))}<small>${esc(firmName(c.firm_id))}</small>`,shortDate(c.credit_date),esc(c.reason_code),money(c.total_amount),badge(c.status)+(c.status==='Draft'&&c.return_note?'<small class="error">Returned</small>':''),button('credit-open','Open',c.credit_note_id)]};}),
    ...priorCredits.map(x=>({date:x.doc_date,search:searchable(x.reference,x.company_name,x.reverses_reference),cells:[`<b>${esc(x.reference)}</b><small>against ${esc(x.reverses_reference||'')}</small>${fromPrior}`,`${esc(x.company_name)}<small>${esc(x.firm_code||'Firm not given')}</small>`,shortDate(x.doc_date),'Previous system',money(x.total_amount),badge('Issued'),button('prior-open','Open',x.doc_id)]}))].sort((a,b)=>String(b.date||'9').localeCompare(String(a.date||'9')));
   return listTable(['Credit note','Client / firm','Date','Reason','Amount','Status',''],rows,'No credit notes yet. To credit an invoice, open the posted invoice and press Credit note.');
  };
  const intro=t=>`<p class="muted finance-intro">${t}</p>`;
  let body='',primary='';
  if(financeTab==='Invoices'){
   primary=!scope&&financeWrite()?button('invoice-new','+ New invoice','','class="primary"'):'';
   const rows=[...invoices.map(i=>({date:i.invoice_date,search:searchable(i.invoice_number,clientName(i.client_id),firmName(i.firm_id),i.etims?.etims_invoice_no,i.status,i.review_stage),cells:[`<b>${esc(i.invoice_number||'Draft')}</b>${i.status==='Posted'&&!i.etims?'<small class="error">eTIMS number not recorded</small>':i.etims?`<small>eTIMS ${esc(i.etims.etims_invoice_no)}</small>`:''}`,`${esc(clientName(i.client_id))}<small>${esc(firmName(i.firm_id))}</small>`,`${shortDate(i.invoice_date)}<small>Due ${shortDate(i.due_date)}</small>`,money(i.total_amount),i.status==='Posted'?(invBalance(i)>0?`<b>${money(invBalance(i))}</b>`:'Paid'):'',badge(invoiceStage(i))+reviewNote(i),button('invoice-view','Open',i.invoice_id)]})),
    ...priorInvoices.map(x=>{const left=Number(x.outstanding||0);return {date:x.doc_date,search:searchable(x.reference,x.company_name,x.firm_code),cells:[`<b>${esc(x.reference)}</b>${fromPrior}`,`${esc(x.company_name)}<small>${esc(x.firm_code||'Firm not given')}</small>`,`${shortDate(x.doc_date)}<small>Due ${shortDate(x.due_date)}</small>`,money(x.total_amount),left>0?`<b>${money(left)}</b>`:'Paid',badge(left>0?'Posted':'Paid'),button('prior-open','Open',x.doc_id)]};})].sort((a,b)=>String(b.date||'9').localeCompare(String(a.date||'9')));
   body=intro('Draft → Submitted → Checked → Posted. The person who prepared an invoice cannot check or post it. The ERP does not submit to eTIMS: issue the invoice on the eTIMS portal, then record its eTIMS number on the invoice. Open an invoice to print, download, email or WhatsApp it.')+searchBox('invoices')+listTable(['Invoice','Client / firm','Date','Total','Balance','Status',''],rows,'No invoices yet.');
  }
  if(financeTab==='Credit notes')body=intro('A credit note lowers what the client owes on a posted invoice. A Manager or Partner prepares and submits it; a Partner who did not prepare it issues it. The ERP does not send anything to eTIMS: issue the credit note there, then record its number here. A paid invoice needs its payment reversed first.')+searchBox('credit notes')+creditSection();
  if(financeTab==='Recurring fees'){primary=!scope&&partner()?button('fee-new','+ Set up recurring fee','','class="primary"'):'';body=intro('Set the agreed fee before VAT, frequency and dates once for each project. ERP-generated invoices remain drafts for review; posting and sending are separate. Pause or cancel affects future drafts only, not invoices already created.')+table(['Project / invoice description','Fee before VAT','VAT rate','Frequency / dates','Status','Actions'],feeSchedules.map(f=>{const generated=s().invoices.filter(i=>i.recurring_fee_schedule_id===f.fee_schedule_id&&!i.deleted_at).length;return [`${esc(projectName(f.project_id))}<small>${esc(f.description)}</small>`,money(f.amount_ex_vat),`${Number(f.vat_rate||0)}%`,`${esc(f.frequency)}<small>${shortDate(f.starts_on)} – ${f.ends_on?shortDate(f.ends_on):'No end date'}</small>`,badge(f.status)+`<small>${generated} invoice draft(s) created</small>`,(leader()&&f.status==='Active'?button('fee-generate','Create due drafts',f.fee_schedule_id):'')+(leader()&&f.status==='Active'?button('fee-pause','Pause',f.fee_schedule_id):'')+(leader()&&f.status==='Paused'?button('fee-resume','Resume',f.fee_schedule_id):'')+(leader()&&['Active','Paused'].includes(f.status)?button('fee-cancel','Cancel future fees',f.fee_schedule_id):'')];}),'Status');}
  const advances=(s().advances||[]).filter(a=>(!firm||a.firm_id===firm)&&inScope(a));
  const advanceIds=scope?new Set(advances.map(a=>a.advance_id)):null;
  if(financeTab==='Payments'){
   primary=!scope&&financeWrite()?button('advance-new','+ Record advance','','class="primary"'):'';
   const reversed=p=>s().payments.some(x=>x.reverses_id===p.payment_id);
   const rows=[...payments.map(p=>{const inv=s().invoices.find(i=>i.invoice_id===p.invoice_id)||{};return {date:p.payment_date,search:searchable(p.receipt_number,clientName(inv.client_id),inv.invoice_number,p.reference,p.method),cells:[`<b>${esc(p.receipt_number)}</b>`,`${esc(clientName(inv.client_id))}<small>${esc(firmName(p.firm_id))}</small>`,esc(inv.invoice_number||''),`${shortDate(p.payment_date)}<small>${esc(p.method)}${p.reference?' · '+esc(p.reference):''}</small>`,money(p.amount),badge(p.reverses_id?'Reversal':reversed(p)?'Reversed':'Received'),button('payment-open','Open',p.payment_id)]};}),
    ...priorReceipts.map(r=>({date:r.payment_date,search:searchable(r.receipt_number,r.company_name,r.invoice_reference,r.reference,r.method),cells:[`<b>${esc(r.receipt_number)}</b><small>On a previous-system invoice</small>`,`${esc(r.company_name)}<small>${esc(firmName(r.firm_id))}</small>`,esc(r.invoice_reference),`${shortDate(r.payment_date)}<small>${esc(r.method)}${r.reference?' · '+esc(r.reference):''}</small>`,money(r.amount),badge(r.reverses_id?'Reversal':r.reversed?'Reversed':'Received'),button('prior-receipt-open','Open',r.receipt_id)]})),
    ...priorPaid.map(x=>({date:x.doc_date,search:searchable(x.reference,x.nexus_reference,x.payment_reference,x.company_name,x.method),cells:[`<b>${esc(x.reference)}</b>${x.nexus_reference?`<small>Nexus reference ${esc(x.nexus_reference)}</small>`:''}${fromPrior}`,`${esc(x.company_name)}<small>${esc(x.firm_code||'Firm not given')}</small>`,'',`${shortDate(x.doc_date)}<small>${esc(x.method||'')}</small>`,money(x.total_amount),badge('Received'),button('prior-open','Open',x.doc_id)]}))].sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
   body=intro('Every receipt, newest first, including money received in the previous system. To record a payment, open the posted invoice and press Record payment. Open a receipt to print, download, email or WhatsApp it.')+searchBox('receipts')+listTable(['Receipt','Client / firm','Invoice','Date / method','Amount','Status',''],rows,'No payments received yet.')
    +`<div class="section-head section-space"><div><h3>Advances received</h3><p class="muted">Money received before an invoice exists. It is a liability to the client, not income, until applied. It is held by the firm that received it and can be applied only to that firm's invoices (optionally limited to one project). An advance receipt is not a tax invoice; the VAT treatment of advances is for the Partner to review.</p></div></div>`+table(['Receipt','Client','Firm / project','Received','Reference','Amount','Applied','Refunded / moved','Credit left','Action'],advances.map(a=>{const applied=(s().payments||[]).filter(x=>x.advance_id===a.advance_id).reduce((t,x)=>t+Number(x.amount),0),moved=(s().advance_movements||[]).filter(x=>x.advance_id===a.advance_id).reduce((t,x)=>t+Number(x.amount),0);return [esc(a.receipt_number),esc(clientName(a.client_id)),`${esc(firmName(a.firm_id))}<small>${a.project_id?esc(projectName(a.project_id)):'Client level · any project'}</small>`,`${shortDate(a.received_date)}<small>${esc(a.method)}</small>`,esc(a.reference),money(a.amount),money(applied),money(moved),money(a.balance),leader()&&Number(a.balance)>0?button('advance-refund','Refund',a.advance_id)+button('advance-transfer','Move to another firm',a.advance_id):''];}))
    +`<h3 class="section-space">Advance refunds and transfers</h3><p class="muted">Refunds and transfers are recorded once and cannot be edited. A transfer creates a matching advance in the receiving firm. A Partner or Manager with finance access records them.</p>`+table(['Voucher','Date','Type','From advance','Amount','Reference','Reason'],(s().advance_movements||[]).filter(m=>(!firm||m.firm_id===firm)&&(!advanceIds||advanceIds.has(m.advance_id))).map(m=>{const from=advances.find(x=>x.advance_id===m.advance_id),to=m.to_advance_id?advances.find(x=>x.advance_id===m.to_advance_id):null;return [esc(m.voucher_number),shortDate(m.movement_date),esc(m.kind)+(m.method?`<small>${esc(m.method)}</small>`:''),`${esc(from?.receipt_number||'')}<small>${esc(firmName(m.firm_id))}</small>`,money(m.amount),esc(m.reference),esc(m.reason)+(to?`<small>To ${esc(to.receipt_number)} · ${esc(firmName(to.firm_id))}</small>`:'')];}));
  }
  if(financeTab==='Statements')body=intro('One statement for a client, from one firm or all of them: every line, only what is owed, or only what is settled. Download it, print it or send it. Billing brought over from the previous system is included.')+`<div class="actions">${button('statement','Generate statement','','class="primary"')}${button('prior-billing','Billing from the previous system')}</div>`;
  if(financeTab==='Petty cash')body=intro('One cash box for each office, shared by the firms. Every payout names the firm whose cash pays and the firm that benefits. A Partner who does not hold the box approves each payout, each top-up and each recurring budget. This is a register: nothing is posted to a ledger.')+'<div id="pettyCash" data-unfolded><p role="status">Loading petty cash…</p></div>';
  if(financeTab==='Productivity')body=intro('Accepted work, hours, and the fees shared by task.')+productivityUi.html();
  if(financeTab==='Budgets & WIP'){primary=!scope&&leader()?button('budget','+ Prepare a budget','','class="primary"'):'';body=intro('Approved time is costed using the staff rate applicable on the work date. Missing rates are shown as incomplete. Remaining agreed fees are shown separately from costs.')+`<div class="actions">${!scope?button('wip','Open profitability report'):''}</div>${scope?'':'<div id="projectBudgets" data-unfolded><p role="status">Loading budgets to finish…</p></div><h3>Budgets in force</h3>'}`+table(['Project','Effective date','Agreed fee','Budget hours','Budget cost','Billing'],s().budgets.filter(b=>inScope(b)&&ctx.filtered().projects.some(p=>p.project_id===b.project_id)).map(b=>[esc(projectName(b.project_id)),shortDate(b.effective_from),money(b.agreed_fee),esc(b.budgeted_hours),money(b.budgeted_cost),button('task-billing','Billed by task',b.project_id)]));}
  const kpis=['Invoices','Credit notes','Payments'].includes(financeTab)&&tabsAllowed.includes('Invoices')?financeKpis(invoices,payments,creditNotes,priorInvoices):'';
  return `<section class="card finance-area">${financeHead(firm,{primary,note:priorLoading?' · loading previous-system billing…':''})}${financeTabs(tabsAllowed)}${kpis}${body}</section>`;
 }
 const followups=createFollowupsUI({person:()=>d().me.staff_id,modal,form,notice,esc,request,firm:ctx.firm,scope:()=>d().access_context||d(),today,openTask:ctx.openTask,openMessage:ctx.openMessage,
  openCorrespondence:openReference,openTicket:clientSupport.openTicket,openLetter:async id=>(await loadLetters()).handle('olt-open',id),openLog:async id=>(await loadPartyLog()).handle('plg-open',id),createFromMessage:ctx.createFromMessage});
 function prepareCommunications(tab){
  if((tab||commsTab)==='My Follow-ups'&&!['INTERN','ADMIN'].includes(d().me.category_code)&&
   canUseAction(d().me.restricted_rights,{action:'communication_followup_list'}))followups.prepare();
 }
 // One name and the staff number, as on the other pages.
 const personName=id=>(ctx.staffLabel||staffName)(id);
 const communicationRegisterKeys={'Client Correspondence':'correspondence','Staff Support':'support'};
 let communicationPage=null;
 const MANAGES=()=>['PARTNER','MANAGER'].includes(d().me.category_code),looking=look=>Object.values({...look,size:0,sort:''}).some(v=>v&&v!=='all');
 let commLooks={correspondence:{view:'all',sort:'newest',size:25,channel:'',from:'',to:''},support:{view:'all',sort:'newest',size:25}};
 const turnCommunications=page=>{getCommunicationPage().page=page;invalidateCommunicationPage();ctx.render();};
 const commKits=Object.fromEntries(['correspondence','support'].map(list=>[list,createListKit({list,esc,person:()=>d().me.staff_id,modal,form,notice,canExport:()=>list==='support'||MANAGES(),get:()=>commLooks[list],set:change=>{commLooks[list]={...commLooks[list],...change};turnCommunications(0);},
  move:to=>turnCommunications(Math.floor(to/commLooks[list].size)),exportFile:()=>{const st=getCommunicationPage();return ctx.readCommunicationPage({register:list,page:0,query:st.query,firmId:st.firm,look:commLooks[list],out:true});}})]));
 function getCommunicationPage(){
  const snapshot=d(),firm=ctx.firm()||null,register=communicationRegisterKeys[commsTab];
  if(communicationPage?.snapshot!==snapshot||communicationPage.firm!==firm||communicationPage.register!==register){
   communicationPage={snapshot,firm,register,page:0,query:'',result:null,error:'',pending:false};
  }
  return communicationPage;
 }
 function invalidateCommunicationPage(){
  if(communicationPage)communicationPage={...communicationPage,result:null,error:'',pending:false};
 }
 async function paintCommunications(){
  const inbox=$('[data-client-inbox]');
  if(inbox){ctx.mountClientInbox?.(inbox);return;}
  if($('[data-official-letters]')){try{const first=!lettersUI,ui=await loadLetters();if(first)ctx.render();else await ui.paint();}catch(e){notice(e.message,true);}return;}
  if($('[data-party-log]')){try{const first=!partyLogUI,ui=await loadPartyLog();if(first)ctx.render();else await ui.paint();}catch(e){notice(e.message,true);}return;}
  if(!$('[data-paged-communications]'))return;
  const state=getCommunicationPage(),look=commLooks[state.register];
  if(state.pending||state.result||state.error)return;
  state.pending=true;
  try{
   const result=await ctx.readCommunicationPage({register:state.register,page:state.page,query:state.query,firmId:state.firm,look});
   if(communicationPage===state)state.result=result;
  }catch(e){if(communicationPage===state)state.error=e.message;}
  finally{state.pending=false;if(communicationPage===state&&d()===state.snapshot&&$('[data-paged-communications]'))ctx.render();}
 }
 function communicationRecord(id){
  const page=communicationPage?.snapshot===d()&&communicationPage.register!=='support'?communicationPage.result?.rows:[];
  return page?.find(row=>row.communication_id===id)||s().communications.find(row=>row.communication_id===id);
 }
 const communicationPager=state=>state.result?commKits[state.register].pages({offset:state.result.page*state.result.page_size,total:state.result.total,shown:state.result.rows.length}):'';
 const communicationSearch=state=>{const kit=commKits[state.register],look=commLooks[state.register];
  return `<form class="filters" data-communications-page-search><label>Search ${esc(commsTab.toLowerCase())}<input type="search" name="query" value="${esc(state.query)}" maxlength="150"></label>${state.register==='correspondence'?select('channel','Channel',['Call','Email','WhatsApp','Meeting','Visit','Letter','Internal note'],look.channel,'All channels')+field('from','From',look.from,'date')+field('to','To',look.to,'date'):''}<button type="submit">Search</button></form>${kit.views(state.result?.views)}${kit.tools()}`;};
 function communications(){
  const role=d().me.category_code,intern=role==='INTERN';
  const allowed=canUseAction(d().me.restricted_rights,{action:'communication_followup_list'});
  if(role==='ADMIN')return `<section class="card">${pageFrame({title:'PCL Messenger',summary:'Manage staff group membership.',primary:{label:'Open PCL Messenger',data:{'data-messenger-open':''}},esc})}</section>`;
  const sections=intern?['Staff Support']:['My Follow-ups','Client Inbox','Client Correspondence','Leads & Third Parties','Letters','Client Requests','Staff Support'].filter(tab=>(tab!=='My Follow-ups'||allowed)&&(tab!=='Leads & Third Parties'||canUseAction(d().me.restricted_rights,{action:'party_log_list'})));
  if(!sections.includes(commsTab))commsTab=sections[0];
  const action=commsTab==='Client Correspondence'?button('communication-new','Log communication','','class="primary"')
   :commsTab==='Leads & Third Parties'?button('plg-new','Record a call or message','','class="primary"')
   :commsTab==='Staff Support'?button('ticket-new','+ New ticket','','class="primary"'):'';
  const shownTabs=intern?sections:siblingTabs('communications',commsTab,sections);
  const header=`${listFrame('communications',commsTab,{title:NAV_NAMES.communications,esc,primaryHtml:action,moreHtml:'<button type="button" data-messenger-open>Open PCL Messenger</button>'})}${shownTabs.length>1?tabs('comms-tab',shownTabs,commsTab,tabNames('communications',shownTabs)):''}`;
  if(commsTab==='My Follow-ups')return `<section class="card">${header}${followups.view()}</section>`;
  if(commsTab==='Client Inbox')return `<section class="card">${header}<p class="muted">WhatsApp, Facebook and Instagram messages from clients, on the accounts assigned to you. Email and X are not connected.</p><div class="client-inbox messenger-layout" data-client-inbox><p role="status">Loading client messages…</p></div></section>`;
  if(commsTab==='Letters')return `<section class="card">${header}${lettersUI?lettersUI.view():'<div data-official-letters><p role="status">Loading letters…</p></div>'}</section>`;
  if(commsTab==='Leads & Third Parties')return `<section class="card">${header}${partyLogUI?partyLogUI.view():'<div data-party-log><p role="status">Loading the log…</p></div>'}</section>`;
  if(commsTab==='Client Requests')return `<section class="card">${header}${clientSupport.view()}</section>`;
  const state=ctx.readCommunicationPage&&Array.isArray(d().workspace_sections)?getCommunicationPage():null;
  const paged=state?'data-paged-communications':'';
  const search=state?communicationSearch(state):'';
  const pagination=state?communicationPager(state):'';
  if(state?.error||state&&!state.result)return `<section class="card" ${paged}>${header}${search}${state.error?
   `<p role="alert">${esc(state.error)}</p>${button('communications-retry','Retry')}`:'<p role="status">Loading communications…</p>'}</section>`;
  if(commsTab==='Staff Support')return `<section class="card" ${paged}>${header}${search}${state&&!state.result.rows.length?empty('No ticket matches.'):support(state?.result.rows)}${pagination}</section>`;
  const list=state?.result.rows||s().communications.filter(c=>!ctx.firm()||c.firm_id===ctx.firm());
  return `<section class="card" ${paged}>${header}${search}<p class="muted">Record calls, emails, meetings, visits and letters you receive. Logging a communication does not send an email. Prepare outgoing letters in Letters. Open a record to review its details.</p>${editor()?button('incoming-timeline-pick','Client timeline'):''}${table(['Date / reference','Client / firm','Subject / purpose','Follow-up','Status','Action'],list.map(c=>[`${shortDate(c.communication_date)}<small>${esc(c.reference)}${c.channel!=='Letter'?' · '+esc(c.channel)+(c.direction?' ('+esc(c.direction.toLowerCase())+')':''):''}</small>`,`${esc(clientName(c.client_id))}<small>${esc(firmName(c.firm_id))}</small>`,`${esc(c.subject)}<small>${esc(c.purpose)}</small>`,shortDate(c.followup_date),badge(c.status),button('communication-view','Open record',c.communication_id)+button('communication-edit','Edit',c.communication_id)]),'Status')}${!list.length?empty(state&&(state.query||looking(commLooks.correspondence))?'No record matches.':'No communications yet. Log a client call, email or meeting.'):''}${pagination}</section>`;
 }
 function support(rows=s().tickets){return `<p class="muted">Raise an internal support request and track its first-response deadline. Notifications remain inside the ERP.</p>${table(['Ticket','Subject','Assigned to','Priority / response due','Status','Action'],rows.map(t=>[esc('ALC-'+t.ticket_number),esc(t.subject),esc(personName(t.assigned_to)),`${badge(t.priority)}<small>${new Date(t.sla_due_at).toLocaleString('en-GB',{timeZone:'Africa/Nairobi'})}</small>${!t.first_response_at&&new Date(t.sla_due_at)<new Date()?'<span class="missing">Response overdue</span>':''}`,badge(t.status),button('ticket','Open',t.ticket_id)]))}`;}
 function adminSettings(){return `<section class="card">${pageFrame({title:NAV_NAMES.firms,esc})}<p class="muted">A System Administrator keeps the application lists and reference material up to date. You do not see or change client records, and you cannot approve anything. Tax rules, chart of accounts changes and release decisions stay with Managers and Partners.</p><div class="actions"><button type="button" data-v6="sector">+ Add sector</button>${button('references','Private reference documents')}${button('release-read','Go-live readiness (read only)')}</div></section><section class="card section-space"><h3>Sectors</h3>${(d().sectors||[]).map(x=>`<span class="badge">${esc(x.name)}</span>`).join(' ')||empty('No sectors yet.')}</section>`;}
 // Settings holds only what applies to the whole firm or the whole ERP: six groups, one line per setting.
 function setSettingsTab(code,item=''){settingsTab=resolveTab(code);settingsItem=Object.hasOwn(PAGE_TITLES,item)&&tabForCard(item)===settingsTab?item:'';settingsQuery='';}
 const leadOnly=()=>['PARTNER','MANAGER'].includes(d().me.category_code);
 const openPage=id=>`<button type="button" data-suite="settings-item" data-id="${id}">Open</button>`;
 // pages: screens drawn by the page shell (holidays, policies, what Healthy means). goLive: its own card, with its own button.
 const settingsHead=()=>pageFrame({title:NAV_NAMES.firms,esc,help:{steps:['Choose a group on the left, or type a word in Find a setting.','Press Open beside a setting to read or change it.'],note:'Settings holds what applies to the whole firm. A change to an approved rule starts a new draft, which a different person approves.'}});
 function settings({pages={},goLive=()=>''}={}){if(d().me.category_code==='ADMIN')return adminSettings();
  const head=settingsHead();if(frame.open())return head+frame.bar()+frame.page();
  const lead=leadOnly(),boss=partner(),firms=d().firms,pending=(d().policies||[]).filter(p=>p.status!=='Signed_Off').length;
  const line=(id,title,purpose,{actions=openPage(id),state=settingsHub.state(CARD_HUB_KEY[id]),audience=''}={})=>settingsCard({id,title,purpose,audience,state,actions});
  const open=(action)=>button(action,'Open');
  const pieces=[
   ['readinessCard',lead&&line('readinessCard',PAGE_TITLES.readinessCard,'What is ready, what is open, who looks after it and who approves it.'),'owner outstanding review checklist go live'],
   ['handlingFirmsCard',boss&&line('handlingFirmsCard',PAGE_TITLES.handlingFirmsCard,'Registered names, invoice prefixes and contact details.',{state:`<span class="badge">${firms.length} firm${firms.length===1?'':'s'}</span>`}),'company branch'],
   ['staffNamesCard',canSeeStaffNames(d().me)&&line('staffNamesCard',PAGE_TITLES.staffNamesCard,'Each person’s staff number, name and category. For Partners, and the Managers they allow.'),'people role login pcl who'],
   ['firmSizeCard',lead&&line('firmSizeCard','Firm size','How many practitioners each firm has. It decides whether the sole-practice rules apply.',{actions:'<button type="button" data-v3="categories" data-id="practice">Open</button>'}),'practice practitioners sole'],
   ['holidaysCard',boss&&line('holidaysCard',PAGE_TITLES.holidaysCard,'Days when task timers and alerts pause.'),'calendar gazette'],
   ['officeHoursCard',boss&&line('officeHoursCard',PAGE_TITLES.officeHoursCard,'Working days, start and end of the day, and minutes of grace.'),'attendance late branch nairobi bungoma kisii schedule grace closed'],
   ['goLiveCard',goLive(),'start review timer'],
   ['jobsCard',lead&&line('jobsCard',PAGE_TITLES.jobsCard,'Whether the work Nexus does by itself ran on time.'),'automatic cron background scheduler failed health'],
   ['policiesCard',lead&&line('policiesCard',PAGE_TITLES.policiesCard,'Assistant data entry, assignments, leave and security.',{state:pending?`<span class="badge warn">${pending} to sign</span>`:'<span class="badge ok">All signed</span>'}),'compliance sign'],
   ['clientStatusCard',lead&&line('clientStatusCard',PAGE_TITLES.clientStatusCard,'What a client needs before its card shows Healthy.'),'client status chart'],
   ['incomingRulesCard',lead&&line('incomingRulesCard','Incoming file rules','Who may accept a file, and how long a file may wait.',{actions:open('incoming-settings')}),'documents upload retention'],
   ['auditRulesCard',lead&&line('auditRulesCard',PAGE_TITLES.auditRulesCard,'When an audit file locks, and when a second Partner must review it.'),'eqcr assembly sacco sole practitioner exemption'],
   ['chartCard',lead&&line('chartCard','Chart of accounts','The account codes every client uses, and new ones waiting.',{actions:'<button type="button" data-accounting="catalog">Open</button>'}),'tb code routing'],
   ['taxRatesCard',lead&&line('taxRatesCard',PAGE_TITLES.taxRatesCard,'Dated tax rules and payroll contributions, with their sources.'),'vat paye wht nssf shif withholding excise turnover go-live checks apportionment'],
   ['annualDueCard',taxRoles.rulesCard(settingsHub.state(CARD_HUB_KEY.annualDueCard)),'income tax return kra'],
   ['deadlineCard',deadlines.card(settingsHub.state(CARD_HUB_KEY.deadlineCard)),'alert reminder'],
   ['kraChecksCard',lead&&line('kraChecksCard','KRA notice checks','Task lead days, flag limits and Partner alert days for KRA notices.',{actions:open('kra-settings-page')}),'flags severity'],
   ['templateLibraryCard',templateLibrary.card(),'excel sales purchases bank payroll'],
   ['serviceCategoriesCard',lead&&line('serviceCategoriesCard','Service categories','The services the firm offers and the tasks behind each one.',{actions:'<button type="button" data-v3="categories" data-id="">Open</button>'}),'catalogue checklist'],
   ['eligibilityCard',eligibility.card(),'licence independence competence'],
   ['exportProfilesCard',exportProfiles.card(),'p10 statutory'],
   ['billingSettingsCard',lead&&!d().me.restricted_rights?.includes('billingsetup.view')&&line('billingSettingsCard',PAGE_TITLES.billingSettingsCard,'Days to pay, invoice numbers, payment instructions and the accounts that receive money.'),'mpesa paybill till due discount reset'],
   ['staffRatesCard',boss&&line('staffRatesCard',PAGE_TITLES.staffRatesCard,'Cost and charge per hour for each person, by date.'),'wip hourly'],
   ['appsChannelsCard',boss&&line('appsChannelsCard','Apps & Channels','WhatsApp, Facebook and Instagram accounts, and who may reply.',{actions:button('social-apps','Open')}),'messenger connect']
  ].map(([id,html,words])=>({id,tab:tabForCard(id),html:html||'',words}));
  settingsRowsNow=settingRows(pieces);
  const screens={...pages,readinessCard:()=>readiness.readiness(),jobsCard:()=>readiness.jobs(),officeHoursCard:()=>officeHours.page(),
   handlingFirmsCard:()=>`<section class="card"><div class="section-head"><h2>Handling firms</h2><button data-new="firm">+ Add firm</button></div>${table(['Firm','Registered name','Invoice prefix','Action'],firms.map(f=>[esc(f.firm_code),esc(f.legal_name),esc(f.invoice_prefix||'INV/'+f.firm_code),button('firm','Edit details',f.firm_id)]))}</section>`,
   staffNamesCard:()=>staffNamesView({me:d().me,staff:d().staff||[],esc}),auditRulesCard:()=>auditRules.view(),taxRatesCard:()=>taxConfig.rates(),billingSettingsCard:()=>office.settingsPage(),
   staffRatesCard:()=>`<section class="card"><div class="section-head"><h2>Staff cost and billing rates</h2>${button('staff-rate','+ Add rate period')}</div>${table(['Staff','Effective dates','Cost / hour','Billable / hour'],s().staff_rates.map(r=>[esc(staffName(r.staff_id)),`${shortDate(r.effective_from)} – ${shortDate(r.effective_to)}`,money(r.cost_rate),money(r.billable_rate)]))}${s().staff_rates.length?'':'<p class="empty">No rates recorded yet. Use “+ Add rate period” to add the first one.</p>'}</section>`};
  const shown=settingsRowsNow.find(p=>p.id===settingsItem&&p.tab===settingsTab);
  return head+frame.bar()+layoutView({active:settingsTab,rows:settingsRowsNow,page:shown?{html:screens[shown.id]?.()||''}:null,query:settingsQuery,elsewhere:elsewhereRows(d().me.category_code),button});}
 const paintSettings=()=>office.paint();
 const rightsCard=()=>rightsView({me:d().me.category_code});
 bindSettingsPage(document,{rows:()=>settingsRowsNow,elsewhere:()=>elsewhereRows(d()?.me.category_code),setQuery:q=>{settingsQuery=q;},button});
 const peopleTabs={'My HR':{'Leave':'own_leave','Attendance':'own_attendance'},'Leave approvals':{'Leave approvals':'leave_approvals'},
  'Team planner':{'Assignments':'roster','Attendance':'team_attendance'},'Credentials':{'Credentials':'credentials'}};
 let peoplePage=null,peopleTab='',peopleLooks={};
 const peopleList={own_leave:'leave',leave_approvals:'leave',own_attendance:'attendance',team_attendance:'attendance',credentials:'credentials',roster:'roster'};
 const peopleLook=register=>peopleLooks[register]||={view:'all',sort:'newest',size:25,staff_id:'',from:'',to:''};
 // Another person's records are only ever asked for on a list that shows them.
 const peopleAsk=register=>({...peopleLook(register),...(register.startsWith('own_')||!leader()?{staff_id:''}:{})});
 const turnPeople=page=>{getPeoplePage().page=page;invalidatePeoplePage();ctx.render();};
 const lookPeople=change=>{const r=getPeoplePage().register;peopleLooks[r]={...peopleLook(r),...change};turnPeople(0);};
 const peopleKits=Object.fromEntries(['leave','attendance','credentials','roster'].map(list=>[list,createListKit({list,esc,person:()=>d().me.staff_id,modal,form,notice,get:()=>peopleLook(getPeoplePage().register),set:lookPeople,
  move:to=>turnPeople(Math.floor(to/peopleLook(getPeoplePage().register).size)),exportFile:()=>{const {register}=getPeoplePage();return ctx.readPeoplePage({page:0,register,look:peopleAsk(register),out:true});}})]));
 const staffChoices=()=>[...new Map([...(d().staff||[]),...(d().candidates||[])].map(x=>[x.staff_id,personName(x.staff_id)])).entries()].sort((a,b)=>a[1].localeCompare(b[1]));
 function getPeoplePage(){
  const snapshot=d(),tabs=peopleTabs[timeTab];
  if(!Object.hasOwn(tabs,peopleTab))peopleTab=Object.keys(tabs)[0];
  const register=tabs[peopleTab];
  if(peoplePage?.snapshot!==snapshot||peoplePage.register!==register)peoplePage={snapshot,register,page:0,result:null,error:'',pending:false};
  return peoplePage;
 }
 function invalidatePeoplePage(){
  if(peoplePage)peoplePage={...peoplePage,result:null,error:'',pending:false};
 }
 async function paintPeople(prefetch=false){
  if(!prefetch&&!$('[data-people-page]'))return;
  const state=getPeoplePage();
  if(state.result||state.pending||state.error)return;
  state.pending=true;
  try{const result=await ctx.readPeoplePage({page:state.page,register:state.register,look:peopleAsk(state.register)});
   if(peoplePage===state)state.result=result;
  }catch(e){if(peoplePage===state)state.error=e.message;}
  finally{state.pending=false;if(peoplePage===state&&d()===state.snapshot&&$('[data-people-page]'))ctx.render();}
 }
 function findPeopleRow(register,field,id){
  return (peoplePage?.snapshot===d()?peoplePage.result?.rows.find(row=>row[field]===id):null)||s()[register].find(row=>row[field]===id);
 }
 // An Intern has no front page for this section, so an Intern keeps every tab.
 const hrNames={'My HR':'My leave and attendance',Credentials:'Credentials and CPD'};
 const hrTabs=allowed=>d().me.category_code==='INTERN'?allowed:siblingTabs('time',timeTab,allowed);
 // The top of a People & Time list. An Intern or Admin sees the lists on one page, so there the lists have second-level titles.
 const hrHead=(primary='',more='')=>listFrame('time',timeTab,{title:hrNames[timeTab]||timeTab,esc,primaryHtml:primary,moreHtml:more,heading:hrPart()?'h2':'h1',...(hrPart()?{help:{}}:{})});
 const hrPart=()=>['INTERN','ADMIN'].includes(d().me.category_code);
 // Correction requests above the attendance lists: my own, or those waiting for my decision.
 let corrections={};
 function correctionsPanel(team){
  const k=team?'team':'mine',c=corrections[k];
  if(c?.failed)return `<p class="error" role="alert">${esc(c.failed)}</p>`;
  if(!c){corrections[k]={};request({action:'attendance_correction_list',team}).then(r=>{corrections[k]={rows:r.rows||[]};},e=>{corrections[k]={failed:e.message};}).then(()=>{if($('[data-people-page]'))ctx.render();});}
  return corrections[k].rows?correctionsView(corrections[k].rows,{team,button}):'<p class="muted" role="status">Loading corrections…</p>';
 }
 document.addEventListener('pcl-attendance-page',e=>{if(!d())return;const {kind,day}=e.detail||{};if(kind==='history')void act('my-attendance','');else askCorrection(null,kind==='fix'?day:'');});
 const correctionsChanged=()=>{corrections={};invalidatePeoplePage();ctx.render();};
 const PLACES=['Nairobi office','Bungoma office','Kisii office','Client site','Remote'];
 function askCorrection(row,day){
  const id=crypto.randomUUID(),yesterday=new Date(Date.parse(today()+'T00:00:00Z')-86400000).toISOString().slice(0,10);
  modal('Ask for a correction',form(field('work_date','Day *',date(row?.work_date)||day||yesterday,'date',`required max="${today()}"`)+select('location','Where you worked *',PLACES,PLACES.includes(row?.location)?row.location:PLACES[0])+field('starts','Start *',nairobiInput(row?.clock_in)||'08:00','time','required')+field('ends','End *',row?.clock_out?nairobiInput(row.clock_out):'17:00','time','required')+field('break_minutes','Minutes away or on break *',row?.clock_out?row.break_minutes:60,'number','required min="0" max="1440" step="1"')+area('reason','What was wrong? *','',true)+field('evidence','What supports it (optional)','','text','maxlength="500" placeholder="For example the client visited, or an email"')
   +'<p class="info full">Times are Nairobi time. Your Manager or a Partner decides. The first entry is kept beside the correction.</p>','Send'),
   f=>request({action:'attendance_correction_request',request_id:id,...val(f)}),correctionsChanged,{refreshWorkspace:false,successMessage:'Sent. You are told when it is decided.'});
 }
 function pagedHR(){
  const me=d().me.staff_id,leaderTabs=leader()?['My HR','Leave approvals','Team planner','Credentials']:['My HR','Credentials'];
  if(!leaderTabs.includes(timeTab))timeTab='My HR';
  const state=getPeoplePage(),page=state.result,detailTabs=Object.keys(peopleTabs[timeTab]);
  const main='class="primary"';
  const head=timeTab==='My HR'?hrHead(state.register==='own_attendance'?button('correction-new','Ask for a correction','',main):button('leave-new','+ Request leave','',main),state.register==='own_attendance'?button('leave-new','+ Request leave'):button('credential-new','+ Add credential / CPD'))
   :timeTab==='Team planner'?hrHead(button('roster','Schedule assignment','',main),button('performance','Record engagement feedback')):hrHead(timeTab==='Credentials'?button('credential-new','+ Add credential / CPD','',main):'');
  let body='';
  if(page){
   const rows=page.rows;
   if(state.register==='own_leave')body=table(['Dates','Type','Working days','Status','Review'],rows.map(l=>[
    `${shortDate(l.starts_on)} – ${shortDate(l.ends_on)}`,esc(l.leave_type),l.working_days,badge(l.status),esc(l.review_note||'')
   ]));
   if(state.register==='leave_approvals')body=table(['Staff','Dates','Type / busy season','Status','Action'],rows.map(l=>[
    esc(personName(l.staff_id)),`${shortDate(l.starts_on)} – ${shortDate(l.ends_on)}`,esc(l.leave_type)+(l.busy_season?'<small>Partner approval required</small>':''),
    badge(l.status),l.status==='Pending'&&l.staff_id!==me?button('leave-review','Review',l.leave_id):''
   ]));
   if(state.register.endsWith('_attendance'))body=attendanceRows(rows);
   if(state.register==='roster')body=table(['Staff','Project','Dates','Allocation'],rows.map(a=>[
    esc(personName(a.staff_id)),`${esc(projectName(a.project_id))}<small>${esc(firmName(a.handling_firm_id))}</small>`,
    `${shortDate(a.start_date)} – ${shortDate(a.end_date)}`,esc(a.allocation_percentage)+'%'
   ]));
   if(state.register==='credentials')body=table(['Staff','Credential','Status','Hours / expiry','Verification'],rows.map(c=>[
    esc(personName(c.staff_id)),`${esc(c.credential_type)}<small>${esc(c.description)}</small>`,badge(c.status),
    `${esc(c.cpd_hours)} CPD hours${c.cpd_kind?' · '+esc(c.cpd_kind.toLowerCase()):''}<small>${shortDate(c.expiry_date)}</small>`,
    c.verified_by?esc(personName(c.verified_by)):leader()&&c.staff_id!==me?button('credential-verify','Verify',c.credential_id):'Awaiting verification'
   ]));
  }
  const kit=peopleKits[peopleList[state.register]],look=peopleLook(state.register),others=leader()&&!state.register.startsWith('own_'),dated=state.register!=='credentials';
  const narrow=`${others||dated?`<form class="filters" data-people-filter>${others?select('staff_id','Staff',staffChoices(),look.staff_id,'Everyone'):''}${dated?field('from','From',look.from,'date')+field('to','To',look.to,'date'):''}<button type="submit">Show</button></form>`:''}${kit.views(page?.views)}${kit.tools()}`;
  return `<section class="card section-space" data-people-page>${head}${tabs('hr-tab',hrTabs(leaderTabs),timeTab,hrNames)}
   ${detailTabs.length>1?tabs('hr-register',detailTabs,peopleTab):''}${state.register.endsWith('_attendance')?correctionsPanel(state.register==='team_attendance'):''}${narrow}
   ${state.error?`<p role="alert">${esc(state.error)}</p>${button('people-retry','Retry')}`:page?page.rows.length?body+kit.pages({offset:page.page*page.page_size,total:page.total,shown:page.rows.length}):empty('Nothing to show here.')
    :'<p role="status">Loading HR records…</p>'}</section>`;
 }
 function hr(){
  if(ctx.readPeoplePage&&Array.isArray(d().workspace_sections))return pagedHR();
  const me=d().me.staff_id,mine=s().leave.filter(l=>l.staff_id===me),team=leader();
  return `<section class="card section-space">${hrHead()}${tabs('hr-tab',hrTabs(team?['My HR','Leave approvals','Team planner','Credentials']:['My HR','Credentials']),timeTab,hrNames)}${timeTab==='My HR'?`<div class="actions">${button('leave-new','+ Request leave')}${button('credential-new','+ Add credential / CPD')}</div><h3 class="section-space">My leave</h3>${table(['Dates','Type','Working days','Status','Review'],mine.map(l=>[`${shortDate(l.starts_on)} – ${shortDate(l.ends_on)}`,esc(l.leave_type),l.working_days,badge(l.status),esc(l.review_note||'')]))}<h3 class="section-space">My attendance</h3>${attendanceRows(s().attendance.filter(t=>t.staff_id===me))}`:timeTab==='Leave approvals'?table(['Staff','Dates','Type / busy season','Status','Action'],s().leave.map(l=>[esc(staffName(l.staff_id)),`${shortDate(l.starts_on)} – ${shortDate(l.ends_on)}`,esc(l.leave_type)+(l.busy_season?'<small>Partner approval required</small>':''),badge(l.status),l.status==='Pending'&&l.staff_id!==me?button('leave-review','Review',l.leave_id):''])):timeTab==='Team planner'?`<div class="actions">${button('roster','Schedule assignment')}${button('performance','Record engagement feedback')}</div>${table(['Staff','Project / firm','Dates','Allocation'],d().assignments.filter(a=>a.start_date).map(a=>[esc(staffName(a.staff_id)),`${esc(projectName(a.project_id))}<small>${esc(firmName(d().projects.find(p=>p.project_id===a.project_id)?.handling_firm_id))}</small>`,`${shortDate(a.start_date)} – ${shortDate(a.end_date)}`,esc(a.allocation_percentage)+'%']))}<h3 class="section-space">Team attendance</h3>${attendanceRows(s().attendance)}`:`${button('credential-new','+ Add credential / CPD')}${table(['Staff','Credential','Status','Hours / expiry','Verification'],s().credentials.map(c=>[esc(staffName(c.staff_id)),`${esc(c.credential_type)}<small>${esc(c.description)}</small>`,badge(c.status),`${esc(c.cpd_hours)} CPD hours${c.cpd_kind?' · '+esc(c.cpd_kind.toLowerCase()):''}<small>${shortDate(c.expiry_date)}</small>`,c.verified_by?esc(staffName(c.verified_by)):team&&c.staff_id!==me?button('credential-verify','Verify',c.credential_id):'Awaiting verification']))}`}</section>`;
 }
 const attendanceRows=rows=>table(['Staff / date','Location','Clock in / out','Status','Action'],rows.slice(0,100).map(t=>[`${esc(personName(t.staff_id))}<small>${shortDate(t.work_date)}</small>`,esc(t.location),`${t.clock_in?new Date(t.clock_in).toLocaleTimeString('en-GB',{timeZone:'Africa/Nairobi'}):'—'} / ${t.clock_out?new Date(t.clock_out).toLocaleTimeString('en-GB',{timeZone:'Africa/Nairobi'}):'—'}`,badge(t.status)+(t.review_required?'<small class="missing">Estimated attendance — review required</small>':''),(t.clock_in?button('attendance-day','See the day',t.attendance_id):'')+(t.staff_id===d().me.staff_id&&t.clock_out?' '+button('correction-new','Ask for a correction',t.attendance_id):'')+(leader()&&t.staff_id!==d().me.staff_id&&t.clock_in?' '+button('attendance-correct','Correct with reason',t.attendance_id):'')]),'Status');
 // Navigation step 6: the open tab of each page, so the page address can carry it.
 const tabOf=v=>v==='firms'?[settingsItem?`${settingsTab} / ${settingsItem}`:settingsTab,'firm']:v==='finance'?[financeTab==='Payments'&&paymentTab!=='Receipts'?`Payments / ${paymentTab}`:financeTab,'Invoices']:v==='communications'?[commsTab,'My Follow-ups']:v==='time'?[peopleTab&&peopleTab!==Object.keys(peopleTabs[timeTab]||{})[0]?`${timeTab} / ${peopleTab}`:timeTab,'My HR']:null;
 function setTab(v,t){if(v==='firms'){const [code,item]=t.split(' / ');setSettingsTab(code,item);}else if(v==='finance'){const [section,payment]=t.split(' / ');financeTab=section;paymentTab=Object.hasOwn(paymentTabs,payment)?payment:'Receipts';}else if(v==='communications')commsTab=t;else if(v==='time'){const [tab,register]=t.split(' / ');timeTab=Object.hasOwn(peopleTabs,tab)?tab:'My HR';peopleTab=register||'';}}
 function taxList(scope=null){
  if(!ctx.readTaxCasePage){modal('Tax preparation & filing packs',taxCasesHtml(scope));return;}
  taxListScope=scope;
  modal('Tax preparation & filing packs','<section id="taxCaseModalPage" data-tax-case-page></section>');
  taxCaseState(scope).open=true;
  void paintTaxCasePage();
 }
 // Navigation step 2 (11 Dec 2026): the same list is shown on the Tax & Returns page, so it is built once here.
 function taxCasesHtml(scope=null){const inScope=c=>!scope||(scope.kind==='project'?c.project_id===scope.id:d().projects.some(p=>p.project_id===c.project_id&&p.client_id===scope.id));const cases=s().tax_cases.filter(c=>ctx.filtered().projects.some(p=>p.project_id===c.project_id)&&inScope(c));return `${d().me.category_code!=='INTERN'?button('tax-new','+ New tax period'):''}<p class="muted section-space">Prepare and review each obligation for the client’s reporting period. The download is a staff filing pack with reconciliations and return-entry schedules. Staff still complete the current official KRA return and retain its acknowledgment and payment reference in the linked task. The ERP does not submit returns to KRA.</p>${cases.length?table(['Project','Obligation / period','ERP status','Action'],cases.map(c=>[esc(projectName(c.project_id)),`${esc(c.kind)}${c.amendment_no?` · <b>Amendment ${c.amendment_no}</b>`:''}<small>${shortDate(c.starts_on)} – ${shortDate(c.ends_on)}</small>`,badge(c.status),button('tax-open','Open filing pack',c.case_id)+(c.status==='Filed'&&d().me.category_code!=='INTERN'&&['PARTNER','MANAGER'].includes(d().me.category_code)&&!s().tax_cases.some(x=>x.project_id===c.project_id&&x.kind===c.kind&&x.starts_on===c.starts_on&&x.ends_on===c.ends_on&&(x.amendment_no||0)>(c.amendment_no||0))?button('tax-amend','Amend this filed return',c.case_id):'')])):'<div class="info section-space"><b>No tax periods yet</b><p>Create a period after confirming the client reporting dates and required source data. Until the inputs and reviews are complete, the tax position will be shown as Not ready.</p></div>'}`;}
 // Tax & Returns page (navigation step 2). Tax periods, KRA notices and the month's statutory due dates in one place.
 // Nothing here is new data: the periods are the same records as the filing-pack list, and the due dates come from the calendar.
 let taxCaseRegister=null,taxListScope=null,packLook={view:'all',sort:'newest',size:25,tax:''};
 const PACK_TAXES=['VAT','PAYE','Company','Partnership','Individual','TOT','MRI','WHT','CGT','Housing levy','SHIF','NSSF','NITA','Fringe benefit','Deemed interest','SEPT'];
 const packKit=createListKit({list:'packs',esc,person:()=>d().me.staff_id,modal,form,notice,get:()=>packLook,set:change=>{packLook={...packLook,...change};turnPack(0);},move:to=>turnPack(Math.floor(to/packLook.size)),exportFile:()=>{const st=taxCaseState();return ctx.readTaxCasePage({page:0,query:st.query,firmId:st.firm,scope:taxCaseFilter(),look:packLook,out:true});}});
 function turnPack(page){taxCaseState().page=page;invalidateTaxCasePage();void paintTaxCasePage();}
 function taxCaseScopeKey(scope){return scope?`${scope.kind}.${scope.id}`:'';}
 function taxCaseHost(){return $('#editor[open] #taxCaseModalPage')||$('#taxPeriodsCard[data-tax-case-page]');}
 function taxCaseFilter(){return taxCaseHost()?.id==='taxCaseModalPage'?taxListScope:taxScope;}
 function taxCaseState(filter=taxCaseFilter()){
  const snapshot=d(),firm=ctx.firm()||null,scope=taxCaseScopeKey(filter);
  if(taxCaseRegister?.snapshot!==snapshot||taxCaseRegister.firm!==firm||taxCaseRegister.scope!==scope){
   taxCaseRegister={snapshot,firm,scope,open:false,page:0,query:'',data:null,pending:false,error:''};
  }
  return taxCaseRegister;
 }
 function invalidateTaxCasePage(){
  if(taxCaseRegister)taxCaseRegister={...taxCaseRegister,data:null,pending:false,error:''};
  taxArea?.refresh();
 }
 function taxCasePageHtml(filter){
  const state=taxCaseState(filter),page=state.data;
  if(!state.open)return `<h2>Tax periods and filing packs</h2>${button('tax-case-page-show','Show filing packs')}`;
  const rows=(page?.rows||[]).map(record=>[
   esc(record.project_name),`${esc(record.kind)}${record.amendment_no?` · Amendment ${record.amendment_no}`:''}<small>${shortDate(record.starts_on)} – ${shortDate(record.ends_on)}</small>`,
   badge(record.status),`<a href="#taxcase=${esc(record.case_id)}" data-workspace-record>Open filing pack</a>`
    +(record.status==='Filed'&&record.is_latest&&leader()?button('tax-amend','Amend this filed return',record.case_id):'')
  ]);
  return `<h2>Tax periods and filing packs</h2>
   <form class="filters" data-tax-case-search><label>Search filing packs<input type="search" name="query" value="${esc(state.query)}" maxlength="150" placeholder="Client, project, period or status"></label><label>Tax<select name="tax"><option value="">All taxes</option>${PACK_TAXES.map(x=>`<option${x===packLook.tax?' selected':''}>${x}</option>`).join('')}</select></label><button type="submit">Search</button></form>${packKit.views(page?.views)}${packKit.tools()}
   ${state.error?`<p role="alert">${esc(state.error)}</p>${button('tax-case-page-retry','Retry')}`:page?(rows.length?table(['Project','Obligation / period','ERP status','Action'],rows):'<p>No matching filing packs.</p>')
    +packKit.pages({offset:page.page*page.page_size,total:page.total,shown:page.rows.length}):'<p role="status">Loading filing packs…</p>'}`;
 }
 async function paintTaxCasePage(){
  const host=taxCaseHost(),scope=taxCaseFilter();
  if(!host)return;
  const state=taxCaseState(scope);host.innerHTML=taxCasePageHtml(scope);
  if(!state.open||state.pending||state.data||state.error)return;
  state.pending=true;
  try{
   const result=await ctx.readTaxCasePage({page:state.page,query:state.query,firmId:state.firm,scope,look:packLook});
   if(taxCaseRegister===state)state.data=result;
  }catch(e){if(taxCaseRegister===state)state.error=e.message;}
  finally{
   state.pending=false;
   const current=taxCaseHost();
   if(current&&taxCaseScopeKey(taxCaseFilter())===state.scope&&taxCaseRegister===state&&d()===state.snapshot)current.innerHTML=taxCasePageHtml(scope);
  }
 }
 const TAX_DUE_KINDS=['kra','kra_suggested','return','payment'];let taxScope=null,taxSnapshot=null,taxDuePage=0,taxDueRequest=null;
 const scopeClientId=()=>taxScope?.kind==='client'?taxScope.id:taxScope?.kind==='project'?d().projects.find(p=>p.project_id===taxScope.id)?.client_id||null:null;
 function taxReturns(scope=null){const role=d().me.category_code,lead=['PARTNER','MANAGER'].includes(role);if(taxSnapshot!==d()||taxCaseScopeKey(taxScope)!==taxCaseScopeKey(scope)){taxSnapshot=d();taxDuePage=0;taxArea?.refresh();}
  taxScope=scope;const areaClient=scope?.kind==='client'?scope.id:scope?.kind==='project'?(d().projects.find(p=>p.project_id===scope.id)?.client_id||''):'';
  const area=taxArea?.shell(areaClient,ctx.readTaxLocation?.(),scope?.kind==='project'?scope.id:''),open=taxArea?.state().tab||'Compliance calendar',pane=name=>`data-tax-pane="${name}"${open===name?'':' hidden'}`,go=(label,action)=>({label,data:{'data-suite':action,'data-id':''}});
  return `<section class="card" id="taxReturnsPage" data-unfolded>${pageFrame({title:NAV_NAMES.tax,esc,primary:role!=='INTERN'?go('New tax period','tax-new'):null,
   more:[...(['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(role)?[go('Tax planning','tax-plan-open'),go('Internal codes (iTax)','internal-codes-open')]:[]),...(lead?[go('Periods waiting for a KRA due date','duebacklog-open')]:[])].filter(item=>suiteAllowed(item.data['data-suite'])),
   help:{steps:['Calendar shows what falls due with KRA this month.','Client tax area holds one client’s returns, payments, ledger, certificates and notices, in the order iTax uses.','Filing packs lists every tax period the firm is preparing.','Payroll and P9 shows each client’s payroll months, and opens its register, statutory files and P9 cards.','Staff file on iTax, then keep the acknowledgment in the linked task. Nexus never files.'],note:'PAYE, the statutory files and the P9 cards are all built from the confirmed payroll months.'}})}
  ${area||'<div id="taxAreaCard"><p role="status">Loading…</p></div>'}
  <section id="taxDueMonth" ${pane('Compliance calendar')} aria-live="polite"><h2>Due with KRA this month</h2><p class="muted">Loading this month's due dates…</p></section>
  <section id="taxPeriodsCard" ${pane('Filing packs')} ${ctx.readTaxCasePage?'data-tax-case-page':''}>${ctx.readTaxCasePage?taxCasePageHtml(scope):`<h2>Tax periods and filing packs</h2>${taxCasesHtml(scope)}`}</section>
  <section id="taxKraPane" ${pane('KRA notices')} aria-live="polite"></section></section>`;}
 // Each tab loads its own list, only when it is opened.
 function showTaxPane(tab,changed=false){
  const panes=[...document.querySelectorAll('#taxReturnsPage [data-tax-pane]')],was=panes.find(p=>!p.hidden)?.dataset.taxPane;
  if(changed&&was===tab){if(tab==='Compliance calendar'&&taxArea?.state().month!==dueSeen)void paintTaxDeadlinePage();return;}
  for(const p of panes)p.hidden=p.dataset.taxPane!==tab;
  if(tab==='Compliance calendar')void paintTaxDeadlinePage();
  else if(tab==='Filing packs'){if(ctx.readTaxCasePage){taxCaseState().open=true;void paintTaxCasePage();}}
  else if(tab==='KRA notices')void kra.paintPage();
 }
 async function paintTaxDue(){
  if(taxArea)void taxArea.paint();showTaxPane(taxArea?.state().tab||'Compliance calendar');
 }
 let dueLook={view:'all',size:25},dueSeen='';
 const dueAsk=()=>({action:'calendar_read',kind:'tax',month:taxArea?.state().month||undefined,page:taxDuePage,client_id:scopeClientId(),firm_id:ctx.firm()||null,...dueLook});
 const dueKit=createListKit({list:'taxdue',esc,person:()=>d().me.staff_id,modal,form,notice,get:()=>dueLook,set:change=>{dueLook={...dueLook,...change};taxDuePage=0;void paintTaxDeadlinePage();},move:to=>{taxDuePage=Math.floor(to/dueLook.size);void paintTaxDeadlinePage();},exportFile:()=>request({...dueAsk(),export:true})});
 const monthWords=m=>new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(m+'-01T00:00:00Z'));
 async function paintTaxDeadlinePage(){
  const element=$('#taxDueMonth');if(!element)return;
  // The list follows the month chosen in the calendar above it.
  const shownMonth=taxArea?.state().month||'';if(shownMonth!==dueSeen){dueSeen=shownMonth;taxDuePage=0;}
  const pending={element,page:taxDuePage};taxDueRequest=pending;
  try{
   const r=await request(dueAsk());
   if(taxDueRequest!==pending||$('#taxDueMonth')!==element)return;
   const days=(r.days||[]).map(day=>({date:day.date,items:(day.items||[]).filter(item=>TAX_DUE_KINDS.includes(item.kind))})).filter(day=>day.items.length);
   const visible=days.reduce((count,day)=>count+day.items.length,0);
   const total=r.page===pending.page?r.count:visible;
   const overdue=r.page===pending.page?r.overdue:days.reduce((count,day)=>count+day.items.filter(item=>item.overdue).length,0);
   element.innerHTML=`<h2>Due with KRA in ${esc(monthWords(r.month))}</h2><p class="muted">${total} item${total===1?'':'s'}${overdue?`, <b>${overdue} overdue</b>`:''}. KRA dates marked "Not confirmed on iTax" are suggestions until someone checks them on iTax.</p>${r.views?dueKit.views(r.views)+dueKit.tools({sort:false}):''}`
    +(visible?calendarDays(days,esc):'<p class="muted">No due dates on this page.</p>')
    +(r.views?dueKit.pages({offset:r.page*r.page_size,total:r.count,shown:visible}):Number.isInteger(r.page)&&(r.page>0||r.has_more)?`<div class="actions" aria-label="Tax deadline pages">${button('tax-deadline-page','Previous page',r.page-1,r.page===0?'disabled':'')}${button('tax-deadline-page','Next page',r.page+1,r.has_more?'':'disabled')}</div>`:'');
  }catch(e){
   if(taxDueRequest===pending&&$('#taxDueMonth')===element)element.innerHTML=`<h2>Due with KRA this month</h2><p class="error" role="alert">${esc(e.message)}</p>`;
  }
 }

 const bandInputs=(b={})=>`<div data-band-row class="filters"><label>Upper limit<input data-upper type="number" min="0" step="0.01" value="${b.upper??''}"></label><label>Rate %<input data-rate type="number" min="0" max="100" step="0.001" required value="${b.rate??''}"></label>${button('remove-band','Remove band')}</div>`;
 function editRate(id){const r=s().rates.find(x=>x.rate_id===id)||{},params=r.parameters||{};
  modal(id?'Edit draft rate':'Add dated tax rate',form(field('rate_key','Rate code *',r.rate_key||'','text','required')+field('label','Description / application *',r.label||'','text','required')+select('tax_type','Tax type *',['VAT','PAYE','Corporation tax','Individual income tax','Withholding tax','Levy'],r.tax_type||'VAT')+field('effective_from','Effective from *',date(r.effective_from)||today(),'date','required')+field('effective_to','Effective to *',date(r.effective_to)||today().slice(0,4)+'-12-31','date','required')+`<div id="rateValues" class="full"></div>`+field('source_url','Official source URL *',r.source_url||'','url','required')+area('source_note','Legal basis / applicability *',r.source_note||'',true)),f=>{const v=val(f),bands=[...document.querySelectorAll('[data-band-row]')].map(row=>({upper:row.querySelector('[data-upper]').value===''?null:Number(row.querySelector('[data-upper]').value),rate:Number(row.querySelector('[data-rate]').value)}));return request({action:'rate_save',...v,rate_id:id,revision:r.revision,parameters:['PAYE','Individual income tax'].includes(v.tax_type)?{bands,personal_relief:Number(v.personal_relief)}:{rate:Number(v.rate)}});});
  const renderValues=()=>{const kind=$('#editForm').elements.tax_type.value;$('#rateValues').innerHTML=['PAYE','Individual income tax'].includes(kind)?`<p>Enter cumulative upper limits in KES. Leave the last upper limit blank for the unlimited band. Use monthly values for PAYE and annual values for individual income tax.</p><div id="bands">${(params.bands||[{upper:null,rate:''}]).map(bandInputs).join('')}</div>${button('add-band','+ Add band')}${field('personal_relief','Personal relief per period',params.personal_relief??'','number','min="0" step="0.01" required')}`:field('rate','Rate % *',params.rate??'','number','required min="0" max="100" step="0.001"');};$('#editForm').elements.tax_type.onchange=renderValues;renderValues();
 }
 function editCommunication(id){const c=communicationRecord(id)||{},requestId=crypto.randomUUID();
  modal(id?'Edit communication':'Log communication',form(
   `<p class="info full">${id?'Reference: '+esc(c.reference)+'. The client, firm and project remain linked to this record.':'A unique firm reference is generated when you save. Choose the client first so the firm, project and contact stay linked correctly.'}</p>`+
   select('client_id','Client *',clientOptions(),c.client_id)+select('firm_id','Handling firm *',[],c.firm_id)+select('project_id','Project (optional)',[],c.project_id)+select('contact_id','Recipient / client contact (optional)',[],c.contact_id)+
   (select('channel','Channel',['Letter','Email','WhatsApp','Call','Meeting','Visit','Internal note'],c.channel||'Email')+select('direction','Direction (required for WhatsApp; a letter is Incoming)',['Incoming','Outgoing'],c.direction||'','Not recorded')+field('sender_address','Sender phone or email (for a message received)',c.sender_address||'','text','maxlength="200"'))+
   field('communication_date','Communication date *',date(c.communication_date)||today(),'date','required')+field('subject','Subject *',c.subject||'','text','required maxlength="200"')+field('purpose','Purpose *',c.purpose||'','text','required maxlength="1000"')+select('signatory_id','Staff / signatory *',[],c.signatory_id||d().me.staff_id)+field('followup_date','Follow-up date',date(c.followup_date),'date')+
   field('meeting_link','Google Meet / Teams / Zoom link',c.meeting_link||'','url')+select('status','Status',['Open','Waiting','Closed'],c.status||'Open')+area('details','Details / meeting minutes *',c.details||'',true)+field('letter_reference','About an official letter (its reference)',c.letter_reference||'','text','maxlength="60" placeholder="For example: ACPA/COR/2026/00001"')+
   `<p class="muted full">For a virtual meeting, paste its provider link. This records the communication without sending an invitation. To write a letter, use the Letters tab.</p>`,'Save communication'),
   f=>{const p=val(f);if(id&&p.letter_reference===(c.letter_reference||''))delete p.letter_reference;return request({action:'communication_save',...p,communication_id:id,revision:c.revision,request_id:requestId});});
  const frm=$('#editForm'),el=n=>frm.elements[n];
  for(const k of ['client_id','firm_id','signatory_id','channel','status'])el(k).required=true;
  el('details').maxLength=8000;
  const setOptions=(name,items,value,blank)=>{el(name).innerHTML=`<option value="">${esc(blank)}</option>`+items.map(([key,label])=>`<option value="${esc(key)}" ${key===value?'selected':''}>${esc(label)}</option>`).join('');};
  function scope(initial=false){const cid=el('client_id').value,oldFirm=initial?c.firm_id:el('firm_id').value;
   const firms=d().firms.filter(f=>d().client_firms.some(l=>l.client_id===cid&&l.firm_id===f.firm_id));setOptions('firm_id',firms.map(f=>[f.firm_id,f.firm_code+' · '+f.legal_name]),firms.some(f=>f.firm_id===oldFirm)?oldFirm:firms.length===1?firms[0].firm_id:'','Choose handling firm…');
   const firm=el('firm_id').value,oldProject=initial?c.project_id:el('project_id').value,oldContact=initial?c.contact_id:el('contact_id').value,oldSignatory=initial?c.signatory_id||d().me.staff_id:el('signatory_id').value;
   setOptions('project_id',d().projects.filter(p=>p.client_id===cid&&p.handling_firm_id===firm).map(p=>[p.project_id,p.project_name]),oldProject,'Client-level communication');
   setOptions('contact_id',s().contacts.filter(x=>x.client_id===cid).map(x=>[x.contact_id,x.full_name+(x.job_title?' · '+x.job_title:'')]),oldContact,'Address to the client');
   const people=[...new Map([...d().candidates.filter(x=>x.firm_id===firm).map(x=>[x.staff_id,x.full_name]),...(firm?[[d().me.staff_id,d().me.full_name]]:[])]).entries()];
   setOptions('signatory_id',people,oldSignatory||d().me.staff_id,'Choose signatory…');
  }
  scope(true);el('client_id').onchange=()=>scope();el('firm_id').onchange=()=>scope();
  if(id)for(const name of ['client_id','firm_id','project_id']){const input=document.createElement('input');input.type='hidden';input.name=name;input.value=el(name).value;el(name).disabled=true;frm.append(input);}
 }
 function printContent(title,html){modal(title,`<div class="print-report">${html}</div>${button('print','Print / Save PDF')}`);}
 function issuePanel(c){
  if(c.issued_at)return `<section class="info letter-issue"><b>Issued ${esc(shortDate(c.issued_at))} by ${esc(staffName(c.issued_by))}.</b> The letter content is locked; any change needs a new letter. Send only the issued PDF. ${button('letter-pdf','Download issued letter (PDF)',c.communication_id)}</section>`;
  return '<section class="info letter-issue">This is a record of a letter. Prepare, issue and store outgoing letters in the Letters tab.</section>';
 }
 const savePdf=x=>{const bytes=Uint8Array.from(atob(x.base64),ch=>ch.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:x.mime_type})),a=document.createElement('a');a.href=url;a.download=x.file_name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 function letterText(c){const firm=d().firms.find(f=>f.firm_id===c.firm_id)||{},contact=s().contacts.find(x=>x.contact_id===c.contact_id);
  return letterDetails({reference:c.reference,subject:c.subject||c.purpose,issuedBy:firm.legal_name||firmName(c.firm_id),addressedTo:clientName(c.client_id),attention:contact?.full_name,signatory:staffName(c.signatory_id),letterDate:String(c.communication_date||'').slice(0,10),generatedOn:new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date())});}
 function showCommunication(c){
  if(c.channel!=='Letter'||c.direction==='Incoming'){
   const contact=s().contacts.find(x=>x.contact_id===c.contact_id);
   printContent(`${c.channel} · ${c.reference}`,`<h2>${esc(c.subject)}</h2><p><b>Client:</b> ${esc(clientName(c.client_id))}<br><b>Handling firm:</b> ${esc(firmName(c.firm_id))}<br><b>Date:</b> ${shortDate(c.communication_date)}${contact?`<br><b>Contact:</b> ${esc(contact.full_name)}`:''}${c.letter_reference?`<br><b>Official letter:</b> ${esc(c.letter_reference)}`:''}${c.followup_date?`<br><b>Follow-up:</b> ${shortDate(c.followup_date)}`:''}</p><p><b>Purpose:</b> ${esc(c.purpose)}</p><div class="preserve-lines">${esc(c.details)}</div>${c.meeting_link?`<p><a href="${esc(c.meeting_link)}" target="_blank" rel="noopener noreferrer">Open meeting link</a></p>`:''}<p class="section-space"><b>Status:</b> ${esc(c.status)}</p>`);
   return;
  }
  const q=communicationQr(c.opaque_reference,location.origin),firm=d().firms.find(f=>f.firm_id===c.firm_id)||{},contact=s().contacts.find(x=>x.contact_id===c.contact_id),person=d().staff.find(x=>x.staff_id===c.signatory_id)||d().candidates.find(x=>x.staff_id===c.signatory_id),roles={PARTNER:'Engagement Partner',MANAGER:'Manager',SUPERVISOR:'Supervisor',ASSISTANT:'Assistant',INTERN:'Intern'};
  let letterQr=null;try{letterQr=letterDetailsQr(letterText(c));}catch{letterQr=null;}
  printContent(c.reference,`<div class="letter-heading"><h2>${esc(firm.legal_name||firmName(c.firm_id))}</h2><p>${[firm.physical_address,firm.email,firm.phone].filter(Boolean).map(esc).join(' · ')}${firm.kra_pin?'<br>KRA PIN: '+esc(firm.kra_pin):''}</p></div><p><b>Reference: ${esc(c.reference)}</b><br>Date: ${shortDate(c.communication_date)}</p><p><b>To: ${esc(clientName(c.client_id))}</b>${contact?'<br>Attention: '+esc(contact.full_name)+(contact.job_title?' · '+esc(contact.job_title):'')+(contact.email_address?'<br>'+esc(contact.email_address):''):''}</p><h3>${esc(c.subject)}</h3><p><b>Purpose:</b> ${esc(c.purpose)}</p><div class="preserve-lines letter-body">${esc(c.details)}</div>${c.meeting_link?`<p><a href="${esc(c.meeting_link)}" target="_blank" rel="noopener noreferrer">Join virtual meeting</a></p>`:''}<p class="section-space"><b>${esc(staffName(c.signatory_id))}</b>${person?.category_code?'<br>'+esc(roles[person.category_code]||'Staff signatory'):''}<br>${esc(firm.legal_name||'')}</p>${letterQr?`<figure class="communication-qr letter-details-qr" role="group" aria-label="Letter details QR for ${esc(c.reference)}">${letterQr.svg}<figcaption>Scan for letter details<br>${esc(c.reference)}</figcaption></figure>`:''}`);
  $('#editorBody').insertAdjacentHTML('beforeend',`${issuePanel(c)}<section class="qr-tools" aria-label="Staff-only letter QR"><div><h3>Letter QR codes</h3><p class="muted">The QR printed on the letter shows its details when scanned: date, reference, from, to, purpose and signatory. The staff-only QR below opens this record in the ERP and needs staff sign-in; do not add it to the client letter.</p><figure class="communication-qr" role="group" aria-label="Staff-only QR for communication ${esc(c.reference)}">${q.svg}<figcaption>Letter reference: ${esc(c.reference)}<br>Private ERP access · authorised staff only</figcaption></figure></div><div class="qr-actions"><div class="actions">${letterQr?button('qr-letter-download','Download letter details QR (SVG)',c.communication_id):''}${button('qr-download','Download staff QR (SVG)',c.communication_id)}${button('qr-copy','Copy staff link',c.communication_id)}</div><label class="section-space">Staff access link<input readonly aria-label="Staff-only ERP link" value="${esc(q.url)}"></label><p class="muted">The code contains only an opaque reference. Client details stay in the protected ERP record.</p></div></section>`);
 }
 async function openReference(ref){const r=await request({action:'communication_resolve',opaque_reference:ref});if(!s().communications.some(c=>c.communication_id===r.communication.communication_id))s().communications.push(r.communication);showCommunication(r.communication);}
 // Billing brought over from the previous system: staged files, approval, and one client's documents and receipts.
 const priorTable=(heads,rows)=>`<div class="scroll"><table><thead><tr>${heads.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
 const priorSummary=s=>s?`${s.lines} lines for ${s.clients} clients: ${s.invoices} invoices (${money(s.invoiced)}), ${s.credit_notes} credit notes (${money(s.credited)}), ${s.payments} payments (${money(s.paid)}). Still due: <b>${money(s.still_due)}</b> on ${s.open_invoices} invoices.`:'';
 const priorIssues=out=>`<p class="notice error" role="alert">${esc(out.message)}</p>`+priorTable(['Line','Column','Problem'],(out.errors||[]).map(e=>`<tr><td>${e.row||''}</td><td>${esc(e.field||'')}</td><td>${esc(e.message)}</td></tr>`));

 const budgetUi=createProjectBudgetUI({ctx,button,money,projectOptions});
 const productivityUi=createProductivityUI({ctx,button,money});
 // The register is drawn on the Petty cash page of Finance & Billing. Each entry form is a window over it.
 const pettyUi=createPettyCashUI({ctx,button,money,clientOptions}),pettyCash=message=>pettyUi.paint(message);
 async function priorBilling(message=''){const r=await request({action:'prior_billing_batches'});
  const rows=r.batches.map(x=>{const own=x.staged_by===r.me,acts=x.status==='Staged'&&r.can_decide?(own?'<small>A different Partner decides</small>':`<button type="button" data-suite="prior-decide" data-decision="Approve" data-id="${esc(x.batch_ref)}">Approve</button> <button type="button" class="danger" data-suite="prior-decide" data-decision="Discard" data-id="${esc(x.batch_ref)}">Discard</button>`):'';
   const diff=(x.summary?.differences||[]).length;return `<tr><td>${esc(x.batch_ref)}<small>${esc(x.file_name)}</small></td><td>${badge(x.status)}</td><td>${priorSummary(x.summary)}${diff?`<small>${diff} client${diff===1?'':'s'} where documents and balance differ: ${x.summary.differences.map(c=>`${esc(c.client_name)} ${money(c.difference)}`).join('; ')}</small>`:''}</td><td>${esc(x.staged_by_name||"Another member of staff")}<small>${esc(shortDate(x.staged_at))}</small></td><td>${x.decided_by_name?esc(x.decided_by_name)+`<small>${esc(shortDate(x.decided_at))}</small>`:''}</td><td>${acts}</td></tr>`;});
  modal('Billing from the previous system',`${message?`<p class="notice" role="status">${esc(message)}</p>`:''}<p class="info">Invoices, credit notes and payments from the previous system are kept under each client as history. They are not ERP invoices: nothing here is sent to KRA or enters VAT. An unpaid one can be receipted here until it is cleared.</p><div class="actions">${r.can_stage?'<button type="button" class="primary" data-suite="prior-upload">Load a file</button>':''}<button type="button" data-suite="prior-client">Open a client</button></div><h3>Files</h3>${rows.length?priorTable(['File','Status','Contents','Staged by','Decided by',''],rows):empty('No file has been staged yet.')}`);}
 function priorSourceDetails(x){
  const source=x.source_detail||{},lines=source.lines||[],orders=source.order_refs||[],allocations=source.allocations||[];
  if(!lines.length&&!orders.length&&!allocations.length&&!source.issuer_evidence&&!source.company&&!source.journal)return '';
  const sourceInfo=[source.company,source.journal,source.issuer_evidence].filter(Boolean).map(esc).join(' · ');
  const descr=lines.map(l=>'<li class="keep-lines">'+esc(l.description)+(l.net==null?'':' · '+money(l.net))+'</li>').join('');
  const applied=allocations.map(a=>'<li>'+esc(a.kind)+' '+esc(a.reference)+' · '+money(a.amount)+'</li>').join('');
  return '<details><summary>Previous-system evidence</summary>'+(sourceInfo?'<p>'+sourceInfo+'</p>':'')+
   (orders.length?'<p>Sales orders: '+orders.map(esc).join(', ')+'</p>':'')+
   (descr?'<ul>'+descr+'</ul>':'')+(applied?'<p>Historical allocations</p><ul>'+applied+'</ul>':'')+'</details>';
 }
 async function priorClient(cid){const r=await request({action:'prior_billing_client',client_id:cid}),t=r.totals;
  const docs=r.documents.map(x=>{const left=Number(x.outstanding||0);return `<tr><td>${esc(shortDate(x.doc_date))}</td><td>${esc(x.kind)}</td><td>${esc(x.reference)}${x.nexus_reference?`<small>Nexus reference ${esc(x.nexus_reference)}</small>`:''}<small>${esc(x.firm_code||'Firm not given')} · ${esc(x.prior_status)}${x.reverses_reference?' · for '+esc(x.reverses_reference):''}</small>${priorSourceDetails(x)}</td><td>${money(x.total_amount)}</td><td>${x.kind==='Invoice'?(left>0?`<b>${money(left)}</b>`:'Cleared'):''}</td><td>${x.kind!=='Payment'&&x.firm_id?button('prior-print','Print copy',x.doc_id):''}${x.kind==='Invoice'&&left>0&&r.can_receipt&&x.firm_id?`<button type="button" data-suite="prior-receipt" data-id="${esc(x.doc_id)}" data-client="${esc(cid)}" data-ref="${esc(x.reference)}" data-left="${left}" data-firm="${esc(x.firm_id)}">Receive money</button>`:''}</td></tr>`;});
  const recs=r.receipts.map(x=>`<tr><td>${esc(shortDate(x.payment_date))}</td><td>${esc(x.receipt_number)}<small>for ${esc(x.invoice_reference)}</small></td><td>${esc(x.method)} / ${esc(x.reference)}${x.reason?`<small>${esc(x.reason)}</small>`:''}</td><td>${money(x.amount)}</td><td>${esc(x.created_by_name||'')}</td><td>${!x.reverses_id&&!x.reversed&&r.can_receipt?`<button type="button" class="danger" data-suite="prior-receipt-reverse" data-id="${esc(x.receipt_id)}" data-client="${esc(cid)}" data-ref="${esc(x.receipt_number)}">Reverse</button>`:x.reversed?'Reversed':''}</td></tr>`);
  modal('Previous-system billing · '+clientName(cid),`<p class="info">Invoiced ${money(t.invoiced)} · credit notes ${money(t.credited)} · paid before the move ${money(t.paid_before)} · received here ${money(t.received_here)} · <b>still owed on invoices ${money(t.outstanding)}</b>. Read-only history; the full running balance is on the client statement.</p><h3>Documents (${r.documents.length})</h3>${docs.length?priorTable(['Date','Kind','Number','Total','Still owed',''],docs):empty('Nothing from the previous system is on record for this client.')}<h3>Receipts recorded here (${r.receipts.length})</h3>${recs.length?priorTable(['Date','Receipt','Method / reference','Amount','By',''],recs):empty('No receipt has been recorded here against a previous-system invoice.')}`);}
 function firmLogo(id){modal('Invoice logo',form('<p class="info full">Use a PNG or JPEG of at most 250 KB, ideally on a white or transparent background. It appears at the top of every invoice PDF for this firm.</p><label class="full">Logo file *<input type="file" name="logo" accept="image/png,image/jpeg" required></label>','Save logo'),async f=>{const file=f.get('logo');if(!file||!file.size)throw Error('Choose a logo file.');if(file.size>250000)throw Error('The logo must be 250 KB or smaller.');const bytes=new Uint8Array(await file.arrayBuffer());let b='';for(let i=0;i<bytes.length;i+=16384)b+=String.fromCharCode(...bytes.subarray(i,i+16384));return request({action:'firm_logo_set',firm_id:id,mime_type:file.type,data_base64:btoa(b)});},()=>notice('Logo saved. New invoice PDFs use it.'));}
 // Record detail views. Same layout for every record: heading and status, key figures, a "Send and share" bar
 // (Print, Download PDF, Email, WhatsApp, and Share PDF where the device offers it), the workflow actions the
 // person's role and rights allow, then the document itself and what is linked to it.
 const fact=(label,value)=>`<div><small>${esc(label)}</small><strong>${value}</strong></div>`;
 const recordHead=(subtitle,status)=>`<div class="record-head"><p class="muted">${subtitle}</p>${status?badge(status):''}</div>`;
 const shareBar=(kind,id,{send=true,why='',extra=''}={})=>{
  const share=canSharePdf()&&send?button(kind+'-share','Share PDF…',id):'';
  return `<div class="record-share" role="group" aria-label="Send and share">${button(kind+'-print','Print',id)}${button(kind==='invoice'?'invoice-pdf':kind==='credit'?'credit-pdf':kind==='priordoc'?'prior-print':kind+'-pdf',kind==='invoice'?'Download invoice PDF':'Download PDF',id)}${send?button(kind+'-email','Email',id)+button(kind+'-whatsapp','WhatsApp',id)+share:''}${extra}</div>${!send&&why?`<p class="muted">${esc(why)}</p>`:''}`;
 };
 // A posted invoice can be mentioned to a colleague. The words go into the message box: the person picks the conversation and presses Send.
 const messengerShare=(ref,client,left,due)=>canUseAction(d().me.restricted_rights,{action:'discussion_list'})?`<button type="button" data-messenger-share-text="${esc(`Invoice ${ref} · ${client} · ${left>0?`${money(left)} owed${due?`, due ${shortDate(due)}`:''}`:'paid in full'}`)}" data-title="invoice ${esc(ref)}">Share in PCL Messenger</button>`:'';
 const workflow=html=>html?`<h3 class="section-space">Actions</h3><div class="actions record-actions">${html}</div>`:'';
 function invoice(id,record,related){
  if(record)adoptFinanceRecord('invoice',record,related);
  const i=s().invoices.find(i=>i.invoice_id===id);if(!i)throw Error('Refresh Finance & Billing and open the invoice again.');const f=d().firms.find(f=>f.firm_id===i.firm_id)||{},client=d().clients.find(c=>c.client_id===i.client_id),balance=invBalance(i),period=i.service_from?`${formatDay(String(i.service_from).slice(0,10))} to ${formatDay(String(i.service_to).slice(0,10))}${i.service_months?` · ${i.service_months} month${i.service_months===1?'':'s'}`:''}`:'Not set';
  const pays=s().payments.filter(p=>p.invoice_id===id),credits=(s().credit_notes||[]).filter(c=>c.invoice_id===id);
  const linked=[...pays.map(p=>[shortDate(p.payment_date),'Payment',`${esc(p.receipt_number)}<small>${esc(p.method)}${p.reference?' · '+esc(p.reference):''}</small>`,money(p.amount),button('payment-open','Open',p.payment_id)]),...credits.map(c=>[shortDate(c.credit_date),'Credit note',`${esc(c.credit_note_number||'Draft credit note')}<small>${esc(c.status)}</small>`,money(c.total_amount),button('credit-open','Open',c.credit_note_id)])];
  const send=i.status==='Posted';
  modal(`Invoice ${i.invoice_number||'(draft)'}`,recordHead(`${esc(clientName(i.client_id))} · ${esc(firmName(i.firm_id))}`,invoiceStage(i))+reviewNote(i)
   +`<div class="record-facts">${fact('Invoice date',shortDate(i.invoice_date))}${fact('Due date',shortDate(i.due_date))}${fact('Total',money(i.total_amount))}${fact('Paid',money(i.paid_amount))}${Number(i.credited_amount||0)?fact('Credited',money(i.credited_amount)):''}${Number(i.withheld_amount||0)?fact('Tax withheld',money(i.withheld_amount)):''}${fact('Invoice balance',money(balance))}${fact('eTIMS',i.etims?esc(i.etims.etims_invoice_no):send?'<span class="error" role="status">Not recorded</span>':'—')}</div>`
   +shareBar('invoice',id,{send,extra:send?messengerShare(i.invoice_number,clientName(i.client_id),balance,i.due_date):'',why:i.status==='Void'?'A cancelled invoice is not sent to the client.':'Email and WhatsApp open once the invoice is posted. A draft PDF carries a DRAFT watermark.'})
   +workflow(invoiceActions(i))
   +`<details class="section-space" open><summary>Invoice</summary><div class="print-report"><h2>${esc(f.legal_name)}</h2><p><b>${esc(i.invoice_number||'DRAFT — NOT ISSUED')}</b> · ${esc(i.status)}</p><p><b>Bill to:</b> ${esc(clientName(i.client_id))}${client?.kra_pin?'<br>KRA PIN: '+esc(client.kra_pin):''}<br>Date: ${shortDate(i.invoice_date)} · Due: ${shortDate(i.due_date)}<br>Service period: ${esc(period)}</p>${table(['Service','Narration','Quantity','Unit price','Net','VAT','Total'],i.lines.map((l,n)=>[serviceOf(l)+lineDetail(l),esc(l.description)+narrationFix('invoice',i,n)+(l.task_id?`<small>Task: ${esc((d().tasks||[]).find(t=>t.task_id===l.task_id)?.task_name||'linked task')}${l.milestone?' · '+esc(l.milestone):''}</small>`:l.milestone?`<small>${esc(l.milestone)}</small>`:''),l.quantity,money(l.unit_price)+(l.includes_vat?'<small>incl. VAT</small>':''),money(l.net),money(l.vat),money(l.total)]))}<p class="section-space"><b>This invoice ${money(i.total_amount)}</b><br>Paid ${money(i.paid_amount)} · Balance on this invoice ${money(balance)}${i.brought_forward!=null?`<br>Previous balance recorded at posting ${money(i.brought_forward)} (historical snapshot)`:'<br><small>The posting snapshot is retained when posted.</small>'}</p></div><p class="info">The PDF shows current invoice and earlier outstanding balances separately, with the firm’s logo, details and payment instructions. ${i.status==='Draft'?'A draft carries a DRAFT watermark.':''}</p></details>`
   +(i.no_project_reason?`<p class="info"><b>No project.</b> ${esc(i.no_project_reason)}</p>`:'')
   +(i.events?.length?`<details class="section-space"><summary>Printed and sent (${i.events.length})</summary>${table(['When','What','Status then','By'],i.events.map(e=>[esc(new Date(e.created_at).toLocaleString('en-GB',{timeZone:'Africa/Nairobi',dateStyle:'medium',timeStyle:'short'})),esc(e.kind)+(e.credit_note_id?'<small>Credit note</small>':'')+(e.detail?`<small>${esc(e.detail)}</small>`:''),esc(e.document_status),esc(staffName(e.created_by))]))}</details>`:'')
   +(linked.length?`<h3 class="section-space">Payments and credit notes on this invoice</h3>${table(['Date','Type','Number','Amount',''],linked)}`:'')
   +(canUseAction(d().me.restricted_rights,{action:'billing_invoice_account'})?accounts.panel({invoice_id:id},i.status,i):''));void accounts.paintPanel();}
 function creditOpen(id){const c=(s().credit_notes||[]).find(x=>x.credit_note_id===id);if(!c)throw Error('Refresh Finance & Billing and open the credit note again.');const inv=s().invoices.find(x=>x.invoice_id===c.invoice_id)||{};
  modal(`Credit note ${c.credit_note_number||'(draft)'}`,recordHead(`${esc(clientName(c.client_id))} · ${esc(firmName(c.firm_id))}`,c.status==='Submitted'?'Pending approval':c.status==='Void'?'Cancelled':c.status)+(c.status==='Draft'&&c.return_note?`<p class="error" role="status">Returned: ${esc(c.return_note)}</p>`:'')
   +`<div class="record-facts">${fact('Date',shortDate(c.credit_date))}${fact('Against invoice',inv.invoice_number?`${esc(inv.invoice_number)}`:'—')}${fact('Amount',money(c.total_amount))}${fact('Reason',esc(c.reason_code))}${fact('eTIMS',c.etims_credit_note_no?esc(c.etims_credit_note_no):c.status==='Issued'?'<span class="error" role="status">Not recorded</span>':'—')}</div>`
   +(c.reason?`<p>${esc(c.reason)}</p>`:'')
   +table(['Service','Narration','Net','VAT','Total'],(c.lines||[]).map((l,n)=>[serviceOf(l)+lineDetail(l),esc(l.description)+narrationFix('credit',c,n),money(l.net),money(l.vat),money(l.total)]))
   +shareBar('credit',id,{send:c.status==='Issued',why:c.status==='Void'?'A void credit note is not sent to the client.':'Email and WhatsApp open once the credit note is issued.'})
   +workflow(creditActions(c,inv)+(inv.invoice_id?button('invoice-view','Open invoice',inv.invoice_id):'')));}
 function paymentOpen(id){const p=s().payments.find(x=>x.payment_id===id);if(!p)throw Error('Refresh Finance & Billing and open the receipt again.');const inv=s().invoices.find(i=>i.invoice_id===p.invoice_id)||{},reversed=s().payments.some(x=>x.reverses_id===p.payment_id);
  modal(`Receipt ${p.receipt_number}`,recordHead(`${esc(clientName(inv.client_id))} · ${esc(firmName(p.firm_id))}`,p.reverses_id?'Reversal':reversed?'Reversed':'Received')
   +`<div class="record-facts">${fact('Date received',shortDate(p.payment_date))}${fact('Amount',money(p.amount))}${fact('Method',esc(p.method))}${fact('Reference',esc(p.reference||'—'))}${fact('Invoice',esc(inv.invoice_number||'—'))}${fact('Invoice balance',inv.invoice_id?money(invBalance(inv)):'—')}</div>`
   +shareBar('payment',id,{send:!p.reverses_id&&!reversed,why:'A reversed receipt is not sent to the client.'})
   +workflow((p.client_receipt_id?button('acct-receipt-open','Open the whole receipt',p.client_receipt_id):'')+(financeWrite()&&!p.reverses_id&&!reversed?button('payment-reverse','Reverse',p.payment_id,'class="danger"'):'')+(inv.invoice_id?button('invoice-view','Open invoice',inv.invoice_id):'')));}
 const priorDocuments=()=>[...(priorDetail?.snapshot===d()?priorDetail.documents:[]),...(priorList?.documents||[])];
 const priorReceipts=()=>[...(priorDetail?.snapshot===d()?priorDetail.receipts:[]),...(priorList?.receipts||[])].filter((record,index,all)=>all.findIndex(r=>r.receipt_id===record.receipt_id)===index);
 async function openPriorInvoicePageRecord(id){
  const state=invoiceRegisterState();
  const row=state.result?.rows.find(record=>(record.historical||record.origin==='historical'||record.origin==='historical_receipt')&&record.id===id);
  if(!row)throw Error('Refresh the invoice register and reopen the invoice.');
  const docId=row.source_id||id;
  const result=await request({action:'prior_billing_client',client_id:row.client_id,doc_id:docId});
  if(invoiceRegister!==state||d()!==state.snapshot||!$('[data-invoice-register]'))return;
  const document=result.documents?.find(record=>record.doc_id===docId);
  if(!document)throw Error('This invoice is unavailable.');
  const identity={client_id:row.client_id,company_name:row.company_name};
  priorDetail={snapshot:state.snapshot,documents:[{...document,...identity}],receipts:result.receipts.map(record=>({...record,...identity})),can_receipt:result.can_receipt};
  if(row.origin==='historical_receipt')priorReceiptOpen(id);else priorOpen(id);
 }
 function priorOpen(id){const x=priorDocuments().find(y=>y.doc_id===id);if(!x)throw Error('Refresh Finance & Billing and open the record again.');const left=Number(x.outstanding||0),pdf=x.kind!=='Payment'&&x.firm_id;
  const receipts=priorReceipts().filter(r=>r.doc_id===id).map(r=>[shortDate(r.payment_date),`${esc(r.receipt_number)}<small>${esc(r.method)} · ${esc(r.reference)}</small>`,money(r.amount),button('prior-receipt-open','Open',r.receipt_id)]);
  const receiptButton=x.kind==='Invoice'&&left>0&&(priorDetail?.can_receipt??priorList?.can_receipt)&&x.firm_id?`<button type="button" class="primary" data-suite="prior-receipt" data-id="${esc(x.doc_id)}" data-client="${esc(x.client_id)}" data-ref="${esc(x.reference)}" data-left="${left}">Record receipt</button>`:'';
  modal(`${x.kind} ${x.reference}`,recordHead(`${esc(x.company_name)} · ${esc(x.firm_code||'Firm not given')} · from the previous system`,x.kind==='Invoice'?(left>0?'Posted':'Paid'):x.kind==='Credit note'?'Issued':'Received')
   +`<div class="record-facts">${fact('Date',shortDate(x.doc_date))}${x.due_date?fact('Due date',shortDate(x.due_date)):''}${fact('Total',money(x.total_amount))}${x.kind==='Invoice'?fact('Still owed',money(left)):''}${x.reverses_reference?fact('Against',esc(x.reverses_reference)):''}${x.method?fact('Method',esc(x.method)):''}${x.nexus_reference?fact('Nexus reference',esc(x.nexus_reference)):''}${x.payment_reference?fact('Bank or M-Pesa code',esc(x.payment_reference)):''}</div>`
   +`<p class="muted">Brought over from the previous system. It keeps its original number and is part of the client's statement and balance. Invoice PDFs show current and earlier outstanding balances separately. It is never sent to KRA or counted in VAT here.</p>`
   +(pdf?shareBar('priordoc',id,{send:true,extra:x.kind==='Invoice'?messengerShare(x.reference,x.company_name,left,x.due_date):''}):'<p class="muted">The previous system gave no document for this payment; it is listed for the running balance.</p>')
   +workflow(receiptButton+button('prior-client','All previous-system billing for this client',x.client_id))
   +(receipts.length?`<h3 class="section-space">Receipts recorded here</h3>${table(['Date','Receipt','Amount',''],receipts)}`:'')
   +(x.kind==='Invoice'&&x.firm_id&&canUseAction(d().me.restricted_rights,{action:'billing_invoice_account'})?accounts.panel({doc_id:id},'Posted',x):''));void accounts.paintPanel();}
 function priorReceiptOpen(id){const r=priorReceipts().find(y=>y.receipt_id===id);if(!r)throw Error('Refresh Finance & Billing and open the receipt again.');
  modal(`Receipt ${r.receipt_number}`,recordHead(`${esc(r.company_name)} · ${esc(firmName(r.firm_id))}`,r.reverses_id?'Reversal':r.reversed?'Reversed':'Received')
   +`<div class="record-facts">${fact('Date received',shortDate(r.payment_date))}${fact('Amount',money(r.amount))}${fact('Method',esc(r.method))}${fact('Reference',esc(r.reference||'—'))}${fact('Previous-system invoice',esc(r.invoice_reference))}</div>`
   +shareBar('priorreceipt',id,{send:!r.reverses_id&&!r.reversed,why:'A reversed receipt is not sent to the client.'})
   +workflow((!r.reverses_id&&!r.reversed&&(priorDetail?.can_receipt??priorList?.can_receipt)?`<button type="button" class="danger" data-suite="prior-receipt-reverse" data-id="${esc(r.receipt_id)}" data-client="${esc(r.client_id)}" data-ref="${esc(r.receipt_number)}">Reverse</button>`:'')+button('prior-open','Open invoice',r.doc_id)));}
 // What each kind of record needs to be printed, downloaded or sent.
 function shareRecord(kind,id){
  if(kind==='invoice'){const i=s().invoices.find(x=>x.invoice_id===id);if(!i)throw Error('Refresh Finance & Billing and open the invoice again.');const f=d().firms.find(x=>x.firm_id===i.firm_id)||{};
   return {client_id:i.client_id,firm_id:i.firm_id,project_id:i.project_id,label:'invoice',number:i.invoice_number||'Draft invoice',
    warn:i.status==='Posted'&&!i.etims?'No eTIMS number is recorded on this invoice, so its PDF is marked “not a valid eTIMS invoice”. Record the eTIMS number first unless the client has agreed to receive it as it is.':'',
    text:{number:i.invoice_number,clientName:clientName(i.client_id),firmName:f.legal_name||firmName(i.firm_id),amount:i.total_amount,dueDate:i.due_date?formatDay(String(i.due_date).slice(0,10)):'',balance:invBalance(i),paymentInstructions:f.payment_instructions},
    event:{invoice_id:id},pdf:async purpose=>pdfFromBase64(await request({action:'invoice_pdf',invoice_id:id,...(purpose?{purpose}:{})}))};}
  if(kind==='credit'){const c=(s().credit_notes||[]).find(x=>x.credit_note_id===id);if(!c)throw Error('Refresh Finance & Billing and open the credit note again.');const inv=s().invoices.find(x=>x.invoice_id===c.invoice_id)||{};
   return {client_id:c.client_id,firm_id:c.firm_id,project_id:inv.project_id,label:'credit note',number:c.credit_note_number||'Draft credit note',
    warn:c.status==='Issued'&&!c.etims_credit_note_no?'No eTIMS number is recorded on this credit note, so its PDF is marked not recorded on eTIMS. Record the eTIMS number first unless the client has agreed to receive it as it is.':'',
    text:{number:c.credit_note_number,clientName:clientName(c.client_id),firmName:d().firms.find(x=>x.firm_id===c.firm_id)?.legal_name||firmName(c.firm_id),amount:c.total_amount,invoiceNumber:inv.invoice_number},
    event:{credit_note_id:id},pdf:async purpose=>pdfFromBase64(await request({action:'credit_note_pdf',credit_note_id:id,...(purpose?{purpose}:{})}))};}
  if(kind==='payment'||kind==='priorreceipt'){const prior=kind==='priorreceipt',p=prior?priorReceipts().find(x=>x.receipt_id===id):s().payments.find(x=>x.payment_id===id);if(!p)throw Error('Refresh Finance & Billing and open the receipt again.');
   const inv=prior?{client_id:p.client_id,invoice_number:p.invoice_reference}:s().invoices.find(i=>i.invoice_id===p.invoice_id)||{},f=d().firms.find(x=>x.firm_id===p.firm_id)||{},cname=prior?p.company_name:clientName(inv.client_id);
   return {client_id:inv.client_id,firm_id:p.firm_id,project_id:inv.project_id,label:'receipt',number:p.receipt_number,warn:'',
    text:{number:p.receipt_number,clientName:cname,firmName:f.legal_name||firmName(p.firm_id),amount:p.amount,date:formatDay(String(p.payment_date).slice(0,10)),invoiceNumber:inv.invoice_number,method:p.method,reference:p.reference},
    pdf:async()=>pdfFromBase64(await request({action:prior?'prior_billing_pdf':'receipt_pdf',...(prior?{receipt_id:id}:{payment_id:id})}))};}
  const x=priorDocuments().find(y=>y.doc_id===id);if(!x)throw Error('Refresh Finance & Billing and open the record again.');
  return {client_id:x.client_id,firm_id:x.firm_id,label:x.kind.toLowerCase(),number:x.reference,warn:'',
   text:{number:x.reference,clientName:x.company_name,firmName:d().firms.find(f=>f.firm_id===x.firm_id)?.legal_name||x.firm_code||'',amount:x.total_amount,dueDate:x.due_date?formatDay(String(x.due_date).slice(0,10)):'',balance:x.kind==='Invoice'?Number(x.outstanding||0):x.total_amount,invoiceNumber:x.reverses_reference,paymentInstructions:d().firms.find(f=>f.firm_id===x.firm_id)?.payment_instructions},
   messageKind:x.kind==='Credit note'?'credit':'invoice',
   pdf:async()=>pdfFromBase64(await request({action:'prior_billing_pdf',doc_id:id}))};
 }
 const messageKind=(kind,r)=>r.messageKind||(kind==='invoice'?'invoice':kind==='credit'?'credit':'receipt');
 // Email and WhatsApp: the ERP prepares the message and the PDF and opens the staff member's own app. Once they
 // confirm it went, the send is recorded in Communications (outgoing, closed) so it shows on the client timeline.
 function sendRecord(kind,id,channel,contacts=s().contacts){
  const r=shareRecord(kind,id);sendShare({...r,messageKind:messageKind(kind,r)},channel,contacts);
 }
 // Statement of account: every line, only what is open, or only what is paid, as a PDF, an Excel file, a print or a message to the client.
 function statementForm({client_id='',firm_id=ctx.firm()||'',view='Detailed'}={}){
  modal('Statement of account',form(select('client_id','Client *',clientOptions(),client_id)+select('view','Show *',[['Detailed','Detailed: every invoice, payment and credit'],['Open invoices','Only what is still owed'],['Paid invoices','Only what is settled']],view)
   +select('firm_id','Firm',d().firms.map(f=>[f.firm_id,f.firm_code]),firm_id,'All authorised firms')+select('combine','Layout',[['false','One running balance'],['true','All firms, with a subtotal for each firm']],'false')
   +field('starts_on','From',today().slice(0,4)+'-01-01','date','required')+field('ends_on','Balance as at',today(),'date',`required max="${today()}"`)
   +select('deliver','What to do *',[['PDF','Download the PDF'],['Excel','Download Excel'],['Print','Print'],['Email','Email the client'],['WhatsApp','Send by WhatsApp']],'PDF')
   +'<p class="muted full">You see only the firms you are authorised for. Money received by one firm is never used on another firm\'s invoices.</p>','Continue'),async f=>{
    const {deliver,...v}=val(f),make=output=>request({action:'statement',...v,output});if(!v.client_id)throw Error('Choose the client.');
    if(deliver==='Excel'){savePdf(await make('xlsx'));return null;}
    const file=pdfFromBase64(await make('pdf'));
    if(deliver==='PDF')downloadBlob(file.blob,file.fileName);else if(deliver==='Print')printBlob(file.blob);
    else{const from=v.firm_id||(d().client_firms||[]).find(x=>x.client_id===v.client_id&&d().firms.some(y=>y.firm_id===x.firm_id))?.firm_id||null;await ctx.ensureWorkspaceSection?.('contact_register');return {channel:deliver,r:{messageKind:'statement',label:'statement of account',number:'to '+shortDate(v.ends_on),client_id:v.client_id,firm_id:from,text:{date:shortDate(v.ends_on),clientName:clientName(v.client_id),firmName:firmName(from)},pdf:async()=>file}};}
    return null;
   },x=>{if(x)setTimeout(()=>sendShare(x.r,x.channel),20);},{refreshWorkspace:false,pendingLabel:'Preparing…',pendingMessage:'Preparing the statement.',successMessage:'The statement is ready.'});
 }
 function openMessageApp(channel,to,subject,text){
  if(channel==='WhatsApp'&&!whatsappNumber(to))throw Error('Enter the client’s WhatsApp number, for example 0712 345 678.');
  const link=channel==='Email'?mailtoLink(to,subject,text):whatsappLink(to,text);
  if(channel==='Email'){const a=document.createElement('a');a.href=link;a.hidden=true;document.body.append(a);a.click();a.remove();}else window.open(link,'_blank','noopener');
 }
 function sendShare(r,channel,contacts=s().contacts){
  const people=clientRecipients(contacts,r.client_id).filter(c=>channel==='Email'?c.email_address:c.phone_number);
  const first=people[0],msg=shareMessage(r.messageKind,{...r.text,contactName:first?.full_name,money});
  const label=channel==='Email'?'email':'WhatsApp';
  modal(`Send ${r.label} ${r.number} by ${label}`,form(
   (r.warn?`<p class="error full" role="alert">${esc(r.warn)}</p>`:'')
   +select('contact_id','Client contact',people.map(c=>[c.contact_id,`${c.full_name}${c.role_in_decision?' · '+c.role_in_decision:''} · ${channel==='Email'?c.email_address:c.phone_number}`]),first?.contact_id,people.length?undefined:'No contact with '+(channel==='Email'?'an email':'a phone number')+' on this client')
   +field('to',channel==='Email'?'Send to (email) *':'WhatsApp number *',first?(channel==='Email'?first.email_address:first.phone_number):'',channel==='Email'?'email':'tel','required')
   +(channel==='Email'?field('subject','Subject *',msg.subject,'text','required maxlength="200"'):'')
   +area('message','Message *',msg.body,true)
   +`<p class="info full">${channel==='Email'?'Your email app opens with this message and the PDF downloads at the same time. Attach the downloaded PDF before you press Send.':'WhatsApp opens with this message and the PDF downloads at the same time. Attach the downloaded PDF in the chat before you press Send.'}${canSharePdf()?' On this device you can also use Share PDF… to hand the PDF straight to the app.':''}</p>`
   +(r.warn?check('send_anyway','Send it anyway: the client has agreed to receive it without an eTIMS number'):''),channel==='Email'?'Open email and download PDF':'Open WhatsApp and download PDF'),
   async f=>{
    if(r.warn&&f.get('send_anyway')!=='on')throw Error('Record the eTIMS number first, or tick the box to send it anyway.');
    const to=String(f.get('to')||'').trim(),text=String(f.get('message')||'');
    // Open the app first, while the click still counts as the person's own action, then fetch the PDF.
    openMessageApp(channel,to,String(f.get('subject')||msg.subject),text);
    const file=await r.pdf();downloadBlob(file.blob,file.fileName);
    return {to,contact_id:f.get('contact_id')||'',subject:String(f.get('subject')||msg.subject),text};
   },
   sent=>setTimeout(()=>confirmSent(channel,r,sent),20),{refreshWorkspace:false,pendingLabel:'Preparing…',pendingMessage:'Preparing the PDF.',successMessage:'Ready to send.'});
  const pick=$('#editForm')?.elements.contact_id;if(pick)pick.onchange=()=>{const c=people.find(x=>x.contact_id===pick.value);if(c)$('#editForm').elements.to.value=channel==='Email'?c.email_address:c.phone_number;};
 }
 // Printing and sending are dated events on the document; they never change its status.
 const recordEvent=(r,kind,detail='')=>r.event?request({action:'invoice_event_record',...r.event,kind,detail}):null;
 function confirmSent(channel,r,sent){
  const canLog=canUseAction(d().me.restricted_rights,{action:'communication_save'});
  modal(`Did the ${channel==='Email'?'email':'WhatsApp message'} go?`,`<p>${esc(r.label[0].toUpperCase()+r.label.slice(1))} ${esc(r.number)} to ${esc(sent.to)}.</p><p class="muted">${canLog?'Recording it adds an outgoing, closed entry under Communications › Client Correspondence and on the client timeline, so the team can see what was sent and when.':'Your access does not include logging client communications, so nothing is recorded.'}</p><div class="actions">${canLog?`<button type="button" class="primary" id="financeSentYes">Yes, record it in Communications</button>`:''}${!canLog&&r.event?'<button type="button" class="primary" id="financeSentOnly">Yes, it went</button>':''}<button type="button" id="financeSentNo">${canLog||r.event?'Not sent':'Close'}</button></div>`);
  const sentOnly=$('#financeSentOnly');if(sentOnly)sentOnly.onclick=async()=>{sentOnly.disabled=true;try{await recordEvent(r,'Sent by '+(channel==='Email'?'email':'WhatsApp'),sent.to);$('#editor').close();notice('Recorded on the document.');}catch(error){$('#editorNotice').textContent=error.message;sentOnly.disabled=false;}};
  $('#financeSentNo').onclick=()=>$('#editor').close();
  const yes=$('#financeSentYes');if(yes)yes.onclick=async e=>{e.currentTarget.disabled=true;try{await recordEvent(r,'Sent by '+(channel==='Email'?'email':'WhatsApp'),sent.to);await request({action:'communication_save',client_id:r.client_id,firm_id:r.firm_id,project_id:r.project_id||'',contact_id:sent.contact_id||'',channel,direction:'Outgoing',communication_date:today(),subject:`${r.label[0].toUpperCase()+r.label.slice(1)} ${r.number} sent`.slice(0,200),purpose:`${r.label[0].toUpperCase()+r.label.slice(1)} sent to the client by ${channel==='Email'?'email':'WhatsApp'} (${sent.to}).`.slice(0,1000),details:sent.text.slice(0,8000),status:'Closed',signatory_id:d().me.staff_id,request_id:crypto.randomUUID()});$('#editor').close();await load();notice(`Recorded in Communications: ${r.label} ${r.number} sent by ${channel==='Email'?'email':'WhatsApp'}.`);}catch(error){$('#editorNotice').textContent=error.message;e.currentTarget.disabled=false;}};
 }
 async function openPrevious(client_id,company_name,doc_id){
  const snapshot=d(),result=await request({action:'prior_billing_client',client_id,doc_id}),identity={client_id,company_name};
  priorDetail={snapshot,documents:result.documents.map(x=>({...x,...identity})),receipts:result.receipts.map(x=>({...x,...identity})),can_receipt:result.can_receipt};priorOpen(doc_id);
 }
 const accounts=createClientAccountsUI({ctx,financeForm,button,val,money,table,area,badge,fact,recordHead,workflow,clientOptions,tabs,financeWrite,leader,partner,openPrevious,savePdf:r=>savePdf(r),print:r=>printBlob(pdfFromBase64(r).blob),can:action=>canUseAction(d().me.restricted_rights,{action}),newInvoice:invoiceForClient,openStatement:statementForm});
 const office=createBillingOfficeUI({ctx,financeForm,button,val,money,table,area,check,badge,fact,recordHead,workflow,clientOptions,financeWrite,leader,partner,saveFile:r=>savePdf(r),upload:accounts.upload,alone:accounts.alone,reason:accounts.reason,openStatement:statementForm,openTab:tab=>{financeTab=tab;ctx.render();},
  can:action=>canUseAction(d().me.restricted_rights,{action}),sendTools:{open:openMessageApp}});
 const paymentRefs=createPaymentRefsUI({ctx,financeForm,button,val,money,table,area,check,badge,fact,recordHead,workflow,saveFile:r=>savePdf(r),sendTools:{open:openMessageApp},changed:invalidateInvoicePage});
 async function invoiceForClient({client_id,firm_id}){
  await act('invoice-new');const f=$('#editForm'),project=f?.elements.project_id;if(!project)return;
  const own=d().projects.filter(p=>p.client_id===client_id&&(!firm_id||p.handling_firm_id===firm_id)&&[...project.options].some(o=>o.value===p.project_id));
  if(own.length===1){project.value=own[0].project_id;project.dispatchEvent(new Event('change'));}
  else if(!own.length&&f.elements.client_id){project.value='none';project.dispatchEvent(new Event('change'));f.elements.client_id.value=client_id;f.elements.client_id.dispatchEvent(new Event('change'));if(firm_id){f.elements.firm_id.value=firm_id;f.elements.firm_id.dispatchEvent(new Event('change'));}}
  else for(const o of [...project.options])if(o.value&&o.value!=='none'&&!own.some(p=>p.project_id===o.value))o.remove();
 }
 const invoiceForm=createInvoiceForm({ctx,financeForm,button,val,projectOptions,clientOptions,leader,money}),invoiceNew=existing=>invoiceForm.open(existing);
 function recurringFeeNew(){const projects=projectOptions(),initial=projects[0]?.[0]||'';modal('Set up recurring fee',form(`<p class="info full">Enter the agreed amount before VAT. The ERP creates the draft invoice for each period automatically every morning once the period has started (you can also press Generate drafts); a Partner must review and post it. Nothing is posted automatically. This schedule does not create tasks.</p>`+select('project_id','Project *',projects,initial)+select('service_code','Service *',d().services.filter(x=>x.is_active!==false).map(x=>[x.service_code,x.service_name]))+select('frequency','Invoice frequency *',['Monthly','Quarterly','Annually'])+field('amount_ex_vat','Agreed fee per period before VAT (KES) *','','number','required min="0.01" step="0.01"')+`<p class="full vat-readout"><b>VAT Rate: 16% (Standard)</b> · fixed by firm policy, not editable.</p>`+field('starts_on','First invoice period starts *',today(),'date','required')+field('ends_on','Stop after (optional)','','date')+field('description','Narration (service wording) *','','text','required maxlength="250"')+`<p class="muted full">The narration starts from the project’s service and you can change the wording. Each invoice adds its own period automatically, for example “Tax Compilation And Compliance 1 Month 1 Nov 2026 to 30 Nov 2026”. VAT is always charged at 16% on top of the fee. The fee is entered before VAT.</p>`,'Save fee schedule'),f=>request({action:'fee_schedule_add',...val(f)}));const f=$('#editForm'),project=f.elements.project_id;for(const name of ['project_id','service_code','frequency'])f.elements[name].required=true;const svc=f.elements.service_code;function describe(e){const p=d().projects.find(x=>x.project_id===project.value);if(e?.target!==svc)svc.value=p?.service_code||'';const service=d().services.find(x=>x.service_code===svc.value);if(!f.elements.description.dataset.edited)f.elements.description.value=p?(service?.service_name||p.project_name):'';}project.onchange=svc.onchange=describe;f.elements.description.oninput=()=>{f.elements.description.dataset.edited='1';};describe();}
 async function master(dataset,settings={}){
  modal('Import '+dataset+' from Excel',form(`<p class="info full">Choose one firm for this import. Existing identities are skipped; new clients may have missing information. Existing profiles are never overwritten. Staff accounts require a separate Generate login link action.</p>`+field('file','Excel file *','','file','required accept=".xlsx"')+select('firm_id','Handling / authorised firm *',d().firms.map(f=>[f.firm_id,f.firm_code]))+`<input type="hidden" name="dataset" value="${dataset}">`,'Preview workbook'),async f=>{f.set('action','master_preview');const file=f.get('file'),firm=f.get('firm_id'),r=await request(f,{file:true,uploadKind:'master'});setTimeout(()=>masterMap(dataset,file,firm,r),20);});
 }
 // Problems found in the workbook before anything is saved. Errors block the import; notices say what will be changed on the way in.
 function masterIssues(issues){
  if(!issues)return '';
  const list=(items,limit)=>table(['Row','Column','Problem','Suggestion'],items.slice(0,limit).map(x=>[esc(String(x.row)),esc(x.column),esc(x.issue),esc(x.suggestion||'')]))+(items.length>limit?`<p class="muted">Showing the first ${limit} of ${items.length}.</p>`:'');
  const e=issues.errors||[],n=issues.notices||[];
  return `<div class="full" id="masterPrecheck" role="status"><p class="${e.length?'missing':'info'}"><b>${e.length?`${e.length} problem${e.length===1?'':'s'} to fix before importing`:'Pre-check passed'}</b> · ${issues.checked} row${issues.checked===1?'':'s'} checked${n.length?` · ${n.length} value${n.length===1?'':'s'} will be tidied on the way in`:''}.</p>${e.length?list(e,100)+'<p class="muted">Fix these in the workbook, choose the file again and preview. Sectors are never guessed: a blank suggestion means the source evidence decides.</p>':''}${n.length?`<details><summary>What will be tidied (${n.length})</summary>${list(n,50)}</details>`:''}</div>`;
 }
 function masterMap(dataset,file,firm,r){
  modal('Map '+dataset+' columns',form(select('sheet_name','Worksheet',r.sheets.map(x=>[x.name,x.name]),r.sheet_name)+field('header_row','Header row',r.header_row,'number','required min="1" max="200"')+button('master-preview','Preview selected worksheet')+`<div class="full">${table(r.headers,r.preview.map(row=>row.values.map(esc)))}</div>`+masterIssues(r.issues)+(dataset==='Clients'?'<input type="hidden" name="precheck" value="1">':'')+r.fields.map(k=>select('map_'+k,k.replaceAll('_',' '),r.headers.map((h,i)=>[String(i+1),h||'Column '+(i+1)]),String(r.headers.findIndex(h=>h.toLowerCase().replaceAll(' ','_')===k)+1)||'')).join('')+field('first_row','First data row',r.header_row+1,'number','required')+field('last_row','Last data row',r.rows,'number','required')+`<p class="muted full">Date cells must contain YYYY-MM-DD text. Category codes: PARTNER, MANAGER, SUPERVISOR, ASSISTANT, INTERN. Contract and Intern records require an end date.</p>`,'Import new records'),async f=>{
   if(f.get('sheet_name')!==r.sheet_name||Number(f.get('header_row'))!==r.header_row)throw Error('Preview the selected worksheet first.');
   f.set('file',file);f.set('dataset',dataset);f.set('firm_id',firm);f.set('action','master_commit');f.set('column_map',JSON.stringify(Object.fromEntries([...f].filter(([k,v])=>k.startsWith('map_')&&v).map(([k,v])=>[k.slice(4),Number(v)]))));
   const out=await request(f,{file:true,uploadKind:'master'});if(out.status==='VALIDATION_FAILED'){setTimeout(()=>modal('Nothing was imported',`<p class="missing">The workbook has ${out.errors.length} problem${out.errors.length===1?'':'s'} to fix first.</p>${masterIssues(out)}`),20);return;}setTimeout(()=>modal('Import result',`<p>Source rows: <b>${out.source_count}</b> · New: <b>${out.new_count}</b> · Duplicates: <b>${out.duplicate_count}</b> · Rejected: <b>${out.rejected_count}</b>${dataset==='Clients'?` · Facts recorded for verification: <b>${out.facts_recorded||0}</b>`:''}</p>${out.rejections.map(r=>`<p class="missing">Row ${r.row}: ${esc(r.reason)}</p>`).join('')}`),20);
  });if(r.issues?.errors?.length){const go=$('#editForm button[type="submit"]');if(go){go.disabled=true;go.title='Fix the problems listed above first.';}}$('#editorBody [data-suite="master-preview"]').onclick=async e=>{e.stopPropagation();const f=new FormData($('#editForm'));f.set('file',file);f.set('dataset',dataset);f.set('action','master_preview');try{masterMap(dataset,file,firm,await request(f,{file:true,uploadKind:'master'}));}catch(e){$('#editorNotice').textContent=e.message;}};
 }
 function compliance(cid){const c=d().clients.find(c=>c.client_id===cid),k=s().compliance.find(x=>x.client_id===cid)||{},docs=d().documents.filter(x=>x.client_id===cid&&x.category==='Permanent File'),rules=s().kyc_rules||[],records=(s().kyc_evidence||[]).filter(x=>x.client_id===cid),pending=(s().kyc_changes||[]).filter(x=>x.client_id===cid&&x.status==='Pending review'),ruleLabel=code=>rules.find(r=>r.rule_code===code)?.label||code;
  const formLabel={upload:'Uploaded document',physical:'Physical document sighted',online:'Online check'};
  const master=(d().legal_structure_types||[]).find(t=>t.structure===c.legal_structure&&t.subtype===c.legal_subtype&&t.kyc_entity_type);
  const evidenceList=()=>{const entity=$('#editForm')?.elements?.entity_type?.value||k.entity_type||'Company',pair=(s().legal_structure_requirements||[]).filter(q=>q.structure===c.legal_structure&&q.subtype===c.legal_subtype),required=pair.length?pair.map(q=>({...(rules.find(r=>r.rule_code===q.rule_code)||{}),_req:q.requirement,_note:q.note})).filter(x=>x.rule_code):rules.filter(r=>(r.required_for_entities||[]).includes(entity));return `${pair.length?`<p class="muted">Checklist for ${esc(c.legal_structure)} · ${esc(c.legal_subtype)}. Only items marked Required hold up KYC verification; the others are for the Permanent File.</p>`:`<p class="muted">Set the client’s Legal structure and Subcategory to get the checklist for that structure.</p>`}<div class="scroll"><table><thead><tr><th>Requirement</th><th>Evidence</th><th>Status</th></tr></thead><tbody>${required.map(r=>{const hits=records.filter(e=>(e.covered_items||[]).includes(r.rule_code)),current=hits.filter(e=>!e.expires_on||date(e.expires_on)>=today());return `<tr><td>${r._req?`<span class="badge">${esc(r._req)}</span> `:''}${esc(r.label)}${r._note?`<small>${esc(r._note)}</small>`:''}<small>Accepted: ${esc((r.accepted_forms||[]).map(x=>formLabel[x]||x).join(', '))}</small></td><td>${hits.length?hits.map(e=>`${esc(formLabel[e.evidence_form]||e.evidence_form)} · ${esc(e.evidence_form==='upload'?(docs.filter(x=>x.document_id===e.document_id).map(x=>[x.doc_ref,x.file_name].filter(Boolean).join(' · '))[0]||'Permanent File document'):e.evidence_form==='physical'?`${e.document_reference||''} · ${e.copy_type||''} · ${e.physical_location||''}`:`${e.online_source||''} · ${e.online_reference||''}`)}<small>Dated ${esc(date(e.evidence_date))}${e.expires_on?' · expires '+esc(date(e.expires_on)):''}${(e.covered_items||[]).length>1?' · also covers '+esc(e.covered_items.filter(x=>x!==r.rule_code).map(ruleLabel).join(', ')):''}</small> ${button('kyc-evidence-withdraw','Withdraw',e.evidence_id)}`).join('<br>'):'—'}</td><td>${current.length?'Current':hits.length?'<span class="badge warn">Expired</span>':r._req&&r._req!=='Required'?`<span class="badge">${r._req==='Permanent file'?'To collect':'If applicable'}</span>`:'<span class="badge warn">Missing</span>'}</td></tr>`;}).join('')}</tbody></table></div>`;};
  const body=`<fieldset class="full"><legend>Client profile and risk</legend>${master?`<input type="hidden" name="entity_type" value="${esc(master.kyc_entity_type)}"><p class="info full" id="kycEntityFollows"><b>Entity type: ${esc(master.kyc_entity_type)}</b> · follows the client’s Legal structure (${esc(c.legal_structure)} · ${esc(c.legal_subtype)}). To change it, change the Legal structure in Edit client.</p>`:select('entity_type','Entity type',['Company','Partnership','Sole proprietor','Other'],k.entity_type||'Company')}${select('risk_rating','Risk rating',['Low','Medium','High'],k.risk_rating||'Medium')}${field('incorporation_date','Incorporation date',date(c.incorporation_date),'date')}${field('review_due','Next KYC review date *',date(k.review_due),'date','required')}<label>PEP status * (every client is screened)<select name="pep_status" required><option value="">Choose…</option>${['Not a PEP','PEP','Family member or close associate of a PEP'].map(x=>`<option${k.pep_status===x?' selected':''}>${esc(x)}</option>`).join('')}</select></label>${area('pep_note','If a PEP or associate: who, and the relationship',k.pep_note||'')}${check('is_pie','Confirmed public interest entity',c.is_pie)}${check('sme_audit_exempt','SME audit exemption assessed',c.sme_audit_exempt)}${check('audit_requested','Client still requires an optional audit',c.audit_requested)}</fieldset><fieldset class="full"><legend>Screening and independence</legend>${field('sanctions_date','Screening date *',date(k.sanctions_date),'date','required')}${field('sanctions_result','Screening result and source *',k.sanctions_result||'','text','required maxlength="2000"')}${check('conflict_checked','Conflict / independence review completed',k.conflict_checked)}</fieldset><fieldset class="full"><legend>Client setup documents and KYC evidence</legend><p class="muted">Record each piece of evidence once. One record can cover several requirements, and it can be an uploaded Permanent File document, a physical document you sighted, or an online check.</p>${k.client_id?`<div class="actions">${button('kyc-evidence-new','+ Record evidence',cid)}${button('kyc-upload','Upload Permanent File document',cid)}</div>`:'<p class="info">Save the KYC profile first, then record its evidence.</p>'}<div id="kycEvidenceList" class="full">${evidenceList()}</div>${pending.length?`<p class="info full">Pending KYC change${pending.length===1?'':'s'} for review: ${esc(pending.map(v=>'v'+v.version_number+' '+v.changed_items.join(', ')).join('; '))}. A different Manager or Partner verifies the file again.</p>`:''}<p class="muted full">Company verification also requires at least one owner or controller record below.</p></fieldset>${area('notes','Review notes',k.notes||'')}${k.verified_by?area('change_reason','Reason for change (only needed if you change a verified file)',''):''}<p class="info full">Saving without changes keeps the current verification. A real change to a verified file is recorded as a dated KYC change and reopens review for those items only.</p>`;
  modal('Client KYC and evidence · '+c.company_name,form(body),f=>request({action:'compliance_save',...val(f),client_id:cid,revision:k.revision,is_pie:f.has('is_pie'),sme_audit_exempt:f.has('sme_audit_exempt'),audit_requested:f.has('audit_requested'),conflict_checked:f.has('conflict_checked')}));
  const f=$('#editForm');f.elements.entity_type.onchange=()=>{$('#kycEvidenceList').innerHTML=evidenceList();};
  $('#editorBody').insertAdjacentHTML('beforeend',`<h3>Beneficial owners / controllers</h3>${table(['Name','Ownership','Control basis',''],s().owners.filter(o=>o.client_id===cid).map(o=>[esc(o.full_name),o.ownership_percentage+'%',esc(o.control_basis),leader()?button('owner-pin-edit','Correct KRA PIN',o.owner_id):'']))}<div class="actions">${button('owner-new','+ Add owner',cid)}${k.client_id?button('kyc-verify',k.verified_by?'Re-verify KYC':'Verify KYC',cid):''}${partner()&&k.verified_by?button('edd','Approve enhanced review',cid):''}${button('contact-new','+ Add contact',cid)}${button('kyc-export','Download KYC package',cid)}</div>`);
  $('#editorBody').insertAdjacentHTML('beforeend',partiesSection({client:c,parties:(s().parties||[]).filter(p=>p.client_id===cid),everyParty:s().parties||[],status:(s().ownership_status||[]).find(x=>x.client_id===cid),group:(s().group_profiles||[]).find(x=>x.client_id===cid),clientName:id=>d().clients.find(x=>x.client_id===id)?.company_name||'another client',leader:leader(),table,button,shortDate}));
  $('#editorBody').insertAdjacentHTML('beforeend',licencesSection({client:c,licences:s().licences||[],summary:s().licence_summary||[],types:s().licence_types||[],leader:leader(),table,button,shortDate}));
 }
 function kycEvidenceNew(cid){const rules=s().kyc_rules||[],docs=d().documents.filter(x=>x.client_id===cid&&x.category==='Permanent File'&&x.is_locked!==false),verified=!!(s().compliance.find(x=>x.client_id===cid)||{}).verified_by;
  const body=`${select('document_type','Main requirement *',rules.map(r=>[r.rule_code,r.label]))}<fieldset class="full"><legend>Also covers (optional)</legend>${rules.map(r=>`<label><input type="checkbox" name="covered_items" value="${esc(r.rule_code)}"> ${esc(r.label)}</label>`).join('')}</fieldset>${select('evidence_form','Evidence form *',[['upload','Uploaded Permanent File document'],['physical','Physical copy kept on file'],['physical_returned','Original seen and returned'],['online','Online check']])}${field('evidence_date','Evidence date *',today(),'date','required')}${field('expires_on','Expiry date (if any)','','date')}<fieldset class="full" data-kyc-source="upload"><legend>If uploaded</legend>${select('document_id','Permanent File document',docs.map(x=>[x.document_id,[x.doc_ref,x.file_name].filter(Boolean).join(' · ')]),'',docs.length?'Choose a document…':'No Permanent File documents uploaded')}</fieldset><fieldset class="full" data-kyc-source="physical"><legend>If a physical copy is kept</legend>${field('document_reference','Document reference / number','','text','maxlength="200"')}${field('physical_location','Where the document is kept','','text','maxlength="200"')}${select('copy_type','Copy type',['Original','Certified copy'])}<p class="muted">You are recorded as the person who sighted it on the evidence date.</p></fieldset><fieldset class="full" data-kyc-source="physical_returned"><legend>If the original was returned</legend>${field('returned_on','Date returned to the client','','date')}<p class="muted">The evidence date is the date you sighted the original. The system records a return note.</p></fieldset><fieldset class="full" data-kyc-source="online"><legend>If online check</legend>${field('online_source','Online source (e.g. BRS, iTax)','','text','maxlength="200"')}${field('online_reference','Search / result reference','','text','maxlength="200"')}<p class="muted">You are recorded as the person who ran the check on the evidence date.</p></fieldset>${verified?area('change_reason','Reason for change *','',true):''}`;
  modal('Record KYC evidence',form(body,'Save evidence'),f=>request({action:'compliance_evidence_save',client_id:cid,...Object.fromEntries([...f].filter(([key])=>key!=='covered_items')),covered_items:f.getAll('covered_items')}),()=>compliance(cid));
  const formEl=$('#editForm'),source=formEl.elements.evidence_form;
  const sync=()=>{
   for(const group of formEl.querySelectorAll('[data-kyc-source]'))group.hidden=group.disabled=group.dataset.kycSource!==source.value;
  };
  source.addEventListener('change',sync);sync();
 }


 const ROLE_LABEL={PARTNER:'Partner',MANAGER:'Manager',SUPERVISOR:'Supervisor',ASSISTANT:'Assistant'};
 function teamHtml(pid,r,canEdit){
  const gaps=r.gaps||[];
  return `<div class="info full"><b>${gaps.length?`Missing: ${gaps.map(g=>ROLE_LABEL[g]).join(', ')}`:'Team complete'}</b><p class="muted">Any number of people can be on a project, but it needs at least one Assistant, Supervisor, Manager and Partner. The project chat is for the people listed here.</p></div>`
   +table(['Name','Staff number','Open tasks',''],(r.team||[]).map(m=>[esc(shortName(m))+(m.is_owner?' <small>(project owner)</small>':''),esc(numberOf(m)),esc(m.open_tasks),canEdit&&!m.is_owner?`<button type="button" data-suite="project-team-remove" data-id="${esc(pid)}" data-staff="${esc(m.staff_id)}">Remove</button>`:'']))
   +(canEdit?`<div class="actions full"><select id="teamPick" aria-label="Add a person"><option value="">Add a person…</option>${(r.candidates||[]).map(c=>`<option value="${esc(c.staff_id)}">${esc(nameAndNumber(c))}</option>`).join('')}</select><button type="button" data-suite="project-team-add" data-id="${esc(pid)}">Add to team</button></div>`:'');
 }
 async function projectTeam(pid){
  const r=await request({action:'project_team',project_id:pid}),canEdit=['PARTNER','MANAGER','SUPERVISOR'].includes(d().me.category_code);
  modal('Project team · '+projectName(pid),`<div id="teamBody">${teamHtml(pid,r,canEdit)}</div>`);
 }
 async function projectTeamChange(action,pid,b){
  try{
   const payload=action==='project-team-add'?{action:'project_team_add',project_id:pid,staff_id:$('#teamPick')?.value}:{action:'project_team_remove',project_id:pid,staff_id:b.dataset.staff};
   if(action==='project-team-add'&&!payload.staff_id){notice('Choose a person to add.',true);return;}
   await request(payload);const r=await request({action:'project_team',project_id:pid});
   $('#teamBody').innerHTML=teamHtml(pid,r,true);notice(action==='project-team-add'?'Added to the team.':'Removed from the team.');
  }catch(e){notice(e.message||'The team could not be changed.',true);}
 }
 let lastRefs=[];const refRevision=id=>lastRefs.find(x=>x.reference_id===id)?.revision;
 async function engagement(pid){const p=d().projects.find(x=>x.project_id===pid),r=await request({action:'engagement_read',project_id:pid}),sf=await request({action:'engagement_checklist',project_id:pid}),_r=(lastRefs=sf.references||[]),e=r.controls||s().engagements.find(x=>x.project_id===pid)||{},isAudit=p.service_code.startsWith('AUD-'),docs=d().documents.filter(x=>x.project_id===pid),letters=docs.filter(x=>x.category==='Signed Engagement Letters'&&/\.pdf$/i.test(x.file_name)),reviewers=d().candidates.filter(x=>x.firm_id===p.handling_firm_id&&['PARTNER','MANAGER'].includes(x.category_code));
  const nairobiToday=new Date(Date.now()+3*3600*1000).toISOString().slice(0,10);
  let letterRows=[];try{letterRows=(await request({action:'letter_ref_list',client_id:p.client_id})).rows||[];}catch{letterRows=[];}
  const pdfState={has_pdf:letters.length>0||!!e.signed_letter_id,verified:!!(e.signed_letter_id&&e.letter_verified_by),expires_on:e.letter_expires_on};
  const lStatus=letterStatus({records:letterRows,pdf:pdfState,today:nairobiToday,confirmedReference:r.physical_letter_reference||null}),lMode=defaultMode({records:letterRows,pdf:pdfState});
  const draft=p.status==='Draft',left=(r.checks||[]).filter(x=>!x.ok),blocked=draft&&(left.some(x=>/KYC|due diligence/i.test(x.label))||(left.some(x=>/engagement letter/i.test(x.label))&&!letters.length)),
   fix=x=>/project budget/i.test(x.label)?button('budget-open','Open budget',pid)+(p.service_code==='TAX-COMP'?' '+button('budget-waive','A return is due: start first',pid):''):/project team/i.test(x.label)?button('project-team','Open project team',pid):/due diligence/i.test(x.label)?(partner()?button('edd','Approve enhanced due diligence',p.client_id):' <small>Needs an Engagement Partner to approve.</small>'):/KYC/i.test(x.label)?button('compliance','Open client KYC',p.client_id):/engagement letter/i.test(x.label)?' <small>See Signed engagement letter below: attach the signed copy, or record the physical letter by reference.</small>':'',
   readiness=!draft?'':left.length?`<p class="missing full" id="engReadiness"><b>${left.length} thing${left.length===1?'':'s'} left before activation:</b> ${left.map(x=>esc(x.label)).join('; ')}.</p>`:'<p class="badge good full" id="engReadiness">Ready to activate. Pressing Activate project makes the project Active and creates its tasks. Evidence folders are made when a service is set up for a period, not by activation.</p>',
   checklist=`<div class="info full"><b>Activation checklist</b><ul>${(r.checks||[]).map(x=>`<li>${x.ok?'✓':'Missing:'} ${esc(x.label)}${x.ok?'':' '+fix(x)}</li>`).join('')}</ul><p>${isAudit?'Audit review controls apply.':'Tax uses preparer and Supervisor / Manager review. No independent audit EQR is required.'}</p></div>${readiness}<div id="engActivateError" class="error full" role="alert" hidden></div>`;
  modal('Review & activate · '+p.project_name,form(checklist+serviceFileSection({data:sf,partner:partner(),button})+letterPanelHtml({esc,status:lStatus,mode:lMode})+`<div id="letterAttachBox" style="display:${lMode==='attach'?'contents':'none'}">`+select('signed_letter_id','Signed engagement letter PDF',letters.map(x=>[x.document_id,x.file_name]),e.signed_letter_id)+field('letter_expires_on','Letter expiry (if applicable)',date(e.letter_expires_on),'date')+'</div>'+`<div class="actions full">${button('engagement-upload','Upload signed letter PDF',pid)}${button('compliance','Open client KYC',p.client_id)}${AUP_SERVICES.includes(p.service_code)?button('aup-open','Procedures, scope & report',pid):''}</div>`+select('stage','Work stage',isAudit?['Scoping','Proposal','Accepted','Planning','Fieldwork','Manager Review','EQR']:['Scoping','Proposal','Accepted','Planning','Fieldwork','Manager Review'],!isAudit&&e.stage==='EQR'?'Manager Review':e.stage||'Scoping')+(isAudit?check('eqr_required','Independent EQR required',e.eqr_required)+select('eqr_reviewer_id','Independent audit reviewer',reviewers.map(x=>[x.staff_id,x.full_name]),e.eqr_reviewer_id)+(partner()?select('eqr_document_id','Audit EQR clearance evidence',docs.filter(x=>['Current Year Audit','Final Reports'].includes(x.category)).map(x=>[x.document_id,x.file_name]),e.eqr_document_id):''):'')+area('notes','Review notes',e.notes||'')+(draft?`<input type="hidden" name="save_mode" value="activate"><p class="muted full">Activate project checks KYC and the signed letter together. If anything fails, nothing is saved and the reason is shown at the top of this form.</p><div class="actions full"><button type="button" id="engSaveDraft">Save draft controls only</button></div>`:''),draft?(blocked?'Activate project — finish the items above first':'Activate project'):'Save controls').replace(draft&&blocked?'<button type="submit" class="primary full">':'\u0000','<button type="submit" class="primary full" disabled>'),async f=>{const box=$('#engActivateError'),mode=f.get('save_mode');try{if(box)box.hidden=true;return await request({action:draft&&mode!=='draft'?'engagement_save_activate':'engagement_save',...val(f),project_id:pid,revision:e.revision,eqr_required:isAudit&&f.has('eqr_required'),...(!partner()&&isAudit?{eqr_document_id:e.eqr_document_id}: {})});}catch(err){const b=$('#engActivateError');if(b){b.textContent=err.message;b.hidden=false;b.scrollIntoView?.({block:'center'});}throw err;}finally{const h=$('#editForm')?.elements?.save_mode;if(h)h.value='activate';}},result=>{if(result?.project_status==='Active')modal('Project activated',`<div class="info"><p class="badge good">${esc(String(result.generated??0))} task(s) created.</p><p>${Number(result.generated||0)>0?'The project is Active and its tasks are on the project page.':'The project is Active. Activation created no tasks for this service.'} Evidence folders are made when a service is set up for a period, not by activation.</p>${(result.warnings||[]).map(w=>`<p class="muted">${esc(w)}</p>`).join('')}</div>`);else if(draft)notice('Draft controls saved. The project is still Draft.');},{pendingLabel:'Working…',pendingMessage:'Checking everything and saving. Please wait.',successMessage:'Saved.'});
  $('#engSaveDraft')?.addEventListener('click',()=>{const f=$('#editForm');f.elements.save_mode.value='draft';f.requestSubmit();});
  {
   const att=$('#letterModeAttach'),phy=$('#letterModePhysical'),box=$('#letterRefBox'),ab=$('#letterAttachBox');
   const setMode=m=>{if(!att||!phy)return;att.checked=m==='attach';phy.checked=m==='physical';if(box)box.hidden=m!=='physical';if(ab)ab.style.display=m==='attach'?'contents':'none';};
   att?.addEventListener('change',()=>setMode('attach'));phy?.addEventListener('change',()=>setMode('physical'));
   $('#letterRecord')?.addEventListener('click',async ev=>{
    const btn=ev.currentTarget,body={action:'letter_ref_add',client_id:p.client_id,reference:$('#letterRef').value,physical_location:$('#letterWhere').value,signed_on:$('#letterSigned').value,expires_on:$('#letterExpires').value};
    if(btn.dataset.replace)body.replace_record_id=btn.dataset.replace;
    btn.disabled=true;
    try{const out=await request(body);await engagement(pid);notice(out.message);}catch(err){btn.disabled=false;notice(err.message,true);}
   });
   $('#letterPanel')?.addEventListener('click',async ev=>{
    const b=ev.target.closest?.('[data-letter-act]');if(!b)return;
    if(b.dataset.letterAct==='confirm'){
     b.disabled=true;
     try{const out=await request({action:'letter_ref_confirm',record_ids:[b.dataset.record]});await engagement(pid);notice(out.confirmed?'Letter confirmed.':out.message,!out.confirmed);}catch(err){b.disabled=false;notice(err.message,true);}
    }else if(b.dataset.letterAct==='correct'){
     const rec=letterRows.find(x=>x.record_id===b.dataset.record);if(!rec)return;
     setMode('physical');$('#letterRef').value=rec.reference||'';$('#letterWhere').value=rec.physical_location||'';$('#letterSigned').value=rec.signed_on?String(rec.signed_on).slice(0,10):'';$('#letterExpires').value=rec.expires_on?String(rec.expires_on).slice(0,10):'';
     const rb=$('#letterRecord');if(rb){rb.dataset.replace=rec.record_id;rb.textContent='Save corrected reference';}
    }
   });
  }
  $('#editorBody').insertAdjacentHTML('beforeend',`<div class="actions">${p.status==='Draft'?'':badge(p.status)}${p.status==='Active'&&(partner()||!isAudit)?button('finalize','Finalize engagement',pid):''}</div>`);
 }
  // A rejected upload that staged no rows still blocks the period. This lists it with a one-step removal (the same removal as the Documents list; file, rows and history stay in Archived sources).
  const rejectedUploadsPanel=(list,c)=>{if(!list?.length||!['Draft','Returned'].includes(c.status))return '';return `<section class="info section-space"><h3>Rejected uploads holding no rows</h3><p>Every row of these uploads was rejected, so nothing was staged from them. They still count as rejected rows and block this period. Remove one if a corrected file replaced it. The file and its history stay in Archived sources.</p>${table(['File','Sheet','Rejected rows','Action'],list.map(x=>[esc(x.file_name),esc(x.sheet_name||x.dataset||''),String(x.rejected_count),button('tax-remove-rejected','Remove this upload',x.document_id)]))}</section>`;};
  async function taxOpen(id){
   const snapshot=d(),address=ctx.currentHash?.();
   const r=await request({action:'tax_read',case_id:id,source_page:taxPage}),c=r.case,annual=['Company','Individual','Partnership'].includes(c.kind),sa=r.source_application,kraReturn=c.kind==='Company'?'IT2C · Company income tax return':c.kind==='Partnership'?'IT2P · Partnership income tax return':c.kind==='Individual'?(r.profile?.residency==='Non-resident'?'ITNR · Individual non-resident return':'IT1 · Individual resident return'):c.kind==='VAT'?'VAT3 · VAT return':c.kind==='PAYE'?'PAYE return':`${c.kind} · applicable KRA workflow`;
   const saPanel=annual&&sa?`<section class="info section-space"><h3>Annual Source & Application of Funds</h3><p>Calculated from posted annual opening balances and journals. This supports the tax review and trial-balance check; it does not approve a tax claim or prove source completeness.</p><p><b>${sa.balanced?'Balanced to the annual trial balance':'Review required'}</b> · Sources ${money(sa.source_total)} · Applications ${money(sa.application_total)} · Difference ${money(sa.difference)} · Closing TB difference ${money(sa.trial_balance_difference)} · Opening TB difference ${money(sa.opening_trial_balance_difference)} · Tie-out ${money(sa.tie_out_difference)}</p>${table(['Side','Schedule line','KES'],[...sa.sources.map(x=>['Source',esc(x.label),money(x.amount)]),...sa.applications.map(x=>['Application',esc(x.label),money(x.amount)]),...(sa.memo||[]).map(x=>['Memo',esc(x.label),money(x.amount)]),['Control','Total sources',money(sa.source_total)],['Control','Total applications',money(sa.application_total)],['Control','Sources less applications',money(sa.difference)],['Control','Closing trial-balance difference',money(sa.trial_balance_difference)],['Control','Opening trial-balance difference',money(sa.opening_trial_balance_difference)],['Control','Source / application tie-out',money(sa.tie_out_difference)]])}<h4>Supporting documents checklist</h4>${table(['Document','ERP applicability','Status','Evidence'],(sa.requirements||[]).map(x=>[esc(x.label),x.required?'Required by ledger activity':'No matching ledger activity recorded',esc(x.status||'Check applicability'),esc(x.file_name||'')]))}<details><summary>Account-level trace</summary>${table(['Side / line','Code','Account','Opening KES','Closing KES','Debit movement','Credit movement','Schedule amount'],[...sa.sources,...sa.applications,...(sa.memo||[])].flatMap(x=>x.accounts.map(a=>[esc(x.section+' · '+x.label),esc(a.code),esc(a.name),money(a.opening),money(a.closing),money(a.movement_debit),money(a.movement_credit),money(a.amount)])))}</details><p class="muted">${esc(sa.basis)}</p></section>`:annual?'<section class="info section-space"><h3>Annual Source & Application of Funds</h3><p><b>Not ready</b> — set up the exact client financial-year ledger and post the opening balances and journals before calculating this schedule.</p></section>':'';
   const creditPanel=await credits.panel(c,r.credits_claimed);
   if(d()!==snapshot||ctx.currentHash?.()!==address)return;
   const sourceRows=r.source_page?r.rows:r.rows.slice(taxPage*25,(taxPage+1)*25);
   const sourceTotal=r.source_page?.total??r.rows.length;
   const hasNonEtims=r.source_page?.has_non_etims??r.rows.some(x=>x.dataset==='Non-eTIMS');
   const moreRows=r.source_page?.has_more??(taxPage+1)*25<sourceTotal;
   const canPick=x=>['Draft','Returned'].includes(c.status)&&editor()&&!x.is_split_parent&&x.dataset!=='POS';
   if(reviewCase!==id){reviewCase=id;reviewTab='summary';}
   const panels={
    summary:`${etimsAddback(r.result,r.unsupported)}<p><b>Suggested KRA return:</b> ${esc(kraReturn)}. Confirm the official version for this tax period.</p>${sourceChecklistPanel(r.source_checklist,{esc})}${rejectedUploadsPanel(r.rejected_uploads,c)}${openItemsPanel({items:r.open_items,c,partner:partner(),esc,money,shortDate,button})}<div class="info"><b>Next step:</b> ${r.result.testing_only||c.result.testing_only?'Testing data only — do not file.':c.status==='Filed'?'ERP filing status is recorded. Confirm the KRA acknowledgment and PRN are saved in the linked task.':c.status==='Locked'?'Manager-reviewed pack. Complete the current KRA return separately, validate it, then save its acknowledgment and PRN in the linked task.':'Complete the preparation and independent review before filing.'} The ERP download is a working pack, not an official KRA return or receipt.</div><div class="actions">${['Draft','Returned'].includes(c.status)&&(c.prepared_by===d().me.staff_id||annualKind(c)&&!c.amendment_no&&d().me.category_code!=='INTERN')?button('tax-edit','Edit computation',id):''}${['Draft','Returned'].includes(c.status)&&c.prepared_by===d().me.staff_id?button('tax-submit','Submit for review',id):''}${annualKind(c)?`<button type="button" data-before-filing="${esc(c.project_id)}|${esc(String(c.ends_on).slice(0,10))}">Before filing: the nine checks</button>`:''}${c.status==='Submitted'&&editor()&&c.prepared_by!==d().me.staff_id?button('tax-approve',leader()?'Review / lock':'Review / return',id):''}${c.status==='Submitted'&&r.self_approval_available&&!(c.kind==='VAT'&&(r.result?.apportionment?.has_exempt||r.result?.apportionment?.mixed_rows||Number(r.result?.apportionment?.exempt_input||0)||String(r.result?.apportionment?.method||'').startsWith('Recorded')))?button('tax-approve','Lock as Partner self-approval',id):''}${c.status==='Locked'&&editor()?button('tax-workflow','Open task filing workflow',id):''}${button('tax-finding','+ Add finding',id)}${(()=>{const cid=d().projects.find(x=>x.project_id===c.project_id)?.client_id;return cid?button('internal-code','Internal Code',cid):'';})()}${button('tax-export','Download filing pack',id)}${c.kind==='VAT'?button('tax-vat3','Download VAT working paper',id):''}${c.kind==='TOT'&&['Locked','Filed'].includes(c.status)?button('tax-tot3','Download TOT3 workings',id):''}</div>${r.issues.length?`<div class="info"><b>Not ready — resolve these inputs and controls before treating any amount as tax due</b><ul>${r.issues.map(i=>`<li>${esc(i)}</li>`).join('')}</ul></div>`:'<p class="badge good">Control checks complete</p>'}`,
    position:`<h3>Calculated position</h3>${r.issues.length?'<p class="info"><b>Not ready</b> — required source inputs, posted ledger balances or review controls are incomplete. No tax due should be inferred from a zero or partial preview.</p>':table(['Metric','Value'],Object.entries(c.status==='Locked'||c.status==='Filed'?c.result:r.result).filter(([k,v])=>!Array.isArray(v)&&(v===null||typeof v!=='object')).map(([k,v])=>[esc(k.replaceAll('_',' ')),typeof v==='number'?money(v):esc(v)]))}${r.issues.length?'':movementPanel({kind:c.kind,movement:(c.status==='Locked'||c.status==='Filed'?c.result:r.result)?.credit_movement,esc,money,table})}${pendingNote({kind:c.kind,pending:r.pending_credit,esc,money})}${apportionmentPanel((c.status==='Locked'||c.status==='Filed'?c.result:r.result)?.apportionment)}${!r.issues.length&&r.result.employees?table(['Employee','Taxable','PAYE','Source PAYE','Difference'],r.result.employees.map(e=>[esc(e.name),money(e.taxable),money(e.paye),money(e.source_paye),money(e.variance)])):''}<h3 class="section-space">Applicable client / tax rules</h3><p>${r.profile?esc(r.profile.entity_type+' · '+r.profile.residency+' · '+r.profile.regime):'Client tax profile needs verification.'}</p>${table(['Rule','Dates','Parameters'],(r.applied_rates||[]).map(x=>[esc(x.rate_key),`${shortDate(x.effective_from)} – ${shortDate(x.effective_to)}`,esc(JSON.stringify(x.parameters))]))}`,
    schedules:`${saPanel}${creditPanel}${snapshotsView({snapshots:r.snapshots,staffName})}`,
    rows:`<h3>Source-row review (${sourceTotal})</h3>${leader()&&hasNonEtims?`<p>${button('tax-legal-bases','Non-eTIMS legal bases',id)}</p>`:''}${sourceRows.length?table(['','Dataset / row','Invoice date / client VAT month','Reference / description','VAT','Decision','Action'],sourceRows.map(x=>[canPick(x)?`<input type="checkbox" data-tax-pick="${esc(x.row_id)}" aria-label="Select source row ${esc(x.source_row)}">`:'',`${esc(x.dataset)} · ${x.source_row}`,`${shortDate(x.normalized.date)}<small>Client VAT month ${shortDate(x.normalized.return_month||x.normalized.date)}</small>`,`${esc(x.normalized.invoice||x.normalized.reference||'')}<small>${esc(x.normalized.description||x.normalized.party||'')}</small>`,money(x.normalized.vat),esc(x.decision||'Unreviewed')+(x.source_revision!==x.revision?'<small>Review required</small>':'')+(x.prior_period_credit?(x.credit_check_current?'<small>Prior-period credit · Supervisor check recorded</small>':'<small>Prior-period credit · Supervisor check needed</small>'):''),['Draft','Returned'].includes(c.status)&&editor()?button('tax-row','Review',x.row_id):''])):'<p class="muted">No source rows are staged for this period.</p>'}${rowBarHtml(sourceRows.filter(canPick).length,button('tax-bulk','Confirm decision',id,'id="taxConfirmDecision" disabled'))}<div class="actions">${taxPage>0?button('tax-prev','Previous rows',id):''}${moreRows?button('tax-next','Next rows',id):''}</div><p class="muted">Page ${taxPage+1}. All rows are included in control totals and export.</p>`,
    findings:`<h3>Findings</h3>${table(['Finding','Status','Action'],r.findings.map(f=>[esc(f.summary),badge(f.status),f.status==='Open'&&editor()?button('finding-resolve','Resolve',f.finding_id):esc(f.resolution||'')]))}`
   };
   modal(`${c.kind} review · ${projectName(c.project_id)}`,`${r.result.testing_only||c.result.testing_only?'<p class="info"><b>TESTING — NOT FOR FILING</b><br>This calculation uses provisional testing rates.</p>':''}${c.amendment_no?`<p class="info"><b>Amendment ${c.amendment_no}</b> of the filed return. Reason: ${esc(c.amendment_reason||'')}</p>`:''}<p>${shortDate(c.starts_on)} – ${shortDate(c.ends_on)} · ${badge(c.status)}${r.self_approval?` <span class="badge warn">Partner self-approval</span><small>Locked by ${esc(r.self_approval.partner_name||'')} without an independent reviewer. Reason: ${esc(r.self_approval.reason||'')}</small>`:''}</p>${reviewTabsHtml({panels,counts:{rows:sourceTotal,findings:r.findings.filter(f=>f.status==='Open').length},active:reviewTab,esc})}`,null,null,{onBack:()=>taxList({kind:'project',id:c.project_id})});
  bindReviewTabs($('#editorBody'),tab=>{reviewTab=tab;});
  $('#editorBody')._tax=r;
  const all=$('#taxPickAll');
  if(all){
   const picks=[...document.querySelectorAll('[data-tax-pick]')];
   const update=()=>{
    const count=picks.filter(input=>input.checked).length;
    all.checked=count>0&&count===picks.length;
    all.indeterminate=count>0&&count<picks.length;
    $('#taxPickCount').textContent=count+' selected';
    $('#taxConfirmDecision').disabled=count===0;
   };
   all.onchange=()=>{picks.forEach(input=>{input.checked=all.checked;});update();};
   picks.forEach(input=>{input.onchange=update;});
  }
 }
 // Input VAT apportionment (VAT Act s.17(6)) on the VAT case: B / C from the period's sales and how much input VAT was claimed.
 const pct=v=>v==null||v===''?'Not available':(Math.round(Number(v)*1000000)/10000)+'%';
 function apportionmentPanel(A){
  if(!A||(!A.has_exempt&&!A.mixed_rows&&!Number(A.exempt_input)))return '';
  return `<section class="info section-space"><h3>Input VAT apportionment · section 17(6)</h3><p>Purchases used for both taxable and exempt supplies claim input VAT at the ratio of taxable supplies (16%, 8% and zero-rated) to all supplies in the period. Supplies outside the scope of VAT are left out.</p>${table(['Line','Value'],[
   ['Taxable supplies (B)',money(A.taxable_supplies)],['Exempt supplies',money(A.exempt_supplies)],['Total supplies (C)',money(A.total_supplies)],['B / C',esc(pct(A.ratio))],['Ratio applied',esc(pct(A.ratio_applied))],['How the ratio was set',esc(A.method||'')],['Statutory period rule',esc(A.de_minimis||'')],
   ['Input VAT, taxable use only',money(A.taxable_input)],['Input VAT, exempt use only (not claimed)',money(A.exempt_input)],['Input VAT, both uses (A)',money(A.mixed_input)],['Claimed on both uses',money(A.mixed_claimed)],['Not claimed on both uses',money(A.mixed_not_claimed)],['Purchase rows apportioned',esc(String(A.mixed_rows??0))]])}${A.template_projection?table(['Optional external VAT3 comparison','Reference / estimate'],[
   ['O line 16 · directly exempt',money(A.template_projection.line16_exempt)],['O line 17 · common input',money(A.template_projection.line17_common)],
   ['O line 18 · common disallowance estimate',A.template_projection.line18_estimated==null?'Review required':money(A.template_projection.line18_estimated)],
   ['O line 19 · deductible input estimate',A.template_projection.line19_estimated==null?'Review required':money(A.template_projection.line19_estimated)],
   ['Aggregate less ledger estimate',A.template_projection.estimated_difference==null?'Review required':money(A.template_projection.estimated_difference)],
   ['Optional external worksheet',esc(A.template_review?.version||'Not provided')],['Method',esc(A.template_review?.method||'Not recorded')],
   ['Actual O line 19',esc(A.template_review?.line19??'Not recorded')],['Final payable / carry forward',esc(A.template_review?A.template_review.payable+' / '+A.template_review.carry_forward:'Not recorded')]]):''}<p><b>Review:</b> an assigned Manager or Partner independent of the preparer must approve this apportionment. Internal calculation and accounting can proceed while the external VAT3 comparison is pending. No official KRA upload is generated.</p></section>`;
 }
 const USED_FOR_BLANK='Not confirmed · counts as taxable',USED_FOR_OPTIONS=[['Taxable','Taxable supplies only · full claim'],['Exempt','Exempt supplies only · no claim'],['Mixed','Both taxable and exempt · apportion']];
 const annualKind=c=>['Company','Individual','Partnership'].includes(c.kind);
 const etimsAddback=(result,unsupported)=>!result?.etims_addback?'':`<div class="page-alert wait" role="status"><p><b>${money(result.etims_addback.total)} added back: ${result.etims_addback.lines} expense line${result.etims_addback.lines===1?'':'s'} with no eTIMS support.</b> The return is not held. A line leaves this list when its eTIMS invoice or an approved ground is recorded.${result.etims_addback.unsold?` ${money(result.etims_addback.unsold)} of stock still held was taken out with a Manager's approval.`:result.etims_addback.stock_total?` ${money(result.etims_addback.stock_total)} of it is stock: check that stock still held at the year end is not added back twice.`:''}</p>${unsupported?.lines?.length?`<details><summary>Show the lines</summary><ul>${unsupported.lines.slice(0,100).map(l=>`<li>${esc(l.date)} ${esc(l.party)} ${esc(l.invoice)}: ${money(l.amount)}. ${esc(l.reason)}</li>`).join('')}</ul></details>`:''}</div>`;
 function taxEdit(id,r){const c=r.case,p=c.inputs||{},statutoryMatch=String(p.adjustment_basis||'').match(/^VAT statutory review: (NONE|STOCK17A|AGENCY|BOTH)(?:\r?\n|$)/),statutoryEvidence=(statutoryMatch?String(p.adjustment_basis||'').slice(statutoryMatch[0].length):String(p.adjustment_basis||'')).split(/\r?\n/).filter(l=>!l.startsWith('VAT3 reconciliation: ')).join('\n').trim(),vat3Review=r.result?.apportionment?.template_review||{},statutoryRequired=c.kind==='VAT'&&String(c.ends_on||'').slice(0,10)>='2026-07-01',num=(key,label,def=0)=>field(key,label,p[key]??def,'number','step="0.01"'),docs=d().documents.filter(x=>x.project_id===c.project_id).map(x=>[x.document_id,x.file_name]),sa=r.source_application,requirement=key=>(sa?.requirements||[]).find(x=>x.key===key),supportLabel=['Company','Individual','Partnership'].includes(c.kind)?'Annual schedules and source evidence *':'Supporting workbook / evidence';
  let body=`<p class="info full">Rules are selected from the verified client tax profile and this period's approved schedules. Preview explains missing rules and computes the result without saving. Locked periods retain the approved snapshot.</p>`+select('source_document_id',supportLabel,docs,c.source_document_id);
  if(c.kind==='VAT')body+=carryFields({kind:c.kind,carry:r.credit_carry,inputs:p,esc,money,field,area,check,num})+num('withholding_credit','Certified withholding VAT credit')+num('reverse_charge','Applicable reverse-charge output VAT')+num('adjustments','Signed tax adjustments · include approved section 17A reversal once')+area('adjustment_basis','Adjustment / certificate evidence',statutoryEvidence)+(statutoryRequired?select('vat_statutory_review','Finance Act 2026 statutory review *',[['','Not yet assessed'],['NONE','No qualifying security-agency supplies or section 17A stock adjustment'],['STOCK17A','Section 17A adjustment only — linked reviewed stock schedule'],['AGENCY','Qualifying security-agency supplies — Tax Lead review required'],['BOTH','Both apply — Tax Lead review required']],statutoryMatch?.[1]||'')+`<p class="info full">If previously taxable stock remains unsold when it becomes exempt, link its reviewed schedule above, include the positive section 17A reversal once in signed adjustments and explain the original claim and exemption date. Qualifying security-agency supplies need a separate statutory review before submission.</p>`:'')+field('apportionment_ratio','Apportionment ratio % · only when the period has no sales',p.apportionment_ratio??'','number','min="0" max="100" step="0.01"')+area('apportionment_basis','Basis of that ratio (for example the last period with sales)',p.apportionment_basis||'')+area('bank_reconciliation','Bank reconciliation and resolved differences',p.bank_reconciliation||'')+area('rejection_resolution','Rejected rows reconciliation / corrective import references',p.rejection_resolution||'')+`<details class="full" ${vat3Review.version?'open':''}><summary>Optional external VAT3 comparison</summary><p>Nexus reconciles KRA-sourced data and accounting records. Official return validation and filing take place separately using KRA iTax and its official workbook where required, not in Nexus. Leave these fields blank if no external comparison is recorded. If supplied, the reviewed figures must agree exactly and must not apply apportionment twice.</p><div class="form-grid">${field('vat3_version','Actual VAT3 template version',vat3Review.version||'')}${select('vat3_method','Method',[['','Not recorded'],['O_FIELDS','Full eligible input + O lines 16/17'],['INVOICE_CLAIMS','Reduced invoice claims + O lines 16/17 zero']],vat3Review.method||'')}${select('vat3_document_id','Linked external worksheet · this project (optional)',docs,vat3Review.document_id)}${[['line16','Actual O line 16 · direct exempt'],['line17','Actual O line 17 · common input'],['line19','Actual O line 19 · deductible input'],['payable','Actual final VAT payable'],['carry_forward','Actual credit carried forward']].map(([k,l])=>field('vat3_'+k,l,vat3Review[k]??'','number','step="0.01"')).join('')}</div></details>`;
  else if(['PAYE','NSSF','SHIF'].includes(c.kind))body+=`<div class="full"><p>Monthly employee bases. NSSF caps, SHIF minimum, housing levy, pension limits and resident personal relief are calculated from the applicable rules. Special exemptions and contracted-out schemes require a separately reviewed schedule.</p><div id="employeeRows">${(p.employees||[{}]).map(employeeInputs).join('')}</div>${button('add-employee','+ Add employee')}</div>`;
  else if(['Company','Individual','Partnership'].includes(c.kind)){const profit=r.result?.accounting_profit??c.result?.accounting_profit;body+=select('annual_bank_review_document_id','Bank statements and completed annual bank review *',docs,p.annual_bank_review_document_id)+`<details class="full"><summary>Loan, expense and stock evidence</summary><p>Use files already uploaded to this project. Link the source for each applicable item. If the posted TB shows no activity, confirm that the client has no related activity outside the ERP.</p>${select('loan_statements_document_id','Loan / overdraft statement',docs,p.loan_statements_document_id)}${requirement('loan_statements')?.required?'':check('loan_statements_not_applicable_confirmed','I checked the client records and no loan or overdraft activity is omitted',p.loan_statements_not_applicable_confirmed)}${requirement('other_expenses')?.required?'':check('other_expenses_not_applicable_confirmed','I checked the client records and no other expense activity is omitted',p.other_expenses_not_applicable_confirmed)}${select('other_expenses_document_id','Other expense invoices / ledger support',docs,p.other_expenses_document_id)}${select('stock_movement_document_id','Stock movement report',docs,p.stock_movement_document_id)}${requirement('stock_movement')?.required?'':check('stock_movement_not_applicable_confirmed','I checked the client records and no stock is held or moved outside the ERP',p.stock_movement_not_applicable_confirmed)}</details><p class="info full"><b>Accounting profit / loss:</b> ${profit===undefined||profit===null?'Calculated after the annual ledger is ready':money(profit)}. This value comes from posted ERP accounts; staff cannot type over it.</p>${sa?`<p class="full ${sa.balanced?'badge good':'missing'}">Source & Application: ${sa.balanced?'balanced':'review required'} · Sources ${money(sa.source_total)} · Applications ${money(sa.application_total)} · Difference ${money(sa.difference)} · Closing TB ${money(sa.trial_balance_difference)} · Opening TB ${money(sa.opening_trial_balance_difference)}</p>`:'<p class="full muted">The Source & Application schedule will appear after the exact financial-year ledger is set up.</p>'}`+num('addbacks','Supported tax add-backs')+num('deductions','Supported deductions / capital allowances')+num('losses','Available losses utilised')+carryFields({kind:c.kind,carry:r.credit_carry,inputs:p,esc,money,field,area,check,num})+area('tax_adjustment_basis','Evidence for tax adjustments, losses, reliefs or credits',p.tax_adjustment_basis||'')+(c.kind==='Partnership'?`<div class="full" id="partnerRows">${(p.partners||[{}]).map(partnerInputs).join('')}</div>${button('add-partner','+ Add partner')}`:(c.kind==='Individual'?num('other_reliefs','Other supported reliefs (personal relief is automatic)'):'')+num('credits','Certified credits / instalment payments of this year'));}
  else {if(c.kind==='TOT')body+=`<p class="info full">TOT is final on covered gross sales and expenses are not deducted. For the simplified record, enter the total from the daily sales register and attach the daily sales and purchase registers; transaction-by-transaction bookkeeping is not required here. eTIMS invoicing is a separate compliance requirement. A qualifying TOT taxpayer can also have VAT; the profile checks the KES 5 million taxable-supplies threshold separately.</p>`+field('gross_receipts','Covered gross-sales total from daily register · KES',p.gross_receipts??'','number','min="0" step="0.01" required')+select('daily_sales_register_document_id','Daily gross-sales register · this project',docs,p.daily_sales_register_document_id)+select('daily_purchases_register_document_id','Daily purchases register · this project',docs,p.daily_purchases_register_document_id)+check('no_sales_for_period','No sales in this period',p.no_sales_for_period)+check('no_purchases_for_period','No purchases in this period',p.no_purchases_for_period);else if(c.kind==='MRI')body+=num('gross_receipts','Qualifying residential rent received for the month');if(c.kind==='SEPT')body+=num('gross_receipts','Gross turnover from digital services to users in Kenya for the month');if(c.kind==='CGT')body+=num('proceeds','Transfer proceeds')+num('acquisition_cost','Allowable acquisition cost')+num('improvement_cost','Allowable improvement cost')+num('transfer_cost','Allowable transfer costs');if(c.kind==='WHT')body+=check('use_schedule','Use the withholding schedule for this month (recommended). Every line and category recorded on the purchases screen and the schedule is included, so the fields below can stay empty.',!!p.use_schedule)+select('payment_code','Payee / payment category',s().rates.filter(x=>x.tax_type==='Withholding tax'&&['Approved','Testing'].includes(x.status)&&!/^QA/i.test(x.rate_key)&&!x.is_test).map(x=>[x.rate_key,x.label+' · '+x.parameters.rate+'%']),p.payment_code)+num('taxable_payment','Payment subject to withholding');if(['Fringe benefit','Deemed interest'].includes(c.kind))body+=num('loan_balance','Supported monthly loan balance')+(c.kind==='Fringe benefit'?num('actual_interest_rate','Actual annual interest %'):'<p>Deemed-interest schedule is for qualifying interest-free loans.</p>');if(c.kind==='Housing levy')body+=num('gross_pay','Payroll gross salary base');if(c.kind==='NITA')body+=num('headcount','Eligible employee headcount');body+=num('credits','Certified credits / prior payments')+field('evidence_reference','Eligibility, source and payment evidence',p.evidence_reference||'')+check('eligibility_confirmed','I checked regime conditions, payee residence, thresholds and exclusions',p.eligibility_confirmed);}
  body+=check('return_tied',c.kind==='VAT'?'Reviewed VAT computation agrees to KRA source data and internal supporting schedules':'Draft return agrees to the computation and supporting schedules',p.return_tied)+`<div class="full">${button('tax-preview','Preview calculation',id)}<div id="calculationPreview" role="status"></div></div>`;
  const payload=f=>{const inputs=val(f);if(c.kind==='VAT'){const review=statutoryRequired?String(f.get('vat_statutory_review')||''):'',vat3=Object.fromEntries(['version','method','document_id','line16','line17','line19','payable','carry_forward'].map(key=>[key,String(f.get('vat3_'+key)||'').trim()]));inputs.adjustment_basis=(review?'VAT statutory review: '+review+'\n':'')+(Object.values(vat3).some(Boolean)?'VAT3 reconciliation: '+JSON.stringify(vat3)+'\n':'')+String(f.get('adjustment_basis')||'');delete inputs.vat_statutory_review;for(const key of Object.keys(vat3))delete inputs['vat3_'+key];}inputs.return_tied=f.has('return_tied');inputs.eligibility_confirmed=f.has('eligibility_confirmed');inputs.credit_carry_excluded=f.has('credit_carry_excluded');if(c.kind==='WHT')inputs.use_schedule=f.has('use_schedule');for(const key of ['loan_statements_not_applicable_confirmed','other_expenses_not_applicable_confirmed','stock_movement_not_applicable_confirmed','no_sales_for_period','no_purchases_for_period'])inputs[key]=f.has(key);if(['PAYE','NSSF','SHIF'].includes(c.kind))inputs.employees=[...document.querySelectorAll('[data-employee]')].map(row=>Object.fromEntries([...row.querySelectorAll('[data-value]')].map(i=>[i.dataset.value,i.type==='checkbox'?i.checked:i.value])));if(c.kind==='Partnership')inputs.partners=[...document.querySelectorAll('[data-partner]')].map(row=>({name:row.querySelector('[data-name]').value,share:Number(row.querySelector('[data-share]').value)}));return {case_id:id,revision:c.revision,inputs,source_document_id:f.get('source_document_id')};};
  modal('Prepare '+c.kind,form(body),f=>request({action:'tax_save',...payload(f)}));const f=$('#editForm');if(f.elements.source_document_id&&c.kind!=='VAT')f.elements.source_document_id.required=true;if(f.elements.annual_bank_review_document_id)f.elements.annual_bank_review_document_id.required=true;if(requirement('loan_statements')?.required)f.elements.loan_statements_document_id.required=true;if(requirement('other_expenses')?.required)f.elements.other_expenses_document_id.required=true;if(requirement('stock_movement')?.required)f.elements.stock_movement_document_id.required=true;$('#editorBody')._previewPayload=()=>payload(new FormData(f));
 }
 const employeeInputs=(e={})=>`<fieldset data-employee class="full"><legend>Employee</legend><div class="form-grid">${[['name','Employee name','text'],['gross','Cash gross salary KES','number'],['taxable_benefits','Taxable benefits KES','number'],['other_pension','Other registered pension contribution','number'],['mortgage_interest','Qualifying mortgage interest','number'],['postretirement_medical','Registered post-retirement medical contribution','number'],['insurance_premium','Qualifying insurance premium','number'],['approved_exemption','Approved exemption amount','number'],['source_paye','P10 PAYE','number'],['evidence_reference','Relief / exemption evidence','text']].map(([k,l,t])=>`<label>${l}<input data-value="${k}" type="${t}" value="${esc(e[k]??(t==='number'?0:''))}" ${t==='number'?'min="0" step="0.01" required':k==='name'?'required':''}></label>`).join('')}<label><input data-value="resident" type="checkbox" ${e.resident!==false?'checked':''}>Resident personal relief applies</label><details class="full"><summary>Different statutory contribution bases</summary><p>Leave blank to use cash gross salary. Explain any different base.</p>${[['pensionable_pay','NSSF pensionable pay'],['shif_base','SHIF gross base'],['housing_levy_base','Housing levy gross base']].map(([k,l])=>`<label>${l}<input data-value="${k}" type="number" min="0" step="0.01" value="${e[k]??''}"></label>`).join('')}<label>Basis explanation<input data-value="base_reason" value="${esc(e.base_reason||'')}"></label></details></div></fieldset>`;
 const partnerInputs=(e={})=>`<div data-partner class="filters"><label>Partner name<input data-name value="${esc(e.name||'')}" required></label><label>Profit share %<input data-share type="number" min="0" max="100" step="0.0001" value="${e.share??100}" required></label></div>`;
 async function act(action,id,b){
  if(action==='invoice-register-page'||action==='invoice-register-retry'){
   const state=invoiceRegisterState();
   if(action==='invoice-register-page'){const page=Number(id);if(!Number.isInteger(page)||page<0||page>10000)return;state.page=page;}
   keepPlace(state);invalidateInvoicePage();ctx.render();return;
  }
  if(action.startsWith('list-')){
   const state=invoiceRegisterState(),store=change=>{invoiceRegister={...state,prefs:saveListPrefs(globalThis.localStorage,d().me.staff_id,state.register,change)};};
   if(action==='list-view')filterList({view:id});
   if(action==='list-clear')reloadList({page:0,query:'',filters:{...listDefaults(),size:state.filters.size}});
   if(action==='list-save')modal('Save this view',form(field('name','Name of the view *','','text','required maxlength="60"')+'<p class="info full">The view keeps your filters and order on this device. Search words are not kept. Saving with a name you already use replaces that view.</p>'+(state.prefs.saved.length?select('remove','Remove a saved view',[['','Keep them all'],...state.prefs.saved.map(x=>[x.name,x.name])],''):''),'Save view'),
    async f=>{const name=String(f.get('name')||'').trim(),gone=String(f.get('remove')||'');if(!name)throw Error('Give the view a name.');store({saved:[...state.prefs.saved.filter(x=>x.name!==name&&x.name!==gone),{name,filters:state.filters}]});return {ok:true};},()=>ctx.render(),{refreshWorkspace:false});
   if(action==='list-export'){const file=await ctx.exportFinanceList({query:state.query,firmId:state.firm,register:state.register,scope:state.scope,filters:listRequest(state.filters,today())});savePdf(file);notice(`${file.rows} row${file.rows===1?'':'s'} in ${file.file_name}.`);}
   return;
  }
  if(action==='tax-deadline-page'){
   const page=Number(id);if(Number.isInteger(page)&&page>=0&&page<=10000){taxDuePage=page;await paintTaxDeadlinePage();}
   return;
  }
  if(['tax-case-page-show','tax-case-page','tax-case-page-retry'].includes(action)){
   const state=taxCaseState();state.open=true;
   if(action==='tax-case-page'){const page=Number(id);if(!Number.isInteger(page)||page<0||page>10000)return;state.page=page;}
   invalidateTaxCasePage();await paintTaxCasePage();return;
  }
  if(action==='prior-invoice-page-open'){await openPriorInvoicePageRecord(id);return;}
  if(action==='finance-payment-tab'){if(Object.hasOwn(paymentTabs,id)){paymentTab=id;ctx.render();}return;}
  if((action==='credit-open'||action==='payment-open')&&ctx.openRecordLink){
   await ctx.openRecordLink(action==='credit-open'?'creditnote':'receipt',id);return;
  }
  const pagedFinance=ctx.readExactFinanceRecord&&Array.isArray(d().workspace_sections);
  const exactKind=pagedFinance&&Object.hasOwn(financeRecordActions,action)?financeRecordActions[action]:null;
  let recipients;
  if(exactKind){
   const includeContacts=/-(?:email|whatsapp)$/.test(action);
   const result=await ctx.readExactFinanceRecord(exactKind,id,{includeContacts});
   adoptFinanceRecord(exactKind,result.record,result.related);
   if(includeContacts)recipients=result.related?.contacts||[];
  }
  if(action==='hr-register'){
   if(Object.hasOwn(peopleTabs[timeTab],id)){peopleTab=id;ctx.render();}
   return;
  }
  if(action==='people-retry'){invalidatePeoplePage();ctx.render();return;}
  if(action==='communications-retry'){invalidateCommunicationPage();ctx.render();return;}
  const pagedCommunication=Boolean(id&&action.startsWith('communication-')&&communicationRecord(id));
  if((action==='communication-new'||action==='letter-new'||action==='communication-edit'&&pagedCommunication)&&ctx.ensureWorkspaceSection)await ctx.ensureWorkspaceSection('contact_register');
  const registerGroup=exactKind||(pagedFinance&&standaloneFinanceActions.has(action))||pagedCommunication||(action==='invoice-view'&&ctx.openRecordLink)||action==='tax-amend'||['communication-new','letter-new'].includes(action)||($('[data-people-page]')&&/^(leave-|attendance-|credential-|clock-)/.test(action))?null:sectionForSuiteAction(action);
  if(registerGroup&&ctx.ensureWorkspaceSection)await ctx.ensureWorkspaceSection(registerGroup,{persistForView:true});
  if(ctx.ensureWorkspaceSection&&registerGroup==='kyc_detail_register')await Promise.all(['client_status_register','document_register'].map(section=>ctx.ensureWorkspaceSection(section,{persistForView:true})));
  if(ctx.ensureWorkspaceSection&&(registerGroup==='communications_registers'||/^share-/.test(String(action))))await ctx.ensureWorkspaceSection('contact_register',{persistForView:true});
  if(await taxConfig.handle(action,id))return;
  if(await aup.handle(action,id))return;
  if(action==='kra-settings-page'){await kra.openSettings(()=>{$('#editor').close();},{backLabel:'Return to Settings'});return;}
  if(action==='kra-open'&&await ctx.openKraPage?.())return;
  if(await kra.handle(action,id))return;
  if(await docReview.handle(action,id))return;
  if(await clientSupport.handle(action,id))return;
  if(await incoming.handle(action,id))return;
  if(await forensic.handle(action,id))return;
  if(await complianceUi.handle(action,id))return;
  if(await deadlines.handle(action,id))return;
  if(await starterConfirm.handle(action,id))return;
  if(await routingMap.handle(action,id))return;
  if(await templateLibrary.handle(action,id))return;
  if(await exportProfiles.handle(action,id))return;
  if(action==='client-inbox-open'){
   if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(d().me.category_code))throw Error('Client Inbox is not available to this account.');
   ctx.openClientInbox?.();return true;
  }
  if(action==='social-apps'){
   if(!partner())throw Error('Only a Partner can manage Apps & Channels.');
   ctx.openAppsChannels?.();return true;
  }
  if(!suiteAllowed(action))throw Error('This action is unavailable to your account.');
  if(await eligibility.handle(action,id))return;
  if(await tools.handle(action,id))return;
  if(await rollover.handle(action,id))return;
  if(await taxRoles.handle(action,id))return;
  if(await dueBacklog.handle(action,id))return;
  if(await resources.handle(action))return;
  if(await internalCodes.handle(action,id))return;
  if(await taxPlan.handle(action,id))return;
  if(await credits.handle(action,id))return;
  if(await accounts.handle(action,id,b))return;
  if(await office.handle(action,id,b))return;
  if(await paymentRefs.handle(action,id))return;
  if(await frame.handle(action,id))return;if(await myApprovals.handle(action,id)){if(action==='ap-approve-selected'&&myApprovals.approved()){settingsHub.refresh();ctx.render();}return;}if(await ownerMatrix.handle(action,id))return;if(await readiness.handle(action,id))return;if(await officeHours.handle(action,id))return;if(await stmtReview.handle(action,id))return;if(action==='settings-tab'){setSettingsTab(id);ctx.render();return;}if(action==='settings-item'){setSettingsTab(tabForCard(id),id);ctx.render();return;}if(action==='settings-elsewhere'){const x=ELSEWHERE[Number(id)];if(x)await openSection(x.go,x);return;}if(action==='finance-tab'){financeTab=id;paymentTab='Receipts';ctx.render();return;}if(action==='comms-tab'){commsTab=id;ctx.render();return;}if(action==='hr-tab'&&Object.hasOwn(peopleTabs,id)){timeTab=id;peopleTab='';ctx.render();return;}
  if(action==='remove-invoice-line'){invoiceForm.removeLine(b.closest('[data-invoice-line]'));return;}
  if(action==='add-unbilled-costs'){
   const {client_id}=invoiceForm.head();if(!client_id){notice('Choose the project or client first.');return;}
   const have=new Set(Array.from(document.querySelectorAll('#invoiceLines [data-line="expense_id"]')).map(x=>x.value).filter(Boolean));
   const costs=((await request({action:'invoice_unbilled_costs',client_id})).costs||[]).filter(c=>!have.has(c.expense_id));
   if(!costs.length){notice('This client has no approved recoverable costs waiting to be billed.');return;}
   const blank=invoiceForm.rows().filter(row=>!row.querySelector('[data-line="unit_price"]').value&&!row.querySelector('[data-line="description"]').dataset.edited);
   for(const c of costs)invoiceForm.addLine({description:`${c.description} (${shortDate(c.expense_date)})`,line_type:'Disbursement',unit_price:Number(c.amount).toFixed(2),expense_id:c.expense_id});
   for(const row of blank)invoiceForm.removeLine(row);
   notice(`${costs.length} recoverable cost${costs.length===1?'':'s'} added as Disbursement lines (no VAT).`);return;
  }
  if(action==='add-line'){invoiceForm.addLine();return;}if(action==='add-employee'){$('#employeeRows').insertAdjacentHTML('beforeend',employeeInputs());return;}if(action==='add-partner'){$('#partnerRows').insertAdjacentHTML('beforeend',partnerInputs());return;}if(action==='print'){window.print();return;}
  if(action==='add-band'){$('#bands').insertAdjacentHTML('beforeend',bandInputs());return;}if(action==='remove-band'){b.closest('[data-band-row]').remove();return;}
  if(action==='rate-new'||action==='rate-edit'){editRate(id||null);return;}
  if(action==='rate-view'){const r=s().rates.find(x=>x.rate_id===id);modal(r.label,`<p>${esc(r.rate_key)} · ${badge(r.status)}<br>${shortDate(r.effective_from)} – ${shortDate(r.effective_to)}</p>${r.parameters.bands?table(['Upper limit KES','Rate %'],r.parameters.bands.map(b=>[b.upper===null?'Unlimited':money(b.upper),b.rate])):`<p>Rate: ${r.parameters.rate}%</p>`}<p>Personal relief: ${money(r.parameters.personal_relief)}</p><p>${esc(r.source_note)}</p><a href="${esc(r.source_url)}" target="_blank" rel="noopener noreferrer">Official source</a>`);return;}
  if(action==='rate-approve'){const r=s().rates.find(x=>x.rate_id===id);actionForm('Approve rate',`<p>Approve <b>${esc(r.label)}</b> for ${shortDate(r.effective_from)}–${shortDate(r.effective_to)}? Its values and validity period will be locked.</p>`,'rate_approve',{rate_id:id,revision:r.revision},'Approve');return;}
  if(action==='staff-rate'){actionForm('Staff cost and billing rate',select('staff_id','Staff *',d().staff.map(x=>[x.staff_id,x.full_name]))+field('effective_from','From *',today(),'date','required')+field('effective_to','Through *',today().slice(0,4)+'-12-31','date','required')+field('cost_rate','Internal cost / hour KES *','','number','required min="0" step="0.01"')+field('billable_rate','Billable rate / hour KES *','','number','required min="0" step="0.01"'),'staff_rate_add');return;}
  if(action==='firm'){const f=d().firms.find(x=>x.firm_id===id);modal('Firm details',form(field('legal_name','Legal name *',f.legal_name,'text','required')+field('kra_pin','KRA PIN',f.kra_pin||'')+field('email','Email',f.email||'','email')+field('phone','Phone',f.phone||'')+field('physical_address','Address',f.physical_address||'')+field('invoice_prefix','Invoice prefix',f.invoice_prefix||'INV/'+f.firm_code)+select('invoice_numbering','Invoice numbering',[['yearly','Restart each year (INV/ACL/2026/00001)'],['continuous','Continuous, no year (INV/ACL/00323)']],f.invoice_numbering||'yearly')+field('invoice_last_number','Last invoice number already used (continuous only, to carry on from the old system)','','number','min="0" step="1"')+select('vat_registered','VAT registration confirmed',['Yes','No'],f.vat_registered==null?'':f.vat_registered?'Yes':'No')+field('manager_discount_limit_pct','Manager discount limit (% of the invoice fee; a Partner issues anything above it)',f.manager_discount_limit_pct??5,'number','min="0" max="100" step="0.5"')+(Object.hasOwn(f,'bank_details')?
   area('payment_instructions','M-PESA Paybill, account and other payment instructions',f.payment_instructions||'')+
   area('bank_details','Bank details (bank, branch, account name and number)',f.bank_details||'')+
   area('payment_terms','Default invoice payment terms',f.payment_terms||'')+field('invoice_due_days','Days allowed for payment (sets the due date; empty means 14)',f.invoice_due_days??'','number','min="0" max="365" step="1"')+
   field('invoice_signatory_name','Authorised invoice signatory',f.invoice_signatory_name||'','text','maxlength="120"'):
   '<p class="full">Reload the workspace to edit invoice payment settings.</p>')+`<label class="full"><input type="checkbox" name="allow_invoice_reset_to_draft"${f.allow_invoice_reset_to_draft?' checked':''}> Allow a Manager or Partner to reset a posted invoice to draft (off by default; not for invoices with a payment, credit note or eTIMS number)</label>`),data=>request({action:'firm_details',...val(data),firm_id:id,vat_registered:data.get('vat_registered')==='Yes',allow_invoice_reset_to_draft:data.get('allow_invoice_reset_to_draft')==='on'}));$('#editForm').elements.vat_registered.required=true;$('#editForm').insertAdjacentHTML('beforeend',`<p class="full">Invoice logo: ${f.has_logo?'uploaded':'none yet'} ${button('firm-logo','Upload or replace logo',id)}</p>`);return;}
  if(action==='invoice-new'||action==='invoice-edit'){
   if(!financeWrite())throw Error('A finance grant is required.');
   const existing=action==='invoice-edit'?s().invoices.find(i=>i.invoice_id===id):null;
   if(action==='invoice-edit'&&existing?.status!=='Draft')throw Error('Open a current draft invoice to edit.');
   invoiceNew(existing);return;
  }if(action==='invoice-duplicate'){invoiceForm.open(null,s().invoices.find(i=>i.invoice_id===id));return;}
  if(action==='invoice-view'){if(ctx.openRecordLink)await ctx.openRecordLink('invoice',id);else invoice(id);return;}
  if(action==='invoice-pdf'){savePdf(await request({action:'invoice_pdf',invoice_id:id}));return;}
  if(action==='firm-logo'){firmLogo(id);return;}
  if(action==='fee-new'){recurringFeeNew();return;}
  if(['fee-pause','fee-resume','fee-cancel'].includes(action)){const schedule=(s().recurring_fees||[]).find(x=>x.fee_schedule_id===id);if(!schedule)throw Error('Refresh Recurring fees and select the current schedule.');const operation=action==='fee-pause'?'Pause':action==='fee-resume'?'Resume':'Cancel';actionForm(operation==='Cancel'?'Cancel future recurring fees':operation+' recurring fees',`<p>${esc(projectName(schedule.project_id))} · ${money(schedule.amount_ex_vat)} before VAT · ${esc(schedule.frequency)}</p><p>${operation==='Cancel'?'This permanently stops future drafts. Existing invoices remain unchanged.':'This affects future draft creation only; existing invoices remain unchanged.'}</p>`+(operation==='Cancel'?area('reason','Reason for cancellation *','',true):''),'fee_schedule_state',{fee_schedule_id:id,revision:schedule.revision,operation},operation==='Cancel'?'Confirm cancellation':`Confirm ${operation.toLowerCase()}`);return;}
  if(action==='fee-generate'){const schedule=(s().recurring_fees||[]).find(x=>x.fee_schedule_id===id);if(!schedule)throw Error('Refresh Recurring fees and select the current schedule.');modal('Create due invoice drafts',`<p>${esc(projectName(schedule.project_id))} · ${money(schedule.amount_ex_vat)} per ${esc(schedule.frequency.toLowerCase())} before VAT.</p><p>ERP will create any due invoices as drafts using the saved project description and selected VAT rate. No invoice is posted or sent by this action. You can review them in Invoices.</p>`+`<button type="button" class="primary" id="confirmFeeDrafts">Create drafts</button>`);$('#confirmFeeDrafts').onclick=async event=>{event.currentTarget.disabled=true;try{const result=await request({action:'fee_schedule_generate_due',fee_schedule_id:id});$('#editor').close();await load();notice(`${result.generated} invoice draft(s) created; ${result.already_created} already existed.${result.more_due?' More due periods remain—run again to continue.':''}`);}catch(error){$('#editorNotice').textContent=error.message;event.currentTarget.disabled=false;}};return;}
  if(action==='invoice-submit'){const i=s().invoices.find(x=>x.invoice_id===id);actionForm('Submit invoice for checking',`<p>${esc(i.description)} · ${money(i.total_amount)}</p><p class="info full">Once submitted, the invoice cannot be edited unless it is returned. A different Manager or Partner checks it, and a Manager or Partner with the Post right posts it.</p>`,'invoice_submit',{invoice_id:id,revision:i.revision},'Submit for check');return;}
  if(action==='invoice-check'||action==='invoice-return'){const i=s().invoices.find(x=>x.invoice_id===id),mine=[i.created_by,i.submitted_by].includes(d().me.staff_id),ret=action==='invoice-return',override=mine&&partner()?area('override_reason','You prepared this invoice. Reason for checking it yourself (at least 10 characters) *','',true):'';actionForm(ret?'Return invoice to draft':'Check invoice',`<p>${esc(i.description)} · ${money(i.total_amount)}</p>`+(ret?'<input type="hidden" name="decision" value="return">':select('decision','Decision *',[['pass','Pass: ready to post'],['return','Return to the preparer']],'pass'))+area('note',ret?'Reason for returning *':'Reason (required when returning)','',ret)+override,'invoice_check',{invoice_id:id,revision:i.revision},ret?'Return':'Confirm');return;}
  if(action==='invoice-narration'||action==='credit-narration'){
   const credit=action==='credit-narration',r=credit?s().credit_notes.find(x=>x.credit_note_id===id):s().invoices.find(x=>x.invoice_id===id),n=Number(b.dataset.lineNo),l=r.lines[n];
   actionForm('Correct the narration',`<p>Line ${n+1} · ${serviceOf(l)} · ${money(l.total)}</p><p class="info full">You can correct this line once while checking. The wording before and after is kept. For any other change, return it to Draft.</p>`+field('description','Narration *',l.description,'text','required maxlength="300"'),credit?'credit_note_narration':'invoice_narration',{...(credit?{credit_note_id:id}:{invoice_id:id}),revision:r.revision,line_no:n},'Save correction');return;}
  if(action==='invoice-writeoff'){const i=s().invoices.find(x=>x.invoice_id===id),owed=invBalance(i);actionForm('Write off a balance',`<p>${esc(i.invoice_number)} · the client still owes ${money(owed)}</p><p class="info">A write-off gives up money the client owes. It lowers the balance and is recorded with your name and reason. It does not change VAT. A Partner can reverse it later.</p>`+field('amount','Amount to write off (KES) *',owed.toFixed(2),'number','required min="0.01" step="0.01" max="'+owed.toFixed(2)+'"')+area('reason','Reason (at least 10 characters) *','',true),'invoice_write_off',{invoice_id:id,request_id:crypto.randomUUID()},'Write off');return;}
  if(action==='invoice-reset'){const i=s().invoices.find(x=>x.invoice_id===id);actionForm('Reset invoice to draft',`<p>${esc(i.invoice_number)} · ${money(i.total_amount)}</p><p class="info">The invoice keeps its number and goes back to Draft. It must be submitted, checked by a different person and posted again. Use this only when nothing has been paid, credited or recorded on eTIMS.</p>`+area('reason','Reason for the reset (at least 10 characters) *','',true),'invoice_reset_to_draft',{invoice_id:id,revision:i.revision},'Reset to draft');return;}
  if(action==='invoice-void'){const i=s().invoices.find(x=>x.invoice_id===id);if(i.status==='Posted'){accounts.ask('Cancel invoice '+i.invoice_number,`<p class="full">${money(i.total_amount)}. A cancelled invoice keeps its number and stays on record.</p>${accounts.alone('cancellation')}`+accounts.reason(),{action:'invoice_void',invoice_id:id,revision:i.revision,request_id:crypto.randomUUID()},{done:'The invoice is cancelled.'});return;}}
  if(action==='invoice-post'||action==='invoice-void'){const i=s().invoices.find(x=>x.invoice_id===id),repeats=(i.lines||[]).filter(l=>l.billing_type==='Recurring'),mine=action==='invoice-post'&&[i.created_by,i.submitted_by].includes(d().me.staff_id)&&partner();actionForm(action==='invoice-post'?'Post invoice':'Cancel invoice',`<p>${esc(i.invoice_number||i.description)} · ${money(i.total_amount)}</p>`+(action==='invoice-void'?area('reason','Reason *','',true):'<p>A permanent invoice number will be assigned and the narrations are locked.</p>'+repeats.map(l=>`<p class="info full">${serviceOf(l)} repeats ${esc(String(l.recurrence_frequency).toLowerCase())}. A draft is prepared for each period from ${shortDate(l.next_billing_date)}, unless this project already has a running schedule for the service.</p>`).join('')+(mine?area('override_reason','You prepared this invoice. Reason for posting it yourself (at least 10 characters) *','',true):'')),action.replace('-','_'),{invoice_id:id,revision:i.revision},'Confirm');return;}
  if(action==='advance-new'){const firms=d().firms.filter(f=>!ctx.firm()||f.firm_id===ctx.firm());actionForm('Record advance received',`<p class="info full">Record money received before an invoice exists. It is held by the firm that received it as a client credit (not income) and is applied later to that firm's invoices. Moving it to another firm is a separate recorded transfer, which is not available yet.</p>`+select('client_id','Client *',clientOptions())+select('firm_id','Firm that received the money *',firms.map(f=>[f.firm_id,f.firm_code]),ctx.firm()||'')+select('project_id','Earmark to a project (optional)',projectOptions(),'','Not earmarked — any project of this firm')+field('amount','Amount received KES *','','number','required min="0.01" step="0.01"')+select('method','Payment method',PAYMENT_METHODS,'Cash')+field('received_date','Date received',today(),'date','required')+field('reference','Cash voucher / M-Pesa / bank / cheque reference *','','text','required')+field('purpose','Purpose (optional)'),'advance_receive',{request_id:crypto.randomUUID()},'Record advance');
   const f=$('#editForm');if(f){const sync=()=>{const p=d().projects.find(x=>x.project_id===f.elements.project_id.value);if(p){f.elements.client_id.value=p.client_id;f.elements.firm_id.value=p.handling_firm_id;}};f.elements.project_id.onchange=sync;}return;}
  if(action==='advance-refund'||action==='advance-transfer'){
   const a=s().advances.find(x=>x.advance_id===id),move=action==='advance-transfer',others=d().firms.filter(f=>f.firm_id!==a.firm_id);
   const projects=d().projects.filter(p=>p.client_id===a.client_id);
   (move?actionForm:(title,body,action,extra)=>accounts.ask(title,accounts.alone('refund')+body,{action,...extra},{done:'The refund is recorded.'}))((move?'Move advance to another firm · ':'Refund advance · ')+a.receipt_number,`<p class="info full">${esc(clientName(a.client_id))} · held by ${esc(firmName(a.firm_id))} · credit left ${money(a.balance)}. ${move?'The money is passed to the other firm and becomes a new advance there. Record how it moved (inter-firm bank transfer reference).':'The money goes back to the client. Record the refund reference or signed voucher.'} This cannot be edited afterwards.</p>`
    +(move?select('to_firm_id','Receiving firm *',others.map(f=>[f.firm_id,f.firm_code])):select('method','Refund method *',PAYMENT_METHODS,'Bank'))
    +(move?select('to_project_id','Earmark in the receiving firm (optional)',projects.filter(p=>p.handling_firm_id!==a.firm_id).map(p=>[p.project_id,projectName(p.project_id)]),'','Not earmarked — any project of that firm'):'')
    +field('amount','Amount KES *',a.balance,'number','required min="0.01" step="0.01"')+field('movement_date','Date',today(),'date','required')
    +field('reference',move?'Inter-firm transfer reference *':'Refund reference / voucher *','','text','required')+field('reason','Reason (at least 10 characters) *','','text','required minlength="10"'),
    move?'advance_transfer':'advance_refund',{advance_id:id,request_id:crypto.randomUUID()},move?'Move advance':'Record refund');return;}
  if(action==='credit-new'||action==='credit-edit'){
   const edit=action==='credit-edit',c=edit?s().credit_notes.find(x=>x.credit_note_id===id):null,i=s().invoices.find(x=>x.invoice_id===(c?c.invoice_id:id)),lines=Array.isArray(i.lines)?i.lines:[],clean=t=>String(t||'').replace(/[<>&"]/g,' ');
   const remain=n=>{let net=Number(lines[n].net);for(const o of s().credit_notes||[])if(o.invoice_id===i.invoice_id&&o.status!=='Void'&&(!c||o.credit_note_id!==c.credit_note_id))for(const l of o.lines||[])if(l.line_no===n)net-=Number(l.net);return round(net);};
   const mine=n=>(c?.lines||[]).find(l=>l.line_no===n)?.net||'';
   const rows=lines.map((l,n)=>field('net_'+n,`Line ${n+1} · ${clean(l.description)} (up to ${money(remain(n))} before VAT)`,mine(n),'number',remain(n)>0?`min="0" max="${remain(n)}" step="0.01"`:'disabled')+(remain(n)>0?field('text_'+n,`Line ${n+1} narration on the credit note`,(c?.lines||[]).find(x=>x.line_no===n)?.description||l.description||'','text','maxlength="300"'):'')).join('');
   financeForm(edit?'Edit credit note':'Credit note · '+i.invoice_number,form(`<p class="info full">Invoice ${esc(i.invoice_number)} · ${esc(clientName(i.client_id))} · total ${money(i.total_amount)} · client still owes ${money(invBalance(i))}. If the client already paid part of what is credited, that part is kept as the client's credit. VAT follows each credited line.</p>`+select('reason_code','Reason *',['Billing error','Service not delivered','Fee agreed down','Duplicate invoice','Other'].map(x=>[x,x]),c?.reason_code||'Billing error')+area('reason','Explain the reason *',c?.reason||'',true)+field('credit_date','Credit note date',c?String(c.credit_date).slice(0,10):today(),'date',`required min="${String(i.invoice_date).slice(0,10)}" max="${today()}"`)+select('scope','What to credit',[['whole','The whole uncredited invoice'],['lines','Only the amounts entered below']],c?'lines':'whole')+rows,'Save credit note'),f=>{
    const v=val(f),open=lines.map((l,n)=>({line_no:n,net:Number(v['net_'+n]||0),description:v['text_'+n]||'',rem:remain(n)})).filter(x=>x.rem>0),body=v.scope==='whole'?open.map(x=>({line_no:x.line_no,description:x.description,full:true})):open.filter(x=>x.net>0).map(x=>({line_no:x.line_no,description:x.description,net:x.net}));
    return request({action:'credit_note_save',...(edit?{credit_note_id:id,revision:c.revision}:{invoice_id:id,request_id:crypto.randomUUID()}),reason_code:v.reason_code,reason:v.reason,credit_date:v.credit_date,lines:body});});return;}
  if(action==='credit-pdf'){savePdf(await request({action:'credit_note_pdf',credit_note_id:id}));return;}
  if(action==='credit-open'){creditOpen(id);return;}if(action==='payment-open'){paymentOpen(id);return;}if(action==='prior-open'){priorOpen(id);return;}if(action==='prior-receipt-open'){priorReceiptOpen(id);return;}
  {const share=/^(invoice|credit|payment|priorreceipt|priordoc)-(print|pdf|email|whatsapp|share)$/.exec(action);if(share){const [,kind,op]=share;
   if(op==='email'||op==='whatsapp'){sendRecord(kind,id,op==='email'?'Email':'WhatsApp',recipients);return;}
   const r=shareRecord(kind,id),file=await r.pdf(op==='print'?'print':'');
   if(op==='print'){printBlob(file.blob);return;}if(op==='pdf'){downloadBlob(file.blob,file.fileName);return;}
   const m=shareMessage(messageKind(kind,r),{...r.text,money});try{await sharePdf(file.blob,file.fileName,{title:m.subject,text:m.body});await recordEvent(r,'Shared');}catch(error){if(error?.name!=='AbortError')throw Error('This device could not share the PDF. Use Email or WhatsApp instead.');}return;}}
  if(['credit-submit','credit-issue','credit-return','credit-void','credit-etims'].includes(action)){
   const c=s().credit_notes.find(x=>x.credit_note_id===id),inv=s().invoices.find(x=>x.invoice_id===c.invoice_id)||{},head=`<p>${esc(c.credit_note_number||'Draft credit note')} · ${money(c.total_amount)} against ${esc(inv.invoice_number||'')}</p>`,base={credit_note_id:id,revision:c.revision};
   if(action==='credit-submit'){actionForm('Submit credit note',head+'<p class="info full">Once submitted it cannot be edited unless a Partner returns it. A Partner who did not prepare it issues it.</p>','credit_note_submit',base,'Submit');return;}
   if(action==='credit-return'){actionForm('Return credit note to draft',head+area('note','Reason for returning *','',true),'credit_note_return',base,'Return');return;}
   if(action==='credit-void'){actionForm('Void credit note',head+`<p class="info full">${c.status==='Issued'?'The invoice balance goes back up by this amount. ':''}Give the reason.</p>`+area('reason','Reason *','',true),'credit_note_void',base,'Void');return;}
   if(action==='credit-etims'){actionForm('eTIMS credit note · '+c.credit_note_number,'<p class="info full">Issue this credit note on the eTIMS portal first, then copy the number here. It cannot be changed afterwards.</p>'+field('etims_credit_note_no','eTIMS credit note number *','','text','required maxlength="100"')+field('etims_issued_on','Date issued on eTIMS *',today(),'date',`required min="${String(c.credit_date).slice(0,10)}" max="${today()}"`),'credit_note_etims_record',base,'Record eTIMS reference');return;}
   const mine=c.prepared_by===d().me.staff_id;actionForm('Issue credit note',head+`<p class="info full">The client currently owes ${money(invBalance(inv))} on this invoice. Issuing credits ${money(c.total_amount)} and assigns the credit note number.${Number(c.total_amount)>invBalance(inv)?` ${money(round(Number(c.total_amount)-invBalance(inv)))} is more than is owed and is kept as the client's credit.`:''}</p>`+(mine?area('override_reason','You prepared this credit note. Reason for issuing it yourself (at least 10 characters) *','',true):''),'credit_note_issue',base,'Issue credit note');return;}
  if(action==='etims-record'){const i=s().invoices.find(x=>x.invoice_id===id);actionForm('eTIMS reference · '+i.invoice_number,`<p class="info full">Issue this invoice on the eTIMS portal first, then copy the details here. The ERP does not send anything to eTIMS and the reference cannot be changed afterwards; if it is wrong, issue a credit note on eTIMS and record that.</p>`+field('etims_invoice_no','eTIMS invoice number *','','text','required maxlength="100"')+field('etims_issued_on','Date issued on eTIMS *',today(),'date','required')+field('qr_url','QR / verification link (optional, https)','','url','maxlength="500"'),'invoice_etims_record',{invoice_id:id},'Record eTIMS reference');return;}
  if(action==='advance-apply'){const i=s().invoices.find(x=>x.invoice_id===id),credits=creditFor(i),balance=invBalance(i);actionForm('Apply advance · '+i.invoice_number,`<p class="info full">Invoice balance ${money(balance)}. The advance reduces the balance; no new money is recorded. A reversal returns the credit.</p>`+select('advance_id','Advance *',credits.map(a=>[a.advance_id,`${a.receipt_number} · ${money(a.balance)} left${a.project_id?' · '+projectName(a.project_id):''}`]),credits[0]?.advance_id)+field('amount','Amount to apply KES *',Math.min(balance,Number(credits[0]?.balance||0)),'number','required min="0.01" step="0.01"')+field('payment_date','Application date',today(),'date','required'),'advance_apply',{invoice_id:id,request_id:crypto.randomUUID()},'Apply advance');return;}
  if(action==='task-billing'){const r=await request({action:'billing_by_task',project_id:id});printContent('Billed by task · '+projectName(id),(r.rows.length?table(['Task','Posted invoice lines','Billed excl. VAT'],r.rows.map(x=>[esc(x.task_name),x.line_count,money(x.billed)])):'<p>No posted invoice line is linked to a task yet.</p>')+`<p>Not linked to a task: <b>${money(r.not_linked)}</b></p><p class="muted">Only posted invoices are counted; drafts and void invoices are excluded.</p>`);return;}
  if(action==='payment-new'){const i=s().invoices.find(x=>x.invoice_id===id);accounts.receive({client_id:i.client_id,firm_id:i.firm_id,item:id,amount:invBalance(i)});return;}
  if(action==='payment-reverse'){const p=s().payments.find(x=>x.payment_id===id);accounts.ask('Reverse payment',`<p class="full">${esc(p.receipt_number)} · ${money(p.amount)}${p.client_receipt_id?'. This is part of a receipt, so the whole receipt is reversed.':''}</p>${accounts.alone('reversal')}`+field('payment_date','Reversal date *',today(),'date',`required max="${today()}"`)+accounts.reason(),{action:'payment_reverse',payment_id:id,request_id:crypto.randomUUID()},{done:'The payment is reversed.'});return;}
  if(await budgetUi.handle(action,id))return;
  if(await productivityUi.handle(action,id))return;
  if(action==='wip'){const r=await request({action:'wip_report'});printContent('Project profitability',table(['Project','Agreed fee','Billed excl. VAT','Remaining fee','Advances held','Approved hours','Actual cost','Cost / fee','Budget hour variance'],r.rows.filter(x=>!ctx.firm()||x.handling_firm_id===ctx.firm()).map(x=>[esc(x.project_name),x.agreed_fee==null?'Add the agreed fee (Prepare a budget)':money(x.agreed_fee),money(x.total_billed),x.agreed_fee==null?'—':money(Number(x.agreed_fee)-Number(x.total_billed)),money(x.advance_held),x.actual_hours,x.missing_rates?`Missing staff rates: ${x.missing_rates} — add them under Staff rates`:money(x.actual_cost),x.agreed_fee>0&&x.actual_cost!==null?(Number(x.actual_cost)/Number(x.agreed_fee)*100).toFixed(1)+'%':'—',x.budgeted_hours==null?'—':round(Number(x.actual_hours)-Number(x.budgeted_hours))]))+'<p class="muted">Cost-to-fee ratio is not a realization rate. A ratio above 100% indicates a loss before other expenses. Remaining contracted fees are not earned WIP. Billed counts posted invoices only. Advances held are client credits, not income.</p>');return;}
  if(action==='statement'){statementForm();return;}
  if(action==='prior-billing'){await priorBilling();return;}
  if(await pettyUi.handle(action,id,b))return;
  if(action==='petty-cash'){await pettyCash();return;}
  if(action==='petty-float-new'){const r=pettyUi.data()||await request({action:'petty_cash_overview'});modal('Open a petty cash float',form('<p class="info full">The float is a fixed amount issued to one custodian. Record how it was funded.</p>'+select('firm_id','Firm *',r.firms.map(x=>[x.firm_id,x.firm_code]))+select('custodian_id','Custodian *',r.staff.map(x=>[x.staff_id,x.full_name]))+field('name','Float name *','Main office float','text','required minlength="3" maxlength="80"')+field('float_amount','Float amount (KES) *','','number','required min="1" step="0.01"')+field('funding_reference','Cheque or bank reference *','','text','required minlength="3" maxlength="120"'),'Open float'),f=>request({...Object.fromEntries(f),action:'petty_cash_float_open'}),()=>setTimeout(()=>pettyCash('Float opened.'),20));return;}
  if(action==='petty-float-close'){modal('Close the float',form('<p class="info full">Every approved cost must be covered by a top-up first.</p><label class="full">Reason *<textarea name="note" required minlength="10" maxlength="500"></textarea></label>','Close float'),f=>request({action:'petty_cash_float_close',float_id:id,note:f.get('note')}),()=>setTimeout(()=>pettyCash('Float closed.'),20));return;}
  if(action==='petty-expense-new'){const r=pettyUi.data()||await request({action:'petty_cash_overview'}),loose=r.floats.filter(x=>x.status==='Active'&&!x.box_id),fl=loose.find(x=>x.float_id===id)||loose[0],methods=r.methods.filter(x=>loose.length||x!=='Petty cash');
   modal('Record a cost',form(`<p class="info full">Three questions: what was bought, who paid, and is it recharged to the client. It waits for approval.</p>`+select('firm_id','Firm *',(r.firms.length?r.firms.map(x=>[x.firm_id,x.firm_code]):[[fl?.firm_id||'',fl?.firm_code||'']]),fl?.firm_id)+select('category','What was bought *',r.categories.map(x=>[x,x]))+field('description','Description *','','text','required minlength="3" maxlength="300"')+field('amount','Amount (KES) *','','number','required min="0.01" step="0.01"')+field('expense_date','Date *',today(),'date','required')+select('payment_method','Who paid *',methods.map(x=>[x,x]),methods[0])+(loose.length?select('float_id','Petty cash float',loose.map(x=>[x.float_id,x.name+' ('+money(x.balance)+')']),fl?.float_id):'')+field('payment_reference','Bank or cheque reference','','text','maxlength="60"')+select('client_id','Client (if for a client)',[['','None — firm cost'],...clientOptions()])+'<label class="full"><input type="checkbox" name="billable"> Recharge this cost to the client invoice (not VAT-able; shows as unbilled)</label>','Save cost'),f=>request({...Object.fromEntries(f),billable:f.get('billable')==='on',action:'firm_expense_add',request_id:crypto.randomUUID()}),()=>setTimeout(()=>pettyCash('Cost recorded and waiting for approval.'),20));return;}
  if(action==='petty-expense-decide'){const approve=b.dataset.decision==='Approve';modal((approve?'Approve':'Reject')+' cost',form(`<label class="full">${approve?'Note (optional)':'Reason *'}<textarea name="note" ${approve?'':'required minlength="10"'} maxlength="1000"></textarea></label><label class="full">Partner approving your own cost: written reason<textarea name="override_reason" maxlength="500"></textarea></label>`,approve?'Approve':'Reject'),f=>request({action:'firm_expense_decide',expense_id:id,decision:b.dataset.decision,note:f.get('note'),override_reason:f.get('override_reason')}),()=>setTimeout(()=>pettyCash(),20));return;}
  if(action==='petty-expense-reverse'){modal('Reverse cost',form('<label class="full">Reason *<textarea name="reason" required minlength="10" maxlength="500"></textarea></label>','Reverse cost'),f=>request({action:'firm_expense_reverse',expense_id:id,reason:f.get('reason')}),()=>setTimeout(()=>pettyCash('Cost reversed.'),20));return;}
  if(action==='petty-topup'){modal('Request a top-up',form('<p class="info full">The amount is the approved costs not yet covered. A Partner approves it and records the bank or cheque reference.</p>','Request top-up'),()=>request({action:'petty_cash_topup_request',float_id:id,request_id:crypto.randomUUID()}),()=>setTimeout(()=>pettyCash('Top-up requested.'),20));return;}
  if(action==='petty-topup-decide'){const approve=b.dataset.decision==='Approve';modal((approve?'Approve':'Reject')+' top-up',form((approve?field('funding_reference','Bank or cheque reference *','','text','required minlength="3" maxlength="120"'):'')+`<label class="full">${approve?'Note (optional)':'Reason *'}<textarea name="note" ${approve?'':'required minlength="10"'} maxlength="1000"></textarea></label><label class="full">Partner approving your own request: written reason<textarea name="override_reason" maxlength="500"></textarea></label>`,approve?'Approve top-up':'Reject'),f=>request({action:'petty_cash_topup_decide',topup_id:id,decision:b.dataset.decision,funding_reference:f.get('funding_reference'),note:f.get('note'),override_reason:f.get('override_reason')}),()=>setTimeout(()=>pettyCash(),20));return;}
  if(action==='petty-count'){modal('Cash count',form('<p class="info full">Count the cash in the box. A difference from the book balance needs an explanation.</p>'+field('counted_amount','Cash counted (KES) *','','number','required min="0" step="0.01"')+'<label class="full">Explanation (needed if different)<textarea name="note" maxlength="500"></textarea></label>','Record count'),f=>request({action:'petty_cash_count_add',float_id:id,counted_amount:f.get('counted_amount'),note:f.get('note')}),()=>setTimeout(()=>pettyCash('Cash count recorded.'),20));return;}
  if(action==='prior-print'){savePdf(await request({action:'prior_billing_pdf',doc_id:id}));return;}
  if(action==='prior-upload'){modal('Load billing from the previous system',form('<p class="info full">Upload the load workbook (sheet “Prior billing”). Every line is checked; if one line is wrong nothing is kept. A clean file waits for a different Partner to approve it. These records are history and balances only: they are never sent to KRA and never enter the VAT figures. The optional client_pin and source_detail columns carry the source PIN, invoice lines, sales-order references and historical allocations.</p>'+field('file','Load workbook (.xlsx) *','','file','required accept=".xlsx"'),'Check and stage'),async f=>{const file=f.get('file');if(!file||!file.name)throw Error('Choose the workbook.');const up=new FormData();up.set('file',file);const out=await request(up,{file:true,uploadKind:'prior_billing'});setTimeout(()=>out.status==='VALIDATION_FAILED'?modal('Nothing was kept',priorIssues(out)):priorBilling(out.message),20);return out;});return;}
  if(action==='prior-decide'){const approve=b.dataset.decision==='Approve';modal((approve?'Approve ':'Discard ')+id,form(`<p class="info full">${approve?'Approving puts every document in this file under its client, on the statement and in the balances. It cannot be undone.':'Discarding removes the staged file. Nothing was loaded from it.'}</p><label class="full">Note${approve?'':' *'}<textarea name="note" ${approve?'':'required minlength="10"'} maxlength="1000"></textarea></label>`,approve?'Approve and load':'Discard'),f=>request({action:'prior_billing_decide',batch_ref:id,decision:b.dataset.decision,note:f.get('note')}),()=>setTimeout(()=>priorBilling(),20));return;}
  if(action==='prior-client'){const cid=id||b?.closest('form')?.elements?.client_id?.value;if(!cid){modal('Previous-system billing by client',form(select('client_id','Client *',clientOptions()),'Open'),async f=>{setTimeout(()=>act('prior-client',f.get('client_id')),20);return {};});return;}await priorClient(cid);return;}
  if(action==='prior-receipt'){accounts.receive({client_id:b.dataset.client,firm_id:b.dataset.firm,item:id,amount:b.dataset.left});return;}
  if(action==='prior-receipt-reverse'){accounts.ask('Reverse receipt '+(b.dataset.ref||''),accounts.alone('reversal')+accounts.reason(),{action:'prior_receipt_reverse',receipt_id:id,request_id:crypto.randomUUID()},{done:'The receipt is reversed.'});return;}
  if(action==='letter-new'||action.startsWith('olt-')){const ui=await loadLetters();if(action==='letter-new')return ui.handle('olt-new');await ui.handle(action,id);return;}
  if(action.startsWith('plg-')){await (await loadPartyLog()).handle(action,id,{compose});return;}
  if(action.startsWith('week-')||action.startsWith('weeks-')){await (await loadWeeks()).handle(action,id);return;}
  if(action.startsWith('fpay-')){await (await loadFirmPay()).handle(action,id);return;}
  if(action.startsWith('slib-')){await (await loadLibrary()).handle(action,id);return;}
  if(action==='contacts-open'||action==='contact-new'||action==='contact-edit'||action.startsWith('ctc-')){await (await loadContacts()).handle(action,id);return;}
  if(action==='communication-new'||action==='communication-edit'){editCommunication(id||null);return;}
  if(action==='communication-view'||action==='communication-qr'){const c=communicationRecord(id);if(!c)throw Error('Refresh the workspace and reopen this communication.');if(c.channel==='Letter'&&c.direction!=='Incoming')await request({action:'communication_qr',communication_id:id});showCommunication(c);return;}
  if(action==='letter-pdf'){const x=await request({action:'communication_letter_pdf',communication_id:id});savePdf(x);return;}
  if(action==='qr-letter-download'){const c=communicationRecord(id);if(!c||c.channel!=='Letter')throw Error('Letter QR codes are available for letters only.');const q=letterDetailsQr(letterText(c)),url=URL.createObjectURL(new Blob([q.svg],{type:'image/svg+xml'})),a=document.createElement('a');a.href=url;a.download=c.reference.replaceAll('/','_')+'_LETTER_QR.svg';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;}
  if(action==='qr-download'){const c=communicationRecord(id);if(!c||c.channel!=='Letter')throw Error('Staff QR codes are available for letters only.');await request({action:'communication_qr',communication_id:id});const q=communicationQr(c.opaque_reference,location.origin),url=URL.createObjectURL(new Blob([q.svg],{type:'image/svg+xml'})),a=document.createElement('a');a.href=url;a.download=c.reference.replaceAll('/','_')+'_STAFF_QR.svg';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;}
  if(action==='qr-copy'){const input=$('#editorBody .qr-actions input[readonly]');if(!input)throw Error('Open the letter preview before copying its staff link.');try{await navigator.clipboard.writeText(input.value);notice('Staff-only ERP link copied. Sign-in and record permission are still required.');}catch{input.focus();input.select();notice('Select and copy the staff-only ERP link. Sign-in and record permission are still required.',true);}return;}
  if(action==='import-clients'||action==='import-staff'){await master(action==='import-clients'?'Clients':'Staff');return;}
  if(action==='compliance'){compliance(id);return;}if(action==='kyc-upload'){ctx.upload({client_id:id,category:'Permanent File'});return;}if(action==='engagement'){await ctx.ensureWorkspaceSection?.('document_register',{persistForView:true});await engagement(id);return;}if(action==='project-team'){await projectTeam(id);return;}if(action==='project-team-add'||action==='project-team-remove'){await projectTeamChange(action,id,b);return;}if(action==='engagement-upload'){const p=d().projects.find(x=>x.project_id===id);ctx.upload({client_id:p.client_id,firm_id:p.handling_firm_id,project_id:id,category:'Signed Engagement Letters'});return;}
  if(action==='owner-new'){actionForm('Add beneficial owner / controller',field('full_name','Natural person full name *','','text','required')+field('identity_reference','Identity evidence reference *','','text','required')+field('kra_pin','KRA PIN')+field('ownership_percentage','Ownership %','','number','required min="0" max="100" step="0.0001"')+area('control_basis','Ownership / control basis *','',true),'owner_add',{client_id:id});return;}
  if(action==='owner-pin-edit'){
   const owner=s().owners.find(o=>o.owner_id===id);
   if(!owner||!leader())return;
   actionForm('Correct KRA PIN · '+owner.full_name,
    field('kra_pin','Correct KRA PIN *',owner.kra_pin||'','text','required maxlength="11" pattern="[A-Za-z][0-9]{9}[A-Za-z]"')+
    field('evidence_reference','Supporting file or workbook reference *','','text','required maxlength="200"')+
    '<p class="info full">If this KYC file has already been verified, a different Manager or Partner must verify it again.</p>',
    'owner_pin_amend',{client_id:owner.client_id,owner_id:id,revision:owner.revision},'Save PIN correction',()=>compliance(owner.client_id));
   return;
  }
  if(action==='party-new'){actionForm('Record director, shareholder or trustee',partyFormFields({field,select,area,clientOptions:clientOptions().filter(o=>o[0]!==id)})+'<p class="info full">A shareholder can be linked to another client; the system stops ownership loops and refuses holdings above 100%. A verified KYC file goes back for re-verification by a different Manager or Partner.</p>','party_add',{client_id:id});return;}
  if(action==='party-end'){const p=(s().parties||[]).find(x=>x.party_id===id);if(!p)return;actionForm('End this entry',field('ceased_on','Ended on *',new Date().toISOString().slice(0,10),'date','required')+area('end_reason','Why it ended, or why it was entered in error * (at least 10 characters)','',true)+'<p class="info full">The entry stays in the history. It is never deleted.</p>','party_end',{party_id:p.party_id,revision:p.revision},'End entry');return;}
  if(action==='group-edit'){const g=(s().group_profiles||[]).find(x=>x.client_id===id);actionForm('Group profile',groupFormFields({field,select,area,clientOptions:clientOptions().filter(o=>o[0]!==id),group:g}),'group_profile_save',{client_id:id,revision:g?.revision});return;}
  if(action==='reference-add'){actionForm('Add a standard, law or guidance',referenceAddFields({select,field})+'<p class="info full">It starts as Suggested. Record the Compliance Lead\'s written confirmation separately.</p>','reference_service_add',{service_code:id});return;}
  if(action==='reference-confirm'){actionForm('Record confirmation',area('source_note','Where the Compliance Lead confirmed this in writing, for example a memo and its date * (at least 10 characters)','',true)+'<p class="info full">You are recording a confirmation made by the Compliance Lead; you are not making it yourself.</p>','reference_service_confirm',{reference_id:id,rule_status:'Confirmed',revision:refRevision(id)},'Record confirmation');return;}
  if(action==='reference-retire'){actionForm('Retire this reference',area('source_note','Why it is retired * (at least 10 characters)','',true),'reference_service_confirm',{reference_id:id,rule_status:'Retired',revision:refRevision(id)},'Retire');return;}
  if(action==='licence-new'){actionForm('Add licence or permit',licenceFormFields({field,select,area,types:s().licence_types||[]})+'<p class="info full">The licence number, dates and issuer cannot be edited afterwards. If one is wrong, end the entry and add the correct one. Adding a licence does not change the KYC verification.</p>','licence_add',{client_id:id});return;}
  if(action==='licence-renew'){const l=(s().licences||[]).find(x=>x.licence_id===id);if(!l)return;actionForm('Renew licence or permit',licenceFormFields({field,select,area,types:s().licence_types||[],licence:l})+'<p class="info full">Enter the new number (it may be the same) and the new expiry date, which must be later than the current one. The old entry is ended as renewed and kept in the history.</p>','licence_add',{client_id:l.client_id,renews_licence_id:l.licence_id},'Renew');return;}
  if(action==='licence-end'){const l=(s().licences||[]).find(x=>x.licence_id===id);if(!l)return;actionForm('End this licence or permit',area('end_reason','Why it is ended: surrendered, cancelled, no longer needed, or entered in error * (at least 10 characters)','',true)+'<p class="info full">The entry stays in the history. It is never deleted.</p>','licence_end',{licence_id:l.licence_id,revision:l.revision},'End entry');return;}
  if(action==='kyc-evidence-new'){kycEvidenceNew(id);return;}
  if(action==='kyc-evidence-withdraw'){const e=(s().kyc_evidence||[]).find(x=>x.evidence_id===id);if(!e)return;actionForm('Withdraw KYC evidence',area('change_reason','Reason for withdrawing this evidence *','',true)+'<p class="info full">The record is kept in the history. If the KYC file is verified, a different Manager or Partner must verify it again.</p>','compliance_evidence_remove',{client_id:e.client_id,evidence_id:e.evidence_id,revision:e.revision},'Withdraw');return;}
  if(action==='kyc-verify'){const c=s().compliance.find(x=>x.client_id===id);actionForm('Verify KYC file','<p>Confirm that you checked the recorded KYC evidence, owners and screening. You cannot verify a file you last changed. This records your verification and approves any pending KYC change versions.</p>','compliance_verify',{client_id:id,revision:c.revision},'Verify');return;}
  if(action==='edd'){const c=s().compliance.find(x=>x.client_id===id);actionForm('Approve enhanced due diligence',area('reason','Partner conclusion and evidence *','',true),'edd_approve',{client_id:id,revision:c.revision});return;}
  if(action==='activate'||action==='finalize'){actionForm(action==='activate'?'Activate engagement':'Finalize engagement',`<p>${esc(projectName(id))}</p><p>The server will verify the required evidence and approval controls before changing the status.</p>`,action==='activate'?'engagement_activate':'engagement_finalize',{project_id:id},'Confirm');return;}
  if(action==='attendance-day'){document.dispatchEvent(new CustomEvent('pcl-attendance',{detail:{kind:'day',id}}));return;}
  if(action==='my-attendance'){corrections={};await ctx.openTime?.('My HR / Attendance');return;}
  if(action==='correction-new'){askCorrection(id&&!/^\d{4}-/.test(id)?findPeopleRow('attendance','attendance_id',id):null,/^\d{4}-/.test(id)?id:'');return;}
  if(action==='correction-withdraw'){modal('Withdraw this correction?',form('<p class="full">The day stays as it is. You can ask again.</p>','Withdraw'),()=>request({action:'attendance_correction_withdraw',correction_id:id}),correctionsChanged,{refreshWorkspace:false});return;}
  if(action==='correction-decide'){const c=corrections.team?.rows?.find(x=>x.correction_id===id);if(!c)throw Error('Reopen this page to decide.');
   modal('Decide on a correction',correctionsView([{...c,status:'Shown'}],{team:true,button:()=>''}).replace('<details class="settings-fold" >','<details class="settings-fold" open>').replace(/<summary>.*?<\/summary>/,'<summary>What is asked</summary>')+form(select('decision','Your decision *',[['Approve','Approve: the day takes the corrected times'],['Decline','Decline: the day stays as it is']])+area('note','How you decided *','',true),'Save'),
    f=>request({action:'attendance_correction_decide',correction_id:id,...val(f)}),correctionsChanged,{refreshWorkspace:false});return;}
  if(action==='leave-new'){actionForm('Request leave',select('leave_type','Leave type',['Annual','Sick','Study','Maternity / Paternity','Unpaid'],'Annual')+field('starts_on','First day',today(),'date','required')+field('ends_on','Last day',today(),'date','required')+area('reason','Reason *','',true)+'<p class="info full">Any overlap with 15 January–30 April requires Partner review. Working days follow the hours of your office, without public holidays. The reviewer checks your leave entitlement.</p>','leave_request');return;}
  if(action==='leave-review'){const l=findPeopleRow('leave','leave_id',id);if(!l)throw Error('Reopen the leave entry to review it.');modal('Review leave',form(`<p>${esc(staffName(l.staff_id))} · ${shortDate(l.starts_on)} – ${shortDate(l.ends_on)}</p>`+select('status','Decision',['Approved','Rejected'],'Approved')+area('review_note','Review / cover arrangements * (at least 10 characters)','',true)+check('capacity_acknowledged','I have checked fieldwork assignments and arranged cover')),f=>request({action:'leave_review',...val(f),leave_id:id,revision:l.revision,capacity_acknowledged:f.has('capacity_acknowledged')}));return;}
  if(action==='attendance-correct'){const t=findPeopleRow('attendance','attendance_id',id);if(!t)throw Error('Reopen the attendance entry to correct it.');actionForm('Approve attendance correction',field('clock_out','Correct clock-out · include +03:00 offset *',date(t.work_date)+'T17:00:00+03:00','text','required')+area('reason','Correction reason *','',true),'attendance_correct',{attendance_id:id,revision:t.revision});return;}
  if(action==='credential-new'){actionForm('Add credential / CPD',select('credential_type','Type',['CPA paper','ICPAK membership','CPD','Degree','Induction'],'CPD')+field('description','Description *','','text','required')+select('status','Status',['In progress','Passed','Expired'],'Passed')+field('issue_date','Earned / issued',today(),'date','required')+field('expiry_date','Expiry (if applicable)','','date')+field('cpd_hours','CPD hours',0,'number','min="0" step="0.25"')+select('cpd_kind','Kind of CPD hours',['Structured','Unstructured'],'','Not stated')+select('cpd_service_code','Service it relates to (optional)',(d().services||[]).map(x=>[x.service_code,x.service_name]),'','None')+field('evidence_reference','Certificate / evidence reference *','','text','required'),'credential_add');return;}
  if(action==='credential-verify'){const c=findPeopleRow('credentials','credential_id',id);if(!c)throw Error('Reopen the credential to verify it.');actionForm('Verify credential',`<p>${esc(c.description)} · ${esc(c.evidence_reference)}</p>`,'credential_verify',{credential_id:id,revision:c.revision},'Confirm verified');return;}
  if(action==='roster'||action==='performance'){const opts=d().assignments.map(a=>[a.project_id+'|'+a.staff_id,projectName(a.project_id)+' · '+staffName(a.staff_id)]);modal(action==='roster'?'Schedule fieldwork':'Engagement feedback',form(select('assignment','Project team member',opts)+(action==='roster'?field('starts_on','From',today(),'date','required')+field('ends_on','Through',today(),'date','required')+field('allocation_percentage','Allocation %',100,'number','required min="1" max="100"'):field('technical_score','Technical knowledge · 1–5',3,'number','required min="1" max="5"')+field('punctuality_score','Punctuality · 1–5',3,'number','required min="1" max="5"')+field('workpaper_score','Working paper quality · 1–5',3,'number','required min="1" max="5"')+area('comments','Feedback *','',true))),f=>{const [project_id,staff_id]=String(f.get('assignment')).split('|');return request({action:action==='roster'?'roster_save':'performance_add',...val(f),project_id,staff_id});});return;}
  if(action==='ticket-new'){actionForm('New support ticket',field('subject','Subject *','','text','required')+select('category','Category',['IT','Audit software','Tax','Billing','Client documents','Attendance'],'IT')+select('priority','Priority',['Low','Medium','High','Critical'],'Medium')+select('project_id','Related project',projectOptions())+select('assigned_to','Support reviewer',[...new Map(d().candidates.filter(x=>['PARTNER','MANAGER','SUPERVISOR'].includes(x.category_code)).map(x=>[x.staff_id,x.full_name])).entries()])+area('description','Issue and assistance needed *','',true),'ticket_add');return;}
  if(action==='ticket'){const r=await request({action:'ticket_read',ticket_id:id}),t=r.ticket;actionForm('Ticket ALC-'+t.ticket_number,`<p><b>${esc(t.subject)}</b></p><p>${esc(t.description)}</p><div class="full">${r.replies.map(x=>`<p><b>${esc(staffName(x.staff_id))}</b>: ${esc(x.message)}</p>`).join('')}</div>`+select('status','Status',['Open','In progress','Pending requester','Resolved','Closed'],t.status)+area('message','Reply *','',true),'ticket_reply',{ticket_id:id,revision:t.revision});return;}
  if(action==='tax-workflow'){const w=(d().task_procedures||[]).find(w=>w.case_id===id);if(w){if($('#editor').open)$('#editor').close();ctx.openTask(w.task_id);}else modal('Link the filing task first','<p>Open the correct filing task workspace, choose Set up procedure and link this tax computation. Then log written approval, filing evidence and payment verification there.</p>');return;}
  if(action==='tax-list'){taxList();return;}if(action==='tax-new'){const available=ctx.filtered().projects,initialProject=available.length===1?available[0].project_id:'',body=select('project_id','Project',projectOptions(),initialProject)+select('kind','Tax computation',taxConfig.kinds,'VAT')+field('starts_on','Period start','','date','required')+field('ends_on','Period end','','date','required')+'<p id="taxPeriodDefaultNote" class="muted full" role="status"></p>'+field('kra_due_date','KRA return due date (statutory)','','date')+'<p id="taxDueDateNote" class="muted full" role="status"></p>'+check('itax_confirmed','I confirm this matches the KRA iTax calendar')+check('use_task_date_fallback','Use Task Date Fallback: the due date is left blank on purpose')+field('fallback_reason','Why is the KRA date not entered? (only for the fallback)','','text')+'<p class="info full">Confirm the dates against the client’s reporting period before saving. The KRA due date is suggested for you to check; the period cannot be opened until the Tax Lead, a Manager or a Partner confirms it. Creating the period does not calculate or file a return.</p>';actionForm('New tax review period',body,'tax_create',{},'Confirm Due Dates and create period');const periodForm=$('#editForm'),refreshDates=()=>{const project=d().projects.find(p=>p.project_id===periodForm.elements.project_id.value),client=d().clients.find(c=>c.client_id===project?.client_id)||{},period=defaultTaxReportingPeriod(periodForm.elements.kind.value,client,today());periodForm.elements.starts_on.value=period.starts_on;periodForm.elements.ends_on.value=period.ends_on;$('#taxPeriodDefaultNote').textContent=period.basis;refreshDue();},refreshDue=async()=>{const kind=periodForm.elements.kind.value,starts=periodForm.elements.starts_on.value,ends=periodForm.elements.ends_on.value,project=periodForm.elements.project_id.value,suggestion=suggestedKraDueDate(kind,ends);periodForm.elements.kra_due_date.value=suggestion.date;$('#taxDueDateNote').textContent=suggestion.rule;
  // Annual dates come from the firm's annual due-date rules (months after the period end), so they are looked up on the server.
  if(['Company','Individual','Partnership'].includes(kind)&&project&&starts&&ends){try{const r=await request({action:'due_date_state',project_id:project,kind,starts_on:starts,ends_on:ends});
   if(periodForm.elements.kind.value!==kind||periodForm.elements.ends_on.value!==ends)return;const s=r.state||{};
   periodForm.elements.kra_due_date.value=s.kra_due_date?String(s.kra_due_date).slice(0,10):s.suggested_due_date?String(s.suggested_due_date).slice(0,10):'';
   $('#taxDueDateNote').textContent=s.suggested_due_date?`Suggested: ${s.suggestion_rule}.${s.internal_suggestion?' Suggested internal date: '+String(s.internal_suggestion).slice(0,10)+'.':''} Check it against the KRA iTax calendar before confirming.`:'No annual rule gives a date for this period. Enter the KRA due date from the iTax calendar, or leave it blank and use the task-date fallback.';}catch(e){}}};periodForm.elements.ends_on.addEventListener('change',refreshDue);periodForm.elements.project_id.addEventListener('change',refreshDates);periodForm.elements.kind.addEventListener('change',refreshDates);refreshDates();return;}
  if(action==='tax-preview'){const r=await request({action:'tax_preview',...$('#editorBody')._previewPayload()}),sa=r.source_application,positionReady=!(r.issues||[]).length;$('#calculationPreview').innerHTML=exceptionsNotice(r.client_exceptions,esc)+etimsAddback(r.result,r.unsupported)+(r.annual_warnings?.length?`<div class="page-alert wait" role="status"><p><b>Still open for this year.</b> These are warnings and do not stop the return.</p><ul>${r.annual_warnings.map(x=>`<li>${esc(x.text)}</li>`).join('')}</ul></div>`:'')+(positionReady?table(['Metric','Calculated value'],Object.entries(r.result).filter(([,v])=>!Array.isArray(v)&&(v===null||typeof v!=='object')).map(([k,v])=>[esc(k.replaceAll('_',' ')),esc(v)])):'<p class="info"><b>Not ready</b> — required source inputs, posted ledger balances or review controls are incomplete. No tax due should be inferred from a zero or partial preview.</p>')+(positionReady?movementPanel({kind:r.kind,movement:r.result?.credit_movement,esc,money,table}):'')+pendingNote({kind:r.kind,pending:r.pending_credit,esc,money})+(sa?`<p><b>Annual Source & Application:</b> ${sa.balanced?'balanced':'review required'} · sources ${money(sa.source_total)} · applications ${money(sa.application_total)} · difference ${money(sa.difference)} · TB difference ${money(sa.trial_balance_difference)}</p>${table(['Supporting document','Status'],(sa.requirements||[]).map(x=>[esc(x.label),esc(x.status||'Check applicability')]))}`:'')+`<p>Applied rules: ${esc(r.applied_rates.map(x=>x.rate_key).join(', '))}</p><ul>${r.issues.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>${configureLinksHtml(r.issues,'the tax calculation',esc)}`;return;}
  if(action==='tax-open'){taxPage=0;reviewCase='';await taxOpen(id);return;}if(action==='tax-next'||action==='tax-prev'){taxPage+=action==='tax-next'?1:-1;await taxOpen(id);return;}
  if(action==='tax-remove-rejected'){const t=$('#editorBody')._tax,up=(t?.rejected_uploads||[]).find(x=>x.document_id===id),caseId=t?.case?.case_id;if(!up||!caseId){notice('That upload is no longer listed. Refresh and try again.',true);return;}
   modal('Remove rejected upload',form(`<p class="info full"><b>${esc(up.file_name)}</b><br>All ${esc(String(up.rejected_count))} row(s) were rejected and nothing was staged from it. This removes it from the active list and from this period's rejected-row count. The file and its history remain in Archived sources.</p><label class="full">Why is this upload being removed? *<textarea name="reason" required minlength="3" maxlength="1000" placeholder="For example, replaced by the corrected file"></textarea></label><label class="full"><input name="confirm_remove" type="checkbox" required> I confirm a corrected file replaces this upload, or it is not needed.</label>`,'Remove this upload'),f=>request({action:'document_archive',document_id:id,reason:f.get('reason'),confirmed:f.has('confirm_remove')}),async()=>{notice('Removed from the active list. It stays in Archived sources.');await taxOpen(caseId);});return;}
  if(action==='tax-edit'){
   const [computation]=await Promise.all([
    $('#editorBody')._tax||request({action:'tax_read',case_id:id}),
    ctx.ensureWorkspaceSection?.('document_register')
   ]);
   taxEdit(id,computation);return;
  }
  if(action==='tax-submit'||action==='tax-approve'||action==='tax-file'){const r=await request({action:'tax_read',case_id:id}),c=r.case;actionForm(action==='tax-submit'?'Submit tax case':action==='tax-file'?'Record actual filing date':'Review tax case',action==='tax-submit'?'<p>Submit the complete computation and source review for Supervisor / Manager review.</p>'+area('return_note','Return note for the reviewer * (at least 10 characters: what the return covers, anything to look at)','',true):action==='tax-file'?field('filing_date','Actual filing date *',today(),'date','required'):(c.return_note?`<p class="info full"><b>Preparer’s return note:</b> ${esc(c.return_note)}</p>`:'')+(c.prepared_by===d().me.staff_id?`<p class="info full">${esc(SELF_APPROVAL_WARNING)} The firm’s Sole Practitioner Exemption is on and you are its only active Partner, so you may lock this return yourself. You cannot return it to yourself.</p>`+select('status','Decision',['Locked'],'Locked')+area('review_note','Review conclusion *','',true)+area('self_approval_reason','Partner override: why no other Manager or Partner can review this return (20+ characters) *','',true):(leader()?'':'<p class="info full">A Manager or a Partner approves a return. You may return it to the preparer.</p>')+select('status','Decision',leader()?['Locked','Returned']:['Returned'],leader()?'Locked':'Returned')+area('review_note','Review conclusion / return reason *','',true)),action==='tax-approve'?'tax_review':action.replace('-','_'),{case_id:id,revision:c.revision});return;}
  if(action==='tax-open-items'){const r=await request({action:'tax_read',case_id:id});actionForm('Go ahead with open items',openItemsForm(r.open_items,{area,money}),'tax_open_items',{case_id:id,revision:r.case.revision});return;}
  if(action==='tax-amend'){actionForm('Amend a filed return',`<p class="info full">The filed return and its source rows (eTIMS uploads, bank statements) are never reopened or edited. This starts a new, numbered amendment draft linked to it that holds adjustments only. It needs its own review, written client approval and filing record (iTax acknowledgment or an approved exception).</p>`+area('reason','What is being corrected, and why? *','',true),'tax_amend',{case_id:id},'Start amendment');return;}
  if(action==='tax-legal-bases'&&leader()){await taxConfig.openLegalBases(()=>taxOpen(id));return;}
  if(action==='tax-bulk'){
   const rows=$('#editorBody')._tax.rows;
   const selected=new Set([...document.querySelectorAll('[data-tax-pick]:checked')].map(x=>x.dataset.taxPick));
   reviewImportRows(rows.filter(row=>selected.has(row.row_id)),()=>taxOpen(id));
   return;
  }
  if(action==='tax-row'){
   const r=$('#editorBody')._tax,x=r.rows.find(x=>x.row_id===id),cost=['Purchases','Expenditure','Non-eTIMS'].includes(x.dataset),vatMonth=x.normalized.return_month||x.normalized.date;
   const credit=x.prior_period_credit?`<p class="info full"><b>Prior-period credit.</b> Original invoice ${esc(x.normalized.original_invoice||'')} dated ${esc(shortDate(x.normalized.original_invoice_date))}. ${x.credit_check_current?'Supervisor check recorded. A different Manager or Partner approves.':'A Supervisor must check the original invoice and which period the credit affects.'}</p>`:'';
   const claim=x.credit_check_current?x.credit_claim_evidence:null;
   const claimSummary=claim?`<p class="info full">Original VAT claimed ${money(claim.original_vat_claimed)} · Deductible share ${esc(claim.deductible_share)}% · Receipt month ${esc(claim.receipt_month)} · Evidence ${esc(claim.evidence_reference)}</p>`:x.prior_period_credit?'<p class="info full">The Supervisor must record the original VAT claim details before approval.</p>':'';
   if(x.prior_period_credit&&d().me.category_code==='SUPERVISOR'){
    const claimFields=field('original_vat_claimed','Original VAT actually claimed (KES) *',claim?.original_vat_claimed??'','number','required min="0" step="0.01"')
     +field('credit_deductible_share','Deductible share for this credit (%) *',claim?.deductible_share??'','number','required min="0" max="100" step="0.0001"')
     +field('credit_receipt_month','Confirmed credit receipt month *',claim?.receipt_month??'','month','required')
     +field('credit_claim_reference','Original return or VAT claim evidence reference *',claim?.evidence_reference??'','text','required maxlength="500"');
    actionForm('Check prior-period credit',credit+claimFields+area('reason','Original invoice evidence and period checked *','',true),'tax_row_review',{row_id:id,revision:x.revision,credit_check:true},'Record Supervisor check',()=>taxOpen(r.case.case_id));return;
   }
   const periodCheck=cost?`<p class="info full"><b>Invoice date:</b> ${shortDate(x.normalized.date)} · <b>Client VAT reporting month:</b> ${shortDate(vatMonth)}. Keep the source invoice date unchanged. Confirm the actual supply period, required documentation and supplier declaration. Section 17(2)’s six-month proviso applies only when its conditions are met.</p>`:'';
   actionForm('Review source row',credit+claimSummary+`<p>${esc(x.dataset)} · ${esc(x.normalized.invoice||x.normalized.reference)} · ${x.dataset==='Non-eTIMS'?'No VAT applies to non-eTIMS expenditure':'VAT '+money(x.normalized.vat)}</p>${x.dataset==='Non-eTIMS'?'':periodCheck}`+select('decision','Reviewer decision',cost?['Eligible','Excluded','Unresolved']:['Confirmed','Unresolved'],x.decision||'Unresolved')+(x.dataset!=='Bank'&&x.dataset!=='Non-eTIMS'?select('vat_rate_key','VAT treatment / period rule',s().rates.filter(t=>t.tax_type==='VAT'&&!t.is_test&&!/^QA/i.test(t.rate_key)&&t.parameters.treatment!=='Withholding').map(t=>[t.rate_key,t.label+' · '+t.status]),x.vat_rate_key)+area('vat_difference_reason','Explanation if imported VAT differs from the rule',x.vat_difference_reason||''):'')+(cost?select('income_treatment','Income-tax classification',['Allowable','Disallowable','Capital','Inventory','Review'],x.income_treatment||'Review'):'')+(cost?field('deductible_percentage','Deductible share %',claim?.deductible_share??(x.deductible_percentage||0),'number','min="0" max="100" step="0.0001"'):'')+(cost&&x.dataset!=='Non-eTIMS'?select('input_attribution','Used for (VAT Act s.17(6)) · needed when the client also makes exempt supplies',USED_FOR_OPTIONS,x.input_attribution||'',USED_FOR_BLANK):'')+area('reason','Evidence, legal basis and reconciliation *','',true),'tax_row_review',{row_id:id,revision:x.revision},'Confirm decision',()=>taxOpen(r.case.case_id));return;
  }
  if(action==='tax-finding'){const c=s().tax_cases.find(x=>x.case_id===id);actionForm('Raise tax finding',area('summary','Finding and required action *','',true),'tax_finding_add',{project_id:c.project_id,case_id:id});return;}
  if(action==='finding-resolve'){const f=$('#editorBody')._tax.findings.find(x=>x.finding_id===id);actionForm('Resolve finding',`<p>${esc(f.summary)}</p>`+area('resolution','Resolution and evidence *','',true),'tax_finding_resolve',{finding_id:id,revision:f.revision});return;}
  if(action==='tax-tot3'){const r=await request({action:'suite_export',kind:'Tax',format:'tot3',record_id:id});download(r);return;}
  if(action==='tax-vat3'){const r=await request({action:'suite_export',kind:'Tax',format:'vat3',record_id:id});download(r);return;}
  if(action==='tax-export'||action==='kyc-export'){const r=await request({action:'suite_export',kind:action==='tax-export'?'Tax':'KYC',record_id:id});download(r);return;}
 }
 const round=v=>Math.round((v+Number.EPSILON)*100)/100;
 function download(r){const bytes=Uint8Array.from(atob(r.base64),c=>c.charCodeAt(0)),u=URL.createObjectURL(new Blob([bytes],{type:r.mime})),a=document.createElement('a');a.href=u;a.download=r.name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
 function reviewImportRows(list,onReturn){
  if(!editor())throw Error('Only an independent Supervisor, Manager or Partner reviews source rows.');
  if(!list.length)throw Error('Tick the source rows to review first.');
  const cost=list.map(x=>['Purchases','Expenditure','Non-eTIMS'].includes(x.dataset));
  if(cost.some(Boolean)&&!cost.every(Boolean))throw Error('Review cost rows separately from sales and other rows.');
  const nonEtims=list.filter(x=>x.dataset==='Non-eTIMS').length;
  if(nonEtims&&nonEtims!==list.length)throw Error('Review Non-eTIMS rows separately from eTIMS rows.');
  const isCost=cost[0],vat=money(list.reduce((sum,x)=>sum+Number(x.normalized.vat||0),0));
   modal(`Review ${list.length} source row${list.length===1?'':'s'} together`,form(`<p class="info full"><b>${list.length} row${list.length===1?'':'s'} selected</b> · VAT ${esc(vat)}. One decision is recorded on every selected row under your own name, each row keeps its own source revision, and if any row cannot take this decision nothing is saved. You cannot review rows you imported.</p>`+select('decision','Reviewer decision',isCost?['Eligible','Excluded','Unresolved']:['Confirmed','Unresolved'],'Unresolved')+(list.every(x=>x.dataset!=='Bank')&&!list.every(x=>x.dataset==='Non-eTIMS')?select('vat_rate_key','VAT treatment / period rule',s().rates.filter(t=>t.tax_type==='VAT'&&!t.is_test&&!/^QA/i.test(t.rate_key)&&t.parameters.treatment!=='Withholding').map(t=>[t.rate_key,t.label+' · '+t.status]),''):'')+(isCost?select('income_treatment','Income-tax classification',['Allowable','Disallowable','Capital','Inventory','Review'],'Review')+field('deductible_percentage','Deductible share %',0,'number','min="0" max="100" step="0.0001"')+(nonEtims?'':select('input_attribution','Used for (VAT Act s.17(6)) · needed when the client also makes exempt supplies',USED_FOR_OPTIONS,'',USED_FOR_BLANK)):'')+area('reason','Evidence, legal basis and reconciliation (recorded on every row) *','',true),`Save ${list.length} review${list.length===1?'':'s'}`),f=>request({action:'tax_row_review_batch',rows:list.map(x=>({row_id:x.row_id,revision:x.revision})),...val(f)}),async()=>{notice(`${list.length} row${list.length===1?'':'s'} reviewed.`);await onReturn();},{refreshWorkspace:false,pendingLabel:'Reviewing…',pendingMessage:'Recording the review on every selected row.',successMessage:'Reviewed.',onBack:onReturn});
 }

 async function references(){const r=await request({action:'reference_list'});modal('Private reference documents',`<div class="actions">${button('reference-new','+ Upload specification / reference')}</div><p class="muted">${d().me.category_code==='ADMIN'?'You can upload and download. A Manager or the Engagement Partner records the approval.':'Managers and the Engagement Partner only.'} Originals and approval history are retained. Files are stored privately.</p>${table(['Document / version','Status','Added / approved','Action'],r.references.map(x=>[`${esc(x.title)}<small>${esc(x.version_label)} · ${esc(x.file_name)}</small>`,badge(x.status),`${shortDate(x.uploaded_at)}<small>${shortDate(x.approved_at)}</small>`,button('reference-download','Download',x.reference_id,`data-name="${esc(x.file_name)}"`)+(x.status==='Awaiting review'&&d().me.category_code!=='ADMIN'?button('reference-approve','Record approval',x.reference_id):'')]))}`);}
 document.addEventListener('click',async e=>{const b=e.target.closest('[data-suite]');if(!b||!d())return;try{
  if(b.dataset.suite==='references')await references();
  if(b.dataset.suite==='reference-new')modal('Upload private reference',form(field('title','Title *','','text','required maxlength="200"')+field('version_label','Version *','','text','required maxlength="80"')+field('file','Word / PDF / workbook / ZIP *','','file','required accept=".docx,.pdf,.xlsx,.zip"'),'Upload reference'),f=>request(f,{file:true,uploadKind:'reference'}),references);
  if(b.dataset.suite==='reference-approve')modal('Record reference approval',form(area('approval_note','Approval decision and scope *','',true),'Approve this version'),f=>request({action:'reference_approve',reference_id:b.dataset.id,approval_note:f.get('approval_note')}),references);
  if(b.dataset.suite==='reference-download'){const blob=await request({action:'reference_download',reference_id:b.dataset.id},{blob:true}),u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=b.dataset.name||'Reference_document';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
 }catch(error){notice(error.message,true);}});
 document.addEventListener('click',async e=>{const b=e.target.closest('[data-suite]');if(!b||b.dataset.suite==='master-preview')return;try{b.disabled=true;await act(b.dataset.suite,b.dataset.id,b);}catch(err){if($('#editor').open)$('#editorNotice').textContent=err.message;else notice(err.message,true);}finally{b.disabled=false;}});
 document.addEventListener('submit',e=>{
  if(e.target.matches?.('[data-party-log-search]')){e.preventDefault();partyLogUI?.search(e.target);return;}
  if(e.target.matches?.('[data-letters-search]')){e.preventDefault();lettersUI?.search(e.target);return;}
  if(e.target.matches?.('[data-people-filter]')){e.preventDefault();const v=new FormData(e.target);lookPeople(Object.fromEntries(['staff_id','from','to'].map(k=>[k,String(v.get(k)||'')])));return;}
  if(e.target.matches?.('[data-communications-page-search]')){
   e.preventDefault();const state=getCommunicationPage(),v=new FormData(e.target);state.query=String(v.get('query')||'').trim();state.page=0;
   if(state.register==='correspondence')commLooks.correspondence={...commLooks.correspondence,channel:String(v.get('channel')||''),from:String(v.get('from')||''),to:String(v.get('to')||'')};
   invalidateCommunicationPage();ctx.render();return;
  }
  if(e.target.matches?.('[data-tax-case-search]')){
   e.preventDefault();const state=taxCaseState(),typed=new FormData(e.target);state.query=String(typed.get('query')||'').trim();packLook={...packLook,tax:String(typed.get('tax')||'')};state.page=0;
   invalidateTaxCasePage();void paintTaxCasePage();return;
  }
  if(!e.target.matches?.('[data-invoice-register-search]'))return;
  e.preventDefault();reloadList({page:0,query:String(new FormData(e.target).get('query')||'').trim()});
 });
 // A filter applies as soon as it is chosen. Each choice starts its own read, and an earlier answer that arrives late is dropped.
 document.addEventListener('change',e=>{
  const box=e.target.closest?.('[data-list-filter],[data-list-column]');if(!box||!box.closest('[data-invoice-register]')||!d())return;
  const state=invoiceRegisterState(),name=box.dataset.listFilter,save=change=>saveListPrefs(globalThis.localStorage,d().me.staff_id,state.register,change);
  if(box.dataset.listColumn){const column=box.dataset.listColumn;invoiceRegister={...state,prefs:save({hidden:[...state.prefs.hidden.filter(h=>h!==column),...(box.checked?[]:[column])]})};ctx.render();return;}
  if(name==='saved'){const view=state.prefs.saved.find(x=>x.name===box.value);if(view)filterList(view.filters);return;}
  if(name==='size')state.prefs=save({size:Number(box.value)});
  if(name==='from'&&state.filters.to&&box.value>state.filters.to||name==='to'&&box.value&&state.filters.from>box.value){notice('The end date must be on or after the start date.',true);ctx.render();return;}
  filterList({[name]:name==='view'?box.value||'all':box.value});
 });
 // Finance & Billing search: narrows the open list by number, client, firm or reference without reloading.
 document.addEventListener('input',e=>{const box=e.target.closest?.('[data-finance-search]');if(!box)return;const q=box.value.trim().toLowerCase(),list=box.closest('.finance-area')?.querySelector('[data-finance-list]');if(!list)return;for(const tr of list.tBodies[0].rows)tr.hidden=!!q&&!String(tr.dataset.search||'').includes(q);});
 function openTaxReference(id){taxPage=0;reviewCase='';return taxOpen(id);}
 function openFinanceReference(kind,id,record,related){
  adoptFinanceRecord(kind,record,related);
  return kind==='creditnote'?creditOpen(id):paymentOpen(id);
 }
 return {openPage:(action,id)=>act(action,id),docReview,chat,finance,paintFinance,invalidateInvoicePage,communications,prepareCommunications,paintCommunications,invalidateCommunicationPage,settings,hr,paintPeople,invalidatePeoplePage,button,taxList,taxReturns,prepareTaxArea,paintTaxDue,invalidateTaxCasePage,openTaxReference,myApprovalsCard:()=>myApprovals.card(),ownerMatrixCard:()=>taxRoles.leadsCard()+ownerMatrix.card(),rightsCard,paintSettings,tabOf,setTab,reviewImportRows,openFinanceReference,openReference,openInvoiceReference:invoice,kra,incoming,forensic,deadlines};
}

