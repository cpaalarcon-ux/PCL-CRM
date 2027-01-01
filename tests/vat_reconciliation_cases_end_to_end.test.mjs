// VAT reconciliation after filing, part 2: cases, two and three person approvals, one reservation for one invoice, amended returns with the credit carried on, reminders and the
// Excel pack. The whole database is built from the migrations. All data is fictional.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
globalThis.Deno??={env:{get:()=>''}};
const {vatReconAction}=await import('../supabase/functions/staff-workspace-v12/vat-recon-actions.ts'),{vatCaseAction}=await import('../supabase/functions/staff-workspace-v12/vat-case-actions.ts'),{kraCsvAction}=await import('../supabase/functions/staff-workspace-v12/kra-csv-actions.ts');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),F2=id(),C=id(),P=id(),P2=id(),D=id(),B=id(),T=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const act=(role,p)=>as(role,a=>vatCaseAction(tx,a,p).then(r=>r===undefined?vatReconAction(tx,a,p):r)),nairobi=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
test('cases go from a difference to a verified close, and no invoice is claimed twice',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'V3QA','Fictional V3 firm'),(${F2},'V3OTHER','Fictional other firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN','ADMIN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional V3 client',${actors.ASSISTANT.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F}),(${C},${F2})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional V3 project','TAX-COMP',${actors.MANAGER.staff_id}),(${P2},${C},${F2},'Fictional hidden project','TAX-COMP',null)`;
 for(const role of Object.keys(actors).filter(r=>r!=='ADMIN')){await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;}
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P},${actors.ASSISTANT.staff_id},'Fictional document task')`;
 await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D},${C},${F},${P},${T},'Working Papers','Fictional.xlsx',${'qa/'+D},100,${'a'.repeat(64)},'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',${actors.ASSISTANT.staff_id})`;
 await tx`insert into erp_private.accounting_policies(client_id,inventory_method,notes,configured_by) values(${C},'Periodic','Fictional periodic policy',${actors.MANAGER.staff_id})`;
 await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${B},${P},${D},'Purchases',1,'Purchases','2026-07-01','2026-07-31','{}',205,205,0,0,${actors.ASSISTANT.staff_id})`;
 await tx`update erp_private.clients set kra_pin='P099999999Z' where client_id=${C}`;
 const today=nairobi(),back=n=>{const d=new Date(today.slice(0,7)+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-n);return d.toISOString().slice(0,7);},ke=d=>d.split('-').reverse().join('/');
 const M1=back(3),M2=back(2),M3=back(1),year=Number(M1.slice(0,4)),PIN='P000000001A';
 await db.exec('set session_replication_role=replica');await tx`update erp_private.tax_rates set status='Approved',approved_by=${actors.PARTNER.staff_id},approved_at=now(),effective_from='2020-01-01',effective_to='2099-12-31' where rate_key='KE_VAT_INPUT_LIMIT'`;await db.exec('set session_replication_role=origin');
 const rowB=(inv,net,vat,m=M1)=>['P051234567Z','Fictional customer','CU1',ke(m+'-03'),inv,'Goods',net,vat,'',''].join(',')+'\n',rowF=(inv,net,vat,m=M1)=>['',PIN,'Fictional supplier',ke(m+'-04'),inv,'Goods','',net,vat,'',''].join(',')+'\n';
 const record=(month,filed_on,o)=>act('ASSISTANT',{action:'vat_return_record',client_id:C,project_id:P,month,amendment_no:0,filed_on,itax_reference:'KRA-'+month+(o.amendment_no||0),input_vat:0,vat_withheld:0,files:[],...o});
 const confirm=async r=>act('MANAGER',{action:'vat_return_decide',return_id:r.return_id,decision:'Confirmed',note:''}),sale=rowB('S1','1000.00','160.00');
 // The first month ends with a credit of 40 that the second month brings forward: 160 of sales less 200 brought forward.
 const r1=await record(M1,M2+'-01',{output_vat:160,credit_brought_forward:200,files:[{file_name:'SEC_B.CSV',csv_text:sale}]});await confirm(r1);
 await confirm(await record(M2,M3+'-01',{output_vat:32,credit_brought_forward:40,lumps:{B:{net:200,vat:32}}}));
 await confirm(await record(M3,today,{output_vat:0,credit_brought_forward:8}));
 const kra=(month,name,csv,reason)=>as('ASSISTANT',a=>kraCsvAction(tx,a,{action:'kra_csv_upload',project_id:P,month,file_name:name,csv_text:csv,supersede_reason:reason}));
 await kra(M1,'SEC_B.CSV',sale+rowB('S2','500.00','80.00')+rowB('S3','100.00','16.00'));await kra(M2,'SEC_B.CSV',rowB('L1','150.00','24.00',M2)+rowB('L2','100.00','16.00',M2));
 await kra(M1,'SEC_F.CSV',rowF('P1','1000.00','160.00')+rowF('P2','300.00','48.00'));
 for(const [n,inv,net,vat] of [[7,'P1',1000,160],[8,'P2',300,48]]){const ROW=id();await tx`insert into erp_private.workbook_rows(row_id,batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized) values(${ROW},${B},${P},${C},'Purchases',${n},${'VC'+n},'{}',${tx.json({date:M1+'-04',invoice:inv,party:'Fictional supplier',party_pin:PIN,amount:net,vat,vat_category:'16%'})})`;
  await db.exec('set session_replication_role=replica');await tx`insert into erp_private.tax_row_reviews(row_id,project_id,source_revision,decision,deductible_percentage,reason,reviewed_by) select row_id,project_id,revision,'Eligible',100,'Fictional review',${actors.MANAGER.staff_id} from erp_private.workbook_rows where row_id=${ROW}`;await db.exec('set session_replication_role=origin');}
 // The three months can lie in two years when the test runs in January to March.
 const sync=async(role='ASSISTANT')=>{const t={ok:true,opened:0,reopened:0,closed:0};for(const y of new Set([M1,M2,M3].map(m=>Number(m.slice(0,4))))){const d=await act(role,{action:'vat_case_sync',client_id:C,year:y});for(const k of ['opened','reopened','closed'])t[k]+=d[k];}return t;},read=(o={})=>act('ASSISTANT',{action:'vat_recon_read',client_id:C,year,...o}),second={year:Number(M2.slice(0,4)),month:M2};
 const caseOf=async inv=>(await tx`select * from erp_private.vat_recon_cases where finding->>'invoice'=${inv}`)[0],step=(role,inv,step,o={})=>caseOf(inv).then(c=>act(role,{action:'vat_case_save',case_id:c.case_id,step,...o})),decide=(role,inv,decision,note='',action='vat_case_decide')=>caseOf(inv).then(c=>act(role,{action,case_id:c.case_id,decision,note}));
 const proof=(inv,role='ASSISTANT')=>caseOf(inv).then(c=>act(role,{action:'vat_evidence_add',target:'case',id:c.case_id,kind:'Letter or email',reference:'Fictional letter kept in file 1'}));

 // Every difference becomes a case for the person in charge of the client. Doing it again changes nothing.
 assert.equal((await read()).behind,true);let s=await sync();assert(s.opened>=5);assert.deepEqual(await sync(),{ok:true,opened:0,reopened:0,closed:0});assert.equal((await read()).behind,false);
 for(const role of ['INTERN','ADMIN'])await assert.rejects(()=>sync(role),/staff with client access/);
 let c=await caseOf('S2');assert.equal(c.status,'Assigned');assert.equal(c.owner_staff_id,actors.ASSISTANT.staff_id);
 const told=await tx`select message from erp_private.notifications where event_key like 'vatrecon:urgent:%'`;assert(told.length>=1);assert(!told.some(n=>/[A-Z]\d{9}[A-Z]/.test(n.message)),'no PIN in a reminder');
 await assert.rejects(()=>as('PARTNER',()=>tx`update erp_private.vat_recon_cases set status='No action'`),/permission denied/);await assert.rejects(()=>as('PARTNER',()=>tx`select erp_private.vat_case_finish(${c.case_id}::uuid,null)`),/permission denied/);

 // A claim: proposed by one person, checked by another, then reserved. It is not ready to claim a second time.
 await assert.rejects(()=>step('ASSISTANT','P1','propose',{treatment:'Claim',note:'short'}),/at least 10/);
 await assert.rejects(()=>step('ASSISTANT','S2','propose',{treatment:'Claim',note:'Fictional reason here'}),/does not fit/);
 assert.equal((await step('ASSISTANT','P1','propose',{treatment:'Claim',note:'Fictional reason: invoice seen'})).status,'Ready for approval');
 await assert.rejects(()=>decide('ASSISTANT','P1','Approve'),/Supervisor, Manager or Partner/);
 assert.equal((await decide('SUPERVISOR','P1','Approve')).status,'Approved');await assert.rejects(()=>decide('MANAGER','P1','Approve'),/already decided|not ready|no longer fits/);
 let r=await read();assert.equal(r.totals.reserved,160);assert.equal(r.totals.available,48);assert.equal(r.findings.find(f=>f.invoice==='P1').reserved,160);
 // Own work is never self-approved, and a second reservation of the same invoice is refused by the database itself.
 await step('MANAGER','P2','propose',{treatment:'Claim',note:'Fictional reason: invoice seen'});await assert.rejects(()=>decide('MANAGER','P2','Approve'),/different person/);
 const p1=await caseOf('P1'),insert=()=>tx`insert into erp_private.vat_claim_reservations(client_id,case_id,invoice_key,amount,target_month,reserved_by) values(${C},${p1.case_id},${p1.finding.key},160,${back(0)+'-01'},${actors.PARTNER.staff_id})`;await assert.rejects(insert,/vat_claim_reservations_one/);
 // Two people approve the same case one after the other: the second finds it decided, and there is one reservation.
 assert.equal((await decide('SUPERVISOR','P2','Approve')).status,'Approved');await assert.rejects(()=>decide('PARTNER','P2','Approve'));assert.equal((await tx`select count(*)::int n from erp_private.vat_claim_reservations where status='Active'`)[0].n,2);
 // Released with a reason, it can be proposed again.
 await assert.rejects(()=>decide('SUPERVISOR','P2','Release','no'),/at least 10/);assert.equal((await decide('SUPERVISOR','P2','Release','Fictional reason to release')).status,'Reopened');assert.equal((await tx`select count(*)::int n from erp_private.vat_claim_reservations where status='Active'`)[0].n,1);

 // No action needs evidence, and leaving a missing sale as it is needs the tax agent, a third person.
 await assert.rejects(()=>step('ASSISTANT','S3','propose',{treatment:'No action',note:'Fictional reason: not our sale'}),/evidence first/);await proof('S3');
 assert.equal((await step('ASSISTANT','S3','propose',{treatment:'No action',note:'Fictional reason: not our sale'})).status,'Ready for approval');
 assert.equal((await decide('MANAGER','S3','Approve')).status,'Waiting for tax agent');await assert.rejects(()=>decide('SUPERVISOR','S3','Approve','','vat_case_approve'),/Partner|Tax Lead/);await assert.rejects(()=>decide('MANAGER','S3','Approve','','vat_case_approve'),/different person|Tax Lead/);
 assert.equal((await decide('PARTNER','S3','Return','Fictional: ask the client again','vat_case_approve')).status,'Under review');

 // Sales inside a lump sum: allowed with evidence, never for more than the lump sum itself (200).
 for(const inv of ['L1','L2']){await proof(inv);await step('ASSISTANT',inv,'propose',{treatment:'Declared in the lump sum',note:'Fictional reason: on the sales list'});}
 assert.equal((await decide('SUPERVISOR','L1','Approve')).status,'No action');await assert.rejects(()=>decide('SUPERVISOR','L2','Approve'),/more than the lump sum/);
 r=await read(second);assert(!r.findings.some(f=>f.invoice==='L1'));assert(r.closed_count>=1);assert((await read({...second,outcome:'Closed cases'})).findings.some(f=>f.invoice==='L1'));
 // KRA later shows another amount for the closed sale: the case reopens and its earlier decision stays readable.
 await kra(M2,'SEC_B.CSV',rowB('L1','160.00','25.60',M2)+rowB('L2','100.00','16.00',M2),'Fictional newer file');s=await sync();assert(s.reopened>=1);c=await caseOf('L1');assert.equal(c.status,'Reopened');assert.equal(c.treatment,null);
 assert((await tx`select details from erp_private.vat_recon_events where case_id=${c.case_id} and event='Reopened'`)[0].details.checked_by);await assert.rejects(()=>tx`update erp_private.vat_recon_events set note='x'`,/never edited/);await assert.rejects(()=>tx`delete from erp_private.vat_recon_evidence`);

 // An amended return for the first month: both missing sales, 96 of extra VAT, and the lost credit reaches the later months.
 const month=await read({month:M1}),ids=month.amendable.map(x=>x.case_id);assert.deepEqual(month.amendable.map(x=>x.invoice).sort(),['S2','S3']);
 const prepare=(role,o={})=>act(role,{action:'vat_amendment_prepare',client_id:C,project_id:P,month:M1,case_ids:ids,reason:'Fictional: two sales were left out',...o});
 const look=await prepare('ASSISTANT',{preview:true}),k=look.comparison;assert.equal(k.extra_vat,96);assert.deepEqual([k.before.carried_forward,k.after.carried_forward,k.after.payable],[40,0,56]);assert.equal(k.extra_payable,56);
 assert.deepEqual(k.later.map(l=>[l.month,l.after.brought_forward,l.extra_payable]),[[M2,0,32],[M3,0,0]]);
 const am=await prepare('ASSISTANT');await assert.rejects(()=>prepare('MANAGER'),/open cases|in progress/);
 const amend=(role,action,step,o={})=>act(role,{action,amendment_id:am.amendment_id,step,...o});
 await assert.rejects(()=>decide('SUPERVISOR','S2','Approve'),/amended return|no longer fits/);
 await assert.rejects(()=>amend('ASSISTANT','vat_amendment_decide','check'),/Supervisor, Manager or Partner/);await assert.rejects(()=>amend('PARTNER','vat_amendment_approve','agent',{client_authorization:'Fictional email of 1 May'}),/not ready/);
 assert.equal((await amend('MANAGER','vat_amendment_decide','check')).status,'Waiting for tax agent');await assert.rejects(()=>amend('PARTNER','vat_amendment_approve','agent'),/how the client agreed/);
 await assert.rejects(()=>amend('ASSISTANT','vat_amendment_save','submit',{on:today,reference:'KRA-A1'}),/tax agent approves/);
 assert.equal((await amend('PARTNER','vat_amendment_approve','agent',{client_authorization:'Fictional email of 1 May'})).status,'Approved');
 assert.equal((await amend('ASSISTANT','vat_amendment_save','submit',{on:today,reference:'KRA-A1'})).status,'Submitted');
 await assert.rejects(()=>amend('MANAGER','vat_amendment_decide','close'),/after KRA accepted|still leaves/);
 assert.equal((await amend('ASSISTANT','vat_amendment_save','outcome',{on:today,outcome:'Accepted',reference:'ASSESS-1'})).status,'Accepted');
 await assert.rejects(()=>amend('ASSISTANT','vat_amendment_save','payment',{payment_status:'Not due'}),/extra VAT to pay/);await amend('ASSISTANT','vat_amendment_save','payment',{payment_status:'Paid',reference:'PRN-1'});
 await assert.rejects(()=>amend('MANAGER','vat_amendment_decide','close'),/still leaves 2/);
 const r2=await record(M1,today,{amendment_no:1,output_vat:256,credit_brought_forward:200,files:[{file_name:'SEC_B.CSV',csv_text:sale+rowB('S2','500.00','80.00')+rowB('S3','100.00','16.00')}]});await confirm(r2);
 await act('ASSISTANT',{action:'vat_evidence_add',target:'return',id:r2.return_id,kind:'KRA acknowledgment',document_id:D});await assert.rejects(()=>act('ASSISTANT',{action:'vat_evidence_add',target:'return',id:r2.return_id,kind:'KRA acknowledgment',document_id:id()}),/document of this client/);
 assert.equal((await amend('MANAGER','vat_amendment_decide','close')).status,'Closed');assert.equal((await caseOf('S2')).status,'Verified closed');
 await assert.rejects(()=>tx`update erp_private.vat_amendments set status='Approved' where amendment_id=${am.amendment_id}`,/history/);

 // Reminders: one for each threshold, however often the check runs. The legal limit goes to Partners and Tax Leads.
 c=await caseOf('P2');const cp=c.checkpoint_on.toISOString().slice(0,10),before=(d,n)=>{const x=new Date(d+'T00:00:00Z');x.setUTCDate(x.getUTCDate()-n);return x.toISOString().slice(0,10);},scan=async d=>(await tx`select erp_private.vat_recon_scan(${d}::date) n`)[0].n;
 assert(await scan(before(cp,30))>0);assert.equal(await scan(before(cp,30)),0,'the same day sends nothing twice');assert(await scan(before(cp,7))>0);
 assert.deepEqual((await tx`select threshold from erp_private.vat_recon_alerts where case_id=${c.case_id} and kind='KRA six months' order by threshold`).map(x=>x.threshold),[7,30]);
 assert((await tx`select 1 from erp_private.notifications where recipient_id=${actors.PARTNER.staff_id} and message like '%legal claim limit%'`).length||await scan(before(c.limit_on.toISOString().slice(0,10),1))>0);
 await assert.rejects(()=>as('PARTNER',()=>tx`select erp_private.vat_recon_scan(null)`),/permission denied/);

 // The claim is on the next filed return: the reservation becomes a filed claim and the case closes by itself.
 const q=await act('SUPERVISOR',{action:'vat_case_queue',view:'approved'});assert.deepEqual((await act('SUPERVISOR',{action:'vat_case_queue',view:'Approved, not filed'})).rows,q.rows,'a page opened before an update sends the old name');await assert.rejects(()=>act('SUPERVISOR',{action:'vat_case_queue',view:'Something else'}),/valid option/);assert.equal(q.counts.approved,q.total);assert.equal((await act('SUPERVISOR',{action:'vat_case_queue',view:'approved',export:true})).file.rows,q.total);assert.deepEqual(q.rows.map(x=>x.invoice),['P1']);assert.equal((await act('MANAGER',{action:'vat_recon_firm'})).rows[0].open_cases>0,true);
 let pack=await act('MANAGER',{action:'vat_recon_pack',client_id:C,year});assert.equal(pack.stopped,0);
 const ExcelJS=require('exceljs'),open=async x=>{const b=new ExcelJS.Workbook();await b.xlsx.load(Buffer.from(x.base64,'base64'));return b;};let book=await open(pack);assert.match(book.getWorksheet('Claims').getRow(2).values.join('|'),/P1.*Reserved, not filed.*Passed again/);assert(book.getWorksheet('Case history').rowCount>10);assert.match(book.getWorksheet('Evidence').getSheetValues().join('|'),/Fictional\.xlsx/);
 await tx`update erp_private.vat_filed_returns set status='Withdrawn',withdrawn_by=${actors.MANAGER.staff_id},withdrawn_at=now(),withdrawn_reason='Fictional replacement' where period_month=${M3+'-01'}`;
 const filed=await act('ASSISTANT',{action:'vat_return_record',client_id:C,project_id:P,month:M3,amendment_no:0,filed_on:today,itax_reference:'KRA-LATER',output_vat:0,input_vat:160,credit_brought_forward:0,vat_withheld:0,files:[{file_name:'SEC_F.CSV',csv_text:rowF('P1','1000.00','160.00')}]}).catch(e=>e);
 if(filed instanceof Error)throw filed;await sync();assert.equal((await caseOf('P1')).status,'Approved','a return that waits for confirmation changes nothing');
 await confirm(filed);await sync();c=await caseOf('P1');assert.equal(c.status,'Verified closed');const [res]=await tx`select status,filed_month from erp_private.vat_claim_reservations where case_id=${c.case_id}`;assert.equal(res.status,'Filed');
 const full=await act('ASSISTANT',{action:'vat_case_read',case_id:c.case_id});assert(full.events.length>=4);assert.equal(full.can.work,false);
});
