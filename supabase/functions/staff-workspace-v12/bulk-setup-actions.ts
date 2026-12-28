import {fail,uuid} from './validation.mjs';
import {expandRun,verdict,previewVerdict,summarise,OPERATIONS,MAX_ROWS} from './bulk-setup-rules.mjs';
import {RETURNS,RETURN_CODES} from './export-profile-rules.mjs';
import {clientChoicesAction} from './client-choices-actions.ts';
import {serviceTemplateAction} from './service-template-actions.ts';
import {requireProjectSetup} from './workspace-actions.ts';
import {requireRightChart} from './legal-structure-actions.ts';
import {clientChartAction,outstandingFor} from './client-chart.ts';
import {engagementAction} from './engagement-actions.ts';
import {clientSetupReviewAction} from './client-setup-review-actions.ts';
import {SECTION_CODES} from './setup-review-rules.mjs';
import {assign,workspaceAction} from './workspace-actions.ts';
import {allowedObligations} from './obligation-check-actions.ts';
import {obligations as PROJECT_OBLIGATIONS} from './workspace-rules.mjs';
import {projectNeeds,duplicateProject} from './onboarding-match-rules.mjs';
import {loadStages} from './onboarding-run-actions.ts';
import {improvementAction} from './improvement-actions.ts';
import {activityFromSetupFacts} from './onboarding-activity-rules.mjs';
import {protectedSetupClients} from './setup-protection.ts';
import {today} from './suite-actions.ts';
import {selfApprovalList} from './self-approval.ts';
// Build 2842: bulk client set-up. One choice is applied to many clients. Every row goes through the existing single-client action inside its own savepoint, so a row that passes
// is applied exactly as if a Manager had done it by hand, a row that fails changes nothing and is listed with its reason, and independent review is unchanged (a bulk run approves
// nothing and posts nothing). The preview runs the same checks and writes nothing. The audit record is in bulk_setup_runs and bulk_setup_rows (20261118100000_bulk_setup.sql).
const ACTIONS=['bulk_setup_options','bulk_setup_preview','bulk_setup_apply','bulk_setup_runs_read','bulk_setup_run_read','bulk_setup_self_approvals_read','bulk_setup_provisional_read'];
const LEADERS=['PARTNER','MANAGER'];
class Rollback extends Error{}
const plain=(e:any,fallback:string)=>e?.status?String(e.message):e?.code==='23505'?'A record already exists for this client and item.':e?.code==='23514'||e?.code==='42501'?String(e.message||fallback):fallback;
// Runs fn in a savepoint. With keep=false the work is always rolled back, so a preview can use the very same code as the apply and cannot disagree with it.
export async function attempt(tx:any,keep:boolean,fn:(t:any)=>Promise<any>):Promise<{ok:boolean,out?:any,reason?:string}>{
 let out:any;
 try{await tx.savepoint(async(t:any)=>{out=await fn(t);if(!keep)throw new Rollback();});return {ok:true,out};}
 catch(e:any){if(e instanceof Rollback)return {ok:true,out};if(!e?.status)console.error('Bulk set-up row failed',{code:e?.code||'INTERNAL',type:e?.name||'Error'});return {ok:false,reason:plain(e,'This row could not be applied. Check it and try it on its own.')};}
}
async function firmFor(tx:any,row:any){
 if(row.input.firm_id)return {firm:row.input.firm_id};
 const f=await tx`select l.firm_id from erp_private.client_firm_links l join erp_private.firms x on x.firm_id=l.firm_id where l.client_id=${row.input.client_id} and l.deleted_at is null and x.deleted_at is null`;
 if(f.length===1)return {firm:f[0].firm_id};
 return {problem:f.length?'This client is linked to more than one firm. Choose the handling firm on this row.':'This client is not linked to a handling firm.'};
}
function prepareNextStep(tx:any,a:any,common:any,row:any,stage:string|undefined,keep:boolean){
 if(stage==='SEND')return runRow(tx,a,{...common,operation:'SECTIONS_SEND'},row,keep);
 if(stage==='CHART_PREPARE')return runRow(tx,a,{...common,operation:'CHART_PROPOSE'},row,keep);
 const waiting:Record<string,string>={APPROVE_SETUP:'The set-up is waiting for a Manager or Partner to approve it.',CHART_APPROVE:'The chart is waiting for a different Manager or Partner to approve it.',KYC:'The KYC file needs to be verified.',NO_ENGAGEMENT:'Choose a service for this client with Set up a service.',LETTER:'A signed engagement letter must be uploaded and verified.',ACTIVATE:'Open Review and activate engagement to check eligibility.',DONE:'An engagement is already active.'};
 return {ok:false,reason:waiting[stage||'']||'Nothing to prepare.'};
}
async function prepareFromRecords(tx:any,a:any,common:any,row:any,stage:string|undefined,keep:boolean){
 const cid=row.input.client_id;
 if(common.excluded.has(cid.toLowerCase()))return {ok:false,reason:'This client is on the workspace protection list.'};
 if(['DONE','ACTIVATE','LETTER'].includes(stage||''))return {ok:false,reason:'This client is past the setup preparation stage.'};
 if(keep)await tx`select pg_advisory_xact_lock(hashtextextended(${cid+'-readiness'},0))`;
 const c=(await tx`select erp_private.client_readiness_stamps(c.client_id) stamps
  from erp_private.clients c where c.client_id=${cid} and c.record_status='Existing' and c.service_status='Active' and c.deleted_at is null and not c.is_uat_fixture
  and not exists (select 1 from erp_private.projects p where p.client_id=c.client_id and p.status='Active' and p.deleted_at is null)`)[0];
 if(c?.stamps?.held!==false)return {ok:false,reason:'This client is held or is outside the active setup records.'};
 const checkDate=today(),k=(await tx`select verified_at is not null and review_due>=${checkDate}::date as current,
  is_pep,risk_rating from erp_private.client_compliance where client_id=${cid} and deleted_at is null`)[0];
 const aml=(await tx`select stage,decision,risk_rating,screening_status,edd_required,next_review>=${checkDate}::date as current
  from erp_private.client_aml_profiles where client_id=${cid}`)[0];
 const kycNote=k?.current?'KYC verified and current':k?.is_pep||k?.risk_rating==='High'?'KYC needs enhanced due diligence':'KYC needs independent verification or renewal';
 const accepted=aml?.stage==='Decided'&&['Accept','Accept with conditions'].includes(aml.decision)&&aml.current;
 const amlNote=accepted?`Current POCAMLA decision: ${aml.decision} (${aml.risk_rating})`:
  aml?.edd_required||['Potential match','Confirmed match'].includes(aml?.screening_status)?'POCAMLA needs MLRO review of a screening or EDD flag':'POCAMLA needs a current MLRO decision';
 const notes=`${kycNote}. ${amlNote}.`;
 const result=(r:any)=>r.ok?{ok:true,out:{...r.out,note:[r.out?.note,notes].filter(Boolean).join(' ')}}:{ok:false,reason:`${r.reason} ${notes}`};
 const at=common.effective_from,activities=await tx`select activity_code from erp_private.client_activities
  where client_id=${cid} and effective_from<=${at}::date and (effective_to is null or effective_to>=${at}::date)`;
 const facts=await tx`select field_key,value,source_reference from erp_private.client_field_facts where client_id=${cid}
  and status='Verified' and field_key in ('business_details','business_description','activity_code') order by field_key`;
 const proposed=activityFromSetupFacts(facts);
 if(activities.length){
  if(facts.length&&(proposed.problem||!activities.some((item:any)=>item.activity_code===proposed.activity_code)))return result({ok:false,reason:proposed.problem||'The verified business facts and approved activity disagree.'});
  if(stage==='KYC'&&!k?.current){
   const check=await runRow(tx,a,{...common,operation:'KYC_VERIFY'},row,false);
   return result({ok:false,reason:check.ok?'KYC checks pass in preview. Review the evidence and use the independent KYC verification step.':check.reason});
  }
  return result(await prepareNextStep(tx,a,common,row,stage,keep));
 }
 if(proposed.problem)return result({ok:false,reason:proposed.problem});
 if((await tx`select 1 from erp_private.client_setup_change_sets where client_id=${cid} and status='Pending review' limit 1`).length)
  return result({ok:false,reason:'An activity change is already waiting for independent review.'});
 const r=await attempt(tx,keep,async t=>{
  const p=await improvementAction(t,a,{action:'v3_activities_preview',client_id:cid,
   activities:[{...proposed,effective_from:at}]});
  await improvementAction(t,a,{action:'v3_activities_submit',client_id:cid,change_id:p.change_id,revision:p.revision,confirm_preview:true});
  return {record_ref:keep?String(p.change_id):'',note:keep?`Activity ${proposed.activity_code} sent for independent review`:`Would propose activity ${proposed.activity_code} from ${at}. Source: ${proposed.evidence}`};
 });
 return result(r);
}
// A client's draft project for one service. Everything that stands in the way is listed at once, and a second project for the same service is never made.
async function draftProject(tx:any,a:any,common:any,row:any,keep:boolean){
 const cid=row.input.client_id,f:any=await firmFor(tx,row);
 if(keep)await tx`select pg_advisory_xact_lock(hashtextextended(${cid+':'+common.service_code+':setup'},0))`;
 const svc=(await tx`select service_name from erp_private.services where service_code=${common.service_code} and is_active`)[0];if(!svc)return {ok:false,reason:'Choose an active service.'};
 const projects=await tx`select * from erp_private.client_service_projects(${cid}::uuid,${common.service_code})`;
 const twice=duplicateProject(projects,svc.service_name);if(twice)return {ok:false,reason:twice};
 const client=(await tx`select legal_structure,legal_entity_type,entity_evidence,year_end_month,year_end_day,erp_private.client_classification_pending(client_id) pending,
  exists(select 1 from erp_private.client_chart_versions v where v.client_id=c.client_id and v.status='Approved' and v.entity_type=c.legal_entity_type) chart,
  exists(select 1 from erp_private.client_chart_versions v where v.client_id=c.client_id and v.status='Draft') chart_waiting,
  (select x.follow_up_on::text from erp_private.client_chart_provisional x where x.client_id=c.client_id and x.status='Open' order by x.approved_at desc limit 1) provisional
  from erp_private.clients c where c.client_id=${cid}`)[0];
 const needs=[...(f.problem?[String(f.problem).replace(/\.$/,'').replace(/^This client/,'the client')]:[]),...projectNeeds({client,pending:client.pending,chart:client.chart,chart_waiting:client.chart_waiting})];
 if(needs.length)return {ok:false,reason:'Not eligible yet: '+needs.join('; ')+'.'};
 const tax=common.service_code==='TAX-COMP';
 // Only the taxes the client's verified profile supports for the whole period are scheduled. The others are added on the project once the profile is verified.
 const allowed=tax?await allowedObligations(tx,cid,common.starts_on,common.ends_on):new Set<string>(),taxes=PROJECT_OBLIGATIONS.filter((o:string)=>allowed.has(o));
 const r=await attempt(tx,keep,t=>workspaceAction(t,a,{action:'project_save',client_id:cid,firm_id:f.firm,service_code:common.service_code,frequency:common.frequency||(tax?'Monthly':'Once-off'),pack:tax?'Tax Compilation':'General',starts_on:common.starts_on,ends_on:common.ends_on,obligations:taxes,assigned_to:row.input.responsible_staff,reviewer_id:row.input.reviewer_staff,enabled:true}));
 if(!r.ok)return r;
 const before=await outstandingFor(tx,cid,common.starts_on),notes=[keep?'Draft project created':'Eligible',tax?(taxes.length?`tax work: ${taxes.join(', ')}`:'no tax work scheduled until the tax profile is verified'):null,client.provisional?`the chart is provisional, follow up by ${client.provisional}`:null,projects.length?'an archived project for this service is kept as it is':null,before.length?`still outstanding: ${before.map((x:any)=>x.label).join('; ')}`:null];
 return {ok:true,out:{record_ref:String(r.out?.project_id||''),note:notes.filter(Boolean).join('. ').replace(/\. ([a-z])/g,(_:string,c:string)=>'. '+c.toUpperCase())+'.'}};
}
async function runRow(tx:any,a:any,common:any,row:any,keep:boolean){
 if(row.problem)return {ok:false,reason:row.problem};
 const c=(await tx`select client_id,company_name from erp_private.clients where client_id=${row.input.client_id} and deleted_at is null`)[0];
 if(!c){row.client_label='Client '+String(row.input.client_id).slice(0,8);row.client_id=null;return {ok:false,reason:'This client is unavailable to your account.'};}
 row.client_label=c.company_name;
 if(common.operation==='PROJECT_DRAFT')return draftProject(tx,a,common,row,keep);
 if(common.operation==='ENGAGEMENT'){
  const f=await firmFor(tx,row);if((f as any).problem)return {ok:false,reason:(f as any).problem};
  // The service goes on the client's open project for it when there is one. A second project is not made.
  if(keep)await tx`select pg_advisory_xact_lock(hashtextextended(${c.client_id+':'+common.service_code+':setup'},0))`;
  const mine=(await tx`select * from erp_private.client_service_projects(${c.client_id}::uuid,${common.service_code})`).filter((x:any)=>x.status!=='Archived'&&x.handling_firm_id===(f as any).firm);
  if(mine.length>1)return {ok:false,reason:`This client already has ${mine.length} open projects for this service. Set it up on the right one from the client’s own screen.`};
  if(mine.length&&!mine[0].can_open)return {ok:false,reason:'This client already has a project for this service that your account cannot open. No second project is made.'};
  const base={client_id:c.client_id,firm_id:(f as any).firm,template_id:common.template_id,service_code:common.service_code,period_start:common.period_start,period_end:common.period_end,scope:common.scope,project_id:mine[0]?.project_id||null,responsible_staff:row.input.responsible_staff,reviewer_staff:row.input.reviewer_staff,exclusions:[]};
  // The client set-up and the approved chart are needed in every case, also when the service goes on a project the client already has.
  const ready=async()=>attempt(tx,false,async t=>{await requireProjectSetup(t,c.client_id);await requireRightChart(t,c.client_id,'setting up this service');});
  if(!keep){
   // The plan is the read-only half of the same checks the apply makes again before it writes.
   const r=await attempt(tx,false,t=>serviceTemplateAction(t,a,{action:'engagement_setup_plan',...base}));
   if(!r.ok)return r;
   const plan=r.out?.plan;if(!plan||plan.problems?.length)return {ok:false,reason:plan?.problems?.[0]||'The set-up has a problem.'};
   const g=await ready();if(!g.ok)return g;
   return {ok:true,out:{note:(mine.length?`On the existing project “${mine[0].project_name}”. `:'')+`${plan.create.length} task${plan.create.length===1?'':'s'} would be created`+(plan.warnings?.length?`; ${plan.warnings.length} warning${plan.warnings.length===1?'':'s'}: ${plan.warnings[0]}`:'')}};
  }
  const g=await ready();if(!g.ok)return g;
  const r=await attempt(tx,true,t=>serviceTemplateAction(t,a,{action:'engagement_setup_apply',...base,confirm:true}));
  if(!r.ok)return r;
  const o=r.out||{};return {ok:true,out:{record_ref:String(o.setup_id||''),note:o.released?`${o.tasks_created||0} task${o.tasks_created===1?'':'s'} created`:'Waiting: '+(o.waiting_reason||'the project is not ready for tasks yet')}};
 }
 if(common.operation==='ONBOARD_RUN'){
  // Does only the preparing step the client is at. Approvals, KYC, letters and activation stay with the people who decide them.
  const k=(await tx`select client_id from erp_private.clients where client_id=${c.client_id}`)[0];
  const stage=(await loadStages(tx,[k])).get(c.client_id);
  return common.rule_based?prepareFromRecords(tx,a,common,row,stage,keep):prepareNextStep(tx,a,common,row,stage,keep);
 }
 if(common.operation==='ENGAGEMENT_ACTIVATE'){
  const ps=await tx`select project_id,project_name from erp_private.projects where client_id=${c.client_id} and status='Draft' and deleted_at is null order by created_at`;
  if(!ps.length)return {ok:false,reason:'This client has no draft engagement to activate.'};
  let done=0;const fails:string[]=[];
  for(const x of ps){const r=await attempt(tx,keep,t=>engagementAction(t,a,{action:'engagement_activate',project_id:x.project_id}));if(r.ok)done++;else fails.push(`${x.project_name}: ${r.reason}`);}
  if(!done)return {ok:false,reason:fails[0]+(fails.length>1?` (and ${fails.length-1} more engagement${fails.length>2?'s':''})`:'')};
  return {ok:true,out:{record_ref:String(ps[0].project_id),note:`${done} activated`+(fails.length?`; ${fails.length} left: ${fails[0]}`:'')}};
 }
 if(common.operation==='KYC_VERIFY'){
  const k=(await tx`select revision,verified_by,is_pep,pep_status,risk_rating from erp_private.client_compliance where client_id=${c.client_id}`)[0];
  if(!k)return {ok:false,reason:'This client has no KYC file yet.'};
  if(k.verified_by)return {ok:false,reason:'This KYC file is already verified.'};
  if(k.is_pep||k.risk_rating==='High')return {ok:false,reason:'Enhanced due diligence applies. Verify this file on its own and have the Engagement Partner or MLRO approve it.'};
  if(!k.pep_status)return {ok:false,reason:'The PEP status is not recorded. Record it on the KYC file first; an empty status is not treated as “not a PEP”.'};
  const r=await attempt(tx,keep,t=>engagementAction(t,a,{action:'compliance_verify',client_id:c.client_id,revision:String(k.revision)}));
  if(!r.ok)return r;return {ok:true,out:{record_ref:String(c.client_id),note:'Verified'}};
 }
 if(common.operation==='SECTIONS_SEND'){
  const r=await attempt(tx,keep,t=>clientSetupReviewAction(t,a,{action:'client_setup_section_submit_many',client_ids:[c.client_id],sections:SECTION_CODES.map((code:string)=>({section_code:code,source_kind:common.source_kind,source_note:common.source_note}))}));
  if(!r.ok)return r;
  const o=r.out||{};if((o.held||[]).length)return {ok:false,reason:o.held[0].reason};
  if(!(o.submitted||[]).length)return {ok:false,reason:'Nothing to send: every section is empty or already sent.'};
  return {ok:true,out:{record_ref:String(c.client_id),note:`${o.submitted.length} section${o.submitted.length===1?'':'s'} sent`}};
 }
 if(common.operation==='ENGAGEMENT_TEAM'){
  const ps=await tx`select project_id,project_name,handling_firm_id from erp_private.projects where client_id=${c.client_id} and status in ('Draft','Active') and deleted_at is null order by created_at`;
  if(!ps.length)return {ok:false,reason:'This client has no open engagement.'};
  let done=0;const fails:string[]=[];
  for(const x of ps){const r=await attempt(tx,keep,t=>assign(t,x.project_id,x.handling_firm_id,common.team_staff));if(r.ok)done++;else fails.push(`${x.project_name}: ${r.reason}`);}
  if(!done)return {ok:false,reason:fails[0]};
  return {ok:true,out:{record_ref:String(ps[0].project_id),note:`Added to ${done} engagement${done===1?'':'s'}`+(fails.length?`; ${fails.length} left: ${fails[0]}`:'')}};
 }
 if(common.operation==='CHART_PROPOSE'){
  // The same proposal a preparer makes by hand: it needs a confirmed legal entity, at least one approved activity and no accounts in use outside the proposed chart.
  const r=await attempt(tx,keep,t=>clientChartAction(t,a,{action:'v3_client_chart_propose',client_id:c.client_id,effective_from:common.effective_from,note:common.note||'Prepared in bulk'}));
  if(!r.ok)return r;
  return {ok:true,out:{record_ref:String(r.out?.version_id||''),note:keep?'Chart is waiting for review':'A draft chart would be created'}};
 }
 if(common.operation==='CHART_APPROVE'){
  // The same review a Manager or Partner makes by hand: a different person from the preparer, a check first for an Assistant's chart, and the stock-settings reason when they are incomplete.
  const d=(await tx`select version_id,revision,prepared_by from erp_private.client_chart_versions where client_id=${c.client_id} and status='Draft' order by prepared_at desc limit 1`)[0];
  if(!d)return {ok:false,reason:'No chart is waiting for review for this client.'};
  // A Partner override reason is passed only for the charts this Partner prepared; every other chart gets the ordinary review.
  const self=d.prepared_by===a.staff_id&&!!common.self_approval_reason;
  const r=await attempt(tx,keep,t=>clientChartAction(t,a,{action:'v3_client_chart_review',version_id:d.version_id,revision:String(d.revision),status:'Approved',review_note:common.review_note,books_pack_reviewed:keep?common.books_pack_reviewed:true,...(self?{self_approval_reason:common.self_approval_reason}:{})}));
  if(!r.ok)return r;
  return {ok:true,out:{record_ref:String(d.version_id),note:self?(keep?'Chart approved as a Partner self-approval':'Would be approved as a Partner self-approval'):(keep?'Chart approved':'Would be approved')}};
 }
 if(common.operation==='CHART_PROVISIONAL'){
  // The same review as above, by the same people, with this client's own outstanding requirements worked out from its records and kept with the approval.
  const d=(await tx`select version_id,revision,prepared_by from erp_private.client_chart_versions where client_id=${c.client_id} and status='Draft' order by prepared_at desc limit 1`)[0];
  if(!d)return {ok:false,reason:'No chart is waiting for review for this client.'};
  const self=d.prepared_by===a.staff_id&&!!common.self_approval_reason;
  const r=await attempt(tx,keep,t=>clientChartAction(t,a,{action:'v3_client_chart_review',version_id:d.version_id,revision:String(d.revision),status:'Approved',review_note:'Provisional approval: '+common.provisional_reason,provisional:true,provisional_reason:common.provisional_reason,follow_up_on:common.follow_up_on,books_pack_reviewed:keep?common.books_pack_reviewed:true,...(self?{self_approval_reason:common.self_approval_reason}:{})}));
  if(!r.ok)return r;
  return {ok:true,out:{record_ref:String(d.version_id),note:`${self?'Partner self-approval. ':''}Outstanding: ${(r.out?.outstanding||[]).map((x:any)=>x.label).join('; ')}`}};
 }
 if(common.operation==='CHART_TRACK'){
  // The chart in force that was approved without a provisional record. Its approval is not changed; the database works out what is outstanding.
  const d=(await tx`select v.version_id,exists(select 1 from erp_private.client_chart_provisional x where x.version_id=v.version_id) tracked from erp_private.client_chart_versions v where v.client_id=${c.client_id} and v.status='Approved' order by (v.effective_from<=${today()}::date) desc,case when v.effective_from<=${today()}::date then v.effective_from end desc,v.effective_from,v.reviewed_at desc limit 1`)[0];
  if(!d)return {ok:false,reason:'This client has no approved chart.'};
  if(d.tracked)return {ok:false,reason:'This chart already has a provisional record.'};
  const r=await attempt(tx,keep,async t=>{const o=(await t`select erp_private.chart_provisional_track(${d.version_id}::uuid,${common.provisional_reason},${common.follow_up_on}::date) o`)[0]?.o;return {outstanding:typeof o==='string'?JSON.parse(o):o||[]};});
  if(!r.ok)return r;
  return {ok:true,out:{record_ref:String(d.version_id),note:`Outstanding: ${(r.out?.outstanding||[]).map((x:any)=>x.label).join('; ')}`}};
 }
 if(common.operation==='CHART_FINALISE'){
  const d=(await tx`select x.version_id,v.prepared_by from erp_private.client_chart_provisional x join erp_private.client_chart_versions v using(version_id) where x.client_id=${c.client_id} and x.status='Open' and v.status='Approved' order by v.effective_from desc,v.reviewed_at desc limit 1`)[0];
  if(!d)return {ok:false,reason:'This client has no provisional chart.'};
  const self=d.prepared_by===a.staff_id&&!!common.self_approval_reason;
  const r=await attempt(tx,keep,t=>clientChartAction(t,a,{action:'v3_client_chart_finalise',version_id:d.version_id,note:common.review_note,...(self?{self_approval_reason:common.self_approval_reason}:{})}));
  if(!r.ok)return r;
  const extra=r.out?.not_proposed_now||[];
  return {ok:true,out:{record_ref:String(d.version_id),note:(keep?'Chart is final':'Nothing is outstanding')+(extra.length?`. ${extra.length} account${extra.length===1?' is':'s are'} no longer proposed for this client (${extra.slice(0,4).join(', ')}); consider a new version`:'')}};
 }
 const r=await attempt(tx,keep,t=>clientChoicesAction(t,a,{action:'client_setup_returns_choose',client_id:c.client_id,return_code:row.input.return_code,effective_from:common.effective_from,note:common.note}));
 if(!r.ok)return r;
 return {ok:true,out:{record_ref:String(r.out?.selection_id||(keep?'':'preview')),note:keep?null:'Would be chosen'}};
}

export async function bulkSetupAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(!LEADERS.includes(a.category_code))fail(403,'A Manager or Partner sets up several clients at once.');

 if(p.action==='bulk_setup_options'){
  const clients=await tx`select c.client_id,c.company_name,coalesce((select json_agg(json_build_object('firm_id',f.firm_id,'legal_name',f.legal_name) order by f.legal_name) from erp_private.client_firm_links l join erp_private.firms f on f.firm_id=l.firm_id where l.client_id=c.client_id and l.deleted_at is null and f.deleted_at is null),'[]'::json) firms,
   (select json_build_object('prepared_by_me',v.prepared_by=${a.staff_id}) from erp_private.client_chart_versions v where v.client_id=c.client_id and v.status='Draft' limit 1) chart_waiting,
   exists(select 1 from erp_private.client_chart_provisional x where x.client_id=c.client_id and x.status='Open') chart_provisional,
   (select case when not exists(select 1 from erp_private.client_chart_provisional x where x.version_id=v.version_id) then (v.reviewed_at at time zone 'Africa/Nairobi')::date::text end from erp_private.client_chart_versions v where v.client_id=c.client_id and v.status='Approved' order by (v.effective_from<=${today()}::date) desc,case when v.effective_from<=${today()}::date then v.effective_from end desc,v.effective_from,v.reviewed_at desc limit 1) chart_untracked_approved_on
   from erp_private.clients c where c.deleted_at is null and c.service_status='Active' and c.record_status<>'Archived' order by c.company_name`;
  const templates=await tx`select t.template_id,t.template_code,t.version,t.name,(select d.effective_from::text from erp_private.service_template_dates d where d.template_id=t.template_id order by d.recorded_at desc,d.date_id desc limit 1) effective_from,(select d.last_reviewed::text from erp_private.service_template_dates d where d.template_id=t.template_id order by d.recorded_at desc,d.date_id desc limit 1) last_reviewed,coalesce((select json_agg(json_build_object('service_code',s.service_code,'service_name',v.service_name) order by s.service_code) from erp_private.service_template_services s join erp_private.services v using(service_code) where s.template_id=t.template_id),'[]'::json) services from erp_private.service_templates t where t.status='Approved' order by t.template_code`;
  const staff=await tx`select staff_id,full_name,category_code,firm_id from erp_private.assignment_candidates()`;
  const services=await tx`select service_code,service_name from erp_private.services where is_active order by service_name`;
  return {services,operations:Object.entries(OPERATIONS).map(([code,label])=>({code,label})),max_rows:MAX_ROWS,clients,templates,staff,returns:RETURN_CODES.map((c:string)=>({return_code:c,label:RETURNS[c as keyof typeof RETURNS].label})),
   note:'Each client is checked on its own. Clients that pass are set up through the same rules as a single client; the others are listed with the reason. Nothing is approved or posted.'};
 }
 if(p.action==='bulk_setup_runs_read'){
  const runs=await tx`select r.run_id,r.operation,r.row_count,r.applied_count,r.skipped_count,r.created_at,erp_private.staff_name(r.created_by) created_by_name from erp_private.bulk_setup_runs r order by r.created_at desc limit 50`;
  return {runs:runs.map((r:any)=>({...r,operation_label:OPERATIONS[r.operation as keyof typeof OPERATIONS]}))};
 }
 // Quality review: every Partner self-approval override (charts, tax profiles, opening TBs), newest first.
 if(p.action==='bulk_setup_self_approvals_read')return await selfApprovalList(tx,p);
 // Follow-up list: every provisional chart approval, the open ones first, with what was outstanding then, what is outstanding now, and each step taken.
 if(p.action==='bulk_setup_provisional_read'){
  const list=await tx`select x.version_id,x.client_id,c.company_name,x.status,x.reason,x.outstanding,x.follow_up_on::text follow_up_on,x.approved_at,erp_private.staff_name(x.approved_by) approved_by_name,v.effective_from::text effective_from,v.prepared_by,erp_private.staff_name(v.prepared_by) prepared_by_name,v.self_approval_override_id is not null self_approved,
    exists(select 1 from erp_private.client_chart_versions n where n.client_id=x.client_id and n.status='Approved' and n.version_id<>x.version_id and n.reviewed_at>v.reviewed_at) newer_version,
    coalesce((select json_agg(json_build_object('event_type',e.event_type,'actor_name',erp_private.staff_name(e.actor_staff_id),'note',e.note,'own_work_reason',e.own_work_reason,'created_at',e.created_at) order by e.created_at) from erp_private.client_chart_provisional_events e where e.version_id=x.version_id),'[]'::json) events
   from erp_private.client_chart_provisional x join erp_private.clients c using(client_id) join erp_private.client_chart_versions v using(version_id) order by (x.status='Open') desc,x.follow_up_on,c.company_name limit 500`;
  const now=today(),rows=[];
  for(const r of list)rows.push({...r,prepared_by_me:r.prepared_by===a.staff_id,now_outstanding:r.status==='Open'?await outstandingFor(tx,r.client_id,r.effective_from):[],overdue:r.status==='Open'&&r.follow_up_on<now});
  return {rows,note:'A provisional chart is in use, but final client reports stay blocked until it is made final. Tax returns are never held.'};
 }
 if(p.action==='bulk_setup_run_read'){
  const id=uuid(p.run_id);const run=(await tx`select r.*,erp_private.staff_name(r.created_by) created_by_name from erp_private.bulk_setup_runs r where r.run_id=${id}`)[0];if(!run)fail(404,'That run was not found.');
  const rows=await tx`select row_no,client_id,client_label,item,outcome,reason,record_ref from erp_private.bulk_setup_rows where run_id=${id} order by row_no`;
  return {run:{...run,operation_label:OPERATIONS[run.operation as keyof typeof OPERATIONS]},rows,summary:summarise(rows)};
 }

 const exp=expandRun(p);if(exp.problem)fail(400,exp.problem);
 const common={...exp.common},rows=exp.rows;
 const prepared=common.rule_based?{...common,excluded:protectedSetupClients()}:common;
 if(p.action==='bulk_setup_preview'){
  const results=[];
  for(const row of rows){const r=await runRow(tx,a,prepared,row,false);results.push(previewVerdict(row,r.ok,r.ok?r.out:{reason:r.reason}));}
  return {preview:true,operation:common.operation,results,summary:summarise(results)};
 }
 // bulk_setup_apply: every row is checked again as it is applied; the preview is never trusted.
 if(p.confirm!==true)fail(400,'Check the preview and confirm before applying.');
 if(['CHART_APPROVE','CHART_PROVISIONAL'].includes(common.operation)&&!common.books_pack_reviewed)fail(400,'Confirm that you reviewed the Books set-up pack (stock settings, stock categories and VAT categories) for these charts before approving.');
 await tx`select pg_advisory_xact_lock(hashtextextended(${a.staff_id+':bulk-setup'},0))`;
 const results=[];
 for(const row of rows){const r=await runRow(tx,a,prepared,row,true);results.push(verdict(row,r.ok,r.ok?r.out:{reason:r.reason}));}
 const sum=summarise(results);
 const run=(await tx`insert into erp_private.bulk_setup_runs(operation,parameters,row_count,applied_count,skipped_count,created_by) values(${common.operation},${tx.json({...common,rows:rows.length})},${results.length},${sum.applied},${sum.skipped},${a.staff_id}) returning run_id`)[0];
 for(const r of results){
  await tx`insert into erp_private.bulk_setup_rows(run_id,row_no,client_id,client_label,item,outcome,reason,record_ref) values(${run.run_id},${r.row_no},${r.client_id},${r.client_label},${r.item},${r.outcome},${r.reason},${r.record_ref})`;
 }
 return {applied:true,run_id:run.run_id,operation:common.operation,results,summary:sum};
}
