// Weekly eTIMS update (27 Dec 2026), end to end on the real migrations and server actions with fictional data: export in, missing invoices out as a template, template through the normal upload.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';import ExcelJS from 'exceljs';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {annualReturnWarnings,etimsWeekAction}=await import('../supabase/functions/staff-workspace-v12/etims-week-actions.ts');
const {periodImportAction}=await import('../supabase/functions/staff-workspace-v12/period-import-actions.ts');
const {OWN,SUP,itaxZip,sale}=await import('./helpers/itax-zip.mjs');const {unpackItax}=await import('../supabase/functions/staff-workspace-v12/itax-workbook.mjs');const {kraCsvAction}=await import('../supabase/functions/staff-workspace-v12/kra-csv-actions.ts');const {holdZip,itaxZipAction}=await import('../supabase/functions/staff-workspace-v12/itax-zip-actions.ts');globalThis.Deno??={env:{get:()=>''}};const {reconcile}=await import('../supabase/functions/staff-workspace-v12/vat-recon-actions.ts');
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
 const put=async(name,bytes,{task=w1,project=P,client=C}={})=>{const d=id(),key='qa/'+d;files.set(key,bytes);await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${d},${client},${F},${project},${task},'Import Sources',${name},${key},100,${d.replaceAll('-','').repeat(2)},${name.endsWith('.zip')?'application/zip':name.endsWith('.csv')?'text/csv':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'},${A})`;return d;};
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
 await call('ASSISTANT',{action:'etims_week_filled',task_id:w1,run_id:r.run_id,document_id:up.d,codes_checked:true});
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

 // Suggested codes. This client's history comes from its own lines; only a closed month makes it reviewed. A supplier three other clients agree on is a hint and names nobody.
 const history=async(client,project,rows)=>{const b=id(),d=await put('history.csv','x',{task:null,project,client});await force(`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values($1,$2,$3,'x',1,'Purchases','2026-10-01','2026-10-31','{}',1,1,0,0,$4)`,b,project,d,A);
  for(const [i,[s,no,date,amount,tb,account]] of rows.entries())await force(`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized,route,category_code,account_code) values($1,$2,$3,'Purchases',$4,$5,'{}',$6,$7,$8,$9)`,b,project,client,i+3,no,JSON.stringify({date,invoice:no,party:'Fictional',party_pin:S(s),amount,vat:0,vat_category:'16%',tb_code:tb}),account?1:null,account?'ASSET':null,account||null);};
 const H=(s,no,tb,amount=1000,account=null)=>[s,no,'2026-10-05',amount,tb,account];
 // Supplier 1 has 24 lines over three months, all one code; supplier 4 has stock lines posted to an inventory account.
 const reviewedRows=[];for(const m of ['08','09','10'])for(let i=0;i<9;i++)reviewedRows.push([1,`R${m}${i}`,`2026-${m}-05`,1000,'61030',null]);
 await history(C2,P2,[...reviewedRows,H(2,'H4','61010'),H(3,'H5','61010'),H(3,'H6','61030'),H(4,'H7','50000',1000,'10190'),H(4,'H8','50000',1000,'10190'),H(4,'H9','50000',1000,'10190'),H(8,'H10','61040'),H(8,'H11','61040'),H(8,'H12','61040')]);
 await force(`insert into erp_private.client_chart_versions(client_id,effective_from,entity_type,packs,accounts,status,prepared_by,reviewed_by,reviewed_at,review_note) values($1,'2026-01-01','Limited company','{Retail}',$2,'Approved',$3,$4,now(),'Fictional chart approved')`,C2,['50000','61010','61030'],A,PA);
 await force(`insert into erp_private.client_activities(client_id,activity_code,is_primary,pack_code,activity_name,income_stream,effective_from,evidence,created_by) values($1,'retail',true,'Retail','Retail trade','Business','2026-01-01','Fictional evidence',$2)`,C2,M);
 for(let i=0;i<3;i++){const c=id(),p=id();await tx`insert into erp_private.clients(client_id,company_name,kra_pin,owner_staff_id) values(${c},${'Secret Fictional '+i},${`P44444444${i}D`},${A})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,status) values(${p},${c},${F},${'Secret '+i},'TAX-COMP',${M},'Draft')`;await history(c,p,[H(9,'X'+i,'61010',98765)]);}
 const nov=id();await force(`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name,period_start,period_end,template_key) values($1,$2,$3,'VAT November','2026-11-01','2026-11-30','monthly-vat')`,nov,P2,A);
 const nd=await put('november.csv',csv([[1,'N-1','03/11/2026',1000,160],[2,'N-2','03/11/2026',900,144],[3,'N-3','03/11/2026',900,144],[4,'N-4','03/11/2026',900,144],[8,'N-8','03/11/2026',900,144],[9,'N-9','03/11/2026',900,144],[1,'N-10','04/11/2026',900000,144000]]),{task:nov,project:P2,client:C2});
 await call('ASSISTANT',{action:'etims_week_check',task_id:nov,document_id:nd,confirmed_client_id:C2});
 const open=async t=>{const b=new ExcelJS.Workbook();await b.xlsx.load(Uint8Array.from(atob(t.base64),c=>c.charCodeAt(0)));const ws=b.getWorksheet('16%'),h=ws.getRow(2).values;return {b,ws,cell:(no,name)=>{for(let i=3;i<=ws.rowCount;i++)if(ws.getRow(i).getCell(h.indexOf('INVOICE NO.')).value===no)return ws.getRow(i).getCell(h.indexOf(name));}};};
 const nos=['N-1','N-2','N-3','N-4','N-8','N-9','N-10'],see=x=>Object.fromEntries(nos.map(n=>[n,['ROUTING CODE','T.B CODE','NEXUS NOTE'].map(h=>x.cell(n,h).value)]));
 let nt=await make(nd,nov),x=await open(nt);assert.deepEqual(nt.codes,{high:0,strong:2,check:2,none:3},'nothing is reviewed yet, so nothing is green');
 assert.deepEqual(see(x),{'N-1':['EXP01','61030','Strong history, not reviewed'],'N-10':['EXP01','61030','Suggested, check this line'],'N-2':['EXP01','61010','Suggested, check this line'],'N-3':[null,null,'Choose the codes'],'N-4':['STOCK','50000','Strong history, not reviewed'],'N-8':[null,null,'Choose the codes'],'N-9':[null,null,'Choose the codes']});
 const why=JSON.stringify(x.b.getWorksheet('Mapping suggestions').getSheetValues());assert.match(why,/Other clients usually use 61010/);assert.match(why,/not in the client's approved chart/);assert.match(why,/Check whether it is an asset/);assert.doesNotMatch(why,/Secret|98765/);
 // The month is closed: the same history is reviewed, and 18 later lines tested from earlier months are not enough to call the client proven. With 20 or more it is green.
 await force(`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized) select batch_id,project_id,client_id,dataset,900+n,'extra'||n,'{}',normalized||jsonb_build_object('invoice','E'||n) from erp_private.workbook_rows cross join generate_series(1,3) n where client_id=$1 and row_key='R100'`,C2);
 const period=id(),oct=id();await force(`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name,period_start,period_end) values($1,$2,$3,'October close','2026-10-01','2026-10-31')`,oct,P2,A);await force(`insert into erp_private.project_work_periods(work_period_id,project_id,period_kind,starts_on,ends_on) values($1,$2,'Monthly','2026-10-01','2026-10-31')`,period,P2);
 await force(`insert into erp_private.month_closes(work_period_id,status,submitted_by,closed_by,closed_at,data_print,task_id) values($1,'Closed',$2,$3,now(),'fictional',$4)`,period,A,M,oct);
 nt=await make(nd,nov);x=await open(nt);assert.deepEqual([nt.codes,x.cell('N-1','NEXUS NOTE').value],[{high:2,strong:0,check:2,none:3},'Suggested, reviewed history']);
 // A Manager can stop or downgrade one client; the evidence stays.
 await assert.rejects(()=>call('ASSISTANT',{action:'etims_week_suggestions',task_id:nov,mode:'Off',reason:'Not allowed'}),/Manager or Partner/);
 await call('MANAGER',{action:'etims_week_suggestions',task_id:nov,mode:'Off',reason:'The client changed its trade'});assert.deepEqual((await make(nd,nov)).codes,{high:0,strong:0,check:0,none:7});
 await call('MANAGER',{action:'etims_week_suggestions',task_id:nov,mode:'Check every line',reason:'Watch this client for a month'});assert.deepEqual((await make(nd,nov)).codes,{high:0,strong:0,check:4,none:3});
 await call('MANAGER',{action:'etims_week_suggestions',task_id:nov,mode:'Normal',reason:'Back to the normal rules'});await force(`update erp_private.month_closes set status='Reopened' where work_period_id=$1`,period);
 nt=await make(nd,nov);x=await open(nt);assert.equal(nt.codes.strong,2);
 // The same check as the upload: on perpetual stock the purchase account is not accepted, so the stock line stays empty with the reason.
 await force(`insert into erp_private.accounting_policies(client_id,inventory_method,notes,configured_by) values($1,'Perpetual','Fictional policy',$2)`,C2,M);
 const pt=await make(nd,nov),px=await open(pt);assert.equal(px.cell('N-4','T.B CODE').value,null);assert.match(JSON.stringify(px.b.getWorksheet('Mapping suggestions').getSheetValues()),/set to Perpetual stock/);
 await force(`update erp_private.accounting_policies set inventory_method='Periodic' where client_id=$1`,C2);nt=await make(nd,nov);x=await open(nt);
 // Staff change one code, fill two and leave one empty. The returned file is compared with the kept copy, and yellow codes need a confirmation.
 const back=async w=>put('filled.xlsx',new Uint8Array(await w.b.xlsx.writeBuffer()),{task:nov,project:P2,client:C2}),filled=(d,y={})=>call('ASSISTANT',{action:'etims_week_filled',task_id:nov,run_id:nt.run_id,document_id:d,...y});
 x.cell('N-2','T.B CODE').value='61030';for(const n of ['N-3','N-9']){x.cell(n,'ROUTING CODE').value='EXP01';x.cell(n,'T.B CODE').value='61010';}
 const wrong=await open(nt);wrong.cell('N-1','TAXABLE VALUE').value=2000;wrong.cell('N-3','ROUTING CODE').value='EXP01';wrong.cell('N-3','T.B CODE').value='61040';wrong.ws.addRow(['Local',S(5),'Added','','X-1','',null,5,.8]);
 const bad=await back(wrong),seen=(await filled(bad)).review;assert.match(seen.problems.join(' '),/N-1 of .*net amount changed/);assert.match(seen.problems.join(' '),/61040 cannot be used. .*not in the client's approved chart/);assert.match(seen.problems.join(' '),/X-1 of .*not in the template/);
 await assert.rejects(()=>filled(bad,{codes_checked:true}),/Correct the file first/);
 const fd=await back(x),rv=(await filled(fd)).review;assert.deepEqual([rv.counts,rv.problem_count,rv.suppliers.map(g=>[g.pin,g.code,g.lines]),rv.check.map(l=>l.invoice)],[{Kept:3,Changed:1,Filled:2,Empty:1,'Left out':0},0,[[S(1),'61030',1],[S(4),'50000',1]],['N-10']]);
 await assert.rejects(()=>filled(fd,{codes_checked:true,suppliers:rv.suppliers.map(g=>g.key)}),/Confirm every yellow code/);
 await assert.rejects(()=>as('ASSISTANT',async()=>{const [t]=await tx`select template_id from erp_private.etims_templates order by created_at desc limit 1`;return tx`select erp_private.etims_template_return(${t.template_id}::uuid,${fd}::uuid,(select jsonb_agg(jsonb_build_object('line_no',line_no,'code',account_code,'outcome','Kept','confirmed','File')) from erp_private.etims_template_lines where template_id=${t.template_id})) `;}),/Confirm every yellow line|check constraint/);
 assert.equal((await filled(fd,{codes_checked:true,suppliers:rv.suppliers.map(g=>g.key),lines:rv.check.map(l=>l.line_no)})).done,true);
 // The normal upload reads the same file; the sheet with the reasons is not read, and nothing but the codes differs from the export.
 const done=await as('ASSISTANT',a=>workbookAction(tx,a,{action:'workbook_commit',document_id:fd,sheet_name:'16%',upload_format:'PCL-PURCHASES-1',header_row:1,vat_category:'16%',period_start:'2026-11-01',period_end:'2026-11-30',confirmed_client_id:C2},storage));
 assert.deepEqual([done.new_count,done.rejected_count],[7,0]);const coded=await force(`select normalized->>'invoice' i,account_code c from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where b.document_id=$1`,fd);assert.deepEqual(Object.fromEntries(coded.map(r=>[r.i,r.c])),{'N-1':'61030','N-10':'61030','N-4':'50000','N-2':'61030','N-3':'61010','N-9':'61010','N-8':null},'the upload accepts every filled pair');assert.deepEqual((await call('ASSISTANT',{action:'etims_week_read',task_id:nov})).codes_used,{kept:3,changed:1});
 const learned=await as('ASSISTANT',()=>tx`select invoice,state from erp_private.etims_code_history(${P2},'2026-11-01') order by invoice`);
 assert.deepEqual(Object.fromEntries(learned.map(l=>[l.invoice,l.state])),{'N-1':'Suggested','N-10':'Suggested','N-4':'Suggested','N-2':'Staff','N-3':'Staff','N-9':'Staff'},'an unchanged suggestion is not evidence, and a correction is provisional');
 await assert.rejects(()=>as('INTERN',()=>tx`select * from erp_private.etims_firm_hints(${P2},${tx.array([S(9)])}::text[])`),/unavailable to your account/);
 await assert.rejects(()=>as('ASSISTANT',()=>tx`update erp_private.etims_template_lines set level='High'`),/permission denied/);
 // The iTax VAT ZIP, uploaded once (2 Jan 2027): purchases to code, sales to preview, a file of another client refused.
 const C4=id(),P4=id(),dec=id();
 await tx`insert into erp_private.clients(client_id,company_name,kra_pin,owner_staff_id,legal_entity_type,entity_evidence,year_end_month,year_end_day,opening_balance_status,opening_balance_note,opening_balance_confirmed_by,opening_balance_confirmed_at) values(${C4},'Bahari Fictional',${OWN},${A},'Limited company','Certificate of incorporation sighted',12,31,'No opening balances','New company, no opening balances',${PA},now())`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C4},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,status) values(${P4},${C4},${F},'Bahari engagement','TAX-COMP',${M},'Draft')`;await force(`update erp_private.projects set status='Active' where project_id=$1`,P4);
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P4},${A},${F},'ASSISTANT')`;
 await force(`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name,period_start,period_end,template_key) values($1,$2,$3,'VAT December','2026-12-01','2026-12-31','monthly-vat')`,dec,P4,A);
 const put4=(name,bytes)=>put(name,bytes,{task:dec,project:P4,client:C4}),check4=d=>call('ASSISTANT',{action:'etims_week_check',task_id:dec,document_id:d,confirmed_client_id:C4});
 const stranger=await put4('other.zip',await itaxZip('P999999999Z'));await assert.rejects(()=>check4(stranger),/is for KRA PIN P999999999Z/);
 const pre=await put4('November.csv','x'),B4=id();
 await force(`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values($1,$2,$3,'x',1,'Purchases','2026-11-01','2026-11-30','{}',1,1,0,0,$4)`,B4,P4,pre,A);
 await force(`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized) values($1,$2,$3,'Purchases',2,'O-9','{}',$4)`,B4,P4,C4,JSON.stringify({date:'2026-11-20',invoice:'OLD-9',party:'Fictional Supplies',party_pin:SUP,amount:100,vat:16,vat_category:'16%'}));
 // The upload never stores the ZIP: a workbook with its lines takes its place, and every later step reads that.
 const pick=async(x,n='2-1-2027_VAT.zip')=>{const raw=await itaxZip(OWN,x),u=await unpackItax(raw,n,{strict:true}),d=await put4(u.name,u.bytes);await as('ASSISTANT',()=>holdZip(tx,d,{name:n,bytes:raw,sha:'b'.repeat(64)}));return d;};
 const zip=await pick(),zip0=r=await check4(zip);
 assert.deepEqual([r.coverage.counts.NEW,r.coverage.counts.PROBLEM,r.coverage.to_import.vat_calculated],[4,0,4]);
 assert.deepEqual([r.archive.sales.net,r.archive.purchases.net,r.archive.credits.purchases,r.archive.credits.sales,r.archive.sales_recorded,r.archive.starts_on,r.archive.ends_on],[1690.1,1870,{matched:2,check:0,missing:0},{matched:1,check:1,missing:0},[],'2026-12-01','2026-12-31'],'the credit note for a November invoice finds it in the records');
 assert.equal('lines' in r.archive,false);
 const zt=await make(zip,dec),zd=await put4(zt.file_name,Uint8Array.from(atob(zt.base64),c=>c.charCodeAt(0))),zf=await call('ASSISTANT',{action:'etims_week_filled',task_id:dec,run_id:r.run_id,document_id:zd});
 assert.deepEqual([zt.lines,zf.review.problems],[4,[]],'the blank VAT cells come back as the same lines');
 const commit=rate=>as('ASSISTANT',a=>workbookAction(tx,a,{action:'workbook_commit',document_id:zd,sheet_name:rate,upload_format:'PCL-PURCHASES-1',header_row:1,vat_category:rate,period_start:'2026-12-01',period_end:'2026-12-31',confirmed_client_id:C4},storage));
 assert.deepEqual([(await commit('16%')).new_count,(await commit('8%')).new_count],[3,1]);
 assert.deepEqual((await force(`select distinct normalized->>'vat_basis' b from erp_private.workbook_rows where client_id=$1 and row_key<>'O-9'`,C4)).map(x=>x.b),['Calculated from net and template VAT category'],'the VAT stays marked as calculated');
 r=await check4(zip);assert.deepEqual([r.coverage.counts.EXISTING,r.coverage.to_import.lines],[4,0],'the same ZIP adds nothing the second time');
 const sales=p=>as('ASSISTANT',a=>periodImportAction(tx,a,{project_id:P4,kind:'Sales',source_type:'ETIMS',document_id:zip,starts_on:'2026-12-01',ends_on:'2026-12-31',credit_basis:'After credit notes',...p},storage));
 const sp=await sales({action:'period_import_preview'});assert.deepEqual([sp.payload.issues,sp.payload.source_control.net,sp.payload.source_control.difference,sp.payload.vat_calculated,sp.payload.self_supply.net],[[],1690.1,0,true,40]);
 await assert.rejects(()=>sales({action:'period_import_preview',document_id:stranger}),/is for KRA PIN/);
 await sales({action:'period_import_save',preview_hash:sp.source_hash,confirmed_client_id:C4,replaces_ids:[]});assert.deepEqual((await check4(zip)).archive.sales_recorded,['Draft']);
 // The ZIP: first what is left to add, then the question to delete it, then only a note. Nobody else deletes it, and nobody reads it back.
 r=await check4(zip);assert.deepEqual([zip0.archive.zip.purchases_left,zip0.archive.zip.all_in,r.archive.zip.purchases_left,r.archive.zip.all_in,r.archive.zip.deleted_at],[4,false,0,true,null]);
 assert.equal(new Date(r.archive.zip.delete_at)-new Date((await force('select uploaded_at from erp_private.itax_zip_holds where document_id=$1',zip))[0].uploaded_at),12*36e5);
 await assert.rejects(()=>as('ASSISTANT',()=>tx`select content from erp_private.itax_zip_holds`),/permission denied/);
 const drop=(role,d=zip)=>as(role,()=>itaxZipAction(tx,{action:'itax_zip_delete',document_id:d}));await assert.rejects(()=>drop('INTERN'),/unavailable/);
 assert.ok((await drop('ASSISTANT')).zip.deleted_by_name);assert.ok((await drop('ASSISTANT')).zip.deleted_at,'pressing twice changes nothing');
 const zipLate=await pick({'SEC_G_WITH_VAT_PIN1.CSV':null},'late.zip'),zipHeld=()=>force('select content is null gone,deleted_by from erp_private.itax_zip_holds where document_id=$1',zipLate);
 await force('select erp_private.itax_zip_expire()');assert.equal((await zipHeld())[0].gone,false);
 await force(`update erp_private.itax_zip_holds set uploaded_at=uploaded_at-interval '12 hours',delete_at=delete_at-interval '12 hours' where document_id=$1`,zipLate);
 await force('select erp_private.itax_zip_expire()');assert.deepEqual((await zipHeld())[0],{gone:true,deleted_by:null});assert.equal((await check4(zipLate)).archive.lines,undefined,'the workbook still reads after the ZIP is gone');
 // Its KRA files are kept for the VAT reconciliation in one go: the parts of section B are one version, not three that replace each other.
 const keep=(d,month='2026-12',role='ASSISTANT')=>as(role,a=>kraCsvAction(tx,a,{action:'kra_csv_archive',project_id:P4,document_id:d,month},storage));
 await assert.rejects(()=>keep(stranger),/is for KRA PIN/);await assert.rejects(()=>keep(zip,'2026-11'),/is for 2026-12, not for 2026-11/);await assert.rejects(()=>keep(zip,'2026-12','INTERN'));
 let kz=await keep(zip);assert.deepEqual(kz.kept.map(x=>[x.section,x.version,x.files,x.line_count,x.totals.net]),[['B',1,3,6,1690.1],['F',1,1,3,1770],['G',1,1,1,100]]);
 assert.deepEqual([(await keep(zip)).kept,(await keep(zip)).same],[[],['B','F','G']],'the same file is kept once');
 const view=()=>as('ASSISTANT',()=>reconcile(tx,{client_id:C4,kra_pin:OWN},2026));
 assert.equal((await view()).months.at(-1).sections.find(s=>s.section==='B').lines,6);
 // A later download without the group of sales that have no PIN: those sales are still there.
 kz=await keep(await pick({'SEC_B_WITHOUT_PIN_AND_NON-VAT_PIN1.CSV':null,'SEC_B_WITH_VAT_PIN1.CSV':[sale('P000000002B','001','02/12/2026','1000.00'),sale('P000000003C','002','03/12/2026','500.10'),sale('P000000003C','007','20/12/2026','60.00')]},'later_VAT.zip'));
 assert.deepEqual(kz.kept.map(x=>[x.section,x.version,x.missing_parts]),[['B',2,['No PIN, or not registered for VAT']]]);assert.deepEqual(kz.same,['F','G']);
});
