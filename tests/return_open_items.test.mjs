// Returns, version 2 (28 Dec 2026): Manager or Partner approval, the filing check on open items, and the Partner's written reason.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
globalThis.Deno=globalThis.Deno||{env:{get:()=>''}};
const {taxAction,taxSummary}=await import('../supabase/functions/staff-workspace-v12/tax-review-actions.ts');
const {openItemsPanel}=await import('../staff-open-items.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.array=x=>'{'+x.join(',')+'}';tx.json=x=>JSON.stringify(x);
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const activate=async pid=>{await db.exec('set session_replication_role=replica');await db.query(`update erp_private.projects set status='Active' where project_id=$1`,[pid]);await db.exec('reset session_replication_role');};
const q=(role,sql,...v)=>as(role,async()=>(await db.query(sql,v)).rows);
test('a return is approved by a Manager or Partner, and filed only without open items or with a Partner reason that covers them',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const s=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(s);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'V3QA','Fictional firm')`;
 for(const [key,cat] of [['PARTNER','PARTNER'],['MANAGER','MANAGER'],['MANAGER2','MANAGER'],['SUPERVISOR','SUPERVISOR'],['ASSISTANT','ASSISTANT'],['ASSISTANT2','ASSISTANT'],['INTERN','INTERN']]){const a=actors[key]={staff_id:id(),auth_user_id:id(),session:id(),category_code:cat};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${key},${key.toLowerCase()},${'Fictional '+key},${cat},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,legal_entity_type,entity_evidence,year_end_month,year_end_day,opening_balance_status,opening_balance_note,opening_balance_confirmed_by,opening_balance_confirmed_at) values(${C},'Fictional client',${actors.ASSISTANT.staff_id},'Limited company','Certificate of incorporation sighted',12,31,'No opening balances','New company, no opening balances',${actors.PARTNER.staff_id},now())`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,status) values(${P},${C},${F},'Fictional tax engagement','TAX-COMP',${actors.MANAGER.staff_id},'Draft')`;await activate(P);
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors.SUPERVISOR.staff_id},${F},'SUPERVISOR')`;
 const A=actors.ASSISTANT.staff_id,D=id(),T=id();
 const wp=(await q('MANAGER','select erp_private.month_open($1,$2,$3) w',P,'2026-10-01',A))[0].w,over=async()=>(await q('MANAGER','select erp_private.month_overview($1) o',P))[0].o[0],week=(await over()).weeks[0].task_id;
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${A},${F},'ASSISTANT') on conflict do nothing`;
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P},${A},'Fictional task')`;
 await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D},${C},${F},${P},${T},'Working Papers','Fictional.xlsx',${'qa/'+D},100,${'a'.repeat(64)},'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',${A})`;
 const bankId=id();await tx`insert into erp_private.client_bank_accounts(bank_account_id,client_id,bank_name,kind,gl_code,created_by) values(${bankId},${C},'Fictional Bank','Bank current','10020',${A})`;
 const batch=async(dataset,from,to,bank=null)=>{const b=id();await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by,bank_account_id) values(${b},${P},${D},${dataset},1,${dataset},${from},${to},'{}',1,1,0,0,${A},${bank})`;return b;};
 let n=0;const line=async(b,dataset,norm,code=null)=>(await tx`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized,route,category_code,account_code) values(${b},${P},${C},${dataset},${++n},${'T-'+n},'{}',${JSON.stringify(norm)},${code?2:null},${code?'EXP01':null},${code}) returning row_id`)[0].row_id;
 const raw=async set=>{await db.exec('set session_replication_role=replica');try{return await set();}finally{await db.exec('reset session_replication_role');}};
 for(const k of ['PARTNER','MANAGER'])await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[k].staff_id},${F},${k}) on conflict do nothing`;
 const newCase=async(kind,status='Submitted')=>raw(async()=>(await tx`insert into erp_private.tax_cases(project_id,kind,starts_on,ends_on,prepared_by,status,inputs,result,reviewed_by,review_snapshot) values(${P},${kind},'2026-10-01','2026-10-31',${A},${status},'{}','{}',${status==='Locked'?actors.MANAGER.staff_id:null},${status==='Locked'?'{}':null}) returning case_id`)[0].case_id);
 const read=async c=>(await tx`select * from erp_private.tax_cases where case_id=${c}`)[0],set=(c,status,snapshot=null)=>raw(()=>tx`update erp_private.tax_cases set status=${status},reviewed_by=${actors.MANAGER.staff_id},review_snapshot=${snapshot?JSON.stringify(snapshot):null} where case_id=${c}`);
 const act=(role,c,p)=>as(role,async a=>taxAction(tx,a,{case_id:c,revision:String((await read(c)).revision),...p}));

 // 1. Who approves a return: the screen's action and the database both refuse a Supervisor; returning stays open to them.
 const vat=await newCase('VAT');
 await assert.rejects(()=>act('SUPERVISOR',vat,{action:'tax_review',status:'Locked',review_note:'Fictional review'}),/A Manager or a Partner approves a return/);
 await assert.rejects(()=>as('SUPERVISOR',a=>tx`update erp_private.tax_cases set status='Locked',reviewed_by=${a.staff_id},reviewed_at=now(),review_note='Fictional review' where case_id=${vat}`),/A Manager or a Partner approves a return/);
 await act('SUPERVISOR',vat,{action:'tax_review',status:'Returned',review_note:'Fictional correction needed'});assert.equal((await read(vat)).status,'Returned');

 // 2. Three open lines and a good one. The computation refuses them until a Partner's reason covers all of them.
 const sales=await batch('Sales','2026-10-01','2026-10-31'),buy=await batch('Purchases','2026-10-01','2026-10-31'),L={};
 await raw(async()=>{L.sale=await line(sales,'Sales',{date:'2026-10-03',amount:5000,vat:800});
  L.good=await line(buy,'Purchases',{date:'2026-10-04',amount:1000,vat:160,vat_category:'16%',description:'Fictional goods',party:'Fictional supplier',invoice:'A-1'},'61030');
  L.open=await line(buy,'Purchases',{date:'2026-10-05',amount:2000,vat:320,vat_category:'16%',description:'Fictional goods',party:'Fictional supplier',invoice:'A-2'});
  await tx`insert into erp_private.tax_row_reviews(row_id,project_id,source_revision,decision,deductible_percentage,reason,reviewed_by) select row_id,project_id,revision,case when dataset='Sales' then 'Confirmed' else 'Eligible' end,case when dataset='Sales' then 0 else 100 end,'Fictional review',${actors.SUPERVISOR.staff_id} from erp_private.workbook_rows`;});
 const summary=async c=>as('PARTNER',async()=>taxSummary(tx,await read(c)));
 let s=await summary(vat);assert.equal(s.open_items.count,1);assert.equal(s.open_items.covered,false);assert.ok(s.issues.some(x=>/need mapping/.test(x)));assert.equal(s.result.open_items,undefined);
 const give=(role,c,reason='The filing date is today and the supplier has not answered')=>act(role,c,{action:'tax_open_items',reason});
 await assert.rejects(()=>give('MANAGER',vat),/Only a Partner/);await assert.rejects(()=>give('SUPERVISOR',vat),/Only a Partner/);await assert.rejects(()=>give('PARTNER',vat,'Too short'),/20 to 2,000/);
 assert.equal((await give('PARTNER',vat)).items,1);
 const input=x=>Number(x.result.eligible_input??x.result.input??0);
 s=await summary(vat);assert.ok(!s.issues.some(x=>/need mapping/.test(x)),'the open line no longer stops the working');
 const openRow=s.rows.find(r=>r.row_id===L.open),goodRow=s.rows.find(r=>r.row_id===L.good);
 assert.equal(openRow.left_open,true);assert.equal(openRow.approved_for_return,false);assert.equal(openRow.claimed_vat,0,'an open line is never claimed');assert.equal(goodRow.left_open,undefined);assert.equal(goodRow.claimed_vat,160);
 assert.equal(input(s),160);assert.equal(s.result.open_items.count,1);assert.equal(s.result.open_items.vat_not_claimed,320);assert.match(s.result.open_items.reason,/supplier has not answered/);assert.equal(s.result.open_items.given_by,'Fictional PARTNER');
 assert.equal((await tx`select account_code from erp_private.workbook_rows where row_id=${L.open}`)[0].account_code,null,'the reason maps and posts nothing');
 // The other checks of the return are still there.
 assert.ok(s.issues.some(x=>/sales and bank reconciliation/.test(x)));
 // A new item after the reason needs a new reason.
 await raw(async()=>{L.late=await line(buy,'Purchases',{date:'2026-10-06',amount:100,vat:16,vat_category:'16%',description:'Fictional goods',party:'Fictional supplier',invoice:'A-3'});});
 s=await summary(vat);assert.equal(s.open_items.uncovered,1);assert.equal(s.open_items.covered,false);assert.ok(s.issues.some(x=>/2 purchase\/expenditure rows need mapping/.test(x)));

 // 3. The filing gate itself, with the written client approval gate set aside for the test.
 await db.exec('alter table erp_private.tax_cases disable trigger tax_case_client_approval');
 const file=c=>as('MANAGER',()=>tx`update erp_private.tax_cases set status='Filed',filing_date='2026-11-10' where case_id=${c}`);
 await set(vat,'Locked',{rows:[{row_id:L.good,claimed_vat:160}]});
 await assert.rejects(()=>file(vat),/1 open item\(s\) must be closed before this return is recorded as filed/);
 await give('PARTNER',vat,'The filing date is today; both suppliers are still to answer');
 await set(vat,'Locked',{rows:[{row_id:L.good,claimed_vat:160},{row_id:L.open,claimed_vat:320}]});
 await assert.rejects(()=>file(vat),/claimed in the approved figures/);await assert.rejects(()=>give('PARTNER',vat),/already claimed in the approved figures/);
 await set(vat,'Locked',{rows:[{row_id:L.good,claimed_vat:160}]});await file(vat);assert.equal((await read(vat)).status,'Filed');
 await assert.rejects(()=>give('PARTNER',vat),/already filed/);
 assert.equal((await tx`select count(*)::int n from erp_private.filing_open_item_overrides`)[0].n,2);await assert.rejects(()=>tx`update erp_private.filing_open_item_overrides set reason='Something else entirely, changed'`,/never changed/);await assert.rejects(()=>tx`delete from erp_private.filing_open_item_overrides`,/never changed/);
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action='FILING_WITH_OPEN_ITEMS'`)[0].n,2);

 // 4. Payroll returns do not wait for purchase items. An income tax return does, and files once they are closed.
 const paye=await newCase('PAYE','Locked');await file(paye);assert.equal((await read(paye)).status,'Filed');
 const tot=await newCase('TOT','Locked');await assert.rejects(()=>file(tot),/2 open item\(s\)/);
 await raw(()=>tx`update erp_private.workbook_rows set route=2,category_code='EXP01',account_code='61030' where row_id in(${L.open},${L.late})`);await file(tot);
 await assert.rejects(async()=>give('PARTNER',await newCase('MRI')),/No item is open/);
 await assert.rejects(()=>q('INTERN','select erp_private.filing_items_state($1) s',tot).then(r=>{if(r[0].s===null)throw Error('hidden');}),/hidden/);

 // 5. The screen.
 const ui={esc:x=>String(x??''),money:x=>String(x),shortDate:x=>String(x).slice(0,10),button:(a,l)=>`<button data-a="${a}">${l}</button>`},one={count:1,uncovered:1,covered:false,claimed:0,vat:16,items:[{kind:'Line not mapped',on:'2026-10-06',amount:100,detail:'Fictional'}],override:null};
 assert.match(openItemsPanel({items:one,c:{status:'Draft',case_id:'x'},partner:true,...ui}),/Go ahead with open items/);assert.doesNotMatch(openItemsPanel({items:one,c:{status:'Draft',case_id:'x'},partner:false,...ui}),/<button/);
 assert.match(openItemsPanel({items:{...one,uncovered:0,covered:true,override:{reason:'Fictional reason',given_by:'P',given_at:'2026-11-01',count:1}},c:{status:'Locked',case_id:'x'},partner:true,...ui}),/VAT KES 16 on these lines is not claimed/);
 assert.equal(openItemsPanel({items:{...one,count:0,items:[]},c:{status:'Draft'},partner:true,...ui}),'');assert.equal(openItemsPanel({items:null,c:{},partner:true,...ui}),'');
});
