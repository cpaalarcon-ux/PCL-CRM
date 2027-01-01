// Finance lists in a real browser with fictional data: quick views, filters, address, saved view, columns, export, phone width.
const fs=require('fs'),http=require('http'),path=require('path'),assert=require('node:assert/strict');
const {chromium}=require(require.resolve('playwright',{paths:[process.env.PCL_BROWSER_MODULES||process.cwd()]}));
const root=path.resolve(__dirname,'..'),siteRoot=process.env.PCL_SITE_ROOT?path.resolve(process.env.PCL_SITE_ROOT):root,out=process.env.PCL_QA_ARTIFACTS||'/tmp/pcl-wide-lists';fs.mkdirSync(out,{recursive:true});
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),fid=id(1),sid=id(5),areas=['clients','projects','time_hr','documents','communications','leads','staff_access','settings','billing_wip'];
const me={staff_id:sid,full_name:'Example Partner',category_code:'PARTNER',login_id:'training.partner',staff_identifier:'TR001',employment_type:'Permanent',access_status:'Active',allowed_areas:areas,restricted_rights:[],finance_enabled:true};
const firms=[{firm_id:fid,firm_code:'FA',legal_name:'Training Firm A',is_active:true}],names=['Amani Stores','Baraka Traders','Chui Hotel','Duma Schools','Embakasi Hardware','Furaha Clinic'];
const invoices=[['Posted','Paid',5300,0,0,'One-off'],['Posted','Unpaid',2000,2000,0,'One-off'],['Posted','Unpaid',1500,1500,31,'Recurring'],['Posted','Part paid',1000,500,0,'Recurring'],['Posted','Unpaid',2000,2000,12,'Not recorded'],['Draft',null,15000,0,0,'One-off']]
 .map(([status,settlement,total,balance,late,billing],i)=>({id:id(100+i),record_date:'2026-12-01',due_date:late?'2026-12-15':'2027-01-20',reference:status==='Draft'?null:`INV/FA/2026/0000${i+1}`,total_amount:total,client_id:id(50+i),firm_id:fid,firm_code:'FA',status,review_stage:'Draft',historical:billing==='Not recorded',company_name:names[i],etims_number:status==='Posted'&&billing!=='Not recorded'?'0100'+i:null,balance,settlement,days_overdue:late,billing}));
const inView=(r,v)=>({all:true,outstanding:r.balance>0,overdue:r.days_overdue>0,not_due:r.balance>0&&!r.days_overdue,unpaid:r.settlement==='Unpaid',part_paid:r.settlement==='Part paid',paid:r.settlement==='Paid',draft:r.status==='Draft',recurring:r.billing==='Recurring'})[v]===true;
const keys=['recurring_fees','invoices','payments','credit_notes','advance_movements','advances'];
const suite=Object.fromEntries(['leads','tax_profiles','rates','staff_rates','budgets','communications','contacts','compliance','owners','engagements','tax_cases','leave','attendance','credentials','reviews','tickets',...keys].map(k=>[k,[]]));
const data={me,firms,staff:[me],staff_firms:[{staff_id:sid,firm_id:fid}],clients:[],projects:[],tasks:[],documents:[],proposals:[],services:[],timesheets:[],task_events:[],work_periods:[],work_period_tasks:[],workbook_batches:[],policies:[],suite,workspace_sections:[],workspace_modules:[]};
const access={staff_id:sid,category_code:'PARTNER',allowed_areas:areas,restricted_rights:[],firm_ids:[fid]};
const server=http.createServer((req,res)=>{let f=path.join(siteRoot,decodeURIComponent(req.url.split('?')[0]));if(!path.extname(f))f+='.html';if(!f.startsWith(siteRoot)||!fs.existsSync(f)){res.writeHead(404);res.end();return;}res.setHeader('Content-Type',f.endsWith('.mjs')||f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':'application/octet-stream');res.end(fs.readFileSync(f));});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({...(process.env.PCL_BROWSER_EXECUTABLE?{executablePath:process.env.PCL_BROWSER_EXECUTABLE}:{}),headless:true,args:['--no-sandbox']});try{
 const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),errors=[],calls=[];page.setDefaultTimeout(9000);page.on('pageerror',e=>errors.push(e.message));let hold=null;
 await page.route('https://yfjiculexbzpkvtapudk.supabase.co/**',async route=>{
  const b=route.request().postDataJSON()||{},a=b.action;calls.push(b);let r={ok:true,rows:[],items:[]};
  if(a==='login')r={access_token:'fictional-training-token',refresh_token:'fictional-refresh',expires_at:Date.now()/1000+3600,session_id:'training'};
  if(a==='workspace_landing')r={me:{...me,can_open_messenger:false},firms,firm_id:null,my_work:{open_count:0,overdue_count:0,tasks:[]}};
  if(a==='workspace')r=data;
  if(a==='workspace_context')r=access;
  if(a==='workspace_section'){
   r={...access,section:b.section};
   if(b.sections)r={...access,sections:b.sections.map(section=>({...access,section,suite,core:{documents:[],timesheets:[],staff_firms:[],task_procedures:[],task_hours:[]},proposals:[]}))};
   const f=b.filters||{view:'all',size:25},based=invoices.filter(x=>(!f.billing||x.billing===f.billing)&&(!b.query||x.company_name.toLowerCase().includes(b.query.toLowerCase()))),rows=based.filter(x=>inView(x,f.view));
   const counts=Object.fromEntries(['all','outstanding','overdue','not_due','unpaid','part_paid','paid','draft','recurring'].map(v=>[v,based.filter(x=>inView(x,v)).length]));
   if(b.kind==='invoice_page')r.invoice_page={rows,total:rows.length,counts,page:b.page,page_size:f.size,has_more:false,query:b.query,firm_id:b.firm_id,client_id:null,project_id:null,filters:f,matched:{invoiced:rows.reduce((s,x)=>s+(x.status==='Posted'?x.total_amount:0),0),balance:rows.reduce((s,x)=>s+x.balance,0)},summary:{outstanding:6000,openCount:4,overdue:3500,overdueCount:2,received:5300,awaitingCheck:0,drafts:1}};
   if(b.kind==='finance_page')r.finance_page={rows:[],total:0,counts:{all:0},page:b.page,page_size:f.size,has_more:false,query:b.query,firm_id:b.firm_id,client_id:null,project_id:null,register:b.register,filters:f};
   if(b.kind==='invoice_export')r.file={file_name:'Invoices.xlsx',mime_type:'application/octet-stream',base64:Buffer.from('fictional').toString('base64'),rows:rows.length};
   if(hold&&b.filters?.view==='overdue')await hold;
  }
  await route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'},body:JSON.stringify(r)}).catch(()=>{});
 });
 const base=`http://127.0.0.1:${server.address().port}/staff-pilot`,rows=()=>page.locator('.list-rows tbody tr:not(.lane-head)').count(),view=name=>page.locator('.list-views button',{hasText:new RegExp('^'+name+'( |$)')}).first();
 await page.goto(base+'#view=finance&tab=Invoices');await page.fill('[name=login_id]','training.partner');await page.fill('#loginForm [name=password]','fictional-training-only');await page.click('#loginForm button');
 await page.waitForSelector('.list-rows tbody tr');assert.equal(await rows(),6);
 await page.screenshot({path:out+'/1_all.png',fullPage:true});
 // A quick view narrows the list, keeps its counts and goes in the address.
 await view('Outstanding').click();await page.waitForFunction(()=>document.querySelectorAll('.list-rows tbody tr').length===4);
 assert.match(await view('Overdue').textContent(),/\(2\)/);assert.match(page.url(),/list=invoices%7Cview%3Aoutstanding/);
 // Filters combine with the view, and the type can be cleared with one press.
 await page.selectOption('[data-list-filter=billing]','Recurring');await page.waitForFunction(()=>document.querySelectorAll('.list-rows tbody tr').length===2);
 assert.match(await page.locator('.list-active').textContent(),/Outstanding.*Recurring/);await page.screenshot({path:out+'/2_outstanding_recurring.png',fullPage:true});
 await page.locator('[data-invoice-register-search] input').fill('chui');await page.getByRole('button',{name:'Search',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.list-rows tbody tr').length===1);
 assert.doesNotMatch(page.url(),/chui/i,'search words stay out of the address');
 // Save the view, clear, and call it back.
 await page.getByRole('button',{name:'Save this view'}).click();await page.fill('#editor [name=name]','Recurring owed');await page.locator('#editor').getByRole('button',{name:'Save view'}).first().click();await page.waitForSelector('[data-list-filter=saved]');
 assert.doesNotMatch(await page.evaluate(()=>JSON.stringify(localStorage)),/chui/i,'a saved view holds no search words');
 if(await page.locator('#editor').evaluate(x=>x.open))await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Clear filters'}).click();await page.waitForFunction(()=>document.querySelectorAll('.list-rows tbody tr').length===6);
 await page.selectOption('[data-list-filter=saved]','Recurring owed');await page.waitForFunction(()=>document.querySelectorAll('.list-rows tbody tr').length===2);
 // A refresh opens the same list.
 await page.reload();await page.waitForSelector('.list-rows tbody tr');assert.equal(await rows(),2,'a refresh keeps the filters');
 await page.getByRole('button',{name:'Clear filters'}).click();await page.waitForFunction(()=>document.querySelectorAll('.list-rows tbody tr').length===6);
 // A slow answer to an earlier choice never replaces a later one.
 let release;hold=new Promise(r=>{release=r;});await view('Overdue').click();await view('Paid').click();await page.waitForFunction(()=>document.querySelectorAll('.list-rows tbody tr').length===1);release();hold=null;await page.waitForTimeout(300);assert.equal(await rows(),1);
 await page.getByRole('button',{name:'Clear filters'}).click();await page.waitForFunction(()=>document.querySelectorAll('.list-rows tbody tr').length===6);
 await page.locator('.list-columns summary').click();await page.locator('[data-list-column="Total"]').uncheck();await page.waitForFunction(()=>![...document.querySelectorAll('.list-rows th')].some(x=>x.textContent==='Total'));
 const file=page.waitForEvent('download');await page.getByRole('button',{name:'Export to Excel'}).click();assert.equal((await file).suggestedFilename(),'Invoices.xlsx');
 assert.ok(calls.filter(c=>c.kind==='invoice_export').length===1);
 // Nothing but reads was sent: a filter never changes a record.
 assert.deepEqual([...new Set(calls.map(c=>c.action))].filter(a=>/_(save|post|submit|approve|void|send|add|state)$/.test(a)),[]);
 // Another list starts plain, and coming back keeps the place.
 await view('Draft').click();await page.waitForFunction(()=>document.querySelectorAll('.list-rows tbody tr').length===1);
 await page.locator('[data-suite=finance-tab][data-id="Recurring fees"]').click();await page.waitForSelector('[data-finance-register=recurring_fees]');assert.doesNotMatch(page.url(),/list=/);
 await page.locator('[data-suite=finance-tab][data-id="Invoices"]').click();await page.waitForSelector('.list-rows tbody tr');assert.equal(await rows(),1);
 await page.getByRole('button',{name:'Clear filters'}).click();await page.waitForFunction(()=>document.querySelectorAll('.list-rows tbody tr').length===6);
 // The Back button returns to the list as it was.
 await view('Outstanding').click();await page.waitForFunction(()=>document.querySelectorAll('.list-rows tbody tr').length===4);
 await page.getByText('Back to Finance & Billing').click();await page.waitForFunction(()=>!document.querySelector('[data-invoice-register]'));
 await page.goBack();await page.waitForFunction(()=>document.querySelectorAll('[data-invoice-register] .list-rows tbody tr').length===4);assert.equal(await view('Outstanding').getAttribute('aria-pressed'),'true','Back keeps the view');
 // Keyboard only: reach the views with Tab, choose with Enter, and stay on the chosen button.
 const focused=()=>page.evaluate(()=>document.activeElement?.textContent?.trim()||document.activeElement?.tagName);
 await view('All').focus();await page.keyboard.press('Tab');assert.match(await focused(),/^Outstanding/);await page.keyboard.press('Tab');assert.match(await focused(),/^Overdue/);
 await page.keyboard.press('Enter');await page.waitForFunction(()=>document.querySelectorAll('.list-rows tbody tr').length===2);assert.match(await focused(),/^Overdue/,'the keyboard stays on the chosen view');
 await page.locator('[data-invoice-register-search] input').focus();await page.keyboard.type('chui');await page.keyboard.press('Enter');await page.waitForFunction(()=>document.querySelectorAll('.list-rows tbody tr').length===1);assert.equal(await page.evaluate(()=>document.activeElement.name),'query','and in the search box after Enter');
 await page.getByRole('button',{name:'Clear filters'}).focus();await page.keyboard.press('Enter');await page.waitForFunction(()=>document.querySelectorAll('.list-rows tbody tr').length===6);await view('Overdue').focus();await page.keyboard.press('Enter');await page.waitForFunction(()=>document.querySelectorAll('.list-rows tbody tr').length===2);
 await view('All').focus();await page.keyboard.press('Space');await page.waitForFunction(()=>document.querySelectorAll('.list-rows tbody tr').length===6);
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(200);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no sideways page scroll on a phone');
 await page.screenshot({path:out+'/3_phone.png',fullPage:true});
 assert.deepEqual(errors,[]);console.log('PASS wide lists: views, filters, address, saved view, columns, export and phone width.');
}catch(e){const p=browser.contexts()[0]?.pages()[0];await p?.screenshot({path:out+'/fail.png'}).catch(()=>{});throw e;}finally{await browser.close();server.close();}})().catch(e=>{console.error(e);process.exit(1);});
