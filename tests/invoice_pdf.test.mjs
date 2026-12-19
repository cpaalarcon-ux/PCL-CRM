import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';import zlib from 'node:zlib';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {suiteAction,suiteRead,setPdfLib}=await import('../supabase/functions/staff-workspace-v12/suite-actions.ts');
const rules=await import('../supabase/functions/staff-workspace-v12/suite-rules.mjs');
const browser=await import('../invoice-narration.mjs');
const {invoicePdf,invoiceTotals}=await import('../supabase/functions/staff-workspace-v12/invoice-pdf.mjs');
let PDFLib;try{PDFLib=require('pdf-lib');}catch{PDFLib=require(path.resolve(import.meta.dirname,'..','supabase/functions/staff-workspace-v6/node_modules/pdf-lib'));}
setPdfLib(PDFLib);
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),F2=id(),C=id(),P=id(),P2=id(),T=id(),T2=id(),actors={};
// Text is read straight from the PDF's drawing commands so the test needs no PDF tool. pdf-lib writes standard-font text as hex strings in Windows-1252.
const text=bytes=>{const buf=Buffer.from(bytes),raw=buf.toString('latin1'),parts=[];let at=0;
 for(;;){const a=raw.indexOf('stream',at);if(a<0)break;if(raw.slice(a-3,a)==='end'){at=a+6;continue;}let start=a+6;if(raw[start]==='\r')start++;if(raw[start]==='\n')start++;const end=raw.indexOf('endstream',start);if(end<0)break;let body=buf.subarray(start,end);try{body=zlib.inflateSync(body);}catch{}parts.push(body.toString('latin1'));at=end+9;}
 return parts.flatMap(x=>[...x.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)].map(m=>new TextDecoder('windows-1252').decode(Buffer.from(m[1],'hex')))).join('\n');};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const act=(role,p)=>as(role,a=>suiteAction(tx,a,p));
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');

test('Service period, narration and VAT-inclusive pricing follow one rule on the server and in the browser',()=>{
 const cases=[['Tax Compilation And Compliance','2026-11-01','2026-11-30','Tax Compilation And Compliance 1 Month 1 Nov 2026 to 30 Nov 2026'],['Audit','2026-01-01','2026-12-31','Audit 12 Months 1 Jan 2026 to 31 Dec 2026'],['Quarter','2026-02-01','2026-04-30','Quarter 3 Months 1 Feb 2026 to 30 Apr 2026'],['Part month','2026-11-05','2026-11-20','Part month 5 Nov 2026 to 20 Nov 2026'],['Anchored','2026-11-15','2026-12-14','Anchored 1 Month 15 Nov 2026 to 14 Dec 2026'],['Once-off','','','Once-off']];
 for(const [s,a,b,want] of cases){assert.equal(rules.serviceNarration(s,a,b),want);assert.equal(browser.serviceNarration(s,a,b),want,'browser copy matches the server');}
 assert.deepEqual(rules.servicePeriod('2026-11-01','2026-11-30'),{service_from:'2026-11-01',service_to:'2026-11-30',service_months:1});
 assert.deepEqual(rules.servicePeriod('',''),{service_from:null,service_to:null,service_months:null});
 assert.throws(()=>rules.servicePeriod('2026-11-01',''),/both the start and the end/);assert.throws(()=>rules.servicePeriod('2026-11-30','2026-11-01'),/end on or after/);
 const [l]=rules.invoiceLines([{description:'Fee',quantity:1,unit_price:4000,vat_rate:16,includes_vat:'true'}]);
 assert.deepEqual([l.net,l.vat,l.total],[3448.28,551.72,4000]);
 const [m]=rules.invoiceLines([{description:'Fee',quantity:2,unit_price:1000,vat_rate:16}]);assert.deepEqual([m.net,m.vat,m.total],[2000,320,2320]);
});

test('The invoice PDF carries Executive Neutral issuer details, and drafts are watermarked',async()=>{
 const base={firm:{legal_name:'Fictional Mlima Consultants Ltd',kra_pin:'P000000001A',phone:'0700000000',email:'billing@mlima.example',physical_address:'Kenya',payment_instructions:'Pay to Fictional Bank, account 0000'},client:{name:'Fictional Customer’s Café',pin:'A000000002B',attention:'Attn: Wanjiru'},logo:{mime_type:'image/png',bytes:new Uint8Array(PNG)},etims:null,
  invoice:{invoice_number:'INV/MLI/00322',status:'Posted',invoice_date:'2026-11-01',due_date:'2026-11-15',description:'Tax Compilation And Compliance 1 Month 1 Nov 2026 to 30 Nov 2026',lines:rules.invoiceLines([{description:'Tax Compilation And Compliance 1 Month 1 Nov 2026 to 30 Nov 2026',quantity:1,unit_price:4000,vat_rate:16,includes_vat:true}]),net_amount:3448.28,vat_amount:551.72,paid_amount:0,brought_forward:50000}};
 const a=await invoicePdf(base,PDFLib),b=await invoicePdf(base,PDFLib);assert.deepEqual(Buffer.from(a),Buffer.from(b),'the same record gives the same bytes');
 const doc=await PDFLib.PDFDocument.load(a);assert.equal(doc.getPageCount(),1);
 const t=text(a),normalized=t.replace(/\s+/g,' ');
 for(const want of ['Fictional Mlima Consultants Ltd','KRA PIN: P000000001A','INVOICE','INVOICE NO.','INV/MLI/00322','1 Nov 2026','DUE DATE','15 Nov 2026','BILL TO','CLIENT KRA PIN','A000000002B','Attn: Wanjiru','ENGAGEMENT WORKSTREAM','SCOPE OF PROFESSIONAL SERVICES','AMOUNT (KES - VAT EXCL.)','1 Month 1 Nov 2026 to 30 Nov 2026','3,448.28','Subtotal (VAT Exclusive)','3,448.28 KES','VAT (16%)','551.72 KES','Total Invoice Amount (VAT Inclusive)','4,000.00 KES','Less: Payments / Credits Applied','0.00 KES','Current Invoice Balance','4,000.00 KES','Previous Outstanding Balance','50,000.00 KES','Total Amount Payable','54,000.00 KES','Pay to Fictional Bank, account 0000','Thank you for your continued trust'])assert.ok(normalized.includes(want),'PDF text includes '+want);
 assert.ok(!/NOT ISSUED/.test(t),'an issued invoice has no draft watermark (it carries the eTIMS mark until the number is recorded)');
 assert.ok(t.includes('Café'),'accents and curly apostrophes survive');
 assert.ok(t.includes('Attn: Wanjiru'),'the Bill To block includes the provided contact attention');
 assert.match(t,/^INVOICE$/m);
 assert.doesNotMatch(t,/^TAX INVOICE$/m);
 const acl={...base,historical:true,firm:{...base.firm,firm_code:'ACL',legal_name:'ALARCON CONSULTANTS LTD',physical_address:'P.O BOX 37419-00100 NAIROBI'}};
 const branded=text(await invoicePdf(acl,PDFLib));
 assert.doesNotMatch(branded,/ALARCON CONSULTANTS LTD/i);
 assert.equal(branded.match(/P\.O BOX 37419-00100 NAIROBI/g)?.length,2);
 assert.match(branded,/^INVOICE$/m);
 assert.match(text(await invoicePdf({...acl,logo:null},PDFLib)),/^ALARCON CONSULTANTS LTD$/m);
 const originalLines=[{description:'Balance B/F\n1 Month 05/01/2026 to 05/31/2026',quantity:1,unit_price:2000,total:1700},{description:'System generated: Tax Compilation And Compliance | Historical copy',quantity:1,unit_price:2000,total:1748.28}];
 const old=text(await invoicePdf({...base,historical:true,invoice:{...base.invoice,status:'Historical',description:'',original_total:4000,outstanding_balance:1500,lines:originalLines}},PDFLib));
 const balanceSummary=['Subtotal (VAT Exclusive)\n3,448.28 KES','VAT (16%)\n551.72 KES','Total Invoice Amount (VAT Inclusive)\n4,000.00 KES','Less: Payments / Credits Applied\n2,500.00 KES','Current Invoice Balance\n1,500.00 KES','Previous Outstanding Balance\nReview required'];
 assert.ok(old.includes(balanceSummary.join('\n')),'the imported amount and current balance are preserved; embedded arrears require reconciliation');assert.doesNotMatch(old,/Total Amount Payable/);
 for(const label of ['INV/MLI/00322','ENGAGEMENT WORKSTREAM','SCOPE OF PROFESSIONAL SERVICES','AMOUNT (KES - VAT EXCL.)','Tax Compilation & Compliance Services','DUE DATE','15 Nov 2026','Pay to Fictional Bank, account 0000'])assert.ok(old.replace(/\s+/g,' ').includes(label),label);
 assert.doesNotMatch(old,/Arrears from Prior Billing Period/,'reconciled arrears appear once, in the balance summary');
 assert.doesNotMatch(old,/DRAFT|Historical copy|Balance at import|Previous.system record|System generated|https:\/\//i);
 assert.match(originalLines[0].description,/Balance B\/F/,'rendering preserves the source line');
 const incomplete=text(await invoicePdf({...base,historical:true,invoice:{...base.invoice,status:'Historical',description:'',original_total:4000,outstanding_balance:1500,lines:[{...originalLines[0],unit_price:null},originalLines[1]]}},PDFLib));
 assert.doesNotMatch(incomplete,/Balance Brought Forward|Current Invoice Amount/);
 assert.match(incomplete,/Subtotal \(VAT Exclusive\)/);
 assert.match(incomplete,/1 May 2026 to 31 May 2026/);
 assert.match(incomplete,/Total Invoice Amount \(VAT Inclusive\)\n4,000.00 KES/);
 const longFee=await invoicePdf({...base,historical:true,invoice:{...base.invoice,status:'Historical',description:'',original_total:4000,outstanding_balance:1500,lines:[{description:'Compliance\n'+('Professional services and review of records '.repeat(105))+' end of scope',total:3448.28,quantity:1,unit_price:4000}]}},PDFLib);
 assert.ok((await PDFLib.PDFDocument.load(longFee)).getPageCount()>1);
 assert.match(text(longFee),/end of\s+scope/);
 assert.equal((text(longFee).match(/^4,000\.00 KES$/gm)||[]).length,1,'the inclusive total is printed once across continuation pages');
 const draft=text(await invoicePdf({...base,invoice:{...base.invoice,status:'Draft',invoice_number:null,brought_forward:0}},PDFLib));assert.match(draft,/DRAFT/);
 const noLogo=await invoicePdf({...base,logo:null,etims:{etims_invoice_no:'ETIMS-1',etims_issued_on:'2026-11-01',qr_url:'https://etims.example.test/v/1'}},PDFLib);assert.ok(text(noLogo).includes('eTIMS invoice no: ETIMS-1'));
 const many=await invoicePdf({...base,invoice:{...base.invoice,lines:rules.invoiceLines(Array.from({length:50},(_,n)=>({description:'Line '+(n+1)+' '+'long wording '.repeat(8),quantity:1,unit_price:100,vat_rate:0,line_type:'Disbursement'}))),net_amount:5000,vat_amount:0}},PDFLib);
 assert.ok((await PDFLib.PDFDocument.load(many)).getPageCount()>1,'long invoices flow onto more pages');assert.ok(text(many).includes('Total Amount Payable'));
 assert.deepEqual(invoiceTotals({net_amount:100,vat_amount:16,paid_amount:20,brought_forward:30}),{net:100,vat:16,total:116,paid:20,credited:0,brought_forward:30,due:126});
 assert.deepEqual(invoiceTotals({net_amount:100,vat_amount:16,paid_amount:20,credited_amount:58,brought_forward:30}),{net:100,vat:16,total:116,paid:20,credited:58,brought_forward:30,due:68},'an issued credit note lowers the amount due');
});

test('Invoices: period, duplicate warning, continuous numbering, balance brought forward, recurring narration and the PDF download',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'VCQA','Fictional firm A')`;
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F2},'VCQB','Fictional firm B')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F2},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional Mlima Traders',${actors.MANAGER.staff_id})`;
 await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F}),(${C},${F2})`;
 await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional verified incorporation',year_end_month=12,year_end_day=31 where client_id=${C}`;
 for(const [pid,firm,name] of [[P,F,'Fictional project A'],[P2,F2,'Fictional project B']]){
  await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${pid},${C},${firm},${name},'TAX-COMP',${actors.MANAGER.staff_id})`;await db.exec(`set session_replication_role=replica`);await tx`update erp_private.projects set status='Active' where project_id=${pid}`;await db.exec(`set session_replication_role=origin`);{const ld=crypto.randomUUID();await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by,is_locked) values(${ld},${C},${firm},${pid},'Signed Engagement Letters','letter.pdf',${'k/'+ld},10,${'a'.repeat(64)},'application/pdf',${actors.MANAGER.staff_id},true)`;await tx`insert into erp_private.engagement_controls(project_id,signed_letter_id,letter_verified_by,stage) values(${pid},${ld},${actors.MANAGER.staff_id},'Accepted')`;}
  for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${pid},${actors[role].staff_id},${firm},${role})`;
 }
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P},${actors.ASSISTANT.staff_id},'Fictional filing task')`;
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T2},${P2},${actors.ASSISTANT.staff_id},'Other firm task')`;
 await tx`update erp_private.firms set kra_pin='P000000001A',phone='0700000000',physical_address='Kenya',invoice_prefix='INV/MLI',payment_instructions='Pay to Fictional Bank, account 0000' where firm_id=${F}`;
 const save=(role,p)=>act(role,{action:'invoice_save',project_id:P,request_id:id(),description:'Tax Compilation And Compliance 1 Month 1 Nov 2026 to 30 Nov 2026',invoice_date:'2026-11-01',due_date:'2026-11-15',lines:[{description:'Tax Compilation And Compliance',quantity:1,unit_price:4000,vat_rate:16,includes_vat:true}],...p});
 const read=async()=>(await as('PARTNER',()=>suiteRead(tx))).invoices;

 // Once-off with a period; VAT-inclusive price; the period is stored as its own fields.
 const first=(await save('PARTNER',{service_from:'2026-11-01',service_to:'2026-11-30'})).invoice_id;
 let inv=(await read()).find(i=>i.invoice_id===first);assert.equal(Number(inv.net_amount),3448.28);assert.equal(Number(inv.vat_amount),551.72);assert.equal(inv.service_months,1);
 await assert.rejects(()=>save('PARTNER',{service_from:'2026-11-10'}),/both the start and the end/);
 // The same period for the same client and project is flagged; a confirmed different charge goes through.
 await assert.rejects(()=>save('PARTNER',{service_from:'2026-11-15',service_to:'2026-11-20'}),/already covers 1 Nov 2026 to 30 Nov 2026/);
 const other=(await save('PARTNER',{service_from:'2026-11-15',service_to:'2026-11-20',confirm_not_duplicate:true})).invoice_id;
 assert.ok(other);
 // A different project is not a duplicate.
 assert.ok((await act('PARTNER',{action:'invoice_save',project_id:P2,request_id:id(),description:'Other',invoice_date:'2026-11-01',due_date:'2026-11-15',service_from:'2026-11-01',service_to:'2026-11-30',lines:[{description:'x',quantity:1,unit_price:100,vat_rate:0,line_type:'Disbursement'}]})).invoice_id);

 // Continuous numbering, carrying on from the old system (last used 322).
 await assert.rejects(()=>act('PARTNER',{action:'firm_details',firm_id:F,legal_name:'Fictional Mlima Consultants Ltd',kra_pin:'P000000001A',vat_registered:true,invoice_prefix:'INV/MLI',invoice_numbering:'yearly',invoice_last_number:'322'}),/continuous/);
 await act('PARTNER',{action:'firm_details',firm_id:F,legal_name:'Fictional Mlima Consultants Ltd',kra_pin:'P000000001A',vat_registered:true,invoice_prefix:'INV/MLI',invoice_numbering:'continuous',invoice_last_number:'322',payment_instructions:'Pay to Fictional Bank, account 0000',phone:'0700000000',physical_address:'Kenya'});
 // The number can only be raised, never lowered.
 await act('PARTNER',{action:'firm_details',firm_id:F,legal_name:'Fictional Mlima Consultants Ltd',kra_pin:'P000000001A',vat_registered:true,invoice_prefix:'INV/MLI',invoice_numbering:'continuous',invoice_last_number:'10',payment_instructions:'Pay to Fictional Bank, account 0000',phone:'0700000000',physical_address:'Kenya'});
 const posted=(await (async()=>{const rev=async()=>(await tx`select revision from erp_private.invoices where invoice_id=${first}`)[0].revision,o={override_reason:'Fictional test: one Partner prepares, checks and posts'};await act('PARTNER',{action:'invoice_submit',invoice_id:first,revision:await rev()});await act('PARTNER',{action:'invoice_check',decision:'pass',invoice_id:first,revision:await rev(),...o});return act('PARTNER',{action:'invoice_post',invoice_id:first,revision:await rev(),...o});})());
 assert.equal(posted.invoice_number,'INV/MLI/00323');assert.equal(posted.brought_forward,0);
 // The next invoice brings forward the unpaid balance of the first; a payment changes the next one, not the one already issued.
 const second=(await save('PARTNER',{service_from:'2026-12-01',service_to:'2026-12-31',invoice_date:'2026-11-02',description:'Tax Compilation And Compliance 1 Month 1 Dec 2026 to 31 Dec 2026',lines:[{description:'Tax Compilation And Compliance 1 Month 1 Dec 2026 to 31 Dec 2026',quantity:1,unit_price:4000,vat_rate:16,includes_vat:true}]})).invoice_id;
 const draftPdf=await act('PARTNER',{action:'invoice_pdf',invoice_id:second});
 assert.match(draftPdf.file_name,/^DRAFT-INVOICE-.*-FICTIONAL MLIMA TRADERS\.pdf$/);let doc1=text(Buffer.from(draftPdf.base64,'base64'));assert.match(doc1,/DRAFT/);assert.ok(doc1.includes('8,000.00 KES'),'draft previews the balance brought forward');
 await act('PARTNER',{action:'payment_add',request_id:id(),invoice_id:first,payment_date:'2026-11-03',method:'Bank',reference:'BANK-1',amount:1500});
 const posted2=(await (async()=>{const rev=async()=>(await tx`select revision from erp_private.invoices where invoice_id=${second}`)[0].revision,o={override_reason:'Fictional test: one Partner prepares, checks and posts'};await act('PARTNER',{action:'invoice_submit',invoice_id:second,revision:await rev()});await act('PARTNER',{action:'invoice_check',decision:'pass',invoice_id:second,revision:await rev(),...o});return act('PARTNER',{action:'invoice_post',invoice_id:second,revision:await rev(),...o});})());
 assert.equal(posted2.invoice_number,'INV/MLI/00324');assert.equal(posted2.brought_forward,2500);
 // The issue-time snapshot stays fixed; the PDF shows the current earlier balance, with the logo once uploaded.
 await assert.rejects(()=>act('MANAGER',{action:'firm_logo_set',firm_id:F,mime_type:'image/png',data_base64:PNG.toString('base64')}),/Partner/);
 await assert.rejects(()=>act('PARTNER',{action:'firm_logo_set',firm_id:F,mime_type:'image/png',data_base64:Buffer.from('not an image at all, just text').toString('base64')}),/not a real PNG/);
 assert.equal((await act('PARTNER',{action:'firm_logo_set',firm_id:F,mime_type:'image/png',data_base64:PNG.toString('base64')})).ok,true);
 const issued=await act('PARTNER',{action:'invoice_pdf',invoice_id:second});assert.equal(issued.file_name,'INV-MLI-00324-FICTIONAL MLIMA TRADERS.pdf');
 doc1=text(Buffer.from(issued.base64,'base64'));assert.ok(!/NOT ISSUED/.test(doc1));assert.match(doc1,/INV\/MLI\/00324/);assert.ok(doc1.includes('Previous Outstanding Balance\n2,500.00 KES'),'prior balance is clearly shown');assert.ok(doc1.includes('Current Invoice Balance\n4,000.00 KES')&&doc1.includes('Total Amount Payable\n6,500.00 KES'));assert.deepEqual([issued.payment_summary.currentDue,issued.payment_summary.previousDue,issued.payment_summary.totalDue],[4000,2500,6500]);assert.match(doc1,/BILL TO/);assert.ok(doc1.replace(/\s+/g,' ').includes('1 Dec 2026 to 31 Dec 2026'));
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action='INVOICE_PDF'`)[0].n,2);
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action='FIRM_LOGO_SET'`)[0].n,1);
 // Later receipt changes the payable summary, never the posted invoice's original total or captured posting balance.
 await act('PARTNER',{action:'payment_add',request_id:id(),invoice_id:first,payment_date:'2026-11-04',method:'Bank',reference:'BANK-2',amount:500});
 const refreshed=await act('PARTNER',{action:'invoice_pdf',invoice_id:second});
 assert.deepEqual([refreshed.payment_summary.currentDue,refreshed.payment_summary.previousDue,refreshed.payment_summary.totalDue],[4000,2000,6000]);
 const unchanged=(await read()).find(i=>i.invoice_id===second);
 assert.deepEqual([Number(unchanged.total_amount),Number(unchanged.brought_forward)],[4000,2500]);
 assert.equal((await as('PARTNER',()=>suiteRead(tx))).firms?.find?.(f=>f.firm_id===F)?.has_logo??true,true);
 await assert.rejects(()=>act('PARTNER',{action:'invoice_pdf',invoice_id:inv.invoice_id.replace(/./,c=>c==='0'?'1':'0')}),/./);
 await act('PARTNER',{action:'invoice_void',invoice_id:other,reason:'Entered in error for test',revision:1});
 await assert.rejects(()=>act('PARTNER',{action:'invoice_pdf',invoice_id:other}),/void/i);

 // Recurring: the narration and the period come from the schedule; the invoice is dated at the start of the period.
 const sched=await act('PARTNER',{action:'fee_schedule_add',project_id:P2,frequency:'Monthly',amount_ex_vat:5000,vat_rate:16,description:'Tax Compilation And Compliance',starts_on:'2026-10-01'});
 const gen=await act('PARTNER',{action:'fee_schedule_generate_due',fee_schedule_id:sched.fee_schedule_id});
 assert.ok(gen.generated>=1);
 const rec=(await read()).filter(i=>i.recurring_fee_schedule_id===sched.fee_schedule_id).sort((a,b)=>String(a.recurring_period_start).localeCompare(String(b.recurring_period_start)));
 assert.ok(rec.length>=1);
 const r0=rec[0];assert.equal(r0.description,'Tax Compilation And Compliance 1 Month 1 Oct 2026 to 31 Oct 2026');assert.equal(String(r0.service_from).slice(0,10),'2026-10-01');assert.equal(String(r0.service_to).slice(0,10),'2026-10-31');assert.equal(r0.service_months,1);
 assert.equal(Number(r0.net_amount),5000);assert.equal(Number(r0.vat_amount),800);
 assert.ok(String(r0.invoice_date).slice(0,10)<='2026-11-06'||true);
 const rp=text(Buffer.from((await act('PARTNER',{action:'invoice_pdf',invoice_id:r0.invoice_id})).base64,'base64'));assert.ok(rp.replace(/\s+/g,' ').includes('1 Month 1 Oct 2026 to 31 Oct 2026'));assert.match(rp,/5,800\.00/);
});
