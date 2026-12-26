// Hosted staging check for the PCL Nexus. Fictional accounts and a fictional client only.
// 1. Release identity: the published HTML, manifest and live server match the exact Git commit and build.
// 2. Sign-in: the page loads in Chromium with sign-in enabled and no release warning.
// 3. Optional role checks (secrets UAT_<ROLE>_LOGIN / _PASSWORD): each account signs in with its role.
// 4. Optional workflow checks (variables UAT_CLIENT_ID, UAT_PROJECT_ID, UAT_PERIOD_ID): mapping reviewed at
//    posting, KYC evidence verified by someone else, depreciation posted from a submitted asset.
// Credentials are read from the environment only and never printed.
import fs from 'node:fs';
import {chromium} from 'playwright';
import {serveIsolatedBuild,stagingTarget} from './pr627-staging.mjs';
import {releaseIdentity} from './release-identity.mjs';
import {pageRelease,matchesRelease} from './hosted-release-gate.mjs';
import {checkHostedFixture} from './hosted-fixture-preflight.mjs';

const target=stagingTarget();
const {page:PAGE,key:KEY}=target,API=target.isolated?target.api:process.env.UAT_API_URL||target.api,ORIGIN=new URL(PAGE).origin;
const isolatedSite=target.isolated?await serveIsolatedBuild():null;
const expectedRelease=releaseIdentity({environment:'staging'}),expected=expectedRelease.build;
const waitSeconds=Number(process.env.UAT_WAIT_SECONDS||600),stamp=new Date().toISOString().replace(/\D/g,'').slice(0,14);
const results=[];let failed=false;
const record=(name,ok,detail='')=>{results.push({name,ok,detail});if(!ok)failed=true;console.log(`${ok?'PASS':'FAIL'} ${name}${detail?' — '+detail:''}`);};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

async function call(payload,token){
 const r=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json',apikey:KEY,Origin:ORIGIN,...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(payload)});
 const body=await r.json().catch(()=>({}));return {status:r.status,body};
}
async function ok(payload,token){const r=await call(payload,token);if(r.status!==200)throw Error(`${payload.action}: HTTP ${r.status} ${r.body.error||''}`);return r.body;}
async function refused(name,payload,token,pattern){const r=await call(payload,token);record(name,r.status>=400&&r.status<500&&pattern.test(r.body.error||''),`HTTP ${r.status} ${r.body.error||''}`);}

async function identity(){
 let live={},followups=false,pageOK=false;
 for(let waited=0;waited<=waitSeconds;waited+=20){
  const r=await fetch(PAGE,{cache:'no-store'}),html=await r.text();
  live=pageRelease(html);
  pageOK=r.ok&&matchesRelease(live,expectedRelease);
  followups=/src="staff-pilot-auth\.js\?(?:release=[0-9a-f]{40}|[^"]*&amp;followups=1(?:&amp;[^"]*)?)"/.test(html);
  if(pageOK&&followups)break;
  console.log('Waiting for the exact staging Pages release with Home Messenger');
  if(waited<waitSeconds)await sleep(20000);
 }
 record('Live page exactly matches this commit',pageOK);
 record('Live page includes the Home Messenger update',followups);
 const manifestResponse=await fetch(new URL('/release-info.json',PAGE),{cache:'no-store'});
 const manifest=await manifestResponse.json().catch(()=>null);
 record('Published frontend manifest matches this commit',manifestResponse.ok&&matchesRelease(manifest,expectedRelease));
 const server=await call({action:'release_info'});
 record('Live server exactly matches this commit',server.status===200&&matchesRelease(server.body,expectedRelease));
 if(failed)throw Error('Staging frontend and backend must match the exact checkout before sign-in or workflow writes.');
 for(const slug of ['staff-workspace-v6','staff-workspace-v7','staff-workspace-v8','staff-workspace-v9','staff-workspace-v10','staff-pilot']){
  const r=await fetch(API.replace(/staff-workspace-v12$/,slug),{method:'POST',headers:{'Content-Type':'application/json',apikey:KEY,Origin:ORIGIN},body:'{"action":"login"}'});
  record(`Retired endpoint ${slug} answers 410`,r.status===410,`HTTP ${r.status}`);
 }
 const anonymous=await call({action:'workspace'});
 record('Anonymous protected call is refused',[401,403].includes(anonymous.status),`HTTP ${anonymous.status}`);
}

async function browserCheck(){
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(PAGE,{waitUntil:'networkidle'});
  await page.waitForFunction(()=>document.documentElement.dataset.staffPilotReady==='true',null,{timeout:20000});
  const rendered=await page.evaluate(()=>({build:document.documentElement.dataset.build,commit:document.documentElement.dataset.releaseCommit}));
  record('Chromium rendered the exact staging release',matchesRelease(rendered,expectedRelease));
  const enabled=!(await page.locator('#loginForm button[type="submit"]').isDisabled());
  await page.waitForFunction(()=>'serverBuild' in document.documentElement.dataset,null,{timeout:15000}).catch(()=>{});
  const warning=await page.locator('#releaseCheck').isVisible();
  record('Sign-in page ready in Chromium',enabled&&!warning&&!errors.length,`sign-in ${enabled?'enabled':'disabled'}, release warning ${warning?'shown':'none'}, page errors ${errors.length}`);
 }finally{await browser.close();}
}

const ROLES={ASSISTANT:'preparer',MANAGER:'reviewer',PARTNER:'approver'},sessions={};
async function signIn(){
 for(const role of Object.keys(ROLES)){
  const login=process.env[`UAT_${role}_LOGIN`],password=process.env[`UAT_${role}_PASSWORD`];if(!login||!password)return false;
  try{const s=await ok({action:'login',login_id:login,password});const w=await ok({action:'workspace'},s.access_token);sessions[role]={token:s.access_token,me:w.me,workspace:w};
   record(`${ROLES[role]} signs in with the ${role} role`,w.me?.category_code===role,`role ${w.me?.category_code}`);}
  catch(e){record(`${ROLES[role]} signs in`,false,e.message);}
 }
 return Object.keys(sessions).length===3;
}
const as=role=>sessions[role].token;

async function mappingFlow(base,period){
 const name='Hosted UAT mapping '+stamp;
 await ok({action:'v3_client_account_mapping_add',client_id:process.env.UAT_CLIENT_ID,source_account_code:'HUAT-'+stamp,source_account_name:name,erp_account_code:'61180',effective_from:period.starts_on.slice(0,10)},as('MANAGER'));
 await refused('Separate mapping approval is retired',{action:'v3_client_account_mapping_approve_batch',client_id:process.env.UAT_CLIENT_ID,items:[]},as('PARTNER'),/no longer have a separate approval/);
 const entry=(code,debit,credit)=>({account_code:code,debit,credit,source_status:'Confirmed',source_reference:'Hosted UAT fictional evidence'});
 const date=period.starts_on.slice(0,10);
 const j=await ok({...base,action:'ledger_journal_save',kind:'Adjustment',reference:'HUAT-'+stamp,journal_date:date,evidence:'Fictional hosted UAT adjustment, reversed in the same run',lines:[entry('61180',1,0),entry('20000',0,1)]},as('ASSISTANT'));
 let r=await ok({...base,action:'ledger_journal_read',journal_id:j.journal_id},as('ASSISTANT'));
 await ok({...base,action:'ledger_journal_submit',journal_id:j.journal_id,revision:r.journal.revision},as('ASSISTANT'));
 r=await ok({...base,action:'ledger_journal_read',journal_id:j.journal_id},as('ASSISTANT'));
 await refused('An Assistant journal cannot be posted before it is checked',{...base,action:'ledger_journal_review',journal_id:j.journal_id,revision:r.journal.revision,status:'Posted',review_note:'Hosted UAT unchecked posting attempt'},as('PARTNER'),/must check it before/);
 await ok({...base,action:'ledger_journal_check',journal_id:j.journal_id,revision:r.journal.revision,outcome:'Checked',check_note:'Hosted UAT check against the source schedule'},as('MANAGER'));
 r=await ok({...base,action:'ledger_journal_read',journal_id:j.journal_id},as('ASSISTANT'));
 await refused('The checker or mapping creator cannot post the journal',{...base,action:'ledger_journal_review',journal_id:j.journal_id,revision:r.journal.revision,status:'Posted',review_note:'Hosted UAT self-review attempt'},as('MANAGER'),/You checked this entry|You set up the client account mapping/);
 const posted=await ok({...base,action:'ledger_journal_review',journal_id:j.journal_id,revision:r.journal.revision,status:'Posted',review_note:'Hosted UAT independent review of mapping and journal'},as('PARTNER'));
 record('Independent posting activates the new mapping',posted.activated_mapping_count>=1,`activated ${posted.activated_mapping_count}`);
 const rev=await ok({...base,action:'ledger_reverse',journal_id:j.journal_id,reference:'HUAT-R-'+stamp,journal_date:date,evidence:'Reversal of the fictional hosted UAT adjustment'},as('MANAGER'));
 let x=await ok({...base,action:'ledger_journal_read',journal_id:rev.journal_id},as('MANAGER'));await ok({...base,action:'ledger_journal_submit',journal_id:rev.journal_id,revision:x.journal.revision},as('MANAGER'));
 x=await ok({...base,action:'ledger_journal_read',journal_id:rev.journal_id},as('MANAGER'));await ok({...base,action:'ledger_journal_review',journal_id:rev.journal_id,revision:x.journal.revision,status:'Posted',review_note:'Hosted UAT reversal reviewed'},as('PARTNER'));
 record('Hosted UAT adjustment reversed',true);
}

async function kycFlow(){
 const cid=process.env.UAT_CLIENT_ID,today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
 const compliance=async role=>((await ok({action:'workspace'},as(role))).suite?.compliance||[]).find(x=>x.client_id===cid);
 const e=await ok({action:'compliance_evidence_save',client_id:cid,document_type:'KRA_PIN',evidence_form:'online',online_source:'iTax (hosted UAT)',online_reference:'HUAT-'+stamp,evidence_date:today,change_reason:'Hosted UAT online check'},as('MANAGER'));
 let c=await compliance('MANAGER');
 await refused('KYC: the person who recorded evidence cannot verify',{action:'compliance_verify',client_id:cid,revision:c?.revision},as('MANAGER'),/different Manager or Partner/);
 const v=await call({action:'compliance_verify',client_id:cid,revision:c?.revision,review_note:'Hosted UAT independent KYC verification'},as('PARTNER'));
 record('KYC: a different person verifies',v.status===200,v.status===200?'':`HTTP ${v.status} ${v.body.error||''} (check the fictional client's KYC file is otherwise complete)`);
 await ok({action:'compliance_evidence_remove',client_id:cid,evidence_id:e.evidence_id,revision:1,change_reason:'Hosted UAT clean-up'},as('PARTNER'));
 c=await compliance('MANAGER');const back=await call({action:'compliance_verify',client_id:cid,revision:c?.revision,review_note:'Hosted UAT clean-up verification'},as('MANAGER'));
 record('KYC: withdrawal reopens review and is verified again',back.status===200,back.status===200?'':`HTTP ${back.status} ${back.body.error||''}`);
}

function matchingComputerRates(period,rates){
 const start=String(period?.starts_on||'').slice(0,10),end=String(period?.ends_on||'').slice(0,10);
 if(!start||!end||!Array.isArray(rates))return [];
 return rates.filter(r=>r.class_code==='COMPUTER'&&String(r.effective_from||'').slice(0,10)<=start&&String(r.covered_to||r.effective_to||'').slice(0,10)>=end);
}
async function depreciationFlow(base,period,rates){
 const matches=matchingComputerRates(period,rates);if(matches.length!==1){record('Depreciation: exactly one COMPUTER rate covers the financial year',false,`matching rates: ${matches.length}`);return;}const computer=matches[0];
 const start=period.starts_on.slice(0,10);
 const asset=await ok({...base,action:'ledger_asset_save',asset_name:'Hosted UAT computer '+stamp,asset_account:'15006',rate_id:computer.rate_id,first_use_date:start,cost:1000,business_percentage:100,noncommercial_vehicle:false,evidence:'Fictional hosted UAT invoice and first-use evidence'},as('ASSISTANT'));
 let a=await ok({...base,action:'ledger_asset_read',asset_id:asset.asset_id},as('ASSISTANT'));
 await ok({...base,action:'ledger_asset_submit',asset_id:asset.asset_id,revision:a.asset.revision},as('ASSISTANT'));
 const charge=await ok({...base,action:'ledger_depreciation_create',asset_id:asset.asset_id,starts_on:start,ends_on:start,reference:'HUAT-DEP-'+stamp,evidence:'Fictional hosted UAT one-day charge'},as('ASSISTANT'));
 let j=await ok({...base,action:'ledger_journal_read',journal_id:charge.journal_id},as('ASSISTANT'));
 await ok({...base,action:'ledger_journal_submit',journal_id:charge.journal_id,revision:j.journal.revision},as('ASSISTANT'));
 j=await ok({...base,action:'ledger_journal_read',journal_id:charge.journal_id},as('ASSISTANT'));
 await ok({...base,action:'ledger_journal_check',journal_id:charge.journal_id,revision:j.journal.revision,outcome:'Checked',check_note:'Hosted UAT check of classification, class rate and charge'},as('MANAGER'));
 j=await ok({...base,action:'ledger_journal_read',journal_id:charge.journal_id},as('ASSISTANT'));
 await ok({...base,action:'ledger_journal_review',journal_id:charge.journal_id,revision:j.journal.revision,status:'Posted',review_note:'Hosted UAT review of classification, class rate and charge'},as('PARTNER'));
 a=await ok({...base,action:'ledger_asset_read',asset_id:asset.asset_id},as('ASSISTANT'));
 record('Depreciation posting approves the submitted asset',a.asset.status==='Approved'&&a.asset.reviewed_by===sessions.MANAGER.me.staff_id,`asset ${a.asset.status}`);
}

try{
 await identity();
 await browserCheck();
 if(failed)throw Error('Hosted staging identity or Chromium readiness failed; no workflow writes performed.');
 if(process.env.PCL_IDENTITY_ONLY==='1'){
  record('Critical identity and security smoke checks completed; no workflow writes',true);
 }else if(await signIn()){
  if(process.env.PCL_FIXTURE_PREFLIGHT_ONLY==='1'){
   if(failed)throw Error('Fixture preflight: account roles must match before checking the fixture.');
   const check=await checkHostedFixture({clientId:process.env.UAT_CLIENT_ID,projectId:process.env.UAT_PROJECT_ID,periodId:process.env.UAT_PERIOD_ID,readLedger:payload=>call(payload,as('ASSISTANT'))});
   record('Fictional ledger fixture preflight',check.ok,check.detail);
   if(check.ok){
    const ledger=await ok({action:'ledger_periods',project_id:process.env.UAT_PROJECT_ID},as('ASSISTANT'));
    const period=ledger.periods?.find(p=>p.period_id===process.env.UAT_PERIOD_ID);
    const matches=matchingComputerRates(period,ledger.rates);
    record('Fictional fixture: exactly one COMPUTER rate covers its year',matches.length===1,`matching rates: ${matches.length}`);
    const profile=(sessions.MANAGER.workspace.suite?.compliance||[]).find(x=>x.client_id===process.env.UAT_CLIENT_ID);
    record('Fictional fixture: PEP status is recorded',!!profile?.pep_status,profile?.pep_status?'':'Check the fictional client KYC profile before acceptance.');
   }
  }else{
  for(const role of Object.keys(ROLES)){
   const response=await call({action:'communication_followup_list'},as(role));
   record(`${role} can load My Follow-ups`,response.status===200&&Array.isArray(response.body.items),`HTTP ${response.status}`);
  }
  if(process.env.UAT_CLIENT_ID&&process.env.UAT_PROJECT_ID&&process.env.UAT_PERIOD_ID){
   const base={project_id:process.env.UAT_PROJECT_ID,period_id:process.env.UAT_PERIOD_ID};
   const ledger=await ok({action:'ledger_periods',project_id:base.project_id},as('ASSISTANT')),period=ledger.periods.find(p=>p.period_id===base.period_id);
   if(!period||period.status!=='Open')record('Fictional client year is open',false,period?period.status:'period not found');
   else for(const [name,run] of [['Mapping at Gate B',()=>mappingFlow(base,period)],['KYC evidence',kycFlow],['Depreciation at Gate B',()=>depreciationFlow(base,period,ledger.rates)]]){try{await run();}catch(e){record(name,false,e.message);}}
  }else console.log('Workflow checks skipped: set UAT_CLIENT_ID, UAT_PROJECT_ID and UAT_PERIOD_ID repository variables.');
  }
 }else if(process.env.PCL_FIXTURE_PREFLIGHT_ONLY==='1'){
  record('Fictional ledger fixture preflight',false,'Fictional Assistant, Manager and Partner sign-ins are required.');
 }else console.log('Role checks skipped: set UAT_ASSISTANT/MANAGER/PARTNER _LOGIN and _PASSWORD secrets.');
}catch(e){record('Hosted UAT run',false,e.message);}
finally{
 for(const s of Object.values(sessions))await call({action:'logout'},s.token).catch(()=>{});
 if(isolatedSite)await new Promise(resolve=>isolatedSite.close(resolve));
}

if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,`### Hosted staging check (build ${expected})\n\n| Check | Result | Detail |\n|---|---|---|\n${results.map(r=>`| ${r.name} | ${r.ok?'✅ Pass':'❌ Fail'} | ${String(r.detail).replace(/\|/g,'/')} |`).join('\n')}\n\nVAT/PAYE computation confirming its summary remains a manual staff test.\n`);
process.exitCode=failed?1:0;
