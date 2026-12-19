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
try {
  for(const role of roles){
    const context=await browser.newContext({serviceWorkers:'block'});
    const page=await context.newPage();
    let stage='sign-in',errors=0,landingAttempts=0,logins=0;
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
          if(action==='workspace_landing'&&++landingAttempts===1)return route.abort('failed');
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
      if(landingAttempts!==2||logins!==1)throw Error('Expected one safe read retry and one sign-in');
      if(homeMs>20000)throw Error('Staging Home performance gate exceeded');
      const views=await page.locator('#sideNav [data-open-workspace]').evaluateAll(elements=>elements.map(e=>new URLSearchParams(e.hash.slice(1)).get('view')).filter(Boolean));
      stage='authorized work area';
      const finance=page.locator('#sideNav [data-open-workspace][href="#view=finance"]');
      const projects=page.locator('#sideNav [data-open-workspace][href="#view=projects"]');
      const area=await finance.count()?finance:await projects.count()?projects:page.locator('#sideNav [data-open-workspace]').first();
      const initialView=new URLSearchParams((await area.getAttribute('href')).slice(1)).get('view');
      const areaStart=performance.now();
      const full=page.waitForResponse(r=>r.ok()&&r.url()===api&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='workspace',{timeout:60000});
      await area.click();
      const wr=await full, wd=await wr.json();
      if(!wr.ok()||wd.me?.category_code!==role||!Array.isArray(wd.workspace_modules))throw Error('Full workspace denied or wrong role');
      if(initialView==='finance'&&wd.workspace_modules.length!==0)throw Error('Finance loaded unrelated work histories');
      // The server must retain the same authorized firm list between landing and full workspace.
      const firms=x=>JSON.stringify((x.firms||[]).map(f=>f.firm_id).sort());
      if(firms(ld)!==firms(wd))throw Error('Firm scope differs');
      await page.locator('#logout').waitFor({timeout:30000});
      await page.waitForFunction(()=>!document.querySelector('#landingMyWork')&&document.querySelector('#content')?.textContent.trim()&&document.querySelector('#notice')?.className!=='error',{},{timeout:30000});
      const initialMs=Math.round(performance.now()-areaStart);
      if(initialMs>45000)throw Error('Staging first area performance gate exceeded');
      if(errors)throw Error('Runtime error');

      // Verify every main navigation section granted to this role, not just Projects.
      // The sidebar selection proves that the restored DOM is the requested area.
      for(const view of views){
        if(view===initialView)continue;
        stage='authorized section '+view;
        const target=page.locator('#sideNav button[data-view="'+view+'"]');
        if(!await target.count())throw Error('An authorized navigation section is missing');
        await target.first().click();
        const switchButton=page.getByRole('button',{name:'Switch area',exact:true});
        try{await switchButton.waitFor({state:'visible',timeout:3000});await switchButton.click();}catch(e){if(await page.locator('dialog.leave-dialog[open]').count())throw e;}
        await page.locator('#sideNav button[data-view="'+view+'"][aria-current="page"]').first().waitFor({timeout:60000});
        await page.waitForFunction(()=>!document.querySelector('#landingMyWork')&&document.querySelector('#content')?.textContent.trim()&&document.querySelector('#notice')?.className!=='error',{},{timeout:30000});
        if(errors)throw Error('Runtime error in an authorized area');
      }
      // Open the last section in the still-signed-in tab (no credentials entered again).
      stage='saved browser session';
      const resumeStart=performance.now();
      await page.reload();
      await page.locator('#logout').waitFor({timeout:45000});
      await page.waitForFunction(()=>!document.querySelector('#landingMyWork')&&document.querySelector('#content')?.textContent.trim()&&document.querySelector('#notice')?.className!=='error',{},{timeout:30000});
      const resumeMs=Math.round(performance.now()-resumeStart);
      if(errors||logins!==1)throw Error('Runtime error or unexpected sign-in on resumed session');
      if(resumeMs>45000)throw Error('Staging saved session performance gate exceeded');
      console.log('PASS '+role+': fresh sign-in, safe read retry, '+views.length+' authorized workspace sections, firm scope and resumed session. Home '+homeMs+'ms; first area '+initialMs+'ms; resume '+resumeMs+'ms.');
    }catch {
      // Do not print Playwright error objects: they may contain login or response details.
      failed=true;console.error('FAIL '+role+': '+stage+' (see sanitized workspace diagnostics in browser).');
    }finally{await context.close();}
  }
} finally {await browser.close();fs.rmSync(out,{recursive:true,force:true});}
if(failed)process.exitCode=1;

