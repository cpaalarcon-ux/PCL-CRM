import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {mapAllAccounts} from './helpers/client-mappings.mjs';
import {approveChart} from './helpers/chart-and-posting.mjs';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {autoMapAction}=await import('../supabase/functions/staff-workspace-v12/auto-map.ts');
const {firmRoutingAction}=await import('../supabase/functions/staff-workspace-v12/firm-routing-actions.ts');
const {clientSetupReviewAction}=await import('../supabase/functions/staff-workspace-v12/client-setup-review-actions.ts');
const {linkHtml}=await import('../staff-setup-tasks.mjs');
const {mappingRunsView,runState}=await import('../staff-mapping-runs.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),D=id(),B=id(),T=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const auto=(role,p)=>as(role,a=>autoMapAction(tx,a,{project_id:P,...p}));
const fr=(role,p)=>as(role,a=>firmRoutingAction(tx,a,p));

test('standard pairs map from the approved charts; every line of a run is accounted for; stock waits for its method; a method that is missing becomes a task',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'VCQA','Fictional stock firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional Mlima Traders',${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional Mlima project','TAX-COMP',${actors.MANAGER.staff_id})`;
 for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;
 await mapAllAccounts(tx,as,C);
 await approveChart(tx,{C,prepared:actors.MANAGER.staff_id,reviewed:actors.PARTNER.staff_id});
 await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional verified incorporation',year_end_month=12,year_end_day=31 where client_id=${C}`;
 const W=id();await tx`insert into erp_private.client_activities(activity_id,client_id,activity_code,is_primary,pack_code,activity_name,income_stream,effective_from,evidence,created_by) values(${W},${C},'wholesale',true,'Wholesale','Wholesale trade','Business','2026-01-01','Fictional evidence',${actors.MANAGER.staff_id})`;
 await tx`insert into erp_private.staff_firm_access(staff_id,firm_id) select ${actors.MANAGER.staff_id},${F} on conflict do nothing`;
 await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D},${C},${F},${P},'Import Sources','Fictional.xlsx',${'qa/'+D},100,${'a'.repeat(64)},'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',${actors.ASSISTANT.staff_id})`;
 await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${B},${P},${D},'Purchases',1,'Purchases','2026-09-01','2026-09-30','{}',9,9,0,0,${actors.ASSISTANT.staff_id})`;
 let n=1;const mk=(key,routing,tb,amount=1000,date='2026-09-10')=>tx`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized) values(${B},${P},${C},'Purchases',${++n},${'SP-'+key},'{}',${tx.json({date,amount,invoice:'SP-'+key,party:'Fictional supplier',description:'Fictional goods',vat_category:'16%',routing_code:routing,tb_code:tb})})`;
 const get=key=>tx`select * from erp_private.workbook_rows where row_key=${'SP-'+key}`.then(r=>r[0]);
 const paged=(extra={})=>auto('ASSISTANT',{action:'workbook_auto_map_purchases',...extra});
 await mk('EXP','EXP08','62500',100.25);await mk('GOODS','STOCK','50000',200);await mk('RAW','STOCK','50010',300);await mk('TYPO','TOCK','50000',400);await mk('ADJ','STOCK','50110',500);await mk('BAD','EXP08','50000',600);await mk('NONE','','',700);

 // 1. Standard pairs map; a misspelt code, a wrong pair, a stock adjustment account and a line with no codes do not.
 const one=await paged();assert.equal(one.next_cursor,null);assert.equal(one.mapped,3);assert.equal(one.valuation_pending,2);assert.ok(one.run_id);
 const exp=await get('EXP');assert.equal(exp.account_code,'62500');assert.equal(exp.review_details.mapping_confirmation.routing_map_scope,'Chart');assert.ok(exp.review_details.mapping_confirmation.client_chart_version_id);assert.equal(exp.review_details.valuation_pending,undefined);
 const goods=await get('GOODS');assert.equal(goods.account_code,'50000');assert.equal(goods.review_details.valuation_pending,true,'classified before the method is set');
 const raw=await get('RAW');assert.equal(raw.account_code,'50010','a wholesaler needs no construction job');assert.equal(raw.review_details.construction_job,undefined);
 const typo=await get('TYPO');assert.equal(typo.account_code,null);assert.equal(typo.review_details.auto_map_note.code,'ROUTING_CODE_MISSPELT');assert.match(typo.review_details.auto_map_note.reason,/STOCK was probably meant/);
 assert.equal((await get('ADJ')).review_details.auto_map_note.code,'STOCK_ADJUSTMENT_CODE');
 for(const k of ['ADJ','BAD','NONE'])assert.equal((await get(k)).account_code,null,k);

 // 2. Every line and amount of the run is accounted for, with its reason before and after.
 const runs=await auto('ASSISTANT',{action:'workbook_mapping_runs'});assert.equal(runs.runs.length,1);const r1=runs.runs[0];
 assert.deepEqual([r1.opening_lines,r1.new_lines,r1.mapped_lines,r1.closing_lines,r1.line_difference].map(Number),[7,0,3,4,0]);
 assert.deepEqual([r1.opening_amount,r1.mapped_amount,r1.closing_amount,r1.amount_difference].map(Number),[2800.25,600.25,2200,0]);
 assert.equal((await tx`select count(*)::int n from erp_private.mapping_run_lines where run_id=${one.run_id}`)[0].n,7);
 assert.deepEqual(runState(r1),{ok:true,text:'Lines and amounts agree'});
 const html=mappingRunsView(runs.runs);assert.match(html,/Routing code misspelt/);assert.match(html,/Mapped, valuation pending/);assert.match(html,/2,800\.25/);
 assert.equal(runState({...r1,line_difference:1,amount_difference:5}).ok,false);assert.equal(runState({...r1,finished_at:null}).ok,false);
 const two=await paged();assert.equal(two.mapped,0,'running it again changes nothing');
 const again=(await auto('ASSISTANT',{action:'workbook_mapping_runs'})).runs[0];assert.deepEqual([again.opening_lines,again.mapped_lines,again.closing_lines].map(Number),[4,0,4]);assert.ok(again.reasons.some(x=>x.before==='ROUTING_CODE_MISSPELT'&&x.after==='ROUTING_CODE_MISSPELT'));
 await assert.rejects(()=>paged({run_id:one.run_id}),/has finished/,'a finished run is never added to');
 await assert.rejects(()=>tx`delete from erp_private.mapping_run_lines where run_id=${one.run_id}`);

 // 2b. A credit note of the year before the opening balances never stops the rest of the run: waiting for a decision it is an exception, approved it is no longer an unmapped line (20270306100000).
 await mk('PRIOR','EXP08','62500',-80);await mk('AFTER','EXP08','62500',90);const old=await get('PRIOR'),adj=id();
 await tx`insert into erp_private.prior_period_adjustments(adjustment_id,client_id,project_id,row_id,voucher_ref,original_invoice,original_invoice_date,opening_date,treatment,net_in_opening_tb,reason,proposed_by) values(${adj},${C},${P},${old.row_id},'SP-PRIOR','OLD-1','2025-11-04','2026-01-01','ALREADY_IN_OPENING_TB',true,'Fictional: already in the opening balances',${actors.MANAGER.staff_id})`;
 const waiting=await paged();assert.equal(waiting.mapped,1);assert.equal((await get('AFTER')).account_code,'62500');assert.equal((await get('PRIOR')).account_code,null);assert.equal((await get('PRIOR')).review_details.auto_map_note.code,'PRIOR_YEAR_WAITING');
 const settled=()=>as('ASSISTANT',()=>tx`select erp_private.prior_year_settled(${old.row_id}) s`).then(r=>r[0].s);assert.equal(await settled(),false);
 await tx`update erp_private.prior_period_adjustments set status='APPROVED',decided_by=${actors.PARTNER.staff_id},decided_at=now(),decision_reason='Fictional: agreed to the opening balances' where adjustment_id=${adj}`;
 assert.equal(await settled(),true);await paged();
 const without=(await auto('ASSISTANT',{action:'workbook_mapping_runs'})).runs[0];assert.deepEqual([without.opening_lines,without.closing_lines,without.line_difference].map(Number),[4,4,0]);
 await assert.rejects(()=>as('MANAGER',()=>tx`update erp_private.workbook_rows set route=2,category_code='EXP08',account_code='62500' where row_id=${old.row_id}`),/before the opening balances/,'the refusal itself is unchanged');

 // 3. A line waiting for valuation cannot be posted, by any route, until the method is set and fits.
 const per=(await tx`insert into erp_private.ledger_periods(project_id,client_id,handling_firm_id,starts_on,ends_on,entity_type,entity_evidence,created_by) values(${P},${C},${F},'2026-01-01','2026-12-31','Limited company','Fictional evidence',${actors.MANAGER.staff_id}) returning period_id`)[0];
 const journal=(await tx`insert into erp_private.ledger_journals(period_id,project_id,kind,journal_date,reference,evidence,prepared_by,last_prepared_by) values(${per.period_id},${P},'Purchases','2026-09-10','SP-1','Fictional supporting evidence',${actors.MANAGER.staff_id},${actors.MANAGER.staff_id}) returning journal_id`)[0].journal_id;
 const post=row=>tx`insert into erp_private.ledger_sources(source_kind,source_key,journal_id,project_id) values('Workbook row',${row.row_id},${journal},${P})`;
 const tried=async row=>{await db.exec('begin');try{await post(row);await db.exec('commit');return 'taken';}catch(e){await db.exec('rollback');return e.message;}};
 assert.match(await tried(goods),/valuation pending\. A Manager sets the client's stock method first/);
 // The missing method is a task for a Manager of the firm; it is made once.
 assert.equal((await tx`select erp_private.stock_method_tasks_run() n`)[0].n,1);assert.equal((await tx`select erp_private.stock_method_tasks_run() n`)[0].n,0);
 const item=(await tx`select * from erp_private.stock_method_tasks where client_id=${C}`)[0];
 assert.equal(item.owner_id,actors.MANAGER.staff_id);assert.equal(item.reason,'No method set');assert.equal(item.done_at,null);
 assert.match((await tx`select message from erp_private.notifications where recipient_id=${actors.MANAGER.staff_id} and event_key like 'stock-method:%'`)[0].message,/Confirm the stock method of Fictional Mlima Traders: 4 stock/);
 const queued=(await as('MANAGER',a=>clientSetupReviewAction(tx,a,{action:'client_setup_tasks_read'}))).tasks.find(x=>x.kind==='stock_method');
 assert.equal(queued.needs_me,true);assert.match(queued.detail,/Fictional MANAGER, due .*Nexus does not change the method/);assert.match(linkHtml(queued,{leader:true}),/data-/);
 assert.equal((await tx`select count(*)::int n from erp_private.accounting_policies where client_id=${C}`)[0].n,0,'no method is chosen');
 await tx`insert into erp_private.accounting_policies(client_id,inventory_method,notes,configured_by) values(${C},'Perpetual','Fictional stock policy',${actors.MANAGER.staff_id})`;
 assert.match(await tried(goods),/does not fit the client's stock method/);
 await mk('PERP','STOCK','50000',50);const p=await paged();assert.equal(p.mapped,0);assert.equal((await get('PERP')).review_details.auto_map_note.code,'STOCK_METHOD_DIFFERS');
 await tx`update erp_private.accounting_policies set inventory_method='Periodic' where client_id=${C}`;
 assert.equal(await tried(goods),'taken');
 assert.equal((await paged()).mapped,1);assert.equal((await get('PERP')).review_details.valuation_pending,undefined,'the method is known now');
 await tx`select erp_private.stock_method_tasks_run()`;
 assert.ok((await tx`select done_at from erp_private.stock_method_tasks`)[0].done_at,'finished by itself once the method fits');

 // 4. A client can opt out of a standard pair, and a withdrawn approval does not come back through the charts.
 const list=await fr('MANAGER',{action:'routing_map_firm_client',client_id:C});assert.ok(list.standard.some(x=>x.routing_code==='EXP08'&&x.item_code==='62500'&&x.rows===3));
 await assert.rejects(()=>fr('MANAGER',{action:'routing_map_firm_except',client_id:C,routing_code:'EXP08',item_code:'50000',effective_from:'2026-01-01',reason:'Not a pair this client uses'}),/does not use/);
 await fr('MANAGER',{action:'routing_map_firm_except',client_id:C,routing_code:'EXP08',item_code:'62500',effective_from:'2026-01-01',reason:'Bank charges are recharged for this client'});
 await mk('OUT','EXP08','62500');assert.equal((await paged()).mapped,0);assert.equal((await get('OUT')).account_code,null);
 assert.equal((await tx`select count(*)::int n from erp_private.ledger_journals j where j.project_id=${P} and j.journal_id<>${journal}`)[0].n,0,'mapping posts nothing by itself');
});
