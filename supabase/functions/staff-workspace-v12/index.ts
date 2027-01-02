import {workList} from './work-list-rules.mjs';
import {clientProfileRegisterRights,readClientProfilePage} from './client-profile-pages.ts';
import {peoplePageRights,peopleKind,readPeoplePage} from './people-pages.ts';
import {financeRegisterRights,readFinanceRegisterPage} from './finance-register-page.ts';
import {operationalControlRead} from './operational-control-actions.ts';
import {retrieveWhatsAppMedia} from './whatsapp-media.mjs';
import {checkReceivedFile} from './received-file-safety.mjs';
import {readFinanceInvoicePage} from './finance-invoice-page.ts';
import {listFilters,EXPORT_LIMIT} from './finance-list-rules.mjs';
import {financeListFile} from './finance-list-export.ts';
import {yearEndMonth,yearEndDayFor,YEAR_END_MESSAGE} from './year-end-rules.mjs';
import JSZip from 'jszip';
import release from './release.json' with {type:'json'};
import {allowsPartnerRecoveryLink,partnerRecoveryConfig,sendPartnerRecoveryEmail} from './partner-recovery.mjs';
import {periodImportAction} from './period-import-actions.ts';
import {findRetriedUpload,bankRemovalFacts} from './upload-safety.ts';
import {bankRemoval,bankRemovalMessage} from './upload-safety-rules.mjs';
import {withholdingAction} from './withholding-actions.ts';
import {orphanCreditAction} from './orphan-credit-actions.ts';
import {nonEtimsAction} from './non-etims-actions.ts';
import {legacySalesAction} from './legacy-sales-actions.ts';
import {salesAmendAction} from './sales-amend-actions.ts';
import {referenceAction} from './reference-actions.ts';
import {staffRightsAction} from './staff-rights-actions.ts';
import {discussionAction} from './discussion-actions.ts';
import {pushAction,pushConfig} from './push-actions.ts';
import {dispatchPushes} from './push-dispatch.mjs';
import {socialAction} from './social-actions.ts';
import {socialUnreadBadge} from './workspace-messenger-badge.mjs';
import {META_WEBHOOK_PATH,handleMetaWebhook,socialStore,socialNotify} from './social-webhook.mjs';
import {requestBucket,beforeSignInBucket,networkAddress,REQUEST_LIMIT_MESSAGE,SIGN_IN_LIMIT_PER_ADDRESS,SIGN_IN_LIMIT_PER_LOGIN} from './request-limit-rules.mjs';
import {offlineDraftAction} from './offline-draft-actions.ts';
import {communicationFollowupAction} from './communication-followup-actions.ts';
import {contactIndexAction} from './contact-index-actions.ts';
import {partyLogAction} from './party-log-actions.ts';
import {libraryAction,libraryFile,libraryUpload} from './library-actions.ts';
import {discardAttachment,downloadAttachment,readAttachmentUpload,storeAttachment,sweepAttachments,extendAttachment,keepAttachment} from './messenger-attachments.ts';
import {BULK_MIME_TYPES} from './bulk-file-rules.mjs';
import {taxPeriodAction} from './tax-period-actions.ts';
import {improvementAction} from './improvement-actions.ts';
import {reviewQueueAction} from './review-queue.ts';
import {handoverAction} from './handover-actions.ts';
import {teamAction} from './team-actions.ts';
import {holidayAction} from './holiday-actions.ts';
import {officeHoursAction} from './office-hours-actions.ts';
import {timeWeekAction} from './time-weeks.ts';
import {attendanceCorrectionAction} from './attendance-corrections.ts';
import {workloadAction} from './workload-actions.ts';
import {teamQueueAction} from './team-queue-actions.ts';
import {workAction} from './work-actions.ts';
import {projectRegisterAction} from './project-register-actions.ts';
import {clientVaultAction,clientVaultAccess} from './client-vault-actions.ts';
import {clientLifecycleAction} from './client-lifecycle-actions.ts';
import {kycProposalAction} from './kyc-upload-actions.ts';
import {reminderAction} from './reminder-actions.ts';
import {projectTeamAction} from './project-team-actions.ts';
import {documentIndexAction} from './document-index-actions.ts';
import {DOC_TYPES} from './document-index-rules.mjs';
import {documentRetentionAction} from './document-retention-actions.ts';
import {viewStaffAction} from './view-staff-actions.ts';
import {addStaffNumbers} from './staff-numbers.ts';
import {documentRequestAction} from './document-request-actions.ts';
import {clientRegisterAction} from './client-register-actions.ts';
import {metricsAction} from './metrics-actions.ts';
import {escalationAction} from './escalation-actions.ts';
import {autoMapAction} from './auto-map.ts';
import {withdrawAction} from './withdraw-actions.ts';
import {procedureAction} from './procedure-actions.ts';
import {presenceAction} from './presence-actions.ts';
import {recordCommentAction} from './record-comment-actions.ts';
import {journalEvidenceAction} from './journal-evidence-actions.ts';
import {accountingAction} from './accounting-actions.ts';
import {ledgerAction} from './ledger-actions.ts';
import {purchaseLedgerAction} from './purchase-ledger-actions.ts';
import {taxConfigAction} from './tax-config-actions.ts';
import {readClientActivityPage,readTimesheetPage,readCommunicationPage,readWorkspace,readWorkspaceLanding,readWorkspaceHistory,readWorkspaceCoreSection,readWorkspaceDocumentPage,readWorkspaceLeadPage,readWorkspaceTaxCasePage,readSupervisorLeadClientIds,readPagedWorkspaceProjects} from './workspace-read.ts';
import {readWorkspaceAccessContext} from './workspace-access-context.ts';
import {workspaceModules,measureWorkspaceRead,workspaceTraceAction,createWorkspaceReadTrace} from './workspace-read-performance.mjs';
import {workspaceSections,workspaceReadSection,workspaceReadBatch,sectionAllowed,financeSectionPayload,sectionSuitePayload,HISTORY_DATA,CORE_DATA} from './workspace-section-data.mjs';
import {setupLinkState,setupLinkMessages} from './setup-link-rules.mjs';
import {managerResetTargets} from './manager-reset-targets.mjs';
import {authFactors,createSecondFactor} from './second-factor.mjs';
import {leadAction} from './lead-actions.ts';
import {leadDocumentUpload,leadDocumentFile} from './lead-document-actions.ts';
import {setupFlagsAction} from './setup-flags-actions.ts';
import {setupImportAction,setupImportStage} from './setup-import-actions.ts';
import {letterReferenceAction} from './letter-reference-actions.ts';
import {workingNotesAction} from './working-notes-actions.ts';
import {clientGlanceAction} from './client-glance-actions.ts';
import {itaxCheckAction} from './itax-check-actions.ts';
import {internalCodeAction} from './internal-code-actions.ts';
import {clientReturnsAction} from './client-returns-actions.ts';
import {taxAreaAction} from './tax-area-actions.ts';
import {taxReturnFormAction} from './tax-return-form-actions.ts';
import {taxPaymentAction} from './tax-payment-actions.ts';
import {taxLedgerAction} from './tax-ledger-actions.ts';
import {taxReportAction} from './tax-report-actions.ts';
import {taxAlertAction} from './tax-alert-actions.ts';
import {taxInstalmentAction} from './tax-instalment-actions.ts';
import {workspaceAction} from './workspace-actions.ts';
import {workbookAction} from './workbook-actions.ts';
import {importControlAction} from './import-control-actions.ts';
import {exceptionRegisterAction} from './exception-register-actions.ts';
import {today,suiteRead,suiteAction,setPdfLib,nextNumber} from './suite-actions.ts';
import {reviewListAction} from './review-list-actions.ts';
import {yearControlAction} from './year-control-actions.ts';
import {yearPrepareAction} from './year-prepare-actions.ts';
import {lettersAction,uploadLetterFile,letterUploadAction,verifyLetter,deliverLetter,openLetterLink} from './letters-actions.ts';
import * as PDFLib from 'pdf-lib';
setPdfLib(PDFLib);
setPhysicalPdfLib(PDFLib);
import {taxAction} from './tax-review-actions.ts';
import {engagementAction} from './engagement-actions.ts';
import {engagementLetterAction} from './engagement-letter-actions.ts';
import {acceptancePackAction} from './acceptance-pack-actions.ts';
import {onboardingRunAction} from './onboarding-run-actions.ts';
import {aupAction} from './aup-actions.ts';
import {kraAction} from './kra-actions.ts';
import {incomingAction} from './incoming-actions.ts';
import {deadlineAction} from './deadline-actions.ts';
import {creditAction} from './credit-actions.ts';
import {documentReviewAction} from './document-review-actions.ts';
import {clientSupportAction} from './client-support-actions.ts';
import {physicalFileAction,setPhysicalPdfLib} from './physical-file-actions.ts';
import {settingsHubAction} from './settings-hub-actions.ts';
import {settingsOverviewAction} from './settings-overview-actions.ts';
import {settingsOwnerAction} from './settings-owner-actions.ts';
import {settingsStarterProposalAction} from './settings-starter-proposals.ts';
import {starterConfirmAction} from './starter-confirm-actions.ts';
import {exciseScheduleAction} from './excise-schedule-actions.ts';
import {bankTotalsAction} from './bank-totals-actions.ts';
import {routingMapAction} from './routing-map-actions.ts';
import {firmRoutingAction} from './firm-routing-actions.ts';
import {purchaseAccountsAction} from './purchase-accounts-actions.ts';
import {workQueueAction} from './work-queue-actions.ts';
import {formDraftAction} from './form-draft-actions.ts';
import {payrollRegisterAction} from './payroll-register-actions.ts';
import {payrollReviewAction} from './payroll-review-actions.ts';
import {payrollConfirmationAction} from './payroll-confirmation-actions.ts';
import {templateLibraryAction} from './template-library-actions.ts';
import {recordReopenAction} from './record-reopen-actions.ts';
import {deleteRedoAction} from './delete-redo-actions.ts';
import {clientMasterAction} from './client-master-actions.ts';
import {amlAction} from './aml-actions.ts';
import {clientSetupAssignmentAction} from './client-setup-assignment-actions.ts';
import {clientSetupReviewAction} from './client-setup-review-actions.ts';
import {REQUEST_MAX,requestTooLarge} from './request-size.mjs';
import {readinessQueueAction,readinessWorkbook} from './readiness-queue-actions.ts';
import {clientChoicesAction} from './client-choices-actions.ts';
import {bulkSetupAction} from './bulk-setup-actions.ts';
import {onboardingMatchAction,onboardingMatchStage} from './onboarding-match-actions.ts';
import {practiceTemplateAction} from './practice-template-actions.ts';
import {statutoryFileAction} from './statutory-file-actions.ts';
import {p9Action} from './p9-actions.ts';
import {firmPayAction,firmPayFile,firmPayUpload} from './firm-pay-actions.ts';
import {wordingLibraryAction} from './wording-actions.ts';
import {kraCsvAction} from './kra-csv-actions.ts';
import {unpackItax} from './itax-workbook.mjs';
import {holdZip,itaxZipAction,pickedMessage} from './itax-zip-actions.ts';
import {assertArchiveClient} from './itax-archive-rules.mjs';
import {vatReconAction} from './vat-recon-actions.ts';
import {vatCaseAction} from './vat-case-actions.ts';
import {eligibilityAction} from './eligibility-actions.ts';
import {searchCalendarAction} from './search-calendar-actions.ts';
import {targetMeasureAction} from './target-measure-actions.ts';
import {clientYearRolloverAction} from './client-year-rollover-actions.ts';
import {payrollAccessLogAction} from './payroll-access-log.ts';
import {whtVatAction,whtVatUpload} from './wht-vat-actions.ts';
import {exportProfileAction} from './export-profile-actions.ts';
import {obligationCheckAction} from './obligation-check-actions.ts';
import {periodPackAction} from './period-pack-actions.ts';
import {serviceTemplateAction} from './service-template-actions.ts';
import {dueDateAction} from './due-date-actions.ts';
import {taxManagerAction} from './tax-manager-actions.ts';
import {forensicAction} from './forensic-actions.ts';
import {auditAction} from './audit-actions.ts';
import {suiteExport} from './suite-export.ts';
import {masterImport} from './master-import.ts';
import {applyLegalStructure,requireRightChart,classifyClientsAction} from './legal-structure-actions.ts';
import {serverKeys} from './server-keys.mjs';
import { createClient } from 'supabase';
import postgres from 'postgres';
import { HttpError,fail,text,uuid,choice,date,password,login,revision,staffInput,fileType,allowedOrigin,workspaceOrigins,sectors,statuses,documentObjectKey,assertDocumentLinks } from './validation.mjs';
import {clientFilingPrefix} from './engagement-setup-rules.mjs';
import {amlReportAction} from './aml-report-actions.ts';
import {clientScopeAction} from './client-scope-actions.ts';
import {clientOnboardingAllocationAction} from './client-onboarding-allocation-actions.ts';
import {clientTeamAction} from './client-team-actions.ts';
import {clientUnderstandingAction} from './client-understanding-actions.ts';
import {areaForStaffAction,defaultStaffAreas,effectiveStaffAreas,filterWorkspaceAccess,scopeWorkspaceRecords,staffAreaCanUse} from './staff-access-control.mjs';
import {rightsForRequest,actionRightLabel,defaultActionRights,isActionRight,filterActionWorkspace,canUseAction} from './staff-action-rights.mjs';
import {rightForAction,rightLabel,defaultStaffRights,effectiveStaffRights,isRightCode,isProposableAction} from './staff-rights-catalog.mjs';
import {createProposal,proposalAction,proposalsRead} from './proposal-actions.ts';
import {clientBatchAction,clientBatchStage} from './client-batch-actions.ts';
import {onboardingTemplateAction,onboardingTemplateStage} from './onboarding-template-actions.ts';
import {ownerBatchAction,ownerBatchStage} from './owner-batch-actions.ts';
import {clientAccountAction} from './client-account-actions.ts';
import {billingReportAction,missedBilling} from './billing-reports.ts';
import {billingFollowUpAction} from './billing-follow-up-actions.ts';
import {priorReconciliationAction} from './prior-reconciliation-actions.ts';
import {priorBillingAction,priorBillingStage} from './prior-billing-actions.ts';
import {paymentRefAction,paymentRefUpload} from './payment-ref-actions.ts';
import {clientMailConfig,sendDueNotices} from './client-mail.mjs';
import {pettyCashAction,custodianMayUse} from './petty-cash-actions.ts';
import {budgetAction} from './budget-actions.ts';
import {productivityAction} from './productivity-actions.ts';
import {kycEvidenceBatchStage} from './kyc-evidence-batch-actions.ts';
import {kycProfileBatchStage} from './kyc-profile-batch-actions.ts';
import {creditBatchStage} from './credit-batch-actions.ts';
import {proposalSelectAction} from './proposal-select-actions.ts';
import {ownerAmendStage} from './owner-amend-actions.ts';
import {monthWorkAction} from './month-work-actions.ts';
import {monthJournalsAction} from './month-journals-actions.ts';
import {monthPackAction} from './month-pack-actions.ts';
import {monthAdjustAction} from './month-adjust-actions.ts';
import {salesEntryAction} from './sales-entry-actions.ts';
import {noActivityAction} from './no-activity-actions.ts';
import {catchUpAction} from './catch-up-actions.ts';
import {prefilingAction} from './prefiling-actions.ts';
import {taxPlanAction} from './tax-plan-actions.ts';
import {kraLedgerAction} from './kra-ledger-actions.ts';
import {monthVatAction} from './month-vat-actions.ts';
import {etimsWeekAction} from './etims-week-actions.ts';
import {clientSetupPipelineAction} from './client-setup-pipeline-actions.ts';
import {handlingFirmIds,readClientEntry} from './client-entry.ts';
import {heldAfterRoleChange,heldWorkAction} from './held-work-actions.ts';
import {policiesRead,policyAction,requireAssistantEntryAuthorised} from './policy-actions.ts';

const url=Deno.env.get('SUPABASE_URL')!;
const {secret,publicKey}=serverKeys((name:string)=>Deno.env.get(name));
const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
const sql=postgres(Deno.env.get('SUPABASE_DB_URL')!,{prepare:false,max:2,idle_timeout:10,connect_timeout:10});
const BUCKET='staff-pilot-private';
// PCL Messenger push notifications. Off until the VAPID secrets are set; see docs in supabase/MESSENGER_PUSH.md.
const PUSH=pushConfig(name=>Deno.env.get(name));
// Send queued pushes after the message is committed, without holding up the sender's reply. The owner connection reads the queue
// through push_take/push_result only.
function sendQueuedPushes(){
 if(!PUSH)return;
 const work=dispatchPushes({vapid:PUSH,
  take:async(n:number)=>await sql`select * from erp_private.push_take(${n}::integer)`,
  record:async(id:string,ok:boolean,gone:boolean)=>{await sql`select erp_private.push_result(${id}::uuid,${ok},${gone})`;},
  log:(m:string,d:any)=>console.error(m,d)}).catch(()=>{console.error('push dispatch failed');});
 const rt=(globalThis as any).EdgeRuntime;if(rt?.waitUntil)rt.waitUntil(work);
}
// Where this environment's web app lives. Staging keeps its address as the default; any other project must set PCL_SITE_ORIGIN
// (and PCL_ALLOWED_ORIGINS), otherwise setup links are refused and no browser origin is allowed.
const IS_STAGING_PROJECT=url==='https://yfjiculexbzpkvtapudk.supabase.co';
// No request tracing on production. The second exact URL is the existing isolated UAT branch.
const WORKSPACE_TRACE_STAGING=IS_STAGING_PROJECT||url==='https://hvtgweqbkhkqfzcujvfe.supabase.co';
const SITE_ORIGIN=(Deno.env.get('PCL_SITE_ORIGIN')||(IS_STAGING_PROJECT?'https://backend-staging-foundation.pcl-crm.pages.dev':'')).replace(/\/+$/,'');
const SETUP_BASE=SITE_ORIGIN?SITE_ORIGIN+(IS_STAGING_PROJECT?'/staff-pilot.html':'/staff'):'';
const PARTNER_RECOVERY=partnerRecoveryConfig(name=>Deno.env.get(name),SITE_ORIGIN,IS_STAGING_PROJECT);
// Messages to clients that a person scheduled for a date. Off until PCL_CLIENT_EMAIL_FROM is set; never on in staging.
const CLIENT_MAIL=clientMailConfig((name:string)=>Deno.env.get(name),IS_STAGING_PROJECT);
let noticesChecked=0;
// Looked at every five minutes while anyone is using Nexus, after the reply, so nobody waits for it. The database hands each due message out once.
function sendScheduledNotices(){
 if(!CLIENT_MAIL||Date.now()-noticesChecked<300000)return;noticesChecked=Date.now();
 const work=sendDueNotices({config:CLIENT_MAIL,
  take:async(n:number)=>await sql`select * from erp_private.payment_ref_notice_take(${n}::integer)`,
  record:async(id:string,result:string,problem:string)=>{await sql`select erp_private.payment_ref_notice_result(${id}::uuid,${result},${problem})`;},
  log:(m:string,x:any)=>console.error(m,x)}).catch(()=>{console.error('client email dispatch failed');});
 const rt=(globalThis as any).EdgeRuntime;if(rt?.waitUntil)rt.waitUntil(work);
}
const ORIGINS=(Deno.env.get('PCL_ALLOWED_ORIGINS')||'').split(',').map(x=>x.trim()).filter(Boolean);
const ORIGIN_LIST:string[]=workspaceOrigins(ORIGINS,IS_STAGING_PROJECT);
const sha=async(s:string|Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof s==='string'?new TextEncoder().encode(s).buffer:new Uint8Array(s).buffer))).map(x=>x.toString(16).padStart(2,'0')).join('');
const nonce=()=>Array.from(crypto.getRandomValues(new Uint8Array(32))).map(x=>x.toString(16).padStart(2,'0')).join('');
const decode=(jwt:string)=>JSON.parse(atob(jwt.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
const deny=()=>fail(403,'This record or action is not available to your account.');
const leader=(a:any)=>{if(!['PARTNER','MANAGER'].includes(a.category_code))deny();};
const ORDINARY=['SUPERVISOR','ASSISTANT','INTERN'];
const staffAdmin=(a:any)=>{if(!['PARTNER','MANAGER','ADMIN'].includes(a.category_code))deny();};
const one=(rows:any[])=>{if(!rows.length)deny();return rows[0];};
async function limit(key:string,max=20,db:any=sql,message='Too many attempts. Wait 15 minutes before trying again.'){
 const hash=await sha(key);
 const [r]=await db`insert into erp_private.auth_limits(bucket_hash,window_start,attempts) values(${hash},now(),1)
 on conflict(bucket_hash) do update set attempts=case when auth_limits.window_start<now()-interval '15 minutes' then 1 else auth_limits.attempts+1 end,
 window_start=case when auth_limits.window_start<now()-interval '15 minutes' then now() else auth_limits.window_start end returning attempts`;
 if(r.attempts>max)fail(429,message);
}
function activityAge(req:Request){
 const raw=req.headers.get('x-erp-activity-age-ms');if(raw===null)return null;
 const n=Number(raw);if(!/^\d+$/.test(raw)||!Number.isSafeInteger(n)||n<0)fail(400,'Invalid activity timestamp.');return Math.min(n,2147483647);
}
function sessionReply(session:any){const claims=decode(session.access_token);return {access_token:session.access_token,refresh_token:session.refresh_token,expires_at:claims.exp,session_id:claims.session_id,idle_timeout_seconds:1800,logout_policy:'30-minute inactivity or manual sign-out'};}
async function refreshSession(req:Request,p:any){
 const age=activityAge(req),refresh=text(p.refresh_token,2048);await limit('refresh:'+await sha(refresh),12);
 const auth=createClient(url,publicKey,{auth:{persistSession:false,autoRefreshToken:false}});
 const result=await auth.auth.refreshSession({refresh_token:refresh});
 if(result.error||!result.data.session||!result.data.user)fail(401,'Your session ended. Please sign in again.');
 const session=result.data.session,claims=decode(session.access_token);
 if(claims.sub!==result.data.user.id||!claims.session_id)fail(401,'Invalid session.');
 const rows=await sql`select * from erp_private.touch_session(${claims.session_id}::uuid,${result.data.user.id}::uuid,${age}::integer,to_timestamp(${claims.exp}))`;
 if(!rows.length){await admin.auth.admin.signOut(session.access_token,'local');fail(401,'Your session is inactive or expired. Please sign in again.');}
 return sessionReply(session);
}
async function identity(req:Request,trace:any=null){
 const jwt=(req.headers.get('authorization')||'').replace(/^Bearer /,'');
 if(!jwt||jwt.length>5000)fail(401,'Sign in to continue.');
 const getUser=()=>admin.auth.getUser(jwt);
 const {data,error}=await (trace?trace.measure('auth_user',getUser):getUser());
 if(error||!data.user)fail(401,'Your session has expired. Sign in again.');
 const claims=decode(jwt);
 if(claims.sub!==data.user.id||!claims.session_id)fail(401,'Invalid session.');
 const touch=()=>sql`select * from erp_private.touch_session(${claims.session_id}::uuid,${data.user.id}::uuid,${activityAge(req)}::integer)`;
 const rows=await (trace?trace.measure('session_touch',touch):touch());
 if(!rows.length)fail(401,'Your session is inactive or expired. Sign in again.');
 return {jwt,claims,activity_age_ms:activityAge(req),trace};
}
async function scoped(id:any,work:(tx:any,a:any)=>Promise<any>){
 const trace=id.trace,queued=performance.now();
 return await sql.begin(async tx=>{
  trace?.record('scoped_connection',performance.now()-queued,true);
  const claims=async()=>{
   await tx`set local role erp_api`;
   await tx`select set_config('request.jwt.claims',${JSON.stringify(id.claims)},true)`;
  };
  await (trace?trace.measure('scoped_claims',claims):claims());
  const actor=()=>tx`select (erp_private.actor()).*`;
  const [a]=await (trace?trace.measure('scoped_actor',actor):actor());
  if(!a?.staff_id)fail(401,'Sign in again. Your account may be inactive, or two-step sign-in may not be finished.');
  trace?.setRole(a.category_code);
  return work(tx,a);
 });
}
async function logAdmin(tx:any,authId:string|null,action:string,key:string,detail:any,before:any=null){
 await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,before_values,after_values)
 values(${authId},current_user,'staff_access',${action},${key},${before===null?null:tx.json(before)},${tx.json(detail)})`;
}
async function restrictedAreas(tx:any,staffId:string){
 return (await tx`select area_code from erp_private.staff_area_restrictions where staff_id=${staffId} order by area_code`).map((r:any)=>r.area_code);
}
async function restrictedRights(tx:any,staffId:string){
 return (await tx`select right_code from erp_private.staff_right_restrictions where staff_id=${staffId} order by right_code`).map((r:any)=>r.right_code);
}
// A function switched off for this person is refused before the handler runs. The handler still applies the role, scope and review rules.
async function requireStaffRight(tx:any,a:any,action:string){
 const need=rightForAction(action);if(!need)return;
 if((await restrictedRights(tx,a.staff_id)).includes(need))fail(403,`Your access to “${rightLabel(need)}” has been switched off. Ask a Manager or Partner to restore it.`);
}
async function requireActionRight(tx:any,a:any,p:any,restricted?:string[]){
 const needs=rightsForRequest(p,areaForStaffAction(p?.action));
 if(!needs.length)return;
 const denied=restricted??await restrictedRights(tx,a.staff_id);
 const blocked=needs.find(code=>denied.includes(code));
 if(blocked)fail(403,`Your access to “${actionRightLabel(blocked)}” has been switched off.`);
}
const accessStamp=(areas:string[],rights:string[])=>JSON.stringify([[...areas].sort(),[...rights].sort()]);
async function requireStaffArea(tx:any,a:any,area:string,action=''){
 const denied=await restrictedAreas(tx,a.staff_id);
 // The holder of a petty cash float may use the petty cash steps for it without the Finance & Billing area.
 if(!staffAreaCanUse(a.category_code,denied,area)&&!(area==='billing_wip'&&await custodianMayUse(tx,a,action,denied)))deny();
}
async function canManageStaffRecord(tx:any,a:any,target:any){
 if(target.staff_id===a.staff_id)fail(403,'Ask another Engagement Partner to manage your own access.');
 if(a.category_code==='ADMIN'){if(!ORDINARY.includes(target.category_code))deny();return;}
 const [scope]=await tx`select (erp_private.manages(${target.staff_id}::uuid) or erp_private.manager_staff_scope(${target.staff_id}::uuid)) as allowed`;
 if(!scope?.allowed)deny();
 if(a.category_code==='MANAGER'&&['PARTNER','MANAGER'].includes(target.category_code))deny();
}
async function credentialLinkState(tx:any,row:any){
 if(!allowsPartnerRecoveryLink(row,PARTNER_RECOVERY?.staffId))return 'unavailable';
 const state=setupLinkState(row);
 if(state!=='ready'||!['MANAGER','PARTNER'].includes(row.category_code)||!row.issued_by||row.issued_by===row.staff_id)return state;
 // A delegated link must never reset a Partner account after a promotion.
 const [issuer]=await tx`select staff_id,category_code from erp_private.staff_members
  where staff_id=${row.issued_by} and access_status='Active' and deleted_at is null
  and (contract_end_date is null or contract_end_date>=(now() at time zone 'Africa/Nairobi')::date)`;
 if(issuer?.category_code==='PARTNER')return state;
 if(issuer?.category_code!=='MANAGER'||row.category_code!=='MANAGER')return 'unavailable';
 const allowed=staffAreaCanUse(issuer.category_code,await restrictedAreas(tx,issuer.staff_id),'staff_access')
  &&canUseAction(await restrictedRights(tx,issuer.staff_id),{action:'account_link'},'staff_access');
 return allowed&&(await managerResetTargets(tx,issuer.staff_id,row.staff_id)).length?state:'unavailable';
}
async function setupStatus(p:any){
 const token=text(p.token,64);
 if(!/^[a-f0-9]{64}$/.test(token))fail(400,setupLinkMessages.unavailable);
 const hash=await sha(token);await limit('setup-status:'+hash,40);
 const [row]=await sql`select t.staff_id,t.issued_by,t.expires_at,t.consumed_at,t.revoked_at,t.expires_at<=now() as expired,
 s.category_code,s.access_status,s.deleted_at,(s.contract_end_date is null or s.contract_end_date>=(now() at time zone 'Africa/Nairobi')::date) as contract_current
 from erp_private.setup_tokens t join erp_private.staff_members s on s.staff_id=t.staff_id where t.token_hash=${hash}`;
 const state=await credentialLinkState(sql,row);
 return {state,message:setupLinkMessages[state],expires_at:state==='ready'?row.expires_at:null};
}
// Supabase Auth refuses passwords known from data leaks. The setup link stays usable, so the person can choose another.
function setupFailed(error:any):never{
 if(error?.code==='weak_password')fail(400,'That password is too weak or has appeared in a data leak elsewhere. Choose a different one.');
 throw new Error('Account setup failed');
}
async function setup(p:any){
 const token=text(p.token,64),pass=password(p.password);
 if(!/^[a-f0-9]{64}$/.test(token))fail(400,setupLinkMessages.unavailable);
 await limit('setup:'+token,8);
 const hash=await sha(token);
 await sql.begin(async tx=>{
  const [link]=await tx`select staff_id,issued_by from erp_private.setup_tokens where token_hash=${hash}`;
  if(!link)fail(400,setupLinkMessages.unavailable);
  // Serialize with issuance and staff changes before locking the token.
  const staffIds=link.issued_by?[link.staff_id,link.issued_by]:[link.staff_id];
  await tx`select staff_id from erp_private.staff_members where staff_id=any(${staffIds}::uuid[]) order by staff_id for update`;
  const rows=await tx`select t.*,s.auth_user_id,s.login_id,s.category_code,s.access_status,s.contract_end_date,s.deleted_at,t.expires_at<=now() as expired,
  (s.contract_end_date is null or s.contract_end_date>=(now() at time zone 'Africa/Nairobi')::date) as contract_current
  from erp_private.setup_tokens t join erp_private.staff_members s on s.staff_id=t.staff_id where t.token_hash=${hash} for update of t`;
  const state=await credentialLinkState(tx,rows[0]);
  if(state!=='ready')fail(400,setupLinkMessages[state]);
  const s=rows[0];
  if(s.deleted_at||s.access_status==='Inactive')fail(403,'Ask the Engagement Partner to review this account.');
  let userId=s.auth_user_id;
  // Recover a previously created Auth identity if the database commit failed.
  if(!userId){const existing=await tx`select id from auth.users where email=${s.staff_id+'@staff.pcl.invalid'}`;userId=existing[0]?.id;}
  if(userId){const result=await admin.auth.admin.updateUserById(userId,{password:pass,email_confirm:true});if(result.error)setupFailed(result.error);}
  else{
   const result=await admin.auth.admin.createUser({email:`${s.staff_id}@staff.pcl.invalid`,password:pass,email_confirm:true});
   if(result.error||!result.data.user)setupFailed(result.error);userId=result.data.user.id;
  }
  await tx`update erp_private.staff_members set auth_user_id=${userId},access_status='Active',sessions_invalid_before=now() where staff_id=${s.staff_id}`;
  await tx`update erp_private.setup_tokens set consumed_at=now() where token_hash=${hash}`;
  await tx`update erp_private.setup_tokens set revoked_at=now() where staff_id=${s.staff_id} and token_hash<>${hash} and consumed_at is null`;
  await tx`update erp_private.pilot_sessions set revoked_at=now() where staff_id=${s.staff_id}`;
  await logAdmin(tx,userId,'PASSWORD_SETUP',s.staff_id,{method:'single_use_link'});
 });
 return {ok:true,message:'Password saved. Sign in with your staff login ID.'};
}
const secondFactor=createSecondFactor({sql,auth:authFactors({url,publicKey,admin}),limit,logAdmin,sha,decode,sessionReply});
async function emailPartnerRecovery(loginId:string,config:NonNullable<typeof PARTNER_RECOVERY>){
 const raw=nonce(),hash=await sha(raw);
 const issued=await sql.begin(async tx=>{
  const [owner]=await tx`select staff_id from erp_private.staff_members
   where staff_id=${config.staffId}::uuid and lower(login_id)=${loginId} and category_code='PARTNER'
    and access_status in ('Active','Pending setup') and deleted_at is null
    and (contract_end_date is null or contract_end_date>=(now() at time zone 'Africa/Nairobi')::date)
   for update`;
  if(!owner)return false;
  await limit('partner-email-recovery:'+owner.staff_id,3,tx);
  await tx`insert into erp_private.setup_tokens(token_hash,staff_id,issued_by,expires_at)
   values(${hash},${owner.staff_id},${owner.staff_id},now()+interval '15 minutes')`;
  return true;
 });
 if(!issued)return;
 try{
  await sendPartnerRecoveryEmail(config,SETUP_BASE+'#setup='+raw);
 }catch{
  await sql`update erp_private.setup_tokens set revoked_at=now()
   where token_hash=${hash} and consumed_at is null and revoked_at is null`;
  throw new Error('Partner password recovery email failed.');
 }
 await logAdmin(sql,null,'PARTNER_RECOVERY_LINK_SENT',config.staffId,{expires_in_minutes:15});
}
function requestPartnerRecovery(p:any){
 const loginId=login(p.login_id);
 if(PARTNER_RECOVERY){
  EdgeRuntime.waitUntil(emailPartnerRecovery(loginId,PARTNER_RECOVERY).catch(error=>{
   if(!(error instanceof HttpError&&error.status===429))console.error('Partner password recovery failed.');
  }));
 }
 return {ok:true};
}
async function signIn(p:any,address:string){
 const user=login(p.login_id);text(p.password,128);
 await limit('login:'+user+'@'+address,SIGN_IN_LIMIT_PER_ADDRESS);
 await limit('login:'+user,SIGN_IN_LIMIT_PER_LOGIN);
 const [s]=await sql`select staff_id,auth_user_id,category_code from erp_private.staff_members where lower(login_id)=${user} and deleted_at is null and access_status='Active'
 and (contract_end_date is null or contract_end_date>=(now() at time zone 'Africa/Nairobi')::date)`;
 const auth=createClient(url,publicKey,{auth:{persistSession:false,autoRefreshToken:false}});
 const result=await auth.auth.signInWithPassword({email:`${s?.staff_id||'00000000-0000-4000-8000-000000000000'}@staff.pcl.invalid`,password:p.password});
 if(result.error||!result.data.session||!s||result.data.user.id!==s.auth_user_id)fail(401,'The login ID or password is incorrect, or the account is inactive.');
 const claims=decode(result.data.session.access_token);
 // A session that still needs its second step is stored as Pending: actor() refuses it until the code is checked.
 const step=await secondFactor.stepFor(s);
 const created=await sql`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at,second_factor)
 select ${claims.session_id}::uuid,s.staff_id,to_timestamp(${claims.exp}),${step?'Pending':'Not needed'} from erp_private.staff_members s
 where s.staff_id=${s.staff_id} and s.access_status='Active' and s.deleted_at is null
 and (s.contract_end_date is null or s.contract_end_date>=(now() at time zone 'Africa/Nairobi')::date) returning session_id`;
 if(!created.length)fail(401,'This account is inactive.');
 return {...sessionReply(result.data.session),...(step?{second_factor:{step}}:{})};
}
async function accountLink(id:any,p:any){
 if(!SETUP_BASE)fail(503,'The site address for setup links is not configured for this environment.');
 const staffId=uuid(p.staff_id),raw=nonce(),hash=await sha(raw);
 return await sql.begin(async tx=>{
  await tx`select set_config('request.jwt.claims',${JSON.stringify(id.claims)},true)`;
  const [sessionActor]=await tx`select (erp_private.actor()).staff_id as staff_id`;
  if(!sessionActor?.staff_id)deny();
  await tx`select staff_id from erp_private.staff_members where staff_id in (${sessionActor.staff_id},${staffId}) order by staff_id for update`;
  const [actor]=await tx`select (erp_private.actor()).*`;
  if(actor?.staff_id!==sessionActor.staff_id)deny();
  staffAdmin(actor);
  await requireStaffArea(tx,actor,'staff_access');
  await requireActionRight(tx,actor,p);
  const staff=one(await tx`select staff_id,login_id,category_code from erp_private.staff_members where staff_id=${staffId} and deleted_at is null`);
  if(staff.staff_id===actor.staff_id)fail(403,'Ask another authorised Manager or Engagement Partner to reset your password.');
  const peerReset=actor.category_code==='MANAGER'&&staff.category_code==='MANAGER';
  if(peerReset){
   if(!(await managerResetTargets(tx,actor.staff_id,staffId)).length)deny();
  }else await canManageStaffRecord(tx,actor,staff);
  await tx`update erp_private.staff_members set access_status='Pending setup',sessions_invalid_before=now() where staff_id=${staffId}`;
  await tx`update erp_private.pilot_sessions set revoked_at=now() where staff_id=${staffId}`;
  await tx`update erp_private.setup_tokens set revoked_at=now() where staff_id=${staffId} and consumed_at is null`;
  const [validity]=await tx`insert into erp_private.setup_tokens(token_hash,staff_id,issued_by,expires_at) values(${hash},${staffId},${actor.staff_id},now()+interval '24 hours') returning created_at,expires_at`;
  await logAdmin(tx,id.claims.sub,'SETUP_LINK_ISSUED',staffId,{expires_in_hours:24,...(peerReset?{method:'manager_peer_reset',issued_by_staff_id:actor.staff_id}:{})});
  return {login_id:staff.login_id,setup_url:SETUP_BASE+'#setup='+raw,expires_in_hours:24,created_at:validity.created_at,expires_at:validity.expires_at};
 });
}
async function managerPasswordResetTargets(id:any,p:any){
 return await sql.begin(async tx=>{
  await tx`select set_config('request.jwt.claims',${JSON.stringify(id.claims)},true)`;
  const [actor]=await tx`select (erp_private.actor()).*`;
  if(actor?.category_code!=='MANAGER')deny();
  await requireStaffArea(tx,actor,'staff_access');
  await requireActionRight(tx,actor,p);
  return {targets:await managerResetTargets(tx,actor.staff_id)};
 });
}
async function bucket(){
 const r=await admin.storage.getBucket(BUCKET);
 if(r.data){if(r.data.public)throw new Error('Private storage configuration required');const updated=await admin.storage.updateBucket(BUCKET,{public:false,fileSizeLimit:25*1024*1024,allowedMimeTypes:['application/pdf','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/csv','application/zip','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/png','image/jpeg','audio/webm','audio/ogg','audio/mp4',...BULK_MIME_TYPES]});if(updated.error)throw new Error('Private upload settings unavailable');return;}
 const made=await admin.storage.createBucket(BUCKET,{public:false,fileSizeLimit:25*1024*1024,allowedMimeTypes:['application/pdf','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/csv','application/zip','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/png','image/jpeg','audio/webm','audio/ogg','audio/mp4',...BULK_MIME_TYPES]});
 if(made.error){const retry=await admin.storage.getBucket(BUCKET);if(!retry.data||retry.data.public)throw new Error('Private storage unavailable');}
}
async function referenceUpload(req:Request,id:any){
 const f=await req.formData(),file=f.get('file');if(!(file instanceof File))fail(400,'Choose a Word specification or reference document.');
 const bytes=new Uint8Array(await file.arrayBuffer()),name=text(file.name,180).replace(/[\x00-\x1f/\\]/g,'_'),mime=fileType(name,bytes);
 if(!['application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/pdf','application/zip','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'].includes(mime))fail(400,'Use DOCX, PDF, XLSX or ZIP for a private reference.');
 if(mime==='application/vnd.openxmlformats-officedocument.wordprocessingml.document'){const zip=await JSZip.loadAsync(bytes);if(!zip.file('word/document.xml'))fail(400,'This file is not a valid Word document.');}
 const digest=await sha(bytes),rid=crypto.randomUUID(),key='references/'+rid+'/'+digest+'.'+name.split('.').at(-1);let uploaded=false;
 try{return await scoped(id,async(tx,a)=>{await requireStaffArea(tx,a,'settings');await requireActionRight(tx,a,{action:'reference_upload'});if(a.category_code!=='ADMIN')leader(a);const old=(await tx`select reference_id from erp_private.reference_documents where sha256=${digest}`)[0];if(old)return {...old,duplicate:true};
  await bucket();const result=await admin.storage.from(BUCKET).upload(key,bytes,{contentType:mime,upsert:false});if(result.error)fail(502,'The private reference could not be stored.');uploaded=true;
  const prior=f.get('supersedes_id')?uuid(f.get('supersedes_id')):null;
  await tx`insert into erp_private.reference_documents(reference_id,title,version_label,file_name,object_key,sha256,mime_type,file_size_bytes,supersedes_id,uploaded_by) values(${rid},${text(f.get('title'),200)},${text(f.get('version_label'),80)},${name},${key},${digest},${mime},${bytes.length},${prior},${a.staff_id})`;
  await tx`insert into erp_private.reference_access_events(reference_id,actor_id,action) values(${rid},${a.staff_id},'UPLOAD')`;return {reference_id:rid};
 });}catch(e){if(uploaded)await admin.storage.from(BUCKET).remove([key]);throw e;}
}
async function referenceDownload(id:any,p:any){return await scoped(id,async(tx,a)=>{await requireStaffArea(tx,a,'settings');await requireActionRight(tx,a,p);if(a.category_code!=='ADMIN')leader(a);const r=one(await tx`select * from erp_private.reference_documents where reference_id=${uuid(p.reference_id)}`),file=await admin.storage.from(BUCKET).download(r.object_key);if(file.error||!file.data)fail(404,'This private reference is unavailable.');await tx`insert into erp_private.reference_access_events(reference_id,actor_id,action) values(${r.reference_id},${a.staff_id},'DOWNLOAD')`;return {blob:file.data,name:r.file_name};});}
async function incomingUpload(req:Request,id:any){
 // Step 8: a staff member logs a file that arrived by WhatsApp, email, hand or post. The client may not be known yet.
 const f=await req.formData(),file=f.get('file');if(!(file instanceof File))fail(400,'Choose the file that was received.');
 const bytes=new Uint8Array(await file.arrayBuffer()),name=text(file.name,180).replace(/[\x00-\x1f/\\]/g,'_'),mime=fileType(name,bytes);
 const extensions:Record<string,string>={'application/pdf':'pdf','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'xlsx','image/png':'png','image/jpeg':'jpg','text/csv':'csv','application/zip':'zip','application/vnd.openxmlformats-officedocument.wordprocessingml.document':'docx'};
 const source=choice(f.get('source_type'),['WhatsApp','Email','Hand delivered','Post or courier']);
 const subject=text(f.get('subject'),200,true);if(subject.length<3)fail(400,'Give the file a subject of at least 3 characters.');
 const day=date(String(f.get('received_on')||''));if(!day)fail(400,'Enter the date the file was received.');
 const now=new Date(),todayKe=new Date(now.getTime()+3*3600*1000).toISOString().slice(0,10);
 if(day>todayKe)fail(400,'The date received cannot be in the future.');
 const receivedAt=day===todayKe?now:new Date(day+'T12:00:00+03:00');
 const item=crypto.randomUUID(),key='incoming/'+item+'.'+extensions[mime],digest=await sha(bytes),client=f.get('client_id')?uuid(f.get('client_id')):null;
 await bucket();let uploaded=false;
 try{return await scoped(id,async(tx,a)=>{
  await requireStaffArea(tx,a,'documents');
  await requireActionRight(tx,a,{action:'incoming_upload'});
  if(!['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code))fail(403,'Only a Supervisor, Manager or Partner can log an incoming file.');
  const r=await tx`select erp_private.incoming_register(${item},${source},${f.get('sender_name')?text(f.get('sender_name'),200):null},${f.get('sender_address')?text(f.get('sender_address'),200):null},${receivedAt.toISOString()},${subject},${f.get('message_text')?text(f.get('message_text'),8000):''},${name},${key},${bytes.length},${digest},${mime},${String(f.get('is_kyc'))==='true'},${client}) r`;
  const result=await admin.storage.from(BUCKET).upload(key,bytes,{contentType:mime,upsert:false});
  if(result.error)fail(502,'The file could not be stored. Nothing was logged. Try again or ask your Manager.');uploaded=true;
  return {ok:true,...r[0].r};
 });}catch(e){if(uploaded)await admin.storage.from(BUCKET).remove([key]);throw e;}
}
async function incomingWhatsAppImport(id:any,p:any){
 const message=uuid(p.message_id);let uploaded:string|null=null;
 try{return await scoped(id,async(tx,a)=>{
  await requireStaffArea(tx,a,'documents');await requireActionRight(tx,a,{action:'incoming_upload'});
  await requireStaffArea(tx,a,'communications');await requireActionRight(tx,a,{action:'social_messages'});
  leader(a);
  const [r]=await tx`select erp_private.social_attachment_for_import(${message}::uuid) r`;
  const row=r.r;if(row.imported_item_id)return {item_id:row.imported_item_id,duplicate:true};
  const file=await retrieveWhatsAppMedia(row),safety=await checkReceivedFile(file,{pdf:PDFLib,zip:JSZip});
  const item=crypto.randomUUID(),key='incoming/'+item+'.'+file.ext;
  await tx`select erp_private.incoming_register(${item},'WhatsApp',${row.contact_name||null},${/^\d+$/.test(row.contact_id)?'+'+row.contact_id:row.contact_id},${row.received_at},${'WhatsApp attachment'+(safety.checked?'':', '+safety.note)},${row.body||''},${file.name},${key},${file.bytes.length},${file.sha},${file.mime},false,${row.client_id})`;
  await tx`select erp_private.incoming_set_handling(${item}::uuid,'Restricted',false)`;
  await bucket();const stored=await admin.storage.from(BUCKET).upload(key,file.bytes,{contentType:file.mime,upsert:false});
  if(stored.error)fail(502,'The WhatsApp file could not be stored. Retry the pending item.');
  uploaded=key;await tx`select erp_private.social_attachment_finish(${message}::uuid,${item}::uuid)`;
  return {item_id:item,duplicate:false};
 });}catch(error){if(uploaded)await admin.storage.from(BUCKET).remove([uploaded]);throw error;}
}
// Open one photo, recording or document from a Client Inbox chat. It comes from WhatsApp each time and is not stored.
async function socialMediaOpen(id:any,p:any){
 const row=await scoped(id,async(tx,a)=>{
  await requireStaffArea(tx,a,'communications');await requireActionRight(tx,a,p);
  const [r]=await tx`select erp_private.social_media_open(${uuid(p.message_id)}::uuid) r`;
  if(!['audio','video'].includes(r.r.kind))await requireStaffArea(tx,a,'documents');
  return r.r;
 });
 const file=await retrieveWhatsAppMedia(row,{play:['audio','video'].includes(row.kind)});
 await checkReceivedFile(file,{pdf:PDFLib,zip:JSZip});
 return file;
}
async function incomingDownload(id:any,p:any){
 return await scoped(id,async(tx,a)=>{
  await requireStaffArea(tx,a,'documents');
  await requireActionRight(tx,a,p);
  const it=one(await tx`select item_id,object_key,file_name from erp_private.incoming_items where item_id=${uuid(p.item_id)}`);
  const result=await admin.storage.from(BUCKET).download(it.object_key);if(result.error||!result.data)fail(404,'The file is unavailable.');
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'incoming_items','DOWNLOAD',${it.item_id},'{}')`;
  return {blob:result.data,name:it.file_name};
 });
}
async function leadDocumentDownload(id:any,p:any){
 return await scoped(id,async(tx,a)=>{
  await requireStaffArea(tx,a,'leads');
  await requireActionRight(tx,a,p);
  const d=await leadDocumentFile(tx,p);
  const result=await admin.storage.from(BUCKET).download(d.object_key);if(result.error||!result.data)fail(404,'The file is unavailable.');
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'lead_documents','DOWNLOAD',${uuid(p.lead_document_id)},'{}')`;
  return {blob:result.data,name:d.file_name};
 });
}
async function forensicUpload(req:Request,id:any){
 // Forensic file: a person on the file's list with Lead or Investigator access adds an item of evidence. The database checks the list, the lock and the duplicate hash.
 const f=await req.formData(),file=f.get('file');if(!(file instanceof File))fail(400,'Choose the evidence file.');
 const bytes=new Uint8Array(await file.arrayBuffer()),name=text(file.name,180).replace(/[\x00-\x1f/\\]/g,'_'),mime=fileType(name,bytes);
 const extensions:Record<string,string>={'application/pdf':'pdf','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'xlsx','image/png':'png','image/jpeg':'jpg','text/csv':'csv','application/zip':'zip','application/vnd.openxmlformats-officedocument.wordprocessingml.document':'docx'};
 const caseId=uuid(f.get('case_id')),description=text(f.get('description'),1000,true),source=text(f.get('source_note'),500,true);
 if(description.length<5)fail(400,'Describe the evidence in at least 5 characters.');if(source.length<5)fail(400,'Say where and from whom it was obtained (at least 5 characters).');
 const day=date(String(f.get('obtained_on')||''));if(!day)fail(400,'Enter the date the evidence was obtained.');
 const evidence=crypto.randomUUID(),key='forensic/'+caseId+'/'+evidence+'.'+extensions[mime],digest=await sha(bytes);
 await bucket();let uploaded=false;
 try{return await scoped(id,async(tx,a)=>{
  await requireStaffArea(tx,a,'audit');
  await requireActionRight(tx,a,{action:'forensic_evidence_upload'});
  if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Your account cannot use forensic files.');
  const r=await tx`select erp_private.forensic_evidence_register(${evidence},${caseId},${description},${source},${day},${name},${key},${bytes.length},${digest},${mime}) r`;
  const result=await admin.storage.from(BUCKET).upload(key,bytes,{contentType:mime,upsert:false});
  if(result.error)fail(502,'The file could not be stored. Nothing was recorded. Try again or ask the lead Partner.');uploaded=true;
  return {ok:true,...r[0].r};
 });}catch(e){if(uploaded)await admin.storage.from(BUCKET).remove([key]);throw e;}
}
async function forensicDownload(id:any,p:any){
 // The database function checks the list and records the download in the file's own event log.
 return await scoped(id,async(tx,a)=>{
  await requireStaffArea(tx,a,'audit');
  await requireActionRight(tx,a,p);
  const r=one(await tx`select erp_private.forensic_evidence_file(${uuid(p.evidence_id)}) r`);
  const result=await admin.storage.from(BUCKET).download(r.r.object_key);if(result.error||!result.data)fail(404,'The file is unavailable.');
  return {blob:result.data,name:r.r.file_name};
 });
}
async function upload(req:Request,id:any){
 const f=await req.formData(),file=f.get('file');if(!(file instanceof File))fail(400,'Choose a file.');
 let bytes=new Uint8Array(await file.arrayBuffer()),name=text(file.name,180).replace(/[\x00-\x1f/\\]/g,'_'),mime=fileType(name,bytes);
 if(mime==='application/vnd.openxmlformats-officedocument.wordprocessingml.document')fail(400,'Upload Word policies through Settings → Reference documents. Project source files use CSV, XLSX or ZIP.');
 const cid=uuid(f.get('client_id')),firm=uuid(f.get('firm_id')),pid=f.get('project_id')?uuid(f.get('project_id')):null,tid=f.get('task_id')?uuid(f.get('task_id')):null;
 const cat=choice(f.get('category'),['Permanent File','Signed Engagement Letters','Current Year Audit','Tax Returns','Working Papers','PBC Documents','BRS Receipts','Final Reports','Import Sources','KYC Pending','Correspondence','KRA Notices','Billing Evidence']);
 const importPurpose=cat==='Import Sources'?choice(f.get('import_purpose')||'General',['General','Opening TB']):'General';
 if(cat==='Import Sources'&&(!['text/csv','application/zip','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'].includes(mime)||!pid&&importPurpose!=='Opening TB'))fail(400,'Import sources require a project and a CSV, XLSX or ZIP file. Only an Opening TB workbook may be staged at client level.');
 if(importPurpose==='Opening TB'&&(pid||tid||mime!=='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))fail(400,'Stage an opening TB as a client-level XLSX with no project or task link.');
 // An iTax VAT ZIP is never filed. Its lines go into one workbook for this client, and that workbook is what is kept. The ZIP waits outside the files for 12 hours at most.
 const itax=mime==='application/zip'?await unpackItax(bytes,name,{digest:await sha(bytes),strict:cat==='Import Sources'}):null,zip=itax?{name,bytes,sha:await sha(bytes)}:null;if(itax)({bytes,name,mime}=itax);
 const doc=crypto.randomUUID(),digest=await sha(bytes);let key=documentObjectKey(cid,firm,doc,mime);
 const picked=async(tx:any,documentId:string)=>{if(!itax||!zip)return {};const at=await holdZip(tx,documentId,zip);return {picked:{...itax.picked,message:pickedMessage(itax.picked,at),delete_at:at}};};
 await bucket();let uploaded=false;
 try{return await scoped(id,async(tx,a)=>{
  if(cat==='KYC Pending'){
   // A proposed KYC file: Assistants and Supervisors only, client level, PDF or image, and only while the data-entry policy is signed.
   if(!['ASSISTANT','SUPERVISOR'].includes(a.category_code))fail(400,'Managers and Partners record KYC files straight into the Permanent File.');
   if(pid||tid)fail(400,'A proposed KYC file is not linked to a project or task.');
   if(!['application/pdf','image/png','image/jpeg'].includes(mime))fail(400,'Upload a PDF, PNG or JPEG for KYC evidence.');
   await requireStaffArea(tx,a,'clients');await requireAssistantEntryAuthorised(tx,a);
  }else await requireStaffArea(tx,a,'documents');
  await requireActionRight(tx,a,{action:'upload'});
  // Read through RLS before checking relationships; never disclose another team's records.
  const project=pid?(await tx`select project_id,client_id,handling_firm_id,status from erp_private.projects where project_id=${pid} and deleted_at is null`)[0]:null;
  const task=tid?(await tx`select task_id,project_id from erp_private.tasks where task_id=${tid} and deleted_at is null`)[0]:null;
  if(importPurpose==='Opening TB'){
   leader(a);const client=one(await tx`select legal_entity_type,entity_evidence,year_end_month,year_end_day,opening_balance_status from erp_private.clients where client_id=${cid} and deleted_at is null`);
   if(!client.legal_entity_type||String(client.entity_evidence||'').trim().length<10||!client.year_end_month||!client.year_end_day)fail(400,'Confirm the client’s legal entity and financial year-end in Clients → Entity / activities before staging the opening TB.');
   await requireRightChart(tx,cid,'staging the opening TB');
   if(client.opening_balance_status==='No opening balances')fail(409,'The client is marked as having no opening balances. Reset that confirmation before uploading a trial balance.');
  }
  assertDocumentLinks({client_id:cid,firm_id:firm,project_id:pid,task_id:tid},project,task);
  const [allow]=await tx`select erp_private.document_allowed(${cid}::uuid,${firm}::uuid,${pid}::uuid,${tid}::uuid,${cat},true) as allowed`;
  if(!allow.allowed)deny();
  if(tid&&(await tx`select stage from erp_private.task_procedures where task_id=${tid}`)[0]?.stage==='Closed')fail(400,'This task is closed. Use a separate correction task for additional evidence.');
  if(itax)assertArchiveClient(itax.names,(await tx`select kra_pin from erp_private.clients where client_id=${cid}`)[0]?.kra_pin);
  // Build 2903: the same person sending the same file to the same place within minutes is a retry (the first reply was lost). Hand back the stored file; never store a second copy.
  {const again=await findRetriedUpload(tx,a,{client_id:cid,project_id:pid,task_id:tid,category:cat,sha256:digest});if(again)return {ok:true,document_id:again.document_id,already_uploaded:true,...await picked(tx,again.document_id)};}
  // Build 2862: file it in the task's evidence folder, or the client's KYC / Permanent File folder. Other uploads keep their usual path.
  {let prefix:string|null=null;
   if(tid){prefix=(await tx`select path_prefix from erp_private.evidence_folders where task_id=${tid}`)[0]?.path_prefix||null;}
   else if(!pid){const nm=(await tx`select company_name from erp_private.clients where client_id=${cid}`)[0]?.company_name||'';prefix=clientFilingPrefix(cat,nm,cid);}
   if(prefix)key=documentObjectKey(cid,firm,doc,mime,prefix);}
  // Metadata is inserted before storage. Failed storage rolls back metadata.
  await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,import_purpose,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by)
  values(${doc},${cid},${firm},${pid},${tid},${cat},${importPurpose},${name},${key},${bytes.length},${digest},${mime},${a.staff_id})`;
  const result=await admin.storage.from(BUCKET).upload(key,bytes,{contentType:mime,upsert:false});
  if(result.error)fail(502,'The file could not be stored. No document was saved. Try again or ask your Manager.');uploaded=true;
  await tx`insert into erp_private.document_access_events(document_id,actor_auth_id,action) values(${doc},${id.claims.sub},'UPLOAD')`;
  return {ok:true,document_id:doc,...await picked(tx,doc)};
 });}catch(e){if(uploaded)await admin.storage.from(BUCKET).remove([key]);throw e;}
}
// A refused attempt is kept in its own step, because the refused request itself is undone. Keeping it never changes the answer the person gets.
async function download(id:any,p:any){
 try{return await openDocument(id,p);}
 catch(e:any){
  if(e?.status===403)try{const doc=uuid(p.document_id);await scoped(id,(tx,a)=>tx`insert into erp_private.document_access_refusals(document_id,staff_id,reason) values(${doc},${a.staff_id},${String(e.message||'Refused').slice(0,300)})`);}catch{/* the refusal itself stands */}
  throw e;
 }
}
async function openDocument(id:any,p:any){
 return await scoped(id,async(tx,a)=>{
  await requireStaffArea(tx,a,'documents');
  await requireActionRight(tx,a,p);
  const d=one(await tx`select * from erp_private.documents where document_id=${uuid(p.document_id)} and deleted_at is null`);
  if(d.file_removed_at)fail(410,'The stored copy of this import file was removed after mapping was finished and the return was locked. The mapped rows and the file record are kept.');
  const result=await admin.storage.from(BUCKET).download(d.object_key);if(result.error||!result.data)fail(404,'The file is unavailable.');
  await tx`insert into erp_private.document_access_events(document_id,actor_auth_id,action) values(${d.document_id},${id.claims.sub},'DOWNLOAD')`;
  return {blob:result.data,name:d.file_name};
 });
}
async function action(id:any,p:any){
 if(p.action==='session_activity')return {ok:true,idle_timeout_seconds:1800,logout_policy:'30-minute inactivity or manual sign-out'};
 if(p.action==='second_factor_start')return secondFactor.start(id);
 if(p.action==='second_factor_verify')return secondFactor.verify(id,p);
 if(p.action==='second_factor_recover')return secondFactor.recover(id,p);
 if(p.action==='second_factor_status')return secondFactor.status(id);
 if(p.action==='second_factor_codes')return secondFactor.newCodes(id);
 if(p.action==='second_factor_policy'||p.action==='second_factor_reset'){
  const authorise=async(tx:any,a:any)=>{await requireStaffArea(tx,a,'staff_access');await requireActionRight(tx,a,p);};
  return p.action==='second_factor_policy'?secondFactor.setPolicy(id,p,authorise):secondFactor.reset(id,p,authorise);
 }
 if(p.action==='document_cleanup_run')return scoped(id,async(tx,a)=>{
  // Temporary import files: queue the files whose mapping is finished and whose return is Locked or Filed, then remove the stored copies that are due. Records, fingerprints and mapped rows stay.
  await requireStaffArea(tx,a,'documents');
  await requireActionRight(tx,a,p);
  const queued=Number((await tx`select erp_private.document_transient_queue() n`)[0].n);
  const due=await tx`select document_id,object_key from erp_private.document_removals_due(25)`;
  let removed=0,failed=0;
  for(const d of due){
   const r=await admin.storage.from(BUCKET).remove([d.object_key]);
   if(r.error){failed++;await tx`select erp_private.document_removal_done(${d.document_id}::uuid,false,${String(r.error.message||'Storage removal failed')})`;}
   else{removed++;await tx`select erp_private.document_removal_done(${d.document_id}::uuid,true)`;}
  }
  return {queued,removed,failed};
 });
 if(p.action==='document_archive')return scoped(id,async(tx,a)=>{
  await requireStaffArea(tx,a,'documents');
  await requireActionRight(tx,a,p);
  const documentId=uuid(p.document_id),reason=text(p.reason,1000);
  if(p.confirmed!==true)fail(400,'Confirm that this is the wrong upload before removing it from active mapping.');
  if(reason.length<3)fail(400,'Enter why this import source is being removed from the active list.');
  const scope=one(await tx`select project_id,client_id,import_purpose from erp_private.documents where document_id=${documentId} and deleted_at is null and archived_at is null`);
  if(scope.project_id){
   await tx`select pg_advisory_xact_lock(hashtextextended(${scope.project_id+':tax'},0))`;
   await tx`select pg_advisory_xact_lock(hashtextextended(${scope.project_id+':client-ledger'},0))`;
  }
  if(scope.import_purpose==='Opening TB')await tx`select pg_advisory_xact_lock(hashtextextended(${scope.client_id+':opening-balance'},0))`;
  const doc=one(await tx`select * from erp_private.documents where document_id=${documentId} and deleted_at is null and archived_at is null for update`);
  if(doc.category!=='Import Sources')fail(400,'Only an import source can be archived from this list.');
  const batches=await tx`select batch_id from erp_private.workbook_batches where document_id=${documentId} and archived_at is null for update`;
  const counts=one(await tx`select count(distinct b.batch_id)::int as batch_count,count(r.row_id)::int as row_count,
   count(r.row_id) filter(where r.row_id is not null and erp_private.row_locks_upload(r))::int as protected_rows
   from erp_private.workbook_batches b left join erp_private.workbook_rows r using(batch_id) where b.document_id=${documentId} and b.archived_at is null`);
  const protectedImports=Number((await tx`select count(*)::int n from erp_private.period_imports where document_id=${documentId} and status<>'Discarded'`)[0].n),openingJournals=await tx`select status from erp_private.ledger_journals where source_snapshot->>'document_id'=${documentId}::text`,protectedOpeningEntries=openingJournals.filter((x:any)=>['Submitted','Posted'].includes(x.status)).length;
  // Build 2903: a bank statement can be removed only before anything from it is mapped, matched, reviewed, posted or locked. No controlled-correction route for statements in use.
  {const bank=await bankRemovalFacts(tx,documentId,doc.file_name);if(bank){const verdict=bankRemoval(bank);if(!verdict.allowed)fail(409,bankRemovalMessage(verdict));}}
  // An opening draft (Draft or Returned) does not lock its source: the corrected upload replaces it. Once submitted, the reviewer returns it first.
  if(openingJournals.some((x:any)=>x.status==='Submitted'))fail(409,'This opening TB is waiting for independent review. Ask the reviewer to return it, then remove the upload and upload the corrected TB.');
  const manager=['PARTNER','MANAGER'].includes(a.category_code);
  if((counts.protected_rows||protectedImports||protectedOpeningEntries)&&!manager)fail(403,protectedOpeningEntries&&!counts.protected_rows&&!protectedImports?'An accounting entry was prepared from this upload. Ask a Partner or Manager to archive it as a controlled correction.':protectedImports&&!counts.protected_rows?'A summary was saved from this upload. Discard the saved summary first, or ask a Partner or Manager to archive the upload as a controlled correction.':'A person has mapped or confirmed rows from this upload, or a review or journal uses them. Ask a Partner or Manager to archive it as a controlled correction.');
  if(!manager&&doc.uploaded_by!==a.staff_id)fail(403,'Only the uploader or a Partner or Manager can remove this unused import source.');
  if(batches.length)await tx`update erp_private.workbook_batches set archived_at=now(),archived_by=${a.staff_id},archive_reason=${reason}
   where document_id=${documentId} and archived_at is null`;
  const archived=one(await tx`update erp_private.documents set archived_at=now(),archived_by=${a.staff_id},archive_reason=${reason}
   where document_id=${documentId} and archived_at is null returning archived_at,archive_reason`);
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,before_values,after_values)
   values(${a.auth_user_id},current_user,'documents','REMOVE_WRONG_IMPORT_FROM_ACTIVE_MAPPING',${documentId},${tx.json({file_name:doc.file_name,has_import_history:counts.batch_count>0})},${tx.json({...archived,archived_batches:counts.batch_count,retained_rows:counts.row_count,protected_rows:counts.protected_rows,protected_imports:protectedImports,protected_opening_entries:protectedOpeningEntries})})`;
  return {ok:true,archived_at:archived.archived_at,archived_batches:counts.batch_count,retained_rows:counts.row_count,protected_rows:counts.protected_rows,protected_imports:protectedImports,protected_opening_entries:protectedOpeningEntries};
 });
 if(p.action==='account_link')return accountLink(id,p);
 if(p.action==='manager_password_reset_targets')return managerPasswordResetTargets(id,p);
 if(p.action==='logout'){
  await sql`update erp_private.pilot_sessions set revoked_at=now() where session_id=${id.claims.session_id}::uuid`;
  await admin.auth.admin.signOut(id.jwt,'local');return {ok:true};
 }
 return scoped(id,async(tx,a)=>{
  if(p.action==='workspace_landing'){
   const {landing:landingData,...access}=await measureWorkspaceRead(a.category_code,'landing_context',()=>readWorkspaceAccessContext(tx,a,true),{trace:id.trace});
   const landing=await readWorkspaceLanding(tx,a,typeof p.firm_id==='string'?p.firm_id:undefined,landingData,p.defer_my_work===true);
   if(access.petty_custodian)(landing.me as any).petty_custodian=true;
   return {...landing,access_context:{...access,commit:release.commit,build:release.build}};
  }
  if(p.action==='workspace_record'){
   const kind=p.kind,recordId=uuid(p.record_id),access=await readWorkspaceAccessContext(tx,a),areas=access.allowed_areas,off=access.restricted_rights;
   let record,related;
   if(kind==='invoice'){
    if(!sectionAllowed('finance_registers',a.category_code,areas,off)||off.includes('invoice.view'))deny();
    [record]=await tx`select i.*,coalesce((select sum(p.amount) from erp_private.payments p where p.invoice_id=i.invoice_id),0) paid_amount,(erp_private.invoice_credited(i.invoice_id)-erp_private.invoice_written_off(i.invoice_id)-erp_private.invoice_withheld(i.invoice_id)) credited_amount,erp_private.invoice_written_off(i.invoice_id) written_off_amount,erp_private.invoice_withheld(i.invoice_id) withheld_amount,(select to_jsonb(e)-'project_id'-'firm_id' from erp_private.invoice_etims e where e.invoice_id=i.invoice_id) etims from erp_private.invoices i where i.invoice_id=${recordId} and i.deleted_at is null and erp_private.billing_allowed(i.project_id,i.client_id,i.firm_id,false)`;
    if(record){
     const invoices=await tx`select exists(select 1 from erp_private.invoice_credit_notes c where c.invoice_id=${recordId} and c.deleted_at is null and c.status<>'Void') as has_credit`;
     record.has_active_credit_note=invoices[0]?.has_credit===true;
     const payments=off.includes('receipt.view')?[]:await tx`select * from erp_private.payments where invoice_id=${recordId} order by payment_date desc,payment_id`;
     const credit_notes=off.includes('creditnote.view')?[]:await tx`select * from erp_private.invoice_credit_notes where invoice_id=${recordId} and deleted_at is null order by credit_date desc,credit_note_id`;
     const advances=off.includes('receipt.view')?[]:await tx`select ad.*,erp_private.advance_balance(ad.advance_id) as balance from erp_private.client_advances ad
      where ad.client_id=${record.client_id} and ad.firm_id=${record.firm_id}
      and (ad.project_id is null or ad.project_id=${record.project_id})
      and erp_private.advance_balance(ad.advance_id)>0 order by ad.received_date desc,ad.advance_id`;
     record.events=await tx`select event_id,credit_note_id,kind,document_status,detail,created_by,created_at from erp_private.invoice_events where invoice_id=${recordId} order by created_at desc limit 50`;
     related={payments,credit_notes,advances};
    }
   }else if(['creditnote','receipt','advance','fee'].includes(kind)){
    const financeRecordRights:Record<string,string>={creditnote:'creditnote.view',receipt:'receipt.view',advance:'receipt.view',fee:'fee.view'};
    const right=financeRecordRights[kind];
    if(!sectionAllowed('finance_registers',a.category_code,areas,off)||off.includes(right))deny();
    if(kind==='creditnote')[record]=await tx`select * from erp_private.invoice_credit_notes where credit_note_id=${recordId} and deleted_at is null`;
    if(kind==='receipt')[record]=await tx`select * from erp_private.payments where payment_id=${recordId}`;
    if(kind==='advance')[record]=await tx`select ad.*,erp_private.advance_balance(ad.advance_id) as balance from erp_private.client_advances ad where ad.advance_id=${recordId}`;
    if(kind==='fee')[record]=await tx`select * from erp_private.recurring_fee_schedules where fee_schedule_id=${recordId}`;
    if(record?.invoice_id&&!off.includes('invoice.view')){
     const invoices=await tx`select i.*,coalesce((select sum(p.amount) from erp_private.payments p where p.invoice_id=i.invoice_id),0) paid_amount,
      (erp_private.invoice_credited(i.invoice_id)-erp_private.invoice_written_off(i.invoice_id)-erp_private.invoice_withheld(i.invoice_id)) credited_amount,erp_private.invoice_written_off(i.invoice_id) written_off_amount,erp_private.invoice_withheld(i.invoice_id) withheld_amount
      from erp_private.invoices i where i.invoice_id=${record.invoice_id} and i.deleted_at is null`;
     related={invoices};
    }
    if(record&&kind==='creditnote'){
     const credit_notes=await tx`select c.* from erp_private.invoice_credit_notes c where c.invoice_id=${record.invoice_id} and c.deleted_at is null`;
     related={...related,credit_notes};
    }
    if(record&&kind==='receipt'){
     const reversals=await tx`select * from erp_private.payments where reverses_id=${recordId}`;
     related={...related,payments:reversals};
    }
   }else if(kind==='document'){
    if(!sectionAllowed('document_register',a.category_code,areas,off)||off.includes('files.view'))deny();
    const core=await readWorkspaceDocumentPage(tx,a,areas,off,0,'Evidence',null,recordId);
    record=core.documents?.[0];
   }else fail(400,'Invalid workspace record type.');
   if(!record)deny();
   if(p.include_contacts===true&&['invoice','creditnote','receipt'].includes(kind)&&areas.includes('clients')&&
      !off.includes('client.view')&&!off.includes('contacts.view')){
    const client=record.client_id??related?.invoices?.[0]?.client_id;
    if(client){
     const contacts=await tx`select contact_id,client_id,full_name,role_in_decision,email_address,phone_number from erp_private.client_contacts
      where client_id=${client} and deleted_at is null and erp_private.client_allowed(client_id)
       and (nullif(email_address,'') is not null or nullif(phone_number,'') is not null)
      order by lower(full_name),contact_id`;
     related={...related,contacts};
    }
   }
   return {kind,record,...(related?{related}:{}),...access,commit:release.commit,build:release.build};
  }
  if(p.action==='workspace_section'||p.action==='workspace_context'){
   const contextOnly=p.action==='workspace_context';
   let sections:string[]=[];try{
    if(!contextOnly){
     if(p.sections!==undefined){
      if(p.section!==undefined||p.page!==undefined||p.kind!==undefined||p.firm_id!==undefined)throw Error('Invalid batch parameters.');
      sections=workspaceReadBatch(p.sections);
     }else sections=[workspaceReadSection(p.section)];
    }
   }catch{fail(400,'Invalid workspace section.');}
   const section=sections[0];
   const access=await measureWorkspaceRead(a.category_code,'section_context',()=>readWorkspaceAccessContext(tx,a),{trace:id.trace}),off=access.restricted_rights,areas=access.allowed_areas;
   if(sections.some(key=>!sectionAllowed(key,a.category_code,areas,off)))deny();
   const context={section,...access,commit:release.commit,build:release.build};
   if(contextOnly)return context;
   if(p.sections!==undefined){
    // Reuse the invoker's access context and narrow role reference once.
    // Preserve each group's authorization and filtering; never merge the
    // raw unscoped result into a response.
    const suiteKeys=sections.filter(key=>['lead_registers','people_registers','communications_registers','tax_registers','client_status_register','contact_register','kyc_detail_register'].includes(key));
    let reference:Promise<any>|null=null;
    const ref=()=>reference??=(['PARTNER','MANAGER'].includes(a.category_code)?Promise.resolve({}):readWorkspaceHistory(tx,a,'scope_only'));
    const scoped=(raw:any)=>filterActionWorkspace(scopeWorkspaceRecords(filterWorkspaceAccess({me:{},suite:{},...raw},areas),a.category_code,a.staff_id),off);
    const suitePromise=suiteKeys.length?(async()=>{
     const suite=await measureWorkspaceRead(a.category_code,'section_batch_suite',()=>suiteRead(tx,areas,off,{financeRegisters:false,sectionBatch:suiteKeys}));
     return scoped({...await ref(),suite}).suite;
    })():null;
    const results=await Promise.all(sections.map(async key=>{
     const part={...access,commit:release.commit,build:release.build,section:key};
     if(suiteKeys.includes(key))return {...part,suite:sectionSuitePayload(key,await suitePromise)};
     if(key==='finance_registers'){
      const suite=await measureWorkspaceRead(a.category_code,key,()=>suiteRead(tx,areas,off,{financeRegisters:true,financeOnly:true}));
      return {...part,suite:financeSectionPayload(filterActionWorkspace({suite},off).suite)};
     }
     if(Object.hasOwn(CORE_DATA,key)){
      const core=await measureWorkspaceRead(a.category_code,key,()=>readWorkspaceCoreSection(tx,key,areas,off,null,a));
      const safe=scoped({...await ref(),...core});
      return {...part,core:Object.fromEntries(CORE_DATA[key].map((field:string)=>[field,safe[field]||[]]))};
     }
     if(Object.hasOwn(HISTORY_DATA,key)){
      const raw=await measureWorkspaceRead(a.category_code,key,()=>readWorkspaceHistory(tx,a,key));
      const safe=scoped(raw);
      return {...part,history:Object.fromEntries(HISTORY_DATA[key].map(field=>[field,safe[field]||[]]))};
     }
     const proposals=await measureWorkspaceRead(a.category_code,'proposals',()=>proposalsRead(tx));
     return {...part,proposals};
    }));
    return {...access,commit:release.commit,build:release.build,sections:results};
   }
   if(section==='finance_registers'&&['invoice_page','invoice_summary','invoice_export'].includes(p.kind)){
    const page=p.page,query=p.query??'',firm=p.firm_id==null?null:uuid(p.firm_id);
    const client=p.client_id==null?null:uuid(p.client_id),project=p.project_id==null?null:uuid(p.project_id);
    if(client&&project||!Number.isInteger(page)||page<0||page>10000||typeof query!=='string'||query.length>150)fail(400,'Invalid invoice page or search.');
    const exporting=p.kind==='invoice_export',filters=listFilters('invoices',p.filters);
    if(off.includes('invoice.view')||exporting&&off.includes('billingreport.export')||firm&&!access.firm_ids.includes(firm))deny();
    const prior=!off.includes('priorbilling.view')&&(await measureWorkspaceRead(a.category_code,'prior_billing_access',()=>tx`select erp_private.prior_billing_reader() ok`,{trace:id.trace}))[0]?.ok===true;
    const result=await measureWorkspaceRead(a.category_code,'finance_invoice_page',()=>readFinanceInvoicePage(tx,{page,query,firm,client,project,prior,receipts:!off.includes('receipt.view'),credits:!off.includes('creditnote.view'),clientNames:areas.includes('clients')&&!off.includes('client.view'),summaryOnly:p.kind==='invoice_summary',filters,...(exporting?{page:0,rowLimit:EXPORT_LIMIT}:{})}),{trace:id.trace});
    if(exporting)return {...context,file:await financeListFile(tx,a,'invoices',result,filters,{query,client,project,firmName:firm?(await tx`select legal_name from erp_private.firms where firm_id=${firm}`)[0]?.legal_name:''})};
    return {...context,invoice_page:{...result,firm_id:firm,client_id:client,project_id:project,query,filters}};
   }
   if(section==='finance_registers'&&['finance_page','finance_export'].includes(p.kind)){
    const page=p.page,query=p.query??'',firm=p.firm_id==null?null:uuid(p.firm_id),register=p.register;
    const client=p.client_id==null?null:uuid(p.client_id),project=p.project_id==null?null:uuid(p.project_id);
    if(client&&project||typeof register!=='string'||!Object.hasOwn(financeRegisterRights,register)||!Number.isInteger(page)||page<0||page>10000||typeof query!=='string'||query.length>150)fail(400,'Invalid Finance register page or search.');
    const exporting=p.kind==='finance_export',filters=listFilters(register,p.filters);
    if(off.includes(financeRegisterRights[register])||exporting&&off.includes('billingreport.export')||firm&&!access.firm_ids.includes(firm))deny();
    const previous=['receipts','credit_notes'].includes(register)&&!off.includes('priorbilling.view')&&(await measureWorkspaceRead(a.category_code,'prior_billing_access',()=>tx`select erp_private.prior_billing_reader() ok`,{trace:id.trace}))[0]?.ok===true;
    const names=areas.includes('clients')&&!off.includes('client.view');
    // Which running schedules should already have a draft, by the same rule as the recurring invoices report. It reads invoices, so it follows that right.
    const dueFees=register==='recurring_fees'&&!off.includes('invoice.view')?[...new Set((await missedBilling(tx,{on:today(),from:null,to:null,query:'',firm,client,staff:null,service:null,source:null,settlement:null,bucket:null,overdue:false,previous:false} as any)).map((x:any)=>x.schedule_id as string))]:[];
    const result=await measureWorkspaceRead(a.category_code,'finance_register_page',()=>readFinanceRegisterPage(tx,{page,query,firm,client,project,register,previous,names,invoiceReferences:!off.includes('invoice.view'),filters,dueFees,...(exporting?{page:0,rowLimit:EXPORT_LIMIT}:{})}),{trace:id.trace});
    if(exporting)return {...context,file:await financeListFile(tx,a,register,result,filters,{query,client,project,firmName:firm?(await tx`select legal_name from erp_private.firms where firm_id=${firm}`)[0]?.legal_name:''})};
    if(register==='recurring_fees'&&off.includes('invoice.view'))result.counts.due=null;
    return {...context,finance_page:{...result,firm_id:firm,client_id:client,project_id:project,query,register,filters}};
   }
   if(section==='finance_registers'){
    const suite=await measureWorkspaceRead(a.category_code,'finance_registers',()=>suiteRead(tx,areas,off,{financeRegisters:true,financeOnly:true}));
    return {...context,suite:financeSectionPayload(filterActionWorkspace({suite},off).suite)};
   }
   if(section==='lead_registers'&&p.page!==undefined){
    const page=p.export===true?0:p.page,stage=p.stage??'Inbox',query=p.query??'',firmId=p.firm_id==null?null:uuid(p.firm_id),list=workList('leads',p,'all',25);
    if(!Number.isInteger(page)||page<0||page>10000||!['Inbox','All','Contacted','Scoping & KYC','Proposal Sent','Negotiation','Accepted','Lost','Converted','Archived'].includes(stage)||typeof query!=='string'||query.length>150)fail(400,'Invalid lead page, filter or search.');
    if(firmId&&!access.firm_ids.includes(firmId)||off.includes('lead.view'))deny();
    const leader=['PARTNER','MANAGER'].includes(a.category_code);
    let clientIds:string[]|null=null;
    if(!leader){
     if(!areas.includes('projects'))clientIds=[];
     else if(a.category_code==='SUPERVISOR')clientIds=await readSupervisorLeadClientIds(tx);
     else{
      const ref=await readWorkspaceHistory(tx,a,'scope_only');
      const visible=scopeWorkspaceRecords(filterWorkspaceAccess({me:{},suite:{},...ref},areas),a.category_code,a.staff_id);
      clientIds=[...new Set<string>((visible.projects||[]).map((p:any)=>p.client_id))];
     }
    }
    const result=await measureWorkspaceRead(a.category_code,'lead_page',()=>readWorkspaceLeadPage(tx,{page,stage,query,firmId,clientIds,view:list.view,sort:list.sort,size:list.size}));
    if(list.out){const {workListFile,kenyaDay,plainDay}=await import('./work-list-export.ts');return {...context,file:await workListFile(tx,a,'leads',result.leads.map((x:any)=>({...x,stage:x.archived_at?'Archived':x.stage,followup_date:plainDay(x.followup_date),added_on:kenyaDay(x.created_at)})),['Stage: '+stage,'View: '+list.view,query?'Search: '+query:''])};}
    return {...context,suite:{leads:result.leads},lead_page:{page,page_size:list.size,view:list.view,sort:list.sort,views:result.views,stage,query,firm_id:firmId,total:result.total,counts:result.counts,has_more:result.has_more}};
   }
   if(p.kind==='client_profile_page'&&['contact_register','document_register','kyc_detail_register'].includes(section)){
    const page=p.page,client=uuid(p.client_id),register=p.register,query=p.query??'';
    const leader=['PARTNER','MANAGER'].includes(a.category_code);
    const registerSection={contacts:'contact_register',owners:'kyc_detail_register',evidence:'kyc_detail_register',
     permanent_files:'document_register',other_files:'document_register'} as Record<string,string>;
    if(typeof register!=='string'||registerSection[register]!==section||!Number.isInteger(page)||page<0||page>10000||
       typeof query!=='string'||query.length>150)fail(400,'Invalid client file register or page.');
    if(!areas.includes('clients')||off.includes('client.view')||off.includes(clientProfileRegisterRights[register]))deny();
    if(!leader&&(!areas.includes('projects')||!(await readPagedWorkspaceProjects(tx,a,{client})).length))deny();
    const fileAccess=areas.includes('documents')&&!off.includes('files.view');
    const result=await measureWorkspaceRead(a.category_code,'client_profile_page',()=>readClientProfilePage(tx,{
     client,register,page,query,fileAccess,kycAccess:!off.includes('kycfile.view'),options:leader&&p.options===true
    }));
    return {...context,client_profile_page:{...result,client_id:client,register,query}};
   }
   if(section==='people_registers'&&p.kind==='people_page'){
    const page=p.export===true?0:p.page,register=p.register;
    const leader=['PARTNER','MANAGER'].includes(a.category_code);
    if(typeof register!=='string'||!Object.hasOwn(peoplePageRights,register)||!Number.isInteger(page)||page<0||page>10000)fail(400,'Invalid People register or page.');
    if(off.includes(peoplePageRights[register])||(!leader&&['leave_approvals','team_attendance','roster'].includes(register)))deny();
    const list=workList(peopleKind[register],p,'all',25),staff=p.staff_id&&leader?uuid(p.staff_id):null,from=p.from?date(p.from):null,to=p.to?date(p.to):null;
    const includeClock=!list.out&&!off.includes('attendance.view')&&['own_leave','own_attendance'].includes(register);
    const result=await measureWorkspaceRead(a.category_code,'people_page',()=>readPeoplePage(tx,a,{register,page,leader,includeClock,view:list.view,sort:list.sort,size:list.size,staff,from,to}));
    if(list.out)return {...context,file:await (await import('./people-export.ts')).peopleFile(tx,a,peopleKind[register],result.rows,['View: '+list.view,from?'From: '+from:'',to?'To: '+to:''])};
    return {...context,people_page:{...result,register,view:list.view,sort:list.sort,staff_id:staff,from,to}};
   }
   if(section==='timesheet_register'&&p.kind==='timesheet_page'){
    const page=p.export===true?0:p.page,week=date(p.week),firm=p.firm_id==null?null:uuid(p.firm_id),approvals=p.approvals===true,list=workList('times',p,'all',25),staff=p.staff_id&&approvals?uuid(p.staff_id):null;
    const leader=['PARTNER','MANAGER'].includes(a.category_code);
    if(!Number.isInteger(page)||page<0||page>10000||typeof p.approvals!=='boolean')fail(400,'Invalid timesheet page or view.');
    if(off.includes('timesheet.view')||firm&&!access.firm_ids.includes(firm)||approvals&&!leader)deny();
    let projects:string[]|null=null;
    if(!leader){
     const visible=areas.includes('projects')?await readPagedWorkspaceProjects(tx,a,{firm}):[];
     projects=visible.map((record:any)=>record.project_id);
    }
    const result=await measureWorkspaceRead(a.category_code,'timesheet_page',()=>readTimesheetPage(tx,a,{page,week,firm,approvals,projects,view:list.view,sort:list.sort,size:list.size,staff}));
    if(list.out)return {...context,file:await (await import('./people-export.ts')).peopleFile(tx,a,'times',result.rows,[approvals?'Waiting for approval':'Week from '+week,'View: '+list.view])};
    return {...context,timesheet_page:{...result,view:list.view,sort:list.sort,staff_id:staff,firm_id:firm,week,approvals}};
   }
   if(section==='communications_registers'&&p.kind==='client_activity_page'){
    const page=p.page,client=uuid(p.client_id);
    if(!Number.isInteger(page)||page<0||page>10000)fail(400,'Invalid client activity page.');
    if(!areas.includes('clients')||off.includes('client.view'))deny();
    const [target]=await tx`select client_id,comm_access_level from erp_private.clients
     where client_id=${client} and deleted_at is null and erp_private.client_allowed(client_id)`;
    if(!target)deny();
    const leader=['PARTNER','MANAGER'].includes(a.category_code);
    if(!leader&&(!areas.includes('projects')||!(await readPagedWorkspaceProjects(tx,a,{client})).length))deny();
    const external=leader||a.category_code==='SUPERVISOR'&&target.comm_access_level!=='MANAGERS_AND_PARTNERS';
    const result=await measureWorkspaceRead(a.category_code,'client_activity_page',()=>readClientActivityPage(tx,{client,page,external,
     communications:!off.includes('letters.view'),kyc:!off.includes('kycfile.view')}));
    return {...context,client_activity_page:{...result,client_id:client}};
   }
   if(section==='communications_registers'&&p.kind==='communication_page'){
    const page=p.export===true?0:p.page,query=p.query??'',firm=p.firm_id==null?null:uuid(p.firm_id),register=p.register;
    if(!['letters','correspondence','support'].includes(register)||!Number.isInteger(page)||page<0||page>10000||typeof query!=='string'||query.length>150)fail(400,'Invalid communications page or search.');
    const right=register==='support'?'support.view':'letters.view';
    if(off.includes(right)||firm&&!access.firm_ids.includes(firm)||['ADMIN','INTERN'].includes(a.category_code)&&register!=='support')deny();
    let projects:string[]|null=null;
    if(!['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code)){
     const visible=areas.includes('projects')?await readPagedWorkspaceProjects(tx,a):[];
     projects=visible.map((record:any)=>record.project_id);
    }
    const list=workList(register==='support'?'support':'correspondence',p,'all',25),channel=p.channel?text(p.channel,30):null,from=p.from?date(p.from):null,to=p.to?date(p.to):null,names=areas.includes('clients')&&!off.includes('client.view');
    // As with letters, only a Manager or a Partner takes a file of client correspondence.
    if(list.out&&register!=='support'&&!['PARTNER','MANAGER'].includes(a.category_code))deny();
    const result=await measureWorkspaceRead(a.category_code,'communication_page',()=>readCommunicationPage(tx,{page,query,firm,register,projects,names,me:a.staff_id,view:list.view,sort:list.sort,size:list.size,channel,from,to}));
    if(list.out)return {...context,file:await (await import('./people-export.ts')).communicationFile(tx,a,register==='support'?'support':'correspondence',result.rows,names,['View: '+list.view,channel?'Channel: '+channel:'',from?'From: '+from:'',to?'To: '+to:'',query?'Search: '+query:''])};
    return {...context,communication_page:{...result,view:list.view,sort:list.sort,channel,from,to,firm_id:firm,query,register}};
   }
   if(section==='tax_registers'&&p.kind==='tax_case_page'){
    const page=p.export===true?0:p.page,query=p.query??'',firm=p.firm_id==null?null:uuid(p.firm_id),list=workList('packs',p,'all',25),kind=p.tax?text(p.tax,40):null;
    const client=p.client_id==null?null:uuid(p.client_id),project=p.project_id==null?null:uuid(p.project_id);
    if(!Number.isInteger(page)||page<0||page>10000||typeof query!=='string'||query.length>150||client&&project)fail(400,'Invalid filing pack page or search.');
    if(off.includes('taxwork.view')||firm&&!access.firm_ids.includes(firm))deny();
    let projects:string[]|null=null;
    if(!['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code)){
     const visible=areas.includes('projects')?await readPagedWorkspaceProjects(tx,a,{client,firm,project}):[];
     projects=visible.map((record:any)=>record.project_id);
    }
    const result=await measureWorkspaceRead(a.category_code,'tax_case_page',()=>readWorkspaceTaxCasePage(tx,{page,query,firm,client,project,projects,view:list.view,sort:list.sort,size:list.size,kind}));
    if(list.out){const {workListFile}=await import('./work-list-export.ts');return {...context,file:await workListFile(tx,a,'packs',result.rows,['View: '+list.view,kind?'Tax: '+kind:'',query?'Search: '+query:''])};}
    return {...context,tax_case_page:{...result,view:list.view,sort:list.sort,tax:kind,firm_id:firm,client_id:client,project_id:project,query}};
   }
   if(['lead_registers','people_registers','communications_registers','tax_registers','client_status_register','contact_register','kyc_detail_register'].includes(section)){
    const suite=await measureWorkspaceRead(a.category_code,section,()=>suiteRead(tx,areas,off,{financeRegisters:false,sectionOnly:section}));
    const ref=['PARTNER','MANAGER'].includes(a.category_code)?{}:await readWorkspaceHistory(tx,a,'scope_only');
    const safe=filterActionWorkspace(scopeWorkspaceRecords(filterWorkspaceAccess({me:{},...ref,suite},areas),a.category_code,a.staff_id),off);
    return {...context,suite:sectionSuitePayload(section,safe.suite)};
   }
   if(section==='document_register'&&p.page!==undefined){
    const look=workList('documents',p,'all',25),page=look.out?0:p.page,kind=p.kind??'Evidence',firmId=p.firm_id==null?null:uuid(p.firm_id),query=p.query??'';
    const client=p.client_id==null?null:uuid(p.client_id),project=p.project_id==null?null:uuid(p.project_id);
    if(!Number.isInteger(page)||page<0||page>10000||!['Evidence','Import Sources','Archived sources'].includes(kind)||
     typeof query!=='string'||query.length>150||client&&project)fail(400,'Invalid document page, category or search.');
    // Type, months and version. The filter is echoed back, so that the page can tell which request an answer belongs to.
    const wanted=p.index??null,index=wanted&&{type:wanted.type||null,month:wanted.month||null,state:wanted.state||null};
    if(index&&(typeof wanted!=='object'||index.type&&!DOC_TYPES.includes(index.type)||index.month&&!/^20\d\d(-(0[1-9]|1[0-2]))?$/.test(index.month)||index.state&&!['none','conflict'].includes(index.state)))fail(400,'Invalid document type or period.');
    const m=index?.month,span=m?m.length===4?[m+'-01-01',m+'-12-31']:[m+'-01',new Date(Date.UTC(+m.slice(0,4),+m.slice(5),0)).toISOString().slice(0,10)]:[null,null];
    if(firmId&&!access.firm_ids.includes(firmId)||look.out&&!['PARTNER','MANAGER'].includes(a.category_code))deny();
    const result=await measureWorkspaceRead(a.category_code,'document_page',()=>readWorkspaceDocumentPage(tx,a,areas,off,page,kind,firmId,null,{view:look.view,sort:look.sort,size:look.size,query,client,project,index:index&&{type:index.type,from:span[0],to:span[1],state:index.state}}));
    if(look.out)return {...context,file:await (await import('./people-export.ts')).documentFile(tx,a,result.documents,['List: '+kind,'View: '+look.view,index?.type?'Type: '+index.type:'',m?'Period: '+m:'',query?'Search: '+query:''])};
    return {...context,core:{documents:result.documents},document_page:{page,page_size:look.size,view:look.view,sort:look.sort,view_counts:result.view_counts??null,kind,firm_id:firmId,client_id:client,project_id:project,query,index,total:result.total,has_more:result.has_more}};
   }
   if(Object.hasOwn(CORE_DATA,section)){
    const core=await measureWorkspaceRead(a.category_code,section,()=>readWorkspaceCoreSection(tx,section,areas,off,null,a));
    const ref=['PARTNER','MANAGER'].includes(a.category_code)?{}:await readWorkspaceHistory(tx,a,'scope_only');
    const safe=filterActionWorkspace(scopeWorkspaceRecords(filterWorkspaceAccess({me:{},...ref,...core,suite:{}},areas),a.category_code,a.staff_id),off);
    return {...context,core:Object.fromEntries(CORE_DATA[section].map((key:string)=>[key,safe[key]||[]]))};
   }
   if(section==='work_history'||section==='document_history'){
    const raw=await measureWorkspaceRead(a.category_code,section,()=>readWorkspaceHistory(tx,a,section));
    const safe=filterActionWorkspace(scopeWorkspaceRecords(filterWorkspaceAccess({me:{},suite:{},...raw},areas),a.category_code,a.staff_id),off);
    return {...context,history:Object.fromEntries(HISTORY_DATA[section].map(key=>[key,safe[key]||[]]))};
   }
   const proposals=await measureWorkspaceRead(a.category_code,'proposals',()=>proposalsRead(tx));
   return {...context,proposals};
  }
  if(p.action==='workspace'){
   let modules,sections;try{modules=workspaceModules(p.workspace_modules);sections=workspaceSections(p.workspace_sections);}catch{fail(400,'Invalid workspace module or section selection.');}
   const measure=(phase:string,read:()=>Promise<any>)=>measureWorkspaceRead(a.category_code,phase,read,{trace:id.trace});
   return measure('total',async()=>{
   const access=await measure('permissions',()=>readWorkspaceAccessContext(tx,a));const off=access.restricted_rights,areas=access.allowed_areas;
   const w=await measure('core_snapshot',()=>readWorkspace(tx,a,modules,areas,off,sections));
   const visibleStaff=Array.isArray(w.staff)?w.staff:[],staffIds=visibleStaff.map((s:any)=>s.staff_id);
   if(staffIds.length)await measure('staff_restrictions',async()=>{
    const rows=await tx`select staff_id,area_code code,'area' kind from erp_private.staff_area_restrictions where staff_id=any(${staffIds}::uuid[])
       union all select staff_id,right_code code,'right' kind from erp_private.staff_right_restrictions where staff_id=any(${staffIds}::uuid[])`;
    const byStaff=new Map<string,string[]>(),rightsByStaff=new Map<string,string[]>();
    for(const row of rows){const target=row.kind==='area'?byStaff:rightsByStaff;const list=target.get(row.staff_id)||[];list.push(row.code);target.set(row.staff_id,list);}
    w.staff=visibleStaff.map((s:any)=>({...s,restricted_areas:byStaff.get(s.staff_id)||[],restricted_rights:rightsByStaff.get(s.staff_id)||[]}));
   });
   w.suite=await measure('suite_snapshot',()=>suiteRead(tx,areas,off,{includeBudgetRegister:sections===null,financeRegisters:sections===null||sections.has('finance_registers')&&sectionAllowed('finance_registers',a.category_code,areas,off),leadRegisters:sections===null||sections.has('lead_registers')&&sectionAllowed('lead_registers',a.category_code,areas,off),peopleRegisters:sections===null||sections.has('people_registers')&&sectionAllowed('people_registers',a.category_code,areas,off),communicationRegisters:sections===null||sections.has('communications_registers')&&sectionAllowed('communications_registers',a.category_code,areas,off),taxRegisters:sections===null||sections.has('tax_registers')&&sectionAllowed('tax_registers',a.category_code,areas,off),clientStatusRegisters:sections===null||sections.has('client_status_register')&&sectionAllowed('client_status_register',a.category_code,areas,off),contactRegisters:sections===null||sections.has('contact_register')&&sectionAllowed('contact_register',a.category_code,areas,off),kycDetailRegisters:sections===null||sections.has('kyc_detail_register')&&sectionAllowed('kyc_detail_register',a.category_code,areas,off)}));
   await measure('policies',async()=>{w.policies=await policiesRead(tx);});
   w.proposals=areas.includes('clients')&&['ASSISTANT','SUPERVISOR','MANAGER','PARTNER'].includes(a.category_code)&&(sections===null||sections.has('client_proposals')&&sectionAllowed('client_proposals',a.category_code,areas,off))?await measure('proposals',()=>proposalsRead(tx)):[];
   const [finance]=areas.includes('billing_wip')?await measure('finance_capability',()=>tx`select erp_private.has_capability('FINANCE') enabled`):[null];
   w.me={...w.me,restricted_rights:off,finance_enabled:!!finance?.enabled,...(access.petty_custodian?{petty_custodian:true}:{})};
   w.client_vault_access=await measure('vault_access',()=>clientVaultAccess(tx,a.staff_id,areas,off));
   return {...filterActionWorkspace(scopeWorkspaceRecords(filterWorkspaceAccess(w,areas),a.category_code,a.staff_id),off),release:'v12-uat-individual-area-access-v2',access_context:{...access,commit:release.commit,build:release.build},workspace_modules:modules===null?['work_history','document_history']:[...modules],...(sections===null?{}:{workspace_sections:[...sections]})};
   });
  }
  // Step 1 of the ERP speed plan: a Partner can measure which lists make the workspace load slow.
  // It explains the same reads under the caller's own access rules, once, on request; no normal load runs it.
  if(p.action==='workspace_read_profile'){
   if(a.category_code!=='PARTNER')fail(403,'Only a Partner can measure the workspace load.');
   const denied=await restrictedAreas(tx,a.staff_id),off=await restrictedRights(tx,a.staff_id),areas=effectiveStaffAreas(a.category_code,denied);
   if(!areas.includes('settings'))fail(403,'Only a Partner with Settings access can measure the workspace load.');
   const started=performance.now(),core=await readWorkspace(tx,a,workspaceModules(['work_history']),areas,off,null,{explain:true});
   const suite=await suiteRead(tx,areas,off,{explain:true});
   const proposalsStarted=performance.now();if(areas.includes('clients'))await proposalsRead(tx);const proposalsMs=Math.round(performance.now()-proposalsStarted);
   const profile={measured_at:new Date().toISOString(),elapsed_ms:Math.round(performance.now()-started),core,suite,proposals_ms:proposalsMs};
   try{console.info('PCL_WORKSPACE_LIST_TIMING',JSON.stringify({core_ms:core.total_ms,suite_ms:suite.total_ms,proposals_ms:proposalsMs,core_top:core.lists.slice(0,8),suite_top:suite.lists.slice(0,8),shared:core.shared}));}catch{/* diagnostics only */}
   return profile;
  }
  let actorRights:Promise<string[]>|undefined;
  const loadActorRights=()=>actorRights??=restrictedRights(tx,a.staff_id);
  const run=async(p:any):Promise<any>=>{
  const requestArea=areaForStaffAction(String(p.action||''));if(!requestArea)deny();await requireStaffArea(tx,a,requestArea,String(p.action||''));await requireStaffRight(tx,a,String(p.action||''));
  await requireActionRight(tx,a,p,await loadActorRights());
  if(['task_offline_list','task_offline_apply'].includes(p.action)){
   if(!IS_STAGING_PROJECT&&Deno.env.get('PCL_OFFLINE_PILOT')!=='true')fail(403,'Offline drafts are not enabled in this workspace.');
   const areas=await restrictedAreas(tx,a.staff_id),rights=await loadActorRights();
   return offlineDraftAction(tx,a,p,{hash:sha,can:async request=>{
    const area=areaForStaffAction(request.action),legacy=rightForAction(request.action);
    return !!area&&staffAreaCanUse(a.category_code,areas,area)&&(!legacy||!rights.includes(legacy))&&canUseAction(rights,request,area);
   }});
  }
  if(String(p.action).startsWith('communication_followup_')){
   const [deniedAreas,deniedRights]=await Promise.all([restrictedAreas(tx,a.staff_id),loadActorRights()]);
   const followup=await communicationFollowupAction(tx,a,p,run,async action=>{
    const area=areaForStaffAction(action),legacy=rightForAction(action);
    return !!area&&staffAreaCanUse(a.category_code,deniedAreas,area)&&(!legacy||!deniedRights.includes(legacy))&&canUseAction(deniedRights,{action},area);
   });
   if(followup!==undefined)return followup;
  }
  if(isProposableAction(String(p.action||''))&&['ASSISTANT','SUPERVISOR'].includes(a.category_code))return await createProposal(tx,a,p);
  const proposals=await proposalAction(tx,a,p,run);if(proposals!==undefined)return proposals;
  const clientBatch=await clientBatchAction(tx,a,p,run);if(clientBatch!==undefined)return clientBatch;
  const onboardingTemplate=await onboardingTemplateAction(tx,a,p,run);if(onboardingTemplate!==undefined)return onboardingTemplate;
  const ownerBatch=await ownerBatchAction(tx,a,p,run);if(ownerBatch!==undefined)return ownerBatch;
  const selected=await proposalSelectAction(tx,a,p,run);if(selected!==undefined)return selected;
  const monthWork=await monthWorkAction(tx,a,p);if(monthWork!==undefined)return monthWork;
  const monthPack=await monthPackAction(tx,a,p,admin.storage.from(BUCKET));if(monthPack!==undefined)return monthPack;
  const monthJournals=await monthJournalsAction(tx,a,p,admin.storage.from(BUCKET));if(monthJournals!==undefined)return monthJournals;
  const monthAdjust=await monthAdjustAction(tx,a,p);if(monthAdjust!==undefined)return monthAdjust;
  const salesEntry=await salesEntryAction(tx,a,p);if(salesEntry!==undefined)return salesEntry;
  const noActivity=await noActivityAction(tx,a,p);if(noActivity!==undefined)return noActivity;
  const catchUp=await catchUpAction(tx,a,p,String(p.action).startsWith('catch_up_')?await loadActorRights():[]);if(catchUp!==undefined)return catchUp;
  const prefiling=await prefilingAction(tx,a,p,admin.storage.from(BUCKET),()=>PDFLib);if(prefiling!==undefined)return prefiling;
  const taxPlan=await taxPlanAction(tx,a,p);if(taxPlan!==undefined)return taxPlan;
  const kraLedger=await kraLedgerAction(tx,a,p,admin.storage.from(BUCKET),()=>PDFLib);if(kraLedger!==undefined)return kraLedger;
  const monthVat=await monthVatAction(tx,a,p,admin.storage.from(BUCKET),p.action==='month_vat_read'||p.action==='month_vat_confirm'?await loadActorRights():[]);if(monthVat!==undefined)return monthVat;
  const etimsWeek=await etimsWeekAction(tx,a,p,admin.storage.from(BUCKET));if(etimsWeek!==undefined)return etimsWeek;
  const setupPipeline=await clientSetupPipelineAction(tx,a,p);if(setupPipeline!==undefined)return setupPipeline;
  const teamQueue=await teamQueueAction(tx,a,p);if(teamQueue!==undefined)return teamQueue;
  const work=await workAction(tx,a,p);if(work!==undefined)return work;
  const projectRegister=await projectRegisterAction(tx,a,p);if(projectRegister!==undefined)return projectRegister;
  const workload=await workloadAction(tx,a,p);if(workload!==undefined)return workload;
  const held=await heldWorkAction(tx,a,p);if(held!==undefined)return held;
  const vault=await clientVaultAction(tx,a,p);if(vault!==undefined)return vault;
  const policy=await policyAction(tx,a,p);if(policy!==undefined)return policy;
  const rights=await staffRightsAction(tx,a,p);if(rights!==undefined)return rights;
  const reference=await referenceAction(tx,a,p);if(reference!==undefined)return reference;
  if(p.action==='discussion_attachment_discard')return discardAttachment(tx,a,p,admin.storage.from(BUCKET));
  const push=await pushAction(tx,a,p,PUSH);if(push!==undefined)return push;
  if(p.action==='social_badge')return socialUnreadBadge(tx);
  const social=await socialAction(tx,a,p);if(social!==undefined)return social;
  // May this person also use another area's records? Asked by lists that bring several areas together.
  let otherAreas:Promise<string[]>|undefined;const mayUse=async(action:string)=>{const area=areaForStaffAction(action);return !!area&&staffAreaCanUse(a.category_code,await (otherAreas??=restrictedAreas(tx,a.staff_id)),area)&&canUseAction(await loadActorRights(),{action},area);};
  const contactIndex=await contactIndexAction(tx,a,p,mayUse);if(contactIndex!==undefined)return contactIndex;
  const partyLog=await partyLogAction(tx,a,p,{can:mayUse,number:nextNumber});if(partyLog!==undefined)return partyLog;
  const library=await libraryAction(tx,a,p);if(library!==undefined)return library;
  const official=await lettersAction(tx,a,p,{can:mayUse,storage:admin.storage.from(BUCKET),site:SITE_ORIGIN,release:release.commit||release.build});if(official!==undefined)return official;
  let discussionAreas:Promise<string[]>|undefined;
  const discussion=await discussionAction(tx,a,p,async area=>{
   if(!staffAreaCanUse(a.category_code,await (discussionAreas??=restrictedAreas(tx,a.staff_id)),area))return false;
   const off=await loadActorRights();
   return area==='projects'?!off.includes('task.view'):area==='documents'?!off.includes('files.view'):true;
  });if(discussion!==undefined)return discussion;
  const periods=await taxPeriodAction(tx,a,p);if(periods!==undefined)return periods;
  const journalEvidence=await journalEvidenceAction(tx,a,p);if(journalEvidence!==undefined)return journalEvidence;
  const recordComment=await recordCommentAction(tx,a,p);if(recordComment!==undefined)return recordComment;
  const presence=await presenceAction(tx,a,p,{session_id:id.claims.session_id,activity_age_ms:id.activity_age_ms});if(presence!==undefined)return presence;
  const exported=await suiteExport(tx,a,p,admin.storage.from(BUCKET));if(exported!==undefined)return exported;
  const config=await taxConfigAction(tx,a,p);if(config!==undefined)return config;
  const lead=await leadAction(tx,a,p,run,admin.storage.from(BUCKET));if(lead!==undefined)return lead;
  const flags=await setupFlagsAction(tx,a,p);if(flags!==undefined)return flags;
  const setupImport=await setupImportAction(tx,a,p);if(setupImport!==undefined)return setupImport;
  const letterRef=await letterReferenceAction(tx,a,p);if(letterRef!==undefined)return letterRef;
  const workingNotes=await workingNotesAction(tx,a,p);if(workingNotes!==undefined)return workingNotes;
  const glance=await clientGlanceAction(tx,a,p);if(glance!==undefined)return glance;
  const itaxCheck=await itaxCheckAction(tx,a,p);if(itaxCheck!==undefined)return itaxCheck;
  const internalCode=await internalCodeAction(tx,a,p);if(internalCode!==undefined)return internalCode;
  const returnsStrip=await clientReturnsAction(tx,a,p);if(returnsStrip!==undefined)return returnsStrip;
  const taxArea=await taxAreaAction(tx,a,p);if(taxArea!==undefined)return taxArea;
  const returnFormRead=await taxReturnFormAction(tx,a,p);if(returnFormRead!==undefined)return returnFormRead;
  const taxPayment=await taxPaymentAction(tx,a,p);if(taxPayment!==undefined)return taxPayment;
  const taxLedger=await taxLedgerAction(tx,a,p);if(taxLedger!==undefined)return taxLedger;
  const taxReport=await taxReportAction(tx,a,p);if(taxReport!==undefined)return taxReport;
  const taxAlert=await taxAlertAction(tx,a,p);if(taxAlert!==undefined)return taxAlert;
  const taxInstalment=await taxInstalmentAction(tx,a,p);if(taxInstalment!==undefined)return taxInstalment;
  const procedure=await procedureAction(tx,a,p,taxAction);if(procedure!==undefined)return procedure;
  for(const act of [clientAccountAction,billingReportAction,billingFollowUpAction,priorReconciliationAction]){const done=await act(tx,a,p);if(done!==undefined)return done;}
  const prior=await priorBillingAction(tx,a,p);if(prior!==undefined)return prior;
  const refs=await paymentRefAction(tx,a,p,{sending:!!CLIENT_MAIL});if(refs!==undefined)return refs;
  const petty=await pettyCashAction(tx,a,p);if(petty!==undefined)return petty;
  const budget=await budgetAction(tx,a,p);if(budget!==undefined)return budget;
  const productivity=await productivityAction(tx,a,p);if(productivity!==undefined)return productivity;
  const suite=await suiteAction(tx,a,p);if(suite!==undefined)return suite;
  const dueDate=await dueDateAction(tx,a,p);if(dueDate!==undefined)return dueDate;
  const taxManager=await taxManagerAction(tx,a,p);if(taxManager!==undefined)return taxManager; // before taxAction, which owns the tax_ prefix
  const projectTeam=await projectTeamAction(tx,a,p);if(projectTeam!==undefined)return projectTeam;
  const reminder=await reminderAction(tx,a,p);if(reminder!==undefined)return reminder;
  const retention=await documentRetentionAction(tx,a,p);if(retention!==undefined)return retention;
  const credit=await creditAction(tx,a,p);if(credit!==undefined)return credit; // before taxAction, which owns the tax_ prefix and rejects unknown tax_ actions
  const tax=await taxAction(tx,a,p);if(tax!==undefined)return tax;
  const onboardingRun=await onboardingRunAction(tx,a,p);if(onboardingRun!==undefined)return onboardingRun;
  const letters=await engagementLetterAction(tx,a,p);if(letters!==undefined)return letters;
  const acceptance=await acceptancePackAction(tx,a,p);if(acceptance!==undefined)return acceptance;
  const engagement=await engagementAction(tx,a,p);if(engagement!==undefined)return engagement;
  const aup=await aupAction(tx,a,p);if(aup!==undefined)return aup;
  const kra=await kraAction(tx,a,p);if(kra!==undefined)return kra;
  const clientSupport=await clientSupportAction(tx,a,p,async()=>{
   await requireStaffArea(tx,a,'billing_wip');
   await requireActionRight(tx,a,{action:'invoice_save'},await loadActorRights());
  });if(clientSupport!==undefined)return clientSupport; // before the client_ prefix handlers
  const physicalFile=await physicalFileAction(tx,a,p);if(physicalFile!==undefined)return physicalFile;
  const settingsHub=await settingsHubAction(tx,a,p);if(settingsHub!==undefined)return settingsHub;
  const settingsOverview=await settingsOverviewAction(tx,a,p);if(settingsOverview!==undefined)return settingsOverview;
  const settingsProposal=await settingsStarterProposalAction(tx,a,p);if(settingsProposal!==undefined)return settingsProposal;
  const settingsOwner=await settingsOwnerAction(tx,a,p);if(settingsOwner!==undefined)return settingsOwner;
  const starterConfirm=await starterConfirmAction(tx,a,p);if(starterConfirm!==undefined)return starterConfirm;
  const exciseSchedule=await exciseScheduleAction(tx,a,p);if(exciseSchedule!==undefined)return exciseSchedule;
  const bankTotals=await bankTotalsAction(tx,a,p,admin.storage.from(BUCKET));if(bankTotals!==undefined)return bankTotals;
  const firmRouting=await firmRoutingAction(tx,a,p);if(firmRouting!==undefined)return firmRouting;
  const routingMap=await routingMapAction(tx,a,p);if(routingMap!==undefined)return routingMap;
  const purchaseAccounts=await purchaseAccountsAction(tx,a,p);if(purchaseAccounts!==undefined)return purchaseAccounts;
  const payrollRegister=await payrollRegisterAction(tx,a,p);if(payrollRegister!==undefined)return payrollRegister;
  const payrollReview=await payrollReviewAction(tx,a,p);if(payrollReview!==undefined)return payrollReview;
  const payrollConfirmation=await payrollConfirmationAction(tx,a,p);if(payrollConfirmation!==undefined)return payrollConfirmation;
  const templateLibrary=await templateLibraryAction(tx,a,p);if(templateLibrary!==undefined)return templateLibrary;
  const recordReopen=await recordReopenAction(tx,a,p);if(recordReopen!==undefined)return recordReopen;
  const deleteRedo=await deleteRedoAction(tx,a,p);if(deleteRedo!==undefined)return deleteRedo;
  const clientMaster=await clientMasterAction(tx,a,p);if(clientMaster!==undefined)return clientMaster;
  const aml=await amlAction(tx,a,p);if(aml!==undefined)return aml;
  const clientScope=await clientScopeAction(tx,a,p);if(clientScope!==undefined)return clientScope;const onboardingAlloc=await clientOnboardingAllocationAction(tx,a,p);if(onboardingAlloc!==undefined)return onboardingAlloc;const clientTeam=await clientTeamAction(tx,a,p);if(clientTeam!==undefined)return clientTeam;const amlReport=await amlReportAction(tx,a,p);if(amlReport!==undefined)return amlReport;const understanding=await clientUnderstandingAction(tx,a,p,admin.storage.from(BUCKET),bucket);if(understanding!==undefined)return understanding;
  const assignment=await clientSetupAssignmentAction(tx,a,p);if(assignment!==undefined)return assignment;
  const setupReview=await clientSetupReviewAction(tx,a,p);if(setupReview!==undefined)return setupReview;
  const readinessQueue=await readinessQueueAction(tx,a,p);if(readinessQueue!==undefined)return readinessQueue;
  const clientChoices=await clientChoicesAction(tx,a,p);if(clientChoices!==undefined)return clientChoices;
  const onboardingMatch=await onboardingMatchAction(tx,a,p);if(onboardingMatch!==undefined)return onboardingMatch;
  const bulkSetup=await bulkSetupAction(tx,a,p);if(bulkSetup!==undefined)return bulkSetup;
  const practiceTemplates=await practiceTemplateAction(tx,a,p);if(practiceTemplates!==undefined)return practiceTemplates;
  const statutoryFile=await statutoryFileAction(tx,a,p);if(statutoryFile!==undefined)return statutoryFile;
  const p9=await p9Action(tx,a,p,()=>PDFLib);if(p9!==undefined)return p9;
  const firmPay=await firmPayAction(tx,a,p,()=>PDFLib);if(firmPay!==undefined)return firmPay;
 const wl=await wordingLibraryAction(tx,a,p);if(wl!==undefined)return wl;
  const vatRecon=await vatReconAction(tx,a,p);if(vatRecon!==undefined)return vatRecon;
  const vatCase=await vatCaseAction(tx,a,p);if(vatCase!==undefined)return vatCase;
  const itaxZip=await itaxZipAction(tx,p);if(itaxZip!==undefined)return itaxZip;
  const kraCsv=await kraCsvAction(tx,a,p,admin.storage.from(BUCKET));if(kraCsv!==undefined)return kraCsv;
  const eligibility=await eligibilityAction(tx,a,p);if(eligibility!==undefined)return eligibility;
  const searchCal=await searchCalendarAction(tx,a,p);if(searchCal!==undefined)return searchCal;
  const targetMeasure=await targetMeasureAction(tx,a,p);if(targetMeasure!==undefined)return targetMeasure;
  const yearRollover=await clientYearRolloverAction(tx,a,p);if(yearRollover!==undefined)return yearRollover;
  const payrollLog=await payrollAccessLogAction(tx,a,p);if(payrollLog!==undefined)return payrollLog;
  const whtVat=await whtVatAction(tx,a,p);if(whtVat!==undefined)return whtVat;
  const exportProfile=await exportProfileAction(tx,a,p);if(exportProfile!==undefined)return exportProfile;
  const obligationCheck=await obligationCheckAction(tx,a,p);if(obligationCheck!==undefined)return obligationCheck;
  const periodPack=await periodPackAction(tx,a,p);if(periodPack!==undefined)return periodPack;
  const serviceTemplate=await serviceTemplateAction(tx,a,p);if(serviceTemplate!==undefined)return serviceTemplate;
  if(String(p.action).startsWith('document_index_')){const access=await readWorkspaceAccessContext(tx,a),docIndex=await documentIndexAction(tx,a,p,async id=>(await readWorkspaceDocumentPage(tx,a,access.allowed_areas,access.restricted_rights,0,'Evidence',null,id)).documents?.[0]);if(docIndex!==undefined)return docIndex;}
  const docReview=await documentReviewAction(tx,a,p);if(docReview!==undefined)return docReview; // before the document_ prefix handlers
  const incoming=await incomingAction(tx,a,p);if(incoming!==undefined)return incoming;
  const deadline=await deadlineAction(tx,a,p);if(deadline!==undefined)return deadline;
  const forensic=await forensicAction(tx,a,p);if(forensic!==undefined)return forensic;
  const audit=await auditAction(tx,a,p,admin.storage.from(BUCKET));if(audit!==undefined)return audit;
  const extended=await workspaceAction(tx,a,p);if(extended!==undefined)return extended;
  // The review queue must come before improvementAction: that handler claims every v3_ action and rejects ones it does not know.
  const queue=await reviewQueueAction(tx,a,p);
  if(queue!==undefined)return p.action==='v3_review_queue'&&(await loadActorRights()).includes('journal.view')?{...queue,items:(queue.items||[]).filter((item:any)=>item.kind!=='journal')}:queue;
  const improvements=await improvementAction(tx,a,p,admin.storage.from(BUCKET));if(improvements!==undefined)return improvements;
  const handover=await handoverAction(tx,a,p);if(handover!==undefined)return handover;
  const team=await teamAction(tx,a,p);if(team!==undefined)return team;
  const lifecycle=await clientLifecycleAction(tx,a,p);if(lifecycle!==undefined)return lifecycle;
  const kycOptions=await kycProposalAction(tx,a,p);if(kycOptions!==undefined)return kycOptions;
  const viewStaff=await viewStaffAction(tx,a,p);if(viewStaff!==undefined)return viewStaff;
  const register=await clientRegisterAction(tx,a,p);
  if(register!==undefined){
   if(p.action==='client_register_page'&&p.include_access_context===true){
    const access=await readWorkspaceAccessContext(tx,a);
    return {...register,access_context:{...access,commit:release.commit,build:release.build}};
   }
   return register;
  }
  const docRequest=await documentRequestAction(tx,a,p);if(docRequest!==undefined)return docRequest;
  const holidays=await holidayAction(tx,a,p);if(holidays!==undefined)return holidays;
  const officeHours=await officeHoursAction(tx,a,p);if(officeHours!==undefined)return officeHours;
  const corrections=await attendanceCorrectionAction(tx,a,p);if(corrections!==undefined)return corrections;
  const weeks=await timeWeekAction(tx,a,p);if(weeks!==undefined)return weeks;
  const metrics=await metricsAction(tx,a,p);if(metrics!==undefined)return metrics;
  const escalation=await escalationAction(tx,a,p);if(escalation!==undefined)return escalation;
  const autoMap=await autoMapAction(tx,a,p);if(autoMap!==undefined)return autoMap;
  const withdrawn=await withdrawAction(tx,a,p);if(withdrawn!==undefined)return withdrawn;
  const importedPeriod=await periodImportAction(tx,a,p,admin.storage.from(BUCKET));if(importedPeriod!==undefined)return importedPeriod;
  const withholding=await withholdingAction(tx,a,p);if(withholding!==undefined)return withholding;
  const orphanCredits=await orphanCreditAction(tx,a,p);if(orphanCredits!==undefined)return orphanCredits;
  const nonEtims=await nonEtimsAction(tx,a,p);if(nonEtims!==undefined)return nonEtims;
  const salesAmend=await salesAmendAction(tx,a,p);if(salesAmend!==undefined)return salesAmend;
  const legacySales=await legacySalesAction(tx,a,p,admin.storage.from(BUCKET));if(legacySales!==undefined)return legacySales;
  const purchases=await purchaseLedgerAction(tx,a,p);if(purchases!==undefined)return purchases;
  const ledger=await ledgerAction(tx,a,p,admin.storage.from(BUCKET));
  if(ledger!==undefined)return p.action==='ledger_read'&&(await loadActorRights()).includes('journal.view')?{...ledger,journals:[]}:ledger;
  const workQueue=await workQueueAction(tx,a,p,admin.storage.from(BUCKET),p.action==='work_queue'||p.action==='work_queue_decide'?await loadActorRights():[]);
  if(workQueue!==undefined)return workQueue;
  const formDraft=await formDraftAction(tx,a,p);if(formDraft!==undefined)return formDraft;
  const importControl=await importControlAction(tx,a,p,admin.storage.from(BUCKET));if(importControl!==undefined)return importControl;
  const exceptionRegister=await exceptionRegisterAction(tx,a,p);if(exceptionRegister!==undefined)return exceptionRegister;
  const reviewList=await reviewListAction(tx,a,p,p.action==='work_review_list'?await loadActorRights():[]);if(reviewList!==undefined)return reviewList;
  const yearControl=await yearControlAction(tx,a,p);if(yearControl!==undefined)return yearControl;
  const yearPrepare=await yearPrepareAction(tx,a,p);if(yearPrepare!==undefined)return yearPrepare;
  const accounting=await accountingAction(tx,a,p);if(accounting!==undefined)return accounting;
  const workbook=await workbookAction(tx,a,p,admin.storage.from(BUCKET));if(workbook!==undefined)return workbook;
  if(p.action==='task_status'){
   const task=uuid(p.task_id),status=choice(p.status,statuses),reason=text(p.blocked_reason||'',1000,false);
   if(a.category_code==='INTERN'&&(['Completed','Cancelled'].includes(status)||p.filing_date))fail(403,'Intern work requires independent review; submit for review instead.');
   if(status==='Blocked'&&!reason)fail(400,'Enter the reason the task is blocked.');
   if(['Waiting on client','Paused'].includes(status)&&reason.length<3)fail(400,status==='Paused'?'Say why the task is paused.':'Say what you are waiting for from the client.');
   const rev=revision(p.revision),filed=p.filing_date?date(p.filing_date):null;
   if(filed&&filed>new Date().toLocaleDateString('en-CA',{timeZone:'Africa/Nairobi'}))fail(400,'Filing date cannot be in the future.');
   const t=one(await tx`select template_key from erp_private.tasks where task_id=${task}`);
   const workflow=(await tx`select profile,revision,stage from erp_private.task_procedures where task_id=${task}`)[0];
   if(status==='Cancelled'&&reason.length<10)fail(400,'Record why this task is cancelled or not applicable (at least 10 characters).');
   if(status==='Completed'&&workflow){if(workflow.profile!=='Supporting task')fail(400,'Use the task workspace review, approval and closure steps.');return procedureAction(tx,a,{action:'procedure_action',task_id:task,revision:workflow.revision,operation:'capture',message:reason||'Supporting capture completed from status update.'},taxAction);}
   if(workflow&&!['Pending preparer','Pending client documents'].includes(workflow.stage))fail(400,'Use the procedure actions to review, return or advance submitted work.');
   if(status==='Completed'&&['monthly-paye','monthly-vat','monthly-tot','monthly-mri'].includes(t.template_key)&&!filed)fail(400,'Record the actual filing date. Use the task workflow for written approval, filing evidence and closure.');
   const changed=await tx`update erp_private.tasks set status=${status},blocked_reason=${reason||null},filing_date=${filed}
    where task_id=${task} and revision=${rev} returning task_id`;
   if(!changed.length)fail(409,'Task changed or is no longer assigned to you. Refresh the workspace.');return {ok:true};
  }
  if(!(a.category_code==='ADMIN'&&['staff_access_read','staff_access_save','staff_save','staff_disable'].includes(p.action)))leader(a);
  if(p.action==='staff_access_read'){
   const target=one(await tx`select staff_id,full_name,category_code,revision from erp_private.staff_members where staff_id=${uuid(p.staff_id)} and deleted_at is null`);
   await canManageStaffRecord(tx,a,target);
   const denied=await restrictedAreas(tx,target.staff_id),baseline=defaultStaffAreas(target.category_code),off=await restrictedRights(tx,target.staff_id);
   return {staff:{staff_id:target.staff_id,full_name:target.full_name,category_code:target.category_code,revision:target.revision},default_areas:baseline,restricted_areas:denied,allowed_areas:effectiveStaffAreas(target.category_code,denied),default_rights:defaultStaffRights(target.category_code),default_action_rights:defaultActionRights(target.category_code),restricted_rights:off,access_stamp:accessStamp(denied,off)};
  }
  if(p.action==='staff_access_save'){
   const target=one(await tx`select staff_id,full_name,category_code,revision from erp_private.staff_members where staff_id=${uuid(p.staff_id)} and deleted_at is null for update`);
   await canManageStaffRecord(tx,a,target);
   if(String(target.revision)!==revision(p.revision))fail(409,'This staff profile changed. Refresh the access settings before saving.');
   if(!Array.isArray(p.allowed_areas)||p.allowed_areas.length>10||p.allowed_areas.some((x:any)=>typeof x!=='string'))fail(400,'Choose the areas available to this staff member.');
   const baseline=defaultStaffAreas(target.category_code),chosen=[...new Set(p.allowed_areas)];
   if(chosen.length!==p.allowed_areas.length||chosen.some((x:string)=>!baseline.includes(x)))fail(400,'Individual access can only narrow this role’s default areas. Change the staff role to add role-level access.');
   const reason=text(p.reason||'',1000,false),current=await restrictedAreas(tx,target.staff_id),currentInRole=current.filter((x:string)=>baseline.includes(x)).sort(),desired=baseline.filter((x:string)=>!chosen.includes(x)).sort();
   // Function rights (checkboxes under each area). Only the role's own rights can be switched off; nothing is ever added.
   const rightsBaseline=[...defaultStaffRights(target.category_code),...(p.rights_version===2?defaultActionRights(target.category_code):[])];
   const currentRights=await restrictedRights(tx,target.staff_id),currentRightsInRole=currentRights.filter((x:string)=>rightsBaseline.includes(x)).sort();
   if(p.rights_version===2&&p.access_stamp!==accessStamp(current,currentRights))fail(409,'Access changed while this screen was open. Reopen Edit access before saving.');
   let desiredRights=currentRightsInRole;
   if(p.allowed_rights!==undefined){
    if(!Array.isArray(p.allowed_rights)||p.allowed_rights.length>rightsBaseline.length||p.allowed_rights.some((x:any)=>typeof x!=='string'||!isRightCode(x)&&!isActionRight(x)))fail(400,'Choose the functions available to this staff member from the list.');
    const chosenRights=[...new Set<string>(p.allowed_rights)];
    if(chosenRights.some((x:string)=>!rightsBaseline.includes(x)))fail(400,'Individual access can only narrow this role’s functions. Change the staff role to add role-level access.');
    desiredRights=rightsBaseline.filter((x:string)=>!chosenRights.includes(x)).sort();
   }
   const rightsChanged=currentRightsInRole.join('|')!==desiredRights.join('|'),areasChanged=currentInRole.join('|')!==desired.join('|');
   if(!areasChanged&&!rightsChanged)return {ok:true,changed:false,allowed_areas:effectiveStaffAreas(target.category_code,current),restricted_rights:currentRights};
   if(reason.length<3)fail(400,'Explain why these staff access rights are changing.');
   if(rightsChanged){
    if(rightsBaseline.length)await tx`delete from erp_private.staff_right_restrictions where staff_id=${target.staff_id} and right_code=any(${rightsBaseline}::text[])`;
    for(const code of desiredRights)await tx`insert into erp_private.staff_right_restrictions(staff_id,right_code,reason,created_by) values(${target.staff_id},${code},${reason},${a.staff_id})`;
    const afterRights=[...currentRights.filter((x:string)=>!rightsBaseline.includes(x)),...desiredRights].sort();
    await logAdmin(tx,id.claims.sub,'STAFF_RIGHT_ACCESS_CHANGED',target.staff_id,{staff_name:target.full_name,staff_role:target.category_code,restricted_rights:afterRights,switched_off:desiredRights.filter((x:string)=>!currentRightsInRole.includes(x)),restored:currentRightsInRole.filter((x:string)=>!desiredRights.includes(x)),reason},{staff_name:target.full_name,staff_role:target.category_code,restricted_rights:[...currentRights].sort()});
    if(!areasChanged)return {ok:true,changed:true,allowed_areas:effectiveStaffAreas(target.category_code,current),restricted_rights:afterRights};
   }
   if(baseline.length)await tx`delete from erp_private.staff_area_restrictions where staff_id=${target.staff_id} and area_code=any(${baseline}::text[])`;
   for(const area of desired)await tx`insert into erp_private.staff_area_restrictions(staff_id,area_code,reason,created_by) values(${target.staff_id},${area},${reason},${a.staff_id})`;
   const after=[...current.filter((x:string)=>!baseline.includes(x)),...desired].sort();
   await logAdmin(tx,id.claims.sub,'STAFF_AREA_ACCESS_CHANGED',target.staff_id,{staff_name:target.full_name,staff_role:target.category_code,restricted_areas:after,allowed_areas:effectiveStaffAreas(target.category_code,after),restored_areas:currentInRole.filter((x:string)=>!desired.includes(x)),reason},{staff_name:target.full_name,staff_role:target.category_code,restricted_areas:[...current].sort(),allowed_areas:effectiveStaffAreas(target.category_code,current)});
   return {ok:true,changed:true,allowed_areas:effectiveStaffAreas(target.category_code,after),restricted_areas:after,restricted_rights:await restrictedRights(tx,target.staff_id)};
  }
  if(p.action==='firm_save'){
   if(a.category_code!=='PARTNER')deny();
   const code=text(p.firm_code,16).toUpperCase();if(!/^[A-Z][A-Z0-9]{1,15}$/.test(code))fail(400,'Use a firm code such as PCL.');
   const name=text(p.legal_name,200);
   if(p.firm_id)one(await tx`update erp_private.firms set legal_name=${name} where firm_id=${uuid(p.firm_id)} returning firm_id`);
   else await tx`insert into erp_private.firms(firm_code,legal_name) values(${code},${name})`;
   return {ok:true};
  }
  if(p.action==='client_classify_save')return await classifyClientsAction(tx,a,p);
  if(p.action==='client_save'){
   const cid=p.client_id?uuid(p.client_id):crypto.randomUUID();
   if(p.purchase_setup)fail(409,'Business activities are maintained in Client setup as a dated multi-select batch. Save the client first, then preview and submit the activity change for independent review.');
   const {name,pin,sector,branch,cat,isUatFixture}=await readClientEntry(tx,p);
   // A new client must say which month its financial year ends. There is no default: a blank answer is not 31 December.
   const yeMonth=yearEndMonth(p.year_end_month),yeValid=yeMonth!==null;
   if(!p.client_id&&!p.batch_ref&&!yeValid)fail(400,YEAR_END_MESSAGE);
   if(p.client_id){
    const rev=revision(p.revision);
    const rows=await tx`update erp_private.clients set company_name=${name},kra_pin=${pin},primary_sector=${sector},branch_location=${branch},client_category=coalesce(${cat},client_category)
    where client_id=${cid} and revision=${rev} returning client_id`;
    if(!rows.length)fail(409,'Client changed or is unavailable. Refresh before editing.');
   }else await tx`insert into erp_private.clients(client_id,company_name,kra_pin,primary_sector,branch_location,client_category,record_status,owner_staff_id,is_uat_fixture)
    values(${cid},${name},${pin},${sector},${branch},${cat},'Existing',${a.staff_id},${isUatFixture})`;
   if(!p.client_id&&yeValid)await tx`update erp_private.clients set year_end_month=${yeMonth},year_end_day=${yearEndDayFor(yeMonth)} where client_id=${cid}`;
   await applyLegalStructure(tx,a,cid,p,!p.client_id);
   for(const firm of handlingFirmIds(p)){
    const [allowed]=await tx`select erp_private.firm_allowed(${firm}::uuid) as ok`;if(!allowed.ok)deny();
    await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${cid},${firm}) on conflict do nothing`;
   }
   let tax_project_id=null,tax_generated=0,tax_project_status=null;
   if(p.tax_setup){const saved=await workspaceAction(tx,a,{...p.tax_setup,action:'project_save',client_id:cid,service_code:'TAX-COMP',pack:'Tax Compilation'});tax_project_id=saved.project_id;tax_generated=Number(saved.generated||0);tax_project_status=saved.project_status;}

   return {ok:true,client_id:cid,tax_project_id,tax_project_status,tax_generated};
  }
  if(p.action==='staff_save'){
   let old=null;if(p.staff_id){old=one(await tx`select * from erp_private.staff_members where staff_id=${uuid(p.staff_id)} for update`);if(old.staff_id===a.staff_id)fail(403,'Another Engagement Partner must edit your account.');}
   const values=staffInput(p,a,old),sid=old?.staff_id||crypto.randomUUID();
   if(old){
    if(String(old.revision)!==revision(p.revision))fail(409,'Staff profile changed. Refresh before editing.');
    await tx`update erp_private.staff_members set full_name=${values.full_name},category_code=${values.category_code},employment_type=${values.employment_type},
    branch_location=${values.branch_location},billing_status=${values.billing_status},contract_start_date=${values.contract_start_date},contract_end_date=${values.contract_end_date}
    where staff_id=${sid}`;
   }else{
    const staffIdentifier=text(p.staff_identifier,80).toUpperCase(),loginId=login(p.login_id);
    await tx`insert into erp_private.staff_members(staff_id,staff_identifier,login_id,full_name,category_code,manager_id,employment_type,billing_status,branch_location,contract_start_date,contract_end_date)
    values(${sid},${staffIdentifier},${loginId},${values.full_name},${values.category_code},${a.category_code==='ADMIN'?null:a.staff_id},${values.employment_type},${values.billing_status},${values.branch_location},${values.contract_start_date},${values.contract_end_date})`;
   }
   const firms=Array.isArray(p.firm_ids)?p.firm_ids.map(uuid):[];
   if(!firms.length)fail(400,'Choose at least one firm for the staff member.');
   for(const firm of firms){
    const [check]=await tx`select erp_private.firm_allowed(${firm}::uuid) as ok`;if(!check.ok)deny();
    await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${sid},${firm},'Assigned')
    on conflict(staff_id,firm_id) do update set deleted_at=null`;
   }
   // Removing a firm revokes the scope immediately without deleting historical assignments.
   await tx`update erp_private.staff_firm_access set deleted_at=now() where staff_id=${sid} and firm_id<>all(${firms}::uuid[])`;
   // Optional MLRO appointment made on the same screen. Only the Partner's own grant function decides; it checks rank, status, reason and end date.
   let mlro:any=null;
   if(p.mlro_appoint===true||p.mlro_appoint==='on'||p.mlro_appoint==='true'){
    if(a.category_code!=='PARTNER')fail(403,'Only an Engagement Partner can appoint the MLRO.');
    const [st]=await tx`select access_status from erp_private.staff_members where staff_id=${sid}`;
    if(st.access_status!=='Active')fail(400,'Activate this person\'s login first, then appoint the MLRO (edit the staff profile again).');
    const [g]=await tx`select erp_private.staff_right_grant(${sid}::uuid,'MLRO',${text(p.mlro_reason,1000,false)},${/^\d{4}-\d{2}-\d{2}$/.test(String(p.mlro_expires_on||''))?String(p.mlro_expires_on):fail(400,'Choose the MLRO end date.')}::date) as grant_id`;
    mlro={appointed:true,grant_id:g.grant_id};
   }
   return {ok:true,staff_id:sid,mlro,held_work:await heldAfterRoleChange(tx,a,old,values.category_code)};
  }
  if(p.action==='staff_disable'){
   const sid=uuid(p.staff_id);if(sid===a.staff_id)deny();const target=one(await tx`select category_code from erp_private.staff_members where staff_id=${sid}`);
   if(a.category_code==='MANAGER'&&['PARTNER','MANAGER'].includes(target.category_code))deny();
   if(a.category_code==='ADMIN'&&!ORDINARY.includes(target.category_code))deny();
   one(await tx`update erp_private.staff_members set access_status='Inactive' where staff_id=${sid} returning staff_id`);
   return {ok:true};
  }
  fail(404,'Unknown action.');
  };
  return run(p);
 });
}
// Meta (WhatsApp, Facebook, Instagram) calls .../staff-workspace-v12/meta-webhook directly. It is signed with the Meta app secret
// instead of a staff sign-in, carries no browser origin, and never reaches the staff request handling below.
async function metaWebhook(req:Request){
 try{return await handleMetaWebhook(req,{appSecret:Deno.env.get('META_APP_SECRET'),verifyToken:Deno.env.get('META_WEBHOOK_VERIFY_TOKEN'),store:socialStore(sql),notify:socialNotify(sql,PUSH),log:(m:string)=>console.error(m)});}
 catch(e:any){console.error('meta webhook failed',{code:e?.code||'INTERNAL',type:e?.name||'Error'});return new Response('Retry later.',{status:500,headers:{'Content-Type':'text/plain'}});}
}
Deno.serve(async(req:Request)=>{
 if(META_WEBHOOK_PATH.test(new URL(req.url).pathname))return metaWebhook(req);
 const origin=req.headers.get('origin')||'';
 const headers:Record<string,string>={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'};
 if(origin){
  if(!allowedOrigin(origin,ORIGIN_LIST))return new Response(JSON.stringify({error:'Origin not allowed.'}),{status:403,headers});
  headers['Access-Control-Allow-Origin']=origin;
  headers['Access-Control-Allow-Headers']='authorization,content-type,apikey,x-erp-activity-age-ms,x-erp-upload-kind,x-region';
  headers['Access-Control-Allow-Methods']='POST,OPTIONS';
  headers['Access-Control-Max-Age']='7200';
 }
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return new Response(JSON.stringify({error:'Use POST.'}),{status:405,headers});
 const requestStarted=performance.now();let trace:any=null,rateMs=0;
 try{
  if(Number(req.headers.get('content-length')||0)>11*1024*1024)fail(413,'The request is too large.');
  // One bucket per signed-in person (or per network address without a sign-in), not one bucket shared by the whole firm.
  const rateStarted=performance.now(),rate=requestBucket(req.headers);await limit(rate.key,rate.max,sql,REQUEST_LIMIT_MESSAGE);rateMs=performance.now()-rateStarted;
  if(req.headers.get('content-type')?.startsWith('multipart/form-data')){
   const id=await identity(req);
   if(req.headers.get('x-erp-upload-kind')==='lead_document'){const form=await req.formData(),stored:string[]=[];await bucket();try{const result=await scoped(id,async(tx,a)=>{await requireStaffArea(tx,a,'leads');await requireActionRight(tx,a,{action:'lead_document_upload'});return leadDocumentUpload(tx,a,form,admin.storage.from(BUCKET),sha,stored);});return new Response(JSON.stringify(result),{headers});}catch(e){if(stored.length)await admin.storage.from(BUCKET).remove(stored);throw e;}}
   if(req.headers.get('x-erp-upload-kind')==='forensic'){const result=await forensicUpload(req,id);return new Response(JSON.stringify(result),{headers});}
   if(req.headers.get('x-erp-upload-kind')==='incoming'){const result=await incomingUpload(req,id);return new Response(JSON.stringify(result),{headers});}
   if(req.headers.get('x-erp-upload-kind')==='official_letter'){
    const form=await req.formData(),kept:string[]=[];await bucket();
    try{
     const result:any=await scoped(id,async(tx,a)=>{await requireStaffArea(tx,a,'communications');await requireActionRight(tx,a,{action:letterUploadAction(form)});return uploadLetterFile(tx,a,form,admin.storage.from(BUCKET),req.headers.get('user-agent')||'',kept);});
     if(result.letter_refused)fail(403,result.letter_refused);
     return new Response(JSON.stringify(result),{headers});
    }catch(e){if(kept.length)await admin.storage.from(BUCKET).remove(kept);throw e;}
   }
   if(req.headers.get('x-erp-upload-kind')==='library'){
    const form=await req.formData(),kept:string[]=[],old:string[]=[];await bucket();
    try{
     const result=await scoped(id,async(tx,a)=>{await requireStaffArea(tx,a,'documents');await requireActionRight(tx,a,{action:'library_upload'});return libraryUpload(tx,a,form,admin.storage.from(BUCKET),PDFLib,kept,old);});
     // The draft no longer points at these; a failure here leaves an unused private file, nothing more.
     if(old.length)await admin.storage.from(BUCKET).remove(old).catch(()=>{});
     return new Response(JSON.stringify(result),{headers});
    }catch(e){if(kept.length)await admin.storage.from(BUCKET).remove(kept);throw e;}
   }
   if(req.headers.get('x-erp-upload-kind')==='firm-pay'){
    const form=await req.formData(),kept:string[]=[];await bucket();
    try{return new Response(JSON.stringify(await scoped(id,async(tx,a)=>{await requireStaffArea(tx,a,'time_hr');await requireActionRight(tx,a,{action:'firm_pay_file_upload'});return firmPayUpload(tx,a,form,admin.storage.from(BUCKET),PDFLib,kept);})),{headers});}
    catch(e){if(kept.length)await admin.storage.from(BUCKET).remove(kept);throw e;}
   }
   if(req.headers.get('x-erp-upload-kind')==='messenger'){
    const file=await readAttachmentUpload(await req.formData()),digest=await sha(file.bytes);
    await limit('messenger-upload:'+id.claims.sub,60);
    const result=await scoped(id,async(tx,a)=>{
     await requireStaffArea(tx,a,'communications');
     await requireActionRight(tx,a,{action:'discussion_attachment_upload'});
     await bucket();
     return storeAttachment(tx,a,file,digest,admin.storage.from(BUCKET));
    });
    return new Response(JSON.stringify(result),{headers});
   }
   if(req.headers.get('x-erp-upload-kind')==='reference'){const result=await referenceUpload(req,id);return new Response(JSON.stringify(result),{headers});}
   if(req.headers.get('x-erp-upload-kind')==='onboarding_template'){const form=await req.formData();const result=await scoped(id,async(tx,a)=>{await requireStaffArea(tx,a,'clients');await requireActionRight(tx,a,{action:'onboarding_template_propose'});return onboardingTemplateStage(tx,a,form);});return new Response(JSON.stringify(result),{headers});}
   if(req.headers.get('x-erp-upload-kind')==='client_batch'){const form=await req.formData();const result=await scoped(id,async(tx,a)=>{await requireStaffArea(tx,a,'clients');await requireActionRight(tx,a,{action:'client_batch_propose'});return clientBatchStage(tx,a,form);});return new Response(JSON.stringify(result),{headers});}
   if(req.headers.get('x-erp-upload-kind')==='prior_billing'){const form=await req.formData();const result=await scoped(id,async(tx,a)=>{await requireStaffArea(tx,a,'billing_wip');await requireActionRight(tx,a,{action:'prior_billing_stage'});return priorBillingStage(tx,a,form);});return new Response(JSON.stringify(result),{headers});}
   if(req.headers.get('x-erp-upload-kind')==='whtvat'){const form=await req.formData();const result=await scoped(id,async(tx,a)=>{await requireStaffArea(tx,a,'projects');await requireActionRight(tx,a,{action:'whtvat_upload'});return whtVatUpload(tx,a,form);});return new Response(JSON.stringify(result),{headers});}
   if(req.headers.get('x-erp-upload-kind')==='payment_ref'){const form=await req.formData();const result=await scoped(id,async(tx,a)=>{await requireStaffArea(tx,a,'billing_wip');await requireActionRight(tx,a,{action:'payment_ref_upload'});return paymentRefUpload(tx,a,form);});return new Response(JSON.stringify(result),{headers});}
   if(req.headers.get('x-erp-upload-kind')==='credit_batch'){const form=await req.formData();const result=await scoped(id,async(tx,a)=>{await requireStaffArea(tx,a,'projects');await requireActionRight(tx,a,{action:'tax_credit_add'});return creditBatchStage(tx,a,form);});return new Response(JSON.stringify(result),{headers});}
   if(req.headers.get('x-erp-upload-kind')==='kyc_profile_batch'){const form=await req.formData();const result=await scoped(id,async(tx,a)=>{await requireStaffArea(tx,a,'clients');await requireActionRight(tx,a,{action:'compliance_save'});return kycProfileBatchStage(tx,a,form);});return new Response(JSON.stringify(result),{headers});}
   if(req.headers.get('x-erp-upload-kind')==='kyc_evidence_batch'){const form=await req.formData();const result=await scoped(id,async(tx,a)=>{await requireStaffArea(tx,a,'clients');await requireActionRight(tx,a,{action:'compliance_evidence_save'});return kycEvidenceBatchStage(tx,a,form);});return new Response(JSON.stringify(result),{headers});}
   if(req.headers.get('x-erp-upload-kind')==='onboarding_match'){const form=await req.formData();const result=await scoped(id,async(tx,a)=>{await requireStaffArea(tx,a,'clients');await requireActionRight(tx,a,{action:form.get('mode')==='save'?'bulk_setup_match_upload':'bulk_setup_match_preview'});return onboardingMatchStage(tx,a,form);});return new Response(JSON.stringify(result),{headers});}
   if(req.headers.get('x-erp-upload-kind')==='setup_import'){const form=await req.formData();const result=await scoped(id,async(tx,a)=>{await requireStaffArea(tx,a,'clients');await requireActionRight(tx,a,{action:'setup_import_stage'});return setupImportStage(tx,a,form);});return new Response(JSON.stringify(result),{headers});}
   if(req.headers.get('x-erp-upload-kind')==='client_readiness'){
    const form=await req.formData();
    const result=await scoped(id,async(tx,a)=>{
     await requireStaffArea(tx,a,'clients');
     await requireActionRight(tx,a,{action:form.get('mode')==='submit'?'client_readiness_submit':'client_readiness_preview'});
     return readinessWorkbook(tx,a,form);
    });
    return new Response(JSON.stringify(result),{headers});
   }
   if(req.headers.get('x-erp-upload-kind')==='owner_batch'){const form=await req.formData();const result=await scoped(id,async(tx,a)=>{await requireStaffArea(tx,a,'clients');await requireActionRight(tx,a,{action:'owner_batch_propose'});return form.get('mode')==='amend'?ownerAmendStage(tx,a,form):ownerBatchStage(tx,a,form);});return new Response(JSON.stringify(result),{headers});}
   if(req.headers.get('x-erp-upload-kind')==='master') {const form=await req.formData(),dataset=String(form.get('dataset')||''),area=dataset==='Staff'?'staff_access':'clients';const result=await scoped(id,async(tx,a)=>{await requireStaffArea(tx,a,area);await requireActionRight(tx,a,{action:dataset==='Staff'?'master_staff_import':'client_master_import'});return masterImport(tx,a,form);});return new Response(JSON.stringify(result),{headers});}
   const result=await upload(req,id);return new Response(JSON.stringify(result),{headers});
  }
  const body=await req.text();if(body.length>REQUEST_MAX)fail(413,'The request is too large.');
  let p;try{p=JSON.parse(body);}catch{fail(400,'Invalid request.');}if(!p||typeof p!=='object')fail(400,'Invalid request.');
  if(requestTooLarge(body.length,p.action))fail(413,'The request is too large.');
  if(WORKSPACE_TRACE_STAGING){
   const traceAction=workspaceTraceAction(p);
   try{if(traceAction){trace=createWorkspaceReadTrace(traceAction,{started:requestStarted});trace.record('rate_limit',rateMs,true);headers['X-PCL-UAT-Trace']=trace.id;}}catch{/* diagnostics only */}
  }
  const early=beforeSignInBucket(p.action,req.headers,rate.key);if(early)await limit(early.key,early.max,sql,REQUEST_LIMIT_MESSAGE);
  let result;
  // Public release identity: lets the website and checks confirm the server matches the page build.
  // When deployed from a pinned GitHub commit, the module URL carries that commit.
  if(p.action==='release_info')result={function:'staff-workspace-v12',build:release.build,commit:release.commit||(import.meta.url.match(/\/([0-9a-f]{40})\//)||[])[1]||null,partner_email_recovery:!!PARTNER_RECOVERY};
  else if(p.action==='login')result=await signIn(p,networkAddress(req.headers));
  // The public check of a printed letter: a code and nothing else. Its own limit per network address, and every check is recorded.
  else if(p.action==='letter_verify'){
   const visitor=networkAddress(req.headers);await limit('letter-verify:'+visitor,40,sql,'Too many checks from this connection. Wait 15 minutes, or call the firm.');
   result=await verifyLetter(sql,p,await sha('letter-visitor:'+visitor));
  }
  // A restricted link to a letter: the link, and the access code the firm gave by phone. Its own limit; every try is recorded.
  else if(p.action==='letter_link_open'){
   const visitor=networkAddress(req.headers);await limit('letter-link:'+visitor,20,sql,'Too many tries from this connection. Wait 15 minutes, or call the firm.');
   result=await openLetterLink(sql,p,await sha('letter-visitor:'+visitor),admin.storage.from(BUCKET));
  }
  else if(p.action==='setup')result=await setup(p);
  else if(p.action==='setup_status')result=await setupStatus(p);
  else if(p.action==='request_partner_recovery')result=requestPartnerRecovery(p);
  else if(p.action==='refresh_session')result=await refreshSession(req,p);
  else{
   const id=await identity(req,trace);
   sendScheduledNotices();
   if(p.action==='operational_control_read'){
    const out=await scoped(id,async(tx,a)=>{
     leader(a);
     await requireStaffArea(tx,a,'projects');
     if(p.kind==='rates'){await requireStaffArea(tx,a,'settings');await requireActionRight(tx,a,{action:'settings_hub_read'});await requireActionRight(tx,a,{action:'rate_impact'});}
     else{
      await requireActionRight(tx,a,{action:p.kind==='work'?'task_workload_list':'tax_calendar_read'});
      if(p.kind==='work')await requireActionRight(tx,a,{action:'project_team'});
      else{
       await requireActionRight(tx,a,{action:'tax_read'});
       if(p.kind==='profiles'){
        await requireStaffArea(tx,a,'clients');await requireActionRight(tx,a,{action:'client_setup_read'});await requireActionRight(tx,a,{action:'client_register_page'});
       }
      }
     }
     return operationalControlRead(tx,p);
    });return new Response(JSON.stringify(out),{headers});
   }
   if(p.action==='incoming_whatsapp_import'){
    const out=await incomingWhatsAppImport(id,p);return new Response(JSON.stringify(out),{headers});
   }
   if(p.action==='discussion_attachment_sweep'||p.action==='discussion_attachment_extend'||p.action==='discussion_attachment_keep'){
    const out=await scoped(id,async(tx,a)=>{
     await requireStaffArea(tx,a,'communications');
     await requireActionRight(tx,a,p);
     if(p.action==='discussion_attachment_sweep')return sweepAttachments(tx,admin.storage.from(BUCKET));
     if(p.action==='discussion_attachment_extend')return extendAttachment(tx,p);
     await bucket();
     return keepAttachment(tx,a,p,admin.storage.from(BUCKET),sha);
    });
    return new Response(JSON.stringify(out),{headers});
   }
   if(p.action==='social_media_open'){
    const file=await socialMediaOpen(id,p);
    return new Response(file.bytes,{headers:{...headers,'Content-Type':file.mime,'Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`}});
   }
   if(p.action==='library_page'||p.action==='library_print'||p.action==='library_download'){
    const file:any=await scoped(id,async(tx,a)=>{await requireStaffArea(tx,a,'documents');await requireActionRight(tx,a,p);return libraryFile(tx,a,p,admin.storage.from(BUCKET));});
    if(file.library_refused)fail(403,file.library_refused);
    return new Response(file.blob,{headers:{...headers,'Cache-Control':'no-store','Content-Type':file.mime,...(file.download?{'Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`}:{})}});
   }
   if(p.action==='firm_pay_file'||p.action==='firm_pay_own_file'){
    const file=await scoped(id,async(tx,a)=>{await requireStaffArea(tx,a,'time_hr');await requireActionRight(tx,a,p);return firmPayFile(tx,a,p,admin.storage.from(BUCKET));});
    return new Response(file.blob,{headers:{...headers,'Cache-Control':'no-store','Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`}});
   }
   if(p.action==='discussion_attachment_download'){
    const file=await scoped(id,async(tx,a)=>{
     await requireStaffArea(tx,a,'communications');
     await requireActionRight(tx,a,p);
     return downloadAttachment(tx,p,admin.storage.from(BUCKET));
    });
    return new Response(file.blob,{headers:{...headers,'Content-Type':file.mime,'Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`}});
   }
   if(p.action==='download'||p.action==='reference_download'||p.action==='incoming_download'||p.action==='forensic_evidence_download'||p.action==='lead_document_download'){
    const file=p.action==='lead_document_download'?await leadDocumentDownload(id,p):p.action==='reference_download'?await referenceDownload(id,p):p.action==='incoming_download'?await incomingDownload(id,p):p.action==='forensic_evidence_download'?await forensicDownload(id,p):await download(id,p);const h={...headers,'Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`};
    return new Response(file.blob,{headers:h});
   }
   result=await (trace?trace.measure('action_total',()=>action(id,p)):action(id,p));
   result=await addStaffNumbers(sql,String(p.action||''),result);
   // Refused and recorded: the entry is saved before the refusal is returned.
   if(result?.letter_refused)fail(403,result.letter_refused);
   if(result?.integrity_failed)fail(409,result.error);
   // The queued entry is saved by now; only then does the letter go out, once.
   if(p.action==='correspondence_dispatch')result=await deliverLetter(sql,result,{storage:admin.storage.from(BUCKET),mail:CLIENT_MAIL,env:(name:string)=>Deno.env.get(name),off:IS_STAGING_PROJECT});
   if(['discussion_send','discussion_request_review'].includes(p.action)&&!result?.duplicate)sendQueuedPushes();
  }
  const serializationStarted=performance.now(),responseBody=JSON.stringify(result);
  trace?.record('response_serialization',performance.now()-serializationStarted,true);
  const requestTrace=trace?.finish(true);
  // Staging-only fixed phase durations, suitable for a redacted browser timing
  // check. Do not include the opaque correlation ID, user or record metadata.
  if(requestTrace)headers['Server-Timing']=requestTrace.phases.map((phase:any)=>phase.phase+';dur='+phase.elapsed_ms).join(', ');
  return new Response(responseBody,{headers});
 }catch(e:any){
  trace?.finish(false);
  let status=e instanceof HttpError?e.status:500,message=e instanceof HttpError?e.message:'The request could not be completed. Try again or ask your Manager.';
  if(e.code==='42501'){status=403;message='This record or action is not available to your account.';}
  if(e.code==='40001'){status=409;message='This record changed. Refresh before trying again.';}
  if(e.code==='23505'){status=409;message='This record already exists. Open the existing record to update it.';}
  if(['23514','23503','22P02'].includes(e.code)){status=400;message='Check the required fields, firm and project assignments.';}
  // Messages raised by the ERP's own database guards are written for staff; show them instead of the generic text.
  if(['23505','23514','42501','P0001'].includes(e.code)&&/PL\/pgSQL function erp_private\./.test(String(e.where||''))&&typeof e.message==='string'&&e.message.length<400)message=e.message;
  // Do not log passwords, setup tokens, JWTs, file contents or SQL parameters.
  if(status===500)console.error('staff-pilot request failed',{code:e.code||'INTERNAL',type:e.name||'Error'});
  return new Response(JSON.stringify({error:message,...(status<500&&e.approval_item?{approval_item:e.approval_item}:{})}),{status,headers});
 }
});


