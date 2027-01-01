// Bulk mapping of previous-system payment references: file checks, numbering, who may do it, what never changes, audit, and dated client messages.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {default:ExcelJS}=await import('exceljs');
const V='../supabase/functions/staff-workspace-v12/';
const {checkPaymentRefs,numberRanges,noticeText,REF_SHEET}=await import(V+'payment-ref-rules.mjs');
const {clientMailConfig,sendClientMail,sendDueNotices}=await import(V+'client-mail.mjs');
const {paymentRefAction,paymentRefUpload}=await import(V+'payment-ref-actions.ts');
const {priorBillingAction}=await import(V+'prior-billing-actions.ts');
const {billingReportAction}=await import(V+'billing-reports.ts');
const {readFinanceRegisterPage}=await import(V+'finance-register-page.ts');
const {canUseAction}=await import(V+'staff-action-rights.mjs');
const {areaForStaffAction}=await import(V+'staff-access-control.mjs');
const pay=(reference,o={})=>({doc_id:'d-'+reference,client_id:'c1',company_name:'UAT Fictional Alpha Ltd',firm_code:'PBQA',reference,doc_date:'2026-03-01',total_amount:'1000.00',...o});
const row=(n,odoo_reference,o={})=>({row:n,values:{odoo_reference,...o}});

test('file checks: one wrong line stops the file, and repeats need a reason',()=>{
 const payments=[pay('BNK/1'),pay('BNK/2',{doc_date:'2026-02-01',total_amount:'2500.50'}),pay('BNK/3',{nexus_reference:'HPR/PBQA/2026/00001',payment_reference:'QAA111'}),pay('BNK/4'),pay('BNK/5',{firm_code:null,doc_date:'2025-12-31'})];
 const run=(rows,used)=>checkPaymentRefs(rows,{payments,used}),bad=(rows,re,used)=>{const r=run(rows,used);assert.equal(r.clean.length,0);assert.ok(r.errors.some(e=>re.test(e.message)),JSON.stringify(r.errors));};
 const ok=run([row(2,' bnk/1 ',{client_name:'uat fictional alpha LTD',firm:'PBQA',payment_date:new Date('2026-03-01T00:00:00Z'),amount:'1,000.00',payment_reference:'QXY123'}),row(3,'BNK/2'),row(4,'BNK/5')]);
 assert.deepEqual(ok.errors,[]);assert.equal(ok.clean.length,3);assert.ok(ok.notices.some(n=>/same client, date and amount as BNK\/3, BNK\/4/.test(n.message)));
 assert.deepEqual(numberRanges(ok.clean,new Map([['HPR/PBQA/2026',1]])).map(x=>[x.count,x.first,x.last]),[[1,'HPR/GEN/2025/00001','HPR/GEN/2025/00001'],[2,'HPR/PBQA/2026/00002','HPR/PBQA/2026/00003']]);
 bad([row(2,'BNK/9')],/not a previous-system payment/);bad([row(2,'')],/Give the Odoo/);bad([row(2,'BNK/1'),row(3,'bnk/1')],/also on line 2/);
 bad([row(2,'BNK/1',{amount:999})],/never changes a payment/);bad([row(2,'BNK/1',{payment_date:'2026-03-02'})],/never changes a payment/);bad([row(2,'BNK/1',{client_name:'Somebody'})],/never changes/);bad([row(2,'BNK/1',{firm:'ZZZ'})],/never changes/);
 bad([row(2,'BNK/1',{payment_reference:'Q 1'+'23'}),row(3,'BNK/2',{payment_reference:'q123'})],/already on line 2/);bad([row(2,'BNK/1',{payment_reference:'Q123'})],/already on receipt R1/,new Map([['Q123','receipt R1']]));
 const shared=run([row(2,'BNK/1',{payment_reference:'Q123'}),row(3,'BNK/2',{payment_reference:'q123',reason_if_repeated:'One deposit for both'})]);assert.equal(shared.clean.length,2);assert.ok(shared.notices.some(n=>/Accepted with the reason/.test(n.message)));
 bad([row(2,'BNK/3')],/already has a Nexus reference/);const mixed=run([row(2,'BNK/3',{payment_reference:'OTHER1'}),row(3,'BNK/2')]);assert.equal(mixed.already[0].differs,true);assert.equal(mixed.clean.length,1);
 bad([row(2,'BNK/2'),row(3,'NOPE')],/not a previous-system payment/);bad([],/no lines/);
});
test('the client message states what is new and that nothing else changed',()=>{
 const m=noticeText({contact_name:'Example Person',firm:{legal_name:'Fictional Firm',email:'office@example.com',phone:''},rows:[{doc_date:'2026-03-01',total_amount:'1000',reference:'BNK/1',nexus_reference:'HPR/PBQA/2026/00001'}]});
 assert.equal(m.subject,'New reference for your earlier payment to Fictional Firm');assert.match(m.body,/Old reference: BNK\/1\n  New reference: HPR\/PBQA\/2026\/00001/);assert.match(m.body,/do not need to pay/);assert.match(m.body,/office@example\.com/);
});
test('client email is off without its own setting and in staging, and never sends twice by itself',async()=>{
 const env={PCL_RECOVERY_CF_ACCOUNT_ID:'a'.repeat(32),PCL_RECOVERY_CF_EMAIL_TOKEN:'t',PCL_CLIENT_EMAIL_FROM:'office@example.com'},get=k=>env[k];
 assert.equal(clientMailConfig(get,true),null);assert.equal(clientMailConfig(k=>k==='PCL_CLIENT_EMAIL_FROM'?undefined:env[k],false),null);
 const config=clientMailConfig(get,false),m={email:'x@example.com',subject:'s',body:'b'},reply=(status,body)=>async()=>new Response(JSON.stringify(body),{status});assert.ok(config);
 assert.equal((await sendClientMail(config,m,reply(200,{success:true,result:{delivered:['x@example.com'],queued:[]}}))).result,'Sent');
 assert.equal((await sendClientMail(config,m,reply(200,{success:true,result:{delivered:[],queued:[]}}))).result,'Failed');
 assert.equal((await sendClientMail(config,m,reply(429,{}))).result,'Later');assert.match((await sendClientMail(config,m,reply(403,{errors:[{code:10208}]}))).problem,/10208/);
 assert.match((await sendClientMail(config,m,async()=>{throw Error('timeout');})).problem,/may or may not have gone/);
 let took=0;assert.deepEqual(await sendDueNotices({config:null,take:async()=>{took++;return [];},record:async()=>{}}),{Sent:0,Failed:0,Later:0});assert.equal(took,0);
});

const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),actors={};
const tx=async(parts,...v)=>{let sql='',args=[];const add=(p,vals)=>p.forEach((s,i)=>{sql+=s;if(i<vals.length){const x=vals[i];if(x?.frag)add(x.parts,x.vals);else{args.push(x);sql+='$'+args.length;}}});add(parts,v);return (await db.query(sql,args)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const act=(role,action,p={},o)=>as(role,a=>paymentRefAction(tx,a,{action,...p},o));
test('payments are numbered from a file, shown to authorised staff only, corrected with a reason, and clients told only on a chosen date',async t=>{
 t.after(()=>db.close());
 const boot=fs.readFileSync(path.join(root,'tests/client_lifecycle.test.mjs'),'utf8').split('\n').find(l=>l.includes('create role anon'));await eval('(async()=>{'+boot+'})()');
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){let q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');
  // The test runs at any hour, so the 8 am to 8 pm window is checked here as text and opened for the run.
  if(f.endsWith('_payment_reference_map.sql')){const w="IF local_::time<'08:00' OR local_::time>='20:00' THEN RETURN; END IF;";assert.ok(q.includes(w));q=q.replace(w,'');}
  await db.exec(q);}
 const F=id(),C=id(),C2=id(),B=id(),K=id();
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'PBQA','Fictional reference firm')`;
 for(const role of ['PARTNER','MANAGER','MANAGER2','SUPERVISOR','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace(/\d+$/,''),full_name:'Fictional '+role};
  await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${'PR'+role},${'refs-'+role.toLowerCase()},${a.full_name},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;
  await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},${role==='ASSISTANT'?'Assigned':'Firm'})`;}
 const M=actors.MANAGER.staff_id;
 for(const [c,n] of [[C,'UAT Fictional Alpha Ltd'],[C2,'UAT Fictional Beta']]){await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${c},${n},${M})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;}
 await as('PARTNER',()=>tx`select erp_private.staff_right_grant(${M}::uuid,'FINANCE','Fictional reason: keeps the firm billing records',${new Date(Date.now()+200*864e5).toISOString().slice(0,10)}::date)`);
 await tx`insert into erp_private.client_contacts(contact_id,client_id,full_name,role_in_decision,email_address) values(${K},${C},'Fictional Contact','Billing Contact','alpha@example.com')`;
 await tx`insert into erp_private.prior_billing_batches(batch_id,batch_ref,file_name,file_sha256,status,rows,summary,staged_by,decided_by,decided_at) values(${B},'PB-20261201-ABCDEF','f.xlsx',${'a'.repeat(64)},'Loaded','[]','{}',${M},${actors.PARTNER.staff_id},now())`;
 for(const [ref,client,firm,date,total] of [['PBNK/1',C,F,'2025-11-30',1000],['PBNK/2',C,F,'2026-01-10',2500.5],['PBNK/3',C2,F,'2026-02-11',400],['PBNK/4',C,F,'2026-01-05',700],['PBNK/5',C,null,'2026-01-02',90]])
  await tx`insert into erp_private.prior_billing_documents(batch_id,source,kind,reference,client_id,firm_id,doc_date,total_amount,prior_status,method) values(${B},'Odoo','Payment',${ref},${client},${firm},${date},${total},'Paid','Bank')`;
 const frozen=()=>tx`select md5(string_agg(d::text,'|' order by d.doc_id::text)) h from erp_private.prior_billing_documents d`,before=(await frozen())[0].h;

 // Who sees it.
 for(const r of ['SUPERVISOR','ASSISTANT'])await assert.rejects(()=>act(r,'payment_ref_list'),/do not have access/);
 let list=await act('MANAGER2','payment_ref_list');assert.deepEqual([list.counts.all,list.counts.numbered,list.can_write],[5,0,false]);
 await assert.rejects(()=>act('MANAGER2','payment_ref_template'),/Finance right/);
 assert.equal(canUseAction(['paymentref.create'],{action:'payment_ref_upload'}),false);assert.equal(areaForStaffAction('payment_ref_upload'),'billing_wip');

 // The template comes back filled in; staff add codes and upload it.
 const tpl=await act('MANAGER','payment_ref_template');assert.equal(tpl.rows,5);
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(Buffer.from(tpl.base64,'base64'));const ws=wb.getWorksheet(REF_SHEET),line=ref=>{for(let i=2;i<=ws.rowCount;i++)if(ws.getCell(i,1).value===ref)return i;throw Error(ref);};
 const up=async(role,mode)=>{const f=new FormData();f.set('mode',mode);f.set('file',new File([await wb.xlsx.writeBuffer()],'fictional_refs.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));return as(role,a=>paymentRefUpload(tx,a,f));};
 await assert.rejects(()=>up('MANAGER2','save'),/Finance right/);
 ws.getCell(line('PBNK/3'),7).value='QKA 111';ws.getCell(line('PBNK/1'),7).value='qka111';
 let r=await up('MANAGER','save');assert.equal(r.status,'VALIDATION_FAILED');assert.match(r.errors[0].message,/already on line/);assert.equal((await tx`select count(*)::int n from erp_private.payment_refs`)[0].n,0);
 const second=Math.max(line('PBNK/1'),line('PBNK/3'));ws.getCell(second,8).value='One deposit covered both payments';
 const amount=ws.getCell(line('PBNK/2'),5).value;ws.getCell(line('PBNK/2'),5).value=1;r=await up('MANAGER','check');assert.equal(r.status,'VALIDATION_FAILED');ws.getCell(line('PBNK/2'),5).value=amount;
 // The last line is held back for a second file.
 const keep=line('PBNK/4'),held=ws.getRow(keep).values.slice(1);ws.spliceRows(keep,1);
 r=await up('MANAGER','check');assert.equal(r.status,'CHECKED');assert.equal((await tx`select count(*)::int n from erp_private.payment_refs`)[0].n,0,'a check saves nothing');
 assert.deepEqual(r.ranges.map(x=>[x.series,x.count]),[['HPR/GEN/2026',1],['HPR/PBQA/2025',1],['HPR/PBQA/2026',2]]);
 r=await up('MANAGER','save');assert.equal(r.status,'SAVED');assert.equal(r.numbered,4);
 list=await act('MANAGER','payment_ref_list',{view:'numbered'});const by=Object.fromEntries(list.rows.map(x=>[x.reference,x]));
 assert.deepEqual(['PBNK/1','PBNK/2','PBNK/3','PBNK/5'].map(k=>by[k].nexus_reference),['HPR/PBQA/2025/00001','HPR/PBQA/2026/00001','HPR/PBQA/2026/00002','HPR/GEN/2026/00001'],'numbers follow the payment date');
 assert.equal(list.files.length,1);assert.deepEqual(list.views,{all:5,unnumbered:1,numbered:4,no_code:2});assert.deepEqual((await act('MANAGER','payment_ref_list',{sort:'amount'})).rows.slice(0,2).map(x=>x.reference),['PBNK/2','PBNK/1']);
 assert.equal((await act('MANAGER','payment_ref_export',{view:'unnumbered'})).rows,1);assert.equal((await act('MANAGER','payment_ref_export')).rows,5,'without a view the file holds every payment');
 // Numbered lines are skipped; the next number carries on.
 ws.addRow(held);r=await up('MANAGER','save');assert.deepEqual([r.status,r.numbered,r.counts.already],['SAVED',1,4]);assert.equal(r.ranges[0].first,'HPR/PBQA/2026/00003');
 await assert.rejects(()=>act('MANAGER','payment_ref_template'),/already has/);

 // Nothing on the payments moved, and nobody was told.
 assert.equal((await frozen())[0].h,before);assert.equal((await tx`select count(*)::int n from erp_private.payment_ref_notices`)[0].n,0);
 for(const q of [()=>tx`update erp_private.payment_refs set nexus_reference='X'`,()=>tx`update erp_private.payment_refs set seq=9`])await assert.rejects(q,/never changed once given/);
 await assert.rejects(()=>tx`delete from erp_private.payment_refs`);
 await assert.rejects(()=>as('MANAGER',()=>tx`insert into erp_private.payment_refs(doc_id) values(${id()})`),/permission denied/);
 await assert.rejects(()=>as('MANAGER',()=>tx`select * from erp_private.payment_ref_notice_take(5)`),/permission denied/);
 assert.equal((await as('SUPERVISOR',()=>tx`select * from erp_private.payment_refs`)).length,0);

 // Correct a code: a reason always, and a reason for a repeat. The history shows both steps.
 const one=by['PBNK/2'];await assert.rejects(()=>act('MANAGER','payment_ref_correct',{ref_id:one.ref_id,payment_reference:'QZZ9',reason:'short'}),/at least 10/);
 r=await act('MANAGER','payment_ref_correct',{ref_id:one.ref_id,payment_reference:'QKA111',reason:'Found on the bank statement'});assert.equal(r.saved,false);
 r=await act('MANAGER','payment_ref_correct',{ref_id:one.ref_id,payment_reference:'QZZ999',reason:'Found on the bank statement'});assert.equal(r.saved,true);
 await assert.rejects(()=>act('MANAGER2','payment_ref_correct',{ref_id:one.ref_id,payment_reference:'QZZ998',reason:'Found on the bank statement'}),/Finance right/);
 const read=await act('MANAGER2','payment_ref_read',{doc_id:one.doc_id});assert.equal(read.payment_reference,'QZZ999');assert.deepEqual(read.history.map(h=>[h.action,h.staff_name]),[['Numbered','Fictional MANAGER'],['Corrected','Fictional MANAGER']]);assert.match(read.history[1].reason,/bank statement/);

 // The references show in the other Finance lists.
 const prior=await as('MANAGER',a=>priorBillingAction(tx,a,{action:'prior_billing_list'}));assert.equal(prior.documents.find(d=>d.reference==='PBNK/2').nexus_reference,'HPR/PBQA/2026/00001');
 const one2=await as('MANAGER',a=>priorBillingAction(tx,a,{action:'prior_billing_client',client_id:C}));assert.equal(one2.documents.find(d=>d.reference==='PBNK/2').payment_reference,'QZZ999');
 const lazy=(parts,...vals)=>({frag:true,parts,vals,then:(ok,no)=>tx(parts,...vals).then(ok,no)});lazy.json=tx.json;lazy.array=tx.array;
 const register=await as('MANAGER',()=>readFinanceRegisterPage(lazy,{register:'receipts',page:0,query:'HPR/PBQA/2026/00001',firm:null,previous:true,names:true,invoiceReferences:true}));assert.equal(register.total,1);assert.match(JSON.stringify(register.rows[0]),/HPR\/PBQA\/2026\/00001/);
 const report=await as('MANAGER',a=>billingReportAction(lazy,a,{action:'billing_report',report:'receipts',page:0,query:'QZZ999'}));assert.equal(report.rows.length,1);assert.equal(report.rows[0].nexus_reference,'HPR/PBQA/2026/00001');
 const x=await act('MANAGER2','payment_ref_export');assert.equal(x.rows,5);assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action='PAYMENT_REF_EXPORT'`)[0].n,3);

 // Messages: only clients with an email contact, only from a firm, only on the chosen date, only once.
 let who=await act('MANAGER','payment_ref_notice_options');assert.equal(who.rows.length,2);const alpha=who.rows.find(q=>q.client_id===C);assert.equal(alpha.contacts.length,1);assert.equal(who.rows.find(q=>q.client_id===C2).contacts.length,0);
 const today=who.today,later=new Date(Date.now()+5*864e5).toISOString().slice(0,10),pick=[{client_id:C,firm_id:F,contact_id:K}];
 const plan=(on,o={})=>act('MANAGER','payment_ref_notice_schedule',{send_on:on,confirm:true,clients:pick,...o});
 await assert.rejects(()=>plan(later,{confirm:false}),/Tick the box/);await assert.rejects(()=>plan('2020-01-01'),/today or a later/);await assert.rejects(()=>plan(later,{clients:[{client_id:C2,firm_id:F,contact_id:K}]}),/Choose an email contact/);
 await assert.rejects(()=>act('MANAGER2','payment_ref_notice_schedule',{send_on:later,confirm:true,clients:pick}),/Finance right/);
 assert.equal((await plan(later)).messages,1);await assert.rejects(()=>plan(later),/nothing new/);
 assert.equal((await tx`select * from erp_private.payment_ref_notice_take(5)`).length,0,'not before its date');
 let notes=await act('MANAGER','payment_ref_notices');assert.equal(notes.rows[0].status,'Scheduled');
 await act('MANAGER','payment_ref_notice_decide',{notice_ids:[notes.rows[0].notice_id],decision:'Cancel'});assert.equal((await act('MANAGER','payment_ref_notices')).rows[0].status,'Cancelled');
 await plan(today);const sent=[],mail={config:{from:'office@example.com',accountId:'a'.repeat(32),token:'t'},take:n=>tx`select * from erp_private.payment_ref_notice_take(${n}::integer)`,record:(n,q,z)=>tx`select erp_private.payment_ref_notice_result(${n}::uuid,${q},${z})`};
 const limit=await sendDueNotices({...mail,fetcher:async()=>new Response('{}',{status:429})});assert.equal(limit.Later,1);
 const go={...mail,fetcher:async(u,o)=>{const b=JSON.parse(o.body);sent.push(b);return Response.json({success:true,result:{delivered:[b.to],queued:[]}});}};
 assert.equal((await sendDueNotices(go)).Sent,1);assert.equal((await sendDueNotices(go)).Sent,0);assert.equal(sent.length,1);assert.equal(sent[0].to,'alpha@example.com');assert.match(sent[0].text,/HPR\/PBQA\/2026\/00001/);assert.doesNotMatch(sent[0].text,/HPR\/GEN/);
 assert.equal((await act('MANAGER','payment_ref_notices')).rows.find(n=>n.status==='Sent').sent_by_hand,false);assert.equal((await act('MANAGER','payment_ref_notice_options')).rows.some(q=>q.client_id===C),false);
 assert.equal((await frozen())[0].h,before);
});
