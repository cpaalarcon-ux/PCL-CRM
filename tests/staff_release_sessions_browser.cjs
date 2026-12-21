// Two real built module graphs; a deployment occurs while each role is still on Home.
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const roles=['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN'];
const first='a'.repeat(40),next='b'.repeat(40);
const root=path.resolve(__dirname,'..');
const dirs=['dist-release-browser-a-'+process.pid,'dist-release-browser-b-'+process.pid];
let active=first,outputs={},transientManifestFailures=0,failedManifests=0,transientManifestStatus=503;
const server=http.createServer((req,res)=>{
  const dir=outputs[active],url=new URL(req.url,'http://localhost');
  if(url.pathname==='/release-info.json'&&transientManifestFailures>0){
    transientManifestFailures--;failedManifests++;res.writeHead(transientManifestStatus,transientManifestStatus===429?{'Retry-After':'0'}:{});return res.end();
  }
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
   active=first;let logins=0,publicReleaseReads=0,importURLs=[],accessContext;
   const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();
   try{
    await page.route('**/staff-pilot.mjs*',route=>{importURLs.push(route.request().url());return route.abort();});
    await page.route('https://yfjiculexbzpkvtapudk.supabase.co/**',async route=>{
      const p=route.request().postDataJSON()||{};let result={ok:true};
      if(p.action==='login'){logins++;result={access_token:'fictional-access-token',refresh_token:'fictional-refresh',session_id:'fictional-session',expires_at:Date.now()/1000+3600};}
      if(p.action==='release_info'){publicReleaseReads++;result=manifest();}
      if(p.action==='workspace_landing'){
        accessContext={...manifest(),scope_stamp:'fictional-scope',staff_id:'fictional-staff',category_code:role,allowed_areas:defaultStaffAreas(role),restricted_rights:[],firm_ids:[]};
        result={me:{staff_id:'fictional-staff',login_id:'fictional-user',full_name:'Fictional Staff',category_code:role,allowed_areas:defaultStaffAreas(role)},firms:[],firm_id:null,my_work:{open_count:0,overdue_count:0,tasks:[]},access_context:accessContext};
      }
      if(p.action==='workspace_context')result=accessContext;
      if(p.action==='presence_heartbeat')result={attendance:null};
      await route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'},json:result});
    });
    await page.goto('http://127.0.0.1:'+server.address().port+'/staff-pilot');
    await page.fill('[name="login_id"]','fictional-user');await page.fill('#loginForm [name="password"]','fictional-password');
    await page.locator('#loginForm button[type=submit]').click();
    const area=page.locator('#sideNav [data-open-workspace]').first();await area.waitFor();
    assert.equal(await page.locator('html').getAttribute('data-release-commit'),first);
    if(role==='PARTNER'){
      transientManifestStatus=429;transientManifestFailures=2;
      await area.click();
      await page.getByRole('button',{name:'Retry workspace area'}).waitFor();
      assert.match(await page.locator('#notice').textContent(),/RELEASE_UNAVAILABLE/);
      assert.deepEqual(importURLs,[],'persistent throttling never activates an unverified release');
      const diagnostics=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('pcl-workspace-diagnostics')));
      assert.ok(diagnostics.some(e=>e.code==='RELEASE_UNAVAILABLE'&&e.status===429));
      assert.equal(logins,1,'a temporary failure does not discard the signed-in session');
      transientManifestFailures=1;
      await page.getByRole('button',{name:'Retry workspace area'}).click();
      await page.waitForFunction(()=>document.querySelector('#notice')?.textContent.includes('MODULE_IMPORT_TYPEERROR'));
      assert.ok(importURLs.some(url=>url.endsWith('?release='+first)),'one transient throttle recovers after a verified response');
      assert.equal(failedManifests,3,'one bounded retry per failed identity read');
      importURLs=[];failedManifests=0;transientManifestStatus=503;
    }
    active=next; // Browser remains signed in with the old release.
    await area.click();
    await page.getByRole('button',{name:'Retry workspace area'}).waitFor();
    assert.match(await page.locator('#notice').textContent(),/RELEASE_MISMATCH/);
    assert.deepEqual(importURLs,[],'never load a mixed-version workspace');
    if(role==='SUPERVISOR'){
     transientManifestFailures=1;
     await page.goto('http://127.0.0.1:'+server.address().port+'/staff-pilot?resume=1#view=leads');
    }else await page.getByRole('button',{name:'Retry workspace area'}).click();
    await page.waitForFunction(commit=>document.documentElement.dataset.releaseCommit===commit,next);
    await page.getByRole('button',{name:'Retry workspace area'}).waitFor();
    if(role==='SUPERVISOR'){
     assert.equal(failedManifests,1,'the saved Leads link survived one failed release manifest read');
     assert.equal(new URL(page.url()).hash,'#view=leads');
    }
    assert.equal(logins,1,'refresh preserves the saved sign-in');
    assert.equal(publicReleaseReads,1,'only the signed-out page requests anonymous release metadata');
    assert.ok(importURLs.some(url=>url.endsWith('?release='+next)),'only the new module URL is requested');
    assert.match(await page.locator('#notice').textContent(),/MODULE_IMPORT_TYPEERROR/);
    const diagnostics=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('pcl-workspace-diagnostics')));
    assert.ok(diagnostics.some(e=>e.role===role&&e.code==='RELEASE_MISMATCH'));
    assert.ok(diagnostics.some(e=>e.role===role&&e.stage==='module-import'));
    assert.ok(!JSON.stringify(diagnostics).includes('fictional-'),'no session or staff identifiers in diagnostics');
    console.log('PASS '+role+': previous release blocked, new release restored with saved session and safe diagnostic.');
   }finally{await context.close();}
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{server.close();for(const dir of dirs)fs.rmSync(path.join(root,dir),{recursive:true,force:true});});
