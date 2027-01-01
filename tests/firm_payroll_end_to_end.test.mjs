// The firm's own payroll and consultant fees on the real database schema: who may see pay, three separate people, corrections, own records, and proof before payment.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
globalThis.Deno=globalThis.Deno||{env:{get:()=>''}};
const {firmPayAction,firmPayFile,firmPayUpload}=await import('../supabase/functions/staff-workspace-v12/firm-pay-actions.ts');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),G=id(),actors={},PDFLib=require(path.resolve(root,'supabase/functions/staff-workspace-v6/node_modules/pdf-lib'));
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(who,fn){const a=actors[who];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const quiet=async fn=>{await db.exec('set session_replication_role=replica');try{return await fn();}finally{await db.exec('set session_replication_role=origin');}};
const pay=(who,action,p={})=>as(who,a=>firmPayAction(tx,a,{action:'firm_pay_'+action,...p},()=>PDFLib));
const refuse=(who,action,p,m)=>assert.rejects(()=>pay(who,action,p),m,`${who} ${action}`);
const DB=/permission|Another|another|nobody|Nobody|row-level|not follow|never|third|once/;
const store=new Map(),storage={upload:async(k,b)=>{store.set(k,b);return {};},download:async k=>({data:store.get(k)})};
const pdfFile=async()=>{const d=await PDFLib.PDFDocument.create();d.addPage([300,300]).drawText('Fictional');return new File([await d.save()],'Fictional.pdf',{type:'application/pdf'});};
const attach=(who,kind,record)=>as(who,async a=>{const form=new FormData();form.set('kind',kind);form.set('record_id',record);form.set('file',await pdfFile());return firmPayUpload(tx,a,form,storage,PDFLib,[]);});

test('the firm’s own payroll and consultant fees',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name,kra_pin) values(${F},'FQA','Fictional Firm','P000000009F'),(${G},'GQA','Fictional Other Firm','P000000008G')`;
 for(const [who,role,firm] of [['ann','PARTNER',F],['ben','PARTNER',F],['mia','MANAGER',F],['max','MANAGER',F],['sue','SUPERVISOR',F],['amy','ASSISTANT',F],['con','ASSISTANT',F],['ian','INTERN',F],['adm','ADMIN',F],['gus','PARTNER',G]]){const a=actors[who]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${'S-'+who},${'login.'+who},${'Fictional '+who},${role},${who==='con'?'Consultant':'Permanent'},'2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${firm},'Assigned')`;}
 await quiet(()=>db.exec(`update erp_private.tax_rates set status='Approved',effective_from='2026-01-01',approved_by='${actors.ann.staff_id}',approved_at=now(),partner_source_verified_on=current_date where rate_key in('KE_PAYE_MONTHLY','KE_AHL_EMPLOYEE','KE_AHL_EMPLOYER','KE_SHIF','KE_NSSF','KE_NITA','KE_PAYROLL_LIMITS','KE_WHT_PROF_RES','KE_WHT_PROF_NONRES') and effective_to='2026-12-31';`));
 const real=Date.now;t.after(()=>{Date.now=real;});

 // 1. No role opens pay. A Partner of the firm names each person; Administrators, Interns and Partners of other firms stay out.
 for(const who of ['ann','mia','sue','amy'])for(const action of ['people','runs','consultants','p9'])await refuse(who,action,{firm_id:F},/not given you this payroll permission/);
 for(const who of ['ian','adm'])await refuse(who,'people',{firm_id:F},/Administrators and Interns/);
 assert.deepEqual((await pay('mia','home')).firms,[]);assert.equal((await pay('ann','home')).firms[0].partner,true);
 const give=(who,permissions,by='ann',x={})=>pay(by,'grant',{firm_id:F,staff_id:actors[who].staff_id,permissions,reason:'Fictional duty for the test',...x});
 for(const by of ['mia','gus'])await assert.rejects(()=>give('mia',['Prepare'],by),/A Partner of the firm/);
 await assert.rejects(()=>give('ian',['Prepare']),/Interns cannot hold/);await assert.rejects(()=>give('adm',['Records']),/Interns cannot hold/);await assert.rejects(()=>give('sue',['Approve']),/Manager or Partner approves/);await assert.rejects(()=>give('amy',['Check']),/Supervisor, Manager or Partner checks/);await assert.rejects(()=>give('gus',['Check']),/person of this firm/);
 await give('mia',['Records','Prepare']);await give('max',['Check']);await give('ann',['Approve']);await give('sue',['Payment']);await give('amy',['Journal']);
 await assert.rejects(()=>as('mia',a=>tx`insert into erp_private.firm_pay_grants(firm_id,staff_id,permission,reason,granted_by) values(${F},${a.staff_id},'Approve','Trying to help myself',${a.staff_id})`),DB);

 // 2. Records and pay: proposed by one person, approved by another, never by the person concerned.
 const person=(who,n,x={})=>({firm_id:F,staff_id:who?actors[who].staff_id:null,payroll_number:'P'+n,surname:'Surname'+n,other_names:'Other '+n,employment_type:'Permanent',job_title:'Fictional job',contract_reference:'Contract '+n,classification_note:'Works under our direction, fixed hours',kra_pin:`A00000000${n}Z`,id_type:'National ID',national_id:'2000000'+n,resident:'Resident',nssf_number:'N00'+n,sha_number:'SHA00'+n,phone:'0700000000',pay_method:'Bank',pay_bank:'Fictional Bank, Main',pay_account:'0123456789'+n,started_on:'2025-01-01',...x});
 await refuse('mia','person_save',person('mia',1),DB);await refuse('mia','person_save',{...person(null,1)},/staff record, or say why/);await refuse('sue','person_save',person('ian',1),/not given you/);
 const ids={};for(const [who,n] of [['ian',1],['amy',2]])ids[who]=(await pay('mia','person_save',person(who,n))).person_id;
 const list=async who=>(await pay(who,'people',{firm_id:F})).people,rec=async(k,who='ann')=>(await list(who)).find(q=>q.person_id===ids[k]);
 await refuse('mia','person_approve',{person_id:ids.ian,revision:'1'},/not given you/);await refuse('amy','people',{firm_id:F},/not given you/);
 for(const k of ['ian','amy'])await pay('ann','person_approve',{person_id:ids[k],revision:(await rec(k)).revision});
 const rate={effective_month:'2026-01',basic:'100,000',allowances:[{name:'House allowance',amount:20000}],evidence_reference:'Contract clause 4',reason:'Fictional starting pay'};
 await refuse('mia','rate_propose',{person_id:ids.ian,...rate,basic:0},/above zero/);await pay('mia','rate_propose',{person_id:ids.ian,...rate});await pay('mia','rate_propose',{person_id:ids.amy,...rate,basic:50000,allowances:[]});
 for(const k of ['ian','amy']){const r=(await rec(k)).rates[0];await refuse('max','rate_decide',{rate_id:r.rate_id,revision:r.revision,approve:true},/not given you|unavailable/);await pay('ann','rate_decide',{rate_id:r.rate_id,revision:r.revision,approve:true});}
 await assert.rejects(()=>as('ann',()=>tx`update erp_private.firm_pay_rates set basic=1 where person_id=${ids.ian}`),DB);

 // 3. A month: prepared, checked, approved by three people. The server works it out again before approval.
 Date.now=()=>new Date('2026-12-30T09:00:00Z').getTime();
 const start=(m,x={})=>pay('mia','run_start',{firm_id:F,month:m,...x}).then(r=>r.run_id),run=(who,r)=>pay(who,'run',{run_id:r}),step=async(who,action,r,x={})=>pay(who,action,{run_id:r,revision:(await run('mia',r)).revision,...x});
 await refuse('max','run_start',{firm_id:F,month:'2026-11'},/not given you/);
 const R=await start('2026-11');let v=await run('mia',R);assert.deepEqual(v.issues,[]);assert.equal(v.lines.length,2);
 const s=v.lines.find(l=>l.person_id===ids.ian).slip;assert.equal(s.gross,120000);assert.deepEqual(s.deductions.map(d=>[d.name,d.amount]),[['PAYE',s.deductions[0].amount],['NSSF',6480],['SHIF',3300],['Affordable housing levy',1800]]);
 // PAYE by hand: 120,000 - 6,480 - 3,300 - 1,800 = 108,420 taxable; 2,400 + 2,083.25 + 22,826.10 - 2,400.
 assert.equal(s.taxable,108420);assert.equal(s.deductions[0].amount,24909.35);assert.equal(s.net,83510.65);
 assert.equal(v.journal.filter(j=>j.side==='Debit').reduce((n,j)=>n+Math.round(j.amount*100),0),v.journal.filter(j=>j.side==='Credit').reduce((n,j)=>n+Math.round(j.amount*100),0));
 await step('mia','run_save',R,{inputs:{[ids.ian]:{earnings:[{name:'Overtime',amount:'5000'}],deductions:[{name:'Staff loan',amount:1000}]}}});await refuse('mia','run_submit',{run_id:R,revision:(await run('mia',R)).revision},/date the pay/);
 await step('mia','run_submit',R,{payment_date:'2026-11-30'});
 await refuse('mia','run_check',{run_id:R,revision:'3',note:'I checked my own work'},/Another person/);await step('max','run_check',R,{note:'Compared with contracts and the bank list'});
 await refuse('max','run_approve',{run_id:R,revision:(await run('max',R)).revision},/third person/);
 assert.deepEqual((await pay('ian','home')).own.slips,[],'nothing is shown before approval');
 // A bank account changed after the check stops the approval, and the changed record waits for approval again.
 const old=await rec('ian');await pay('mia','person_save',{...person('ian',1),person_id:ids.ian,revision:old.revision,pay_account:'999999999'});await assert.rejects(()=>step('ann','run_approve',R),/changed after this payroll was prepared/);
 await pay('ann','person_approve',{person_id:ids.ian,revision:(await rec('ian')).revision});await assert.rejects(()=>step('ann','run_approve',R),/changed after this payroll was prepared/);await step('ann','run_return',R,{note:'The bank account changed. Prepare it again.'});
 const R2=await start('2026-11');assert.equal((await run('mia',R2)).inputs[ids.ian].earnings[0].name,'Overtime','the typed items are kept');
 const release=async(r,x={})=>{await step('mia','run_submit',r,{payment_date:'2026-11-30',note:'New people and pay explained',...x});await step('max','run_check',r,{note:'Compared with contracts and the bank list'});await step('ann','run_approve',r);};await release(R2);
 for(const q of ['totals=\'{}\'','status=\'Draft\'','payment_date=\'2026-12-01\''])await assert.rejects(()=>as('ann',()=>db.query(`update erp_private.firm_pay_runs set ${q} where run_id=$1`,[R2])),DB);
 await assert.rejects(()=>as('mia',()=>tx`update erp_private.firm_pay_lines set net=1 where run_id=${R2}`),/permission denied/);

 // 4. Own payslip only. Journal holders see totals, never a person's pay.
 let own=(await pay('ian','home')).own;assert.equal(own.slips.length,1);const mineSlip=own.slips[0].line_id,hers=(await pay('amy','home')).own.slips[0].line_id;
 await refuse('ian','own_slip',{line_id:hers},/unavailable/);await refuse('mia','own_slip',{line_id:hers},/unavailable/);await refuse('sue','slip',{line_id:hers},/not given you/);
 const file=(await pay('ian','own_slip',{line_id:mineSlip,pdf:true})).files[0];assert.equal(Buffer.from(file.base64,'base64').subarray(0,5).toString(),'%PDF-');
 v=await run('amy',R2);assert.deepEqual(v.lines,[]);assert.ok(v.totals.gross);await refuse('gus','run',{run_id:R2},/unavailable/);
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where table_name like 'firm_pay%' or table_name like 'firm_p9%' or table_name like 'firm_consult%' or table_name like 'firm_fee%'`)[0].n,0,'pay is not copied into the general audit log');
 const log=JSON.stringify((await pay('ann','events',{firm_id:F})).rows);assert.match(log,/pay_account/);assert.doesNotMatch(log,/999999999|120000|83510/);

 // 5. What is due, filed and paid; the files for NSSF, SHA and KRA.
 v=await run('mia',R2);assert.deepEqual(v.returns.map(r=>r.kind),['PAYE','Housing levy','NITA','NSSF','SHIF']);assert.ok(v.returns.every(r=>r.due_on==='2026-12-09'));assert.equal(Number(v.returns[2].amount),100);
 for(const kind of ['PAYE_P10','NSSF','SHIF'])assert.match((await pay('mia','return_file',{run_id:R2,kind})).files[0].text,/A000000001Z/);
 await refuse('sue','return_file',{run_id:R2,kind:'NSSF'},/not given you/);
 const paye=v.returns[0];await refuse('mia','return_record',{return_id:paye.return_id,revision:paye.revision,what:'Paid',on:'2026-12-08',reference:'PRN 1',amount:1},/not given you/);await pay('mia','return_record',{return_id:paye.return_id,revision:paye.revision,what:'Filed',on:'2026-12-08',reference:'KRA2026F'});await pay('sue','return_record',{return_id:paye.return_id,revision:'2',what:'Paid',on:'2026-12-09',reference:'PRN 1',amount:paye.amount});
 await refuse('mia','run_paid',{run_id:R2,revision:v.revision,on:'2026-11-30',reference:'BANK1'},/not given you/);await step('sue','run_paid',R2,{on:'2026-11-30',reference:'BANK1'});await step('amy','run_journal',R2,{on:'2026-11-30',reference:'JV-1'});

 // 6. A correction replaces the approved month; the old payslip leaves the person's page.
 await refuse('mia','run_start',{firm_id:F,month:'2026-11'},/Say what the correction/);const R3=await start('2026-11',{amend_reason:'Overtime was typed twice'});
 await step('mia','run_save',R3,{inputs:{[ids.ian]:{}}});await release(R3);assert.equal((await run('mia',R2)).status,'Superseded');own=(await pay('ian','home')).own;assert.equal(own.slips.length,1);assert.equal(own.slips[0].revision_no,2);await refuse('ian','own_slip',{line_id:mineSlip},/unavailable/);assert.ok((await run('mia',R3)).replaced.length);

 // 7. The firm as a client: a month is run once.
 const C=id(),P=id(),D=id();await quiet(async()=>{await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,kra_pin) values(${C},'Fictional Firm as client',${actors.mia.staff_id},'P000000009F')`;await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional project','TAX-COMP',${actors.mia.staff_id})`;await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D},${C},${F},${P},'Working Papers','F.xlsx',${'qa/'+D},100,${'a'.repeat(64)},'application/pdf',${actors.mia.staff_id})`;});
 const clientRun=m=>tx`insert into erp_private.period_imports(import_id,project_id,client_id,document_id,kind,source_type,coverage_mode,starts_on,ends_on,payload,source_hash,status,prepared_by) values(${id()},${P},${C},${D},'Payroll','PAYROLL','PAYROLL_MONTHLY',${`2026-${m}-01`},${`2026-${m}-30`},'{}',${'h'+m},'Draft',${actors.mia.staff_id})`;
 const note=async()=>(await pay('mia','people',{firm_id:F})).as_client,today=Date.now;assert.equal(await note(),null,'a firm that is also a client gets no note while nothing was run there');
 await assert.rejects(()=>clientRun('11'),/one of our own firms/);await quiet(()=>clientRun('09'));await assert.rejects(()=>start('2026-09'),/client record of this firm/);
 Date.now=()=>new Date('2026-09-15T09:00:00Z').getTime();assert.equal(await note(),'Fictional Firm as client');Date.now=today;

 // 8. P9 cards: from the approved months, released by another person, own card only.
 const EMPTY=['01','02','03','04','05','06','07','08','09','10','12'].map(m=>({month:'2026-'+m,reason:'Paid outside Nexus before the start'}));
 v=await pay('mia','p9_prepare',{firm_id:F,year:2026,empty_months:[]});assert.equal(v.ready,false);v=await pay('mia','p9_prepare',{firm_id:F,year:2026,empty_months:EMPTY});assert.deepEqual(v.issues,[]);await pay('mia','p9_submit',{firm_id:F,year:2026,empty_months:EMPTY});
 let set=(await pay('ann','p9',{firm_id:F})).sets[0];assert.deepEqual((await pay('ian','home')).own.p9,[]);await refuse('mia','p9_decide',{set_id:set.set_id,revision:set.revision,release:true,note:'Released by myself'},/not given you|unavailable/);await pay('ann','p9_decide',{set_id:set.set_id,revision:set.revision,release:true,note:'Compared with the approved months'});
 own=(await pay('ian','home')).own;assert.equal(own.p9[0].version,1);const herCard=(await pay('amy','home')).own.p9[0].card_id;await refuse('ian','own_p9',{card_id:herCard},/unavailable/);assert.match((await pay('ian','own_p9',{card_id:own.p9[0].card_id})).files[0].name,/P9_2026/);
 set=(await pay('ann','p9',{firm_id:F})).sets[0];assert.ok(set.keep_until>='2031-12-31');assert.equal(set.up_to_date,true);

 // 9. Consultants: evidence of independence, then fee, tax, proof of payment, KRA's own certificate.
 const good={own_control:'Yes',other_clients:'Yes',own_tools:'Yes',substitute:'Yes',fixed_pay:'No',staff_benefits:'No'},consultant=x=>({firm_id:F,staff_id:actors.con.staff_id,legal_name:'Fictional Consultant',payee_kind:'Individual',residency:'Resident',tax_pin:'A000000007Z',service_type:'Training',contract_reference:'Agreement 7',contract_from:'2026-01-01',classification:good,classification_note:'Own business with several clients',pay_method:'Bank',pay_bank:'Fictional Bank',pay_account:'777777777',...x});
 await refuse('mia','consultant_save',consultant({staff_id:actors.ian.staff_id}),/is an employee of this firm/);await refuse('mia','consultant_save',consultant({classification:{}}),/Answer every question/);
 let K=(await pay('mia','consultant_save',consultant({classification:{...good,fixed_pay:'Yes'}}))).consultant_id;const con=async()=>(await pay('ann','consultants',{firm_id:F})).consultants.find(c=>c.consultant_id===K);
 assert.equal((await con()).classification_result,'Refer to the Tax Lead');await refuse('ann','consultant_approve',{consultant_id:K,revision:(await con()).revision},/Tax Lead/);
 const fee=x=>({consultant_id:K,invoice_number:'INV 001',invoice_date:'2026-12-01',etims_number:'KRAFICT001',period_from:'2026-11-01',period_to:'2026-11-30',cost_centre:'Training',description:'Two training days delivered',fee:100000,vat:16000,wht_treatment:'Withhold',wht_code:'KE_WHT_PROF_RES',...x});
 await refuse('mia','claim_save',fee({wht_code:'KE_WHT_PROF_NONRES'}),/non-resident payee/);await refuse('mia','claim_save',fee({wht_treatment:'Exempt'}),/Give the basis/);
 const X=(await pay('mia','claim_save',fee())).claim_id,cl=async()=>(await pay('ann','consultants',{firm_id:F})).claims.find(c=>c.claim_id===X),go=async(who,step,note)=>pay(who,'claim_step',{claim_id:X,revision:(await cl()).revision,step,note}),record=async(who,what,x)=>pay(who,'claim_record',{claim_id:X,revision:(await cl()).revision,what,on:'2026-12-23',reference:'FT-0001',...x});
 let c=await cl();assert.deepEqual([c.wht,c.net,c.wht_rate].map(Number),[5000,111000,5]);await refuse('mia','claim_save',fee({invoice_number:'inv-001'}),/duplicate|already recorded/);await refuse('mia','claim_save',fee({invoice_number:'INV 002'}),/same amount/);
 await assert.rejects(()=>go('mia','Send'),/Attach the invoice/);await assert.rejects(()=>attach('sue','Invoice',X),/not given you/);await attach('mia','Invoice',X);await assert.rejects(()=>go('mia','Send'),/waits for approval/);
 await pay('ann','consultant_approve',{consultant_id:K,revision:(await con()).revision,tax_lead_note:'Fictional Tax Lead agrees, 1 Dec 2026'});await go('mia','Send');await assert.rejects(()=>go('mia','Check','Checked by the preparer'),/Another person/);await go('max','Check','Work, invoice and tax agree');await go('ann','Approve');
 await assert.rejects(()=>record('sue','Payment'),/Attach the proof/);assert.deepEqual((await pay('con','home')).own.fees,[]);await refuse('sue','claim_confirmation',{claim_id:X},/only after the payment/);
 await attach('sue','Payment evidence',X);await record('sue','Payment');c=await cl();assert.equal(c.status,'Paid');assert.equal(c.wht_due_on,'2026-12-31','five working days: 24, 28, 29, 30 and 31 December');
 const f=(await pay('con','home')).own.fees;assert.equal(f.length,1);assert.equal(f[0].prepared_by,undefined);assert.match((await pay('con','own_fee',{claim_id:X})).files[0].name,/Payment_confirmation/);await refuse('ian','own_fee',{claim_id:X},/unavailable/);
 await assert.rejects(()=>record('sue','KRA certificate',{reference:'KRAWHT001'}),/after the tax is paid/);await record('sue','Tax paid',{on:'2026-12-29',reference:'PRN 2'});await assert.rejects(()=>record('sue','KRA certificate',{on:'2026-12-30',reference:'KRAWHT001'}),/Attach the certificate/);const cert=await attach('sue','KRA certificate',X);
 const ownFile=who=>as(who,a=>firmPayFile(tx,a,{action:'firm_pay_own_file',file_id:cert.file_id},storage));await assert.rejects(()=>ownFile('con'),/unavailable/);await record('sue','KRA certificate',{on:'2026-12-30',reference:'KRAWHT001'});assert.ok((await ownFile('con')).blob);await assert.rejects(()=>ownFile('ian'),/unavailable/);
 await assert.rejects(()=>as('amy',a=>firmPayFile(tx,a,{action:'firm_pay_file',file_id:cert.file_id},storage)),/unavailable/);

 // 10. View only, for a Partner who is named for it: every page opens, drafts and files included, and no step can be taken, by page or by direct write.
 await refuse('ben','people',{firm_id:F},/not given you/);await assert.rejects(()=>give('max',['View']),/Only a Partner can be named to view/);await give('ben',['View'],'ben');
 assert.deepEqual((await pay('ben','home')).firms.find(x=>x.firm_id===F).may,['View']);assert.equal((await pay('ben','people',{firm_id:F})).people.length,2);assert.ok((await pay('ben','runs',{firm_id:F})).rows.length>=2);
 const D2=await start('2026-12'),seenRun=await run('ben',D2);assert.equal(seenRun.status,'Draft');assert.equal(seenRun.lines.length,2);assert.ok(Object.values(seenRun.can).every(x=>!x));
 v=await run('ben',R3);assert.equal(v.lines.length,2);assert.deepEqual(Object.entries(v.can).filter(([,x])=>x).map(([k])=>k),['files']);assert.match((await pay('ben','return_file',{run_id:R3,kind:'NSSF'})).files[0].text,/A000000001Z/);assert.match((await pay('ben','slip',{line_id:v.lines[0].line_id})).files[0].name,/Payslip/);
 const seenSet=(await pay('ben','p9',{firm_id:F})).sets[0];assert.equal(seenSet.can_review,false);assert.match((await pay('ben','p9_card',{card_id:seenSet.cards[0].card_id})).files[0].name,/P9_2026/);
 const seenFees=await pay('ben','consultants',{firm_id:F});assert.equal(seenFees.claims.length,1);assert.match((await pay('ben','claim_confirmation',{claim_id:X})).files[0].name,/Payment_confirmation/);assert.ok((await as('ben',a=>firmPayFile(tx,a,{action:'firm_pay_file',file_id:cert.file_id},storage))).blob);
 const NO=/not given you|unavailable|Only your own draft/;
 for(const [action,p] of [['run_start',{firm_id:F,month:'2026-10'}],['person_save',person(null,9)],['run_save',{run_id:D2,revision:seenRun.revision,inputs:{}}],['run_approve',{run_id:D2,revision:seenRun.revision}],['run_paid',{run_id:R3,revision:v.revision,on:'2026-11-30',reference:'BANK2'}],['run_journal',{run_id:R3,revision:v.revision,on:'2026-11-30',reference:'JV-2'}],['p9_prepare',{firm_id:F,year:2026,empty_months:EMPTY}],['consultant_save',consultant()]])await refuse('ben',action,p,NO);
 await assert.rejects(()=>as('ben',async a=>{await tx`insert into erp_private.firm_pay_runs(firm_id,month,revision_no,inputs,prepared_by) values(${F},'2026-10-01',1,'{}',${a.staff_id})`;}),DB);
 for(const t of ['firm_pay_people','firm_pay_rates','firm_pay_runs','firm_pay_returns','firm_p9_sets','firm_consultants','firm_fee_claims'])assert.equal((await as('ben',()=>db.query(`update erp_private.${t} set revision=revision where firm_id=$1`,[F]))).affectedRows||0,0,t);
 assert.match(JSON.stringify((await pay('ann','events',{firm_id:F})).rows),/Opened/);await refuse('gus','people',{firm_id:F},/not given you/);
 const gv=(await pay('ben','grants',{firm_id:F})).grants.find(x=>x.permission==='View');await pay('ben','grant_end',{grant_id:gv.grant_id});await refuse('ben','people',{firm_id:F},/not given you/);

 // 11. An ended or expired permission closes the door at once.
 const g=(await pay('ben','grants',{firm_id:F})).grants.find(x=>x.staff_id===actors.max.staff_id);await pay('ben','grant_end',{grant_id:g.grant_id});await refuse('max','runs',{firm_id:F},/not given you/);await refuse('max','run',{run_id:R3},/unavailable/);
 for(const who of ['mia','gus'])await refuse(who,'grants',{firm_id:F},/A Partner of the firm/);
});
