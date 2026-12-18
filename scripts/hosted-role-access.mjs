import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright';
import {build} from './build-site.mjs';
import {releaseIdentity} from './release-identity.mjs';

const roles=['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN'];
const pageURL=process.env.UAT_PAGE_URL||'https://backend-staging-foundation.pcl-crm.pages.dev/staff-pilot';
const origin=new URL(pageURL).origin;
const api='https://yfjiculexbzpkvtapudk.supabase.co/functions/v1/staff-workspace-v12';
const key='sb_publishable_ibWMisivJ2reyfJl1eHP9A_HFuFY3Hc';
const release=releaseIdentity({environment:'staging'});
const missing=roles.filter(role=>!process.env['UAT_'+role+'_LOGIN']||!process.env['UAT_'+role+'_PASSWORD']);
if(missing.length)throw Error('Mandatory fictional staging accounts missing: '+missing.join(', ')+'. Configure the corresponding UAT role secrets.');
// The main-branch staging deploy may still be starting. Never accept a different backend commit.
let matched=false;
for(let elapsed=0;elapsed<=600;elapsed+=15){
  try {
    const r=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json',apikey:key,Origin:origin},body:JSON.stringify({action:'release_info'})});
    const info=await r.json();
    if(r.ok&&info.commit===release.commit&&info.build===release.build){matched=true;break;}
  }catch{}
  if(elapsed<600)await new Promise(r=>setTimeout(r,15000));
}
if(!matched)throw Error('Staging backend is not running the exact CI checkout; role verification cannot pass.');
const out=build({env:'staging',out:'dist-hosted-role-uat'}).out;
const browser=await chromium.launch();
const contentType=file=>({'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml'}[path.extname(file)]||'application/octet-stream');
let failed=false;
const limits={home:4000,cold:6000,warm:1500};
function timing(role,kind,view,ms){const pass=ms<limits[kind];console.log((pass?'PERF PASS ':'PERF FAIL ')+role+' '+kind+' '+view+' '+ms+'ms (limit '+limits[kind]+'ms)');if(!pass)failed=true;}
try {
  for(const role of roles){
    const context=await browser.newContext({serviceWorkers:'block'});
    const page=await context.newPage();
    let stage='sign-in',errors=0,landingAttempts=0,logins=0,injectLandingFailure=false,workspaceReads=0,sectionReads=0,chatLists=0,chatBadges=0;
    const areaImports=new Set();
    page.on('request',r=>{const path=new URL(r.url()).pathname;if(path.endsWith('/staff-audit.mjs'))areaImports.add('audit');if(path.endsWith('/staff-leads.mjs'))areaImports.add('leads');});
    page.on('pageerror',()=>errors++);
    try {
      await page.route(origin+'/**',async route=>{
        const url=new URL(route.request().url());
        let file=path.resolve(out,'.'+decodeURIComponent(url.pathname));
        if(!path.extname(file))file+='.html';
        if(!file.startsWith(out+path.sep)||!fs.existsSync(file))return route.fulfill({status:404});
        return route.fulfill({status:200,contentType:contentType(file),headers:{'Cache-Control':'no-store'},body:fs.readFileSync(file)});
      });
      // Simulate one transport failure only on the repeatable landing read.
      // Login and all other operations go directly to the real staging backend.
      await page.route(api,async route=>{
        if(route.request().method()==='POST'){
          const action=route.request().postDataJSON()?.action;
          if(action==='login')logins++;
          if(action==='workspace')workspaceReads++;
          if(action==='discussion_list')chatLists++;
          if(action==='discussion_badge')chatBadges++;
          if(action==='workspace_section')sectionReads++;
          if(action==='workspace_landing'){landingAttempts++;if(injectLandingFailure){injectLandingFailure=false;return route.abort('failed');}}
        }
        return route.continue();
      });
      await page.goto(pageURL);
      await page.locator('[name="login_id"]').fill(process.env['UAT_'+role+'_LOGIN']);
      await page.locator('#loginForm [name="password"]').fill(process.env['UAT_'+role+'_PASSWORD']);
      const homeStart=performance.now();
      const landing=page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='workspace_landing',{timeout:45000});
      await page.locator('#loginForm button[type="submit"]').click();
      const lr=await landing, ld=await lr.json();
      if(!lr.ok()||ld.me?.category_code!==role||!Array.isArray(ld.me.allowed_areas)||!ld.me.allowed_areas.length)throw Error('Role landing denied or incorrect');
      await page.locator('#workspace:not([hidden]) #sideNav [data-open-workspace]').first().waitFor({timeout:30000});
      const homeMs=Math.round(performance.now()-homeStart);
      if(landingAttempts!==1||logins!==1)throw Error('Unexpected sign-in or landing retry');
      timing(role,'home','home',homeMs);
      const views=await page.locator('#sideNav [data-open-workspace]').evaluateAll(elements=>elements.map(e=>new URLSearchParams(e.hash.slice(1)).get('view')).filter(Boolean));
      const waitHome=()=>page.locator('#workspace:not([hidden]) #sideNav [data-open-workspace]').first().waitFor({timeout:45000});
      const loaded=async view=>{
        await page.locator('#sideNav button[data-view="'+view+'"][aria-current="page"]').first().waitFor({timeout:60000});
        await page.waitForFunction(()=>!document.querySelector('#landingMyWork')&&document.querySelector('#content')?.textContent.trim()&&document.querySelector('#notice')?.className!=='error',{},{timeout:30000});
        if(['PARTNER','MANAGER'].includes(role)&&view==='clients')await page.locator('#clientRegisterSummary .badge').waitFor({timeout:30000});
        if(await page.locator('dialog.leave-dialog[open]').count())throw Error('Clean navigation asked for confirmation');
        if(errors)throw Error('Runtime error in an authorized area');
      };
      const goHome=async marker=>{
        const url=new URL(pageURL);url.searchParams.set('uat_case',marker);url.hash='view=home';
        await page.goto(url.toString());await waitHome();
      };
      stage='global Messenger on Home';
      if(ld.me.can_open_messenger){
        await page.locator('#messengerButton').waitFor({timeout:30000});
        if(!chatBadges)await page.waitForResponse(r=>r.ok()&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='discussion_badge',{timeout:15000});
        if(chatLists||!chatBadges)throw Error('Messenger at login must read a count, not conversations');
        await page.locator('#messengerButton').click();
        await page.locator('#messengerPanel[open]').waitFor({timeout:30000});
        if(workspaceReads||sectionReads)throw Error('Messenger eagerly opened a workspace section');
        await page.locator('#messengerPanel [data-msgr="close"]').click();
        console.log('PASS '+role+': Messenger opens before any workspace section');
      }
      stage='resumed session safe read retry';
      const attempts=landingAttempts;
      injectLandingFailure=true;await goHome('retry');
      if(landingAttempts!==attempts+2||logins!==1)throw Error('Expected one safe read retry and one sign-in');
      const firms=x=>JSON.stringify((x.firms||[]).map(f=>f.firm_id).sort());
      let wd;
      // Every cold section starts from a fresh document with a saved session
      // and no previously loaded workspace snapshot. Do not stop on a timing
      // failure: collect all role/area measurements, but fail the release.
      for(const view of views){
        stage='cold authorized section '+view;
        areaImports.clear();await goHome('cold-'+view);
        if(areaImports.size)throw Error('Business module eagerly imported at login');
        const before=workspaceReads;
        const area=page.locator('#sideNav [data-open-workspace][href="#view='+view+'"]');
        const started=performance.now();
        const full=page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='workspace',{timeout:60000});
        await area.click();wd=await (await full).json();
        if(wd.me?.category_code!==role||!Array.isArray(wd.workspace_sections)||firms(ld)!==firms(wd))throw Error('Scope or section contract differs');
        if(view==='finance'&&wd.workspace_modules.length!==0)throw Error('Finance loaded unrelated histories');
        if(view!=='finance'&&wd.workspace_sections.includes('finance_registers'))throw Error('Unrelated financial registers loaded');
        if(wd.workspace_sections.includes('client_proposals'))throw Error('Unrelated proposals loaded');
        if(view!=='leads'&&wd.workspace_sections.includes('lead_registers'))throw Error('Unrelated lead data loaded');
        if(!['time','team'].includes(view)&&wd.workspace_sections.includes('people_registers'))throw Error('Unrelated HR data loaded');
        await loaded(view);
        if([...areaImports].some(area=>area!==view))throw Error('Unrelated business chunk loaded');
        if(['audit','leads'].includes(view)&&!areaImports.has(view))throw Error('Missing independent business chunk');
        if(workspaceReads!==before+1)throw Error('Unexpected second full workspace load');
        timing(role,'cold',view,Math.round(performance.now()-started));
      }
      // Prime the allowed routes and then measure warm revisits.
      for(const pass of [0,1])for(const view of views){
        stage='warm authorized section '+view;
        const target=page.locator('#sideNav button[data-view="'+view+'"]');
        if(!await target.count())throw Error('Authorized navigation section missing');
        const start=performance.now();
        await target.first().click();await loaded(view);
        if(pass)timing(role,'warm',view,Math.round(performance.now()-start));
      }
      // Proposals are a sub-register, not a requirement for the Clients landing.
      if(views.includes('clients')){
        stage='on-demand proposals link';
        await page.locator('#sideNav button[data-view="clients"]').first().click();await loaded('clients');
        const proposal=page.locator('[data-load-client-proposals]');
        if(await proposal.count()){
          const started=workspaceReads;
          await proposal.click();
          await page.waitForFunction(()=>!document.querySelector('[data-load-client-proposals]'),{},{timeout:30000});
          if(workspaceReads!==started)throw Error('Proposals reread the full workspace');
        }
      }
      // Restore the last section explicitly before the saved-session test.
      await page.locator('#sideNav button[data-view="'+views.at(-1)+'"]').first().click();await loaded(views.at(-1));
      stage='saved section link';
      const lastView=views.at(-1);
      await page.reload();await loaded(lastView);
      if(errors||logins!==1)throw Error('Runtime error or unexpected sign-in on resumed session');
      // Deep links to records use scoped fictional records returned by the
      // actual backend, never arbitrary guessed IDs or production clients.
      const links=[];
      const client=wd?.clients?.find(c=>c.details_visible);
      const project=wd?.projects?.[0],task=wd?.tasks?.[0];
      if(views.includes('clients')&&client)links.push(['client',client.client_id,'#clientProfileTitle']);
      if(views.includes('projects')&&project)links.push(['project',project.project_id,null]);
      if(views.includes('projects')&&task)links.push(['task',task.task_id,'#taskWorkspaceTitle']);
      for(const [key,id,selector] of links){
        stage='direct '+key+' link';
        const url=new URL(pageURL);url.hash=new URLSearchParams({[key]:id}).toString();
        await page.goto(url.toString());
        if(selector)await page.locator(selector).waitFor({timeout:60000});
        else await page.locator('#logout').waitFor({timeout:60000});
        await page.waitForFunction(()=>!document.querySelector('#landingMyWork')&&document.querySelector('#content')?.textContent.trim(),{},{timeout:30000});
        if((await page.locator('#content').textContent()).includes('Workspace unavailable'))throw Error('Scoped record unavailable');
        await page.reload();
        if(selector)await page.locator(selector).waitFor({timeout:60000});
        else await page.locator('#logout').waitFor({timeout:60000});
        if(await page.locator('#loginForm').isVisible())throw Error('Direct link lost saved session');
        console.log('PASS '+role+': '+key+' direct link and refresh');
      }
      if(views.includes('clients')&&!client||views.includes('projects')&&(!project||!task)){
        failed=true;console.error('FIXTURE GAP '+role+': missing authorized fictional client/project/task; record-link verification incomplete.');
      }
      console.log('CHECKED '+role+': '+views.length+' authorized main sections, firm scope, saved session and available record links.');
    }catch {
      // Do not print Playwright error objects: they may contain login or response details.
      failed=true;console.error('FAIL '+role+': '+stage+' (see sanitized workspace diagnostics in browser).');
    }finally{await context.close();}
  }
} finally {await browser.close();fs.rmSync(out,{recursive:true,force:true});}
if(failed)process.exitCode=1;


