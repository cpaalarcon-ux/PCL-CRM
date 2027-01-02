import {initialTimePageRequests,timePageRequestKey} from './staff-time-initial-pages.mjs';
import {sameAccessContext,sameAccessIdentity,createWorkspaceAccessMonitor,clearOwnedWorkspaceCaches,showAccessReload,releaseOnlyChange,showReleaseBar,reloadFresh} from './staff-workspace-access-monitor.mjs';
import {sectionsForView,clientProfileReadPlan,mergeSectionData,applySectionData,applySectionBatch,HISTORY_DATA,CORE_AREAS,sameSectionAccess,sameWorkspaceRelease,sectionFresh,sectionsAffectedByMutation,initialFinancePagePlan,financePageRequestKey} from './staff-section-data.mjs';
import {modulesForView,mergeWorkspaceModules,retryWorkspaceRead,workspaceReadTransportError,WORKSPACE_READ_TIMEOUTS} from './staff-workspace-read-policy.mjs';
import {retentionNote} from './document-retention-view.mjs';
import {clearWorkspaceTiming,recordAreaOpening,recordWorkspaceTiming,summarizeWorkspaceTiming,timingRows} from './staff-workspace-timing.mjs?v=20261125-v2';
let documentKind='Evidence',documentPage=null,documentPageIndex=0,documentQuery='',documentFilters=cleanWork('documents'),documentCounts=null,documentScopeKey='',landingRoleHint=null,landingLeadAccess=false,landingFinanceAccess=false;
const initialLeadPages=new WeakMap(),initialFinancePages=new WeakMap(),initialTimePages=new WeakMap();
const pagedDocuments=route=>route.view==='documents';
// Role hint is only a read-plan hint from the authenticated landing response.
// Every actual query and access decision still uses the server-side actor.
const routeSections=route=>(route.view==='clientfile'?clientProfileReadPlan(route.profileTab,data?.me?.category_code||landingRoleHint).groups:sectionsForView(route.view)).filter(key=>{
 if(route.front)return false;
 if(pagedDocuments(route)&&key==='document_register')return false;
 // Other roles keep task procedures and hours in the shared read, because their record scope depends on them.
 if(key==='task_detail_register'&&!['PARTNER','MANAGER'].includes(data?.me?.category_code||landingRoleHint))return false;
 if(route.view==='finance'&&key==='finance_registers')return false;
 if(route.view==='tax'&&key==='tax_registers')return false;
 if(route.view==='communications'&&['communications_registers','contact_register'].includes(key))return false;
 if(route.view==='clientfile'&&['activity','contacts','documents'].includes(route.profileTab))return false;
 if(route.view==='time'&&['timesheet_register','people_registers'].includes(key))return false;
 if(route.view==='leads'&&key==='lead_registers')return false;
 if(route.view==='audit'&&key==='document_register')return false;
 if(route.view==='clients'&&['document_register','contact_register'].includes(key))return false;
 if(route.view==='clients'&&!['PARTNER','MANAGER'].includes(data?.me?.category_code||landingRoleHint)&&key==='client_status_register')return false;
 if(route.view==='projects'&&['document_register','timesheet_register','tax_registers'].includes(key))return false;
 return true;
});
const routeModules=route=>modulesForView(route.view).filter(key=>!route.front&&!(pagedDocuments(route)&&key==='document_history')&&!(['clients','communications','projects','time','team'].includes(route.view)&&key==='work_history')&&!(route.view==='clientfile'&&key==='work_history'&&!clientProfileReadPlan(route.profileTab).workHistory));
import {addClientButton,yearEndMonthField,proposalsCard,proposeButtons,bindProposals} from './staff-proposals.mjs?v=20261109-kyc-v1&dates=1&kycev=20261129-v1&kycgroups=20261130-v1&create-client=20261128-v2&batch=20261125-v3&fold=20261125-v1&pick=20261126-v1&clientqueue=20261130-v1&subopt=20261130-v2&readiness=1&ye=1&pf=1&kl=1&stockdate=1&tp=1';
import {policyCard,otherPoliciesCard,goLiveCard,bindGoLive,policyWarnings,assistantLockBanner,assistantEntryOpen,bindPolicies} from './staff-policies.mjs?v=20261109-dr-v1&groups=1';
import {createContentSwap} from './staff-content-swap.mjs?v=20261125-scroll-v1&fold=20261125-v1&single=20261125-v1';
import {foldRecordLists,observeRecordLists} from './staff-record-lists.mjs?v=20270221-v2';
import {applyItemViews,bindItemViews,loadViewMode,viewSwitch} from './staff-items-view.mjs?v=20261107-annualpack-v3';
import {bankRemovalHtml,isConnectionDrop,connectionDropMessage,alreadyImportedNote} from './staff-upload-retry.mjs?v=20261119-upload-v1';
import {createOnboardingBatchUI} from './staff-onboarding-batch.mjs?v=20261214-ob-v1&pf=1&kl=1&tp=1';
import {createSetupPipelineUI} from './staff-setup-pipeline.mjs?v=20261125-pipe-v1';
import {createMonthWorkUI} from './staff-month-work.mjs?v=20270410-month-v13&pf=1';
import {createMonthJournalsUI} from './staff-month-journals.mjs?v=20270319-v5&pf=1';
import {createSalesEntryUI} from './staff-sales-entry.mjs?v=20270319-v2&pf=1';
import {createNoActivityUI} from './staff-no-activity.mjs?v=20270319-v2&pf=1';
import {createCatchUpUI} from './staff-catch-up.mjs?v=20270413-v2';
import {createDocumentIndexUI,indexCell,indexFilters,indexWanted} from './staff-document-index.mjs?v=20270501-v1';
import {createReviewListUI} from './staff-review-list.mjs?v=20270102-v1';
import {createYearControlUI} from './staff-year-control.mjs?v=20270102-v4';
import {createBeforeFilingUI} from './staff-before-filing.mjs?v=20270320-v1&tp=1';
import {createEtimsWeekUI} from './staff-etims-week.mjs?v=20270301-v3&itax=1';
import {createImprovementUI} from './staff-improvements.mjs?v=20261119-drafts2-v1&dates=1&nostock=20261211&itax=1&returns=1&addr=1&onb=20261209-onb&screen=20261211-v1&team=20261212-v2&bulk=20261126-v1&names=20261127-v1&min=20261127-v1&screen=20261127-v1&ready=20261127-v1&charts=20261128-v1&letters=20261128-v1&ops=20261128-v1&run=20261128-v3&batch=20261128-v1&accept=20261128-v1&glance=20261130-v5&setup=20261130-v2&clientqueue=20261130-v1&subopt=20261130-v2&listtransfer=2&setupassignments=1&intake=1&activity-review=1&readiness=1&monthly-tax=1&self-approval=1&provisional=1&onboarding-match=1&track=1&groups=1&itaxarea=1&stock=1&approval-evidence=1&stockdate=1&tp=1';
import {createProcedureUI} from './staff-procedures.mjs?v=20261121-folder-v1&oi=20270227&contacts=1&pf=1&esc=1';
import {workspaceRoute,taskWorkspace} from './staff-task-workspace.mjs?v=20261119-nav-v1&rev=20261119-2904&single=20261125-v1&tax=1&codes=1&more=1&etims=2&esc=1&tp=1';
import {createLatestClick,keepLinkClick} from './staff-latest-click.mjs?v=20270501-v2';
import {workspaceContext,workspaceRecordMatches,workspaceScopeHash,switchesWorkspaceSection} from './staff-workspace-navigation.mjs?v=20261125-v1&tax=1';
import {returnLabel,chooseReturn,createReturnStore,safeReturnHash} from './staff-return-state.mjs?v=20261119-nav-v1&tp=1';
import {clientProfile} from './staff-client-profile.mjs?v=20261121-und-v1&rev=20261119-nav&vault=20261122-v1&fold=20261125-v1&status=20261127-v1&glance=20261130-v5&vault=20261130-v1&tabs5=1&itax=1&returns=1&addr=1';
import {topMenuHtml,staffNumberHtml,accountMenuHtml,paintTopMenu,readRail,writeRail,railButtonHtml,bindTopMenu,clientStripHtml} from './staff-top-menu.mjs';
import {isFront as sectionIsFront,hasFront,frontGroups,sectionFront,listFrame,listLabel} from './staff-section-front.mjs?v=20261229-refs&tp=1';
import {pettyCashOnly,PETTY_CASH_PAGE} from './staff-petty-access.mjs?v=1';
import {pageFrame} from './staff-page-frame.mjs?v=20261227-r3';
import {SETTINGS_TABS,PAGE_TITLES} from './staff-settings-layout.mjs?v=20261228-groups&letters=1&hours=1';
import {foldInstructions,bindPanels} from './staff-page-tidy.mjs?v=20261227-tidy-v1';
import {nameAndNumber} from './staff-numbers.mjs';
import {createWorkPageUI} from './staff-work-page.mjs?v=20261227-work-v1&esc=1';
import {createEscalationsUI} from './staff-escalations.mjs?v=1';
import {cleanWork,createListKit,workFromAddress} from './staff-list-controls.mjs?v=1';
import {stageLabel} from './staff-procedure-stage.mjs';
import {createWorkCalendar} from './staff-work-calendar.mjs?v=20270401-r1';
import {heldAfterSave,showHeldWork} from './staff-held-work.mjs';
import {openWorkload,workloadShell} from './staff-workload.mjs?v=20261122-workload-v1';
import {mountClientVault} from './staff-client-vault.mjs?v=20261122-vault-v1';
import {paintDocRequests,bindDocRequests} from './staff-doc-requests.mjs?v=20261109-dr-v1';
import {STATUS_WORDS,lifecycleForm,isArchived,clientStatus as lifecycleStatus,heldWorkHtml} from './staff-client-lifecycle.mjs?v=20261109-ptm-v1&rev=20261119-nav&status=20261127-v1';
import {DEFAULT_QUERY,queryToRequest,toolbar as registerBar,pager as registerPager,rowMeta} from './staff-client-register.mjs?v=20261110-taxrole-v3&status=20261127-v1';
import {createPresenceUI} from './staff-presence.mjs?v=20270101&bar=2&hours=1&one=1';
import {validateForm,watchForm,applyServerError,summary as fieldSummary} from './staff-field-errors.mjs?v=20261105-check-v1';
import {setMyWork,loadMyWorkMode} from './staff-my-work.mjs?v=20261121-coa-v1';
import {renderDashboard,drillHome} from './staff-dashboard.mjs?v=20261119-queue-v1&fold=20261125-v1&approvals=1&calm=1';
import {createLoadQueue} from './staff-load-queue.mjs?v=20261205-load-queue';
import {createAreaLoader} from './staff-area-loader.mjs';
import {DEFAULT as VS_DEFAULT,hasPicker,pickerOptions,targetOf,attendanceTitle,teamTitle,narrowTasks,attendanceCards} from './staff-view-staff.mjs?v=20261109-vs-v1';
import {createBell} from './staff-bell.mjs?v=20261109-hol-v1&dg=1';
import {completeSecondFactor,mountSecondFactorPanel,secondFactorHost} from './staff-second-factor.mjs';
import {createStaffSession,watchStaffActivity} from './staff-session.mjs?v=20261103-idle-timeout-v1';
import {pendingTaxMonthsHtml} from './staff-obligation-check.mjs?v=20261214-monthly-tax';
import {staffReadRequestUrl} from './staff-read-routing.mjs?v=20261124-mumbai-v1';
import {watchSetupLinks,setupExpiryText} from './staff-setup-links.mjs';
import {createWorkspaceUI} from './staff-workspace-v6.mjs?v=20261119-drafts2-v1&rev=20261119-2906&workload=20261122-v1&bulk=20261122-v1&team=20261212-v2&fold=20261125-v1&single=20261125-v1&hours=20261126-v2&status=20261127-v1&monthwork=2&workpage=1&transaction-import=1&itax-purchases=1&prior-period=5&credit-note-review=1&wn=1&intake=1&activity-defaults=1&people=1&monthly-tax=1&work=20270201&etims=1&typed=1&letters=1&pf=1&kl=1&esc=1&imp=20270410&exceptions=3&fy=1&years=1&projyear=1years=1&projyear=1&itax=1';
import {globalMessenger,bindGlobalMessenger,releaseGlobalMessenger} from './staff-global-messenger.mjs';
import {postMessengerFile} from './staff-messenger-upload.mjs?v=20261119-workspace';
import {createSuiteUI} from './staff-suite.mjs?v=20261119-fixes-v1&rev=20261119-legal&access=20261119-2906&wf=20261206-invoice-review&cn=20261207-credit-notes&sr=1&rs=20261208-reset&bf=20261210-starter-proposals&review=20261122-v1&bulk=20261122-v1&imp=20261124-v1&fold=20261125-v1&single=20261125-v1&oi=20270227&followups=1&status=20261127-v1&vault=20261130-v1&prior=20261127-v1&retention=2&team=1&guides=2&ownerpin=1&disc=1&costs=1&credit-claim=1&letter=1&nav=20261211-related&calm=1&codes=1&finance-records=1&comms=20261215-v1&invoice-summary=20261217-v1&vatapp=1&carry=1&lines=20261227&accounts=1&office=1&work=20270201&annual=1&review-tabs=1&settings-groups=1&front=20261228&letters=2&social=2&refs=1&faults=1&petty=1&pf=1&kl=1&map=20270410&tp=2&hours=1&one=1&weeks=1&ot=1&rep=1&itax=1&taxarea=20261217-v14';
import {createWorkQueueUI} from './staff-work-queue.mjs?v=20261119-draft-v1&rev=20261119-2903&dw=1';
import {ask,createDraftUI,applyFields,TAX_ASIDE_PREFIX} from './staff-drafts.mjs?v=20261119-drafts2-v1&rev=20261119-2905&single=20261125-v1';
import {createToolPages,plainPlace} from './staff-tool-pages.mjs?v=1&tp=1';
import {watchStickyBar} from './staff-sticky-bar.mjs?v=20261119-sticky-v1';
import {uploadChoices} from './staff-pilot-upload.mjs';
import {incomingCardHtml} from './staff-incoming.mjs?v=20261110-taxrole-v3&letters=1&social=2&tp=1';
import {WORK_GROUPS} from './staff-work-groups.mjs';
const WORK_MENU=WORK_GROUPS.filter(g=>g.menu).map(g=>g.key);
import {workEntries,workHash,NESTED_UNDER,nestedLink,toolPageHash as toolHash,moduleLinks,GROUP_ENGAGEMENTS,GROUP_COMPLIANCE,readOpen,writeOpen,openForView,badgeView,badgeHtml,rollupBadge,MODULE_LINKS,TOOL_PAGES,toolPageFor,WORKSPACE_AREAS,roleCanOpenAreaView,WORKSPACE_ROLES as roles,AREA_NAMES,SIDEBAR_SECTIONS} from './staff-nav.mjs?v=20261211-people-v1&codes=1&tp=1';
import {statusPolicyCard} from './staff-work-ready.mjs?v=20261118-ready-v1';
import {clientProgress,nextStep,clientStatus,cardStatus,stateCounts,clientCard,chipRow} from './staff-client-cards.mjs?v=20261119-tabs-v1&rev=20261119-nav&register=20261125-v1&status=20261127-v1';
import {structureRows,legalStructureFields,bindLegalStructure,structureLabel,structureFilter,unclassified,classifyTable,bindClassifyTable,classifyItems} from './staff-legal-structure.mjs?v=20261110-taxrole-v3&subopt=20261130-v2';
import {scheduleChecks,verifiedClientTaxProfile} from './staff-client-obligations.mjs?v=20261106-othertax-v1';

import {createSetupGuideUI} from './staff-setup-guide.mjs?v=20261118-ready-v1&subopt=20261130-v2';
import {currentReportingMonth,previousReportingMonthStart,monthEndDate} from './staff-reporting-calendar.mjs?v=20261102-reporting-calendar-v1';
import {tabsFor,normaliseTab,STAFF_TABS,tabBarHtml,bindTabKeys,reachLine,emptyPeople,filterBarHtml,bindStaffFilter,accessPaneHtml,approvalsPaneHtml} from './staff-access-screen.mjs?v=20261211-screen&approvals=1&social=2&approval-evidence=1&pf=1&kl=1&tp=1';
import {renderAccessGuide,categoryProfileBlock} from './staff-access-guide.mjs?v=20261106-rights-v1&reset=20261122-v1&cat=20261209-profile&month=1&vat=2&letters=2&social=2&refs=1&petty=1&approval-evidence=1&pf=1&kl=1&tp=1';
import {STAFF_ACCESS_AREAS,defaultStaffAreas,effectiveStaffAreas} from './staff-access-control.mjs?v=20261105-check-v1';
import {ACTION_RIGHTS,canUseAction,hasVisibleActionGroup} from './staff-action-rights.mjs?v=20261122-workload-v1&comms=20261215-v1&rf=20261209-review-floor&setupassignments=1&ownerpin=1&lines=20261227&accounts=1&office=1&vat=2&taxrecon=1&typed=1&letters=2&social=2&refs=1&petty=1&approval-evidence=1&pf=1&kl=1&exceptions=2&tp=1&itax=1';
import {STAFF_RIGHTS} from './staff-rights-catalog.mjs?v=20261118-approval-board-v1&ownerpin=1&prior-period=5&credit-note-review=1&pf=1&kl=1&tp=1&itax=1';
const API='https://yfjiculexbzpkvtapudk.supabase.co/functions/v1/staff-workspace-v12';
const KEY='sb_publishable_ibWMisivJ2reyfJl1eHP9A_HFuFY3Hc';
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sectors=['Agribusiness','Financial Services','Energy','Healthcare','NGO','Public Sector','SME/Startup','Legal','Education'];
const branches=['Nairobi','Bungoma','Kisii','Other'],states=['Pending','In Progress','Waiting on client','Paused','In Review','Blocked','Completed','Cancelled'];
let navFlags={forensic:false,mlro:false},data=null,view='home',firm='',setupToken=null,presence=null,procedures=null,selectedTask='',selectedClient='',clientTab='overview',missingProject=false,clientMappingReadiness=null,clientMappingReadinessRequest=null,clientAccountReturn=null,clientAccountReturnLabel='Return to purchase mapping';
// Preserve a renewable session across reloads; the server ends it after 30 minutes idle.
if(!localStorage.getItem('pcl-staff-session-v2')&&sessionStorage.getItem('pcl-staff-session-v2'))localStorage.setItem('pcl-staff-session-v2',sessionStorage.getItem('pcl-staff-session-v2'));
sessionStorage.removeItem('pcl-staff-session-v2');
let drafts=null; // the form-draft helper, created further down once the screens it reopens exist
let session=createStaffSession({storage:localStorage,send,onEnd:showSignedOut}),stopWatchingSession;
const isLeader=()=>data&&['PARTNER','MANAGER'].includes(data.me.category_code);
const readRouteKey='pcl-staff-read-route';
const defaultReadRoute=()=>isLeader()?'mumbai':'automatic';
function readRoutePreference(){
 const route=localStorage.getItem(readRouteKey);
 return route==='automatic'||route==='mumbai'?route:'';
}
const canArea=area=>!!data&&(Array.isArray(data.me.allowed_areas)?data.me.allowed_areas:effectiveStaffAreas(data.me.category_code,data.me.restricted_areas||[])).includes(area)&&hasVisibleActionGroup(data.me.category_code,area,data.me.restricted_rights);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const scheduleEndFor=start=>{const d=new Date(`${start}T00:00:00Z`);d.setUTCFullYear(d.getUTCFullYear()+5);d.setUTCDate(d.getUTCDate()-1);return d.toISOString().slice(0,10);};
const scheduleThrough=s=>{const start=String(s?.starts_on||today()).slice(0,10),end=String(s?.ends_on||'').slice(0,10);return !end||end===`${start.slice(0,4)}-12-31`?scheduleEndFor(start):end;};
const shortDate=v=>v?new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',day:'numeric',month:'short',year:'numeric'}).format(new Date(v)):'No date';
const badge=v=>`<span class="badge ${['Completed','Active','Closed','Posted','Issued','Paid','Received'].includes(v)?'good':['Void','Reversed','Cancelled'].includes(v)?'bad':['Blocked','Inactive','Pending client documents'].includes(v)?'red':['In Review','Waiting on client','Paused','Pending setup','Approved for testing','Awaiting client approval','Pending supervisor review','Submitted','Checked'].includes(v)?'warn':''}">${esc(v)}</span>`;
const options=(items,value,blank='Choose…')=>`<option value="">${esc(blank)}</option>`+items.map(x=>{let [v,l]=Array.isArray(x)?x:[x,x];return `<option value="${esc(v)}"${String(v)===String(value)?' selected':''}>${esc(l)}</option>`;}).join('');
let lastRoute=null,activeWorkspaceHash=null,activeWorkspaceEntry=0,workspaceSwitchPending=false,workspaceGoing='',accessBlocked=false;
function notice(message,error=false){$('#notice').textContent=message;$('#notice').className=error?'error':'';}
function signedOut(message=''){session.end(message);}
function showSignedOut(message=''){accessBlocked=false;if(typeof explicitSectionUse!=='undefined'){explicitSectionUse.clear();sectionLoadedAt.clear();}document.querySelector('#workspaceAccessLock')?.remove();$('#editor').style.visibility='';$('#editor').inert=false;drafts?.detach();drafts?.clearAsides();activeWorkspaceHash=null;lastRoute=null;documentPage=null;documentPageIndex=0;documentQuery='';documentFilters=cleanWork('documents');documentCounts=null;documentScopeKey='';landingRoleHint=null;landingLeadAccess=false;landingFinanceAccess=false;if(typeof audit!=='undefined'){audit=null;auditActor=null;leads?.reset?.();leads=null;}if(typeof teamUI!=='undefined'){teamUI?.reset();teamUI=null;metricsUI=null;}clearWorkspaceTiming();timingTargets.clear();registerExtras.clear();clientProfileRequest=null;data=null;navFlags={forensic:false,mlro:false};forensicMenuAt=0;mlroMenuAt=0;navBadges={};navOpenFor='';navBadgeAt=0;cardFlags=new Map();cardWip=new Map();workReady=new Map();workReadyLoaded=false;workReadyFailed=false;cardFacts.key='';cardFacts.at=0;document.body.classList.remove('nav-open');presence?.clear();if(typeof bell!=='undefined')bell.paint();if(typeof holidaysUI!=='undefined'){holidaysUI?.reset();holidaysUI=null;}if(typeof suite!=='undefined')suite.chat?.clear();if(typeof messengerContext!=='undefined')releaseGlobalMessenger(messengerContext);document.body.classList.remove('workspace-active');$('#workspace').hidden=true;$('#signin').hidden=false;$('#account').replaceChildren();$('#content').replaceChildren();if($('#workspaceSearch'))$('#workspaceSearch').value='';if($('#workspaceSearchResults')){$('#workspaceSearchResults').replaceChildren();$('#workspaceSearchResults').hidden=true;}$('#editor').close();$('#editorBody').replaceChildren();if(message)notice(message,true);document.dispatchEvent(new CustomEvent('pcl-staff-session-ended',{detail:message}));}
async function send(p,{file=false,blob=false,uploadKind='',headers:extra={},timeoutMs=0}={}){
 const headers={apikey:KEY,'x-region':'ap-south-1',...extra};if(uploadKind)headers['x-erp-upload-kind']=uploadKind;if(!file)headers['Content-Type']='application/json';
 const api=!file&&!blob&&data&&extra.Authorization?staffReadRequestUrl(API,p?.action,readRoutePreference()||defaultReadRoute()):API;
 const controller=timeoutMs?new AbortController():null;let timer,res;
 // No cache option here: with cache:'no-store' Chrome asks the server for permission (OPTIONS) again before every request, which
 // doubled the wait. Answers to POST are never kept by the browser, and the server marks every answer no-store.
 try{if(controller)timer=setTimeout(()=>controller.abort(),timeoutMs);res=await fetch(api,{method:'POST',headers,body:file?p:JSON.stringify(p),referrerPolicy:'no-referrer',signal:controller?.signal});}
 catch(error){if(controller)throw workspaceReadTransportError(error);throw error;}
 finally{if(timer)clearTimeout(timer);}
 if(!res.ok){const e=await res.json().catch(()=>({}));throw Object.assign(Error(e.error||'The request failed.'),{status:res.status,approval_item:e.approval_item});}
 return blob?res.blob():res.json();
}
const measuredActions={
 open_home:'Sign-in to Home',
 open_area:'Open workspace area',
 update_screen:'Save to updated screen',
 client_register_page:'Load Clients register data',
 workbook_preview:'Check source upload',
 workbook_commit:'Import source',
 workbook_rows:'Open purchase mapping',
 workbook_map:'Map rows',
 workbook_map_groups:'Map account groups',
 tax_read:'Open tax review',
 tax_row_review_batch:'Confirm bulk decision',
 settings_approvals_read:'Open Settings approvals',
 settings_approval_items_read:'Open approval details',
 ledger_read:'Load financial report data',
 ledger_report_gate:'Check financial report readiness'
};
const timingTargets=new Map();
// Step 1 of the ERP speed plan: Partners see which server lists take the time in the main workspace load.
async function measureServerLists(){
 const button=$('#timingProfile'),host=$('#timingProfileResult');if(!button||!host)return;
 button.disabled=true;host.innerHTML='<p class="muted" role="status">Measuring…</p>';
 try{
  const r=await request({action:'workspace_read_profile'});
  const seconds=ms=>(Number(ms||0)/1000).toFixed(2)+' s';
  const table=(caption,items,label)=>`<div class="scroll"><table><caption>${esc(caption)}</caption><thead><tr><th>${label}</th><th>Time</th></tr></thead><tbody>${(items||[]).filter(x=>x.ms>0).slice(0,15).map(x=>`<tr><td>${esc(x.list||x.name)}</td><td>${seconds(x.ms)}</td></tr>`).join('')||'<tr><td colspan="2">Nothing measurable.</td></tr>'}</tbody></table></div>`;
  host.innerHTML=`<p>Main lists ${seconds(r.core?.total_ms)}, firm lists ${seconds(r.suite?.total_ms)}, proposals ${seconds(r.proposals_ms)}.</p>`+
   table('Main lists, slowest first',r.core?.lists,'List')+table('Shared client, project and task sets (inside the lists above)',r.core?.shared,'Set')+table('Firm lists, slowest first',r.suite?.lists,'List');
 }catch(e){host.innerHTML=`<p class="error" role="alert">${esc(e.message||'Could not measure the workspace load.')}</p>`;}
 finally{button.disabled=false;}
}
function openTimingLog(){
 const selectedAction=$('#timingAction')?.value||'workbook_rows';
 const targetInput=field('timing_seconds','Target time in seconds',timingTargets.get(selectedAction)??'','number','min="0.01" step="0.01"');
 const context=r=>[crumbLabels[r.area]||({home:'Home',task:'Task',clientfile:'Client profile'}[r.area])||r.area,r.mode].filter(Boolean).join(' · ');
 const elapsed=seconds=>seconds==null?'—':seconds.toFixed(2)+' s';
 const summary=summarizeWorkspaceTiming(timingRows.filter(r=>['open_home','open_area','update_screen'].includes(r.action))).map(r=>
  `<tr><td>${esc(measuredActions[r.action])}</td><td>${esc(context(r))}</td><td>${r.count}</td><td>${elapsed(r.p50)}</td><td>${elapsed(r.p95)}</td><td>${r.failed}</td></tr>`).join('');
 const heading='<tr><th>Time (Nairobi)</th><th>Action</th><th>Context</th><th>Elapsed</th><th>Target</th><th>Result</th></tr>';
 const rows=timingRows.map(r=>{
  const target=timingTargets.get(r.action);
  const result=r.error?'Failed':target?(r.seconds<=target?'Within target':'Over target'):'Target not set';
  const local=new Intl.DateTimeFormat('en-KE',{timeZone:'Africa/Nairobi',dateStyle:'short',timeStyle:'medium'}).format(r.at);
  return `<tr><td>${esc(local)}</td><td>${esc(measuredActions[r.action])}</td><td>${esc(context(r))}</td><td>${elapsed(r.seconds)}</td><td>${target?target.toFixed(2)+' s':'—'}</td><td>${result}</td></tr>`;
 }).join('');
 const routeOptions=options([['automatic','Automatic'],['mumbai','Mumbai']],readRoutePreference(),
  defaultReadRoute()==='mumbai'?'Rollout default (Mumbai)':'Rollout default (Automatic)');
 toolPages.draw('timing','','Timing log',
  '<p>Area timings end at the first view. The Clients register read is measured separately. Targets and timings clear on sign-out.</p>'+
  `<div class="filters"><label>Settings and Financial Reports read routing for this browser<select id="staffReadRoute">${routeOptions}</select></label></div>`+
  `<div class="filters" id="timingSettings"><label>Action<select id="timingAction">${options(Object.entries(measuredActions),selectedAction)}</select></label>${targetInput}<button type="button" id="timingSet">Set target</button></div>`+
  (summary?`<div class="scroll"><table><caption>Screen timings this session</caption><thead><tr><th>Action</th><th>Context</th><th>Runs</th><th>Typical (p50)</th><th>Slow (p95)</th><th>Failed</th></tr></thead><tbody>${summary}</tbody></table></div>`:'')+
  `<div class="scroll"><table><thead>${heading}</thead><tbody>${rows||'<tr><td colspan="6">No measured actions yet.</td></tr>'}</tbody></table></div>`+
  (data?.me?.category_code==='PARTNER'?'<h3>Server lists</h3><p>Measures once which lists make the workspace load slow, using your own access. It takes about as long as one full load.</p><div class="filters"><button type="button" id="timingProfile">Measure server lists</button></div><div id="timingProfileResult"></div>':''));
 $('#timingProfile')?.addEventListener('click',measureServerLists);
 $('#staffReadRoute').onchange=e=>{
  if(e.target.value)localStorage.setItem(readRouteKey,e.target.value);
  else localStorage.removeItem(readRouteKey);
 };
 const action=$('#timingAction'),target=$('#timingSettings [name=timing_seconds]');
 action.onchange=()=>{target.value=timingTargets.get(action.value)??'';};
 $('#timingSet').onclick=()=>{
  if(target.value&&!target.reportValidity())return;
  if(target.value)timingTargets.set(action.value,Number(target.value));
  else timingTargets.delete(action.value);
  openTimingLog();
 };
}
async function request(p,{auth=true,...options}={}){
 if(!auth)return send(p,options);
 if(accessBlocked&&p.action!=='logout'&&p.action!=='workspace_context')throw Error('Workspace access changed. Reload before continuing.');
 const action=p?.action,started=Object.hasOwn(measuredActions,action)?performance.now():null;
 const staffId=data?.me.staff_id,role=data?.me.category_code,area=view;
 let error=false,firstSession;
 try{const result=await retryWorkspaceRead(p,async()=>{
  const ctx=await session.beforeRequest();
  if(firstSession&&firstSession!==ctx.session_id)throw Error('Your session changed. Please open the workspace again.');
  firstSession=ctx.session_id;
  try{const value=await send(p,{...options,headers:ctx.headers,timeoutMs:options.timeoutMs||WORKSPACE_READ_TIMEOUTS[action]||0});session.accept(ctx);return value;}
  catch(cause){session.reject(ctx,cause);throw cause;}
 },{enabled:!options.file&&!options.blob&&!options.uploadKind});if(/^(?:kra_|incoming_)/.test(String(p?.action||''))||options.uploadKind==='incoming')cardFacts.at=0;if(/^(?:compliance_|edd_|kyc_|engagement_|project_|client_save|client_setup_|client_status_policy_set)/.test(String(p?.action||'')))cardFacts.at=0;
  for(const section of sectionsAffectedByMutation(action,options)){sectionLoadedAt.delete(section);if(section==='document_register')documentPage=null;if(section==='finance_registers')suite.invalidateInvoicePage();if(section==='tax_registers')suite.invalidateTaxCasePage();if(section==='communications_registers')suite.invalidateCommunicationPage();if(['communications_registers','kyc_detail_register'].includes(section))clientActivityPage=null;
  if(['contact_register','document_register','kyc_detail_register'].includes(section))profileRegister=null;if(section==='timesheet_register')v6.invalidateTimesheetPage();if(section==='people_registers')suite.invalidatePeoplePage();}
  if(/^incoming_(accept|archive|kyc_approve|choose_client|set_handling)$/.test(String(p?.action||''))||options.uploadKind==='incoming')setTimeout(()=>refreshNavBadges(true),500);{const again=alreadyImportedNote(result,action);if(again)setTimeout(()=>notice(again),0);}return result;}
 catch(cause){error=true;if(!['workspace','workspace_landing','workspace_section','workspace_context','release_info'].includes(action)&&isConnectionDrop(cause))throw Object.assign(Error(connectionDropMessage(action)),{cause,connection_dropped:true});throw cause;}
 finally{if(started!==null&&data?.me.staff_id===staffId)recordWorkspaceTiming(action,{started,role,area,error});}
}
const load=createLoadQueue(options=>loadNow(options));
async function loadNow({waitForPresence=false,workspaceModules=[],backendRelease=null,...requestOptions}={}){
 const address=activeWorkspaceHash??location.hash,route=workspaceRoute(address)||{view:'home'};
 const requestedTab=new URLSearchParams(String(address).replace(/^#/, '')).get('tab');
 if(route.view==='clientfile')route.profileTab=requestedTab||'overview';
 if(route.view==='projects'&&route.id)route.projectTab=requestedTab||'Tasks';
 route.front=isFront(route,address,data?.me?.category_code||landingRoleHint);
 const wanted=mergeWorkspaceModules(routeModules(route),workspaceModules);
 const wantedSections=mergeSectionData(routeSections(route),[...explicitSectionUse],route.view==='clients'&&!route.front&&(requestedTab==='proposals'||data?.workspace_sections?.includes('client_proposals'))?['client_proposals']:[]);
 const previous=data;
 // The standalone page and the workspace bootstrap are separately authorised.
 // Run their initial reads together, then accept the page only if its scope,
 // release and exact paging parameters match the authenticated snapshot.
 if(!route.front&&route.view==='documents')previous?useDocumentKind(requestedTab):documentsFromAddress(route,address);
 const initialDocuments=!previous&&!route.front&&pagedDocuments(route)?startDocumentPage(documentPageParameters(route)):null;
 const initialLead=!previous&&!route.front&&route.view==='leads'&&(!requestedTab||requestedTab==='Inbox')&&landingLeadAccess
  ?startLeadPage({page:0,stage:'Inbox',query:'',firmId:firm||null}):null;
 const initialClients=!previous&&route.view==='clients'&&!route.front&&!/[#&]list=/.test(location.hash)&&['PARTNER','MANAGER'].includes(landingRoleHint)
  ?startClientPage():null;
 const financePlan=route.front||/[#&]list=/.test(location.hash)?null:initialFinancePagePlan({previous,financeAccess:landingFinanceAccess,route,tab:requestedTab||suite.tabOf('finance')[0],firmId:firm});
 const initialFinance=financePlan?startFinanceInvoicePage(financePlan):null;
 const timeRequests=initialTimePageRequests({previous,role:landingRoleHint,route,tab:['My time','My HR'].includes(requestedTab)?null:requestedTab,defaultTab:suite.tabOf('time')[0],firmId:firm,today:today()})
  .filter(payload=>!route.front&&(requestedTab!=='My time'||payload.kind==='timesheet_page')&&(requestedTab!=='My HR'||payload.kind==='people_page'));
 const timeReads=new Map(timeRequests.map(payload=>{
  const read=request(payload);void read.catch(()=>{});
  return [timePageRequestKey(payload),read];
 }));
 const next=await request({action:'workspace',workspace_modules:wanted,workspace_sections:wantedSections},requestOptions);
 if(backendRelease&&!sameWorkspaceRelease(next.access_context,document.documentElement.dataset.releaseCommit,document.documentElement.dataset.build))
  throw Object.assign(Error('Refresh to open the current workspace release.'),{code:'RELEASE_MISMATCH'});
 if(accessBlocked)return;if(!previous&&landingRoleHint&&next.me?.category_code!==landingRoleHint)throw Error('Your role changed. Refresh to open your authorised workspace.');if(previous?.access_context&&releaseOnlyChange({...previous.access_context,scope_stamp:'any'},{...next.access_context,scope_stamp:'any'})){announceRelease(true);return;}if(previous?.access_context&&!sameAccessIdentity(previous.access_context,next.access_context)){lockWorkspaceAccess();return;}data=next;documentPage=null;if(data.access_context)void clearOwnedWorkspaceCaches(data.access_context.build);sectionLoadedAt=new Map([...(data.workspace_modules||[]),...(data.workspace_sections||[])].map(key=>[key,Date.now()]));registerExtras.clear();clientProfileRequest=null;syncViewStaff();clientPage=null;clientMappingReadiness=null;clientMappingReadinessRequest=null;document.body.classList.add('workspace-active');$('#signin').hidden=true;$('#workspace').hidden=false;$('#account').innerHTML=`${staffNumberHtml(data.me,esc)}${accountMenuHtml('id="logout"')}`;document.dispatchEvent(new document.defaultView.Event('pcl-account-menu'));$('#logout').onclick=()=>presence.requestLogout();bindGlobalMessenger(messengerContext,canArea('communications')&&canUseAction(data.me.restricted_rights,{action:'discussion_list'}));
 $('#greeting').textContent='My workspace';
 $('#firmFilter').innerHTML=options(data.firms.map(x=>[x.firm_id,x.firm_code+' · '+x.legal_name]),firm,'All firms');
 $('.firm-picker').hidden=data.me.category_code==='INTERN';
 const reference=activeWorkspaceHash===null?communicationReference(location.hash):null;
 if(reference)writeWorkspaceAddress('#view=communications',true,0);
 if(initialLead&&data.access_context&&canOpenWorkspace('leads'))initialLeadPages.set(data,initialLead);
 if(initialFinance&&data.access_context&&canOpenWorkspace('finance')&&!data.me.restricted_rights?.includes('invoice.view'))initialFinancePages.set(data,initialFinance);
 if(timeReads.size&&data.access_context&&data.me.category_code==='ASSISTANT'&&canArea('time_hr'))initialTimePages.set(data,timeReads);
 route.front=isFront(route,address,data.me.category_code);
 if(canOpenWorkspace(route.view)&&!route.front)await prepareAreaCode(route.view,requestedTab);
 applyWorkspaceRoute();
 if(initialDocuments&&Array.isArray(data.workspace_sections)&&pagedDocuments(currentRoute())&&!currentRoute().front)getDocumentPage(initialDocuments);
 if(initialClients&&data.access_context&&view==='clients'&&isLeader())void fetchClientPage(initialClients);
 render();
 if(view==='clientfile'&&clientProfileRequest?.id===selectedClient)await clientProfileRequest.promise;
 if(reference&&view==='communications')await openCommunicationReference(reference);
 if(route.record&&view===route.view)await openRecordReference(route.record);
 if(waitForPresence)await presence.refresh();else void presence.refresh();}
function lockWorkspaceAccess(){
 if(accessBlocked)return;
 accessBlocked=true;documentPage=null;sectionLoadedAt.clear();leads?.reset?.();leads=null;releaseGlobalMessenger(messengerContext);
 // Hide but do not discard unsaved editor fields or saved drafts. An explicit
 // reload is required; background changes must not overwrite pending work.
 $('#workspace').hidden=true;$('#editor').style.visibility='hidden';$('#editor').inert=true;
 showAccessReload(document);
}
// The release moved on while this page is open. The page stays usable; `needed` shows the bar again when something now needs the new version.
let releaseBarSeen=0;
const unsavedWork=()=>editorPending||savingWorkspaceForms.size>0||inlineWorkspaceFormChanged()||pageHasUnsaved()||!!$('#editor').open&&editorEdited&&!drafts?.current()?.saved();
function announceRelease(needed=false){if(accessBlocked||!needed&&Date.now()-releaseBarSeen<600000&&!document.querySelector('#releaseBar'))return;releaseBarSeen=Date.now();showReleaseBar(document,{unsaved:unsavedWork});}
const releaseError=()=>Object.assign(Error('Nexus has been updated. Update this page to open the section.'),{needsUpdate:true});
const accessMonitor=createWorkspaceAccessMonitor({onRelease:()=>announceRelease(),current:()=>accessBlocked?null:data?.access_context,read:()=>request({action:'workspace_context'}),onChange:lockWorkspaceAccess});
const checkAccessOnWake=()=>{if(!document.hidden&&!accessBlocked&&data?.access_context)void accessMonitor.check();};
window.addEventListener('focus',checkAccessOnWake);document.addEventListener('visibilitychange',checkAccessOnWake);window.setInterval(checkAccessOnWake,30000);
const sectionPending=new WeakMap();
let sectionLoadedAt=new Map(),explicitSectionUse=new Set();
async function ensureWorkspaceSection(section,options={}){
 if(options?.persistForView)explicitSectionUse.add(section);
 const before=data;
 if(!before||!Array.isArray(before.workspace_sections)||accessBlocked)return;
 if(CORE_AREAS[section]&&!canArea(CORE_AREAS[section]))return;
 const history=Object.hasOwn(HISTORY_DATA,section);
 if(section==='client_proposals'&&(!before.me.allowed_areas.includes('clients')||(before.me.restricted_rights||[]).includes('client.view')))return;
 if((history?before.workspace_modules:before.workspace_sections)?.includes(section)&&sectionFresh(sectionLoadedAt.get(section)))return;
 if(history&&!before.me.allowed_areas.includes('projects')){
  // Legacy workspace requests returned empty history when Projects was denied.
  for(const key of HISTORY_DATA[section])before[key]=[];
  before.workspace_modules=[...new Set([...(before.workspace_modules||[]),section])];return;
 }
 // Legacy responses contain all groups; modern responses mark loaded groups,
 // including a genuinely empty register, explicitly.
 const bySection=sectionPending.get(before)||new Map();sectionPending.set(before,bySection);
 if(bySection.has(section))return bySection.get(section);
 const pending=(async()=>{
  const result=await request({action:'workspace_section',section});
  if(data!==before||accessBlocked)throw Error('The workspace changed while loading. Retry the section.');
  if(before.access_context&&releaseOnlyChange(before.access_context,result)){announceRelease(true);throw releaseError();}if(before.access_context&&!sameAccessContext(before.access_context,result)){lockWorkspaceAccess();throw Error('Workspace access changed.');}
  if(!sameWorkspaceRelease(result,document.documentElement.dataset.releaseCommit,document.documentElement.dataset.build))throw releaseError();
  applySectionData(before,result,section);sectionLoadedAt.set(section,Date.now());
 })().finally(()=>bySection.delete(section));
 bySection.set(section,pending);return pending;
}
// Related on-demand groups share one authenticated request. Keep the old
// single-section path for explicit actions, pagination and concurrent loads.
const LEADS_LOOK={view:'all',sort:'newest',size:25};
function startLeadPage({page,stage,query,firmId,look=LEADS_LOOK}){
 const read=request({action:'workspace_section',section:'lead_registers',page,stage,query,firm_id:firmId,...look});
 void read.catch(()=>{});
 return {key:JSON.stringify([page,stage,query,firmId,look]),read};
}
async function exportLeads({stage,query,firmId,look}){
 const before=data,r=await request({action:'workspace_section',section:'lead_registers',page:0,stage,query,firm_id:firmId,...look,export:true});
 if(data!==before||accessBlocked)throw Error('The workspace changed while the file was being made.');
 return r;
}
async function readLeadPage({page,stage,query,firmId,look=LEADS_LOOK}){
 const before=data;
 if(!before||accessBlocked||!canArea('leads'))throw Error('The lead register is unavailable.');
 const initial=initialLeadPages.get(before);
 initialLeadPages.delete(before);
 const result=await (initial?.key===JSON.stringify([page,stage,query,firmId,look])?initial:startLeadPage({page,stage,query,firmId,look})).read;
 if(data!==before||accessBlocked)throw Error('The workspace changed while loading leads.');
 if(before.access_context&&releaseOnlyChange(before.access_context,result)){announceRelease(true);throw releaseError();}if(before.access_context&&!sameAccessContext(before.access_context,result)){lockWorkspaceAccess();throw Error('Workspace access changed.');}
 if(!sameWorkspaceRelease(result,document.documentElement.dataset.releaseCommit,document.documentElement.dataset.build))throw releaseError();
 const meta=result.lead_page;
 if(result.section!=='lead_registers'||!meta||meta.page!==page||meta.page_size!==look.size||meta.view!==look.view||meta.sort!==look.sort||meta.stage!==stage||meta.query!==query||meta.firm_id!==firmId||!Number.isInteger(meta.total)||meta.total<0||typeof meta.has_more!=='boolean'||!meta.counts||!Array.isArray(result.suite?.leads)||result.suite.leads.length>look.size)throw Error('The lead register did not load. Retry the page.');
 return {...meta,rows:result.suite.leads};
}
function startFinanceInvoicePage({page,query,firmId,register='invoices',scope=null,filters=null}){
 const invoice=register==='invoices',client=scope?.kind==='client'?scope.id:null,project=scope?.kind==='project'?scope.id:null;
 const read=request({action:'workspace_section',section:'finance_registers',kind:invoice?'invoice_page':'finance_page',register,page,query,firm_id:firmId,client_id:client,project_id:project,...(filters?{filters}:{})});
 void read.catch(()=>{});
 return {key:financePageRequestKey({page,query,firmId,register,scope,filters}),read};
}
// The Excel file of a Finance list: every record it matches, under the same access check as the page on screen.
async function exportFinanceList({query,firmId,register='invoices',scope=null,filters}){
 const before=data;if(!before||accessBlocked||!canArea('billing_wip'))throw Error('The list is unavailable.');
 const result=await request({action:'workspace_section',section:'finance_registers',kind:register==='invoices'?'invoice_export':'finance_export',register,page:0,query,firm_id:firmId,client_id:scope?.kind==='client'?scope.id:null,project_id:scope?.kind==='project'?scope.id:null,filters});
 if(data!==before||accessBlocked||!sameSectionAccess(before,result)||!result.file?.base64)throw Error('The list could not be exported. Try again.');
 return result.file;
}
async function readFinanceInvoicePage({page,query,firmId,register='invoices',scope=null,filters=null}){
 const before=data;
 if(!before||accessBlocked||!canArea('billing_wip'))throw Error('The invoice register is unavailable.');
 const invoice=register==='invoices',client=scope?.kind==='client'?scope.id:null,project=scope?.kind==='project'?scope.id:null;
 const parameters={page,query,firmId,register,scope,filters},size=filters?.size||25;
 const initial=initialFinancePages.get(before);
 initialFinancePages.delete(before);
 // Only consume the exact first page. A different firm, register, search or
 // record scope starts its own independently authorised read.
 const result=await (initial?.key===financePageRequestKey(parameters)?initial:startFinanceInvoicePage(parameters)).read;
 if(data!==before||accessBlocked)throw Error('The workspace changed while loading the invoice register.');
 if(!sameSectionAccess(before,result)||!sameWorkspaceRelease(result,document.documentElement.dataset.releaseCommit,document.documentElement.dataset.build)){
  lockWorkspaceAccess();throw Error('Workspace access changed.');
 }
 const payload=invoice?result.invoice_page:result.finance_page;
 if(result.section!=='finance_registers'||payload?.page!==page||payload.page_size!==size||payload.query!==query||filters&&payload.filters?.view!==filters.view||
    payload.firm_id!==firmId||payload.client_id!==client||payload.project_id!==project||(!invoice&&payload.register!==register)||!Number.isInteger(payload.total)||payload.total<0||typeof payload.has_more!=='boolean'||
    !Array.isArray(payload.rows)||payload.rows.length>size||(invoice&&!payload.summary))throw Error('The Finance register did not load. Retry the page.');
 return payload;
}
async function readTaxCasePage({page,query,firmId,scope,look={view:'all',sort:'newest',size:25,tax:''},out=false}){
 const before=data;
 if(!before||accessBlocked||!canArea('projects'))throw Error('The filing pack register is unavailable.');
 const client=scope?.kind==='client'?scope.id:null,project=scope?.kind==='project'?scope.id:null;
 const result=await request({action:'workspace_section',section:'tax_registers',kind:'tax_case_page',page,query,firm_id:firmId,client_id:client,project_id:project,...look,...(out?{export:true}:{})});
 if(data!==before||accessBlocked)throw Error('The workspace changed while loading filing packs.');
 if(!sameSectionAccess(before,result)||!sameWorkspaceRelease(result,document.documentElement.dataset.releaseCommit,document.documentElement.dataset.build)){
  lockWorkspaceAccess();throw Error('Workspace access changed.');
 }
 if(out)return result;
 const register=result.tax_case_page;
 if(result.section!=='tax_registers'||register?.page!==page||register.page_size!==look.size||register.view!==look.view||register.query!==query||
    register.firm_id!==firmId||register.client_id!==client||register.project_id!==project||
    !Number.isInteger(register.total)||register.total<0||typeof register.has_more!=='boolean'||
    !Array.isArray(register.rows)||register.rows.length>look.size)throw Error('The filing pack register did not load. Retry the page.');
 return register;
}
const LIST_LOOK={view:'all',sort:'newest',size:25};
async function readCommunicationPage({page,query,firmId,register,look=LIST_LOOK,out=false}){
 const before=data;
 if(!before||accessBlocked||!canArea('communications'))throw Error('The communications register is unavailable.');
 const result=await request({action:'workspace_section',section:'communications_registers',kind:'communication_page',page,query,firm_id:firmId,register,...look,...(out?{export:true}:{})});
 if(data!==before||accessBlocked)throw Error('The workspace changed while loading communications.');
 if(!sameSectionAccess(before,result)||!sameWorkspaceRelease(result,document.documentElement.dataset.releaseCommit,document.documentElement.dataset.build)){
  lockWorkspaceAccess();throw Error('Workspace access changed.');
 }
 if(out)return result;
 const list=result.communication_page;
 if(result.section!=='communications_registers'||list?.page!==page||list.page_size!==look.size||list.view!==look.view||list.register!==register||list.query!==query||
    list.firm_id!==firmId||!Number.isInteger(list.total)||list.total<0||
    typeof list.has_more!=='boolean'||!Array.isArray(list.rows)||list.rows.length>look.size)throw Error('The communications register did not load. Retry the page.');
 return list;
}
function readInitialTimePage(snapshot,payload){
 const pending=initialTimePages.get(snapshot),key=timePageRequestKey(payload),read=pending?.get(key);
 pending?.delete(key);
 return read||request(payload);
}
async function readTimesheetPage({page,week,firmId,approvals,look=LIST_LOOK,out=false}){
 const before=data;
 if(!before||accessBlocked||!canArea('time_hr'))throw Error('The timesheet register is unavailable.');
 const result=await (out?request:payload=>readInitialTimePage(before,payload))({action:'workspace_section',section:'timesheet_register',kind:'timesheet_page',page,week,firm_id:firmId,approvals,...look,...(out?{export:true}:{})});
 if(data!==before||accessBlocked)throw Error('The workspace changed while loading time entries.');
 if(!sameSectionAccess(before,result)||!sameWorkspaceRelease(result,document.documentElement.dataset.releaseCommit,document.documentElement.dataset.build)){
  lockWorkspaceAccess();throw Error('Workspace access changed.');
 }
 if(out)return result;
 const list=result.timesheet_page;
 if(result.section!=='timesheet_register'||list?.page!==page||list.page_size!==look.size||list.view!==look.view||list.week!==week||list.approvals!==approvals||
    list.firm_id!==firmId||!Number.isInteger(list.total)||list.total<0||typeof list.has_more!=='boolean'||!Array.isArray(list.rows)||
    list.rows.length>look.size||!list.hours_by_day)throw Error('The timesheet register did not load. Retry the page.');
 return list;
}
async function readPeoplePage({page,register,look=LIST_LOOK,out=false}){
 const before=data;
 if(!before||accessBlocked||!canArea('time_hr'))throw Error('The HR register is unavailable.');
 const result=await (out?request:payload=>readInitialTimePage(before,payload))({action:'workspace_section',section:'people_registers',kind:'people_page',page,register,...look,...(out?{export:true}:{})});
 if(data!==before||accessBlocked)throw Error('The workspace changed while loading HR records.');
 if(!sameSectionAccess(before,result)||!sameWorkspaceRelease(result,document.documentElement.dataset.releaseCommit,document.documentElement.dataset.build)){
  lockWorkspaceAccess();throw Error('Workspace access changed.');
 }
 if(out)return result;
 const list=result.people_page;
 if(result.section!=='people_registers'||list?.page!==page||list.page_size!==look.size||list.view!==look.view||list.register!==register||
    !Number.isInteger(list.total)||list.total<0||typeof list.has_more!=='boolean'||!Array.isArray(list.rows)||list.rows.length>look.size){
  throw Error('The HR register did not load. Retry the page.');
 }
 return list;
}
async function ensureWorkspaceSections(sections){
 const before=data;
 if(!before||!Array.isArray(before.workspace_sections)||accessBlocked)return;
 const bySection=sectionPending.get(before)||new Map();sectionPending.set(before,bySection);
 const outstanding=[],keys=[];
 for(const section of new Set(sections)){
  const history=Object.hasOwn(HISTORY_DATA,section);
  if(CORE_AREAS[section]&&!canArea(CORE_AREAS[section]))continue;
  if(section==='client_proposals'&&(!before.me.allowed_areas.includes('clients')||(before.me.restricted_rights||[]).includes('client.view')))continue;
  if((history?before.workspace_modules:before.workspace_sections)?.includes(section)&&sectionFresh(sectionLoadedAt.get(section)))continue;
  if(history&&!before.me.allowed_areas.includes('projects')){outstanding.push(ensureWorkspaceSection(section));continue;}
  if(bySection.has(section)){outstanding.push(bySection.get(section));continue;}
  keys.push(section);
 }
 if(keys.length===1)outstanding.push(ensureWorkspaceSection(keys[0]));
 if(keys.length>1){
  const pending=(async()=>{
   const result=await request({action:'workspace_section',sections:keys});
   if(data!==before||accessBlocked)throw Error('The workspace changed while loading. Retry the section.');
   if(before.access_context&&releaseOnlyChange(before.access_context,result)){announceRelease(true);throw releaseError();}if(before.access_context&&!sameAccessContext(before.access_context,result)){lockWorkspaceAccess();throw Error('Workspace access changed.');}
   if(!sameWorkspaceRelease(result,document.documentElement.dataset.releaseCommit,document.documentElement.dataset.build)||
      !(result.sections||[]).every(part=>sameWorkspaceRelease(part,document.documentElement.dataset.releaseCommit,document.documentElement.dataset.build)))
    throw releaseError();
   applySectionBatch(before,result,keys);for(const key of keys)sectionLoadedAt.set(key,Date.now());
  })().finally(()=>keys.forEach(key=>bySection.delete(key)));
  keys.forEach(key=>bySection.set(key,pending));outstanding.push(pending);
 }
 await Promise.all(outstanding);
}
let viewStaff=VS_DEFAULT,viewStaffOpts=null,viewStaffFor='';
function paintStaffPicker(){const w=$('#staffPicker');if(!w)return;const ok=hasPicker(viewStaffOpts);w.hidden=!ok;$('#staffFilter').innerHTML=ok?pickerOptions(viewStaffOpts,esc,viewStaff,data.me.staff_id):'';}
async function loadViewStaff(){const who=data.me.staff_id;viewStaffFor=who;try{const o=await request({action:'view_staff_options'});if(viewStaffFor!==who)return;viewStaffOpts=o;}catch{viewStaffOpts=null;}paintStaffPicker();if(['time','team','projects','task'].includes(view))render();}
function syncViewStaff(){if(viewStaffFor!==data.me.staff_id){viewStaff=VS_DEFAULT;viewStaffOpts=null;paintStaffPicker();void loadViewStaff();}}
// Navigation step 3: People & Time is one area. Its head carries the Timing log (moved from the top bar) and, for leaders, the Workload page.
function peopleHead(){const lead=['PARTNER','MANAGER','SUPERVISOR'].includes(data.me.category_code);return `<section class="card" id="peopleTimeHead">${pageFrame({title:AREA_NAMES.time,esc,summary:`Your time, attendance, leave and credentials${lead?', and your team\'s workload':''}.`,moreHtml:`${lead?`<button type="button" data-view="team">${esc(AREA_NAMES.team)}</button>`:''}${lead?suite.button('tools-target','95% register'):''}<button type="button" id="openTimingLog">Timing log</button>`})}</section>`;}
function staffAttendancePanel(){const panel='<section class="card section-space" id="staffAttendance"><p class="muted">Loading attendance…</p></section>';return !hasPicker(viewStaffOpts)?'':timePage==='Staff attendance'?`<section class="card">${listFrame('time','Staff attendance',{esc,more:[{label:'Refresh',data:{'data-staff-att':'refresh'}}]})}</section>${panel}`:panel;}
let attendanceRequest=null;
async function paintStaffAttendance(refresh=false){
 const box=$('#staffAttendance'),snapshot=data,selection=viewStaff;
 if(!box||!hasPicker(viewStaffOpts))return;
 const target=targetOf(selection,snapshot.me.staff_id);
 if(refresh||attendanceRequest?.snapshot!==snapshot||attendanceRequest.target!==target||
    attendanceRequest.finished&&Date.now()-attendanceRequest.finished>=30000){
  const entry={snapshot,target,finished:0,request:null};
  entry.request=request({action:'presence_team',target_staff_id:target}).finally(()=>{entry.finished=Date.now();});
  attendanceRequest=entry;
 }
 const entry=attendanceRequest;
 try{
  const result=await entry.request,host=$('#staffAttendance');
  if(!host||data!==snapshot||selection!==viewStaff||attendanceRequest!==entry||accessBlocked)return;
  host.innerHTML=`<div class="section-head"><h2>${esc(attendanceTitle(selection,viewStaffOpts))}</h2><button type="button" data-staff-att="refresh">Refresh</button></div>${attendanceCards(result.rows,esc)}`;
 }catch(error){
  if(data===snapshot&&selection===viewStaff&&attendanceRequest===entry&&!accessBlocked){
   attendanceRequest=null;
   const host=$('#staffAttendance');if(host)host.innerHTML=`<h2>Attendance</h2><p class="info">${esc(error.message)}</p>`;
  }
 }
}
function filtered(){const projects=data.projects.filter(p=>!firm||p.handling_firm_id===firm),ids=new Set(projects.map(x=>x.project_id));return {projects,tasks:(['projects','task'].includes(view)?narrowTasks(data.tasks,viewStaff,data.me.staff_id):data.tasks).filter(t=>!firm||ids.has(t.project_id)),clients:data.clients.filter(c=>!firm||data.client_firms?.some(l=>l.client_id===c.client_id&&l.firm_id===firm)),documents:data.documents.filter(d=>!firm||d.handling_firm_id===firm)};}
const clientMissing=c=>[...(c.missing_fields||[]),...(!c.legal_structure?['Legal structure']:[]),...(!c.legal_entity_type?['Legal Entity Type']:[]),...(String(c.entity_evidence||'').trim().length<10?['Legal entity evidence']:[]),...(!c.year_end_month||!c.year_end_day?['Financial year-end']:[])];
function viewClientFile(clientId){const c=data.clients.find(x=>x.client_id===clientId&&x.details_visible);if(!c){notice('Client details are available after the project or task is allocated to you.',true);return;}const fields=[['KRA PIN',c.kra_pin],['Sector',c.primary_sector],['Branch',c.branch_location],['Legal structure',c.legal_structure],['Subcategory',c.legal_subtype],['Accounting family (legal entity type)',c.legal_entity_type],['Financial year-end',c.year_end_month&&c.year_end_day?`${String(c.year_end_day).padStart(2,'0')}/${String(c.year_end_month).padStart(2,'0')}`:'' ],['Incorporation date',c.incorporation_date],['Entity evidence',c.entity_evidence]],projects=data.projects.filter(p=>p.client_id===clientId);modal('Client file · '+c.company_name,`<p class="muted">Read-only client details for work assigned to you.</p><div class="scroll"><table><tbody>${fields.map(([label,value])=>`<tr><th>${esc(label)}</th><td>${esc(value||'Not recorded')}</td></tr>`).join('')}</tbody></table></div><h3>Assigned project work</h3>${projects.length?`<div class="actions">${projects.map(p=>`<button type="button" data-open-project="${p.project_id}">${esc(p.project_name)}</button>`).join('')}</div>`:'<p class="muted">No project is currently linked to this client.</p>'}`);}
const clientName=id=>data.clients.find(x=>x.client_id===id)?.company_name||'Assigned record';
const projectName=id=>data.projects.find(x=>x.project_id===id)?.project_name||'Assigned task';
const staffName=id=>data.staff.find(x=>x.staff_id===id)?.full_name||data.candidates?.find(x=>x.staff_id===id)?.full_name||'Assigned staff';
// On the project, task and calendar pages a colleague is one name and the staff number (staff-numbers.mjs).
const staffLabel=id=>{const s=data.staff.find(x=>x.staff_id===id),p=data.candidates?.find(x=>x.staff_id===id)||s;return p?nameAndNumber({...p,staff_number:p.staff_number||s?.login_id}):staffName(id);};
const firmName=id=>data.firms.find(x=>x.firm_id===id)?.firm_code||'';
// ---- Menu state: which parents are open (remembered per person in this browser), the count badges, and the mobile drawer.
let navBadges={},navOpen=new Set(),navOpenFor='',navLastView='',navBadgeAt=0,navBadgeBusy=false;
function navOpenSet(staffId,items,isActive){
 if(navOpenFor!==staffId){navOpen=readOpen(globalThis.localStorage,staffId);navOpenFor=staffId;navLastView='';}
 if(navLastView!==view){navLastView=view;
  // The lists of a section fold away again when the person leaves it, so the left menu stays short.
  const kept=new Set([...navOpen].filter(k=>!items.some(i=>(i.key||i.view)===k&&(i.subs||[]).some(x=>x.href)))),next=openForView(kept,items,isActive);if([...next].join()!==[...navOpen].join()){navOpen=next;writeOpen(globalThis.localStorage,staffId,navOpen);}}
 return navOpen;
}
function toggleNavGroup(key){
 if(navOpen.has(key))navOpen.delete(key);else navOpen.add(key);
 writeOpen(globalThis.localStorage,data.me.staff_id,navOpen);nav();
 document.querySelector(`#sideNav [data-nav-toggle="${key}"]`)?.focus();
}
// The Incoming review count. The database applies the same visibility and role rules as the queue; a role that may not review gets zero.
async function refreshNavBadges(force=false){
 if(!data?.me||navBadgeBusy||(!force&&Date.now()-navBadgeAt<45000))return;
 void refreshForensicMenu(force);void refreshMlroMenu(force);
 if(!moduleLinks(data.me,'documents',canArea).some(x=>x.badge==='incoming'))return;
 navBadgeBusy=true;
 try{const r=await request({action:'incoming_badge'});navBadges={...navBadges,incoming:{waiting:Number(r.waiting||0),overdue:Number(r.overdue||0)}};navBadgeAt=Date.now();nav();}
 catch{navBadgeAt=Date.now();/* a failed count must never stop the menu: leave the last number in place and try again later */}
 finally{navBadgeBusy=false;}
}
// The "Forensic files" menu entry shows only when the database says this person is on a forensic access list (or is a Partner, who can open one).
// Until it answers, and if it fails, the entry stays hidden. Nothing about any file is returned: only yes or no.
let forensicMenuAt=0,forensicMenuBusy=false;
// Build 2865: the Restricted reports link shows only to the MLRO. The database decides; if it does not answer, the link stays hidden.
let mlroMenuAt=0,mlroMenuBusy=false;
async function refreshMlroMenu(force=false){
 if(!data?.me||mlroMenuBusy||(!force&&Date.now()-mlroMenuAt<120000))return;
 mlroMenuBusy=true;
 try{const r=await request({action:'sar_menu'}),show=r.mlro===true;mlroMenuAt=Date.now();if(show!==navFlags.mlro){navFlags={...navFlags,mlro:show};nav();}}
 catch{mlroMenuAt=Date.now();}
 finally{mlroMenuBusy=false;}
}
async function refreshForensicMenu(force=false){
 if(!data?.me||forensicMenuBusy||!canArea('audit')||(!force&&Date.now()-forensicMenuAt<120000))return;
 forensicMenuBusy=true;
 try{const r=await request({action:'forensic_menu'}),show=r.show===true;forensicMenuAt=Date.now();if(show!==navFlags.forensic){navFlags={...navFlags,forensic:show};nav();}}
 catch{forensicMenuAt=Date.now();}
 finally{forensicMenuBusy=false;}
}
function setNavDrawer(open){document.body.classList.toggle('nav-open',!!open);$('#navToggle')?.setAttribute('aria-expanded',String(!!open));}
function nav(){const catalog=WORKSPACE_AREAS,cards=catalog.filter(item=>canArea(item.area)&&roleCanOpenAreaView(data.me.category_code,item.view)).map(item=>`<button class="workspace-area-card tone-${item.tone}" type="button" data-view="${item.view}" data-area="${item.area}"><span class="workspace-area-icon" aria-hidden="true">${item.icon}</span><b>${esc(item.title)}</b><small>${esc(item.desc)}</small></button>`).join('');const by=v=>catalog.find(item=>item.view===v&&canArea(item.area)&&roleCanOpenAreaView(data.me.category_code,item.view)),leaf=(v,title,icon)=>{const it=by(v);return it?{view:v,title,icon:icon||it.icon}:null;},
  team=['PARTNER','MANAGER','SUPERVISOR'].includes(data.me.category_code)&&canArea('time_hr')?{view:'team',title:AREA_NAMES.team,icon:'♙'}:null,
  lead=leaf('leads',AREA_NAMES.leads,'＋'),audit=leaf('audit',AREA_NAMES.audit,'✓'),staffLeaf=leaf('staff',AREA_NAMES.staff,'♙'),settingsLeaf=leaf('firms',AREA_NAMES.firms,'⚙'),
  modLinks=v=>moduleLinks(data.me,v,canArea,navFlags),
  parent=(v,title,icon,subs)=>{const it=leaf(v,title,icon);return it?{...it,subs:subs.filter(Boolean)}:null;},
  compliance=(()=>{const subs=modLinks('compliance');return subs.length?{key:GROUP_COMPLIANCE.key,view:GROUP_COMPLIANCE.key,group:true,title:GROUP_COMPLIANCE.title,icon:GROUP_COMPLIANCE.icon,subs}:null;})(),
  people=parent('time',AREA_NAMES.time,'◷',[...modLinks('time'),team]),
  // Navigation step 3: the five approved headings (SIDEBAR_SECTIONS). Leads & Pipeline is its own item under Clients; Audit & Assurance holds Forensic files;
  // People & Time replaces Time & Attendance and Team & HR (Workload is its sub-page for leaders); Staff & Access and Settings sit under Administration.
  sideItems=[{view:'home',title:AREA_NAMES.home,icon:'⌂',subs:[]},lead,leaf('clients',AREA_NAMES.clients,'▦'),parent('documents',AREA_NAMES.documents,'▤',modLinks('documents')),parent('communications',AREA_NAMES.communications,'◉',modLinks('communications')),parent('projects',AREA_NAMES.projects,'▣',modLinks('projects')),parent('tax',AREA_NAMES.tax,'%',modLinks('tax')),parent('audit',AREA_NAMES.audit,'✓',modLinks('audit')),...workEntries(data.me,canArea),pettyCashOnly(data.me)?{...PETTY_CASH_PAGE}:null,leaf('finance',AREA_NAMES.finance,'£'),people,compliance,staffLeaf,settingsLeaf].filter(Boolean),
  pageKey=currentRoute().page||'',toolActive=item=>{const key=toolPageFor('suite',item.suite);return !!key&&!!pageKey&&(key===pageKey||key===TOOL_PAGES[pageKey].parent&&!MODULE_LINKS.some(m=>toolPageFor('suite',m.action)===pageKey));},
  // A section with a link page lists the same links in the left menu, so every list is one press away from any other.
  frontSubs=v=>hasFront(v,data.me.category_code)?frontGroups(v,{role:data.me.category_code,restricted:data.me.restricted_rights||[],flags:{forensic:navFlags.forensic===true,picker:hasPicker(viewStaffOpts)}}).flatMap(([group,links],i,all)=>links.filter(x=>x.tab||x.page||x.list).map((x,n)=>({...x,group:!n&&all.length>3?group:''}))).map(x=>({view:v,group:x.group,title:x.label,badge:x.key||'',href:x.list?workHash(x.list):x.tab?`#view=${v}&tab=${encodeURIComponent(x.tab)}`:toolHash(x.page,{role:data.me.category_code,from:v,canOpen:y=>y===v}),on:frontOn(v,x)})):[],
  frontOn=(v,x)=>{const route=currentRoute();if(view==='clientfile')return v==='clients'&&x.tab==='register';if(x.list||view!==v||route.front&&!route.page)return false;return route.page?!!x.page&&[route.page,TOOL_PAGES[route.page].parent].includes(x.page):x.tab===String(tabOf(v)[0]||'').split(' / ')[0];},
  // The area of work whose projects are listed. Its own entry is then the current one, not Projects & Tasks.
  listed=view==='projects'&&!currentRoute().id&&!currentRoute().page?v6?.workArea?.()?.key||'':'',entryOn=listed&&WORK_MENU.includes(listed),
  sideActive=item=>item.work?item.work===listed:item.suite?toolActive(item):item.view==='projects'&&entryOn?false:view===item.view&&!(item.subs||[]).some(x=>x.suite&&toolActive(x))||(item.view==='projects'&&view==='task')||(item.view==='clients'&&view==='clientfile'),
  itemKey=i=>i.key||i.view,hasSubs=i=>(i.subs||[]).length>0,
  badgeFor=key=>badgeView(navBadges[key]?.waiting,navBadges[key]?.overdue),
  btnHtml=(item,sub,extra='')=>item.work?`<a class="side-item" title="${esc(item.title)}" href="${esc(item.href)}"${sideActive(item)?' aria-current="page"':''}><span class="side-icon" aria-hidden="true">${item.icon}</span><span class="side-label">${esc(item.title)}</span></a>`:item.href?`${item.group?`<span class="side-group-name">${esc(item.group)}</span>`:''}<a class="side-item side-sub" href="${esc(item.href)}"${item.on?' aria-current="true"':''}><span class="side-icon" aria-hidden="true"></span><span class="side-label">${esc(item.title)}</span>${item.badge?badgeHtml(badgeFor(item.badge),esc):''}</a>`:item.suite?`<button class="side-item side-sub side-module" type="button" data-suite="${item.suite}" data-id=""${toolActive(item)?' aria-current="page"':''}><span class="side-icon" aria-hidden="true"></span><span class="side-label">${esc(item.title)}</span>${item.badge?badgeHtml(badgeFor(item.badge),esc):''}</button>`:`<button class="side-item${sub?' side-sub':''}" type="button" title="${esc(item.title)}" data-view="${item.view}"${sideActive(item)?' aria-current="page"':''}><span class="side-icon" aria-hidden="true">${sub?'':item.icon}</span><span class="side-label">${esc(item.title)}</span>${extra}</button>`,
  withLinks=item=>{const links=item.group||item.work?[]:frontSubs(item.view);return links.length?{...item,subs:[...links,...(item.subs||[]).filter(x=>!x.suite)]}:item;},
  menuItems=sideItems.map(withLinks),sectionOn=keys=>menuItems.some(item=>keys.includes(itemKey(item))&&(sideActive(item)||(item.subs||[]).some(x=>!x.href&&sideActive(x)))),
  openSet=navOpenSet(data.me.staff_id,menuItems,item=>!item.href&&sideActive(item)),
  groupHtml=item=>{
   if(!hasSubs(item))return btnHtml(item,false);
   const k=itemKey(item),open=openSet.has(k),roll=open?'':badgeHtml(rollupBadge(item.subs,navBadges),esc),
    label=item.group?`<button class="side-item side-parent" type="button" data-nav-toggle="${k}" aria-expanded="${open}" aria-controls="side-sub-${k}"><span class="side-icon" aria-hidden="true">${item.icon}</span><span class="side-label">${esc(item.title)}</span>${roll}</button>`:btnHtml(item,false,roll),
    chevron=item.group?'':`<button class="side-chevron" type="button" data-nav-toggle="${k}" aria-expanded="${open}" aria-controls="side-sub-${k}" aria-label="${open?'Hide':'Show'} ${esc(item.title)} links"><span aria-hidden="true">${open?'▾':'▸'}</span></button>`;
   return `<div class="side-group${item.group?' side-group-only':''}"><div class="side-row">${label}${chevron}</div><div class="side-subs" id="side-sub-${k}"${open?'':' hidden'}>${item.subs.map(x=>btnHtml(x,true)).join('')}</div></div>`;
  };
const sections=SIDEBAR_SECTIONS;
const rail=readRail(globalThis.localStorage,data.me.staff_id,!!globalThis.matchMedia?.('(min-width:769px) and (max-width:1100px)').matches);
document.body.classList.toggle('side-rail',rail);
$('#sideNav').innerHTML=groupHtml(sideItems[0])+sections.map(([title,keys])=>{
 const links=menuItems.filter(item=>keys.includes(itemKey(item)));
 return links.length?`<section aria-label="${title}"${sectionOn(keys)?' data-current':''}><h3 class="sidebar-section-title">${title}</h3>${sectionOn(keys)?railButtonHtml(rail):''}${links.map(item=>nestedLink(itemKey(item),groupHtml(item))).join('')}</section>`:'';
}).join('');
 document.body.toggleAttribute('data-section-open',sections.some(([,keys])=>sectionOn(keys)));
 const topLink=item=>{const to=item.group?item.subs[0]:item;if(item.work)return {html:`<a href="${esc(item.href)}"${sideActive(item)?' aria-current="true"':''}>${esc(item.title)}</a>`};return {under:NESTED_UNDER[itemKey(item)],html:`<button type="button" ${to.suite?`data-suite="${to.suite}" data-id=""`:`data-view="${to.view}"`}${sideActive(item)||(item.subs||[]).some(x=>!x.href&&sideActive(x))?' aria-current="true"':''}>${esc(item.title)}${badgeHtml(rollupBadge(item.subs,navBadges),esc)}</button>`};};
 paintTopMenu($('#topNav'),topMenuHtml(`<button type="button" class="top-item" data-view="home"${view==='home'?' aria-current="page"':''}>${esc(AREA_NAMES.home)}</button>`,sections.map(([title,keys])=>{const items=menuItems.filter(item=>keys.includes(itemKey(item)));return {title,current:sectionOn(keys),links:items.map(topLink),badge:badgeHtml(rollupBadge(items.flatMap(i=>i.subs||[]),navBadges),esc)};}),{esc,me:data.me}));
 // Navigation step 6: the "All areas" card grid and its top-bar button are gone from the full workspace; the sidebar does the same job
 // (on phones the menu button opens it). The light landing page keeps its own list.
 $('#areasLauncher').hidden=true;$('#nav').innerHTML=cards?'':'<p class="empty">No workspace areas are assigned to this account. Ask your Manager to check access.</p>';$('#areasHome').hidden=true;if(!cards)$('#areasLauncher').hidden=view!=='home';refreshNavBadges();}

const empty=t=>`<div class="empty">${esc(t)}</div>`;
function taskRows(tasks,opts={}){return tasks.length?tasks.map(t=>{let due=t.due_at&&new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date(t.due_at));let overdue=due&&due<today()&&!['Completed','Cancelled'].includes(t.status);const workflow=data.task_procedures?.find(w=>w.task_id===t.task_id),taskStage=workflow&&workflow.profile!=='Supporting task'?stageLabel(workflow):t.status;return `<div class="task task-selectable ${overdue?'overdue':''}" data-task-row="${t.task_id}"><div><a class="task-title" href="#task=${t.task_id}" data-open-task="${t.task_id}">${opts.inProject?'':overdue?'⚠ ':''}${esc(opts.inProject?String(t.task_name).replace(/ · \d{4}-W\d{2}.*$| · \d{4}-\d{2}-\d{2}$/,''):t.task_name)}</a>${(()=>{const preparer=workflow?.prepared_by||t.assigned_to,reviewer=workflow?.reviewer_id&&workflow.reviewer_id!==preparer?workflow.reviewer_id:null,people=`<span class="task-person"><i>Preparer</i> ${esc(staffLabel(preparer)||'Unassigned')}</span>${reviewer?`<span class="task-person"><i>Reviewer</i> ${esc(staffLabel(reviewer))}</span>`:''}${t.assigned_to&&t.assigned_to!==preparer&&t.assigned_to!==reviewer?`<span class="task-person"><i>With</i> ${esc(staffLabel(t.assigned_to))}</span>`:''}`;return opts.inProject?`<small class="task-meta">${people}<span>Due ${esc(shortDate(t.due_at))}</span>${overdue?'<span class="pill-late">Overdue</span>':''}</small>`:`<small class="task-meta"><a class="project-title" href="#project=${t.project_id}" data-open-project="${t.project_id}">${esc(projectName(t.project_id))}</a>${people}<span>Due ${esc(shortDate(t.due_at))}</span></small>`;})()}${t.blocked_reason?`<small>${esc(t.blocked_reason)}</small>`:''}</div><div class="actions task-row-actions">${badge(taskStage)} <button class="${opts.inProject?'primary':''}" data-task="${t.task_id}">${opts.inProject?'Open':'Open task workspace'}</button><button data-task-edit="${t.task_id}">${opts.inProject?'Status':'Update status'}</button> ${!['Completed','Cancelled'].includes(t.status)?`<button data-v6="escalate" data-id="${t.task_id}">${opts.inProject?'Forward':'Forward / Escalate'}</button>`:''}</div></div>`;}).join(''):empty('No tasks in this section.');}
function home(){if(data.me.category_code==='ADMIN')return `<section class="card"><h2>System administration</h2><p>You run the system, not the clients. Use <b>Staff &amp; access</b> to create, edit and disable Supervisor, Assistant and Intern logins, and the <b>Chat</b> button at the top to create chat groups and choose who is in them. Use <b>Settings</b> to add sectors, upload private reference documents and see go-live readiness.</p><p class="muted">You cannot open client records, ledgers, tax or documents, you cannot approve anything, and you cannot read anyone’s chats.</p></section>`+renderAccessGuide(data.me.category_code,esc);return '<div class="actions home-tools"><button type="button" data-suite="tools-calendar">Calendar</button></div>'+(data.me.category_code!=='INTERN'&&canOpenWorkspace('projects')?'<div class="actions home-tools"><button type="button" data-review-list="open">Review list</button></div>':'')+(['PARTNER','MANAGER'].includes(data.me.category_code)&&canOpenWorkspace('projects')?'<div class="actions home-tools"><button type="button" data-year-control="completion">Year completion</button><button type="button" data-year-control="readiness">Year readiness</button></div>':'')+policyWarnings(data,esc)+renderDashboard({data,firm,today:today(),esc,shortDate,taskRows,empty,clientName,projectName,workQueue:()=>workQueue.card(),myApprovals:()=>suite.myApprovalsCard()})+renderAccessGuide(data.me.category_code,esc);}


function bindWorkspaceSearch(){const input=$('#workspaceSearch');if(!input)return;input.oninput=()=>{const q=input.value.trim().toLowerCase(),out=$('#workspaceSearchResults');if(q.length<2){out.replaceChildren();out.hidden=true;return;}const matches=[];
 for(const c of filtered().clients)if((c.company_name+' '+(c.kra_pin||'')).toLowerCase().includes(q))matches.push({text:'Client · '+c.company_name,html:`<button data-client-open="${esc(c.client_id)}">${esc(c.company_name)}</button>`});
 for(const p of filtered().projects)if(!p.client_hold&&p.project_name.toLowerCase().includes(q))matches.push({text:'Project · '+p.project_name,html:`<button data-search-project="${p.project_id}">${esc(p.project_name)}</button>`});
 for(const t of filtered().tasks)if(t.task_name.toLowerCase().includes(q))matches.push({text:'Task · '+t.task_name,html:`<button data-task="${t.task_id}">${esc(t.task_name)}</button>`});
 for(const i of data.suite.invoices||[])if((i.invoice_number+' '+i.description+' '+clientName(i.client_id)).toLowerCase().includes(q))matches.push({text:'Billing invoice',html:`<button data-suite="invoice-view" data-id="${i.invoice_id}">${esc(i.invoice_number||i.description)}</button>`});
 for(const c of data.suite.communications||[])if((c.reference+' '+c.subject).toLowerCase().includes(q))matches.push({text:'Communication',html:`<button data-suite="communication-view" data-id="${c.communication_id}">${esc(c.reference+' · '+c.subject)}</button>`});
 out.hidden=false;out.innerHTML=matches.slice(0,20).map(x=>`<div><small>${esc(x.text.split(' · ')[0])}</small>${x.html}</div>`).join('')||'<p>No matching authorised records loaded.</p>';};}

function clientMappingLabel(s){const activities=Number(s?.activity_count||0),methods=Number(s?.stock_method_count||0),categories=Number(s?.category_count||0),accounts=Number(s?.approved_account_count||0),pending=Number(s?.pending_account_count||0),stock=activities?(methods&&categories?`${activities} activities · ${methods} stock methods · ${categories} categories`:`${activities} activities · stock setup incomplete`):'No activity saved';return [accounts?'good':'warn',`${accounts} general mappings active${pending?` · ${pending} awaiting review`:''} · ${stock}`];}
function repaintClientCards(){
 const grid=$('.client-grid');if(!grid)return;
 const scroll=grid.closest('.workspace-main-content'),position=scroll?.scrollTop;
 const tmp=document.createElement('div');tmp.innerHTML=clients();
 const fresh=tmp.querySelector('.client-grid'),chips=tmp.querySelector('.cc-chips'),old=$('.cc-chips');
 if(fresh&&grid.innerHTML!==fresh.innerHTML)grid.innerHTML=fresh.innerHTML;
 if(chips&&old&&old.innerHTML!==chips.innerHTML){old.innerHTML=chips.innerHTML;bindClientChips();}
 applyClientFilters();
 if(scroll)scroll.scrollTop=position;
}
async function loadClientMappingReadiness(){if(!isLeader()||clientMappingReadiness||clientMappingReadinessRequest)return;clientMappingReadinessRequest=request({action:'v3_client_mapping_readiness'}).then(rows=>{clientMappingReadiness=new Map(rows.map(x=>[x.client_id,x]));if(view==='clients')repaintClientCards();}).catch(error=>{if(view==='clients')document.querySelectorAll('[data-client-status]').forEach(node=>{if(node.textContent==='Checking…')node.textContent='Status unavailable'});}).finally(()=>{clientMappingReadinessRequest=null;});await clientMappingReadinessRequest;}
function classifyClients(){
 const list=unclassified(data.clients),rows=structureRows(data);
 if(!list.length){notice('Every client already has a Legal structure.');return;}
 modal('Set client type',form(classifyTable({clients:list,rows,esc,options}),'Save classifications'),f=>{const items=classifyItems(f);if(!items.length)throw Error('Choose a Legal structure for at least one client.');return request({action:'client_classify_save',items,note:f.get('note')||''});},result=>notice(`${result.classified} client(s) classified.`));
 bindClassifyTable($('#editor'),rows,options);
}
let cardFlags=new Map(),cardWip=new Map(),cardFacts={key:'',at:0,busy:false};
let workReady=new Map(),workReadyLoaded=false,workReadyFailed=false,workReadyChart=false;
// Build 2847: what the card shows for one client. undefined = the server answer is not available (the old five-step rule applies), null = still loading.
const workReadyOf=id=>workReadyFailed?undefined:workReadyLoaded?workReady.get(id):null;
// The Partner's choice about what Healthy means (Settings). Read when Settings opens; the Partner records a new dated choice with a reason.
let statusPolicy=null;
async function paintStatusPolicy(){
 try{statusPolicy=await request({action:'client_status_policy_read'});}catch{statusPolicy=null;const n=$('.setting-page #clientStatusCard');if(n)n.innerHTML='<div class="section-head"><h2>What “Healthy” means on a client card</h2></div><p class="muted">This could not be loaded. Refresh and try again.</p>';return;}
 const n=$('.setting-page #clientStatusCard');if(!n)return;const t=document.createElement('div');t.innerHTML=statusPolicyCard(statusPolicy,{esc,fmt:shortDate});n.innerHTML=t.firstElementChild.innerHTML;
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-status-policy]');if(!b||!statusPolicy)return;const turnOn=b.dataset.statusPolicy==='on';
 modal(turnOn?'Require the approved Chart of Accounts':'Stop requiring the approved Chart of Accounts',form(`<p class="info full">${turnOn?'From now on a client is Healthy only when its Chart of Accounts is also approved. Cards change on their next refresh.':'A client is Healthy again once KYC, PIN, engagement and signed letter are in place, whether or not the chart is approved.'} Your name, the date and your reason are recorded, and the earlier choice stays on record.</p><label class="full">Why is this being changed? *<textarea name="reason" required minlength="10" maxlength="500"></textarea></label>`,'Record this choice'),f=>request({action:'client_status_policy_set',require_chart:turnOn,reason:f.get('reason')}),()=>{cardFacts.at=0;void paintStatusPolicy();},{successMessage:'Recorded. Client cards will use this choice.'});
});
let clientsPage='register',timePage='all',clientStateFilter='all',clientQuery=DEFAULT_QUERY(),clientPage=null,clientPageLoading=false,searchTimer=0;
function applyClientFilters(){
 const q=($('#search')?.value||'').toLowerCase(),sf=$('#clientStructureFilter')?.value||'';
 for(const card of document.querySelectorAll('.client-grid [data-search]')){
  const {state,structure,incomplete}=card.dataset,filter=clientStateFilter;
  const stateMatches=filter==='all'||state==='all'||(filter==='setup'&&incomplete!==undefined?incomplete==='1':state===filter);
  card.hidden=!card.dataset.search.includes(q)||!stateMatches||!!(sf&&(sf==='__missing'?structure!=='':structure!==sf));
 }
}
function bindClientChips(){
 for(const button of document.querySelectorAll('[data-client-state]'))button.onclick=()=>{
  clientStateFilter=button.dataset.clientState;
  document.querySelectorAll('[data-client-state]').forEach(chip=>{
   const selected=chip.dataset.clientState===clientStateFilter;
   chip.classList.toggle('on',selected);
   chip.setAttribute('aria-pressed',String(selected));
  });
  applyClientFilters();
 };
}
const registerExtras=new Set();
let clientProfileRequest=null;
function adoptRegisterClients(records,{replacePage=false}={}){
 if(replacePage){
  data.clients=data.clients.filter(c=>!registerExtras.has(c.client_id));
  data.client_firms=data.client_firms.filter(link=>!registerExtras.has(link.client_id));
  registerExtras.clear();
 }
 const byId=new Map(data.clients.map(c=>[c.client_id,c]));
 const linksToReplace=new Set(records.filter(c=>Array.isArray(c.firm_ids)).map(c=>c.client_id));
 data.client_firms=data.client_firms.filter(link=>!linksToReplace.has(link.client_id));
 for(const c of records){
  if(!byId.has(c.client_id))registerExtras.add(c.client_id);
  byId.set(c.client_id,{...byId.get(c.client_id),...c});
  data.client_firms.push(...(c.firm_ids||[]).map(firm_id=>({client_id:c.client_id,firm_id})));
 }
 data.clients=[...byId.values()];
}
function loadRegisterProfile(id){
 if(!isLeader()||!id)return null;
 if(clientProfileRequest?.id===id&&clientProfileRequest.workspace===data)return clientProfileRequest;
 const lookup={id,workspace:data,error:'',promise:null};
 clientProfileRequest=lookup;
 const current=()=>clientProfileRequest===lookup&&data===lookup.workspace&&view==='clientfile'&&selectedClient===id;
 lookup.promise=request({action:'client_register_page',client_id:id}).then(({client})=>{
  if(!current())return;
  if(client?.client_id!==id||client.details_visible!==true)throw Error('This client is not available in your workspace.');
  adoptRegisterClients([client]);
  render();
 }).catch(error=>{
  if(!current())return;
  lookup.error=error.message;
  render();
 });
 return lookup;
}
function startClientPage(){
 const key=JSON.stringify([clientQuery,firm]);
 const read=request({...queryToRequest(clientQuery,firm),include_access_context:true});
 void read.catch(()=>{});
 return {key,read};
}
// The same views, saved views and Excel file as the other lists. The register keeps its own filters and pages.
const clientKit=createListKit({list:'clients',esc,document,person:()=>data.me.staff_id,modal,form:(...a)=>form(...a),notice,get:()=>({...clientQuery,archived:clientQuery.archived?'true':''}),set:change=>{clientQuery={...clientQuery,...change,page:0};clientQuery.archived=clientQuery.archived===true||clientQuery.archived==='true';clientPage=null;render();},move:()=>{},exportFile:()=>request({...queryToRequest(clientQuery,firm),export:true})});
async function fetchClientPage(initial=null){
 if(clientPageLoading)return;clientPageLoading=true;const snap=JSON.stringify([clientQuery,firm]),workspace=data;
 let page;
 try{
  if(initial?.key===snap){
   page=await initial.read;
   if(data!==workspace||accessBlocked)return;
   if(!sameSectionAccess(workspace,page.access_context)){lockWorkspaceAccess();return;}
  }else page=await request(queryToRequest(clientQuery,firm));
  if(!Array.isArray(page?.rows))throw Error('The Clients register could not be loaded.');
 }
 catch(e){page={error:e.message,rows:[],total:0,page:0,pages:1,page_size:clientQuery.size};}
 finally{clientPageLoading=false;}
 if(!data)return;
 if(data!==workspace){if(view==='clients')return fetchClientPage();return;}
 if(JSON.stringify([clientQuery,firm])!==snap){if(view==='clients')return fetchClientPage();return;}
 if(page.page>0&&page.page>=page.pages){clientQuery.page=page.pages-1;return fetchClientPage();}
 if(view!=='clients')return;
 if(!page.error)adoptRegisterClients(page.rows.map(row=>row.client).filter(Boolean),{replacePage:true});
 clientPage=page;
 render();
}
// Extra facts for the cards on screen: KRA notices near their deadline, files waiting in Incoming review and WIP (Managers and Partners).
// The database decides what each person may see; a failure leaves the cards as they are. Fetched at most once a minute for the same clients.
async function ensureCardFacts(ids){
 if(!isLeader()||!ids.length||cardFacts.busy)return;
 const key=ids.slice().sort().join(',');
 if(cardFacts.key===key&&Date.now()-cardFacts.at<60000)return;
 cardFacts.busy=true;if(cardFacts.key!==key)workReadyLoaded=workReadyFailed=false;
 try{
  const list=ids.slice(0,500),f=await request({action:'client_card_flags',client_ids:list});let w=new Map();
  if(['PARTNER','MANAGER'].includes(data.me.category_code)&&canArea('billing_wip')){try{const r=await request({action:'client_card_wip',client_ids:list});w=new Map(r.rows.map(x=>[x.client_id,x]));}catch{/* the cards simply show no WIP */}}
  try{const r=await request({action:'client_work_ready',client_ids:list});workReady=new Map(r.rows.map(x=>[x.client_id,x]));workReadyChart=!!r.require_chart;workReadyLoaded=true;workReadyFailed=false;}catch{workReadyFailed=true;/* the cards fall back to the five-step rule */}
  cardFlags=new Map(f.rows.map(r=>[r.client_id,r]));cardWip=w;cardFacts.key=key;cardFacts.at=Date.now();
  if(view==='clients')repaintClientCards();else if(view==='clientfile')render();
 }catch{cardFacts.key=key;cardFacts.at=Date.now();workReadyFailed=true;/* the main buttons wait for this answer, so let them go */if(view==='clients')repaintClientCards();}
 finally{cardFacts.busy=false;}
}
function clients(){
 if(clientsPage==='proposals')return `<div class="card client-workspace">${listFrame('clients','proposals',{esc})}${proposalsCard(data,esc,staffName).replace(' data-preserve-open>',' data-preserve-open open>')||'<p class="muted">No proposed changes to show.</p>'}</div>`;
 const leaderView=isLeader(),byId=new Map(data.clients.map(c=>[c.client_id,c])),meta=new Map((clientPage?.rows||[]).map(r=>[r.client_id,r]));
 if(leaderView&&!clientPage&&!clientPageLoading)void fetchClientPage();
 const rows=leaderView?(clientPage?.rows||[]).map(r=>r.client||byId.get(r.client_id)).filter(Boolean):filtered().clients.filter(c=>!isArchived(c)).sort((a,b)=>String(a.company_name||'').localeCompare(String(b.company_name||'')));
 if(isLeader())void ensureCardFacts(rows.map(c=>c.client_id));
 const toClassify=unclassified(rows).length;
 const reviewTools=leaderView?'<button type="button" data-setup-pipeline>Set-up progress</button><button type="button" data-v3="setup-tasks">Set-up to-do list</button><button type="button" data-v3="setup-evidence">Approval evidence register</button><button type="button" data-v3="setup-approve-ready">Approve ready set-up</button><button type="button" data-v3="bulk-setup">Bulk set-up</button><button type="button" data-suite="routing-map-open">Firm-wide account mappings</button>':'';
 const setupTools=`<div class="client-setup-tools" id="clientSetupTools">
  <div class="client-tools-grid">
   <section><h3>Import and confirm</h3><div class="actions">
    ${leaderView?'<button type="button" data-suite="import-clients">Import clients from Excel</button><button type="button" data-v3="onboarding-match">Match an onboarding workbook</button><button type="button" data-setup-import>Import activities and year-ends</button><button type="button" data-setup-confirm-list>Confirm activities and year-ends</button>':''}
    <button type="button" data-onboarding-batches>Review imported client batches</button>${leaderView?'':addClientButton(data,'tools')}
   </div></section>
   <section><h3>Review and approve</h3><div class="actions">
    <button type="button" data-v3="outstanding-items">Outstanding items</button><button type="button" data-v3="setup-bulk">Send set-up for approval</button>${reviewTools}
   </div></section>
   ${leaderView?`<section><h3>KYC and engagement letters</h3><div class="actions">${addClientButton(data,'tools')}

    <button type="button" data-v3="engagement-letters">Engagement letters</button><button type="button" data-letter-record>Record letters by reference</button><button type="button" data-letter-list>Confirm letters on file</button>
   </div></section>
   <section><h3>Exceptions and settings</h3><div class="actions">
    ${toClassify?`<button type="button" data-classify-clients>Set client type (${toClassify})</button>`:''}
    <button type="button" data-glance-bulk>Pending items by PIN list</button>
    ${canUseAction(data.me?.restricted_rights,{action:'client_onboarding_alloc_read'},'clients')?'<button type="button" data-onb-open>Onboarding allocation</button>':''}
    <button type="button" data-v3="categories">Manage service categories</button><button type="button" data-v6="sector">Add a business sector</button>
   </div></section>`:''}
  </div>
 </div>`;
 if(clientsPage==='tools')return `<div class="card client-workspace">${listFrame('clients','tools',{esc,primary:{label:'Continue setup',data:{'data-suite':'roll-continue'}},moreHtml:'<a href="/Opening_TB_Upload_Template.xlsx" download>Download opening TB template</a>'})}${setupTools}</div>`;
 const cards=rows.map(c=>{
  const row=meta.get(c.client_id)||null;
  const registerFacts=row?.client?{kyc_verified:c.kyc_verified,has_contact:c.has_contact,tax_verified:row.tax_verified}:undefined;
  const missing=leaderView&&c.details_visible?clientMissing(c):[],stagedTB=leaderView&&(c.staged_tb??data.documents.some(d=>d.client_id===c.client_id&&d.import_purpose==='Opening TB'&&!d.archived_at&&!d.deleted_at));
  const progress=leaderView?clientProgress({client:c,missing,compliance:(data.suite?.compliance||[]).find(x=>x.client_id===c.client_id),contacts:(data.suite?.contacts||[]).filter(x=>x.client_id===c.client_id),taxProfiles:data.suite?.tax_profiles||[],readiness:clientMappingReadiness?.get(c.client_id),stagedTB,registerFacts}):null;
  const light=isLeader()?'':(data.me.category_code==='ASSISTANT'&&!assistantEntryOpen(data)?'':proposeButtons(c.client_id,data.me.category_code,suite.button,esc));
  const searchText=(c.company_name+' '+(c.details_visible?c.kra_pin||'':'')+' '+(c.legal_structure||'')+' '+(c.legal_subtype||'')).toLowerCase();
  const flags=cardFlags.get(c.client_id)||null,wip=cardWip.get(c.client_id)||null;
  const wr=workReadyOf(c.client_id);
  return {c,progress,flags,row,wr,card:clientCard({client:c,progress,esc,structureLabel,leader:isLeader(),lightActions:light,searchText,detailsVisible:!!c.details_visible,extra:leaderView?rowMeta(row,esc,shortDate,wip):'',flags,meta:row,wr})};
 });
 const counts=stateCounts(cards.map(x=>({status:isLeader()?cardStatus(x.progress,{flags:x.flags,meta:x.row,wr:x.wr}):{key:'all'},incomplete:x.wr?x.wr.progress.pct<100:undefined})));
 const body=cards.map(x=>x.card).join('');
 saveListLocation(leaderView?clientKit.address():'');
 const layout=loadViewMode(globalThis.localStorage,'clients')==='cards'?'cards':'list';
 const total=leaderView?clientPage?.total:rows.length;
 return assistantLockBanner(data,esc)+`<div class="card client-workspace">
  ${listFrame('clients','register',{esc,titleId:'clientRegisterSummary',countHtml:Number.isFinite(total)?`<span class="badge info">${total} client${total===1?'':'s'}</span>`:'',primaryHtml:addClientButton(data,'add').replace('<button ','<button class="primary" ')})}
  <div id="clientRegister">
   <div class="client-register-${layout}">
    ${leaderView?clientKit.views(clientPage?.view_counts):''}
    <div class="client-register-quick"><input class="search" id="search" type="search" placeholder="Search client name or PIN" aria-label="Search clients" value="${leaderView?esc(clientQuery.q):''}">${viewSwitch(layout,false)}</div>
    <details class="client-register-filters" id="clientRegisterFilters" data-preserve-open><summary>Filters and sorting</summary>
     <div class="actions">${structureFilter(structureRows(data),esc)}</div>
     ${leaderView?`<p class="list-note">Set-up state of the ${cards.length} client${cards.length===1?'':'s'} on this page only:</p>${chipRow(counts,clientStateFilter,esc)}`:''}
     ${leaderView?registerBar(clientQuery,{sectors:(data.sectors||[]).map(x=>x.name),owners:data.staff.filter(x=>['MANAGER','PARTNER'].includes(x.category_code)&&x.access_status!=='Inactive')},esc):''}
    </details>
    ${leaderView?clientKit.tools({sort:false}):''}
    <div class="client-grid">${body}</div>
    ${leaderView&&!clientPage?'<p class="muted" role="status">Loading clients…</p>':''}${leaderView&&clientPage?.error?`<p class="info">${esc(clientPage.error)}</p>`:''}${!rows.length&&(!leaderView||(clientPage&&!clientPage.error))?empty(leaderView?'No clients match these filters.':'No accessible clients yet. Your Manager can add incomplete existing profiles and complete the missing information later.'):''}
    ${leaderView?registerPager(clientPage,esc)+(clientPage?.total?`<div class="actions list-pages">${clientKit.exportButton()}</div>`:''):''}
   </div>
  </div>
 </div>`;
}
let clientActivityPage=null;
function readClientActivity(clientId,previousPage=0){
 const before=data;
 if(clientActivityPage?.snapshot===before&&clientActivityPage.clientId===clientId&&clientActivityPage.page===previousPage)return clientActivityPage;
 const state={snapshot:before,clientId,page:previousPage,pending:true,result:null,error:''};
 clientActivityPage=state;
 void (async()=>{
  try{
   const result=await request({action:'workspace_section',section:'communications_registers',kind:'client_activity_page',client_id:clientId,page:previousPage});
   if(data!==before||clientActivityPage!==state||accessBlocked)return;
   if(!sameSectionAccess(before,result)||!sameWorkspaceRelease(result,document.documentElement.dataset.releaseCommit,document.documentElement.dataset.build)){
    lockWorkspaceAccess();return;
   }
   const payload=result.client_activity_page;
   if(payload?.client_id!==clientId||payload.page!==previousPage||payload.page_size!==25||
      !Number.isInteger(payload.total)||payload.total<0||typeof payload.has_more!=='boolean'||!Array.isArray(payload.rows)||payload.rows.length>25){
    throw Error('The client activity page did not load. Retry the page.');
   }
   state.result=payload;
  }catch(e){if(clientActivityPage===state)state.error=e.message;}
  finally{state.pending=false;if(clientActivityPage===state&&data===before&&!accessBlocked&&view==='clientfile'&&clientTab==='activity'&&selectedClient===clientId)render();}
 })();
 return state;
}
const profileRegisters={
 contacts:[['contacts','Contacts','contact_register','clients','contacts.view'],['owners','Directors, partners and owners','kyc_detail_register','clients','kycfile.view']],
 documents:[['evidence','Evidence','kyc_detail_register','clients','kycfile.view'],['permanent_files','Permanent File','document_register','documents','files.view'],['other_files','Other client files','document_register','documents','files.view']]
};
let profileRegister=null;
function getProfileRegister(client,tab){
 const available=profileRegisters[tab].filter(([, , , area,right])=>canArea(area)&&!(data.me.restricted_rights||[]).includes(right));
 if(!available.length)return {available,result:null,error:'No registers are available on this tab.'};
 if(profileRegister?.snapshot!==data||profileRegister.client!==client||profileRegister.tab!==tab){
  profileRegister={snapshot:data,tab,client,register:available[0][0],page:0,query:'',options:false,result:null,error:'',pending:false};
 }
 const state=profileRegister;state.available=available;
 if(state.result||state.pending||state.error)return state;
 state.pending=true;
 const target=available.find(([kind])=>kind===state.register);
 if(!target){state.error='This register is unavailable.';state.pending=false;return state;}
 void (async()=>{
  try{
   const result=await request({action:'workspace_section',section:target[2],kind:'client_profile_page',register:state.register,
    client_id:state.client,page:state.page,query:state.query,options:state.options});
   if(profileRegister!==state||data!==state.snapshot||accessBlocked)return;
   if(!sameSectionAccess(state.snapshot,result)||!sameWorkspaceRelease(result,document.documentElement.dataset.releaseCommit,document.documentElement.dataset.build)){
    lockWorkspaceAccess();return;
   }
   const list=result.client_profile_page;
   if(list?.client_id!==state.client||list.register!==state.register||list.page!==state.page||list.page_size!==25||
      list.query!==state.query||!Array.isArray(list.rows)||list.rows.length>25||!Number.isInteger(list.total)||list.total<0||
      typeof list.has_more!=='boolean'||!Array.isArray(list.routing))throw Error('The client file did not return the requested page.');
   state.result=list;
  }catch(error){if(profileRegister===state)state.error=error.message;}
  finally{state.pending=false;if(profileRegister===state&&data===state.snapshot&&view==='clientfile'&&clientTab===state.tab&&!accessBlocked)render();}
 })();
 return state;
}
function changeProfileRegister(values){
 const current=profileRegister;
 if(!current||current.snapshot!==data||current.client!==selectedClient||current.tab!==clientTab)return;
 profileRegister={...current,...values,result:null,error:'',pending:false};render();
}
function renderClientProfile(){
 const c=data.clients.find(x=>x.client_id===selectedClient);let progress=null,step=null,status=null;
 if(!c){
  const pending=loadRegisterProfile(selectedClient);
  if(pending&&!pending.error)return '<section class="card"><p role="status">Loading client profile…</p></section>';
  if(pending?.error)return `<section class="card"><h2>Client unavailable</h2><p role="alert">${esc(pending.error)}</p><button type="button" data-client-profile-retry>Retry</button></section>`;
 }
 if(c&&isLeader()){const missing=c.details_visible?clientMissing(c):[],stagedTB=c.staged_tb??data.documents.some(d=>d.client_id===c.client_id&&d.import_purpose==='Opening TB'&&!d.archived_at&&!d.deleted_at);progress=clientProgress({client:c,missing,compliance:(data.suite?.compliance||[]).find(x=>x.client_id===c.client_id),contacts:(data.suite?.contacts||[]).filter(x=>x.client_id===c.client_id),taxProfiles:data.suite?.tax_profiles||[],readiness:clientMappingReadiness?.get(c.client_id),stagedTB,registerFacts:c});step=nextStep(progress);void ensureCardFacts([c.client_id]);status=cardStatus(progress,{flags:cardFlags.get(c.client_id)||null,meta:(clientPage?.rows||[]).find(r=>r.client_id===c.client_id)||null,wr:workReadyOf(c.client_id)});}
 const activity=clientTab==='activity'&&c?.details_visible&&Array.isArray(data.workspace_sections)&&canArea('communications')
  ?readClientActivity(c.client_id,clientActivityPage?.snapshot===data&&clientActivityPage.clientId===c.client_id?clientActivityPage.page:0):null;
 const register=c?.details_visible&&Array.isArray(data.workspace_sections)&&Object.hasOwn(profileRegisters,clientTab)
  ?getProfileRegister(c.client_id,clientTab):null;
 return clientProfile({category:data.me.category_code,data,activity,register,clientId:selectedClient,tab:clientTab,esc,shortDate,badge,staffName,structureLabel,progress,status,step,leader:isLeader(),wr:c?workReadyOf(c.client_id):undefined,requireChart:workReadyChart});
}
async function removeImportSource(documentId,after){const d=findWorkspaceDocument(documentId);if(!d){notice('That upload is no longer available. Refresh and try again.',true);return;}let bank=null;if(d.project_id){try{bank=(await request({action:'delete_redo_plan',project_id:d.project_id,document_id:d.document_id})).bank||null;}catch{bank=null;}}if(bank&&!bank.allowed){modal('This bank statement cannot be removed',`<div class="form-grid">${bankRemovalHtml(bank,esc)}</div>`);return;}modal('Remove incorrect import upload',form(bankRemovalHtml(bank,esc)+`<p class="info full"><b>${esc(d.file_name)}</b><br>This removes the source and its imported rows from active mapping. It does not permanently delete the file, imported data or accounting history. They remain available in Archived sources. If any row has been mapped, reviewed or posted, a Partner or Manager must archive it as a controlled correction.</p><label class="full">Why is this upload being removed? *<textarea name="reason" required minlength="3" maxlength="1000" placeholder="For example, the wrong client workbook was uploaded"></textarea></label><label class="full"><input name="confirm_remove" type="checkbox" required> I confirm this is the wrong upload and want to remove it from active mapping.</label>`,'Confirm removal'),f=>request({action:'document_archive',document_id:d.document_id,reason:f.get('reason'),confirmed:f.has('confirm_remove')}),result=>{documentKind='Archived sources';render();notice(`Removed from active mapping. ${result.retained_rows||0} imported row(s) and the original file remain available in Archived sources.`);if(after)after();});}
function stageOpeningTB(clientId){const c=data.clients.find(x=>x.client_id===clientId);if(!c)return;const firms=data.client_firms.filter(x=>x.client_id===clientId),firmId=firms.length===1?firms[0].firm_id:'';upload({openingTB:true,client_id:clientId,firm_id:firmId});}
async function clientAccountSetup(clientId,options={}){
 if(Object.prototype.hasOwnProperty.call(options,'onReturn')){clientAccountReturn=options.onReturn;clientAccountReturnLabel=options.returnLabel||'Return to purchase mapping';}
 const returnTo=clientAccountReturn;
 const r=await request({action:'v3_client_accounts_read',client_id:clientId}),routeName=x=>({1:'Inventory',2:'Expense',3:'PPE / capital asset'}[Number(x)]||'Ledger account');
 const fyStart=financialYearStart(r.client),closable=r.mappings.filter(m=>m.status==='Active'&&!m.effective_to&&m.created_by!==data.me.staff_id);
 const rows=r.mappings.map(m=>{const action=m.status==='Draft'?'Usable now · reviewed when a different Manager or Partner approves and posts the journal that uses it':m.status==='Active'&&!m.effective_to&&m.created_by!==data.me.staff_id?`${closable.length>1?`<label class="inline"><input type="checkbox" data-client-map-end-select="${m.mapping_id}" data-revision="${m.revision}" data-name="${esc(m.source_account_name)}"> Select</label> `:''}<button type="button" data-client-map-close="${m.mapping_id}" data-client-id="${clientId}" data-revision="${m.revision}">Set end date</button>`:m.status==='Active'&&!m.effective_to?'A different Manager or Partner must close this mapping':'';return `<tr><td>${esc(m.source_account_code||'—')}<small>${esc(m.source_account_name)}</small></td><td>${esc(m.erp_account_code)} · ${esc(m.erp_account_name)}<small>${esc(routeName(m.route))} · ${esc(m.category_code)}</small><details><summary>Reporting and tax guide</summary><small>${esc(m.account_group||'Unclassified')} · ${esc(m.statement||'Statement not set')}</small><small>${esc(m.tax_note||'No tax note in the account list')}</small></details></td><td>${shortDate(m.effective_from)} to ${m.effective_to?shortDate(m.effective_to):'ongoing'}</td><td>${m.status==='Draft'?'Pending review':esc(m.status)}${m.status==='Active'?`<small>Reviewed ${shortDate(m.approved_at)}</small>`:''}</td><td>${action}</td></tr>`;}).join('');
 const addForm=form(field('source_account_code','Source account code (optional)','','text','maxlength="100"')+field('source_account_name','Source account name *','','text','required maxlength="160"')+select('erp_account_code','ERP account *',r.accounts.map(a=>[a.code,`${a.code} · ${a.name} · ${routeName(a.route)} · ${a.account_group} · ${a.statement}`]))+field('effective_from','Use from *',fyStart,'date','required')+field('effective_to','Use through (optional)','','date'),`Save mapping · start date defaults to this client’s current financial year`);
 const sourceAction='<button type="button" data-setup-guide="'+clientId+'">Continue opening TB setup</button><p class="muted full">Use the setup guide to create the client year and upload, map and import the opening TB in one sitting. A different Manager or Partner reviews the mapping and journal together before posting.</p>';
 const reviewControls=closable.length>1?`<div class="actions section-space"><label><input type="checkbox" id="clientMapEndSelectAll"> Select all ${closable.length} active mappings that can be end-dated</label><button type="button" data-client-map-end-selected="${clientId}">Set end date for selected</button></div><p class="muted">One shared last date can be applied to several mappings at once. Add the replacement mappings from the next day.</p>`:'';
 modal('Client accounts · '+r.client.company_name,`${returnTo?`<div class="actions section-space"><button type="button" id="returnToPurchaseMapping">${esc(clientAccountReturnLabel)}</button></div>`:''}<p class="muted">Use this list to manage general client account mappings. Opening TB mappings are resolved on the import screen and activate when a different Manager or Partner posts the opening journal.</p><div class="form-grid section-space">${sourceAction}</div>${reviewControls}<div class="scroll"><table><thead><tr><th>Client/source account</th><th>ERP account</th><th>Effective dates</th><th>Status</th><th>Action</th></tr></thead><tbody>${rows}</tbody></table></div>${rows?'':'<p class="info">No general client account mappings are set up yet. Add mappings here for purchase imports; opening TB accounts are mapped during the TB import.</p>'}<details class="section-space"><summary>Add a client account manually</summary>${addForm}</details><p class="info">These general mappings are date-based. There is no separate mapping approval: a new mapping can be used straight away and is reviewed once, when a different Manager or Partner approves and posts the journal that uses it.</p>`,f=>request({action:'v3_client_account_mapping_add',client_id:clientId,...Object.fromEntries(f)}),()=>clientAccountSetup(clientId,returnTo?{onReturn:returnTo}:{}));
 const endAll=$('#clientMapEndSelectAll');if(endAll)endAll.onchange=()=>document.querySelectorAll('[data-client-map-end-select]').forEach(x=>x.checked=endAll.checked);
 const returnButton=$('#returnToPurchaseMapping');if(returnButton)returnButton.onclick=async()=>{const callback=clientAccountReturn;clientAccountReturn=null;$('#editor').close();if(callback)await callback();};
}
function clientAccountEndSelected(clientId){
 const boxes=[...document.querySelectorAll('[data-client-map-end-select]:checked')],items=boxes.map(x=>({mapping_id:x.dataset.clientMapEndSelect,revision:x.dataset.revision})),names=boxes.map(x=>x.dataset.name||'Client account mapping');
 if(!items.length){notice('Select at least one active account mapping to end-date.',true);return;}
 modal(`Set one end date for ${items.length} account mapping${items.length===1?'':'s'}`,form(field('effective_to','Last date these mappings apply *',today(),'date','required')+`<p class="info full">Choose one shared date on or after the start date of every selected mapping. They are updated together or not at all. Past imports and posted work are kept.</p><div class="scroll full"><ul>${names.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>`,'Save end date'),f=>request({action:'v3_client_account_mapping_end_batch',client_id:clientId,items,effective_to:f.get('effective_to')}),()=>clientAccountSetup(clientId));
}
function financialYearStart(client){const current=today(),year=Number(current.slice(0,4)),month=Number(client.year_end_month||12),day=Number(client.year_end_day||31),endFor=y=>{const last=new Date(Date.UTC(y,month,0)).getUTCDate();return new Date(Date.UTC(y,month-1,Math.min(day,last)));},thisEnd=endFor(year),lastEnd=endFor(year-1);return new Date((current>thisEnd.toISOString().slice(0,10)?thisEnd:lastEnd).getTime()+86400000).toISOString().slice(0,10);}
async function uploadOpeningAndImport(projectId,periodId){
 const project=data.projects.find(x=>x.project_id===projectId&&!x.deleted_at),client=project&&data.clients.find(x=>x.client_id===project.client_id);
 if(!project||!client)throw Error('The client project is not available. Refresh the workspace and try again.');
 modal('Upload, map & import opening TB',form(field('file','Opening TB workbook *','','file','required accept=".xlsx"')+`<p class="info full">Upload the approved prior-year closing workbook. The import preview opens next so you can check the source, resolve uncertain mappings and import a balanced draft. A different Manager or Partner reviews the mapping and journal together before posting.</p>`,'Continue to mapping'),async f=>{const file=f.get('file');if(!file||!file.name)throw Error('Choose the opening TB workbook.');const uploadForm=new FormData();uploadForm.set('client_id',client.client_id);uploadForm.set('firm_id',project.handling_firm_id);uploadForm.set('category','Import Sources');uploadForm.set('import_purpose','Opening TB');uploadForm.set('file',file);return request(uploadForm,{file:true});},async result=>{if(!result.document_id)throw Error('The workbook was uploaded, but no source record was returned. Refresh and open the staged source to continue.');await v6.openOpeningImport(projectId,{project_id:projectId,period_id:periodId,document_id:result.document_id,header_row:1});},{successMessage:'Opening TB uploaded. Continue with mapping and import.'});
}
function openingBalanceState(client,status){const resetting=status==='Pending';modal(resetting?'Change opening balance confirmation':'Confirm no opening balances',form(`<p class="info full">${resetting?'This returns the client to the opening TB setup step. Use it if the previous no-balance confirmation was wrong.':'Use this only when the client has no prior-year balances to bring forward. This marks the opening balance step as not applicable; task and report release still require the other engagement checks.'}</p><label class="full">${resetting?'Why is the confirmation being changed? *':'Why does no opening TB apply? *'}<textarea name="reason" required minlength="10" maxlength="2000"></textarea></label>`,'Confirm'),f=>request({action:'v3_opening_balance_state',client_id:client.client_id,revision:client.revision,status,reason:f.get('reason')}),()=>notice(resetting?'Opening balance setup returned to Pending.':'No opening balances recorded for this client.'));}
// A Manager or Partner drafts a project; a Supervisor proposes one. Neither can activate it unless they are a Manager or Partner. Someone whose right was switched off sees no button.
function projectActions(){const off=new Set(data.me.restricted_rights||[]),leader=isLeader(),supervisor=data.me.category_code==='SUPERVISOR',buttons=[];
 if((leader||supervisor)&&!off.has('project.propose'))buttons.push(`<button data-new="project">${leader?'+ Draft project':'+ Propose project'}</button>`);
 if(leader)buttons.push('<button class="primary" data-new="task">+ Assign task</button>');
 buttons.push('<button type="button" data-month-work>Monthly work</button>');
 return buttons.length?`<div class="actions">${buttons.join('')}</div>`:'';}
function projects(){const f=filtered();return `<div class="card"><div class="section-head"><h2>Projects & assigned tasks</h2>${projectActions()}</div><p class="muted">One workspace across authorised firms. Each project retains its handling firm. A Supervisor proposes a project as a Draft; a Manager or Partner activates it and releases its tasks.</p>${f.projects.length?`<div class="scroll"><table><thead><tr><th>Project</th><th>Client</th><th>Handling firm</th><th>Status</th></tr></thead><tbody>${f.projects.map(p=>`<tr><td>${esc(p.project_name)}</td><td>${esc(clientName(p.client_id))}</td><td>${esc(firmName(p.handling_firm_id))}</td><td>${badge(p.status)}${p.status==='Draft'?'<small class="muted"> Proposed: waits for a Manager or Partner to activate</small>':''}</td></tr>`).join('')}</tbody></table></div>`:''}<h3 class="section-space">Tasks</h3>${taskRows(f.tasks)}</div>`;}
let staffTab='people';
function staffRow(s){
 const restricted=s.restricted_areas||[],custom=restricted.length||(s.restricted_rights||[]).length;
 return `<tr data-staff-row data-search="${esc([s.full_name,s.staff_identifier,s.login_id].join(' ').toLowerCase())}" data-status="${esc(s.access_status||'')}" data-custom="${custom?1:0}"><td>${s.staff_id===data.me.staff_id?esc(s.full_name):`<button class="link" data-staff="${s.staff_id}" title="Edit staff profile and ERP role">${esc(s.full_name)}</button>`}<small>${esc(s.staff_identifier)} · ${esc(s.login_id)}</small></td><td>${esc(s.employment_type)}<small>${s.contract_end_date?'Ends '+esc(shortDate(s.contract_end_date)):''}</small></td><td>${badge(s.access_status)}</td><td>${restricted.length?`<span class="badge warn">Custom · ${restricted.length} restricted</span><small>${esc(restricted.map(code=>STAFF_ACCESS_AREAS.find(x=>x.code===code)?.label||code).join(', '))}</small>`:'Role defaults'}</td><td>${s.staff_id!==data.me.staff_id?`<div class="actions"><button data-rights="${s.staff_id}">Edit access</button><details class="cc-more cc-more-wide"><summary aria-label="More actions for ${esc(s.full_name)}" title="More actions"><span aria-hidden="true">More ▾</span></summary><div class="cc-menu" role="menu" aria-label="More actions for ${esc(s.full_name)}"><button type="button" data-link="${s.staff_id}">${s.access_status==='Active'?'Reset password':'Generate login link'}</button><button type="button" class="danger" data-disable="${s.staff_id}">Disable access</button></div></details></div>`:'Your account'}</td></tr>`;
}
function staffPeoplePane(){
 const me=data.me,rows=data.staff.map(staffRow).join(''),line=reachLine(me.category_code);
 return `${line?`<p class="muted">${esc(line)}</p>`:''}${data.staff.filter(s=>s.staff_id!==me.staff_id).length?filterBarHtml(data.staff,esc):`<p class="info">${esc(emptyPeople(me.category_code))}</p>`}<div id="heldWork"></div><div class="scroll staff-roster"><table data-views="Account" aria-label="Staff roster"><thead><tr><th>Staff / login ID</th><th>Employment</th><th>Account</th><th>ERP areas</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div><p class="muted" id="staffNone" hidden>No one matches these filters.</p>`;
}
function staff(){
 const me=data.me,role=me.category_code;staffTab=normaliseTab(staffTab,role);
 const managerReset=role==='MANAGER'&&canUseAction(me.restricted_rights,{action:'manager_password_reset_targets'},'staff_access');
 const tabs=tabsFor(role),active=STAFF_TABS.find(t=>t.code===staffTab);
 const headerMore=`${suite.button('import-staff','Import staff from Excel')}${managerReset?'<button type="button" data-manager-password-reset>Reset a manager’s password</button>':''}`;
 const extra=role==='PARTNER'?'<button data-extra-rights>Additional rights</button>':'';
 const pane=staffTab==='people'?staffPeoplePane():staffTab==='allocations'?'<div id="allocHost"><p class="muted">Loading allocations…</p></div>':staffTab==='access'?accessPaneHtml({me,staff:data.staff,areaLabel:code=>STAFF_ACCESS_AREAS.find(x=>x.code===code)?.label||code,esc,extraButtons:extra,secondFactor:secondFactorHost(role)})+(['PARTNER','MANAGER'].includes(role)?suite.rightsCard():''):approvalsPaneHtml({esc})+suite.ownerMatrixCard();
 return `<div class="card staff-screen">${listFrame('staff',staffTab,{title:active.label,esc,summary:active.about,...(staffTab==='people'?{primary:{label:'+ Add staff',data:{'data-new':'staff'}},moreHtml:headerMore}:{})})}${tabBarHtml(tabs,staffTab,esc,{counts:{people:data.staff.length}})}<div id="staffpane" role="tabpanel" aria-labelledby="stafftab-${esc(staffTab)}" tabindex="0">${pane}</div></div>`;
}
// After the page is drawn: wire the tab keys, the roster filter, and mount the inline allocation screen.
function afterStaffRender(){
 const root=$('#content');bindTabKeys(root);
 if(staffTab==='people'){bindStaffFilter(root);if(isLeader())void showHeldWork(root.querySelector('#heldWork'),{request,modal,form,select,esc,notice,nameAndNumber});}
 if(staffTab==='access'){const host=$('#secondFactorHost');if(host)void mountSecondFactorPanel(host,{request,renewSession:tokens=>session.renew(tokens)});}
 if(staffTab==='allocations'){const host=$('#allocHost');if(host)void improvements.mountAllocations(host).catch(e=>{host.innerHTML=`<p class="error" role="alert">${esc(e.message||'Allocations could not be loaded.')}</p>`;});}
}
// The order and the page size stay when the client, the firm or the kind of document changes. The view and the filters do not.
function plainDocuments(){documentFilters={...cleanWork('documents'),sort:documentFilters.sort,size:documentFilters.size};documentCounts=null;}
const documentKit=createListKit({list:'documents',esc,document,person:()=>data.me.staff_id,modal,form:(...a)=>form(...a),notice,canExport:isLeader,get:()=>({...documentFilters,kind:documentKind==='Evidence'?'':documentKind}),
 set:change=>{if('kind' in change)useDocumentKind(change.kind||'Evidence');documentFilters={...documentFilters,...change,kind:''};documentPage=null;documentPageIndex=0;if('kind' in change)syncTabAddress();render();},
 move:to=>{documentPageIndex=Math.floor(to/documentFilters.size);documentPage=null;render();},exportFile:()=>request({action:'workspace_section',section:'document_register',...documentPageParameters(),export:true})});
// An address that names a list of documents opens that list: its kind, view, order and filters.
function documentsFromAddress(route,address){
 const params=new URLSearchParams(String(address).replace(/^#/,''));useDocumentKind(params.get('tab'));
 const kept=route.scope?null:workFromAddress('documents',params.get('list'));if(!kept)return;
 const next={...kept,kind:''};if(documentScopeKey===''&&JSON.stringify(next)===JSON.stringify(documentFilters))return;
 documentScopeKey='';documentFilters=next;documentCounts=null;documentPage=null;documentPageIndex=0;documentQuery='';
}
function documentPageParameters(route=currentRoute(),applyScope=true){
 const scope=route.scope,scopeKey=scope?`${scope.kind}.${scope.id}`:'';
 const sameScope=scopeKey===documentScopeKey;
 if(!sameScope&&applyScope){documentScopeKey=scopeKey;documentPageIndex=0;documentQuery='';plainDocuments();}
 return {page:sameScope?documentPageIndex:0,kind:documentKind,firm_id:firm||null,query:sameScope?documentQuery:'',
  client_id:scope?.kind==='client'?scope.id:null,project_id:scope?.kind==='project'?scope.id:null,view:sameScope?documentFilters.view:'all',sort:documentFilters.sort,size:documentFilters.size,...(sameScope&&indexWanted(documentFilters)?{index:indexWanted(documentFilters)}:{})};
}
function cachedDocumentPage(expected){
 return documentPage?.snapshot===data&&documentPage.key===JSON.stringify(expected)&&
  (documentPage.pending||documentPage.error||sectionFresh(documentPage.at));
}
function startDocumentPage(expected=documentPageParameters()){
 const read=request({action:'workspace_section',section:'document_register',...expected});
 // The bootstrap can end before it consumes this promise.
 void read.catch(()=>{});
 return {expected,read};
}
function findWorkspaceDocument(id){
 const pageRows=pagedDocuments(currentRoute())&&documentPage?.snapshot===data&&!documentPage.pending&&!documentPage.error
  ?documentPage.rows:[];
 return pageRows.find(row=>row.document_id===id)||data?.documents?.find(row=>row.document_id===id);
}
const DOCUMENT_KINDS=['Evidence','Import Sources','Archived sources'];
function useDocumentKind(kind){
 if(!DOCUMENT_KINDS.includes(kind)||kind===documentKind)return;
 documentKind=kind;documentPage=null;documentPageIndex=0;documentQuery='';plainDocuments();
}
function getDocumentPage(initial=null){
 const before=data,expected=documentPageParameters(),key=JSON.stringify(expected);
 if(cachedDocumentPage(expected))return documentPage;
 const pending={snapshot:before,key,pending:true,rows:[]};
 documentPage=pending;
 const {read}=initial&&JSON.stringify(initial.expected)===key?initial:startDocumentPage(expected);
 void (async()=>{
  try{
   const result=await read;
   if(data!==before||documentPage!==pending||accessBlocked)return;
   if(!sameSectionAccess(before,result)){lockWorkspaceAccess();return;}
   if(!sameWorkspaceRelease(result,document.documentElement.dataset.releaseCommit,document.documentElement.dataset.build))throw releaseError();
   const page=result.document_page,rows=result.core?.documents;
   if(!page||page.page!==expected.page||page.kind!==expected.kind||page.firm_id!==expected.firm_id||page.page_size!==expected.size||page.view!==expected.view||page.sort!==expected.sort||page.query!==expected.query||JSON.stringify(page.index??null)!==JSON.stringify(expected.index??null)||page.client_id!==expected.client_id||page.project_id!==expected.project_id||!Number.isInteger(page.total)||page.total<0||typeof page.has_more!=='boolean'||!Array.isArray(rows)||rows.length>expected.size)throw Error('The document register did not return the requested page.');
   // Audit and other workspaces reuse their own authorised register. A
   // standalone page must neither replace nor invalidate that data.
   documentCounts=page.view_counts;Object.assign(pending,{pending:false,rows,total:page.total,at:Date.now()});
  }catch(e){if(documentPage===pending)Object.assign(pending,{pending:false,error:e.message||'The document register could not load.'});}
  if(data===before&&documentPage===pending&&!accessBlocked&&pagedDocuments(currentRoute()))render();
 })();
 return pending;
}
function documents(scope=null){
 const batchDocs=new Set((data.workbook_batches||[]).map(b=>b.document_id)),isImport=d=>d.is_import_source||d.category==='Import Sources'||batchDocs.has(d.document_id),archivedView=documentKind==='Archived sources';
 const page=Array.isArray(data.workspace_sections)?getDocumentPage():null;
 const rows=page?page.rows:filtered().documents.filter(d=>workspaceRecordMatches(d,scope,data)&&(archivedView?!!d.archived_at:!d.archived_at&&(isImport(d)===(documentKind==='Import Sources'))));
 if(page&&!scope&&view==='documents')saveListLocation(documentKit.address());
 const title=archivedView?'Archived import sources':documentKind==='Import Sources'?'Import sources':'Evidence and reports';
 const templates=documentKind==='Import Sources'?'<a href="/templates/Purchases_Monthly_Four_Sheet_Template.xlsx" download>Purchases template (four sheets)</a><a href="/templates/Sales_Multi_Month_Template.xlsx" download>Sales template (several months)</a><a href="/Opening_TB_Upload_Template.xlsx" download>Opening TB template</a>':'';
 const kindTab=(kind,label)=>`<button type="button" data-document-kind="${kind}" aria-pressed="${documentKind===kind}"${documentKind===kind?' class="primary"':''}>${label}</button>`;
 const intern=data.me.category_code==='INTERN',sources=documentKind==='Import Sources';
 const primary=archivedView||intern?null:sources?{label:'+ Upload ledger source',data:{'data-new-source':''}}:{label:'+ Upload document',data:{'data-new':'upload'}};
 const moreHtml=!sources?'':(!intern&&isLeader()&&scope?.kind!=='project'?'<button type="button" data-open-opening>+ Stage opening TB</button>':'')+(!intern&&isLeader()?suite.button('docclean-run','Run cleanup now'):'')+templates;
 return (scope||documentKind!=='Evidence'?'':(hasFront('documents',data.me.category_code)?'':incomingCardHtml(data.me,suite.button))+'<div id="docGrantsCard"></div><div id="retentionCard"></div>')+`<div class="card">${listFrame('documents',documentKind,{title,esc,primary,moreHtml})}<div class="actions subnav">${kindTab('Evidence','Evidence and reports')}${kindTab('Import Sources','Import sources')}${kindTab('Archived sources','Archived sources')}</div>${documentKind==='Import Sources'?'<p class="muted">Purchases use the four-sheet template (one sheet for each VAT category) for a month or a week. The routing code and TB code columns use ERP codes; a valid pair is checked by the ERP and preselects a suggestion for staff confirmation. Opening TB can be uploaded from the setup guide after the client year exists; it remains source data until mapped and imported as a draft journal.</p>':''}<details class="doc-note"><summary>Uploaded the wrong file?</summary><p class="muted">If you uploaded the wrong file, remove it from active mapping. The file and import history stay under Archived sources. Uploaders can remove unmapped data; a Partner or Manager must archive rows that have been mapped, reviewed or posted.</p></details>${page?`<form class="filters" data-document-search><label>Search documents<input name="query" type="search" value="${esc(documentQuery)}" maxlength="150" placeholder="File name, client, KRA PIN, type or reference"></label>${intern?'':indexFilters(documentFilters,{esc})}<button type="submit">Search</button></form>${intern?'':documentKit.views(documentCounts,archivedView?['none','conflict','replaced']:[])+documentKit.tools()}${!intern&&!archivedView&&data.me.category_code!=='ADMIN'&&rows.some(d=>!d.doc_type)?'<div class="actions"><button type="button" data-doc-index="page">Record type and period for this page</button></div>':''}`:''}<div class="scroll doc-roster"><table data-views="Category" aria-label="${esc(title)} list"><thead><tr><th>File</th><th>Client / task</th><th>Category</th><th>Added</th><th>Status / archive reason</th><th>Action</th></tr></thead><tbody>${rows.map(d=>{const imported=isImport(d),canArchive=!archivedView&&imported&&data.me.category_code!=='INTERN'&&(isLeader()||d.uploaded_by===data.me.staff_id),label=d.import_purpose==='Opening TB'?'Opening TB source — not evidence':imported?'Import source — feeds ledgers':d.category;return `<tr><td>${esc(d.file_name)}<small>Version ${d.version} · ${(d.file_size_bytes/1024).toFixed(1)} KB ${d.is_locked?'· Locked':''}</small>${retentionNote(d,shortDate)}</td><td>${esc(clientName(d.client_id))}<small>${esc(firmName(d.handling_firm_id))}</small></td><td>${label}${d.source_type&&d.source_type!=='Upload'?`<small>Received by ${esc(d.source_type)}${d.confidentiality==='Restricted'?' · Restricted':''}</small>`:d.confidentiality==='Restricted'?'<small>Restricted</small>':''}${intern?'':indexCell(d,esc)}</td><td>${esc(shortDate(d.uploaded_at))}</td><td>${d.archived_at?`Archived ${esc(shortDate(d.archived_at))}<small>${esc(d.archive_reason||'')}</small>`:'Active'}${!archivedView&&!['INTERN','ADMIN'].includes(data.me.category_code)?`<div data-review-state="${d.document_id}"></div>`:''}</td><td><div class="actions"><a href="#document=${esc(d.document_id)}">View details</a><button data-download="${d.document_id}">Download</button><button type="button" data-messenger-share-document="${d.document_id}">Share document</button>${(items=>items.length?`<details class="cc-more cc-more-wide"><summary aria-label="More actions for ${esc(d.file_name)}" title="More actions"><span aria-hidden="true">More ▾</span></summary><div class="cc-menu" role="menu" aria-label="More actions for ${esc(d.file_name)}">${items.join('')}</div></details>`:'')([!archivedView&&!['INTERN','ADMIN'].includes(data.me.category_code)?suite.button('docrev-open','Review & access',d.document_id):'',!archivedView&&!['INTERN','ADMIN'].includes(data.me.category_code)?`<button type="button" data-doc-index="edit" data-id="${d.document_id}">Type and period</button>`:'',!archivedView&&['PARTNER','MANAGER','SUPERVISOR'].includes(data.me.category_code)&&(d.index_conflict||d.replaced_by)?`<button type="button" data-doc-index="use" data-id="${d.document_id}">Use this version</button>`:'',!archivedView&&['PARTNER','MANAGER','SUPERVISOR'].includes(data.me.category_code)&&!imported?suite.button('incoming-links','Linked records',d.document_id):'',!archivedView&&d.project_id&&/\.(xlsx|csv|zip)$/i.test(d.file_name)&&data.me.category_code!=='INTERN'?`<button type="button" data-v6="import" data-id="${d.document_id}">Review source</button>`:'',canArchive?`<button type="button" class="danger" data-archive-source="${d.document_id}">Remove upload</button>`:''].filter(Boolean))}</div></td></tr>`;}).join('')}</tbody></table></div>${page?.pending?'<p role="status">Loading documents…</p>':page?.error?`<p role="alert" class="error">${esc(page.error)} <button data-document-retry>Retry</button></p>`:!rows.length?empty(page&&(documentQuery||documentFilters.view!=='all'||indexWanted(documentFilters))?'No documents in this list.':archivedView?'No archived import sources.':documentKind==='Import Sources'?'No active import sources.':'No evidence or reports available to your account yet.'):''}${page&&!page.pending&&!page.error?documentKit.pages({offset:documentPageIndex*documentFilters.size,total:page.total,shown:rows.length}):''}</div>`;
}
function firms(){return policyCard(data,esc,shortDate)+otherPoliciesCard(data,esc,shortDate)+`<div class="card"><div class="section-head"><h2>Handling firms</h2><button class="primary" data-new="firm">+ Add firm</button></div><p class="muted">Add the correct registered names. A client may work with several firms, while each project belongs to one firm.</p>${data.firms.map(f=>`<div class="task"><div><b>${esc(f.legal_name)}</b><small>${esc(f.firm_code)}</small></div></div>`).join('')||empty('No firms registered yet.')}</div>`;}
async function paintMyReviews(){const box=$('#homeMyReviews');if(!box)return;let items=[];try{items=(await request({action:'v3_review_queue'})).items||[];}catch(e){box.querySelector('.compact-empty').textContent='The review list could not be loaded. Refresh to try again.';return;}
 const head=box.querySelector('.section-head').outerHTML,row=x=>`<div class="home-exception-row"><div><b>${esc(x.client_name)}</b><small>${esc(x.title)} · submitted ${esc(shortDate(x.submitted_at))}${x.stage?` · <strong>${esc(x.stage)}</strong>`:''}${x.sent_to_me?' · <strong>sent to you</strong>':''}</small>${x.detail?`<span class="preserve-lines">${esc(x.detail)}</span>`:''}</div><button data-my-review="${esc(x.kind)}" data-id="${esc(x.id)}" data-client="${esc(x.client_id)}" data-project="${esc(x.project_id||'')}" data-period="${esc(x.period_id||'')}">${x.kind==='escalation'?'Answer':x.action==='check'?'Open to check':'Open to review'}</button></div>`;
 box.innerHTML=head.replace('</div></div>',`</div><span class="badge ${items.length?'warn':''}">${items.length}</span></div>`)+(items.map(row).join('')||`<p class="muted compact-empty">${data.me.category_code==='SUPERVISOR'?'Nothing is waiting for your check.':'Nothing is waiting for your review.'}</p>`);}
const crumbParents={team:'time',clientfile:'clients',task:'projects'};
const crumbLabels={...Object.fromEntries(['compliance','clients','projects','tax','time','team','documents','communications','audit','leads','finance','staff','firms'].map(k=>[k,AREA_NAMES[k]]))};
const workspaceAreas={clientfile:'clients',task:'projects',tax:'projects',time:'time_hr',team:'time_hr',finance:'billing_wip',staff:'staff_access',firms:'settings'};
// The holder of a petty cash float opens that page directly: there is no Finance & Billing front page for them.
const isFront=(route,hash,role)=>sectionIsFront(route,hash,role)&&!(route?.view==='finance'&&!route.page&&pettyCashOnly(data?.me));
function canOpenWorkspace(target){
 if(target==='home')return true;
 if(target==='finance'&&pettyCashOnly(data.me))return true;
 if(target==='compliance')return true; // Open to everyone; the server checks each of its pages.
 if(!Object.hasOwn(workspaceAreas,target)&&!Object.hasOwn(crumbLabels,target))return false;
 return roleCanOpenAreaView(data.me.category_code,target)&&canArea(workspaceAreas[target]||target)&&(target!=='team'||['PARTNER','MANAGER','SUPERVISOR'].includes(data.me.category_code));
}
function workspaceUnavailable(){
 return '<section class="card"><h2>Workspace unavailable</h2><p>This client or project is not available to your account.</p><button type="button" data-view="home">Back to Home</button></section>';
}
function workspaceContextBar(route,context){
 // An Intern's task/document is standalone: never render cached project or client links.
 if(!context)return '';
 if(data.me.category_code==='INTERN')return '';
 const {client,project}=context,isIntern=data.me.category_code==='INTERN';
 const links=[
  client&&!isIntern&&canOpenWorkspace('clientfile')&&view!=='clientfile'?'<button type="button" data-client-open="'+esc(client.client_id)+'">Client profile</button>':'',
  ...[['documents',AREA_NAMES.documents],['finance',AREA_NAMES.finance],['tax',AREA_NAMES.tax]].map(([area,label])=>canOpenWorkspace(area)&&view!==area&&!(area==='finance'&&pettyCashOnly(data.me))?`<button type="button" data-context-view="${area}">${esc(label)}</button>`:''),
  // Navigation step 6: the Related strip also reaches this client's communications (the client file's Activity tab).
  client&&!isIntern&&canOpenWorkspace('clientfile')&&!(view==='clientfile'&&clientTab==='activity')?'<button type="button" data-client-open="'+esc(client.client_id)+'" data-client-tab="activity">'+esc(AREA_NAMES.communications)+'</button>':''
 ].join('');
 if(!links)return '';
 const contextTitle=route.scoped?'':[!isIntern?client?.company_name:null,project?.project_name].filter(Boolean).map(esc).join(' <span aria-hidden="true">/</span> ');
 return `<section class="card workspace-context" aria-label="Current client or project"><div class="section-head">${contextTitle?`<strong>${contextTitle}</strong>`:''}<nav class="actions related-strip" aria-label="Related workspace screens"><span class="muted">Related:</span>${links}</nav></div></section>`;
}
function documentUploadScope(){
 const route=currentRoute();
 if(view!=='documents'||!route.scope)return {};
 const {client,project}=workspaceContext(route,data)||{};
 return {scope:route.scope,client_id:client?.client_id||project?.client_id,project_id:project?.project_id,firm_id:project?.handling_firm_id};
}
function paintClientStrip(){
 const el=$('#clientStrip');if(!el)return;
 const client=data.me.category_code==='INTERN'?null:workspaceContext(currentRoute(),data)?.client;
 el.innerHTML=clientStripHtml(client,{esc,structure:client?.details_visible?String(client.legal_entity_type||''):''});el.hidden=!client;
}
function paintCrumbs(){
 paintClientStrip();
 const el=$('#crumbs');
 if(!el)return;
 const parent=crumbParents[view],section=crumbLabels[parent||view];
 if(!section){el.hidden=true;el.replaceChildren();return;}
 // One trail on every page: Home / section / client / project / the page or list that is open. An Intern never sees a client or project name here.
 const route=currentRoute(),intern=data.me.category_code==='INTERN',context=intern?null:workspaceContext(route,data);
 const areaLink=target=>canOpenWorkspace(target)?`<a href="#view=${target}" data-view="${target}">${esc(crumbLabels[target])}</a>`:'';
 const client=context?.client,project=context?.project,parts=[];
 if(client)parts.push(canOpenWorkspace('clientfile')?`<a href="#client=${esc(client.client_id)}" data-client-open="${esc(client.client_id)}">${esc(client.company_name)}</a>`:`<span>${esc(client.company_name)}</span>`);
 if(project)parts.push(`<a href="#project=${esc(project.project_id)}" data-open-project="${esc(project.project_id)}">${esc(project.project_name)}</a>`);
 let trail,page='';
 if(route.page){
  const up=TOOL_PAGES[route.page].parent;
  trail=[route.page==='overview'?'':areaLink(view),up&&up!=='overview'?`<a href="#view=${view}&amp;page=${up}">${esc(TOOL_PAGES[up].title)}</a>`:''];page=route.page==='overview'?crumbLabels.compliance:toolPages.title();
 }else if(parent&&view!=='team'){
  trail=[areaLink(parent),...parts];
  if(view==='task')page=data.tasks.find(t=>t.task_id===selectedTask)?.task_name||'Task';
  else {trail.pop();page=client?.company_name||'Client';}
 }else if(view==='projects'&&route.id){trail=[areaLink('projects'),...parts.slice(0,-1)];page=project?.project_name||'Project';}
 else if(view==='audit'&&route.id){const file=data.projects.find(p=>p.project_id===route.id);trail=[areaLink('audit'),...(file&&!intern?[`<span>${esc(clientName(file.client_id))}</span>`]:[])];page=file?.project_name||'Audit file';}
 else if(view==='projects'&&workPage.tab()==='projects'&&v6.workArea()){trail=[areaLink('projects')];page=v6.workArea().title;}
 else {
  // A list names its section first, then itself. A list opened for one client or project keeps those two in front of the section.
  const [group,item]=String(tabOf(view)[0]||'').split(' / ');
  const list=route.front||data.me.category_code==='ADMIN'&&view==='communications'?'':view==='firms'?(data.me.category_code==='ADMIN'?'':PAGE_TITLES[item]||SETTINGS_TABS.find(t=>t.code===group)?.label||''):view==='time'&&timePage==='all'?'':listLabel(view,group);
  trail=[...(view==='team'?[areaLink(parent)]:[]),...(route.scoped?parts:[]),...(list&&!(view==='finance'&&pettyCashOnly(data.me))?[hasFront(view,data.me.category_code)&&!route.scoped?areaLink(view):`<span>${esc(section)}</span>`]:[])];
  page=list||crumbLabels[view];
 }
 el.hidden=false;
 el.innerHTML=['<a href="#view=home" data-view="home">Home</a>',...trail.filter(Boolean),`<span aria-current="page">${esc(page)}</span>`].join('<span aria-hidden="true">/</span>');
 for(const part of el.children)if(!part.hasAttribute('aria-hidden'))part.title=part.textContent;
}
loadMyWorkMode(globalThis.localStorage);
bindPanels(document);
watchStickyBar($('#content'));
let swapContent=null;
function render(){
 if(accessBlocked)return;
 if(!swapContent){
  const host=$('#content');
  const listObserver=observeRecordLists(host);
  swapContent=createContentSwap(host,{prepare(root,section){
   applyItemViews(root,{view:section,storage:globalThis.localStorage});
   // A list opened from a section's front page is the work itself, so it is shown open.
   root.toggleAttribute('data-unfolded',!currentRoute().front&&hasFront(section,data.me.category_code)&&!currentRoute().scoped);
   foldRecordLists(root);
   foldInstructions(root);
   listObserver.takeRecords();
  }});
 }
 bindWorkspaceSearch();
 if(!canOpenWorkspace(view))view='home';
 const route=currentRoute(),context=data.me.category_code==='INTERN'?null:workspaceContext(route,data);
 const scopedUnavailable=route.scoped&&(!route.scope||!context);
 document.body.dataset.page=view;nav();$('#greeting').textContent=view==='task'?'Task workspace':view==='audit'?AREA_NAMES.audit:'My workspace';swapContent(detailReturn(context)+workspaceContextBar(route,context)+(scopedUnavailable?workspaceUnavailable():(route.page?()=>toolPages.shell(route):route.front?()=>frontPage(view):{home,task:()=>taskWorkspace({data,taskId:selectedTask,esc,shortDate,badge,staffName:staffLabel,clientName,firmName}),leads:()=>leads?.render()||'<section class="card"><p role="status">Loading Leads &amp; Pipeline…</p></section>',clients,clientfile:renderClientProfile,projects:()=>missingProject?'<section class="card"><h2>Project workspace unavailable</h2><p>This project is not available in your current workspace.</p><button data-view="projects">Back to projects & tasks</button></section>':route.id?v6.projects():workPage.view({title:v6.workArea()?.title||'',actions:tab=>v6.workActions(tab),projects:()=>v6.projects(),calendar:()=>workCalendar.view()}),tax:()=>suite.taxReturns(route.scope),audit:()=>audit?.render(route.id||'')||'<section class="card"><p role="status">Loading Audit &amp; Assurance…</p></section>',team:()=>teamUI?.render()||'<section class="card"><p role="status">Loading Team…</p></section>',time:()=>timePage==='My time'?v6.time():timePage==='Staff attendance'?staffAttendancePanel():timePage==='hr'?suite.hr():peopleHead()+staffAttendancePanel()+v6.time()+suite.hr(),staff,documents:()=>documents(route.scope),firms:()=>suite.settings({goLive:()=>goLiveCard(data,esc),pages:{policiesCard:()=>policyCard(data,esc,shortDate)+otherPoliciesCard(data,esc,shortDate),clientStatusCard:()=>statusPolicyCard(statusPolicy,{esc,fmt:shortDate}),holidaysCard:holidayCard}}),communications:suite.communications,finance:()=>suite.finance(route.scope)}[view])()),view,loadViewMode(globalThis.localStorage,view),route.id||(route.scope?route.scope.kind+'.'+route.scope.id:'')||(route.page?'page.'+route.page+'.'+route.item:route.front?'front':hasFront(view,data.me.category_code)?String(tabOf(view)[0]):''));paintCrumbs();v6.bind();syncTabAddress();toolPages.paint();presence.paint();bell.paint();if(view==='time'&&!route.front){void paintStaffAttendance();if(['all','hr'].includes(timePage))void suite.paintPeople();}if(view==='tax')void suite.paintTaxDue();if(view==='finance'&&!route.front)void suite.paintFinance();if(view==='audit'&&!route.front)audit?.enter(route.id||'',route.auditTab||'Overview');if(view==='home'&&!['INTERN','ADMIN'].includes(data.me.category_code)&&(data.me.category_code!=='ASSISTANT'||$('#homeWorkQueueList')?.open))void workQueue.mount();if(view==='home'&&(isLeader()||data.me.category_code==='SUPERVISOR'))void paintMyReviews();if(view==='home'&&['PARTNER','MANAGER','SUPERVISOR'].includes(data.me.category_code))void v6.paintHandovers();if(view==='home'&&data.me.category_code==='ASSISTANT')void v6.paintReceipts();if(view==='clientfile'&&clientTab==='credentials'&&$('#clientTabHost')?.dataset.tab==='credentials')mountClientVault($('#clientTabHost'),{clientId:selectedClient,request,esc,shortDate});if(view==='clientfile'&&clientTab==='documents')void paintDocRequests({request,esc,shortDate,data:()=>data});if(view==='clientfile'&&((isLeader()&&clientTab==='setup')||['overview','glance','details','tax','aml','understanding'].includes(clientTab)))void improvements.paintClientTab(['overview','glance'].includes(clientTab)?'glance':clientTab,selectedClient).catch(e=>{const h=$('#clientTabHost');if(h)h.innerHTML='<p class="error" role="alert">'+esc(e.message)+'</p>';});if(view==='home'&&data.me.category_code==='PARTNER'){void v6.paintPartnerEscalations();void suite.kra.paintBanner();}if(view==='documents'&&!route.scoped&&!route.front)void suite.incoming.paintCard();if(view==='documents'&&!route.front)void suite.docReview.paintStates();if(view==='home'&&['PARTNER','MANAGER'].includes(data.me.category_code)){void teamUI?.paintPool();void metricsUI?.paint();}if(view==='task')void v6.paintTaskHandovers(selectedTask);if(view==='clients'&&!route.front&&isLeader())void loadClientMappingReadiness();if(view==='staff'&&!route.front)afterStaffRender();if(view==='firms'){void suite.paintSettings();if($('.setting-page #clientStatusCard'))void paintStatusPolicy();}if(view==='task'&&procedures)void procedures.paint(selectedTask);if(view==='communications'&&!route.front){void suite.chat?.paint();void suite.paintCommunications();}const search=$('#search');if(search){
 bindClientChips();
 applyClientFilters();
 search.oninput=isLeader()?()=>{
  clearTimeout(searchTimer);
  const query=search.value.trim();
  searchTimer=setTimeout(()=>{
   if(view!=='clients'||query===clientQuery.q)return;
   clientQuery.q=query;clientQuery.page=0;
   void fetchClientPage();
  },350);
 }:applyClientFilters;
 if($('#clientStructureFilter'))$('#clientStructureFilter').onchange=applyClientFilters;
}}
// The front page of a section. Its counts come only from what the workspace already holds, so it asks the server for nothing.
function frontPage(v){
 const me=data.me,first={
  clients:()=>addClientButton(data,'add')?{label:'+ Add client',data:isLeader()?{'data-new':'client'}:{'data-propose':'new-client'}}:null,
  finance:()=>(me.finance_enabled??me.category_code==='PARTNER')?{label:'+ New invoice',data:{'data-suite':'invoice-new'}}:null,
  documents:()=>({label:'+ Upload document',data:{'data-new':'upload'}}),
  time:()=>({label:'+ Log time',data:{'data-v6':'time'}}),
  staff:()=>({label:'+ Add staff',data:{'data-new':'staff'}})
 }[v];
 return sectionFront(v,{title:AREA_NAMES[v],esc,role:me.category_code,restricted:me.restricted_rights||[],flags:{forensic:navFlags.forensic===true,picker:hasPicker(viewStaffOpts)},
  counts:{incoming:{count:Number(navBadges.incoming?.waiting||0),text:badgeView(navBadges.incoming?.waiting,navBadges.incoming?.overdue)?.label,bad:navBadges.incoming?.overdue>0}},primary:first?.()||null});
}
// Back always sits at the end of the trail, on every page except Home.
function detailReturn(context=null){
 const route=currentRoute();
 if(route.returnTo&&(view==='clientfile'||view==='task'||view==='projects'&&route.id))return `<div class="detail-return"><button type="button" data-return-back="1">${esc(returnLabel(route.returnTo))}</button></div>`;
 if(route.page){
  const up=TOOL_PAGES[route.page].parent;
  if(route.returnTo)return `<div class="detail-return"><button type="button" data-return-back="1">${esc(returnLabel(route.returnTo))}</button></div>`;
  if(up)return `<div class="detail-return"><a href="#view=${view}&amp;page=${up}">Back to ${esc(up==='overview'?AREA_NAMES.compliance:TOOL_PAGES[up].title)}</a></div>`;
  if(view==='compliance')return '';
  const to=view;
  return `<div class="detail-return"><button type="button" data-view="${to}" data-front-back="1">Back to ${esc(AREA_NAMES[to])}</button></div>`;
 }
 if(view==='clientfile')return '<div class="detail-return"><button type="button" data-view="clients">Back to Clients</button></div>';
 if(view==='task'||view==='projects'&&route.id)return '<div class="detail-return"><button type="button" data-view="projects">Back to Projects & Tasks</button></div>';
 // Every other area has a Back button too (11 Dec 2026): to its parent area (Workload goes back to People & Time), otherwise to Home.
 if(view==='home')return '';
 // A list opened for one client or project goes back to that project or client.
 if(route.scoped)return context?.project?`<div class="detail-return"><button type="button" data-open-project="${esc(context.project.project_id)}">Back to project</button></div>`
  :context?.client&&canOpenWorkspace('clientfile')?`<div class="detail-return"><button type="button" data-client-open="${esc(context.client.client_id)}">Back to client</button></div>`:'';
 if(view==='audit'&&route.id)return '<div class="detail-return"><button type="button" data-audit-back>Back to Audit engagements</button></div>';
 if(!route.front&&hasFront(view,data.me.category_code)&&!(view==='finance'&&pettyCashOnly(data.me)))return `<div class="detail-return"><button type="button" data-view="${view}" data-front-back="1">Back to ${esc(AREA_NAMES[view])}</button></div>`;
 const up=crumbParents[view]&&canOpenWorkspace(crumbParents[view])?crumbParents[view]:'home';
 // Home is already in the trail and in the top menu, so a page directly under it repeats no Back to Home (1 Jan 2027).
 if(up==='home')return '';
 return `<div class="detail-return"><button type="button" data-view="${up}" data-area-back="1">Back to ${esc(crumbLabels[up]||AREA_NAMES[up]||up)}</button></div>`;
}
function field(name,label,value='',type='text',extra=''){return `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;}
function select(name,label,items,value='',blank='Choose…'){return `<label>${label}<select name="${name}">${options(items,value,blank)}</select></label>`;}
function firmChecks(selected=[]){return `<fieldset class="full"><legend>Authorised / handling firms *</legend>${data.firms.map(f=>`<label><input type="checkbox" name="firm_ids" value="${f.firm_id}"${selected.includes(f.firm_id)?' checked':''}>${esc(f.firm_code+' · '+f.legal_name)}</label>`).join('')||'<p>Add a firm first.</p>'}</fieldset>`;}
let editorBack=null,editorSaveObserver=null,editorPending=false,editorEdited=false,editorRevision=0;
function modal(title,html,submit,afterSave,{refreshWorkspace=true,pendingLabel='Saving…',pendingMessage='Saving your changes. Please wait.',successMessage='Saved successfully.',backLabel='Return to list',onBack=null,draft=null}={}){
 const messengerButton=$('#editorMessenger');if(messengerButton)messengerButton.hidden=!canArea('communications')||!canUseAction(data?.me?.restricted_rights,{action:'discussion_list'});
 const editor=$('#editor'),body=$('#editorBody'),status=$('#editorNotice'),save=$('#editorSave'),back=$('#closeEditor');
 const revision=++editorRevision;
 editorSaveObserver?.disconnect();
 editorBack=onBack;
 editorPending=false;
 editorEdited=false;
 editor.classList.remove('accounting-drawer','ledger-dialog','discussion-dialog','mapping-workspace','approval-drawer');
 back.textContent=backLabel;
 $('#editorTitle').textContent=title;
 status.textContent='';
 body.innerHTML=html;
 body.scrollTop=0;
 if(!editor.open)editor.showModal();
 editor.scrollTop=0;
 bindLegalStructure(editor,structureRows(data),esc,options);
 const form=$('#editForm'),submitButton=submit&&form?.querySelector('button[type=submit]');
 const syncSave=()=>{
  save.hidden=!submitButton;
  save.disabled=!!submitButton?.disabled;
  save.textContent=submitButton?.textContent||'';
  if(submitButton?.getAttribute('aria-busy')==='true')save.setAttribute('aria-busy','true');
  else save.removeAttribute('aria-busy');
 };
 editor.classList.toggle('has-header-save',!!submitButton);
 back.disabled=false;
 save.onclick=()=>submitButton?.click();
 body.inert=false;
 syncSave();
 if(form){
  form.noValidate=true;
  watchForm(form);
  form.addEventListener('input',()=>{editorEdited=true;});
  form.addEventListener('change',()=>{editorEdited=true;});
  if(draft&&drafts)drafts.attach(form,draft);
 }
 if(!(form&&draft))drafts?.detach();
 if(!submitButton)return;
 editorSaveObserver=new editor.ownerDocument.defaultView.MutationObserver(syncSave);
 editorSaveObserver.observe(submitButton,{attributes:true,childList:true,subtree:true});
 form.onsubmit=async e=>{
  e.preventDefault();
  if(editorPending||submitButton.disabled)return;
  const issues=validateForm(form);
  if(issues.length){status.textContent=fieldSummary(issues);issues[0].el.focus();return;}
  const label=submitButton.textContent;
  editorPending=true;
  const finishWorkspaceSave=trackWorkspaceSave(form);
  const started=performance.now(),staffId=data?.me.staff_id,role=data?.me.category_code,area=view;
  let saved=false;
  back.disabled=true;
  submitButton.disabled=true;
  submitButton.textContent=pendingLabel;
  submitButton.setAttribute('aria-busy','true');
  form.setAttribute('aria-busy','true');
  status.textContent=pendingMessage;
  try{
   const values=new FormData(form);
   body.inert=true;
   const result=await submit(values);
   if($('#editForm')!==form)return;
   await drafts?.current()?.submitted();
   editor.close();
   body.replaceChildren();
   notice(successMessage);
   if(refreshWorkspace)await load();
   if(afterSave&&revision===editorRevision)await afterSave(result);
   saved=true;
  }catch(err){
   if($('#editForm')===form&&editor.open)status.textContent=applyServerError(form,err.message).notice;
   else notice(err.message,true);
  }finally{
   if($('#editForm')===form||!editor.open){editorPending=false;back.disabled=false;body.inert=false;}
   submitButton.disabled=false;
   submitButton.textContent=label;
   submitButton.removeAttribute('aria-busy');
   form.removeAttribute('aria-busy');
   finishWorkspaceSave(saved);
   if(data?.me.staff_id===staffId)recordWorkspaceTiming('update_screen',{started,role,area,error:!saved});
  }
 }
}
const form=(body,button='Save')=>`<form id="editForm" class="form-grid">${body}<button type="submit" class="primary full">${button}</button></form>`;
async function editClient(c={}){
 const existing=data.projects.find(p=>p.client_id===c.client_id&&p.tax_master&&p.status!=='Archived'),taxDraftKey=c.client_id?`pcl-client-tax-draft:${c.client_id}`:'',storedTaxDraft=(()=>{if(!taxDraftKey)return null;try{return JSON.parse(sessionStorage.getItem(taxDraftKey)||'null');}catch{return null;}})(),savedProjectSchedule=existing&&data.schedules.find(x=>x.project_id===existing.project_id),schedule=savedProjectSchedule||storedTaxDraft;
 const clientHandlingFirms=c.client_id?data.firms.filter(f=>data.client_firms.some(link=>link.client_id===c.client_id&&link.firm_id===f.firm_id)):data.firms;
 const reportingMonth=currentReportingMonth(c,today()),identityReady=!!c.legal_entity_type&&String(c.entity_evidence||'').trim().length>=10&&!!c.year_end_month&&!!c.year_end_day;
 const projectSetupReadyFor=firm=>!!firm;
 let currentOpeningReady=identityReady&&projectSetupReadyFor(existing?.handling_firm_id||storedTaxDraft?.firm_id||'');
 const start=schedule?.starts_on?.slice(0,10)||reportingMonth.starts_on,end=schedule?.ends_on?.slice(0,10)?scheduleThrough(schedule):scheduleEndFor(start),catchupTaskReleased=!!existing&&data.tasks.some(t=>t.project_id===existing.project_id&&t.template_key==='catchup-upload'&&!t.deleted_at);let schedulePreviewed=!!existing,latestSchedulePreview=null,taxDraftToSave=null,removeTaxDraft=false;
 const setupGuide=firm=>{
  if(!c.client_id)return '<p class="info full"><b>First, save the client profile.</b> Then complete Entity / activities and the financial year, choose a handling firm and create a Draft project. Upload and map the opening TB after its client year exists.</p>';
  if(!identityReady)return '<p class="info full"><b>Next step:</b> Complete the legal entity, supporting source and financial year-end in Entity / activities. Then create the Draft project and client year; the opening TB can be uploaded and mapped there.</p>';
  if(!projectSetupReadyFor(firm))return '<p class="info full"><b>Next step:</b> Choose the handling firm. You can save a Draft project and create its client year before the opening TB is staged or imported.</p>';
  return '<p class="info full"><b>Client setup is ready.</b> Preview the schedule and save the project as Draft, then create its client year. The preparer can upload, map and import the opening TB in one sitting. A different Manager or Partner reviews the mappings and journal together and posts once. Reports use posted entries only; tasks stay locked until opening balances and engagement checks are complete.</p>';
 };
  const clientTaxProfile=verifiedClientTaxProfile(data,c.client_id,start),catchupEnabled=!!(schedule?.catchup_starts_on||storedTaxDraft?.catchup_starts_on),tax=`<fieldset class="full"><legend>Tax service defaults</legend><label><input type="checkbox" name="tax_selected" ${existing||storedTaxDraft?'checked':''}>KRA Tax Compilation and Compliance</label><p class="muted">Set the recurring service once. The draft project and client year support the opening TB import. Reports and task release remain gated until the opening balance is posted or confirmed not applicable and engagement checks are complete. Monthly work starts on a reporting-month boundary; quarterly and annual work follow the saved financial year-end.</p><div id="clientTaxSteps">${setupGuide(existing?.handling_firm_id||storedTaxDraft?.firm_id||'')}</div><div id="clientTaxSetup" class="form-grid">${select('tax_firm','Handling firm *',clientHandlingFirms.map(f=>[f.firm_id,f.firm_code]),existing?.handling_firm_id||storedTaxDraft?.firm_id)}${!clientHandlingFirms.length&&c.client_id?'<p class="info full">Link a handling firm to this client first. Only linked firms are available for recurring work.</p>':''}${select('tax_frequency','Work frequency *',['Once-off','Weekly','Monthly','Weekly + Monthly','Weekly + Monthly + Annually','Quarterly','Annually'],schedule?.frequency||'Monthly')}${field('tax_start','Recurring work starts *',start,'date',catchupTaskReleased?'disabled':'')}${field('tax_end','Schedule runs through *',end,'date')}<p class="muted full" id="clientReportingCalendarHint">Current reporting month: ${reportingMonth.label} (${shortDate(reportingMonth.starts_on)}–${shortDate(reportingMonth.ends_on)}). Quarterly and annual tasks follow ${reportingMonth.financial_year_end?`the saved client year-end ${reportingMonth.financial_year_end}`:'the saved client financial year-end'}.</p>${select('tax_preparer','Default preparer *',[],schedule?.assigned_to)}${select('tax_reviewer','Independent reviewer *',[],schedule?.reviewer_id)}<label class="full"><input name="tax_enabled" type="checkbox" ${schedule?.enabled!==false?'checked':''}>Generate future recurring work</label><fieldset class="full"><legend>Catch up prior periods · optional</legend><label class="full"><input name="tax_catchup_enabled" type="checkbox" ${catchupEnabled?'checked':''} ${catchupTaskReleased?'disabled':''}>Create one upload task for earlier missing months</label><div id="clientTaxCatchupRange" class="form-grid" ${catchupEnabled?'':'hidden'}>${field('tax_catchup_start_month','First missing month *',schedule?.catchup_starts_on?.slice(0,7)||storedTaxDraft?.catchup_starts_on?.slice(0,7)||'','month',`${catchupEnabled?'required':''} ${catchupTaskReleased?'disabled':''}`)}<p class="muted full" id="clientTaxCatchupEnd"></p></div><p class="muted full">The last catch-up month is set to the month before recurring work starts. Preview will show one catch-up task plus recurring tasks from the selected reporting month. Imports and reports remain separated by period.</p>${catchupTaskReleased?'<p class="info full">The catch-up task has been released. Its month range is locked so its scope cannot change.</p>':''}</fieldset><fieldset class="full"><legend>Work to schedule</legend><div id="clientScheduleServices" class="form-grid">${scheduleChecks('tax_obligations',schedule?.obligations||[],clientTaxProfile,esc)}</div></fieldset><div class="full"><button type="button" id="previewClientSchedule" ${!c.client_id||!currentOpeningReady?'disabled':''}>Preview task plan</button><div id="clientSchedulePreview" class="muted" role="status">${!c.client_id?'Save the client first, then finish client setup before previewing.':!currentOpeningReady?'Choose the handling firm and complete the client financial year before previewing.':'Preview does not save or create tasks.'}</div></div><p class="info full">Keep the service schedule open for later periods. Use Pause or End to stop future tasks.</p></div></fieldset>`;

 modal(c.client_id?'Edit client':'Add existing client',form(field('company_name','Company name *',c.company_name,'text','required maxlength="200"')+field('kra_pin','KRA PIN',c.kra_pin,'text','maxlength="11"')+field('primary_sector','Primary sector · search or choose',c.primary_sector||'','text','list="sectorOptions" maxlength="100"')+`<datalist id="sectorOptions">${data.sectors.map(s=>`<option value="${esc(s.name)}">${esc(data.sectors.find(p=>p.sector_id===s.parent_id)?.name||'')}</option>`).join('')}</datalist>`+select('branch_location','Branch',branches,c.branch_location,'Missing — add later')+(c.client_id?'':yearEndMonthField())+legalStructureFields({client:c,rows:structureRows(data),isLeader:isLeader(),esc,options})+firmChecks(data.client_firms?.filter(l=>l.client_id===c.client_id).map(l=>l.firm_id)||[])+tax,c.client_id?'Save changes':'Save client profile'),f=>{
  const firmId=existing?.handling_firm_id||f.get('tax_firm'),currentOpeningReady=identityReady&&projectSetupReadyFor(firmId);
  const createProject=!existing&&f.has('tax_selected')&&currentOpeningReady;
  const catchupOn=catchupTaskReleased?!!schedule?.catchup_starts_on:f.has('tax_catchup_enabled'),catchupMonth=catchupTaskReleased?schedule?.catchup_starts_on?.slice(0,7)||'':String(f.get('tax_catchup_start_month')||'');
  const scheduleValues={frequency:f.get('tax_frequency'),starts_on:f.get('tax_start')||schedule?.starts_on?.slice(0,10)||start,ends_on:f.get('tax_end')||end,assigned_to:f.get('tax_preparer'),reviewer_id:f.get('tax_reviewer'),obligations:f.getAll('tax_obligations').slice().sort(),enabled:f.has('tax_enabled'),catchup_enabled:catchupOn,catchup_starts_on:catchupOn&&catchupMonth?`${catchupMonth}-01`:null,catchup_ends_on:catchupOn?monthEndDate(previousReportingMonthStart(f.get('tax_start')||schedule?.starts_on||start).slice(0,7)):null};
  const savedScheduleValues=schedule?{frequency:schedule.frequency,starts_on:schedule.starts_on?.slice(0,10),ends_on:schedule.ends_on?.slice(0,10),assigned_to:schedule.assigned_to,reviewer_id:schedule.reviewer_id,obligations:(schedule.obligations||[]).slice().sort(),enabled:schedule.enabled!==false,catchup_enabled:!!schedule.catchup_starts_on,catchup_starts_on:schedule.catchup_starts_on?.slice(0,10)||null,catchup_ends_on:schedule.catchup_ends_on?.slice(0,10)||null}:null;
  const updateExistingSchedule=!!existing&&JSON.stringify(scheduleValues)!==JSON.stringify(savedScheduleValues);
  const scheduleNeedsSave=createProject||updateExistingSchedule;
  if(f.has('tax_selected')&&!currentOpeningReady&&!existing)taxDraftToSave={firm_id:f.get('tax_firm'),...scheduleValues};else if(storedTaxDraft&&!f.has('tax_selected'))removeTaxDraft=true;
  if(scheduleNeedsSave&&!currentOpeningReady)throw Error('Complete the client identity and financial year, and choose a handling firm before saving project work.');
  if(scheduleNeedsSave&&!schedulePreviewed)throw Error('Preview tasks again before creating or changing this schedule.');
  if(scheduleNeedsSave&&Number(latestSchedulePreview?.due_now||0)>12&&!f.has('confirm_task_backlog'))throw Error('The plan has more than 12 recurring tasks with release dates already passed. Review and confirm the task count, or change the recurring start and preview again.');
  const tax_setup=scheduleNeedsSave?{project_id:existing?.project_id,revision:existing?.revision,firm_id:firmId,...scheduleValues,require_schedule_preview:true,schedule_previewed:schedulePreviewed,confirm_task_backlog:f.has('confirm_task_backlog')}:undefined;
  return request({...Object.fromEntries(f),action:'client_save',client_id:c.client_id,revision:c.revision,firm_ids:f.getAll('firm_ids'),tax_setup});
 },result=>{if(result?.tax_project_id){if(taxDraftKey)sessionStorage.removeItem(taxDraftKey);notice(result.tax_project_status==='Active'?`Active project saved. ${Number(result.tax_generated||0)} due task(s) generated; later tasks follow their scheduled release dates.`:'Draft project saved. No tasks were released. Create the client year, then upload, map and import the opening TB. An independent Manager or Partner reviews the mappings and journal together and posts once before reports or task release.');}else if(result?.client_id&&taxDraftToSave){try{sessionStorage.setItem(`pcl-client-tax-draft:${result.client_id}`,JSON.stringify(taxDraftToSave));notice('Client profile saved. Choose the handling firm to create the Draft project and client year. Upload, map and import the opening TB there, then have an independent reviewer post it.');}catch{notice('Client profile saved. Complete client setup, then re-enter the task settings.');}}else if(result?.client_id&&removeTaxDraft){sessionStorage.removeItem(taxDraftKey);notice('Client details saved. The unsaved task schedule was cleared.');}else if(result?.client_id){const savedClient=data.clients.find(x=>x.client_id===result.client_id),identityReady=!!savedClient?.legal_entity_type&&String(savedClient.entity_evidence||'').trim().length>=10&&!!savedClient.year_end_month&&!!savedClient.year_end_day,staged=data.documents.find(d=>d.client_id===result.client_id&&d.import_purpose==='Opening TB'&&!d.archived_at&&!d.deleted_at);if(!identityReady)notice('Client details saved. Complete the legal entity, supporting source and financial year-end before continuing.');else if(staged)notice(`Client details saved. The opening TB is staged under ${firmName(staged.handling_firm_id)||'the selected firm'}. Create the Draft project and client year, then import and map it in one sitting.`);else notice('Client details saved. Create the Draft project and client year, then upload, map and import the opening TB. No reports or tasks are released until the opening balance and engagement checks are complete.');}},{draft:{kind:'client_edit',key:c.client_id?`client:${c.client_id}`:'client:new',title:`Client set-up form · ${c.company_name||'new client'}`,client_id:c.client_id||undefined,meta:{client_id:c.client_id||''},aside:()=>{const o={};try{if(taxDraftKey&&sessionStorage.getItem(taxDraftKey))o[taxDraftKey]=sessionStorage.getItem(taxDraftKey);}catch{/* not kept */}return o;}}});
 const f=$('#editForm'),e=n=>f.elements.namedItem(n);function people(){const candidates=data.candidates.filter(x=>x.firm_id===e('tax_firm').value),preparer=schedule?.assigned_to||data.me.staff_id,reviewers=candidates.filter(x=>['PARTNER','MANAGER','SUPERVISOR'].includes(x.category_code)),reviewer=schedule?.reviewer_id&&schedule.reviewer_id!==preparer?schedule.reviewer_id:reviewers.find(x=>x.staff_id!==preparer)?.staff_id||'';const assistants=candidates.filter(x=>x.category_code==='ASSISTANT');e('tax_preparer').innerHTML=options(assistants.map(x=>[x.staff_id,x.full_name]),assistants.some(x=>x.staff_id===preparer)?preparer:'','Select an Assistant…');e('tax_reviewer').innerHTML=options(reviewers.map(x=>[x.staff_id,x.full_name]),reviewer);}
 function updateSaveLabel(){const button=f.querySelector('button[type="submit"]');if(!button)return;button.textContent=!c.client_id?'Save client profile':!currentOpeningReady?'Save client details':!existing&&e('tax_selected').checked?'Create project and tasks':'Save client changes';}
 function syncCatchup(){const enabled=!catchupTaskReleased&&e('tax_catchup_enabled').checked,startMonth=e('tax_catchup_start_month'),range=$('#clientTaxCatchupRange'),prior=previousReportingMonthStart(e('tax_start').value||start);range.hidden=!enabled;startMonth.disabled=!enabled||catchupTaskReleased;startMonth.required=enabled;startMonth.max=prior?.slice(0,7)||'';if(startMonth.value&&startMonth.max&&startMonth.value>startMonth.max)startMonth.value='';$('#clientTaxCatchupEnd').textContent=enabled&&prior?`This one upload task will cover the selected first missing month through ${shortDate(monthEndDate(prior.slice(0,7)))}. It will not merge the monthly reports.`:'';}
 function toggle(){const enabled=e('tax_selected').checked;$('#clientTaxSetup').hidden=!enabled;for(const n of ['tax_firm','tax_frequency','tax_start','tax_end','tax_preparer','tax_reviewer'])e(n).required=enabled&&(currentOpeningReady||!!existing);$('#previewClientSchedule').disabled=!c.client_id||!currentOpeningReady;updateSaveLabel();}
 const updateReadiness=()=>{currentOpeningReady=identityReady&&projectSetupReadyFor(e('tax_firm').value);$('#clientTaxSteps').innerHTML=setupGuide(e('tax_firm').value);toggle();};
 e('tax_selected').onchange=toggle;if(existing){e('tax_firm').disabled=true;e('tax_selected').disabled=true;}people();updateReadiness();
 const resetSchedulePreview=message=>{schedulePreviewed=false;latestSchedulePreview=null;$('#clientSchedulePreview').textContent=message;};
 const scheduleFields=['tax_firm','tax_frequency','tax_start','tax_end','tax_preparer','tax_reviewer','tax_enabled','tax_catchup_enabled','tax_catchup_start_month'];for(const name of scheduleFields)e(name).addEventListener('change',()=>{if(name==='tax_catchup_enabled'||name==='tax_catchup_start_month')syncCatchup();resetSchedulePreview('Schedule changed. Preview the plan again before saving.');});e('tax_firm').addEventListener('change',()=>{people();updateReadiness();});e('tax_start').addEventListener('change',()=>{syncCatchup();updateReadiness();const selected=[...f.querySelectorAll('[name="tax_obligations"]:checked')].map(x=>x.value),profileForDate=verifiedClientTaxProfile(data,c.client_id,e('tax_start').value);$('#clientScheduleServices').innerHTML=scheduleChecks('tax_obligations',selected,profileForDate,esc);});$('#clientScheduleServices').addEventListener('change',event=>{if(event.target.name!=='tax_obligations')return;resetSchedulePreview('Work selection changed. Preview the plan again before saving.');});syncCatchup();
 $('#previewClientSchedule').onclick=async event=>{const button=event.currentTarget,status=$('#clientSchedulePreview');button.disabled=true;status.textContent='Preparing plan preview…';try{const catchupOn=catchupTaskReleased?!!schedule?.catchup_starts_on:e('tax_catchup_enabled').checked,month=catchupTaskReleased?schedule?.catchup_starts_on?.slice(0,7)||'':e('tax_catchup_start_month').value,previous=previousReportingMonthStart(e('tax_start').value);const preview=await request({action:'schedule_config_preview',project_id:existing?.project_id,client_id:c.client_id,firm_id:e('tax_firm').value,frequency:e('tax_frequency').value,starts_on:e('tax_start').value||schedule?.starts_on?.slice(0,10),ends_on:e('tax_end').value||end,assigned_to:e('tax_preparer').value||schedule?.assigned_to,reviewer_id:e('tax_reviewer').value||schedule?.reviewer_id,obligations:[...f.querySelectorAll('[name="tax_obligations"]:checked')].map(x=>x.value),enabled:e('tax_enabled').checked,catchup_enabled:catchupOn,catchup_starts_on:catchupOn&&month?`${month}-01`:null,catchup_ends_on:catchupOn&&previous?monthEndDate(previous.slice(0,7)):null});latestSchedulePreview=preview;schedulePreviewed=true;const catchup=preview.catchup_task?`<p><b>1 catch-up upload task:</b> ${shortDate(preview.catchup_task.starts_on)}–${shortDate(preview.catchup_task.ends_on)}.</p>`:'<p>No earlier periods selected for catch-up.</p>',backlog=preview.due_now>12?`<p class="info">${preview.due_now} recurring tasks have release dates already passed. Review this count before saving.</p><label class="full"><input type="checkbox" name="confirm_task_backlog"> I reviewed and confirm this recurring task count</label>`:'',fye=preview.financial_year_end?`Quarterly and annual tasks follow the saved client financial year ending ${String(preview.financial_year_end.day).padStart(2,'0')}/${String(preview.financial_year_end.month).padStart(2,'0')}.`:'Quarterly and annual tasks follow the saved client financial year.';status.innerHTML=`<p><b>Preview ready — not saved.</b> ${catchup}Recurring work starts ${shortDate(e('tax_start').value||schedule?.starts_on||start)}: ${preview.due_now} task(s) are due to release and ${preview.upcoming} are later (${preview.total} recurring task(s)). The preview creates no tasks. ${fye} Weekly periods run Monday–Sunday.</p>${pendingTaxMonthsHtml(preview.pending_tax_months,esc)}${backlog}${preview.breakdown?.length?`<details class="section-space"><summary>View recurring task breakdown</summary><ul>${preview.breakdown.map(x=>`<li>${esc(x.task_name)}: ${x.due_now} due to release · ${x.upcoming} later · ${x.total} total</li>`).join('')}</ul></details>`:''}`;}catch(error){status.textContent=error.message;schedulePreviewed=false;latestSchedulePreview=null;}finally{button.disabled=!c.client_id||!currentOpeningReady;}};

}
function editStaff(s={}){const choices=Object.entries(roles).filter(([k])=>data.me.category_code==='PARTNER'||(data.me.category_code==='ADMIN'?['SUPERVISOR','ASSISTANT','INTERN'].includes(k):!['PARTNER','MANAGER','ADMIN'].includes(k)));modal(s.staff_id?'Edit staff profile and ERP role':'Add staff member and assign ERP role',form(field('staff_identifier','Staff ID *',s.staff_identifier,'text',s.staff_id?'readonly':'required maxlength="80"')+field('login_id','Login ID *',s.login_id,'text',s.staff_id?'readonly':'required pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,79}"')+field('full_name','Full name *',s.full_name,'text','required maxlength="160"')+select('category_code','ERP role *',choices,s.category_code||'ASSISTANT')+'<p class="info full">One person has one ERP role. You can assign any number of staff to the same role. Managers can assign team roles to their direct reports; only a Partner can assign Manager or Partner roles.</p>'+(s.staff_id&&s.category_code==='ASSISTANT'?'<p class="info full">If you change this role, the work this person already holds stays with them until they finish it or it is handed over.</p>':'')+select('employment_type','Employment type *',['Permanent','Contract','Internship','Consultant'],s.employment_type||'Contract')+select('billing_status','Billing status',['Billable','Partially billable','Non-billable'],s.billing_status||'Billable')+select('branch_location','Branch',branches,s.branch_location)+field('contract_start_date','Contract start',s.contract_start_date?.slice(0,10),'date')+field('contract_end_date','Contract end (required for Contract / Intern)',s.contract_end_date?.slice(0,10),'date')+firmChecks(data.staff_firms.filter(l=>l.staff_id===s.staff_id).map(l=>l.firm_id))+mlroBlock(s)),f=>request({...Object.fromEntries(f),action:'staff_save',staff_id:s.staff_id,revision:s.revision,firm_ids:f.getAll('firm_ids'),mlro_appoint:f.get('mlro_appoint')==='on'}),r=>{const line=heldAfterSave(r?.held_work);if(line)notice(line);});}
// MLRO designation on the staff screen: an Engagement Partner appoints a Manager or Supervisor, with a reason and an end date. It is recorded as an additional right.
function mlroBlock(s){if(data.me.category_code!=='PARTNER')return '';if(!s.staff_id||s.access_status!=='Active')return '<p class="info full">MLRO appointment: save the staff member and activate their login first, then edit the profile to appoint them as MLRO (Manager or Supervisor).</p>';if(!['MANAGER','SUPERVISOR'].includes(s.category_code))return '';return '<fieldset class="full"><legend>MLRO designation</legend><label class="check"><input type="checkbox" name="mlro_appoint"> Appoint as MLRO (money laundering reporting officer)</label>'+field('mlro_reason','Reason for the appointment (if appointing)','','text','maxlength="1000"')+field('mlro_expires_on','MLRO appointment ends (up to one year)','','date','')+'<p class="info">An MLRO checks and updates the AML work and decides client acceptance, but never on a profile they prepared themselves. To withdraw it, use Additional rights.</p></fieldset>';}
const RIGHT_LABELS={FINANCE:'Finance (client advances, invoices and payments)',APPROVE_TAX_RULES:'Tax Lead (every Manager and Partner may approve tax rules by default; this right is an extra grant for others)',HR:'HR',MLRO:'MLRO',SYSTEM_ADMIN:'System administrator'};
async function additionalRights(){
 const o=await request({action:'staff_rights_read'}),rows=o.staff.filter(s=>s.grants.length).flatMap(s=>s.grants.map(g=>`<tr><td>${esc(s.full_name)}<small>${esc(s.staff_identifier)}</small></td><td>${esc(RIGHT_LABELS[g.capability]||g.capability)}</td><td class="preserve-lines">${esc(g.reason||'Set before reasons were recorded')}<small>Granted by ${esc(g.granted_by_name||'earlier set-up')} on ${esc(shortDate(g.granted_at))}</small></td><td>${g.expires_on?esc(shortDate(g.expires_on)):'No end date'}${g.expired?' <span class="badge warn">Ended</span>':''}</td><td><button class="danger" data-right-revoke="${esc(g.grant_id)}">Withdraw</button></td></tr>`)).join('');
 const hist=(o.history||[]).slice(0,15).map(h=>`<tr><td>${esc(shortDate(h.at))}</td><td>${esc(h.event)}</td><td>${esc(h.staff_name)}</td><td>${esc(RIGHT_LABELS[h.capability]||h.capability)}</td><td>${esc(h.by||'')}</td><td class="preserve-lines">${esc(h.reason||'')}</td></tr>`).join('');
 modal('Additional rights',`<p class="info">An additional right adds to a person’s role for a set time. Only an Engagement Partner can grant or withdraw it. Each right needs a reason and an end date, stops by itself on that date, and is recorded in the audit log. It never lets a person approve their own work. Engagement Partners already hold every right.</p><div class="actions"><button class="primary" data-right-grant>+ Grant a right</button></div>${rows?`<div class="scroll"><table><thead><tr><th>Staff</th><th>Right</th><th>Reason</th><th>Ends</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p class="muted">No additional rights have been granted.</p>'}<p class="muted">HR and System administrator are reserved. No screen uses them yet, so they cannot be granted. The MLRO can be appointed from the Manager or Supervisor rank.</p>${hist?`<h3>Recent changes</h3><div class="scroll"><table><thead><tr><th>Date</th><th>Change</th><th>Staff</th><th>Right</th><th>By</th><th>Reason</th></tr></thead><tbody>${hist}</tbody></table></div>`:''}`);
 $('#editorBody')._rights=o;
}
function grantRightForm(){
 const o=$('#editorBody')._rights;if(!o)return;const t=today(),max=new Date(Date.parse(t)+364*864e5).toISOString().slice(0,10);
 const people=o.staff.filter(s=>s.access_status==='Active'&&!['PARTNER','ADMIN'].includes(s.category_code)&&s.staff_id!==data.me.staff_id).map(s=>[s.staff_id,`${s.full_name} · ${s.staff_identifier}`]);
 modal('Grant an additional right',form(select('staff_id','Staff member *',people)+select('capability','Right *',o.grantable.map(g=>[g.code,`${g.label}: ${g.effect}`]),'FINANCE','Choose…')+field('expires_on','Ends on *',t,'date',`required min="${t}" max="${max}"`)+`<label class="full">Reason *<textarea name="reason" required minlength="10" maxlength="1000" placeholder="For example: covers client advances while the Manager is on leave"></textarea></label><p class="muted full">The right stops by itself at the end of the date you choose (up to one year). You can withdraw it earlier.</p>`,'Grant right'),f=>request({action:'staff_right_grant',staff_id:f.get('staff_id'),capability:f.get('capability'),expires_on:f.get('expires_on'),reason:f.get('reason')}),async()=>{await additionalRights();},{refreshWorkspace:false,successMessage:'The right was granted.'});
}
function revokeRightForm(grantId){
 modal('Withdraw an additional right',form(`<label class="full">Reason for withdrawing *<textarea name="reason" required minlength="3" maxlength="1000"></textarea></label>`,'Withdraw right'),f=>request({action:'staff_right_revoke',grant_id:grantId,reason:f.get('reason')}),async()=>{await additionalRights();},{refreshWorkspace:false,successMessage:'The right was withdrawn.'});
}
async function editStaffAccess(staffId){
 const access=await request({action:'staff_access_read',staff_id:staffId}),selected=new Set(access.allowed_areas),defaults=new Set(access.default_areas),offRights=new Set(access.restricted_rights||[]),roleRights=new Set([...(access.default_rights||[]),...(access.default_action_rights||[])]);
 const actionAreas=right=>right.code.startsWith('journal.')&&defaults.has('billing_wip')?'billing_wip':right.area;
 const actionBlock=(items,area)=>{
  const group=items[0].group;
  return `<fieldset class="access-actions" data-in-area="${area.code}"><legend>${esc(group)}</legend>${items.map(r=>{
   const enabled=roleRights.has(r.code);
   return `<label${enabled?'':' class="muted"'}><input type="checkbox" ${enabled?`name="allowed_rights" value="${r.code}"${offRights.has(r.code)?'':' checked'}`:'disabled'}> ${esc(r.label)}${enabled?'':r.code.endsWith('.review')?' · Reserved for Supervisors, Managers and Partners':' · Not part of this role'}</label>`;
  }).join('')}${items[0].area!==area.code?'<p class="muted">Journal access is scoped by Projects &amp; tasks and its assignments.</p>':''}</fieldset>`;
 };

 const areaBlock=area=>{
  const inRole=defaults.has(area.code),rights=STAFF_RIGHTS.filter(r=>r.area===area.code);
  const head=inRole?`<label><input type="checkbox" name="allowed_areas" value="${area.code}"${selected.has(area.code)?' checked':''} data-area="${area.code}"> <b>${esc(area.label)}</b></label>`:`<label class="muted"><input type="checkbox" disabled> <b>${esc(area.label)}</b> · Not included in this role</label>`;
  const actions=ACTION_RIGHTS.filter(r=>actionAreas(r)===area.code);
  const granular=[...new Set(actions.map(r=>r.group))].map(g=>actionBlock(actions.filter(r=>r.group===g),area)).join('');
  const groups=[...new Set(rights.map(r=>r.group))].map(g=>{
   const items=rights.filter(r=>r.group===g);
   return `<div class="rightGroup" data-group="${esc(g)}"><p class="muted"><b>${esc(g)}</b>${inRole?` · <button type="button" class="link" data-all="${area.code}|${esc(g)}|1">Tick all</button> · <button type="button" class="link" data-all="${area.code}|${esc(g)}|0">Untick all</button>`:''}</p>${items.map(r=>roleRights.has(r.code)&&inRole?`<label><input type="checkbox" name="allowed_rights" value="${r.code}" data-in-area="${area.code}"${offRights.has(r.code)?'':' checked'}> ${esc(r.label)}</label>`:`<label class="muted"><input type="checkbox" disabled> ${esc(r.label)} · Not part of this role</label>`).join('')}</div>`;
  }).join('');
  return `<fieldset class="full areaBlock">${head}<details><summary>Actions in ${esc(area.label)}</summary><div class="rightsList">${granular}${groups?`<details><summary>Existing function controls</summary>${groups}</details>`:''}</div></details></fieldset>`;
 };
 modal(`Edit access · ${esc(access.staff.full_name)}`,form(`<p class="info full">Expand an area to see its actions. View is required for the other actions in that section. You can restore access the role already includes.</p>${categoryProfileBlock(access.staff.category_code,esc)}${STAFF_ACCESS_AREAS.map(areaBlock).join('')}<p class="muted full">Untick an action to switch it off for this staff member. The checker and approver chain, firm and project assignment, and existing independent-review rules still apply. Restrictions stay active until an authorised Manager or Partner restores access. Money-handling rights are given under Additional rights. Changes are enforced by the server and recorded in the audit log. The area and existing function controls also apply.</p><label class="full">Reason for change<textarea name="reason" minlength="3" maxlength="1000" placeholder="Required when changing access; for example, remove KYC verification after a role change"></textarea></label>`,'Save access'),f=>request({action:'staff_access_save',staff_id:staffId,revision:access.staff.revision,...(access.access_stamp?{rights_version:2,access_stamp:access.access_stamp}:{}),allowed_areas:f.getAll('allowed_areas'),allowed_rights:f.getAll('allowed_rights'),reason:f.get('reason')}),async result=>{await load();notice(result.changed?'Staff access updated. The change is active now.':'No access changes were needed.');});
 const formEl=$('#editForm');
 formEl.addEventListener('click',e=>{const b=e.target.closest('button[data-all]');if(!b)return;const [area,group,on]=b.dataset.all.split('|');formEl.querySelectorAll(`.rightGroup[data-group="${CSS.escape(group)}"] input[name="allowed_rights"][data-in-area="${area}"]`).forEach(c=>{c.checked=on==='1';});});
}
async function editTask(t){
 if(Array.isArray(data?.workspace_modules)&&!data.workspace_modules.includes('work_history')){
  const who=data.me.staff_id;
  try{await load({workspaceModules:['work_history']});if(data?.me.staff_id!==who)return;t=data.tasks.find(x=>x.task_id===t.task_id);if(!t||!data.workspace_modules?.includes('work_history'))throw Error('Task details did not load.');}
  catch(error){notice(error.message,true);return;}
 }
 modal('Update assigned task',form(`<div class="full"><h3>${esc(t.task_name)}</h3><p>${esc(t.description||'')}</p>${data.task_events.filter(e=>e.task_id===t.task_id).slice(0,10).map(e=>`<small>${shortDate(e.created_at)} · ${esc(e.event_type)}: ${esc(e.reason)}</small>`).join('')}</div>`+select('status','Task status',data.me.category_code==='INTERN'?states.filter(x=>!['Completed','Cancelled'].includes(x)&&(t.status!=='In Review'||x==='In Review')):states,t.status)+(data.me.category_code==='INTERN'?'<p class="info full">Submit work for independent review. You cannot close or file this task.</p>':field('filing_date','Actual filing date (required for filing tasks)',t.filing_date?.slice(0,10)||'','date',`max="${today()}"`))+`<label class="full">Work note / reason (required for Blocked, Waiting on client, Paused and Cancelled)<textarea name="blocked_reason" maxlength="1000">${esc(t.blocked_reason||'')}</textarea></label>`),f=>request({...Object.fromEntries(f),action:'task_status',task_id:t.task_id,revision:t.revision}));}
function addProject(){modal('Create draft project',form(field('project_name','Project name *','','text','required maxlength="200"')+select('client_id','Client *',data.clients.map(c=>[c.client_id,c.company_name]))+select('firm_id','Handling firm *',data.firms.map(f=>[f.firm_id,f.firm_code]))+select('service_code','Service *',data.services.map(s=>[s.service_code,s.service_name]))+select('staff_id','Initial team member',data.staff.map(s=>[s.staff_id,s.full_name]),data.me.staff_id)+`<p class="info full">This creates a draft project for the pilot. Activation requires verified onboarding and engagement approval.</p>`),f=>request({...Object.fromEntries(f),action:'project_save'}));}
function addTask(){modal('Assign task',form(field('task_name','Task name *','','text','required maxlength="200"')+select('project_id','Project *',data.projects.map(p=>[p.project_id,p.project_name]))+select('assigned_to','Assign to an Assistant *',data.staff.filter(s=>s.category_code==='ASSISTANT'&&s.access_status!=='Inactive').map(s=>[s.staff_id,s.full_name]),'','Select an Assistant…')+`<label>Task type *<select name="task_type_id" required><option value="">Loading…</option></select></label>`+field('due_date','Due date (5:00 PM EAT)','','date','required')+`<label class="full">Instructions<textarea name="description" maxlength="2000"></textarea></label>`),f=>request({...Object.fromEntries(f),action:'task_create'}));request({action:'task_types_list'}).then(r=>{const el=document.querySelector('#editForm select[name="task_type_id"]'),types=(r.types||[]).filter(t=>(t.kind||'Task type')==='Task type'&&t.active!==false);if(!el)return;el.innerHTML=types.length?'<option value="">Choose the task type…</option>'+types.map(t=>`<option value="${esc(t.standard_id)}">${esc(t.label)}</option>`).join(''):'<option value="">No task types yet</option>';el.required=types.length>0;}).catch(()=>{});const sel=document.querySelector('#editForm select[name="assigned_to"]');if(sel){sel.required=true;const save=document.querySelector('#editForm button[type="submit"]');const sync=()=>{if(save)save.disabled=!sel.value;};sel.addEventListener('change',sync);sync();}}
function upload(preset={}){
 const isScoped=!!preset.scope;
 const scopedData=isScoped?{...data,projects:data.projects.filter(p=>workspaceRecordMatches(p,preset.scope,data)),
  firms:data.firms.filter(f=>!preset.project_id||f.firm_id===preset.firm_id)}:data;
 const isOpeningTB=!!preset.openingTB;
 const transactionSource=preset.excelOnly&&!isOpeningTB;
 const importType=transactionSource?select('transaction_type','Import type *',[['Auto','Identify from the file'],'Purchases','Sales','Payroll','Bank'],preset.dataset||'Auto'):'';
 const transactionHelp='<p class="info full">Use a source export downloaded from KRA/iTax or a firm upload template. Choose the client and project, preview the source and review any exceptions. The source file is retained with the batch. An iTax VAT ZIP is deleted within 12 hours: its lines are saved as one Excel file for the client. No separate evidence file is required to send it for review.</p>';
 const cats=isLeader()?['Permanent File','Signed Engagement Letters','Current Year Audit','Tax Returns','Working Papers','PBC Documents','BRS Receipts','Final Reports','Correspondence','KRA Notices','Import Sources']:data.me.category_code==='SUPERVISOR'?['Current Year Audit','Tax Returns','Working Papers','PBC Documents','Correspondence','KRA Notices','Import Sources']:['Working Papers','Import Sources'];
 const help=isOpeningTB?`<p class="info full">Client-level Import Source for the six-column opening TB template. Choose the ERP routing code and TB item code per source account. This is source data, not evidence and not a posted journal. After the project financial year is created, import it to prepare an opening draft for independent review.</p>`:`<p class="muted full">Import Sources provide data for client ledgers; they are not completed working papers. The original source stays private for traceability. Permanent-file documents, engagement letters, BRS receipts and final reports lock automatically.</p>`;
 modal(isOpeningTB?'Stage opening TB before project':transactionSource?'Import transactions':'Upload private document',form(select('client_id','Client *',data.clients.filter(c=>!isScoped||c.client_id===preset.client_id).map(c=>[c.client_id,c.company_name]))+select('firm_id','Handling firm *',[])+select('project_id',isLeader()&&!preset.excelOnly?'Project (optional)':'Project *',[])+select('task_id',data.me.category_code==='ASSISTANT'?'Assigned task *':'Task (optional)',[])+`<p id="uploadScopeHint" class="info full" role="status"></p>`+(transactionSource?'<input type="hidden" name="category" value="Import Sources">':select('category','Folder / purpose *',cats,isOpeningTB?'Import Sources':'Working Papers'))+`<input type="hidden" name="import_purpose" value="${isOpeningTB?'Opening TB':'General'}">`+importType+field('file','Source file *','','file',`required accept="${isOpeningTB||preset.excelOnly?'.xlsx':'.csv,.xlsx,.zip,.pdf,.png,.jpg,.jpeg'}"`)+(transactionSource?transactionHelp:help),transactionSource?'Upload and preview':'Upload'),async f=>{const transactionType=f.get('transaction_type');f.delete('transaction_type');if(transactionSource)f.set('category','Import Sources');if(isOpeningTB){f.set('client_id',preset.client_id||f.get('client_id'));if(preset.firm_id)f.set('firm_id',preset.firm_id);f.delete('project_id');f.delete('task_id');f.set('category','Import Sources');f.set('import_purpose','Opening TB');}else if(preset.task_id)for(const [key,value] of Object.entries({client_id:preset.client_id,firm_id:preset.firm_id,project_id:preset.project_id,task_id:preset.task_id,category:preset.excelOnly?'Import Sources':preset.category||'Working Papers'}))f.set(key,value);const result=await request(f,{file:true});return {...result,transactionType};},isOpeningTB?r=>notice('Opening TB staged as a client Import Source. It is not evidence and no journal has been posted.'):preset.excelOnly?async r=>{await v6.importWorkbook(r.document_id,{selected_dataset:r.transactionType==='Auto'?null:r.transactionType,default_dataset:preset.dataset,default_start:preset.period_start,default_end:preset.period_end});if(r.picked)notice(r.picked.message);}:r=>{if(r?.picked)notice(r.picked.message);});
 const formEl=$('#editForm'),controls=Object.fromEntries(['client_id','firm_id','project_id','task_id'].map(name=>[name,formEl.elements.namedItem(name)]));
 controls.client_id.required=true;controls.firm_id.required=true;
 controls.project_id.required=!isLeader()||preset.excelOnly&&!isOpeningTB;controls.task_id.required=data.me.category_code==='ASSISTANT';
 if(isOpeningTB){controls.project_id.closest('label').hidden=true;controls.task_id.closest('label').hidden=true;controls.project_id.disabled=true;controls.task_id.disabled=true;}
 function refresh(changed){
  if(changed==='client_id')controls.firm_id.value='';
  if(['client_id','firm_id'].includes(changed))controls.project_id.value='';
  if(['client_id','firm_id','project_id'].includes(changed))controls.task_id.value='';
  let selection=Object.fromEntries(Object.entries(controls).map(([name,el])=>[name,el.value]));
  let choices=uploadChoices(scopedData,selection);
  const selectedFirm=choices.firms.some(f=>f.firm_id===selection.firm_id)?selection.firm_id:choices.firms.length===1?choices.firms[0].firm_id:'';
  controls.firm_id.innerHTML=options(choices.firms.map(f=>[f.firm_id,f.firm_code]),selectedFirm,'Choose handling firm…');
  selection.firm_id=controls.firm_id.value;choices=uploadChoices(scopedData,selection);
  controls.project_id.innerHTML=options(choices.projects.map(p=>[p.project_id,p.project_name]),preset.scope?.kind==='project'?preset.project_id:selection.project_id,isLeader()&&preset.scope?.kind!=='project'?'Client-level document (no project)':'Choose project…');
  selection.project_id=controls.project_id.value;choices=uploadChoices(scopedData,selection);
  controls.task_id.innerHTML=options(choices.tasks.map(t=>[t.task_id,t.task_name]),selection.task_id,data.me.category_code==='ASSISTANT'?'Choose assigned task…':'No task link');
  controls.firm_id.disabled=!selection.client_id||!choices.firms.length;
  if(!isOpeningTB)controls.project_id.disabled=!selection.firm_id||!choices.projects.length;
  if(!isOpeningTB)controls.task_id.disabled=!selection.project_id||!choices.tasks.length;
  const ready=!!selection.client_id&&!!selection.firm_id&&(isLeader()&&(isOpeningTB||!preset.excelOnly)||!!selection.project_id)&&(data.me.category_code!=='ASSISTANT'||isOpeningTB||!!controls.task_id.value);
  formEl.querySelector('button[type=submit]').disabled=!ready;
  $('#uploadScopeHint').textContent=isOpeningTB?'Choose the client and authorised handling firm. This source is staged at client level before the first project or task.':!selection.client_id?'Start by choosing the client. Only that client’s firms, projects and tasks will appear.':!choices.firms.length?'This client has no authorised handling firm. Ask your Manager to update the client profile.':!selection.firm_id?'Choose the firm handling this document.':!choices.projects.length?(isLeader()?'No open project exists for this client and firm yet. You can save a client-level document now, or create the correct project first.':'No assigned open project is available. Ask your Manager to create or assign the correct project.'):data.me.category_code==='ASSISTANT'&&!choices.tasks.length&&selection.project_id?'No tasks are assigned to you in this project. Ask your Manager to assign the task.':'Check the client, firm and optional project/task link before uploading.';
 }
 for(const [name,el] of Object.entries(controls))el.onchange=()=>refresh(name);
 refresh();
 if(preset.client_id){controls.client_id.value=preset.client_id;refresh('client_id');if(preset.firm_id){controls.firm_id.value=preset.firm_id;refresh('firm_id');}if(preset.project_id){controls.project_id.value=preset.project_id;refresh('project_id');}if(preset.task_id){controls.task_id.value=preset.task_id;refresh('task_id');}if(preset.category)formEl.elements.category.value=preset.category;}
 if(preset.excelOnly)formEl.elements.file.accept='.csv,.xlsx,.zip';
 if(preset.task_id){for(const el of Object.values(controls))el.disabled=true;formEl.elements.category.disabled=true;$('#uploadScopeHint').textContent='Client, firm, project and task are linked to this workspace. '+(preset.excelOnly?'Choose CSV, Excel or ZIP. Source review opens after upload.':'Upload supporting PDF or other permitted evidence.');}
}
async function chooseManagerPasswordReset(){
 const {targets}=await request({action:'manager_password_reset_targets'});
 const title='Reset a manager’s password';
 if(!targets.length){
  modal(title,'<p>No other manager with an existing account is available in your authorised firms. Ask an Engagement Partner for help.</p>');
  return;
 }
 modal(title,`<label>Manager<select id="managerResetTarget">${options(targets.map(m=>[m.staff_id,m.full_name]),'','Choose a manager…')}</select></label><div class="actions"><button type="button" id="continueManagerReset" class="primary" disabled>Continue</button></div>`);
 const target=$('#managerResetTarget'),next=$('#continueManagerReset');
 target.onchange=()=>{next.disabled=!target.value;};
 next.onclick=()=>{
  const manager=targets.find(m=>m.staff_id===target.value);
  if(manager)void credentials(manager.staff_id,manager);
 };
}
async function credentials(id,manager=null){
 const s=manager||data.staff.find(x=>x.staff_id===id);
 if(!s)return;
 const reset=manager||s.access_status==='Active';
 modal(reset?'Reset password':'Generate private login link',`<p>Generate a private ${reset?'password reset':'setup'} link for <b>${esc(s.full_name)}</b>${s.login_id?' ('+esc(s.login_id)+')':''}?</p><p class="info">The link lasts 24 hours. Generating it signs this staff member out and invalidates earlier links. Share the new link privately so they can set their own password.</p><button id="confirmLink" class="primary">Confirm & generate link</button>`);
 $('#confirmLink').onclick=async e=>{e.target.disabled=true;try{
  const r=await request({action:'account_link',staff_id:id}),expires=setupExpiryText(r.expires_at);
  $('#editorBody').innerHTML=`<p><b>Login ID:</b> ${esc(r.login_id)}</p><p><b>Valid until:</b> ${esc(expires)} (24 hours from generation)</p><label>Newest private setup link<textarea class="setup-link" id="privateLink" readonly>${esc(r.setup_url)}</textarea></label><button id="copyLink" class="primary">Copy login ID & newest link</button><p class="muted">Use once to save a password. Opening the link does not use it. Earlier links will not work, and this link will not be shown again after you close this dialog.</p>`;
  $('#copyLink').onclick=async()=>{try{await navigator.clipboard.writeText('Login ID: '+r.login_id+'\nSetup link: '+r.setup_url+'\nValid until: '+expires+'\nUse this newest link once to save your password.');$('#editorNotice').textContent='Copied with the expiry time. Share privately with this staff member.';}catch{$('#privateLink').select();$('#editorNotice').textContent='Select and copy the link above.';}};await load();
 }catch(err){$('#editorNotice').textContent=err.message;e.target.disabled=false;}};
}
async function closeEditorNow(){
 if(editorBack){
  try{await editorBack();}catch(error){$('#editorNotice').textContent=error.message;}
  return;
 }
 $('#editor').close();
 $('#editorBody').replaceChildren();
}
// Leaving a form that holds changes asks first, unless those changes are already saved as a draft.
$('#closeEditor').onclick=async()=>{
 if(editorPending)return;
 if(editorEdited&&drafts&&!(await drafts.confirmLeave()))return;
 await closeEditorNow();
};
$('#editor').addEventListener('cancel',event=>{
 if(!editorPending&&!editorEdited&&!editorBack)return;
 event.preventDefault();
 if(editorPending)return;
 void (async()=>{if(!editorEdited||!drafts||await drafts.confirmLeave())await closeEditorNow();})();
});
// Closing the tab or leaving the page with an unsaved form open triggers the browser's own warning.
globalThis.addEventListener?.('beforeunload',event=>{
 if(!editorPending&&!savingWorkspaceForms.size&&!inlineWorkspaceFormChanged()&&(!$('#editor').open||!editorEdited||drafts?.current()?.saved()))return;
 event.preventDefault();event.returnValue='';
});
// Native close events are queued. A replacement workspace may already be open.
$('#editor').addEventListener('close',()=>{
 if($('#editor').open)return;
 drafts?.detach();
 editorSaveObserver?.disconnect();
 editorBack=null;
 editorEdited=false;
 $('#editorBody').replaceChildren();
});
bindItemViews({storage:globalThis.localStorage,getView:()=>view,render});
document.addEventListener('click',e=>{if(e.target.closest('#openTimingLog,[data-timing-log]'))void toolPages.open('timing').then(here=>{if(here)openTimingLog();});});
document.addEventListener('toggle',event=>{
 const panel=event.target;
 if(panel.id==='homeWorkQueueList'&&panel.open&&panel.isConnected&&view==='home'&&data?.me.category_code==='ASSISTANT'&&!panel.querySelector('[data-wq-bound]'))void workQueue.mount();
},true);
document.addEventListener('submit',event=>{
 if(!event.target.matches?.('[data-client-file-search]'))return;
 event.preventDefault();const query=String(new FormData(event.target).get('query')||'').trim();
 changeProfileRegister({query,page:0});
});
document.addEventListener('submit',event=>{
 if(!event.target.matches?.('[data-document-search]'))return;
 event.preventDefault();const asked=new FormData(event.target),pick=k=>String(asked.get('index_'+k)||'');documentQuery=String(asked.get('query')||'').trim();
 documentFilters={...documentFilters,type:pick('type'),year:pick('year'),month:pick('year')&&pick('month')};documentCounts=null;
 documentPage=null;documentPageIndex=0;render();
});
$('#firmFilter').onchange=e=>{firm=e.target.value;clientPage=null;documentPage=null;documentPageIndex=0;documentQuery='';plainDocuments();render();yearControl.changed();reviewList.changed();};
$('#staffFilter').onchange=e=>{viewStaff=e.target.value;teamUI?.reset();render();};
document.addEventListener('click',e=>{if(e.target.closest?.('[data-staff-att]'))void paintStaffAttendance(true);});
document.addEventListener('change',e=>{const t=e.target,k=t.dataset?.creg;if(!k)return;clientQuery[k]=t.type==='checkbox'?t.checked:k==='size'?Number(t.value):t.value;if(k!=='size'||true)clientQuery.page=0;clientPage=null;render();});
document.addEventListener('submit',async e=>{const f=e.target.closest?.('form[data-comm-form]');if(!f)return;e.preventDefault();const b=f.querySelector('button[type=submit]');if(savingWorkspaceForms.has(f))return;b.disabled=true;const finish=trackWorkspaceSave(f);let saved=false;try{await request({action:'client_comm_access_save',client_id:f.dataset.commForm,level:f.elements.level.value,reason:f.elements.reason.value});changedWorkspaceForms.delete(f);await load();saved=true;notice('Communication access saved.');}catch(err){notice(err.message,true);}finally{b.disabled=false;finish(saved);}});
document.addEventListener('submit',async e=>{const f=e.target.closest?.('form[data-routing-form]');if(!f)return;e.preventDefault();const b=f.querySelector('button[type=submit]');if(savingWorkspaceForms.has(f))return;b.disabled=true;const finish=trackWorkspaceSave(f);let saved=false;try{await request({action:'client_routing_save',client_id:f.dataset.routingForm,doc_request_contact_id:f.elements.doc_request_contact_id.value||null,report_delivery_contact_id:f.elements.report_delivery_contact_id.value||null});changedWorkspaceForms.delete(f);await load();saved=true;notice('Contact routing saved.');}catch(err){notice(err.message,true);}finally{b.disabled=false;finish(saved);}});
bindTopMenu($('#topNav'));
$('#navToggle')?.addEventListener('click',()=>setNavDrawer(!document.body.classList.contains('nav-open')));
$('#navBackdrop')?.addEventListener('click',()=>setNavDrawer(false));
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.body.classList.contains('nav-open')){setNavDrawer(false);$('#navToggle')?.focus();}});
globalThis.matchMedia?.('(min-width:769px)')?.addEventListener?.('change',e=>{if(e.matches)setNavDrawer(false);});
document.addEventListener('click',e=>{const more=e.target.closest('.cc-more');document.querySelectorAll('.cc-more[open]').forEach(d=>{if(d!==more||e.target.closest('.cc-menu button'))d.open=false;});});
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;const d=document.querySelector('.cc-more[open]');if(d){d.open=false;d.querySelector('summary')?.focus();}});
document.addEventListener('change',e=>{const k=e.target.dataset?.myWorkSelect;if(!k)return;setMyWork(k,e.target.value,globalThis.localStorage);render();});
document.addEventListener('click',async e=>{const b=e.target.closest('button,a[data-open-task],a[data-open-project],a[data-client-open],a[data-workspace-view],a[data-workspace-record],a[data-view]');
 if(b?.hasAttribute('data-nav-rail')){writeRail(globalThis.localStorage,data.me.staff_id,!document.body.classList.contains('side-rail'));nav();$('#sideNav [data-nav-rail]')?.focus();return;}
 // With the menu folded, the icon of a heading without a page of its own opens the menu at its links.
 if(b?.dataset.navToggle&&document.body.classList.contains('side-rail')&&globalThis.matchMedia?.('(min-width:769px)').matches){writeRail(globalThis.localStorage,data.me.staff_id,false);if(b.getAttribute('aria-expanded')!=='true')toggleNavGroup(b.dataset.navToggle);nav();$(`#sideNav [data-nav-toggle="${b.dataset.navToggle}"]`)?.focus();return;}
 if(b?.dataset.navToggle){toggleNavGroup(b.dataset.navToggle);return;}
 if(b?.dataset.myWork){setMyWork(b.dataset.myWork,b.dataset.value,globalThis.localStorage);render();return;}
 if(b&&b.closest('#sideNav'))setNavDrawer(false);
 if(!b){const row=e.target.closest('[data-task-row]');if(row&&!e.target.closest('a,input,select,textarea,label')&&!window.getSelection()?.toString())navigateWorkspace('task',row.dataset.taskRow);return;}
 if(b.matches('a')){if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault();}
 try{
 if(b.dataset.workload){
  const mode=b.dataset.workload;
  modal('Workload',workloadShell);
  openWorkload({host:$('#workloadPanel'),request,leader:isLeader(),mode,firm,project:b.dataset.project||'',refresh:load,esc});
  return;
 }
 if(audit&&view==='audit'&&await audit.handle(b))return;
 if(b.hasAttribute('data-load-firm-holidays')){holidayRouteLoad=null;render();return;}
 if(b.hasAttribute('data-workspace-record')){
  if(!e.metaKey&&!e.ctrlKey&&!e.altKey&&!e.shiftKey){e.preventDefault();await latestClick.go(b.hash);}
  return;
 }
 if(b.dataset.openTask)navigateWorkspace('task',b.dataset.openTask);
 if(b.dataset.openProject){await navigateWorkspace('projects',b.dataset.openProject,{period:b.dataset.workPeriod});return;}
 if(b.dataset.returnBack){await goBack();return;}
 if(b.dataset.contextView){const context=workspaceContext(currentRoute(),data),scope=context?.project?{kind:'project',id:context.project.project_id}:context?.client?{kind:'client',id:context.client.client_id}:null;if(scope)await navigateWorkspace(b.dataset.contextView,'',{scope});return;}
 if(b.dataset.workspaceView)navigateWorkspace(b.dataset.workspaceView);
 if(b.dataset.dashboard==='read-alert'){await request({action:'notification_read',notification_id:b.dataset.id});await load();}
 if(b.dataset.drill)drillHome(b.dataset.drill);
 if(b.dataset.myReview==='setup')await improvements.client(b.dataset.client);
 if(b.dataset.myReview==='escalation')await v6.answerEscalation(b.dataset.id);
 if(b.dataset.myReview==='chart')await improvements.chart(b.dataset.client);
 if(b.dataset.draftResume){try{await drafts.resume(b.dataset.draftResume);}catch(err){notice(err.message,true);}return;}
 if(b.dataset.draftDiscard){const row=b.closest('[data-wq-row],[data-draft-row]');if(!(await drafts.confirmDiscard(row?.querySelector('b')?.textContent||'This draft')))return;b.disabled=true;try{await drafts.discard(b.dataset.draftDiscard);row?.remove();notice('Draft discarded.');await workQueue.mount();}catch(err){notice(err.message,true);b.disabled=false;}return;}
 if(b.dataset.myReview==='journal')await v6.openJournal(b.dataset.project,b.dataset.period,b.dataset.id);
 if(b.dataset.myReview==='report'){notice('Opening the ledger: go to Reports, then choose Review beside the submitted report.');await v6.openLedger(b.dataset.project);}
 if(b.dataset.searchProject)navigateWorkspace('projects',b.dataset.searchProject);
 if(b.hasAttribute('data-classify-clients'))classifyClients();
 if(b.hasAttribute('data-onboarding-batches'))void onboardingBatches.open().catch(e=>notice(e.message||'The onboarding batches could not be loaded.',true));
 if(b.hasAttribute('data-sales-entry'))void openSales(b.dataset.salesEntry);
 if(b.hasAttribute('data-month-work'))void monthWork.open(b.dataset.monthWork||null).catch(e=>notice(e.message||'Monthly work could not be loaded.'));
 if(b.dataset.etimsWeek)void etimsWeek.open(b.dataset.etimsWeek).catch(e=>notice(e.message||'The eTIMS update could not be loaded.',true));
 if(b.hasAttribute('data-setup-pipeline'))void setupPipeline.open().catch(e=>notice(e.message||'The set-up status could not be loaded.'));
 if(b.closest('#workspaceSearchResults'))$('#workspaceSearchResults').hidden=true;
 if(b.dataset.view&&!(await navigateWorkspace(b.dataset.view)))return;
 if(b.dataset.new){({client:()=>editClient(),staff:()=>editStaff(),project:()=>v6.editProject(),task:()=>v6.newTask(),upload:()=>upload(documentUploadScope()),firm:()=>modal('Add handling firm',form(field('firm_code','Firm code *','','text','required maxlength="16"')+field('legal_name','Registered legal name *','','text','required maxlength="200"')),f=>request({...Object.fromEntries(f),action:'firm_save'}))}[b.dataset.new])();}
 if(b.dataset.clientSetup)await improvements.client(b.dataset.clientSetup);
 if(b.dataset.setupGuide)await setupGuide.open(b.dataset.setupGuide);
 if(b.hasAttribute('data-client-file-register')){
  const register=b.dataset.clientFileRegister;
  if(profileRegister?.available.some(([kind])=>kind===register))changeProfileRegister({register,page:0,query:'',options:false});
  return;
 }
 if(b.hasAttribute('data-client-file-page')){
  const page=Number(b.dataset.clientFilePage);
  if(Number.isInteger(page)&&page>=0&&page<=10000)changeProfileRegister({page});
  return;
 }
 if(b.hasAttribute('data-client-file-routing')){changeProfileRegister({options:true});return;}
 if(b.hasAttribute('data-client-activity-page')){
  const page=Number(b.dataset.clientActivityPage);
  if(view==='clientfile'&&clientTab==='activity'&&Number.isInteger(page)&&page>=0&&page<=10000){
   clientActivityPage=null;readClientActivity(selectedClient,page);render();
  }
  return;
 }
 if(b.hasAttribute('data-client-profile-retry')){clientProfileRequest=null;render();return;}
 if(b.dataset.clientOpen){await navigateWorkspace('clientfile',b.dataset.clientOpen,{tab:b.dataset.clientTab});return;}
 if(b.dataset.cprofileTab){await changeWorkspaceTab(b.dataset.cprofileTab,'overview');return;}
 if(b.dataset.cregPage){clientQuery.page=Math.max(0,clientQuery.page+(b.dataset.cregPage==='next'?1:-1));clientPage=null;render();return;}
 if(b.dataset.cregClear!==undefined){clearTimeout(searchTimer);if($('#search'))$('#search').value=$('#search').defaultValue;clientQuery=DEFAULT_QUERY();clientPage=null;render();return;}
 if(b.dataset.clientStatus){const to=b.dataset.clientStatus,cid=b.dataset.id,w=STATUS_WORDS[to];if(w){const c=data.clients.find(x=>x.client_id===cid)||(clientPage?.rows||[]).map(r=>r.client).find(x=>x?.client_id===cid),from=lifecycleStatus(c);modal(w.title+(c?' · '+c.company_name:''),form(lifecycleForm(to,esc,from),w.verb),f=>request({action:'client_status_set',client_id:cid,status:to,reason:f.get('reason'),old_work:f.get('old_work')||undefined}),r=>{clientPage=null;render();const n=(r?.to_redate||[]).length;if(n)notice(`${n} task${n===1?'':'s'} passed the due date while the client was not Active. Open "Status history and held work" on the client to see them and give new dates.`);},{successMessage:'Client status updated.'});}return;}
 if(b.dataset.clientHeld){const cid=b.dataset.clientHeld,c=data.clients.find(x=>x.client_id===cid);request({action:'client_held_work',client_id:cid}).then(r=>modal('Status history and held work'+(c?' · '+c.company_name:''),heldWorkHtml(r,esc,shortDate))).catch(e=>notice(e.message||'Could not load the held work.'));return;}
 if(b.dataset.client&&!b.dataset.myReview)editClient(data.clients.find(x=>x.client_id===b.dataset.client));
 if(b.dataset.clientView){navigateWorkspace('clientfile',b.dataset.clientView);return;}
 if(b.dataset.clientAccounts){clientAccountReturn=null;await clientAccountSetup(b.dataset.clientAccounts,{onReturn:null});}
 if(b.dataset.clientMapEndSelected){clientAccountEndSelected(b.dataset.clientMapEndSelected);return;}
 if(b.dataset.clientMapClose){const mappingId=b.dataset.clientMapClose,clientId=b.dataset.clientId;modal('End dated client account mapping',form(field('effective_to','Last date this mapping applies *',today(),'date','required')+'<p class="info full">This closes the old account on the selected date. Add the replacement from the next day. Past imports and posted work are retained.</p>','Save end date'),f=>request({action:'v3_client_account_mapping_end',mapping_id:mappingId,revision:b.dataset.revision,effective_to:f.get('effective_to')}),()=>clientAccountSetup(clientId));}
 if(b.dataset.openingUpload)stageOpeningTB(b.dataset.openingUpload);
 if(b.dataset.openingState){const c=data.clients.find(x=>x.client_id===b.dataset.openingState);if(c)openingBalanceState(c,b.dataset.openingStatus);}
 if(b.dataset.staffTab){staffTab=b.dataset.staffTab;render();$('#stafftab-'+staffTab)?.focus();return;}
 if(b.dataset.staff)editStaff(data.staff.find(x=>x.staff_id===b.dataset.staff));
 if(b.dataset.rights)await editStaffAccess(b.dataset.rights);
 if(b.hasAttribute('data-manager-password-reset')){
  b.disabled=true;
  try{await chooseManagerPasswordReset();}catch(error){notice(error.message,true);}finally{b.disabled=false;}
  return;
 }
 if(b.dataset.extraRights!==undefined)await additionalRights();
 if(b.dataset.rightGrant!==undefined)grantRightForm();
 if(b.dataset.rightRevoke)revokeRightForm(b.dataset.rightRevoke);
 if(b.dataset.task)navigateWorkspace('task',b.dataset.task);
 if(b.dataset.taskEdit&&canUseAction(data.me.restricted_rights,{action:'task_status'})){const t=data.tasks.find(x=>x.task_id===b.dataset.taskEdit);if(t)editTask(t);}
 if(b.dataset.documentKind){useDocumentKind(b.dataset.documentKind);render();return;}
 if(b.hasAttribute('data-document-retry')){documentPage=null;render();return;}
 if(b.dataset.archiveSource)removeImportSource(b.dataset.archiveSource);
 if(b.dataset.transactionImport){const p=data.projects.find(x=>x.project_id===b.dataset.transactionImport);if(p)upload({scope:{kind:'project',id:p.project_id},client_id:p.client_id,firm_id:p.handling_firm_id,project_id:p.project_id,excelOnly:true});}
 if(b.hasAttribute('data-new-source'))upload({...documentUploadScope(),category:'Import Sources',excelOnly:true});
 if(b.hasAttribute('data-open-opening'))upload({...documentUploadScope(),openingTB:true});
 if(b.dataset.taskExcel){const t=data.tasks.find(x=>x.task_id===b.dataset.taskExcel),p=data.projects.find(x=>x.project_id===t?.project_id);if(t&&p)upload({client_id:p.client_id,firm_id:p.handling_firm_id,project_id:p.project_id,task_id:t.task_id,category:'Import Sources',excelOnly:true,dataset:/bank/i.test(t.task_name)&&!/purchases|mapping/i.test(t.task_name)?'Bank':/sales/i.test(t.task_name)?'Sales':/payroll|paye/i.test(t.task_name)?'Payroll':'Purchases',period_start:t.period_start?.slice(0,10),period_end:t.period_end?.slice(0,10)});}
 if(b.dataset.taskUpload){const t=data.tasks.find(x=>x.task_id===b.dataset.taskUpload),p=data.projects.find(x=>x.project_id===t?.project_id);if(t&&p)upload({client_id:p.client_id,firm_id:p.handling_firm_id,project_id:p.project_id,task_id:t.task_id,category:'Working Papers'});}
 if(b.dataset.link)await credentials(b.dataset.link);
 if(b.dataset.disable){const id=b.dataset.disable;modal('Disable staff access',`<p>Disable ${esc(staffName(id))}? Historical work will remain, and the next request from this account will be blocked.</p><button id="confirmDisable" class="primary">Confirm disable</button>`);$('#confirmDisable').onclick=async()=>{try{await request({action:'staff_disable',staff_id:id});$('#editor').close();await load();notice('Staff access disabled.');}catch(err){$('#editorNotice').textContent=err.message;}};}
 if(b.dataset.download){b.disabled=true;try{const id=b.dataset.download,d=findWorkspaceDocument(id),blob=await request({action:'download',document_id:id},{blob:true}),u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=d?.file_name||b.dataset.downloadName||'document';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}finally{b.disabled=false;}}
 }catch(err){notice(err.message,true);}});
for(const eventName of ['input','change'])document.addEventListener(eventName,event=>{
 const field=event.target,form=field.closest?.('#content form');
 if(form){if(!searchForm(form))changedWorkspaceForms.add(form);}
 else if((field.matches?.(LOOSE_FIELDS)&&field.closest('#content,#editorBody')||field.matches?.('#editorBody select'))&&!field.closest('form,.filters'))changedLooseFields.add(field);
});
for(const button of document.querySelectorAll('[data-continue-session]'))button.onclick=()=>{if(session.activity())void session.pulse();};
drafts=createDraftUI({$,esc,request,notice,document,sessionStorage,autosaveMs:2500,returnToQueue:()=>navigateWorkspace('home')});
const workQueue=createWorkQueueUI({$,esc,form,modal,request,notice,shortDate,data:()=>data});
const onboardingBatches=createOnboardingBatchUI({esc,modal,request,form,field,options,notice,data:()=>data});
const redrawWork=()=>{if(data&&view==='projects'&&!currentRoute().id)render();};
const escalations=createEscalationsUI({esc,request,notice,modal,form,render:redrawWork,me:()=>data.me,snapshot:()=>data,today,openTask:id=>navigateWorkspace('task',id),firm:()=>firm,document});
const workPage=createWorkPageUI({escalations,esc,request,notice,modal,form,render:()=>{if(data&&view==='projects'&&!currentRoute().id){syncTabAddress();render();}},me:()=>data.me,snapshot:()=>data,openTask:id=>navigateWorkspace('task',id),firm:()=>firm,firms:()=>data.firms||[],readListLocation,saveListLocation,document});
const workCalendar=createWorkCalendar({modal,form:(...a)=>form(...a),notice,esc,request,render:()=>{if(data&&view==='projects'&&!currentRoute().id)render();},firm:()=>firm,me:()=>data.me,staffName:id=>id?staffLabel(id):'',today,snapshot:()=>data,document});
const setupPipeline=createSetupPipelineUI({esc,modal,request});
const monthWork=createMonthWorkUI({esc,modal,request,notice,form,field,select,projectName,assistants:()=>(data.staff||[]).filter(x=>x.category_code==='ASSISTANT'&&x.access_status==='Active'),openEtims:id=>etimsWeek.open(id).catch(e=>notice(e.message||'The eTIMS update could not be loaded.',true)),openJournals:(id,month)=>monthJournals.open(id,month).catch(e=>notice(e.message||'The journals could not be loaded.',true)),openSales,openNoActivity:()=>noActivity.open().catch(e=>notice(e.message||'The page could not be loaded.',true)),openBeforeFiling:()=>beforeFiling.open().catch(e=>notice(e.message||'The checks could not be loaded.',true)),openCatchUp:()=>catchUp.open().catch(e=>notice(e.message||'The page could not be loaded.',true))});
const salesEntry=createSalesEntryUI({esc,modal,request,notice,openMonth:id=>monthWork.open(id),openSummary:(id,summary)=>v6.openPeriodImport(id,summary).catch(e=>notice(e.message||'The summary could not be opened.',true))});
function openSales(id,month,ends){return salesEntry.open(id,month||today().slice(0,7),ends).catch(e=>notice(e.message||'The sales could not be loaded.',true));}
const beforeFiling=createBeforeFilingUI({esc,modal,request,notice,openMonth:id=>monthWork.open(id)});
document.addEventListener('click',e=>{const b=e.target.closest('[data-before-filing]');if(b){const [project,ends]=b.dataset.beforeFiling.split('|');void beforeFiling.open(project,ends).catch(x=>notice(x.message||'The checks could not be loaded.',true));}});
const noActivity=createNoActivityUI({esc,modal,request,notice,openMonth:id=>monthWork.open(id)});
const monthJournals=createMonthJournalsUI({esc,modal,request,notice,openMonth:id=>monthWork.open(id),openJournal:(project,period,id)=>v6.openJournal(project,period,id).catch(e=>notice(e.message||'The journal could not be opened.',true))});
const catchUp=createCatchUpUI({esc,modal,request,notice,openMonth:id=>monthWork.open(id),openSummary:(id,summary)=>v6.openPeriodImport(id,summary).catch(e=>notice(e.message||'The summary could not be opened.',true)),openJournals:(id,month)=>monthJournals.open(id,month).catch(e=>notice(e.message||'The journals could not be loaded.',true))});
const etimsWeek=createEtimsWeekUI({esc,modal,request,notice,document,importWorkbook:(id,settings)=>v6.importWorkbook(id,settings),addSales:(id,settings)=>v6.addSales(id,settings),openMonth:id=>monthWork.open(id)});
// Screens that used to be windows and are now pages of their section (staff-tool-pages.mjs). Declared before the modules that draw on them.
const toolPages=createToolPages({esc,modal,role:()=>data?.me.category_code,route:()=>currentRoute(),hash:()=>activeWorkspaceHash,canOpen:view=>canOpenWorkspace(view),move:hash=>moveWorkspace(hash),onTitle:()=>paintCrumbs(),
 run:(kind,action,item)=>kind==='suite'?suite.openPage(action,item):kind==='v3'?improvements.openPage(action):kind==='years'?yearControl.open(action):kind==='reviews'?reviewList.open():openTimingLog()});
createDocumentIndexUI({request,modal,form,esc,notice,document,pageRows:()=>documentPage?.rows||[],done:async()=>{documentPage=null;notice('Saved.');render();}});
const yearControl=createYearControlUI({page:toolPages,esc,modal,request,notice,document,firm:()=>firm,openCatchUp:(year,clients,column)=>catchUp.open(year,{clients,column})});
const reviewList=createReviewListUI({page:toolPages,esc,form,modal,request,notice,document,firm:()=>firm,leader:()=>['PARTNER','MANAGER'].includes(data?.me.category_code)});
const improvements=createImprovementUI({page:toolPages,$,esc,field,select,form,modal,request,notice,shortDate,today,projectName,data:()=>data,drafts:()=>drafts});
const v6=createWorkspaceUI({readListLocation,saveListLocation,escalations:()=>escalations,canOpen:area=>canOpenWorkspace(area),drafts:()=>drafts,readTimesheetPage,$,esc,field,select,form,modal,request,load,notice,shortDate,badge,taskRows,projectName,staffName:staffLabel,clientName,firmName,today,empty,data:()=>data,firm:()=>firm,filtered,render,openProjectTab:tab=>changeWorkspaceTab(tab,'Tasks'),showProjects:()=>workPage.setTab('projects'),openProject:id=>navigateWorkspace('projects',id),reviewImportRows:(rows,onReturn)=>suite.reviewImportRows(rows,onReturn),openClientSettings:improvements.client,openClientChart:improvements.chart,openClientAccounts:(id,options)=>clientAccountSetup(id,options)});
// Resuming a saved draft reopens its own form. Every opener only refills what the person typed; the server checks the person's access again when the form is saved.
drafts.register('ledger_journal',d=>v6.resumeJournalDraft(d));
drafts.register('client_activity',d=>improvements.resumeActivityDraft(d));
drafts.register('opening_balance',d=>v6.resumeOpeningDraft(d));
drafts.register('purchase_mapping',d=>v6.resumeMappingDraft(d));
drafts.register('prior_period_replacement',d=>v6.resumePriorPeriodDraft(d));
drafts.register('time_entry',d=>v6.resumeTimeDraft(d));
drafts.register('client_edit',async d=>{
 const cid=d.client_id||d.payload?.meta?.client_id||'';
 for(const [key,value] of Object.entries(d.payload?.aside||{}))if(key.startsWith(TAX_ASIDE_PREFIX))try{sessionStorage.setItem(key,value);}catch{/* the schedule is only a convenience */}
 const c=cid?data.clients.find(x=>x.client_id===cid):{};
 if(cid&&!c){notice('That client is no longer available to you.',true);return;}
 await editClient(c);
 const f=$('#editForm');if(f&&d.payload?.fields)applyFields(f,d.payload.fields);
 drafts.current()?.markSaved(d.saved_at);
});
let teamUI=null,holidaysUI=null,metricsUI=null,holidayRouteLoad=null;
const bell=createBell({esc,request,notice,shortDate,load,openTask:id=>navigateWorkspace('task',id),data:()=>data});
let leads=null,audit=null,auditActor=null;
const areaLoader=createAreaLoader({
 leads:()=>import('./staff-leads.mjs?v=20261205-leads-staff&intake=1&lead-archive=1&lead-qualification=1&lead-documents=1&front=20261229&log=1&tp=1'),
 audit:()=>import('./staff-audit.mjs?v=20261110-taxrole-v3&rev=20261119-nav&vault=20261130-v2&front=20261229&tp=1'),
 team:()=>import('./staff-team.mjs?v=20261122-workload-v1&people=1'),
 metrics:()=>import('./staff-metrics.mjs?v=20261109-hol-v1'),
 firms:()=>import('./staff-holidays.mjs?v=20261109-rev-v1')
});
async function prepareAreaCode(area,tab){
 const actor=data?.me.staff_id;
 if(!actor||!canOpenWorkspace(area))return;
 const homeManagement=area==='home'&&['PARTNER','MANAGER'].includes(data.me.category_code);
 const pending=[];
 if(area==='tax')pending.push(suite.prepareTaxArea());
 if((area==='team'||homeManagement)&&!teamUI)pending.push(areaLoader.load('team').then(({createTeamUI})=>{
  if(data?.me.staff_id===actor)teamUI??=createTeamUI({esc,request,notice,badge,modal,form,load,view:()=>view,render,viewTarget:()=>targetOf(viewStaff,data.me.staff_id),viewTitle:()=>teamTitle(viewStaff,viewStaffOpts)});
 }));
 if(homeManagement&&!metricsUI)pending.push(areaLoader.load('metrics').then(({createMetricsUI})=>{if(data?.me.staff_id===actor)metricsUI??=createMetricsUI({esc,request});}));
 if(area==='firms'&&(tab||suite.tabOf('firms')[0])===HOLIDAYS_TAB&&!holidaysUI)pending.push(areaLoader.load('firms').then(({createHolidaysUI})=>{if(data?.me.staff_id===actor)holidaysUI??=createHolidaysUI({esc,request,notice,modal,form,field,data:()=>data,render});}));
 await Promise.all(pending);
 if(data?.me.staff_id!==actor)return;
 if(area==='leads'&&!leads){
  const {createLeadsUI}=await areaLoader.load(area);
  if(!data||!canOpenWorkspace(area))return;
  leads??=createLeadsUI({esc,field,select,form,modal,request,notice,badge,shortDate,firmName,clientName,today,data:()=>data,firm:()=>firm,view:()=>view,readPage:readLeadPage,exportPage:exportLeads,canConvert:()=>isLeader(),canEdit:()=>data&&data.me.category_code!=='ASSISTANT',canLog:()=>!!data&&canUseAction(data.me.restricted_rights,{action:'party_log_list'}),render});
 }
 if(area==='audit'&&(!audit||auditActor!==data?.me.staff_id)){
  const {createAuditUI}=await areaLoader.load(area);
  if(!data||!canOpenWorkspace(area))return;
  const actor=data.me.staff_id;
  if(!audit||auditActor!==actor){
   auditActor=actor;
   audit=createAuditUI({esc,field,select,form,modal,request,notice,shortDate,empty,loadDocuments:()=>ensureWorkspaceSection('document_register'),render:()=>{if(data?.me.staff_id===actor&&view==='audit')render();},data:()=>data?.me.staff_id===actor?data:null,openClients:()=>navigateWorkspace('clients'),openProjects:()=>navigateWorkspace('projects'),openEngagement:id=>moveWorkspace(id?'#'+new URLSearchParams({audit:id}):'#view=audit'),openTab:tab=>changeWorkspaceTab(tab,'Overview'),createAuditProject:async()=>{if(!await navigateWorkspace('projects'))return;v6.editProject(null,{service_code:'AUD-STAT'});}});
  }
 }
}
const HOLIDAYS_TAB='firm / holidaysCard';
function holidayCard(){
 if(holidaysUI)return holidaysUI.render();
 if(holidayRouteLoad?.workspace===data&&holidayRouteLoad.failed)return '<button type="button" data-load-firm-holidays>Retry loading holidays</button>';
 if(holidayRouteLoad?.workspace!==data){
  const pending={workspace:data,failed:false};holidayRouteLoad=pending;
  void prepareAreaCode('firms',HOLIDAYS_TAB).catch(()=>{pending.failed=true;}).then(()=>{
   if(holidayRouteLoad===pending&&data===pending.workspace&&view==='firms'&&suite.tabOf('firms')[0]===HOLIDAYS_TAB)render();
  });
 }
 return '<p role="status">Loading holidays…</p>';
}
async function uploadMessenger(attachment,channelId,options){
 const form=new FormData();
 form.set('file',attachment.file);
 form.set('attachment_id',attachment.id);
 form.set('channel_id',channelId);
 const sessionContext=await session.beforeRequest();
 try{
  const result=await postMessengerFile(API,{...sessionContext.headers,apikey:KEY,'x-region':'ap-south-1','x-erp-upload-kind':'messenger'},form,options);
  session.accept(sessionContext);
  return result;
 }catch(error){session.reject(sessionContext,error);throw error;}
}
const messengerContext={esc,request,notice,uploadMessenger,findDocument:findWorkspaceDocument,openTask:id=>navigateWorkspace('task',id),openProject:id=>navigateWorkspace('projects',id),data:()=>data,
 canFollowup:()=>!!data&&['ASSISTANT','SUPERVISOR','MANAGER','PARTNER'].includes(data.me.category_code)&&canArea('projects')
  &&['discussion_messages','communication_followup_options','communication_followup_create','task_types_list'].every(action=>canUseAction(data.me.restricted_rights,{action}))};
const messenger=globalMessenger();
// The KRA notices link opens the tab of Tax & Returns. False means the person cannot open that page, so the window opens instead.
async function openKraPage(){
 if(!canOpenWorkspace('tax'))return false;
 await moveWorkspace('#view=tax&taxSection=KRA+notices');
 return true;
}
const pressSuite=(name,id='')=>{const b=document.createElement('button');b.type='button';b.hidden=true;b.dataset.suite=name;b.dataset.id=id;document.body.appendChild(b);b.click();b.remove();};
const suite=createSuiteUI({page:toolPages,openTime:tab=>moveWorkspace('#'+new URLSearchParams({view:'time',tab}),{tab}),openBeforeFiling:(project,ends,tab)=>beforeFiling.open(project,ends,tab).catch(e=>notice(e.message||'The checks could not be loaded.',true)),openKraPage,upload,$,esc,ensureWorkspaceSection,readFinanceInvoicePage,exportFinanceList,readListLocation,saveListLocation,readTaxCasePage,readTaxLocation,saveTaxLocation,readExactFinanceRecord,readCommunicationPage,readPeoplePage,openRecordLink:(kind,id)=>moveWorkspace('#'+new URLSearchParams({[kind]:id})),openMessage:messenger.openMessage,openClientInbox:messenger.openClientInbox,mountClientInbox:messenger.mountClientInbox,openAppsChannels:messenger.openAppsChannels,createFromMessage:messenger.createFromMessage,field,select,form,modal,request,load,notice,shortDate,badge,projectName,staffName,staffLabel,clientName,firmName,today,empty,data:()=>data,firm:()=>firm,filtered,render,openChartAccount:(code,options)=>v6.openCatalog(code,options),openTask:id=>navigateWorkspace('task',id),navigate:(next,tab)=>tab?moveWorkspace('#'+new URLSearchParams({view:next,tab})):navigateWorkspace(next),currentHash:()=>location.hash,goHash:h=>moveWorkspace(h)});
bindProposals({esc,field,select,options,form,modal,request,load,notice,data:()=>data,currentFirm:()=>firm});
bindPolicies({esc,form,modal,request,data:()=>data});
bindDocRequests({esc,form,field,select,modal,request,data:()=>data,notice,shortDate,today,load});
bindGoLive({esc,form,modal,request,field});
// Build 2846: the guide's KYC and Tax profile buttons open through the same suite buttons the card menu uses (openSuite below), so there is no second copy of that logic.
const setupGuide=createSetupGuideUI({$,esc,modal,request,notice,shortDate,loadDocuments:()=>ensureWorkspaceSection('document_register'),data:()=>data,filtered,openClientSettings:improvements.client,openClientAccounts:(id,options)=>clientAccountSetup(id,options),stageOpening:stageOpeningTB,openLedger:id=>v6.openLedger(id),openOpeningImport:(id,settings)=>v6.openOpeningImport(id,settings),uploadOpeningAndImport,removeOpeningSource:(id,after)=>removeImportSource(id,after),openOpeningJournal:(id,periodId,journalId)=>v6.openOpeningJournal(id,periodId,journalId),openPurchases:id=>v6.openPurchases(id),openPeriodImports:id=>v6.openPeriodImports(id),openTaxPeriods:id=>suite.taxList(id?{kind:'client',id}:null),openProject:id=>navigateWorkspace('projects',id),openProjects:()=>navigateWorkspace('projects'),openClients:()=>navigateWorkspace('clients'),openClientChart:improvements.chart,
 openSuite:pressSuite});

presence=createPresenceUI({$,esc,modal,form,field,select,request,load,notice,logout:async()=>{if(await drafts.beforeSignOut({editorEdited:editorEdited&&$('#editor').open})){await messenger.signOutPush();signedOut('Signed out.');}},logTime:(id,taskId,suggest)=>v6.editTime(id,taskId,suggest),data:()=>data});
procedures=createProcedureUI({ensureWorkspaceSection,$,esc,field,select,form,modal,request,notice,today,data:()=>data});
const bootedByLightweightAuth=document.documentElement.dataset.staffPilotAuthBoot==='true';
let setupWatcher={hasSetup:false};
if(!bootedByLightweightAuth){
 $('#loginForm').onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector('button');let signedIn=false;b.disabled=true;b.textContent='Signing in…';b.setAttribute('aria-busy','true');notice('Checking your staff login…');try{const p=Object.fromEntries(new FormData(e.target)),{second_factor:secondFactor,...signedInAs}=await request({...p,action:'login'},{auth:false,timeoutMs:20000}),r=secondFactor?await completeSecondFactor({host:$('#secondFactor'),session:signedInAs,step:secondFactor.step,send,notice}):signedInAs;if(!r)return;session.start(r);signedIn=true;e.target.reset();await load({timeoutMs:20000});notice('Signed in to the shared staff workspace.');}catch(err){notice(signedIn?'Your sign-in succeeded, but the workspace did not load. Refresh the page to continue.':err.message,true);}finally{b.disabled=false;b.textContent='Sign in';b.removeAttribute('aria-busy');}};
 async function checkSetupLink(){
  const current=setupToken,b=$('#setupForm button[type=submit]');b.disabled=true;
  if(!current){$('#setupState').textContent='Open the complete setup link copied by your Manager.';return;}
  $('#setupState').textContent='Checking this setup link…';
  try{const r=await request({action:'setup_status',token:current},{auth:false});if(current!==setupToken)return;
   $('#setupState').textContent=r.state==='ready'?'Valid until '+setupExpiryText(r.expires_at)+'. Opening this page does not use the link.':r.message;
   b.disabled=r.state!=='ready';if(r.state!=='ready')notice(r.message,true);else notice('');
  }catch(err){if(current===setupToken){$('#setupState').textContent='Could not check the link. Click Check link again.';notice(err.message,true);}}
 }
 function openSetup(value){
  setupToken=value;signedOut();$('#loginForm').hidden=true;$('#setupForm').hidden=false;$('#setupForm').reset();notice('');void checkSetupLink();
 }
 $('#checkSetup').onclick=()=>void checkSetupLink();
 $('#backToSignIn').onclick=()=>{setupToken=null;$('#setupForm').reset();$('#setupForm').hidden=true;$('#loginForm').hidden=false;notice('Sign in using your staff login ID and the password you saved.');};
 $('#setupForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);if(f.get('password')!==f.get('confirmation'))return notice('Passwords do not match.',true);const b=e.target.querySelector('button[type=submit]'),current=setupToken;b.disabled=true;try{await request({action:'setup',token:current,password:f.get('password')},{auth:false});if(current!==setupToken)return;setupToken=null;e.target.reset();$('#setupForm').hidden=true;$('#loginForm').hidden=false;notice('Password saved. Sign in using the login ID provided with your link.');}catch(err){if(current===setupToken){notice(err.message,true);b.disabled=false;}}};
 setupWatcher=watchSetupLinks(openSetup);
}
if(!bootedByLightweightAuth){
 stopWatchingSession=watchStaffActivity(session);
 if(!setupWatcher.hasSetup&&session.active)load().catch(e=>signedOut(e.message));
}

export async function activateStaffWorkspace({firmId='',signOut=false,openMessenger=false,openSuite='',roleHint=null,leadAccess=false,financeAccess=false,backendRelease=null}={}){
 landingRoleHint=roleHint;
 landingLeadAccess=leadAccess;
 landingFinanceAccess=financeAccess;
 if(!session.active)session=createStaffSession({storage:localStorage,send,onEnd:showSignedOut});
 firm=firmId;
 view='home';
 await load({timeoutMs:WORKSPACE_READ_TIMEOUTS.workspace,waitForPresence:signOut,backendRelease});
 if(['Opening your secure workspace…','Opening workspace area…','Opening PCL Messenger…'].includes($('#notice').textContent))notice('');
 stopWatchingSession?.();
 stopWatchingSession=watchStaffActivity(session);
 if(signOut)presence.requestLogout();
 if(openMessenger&&messenger.isMounted()){$('#messengerButton')?.focus();messenger.open();}
 if(openSuite)pressSuite(openSuite);
}

async function readExactFinanceRecord(kind,id,{includeContacts=false}={}){
 const snapshot=data;
 if(!snapshot||accessBlocked)throw Error('The record is unavailable.');
 const result=await request({action:'workspace_record',kind,record_id:id,...(includeContacts?{include_contacts:true}:{})});
 if(data!==snapshot||accessBlocked)throw Error('The workspace changed while loading the record.');
 if(!sameSectionAccess(snapshot,result)||!sameWorkspaceRelease(result,document.documentElement.dataset.releaseCommit,document.documentElement.dataset.build)){
  lockWorkspaceAccess();throw Error('Workspace access changed.');
 }
 const fields={invoice:'invoice_id',creditnote:'credit_note_id',receipt:'payment_id',advance:'advance_id',fee:'fee_schedule_id'};
 if(result.kind!==kind||result.record?.[fields[kind]]!==id)throw Error('The record is unavailable.');
 return result;
}

async function openRecordReference({kind,id}){
 const before=data;if(!before||accessBlocked||!['invoice','document','taxcase','creditnote','receipt'].includes(kind)||!id)return;
 try{
  if(kind==='taxcase'){await suite.openTaxReference(id);return;}
  const result=await request({action:'workspace_record',kind,record_id:id});
  if(data!==before||accessBlocked)return;
  if(!sameSectionAccess(before,result)||!sameWorkspaceRelease(result,document.documentElement.dataset.releaseCommit,document.documentElement.dataset.build)){
   lockWorkspaceAccess();return;
  }
  const record=result.record,key={invoice:'invoice_id',document:'document_id',creditnote:'credit_note_id',receipt:'payment_id'}[kind];
  if(result.kind!==kind||record?.[key]!==id)throw Error('Record unavailable.');
  if(kind==='invoice'){
   suite.openInvoiceReference(id,record,result.related);
  }else if(kind==='receipt'||kind==='creditnote'){
   suite.openFinanceReference(kind,id,record,result.related);
  }else{
   before.documents=[...(before.documents||[]).filter(x=>x.document_id!==id),record];
   modal('Document · '+record.file_name,`<p>Client: ${esc(clientName(record.client_id))}</p><p>Category: ${esc(record.category)}</p><p>Uploaded: ${esc(shortDate(record.uploaded_at))}</p>${record.file_removed_at?'<p>The stored file has been removed under the retention policy.</p>':`<button type="button" data-download="${esc(id)}" data-download-name="${esc(record.file_name)}">Download file</button>`}`,null,null,{backLabel:'Return to Documents'});
  }
 }catch{if(!accessBlocked)notice('This record is unavailable or you are not authorised to view it.',true);}
}

const communicationReference=hash=>new URLSearchParams(hash.slice(1)).get('communication');
async function openCommunicationReference(ref){
 try{await suite.openReference(ref);}
 catch{notice('This communication is unavailable or your account does not have permission to view it.',true);}
}

// The active route also drives rendering while the browser address points at an unconfirmed history entry.
const returnStore=createReturnStore(globalThis.sessionStorage);
const workspaceEntryKey='pclWorkspaceEntry';
const currentRoute=()=>lastRoute||{view:'home'};
const openerSelector=(next,id)=>{const q=globalThis.CSS?.escape?globalThis.CSS.escape(id):id;return next==='task'?`[data-task-row="${q}"],[data-open-task="${q}"],[data-task="${q}"]`:next==='clientfile'?`[data-client-open="${q}"],[data-client-view="${q}"]`:`[data-open-project="${q}"],[data-search-project="${q}"]`;};
const workspaceScroller=()=>$('.workspace-main-content');
function captureListState(opener){
 const host=$('#content');
 return {
  v6:v6.getState(),clients:{query:{...clientQuery},stateFilter:clientStateFilter},
  scroll:{y:window.scrollY||0,content:workspaceScroller()?.scrollTop||0},
  open:[...host.querySelectorAll('details[id][data-preserve-open][open]')].map(el=>el.id),
  opener
 };
}
function restoreListState(saved){
 if(!saved)return;
 v6.setState(saved.v6);
 if(saved.clients){clientQuery={...DEFAULT_QUERY(),...saved.clients.query};clientStateFilter=saved.clients.stateFilter||'all';clientPage=null;}
}
function restoreScroll(saved){
 if(!saved)return;
 const route=activeWorkspaceHash;
 const put=()=>{
  if(activeWorkspaceHash!==route)return;
  const host=$('#content');
  for(const id of saved.open||[]){
   const panel=document.getElementById(id);
   if(panel&&host.contains(panel)&&panel.matches('details[data-preserve-open]'))panel.open=true;
  }
  const scroller=workspaceScroller();
  window.scrollTo(0,saved.scroll?.y||0);
  if(scroller)scroller.scrollTop=saved.scroll?.content||0;
  const el=saved.opener&&host.querySelector(saved.opener);
  if(el?.getClientRects().length)el.focus({preventScroll:true});
 };
 requestAnimationFrame(put);
 setTimeout(put,250);
}
function writeWorkspaceAddress(hash,replace,index){
 history[replace?'replaceState':'pushState']({...history.state,[workspaceEntryKey]:index},'',location.pathname+location.search+hash);
}
const taxStateFields={tab:'taxSection',itab:'taxPane',clientId:'taxClient',year:'taxYear',month:'taxMonth'};
function readTaxLocation(){
 const params=new URLSearchParams(String(activeWorkspaceHash||location.hash).slice(1));
 return Object.fromEntries(Object.entries(taxStateFields).map(([field,param])=>[field,params.get(param)||'']));
}
function saveTaxLocation(state){
 if(!activeWorkspaceHash||view!=='tax'||currentRoute().record)return;
 const params=new URLSearchParams(activeWorkspaceHash.slice(1));
 for(const [field,param] of Object.entries(taxStateFields)){
  if(state[field])params.set(param,state[field]);else params.delete(param);
 }
 const hash='#'+params;
 if(hash!==activeWorkspaceHash){activeWorkspaceHash=hash;writeWorkspaceAddress(hash,true,activeWorkspaceEntry);}
}
// The filters of the open Finance list are part of the address, so a refresh or a shared link shows the same list. Search words are left out.
function readListLocation(){return new URLSearchParams(String(activeWorkspaceHash||location.hash).slice(1)).get('list')||'';}
function saveListLocation(text){
 if(!activeWorkspaceHash||!['finance','projects','clients','documents'].includes(view)||currentRoute().id||currentRoute().record||currentRoute().front)return;
 const params=new URLSearchParams(activeWorkspaceHash.slice(1));
 if((params.get('list')||'')===text)return;
 if(text)params.set('list',text);else params.delete('list');
 activeWorkspaceHash='#'+params;writeWorkspaceAddress(activeWorkspaceHash,true,activeWorkspaceEntry);
}
function restoreWorkspaceAddress(){
 const shown=history.state?.[workspaceEntryKey];
 if(location.hash===activeWorkspaceHash)return;
 if(Number.isInteger(shown)&&shown!==activeWorkspaceEntry)history.go(activeWorkspaceEntry-shown);
 else writeWorkspaceAddress(activeWorkspaceHash||'',true,activeWorkspaceEntry);
}

const changedWorkspaceForms=new WeakSet(),savingWorkspaceForms=new Map();
function trackWorkspaceSave(form){
 let settle;
 savingWorkspaceForms.set(form,new Promise(resolve=>{settle=resolve;}));
 return saved=>{savingWorkspaceForms.delete(form);settle(saved);};
}
// A search or filter form holds nothing to save, so typing in one is never unsaved work.
const searchForm=form=>Object.keys(form.dataset).some(key=>/search$/i.test(key))||form.matches('[data-wk-filters],[data-filters],[data-ctr-lookup]');
// Ledger grids and some editors keep their fields outside a form. Such a field is unsaved while it is on the page and differs from what was loaded.
const LOOSE_FIELDS='textarea:not(.search),input:not(.search):not([type=search]):not([type=month]):not([type=file]):not([type=hidden]):not([type=checkbox]):not([type=radio])';
const changedLooseFields=new Set();
const fieldAsLoaded=field=>field.options?field.selectedIndex===Math.max(0,[...field.options].findIndex(option=>option.defaultSelected)):field.value===field.defaultValue;
// A page that keeps typed values itself marks its box data-unsaved until they are saved.
const pageHasUnsaved=()=>!!document.querySelector('#content [data-unsaved]');
function looseFieldChanged(){
 if(pageHasUnsaved())return true;
 for(const field of changedLooseFields)if(!field.isConnected||fieldAsLoaded(field))changedLooseFields.delete(field);
 return [...changedLooseFields].some(field=>field.closest('#content')||$('#editor').open);
}
function inlineWorkspaceFormChanged(){
 return [...document.querySelectorAll('#content form')].some(form=>changedWorkspaceForms.has(form));
}
function workspaceLabel(route){
 const area=route.view==='clientfile'?AREA_NAMES.clients:route.view==='task'?AREA_NAMES.projects:route.page?TOOL_PAGES[route.page].title:crumbLabels[route.view]||AREA_NAMES.home;
 const context=workspaceContext(route,data);
 const label=context?.project?.project_name||context?.client?.company_name;
 return label?`${area} (${label})`:area;
}
async function confirmWorkspaceSwitch(to){
 const editor=$('#editor');
 if(savingWorkspaceForms.size){
  const results=await Promise.all(savingWorkspaceForms.values());
  if(results.some(saved=>!saved)||!data)return false;
 }
 const from=currentRoute();
 const switchSection=switchesWorkspaceSection(from,to);
 const title=to.view==='home'?'Leave this workspace?':`Leave ${workspaceLabel(from)} and open ${workspaceLabel(to)}?`;
 const editorDirty=editor.open&&editorEdited&&!drafts.current()?.saved();
 if(editorDirty&&!await drafts.confirmLeave(title))return false;
 const dirtyForm=inlineWorkspaceFormChanged();
 // Moving between sections asks only when something typed has not been saved.
 if(!dirtyForm&&(!switchSection||editorDirty||!looseFieldChanged()))return true;
 const confirmed=await ask(document,{title,text:'Changes in this workspace have not been saved.',choices:[
  {id:'stay',label:'Keep editing'},
  {id:'switch',label:'Leave without saving'}
 ]});
 return confirmed==='switch';
}
function changeWorkspaceTab(tab,defaultTab){
 const params=new URLSearchParams(String(activeWorkspaceHash).replace(/^#/,''));
 if(tab===defaultTab)params.delete('tab');else params.set('tab',tab);
 return moveWorkspace('#'+params,{tab,replace:true});
}
const latestClick=createLatestClick({busy:()=>workspaceSwitchPending,going:()=>workspaceGoing,move:(hash,options)=>moveWorkspace(hash,options)});
async function moveWorkspace(hash,{fromHistory=false,tab,period,back=false,opener,reference,replace=false}={}){
 if(!data||accessBlocked)return false;
 if(workspaceSwitchPending){if(fromHistory)restoreWorkspaceAddress();return false;}
 if(document.querySelector('dialog.leave-dialog[open]')){
  if(fromHistory)restoreWorkspaceAddress();
  return false;
 }
 const to=workspaceRoute(hash)||{view:'home'};
 const requestedTab=to.view==='projects'&&data.me.category_code==='INTERN'?'Tasks':tab||new URLSearchParams(String(hash).replace(/^#/, '')).get('tab');
 if(to.view==='clientfile')to.profileTab=requestedTab||'overview';
 if(to.view==='projects'&&to.id)to.projectTab=requestedTab||'Tasks';
 to.front=isFront(to,hash,data.me.category_code);
 if(!canOpenWorkspace(to.view)){
  if(fromHistory)restoreWorkspaceAddress();
  notice('This workspace area is not available to your account.',true);
  return false;
 }
 const oldHash=activeWorkspaceHash,account=data.me.staff_id;
 const changed=hash!==oldHash,earlierError=$('#notice').className==='error'?$('#notice').textContent:'';
 if(!changed&&!tab&&!period&&!reference&&!$('#editor').open){render();if(to.record)await openRecordReference(to.record);return true;}
 workspaceSwitchPending=true;workspaceGoing=hash;let stayed=false;
 try{
  if(!await confirmWorkspaceSwitch(to)){
   stayed=true;
   if(location.hash!==oldHash)restoreWorkspaceAddress();
   return false;
  }
  if(data?.me.staff_id!==account||activeWorkspaceHash!==oldHash)return false;
  const started=performance.now();
  // Static code can download while access is checked. Data is still applied
  // and rendered only after the latest server authorization is validated.
  const areaCode=(to.front?Promise.resolve():prepareAreaCode(to.view,requestedTab)).then(()=>({ok:true}),error=>({ok:false,error}));
  // Never reuse a section after the authoritative grants or build have changed.
  // The dirty/pending-save guard above runs first; do not delete drafts or
  // unrelated browser storage. A fresh shell will authenticate again.
  const stagedNavigation=Array.isArray(data.workspace_sections);
  const proposalsPage=to.view==='clients'&&requestedTab==='proposals'?['client_proposals']:[];
  const routeGroups=[...routeModules(to),...routeSections(to),...proposalsPage];
  let incomingDocuments=null;
  if(changed&&!to.front&&to.view==='documents')documentsFromAddress(to,hash);
  if(stagedNavigation&&changed&&!to.front&&pagedDocuments(to)&&to.scope?.kind!=='project'&&!to.record){
   const expected=documentPageParameters(to,false);
   if(!cachedDocumentPage(expected)||documentPage.error)incomingDocuments=startDocumentPage(expected);
  }
  if(stagedNavigation&&changed&&!to.front&&to.view==='time'){
   const rights=data.me.restricted_rights||[];
   if((!requestedTab||requestedTab==='My time')&&!rights.includes('timesheet.view'))v6.prepareTimesheetPage();
   if(!requestedTab||requestedTab===suite.tabOf('time')[0])void suite.paintPeople(true);
  }
  const pendingGroups=stagedNavigation&&changed&&data.access_context&&
   sameWorkspaceRelease(data.access_context,document.documentElement.dataset.releaseCommit,document.documentElement.dataset.build)
   ?ensureWorkspaceSections(routeGroups):null;
  void pendingGroups?.catch(()=>{});
  if(stagedNavigation&&changed){
   try{
    if(data.access_context){
     if(!sameWorkspaceRelease(data.access_context,document.documentElement.dataset.releaseCommit,document.documentElement.dataset.build)){
      lockWorkspaceAccess();return false;
     }
     // Warm switches open at once; the permission re-check runs alongside. A changed scope or release
     // locks the screen (accessMonitor onChange). If the re-check cannot complete, the screen is locked
     // too, so nothing stays visible without a confirmed check. Every data read still runs RLS on the server.
     const checkedFor=data;
     void accessMonitor.check().then(ok=>{if(!ok&&!accessBlocked&&data===checkedFor)lockWorkspaceAccess();});
    }else{
     const context=await request({action:'workspace_context'});
     if(data?.me.staff_id!==account||activeWorkspaceHash!==oldHash)return false;
     if(!sameSectionAccess(data,context)||!sameWorkspaceRelease(context,document.documentElement.dataset.releaseCommit,document.documentElement.dataset.build)){
      lockWorkspaceAccess();return false;
     }
    }
    if(data?.me.staff_id!==account||activeWorkspaceHash!==oldHash)return false;
   }catch(error){restoreWorkspaceAddress();notice(error.message||'Workspace permissions could not be revalidated.',true);return false;}
  }
  if(stagedNavigation&&changed&&!to.front&&to.view==='communications')suite.prepareCommunications(requestedTab);
  if($('#editor').open)$('#editor').close();
  drafts?.detach();
  if(opener) returnStore.save(opener.hash,captureListState(opener.selector));
  const requiredModules=Array.isArray(data.workspace_sections)?routeModules(to):modulesForView(to.view);
  if(Array.isArray(data.workspace_modules)&&requiredModules.some(key=>!data.workspace_modules.includes(key)||Array.isArray(data.workspace_sections)&&!sectionFresh(sectionLoadedAt.get(key)))){
   notice('Opening workspace area…');
   try{
    if(Array.isArray(data.workspace_sections)){
     await (pendingGroups||ensureWorkspaceSections(routeGroups));
    }else{
     await load({workspaceModules:requiredModules,timeoutMs:WORKSPACE_READ_TIMEOUTS.workspace});
     // Preserve legacy-server compatibility, including a coalesced save.
     if(data?.me.staff_id===account&&Array.isArray(data.workspace_modules)&&requiredModules.some(key=>!data.workspace_modules.includes(key)))
      await load({workspaceModules:requiredModules,timeoutMs:WORKSPACE_READ_TIMEOUTS.workspace});
    }
    if(data?.me.staff_id!==account||activeWorkspaceHash!==oldHash)return false;
    if(Array.isArray(data.workspace_modules)&&requiredModules.some(key=>!data.workspace_modules.includes(key)))throw Error('The requested workspace details did not load.');
    if(!canOpenWorkspace(to.view)){restoreWorkspaceAddress();notice('This workspace area is not available to your account.',true);return false;}
    notice('');
   }catch(error){if(data?.me.staff_id===account){restoreWorkspaceAddress();notice(error.message||'This workspace area could not load. Please retry.',true);}return false;}
  }

  try{
   if(to.view==='clients'&&!proposalsPage.length&&data.workspace_sections?.includes('client_proposals')&&!sectionFresh(sectionLoadedAt.get('client_proposals'))){
    data.proposals=[];data.workspace_sections=data.workspace_sections.filter(key=>key!=='client_proposals');
   }
   const [prepared]=await Promise.all([areaCode,pendingGroups||ensureWorkspaceSections([...routeSections(to),...proposalsPage])]);
   if(!prepared.ok)throw prepared.error;
   if(data?.me.staff_id!==account||activeWorkspaceHash!==oldHash||accessBlocked)return false;
  }catch(error){
   if(data?.me.staff_id===account){
    restoreWorkspaceAddress();notice(error.message||'This section did not load.',true);
    // After a release this section can never open in the old page, so trying again would do nothing: the button updates and lands on the section instead.
    const retry=document.createElement('button');retry.type='button';const update=error.needsUpdate===true;retry.textContent=update?'Update now':'Try again';
    retry.onclick=()=>{if(!update)return void moveWorkspace(hash,{tab,period,back,opener,reference,replace});if(unsavedWork())announceRelease(true);else reloadFresh(window,hash);};
    $('#notice').append(' ',retry);
   }
   return false;
  }
  const incoming=history.state?.[workspaceEntryKey];
  const index=fromHistory&&Number.isInteger(incoming)?incoming:activeWorkspaceEntry+(changed&&!replace?1:0);
  if(fromHistory||changed)writeWorkspaceAddress(hash,fromHistory||replace,index);
  activeWorkspaceEntry=index;
  // A message about the page that was left does not stay on the next one; a message raised by this move does.
  if(changed&&earlierError&&$('#notice').textContent===earlierError)notice('');
  const saved=back?returnStore.peek(hash):null;
  if(changed){explicitSectionUse.clear();if(documentPage?.error)documentPage=null;}
  applyWorkspaceRoute({hash,tab,period});
  if(saved)restoreListState(saved);
  if(incomingDocuments)getDocumentPage(incomingDocuments);
  render();
  if(changed){
   recordAreaOpening({started,role:data.me.category_code,area:view});
   const scroll=workspaceScroller();
   if(scroll)scroll.scrollTop=0;
   const heading=$('#taskWorkspaceTitle')||$('#greeting');
   heading.tabIndex=-1;heading.focus({preventScroll:true});
  }
  if(saved)restoreScroll(saved);
  if(reference)await openCommunicationReference(reference);
  if(to.record)await openRecordReference(to.record);
  return true;
 }finally{workspaceSwitchPending=false;workspaceGoing='';void latestClick.finished(stayed)?.catch(error=>notice(error.message,true));}
}
// Navigation step 6: the open tab is part of the page address (…&tab=…), so Back, refresh and a shared link open the same tab.
// The address is replaced, not added to, so a tab change does not add a Back step. Default tabs are left out of the address.
function tabOf(v){if(v==='projects')return currentRoute().id?[v6.getState().projectTab,'Tasks']:[workPage.tab(),workPage.first()];if(v==='clientfile')return [clientTab,'overview'];if(v==='audit')return currentRoute().id?[currentRoute().auditTab||'Overview','Overview']:['register','register'];if(v==='documents')return [documentKind,'Evidence'];if(v==='leads')return [leads?.stage()||'Inbox','Inbox'];if(v==='time'&&['My time','Staff attendance'].includes(timePage))return [timePage,''];if(v==='staff')return [staffTab,'people'];if(v==='clients')return [clientsPage,'register'];return suite?.tabOf?.(v)||['',''];}
function syncTabAddress(){
 if(!data||activeWorkspaceHash===null||currentRoute().front)return;
 // A section with a front page always names its open list in the address, because the plain address is the front page.
 const [tab,first]=tabOf(view),dflt=hasFront(view,data.me.category_code)&&!currentRoute().id&&!currentRoute().scoped?'':first,p=new URLSearchParams(String(activeWorkspaceHash).replace(/^#/,'')),want=tab&&tab!==dflt?tab:'';
 const period=view==='projects'&&currentRoute().id?v6.getState().selectedPeriod||'':'';
 if((p.get('tab')||'')===want&&(p.get('period')||'')===period)return;
 if(want)p.set('tab',want);else p.delete('tab');
 if(period)p.set('period',period);else p.delete('period');
 activeWorkspaceHash='#'+p;writeWorkspaceAddress(activeWorkspaceHash,true,activeWorkspaceEntry);
}
function navigateWorkspace(next,id='',{tab,period,scope}={}){
 if(scope)return latestClick.go(workspaceScopeHash(next,scope));
 const key=id?(next==='task'?'task':next==='clientfile'?'client':'project'):'view';
 const params=new URLSearchParams(id?{[key]:id}:{view:next});
 let opener;
 if(id&&data){
  const cur=currentRoute(),sameProject=cur.view==='projects'&&cur.id,curDetail=cur.view==='task'||cur.view==='clientfile'||!!sameProject;
  const carried=cur.returnTo?'#'+cur.returnTo:'';
  const origin=next==='task'&&sameProject?'#project='+cur.id:chooseReturn({currentHash:cur.page?plainPlace(activeWorkspaceHash):activeWorkspaceHash,currentIsDetail:curDetail,carried,nextIsDetail:true});
  if(origin&&origin!=='#'+key+'='+id){
   params.set('returnTo',origin.slice(1));
   if(!curDetail||next==='task'&&sameProject)opener={hash:origin,selector:openerSelector(next,id)};
  }
 }
 return latestClick.go('#'+params,{tab,period,opener});
}
function goBack(){
 const route=currentRoute();
 return moveWorkspace(route.returnTo||(view==='clientfile'?'#view=clients':'#view=projects'),{back:true});
}
function applyWorkspaceRoute({hash=activeWorkspaceHash??location.hash,tab,period}={}){
 if(!data)return;
 const route=workspaceRoute(hash)||{view:'home'};
 if(!canOpenWorkspace(route.view)){route.view='home';delete route.scope;delete route.scoped;hash='#view=home';}
 const changed=hash!==activeWorkspaceHash;
 if(activeWorkspaceHash===null){
  activeWorkspaceEntry=history.state?.[workspaceEntryKey]??0;
  writeWorkspaceAddress(hash,true,activeWorkspaceEntry);
 }
 route.front=isFront(route,hash,data.me.category_code);
 activeWorkspaceHash=hash;lastRoute=route;
 view=route.view;missingProject=false;
 const addressTab=new URLSearchParams(String(hash).replace(/^#/,'')).get('tab')||'';
 if(view==='projects'&&!route.id){if(addressTab||changed)workPage.setTab(addressTab||workPage.first(),true);}else if(addressTab&&view==='staff')staffTab=addressTab;else if(view==='clients')clientsPage=['register','tools','proposals'].includes(addressTab)?addressTab:'register';else if(view==='leads'){if(changed&&addressTab)leads?.setStage(addressTab);}else if(view==='time'){timePage=!hasFront(view,data.me.category_code)?'all':['My time','Staff attendance'].includes(addressTab)?addressTab:'hr';if(addressTab&&timePage!=='My time'&&timePage!=='Staff attendance')suite?.setTab?.(view,addressTab);}else if(addressTab&&view!=='clientfile'&&view!=='documents')suite?.setTab?.(view,addressTab);
 if(view==='clients'&&clientsPage==='register'&&changed){const kept=workFromAddress('clients',readListLocation());if(kept){clientQuery={...DEFAULT_QUERY(),...kept,archived:kept.archived==='true'};clientPage=null;}}
 if(view==='projects'&&!route.id&&changed)v6.openRegister(readListLocation());
 if(view==='documents'&&changed&&!route.front)documentsFromAddress(route,hash);
 selectedTask=view==='task'?route.id:'';
 if(view==='clientfile'){
  if(clientProfileRequest?.id!==route.id)clientProfileRequest=null;
  selectedClient=route.id;
  if(changed||tab)clientTab=tab||addressTab||'overview';
 }else{selectedClient='';clientProfileRequest=null;}
 const context=data.me.category_code==='INTERN'?null:workspaceContext(route,data);
 const firmPicker=$('#firmFilter');
 firmPicker.disabled=Boolean(route.scope&&context?.project);
 if(context?.project&&(firmPicker.disabled||firm)&&firm!==context.project.handling_firm_id){
  firm=context.project.handling_firm_id;
  firmPicker.value=firm;
 }
 const projectId=context?.project?.project_id||(view==='projects'?route.id:'');
 if(view==='projects'||view==='task')v6.selectProject(projectId||'');
 if(view==='projects'&&projectId&&(changed||tab)){
  const intern=data.me.category_code==='INTERN';
  v6.setState({tabProject:projectId,projectTab:intern?'Tasks':tab||addressTab||'Tasks'});
  v6.selectPeriod(intern?'':new URLSearchParams(String(hash).replace(/^#/, '')).get('period')||'');
 }
 if(period&&data.me.category_code!=='INTERN')v6.selectPeriod(period);
}
document.addEventListener('click',e=>{keepLinkClick(e,{busy:()=>!!data&&workspaceSwitchPending,isPage:hash=>!!workspaceRoute(hash),go:hash=>latestClick.go(hash)});});
window.addEventListener('hashchange',()=>{
 if(!data||location.hash===activeWorkspaceHash)return;
 const reference=communicationReference(location.hash);
 const hash=reference?'#view=communications':location.hash;
 const route=workspaceRoute(hash);
 const back=!!route&&currentRoute().returnTo===(safeReturnHash(hash)||hash);
 void moveWorkspace(hash,{fromHistory:true,reference,back}).catch(error=>notice(error.message,true));
});
document.dispatchEvent(new document.defaultView.Event('pcl-staff-pilot-ready'));






