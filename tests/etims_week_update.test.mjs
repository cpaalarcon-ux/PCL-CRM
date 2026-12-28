// Weekly eTIMS update (27 Dec 2026), end to end on the real migrations and server actions with fictional data: export in, missing invoices out as a template, template through the normal upload.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';import ExcelJS from 'exceljs';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {annualReturnWarnings,etimsWeekAction}=await import('../supabase/functions/staff-workspace-v12/etims-week-actions.ts');
const {workbookAction}=await import('../supabase/functions/staff-workspace-v12/workbook-actions.ts');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),C2=id(),P=id(),P2=id(),actors={},files=new Map();
const tx=async(parts,...v)=>(await db.query(parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),''),v)).rows;tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.map(v=>JSON.stringify(String(v))).join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const storage={download:async key=>files.has(key)?{data:new Blob([files.get(key)])}:{error:true}};
const force=async(sql,...v)=>{await db.exec('set session_replication_role=replica');const r=await db.query(sql,v);await db.exec('reset session_replication_role');return r.rows;};
const S=n=>`P00000000${n}X`,HEAD='seller_pin,seller_name,cu_serial_no,invoice_date,invoice_no,taxable_amt,vat_amt,rel_invoice_no,rel_invoice_dt';
const csv=rows=>[HEAD,...rows.map(([s,no,d,net,vat])=>`${S(s)},Fictional supplier ${s},KRAMW00000${s},${d},|${no},${net},${vat},,`)].join('\n');
test('weekly eTIMS update: compare, decide, template, normal upload',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'EWQA','Fictional firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 const A=actors.ASSISTANT.staff_id;
 for(const [c,p,n] of [[C,P,'Mlima Fictional'],[C2,P2,'Bonde Fictional']]){
  await tx`insert into erp_private.clients(client_id,company_name,kra_pin,owner_staff_id,legal_entity_type,entity_evidence,year_end_month,year_end_day,opening_balance_status,opening_balance_note,opening_balance_confirmed_by,opening_balance_confirmed_at) values(${c},${n},${c===C?'P111111111A':'P222222222B'},${A},'Limited company','Certificate of incorporation sighted',12,31,'No opening balances','New company, no opening balances',${actors.PARTNER.staff_id},now())`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;
  await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,status) values(${p},${c},${F},${n+' engagement'},'TAX-COMP',${actors.MANAGER.staff_id},'Draft')`;await force(`update erp_private.projects set status='Active' where project_id=$1`,p);
  for(const r of ['SUPERVISOR','ASSISTANT'])await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${p},${actors[r].staff_id},${F},${r})`;}
 await as('MANAGER',()=>tx`select erp_private.month_open(${P},'2026-10-01',${A})`);
 const weeks=async()=>(await as('MANAGER',()=>tx`select erp_private.month_overview(${P}) o`))[0].o[0].weeks,[w1,w2]=(await weeks()).map(w=>w.task_id);
 const put=async(name,bytes,{task=w1,project=P,client=C}={})=>{const d=id(),key='qa/'+d;files.set(key,bytes);await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${d},${client},${F},${project},${task},'Import Sources',${name},${key},100,${d.replaceAll('-','').repeat(2)},${name.endsWith('.csv')?'text/csv':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'},${A})`;return d;};
 const call=(role,p)=>as(role,a=>etimsWeekAction(tx,a,p,storage)),check=(d,task=w1,role='ASSISTANT')=>call(role,{action:'etims_week_check',task_id:task,document_id:d,confirmed_client_id:C});
 const rows=()=>tx`select r.row_id,r.normalized,b.archived_at,b.batch_id from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.client_id=${C} order by r.normalized->>'invoice'`;
 const upload=async(x,task,week)=>{const d=await put(x.file_name,Uint8Array.from(atob(x.base64),c=>c.charCodeAt(0)),{task}),out={};for(const rate of ['16%','8%','0%','Exempt']){try{out[rate]=await as('ASSISTANT',a=>workbookAction(tx,a,{action:'workbook_commit',document_id:d,sheet_name:rate,upload_format:'PCL-PURCHASES-1',header_row:1,vat_category:rate,period_start:week,period_end:new Date(Date.parse(week)+6*864e5).toISOString().slice(0,10),confirmed_client_id:C},storage));}catch(e){if(!/No purchase transactions/.test(e.message))throw e;}}return {d,out};};

 const first=[[1,'INV-1','03/10/2026',1000,160],[1,'INV-1','03/10/2026',500,0],[2,'INV-9','05/10/2026',2000,160],[3,'INV-2','10/10/2026',300,48],[4,'INV-S','28/09/2026',100,16]];
 const a=await put('october.csv',csv(first));
 await assert.rejects(()=>call('ASSISTANT',{action:'etims_week_check',task_id:w1,document_id:a}),/belongs to this client/);
 await assert.rejects(()=>check(a,w1,'INTERN'),/unavailable to your account/);
 await assert.rejects(()=>check(a,w2),/opens after week 1/);
 let r=await check(a);
 assert.deepEqual([r.coverage.counts.NEW,r.coverage.counts.LATER,r.coverage.counts.EARLIER_MONTH,r.held.length],[3,1,1,0]);assert.deepEqual(r.coverage.weeks.map(w=>w.label),['Week 1','Week 2','Week 3','Week 4','Month end']);
 const make=(d,task,x={})=>call('ASSISTANT',{action:'etims_week_template',task_id:task,document_id:d,...x});
 await assert.rejects(()=>make(a,w1),/Choose 0% or Exempt for 1 supplier/);
 const tpl=await make(a,w1,{choices:{[S(1)]:'Exempt'}});assert.equal(tpl.lines,3);
 const book=new ExcelJS.Workbook();await book.xlsx.load(Uint8Array.from(atob(tpl.base64),c=>c.charCodeAt(0)));
 const sheet=book.getWorksheet('16%'),heads=sheet.getRow(2).values;assert.equal(sheet.getRow(3).getCell(heads.indexOf('INVOICE NO.')).value,'INV-1');assert.equal(sheet.getRow(3).getCell(heads.indexOf('ROUTING CODE')).value,null);
 const up=await upload(tpl,w1,'2026-10-01');assert.deepEqual(Object.entries(up.out).map(([k,v])=>[k,v.new_count,v.rejected_count]),[['16%',1,0],['8%',1,0],['Exempt',1,0]]);
 await call('ASSISTANT',{action:'etims_week_filled',run_id:r.run_id,document_id:up.d,codes_checked:true});
 r=await check(a);assert.deepEqual([r.coverage.counts.EXISTING,r.coverage.counts.NEW,r.coverage.to_import.lines],[3,0,0],'the same export brings nothing the second time');
 await assert.rejects(()=>make(a,w1),/nothing to add/);

 // Week 1 is cleared. Week 2's export repeats everything and adds a late invoice, a changed one, a shared number and one that belongs to another client.
 await force(`update erp_private.work_period_weeks set status='Cleared',submitted_by=$1,cleared_by=$2 where task_id=$3`,A,actors.SUPERVISOR.staff_id,w1);
 await assert.rejects(()=>check(a),/This week is cleared/);
 const B2=id(),D2=await put('other.csv','x',{task:null,project:P2,client:C2});
 await force(`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values($1,$2,$3,'x',1,'Purchases','2026-10-01','2026-10-31','{}',1,1,0,0,$4)`,B2,P2,D2,A);
 await force(`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized) values($1,$2,$3,'Purchases',2,'O-1','{}',$4)`,B2,P2,C2,JSON.stringify({date:'2026-10-09',invoice:'INV-77',party:'Fictional supplier 6',party_pin:S(6),amount:10,vat:1.6,vat_category:'16%'}));
 const second=[first[0],first[1],[2,'INV-9','05/10/2026',2500,200],first[3],first[4],[5,'INV-20','06/10/2026',700,112],[7,'INV-9','12/10/2026',800,128],[6,'INV-77','09/10/2026',10,1.6]];
 const b=await put('october-2.csv',csv(second),{task:w2});r=await check(b,w2);
 assert.deepEqual(['NEW','LATE','EXISTING','CHANGED','SAME_NUMBER','OTHER_CLIENT'].map(k=>r.coverage.counts[k]),[1,1,2,1,1,1]);
 const held=s=>r.held.find(x=>x.status===s);assert.equal(held('OTHER_CLIENT').recorded,null);assert.doesNotMatch(JSON.stringify(r),/Bonde/,'the other client is never named');assert.equal(held('CHANGED').recorded.state,'Week confirmed');
 const decide=(x,decision,reason='Checked against the supplier invoice',d=b)=>call('ASSISTANT',{action:'etims_week_resolve',task_id:w2,document_id:d,index:x.index,row_id:x.recorded?.row_id,decision,reason});
 await assert.rejects(()=>decide(held('CHANGED'),'Delete earlier'),/already confirmed, so it cannot be deleted/);
 await assert.rejects(()=>decide(held('CHANGED'),'Correct','short'),/at least 10 characters/);
 await assert.rejects(()=>decide(held('OTHER_CLIENT'),'Ignore'),/changed since you opened it/);
 // The same number from another supplier needs only a reason. A correction waits for a second person.
 r=await decide(held('SAME_NUMBER'),'Not a duplicate');assert.equal(r.decided,'Done');assert.equal(r.coverage.counts.NEW,2);
 r=await decide(held('CHANGED'),'Correct');assert.equal(r.decided,'Waiting');assert.equal(held('CHANGED').decision.status,'Waiting');
 await assert.rejects(()=>decide(held('CHANGED'),'Ignore'),/already waiting/);
 const wait=(await call('SUPERVISOR',{action:'etims_week_read',task_id:w2})).waiting;assert.equal(wait.length,1);
 await assert.rejects(()=>call('ASSISTANT',{action:'etims_week_approve',decision_id:wait[0].decision_id,approve:true}),/Partner, Manager or Supervisor/);
 assert.equal((await call('SUPERVISOR',{action:'etims_week_approve',decision_id:wait[0].decision_id,approve:true})).status,'Approved');
 const old=(await rows()).filter(x=>x.normalized.invoice==='INV-9');assert.equal(old.length,1);assert.ok(old[0].archived_at,'the replaced line is kept, out of the active records');assert.equal(old[0].normalized.amount,2000);
 r=await check(b,w2);assert.deepEqual([r.coverage.counts.LATE,r.coverage.counts.NEW,r.coverage.counts.CHANGED],[2,2,0]);
 const up2=await upload(await make(b,w2),w2,'2026-10-08');assert.equal(Object.values(up2.out).reduce((n,x)=>n+x.new_count,0),4);assert.equal(Object.values(up2.out).reduce((n,x)=>n+x.rejected_count,0),0);
 r=await check(b,w2);assert.equal(r.coverage.to_import.lines,0);assert.equal(r.coverage.counts.OTHER_CLIENT,1);
 // The late invoice is dated in the cleared week, yet it is mapped before week 2 can be cleared.
 const wp=(await tx`select work_period_id from erp_private.work_period_weeks where task_id=${w2}`)[0].work_period_id,items=(await as('ASSISTANT',()=>tx`select erp_private.month_record_check(${wp}) c`))[0].c.weeks[w2];
 assert.match(JSON.stringify(items),/6 purchase or expense line/);

 // An open line entered in error is deleted by the preparer; a posted line is refused; keeping both needs a reviewer and imports once.
 const third=[...second.filter(x=>x[1]!=='INV-77'&&x[1]!=='INV-2'),[3,'INV-2','10/10/2026',330,52.8]],c=await put('october-3.csv',csv(third),{task:w2});r=await check(c,w2);
 assert.equal(held('CHANGED').recorded.state,'Open');
 const jr=id(),per=id(),target=held('CHANGED').recorded.row_id;
 await force(`insert into erp_private.ledger_periods(period_id,project_id,client_id,handling_firm_id,starts_on,ends_on,entity_type,entity_evidence,created_by) values($1,$2,$3,$4,'2026-01-01','2026-12-31','Limited company','Fictional evidence',$5)`,per,P,C,F,A);
 await force(`insert into erp_private.ledger_journals(journal_id,period_id,project_id,kind,journal_date,reference,evidence,prepared_by,last_prepared_by,status,reviewed_by,posted_at) values($1,$2,$3,'Purchases','2026-10-10','T-1','Fictional evidence',$4,$4,'Posted',$5,now())`,jr,per,P,A,actors.MANAGER.staff_id);
 await force(`insert into erp_private.ledger_sources(source_kind,source_key,journal_id,project_id) values('Workbook row',$1,$2,$3)`,target,jr,P);
 for(const d of ['Correct','Delete earlier'])await assert.rejects(()=>decide(held('CHANGED'),d,undefined,c),/posted line is never changed: reverse its journal first/);
 await force(`insert into erp_private.ledger_journals(journal_id,period_id,project_id,kind,journal_date,reference,evidence,prepared_by,last_prepared_by,status,reviewed_by,posted_at,reversal_of) values($1,$2,$3,'Reversal','2026-10-11','T-2','Fictional evidence',$4,$4,'Posted',$5,now(),$6)`,id(),per,P,A,actors.MANAGER.staff_id,jr);
 const kept=await as('ASSISTANT',async x=>{const out=await etimsWeekAction(tx,x,{action:'etims_week_resolve',task_id:w2,document_id:c,index:held('CHANGED').index,row_id:target,decision:'Not a duplicate',reason:'Two deliveries share the number'},storage);return out;});assert.equal(kept.decided,'Waiting');
 const ask=(await call('MANAGER',{action:'etims_week_read',task_id:w2})).waiting[0];await assert.rejects(()=>call('MANAGER',{action:'etims_week_approve',decision_id:ask.decision_id,approve:false,note:''}),/Give the reason/);
 await call('MANAGER',{action:'etims_week_approve',decision_id:ask.decision_id,approve:true});
 const tpl3=await make(c,w2),up3=await upload(tpl3,w2,'2026-10-08');assert.deepEqual([up3.out['16%'].new_count,up3.out['16%'].rejected_count],[1,0]);assert.equal((await rows()).filter(x=>x.normalized.invoice==='INV-2').length,2);
 const again=await upload(tpl3,w2,'2026-10-08');assert.deepEqual([again.out['16%'].new_count,again.out['16%'].duplicate_count],[0,1],'a kept line is never added twice');
 // After the reversal the earlier line can be deleted, once, with its history.
 const fourth=[[3,'INV-2','10/10/2026',360,57.6]],e=await put('october-4.csv',csv(fourth),{task:w2});r=await check(e,w2);const gone=[];
 for(let i=0;i<2;i++){gone.push(held('CHANGED').recorded.row_id);r=await decide(held('CHANGED'),'Delete earlier',undefined,e);assert.equal(r.decided,'Done');}
 assert.ok(gone.includes(target),'the line whose journal was reversed too');assert.ok((await rows()).filter(x=>gone.includes(x.row_id)).every(x=>x.archived_at));assert.deepEqual([r.held.length,r.coverage.counts.NEW],[0,1]);
 // No other way to move a line, and nothing in the log can be changed.
 const live=(await rows()).find(x=>!x.archived_at),dead=(await rows()).find(x=>x.archived_at);
 await assert.rejects(()=>tx`update erp_private.workbook_rows set batch_id=${dead.batch_id} where row_id=${live.row_id}`,/immutable/);
 await assert.rejects(()=>as('MANAGER',()=>tx`update erp_private.etims_week_events set reason='x'`),/permission denied/);
 await assert.rejects(()=>as('MANAGER',()=>tx`select erp_private.etims_archive_line(${ask.decision_id})`),/permission denied/);
 const names=new Set((await call('ASSISTANT',{action:'etims_week_read',task_id:w2})).events.map(x=>x.event));
 for(const n of ['RAW_ETIMS_UPLOADED','COVERAGE_COMPARED','DUPLICATE_FLAGGED','DUPLICATE_CORRECTED','DUPLICATE_KEPT','DUPLICATE_DELETED','UNUPDATED_TEMPLATE_DOWNLOADED'])assert.ok(names.has(n),n);
 assert.ok((await tx`select 1 from erp_private.etims_week_events where event='FILLED_TEMPLATE_UPLOADED'`).length);

 // Step 2: the same update in a VAT task and in the annual income tax task. This client's year ends on 30 June, has no VAT registration at first and holds no stock.
 const C3=id(),P3=id(),PA=actors.PARTNER.staff_id,M=actors.MANAGER.staff_id;
 await tx`insert into erp_private.clients(client_id,company_name,kra_pin,owner_staff_id,legal_entity_type,entity_evidence,year_end_month,year_end_day,opening_balance_status,opening_balance_note,opening_balance_confirmed_by,opening_balance_confirmed_at) values(${C3},'Ziwa Fictional','P333333333C',${A},'Limited company','Certificate of incorporation sighted',6,30,'No opening balances','New company, no opening balances',${PA},now())`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C3},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,status) values(${P3},${C3},${F},'Ziwa engagement','TAX-COMP',${M},'Draft')`;await force(`update erp_private.projects set status='Active' where project_id=$1`,P3);
 for(const r of ['SUPERVISOR','ASSISTANT'])await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P3},${actors[r].staff_id},${F},${r})`;
 const task=async(name,from,to,key=null)=>{const k=id();await force(`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name,period_start,period_end,template_key) values($1,$2,$3,$4,$5,$6,$7)`,k,P3,A,name,from,to,key);return k;};
 const vatTask=await task('File VAT return · 20 Jan 2027','2026-12-01','2026-12-31','monthly-vat'),june=await task('VAT June 2027','2027-06-01','2027-06-30'),annual=await task('Prepare annual tax schedules · 31 Dec 2027','2026-07-01','2027-06-30','annual-compile'),plain=await task('Call the client','2026-12-01','2026-12-31');
 const read=(k,role='ASSISTANT')=>call(role,{action:'etims_week_read',task_id:k}),check3=(k,d,x={})=>call('ASSISTANT',{action:'etims_week_check',task_id:k,document_id:d,confirmed_client_id:C3,...x}),put3=(name,bytes,k)=>put(name,bytes,{task:k,project:P3,client:C3});
 await assert.rejects(()=>read(plain),/not a week, a month-end close, a VAT month or an annual tax task/);await assert.rejects(()=>read(vatTask,'INTERN'),/unavailable/);
 let v=await read(vatTask);assert.deepEqual([v.kind,v.open,v.record_month,v.year.starts,v.year.year_end,v.year.last_month,v.year.months.length],['VAT',true,'2026-12','2026-07-01','2027-06-30',false,6]);assert.equal((await read(june)).year.last_month,true,'the last month is the client\'s own, not December');
 const list=[[1,'Z-1','05/12/2026',1000,160],[2,'Z-2','12/08/2026',500,80],[3,'Z-3','05/01/2027',700,112],[4,'Z-4','10/03/2026',900,144]],vd=await put3('december.csv',csv(list),vatTask);
 r=await check3(vatTask,vd);assert.deepEqual(['NEW','LATER','EARLIER_MONTH'].map(k=>r.coverage.counts[k]),[1,1,2]);assert.deepEqual([r.coverage.weeks.length,r.coverage.weeks[0].label,r.old_vat],[6,'Jul 2026',1]);
 const load3=async(x,k,month,end)=>{const d=await put3(x.file_name,Uint8Array.from(atob(x.base64),c=>c.charCodeAt(0)),k);return as('ASSISTANT',a=>workbookAction(tx,a,{action:'workbook_commit',document_id:d,sheet_name:'16%',upload_format:'PCL-PURCHASES-1',header_row:1,vat_category:'16%',period_start:month+'-01',period_end:end,confirmed_client_id:C3},storage));};
 const vt=await make(vd,vatTask);assert.deepEqual([vt.lines,/_2026-12_VAT\.xlsx$/.test(vt.file_name)],[1,true]);assert.equal((await load3(vt,vatTask,'2026-12','2026-12-31')).new_count,1);
 // The annual task compares the whole year against every month, and puts what is missing in the month the preparer chose.
 const ad=await put3('year.csv',csv(list),annual);r=await check3(annual,ad,{record_month:'2027-02'});
 assert.deepEqual(['EXISTING','LATE','EARLIER_MONTH'].map(k=>r.coverage.counts[k]),[1,2,1]);assert.equal(r.coverage.weeks.length,12);assert.equal(r.record_month,'2027-02');
 await assert.rejects(()=>check3(annual,ad,{record_month:'2026-06'}),/Choose a month whose return is not submitted/);
 const at=await make(ad,annual,{record_month:'2027-02',include_earlier:true});assert.equal(at.lines,2,'a line dated before the financial year never goes in');assert.equal((await load3(at,annual,'2027-02','2027-02-28')).new_count,2);
 // Warnings follow what the client is registered for. VAT from January 2027 only; a declared month without a bank statement is not asked for again.
 const keys=async()=>(await read(annual)).warnings.map(x=>x.key);assert.ok((await keys()).includes('profile'));assert.ok(!(await keys()).includes('vat'));
 await force(`insert into erp_private.client_tax_profiles(client_id,entity_type,residency,regime,obligations,effective_from,effective_to,notes,status,created_by,verified_by,verified_at) values($1,'Company','Resident','Standard','{VAT}','2027-01-01','2027-12-31','Fictional','Verified',$2,$3,now())`,C3,A,M);
 let w=await read(annual);assert.match(w.warnings.find(x=>x.key==='vat').text,/: Jan 2027, Feb 2027, Mar 2027, Apr 2027, May 2027, Jun 2027\.$/);assert.ok(!w.warnings.some(x=>['payroll','profile'].includes(x.key)));assert.match(w.warnings.find(x=>x.key==='mapping').text,/^3 lines/);
 await force(`insert into erp_private.source_declarations(client_id,project_id,source_key,obligation_code,period_month,declarant_name,declared_on,reason,status,recorded_by) values($1,$2,'bank','VAT','2026-07-01','Fictional director','2027-01-05','Cash only that month','Active',$3)`,C3,P3,A);
 assert.doesNotMatch((await read(annual)).warnings.find(x=>x.key==='bank').text,/Jul 2026/);
 // A submitted month is not offered. With the whole year closed the export is still compared, but nothing can be added.
 const shut=(kind,from,to,status='Submitted')=>force(`insert into erp_private.tax_cases(project_id,kind,starts_on,ends_on,status,prepared_by) values($1,$2,$3,$4,$5,$6)`,P3,kind,from,to,status,A);
 await shut('VAT','2027-02-01','2027-02-28');await assert.rejects(()=>check3(annual,ad,{record_month:'2027-02'}),/Choose a month whose return is not submitted/);assert.equal((await read(annual)).year.months[7].state,'VAT return waiting for review');
 const cid=id();await force(`insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,status,prepared_by) values($1,$2,'Company','2026-07-01','2027-06-30','Submitted',$3)`,cid,P3,A);
 const late=await put3('year-2.csv',csv([...list,[5,'Z-5','06/12/2026',50,8]]),annual);w=await read(annual);assert.equal(w.open,false);r=await check3(annual,late);assert.deepEqual(r.missing.map(x=>x.invoice),['Z-5']);
 await assert.rejects(()=>make(late,annual),/needs an amendment/);
 // The same warnings go with the annual return, are written down when it is submitted, and other returns have none.
 const kase={case_id:cid,project_id:P3,kind:'Company',starts_on:'2026-07-01',ends_on:'2027-06-30'};
 assert.ok((await as('ASSISTANT',()=>annualReturnWarnings(tx,kase,true))).length>3);assert.deepEqual([await annualReturnWarnings(tx,{...kase,kind:'VAT'}),await annualReturnWarnings(tx,{...kase,starts_on:'2025-12-01'})],[[],[]]);
 const [log]=await tx`select after_values v from erp_private.audit_events where action='ANNUAL_GATE_CHECKED' and record_key=${cid}`;assert.deepEqual([log.v.period_type,log.v.actor_id,log.v.open.length>3],['ANNUAL_INCOME_TAX',A,true]);
 const kinds=Object.fromEntries((await tx`select e.details->>'period_type' k,count(*)::int n,bool_or(e.event='ANNUAL_GATE_CHECKED') g from erp_private.etims_week_events e group by 1`).map(x=>[x.k,x.g]));assert.deepEqual(kinds,{WEEKLY:false,MONTHLY_VAT:false,ANNUAL_INCOME_TAX:true});

 // Suggested codes. This client's history comes from its own lines; a supplier three other clients agree on is only a hint, and names nobody.
 await assert.rejects(()=>call('ASSISTANT',{action:'etims_week_filled',run_id:id(),document_id:id()}),/Confirm that you checked/);
 const history=async(client,project,rows)=>{const b=id(),d=await put('history.csv','x',{task:null,project,client});await force(`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values($1,$2,$3,'x',1,'Purchases','2026-10-01','2026-10-31','{}',1,1,0,0,$4)`,b,project,d,A);
  for(const [i,[s,no,date,amount,tb,account]] of rows.entries())await force(`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized,route,category_code,account_code) values($1,$2,$3,'Purchases',$4,$5,'{}',$6,$7,$8,$9)`,b,project,client,i+3,no,JSON.stringify({date,invoice:no,party:'Fictional',party_pin:S(s),amount,vat:0,vat_category:'16%',tb_code:tb}),account?1:null,account?'ASSET':null,account||null);};
 const H=(s,no,tb,amount=1000,account=null)=>[s,no,'2026-10-05',amount,tb,account];
 await history(C2,P2,[H(1,'H1','61030'),H(1,'H2','61030'),H(1,'H3','61030'),H(2,'H4','61010'),H(3,'H5','61010'),H(3,'H6','61030'),H(4,'H7','50000',1000,'10190'),H(4,'H8','50000',1000,'10190'),H(4,'H9','50000',1000,'10190'),H(8,'H10','61040'),H(8,'H11','61040'),H(8,'H12','61040')]);
 await force(`insert into erp_private.client_chart_versions(client_id,effective_from,entity_type,packs,accounts,status,prepared_by,reviewed_by,reviewed_at,review_note) values($1,'2026-01-01','Limited company','{Retail}',$2,'Approved',$3,$4,now(),'Fictional chart approved')`,C2,['50000','61010','61030'],A,PA);
 const extra=[];for(let i=0;i<3;i++){const c=id(),p=id();extra.push(c);await tx`insert into erp_private.clients(client_id,company_name,kra_pin,owner_staff_id) values(${c},${'Secret Fictional '+i},${`P44444444${i}D`},${A})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,status) values(${p},${c},${F},${'Secret '+i},'TAX-COMP',${M},'Draft')`;await history(c,p,[H(9,'X'+i,'61010',98765)]);}
 const nov=id();await force(`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name,period_start,period_end,template_key) values($1,$2,$3,'VAT November','2026-11-01','2026-11-30','monthly-vat')`,nov,P2,A);
 const nd=await put('november.csv',csv([[1,'N-1','03/11/2026',1000,160],[2,'N-2','03/11/2026',900,144],[3,'N-3','03/11/2026',900,144],[4,'N-4','03/11/2026',900,144],[8,'N-8','03/11/2026',900,144],[9,'N-9','03/11/2026',900,144],[1,'N-10','04/11/2026',900000,144000]]),{task:nov,project:P2,client:C2});
 await call('ASSISTANT',{action:'etims_week_check',task_id:nov,document_id:nd,confirmed_client_id:C2});
 const nt=await make(nd,nov);assert.deepEqual(nt.codes,{high:2,check:2,none:3});
 const nb=new ExcelJS.Workbook();await nb.xlsx.load(Uint8Array.from(atob(nt.base64),c=>c.charCodeAt(0)));
 const ns=nb.getWorksheet('16%'),nh=ns.getRow(2).values,line={};for(let i=3;i<=9;i++)line[ns.getRow(i).getCell(nh.indexOf('INVOICE NO.')).value]=['ROUTING CODE','T.B CODE','NEXUS NOTE'].map(h=>ns.getRow(i).getCell(nh.indexOf(h)).value);
 assert.deepEqual(line,{'N-1':['EXP01','61030','Suggested, strong history'],'N-10':['EXP01','61030','Suggested, check it'],'N-2':['EXP01','61010','Suggested, check it'],'N-3':[null,null,'Choose the codes'],'N-4':['STOCK','50000','Suggested, strong history'],'N-8':[null,null,'Choose the codes'],'N-9':[null,null,'Choose the codes']});
 const why=JSON.stringify(nb.getWorksheet('Mapping suggestions').getSheetValues());assert.match(why,/Other clients usually use 61010/);assert.match(why,/not in the client's approved chart/);assert.match(why,/check whether it is an asset/i);assert.doesNotMatch(why,/Secret|98765/);
 // Staff change one code and fill the rest. The normal upload reads the file; the sheet with the reasons is not read.
 const cell=(no,h)=>{for(let i=3;i<=9;i++)if(ns.getRow(i).getCell(nh.indexOf('INVOICE NO.')).value===no)return ns.getRow(i).getCell(nh.indexOf(h));};
 cell('N-2','T.B CODE').value='61030';for(const n of ['N-3','N-8','N-9']){cell(n,'ROUTING CODE').value='EXP01';cell(n,'T.B CODE').value='61010';}
 const fd=await put('filled.xlsx',new Uint8Array(await nb.xlsx.writeBuffer()),{task:nov,project:P2,client:C2}),done=await as('ASSISTANT',a=>workbookAction(tx,a,{action:'workbook_commit',document_id:fd,sheet_name:'16%',upload_format:'PCL-PURCHASES-1',header_row:1,vat_category:'16%',period_start:'2026-11-01',period_end:'2026-11-30',confirmed_client_id:C2},storage));
 assert.deepEqual([done.new_count,done.rejected_count],[7,0]);assert.deepEqual((await call('ASSISTANT',{action:'etims_week_read',task_id:nov})).codes_used,{kept:3,changed:1});
 const seen=await as('ASSISTANT',()=>tx`select invoice,kept from erp_private.etims_code_history(${C2},'2026-11-01') order by invoice`);assert.deepEqual(seen.filter(x=>x.kept).map(x=>x.invoice),['N-1','N-10','N-4'],'an unchanged suggestion is not evidence');
 await assert.rejects(()=>as('INTERN',()=>tx`select * from erp_private.etims_firm_hints(${P2},${tx.array([S(9)])}::text[])`),/unavailable to your account/);
 await assert.rejects(()=>as('ASSISTANT',()=>tx`update erp_private.etims_code_suggestions set level='High'`),/permission denied/);
});
