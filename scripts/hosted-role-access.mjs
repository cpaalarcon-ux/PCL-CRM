import {checkListViews} from './staging-list-views.mjs';
import {checkTimeViews,timeRefusals} from './staging-time-views.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {build} from './build-site.mjs';
import {releaseIdentity} from './release-identity.mjs';
import {sectionsForView,CORE_DATA,SUITE_SECTION_KEYS} from '../staff-section-data.mjs';
import {stagingTarget} from './pr627-staging.mjs';
import {failureReasonFor} from './safe-failure-reason.mjs';
import {requirePublishedStagingIdentity,requireStagingPreviewRef} from './published-staging-identity.mjs';
import {limits,performanceLimit} from './uat-performance-limits.mjs';
import {hasFront} from '../staff-section-front.mjs';

const criticalOnly=process.env.PCL_CRITICAL_ONLY==='1';
const roles=['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN'];
const {page:pageURL,api,key,file,isolated}=stagingTarget();
const origin=new URL(pageURL).origin;
const release=releaseIdentity({environment:'staging'});
const candidateRequired=process.env.GITHUB_EVENT_NAME==='pull_request'||(process.env.GITHUB_REF_NAME==='main'&&process.env.GITHUB_EVENT_NAME!=='workflow_run');
async function requirePublishedCandidate(){
 requireStagingPreviewRef({page:pageURL,release,candidateRequired});
 await requirePublishedStagingIdentity({page:pageURL,api,key,release});
 requireStagingPreviewRef({page:pageURL,release,candidateRequired});
}
const missing=roles.filter(role=>!process.env['UAT_'+role+'_LOGIN']||!process.env['UAT_'+role+'_PASSWORD']);
if(missing.length)throw Error('Mandatory fictional staging accounts missing: '+missing.join(', ')+'. Configure the corresponding UAT role secrets.');
// The staging deploy may still be starting. Shared staging requires exact published HTML, manifest, preview ref and backend.
let matched=false;
for(let elapsed=0;elapsed<=600;elapsed+=15){
  try {
    if(!isolated){await requirePublishedCandidate();matched=true;break;}
    const r=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json',apikey:key,Origin:origin},body:JSON.stringify({action:'release_info'}),signal:AbortSignal.timeout(15000)});
    const info=await r.json();
    if(r.ok&&info.commit===release.commit&&info.build===release.build){matched=true;break;}
  }catch{}
  if(elapsed<600)await new Promise(r=>setTimeout(r,15000));
}
if(!matched)throw Error('Staging identity is not the exact CI checkout; role verification cannot pass.');
console.log(isolated?'Exact isolated backend checked; local build is not published Pages evidence.':'PASS published staging HTML, frontend manifest and backend match the exact candidate.');
// Check every UAT login before the long browser suite. No record mutation and
// no credentials, identities or response bodies are written to CI logs.
let reportRead=null,gatesRead=null;
for(const role of roles){
 const post=async(payload,token,ms=20000)=>{
  // Same region pin as the staff app (staff-pilot.mjs), so timings match what staff see instead of a far-away runner.
  const headers={'Content-Type':'application/json',apikey:key,Origin:origin,'x-region':'ap-south-1'};
  if(token){headers.Authorization='Bearer '+token;headers['x-erp-activity-age-ms']='0';}
  const response=await fetch(api,{method:'POST',headers,body:JSON.stringify(payload),signal:AbortSignal.timeout(ms)});
  if(!response.ok)throw Error('UAT account health check failed');
  return response.json();
 };
 try{
  const login=await post({action:'login',login_id:process.env['UAT_'+role+'_LOGIN'],password:process.env['UAT_'+role+'_PASSWORD']});
  if(!login.access_token)throw Error('UAT login token missing');
  const landing=await post({action:'workspace_landing',defer_my_work:true},login.access_token);
  if(landing.me?.category_code!==role||landing.uat_client_scope!==true||!landing.access_context?.scope_stamp||!landing.me.allowed_areas?.length)
   throw Error('UAT role or scope mismatch');
  if(criticalOnly){
   const denied=[{action:'workspace_record',kind:'document',record_id:'00000000-0000-4000-8000-000000000000'}];
   if(role==='INTERN')denied.push({action:'tax_calendar_read',month:'2026-12'},{action:'vat_recon_firm'},{action:'vat_case_queue'},{action:'tax_ledger_read',client_id:'00000000-0000-4000-8000-000000000000'},...(reportRead?[reportRead]:[]),...(gatesRead?[gatesRead]:[]),{action:'document_index_suggest',document_ids:['00000000-0000-4000-8000-000000000000']},{action:'v3_activities_stock_dates_read',client_id:'00000000-0000-4000-8000-000000000000'});
   // Approval evidence register. Every reference below is made up, so a leader's full-size preview must be refused
   // because the records do not exist (403), not because of its size (413). A preview never saves anything.
   const fakeId=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
   const evidenceBatch={schema_version:1,batch_ref:'UAT-PREVIEW-ONLY',review_date:'2026-12-29',source_ref:'Fictional acceptance check',rows:Array.from({length:100},(_,n)=>({section_id:fakeId(n+1),event_id:fakeId(n+1001),expected_revision:'1',expected_section_digest:'0'.repeat(32),outcome:'held',basis:'insufficient_evidence',note:'Fictional acceptance check. '.repeat(20).trim(),evidence:[],expected_kyc_revision:null}))};
   denied.push({action:'client_setup_evidence_preview',batch:evidenceBatch});
   if(!['PARTNER','MANAGER'].includes(role))denied.push({action:'client_setup_evidence_list'});
   else{const register=await post({action:'client_setup_evidence_list'},login.access_token);if(!Array.isArray(register.rows)||typeof register.more!=='boolean')throw Error('Approval evidence register response invalid');}
   if(!['PARTNER','MANAGER'].includes(role))denied.push({action:'workspace_section',section:'finance_registers'},{action:'workspace_section',sections:['timesheet_register','finance_registers']},{action:'workspace_section',section:'finance_registers',kind:'invoice_page',page:0});
   // Finance lists: every quick view answers, its count agrees with its total, and the Excel file holds the same rows. Reads only.
   if(['PARTNER','MANAGER'].includes(role)){
    const list=async(kind,view,more={})=>post({action:'workspace_section',section:'finance_registers',kind,page:0,filters:{view},...more},login.access_token,20000),times=[];
    let slow=['',0];
    const timed=async(run,name)=>{const at=Date.now(),r=await run(),ms=Date.now()-at;times.push(ms);if(ms>slow[1])slow=[name,ms];return r;};
    const all=(await timed(()=>list('invoice_page','all'),'invoices all (first read)')).invoice_page;
    for(const view of ['outstanding','overdue','paid','draft','unpaid','part_paid','pending','recurring','not_due','no_due_date','part_credited','fully_credited','cancelled']){
     const r=(await timed(()=>list('invoice_page',view),'invoices '+view)).invoice_page;
     if(all.counts[view]!==null&&(r.total!==(all.counts[view]??0)||r.rows.length>25))throw Error('Invoice view '+view+' does not agree with its count');
    }
    for(const [register,views] of [['credit_notes',['all','draft','issued']],['receipts',['all','received','reversed']],['recurring_fees',['all','active','due']],['advances',['all','left']],['project_budgets',['all']]])
     for(const view of views){const r=(await timed(()=>list('finance_page',view,{register}),register+' '+view)).finance_page;if(r.register!==register||r.counts?.[view]!=null&&r.total!==r.counts[view])throw Error('Finance list '+register+' '+view+' does not agree with its count');}
    const file=(await list('invoice_export','outstanding')).file;
    if(file.rows!==(all.counts.outstanding??0)||!/^PCL_[A-Za-z_]+_\d{4}-\d{2}-\d{2}\.xlsx$/.test(file.file_name))throw Error('Finance list file is not the list shown');
    times.sort((x,y)=>x-y);console.log('PASS '+role+': Finance list views agree with their counts and file ('+all.total+' invoices); middle '+times[times.length>>1]+' ms, slowest '+slow[1]+' ms ('+slow[0]+')');
    const lists=await checkListViews(payload=>post(payload,login.access_token,20000));
    if(lists.wrong.length){console.error('FAIL '+role+': '+lists.wrong.join('; '));throw Error('A work list view does not answer or does not agree with its count');}
    console.log('PASS '+role+': '+lists.views+' work list views agree with their counts; middle '+lists.middle+' ms, slowest '+lists.slowest.join(', ')+(lists.loose.length?'; no count to compare: '+lists.loose.join(', '):''));
   }else denied.push({action:'workspace_section',section:'finance_registers',kind:'invoice_export',page:0,filters:{view:'all'}},{action:'workspace_section',section:'finance_registers',kind:'finance_export',register:'receipts',page:0,filters:{view:'all'}});
   // Year completion and readiness registers: reads only, for Managers and Partners.
   for(const [action,year] of [['work_year_completion',2026],['work_year_readiness',2027]]){
    if(!['PARTNER','MANAGER'].includes(role)){denied.push({action,year});continue;}
    const at=Date.now(),register=await post({action,year},login.access_token,20000);
    if(register.year!==year||!Array.isArray(register.rows)||!register.rows.length||register.totals?.stages?.length!==register.stages.length||register.rows.some(r=>register.stages.some(s=>!r.cells?.[s.key]?.state)))throw Error('Year register response invalid');
    console.log('PASS '+role+': '+action+' read on staging ('+register.rows.length+' clients) in '+(Date.now()-at)+' ms');
   }
   // The single review list: one read, for everyone who prepares or decides work.
   if(['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(role)){
    const at=Date.now(),list=await post({action:'work_review_list',year:2026,status:'open'},login.access_token,20000);
    if(!Array.isArray(list.rows)||list.rows.length>list.page||list.total<list.rows.length||!list.labels?.states?.length||list.total!==list.labels.states.slice(0,4).reduce((n,x)=>n+(list.states[x]||0),0))throw Error('Review list response invalid');
    console.log('PASS '+role+': work_review_list read on staging ('+list.total+' open records) in '+(Date.now()-at)+' ms');
   }else denied.push({action:'work_review_list',year:2026});
   // Preparing the next year: a preview saves nothing. It is for Managers and Partners.
   if(!['PARTNER','MANAGER'].includes(role))denied.push({action:'work_year_prepare_read',year:2027,client_ids:['00000000-0000-4000-8000-000000000000']});
   // Working hours, attendance corrections, weekly timesheets, overtime and the time report: reads only.
   denied.push(...timeRefusals(role));
   const time=await checkTimeViews(payload=>post(payload,login.access_token,20000),role);
   if(time.wrong.length){console.error('FAIL '+role+': '+time.wrong.join('; '));throw Error('A time or attendance page does not answer as expected');}
   console.log('PASS '+role+': '+time.views+' time and attendance reads; middle '+time.middle+' ms, slowest '+time.slowest.join(', '));
   for(const payload of denied){
    const r=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json',apikey:key,Origin:origin,Authorization:'Bearer '+login.access_token,'x-erp-activity-age-ms':'0'},body:JSON.stringify(payload),signal:AbortSignal.timeout(20000)});
    if(![403,404].includes(r.status))throw Error('Restricted read did not fail closed');
   }
   if(['ASSISTANT','MANAGER','PARTNER'].includes(role)){
    const followups=await post({action:'communication_followup_list'},login.access_token);
    if(!Array.isArray(followups.items))throw Error('Follow-up list response invalid');
    // VAT reconciliation after filing: reads only. Nothing is recorded, decided or exported.
    const vatFirm=await post({action:'vat_recon_firm'},login.access_token);
    if(!Array.isArray(vatFirm.rows)||vatFirm.months!==12)throw Error('VAT reconciliation list response invalid');
    const vatQueue=await post({action:'vat_case_queue',view:'All open'},login.access_token);
    if(!Array.isArray(vatQueue.rows)||!Array.isArray(vatQueue.amendments))throw Error('VAT case list response invalid');
    if(!isolated){
     const projectId=process.env.UAT_PROJECT_ID,clientId=process.env.UAT_CLIENT_ID;
     if(!projectId||!clientId)throw Error('Fictional ledger fixture not configured');
     const ledger=await post({action:'ledger_periods',project_id:projectId},login.access_token);
     if(!Array.isArray(ledger.periods)||!ledger.periods.length||ledger.periods.some(p=>p.project_id!==projectId||p.client_id!==clientId))throw Error('Fictional ledger scope invalid');
     const vat=await post({action:'vat_recon_read',client_id:clientId,year:new Date().getUTCFullYear()},login.access_token);
     if(vat.client?.client_id!==clientId||!Array.isArray(vat.findings)||vat.months.some(m=>m.covered&&!m.filed)||(!vat.rule_approved&&vat.totals.available!==0))throw Error('VAT reconciliation response invalid');
     console.log('PASS '+role+': VAT reconciliation read on staging ('+vat.months.length+' months, '+vat.finding_count+' findings).');
     // Closing 2026, preparing 2027, stock dates and the document register. Reads and previews only: no year is closed, and nothing is drafted or saved.
     const check=(ok,name)=>{if(!ok){console.error('FAIL '+role+': '+name);throw Error(name);}};
     const step=async(name,payload,ms=30000)=>{const at=Date.now();try{return [await post(payload,login.access_token,ms),Date.now()-at];}catch{console.error('FAIL '+role+': '+name+' was refused or took too long ('+(Date.now()-at)+' ms)');throw Error(name);}};
     const y2026=ledger.periods.find(p=>String(p.ends_on).slice(0,4)==='2026');check(y2026,'the fictional project has no 2026 accounting year');
     gatesRead={action:'ledger_year_gates_read',project_id:projectId,period_id:y2026.period_id};
     const [gates,gatesMs]=await step('closing checks',gatesRead,90000);
     check(gates.gates?.length===6&&gates.gates.every(g=>g.checks?.length)&&Array.isArray(gates.closures)&&(role==='ASSISTANT'?!gates.can.ask&&!gates.can.decide:true)&&(role==='PARTNER'||!gates.can.reopen),'closing checks response invalid');
     const [dates]=await step('stock dates',{action:'v3_activities_stock_dates_read',client_id:clientId});
     check(dates.client?.client_id===clientId&&Array.isArray(dates.policies),'stock dates response invalid');
     const [projectTax]=await step('tax area of a project',{action:'tax_area_read',client_id:clientId,pane:'Notices',page:0,project_id:projectId});
     check(!ledger.project_year||String(projectTax.financial_year?.ends_on).slice(0,4)===String(ledger.project_year),'the tax area opens another year than the project');
     let prepareMs=null;
     if(['PARTNER','MANAGER'].includes(role)){
      const [next,ms]=await step('preview of preparing 2027',{action:'work_year_prepare_read',year:2027,client_ids:[clientId]},60000);prepareMs=ms;
      check(next.saved===false&&next.rows?.length===1&&next.rows[0].steps.length>0&&next.totals.made===0,'preview of preparing 2027 invalid');
     }
     const register=async(index,query='')=>(await step('document register',{action:'workspace_section',section:'document_register',page:0,kind:'Evidence',client_id:clientId,query,...(index?{index}:{})}))[0];
     const every=await register(null),none=await register({state:'none'}),year=await register({month:'2026'}),conflict=await register({state:'conflict'});
     check([every,none,year,conflict].every(r=>Number.isInteger(r.document_page?.total)&&r.core.documents.every(x=>x.client_id===clientId))&&[none,year,conflict].every(r=>r.document_page.total<=every.document_page.total),'document register filters invalid');
     if(every.core.documents.length){const [hint]=await step('document suggestion',{action:'document_index_suggest',document_ids:[every.core.documents[0].document_id]});check(hint.items?.length===1&&hint.types?.length,'document suggestion invalid');}
     console.log('PASS '+role+': closing checks of 2026 in '+gatesMs+' ms'+(prepareMs===null?'':', preview of 2027 in '+prepareMs+' ms')+', stock dates, project tax year and document register ('+every.document_page.total+' documents) read on staging.');
     // Monthly tax ledger: read only. Nothing is recorded or signed off.
     const taxLedger=await post({action:'tax_ledger_read',client_id:clientId,year:new Date().getUTCFullYear()},login.access_token);
     if(taxLedger.client_id!==clientId||!Array.isArray(taxLedger.periods)||taxLedger.can_sign!==['PARTNER','MANAGER'].includes(role)||taxLedger.periods.some(p=>p.approved&&!Number.isFinite(p.balance)))throw Error('Tax ledger response invalid');
     console.log('PASS '+role+': monthly tax ledger read on staging ('+taxLedger.periods.length+' periods).');
     // The client tax report preview is read only: it registers nothing and posts nothing.
     const today=new Date().toISOString().slice(0,10),started=ledger.periods.filter(p=>String(p.starts_on).slice(0,10)<=today).sort((a,b)=>String(b.starts_on).localeCompare(String(a.starts_on)))[0];
     if(!started)throw Error('No started fictional ledger year');
     reportRead={action:'ledger_ctr_read',project_id:projectId,period_id:started.period_id,basis:'month'};
     // The preview builds the whole year's ledger and report checks, so it gets longer than a list read.
     const reportStarted=Date.now(),report=await post(reportRead,login.access_token,90000);
     if(report.page?.sections?.length!==6||report.client_id!==clientId||report.send_needs_confirmation!==true)throw Error('Client tax report preview invalid');
     console.log('PASS client tax report preview '+role+' in '+(Date.now()-reportStarted)+' ms');
    }
   }
   console.log('PASS critical restricted reads '+role);
  }
  if(criticalOnly)await post({action:'logout'},login.access_token);
  console.log('UAT ACCOUNT HEALTH PASS '+role);
 }catch{throw Error('UAT account health check failed: '+role);}
}
const out=isolated?build({env:'staging',file,out:'dist-hosted-role-uat'}).out:null;
const browser=await chromium.launch();
const contentType=file=>({'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml'}[path.extname(file)]||'application/octet-stream');
async function requireBrowserIdentity(page){
 const identity=await page.evaluate(()=>({commit:document.documentElement.dataset.releaseCommit,build:document.documentElement.dataset.build}));
 if(new URL(page.url()).origin!==origin||identity.commit!==release.commit||identity.build!==release.build)
  throw Error('Browser document is not the exact staging candidate');
}
let failed=false;
const permittedFictionalRecords={task:null,project:null,document:null};
// Temporary staging-only waiver owned by the repository owner; review by 22 Feb 2027.
// The financial-year save gate remains strict to preserve one-time write evidence.
const performanceWaiverExpires=Date.parse('2027-02-22T15:35:00Z');
let waivedPerformanceCount=0;
function timing(role,kind,view,ms){
 const limit=performanceLimit(role,kind,view),pass=Number.isFinite(ms)&&ms>=0&&ms<limit;
 const waived=!pass&&Number.isFinite(ms)&&ms>=0&&kind!=='save'&&Date.now()<performanceWaiverExpires;
 console.log((pass?'PERF PASS ':waived?'PERF WAIVED ':'PERF FAIL ')+role+' '+kind+' '+view+' '+ms+'ms (limit '+limit+'ms)');
 if(waived)waivedPerformanceCount++;else if(!pass)failed=true;
}
// Staging-only failure evidence. Keep headers, bodies, identities and URLs out of logs.
// Fixed labels, numeric timing fields and random diagnostic trace IDs only.
const traceActions=new Set(['tax_calendar_read','login','workspace_landing','workspace','workspace_section','workspace_context','discussion_badge','discussion_list','presence_heartbeat','release_info','ledger_periods','ledger_read']);
const tracePhases=/^(?:rate_limit|auth_user|session_touch|scoped_connection|scoped_claims|scoped_actor|permissions|landing_context|landing_tasks|core_snapshot|suite_snapshot|policies|vault_access|section_context|prior_billing_access|finance_invoice_page|response_serialization|action_total|total);dur=[0-9]+$/;
const diagnosticId=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v)?v:undefined;
const timingNumber=v=>Number.isFinite(v)&&v>=0?Math.round(v):undefined;
function safeRequestTiming(action,status,headers,t){
 if(!traceActions.has(action))return null;
 const phases=String(headers['server-timing']||'').split(',').map(x=>x.trim()).filter(x=>tracePhases.test(x)).slice(0,25);
 return {action,status,started:timingNumber(t.startTime),response_ms:timingNumber(t.responseStart),
  request_start_ms:timingNumber(t.requestStart),response_end_ms:timingNumber(t.responseEnd),
  trace:diagnosticId(headers['x-pcl-uat-trace']),edge_request:diagnosticId(headers['sb-request-id']),phases};
}
const sameEndpoint=u=>{try{const x=new URL(u);return x.origin+x.pathname===api;}catch{return false;}};
const safeFailureReason=failureReasonFor(fs.readFileSync(new URL(import.meta.url),'utf8'));
function failedColdTrace(role,view,ms,started,entries){
 const records=entries.filter(x=>x.started!=null&&x.started>=started-10000).slice(-40)
  .map(({started:at,...record})=>({...record,offset_ms:at-started}));
 console.log('PERF FAILED PATH '+JSON.stringify({role,view,ms,limit:performanceLimit(role,'cold',view),started_utc:new Date(started).toISOString(),records}));
}

// The authorised 2030 to 2036 writes already exist. On 1 January 2027 the owner authorised exactly one
// additional fictional year for closing 2026 and opening 2027, because it changes two save-critical files
// (staff-ledger.mjs and ledger-actions.ts). That is 2037 on this dedicated fictional staging client.
// Never retry a write automatically or create any other year. Once saved, future runs are read-only.
const yearFixture={clientId:'f1c4538f-f94f-4834-86e2-223ad034082d',projectId:'5de54ecc-7972-40d4-8ab9-1de0b5b950f1',name:'UAT Fictional Mlima Hardware Limited',starts:'2037-01-01',ends:'2037-12-31'};
// Populate only from the actual, independently verified 2037 staging browser save.
// The 2030 to 2036 timings are not evidence for the changed accounting page and server code.
// The authorised one-time 2037 save, observed in CI run 53165439716 (job 164635844776, 524 ms,
// one write, independent read-back). Source hashes are checked again on every run.
const recordedYearSaveEvidence={"ms":524,"commit":"1ef75e7612c65e3c5234b8f9002c616577895445","writes":1,"readback":true,"run":"53165439716","blobs":{"staff-client-year-save-flow.mjs":"8a60727eaf1f9ad2dea1fe3358de5489b5792715","staff-ledger.mjs":"99e3af789b3e86cd6eb6aa6fec3360e343b8f6a6","supabase/functions/staff-workspace-v12/ledger-actions.ts":"94672fda76e887b195316c9372de13144c42498e"},"modalSha256":"eff8b481e869ea4bc7b79f987c906b79c3043ab0d60c4ed0d78f0c90276cfd9f"};
const runtimeEvidenceFile=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP&&process.env.PCL_YEAR_EVIDENCE_FILE===path.join(process.env.RUNNER_TEMP,'pcl-uat-year-evidence.json')?process.env.PCL_YEAR_EVIDENCE_FILE:null;
const upstreamEvidenceFile=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP&&process.env.PCL_YEAR_UPSTREAM_FILE===path.join(process.env.RUNNER_TEMP,'pcl-upstream-year-proof','pcl-uat-year-evidence.json')?process.env.PCL_YEAR_UPSTREAM_FILE:null;
let yearSaveEvidence=recordedYearSaveEvidence;
if(!yearSaveEvidence&&upstreamEvidenceFile&&fs.existsSync(upstreamEvidenceFile)){yearSaveEvidence=JSON.parse(fs.readFileSync(upstreamEvidenceFile,'utf8'));}
if(!yearSaveEvidence&&runtimeEvidenceFile&&fs.existsSync(runtimeEvidenceFile)){
 const previous=JSON.parse(fs.readFileSync(runtimeEvidenceFile,'utf8'));
 if(previous.commit===release.commit&&previous.run===process.env.GITHUB_RUN_ID&&previous.writes===1&&previous.readback===true)yearSaveEvidence=previous;
}
function saveCriticalIdentity(){
 const files=['staff-client-year-save-flow.mjs','staff-ledger.mjs','supabase/functions/staff-workspace-v12/ledger-actions.ts'];
 const blobs=Object.fromEntries(files.map(file=>{const bytes=fs.readFileSync(file);return [file,createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')];}));
 const modal=fs.readFileSync('staff-pilot.mjs','utf8').match(/function modal\(title,html,submit,afterSave,[\s\S]*?(?=async function editClient\()/)?.[0];
 return {blobs,modalSha256:modal?createHash('sha256').update(modal).digest('hex'):null};
}
function verifiedHistoricalYearSave(){
 const actual=saveCriticalIdentity();
 return !!yearSaveEvidence&&Number.isFinite(yearSaveEvidence.ms)&&yearSaveEvidence.ms>=0&&yearSaveEvidence.ms<limits.save&&yearSaveEvidence.writes===1&&yearSaveEvidence.readback===true&&/^[a-f0-9]{40}$/.test(yearSaveEvidence.commit||'')&&!!actual.modalSha256&&yearSaveEvidence.modalSha256===actual.modalSha256&&Object.entries(actual.blobs).every(([file,hash])=>yearSaveEvidence.blobs?.[file]===hash);
}
let saveMeasured=false;
async function measureFictionalYearSave(){
  const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();
  const fixture=yearFixture;
  let phase='staging identity',writes=0,writeAuthorized=false;
  const isAction=(r,action)=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&r.request().postDataJSON()?.action===action;
  const overlaps=p=>String(p.starts_on).slice(0,10)<=fixture.ends&&String(p.ends_on).slice(0,10)>=fixture.starts;
  // Failure evidence only: action names, timings, status and diagnostic IDs. A request
  // with no answer is listed as pending, so a slow server and an unsent request differ.
  const gateRequests=new Map();
  page.on('request',r=>{try{
    if(!sameEndpoint(r.url())||r.method()!=='POST')return;
    const action=r.postDataJSON()?.action;if(!traceActions.has(action))return;
    gateRequests.set(r,{action,sent:Date.now()});if(gateRequests.size>40)gateRequests.delete(gateRequests.keys().next().value);
  }catch{/* diagnostics must never alter acceptance checks */}});
  page.on('response',r=>{try{
    const x=gateRequests.get(r.request());if(!x)return;
    const d=safeRequestTiming(x.action,r.status(),r.headers(),r.request().timing());
    Object.assign(x,{status:r.status(),answered_ms:Date.now()-x.sent,response_ms:d?.response_ms,edge_request:d?.edge_request,trace:d?.trace,phases:d?.phases});
  }catch{/* diagnostics must never alter acceptance checks */}});
  try{
    if(isolated) await context.route(origin+'/**',async route=>{
      const url=new URL(route.request().url());let file=path.resolve(out,'.'+decodeURIComponent(url.pathname));
      if(!path.extname(file))file+='.html';
      if(!file.startsWith(out+path.sep)||!fs.existsSync(file))return route.fulfill({status:404});
      return route.fulfill({status:200,contentType:contentType(file),headers:{'Cache-Control':'no-store'},body:fs.readFileSync(file)});
    });
    await context.route(api,async route=>{
      if(route.request().method()==='POST'){
        const p=route.request().postDataJSON();
        if(p?.action==='ledger_period_create'){
          if(!writeAuthorized||writes!==0||p.project_id!==fixture.projectId||p.starts_on!==fixture.starts||p.ends_on!==fixture.ends){
            console.error('UAT year guard refused unexpected write');return route.abort('blockedbyclient');
          }
          writes++;writeAuthorized=false;
        }
      }
      return route.continue();
    });
    phase='fictional Partner sign-in';await page.goto(pageURL);await requireBrowserIdentity(page);
    await page.locator('[name="login_id"]').fill(process.env.UAT_PARTNER_LOGIN);
    await page.locator('#loginForm [name="password"]').fill(process.env.UAT_PARTNER_PASSWORD);
    const landing=page.waitForResponse(r=>isAction(r,'workspace_landing'),{timeout:45000});
    await page.locator('#loginForm button[type="submit"]').click();
    const ld=await (await landing).json();
    if(ld.me?.category_code!=='PARTNER'||!ld.uat_client_scope||!ld.access_context)throw Error('No fictional staging scope');
    await page.locator('body.workspace-active #topNav .top-item').first().waitFor({timeout:45000});
    phase='dedicated fictional project';
    const url=new URL(pageURL);url.hash=new URLSearchParams({project:fixture.projectId,tab:'Accounting'}).toString();
    const workspace=page.waitForResponse(r=>isAction(r,'workspace'),{timeout:60000});
    await page.goto(url.toString());await requireBrowserIdentity(page);
    const wd=await (await workspace).json();
    if(!wd.uat_client_scope||wd.me?.category_code!=='PARTNER'||!wd.clients?.some(c=>c.client_id===fixture.clientId&&c.company_name===fixture.name)||!wd.projects?.some(p=>p.project_id===fixture.projectId&&p.client_id===fixture.clientId))throw Error('Fixture identity mismatch');
    const tab=page.locator('[data-v6="project-tab"][data-tab="Accounting"]');
    await tab.waitFor({timeout:60000});
    if(await tab.getAttribute('aria-selected')!=='true')await tab.click();
    phase='check all existing client accounting years';
    const periods=page.waitForResponse(r=>isAction(r,'ledger_periods'),{timeout:60000});
    // Leaders send ledger_read to the same function with ?forceFunctionRegion=ap-south-1 (staff-read-routing.mjs).
    const ledgerRead=page.waitForResponse(r=>sameEndpoint(r.url())&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='ledger_read',{timeout:60000});
    ledgerRead.catch(()=>{});
    await page.locator('[data-ledger="open"][data-id="'+fixture.projectId+'"]').click();
    const before=await (await periods).json();
    if(!Array.isArray(before.periods)||!before.periods.length||before.periods.some(p=>p.client_id!==fixture.clientId||p.project_id!==fixture.projectId))throw Error('Unexpected financial-year scope');
    for(const year of [2026,2027,2028,2029,2030,2031,2032,2033,2034,2035,2036]){
      const start=year+'-01-01',end=year+'-12-31';
      if(before.periods.filter(p=>String(p.starts_on).slice(0,10)===start&&String(p.ends_on).slice(0,10)===end).length!==1)throw Error('Fictional financial year missing or duplicated');
    }
    const existing=before.periods.filter(overlaps);
    if(existing.length>1||existing.some(p=>String(p.starts_on).slice(0,10)!==fixture.starts||String(p.ends_on).slice(0,10)!==fixture.ends))throw Error('2037 overlap or incorrect dates');
    const latest=String(before.client?.latest_client_period_end).slice(0,10);
    if(latest!==(existing.length?fixture.ends:'2036-12-31'))throw Error('Unexpected latest fictional year');
    const chronological=before.periods.slice().sort((a,b)=>String(a.starts_on).localeCompare(String(b.starts_on)));
    if(chronological.some((p,i)=>i>0&&String(p.starts_on).slice(0,10)<=String(chronological[i-1].ends_on).slice(0,10)))throw Error('Overlapping accounting years');
    console.log('PASS existing fictional years read back exactly once with zero overlaps.');
    phase='open the existing accounting report';
    const report=await ledgerRead;
    console.log('UAT year accounting report HTTP '+report.status());
    if(!report.ok())throw Error('Accounting report failed');
    phase='open new financial year form';
    await page.locator('#editor[open] [data-ledger="new-period"]').waitFor({timeout:60000});
    await page.locator('#editor[open] [data-ledger="new-period"]').click({timeout:60000});
    phase='verify automatically suggested future year';
    await page.locator('#editor[open] #editForm [name="starts_on"]').waitFor({timeout:60000});
    await page.locator('#editor[open] #editForm [name="ends_on"]').waitFor({timeout:60000});
    const next=existing.length?2038:2037;
    const suggestedStart=await page.locator('#editForm [name="starts_on"]').inputValue(),suggestedEnd=await page.locator('#editForm [name="ends_on"]').inputValue();
    if(suggestedStart!==next+'-01-01'||suggestedEnd!==next+'-12-31'||writes)throw Error('Automatic next financial year suggestion is incorrect');
    console.log('PASS automatically suggested next fictional year '+next+'; no write yet.');
    if(existing.length){
      phase='verify prior independent 2037 save evidence';
      if(!verifiedHistoricalYearSave())throw Error('2037 already exists; require verified evidence from its original save, never repeat it');
      saveMeasured=true;
      if(runtimeEvidenceFile&&!fs.existsSync(runtimeEvidenceFile))fs.writeFileSync(runtimeEvidenceFile,JSON.stringify(yearSaveEvidence),{flag:'wx',mode:0o600});
      console.log('PASS prior one-time staging save '+yearSaveEvidence.ms+'ms (verified run '+(yearSaveEvidence.run||yearSaveEvidence.job)+'); unchanged save-critical code, exact independent current read-back; no repeated write.');
      return;
    }
    phase='one-time authorised 2037 save';
    if(isolated||!candidateRequired||process.env.GITHUB_ACTIONS!=='true')throw Error('New year write requires the exact published CI staging candidate');
    await requirePublishedCandidate();
    await requireBrowserIdentity(page);
    const savedResponse=page.waitForResponse(r=>r.url()===api&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='ledger_period_create',{timeout:30000});
    savedResponse.catch(()=>{});
    writeAuthorized=true;
    const started=performance.now();
    await page.locator('#editorSave').click({timeout:10000});
    const saved=await savedResponse;
    console.log('UAT fictional year create HTTP '+saved.status());
    if(!saved.ok()||writes!==1)throw Error('Authorised year create did not succeed exactly once');
    const savedPeriod=await saved.json();
    await page.locator('#editor[open] #editorTitle').filter({hasText:/^Client year created$/}).waitFor({timeout:30000});
    const ms=Math.round(performance.now()-started);
    phase='independent read-back of the one-time save';
    const verified=await page.evaluate(async ({api,key,fixture})=>{
      const session=JSON.parse(localStorage.getItem('pcl-staff-session-v2')||'null');
      if(!session?.access_token)return null;
      const res=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json',apikey:key,Authorization:'Bearer '+session.access_token,'x-erp-activity-age-ms':'0'},body:JSON.stringify({action:'ledger_periods',project_id:fixture.projectId})});
      if(!res.ok)return {status:res.status};
      const data=await res.json(),periods=data.periods||[];
      const overlap=periods.filter(p=>String(p.starts_on).slice(0,10)<=fixture.ends&&String(p.ends_on).slice(0,10)>=fixture.starts);
      const sorted=periods.slice().sort((a,b)=>String(a.starts_on).localeCompare(String(b.starts_on)));
      return {status:res.status,exact:overlap.length===1&&overlap[0].client_id===fixture.clientId&&overlap[0].project_id===fixture.projectId&&String(overlap[0].starts_on).slice(0,10)===fixture.starts&&String(overlap[0].ends_on).slice(0,10)===fixture.ends,periodId:overlap[0]?.period_id,nonOverlapping:!sorted.some((p,i)=>i>0&&String(p.starts_on).slice(0,10)<=String(sorted[i-1].ends_on).slice(0,10)),latest:String(data.client?.latest_client_period_end).slice(0,10)===fixture.ends};
    },{api,key,fixture});
    if(!verified?.exact||!verified.nonOverlapping||!verified.latest||verified.periodId!==savedPeriod.period_id||writes!==1)throw Error('Independent year read-back did not match the saved record');
    const evidence={ms,commit:release.commit,writes,readback:true,run:process.env.GITHUB_RUN_ID,...saveCriticalIdentity()};
    console.log('UAT YEAR SAVE EVIDENCE '+JSON.stringify(evidence));
    timing('PARTNER','save','fictional client financial year',ms);
    saveMeasured=ms<limits.save;
    if(saveMeasured&&runtimeEvidenceFile)fs.writeFileSync(runtimeEvidenceFile,JSON.stringify(evidence),{flag:'wx',mode:0o600});
  }catch(e){
    failed=true;const failedAt=Date.now();
    console.error('FAIL fictional client-year read-back: '+phase+'; permitted writes '+writes+'; no further write attempted; reason '+JSON.stringify(safeFailureReason(e)));
    console.log('YEAR GATE FAILED PATH '+JSON.stringify({phase,records:[...gateRequests.values()].filter(x=>x.sent>=failedAt-120000).map(({sent,...x})=>({...x,pending:x.status==null,offset_ms:sent-failedAt}))}));
  }finally{await context.close();}
}
try {
  await measureFictionalYearSave();
  for(const role of (criticalOnly?[]:roles)){
    const context=await browser.newContext({serviceWorkers:'block'});
    const page=await context.newPage();
    let injectScopeMismatch=false,stage='sign-in',errors=0,landingAttempts=0,logins=0,injectLandingFailure=false,workspaceReads=0,sectionReads=0,chatLists=0,chatBadges=0,publicReleaseReads=0;
    let timeFirstReads=[],fullDocumentReads=0,documentPages=0,lastDocument=null,foreignDocument=null,lastInvoice=null,financeFirstPages=0,financeRequestedAt=0,workspaceRespondedAt=0;const statusChecks={login:null,landing:null,workspace:null,section:null,context:null,release:null};
    const requestTimings=[];
    page.on('response',async r=>{
      if(r.url()!==api||r.request().method()!=='POST')return;
      try{const p=r.request().postDataJSON();
      // Trace headers are emitted only on the staging function; log only failed paths.
      try{const detail=safeRequestTiming(p?.action,r.status(),r.headers(),r.request().timing());
      if(detail){requestTimings.push(detail);if(requestTimings.length>80)requestTimings.shift();}}catch{/* diagnostics must never alter acceptance checks */}
      const actionKey={login:'login',workspace_landing:'landing',workspace:'workspace',workspace_section:'section',workspace_context:'context',release_info:'release'}[p?.action];
      if(actionKey)statusChecks[actionKey]=r.status();
      if(!r.ok())return;
      if(p?.action==='workspace')workspaceRespondedAt=performance.now();
      if(stage==='cold authorized section finance'&&(p?.action==='workspace'||p?.action==='workspace_section'&&p.kind==='invoice_page')){
        const details=(await r.allHeaders())['server-timing']||'';
        // Only fixed phase names and numeric durations enter CI timing output.
        const phases=details.split(',').map(x=>x.trim()).filter(x=>/^(?:rate_limit|auth_user|session_touch|scoped_connection|scoped_claims|scoped_actor|core_snapshot|suite_snapshot|section_context|prior_billing_access|finance_invoice_page|response_serialization|action_total);dur=[0-9]+$/.test(x));
        if(phases.length)console.log('PERF DETAIL '+role+' cold Finance '+(p.action==='workspace'?'workspace':'invoice page')+' '+phases.join(', '));
      }
      if(p?.action==='workspace_section'&&p.section==='document_register'&&Number.isInteger(p.page)){
        const result=await r.json();if(result.core?.documents?.length){lastDocument=result.core.documents[0];foreignDocument ||= result.core.documents.find(d=>d.document_id!=='64200000-0000-4000-8000-000000000021')?.document_id||null;}
      }
      if(p?.action==='workspace_section'&&p.kind==='invoice_page'&&p.page===0&&!p.query){
        const result=await r.json();const invoice=result.invoice_page?.rows?.find(row=>!row.historical);
        if(invoice)lastInvoice={invoice_id:invoice.id};
      }}catch{}
    });
    const areaImports=new Set();
    page.on('request',r=>{const path=new URL(r.url()).pathname;if(path.endsWith('/staff-audit.mjs'))areaImports.add('audit');if(path.endsWith('/staff-leads.mjs'))areaImports.add('leads');if(path.endsWith('/staff-tax-area.mjs'))areaImports.add('tax');if(path.endsWith('/staff-team.mjs'))areaImports.add('team');if(path.endsWith('/staff-holidays.mjs'))areaImports.add('firms');if(path.endsWith('/staff-metrics.mjs'))areaImports.add('metrics');});
    page.on('pageerror',()=>errors++);
    try {
      if(isolated) await context.route(origin+'/**',async route=>{
        const url=new URL(route.request().url());
        let file=path.resolve(out,'.'+decodeURIComponent(url.pathname));
        if(!path.extname(file))file+='.html';
        if(!file.startsWith(out+path.sep)||!fs.existsSync(file))return route.fulfill({status:404});
        return route.fulfill({status:200,contentType:contentType(file),headers:{'Cache-Control':'no-store'},body:fs.readFileSync(file)});
      });
      // Simulate one transport failure only on the repeatable landing read.
      // Login and all other operations go directly to the real staging backend.
      await context.route(api,async route=>{
        if(route.request().method()==='POST'){
          const payload=route.request().postDataJSON(),action=payload?.action;
          if(action==='workspace_section'){
            if(role==='ASSISTANT'&&payload.page===0&&((payload.kind==='timesheet_page'&&payload.approvals===false)||(payload.kind==='people_page'&&payload.register==='own_leave')))
             timeFirstReads.push({kind:payload.kind,at:performance.now()});
            if(payload.sections?.includes('document_register')||payload.section==='document_register'&&payload.page===undefined)fullDocumentReads++;
            if(payload.section==='document_register'&&Number.isInteger(payload.page))documentPages++;
            if(payload.section==='finance_registers'&&payload.kind==='invoice_page'&&payload.page===0&&!payload.query&&!payload.client_id&&!payload.project_id){financeFirstPages++;financeRequestedAt=performance.now();}
          }
          if(action==='login')logins++;
          if(action==='release_info'&&!route.request().headers().authorization)publicReleaseReads++;
          if(action==='workspace')workspaceReads++;
          if(action==='discussion_list')chatLists++;
          if(action==='discussion_badge')chatBadges++;
          if(action==='workspace_section')sectionReads++;
          if(action==='workspace_context'&&injectScopeMismatch){injectScopeMismatch=false;const response=await route.fetch();if(!response.ok())return route.fulfill({response});const json=await response.json();json.scope_stamp+='-simulated-change';return route.fulfill({response,json});}
          if(action==='workspace_landing'&&payload.defer_my_work!==false){landingAttempts++;if(injectLandingFailure){injectLandingFailure=false;return route.abort('failed');}}
        }
        return route.continue();
      });
      await page.goto(pageURL);await requireBrowserIdentity(page);
      await page.locator('[name="login_id"]').fill(process.env['UAT_'+role+'_LOGIN']);
      await page.locator('#loginForm [name="password"]').fill(process.env['UAT_'+role+'_PASSWORD']);
      const homeStart=performance.now();
      const signIn=page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='login',{timeout:45000}).then(()=>performance.now());
      const landing=page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='workspace_landing',{timeout:45000});
      await page.locator('#loginForm button[type="submit"]').click();
      const lr=await landing, ld=await lr.json();
      if(!lr.ok()||ld.me?.category_code!==role||!Array.isArray(ld.me.allowed_areas)||!ld.me.allowed_areas.length||!ld.access_context?.scope_stamp||!ld.uat_client_scope)throw Error('Role landing denied or incorrect');
      await page.locator('body.workspace-active #topNav .top-item').first().waitFor({timeout:30000});
      const homeMs=Math.round(performance.now()-homeStart);
      if(landingAttempts!==1||logins!==1)throw Error('Unexpected sign-in or landing retry');
      timing(role,'home','home',homeMs);
      const signedInAt=await signIn;
      console.log('PERF DETAIL '+role+' sign-in '+Math.round(signedInAt-homeStart)+'ms, landing '+Math.round(homeStart+homeMs-signedInAt)+'ms');
      const signedOutReleaseReads=publicReleaseReads;
      const views=await page.locator('#sideNav [data-open-workspace]').evaluateAll(elements=>elements.map(e=>new URLSearchParams(e.hash.slice(1)).get('view')).filter(Boolean));
      if(role==='INTERN'&&views.includes('tax'))throw Error('Intern must not be offered the Tax workspace');
      const waitHome=()=>page.locator('body.workspace-active #topNav .top-item').first().waitFor({timeout:45000});
      // Most sections open on a page of links that reads nothing. The register checks
      // below need a list, so loaded() follows the link to the section's main list.
      const mainList={clients:'register',leads:'Inbox',documents:'Evidence',communications:'My Follow-ups',audit:'register',time:'My HR',staff:'people',finance:'Invoices'};
      const frontLink=(view,tab)=>page.locator('#sectionFront a.front-link[href="#view='+view+'&tab='+encodeURIComponent(tab)+'"]');
      const loadedFront=async view=>{
        await page.locator('#sideNav button[data-view="'+view+'"][aria-current="page"]').first().waitFor({timeout:60000});
        await page.locator('#sectionFront').waitFor({timeout:60000});
      };
      // A list shows only the tabs of its own group, and not at all where the left menu already lists them. The others are reached from the page of links.
      const openTab=async(view,tab,button)=>{
        if(await button.count()&&await button.isVisible()){await button.click();return;}
        const side=page.locator('#sideNav a.side-sub[href="#view='+view+'&tab='+encodeURIComponent(tab)+'"]');
        if(await side.count()&&await side.isVisible()){await side.click();return;}
        await page.locator('[data-front-back]').click();await loadedFront(view);await frontLink(view,tab).click();
      };
      const loaded=async view=>{
        await page.locator('#sideNav button[data-view="'+view+'"][aria-current="page"]').first().waitFor({timeout:60000});
        if(hasFront(view,role)&&!new URLSearchParams(new URL(page.url()).hash.slice(1)).get('tab')){
          await loadedFront(view);
          const main=frontLink(view,mainList[view]);
          await (await main.count()?main:page.locator('#sectionFront a.front-link').first()).click();
          await page.locator('#sectionFront').waitFor({state:'detached',timeout:60000});
        }
        await page.waitForFunction(()=>!document.querySelector('#landingMyWork')&&document.querySelector('#content')?.textContent.trim()&&document.querySelector('#notice')?.className!=='error',{},{timeout:30000});
        if(view==='documents')await page.locator('nav[aria-label="Document pages"]').waitFor({timeout:30000});
        if(view==='communications'&&role==='INTERN')await page.locator('[aria-label="Communications pages"]').waitFor({timeout:30000});
        if(view==='communications'&&role==='MANAGER'&&await page.locator('#communicationFollowups').count()){
          const pane=page.locator('#communicationFollowups:is([data-followup-state="ready"],[data-followup-state="error"])');
          await pane.waitFor({timeout:30000});
          if(await pane.getAttribute('data-followup-state')!=='ready')throw Error('Manager follow-ups did not load');
        }
        if(view==='time')await page.locator('[aria-label="HR register pages"]').waitFor({timeout:30000});
        if(view==='time'&&await page.locator('#timesheetPage').count())await page.locator('[aria-label="Timesheet pages"]').waitFor({timeout:30000});
        if(view==='tax')await page.locator('[aria-label="Calendar pages"]').waitFor({timeout:30000});
        if(view==='audit')await page.locator('[aria-label="Audit engagement pages"]').waitFor({timeout:30000});
        if(view==='finance'&&await page.locator('[data-invoice-register]').count())await page.locator('[aria-label="Invoice pages"], [aria-label="Finance register pages"]').waitFor({timeout:30000});
        if(view==='leads')await page.locator('#leadPageSummary').waitFor({timeout:30000});
        if(['PARTNER','MANAGER'].includes(role)&&view==='clients')await page.locator('#clientRegisterSummary .badge').waitFor({timeout:30000});
        if(await page.locator('dialog.leave-dialog[open]').count())throw Error('A confirmation was left open after navigation');
        if(errors)throw Error('Runtime error in an authorized area');
      };
      const selectedSection=()=>page.evaluate(()=>{
        const hash=new URLSearchParams(location.hash.slice(1));
        return hash.get('view')||(hash.has('client')?'clients':hash.has('project')||hash.has('task')?'projects':'home');
      });
      const sectionButton=view=>page.locator('#sideNav button[data-view='+JSON.stringify(view)+']').first();
      const openSection=async view=>{
        const landingLink=page.locator('#sideNav [data-open-workspace][href="#view='+view+'"]');
        if(await landingLink.count()){await landingLink.click({timeout:15000});return;}
        await sectionButton(view).click();
        // The menu returns an open list to the section's page of links.
        if(hasFront(view,role))await loadedFront(view);
      };
      const goHome=async marker=>{
        const url=new URL(pageURL);url.searchParams.set('uat_case',marker);url.hash='view=home';
        await page.goto(url.toString());await requireBrowserIdentity(page);await waitHome();
      };
      stage='global Messenger on Home';
      if(ld.me.can_open_messenger){
        await page.locator('#messengerButton').waitFor({timeout:30000});
        if(!chatBadges)await page.waitForResponse(r=>r.ok()&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='discussion_badge',{timeout:15000});
        if(chatLists||!chatBadges)throw Error('Messenger at login must read a count, not conversations');
        const list=page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='discussion_list',{timeout:30000});
        await page.locator('#messengerButton').click();
        await page.locator('#messengerPanel[open]').waitFor({timeout:30000});
        const inbox=await (await list).json();
        if(inbox.page!==0||inbox.page_size!==25||inbox.channels?.length>25||!Number.isInteger(inbox.unread)||typeof inbox.has_more!=='boolean')throw Error('Invalid conversation page or badge count');
        if(workspaceReads||sectionReads)throw Error('Messenger eagerly opened a workspace section');
        await page.locator('#messengerPanel [data-msgr="close"]').click();
        console.log('PASS '+role+': Messenger opens before any workspace section');
      }
      stage='resumed session safe read retry';
      const attempts=landingAttempts;
      injectLandingFailure=true;await goHome('retry');
      if(landingAttempts!==attempts+2||logins!==1)throw Error('Expected one safe read retry and one sign-in');
      const firms=x=>JSON.stringify((x.firms||[]).map(f=>f.firm_id).sort());
      let wd;const seen=new Map();
      // Every cold section starts from a fresh document with a saved session
      // and no previously loaded workspace snapshot. Do not stop on a timing
      // failure: collect all role/area measurements and report the result.
      for(const view of views){
        stage='cold authorized section '+view;
        areaImports.clear();await goHome('cold-'+view);
        if(areaImports.size)throw Error('Business module eagerly imported at login');
        const before=workspaceReads,pagesBefore=documentPages,financeBefore=financeFirstPages,timeBefore=timeFirstReads.length;
        const area=page.locator('#sideNav [data-open-workspace][href="#view='+view+'"]');
        const started=performance.now(),wallStarted=Date.now();
        const full=page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='workspace',{timeout:60000});
        await area.click();wd=await (await full).json();seen.set(view,wd);
        if(wd.me?.category_code!==role||!wd.access_context?.scope_stamp||!Array.isArray(wd.workspace_sections)||firms(ld)!==firms(wd))throw Error('Scope or section contract differs');
        if(view==='finance'&&wd.workspace_modules.length!==0)throw Error('Finance loaded unrelated histories');
        if(view==='tax'&&(wd.workspace_modules.length||wd.workspace_sections.includes('document_register')||wd.workspace_sections.includes('client_status_register')))throw Error('Tax loaded unrelated records before opening a filing pack');
        if(view!=='finance'&&wd.workspace_sections.includes('finance_registers'))throw Error('Unrelated financial registers loaded');
        if(wd.workspace_sections.includes('client_proposals'))throw Error('Unrelated proposals loaded');
        if(view!=='leads'&&wd.workspace_sections.includes('lead_registers'))throw Error('Unrelated lead data loaded');
        if(!['time','team'].includes(view)&&wd.workspace_sections.includes('people_registers'))throw Error('Unrelated HR data loaded');
        const expected=new Set(sectionsForView(view));
        // Supervisor, Assistant and Intern record scope depends on task procedures, so
        // the shared read keeps them for those roles (task_detail_register is Partner/Manager only).
        if(!['PARTNER','MANAGER'].includes(role))expected.add('task_detail_register');
        const deferred=view==='clients'
          ?['document_register','contact_register',...(['PARTNER','MANAGER'].includes(role)?[]:['client_status_register'])]
          :view==='projects'?['document_register','timesheet_register','tax_registers']:view==='finance'?['finance_registers']:view==='tax'?['tax_registers']:view==='communications'?['communications_registers','contact_register']:view==='time'?['timesheet_register','people_registers']:[];
        if(['clients','projects','time','team'].includes(view)&&wd.workspace_modules.includes('work_history'))throw Error(view+' loaded unrelated task history');
        for(const group of deferred){
          expected.delete(group);
          if(wd.workspace_sections.includes(group))throw Error(view+' eagerly loaded '+group);
        }
        if(view==='leads'){expected.delete('lead_registers');if(wd.suite?.leads?.length||wd.workspace_sections.includes('lead_registers'))throw Error('Leads loaded an unpaged register');}
        if(view==='documents'){expected.delete('document_register');if(wd.documents?.length||wd.workspace_modules.includes('document_history'))throw Error('Standalone documents loaded unpaged register or import history');}
        for(const [group,keys] of Object.entries(CORE_DATA))if(!expected.has(group)&&keys.some(k=>wd[k]?.length))throw Error('Unrelated core register returned');
        for(const [group,keys] of Object.entries(SUITE_SECTION_KEYS))if(!expected.has(group)&&keys.some(k=>wd.suite?.[k]?.length))throw Error('Unrelated suite register returned');
        if(hasFront(view,role)){
          await loadedFront(view);
          if(documentPages!==pagesBefore||financeFirstPages!==financeBefore||timeFirstReads.length!==timeBefore||areaImports.size)throw Error('A page of links read a list before it was opened');
        }
        await loaded(view);
        if([...areaImports].some(area=>area!==view))throw Error('Unrelated business chunk loaded');
        if(['audit','leads','tax','team'].includes(view)&&!areaImports.has(view))throw Error('Missing independent business chunk');
        if(workspaceReads!==before+1)throw Error('Unexpected second full workspace load');
        if(view==='documents'&&documentPages!==pagesBefore+1)throw Error('Cold Documents did not read exactly one bounded page');
        if(view==='finance'&&!wd.me.restricted_rights?.includes('invoice.view')&&await page.locator('[data-invoice-register]').count()){
          if(financeFirstPages!==financeBefore+1||financeRequestedAt<started)throw Error('Cold Finance must read exactly one bounded default invoice page when Invoices opens');
        }
        if(view==='time'&&role==='ASSISTANT'){
          const reads=timeFirstReads.slice(timeBefore);
          if(reads.length!==1||reads[0].kind!=='people_page'||reads[0].at<started)
           throw Error('Cold Assistant leave page must read exactly one bounded default page');
        }
        const coldMs=Math.round(performance.now()-started);
        timing(role,'cold',view,coldMs);
        if(coldMs>=performanceLimit(role,'cold',view))failedColdTrace(role,view,coldMs,wallStarted,requestTimings);
        stage='saved main area '+view;await page.reload();await loaded(view);await requireBrowserIdentity(page);if(logins!==1)throw Error('Saved main-area link lost session');
        if(publicReleaseReads!==signedOutReleaseReads)throw Error('Saved session used the anonymous release endpoint');
        if(role==='SUPERVISOR'&&view==='leads')console.log('PASS SUPERVISOR: saved Leads link rendered after reload without another login.');
      }
      // Prime the allowed routes and then measure warm revisits.
      for(const pass of [0,1])for(const view of views){
        stage='warm authorized section '+view;
        const target=page.locator('#sideNav button[data-view="'+view+'"]');
        if(!await target.count())throw Error('Authorized navigation section missing');
        const start=performance.now(),registerReadsBefore=fullDocumentReads;
        await openSection(view);await loaded(view);
        if(pass&&view==='audit'&&fullDocumentReads!==registerReadsBefore)throw Error('Warm Audit unnecessarily reloaded the document register');
        if(pass)timing(role,'warm',view,Math.round(performance.now()-start));
      }
      if(views.length>1){
        stage='main-area Back and Forward';const [first,second]=views;
        if(ld.me.can_open_messenger){
          await page.locator('#messengerButton').click();
          await page.locator('#messengerPanel[open]').waitFor();
        }
        await openSection(first);await loaded(first);
        await openSection(second);await loaded(second);
        // A field typed in and not saved is the only reason to ask. This one exists only in the test page and is never sent.
        await page.evaluate(()=>{const field=document.createElement('textarea');field.id='uatUnsavedField';document.querySelector('#content').append(field);field.value='typed, not saved';field.dispatchEvent(new Event('input',{bubbles:true}));});
        await sectionButton(first).click();
        const stay=page.getByRole('button',{name:'Keep editing',exact:true});
        await stay.waitFor({timeout:15000});
        if(await selectedSection()!==second)throw Error('Unconfirmed navigation changed the workspace address');
        await stay.click();
        await page.evaluate(()=>document.querySelector('#uatUnsavedField')?.remove());
        await loaded(second);
        if(hasFront(second,role)){await page.evaluate(()=>history.back());await loadedFront(second);}
        await page.evaluate(()=>history.back());await loaded(first);
        await page.evaluate(()=>history.forward());await loaded(second);
        if(ld.me.can_open_messenger){
          if(!await page.locator('#messengerPanel[open]').count())throw Error('Changing sections closed the global Messenger');
          await page.locator('#messengerPanel [data-msgr="close"]').click();
        }
        console.log('PASS '+role+': sections open without a question, unsaved typing is protected, Back and Forward, and independent Messenger.');
      }
      // Proposals are a sub-register, not a requirement for the Clients landing.
      if(views.includes('clients')){
        stage='on-demand proposals link';
        await openSection('clients');await loaded('clients');
        await page.locator('[data-front-back]').click();await loadedFront('clients');
        const proposal=frontLink('clients','proposals');
        if(await proposal.count()){
          const started=workspaceReads;
          await proposal.click();
          await page.locator('#content').getByRole('heading',{name:'Proposed changes',exact:true}).waitFor({timeout:30000});
          if(workspaceReads!==started)throw Error('Proposals reread the full workspace');
        }
      }
      if(views.includes('leads')){
        stage='server-paged lead filters and search';
        await openSection('leads');await loaded('leads');
        const started=workspaceReads;
        for(const filter of ['All','Archived','Inbox']){
          const result=page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='workspace_section'&&r.request().postDataJSON()?.section==='lead_registers'&&r.request().postDataJSON()?.stage===filter,{timeout:30000});
          await openTab('leads',filter,page.locator('[data-lead="filter"][data-id='+JSON.stringify(filter)+']'));const first=await(await result).json();
          if(first.lead_page?.page!==0||first.lead_page?.page_size!==25||first.suite?.leads?.length>25||!Number.isInteger(first.lead_page?.total)||workspaceReads!==started)throw Error('Lead page contract differs');
          await loaded('leads');
          if(first.lead_page.has_more){
            const next=page.waitForResponse(r=>r.ok()&&r.request().method()==='POST'&&r.request().postDataJSON()?.section==='lead_registers'&&r.request().postDataJSON()?.page===1,{timeout:30000});
            await page.locator('[data-lead="next"]').click();const second=await(await next).json();
            const ids=new Set(first.suite.leads.map(x=>x.lead_id));if(second.suite.leads.some(x=>ids.has(x.lead_id)))throw Error('Lead page overlap');
            await loaded('leads');
          }
        }
        const search=page.waitForResponse(r=>r.ok()&&r.request().method()==='POST'&&r.request().postDataJSON()?.section==='lead_registers'&&r.request().postDataJSON()?.query==='zz-uat-nonmatching-search',{timeout:30000});
        await page.locator('#leadSearch').fill('zz-uat-nonmatching-search');const result=await(await search).json();
        if(result.lead_page?.total!==0||result.suite?.leads?.length!==0||workspaceReads!==started)throw Error('Search was not applied before pagination');
        await loaded('leads');const cleared=page.waitForResponse(r=>r.ok()&&r.request().method()==='POST'&&r.request().postDataJSON()?.section==='lead_registers'&&r.request().postDataJSON()?.query==='',{timeout:30000});await page.locator('#leadSearch').fill('');await cleared;await loaded('leads');
        console.log('PASS '+role+': server-paged lead stage filters and search without full workspace reload');
      }
      if(views.includes('documents')){
        stage='document pages and category links';
        await openSection('documents');await loaded('documents');
        for(const kind of ['Import Sources','Archived sources','Evidence']){
          const started=workspaceReads,read=page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='workspace_section'&&r.request().postDataJSON()?.section==='document_register'&&r.request().postDataJSON()?.kind===kind,{timeout:30000});
          await page.locator('[data-document-kind='+JSON.stringify(kind)+']').click();const pageData=await (await read).json();
          if(pageData.document_page?.page!==0||pageData.document_page?.page_size!==25||pageData.core?.documents?.length>25||typeof pageData.document_page?.has_more!=='boolean'||workspaceReads!==started)throw Error('Invalid independently loaded document page');
          await loaded('documents');
          if(pageData.document_page.has_more){
            const next=page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='workspace_section'&&r.request().postDataJSON()?.section==='document_register'&&r.request().postDataJSON()?.page===1,{timeout:30000});
            await page.locator('[data-lk="move"][data-list="documents"]',{hasText:'Next'}).click();const nextData=await (await next).json();
            const firstIds=new Set(pageData.core.documents.map(d=>d.document_id));
            if(nextData.core.documents.some(d=>firstIds.has(d.document_id))||workspaceReads!==started)throw Error('Document page overlap or unrelated workspace reload');
            await loaded('documents');
          }
        }
        console.log('PASS '+role+': bounded document pages, categories and no full workspace reload');
      }
      // Restore the last section explicitly before the saved-session test.
      await openSection(views.at(-1));await loaded(views.at(-1));
      const lastView=views.at(-1);stage='saved section link '+lastView;
      if(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('view')!==lastView)throw Error('Selected section address does not match last view');
      await page.reload();await loaded(lastView);
      if(errors||logins!==1)throw Error('Runtime error or unexpected sign-in on resumed session');
      // Deep links to records use scoped fictional records returned by the
      // actual backend, never arbitrary guessed IDs or production clients.
      // Distinct query markers force a document navigation for direct links.
      // Hash-only transitions are exercised above, where the prompt is accepted.
      const links=[];
      const client=(seen.get('clients')||wd)?.clients?.find(c=>c.details_visible&&c.company_name);
      const projectRows=(seen.get('projects')||wd)?.projects||[];
      const project=projectRows.find(row=>row.project_id===yearFixture.projectId)||projectRows[0],task=(seen.get('projects')||wd)?.tasks?.[0];
      // The approved new policy requires positive Intern evidence as well as denial.
      // Do not bypass database policy or fabricate a role assignment to pass UAT.
      if(role==='PARTNER')Object.assign(permittedFictionalRecords,{task:((seen.get('projects')||wd)?.tasks||[]).find(t=>t.task_id!=='64200000-0000-4000-8000-000000000020')?.task_id||null,project:project?.project_id||null,document:foreignDocument});
      if(role==='INTERN'){
        if(!project&&!task&&lastDocument)throw Error('Unallocated Intern received a document');
        stage='Intern foreign direct links';
        if(!permittedFictionalRecords.task||!permittedFictionalRecords.project||!permittedFictionalRecords.document||
           projectRows.some(p=>p.project_id===permittedFictionalRecords.project)||
           ((seen.get('projects')||wd)?.tasks||[]).some(t=>t.task_id===permittedFictionalRecords.task)||
           lastDocument?.document_id===permittedFictionalRecords.document)
         throw Error('No independently verified fictional out-of-scope control record');
        for(const kind of ['task','project']){
          const url=new URL(pageURL);url.searchParams.set('uat_case','foreign-'+kind);url.hash=new URLSearchParams({[kind]:permittedFictionalRecords[kind]}).toString();
          await page.goto(url.toString());
          await page.locator('#content').getByRole('heading',{name:/workspace unavailable/i}).waitFor({timeout:60000});
          if(await page.locator('#taskWorkspaceTitle').count())throw Error('Out-of-scope task rendered');
        }
        console.log('PASS INTERN: known foreign task/project links denied.');
        if(!project&&!task){failed=true;console.error('FIXTURE GAP INTERN: no assigned fictional task/document; positive Intern acceptance is mandatory.');}
      }
      if(views.includes('clients')&&client){
        stage='client search and profile timing';
        await openSection('clients');await loaded('clients');
        const start=performance.now();await page.locator('#search').fill(client.company_name);
        const row=page.getByRole('button',{name:client.company_name,exact:true}).first();await row.waitFor({timeout:30000});
        timing(role,'search','clients',Math.round(performance.now()-start));
        const opened=performance.now();await row.click();await page.locator('#clientProfileTitle').waitFor({timeout:30000});
        timing(role,'profile','clientfile',Math.round(performance.now()-opened));
      }
      if(views.includes('clients')&&client)links.push(['client',client.client_id,'#clientProfileTitle']);
      if(views.includes('projects')&&project)links.push(['project',project.project_id,'.project-page .pcl-tabs']);
      if(views.includes('projects')&&task)links.push(['task',task.task_id,'#taskWorkspaceTitle']);
      for(const [key,id,selector] of links){
        stage='direct '+key+' link navigation';
        const url=new URL(pageURL);url.searchParams.set('uat_case','direct-'+key);url.hash=new URLSearchParams({[key]:id}).toString();
        await page.goto(url.toString());
        if(selector)await page.locator(selector).waitFor({timeout:60000});
        else await page.locator('#account summary').waitFor({timeout:60000});
        await page.waitForFunction(()=>!document.querySelector('#landingMyWork')&&document.querySelector('#content')?.textContent.trim(),{},{timeout:30000});
        if((await page.locator('#content').textContent()).includes('Workspace unavailable'))throw Error('Scoped record unavailable');
        stage='direct '+key+' link refresh';await page.reload();
        if(selector)await page.locator(selector).waitFor({timeout:60000});
        else await page.locator('#account summary').waitFor({timeout:60000});
        if(await page.locator('#loginForm').isVisible())throw Error('Direct link lost saved session');
        if(key==='project'){
          for(const name of await page.locator('[data-v6="project-tab"]').evaluateAll(nodes=>nodes.map(n=>n.dataset.tab))){if(!name||name==='Tasks')continue;
            stage='project tab '+name;await page.locator('[data-v6="project-tab"][data-tab='+JSON.stringify(name)+']').click();
            await page.waitForFunction(t=>new URLSearchParams(location.hash.slice(1)).get('tab')===t,name,{timeout:15000});
            await page.reload();await page.locator('[data-v6="project-tab"][data-tab='+JSON.stringify(name)+'][aria-selected="true"]').waitFor({timeout:60000});
          }
        }
        if(key==='client'){
          const groups=await page.locator('[data-cprofile-group]').evaluateAll(nodes=>nodes.map(n=>n.dataset.cprofileGroup));
          for(const group of groups.filter(g=>g!=='overview')){
            stage='client tab open '+group;
            const selector='[data-cprofile-group='+JSON.stringify(group)+']';
            const tab=page.locator(selector),key=await tab.getAttribute('data-cprofile-tab');
            if(!key)throw Error('Client profile tab has no route');
            const selected=page.locator(selector+'[aria-selected="true"]');
            const pane=page.locator('#cppane[data-section='+JSON.stringify(key)+']');
            const expectedAddress=address=>{
              const params=new URLSearchParams(address.hash.slice(1));
              return params.get('client')===id&&params.get('tab')===key;
            };
            await tab.click();
            await page.waitForURL(expectedAddress,{timeout:30000});
            await selected.waitFor({timeout:30000});
            await pane.waitFor({timeout:30000});
            if(group==='activity'&&views.includes('communications'))await page.locator('[aria-label="Client activity pages"]').waitFor({timeout:30000});
            if(group==='kyc'){
              stage='client Contacts register page';
              await page.locator('[aria-label="Client file pages"]').waitFor({timeout:30000});
              stage='client KYC Evidence register page';
              await page.locator('.subtabs [data-cprofile-tab="documents"]').click();
              await page.locator('#cppane[data-section="documents"] [aria-label="Client file pages"]').waitFor({timeout:30000});
              await tab.click();
              await pane.waitFor({timeout:30000});
            }
            stage='client tab refresh '+group;
            await page.reload();
            await selected.waitFor({timeout:60000});
            await pane.waitFor({timeout:30000});
            if(!expectedAddress(new URL(page.url())))throw Error('Reload changed the selected client profile tab');
          }
          stage='client direct link new tab';const other=await context.newPage();try{await other.goto(url.toString());await other.locator('#clientProfileTitle').waitFor({timeout:60000});}finally{await other.close();}
        }
        console.log('PASS '+role+': '+key+' direct link and refresh');
      }
      if(views.includes('audit')&&process.env.PCL_ISOLATED_STAGING==='true'){
        const projectId='62700000-0000-4000-8000-000000000045';
        stage='saved Audit engagement and Trial balance subtab';
        try{
          const address=new URL(pageURL);address.searchParams.set('uat_case','audit-project');
          address.hash=new URLSearchParams({audit:projectId,tab:'Trial balance'}).toString();
          const read=page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&
           r.request().postDataJSON()?.action==='audit_workspace'&&r.request().postDataJSON()?.project_id===projectId,{timeout:45000});
          await page.goto(address.toString());
          const audit=(await (await read).json());
          if(audit.project?.project_id!==projectId||audit.projects?.length!==0)throw Error('Audit saved link loaded an unrelated register');
          const tab=page.getByRole('heading',{name:'Trial balance and account mapping',exact:true});
          await tab.waitFor({timeout:45000});await page.reload();await tab.waitFor({timeout:45000});
          console.log('PASS '+role+': saved Audit engagement opens the same Trial balance subtab after reload.');
          stage='Audit Adjustments detail without a shared workspace read';
          const before=workspaceReads;
          const detail=page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&
           r.request().postDataJSON()?.action==='audit_workspace'&&r.request().postDataJSON()?.detail_tab==='Adjustments'&&r.request().postDataJSON()?.detail_only===true,{timeout:30000});
          await page.locator('[data-audit-tab="Adjustments"]:visible').first().click();
          const loadedDetail=(await (await detail).json());
          if(loadedDetail.project_id!==projectId||!Array.isArray(loadedDetail.details?.adjusted_tb)||workspaceReads!==before)throw Error('Unscoped Audit Adjustments read');
          console.log('PASS '+role+': Audit Adjustments read only the selected engagement detail.');
        }catch{
          failed=true;console.error('FAIL '+role+': '+stage);
        }
        await goHome('after-audit-'+role);
      }
      stage='isolated finance invoice pagination';
      if(views.includes('finance')){
        await goHome('invoice-pagination');await openSection('finance');await loaded('finance');
        const callsBefore=workspaceReads;
        const readInvoices=predicate=>page.waitForResponse(r=>{
          const p=r.request().method()==='POST'&&r.request().postDataJSON();
          return r.ok()&&r.url()===api&&p?.kind==='invoice_page'&&predicate(p);
        },{timeout:30000}).then(r=>r.json()).then(r=>r.invoice_page);
        const form=page.locator('[data-invoice-register-search]');
        const first=readInvoices(p=>p.query==='UAT627-PAGED');
        await form.locator('input').fill('UAT627-PAGED');await form.getByRole('button',{name:'Search'}).click();
        const one=await first;
        if(one.page!==0||one.page_size!==25||one.rows.length>25)throw Error('Invoice search did not return a bounded first page');
        if(process.env.PCL_ISOLATED_STAGING==='true'){
          if(one.rows.length!==25||one.total!==30||!one.has_more)throw Error('Missing isolated invoice paging fixtures');
          const next=readInvoices(p=>p.page===1&&p.query==='UAT627-PAGED');
          await page.getByRole('button',{name:'Next page',exact:true}).click();
          const two=await next;
          if(two.rows.length!==5||two.has_more||two.total!==one.total||two.rows.some(row=>one.rows.some(first=>first.id===row.id))||
             JSON.stringify(one.summary)!==JSON.stringify(two.summary))throw Error('Invoice pages overlap or have different totals');
        }
        if(workspaceReads!==callsBefore)throw Error('Invoice paging reloaded the workspace');
        for(const [tab,register] of [['Credit notes','credit_notes'],['Payments','receipts'],['Recurring fees','recurring_fees'],['Budgets & WIP','project_budgets']]){
          stage='Finance tab '+tab;
          const result=page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&r.request().postDataJSON()?.register===register,{timeout:30000});
          await openTab('finance',tab,page.locator('[data-suite="finance-tab"][data-id='+JSON.stringify(tab)+']'));
          const body=(await (await result).json()).finance_page;
          if(body.register!==register||body.page_size!==25||body.rows.length>25)throw Error('Finance tab returned an invalid page');
          await page.locator('[data-finance-register='+JSON.stringify(register)+'] [aria-label="Finance register pages"]').waitFor({timeout:30000});
        }
        if(workspaceReads!==callsBefore)throw Error('Finance tabs reloaded the workspace');
        console.log('PASS '+role+': invoice search and server pages without a shared workspace reload.');
      }
      if(views.includes('communications')&&role!=='INTERN'){
        stage='on-demand correspondence page';
        await goHome('correspondence');await openSection('communications');await loaded('communications');
        const callsBefore=workspaceReads;
        for(const [tab,register] of [['Client Correspondence','correspondence'],['Staff Support','support']]){
          const result=page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&
            r.request().postDataJSON()?.kind==='communication_page'&&r.request().postDataJSON()?.register===register,{timeout:30000});
          await openTab('communications',tab,page.locator('[data-suite="comms-tab"][data-id='+JSON.stringify(tab)+']'));
          const data=(await (await result).json()).communication_page;
          if(data.page_size!==25||data.rows.length>25||data.register!==register)throw Error('Invalid communications page');
          await page.locator('[aria-label="Communications pages"]').waitFor({timeout:30000});
        }
        const letters=page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='correspondence_list',{timeout:30000});
        await openTab('communications','Letters',page.locator('[data-suite="comms-tab"][data-id="Letters"]'));
        const register=await (await letters).json();if(register.page_size!==25||register.rows.length>25)throw Error('Invalid letters page');
        await page.locator('[data-official-letters] [data-lk-pick="sort"]').waitFor({timeout:30000});
        if(workspaceReads!==callsBefore)throw Error('Communications tabs reloaded the workspace');
        console.log('PASS '+role+': correspondence and support open their own bounded pages.');
      }
      stage='on-demand filing pack page';
      if(views.includes('tax')){
        await goHome('filing-packs');await openSection('tax');await loaded('tax');
        const callsBefore=workspaceReads;
        const packs=page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&r.request().postDataJSON()?.kind==='tax_case_page',{timeout:30000});
        await page.getByRole('tab',{name:'Filing packs',exact:true}).click();
        const result=(await (await packs).json()).tax_case_page;
        if(result.page!==0||result.page_size!==25||result.rows.length>25||workspaceReads!==callsBefore)throw Error('Filing pack page did not stay isolated');
        if(process.env.PCL_ISOLATED_STAGING==='true'&&role!=='INTERN'){
          stage='two disjoint fictional filing pack pages';
          const pageControls=page.locator('[aria-label="Filing pack pages"]');
          const requestPage=index=>page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&
           r.request().postDataJSON()?.kind==='tax_case_page'&&r.request().postDataJSON()?.page===index,{timeout:30000});
          const next=requestPage(1);await pageControls.getByRole('button',{name:'Next page'}).click();
          const second=(await (await next).json()).tax_case_page;
          const caseIds=result.rows.concat(second.rows).map(row=>row.case_id);
          if(result.rows.length!==25||result.total!==second.total||second.rows.length<6||new Set(caseIds).size!==caseIds.length||
             caseIds.filter(caseId=>caseId.startsWith('62700000-0000-4003-8000-')).length!==30||workspaceReads!==callsBefore)throw Error('Incorrect filing pack pages or total');
          const previous=requestPage(0);await pageControls.getByRole('button',{name:'Previous page'}).click();await previous;
          stage='filing pack fixture is visible';
          const id='62700000-0000-4000-8000-000000000035';
          if(!result.rows.some(row=>row.case_id===id))throw Error('Fictional filing pack is not visible');
          stage='filing pack saved link opens';
          const link=page.locator('#taxPeriodsCard a[href="#taxcase='+id+'"]');
          await link.waitFor({timeout:30000});
          const read=page.waitForResponse(r=>r.url()===api&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='tax_read',{timeout:30000});
          await link.click();
          const detail=await read;
          stage='filing pack detail HTTP '+detail.status();
          if(!detail.ok())throw Error('Fictional filing pack detail was denied');
          await page.locator('#editor[open]').waitFor({timeout:30000});
          await page.waitForURL(address=>new URLSearchParams(address.hash.slice(1)).get('taxcase')===id,{timeout:15000});
          stage='saved filing pack reload';
          await page.reload();
          await page.locator('#editor[open]').waitFor({timeout:45000});
          await page.locator('#closeEditor').click();
        }
        console.log('PASS '+role+': opened a bounded filing pack page on demand.');
      }
      if(role==='PARTNER'&&process.env.PCL_ISOLATED_STAGING==='true'){
        stage='saved client Tax notices pane';
        const address=new URL(pageURL);address.searchParams.set('uat_case','saved-tax-notices');
        address.hash=new URLSearchParams({view:'tax',taxSection:'Client tax area',taxPane:'Notices',taxClient:yearFixture.clientId,taxYear:'2026'}).toString();
        const notices=page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&
         r.request().postDataJSON()?.action==='tax_area_read'&&r.request().postDataJSON()?.pane==='Notices',{timeout:45000});
        await page.goto(address.toString());
        const payload=(await notices).request().postDataJSON();
        if(payload.client_id!==yearFixture.clientId||payload.year!==2026||payload.page!==0)throw Error('Saved Tax pane changed its scope or year');
        const tab=page.locator('#taxAreaCard [data-taxarea="itab"][data-id="Notices"][aria-selected="true"]');
        await tab.waitFor({timeout:45000});await page.reload();await tab.waitFor({timeout:45000});
        await page.locator('#taxAreaCard .tax-client-head').waitFor({timeout:30000});
        console.log('PASS '+role+': saved Tax Notices tab and financial year restored after reload.');
        stage='Tax payment reconciliation pages keep complete totals';
        const requestReturns=offset=>page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&
         r.request().postDataJSON()?.action==='tax_payments_read'&&r.request().postDataJSON()?.return_page===offset,{timeout:45000});
        const first=requestReturns(0);await page.locator('#taxAreaCard [data-taxarea="itab"][data-id="Payments"]').click();
        const beginning=(await (await first).json());
        const next=requestReturns(1);
        await page.locator('#taxAreaCard [aria-label="Tax payment return pages"]').getByRole('button',{name:'Next page'}).click();
        const following=(await (await next).json());
        if(beginning.returns.length!==25||following.returns.length!==6||beginning.return_page.total!==31||
           following.return_page.total!==31||JSON.stringify(beginning.totals)!==JSON.stringify(following.totals))throw Error('Wrong Tax payment reconciliation page');
        console.log('PASS '+role+': Tax payment return pages preserve the complete reconciliation totals.');
        stage='monthly tax ledger opens for the saved client';
        const ledgerRead=page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='tax_ledger_read',{timeout:45000});
        await page.locator('#taxAreaCard [data-taxarea="itab"][data-id="Ledger"]').click();
        const months=(await (await ledgerRead).json()).periods;
        if(!Array.isArray(months))throw Error('Monthly tax ledger did not load');
        if(months.length)await page.locator('#taxAreaCard .tax-pane-detail h3').waitFor({timeout:30000});
        console.log('PASS '+role+': monthly tax ledger opened ('+months.length+' periods), read only.');
      }
      // Record links are exact read-only references, never a download or mutation.
      const invoice=lastInvoice,doc=lastDocument;
      for(const [kind,record,idKey] of [['invoice',invoice,'invoice_id'],['document',doc,'document_id']]){
        if(!record)continue;
        stage='exact '+kind+' record link';
        const url=new URL(pageURL);url.searchParams.set('uat_case','exact-'+kind);url.hash=new URLSearchParams({[kind]:record[idKey]}).toString();
        const direct=page.waitForResponse(r=>r.ok()&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='workspace_record',{timeout:60000});
        await page.goto(url.toString());const result=await (await direct).json();
        if(result.record?.[idKey]!==record[idKey])throw Error('Exact record response mismatch');
        await page.locator('#editor[open]').waitFor({timeout:30000});
        await page.reload();await page.locator('#editor[open]').waitFor({timeout:60000});
        const edit=page.locator('#editor [data-suite="invoice-edit"]');
        if(kind==='invoice'&&await edit.isVisible()){
          stage='open draft invoice workflow using its exact record';
          const priorWorkspaces=workspaceReads,priorRegisters=sectionReads;
          const freshRecord=page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&
           r.request().postDataJSON()?.action==='workspace_record'&&r.request().postDataJSON()?.record_id===record[idKey],{timeout:30000});
          await edit.click();await freshRecord;
          await page.locator('#editor #editForm [name="description"]').waitFor({timeout:30000});
          if(workspaceReads!==priorWorkspaces||sectionReads!==priorRegisters)throw Error('Draft invoice edit loaded a broad register');
          console.log('PASS '+role+': draft invoice edit opens using just its exact record and makes no write.');
        }
        await page.locator('#closeEditor').click();console.log('PASS '+role+': exact '+kind+' link and refresh');
      }
      if(role==='INTERN'){
        const ownedTasks=(seen.get('projects')||wd)?.tasks||[];
        if(!task||task.assigned_to!==wd.me.staff_id||!doc||doc.category!=='Working Papers'||!ownedTasks.some(t=>t.task_id===doc.task_id&&t.assigned_to===wd.me.staff_id)){
          failed=true;console.error('FIXTURE GAP INTERN: positive assigned task and linked Working Papers document are mandatory.');
        }else console.log('PASS INTERN: assigned fictional task and linked Working Papers document visible.');
      }
      if((views.includes('finance')&&!invoice)||(views.includes('documents')&&!doc)){failed=true;console.error('FIXTURE GAP '+role+': missing authorized fictional invoice or document for exact record link.');}
      stage='authenticated grouped read contract';
      const grouped=await page.evaluate(async ({api,key})=>{
        const session=JSON.parse(localStorage.getItem('pcl-staff-session-v2')||'null');
        if(!session?.access_token)return null;
        const response=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json',apikey:key,Authorization:'Bearer '+session.access_token,'x-erp-activity-age-ms':String(Math.max(0,Date.now()-session.last_activity))},body:JSON.stringify({action:'workspace_section',sections:['timesheet_register','people_registers']})});
        if(!response.ok)return null;
        const result=await response.json();
        return {areas:result.allowed_areas,valid:Array.isArray(result.sections)&&result.sections.length===2&&result.sections.every(part=>part.staff_id===result.staff_id&&part.scope_stamp===result.scope_stamp&&part.build===result.build&&part.commit===result.commit)&&result.sections.some(part=>part.section==='timesheet_register'&&Array.isArray(part.core?.timesheets))&&result.sections.some(part=>part.section==='people_registers'&&Array.isArray(part.suite?.attendance))};
      },{api,key});
      if(!grouped?.valid)throw Error('Grouped section read did not return the exact authorized groups');
      console.log('PASS '+role+': grouped section contract and matching access scope.');
      stage='unauthorised record and area denial';
      const outsideInvoice=process.env.PCL_ISOLATED_STAGING==='true'&&role!=='PARTNER'?'62700000-0000-4000-8000-000000000033':null;
      const denied=await page.evaluate(async ({api,key,role,knownForeignDocument,outsideInvoice})=>{
        const session=JSON.parse(localStorage.getItem('pcl-staff-session-v2')||'null');if(!session?.access_token)return [];
        const payloads=[{action:'workspace_record',kind:'document',record_id:'00000000-0000-4000-8000-000000000000'}];
        if(outsideInvoice)payloads.push({action:'workspace_record',kind:'invoice',record_id:outsideInvoice});
        if(role==='INTERN')payloads.push({action:'tax_calendar_read',month:'2026-12'});
        if(role==='INTERN'&&knownForeignDocument)payloads.push({action:'workspace_record',kind:'document',record_id:knownForeignDocument});
        if(role==='INTERN'&&outsideInvoice)payloads.push({action:'tax_read',case_id:'62700000-0000-4000-8000-000000000035',source_page:0});
        if(role==='INTERN'&&outsideInvoice)payloads.push({action:'audit_workspace',project_id:'62700000-0000-4000-8000-000000000045',register_page:0});
        if(!['PARTNER','MANAGER'].includes(role))payloads.push(
          {action:'workspace_section',section:'finance_registers'},{action:'workspace_section',sections:['timesheet_register','finance_registers']},
          {action:'workspace_section',section:'finance_registers',kind:'invoice_page',page:0},
        );
        const statuses=[];for(const payload of payloads){const r=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json',apikey:key,Authorization:'Bearer '+session.access_token,'x-erp-activity-age-ms':String(Math.max(0,Date.now()-session.last_activity))},body:JSON.stringify(payload)});statuses.push({action:payload.action,kind:payload.kind||payload.section||'',status:r.status});}return statuses;
      },{api,key,role,knownForeignDocument:permittedFictionalRecords.document,outsideInvoice});
      if(!denied.length||denied.some(item=>![403,404].includes(item.status))){console.error('UAT DENIAL STATUS '+JSON.stringify(denied));throw Error('Unauthorised read did not fail closed');}
      console.log('PASS '+role+': actual staging restricted/nonexistent record reads denied');
      if(role==='SUPERVISOR'&&process.env.PCL_ISOLATED_STAGING==='true'){
        stage='isolated Messenger identities';
        const ids={PARTNER:'62700000-0000-4000-8000-000000000001',MANAGER:'62700000-0000-4000-8000-000000000002',SUPERVISOR:'62700000-0000-4000-8000-000000000003'};
        if(ld.me.staff_id!==ids.SUPERVISOR)throw Error('Unexpected isolated Messenger recipient');
        const post=async(payload,token)=>fetch(api,{method:'POST',headers:{'Content-Type':'application/json',apikey:key,Origin:origin,
          ...(token?{Authorization:'Bearer '+token,'x-erp-activity-age-ms':'0'}:{})},body:JSON.stringify(payload)});
        const readOk=async(response)=>{
          const r=await response;if(!r.ok)throw Error('Staging Messenger returned HTTP '+r.status);return r.json();
        };
        const useRole=async name=>{
          const auth=await readOk(post({action:'login',login_id:process.env['UAT_'+name+'_LOGIN'],password:process.env['UAT_'+name+'_PASSWORD']}));
          const actor=await readOk(post({action:'workspace_context'},auth.access_token));
          if(actor.category_code!==name||actor.staff_id!==ids[name])throw Error('Unexpected isolated Messenger account');
          return auth.access_token;
        };
        const partner=await useRole('PARTNER'),other=await useRole('MANAGER');
        const {channel}=await readOk(post({action:'discussion_open',kind:'Direct',staff_id:ids.SUPERVISOR},partner));
        if(![channel.dm_low,channel.dm_high].includes(ids.PARTNER)||![channel.dm_low,channel.dm_high].includes(ids.SUPERVISOR)){
          throw Error('Messenger fixture is outside the two authorized fictional accounts');
        }
        const marker='Isolated staging Messenger '+crypto.randomUUID(), channel_id=channel.channel_id;
        stage='private Messenger denies a nonparticipant';
        const forbidden=await post({action:'discussion_messages',channel_id},other);
        if(![403,404].includes(forbidden.status))throw Error('A nonparticipant could open the conversation');
        const send=(body,attachments=[])=>readOk(post({action:'discussion_send',channel_id,body,request_id:crypto.randomUUID(),attachment_ids:attachments},partner));
        const first=await send(marker);
        stage='saved Messenger link works before opening a section';
        const address=new URL(pageURL);address.searchParams.set('conversation',channel_id);address.searchParams.set('uat_case','isolated-messenger');
        const beforeWorkspace=workspaceReads;
        await page.goto(address.toString());await waitHome();
        await page.locator('#messengerTimeline').getByText(marker,{exact:true}).waitFor({timeout:45000});
        if(workspaceReads!==beforeWorkspace||!first.message_id)throw Error('Messenger opened a workspace area');
        await page.reload();
        await page.locator('#messengerTimeline').getByText(marker,{exact:true}).waitFor({timeout:45000});
        stage='Messenger receives after a disconnected browser reconnects';
        const body='Queued while offline '+marker;
        await context.setOffline(true);
        try{await send(body);}finally{await context.setOffline(false);}
        await page.locator('#messengerTimeline').getByText(body,{exact:true}).waitFor({timeout:60000});
        stage='private Messenger attachment';
        const id=crypto.randomUUID(),form=new FormData(),bytes=`reference,note
UAT627,Fictional Messenger attachment
`;
        form.set('file',new Blob([bytes],{type:'text/csv'}),'uat-pr627-messenger.csv');
        form.set('attachment_id',id);form.set('channel_id',channel_id);
        await readOk(fetch(api,{method:'POST',headers:{apikey:key,Origin:origin,Authorization:'Bearer '+partner,'x-erp-activity-age-ms':'0','x-erp-upload-kind':'messenger'},body:form}));
        await send('Attachment '+marker,[id]);
        await page.locator('#messengerTimeline').getByRole('button',{name:/uat-pr627-messenger\.csv/}).last().waitFor({timeout:60000});
        const download=await post({action:'discussion_attachment_download',attachment_id:id},other);
        if(![403,404].includes(download.status))throw Error('A nonparticipant could download the attachment');
        const recipientFile=await page.evaluate(async ({url,key,attachment})=>{
          const session=JSON.parse(localStorage.getItem('pcl-staff-session-v2')||'null');
          if(!session?.access_token)return null;
          const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',apikey:key,
            Authorization:'Bearer '+session.access_token,'x-erp-activity-age-ms':'0'},
            body:JSON.stringify({action:'discussion_attachment_download',attachment_id:attachment})});
          return response.ok?await response.text():null;
        },{url:api,key,attachment:id});
        if(recipientFile!==bytes)throw Error('The authorized recipient could not download the original attachment');
        if(workspaceReads!==beforeWorkspace)throw Error('Messenger loaded an unrelated section');
        await page.locator('#messengerPanel [data-msgr="close"]').click();
        await openSection('tax');await loaded('tax');
        console.log('PASS SUPERVISOR: saved private Messenger link, reconnect, attachment and nonparticipant denials.');
      }
      stage='version-owned cache cleanup';
      await page.evaluate(()=>{localStorage.setItem('pcl-nexus-cache-release','old-uat-build');localStorage.setItem('pcl-nexus:record-cache:uat','synthetic');localStorage.setItem('pcl-nexus-uat-draft-sentinel','preserve');});
      await goHome('cache-'+role);await page.waitForFunction(()=>localStorage.getItem('pcl-nexus:record-cache:uat')===null&&localStorage.getItem('pcl-nexus-uat-draft-sentinel')==='preserve',{},{timeout:30000});
      stage='already-open scope invalidation';
      if(role==='ASSISTANT'&&process.env.PCL_ISOLATED_STAGING==='true'){
        const pid='62700000-0000-4000-8000-000000000036',sid='62700000-0000-4000-8000-000000000004';
        const title='UAT Fictional assignment test';
        const recordUrl=new URL(pageURL);recordUrl.hash='project='+pid;
        await page.goto(recordUrl.toString());
        await page.getByText(title,{exact:true}).first().waitFor({timeout:30000});
        await page.evaluate(()=>localStorage.setItem('pcl-nexus-uat-draft-sentinel','preserve'));
        async function stagingPost(payload,token){
          const response=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json',apikey:key,Origin:origin,
            ...(token?{Authorization:'Bearer '+token,'x-erp-activity-age-ms':'0'}:{})},body:JSON.stringify(payload)});
          if(!response.ok)throw Error('Isolated assignment check received HTTP '+response.status);
          return response.json();
        }
        const approver=await stagingPost({action:'login',login_id:process.env.UAT_PARTNER_LOGIN,password:process.env.UAT_PARTNER_PASSWORD});
        const target=await stagingPost({action:'workspace_context'},approver.access_token);
        if(target.category_code!=='PARTNER'||target.staff_id!=='62700000-0000-4000-8000-000000000001')throw Error('Unexpected isolated assignment approver');
        const inNairobi=date=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
        const now=new Date(),today=inNairobi(now),yesterday=inNairobi(new Date(now.getTime()-86400000));
        const setAssignment=day=>stagingPost({action:'roster_save',project_id:pid,staff_id:sid,starts_on:day,ends_on:day,allocation_percentage:25},approver.access_token);
        try{
          await setAssignment(yesterday);
          await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
          await page.locator('#workspaceAccessLock[open]').waitFor({timeout:45000});
          if(await page.locator('#workspace').isVisible())throw Error('Expired assignment left the open project visible');
          if(await page.evaluate(()=>localStorage.getItem('pcl-nexus-uat-draft-sentinel'))!=='preserve')throw Error('Access lock discarded the draft sentinel');
          const denied=page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='workspace',{timeout:30000});
          await page.reload();const restricted=await (await denied).json();
          if(restricted.projects?.some(project=>project.project_id===pid))throw Error('Expired assignment still returned the project');
        }finally{await setAssignment(today);}
        console.log('PASS '+role+': live staging assignment expiry locks the open project, rejects the saved link and preserves the draft sentinel.');
      }else{
        injectScopeMismatch=true;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
        await page.locator('#workspaceAccessLock[open]').waitFor({timeout:45000});
        if(await page.locator('#workspace').isVisible())throw Error('Revoked scope left old workspace visible');
        console.log('PASS '+role+': owned cache cleanup and simulated stale-scope response lock');
      }
      if(views.includes('clients')&&!client||views.includes('projects')&&(!project||!task)&&role!=='INTERN'){
        failed=true;console.error('FIXTURE GAP '+role+': missing authorized fictional client/project/task; record-link verification incomplete.');
      }
      console.log('CHECKED '+role+': '+views.length+' authorized main sections, firm scope, saved session and available record links.');
    }catch(e){
      // Do not print Playwright error objects: they may contain login or response details.
      failed=true;const reason=safeFailureReason(e),failedAt=Date.now();
      const safeDiagnostics=await page.evaluate(()=>({landing:!!document.querySelector('#landingMyWork'),active:document.querySelector('#sideNav button[aria-current="page"]')?.dataset.view||'',requested:new URLSearchParams(location.hash.slice(1)).get('view')||'',supportCode:(document.querySelector('#notice')?.textContent||'').match(/Support code: ([A-Z_]+)/)?.[1]||''})).catch(()=>({}));
      console.error('FAIL '+role+': '+stage+'; endpoint HTTP statuses '+JSON.stringify(statusChecks)+'; browser runtime errors '+errors+'; navigation '+JSON.stringify(safeDiagnostics)+'; reason '+JSON.stringify(reason));
      console.log('FAILED PATH '+JSON.stringify({role,stage,records:requestTimings.filter(x=>x.started!=null&&x.started>=failedAt-60000).slice(-40).map(({started:at,...r})=>({...r,offset_ms:Math.round(at-failedAt)}))}));
    }finally{await context.close();}
  }
} finally {await browser.close();if(out)fs.rmSync(out,{recursive:true,force:true});}
if(!isolated){await requirePublishedCandidate();console.log(criticalOnly?'PASS exact published staging identity rechecked after critical verification.':'PASS exact published staging identity rechecked after five-role testing.');}
if(!saveMeasured){console.error('RELEASE BLOCKED: authorised fictional year save/read-back latency not verified; do not repeat a created year.');failed=true;}
// The temporary waiver does not change role, link, permission or financial-year save gates.
// Any failure keeps the release blocked; the owner approved release once they all pass (19 Dec 2026).
if(!failed){
 const response=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json',apikey:key,Origin:origin},body:JSON.stringify({action:'release_info'}),signal:AbortSignal.timeout(15000)});
 const info=await response.json();
 if(!response.ok||info.commit!==release.commit||info.build!==release.build)throw Error('Staging backend changed during the role run.');
 console.log((criticalOnly?'CRITICAL VERIFICATION PASSED: five role identities, restricted reads and historical financial-year proof on ':'HOSTED DIAGNOSTIC PASSED: five roles, saved links, permissions and financial-year save on ')+release.commit+'; waived performance overruns: '+waivedPerformanceCount+'.');
}
if(failed)process.exitCode=1;



