// The installed app in a real Chromium, on a production build served with the site's own security headers and redirects.
//  1. Chromium finds nothing wrong with the app description, and the worker starts without asking for any permission.
//  2. With no connection, the staff address shows the PCL offline screen; the public letter page does not.
//  3. When the connection returns, the same address, hash included, opens Nexus again.
//  4. After a sign-in, and a sign-out made in another tab, the device holds only the offline screen: no page, no script, no server answer, no session.
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),out='dist-installed-app-'+process.pid,commit='d'.repeat(40);
const mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp'};
const OFFLINE=['/assets/pcl-nexus-app-192.png','/staff-offline.css','/staff-offline.html','/staff-offline.js'];
let dir,rules=[],port=0,server;
function handler(req,res){
 const url=new URL(req.url,'http://localhost');
 // As Cloudflare Pages does: "/x.html" is answered with a redirect to "/x".
 if(url.pathname.endsWith('.html')){res.writeHead(308,{Location:url.pathname.slice(0,-5)+url.search});return res.end();}
 let file=path.join(dir,path.normalize(url.pathname));if(!path.extname(file))file+='.html';
 if(!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404);return res.end();}
 res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');
 // Rules run in order: "*" stands for any text, "! Name" takes off what an earlier rule set, and a header set twice is joined.
 for(const rule of rules)if(rule.match.test(url.pathname))for(const [k,v] of rule.headers){if(k.startsWith('! '))res.removeHeader(k.slice(2));else res.setHeader(k,res.hasHeader(k)&&k!=='Content-Type'?res.getHeader(k)+', '+v:v);}
 res.end(fs.readFileSync(file));
}
const online=async()=>{server=http.createServer(handler);await new Promise(r=>server.listen(port,'127.0.0.1',r));port=server.address().port;};
const offline=()=>new Promise(r=>{server.close(r);server.closeAllConnections();});
(async()=>{
 const {build}=await import('../scripts/build-site.mjs'),{defaultStaffAreas}=await import('../staff-access-control.mjs');
 dir=build({env:'production',out,commit}).out;
 rules=fs.readFileSync(path.join(dir,'_headers'),'utf8').replace(/\r\n/g,'\n').split(/\n\s*\n/).map(b=>b.trim().split('\n')).filter(b=>b[0]).map(([p,...h])=>({match:new RegExp('^'+p.trim().split('*').map(t=>t.replace(/[.+?^${}()|[\]\\]/g,'\\$&')).join('.*')+'$'),headers:h.map(l=>l.trim()).map(l=>{if(l.startsWith('! '))return [l,''];const i=l.indexOf(':');return [l.slice(0,i).trim(),l.slice(i+1).trim()];})}));
 await online();const origin='http://127.0.0.1:'+port;let browser;
 try{
  browser=await chromium.launch({headless:true,...(process.env.PCL_BROWSER_EXECUTABLE?{executablePath:process.env.PCL_BROWSER_EXECUTABLE}:{}),args:['--no-sandbox']});
  const context=await browser.newContext(),page=await context.newPage(),violations=[];
  page.on('console',m=>{if(/Content Security Policy/i.test(m.text()))violations.push(m.text());});
  const manifest=()=>JSON.parse(fs.readFileSync(path.join(dir,'release-info.json')));
  await context.route('https://*.supabase.co/**',async route=>{
   const p=route.request().postDataJSON()||{};let result={ok:true};
   const access={...manifest(),scope_stamp:'fictional',staff_id:'fictional-staff',category_code:'INTERN',allowed_areas:defaultStaffAreas('INTERN'),restricted_rights:[],firm_ids:[]};
   if(p.action==='login')result={access_token:'fictional-access-token',refresh_token:'fictional-refresh',session_id:'fictional-session',expires_at:Date.now()/1000+3600};
   if(p.action==='release_info')result=manifest();
   if(p.action==='workspace_context')result=access;
   if(p.action==='workspace_landing')result={me:{staff_id:'fictional-staff',login_id:'fictional-user',full_name:'Fictional Staff',category_code:'INTERN',allowed_areas:access.allowed_areas},firms:[],firm_id:null,my_work:{open_count:0,overdue_count:0,tasks:[]},access_context:access};
   await route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'},json:result});
  });
  // 1
  await page.goto(origin+'/staff');
  const cdp=await context.newCDPSession(page),app=await cdp.send('Page.getAppManifest');
  assert.equal(new URL(app.url).pathname,'/staff-app.webmanifest');assert.deepEqual(app.errors,[]);
  const {installabilityErrors}=await cdp.send('Page.getInstallabilityErrors');
  assert.deepEqual(installabilityErrors.filter(e=>e.errorId!=='in-incognito'),[],'Chromium accepts Nexus as an installable app');
  await page.evaluate(()=>navigator.serviceWorker.ready);
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  assert.notEqual(await page.evaluate(()=>Notification.permission),'granted');
  const stored=()=>page.evaluate(async()=>{const all=[];for(const name of await caches.keys())for(const r of await (await caches.open(name)).keys())all.push(new URL(r.url).pathname);return all.sort();});
  assert.deepEqual(await stored(),OFFLINE);
  // 2
  await offline();
  await page.goto(origin+'/staff?chat=1#view=projects');
  await page.getByRole('heading',{name:'You are offline'}).waitFor();
  assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('#retry')).backgroundColor),'rgb(11, 61, 46)','the stored style sheet is used');
  assert.ok(await page.evaluate(()=>document.querySelector('img').naturalWidth>0),'the stored logo is used');
  if(process.env.PCL_SHOTS)await page.screenshot({path:process.env.PCL_SHOTS+'/offline.png'});
  const letter=await context.newPage();await assert.rejects(letter.goto(origin+'/verify'),/ERR_CONNECTION_REFUSED/,'the public letter page is left alone');await letter.close();
  // 3
  await page.goto(origin+'/staff?chat=1#view=home');await page.getByRole('heading',{name:'You are offline'}).waitFor();
  await online();
  await page.getByRole('button',{name:'Try again'}).click();
  await page.locator('#loginForm button[type=submit]:enabled').waitFor();
  assert.equal(page.url(),origin+'/staff?chat=1#view=home');
  // 4
  await page.fill('[name="login_id"]','fictional-user');await page.fill('#loginForm [name="password"]','fictional-password');
  await page.locator('#loginForm button[type=submit]').click();
  await page.locator('#topNav .top-item').first().waitFor();await page.locator('#topNav .staff-number',{hasText:'FICTIONAL-USER'}).waitFor();
  assert.equal(await page.getByText('Fictional Staff').count(),0,'the page shows the staff number, not the name');
  await context.setOffline(true);await page.locator('#connectionBar.offline').waitFor();
  if(process.env.PCL_SHOTS)await page.screenshot({path:process.env.PCL_SHOTS+'/banner.png'});
  await context.setOffline(false);await page.getByText('You are back online').waitFor();
  assert.deepEqual(await stored(),OFFLINE,'signing in stores nothing more');
  if(process.env.PCL_SHOTS){
   await page.evaluate(()=>{for(const b of document.querySelectorAll('[data-install-app]'))b.hidden=false;document.querySelector('#connectionBar')?.remove();});
   await page.screenshot({path:process.env.PCL_SHOTS+'/home.png'});await page.setViewportSize({width:360,height:740});await page.screenshot({path:process.env.PCL_SHOTS+'/home360.png'});
   await page.locator('#navToggle').click();await page.waitForTimeout(400);await page.screenshot({path:process.env.PCL_SHOTS+'/menu360.png'});
  }
  await page.evaluate(()=>localStorage.removeItem('pcl-staff-session-v2'));
  await page.locator('#signin').waitFor({state:'visible'});
  if(process.env.PCL_SHOTS)await page.screenshot({path:process.env.PCL_SHOTS+'/signin360.png',fullPage:true});
  await page.reload();
  await page.locator('#loginForm button[type=submit]:enabled').waitFor();
  assert.deepEqual(await stored(),OFFLINE);
  assert.doesNotMatch(await page.evaluate(()=>JSON.stringify({...localStorage,...sessionStorage})),/fictional-access-token|fictional-refresh|Fictional Staff/);
  assert.deepEqual(violations,[]);
  console.log('Installed app browser check passed: installable, offline screen, reconnect, nothing else stored.');
 }finally{await browser?.close();server.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;if(dir)fs.rmSync(dir,{recursive:true,force:true});});
