// Two real built module graphs; a deployment occurs while each role is still on Home.
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const roles=['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN'];
const first='a'.repeat(40),next='b'.repeat(40);
const root=path.resolve(__dirname,'..');
const dirs=['dist-release-browser-a-'+process.pid,'dist-release-browser-b-'+process.pid];
let active=first,outputs={};
const server=http.createServer((req,res)=>{
  const dir=outputs[active],url=new URL(req.url,'http://localhost');
  let file=path.resolve(dir,'.'+url.pathname);if(!path.extname(file))file+='.html';
  if(!file.startsWith(dir+path.sep)||!fs.existsSync(file)){res.writeHead(404);return res.end();}
  const mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp'};
  res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');
  res.setHeader('Cache-Control','no-store');res.end(fs.readFileSync(file));
});
(async()=>{
 const {build}=await import('../scripts/build-site.mjs');
 const {defaultStaffAreas}=await import('../staff-access-control.mjs');
 outputs[first]=build({env:'staging',out:dirs[0],commit:first}).out;
 outputs[next]=build({env:'staging',out:dirs[1],commit:next}).out;
 const manifest=()=>JSON.parse(fs.readFileSync(path.join(outputs[active],'release-info.json')));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({headless:true,...(process.env.PCL_BROWSER_EXECUTABLE?{executablePath:process.env.PCL_BROWSER_EXECUTABLE}:{}),args:['--no-sandbox']});
 try{
  for(const role of roles){
   active=first;let logins=0,importURLs=[];
   const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();
   try{
    await page.route('**/staff-pilot.mjs*',route=>{importURLs.push(route.request().url());return route.abort();});
    await page.route('https://yfjiculexbzpkvtapudk.supabase.co/**',async route=>{
      const p=route.request().postDataJSON()||{};let result={ok:true};
      if(p.action==='login'){logins++;result={access_token:'fictional-access-token',refresh_token:'fictional-refresh',session_id:'fictional-session',expires_at:Date.now()/1000+3600};}
      if(p.action==='release_info')result=manifest();
      if(p.action==='workspace_landing')result={me:{staff_id:'fictional-staff',login_id:'fictional-user',full_name:'Fictional Staff',category_code:role,allowed_areas:defaultStaffAreas(role)},firms:[],firm_id:null,my_work:{open_count:0,overdue_count:0,tasks:[]}};
      if(p.action==='presence_heartbeat')result={attendance:null};
      await route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'},json:result});
    });
    await page.goto('http://127.0.0.1:'+server.address().port+'/staff-pilot');
    await page.fill('[name="login_id"]','fictional-user');await page.fill('#loginForm [name="password"]','fictional-password');
    await page.locator('#loginForm button[type=submit]').click();
    const area=page.locator('#sideNav [data-open-workspace]').first();await area.waitFor();
    assert.equal(await page.locator('html').getAttribute('data-release-commit'),first);
    active=next; // Browser remains signed in with the old release.
    await area.click();
    await page.getByRole('button',{name:'Retry workspace area'}).waitFor();
    assert.match(await page.locator('#notice').textContent(),/RELEASE_MISMATCH/);
    assert.deepEqual(importURLs,[],'never load a mixed-version workspace');
    await page.getByRole('button',{name:'Retry workspace area'}).click();
    await page.waitForFunction(commit=>document.documentElement.dataset.releaseCommit===commit,next);
    await page.getByRole('button',{name:'Retry workspace area'}).waitFor();
    assert.equal(logins,1,'refresh preserves the saved sign-in');
    assert.ok(importURLs.some(url=>url.endsWith('?release='+next)),'only the new module URL is requested');
    assert.match(await page.locator('#notice').textContent(),/MODULE_IMPORT_TYPEERROR/);
    const diagnostics=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('pcl-workspace-diagnostics')));
    assert.ok(diagnostics.some(e=>e.role===role&&e.code==='RELEASE_MISMATCH'));
    assert.ok(diagnostics.some(e=>e.role===role&&e.stage==='module-import'));
    assert.ok(!JSON.stringify(diagnostics).includes('fictional-'),'no session or staff identifiers in diagnostics');
    console.log('PASS '+role+': previous release blocked, new release restored with saved session and safe diagnostic.');
   }finally{await context.close();}
  }
  // A release check that cannot finish (timeout, rate limit, server error) must not lock staff out of the workspace.
  {
   active=first;const importURLs=[];
   const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();
   try{
    await page.route('**/staff-pilot.mjs*',route=>{importURLs.push(route.request().url());return route.abort();});
    await page.route('https://yfjiculexbzpkvtapudk.supabase.co/**',async route=>{
      const p=route.request().postDataJSON()||{},cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'};
      if(p.action==='release_info')return route.fulfill({status:429,contentType:'application/json',headers:cors,json:{error:'Too many requests.'}});
      let result={ok:true};
      if(p.action==='login')result={access_token:'fictional-access-token',refresh_token:'fictional-refresh',session_id:'fictional-session',expires_at:Date.now()/1000+3600};
      if(p.action==='workspace_landing')result={me:{staff_id:'fictional-staff',login_id:'fictional-user',full_name:'Fictional Staff',category_code:'MANAGER',allowed_areas:defaultStaffAreas('MANAGER')},firms:[],firm_id:null,my_work:{open_count:0,overdue_count:0,tasks:[]}};
      if(p.action==='presence_heartbeat')result={attendance:null};
      await route.fulfill({status:200,contentType:'application/json',headers:cors,json:result});
    });
    await page.goto('http://127.0.0.1:'+server.address().port+'/staff-pilot');
    await page.fill('[name="login_id"]','fictional-user');await page.fill('#loginForm [name="password"]','fictional-password');
    await page.locator('#loginForm button[type=submit]').click();
    const area=page.locator('#sideNav [data-open-workspace]').first();await area.waitFor();
    await area.click();
    await page.getByRole('button',{name:'Retry workspace area'}).waitFor();
    assert.ok(importURLs.length>0,'the workspace still opens when the release check is unavailable');
    assert.doesNotMatch(await page.locator('#notice').textContent(),/RELEASE_UNAVAILABLE|RELEASE_MISMATCH/);
    const diagnostics=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('pcl-workspace-diagnostics')));
    assert.ok(diagnostics.some(e=>e.code==='RELEASE_UNAVAILABLE'&&e.status===429),'the unavailable check is still recorded');
    console.log('PASS release check unavailable: workspace opens, diagnostic recorded.');
   }finally{await context.close();}
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{server.close();for(const dir of dirs)fs.rmSync(path.join(root,dir),{recursive:true,force:true});});
