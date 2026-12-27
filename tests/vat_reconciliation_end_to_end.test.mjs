// VAT reconciliation after filing, part 1: a recorded return is confirmed by a second person and never changed, KRA files are compared with it, and nothing is ready to
// claim until the time limit is approved. The whole database is built from the migrations. All data is fictional.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
globalThis.Deno??={env:{get:()=>''}};
const {vatReconAction}=await import('../supabase/functions/staff-workspace-v12/vat-recon-actions.ts'),{kraCsvAction}=await import('../supabase/functions/staff-workspace-v12/kra-csv-actions.ts');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),F2=id(),C=id(),P=id(),P2=id(),D=id(),B=id(),T=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const act=(role,p)=>as(role,a=>vatReconAction(tx,a,p)),nairobi=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
test('filed returns, later KRA files and the claim history are compared, with a second person confirming',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'V3QA','Fictional V3 firm'),(${F2},'V3OTHER','Fictional other firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN','ADMIN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional V3 client',${actors.ASSISTANT.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F}),(${C},${F2})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional V3 project','TAX-COMP',${actors.MANAGER.staff_id}),(${P2},${C},${F2},'Fictional hidden project','TAX-COMP',null)`;
 for(const role of Object.keys(actors).filter(r=>r!=='ADMIN')){await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;}
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P},${actors.ASSISTANT.staff_id},'Fictional document task')`;
 await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D},${C},${F},${P},${T},'Working Papers','Fictional.xlsx',${'qa/'+D},100,${'a'.repeat(64)},'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',${actors.ASSISTANT.staff_id})`;
 await tx`insert into erp_private.accounting_policies(client_id,inventory_method,notes,configured_by) values(${C},'Periodic','Fictional periodic policy',${actors.MANAGER.staff_id})`;
 await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${B},${P},${D},'Purchases',1,'Purchases','2026-07-01','2026-07-31','{}',205,205,0,0,${actors.ASSISTANT.staff_id})`;
 const IM=id();
 await db.exec('set session_replication_role=replica');
 await tx`insert into erp_private.period_imports(import_id,project_id,client_id,document_id,kind,source_type,coverage_mode,starts_on,ends_on,payload,source_hash,status,prepared_by) values(${IM},${P},${C},${D},'Sales','ETIMS','LEGACY','2026-10-01','2026-10-31',${tx.json({groups:[{month:'2026-10',vat_category:'16%',net:3000,vat:480},{month:'2026-10',vat_category:'8%',net:0,vat:0},{month:'2026-10',vat_category:'0%',net:0,vat:0},{month:'2026-10',vat_category:'Exempt',net:0,vat:0}]})},${'h'+IM},'Confirmed',${actors.ASSISTANT.staff_id})`;
 await db.exec('set session_replication_role=origin');
 await tx`update erp_private.clients set kra_pin='P099999999Z' where client_id=${C}`;
 // Months are counted back from today, so the test reads the same on any date.
 const today=nairobi(),back=n=>{const d=new Date(today.slice(0,7)+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-n);return d.toISOString().slice(0,7);};
 const M1=back(2),M2=back(1),year=Number(M1.slice(0,4)),ke=d=>d.split('-').reverse().join('/');
 const rowB=(inv,net,vat)=>['P051234567Z','Fictional customer','CU1',ke(M1+'-03'),inv,'Goods',net,vat,'',''].join(',');
 const sale=rowB('S1','1000.00','160.00')+'\n';
 const record=(role,o={})=>act(role,{action:'vat_return_record',client_id:C,project_id:P,month:M1,amendment_no:0,filed_on:M2+'-01',itax_reference:'KRA-FICTIONAL-1',output_vat:160,input_vat:0,files:[{file_name:'SEC_B.CSV',csv_text:sale}],...o});
 const decide=(role,return_id,decision,note)=>act(role,{action:'vat_return_decide',return_id,decision,note}),read=(o={})=>act('ASSISTANT',{action:'vat_recon_read',client_id:C,year,...o});

 // Before anything is on record the screen says so, and never that the client is clear.
 let r=await read();assert(r.months.every(m=>m.coverage==='No filed return on record'&&!m.covered));assert.equal(r.rule_approved,false);

 // Recording: who may, what is refused, and that the parts must add up.
 for(const role of ['INTERN','ADMIN'])await assert.rejects(()=>record(role),/staff with client access/);
 await assert.rejects(()=>record('ASSISTANT',{project_id:P2}),/open engagement|unavailable/);
 await assert.rejects(()=>record('ASSISTANT',{output_vat:200}),/Output VAT does not agree/);
 await assert.rejects(()=>record('ASSISTANT',{filed_on:M1+'-20'}),/after the month ended/);
 await assert.rejects(()=>record('ASSISTANT',{filed_on:'2099-01-01'}),/not in the future/);
 const first=await record('ASSISTANT');assert.equal(first.lines,1);
 await assert.rejects(()=>record('MANAGER'),/already on record/);
 assert.equal((await tx`select content_text from erp_private.vat_filed_files where return_id=${first.return_id}`)[0].content_text,sale,'the file is kept as it was given');
 r=await read({month:M1});assert.equal(r.months.find(m=>m.month===M1).coverage,'Return waits for confirmation');

 // A second person confirms; the record then never changes.
 await assert.rejects(()=>decide('ASSISTANT',first.return_id,'Confirmed'),/Supervisor, Manager or Partner/);
 await assert.rejects(()=>decide('MANAGER',first.return_id,'Rejected','short'),/at least 10/);
 assert.equal((await decide('SUPERVISOR',first.return_id,'Confirmed')).status,'Confirmed');
 await assert.rejects(()=>decide('MANAGER',first.return_id,'Confirmed'),/already decided/);
 await assert.rejects(()=>tx`update erp_private.vat_filed_returns set output_vat=1 where return_id=${first.return_id}`,/never edited/);
 await assert.rejects(()=>tx`update erp_private.vat_filed_lines set vat=1 where return_id=${first.return_id}`,/never edited/);
 await assert.rejects(()=>tx`delete from erp_private.vat_filed_lines where return_id=${first.return_id}`);
 await assert.rejects(()=>as('PARTNER',()=>tx`insert into erp_private.vat_filed_files values(${first.return_id},${C},'C','x','x',${'a'.repeat(64)})`),/permission denied/);
 const own=await record('MANAGER',{amendment_no:1,itax_reference:'KRA-FICTIONAL-2',filed_on:M2+'-02'});await assert.rejects(()=>decide('MANAGER',own.return_id,'Confirmed'),/different Supervisor/);
 assert.equal((await decide('PARTNER',own.return_id,'Rejected','Fictional wrong amendment')).status,'Rejected');
 const second=await act('ASSISTANT',{action:'vat_return_record',client_id:C,project_id:P,month:M2,filed_on:today,itax_reference:'KRA-FICTIONAL-3',output_vat:0,input_vat:0,files:[]});await decide('MANAGER',second.return_id,'Confirmed');

 // KRA later shows another sale and a purchase that was never claimed.
 const kra=(name,csv)=>as('ASSISTANT',a=>kraCsvAction(tx,a,{action:'kra_csv_upload',project_id:P,month:M1,file_name:name,csv_text:csv}));
 await kra('SEC_B.CSV',sale+rowB('S2','500.00','80.00')+'\n');
 await kra('SEC_F.CSV',['','P000000001A','Fictional supplier',ke(M1+'-04'),'P1','Goods','','1000.00','160.00','',''].join(',')+'\n');
 r=await read({month:M1});const s2=r.findings.find(f=>f.invoice==='S2');assert.equal(s2.rule,'S02');assert.equal(s2.output_vat,80);assert.equal(s2.outcome,'Amend the return');assert(!r.findings.some(f=>f.invoice==='S1'));
 assert.equal(r.findings.find(f=>f.invoice==='P1').rule,'P03','a purchase Nexus does not hold is not a claim');
 const month=r.months.find(m=>m.month===M1);assert.match(month.coverage,/^2 of 8 sections/);assert.equal(month.covered,false);
 const ROW=id();await tx`insert into erp_private.workbook_rows(row_id,batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized) values(${ROW},${B},${P},${C},'Purchases',7,'VR1','{}',${tx.json({date:M1+'-04',invoice:'P1',party:'Fictional supplier',party_pin:'P000000001A',amount:1000,vat:160,vat_category:'16%'})})`;
 await db.exec('set session_replication_role=replica');
 await tx`insert into erp_private.tax_row_reviews(row_id,project_id,source_revision,decision,deductible_percentage,reason,reviewed_by) select row_id,project_id,revision,'Eligible',100,'Fictional review',${actors.MANAGER.staff_id} from erp_private.workbook_rows where row_id=${ROW}`;
 await db.exec('set session_replication_role=origin');
 const p1=async()=>(await read({month:M1})).findings.find(f=>f.invoice==='P1');
 let f=await p1();assert.equal(f.rule,'P06');assert.equal(f.outcome,'On hold','the time limit is still a draft');
 const [limit]=await tx`select status,legal_review_status,parameters from erp_private.tax_rates where rate_key='KE_VAT_INPUT_LIMIT'`;assert.deepEqual(limit,{status:'Draft',legal_review_status:'Pending',parameters:{limit_months:6,checkpoint_months:6}});
 await db.exec('set session_replication_role=replica');await tx`update erp_private.tax_rates set status='Approved',approved_by=${actors.PARTNER.staff_id},approved_at=now(),effective_from='2020-01-01',effective_to='2099-12-31' where rate_key='KE_VAT_INPUT_LIMIT'`;await db.exec('set session_replication_role=origin');
 f=await p1();assert.equal(f.outcome,'Claim');assert.equal(f.available,160);assert.equal(f.target_month,back(0));

 // The same invoice claimed in a return filed through Nexus, in an engagement this person cannot open, is not offered again.
 const CASE=id();await db.exec('set session_replication_role=replica');
 await tx`update erp_private.vat_filed_returns set status='Withdrawn',withdrawn_by=${actors.MANAGER.staff_id},withdrawn_at=now(),withdrawn_reason='Fictional replacement' where return_id=${second.return_id}`;
 await tx`insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,status,prepared_by,reviewed_by,filing_date,result,review_snapshot) values(${CASE},${P2},'VAT',${M2+'-01'},(${M2+'-01'}::date+interval '1 month')::date-1,'Filed',${actors.ASSISTANT.staff_id},${actors.MANAGER.staff_id},${today},'{}',${tx.json({rows:[{dataset:'Purchases',decision:'Eligible',claimed_vat:160,applied_rate:{parameters:{rate:16}},normalized:{invoice:'P1',party_pin:'P000000001A',date:M1+'-04',amount:1000,vat:160,vat_category:'Unconfirmed'}},{dataset:'Sales',decision:'Confirmed',normalized:{vat_category:'16%',amount:300,vat:48}}]})})`;
 await tx`insert into erp_private.tax_filings(case_id,project_id,client_id,kind,starts_on,ends_on,prepared_by,filed_on,itax_reference,acknowledgement_status,recorded_by,legacy) values(${CASE},${P2},${C},'VAT',${M2+'-01'},(${M2+'-01'}::date+interval '1 month')::date-1,${actors.ASSISTANT.staff_id},${today},'KRA-NEXUS','ACKNOWLEDGEMENT_RECEIVED',${actors.MANAGER.staff_id},true)`;
 await db.exec('set session_replication_role=origin');
 assert.equal(await p1(),undefined);const nexus=await as('ASSISTANT',()=>tx`select * from erp_private.vat_nexus_returns(${C}::uuid,true)`);assert.equal(nexus.length,1);assert.equal(nexus[0].sales[0].net,300);assert.equal(nexus[0].purchases[0].category,'16%');
 assert.equal((await as('INTERN',()=>tx`select * from erp_private.vat_nexus_returns(${C}::uuid,true)`)).length,0);

 // The firm view counts, the download is logged, and a withdrawal needs a leader and a reason.
 assert.equal((await read()).partial,true);assert.equal((await act('PARTNER',{action:'vat_recon_firm'})).total,1);
 const firm=await act('ASSISTANT',{action:'vat_recon_firm'});assert.equal(firm.total,1);assert.equal(firm.rows[0].returns,2);assert.equal(firm.rows[0].confirmed,2);
 const csv=await act('ASSISTANT',{action:'vat_recon_export',client_id:C,year,month:M1});assert.match(csv.csv,/S2/);assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action='VAT_RECON_EXPORTED'`)[0].n,1);
 await assert.rejects(()=>decide('SUPERVISOR',first.return_id,'Withdrawn','Fictional reason to withdraw'),/Manager or Partner/);await assert.rejects(()=>decide('MANAGER',first.return_id,'Withdrawn','no'),/at least 10/);
 assert.equal((await decide('MANAGER',first.return_id,'Withdrawn','Fictional reason to withdraw')).status,'Withdrawn');assert.equal((await record('ASSISTANT')).lines,1,'a withdrawn return can be recorded again');
 assert.equal((await tx`select count(*)::int n from erp_private.vat_filed_returns where client_id=${C}`)[0].n,4,'every record is kept');
});
