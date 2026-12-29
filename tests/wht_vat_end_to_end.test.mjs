import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {whtVatAction,whtVatUpload}=await import('../supabase/functions/staff-workspace-v12/wht-vat-actions.ts'),{creditAction}=await import('../supabase/functions/staff-workspace-v12/credit-actions.ts'),{kraCsvAction}=await import('../supabase/functions/staff-workspace-v12/kra-csv-actions.ts');
const ExcelJS=require('exceljs'),{ledgerAction}=await import('../supabase/functions/staff-workspace-v12/ledger-actions.ts'),{taxPaymentAction}=await import('../supabase/functions/staff-workspace-v12/tax-payment-actions.ts');
const {TEMPLATE_HEADS,TEMPLATE_SHEET}=await import('../supabase/functions/staff-workspace-v12/wht-vat-rules.mjs');
import {mapAllAccounts,readyForLedger,checkJournal} from './helpers/client-mappings.mjs';
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),F2=id(),C=id(),P=id(),P2=id(),D=id(),B=id(),T=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const act=(role,p)=>as(role,a=>whtVatAction(tx,a,p)),cred=(role,p)=>as(role,a=>creditAction(tx,a,p)),csv=(role,p)=>as(role,a=>kraCsvAction(tx,a,p));
test("withholding VAT: certificate lines, the claim gate and the agent schedule",async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'V3QA','Fictional V3 firm'),(${F2},'V3OTHER','Fictional other firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional V3 client',${actors.ASSISTANT.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F}),(${C},${F2})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional V3 project','TAX-COMP',${actors.MANAGER.staff_id}),(${P2},${C},${F2},'Fictional hidden project','TAX-COMP',null)`;
 for(const role of Object.keys(actors)){await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;}
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P},${actors.ASSISTANT.staff_id},'Fictional document task')`;
 await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D},${C},${F},${P},${T},'Working Papers','Fictional.xlsx',${'qa/'+D},100,${'a'.repeat(64)},'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',${actors.ASSISTANT.staff_id})`;
 await tx`insert into erp_private.accounting_policies(client_id,inventory_method,notes,configured_by) values(${C},'Periodic','Fictional periodic policy',${actors.MANAGER.staff_id})`;
 await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional verified incorporation',year_end_month=12,year_end_day=31 where client_id=${C}`;
 // The client KYC, letter and opening gates have their own tests; here only the eligibility trigger is under test.
 for(const g of ['projects_guard','entity_activation','b_client_lifecycle_project_guard'])await db.exec(`alter table erp_private.projects disable trigger ${g}`);await db.exec('alter table erp_private.ledger_journals disable trigger zz_ledger_year_opening_guard');
 const iso=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
 const M=actors.MANAGER.staff_id,AS=actors.ASSISTANT.staff_id;
 await tx`update erp_private.clients set kra_pin='P051234567Z' where client_id=${C}`;
 const rowB=(pin,date,inv,net,vat)=>[pin,'Fictional customer','CU1',date,inv,'Goods',net,vat,'',''].join(',');
 const up=(file,text,month='2026-10')=>csv('ASSISTANT',{action:'kra_csv_upload',project_id:P,month,file_name:file,csv_text:text});

 // ---- Supplier side: the certificate lines and the claim gate
 const credit=(await cred('ASSISTANT',{action:'tax_credit_add',project_id:P,credit_type:'WHT_VAT',period_start:'2026-10-01',period_end:'2026-10-31',source_reference:'WHT-CERT-0001',erp_amount:480})).credit_id;
 await up('PIN_SEC_B_WITH_VAT_PIN1.CSV',rowB('P051234567Z','03/10/2026','000123','1000.00','160.00')+'\n');
 const line=(o={})=>act('ASSISTANT',{action:'whtvat_certificate_line',project_id:P,credit_id:credit,withholder_pin:'P000111222K',withholder_name:'Fictional Customer Ltd',certificate_no:'C-77',certificate_date:'2026-10-20',invoice_no:'000123',invoice_date:'2026-10-03',invoice_net:1000,vat_withheld:200,...o});
 await assert.rejects(()=>line({withholder_pin:'bad'}),/KRA format/);
 await assert.rejects(()=>line({withholder_pin:'P051234567Z'}),/cannot be the taxpayer/);
 await assert.rejects(()=>line({certificate_date:'2026-10-01'}),/cannot be dated before the invoice/);
 await assert.rejects(()=>line({vat_withheld:0}),/above zero/);
 await assert.rejects(()=>as('INTERN',a=>whtVatAction(tx,a,{action:'whtvat_certificate_line',project_id:P,credit_id:credit})),/staff preparers/);
 const l1=await line();assert.equal(l1.linked_total,200);
 await assert.rejects(()=>line(),/already linked/);
 await assert.rejects(()=>line({invoice_no:'000555',vat_withheld:300}),/more than the credit/);
 let rd=await act('ASSISTANT',{action:'whtvat_read',project_id:P,month:'2026-10'});
 let cs=rd.credits.find(c=>c.credit_id===credit).state;
 assert.equal(cs.complete,false);assert.equal(cs.difference,280);assert.match(cs.problems[0],/differs from the credit/);assert.equal(cs.csv_checked,true);assert.deepEqual(cs.not_in_sales_csv,[]);
 const l2=await line({invoice_no:'000999',invoice_date:'2026-10-09',invoice_net:1400,vat_withheld:280});assert.equal(l2.linked_total,480);
 rd=await act('ASSISTANT',{action:'whtvat_read',project_id:P,month:'2026-10'});cs=rd.credits.find(c=>c.credit_id===credit).state;
 assert.equal(cs.complete,true);assert.deepEqual(cs.not_in_sales_csv,['000999'],'an invoice that is not in the retained sales CSV is shown, not blocked');
 assert.equal(rd.credits[0].lines[0].invoice_no,'000123','invoice numbers stay text with their leading zeros');
 // The claim gate: iTax agrees, the lines are complete, then it can be claimed; changing the lines while claimed is refused.
 const rev=async x=>(await cred('MANAGER',{action:'tax_credit_list',project_id:P})).credits.find(c=>c.credit_id===x).revision;
 const CASE=id();await tx`insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,prepared_by) values(${CASE},${P},'VAT','2026-10-01','2026-10-31',${AS})`;
 await cred('MANAGER',{action:'tax_credit_itax',credit_id:credit,revision:await rev(credit),itax_amount:480});
 const credit2=(await cred('ASSISTANT',{action:'tax_credit_add',project_id:P,credit_type:'WHT_VAT',period_start:'2026-10-01',period_end:'2026-10-31',source_reference:'WHT-CERT-0002',erp_amount:50})).credit_id;
 await cred('MANAGER',{action:'tax_credit_itax',credit_id:credit2,revision:await rev(credit2),itax_amount:50});

 await assert.rejects(async()=>cred('ASSISTANT',{action:'tax_credit_claim',credit_id:credit2,revision:await rev(credit2),case_id:CASE}),/No sales invoices are linked/);
 await cred('ASSISTANT',{action:'tax_credit_claim',credit_id:credit,revision:await rev(credit),case_id:CASE});
 await assert.rejects(()=>line({invoice_no:'000777',vat_withheld:1}),/Release the credit/);
 await assert.rejects(()=>tx`update erp_private.wht_vat_certificate_lines set vat_withheld=1`,/never edited/);
 await assert.rejects(()=>tx`delete from erp_private.wht_vat_certificate_lines`,/./);
 await cred('ASSISTANT',{action:'tax_credit_release',credit_id:credit,revision:await rev(credit)});

 // ---- Agent side: the KRA template is uploaded, each line finds its purchase and the purchase keeps its codes
 await db.exec('update erp_private.services set needs_opening_tb=false');await mapAllAccounts(tx,as,C);await readyForLedger(tx,C);
 await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${B},${P},${D},'Purchases',1,'Purchases','2026-10-01','2026-10-31','{}',9,9,0,0,${AS})`;
 let n=1;const buy=async(invoice,pin,amount,o={})=>{n++;const {vat=amount*0.16,cat='16%',date='2026-10-06',codes=['STOCK','50000',1],typed=codes||[],batch=B,...more}=o;
  return (await tx`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized,route,category_code,account_code,asset_details,first_use_status,first_use_date) values(${batch},${P},${C},'Purchases',${n},${'W-'+n},'{}',${tx.json({date,amount,vat,invoice,party:'Fictional Supplier '+(pin||'without PIN'),party_pin:pin,description:'Goods',vat_category:cat,document_type:'Invoice',routing_code:typed[0]||'',tb_code:typed[1]||'',...more})},${codes?codes[2]:null},${codes?codes[0]:null},${codes?codes[1]:null},${codes?.[2]===3?'Fictional pickup':null},${codes?.[2]===3?'In use':null},${codes?.[2]===3?date:null}) returning row_id`)[0].row_id;};
 const S1='P000000001A',S2='P000000002B',S3='P000000003C',S4='P000000004D';
 const stock=await buy('0001',S1,100000),fee=await buy('INV/77',S2,333.33,{codes:['EXP07','63060',2]}),feeZero=await buy('INV/77',S2,500,{codes:['EXP07','63060',2],cat:'0%',vat:0}),car=await buy('CAR-1',S1,40000,{codes:['PPE25V','15004',3]});
 const bare=await buy('0005',S1,1000,{codes:null}),clash=await buy('0006',S1,2000,{codes:null,typed:['STOCK','63060']});
 await buy('Z-1',S3,500,{cat:'0%',vat:0});const nopin=await buy('N-1','',700),twin1=await buy('T-1',S4,900),twin2=await buy('T-1',S4,800,{date:'2026-10-09'});
 await buy('CN-1',S1,-10000,{vat:-1600,document_type:'Credit note',original_invoice:'CAR-1'});
 const before=await tx`select row_id,route,category_code,account_code,normalized,review_details,revision from erp_private.workbook_rows order by source_row`;
 const upload=async(role,lines,mode='load',{heads=TEMPLATE_HEADS,sheet=TEMPLATE_SHEET}={})=>{const book=new ExcelJS.Workbook();book.addWorksheet('Cover').addRow(['x']);const page=book.addWorksheet(sheet);page.addRow(heads);for(const x of lines)page.addRow(x);const bytes=new Uint8Array(await book.xlsx.writeBuffer());const f=new FormData();f.set('file',new File([bytes],'KRA WHVAT November.xlsx'));f.set('mode',mode);f.set('project_id',P);return as(role,a=>whtVatUpload(tx,a,f));};
 const L=(pin,inv,date,net,paid,rate='',held='')=>[pin,'Name in the file',inv,date,net,paid,rate,held];
 const read=(month='2026-11',role='ASSISTANT')=>act(role,{action:'whtvat_read',project_id:P,month});
 // Not an agent: nothing is withheld. No approved rate: no line.
 rd=await read();assert.match(rd.setup.find(x=>x.key==='agent').text,/not recorded as an appointed withholding VAT agent/);assert.match(rd.rate.error,/no approved withholding VAT rate/);
 await assert.rejects(()=>upload('ASSISTANT',[L(S1,'1','06/10/2026',100000,'05/11/2026')]),/not recorded as an appointed withholding VAT agent/);
 const profile=(await tx`insert into erp_private.client_tax_profiles(client_id,entity_type,residency,regime,obligations,effective_from,effective_to,notes,status,created_by,verified_by,verified_at) values(${C},'Company','Resident','Standard',${tx.array(['PAYE'])}::text[],'2026-01-01','2027-12-31','Fictional profile, not VAT registered','Verified',${M},${actors.PARTNER.staff_id},now()) returning profile_id`)[0].profile_id;
 await tx`insert into erp_private.client_tax_obligations(client_id,profile_id,obligation_code,effective_from,effective_to,registered,applicable,client_status,handling_firm_ids) values(${C},${profile},'Withholding VAT agent','2026-11-01','2027-12-31','YES','YES','ACTIVE',${'{'+F+'}'}::uuid[])`;
 await assert.rejects(()=>upload('ASSISTANT',[L(S1,'1','06/10/2026',100000,'30/10/2026')]),/agent on 2026-10-30/,'the appointment counts from its own date');
 await assert.rejects(()=>upload('ASSISTANT',[L(S1,'1','06/10/2026',100000,'05/11/2026')]),/no approved withholding VAT rate covering 2026-11-05/);
 const rule=(from,to,rate)=>tx`insert into erp_private.tax_rates(rate_key,tax_type,label,effective_from,effective_to,parameters,source_url,source_note,created_by,status,approved_by,approved_at) values('KE_WH_VAT','VAT','Withholding VAT by appointed agent',${from},${to},${tx.json({rate})},'https://www.kra.go.ke/','Rate as the approved live rule.',${M},'Approved',${actors.PARTNER.staff_id},now())`;
 await rule('2026-01-01','2026-12-31',2);
 // 21030 follows the appointment, not VAT registration.
 const tags=await as('MANAGER',()=>tx`select tag,status from erp_private.client_statutory_status(${C}::uuid,'2026-11-30')`);assert.equal(tags.find(x=>x.tag==='WHTVAT').status,'yes');assert.equal(tags.find(x=>x.tag==='VAT').status,'no');
 // A wrong cell stops the whole file.
 const wrong=await upload('ASSISTANT',[L('bad','1','06/10/2026',100000,'05/11/2026'),L(S1,'1','31/02/2026',0,'05/11/2099')]);assert.equal(wrong.status,'VALIDATION_FAILED');assert.deepEqual(wrong.errors.map(e=>[e.row,e.column]),[[2,'PIN of Withholdee'],[3,'Invoice Amount'],[3,'Invoice Date'],[3,'Payment Date']]);
 await assert.rejects(()=>upload('INTERN',[]),/staff preparers/);
 await assert.rejects(()=>upload('ASSISTANT',[],'load',{heads:['A','B']}),/heading row/);
 const lines=[L(S1,'1',new Date('2026-10-06'),60000,'05/11/2026',2,1200),L(S1,'0001','06/10/2026',40000,'20/11/2026'),L(S2,'inv 77','06/10/2026',333.33,'06/11/2026',0.02,7),L(S1,'CAR-1','06/10/2026',30000,'06/11/2026'),L(S1,'0005','06/10/2026',1000,'06/11/2026'),L(S1,'0006','06/10/2026',2000,'06/11/2026'),
  L(S3,'Z-1','06/10/2026',500,'06/11/2026'),L(S3,'GONE-9','07/10/2026',5000,'07/11/2026'),L(S3,'N-1','06/10/2026',700,'06/11/2026'),L(S4,'T-1','08/10/2026',800,'09/11/2026'),L(S1,'0001','06/10/2026',10,'21/11/2026'),L(S1,'CAR-1','06/10/2026',30000,'06/11/2026'),['Total Withholding VAT Amount (Ksh) (A)','','','','','','',9999]];
 const pre=await upload('ASSISTANT',lines,'preview');assert.equal(pre.status,'PREVIEW',JSON.stringify(pre.errors));assert.equal((await tx`select count(*)::int n from erp_private.wht_vat_uploads`)[0].n,0,'a preview saves nothing');
 const done=await upload('ASSISTANT',lines);assert.deepEqual(done.counts,pre.counts);assert.deepEqual(done.counts,{lines:12,recorded:6,held:1,exceptions:4,duplicates:1,codes_open:2});
 const of=(r,row)=>r.lines.find(x=>x.source_row===row);
 assert.deepEqual([2,4,5].map(r=>of(done,r).codes.map(c=>[c.state,c.routing_code,c.tb_code])),[[['Inherited','STOCK','50000']],[['Inherited','EXP07','63060'],['Inherited','EXP07','63060']],[['Inherited','PPE25V','15004']]],'the codes are the ones of the purchase');
 assert.equal(of(done,6).code_state,'Missing');assert.equal(of(done,7).code_state,'Conflict');
 assert.deepEqual([8,9,10,11,12].map(r=>of(done,r).state),['Exception','Held','Exception','Exception','Exception']);
 assert.match(of(done,8).reason,/carries no VAT/);assert.match(of(done,9).reason,/No purchase with this supplier PIN/);assert.match(of(done,10).reason,/no supplier PIN/);assert.match(of(done,11).reason,/More than one purchase/);assert.match(of(done,12).reason,/100000\.00 is recorded already/,'part payments never pass the invoice');
 assert.deepEqual(await tx`select row_id,route,category_code,account_code,normalized,review_details,revision from erp_private.workbook_rows order by source_row`,before,'the upload changes no purchase and no code');
 assert.equal((await tx`select count(*)::int n from erp_private.ledger_journals`)[0].n,0,'the upload posts nothing');
 // The same file again adds nothing.
 const again=await upload('ASSISTANT',lines);assert.equal(again.counts.duplicates,12);assert.equal(again.saved,false);
 rd=await read();assert.equal(rd.schedule_totals.active,6);assert.deepEqual([rd.schedule_totals.whole,rd.schedule_totals.exact],[2000+7+600+20+40,2666.67]);assert.equal(rd.waiting.length,5);assert.equal(rd.schedule.find(l=>l.invoice_no==='0001').supplier_name,'Fictional Supplier '+S1,'supplier and number come from the purchase');
 assert.equal(rd.schedule.find(l=>l.invoice_no==='0001').pay_by,'2026-11-12');
 // The month's exceptions carry the open lines.
 assert.deepEqual((await tx`select kind,count(*)::int n from erp_private.work_reviews_now(${P}::uuid,'2026-11-01','2026-11-30') where source_key like 'whtvat:%' group by 1 order by 1`),[{kind:'Withholding VAT line to settle',n:4},{kind:'Withholding VAT without its purchase',n:1}]);
 // The purchase arrives: the held line is matched by itself. A replaced code problem is settled on the purchase, never here.
 await buy('GONE-9',S3,5000,{date:'2026-10-07'});const chk=await act('ASSISTANT',{action:'whtvat_recheck',project_id:P});assert.deepEqual([chk.checked,chk.recorded],[5,1]);
 // A chosen purchase is confirmed by a different Manager or Partner.
 rd=await read();const w=inv=>rd.waiting.find(x=>x.invoice_no===inv);assert.deepEqual(w('N-1').choices.map(c=>c.row_ids),[[nopin]]);assert.equal(w('T-1').choices.length,2);assert.deepEqual(w('Z-1').choices,[]);
 const choose=(role,line,row_ids)=>act(role,{action:'whtvat_choose',project_id:P,line_id:line.line_id,row_ids,reason:'Seen on the paper invoice, fictional.'});
 await assert.rejects(()=>choose('ASSISTANT',w('Z-1'),[stock]),/needs a correction/);await assert.rejects(()=>choose('ASSISTANT',w('N-1'),[stock]),/Choose a purchase of this supplier/);
 await choose('MANAGER',w('N-1'),[nopin]);await choose('ASSISTANT',w('T-1'),[twin2]);
 const decide=(role,line,o={})=>act(role,{action:'whtvat_confirm',project_id:P,line_id:line.line_id,decision:'confirm',...o});
 await assert.rejects(()=>decide('MANAGER',w('N-1')),/other than the person who chose/);await assert.rejects(()=>decide('SUPERVISOR',w('N-1')),/Manager or Partner/);
 await assert.rejects(()=>as('ASSISTANT',()=>tx`update erp_private.wht_vat_upload_lines set state='Exception' where line_id=${w('N-1').line_id}`),/Manager or Partner other than/,'the database holds the same rule');
 await decide('PARTNER',w('N-1'),{decision:'return',note:'This is another supplier, fictional.'});await decide('MANAGER',w('T-1'));
 rd=await read();assert.match(w('N-1').returned_note,/another supplier/);assert.equal(rd.schedule.find(l=>l.invoice_no==='T-1').invoice_date,'2026-10-09');
 await act('ASSISTANT',{action:'whtvat_withdraw',project_id:P,line_id:w('Z-1').line_id,reason:'Zero-rated, nothing was withheld.'});
 // One payment typed in goes the same way.
 const add=o=>act('ASSISTANT',{action:'whtvat_agent_add',project_id:P,supplier_pin:S4,invoice_no:'T-1',invoice_date:'2026-10-06',invoice_net:450,payment_date:'2026-12-02',evidence_reference:'Bank advice, fictional',...o});
 assert.equal((await add({})).state,'Recorded');await assert.rejects(()=>add({}),/recorded already/);assert.equal((await add({invoice_no:'UNKNOWN'})).state,'Held');await assert.rejects(()=>add({supplier_pin:'P051234567Z'}),/own PIN/);
 // The database refuses what the screen would: a line without its purchase, and more than the invoice.
 const rateId=(await tx`select rate_id from erp_private.tax_rates where rate_key='KE_WH_VAT'`)[0].rate_id;
 const raw=(net,rows,basis='Matched purchase')=>as('ASSISTANT',a=>tx`insert into erp_private.wht_vat_agent_lines(client_id,project_id,period_month,supplier_pin,supplier_name,invoice_no,invoice_date,invoice_net,payment_date,rate_id,rate,vat_withheld,vat_basis,purchase_row_ids,evidence_reference,prepared_by) values(${C},${P},'2026-12-01',${S4},'Fictional','X','2026-10-06',${net},'2026-12-04',${rateId},2,1,${basis},${rows},'evidence',${a.staff_id})`);
 await assert.rejects(()=>raw(10,null,'Invoice sighted'),/recorded from the original purchase/);await assert.rejects(()=>raw(451,`{${twin1}}`),/would pass its taxable amount of 900/);await assert.rejects(()=>raw(10,`{${id()}}`),/current purchase of this client/);

 // ---- The month's journal: 20000 to 21030 once, reviewed by someone else, purchase untouched
 const YEAR=(await tx`insert into erp_private.ledger_periods(project_id,client_id,handling_firm_id,starts_on,ends_on,entity_type,entity_evidence,created_by) values(${P},${C},${F},'2026-01-01','2026-12-31','Limited company','Fictional verified incorporation',${M}) returning period_id`)[0].period_id;
 const j1=await act('ASSISTANT',{action:'whtvat_journal',project_id:P,month:'2026-11'}),owed=2000+7+600+20+40+100+16;assert.deepEqual([j1.reference,j1.amount,j1.lines],['WHTVAT-2026-11',owed,8]);
 const net=async jid=>(await tx`select account_code,sum(debit)::float8 d,sum(credit)::float8 c from erp_private.ledger_lines where journal_id=${jid} and debit+credit>0 group by 1 order by 1`).map(x=>[x.account_code,x.d,x.c]);
 assert.deepEqual(await net(j1.journal_id),[['20000',owed,0],['21030',0,owed]],'no purchase and no input VAT is posted again');
 assert.equal((await tx`select source_reference from erp_private.ledger_lines where journal_id=${j1.journal_id} and line_no=1`)[0].source_reference,stock,'the supplier ledger finds the supplier through the purchase');
 // A voided line makes the draft stale: it cannot be submitted until it is drafted again.
 rd=await read();const bad=rd.schedule.find(l=>l.invoice_no==='CAR-1');const v=await act('ASSISTANT',{action:'whtvat_agent_void',project_id:P,line_id:bad.line_id,reason:'Paid on a later date, fictional.'});assert.equal(v.draft,'WHTVAT-2026-11');
 const jrev=async()=>(await tx`select revision from erp_private.ledger_journals where journal_id=${j1.journal_id}`)[0].revision,led=async(role,action,o={})=>as(role,a=>ledgerAction(tx,a,{action,project_id:P,period_id:YEAR,journal_id:j1.journal_id,...o},{}));
 const submit=async role=>led(role,'ledger_journal_submit',{revision:Number(await jrev())});
 await assert.rejects(()=>submit('ASSISTANT'),/lines changed after this journal was drafted/);
 const j2=await act('ASSISTANT',{action:'whtvat_journal',project_id:P,month:'2026-11'});assert.deepEqual([j2.journal_id,j2.refreshed,j2.amount],[j1.journal_id,true,owed-600]);assert.deepEqual(await net(j1.journal_id),[['20000',owed-600,0],['21030',0,owed-600]]);
 await submit('ASSISTANT');
 await assert.rejects(()=>act('ASSISTANT',{action:'whtvat_agent_void',project_id:P,line_id:rd.schedule.find(l=>l.invoice_no==='0001').line_id,reason:'Trying after submission.'}),/which is submitted/);
 await checkJournal(tx,j1.journal_id);await led('MANAGER','ledger_journal_review',{revision:Number(await jrev()),status:'Posted',review_note:'Agreed to the schedule, fictional.'});
 assert.equal((await tx`select status from erp_private.ledger_journals where journal_id=${j1.journal_id}`)[0].status,'Posted');
 await assert.rejects(()=>act('ASSISTANT',{action:'whtvat_journal',project_id:P,month:'2026-11'}),/in a journal already/);
 rd=await read();assert.deepEqual([rd.reconciliation.register,rd.reconciliation.ledger,rd.reconciliation.difference],[owed-600,owed-600,0]);

 // ---- Payments to KRA on 21030
 const BB=id(),bankDoc=id();await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${bankDoc},${C},${F},${P},${T},'Working Papers','Bank.xlsx',${'qa/'+bankDoc},100,${'c'.repeat(64)},'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',${AS})`;
 await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${BB},${P},${bankDoc},'Bank',1,'Bank','2026-11-01','2026-12-31','{}',2,2,0,0,${AS})`;
 await db.exec('alter table erp_private.workbook_rows disable trigger user');
 const pay=async(debit,date,code='21030')=>{n++;return (await tx`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized,route,category_code,account_code) values(${BB},${P},${C},'Bank',${n},${'BK-'+n},'{}',${tx.json({date,debit,credit:0,description:'KRA payment'})},null,null,${code}) returning row_id`)[0].row_id;};
 const kra=await pay(owed-600,'2026-11-27'),other=await pay(500,'2026-12-09'),vat=await pay(300,'2026-12-10','21020');await db.exec('alter table erp_private.workbook_rows enable trigger user');
 rd=await read();assert.equal(rd.exact_matches.length,1);assert.equal(rd.months.find(m=>m.month==='2026-11').balance,owed-600);
 assert.equal((await act('ASSISTANT',{action:'whtvat_remit_match',project_id:P})).linked,1);
 rd=await read();assert.equal(rd.months.find(m=>m.month==='2026-11').balance,0);assert.equal(rd.remittances[0].bank_row_id,kra);
 const link=(o)=>act('ASSISTANT',{action:'whtvat_remit_link',project_id:P,month:'2026-12',bank_row_id:other,...o});
 await assert.rejects(()=>link({bank_row_id:kra}),/not linked in full/);await assert.rejects(()=>link({bank_row_id:vat}),/mapped to 21030/);await assert.rejects(()=>link({amount:400}),/still to be paid/);
 const lk=await link({prn:'2026PRN1'});assert.ok(lk.link_id);
 await assert.rejects(()=>as('ASSISTANT',a=>tx`insert into erp_private.wht_vat_remittances(client_id,project_id,period_month,bank_row_id,amount,linked_by) values(${C},${P},'2026-11-01',${other},5,${a.staff_id})`),/still to be paid to KRA/);
 // The tax payments register shows them as linked, and they cannot be put on a VAT return.
 const reg=await as('MANAGER',a=>taxPaymentAction(tx,a,{action:'tax_payments_read',client_id:C,year:2026})),k1=reg.payments.find(x=>x.row_id===kra);assert.equal(k1.unlinked,0);assert.equal(k1.links[0].label,'Withholding VAT 2026-11');
 const paged=await as('MANAGER',a=>taxPaymentAction(tx,a,{action:'tax_payments_read',client_id:C,year:2026,bank_page:0,return_page:0}));assert.equal(paged.totals.unlinked,300+500-9);
 await assert.rejects(()=>as('ASSISTANT',a=>taxPaymentAction(tx,a,{action:'tax_payment_link',case_id:CASE,bank_row_id:other,amount:5})),/withholding VAT schedule/);
 await act('ASSISTANT',{action:'whtvat_remit_unlink',project_id:P,link_id:lk.link_id,reason:'Belongs to another month, fictional.'});
 await assert.rejects(()=>tx`update erp_private.wht_vat_remittances set amount=1`,/never changed/);

 // Reversing the journal frees its lines for a new one.
 await led('MANAGER','ledger_reverse',{journal_date:'2026-11-30',reference:'REV-WHTVAT',evidence:'Fictional reversal evidence',description:'Fictional reversal'});
 const back=(await tx`select journal_id from erp_private.ledger_journals where reversal_of=${j1.journal_id}`)[0].journal_id;await db.exec('alter table erp_private.ledger_journals disable trigger user');await tx`update erp_private.ledger_journals set status='Posted' where journal_id=${back}`;await db.exec('alter table erp_private.ledger_journals enable trigger user');
 const j3=await act('ASSISTANT',{action:'whtvat_journal',project_id:P,month:'2026-11'});assert.deepEqual([j3.reference,j3.amount],['WHTVAT-2026-11-2',owed-600]);

 // Nothing recorded is edited or deleted.
 await assert.rejects(()=>tx`update erp_private.wht_vat_agent_lines set invoice_net=1 where status='Active'`,/never edited/);await assert.rejects(()=>tx`delete from erp_private.wht_vat_agent_lines`,/./);
 await assert.rejects(()=>tx`update erp_private.wht_vat_upload_lines set invoice_net=1 where state='Held'`,/stays as it was in the file/);
 const ex=await act('ASSISTANT',{action:'whtvat_agent_export',project_id:P,month:'2026-11'});assert.match(ex.name,/^WHT_VAT_Schedule_2026-11_/);assert.equal(Buffer.from(ex.base64,'base64').subarray(0,2).toString(),'PK');
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where table_name='exports' and action='DOWNLOAD' and after_values->>'kind'='WHTVAT'`)[0].n,1);
 assert.equal(Buffer.from((await act('ASSISTANT',{action:'whtvat_template',project_id:P})).base64,'base64').subarray(0,2).toString(),'PK');

 // Isolation and structure.
 await assert.rejects(()=>act('INTERN',{action:'whtvat_read',project_id:P,month:'2026-11'}),/staff preparers/);
 for(const tbl of ['wht_vat_certificate_lines','wht_vat_agent_lines','wht_vat_uploads','wht_vat_upload_lines','wht_vat_remittances'])assert.deepEqual((await tx`select relrowsecurity,relforcerowsecurity from pg_class where oid=('erp_private.'||${tbl})::regclass`)[0],{relrowsecurity:true,relforcerowsecurity:true});
});
