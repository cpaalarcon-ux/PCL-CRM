import {chromium} from 'playwright';
import {releaseIdentity} from './release-identity.mjs';
import {stagingTarget} from './pr627-staging.mjs';
import {requirePublishedStagingIdentity,requireStagingPreviewRef} from './published-staging-identity.mjs';
import {permittedRequest,stagingOrigin,apiUrl} from './manager-probe-policy.mjs';

const expected='5b34111600fc1f56d1ada369f125bae540b8e63c';
const login=process.env.UAT_MANAGER_LOGIN, password=process.env.UAT_MANAGER_PASSWORD;
if(typeof login!=='string'||login.toLowerCase()!=='ep002'||!password) throw Error('Fictional Manager credentials unavailable');
const target=stagingTarget({...process.env,PCL_ISOLATED_STAGING:'false',UAT_PAGE_URL:stagingOrigin+'/staff-pilot'});
if(target.api!==apiUrl||target.page!==stagingOrigin+'/staff-pilot')throw Error('Unexpected staging target');
const release=releaseIdentity({environment:'staging',commit:expected});
const verify=async()=>{
  requireStagingPreviewRef({page:target.page,release,candidateRequired:true});
  await requirePublishedStagingIdentity({page:target.page,api:target.api,key:target.key,release});
  requireStagingPreviewRef({page:target.page,release,candidateRequired:true});
};
const sameApi=u=>{try{const v=new URL(u);return v.origin+v.pathname===apiUrl;}catch{return false;}};
const isAction=(r,action)=>{try{return sameApi(r.url())&&r.request().method()==='POST'&&r.request().postDataJSON()?.action===action;}catch{return false;}};
const blocked=new Map();
// Only fixed action names from the checked-out application may appear in logs.
// Unknown values are grouped; request bodies and identities are never printed.
const knownBlocked=new Set(['presence_heartbeat','presence_clock_out','presence_state','presence_team','presence_report','timer_start','timer_stop','discussion_badge','discussion_list','discussion_read','workspace_section','workspace_record','workspace_read_profile','refresh_session','session_activity','social_badge','social_list','incoming_badge','sar_menu','forensic_menu','v3_review_queue','view_staff_options','staff_access_read','staff_rights_read','manager_password_reset_targets','client_register_page','notification_read','work_queue','tax_calendar_read','ledger_read']);
await verify();
const browser=await chromium.launch();
let stage='browser setup';
try{
 const context=await browser.newContext({serviceWorkers:'block'});
 await context.routeWebSocket('**/*',socket=>socket.close());
 await context.route('**/*',async route=>{
  const req=route.request();let action='other';
  try{action=req.postDataJSON()?.action||'other';}catch{}
  const allowed=permittedRequest({url:req.url(),method:req.method(),body:req.postData()});
  if(!allowed){let label=knownBlocked.has(action)?action:(sameApi(req.url())?'other_api':'other_resource');
   if(action==='workspace_section'){
    try{const p=req.postDataJSON(),safe=new Set(['client_status_register','staff_firm_register','contact_register','document_register','communications_registers']);
     const sections=p.sections??[p.section];if(Array.isArray(sections)&&sections.length&&sections.every(x=>safe.has(x)))label='workspace_section:'+sections.slice().sort().join('+');
    }catch{}
   }
   blocked.set(label,(blocked.get(label)||0)+1);return route.abort('blockedbyclient');}
  return route.continue();
 });
 const page=await context.newPage();
 const starts=new WeakMap(), reads=[];
 page.on('request',r=>{try{if(sameApi(r.url())&&r.method()==='POST'&&r.postDataJSON()?.action==='communication_followup_list')starts.set(r,performance.now());}catch{}});
 page.on('response',r=>{const started=starts.get(r.request());if(started!==undefined)reads.push({started,headers:performance.now(),status:r.status()});});
 stage='open staging page';
 await page.goto(target.page,{waitUntil:'domcontentloaded',timeout:45000});
 const html=await page.evaluate(()=>({commit:document.documentElement.dataset.releaseCommit,build:document.documentElement.dataset.build}));
 if(html.commit!==expected||html.build!==release.build)throw Error('Browser identity mismatch');
 await page.locator('[name="login_id"]').fill(login);
 await page.locator('#loginForm [name="password"]').fill(password);
 stage='fictional Manager login and landing';
 const landing=page.waitForResponse(r=>r.ok()&&isAction(r,'workspace_landing'),{timeout:45000});
 await page.locator('#loginForm button[type="submit"]').click();
 const ld=await (await landing).json();
 if(ld.me?.category_code!=='MANAGER'||ld.uat_client_scope!==true||!ld.access_context?.scope_stamp)throw Error('Manager or fictional scope mismatch');
 await page.locator('#workspace:not([hidden]) #sideNav [data-open-workspace]').first().waitFor({timeout:45000});
 let failed=false;
 const waitReady=async()=>{
  await page.locator('#sideNav button[data-view="communications"][aria-current="page"]').first().waitFor({timeout:60000});
  await page.waitForFunction(()=>!document.querySelector('#landingMyWork')&&!!document.querySelector('#content')?.textContent.trim(),{},{timeout:30000});
  const pane=page.locator('#communicationFollowups:is([data-followup-state="ready"],[data-followup-state="error"])');
  await pane.waitFor({timeout:30000});
  if(await pane.getAttribute('data-followup-state')!=='ready')throw Error('Follow-up view unavailable');
 };
 // Prime the communications page, then switch away and back for each warm sample.
 stage='prime Communications';
 await page.locator('#sideNav [data-open-workspace][href="#view=communications"]').click();
 await waitReady();
 for(let i=1;i<=5;i++){
  stage='warm sample '+i+' switch away';
  await page.locator('#sideNav button[data-view="clients"]').first().click();
  stage='warm sample '+i+' switch-away confirmation';
  const switchButton=page.getByRole('button',{name:'Switch area',exact:true});
  const selected=page.locator('#sideNav button[data-view="clients"][aria-current="page"]').first();
  await Promise.race([switchButton.waitFor({state:'visible',timeout:15000}),selected.waitFor({timeout:15000})]);
  if(await switchButton.isVisible())await switchButton.click();
  stage='warm sample '+i+' switch-away ready';
  await selected.waitFor({timeout:30000});
  stage='warm sample '+i+' Communications';
  const t=performance.now();
  await page.locator('#sideNav button[data-view="communications"]').first().click();
  const target=page.locator('#sideNav button[data-view="communications"][aria-current="page"]').first();
  await Promise.race([switchButton.waitFor({state:'visible',timeout:15000}),target.waitFor({timeout:15000})]);
  if(await switchButton.isVisible())await switchButton.click();
  await waitReady();
  const ms=Math.round(performance.now()-t);if(ms>=1500)failed=true;
  console.log(`SAMPLE ${i}: ${ms} ms ${ms<1500?'PASS':'FAIL'} (<1500 ms)`);
  const sample=reads.filter(r=>r.started>=t);
  console.log(`SAMPLE ${i} follow-up requests: ${sample.length}; headers elapsed ms: ${sample.map(r=>Math.round(r.headers-r.started)).join(',')||'none'}; HTTP: ${sample.map(r=>r.status).join(',')||'none'}`);
 }
 await verify();
 console.log('Blocked background requests: '+JSON.stringify(Object.fromEntries(blocked)));
 console.log('Diagnostic only: blocked background requests change the workload; full acceptance remains required.');
 if(failed)process.exitCode=1;
}catch(e){console.error('Diagnostic stopped at '+stage+' ('+(e?.name==='TimeoutError'?'timeout':'check failed')+'); blocked request counts: '+JSON.stringify(Object.fromEntries(blocked))+'. No response bodies or credentials printed.');process.exitCode=1;}
finally{await browser.close();}
