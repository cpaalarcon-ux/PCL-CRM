// The 2026 completion and 2027 readiness registers (1 Jan 2027). All names and figures are made up.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]})),{JSDOM}=require('jsdom');
const V='../supabase/functions/staff-workspace-v12/',root=path.resolve(import.meta.dirname,'..'),id=()=>crypto.randomUUID(),esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
const {completionRow,readinessRow,monthKind,totals,sheetRows,COMPLETION_STAGES}=await import(V+'year-control-rules.mjs');
const {createYearControlUI,target,fits}=await import('../staff-year-control.mjs');
const src=state=>({state}),month=(m,x={})=>({month:m,sales:src('Confirmed'),purchases:src('In journals'),payroll:src('Confirmed'),bank:src('Nothing'),journals:src('3 posted'),...x});
const done=(x={},ms=[month('2026-01'),month('2026-02')])=>completionRow({grid:{has_year:true,months:ms},months:['2026-01','2026-02'],opening:'Posted',confirmed_none:false,obligations:['VAT','PAYE'],open_items:0,returns:['VAT','PAYE'].flatMap(kind=>['2026-01','2026-02'].map(m=>({kind,month:m,status:'Filed'}))),holds_stock:true,stock:['Approved'],annual:'Filed',closure:'Approved',...x});
test('a year is complete only when every stage is done',()=>{
 const r=done();assert.equal(r.status,'Complete');assert.equal(r.next,null);assert.equal(r.left,0);
 for(const [x,stage] of [[{opening:'Submitted'},'year'],[{open_items:2},'purchases'],[{obligations:null},'returns'],[{returns:[]},'returns'],[{stock:[]},'stock'],[{annual:'Locked'},'annual'],[{annual:null},'annual']]){const y=done(x);assert.notEqual(y.status,'Complete',stage);assert.equal(y.next.stage,stage);}
 assert.equal(done({open_items:2}).cells.purchases.note,'2 open items');assert.equal(done({confirmed_none:true,opening:null}).cells.year.kind,'done');assert.equal(done({holds_stock:false,stock:[]}).status,'Complete');
});
test('a missing month is never nil, and waiting approvals are told apart from work',()=>{
 assert.deepEqual(['Confirmed','Nothing','3 to journal','To review','Draft','Returned','4 to map','Missing'].map(monthKind),['done','done','done','approve','work','work','work','none']);
 const gap=done({},[month('2026-01'),month('2026-02',{sales:src('Missing')})]);assert.equal(gap.cells.sales.state,'1 of 2');assert.equal(gap.cells.sales.note,'1 missing');assert.equal(gap.status,'In progress');assert.match(gap.next.text,/Finish the sales/);
 const wait=done({},[month('2026-01'),month('2026-02',{sales:src('To review')})]);assert.equal(wait.status,'Only approvals left');assert.match(wait.next.who,/did not prepare/);
 const left=done({},[month('2026-01'),month('2026-02',{purchases:src('3 to journal')})]);assert.equal(left.cells.purchases.kind,'done');assert.equal(left.cells.journals.kind,'work','a line with no journal keeps the month open');
 const none=completionRow({grid:null,months:['2026-01'],opening:null,obligations:null,open_items:0,returns:[],holds_stock:true,stock:[],annual:null});assert.equal(none.status,'Not started');assert.equal(none.cells.year.state,'No engagement');
 const noPay=done({obligations:['VAT']},[month('2026-01',{payroll:src('Missing')}),month('2026-02',{payroll:src('Missing')})]);assert.equal(noPay.cells.payroll.kind,'na');assert.equal(noPay.cells.returns.state,'2 of 2');
 assert.equal(done({obligations:null},[month('2026-01',{payroll:src('Missing')}),month('2026-02',{payroll:src('Missing')})]).cells.payroll.kind,'none','without a verified profile payroll is not assumed away');
});
test('months that wait for an approval are counted also when other months are missing',()=>{
 const mixed=done({},[month('2026-01',{sales:src('To review')}),month('2026-02',{sales:src('Missing')})]),c=mixed.cells.sales;
 assert.equal(c.kind,'work');assert.equal(c.note,'1 to approve, 1 missing');assert.equal(mixed.next.text,'Approve: sales, 1 month');assert.match(mixed.next.who,/did not prepare/);
 const t=totals(COMPLETION_STAGES,[mixed,done()]).stages.find(s=>s.key==='sales');assert.deepEqual([t.approve,t.months_to_approve,t.work,t.done],[1,1,1,1]);
 assert.equal(fits({...mixed,client_name:'A'},{stage:'sales',kind:'approve'}),true);assert.equal(fits({...mixed,client_name:'A'},{stage:'sales',kind:'work'}),true);assert.equal(fits({...done(),client_name:'B'},{stage:'sales',kind:'approve'}),false);
 assert.match(done({},[month('2026-01',{sales:src('To review')}),month('2026-02',{sales:src('Draft')})]).next.text,/Finish the sales/,'half-done months come first');
});
const SEC=['identity','registration','tax','ownership','activities','year_end','contacts','permanent_file','engagement'].map(code=>({code,status:'Approved'}));
const ready=(x={})=>readinessRow({year:2027,kra_pin:'P000000000X',kyc_recorded:true,kyc_verified:true,kyc_current:true,edd_needed:false,edd_ok:false,letter:'ok',tax:{status:'Verified',to:'2027-12-31'},project:'Active',hold:false,lead:true,schedule:{enabled:true,in_year:true,preparer:true,reviewer:true},sections:SEC,chart:'Approved',obligations:['VAT'],has_payroll:false,paycodes:null,no_activity:false,holds_stock:true,stock_missing:0,period:{},rollover:null,opening:'Posted',confirmed_none:false,earlier_year:'Closed',...x});
test('readiness keeps what stops monthly work apart from what stops posting',()=>{
 assert.equal(ready().status,'Ready');
 const early=ready({period:null,opening:null,earlier_year:'Open',sections:SEC.slice(1)});assert.equal(early.status,'Ready for monthly work');assert.equal(early.cells.opening.state,'Waits for the 2026 close');assert.equal(early.cells.sections.state,'8 of 9');
 for(const [x,s] of [[{kyc_verified:false},'kyc'],[{kra_pin:'123'},'kyc'],[{edd_needed:true},'kyc'],[{letter:null},'letter'],[{tax:null},'tax'],[{project:'Draft'},'engagement'],[{hold:true},'engagement'],[{schedule:null},'team'],[{schedule:{enabled:true,in_year:false,preparer:true,reviewer:true}},'team']]){const r=ready(x);assert.equal(r.status,'Not ready',s);assert.equal(r.next.stage,s);}
 const draft=ready({tax:{status:'Draft',to:'2027-12-31'}});assert.equal(draft.status,'Only approvals left');assert.equal(draft.next.text,'Approve: tax profile');
 assert.equal(ready({obligations:['PAYE']}).cells.paycodes.kind,'none');assert.equal(ready({obligations:['PAYE'],paycodes:'Draft'}).cells.paycodes.kind,'approve');assert.equal(ready({tax:{status:'Verified',to:'2027-06-30'}}).cells.tax.note,'Ends 2027-06-30');
});
test('the totals count every client once in each stage, and the sheet says the same',()=>{
 const rows=[{client_name:'A',late:0,...done()},{client_name:'B',late:2,...done({annual:null})}],t=totals(COMPLETION_STAGES,rows);assert.deepEqual(t.statuses,{Complete:1,'In progress':1});
 for(const s of t.stages)assert.equal(s.done+s.na+s.approve+s.work+s.none,2,s.key);const s=sheetRows(COMPLETION_STAGES,rows);assert.equal(s.rows[1].length,s.headers.length);assert.equal(s.rows[1].at(-2),'Nothing recorded: Not started');
});
test('the page filters, ticks and opens the right place',async()=>{
 const dom=new JSDOM('<div id="host"></div>'),doc=dom.window.document,calls=[],opened=[],rows=[{client_id:'c1',client_name:'Mlima <b>One',project_id:'p1',in_grid:'p1',ends:'2026-12-31',owner:'Asha · PCL0099',preparer:null,late:1,...done({annual:null})},{client_id:'c2',client_name:'Mlima Two',project_id:null,in_grid:null,ends:'2026-12-31',owner:null,preparer:null,late:0,...completionRow({grid:null,months:['2026-01'],returns:[],stock:[],holds_stock:true})}];
 const page={open:async()=>true,draw:(k,i,title,html)=>{const h=doc.querySelector('#host');h.innerHTML=html;h.dataset.title=title;return h;}};
 const ui=createYearControlUI({page,esc,modal(){},notice:m=>{throw Error(m);},document:doc,request:async b=>{calls.push(b);return {year:b.year,last:2027,stages:COMPLETION_STAGES,rows,totals:totals(COMPLETION_STAGES,rows),rates:[]};},openCatchUp:(...x)=>opened.push(x)});
 await ui.open('completion');const $=s=>doc.querySelector(s),click=async s=>{assert.ok($(s),s);$(s).dispatchEvent(new dom.window.Event('click',{bubbles:true}));await new Promise(r=>setImmediate(r));},names=()=>[...doc.querySelectorAll('#yearList tbody tr')].map(r=>r.querySelector('b').textContent);
 assert.equal(calls[0].action,'work_year_completion');assert.match($('#host').dataset.title,/^20\d\d completion$/);assert.deepEqual(names(),['Mlima <b>One','Mlima Two'],'a client name is text');
 await click('[data-year-control="stage"][data-id="annual"][data-value="none"]');assert.equal(names().length,2);await click('[data-year-control="stage"][data-id="sales"][data-value="none"]');assert.deepEqual(names(),['Mlima Two']);await click('[data-year-control="clear"]');
 await click('[data-year-control="status"][data-value="Not started"]');assert.deepEqual(names(),['Mlima Two']);await click('[data-year-control="status"][data-value="Not started"]');
 await click('[data-year-control="tick"]');await click('.primary[data-year-control="catchup"]');assert.deepEqual(opened[0].slice(1),[['p1'],'']);await click('#yearList [data-year-control="catchup"][data-value="sales"]');assert.deepEqual(opened[1].slice(1),[['p1'],'sales']);
 assert.equal(target('completion','annual',rows[0],esc),'data-before-filing="p1|2026-12-31"');assert.match(target('completion','sales',rows[1],esc),/data-client-open="c2"/);assert.match(target('readiness','tax',rows[0],esc),/data-client-tab="tax"/);
});
test('the registers read the clients a Manager or Partner may see, in every state',async t=>{
 const {yearControlAction}=await import(V+'year-control-actions.ts');
 const db=new PGlite(),F=id(),F2=id(),actors={},tx=async(parts,...v)=>(await db.query(parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),''),v)).rows;tx.array=x=>'{'+x.join(',')+'}';t.after(()=>db.close());
 async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
 const raw=async fn=>{await db.exec('set session_replication_role=replica');try{return await fn();}finally{await db.exec('reset session_replication_role');}};
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'QAONE','Fictional firm one'),(${F2},'QATWO','Fictional firm two')`;
 for(const [key,cat,firm,scope] of [['MANAGER','MANAGER',F,'Firm'],['OUTSIDE','MANAGER',F2,'Firm'],['ASSISTANT','ASSISTANT',F,'Assigned']]){const a=actors[key]={staff_id:id(),auth_user_id:id(),session:id(),category_code:cat};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${key},${key.toLowerCase()},${'Fictional '+key},${cat},'Permanent','2029-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${firm},${scope})`;}
 const C=id(),C2=id(),P=id(),L=id(),M=actors.MANAGER.staff_id,A=actors.ASSISTANT.staff_id,D=id();
 await raw(async()=>{
  for(const [c,name] of [[C,'Mlima Fictional'],[C2,'Ziwa Fictional']]){await tx`insert into erp_private.clients(client_id,company_name,kra_pin,record_status,owner_staff_id,legal_entity_type,entity_evidence,year_end_month,year_end_day) values(${c},${name},${c===C?'P000000000X':null},'Existing',${M},'Limited company','Certificate of incorporation sighted',12,31)`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;}
  await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,status) values(${P},${C},${F},'Fictional tax','TAX-COMP',${M},'Active')`;
  await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${M},${F},'MANAGER'),(${P},${A},${F},'ASSISTANT')`;
  await tx`insert into erp_private.ledger_periods(period_id,project_id,client_id,handling_firm_id,starts_on,ends_on,entity_type,entity_evidence,created_by) values(${L},${P},${C},${F},'2026-01-01','2026-12-31','Limited company','Certificate of incorporation sighted',${M})`;
  await tx`insert into erp_private.period_imports(project_id,client_id,document_id,kind,starts_on,ends_on,payload,source_hash,status,prepared_by,source_type,coverage_mode) values(${P},${C},${D},'Sales','2026-03-01','2026-03-31','{}','a','Submitted',${A},'ETIMS','MONTH_FINAL')`;
  for(const [y,status] of [[2026,'Verified'],[2027,'Draft']])await tx`insert into erp_private.client_tax_profiles(client_id,entity_type,residency,regime,obligations,effective_from,effective_to,notes,status,created_by,verified_by,verified_at) values(${C},'Company','Resident','Standard','{VAT}',${y+'-01-01'},${y+'-12-31'},'Fictional',${status},${A},${status==='Verified'?M:null},${status==='Verified'?new Date():null})`;
 });
 const read=(role,action,x={})=>as(role,a=>yearControlAction(tx,a,{action,year:action.endsWith('completion')?2026:2027,...x}));
 const c=await read('MANAGER','work_year_completion'),one=c.rows.find(r=>r.client_id===C),two=c.rows.find(r=>r.client_id===C2);assert.equal(c.rows.length,2);
 assert.equal(one.cells.sales.state,'0 of 12');assert.match(one.cells.sales.note,/^1 to approve, 11 missing$/);assert.equal(one.cells.payroll.kind,'na');assert.equal(one.cells.returns.state,'0 of 12');assert.equal(one.in_grid,P);assert.equal(one.ends,'2026-12-31');assert.match(one.owner,/^Fictional · MANAGER$/);
 assert.equal(two.status,'Not started');assert.equal(two.cells.year.state,'No engagement','a client without an engagement is listed');
 const r=await read('MANAGER','work_year_readiness'),r1=r.rows.find(x=>x.client_id===C);assert.equal(r1.cells.tax.kind,'approve');assert.equal(r1.cells.engagement.kind,'done');assert.equal(r1.cells.opening.state,'Waits for the 2026 close');assert.equal(r1.cells.stock.state,'No business activity');assert.equal(r1.status,'Not ready');
 const x=await read('MANAGER','work_year_readiness',{export:true});assert.match(x.filename,/2027 readiness/);assert.ok(x.base64.length>1000);
 for(const a of ['work_year_completion','work_year_readiness']){assert.equal((await read('OUTSIDE',a)).rows.length,0);await assert.rejects(()=>read('ASSISTANT',a),/Managers and Partners/);}
 await assert.rejects(()=>read('MANAGER','work_year_completion',{year:2025}),/Choose the year/);assert.equal((await read('MANAGER','work_year_completion',{firm_id:F2})).rows.length,0);
});
