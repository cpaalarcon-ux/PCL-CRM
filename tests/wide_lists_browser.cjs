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
const data={me,firms,staff:[me],staff_firms:[{staff_id:sid,firm_id:fid}],clients:[],client_firms:[],projects:[],tasks:[],documents:[],proposals:[0,1,2].map(i=>({proposal_id:id(900+i),client_id:id(50+i),company_name:names[i],action:'client_save',summary:'New address '+i,status:i?'Proposed':'Approved',proposed_by:id(6),proposed_by_name:'Colleague',revision:1,payload:{}})),services:[],timesheets:[],task_events:[],work_periods:[],work_period_tasks:[],workbook_batches:[],policies:[],suite,workspace_sections:[],workspace_modules:[]};
const access={staff_id:sid,category_code:'PARTNER',allowed_areas:areas,restricted_rights:[],firm_ids:[fid]};
const work=Array.from({length:60},(_,i)=>({task_id:id(300+i),task_name:'Bank capture '+(i+1),client_name:names[i%6],kra_pin:'P00000000'+i%9+'A',service_name:'Tax compliance',period_start:'2026-12-01',period_end:'2026-12-31',status:['Pending','In Progress','Blocked'][i%3],grp:['not_started','in_progress','blocked'][i%3],held_reason:i%3===2?'No statements yet':null,overdue:i<4,soon:i<14,due_at:i<4?'2026-12-20T09:00:00Z':'2027-01-20T09:00:00Z',assignee_name:'Example Partner',assigned_to:sid,revision:1,can_reassign:true}));
const projects=[0,1].map(i=>({project_id:id(400+i),client_id:id(50+i),company_name:names[i],project_name:names[i]+' tax 2027',service_code:'TAX-COMP',service_name:'Tax compliance',firm_code:'FA',status:i?'Draft':'Active',has_schedule:!i,frequency:'Monthly',starts_on:'2026-01-01',ends_on:'2027-12-31',assigned_to:sid,owner_staff_id:sid,next:i?{tone:'wait',text:'Set the schedule and team.'}:{tone:'bad',text:'Handle 2 overdue tasks.'},next_due:i?null:'2026-12-20T09:00:00Z',financial_year:null}));
const server=http.createServer((req,res)=>{let f=path.join(siteRoot,decodeURIComponent(req.url.split('?')[0]));if(!path.extname(f))f+='.html';if(!f.startsWith(siteRoot)||!fs.existsSync(f)){res.writeHead(404);res.end();return;}res.setHeader('Content-Type',f.endsWith('.mjs')||f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':'application/octet-stream');res.end(fs.readFileSync(f));});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({...(process.env.PCL_BROWSER_EXECUTABLE?{executablePath:process.env.PCL_BROWSER_EXECUTABLE}:{}),headless:true,args:['--no-sandbox']});try{
 const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),errors=[],calls=[];page.setDefaultTimeout(9000);page.on('pageerror',e=>errors.push(e.message));let hold=null;
 await page.route('https://yfjiculexbzpkvtapudk.supabase.co/**',async route=>{
  const b=route.request().postDataJSON()||{},a=b.action;calls.push(b);let r={ok:true,rows:[],items:[]};
  if(a==='login')r={access_token:'fictional-training-token',refresh_token:'fictional-refresh',expires_at:Date.now()/1000+3600,session_id:'training'};
  if(a==='workspace_landing')r={me:{...me,can_open_messenger:false},firms,firm_id:null,my_work:{open_count:0,overdue_count:0,tasks:[]}};
  if(a==='workspace')r=data;
  if(a==='workspace_section'){
   r={...access,section:b.section};
   if(b.sections)r={...access,sections:b.sections.map(section=>({...access,section,suite,core:{documents:[],timesheets:[],staff_firms:[],task_procedures:[],task_hours:[]},proposals:[]}))};
   const f=b.filters||{view:'all',size:25},based=invoices.filter(x=>(!f.billing||x.billing===f.billing)&&(!b.query||x.company_name.toLowerCase().includes(b.query.toLowerCase()))),rows=based.filter(x=>inView(x,f.view));
   const counts=Object.fromEntries(['all','outstanding','overdue','not_due','unpaid','part_paid','paid','draft','recurring'].map(v=>[v,based.filter(x=>inView(x,v)).length]));
   if(b.kind==='invoice_page')r.invoice_page={rows,total:rows.length,counts,page:b.page,page_size:f.size,has_more:false,query:b.query,firm_id:b.firm_id,client_id:null,project_id:null,filters:f,matched:{invoiced:rows.reduce((s,x)=>s+(x.status==='Posted'?x.total_amount:0),0),balance:rows.reduce((s,x)=>s+x.balance,0)},summary:{outstanding:6000,openCount:4,overdue:3500,overdueCount:2,received:5300,awaitingCheck:0,drafts:1}};
   if(b.section==='lead_registers'){const look=b.view==='due'?1:30;r.suite={leads:Array.from({length:look},(_,i)=>({lead_id:id(800+i),firm_id:fid,company_name:'Lead company '+(i+1),contact_name:'Contact '+(i+1),email:'',phone:'0700000000',service_code:'TAX-COMP',lead_source:'Referral',stage:'New Lead',temperature:'Warm',followup_date:i?null:'2026-12-20',revision:1})).slice(b.page*b.size,(b.page+1)*b.size)};
    r.lead_page={page:b.page,page_size:b.size,view:b.view,sort:b.sort,views:{all:30,due:1,week:0,none:29,hot:0},stage:b.stage,query:b.query,firm_id:b.firm_id,total:look,counts:{Inbox:30,All:30},has_more:(b.page+1)*b.size<look};if(b.export)r.file={file_name:'Leads.xlsx',mime_type:'application/octet-stream',base64:Buffer.from('fictional').toString('base64'),rows:look};}
   if(b.kind==='finance_page')r.finance_page={rows:[],total:0,counts:{all:0},page:b.page,page_size:f.size,has_more:false,query:b.query,firm_id:b.firm_id,client_id:null,project_id:null,register:b.register,filters:f};
   if(b.kind==='invoice_export')r.file={file_name:'Invoices.xlsx',mime_type:'application/octet-stream',base64:Buffer.from('fictional').toString('base64'),rows:rows.length};
   if(hold&&b.filters?.view==='overdue')await hold;
  }
  if(a==='work_read'){const rows=work.filter(x=>({all:true,overdue:x.overdue,week:!x.overdue&&x.soon})[b.view]??x.grp===b.view),n=v=>work.filter(x=>({all:true,overdue:x.overdue,week:!x.overdue&&x.soon})[v]??x.grp===v).length;
   r=b.export?{file:{file_name:'Tasks.xlsx',mime_type:'application/octet-stream',base64:Buffer.from('fictional').toString('base64'),rows:rows.length}}:{tab:b.tab,lead:true,staff:[],people:[],services:[],requests:[],my_requests:[],counts:{team:work.length},views:Object.fromEntries(['all','overdue','week','not_started','in_progress','waiting','blocked','in_review'].map(v=>[v,n(v)])),cards:rows.slice(b.offset,b.offset+b.size),total:rows.length,offset:b.offset,page_size:b.size};}
  if(a==='project_register')r={as_at:new Date().toISOString(),items:projects,total:2,counts:{current:2,all:3,active:1,draft:1,overdue:1,unassigned:0,hold:0,closed:1},offset:0,page_size:b.size,services:[{service_code:'TAX-COMP',service_name:'Tax compliance'}]};
  if(a==='client_register_page'){const all=b.view==='all'?names:names.slice(0,2),n={all:6,overdue:2,kyc:2,tax:2,opening:2,no_project:2};
   r=b.export?{file:{file_name:'Clients.xlsx',mime_type:'application/octet-stream',base64:Buffer.from('fictional').toString('base64'),rows:all.length}}:{total:all.length,view_counts:n,page:0,page_size:25,pages:1,rows:all.map((company_name,i)=>({client_id:id(50+i),active_projects:1,open_tasks:2,overdue_tasks:i<2?1:0,next_deadline:null,kyc_complete:i>1,tax_verified:i>1,opening_done:i>1,client:{client_id:id(50+i),company_name,kra_pin:'P00000000'+i+'A',details_visible:true,firm_ids:[fid],service_status:'Active',record_status:'Active',primary_sector:'Retail',owner_staff_id:sid}}))};}
  if(a==='kra_list'){const rows=[0,1,2].map(i=>({case_id:id(700+i),client_id:id(50+i),client_name:names[i],notice_reference:'KRA/2026/'+i,notice_type:'Assessment',tax_head:'VAT',period_start:'2026-01-01',period_end:'2026-06-30',notice_date:'2026-12-01',deadline_date:'2027-01-10',days_left:i?9:-2,status:'Open',stage:'Triage',open_flags:'',missing_requests:0,revision:1})).filter(x=>b.view!=='overdue'||x.days_left<0);
   r=b.export?{file:{file_name:'KRA.xlsx',mime_type:'application/octet-stream',base64:Buffer.from('fictional').toString('base64'),rows:rows.length}}:{cases:rows,counts:{Open:3},total:rows.length,views:{all:3,open:3,overdue:1,week:2,flagged:0,missing:0,responded:0,closed:0,cancelled:0},view:b.view,sort:b.sort,offset:0,page_size:50};}
  if(a==='contact_index_list'){const rows=names.filter((_,i)=>b.view!=='review'&&(b.view==='all'||i<2)).map((entity,i)=>({source:'client',id:id(950+i),link_id:id(50+i),entity,person:'Person '+i,firms:[fid],purpose:'Work for this client',email:'',phone:'0700000000'}));r={rows,total:rows.length,counts:{all:6,client:2,lead:0,third:0,review:0,archived:2},page:0,page_size:b.size,view:b.view,query:b.query,sources:{lead:true,third:true},has_more:false};}
  if(a==='billing_client_accounts'){const rows=names.slice(0,b.view==='overdue'?1:4).map((company_name,i)=>({client_id:id(50+i),firm_id:fid,company_name,firm_code:'FA',open:1000,overdue:i?0:1000,not_yet_due:i?1000:0,unused_credit:0,net_due:1000,open_count:1}));r={rows,total:rows.length,views:{all:4,owing:4,overdue:1,credit:0},totals:{open:4000,overdue:1000,not_yet_due:3000,unused_credit:0,net_due:4000},page:0,page_size:b.size,view:b.view,sort:b.sort,has_more:false};}
  if(a==='billing_collections'){const rows=names.slice(0,b.view==='overdue'?3:1).map((company_name,i)=>({client_id:id(50+i),firm_id:fid,company_name,firm_code:'FA',open:1000,overdue:1000,net_due:1000,oldest_days:31,disputed:b.view==='disputed'}));r=b.export?{file:{file_name:'Debt.xlsx',mime_type:'application/octet-stream',base64:Buffer.from('fictional').toString('base64'),rows:rows.length}}:{rows,total:rows.length,page:0,page_size:b.size,view:b.view,sort:b.sort,overdue_total:3000,counts:{overdue:3,reminder_ready:3,promise_missed:0,disputed:1,action_due:0,no_collector:3,all:4}};}
  if(a==='billing_requests')r={me:sid,can_approve:true,requests:[],withholdings:[]};
  if(a==='vat_recon_firm')r={rows:[],page:0,page_size:25,total:0};
  if(a==='vat_case_queue'){const rows=[0,1].map(i=>({case_id:id(970+i),client_id:id(50+i),company_name:names[i],month:'2026-07',invoice:'S'+i,title:'Not on the return',status:'Assigned',amount:80}));r={view:b.view,sort:b.sort,counts:{mine:2,all:2,to_check:0,agent:0,evidence:0,approved:0},page:0,page_size:b.size,total:2,rows,amendments:[]};}
  if(a==='task_case_list')r={cases:[],closed:b.closed,total:0,views:{all:0,decision:0,late:0,action:0,urgent:0},offset:0,page_size:b.size};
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
 // The work lists use the same controls.
 await page.goto(base+'#view=projects&tab=team&list='+encodeURIComponent('tasks|view:overdue'));await page.reload();const cards=()=>page.locator('.wk-list .wk-card').count(),until=n=>page.waitForFunction(n=>document.querySelectorAll('.wk-list .wk-card').length===n,n);
 await until(4);assert.equal(await view('Overdue').getAttribute('aria-pressed'),'true','a link opens the same work list');
 await view('All open').click();await until(50);assert.doesNotMatch(page.url(),/list=/);await page.screenshot({path:out+'/4_tasks.png',fullPage:true});
 await page.getByRole('button',{name:'Next',exact:true}).click();await until(10);
 const workFile=page.waitForEvent('download');await page.getByRole('button',{name:'Export to Excel'}).click();assert.equal((await workFile).suggestedFilename(),'Tasks.xlsx');
 await page.locator('[data-wk-tab=projects]').click();await page.waitForSelector('.pr-table');await view('Overdue work').click();await page.waitForFunction(()=>/projects/.test(decodeURIComponent(location.hash))&&/overdue/.test(location.hash));await page.screenshot({path:out+'/5_projects.png',fullPage:true});
 await page.locator('[data-wk-tab=escalations]').click();await page.waitForSelector('[data-lk=view][data-list=escalations]');await page.screenshot({path:out+'/6_escalations.png'});
 // The client register keeps its own filters and takes the same views, saved views and Excel file.
 await page.goto(base+'#view=clients&tab=register');await page.reload();
 await page.waitForSelector('[data-lk=view][data-list=clients]');await page.getByText('Chui Hotel').first().waitFor();await view('KYC outstanding').click();await page.getByText('Chui Hotel').first().waitFor({state:'detached'});
 assert.match(decodeURIComponent(page.url()),/list=clients\|view:kyc/);await page.screenshot({path:out+'/7_clients.png',fullPage:true});await page.reload();await page.getByText('Amani Stores').first().waitFor();assert.equal(await view('KYC outstanding').getAttribute('aria-pressed'),'true');assert.equal(await page.getByText('Chui Hotel').count(),0);
 const clientFile=page.waitForEvent('download');await page.getByRole('button',{name:'Export to Excel'}).click();assert.equal((await clientFile).suggestedFilename(),'Clients.xlsx');
 // KRA notices.
 await page.goto(base+'#view=tax&taxSection=KRA+notices');await page.reload();await page.getByText('KRA/2026/2').first().waitFor();await view('Deadline passed').click();await page.getByText('KRA/2026/2').first().waitFor({state:'detached'});
 await page.locator('[data-kra-search] input').fill('amani');await page.locator('[data-kra-search]').getByRole('button',{name:'Filter'}).click();await page.waitForTimeout(200);assert.deepEqual(calls.filter(c=>c.action==='kra_list').slice(-1).map(c=>[c.view,c.search,c.offset])[0],['overdue','amani',0]);
 await page.screenshot({path:out+'/8_kra.png',fullPage:true});
 // Leads, contacts, client accounts, proposed changes and the VAT work queue.
 const open=async(hash,wait)=>{await page.goto(base+hash);await page.reload();await page.locator(wait).first().waitFor();},has=(text,on=true)=>page.getByText(text,{exact:true}).first().waitFor({state:on?'visible':'detached'});
 await open('#view=leads&tab=Inbox','[data-lk=view][data-list=leads]');await has('Lead company 2');await page.getByRole('button',{name:'Next',exact:true}).click();await has('Lead company 30');await view('Follow-up due').click();await has('Lead company 2',false);await has('Lead company 1');
 let leadFile=page.waitForEvent('download');await page.getByRole('button',{name:'Export to Excel'}).click();assert.equal((await leadFile).suggestedFilename(),'Leads.xlsx');assert.equal(calls.filter(c=>c.section==='lead_registers'&&c.export).length,1);await page.screenshot({path:out+'/10_leads.png',fullPage:true});
 await open('#view=clients&page=contacts','[data-lk=view][data-list=contacts]');await page.getByText('Chui Hotel').first().waitFor();await view('Client contacts').click();await page.getByText('Chui Hotel').first().waitFor({state:'detached'});await page.screenshot({path:out+'/11_contacts.png',fullPage:true});
 await open('#view=finance&tab='+encodeURIComponent('Client accounts'),'[data-lk=view][data-list=accounts]');await has('Chui Hotel');await view('Overdue').click();await has('Chui Hotel',false);await page.screenshot({path:out+'/12_accounts.png',fullPage:true});
 await open('#view=finance&tab='+encodeURIComponent('Debt collection'),'[data-lk=view][data-list=collections]');await has('Chui Hotel');await view('Disputed').click();await has('Chui Hotel',false);const debt=page.waitForEvent('download');await page.getByRole('button',{name:'Export to Excel'}).click();await debt;await page.screenshot({path:out+'/15_debt.png',fullPage:true});
 await open('#view=clients&tab=proposals','[data-proposal-view]');await page.locator('[data-proposal-view=act]').click();assert.equal(await page.locator('tr[data-looks]:visible').count(),2);await page.screenshot({path:out+'/13_proposals.png',fullPage:true});
 await open('#view=tax&taxSection=VAT+reconciliation','[data-vr=queue]');await page.locator('[data-vr=queue]').click();await view('All open').click();await page.waitForFunction(()=>document.querySelector('[data-list=vat_cases][data-id=all]')?.getAttribute('aria-pressed')==='true');await has('S1');await page.screenshot({path:out+'/14_vat.png',fullPage:true});
 // The same pages on a phone.
 await page.setViewportSize({width:390,height:844});
 for(const [n,hash] of [['tasks','#view=projects&tab=team'],['clients','#view=clients&tab=register'],['kra','#view=tax&taxSection=KRA+notices'],['leads','#view=leads&tab=Inbox'],['contacts','#view=clients&page=contacts'],['accounts','#view=finance&tab=Client+accounts']]){await page.goto(base+hash);await page.reload();await page.waitForSelector('[data-lk=view]');await page.waitForTimeout(200);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no sideways page scroll on a phone: '+n);await page.screenshot({path:out+'/9_phone_'+n+'.png'});}
 await page.setViewportSize({width:1440,height:1000});
 await page.goto(base+'#view=finance&tab=Invoices');await page.reload();await page.waitForSelector('.list-rows tbody tr');
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(200);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no sideways page scroll on a phone');
 await page.screenshot({path:out+'/3_phone.png',fullPage:true});
 assert.deepEqual(errors,[]);console.log('PASS wide lists: Finance and work lists, views, filters, address, saved view, columns, export and phone width.');
}catch(e){const p=browser.contexts()[0]?.pages()[0];await p?.screenshot({path:out+'/fail.png'}).catch(()=>{});throw e;}finally{await browser.close();server.close();}})().catch(e=>{console.error(e);process.exit(1);});
