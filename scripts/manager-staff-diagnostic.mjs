import {chromium} from 'playwright';
import {releaseIdentity} from './release-identity.mjs';
import {stagingTarget} from './pr627-staging.mjs';
import {requirePublishedStagingIdentity,requireStagingPreviewRef} from './published-staging-identity.mjs';
import {permittedRequest,stagingOrigin,apiUrl} from './manager-probe-policy.mjs';

const expected='2699c9c5c29b958ebec5792bd3c2a0fdde1cd59f';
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
  if(!allowed){const label=knownBlocked.has(action)?action:(sameApi(req.url())?'other_api':'other_resource');blocked.set(label,(blocked.get(label)||0)+1);return route.abort('blockedbyclient');}
  return route.continue();
 });
 const page=await context.newPage();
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
 for(let i=1;i<=5;i++){
  stage='cold sample '+i+' home';
  const url=new URL(target.page);url.searchParams.set('uat_case','manager-staff-readonly-'+i);url.hash='view=home';
  await page.goto(url.toString(),{waitUntil:'domcontentloaded',timeout:45000});
  await page.locator('#workspace:not([hidden]) #sideNav [data-open-workspace]').first().waitFor({timeout:45000});
  const area=page.locator('#sideNav [data-open-workspace][href="#view=staff"]');
  if(await area.count()!==1)throw Error('Authorized Staff link missing');
  stage='cold sample '+i+' Staff';
  const start=performance.now();
  const full=page.waitForResponse(r=>r.ok()&&isAction(r,'workspace'),{timeout:60000});
  await area.click();const wd=await (await full).json();
  if(wd.me?.category_code!=='MANAGER'||!wd.access_context?.scope_stamp)throw Error('Workspace scope mismatch');
  stage='cold sample '+i+' navigation';
  await page.locator('#sideNav button[data-view="staff"][aria-current="page"]').first().waitFor({timeout:60000});
  stage='cold sample '+i+' rendering';
  const allowPresenceNotice=(blocked.get('presence_heartbeat')||0)>0;
  await page.waitForFunction(({allowPresenceNotice})=>{
   const notice=document.querySelector('#notice');
   const expectedBlockedPresence=allowPresenceNotice&&notice?.textContent==='Presence could not refresh. Your login is unchanged.';
   return !document.querySelector('#landingMyWork')&&!!document.querySelector('#content')?.textContent.trim()&&(notice?.className!=='error'||expectedBlockedPresence);
  },{allowPresenceNotice},{timeout:30000});
  const ms=Math.round(performance.now()-start);if(ms>=6000)failed=true;
  console.log(`SAMPLE ${i}: ${ms} ms ${ms<6000?'PASS':'FAIL'} (<6000 ms)`);
  if(i<5)await new Promise(r=>setTimeout(r,5000));
 }
 await verify();
 console.log('Blocked background requests: '+JSON.stringify(Object.fromEntries(blocked)));
 console.log('Diagnostic only: blocked presence and its exact expected warning change the workload and rendering check; full acceptance remains required.');
 if(failed)process.exitCode=1;
}catch(e){console.error('Diagnostic stopped at '+stage+' ('+(e?.name==='TimeoutError'?'timeout':'check failed')+'); blocked request counts: '+JSON.stringify(Object.fromEntries(blocked))+'. No response bodies or credentials printed.');process.exitCode=1;}
finally{await browser.close();}
