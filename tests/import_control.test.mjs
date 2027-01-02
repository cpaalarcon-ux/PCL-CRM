// Import control (31 Dec 2026): rehearsal of an upload, import register, file against Nexus, one save for several VAT months and the standard change of a stock code. Made-up data only.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {mapAllAccounts} from './helpers/client-mappings.mjs';import {approveChart} from './helpers/chart-and-posting.mjs';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const V='../supabase/functions/staff-workspace-v12/';
const {accountingAction}=await import(V+'accounting-actions.ts'),{importControlAction}=await import(V+'import-control-actions.ts'),{workbookAction}=await import(V+'workbook-actions.ts'),{routingMapAction}=await import(V+'routing-map-actions.ts'),{firmRoutingAction}=await import(V+'firm-routing-actions.ts'),{autoMapAction}=await import(V+'auto-map.ts'),{improvementAction}=await import(V+'improvement-actions.ts');
const {purchaseUploadHeaders}=await import(V+'purchase-upload.mjs');
const rules=await import(V+'import-control-rules.mjs'),screen=await import('../staff-inventory-options.mjs'),ui=await import('../staff-import-control.mjs'),{translationPanel}=await import('../staff-routing-map.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
let sp=0;tx.savepoint=async fn=>{const n='sp'+(++sp);await db.exec('savepoint '+n);try{const r=await fn(tx);await db.exec('release savepoint '+n);return r;}catch(e){await db.exec('rollback to savepoint '+n);await db.exec('release savepoint '+n);throw e;}};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const files=new Map(),storage={download:async key=>files.has(key)?{data:new Blob([files.get(key)])}:{error:{message:'missing'}}};
const ctl=(role,p)=>as(role,a=>importControlAction(tx,a,p,storage)),load=(role,p)=>as(role,a=>workbookAction(tx,a,p,storage)),acc=(role,p)=>as(role,a=>accountingAction(tx,a,{project_id:P,...p}));
const n1=async sql=>Number((await db.query(sql)).rows[0].n);

test('the rules: stock codes, months, register states and the comparison always add up',()=>{
 assert.equal(rules.stockTranslation('50000','Perpetual'),'10190');assert.equal(rules.stockTranslation('10200','Periodic'),'50010');assert.equal(rules.stockTranslation('50000','Periodic'),null);
 for(const code of ['50020','50110','10210','61010'])assert.equal(rules.stockTranslation(code,'Perpetual'),null,code+' has no twin');
 assert.deepEqual(screen.STOCK_PAIRS,rules.STOCK_PAIRS.map(x=>[...x]),'the page and the server know the same pairs');
 const approved=[{status:'Active',routing_code:'STOCK',item_code:'50000',erp_account_code:'10190',effective_from:'2026-02-01',effective_to:null}],line={routing_code:'TOCK',tb_code:'50000',to:'10190'};
 for(const r of [rules,screen]){assert.equal(r.stockCodeChanges('50000','10190'),true);assert.equal(r.stockCodeChanges('10200','50010'),true);assert.equal(r.stockCodeChanges('50000','50010'),false,'which purchase account is a correction of the line');assert.equal(r.stockCodeChanges('61010','10190'),false);
  assert.ok(r.stockChangeApproval(approved,{...line,date:'2026-02-01'}),'the stock code decides; a misspelt routing code is never made a mapping of its own');assert.equal(r.stockChangeApproval(approved,{...line,date:'2026-01-31'}),null,'not before its first date');assert.equal(r.stockChangeApproval([{...approved[0],status:'Draft'}],{...line,date:'2026-02-01'}),null);}
 const m=rules.byMonth([{normalized:{return_month:'2026-02-01',amount:0.1,vat:0}},{normalized:{return_month:'2026-01-01',amount:5}},{normalized:{return_month:'2026-02-01',amount:0.2}}]);
 assert.deepEqual(m.map(x=>[x.period,x.rows.length,x.net]),[['2026-01-01',1,5],['2026-02-01',2,0.3]]);
 const b={batch_id:'b',source_count:3,new_count:2,duplicate_count:0,rejected_count:1,active:2};
 assert.equal(rules.registerState({}).state,'Not imported');assert.equal(rules.registerState({...b,refused_open:1}).state,'Lines refused');assert.equal(rules.registerState({...b,pending:1}).state,'Waiting for details');assert.equal(rules.registerState(b).state,'Complete');
 assert.equal(rules.registerState({...b,active:1}).state,'Counts differ');assert.equal(rules.registerState({...b,batch_archived:true}).state,'Removed');
 const months=rules.monthSummary([{period_start:'2026-01-01',dataset:'Purchases',state:'Complete',active:2,net:10,vat:1}],['2026-01','2026-02']);assert.deepEqual(months.map(x=>x.state),['In','No source']);
 const c=rules.compareSource({file:[...[{row:2,net:10,vat:1.6},{row:3,net:5,vat:null},{row:4,net:7,vat:0},{row:5,net:1,vat:0},{row:6,net:2,vat:0}].map(x=>({...x,invoice:'I-'+x.row})),{row:7,net:25,vat:null}],active:[{source_row:2,net:'10',vat:'1.6'},{source_row:3,net:'6',vat:null},{source_row:9,net:'4',vat:'0'}],refused:[{source_row:4,reason:'No PIN'}],elsewhere:[{source_row:5,net:1,reason:'Other file'}]});
 assert.deepEqual(Object.fromEntries(Object.entries(c.groups).map(([k,g])=>[k,g.lines])),{imported:1,different:1,waiting:0,refused:1,earlier:1,missing:1});
 assert.equal(Object.values(c.groups).reduce((s,g)=>s+g.net,0),c.total.net);assert.equal(c.total.net,25);assert.deepEqual(c.aside,{lines:1,net:25,rows:[7]},'a total line is not a purchase');assert.equal(c.extra.lines,1);assert.equal(c.agrees,false);
});

test('from an upload to a mapped month, with nothing hidden and nothing saved by a check',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'ICQA','Fictional import firm')`;
 for(const role of ['PARTNER','MANAGER','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2030-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,kra_pin,owner_staff_id) values(${C},'Fictional Mlima Stores','P000000009Z',${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional 2026 bookkeeping','TAX-COMP',${actors.MANAGER.staff_id})`;
 for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;
 const T=id();await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P},${actors.ASSISTANT.staff_id},'Fictional purchase capture')`;
 await mapAllAccounts(tx,as,C);await approveChart(tx,{C,prepared:actors.MANAGER.staff_id,reviewed:actors.PARTNER.staff_id});
 const W=id();await tx`insert into erp_private.client_activities(activity_id,client_id,activity_code,is_primary,pack_code,activity_name,income_stream,effective_from,evidence,created_by) values(${W},${C},'wholesale',true,'Wholesale','Wholesale trade','Business','2026-01-01','Fictional evidence',${actors.MANAGER.staff_id})`;
 await tx`insert into erp_private.accounting_policies(client_id,inventory_method,notes,configured_by) values(${C},'Perpetual','Fictional stock policy',${actors.MANAGER.staff_id})`;
 const line=(invoice,net,{vat=(net*.16).toFixed(2),date='2026-01-10',codes=['STOCK','50000'],orig=['','']}={})=>['Local','P000000001A','Fictional supplier',date,invoice,'Fictional goods','',net,vat,'',...orig,...codes].join(',');
 const doc=async(name,lines)=>{const D=id(),key='qa/'+D;files.set(key,purchaseUploadHeaders.map(h=>h.includes(',')?`"${h}"`:h).join(',')+'\n'+lines.map(l=>{const v=l.split(',');if(v[9]==='')v[9]=(Number(v[7])+Number(v[8])).toFixed(2);return v.join(',');}).join('\n')+'\n');
  await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D},${C},${F},${P},${T},'Import Sources',${name},${key},100,${D.replaceAll('-','').padEnd(64,'a')},'text/csv',${actors.ASSISTANT.staff_id})`;return D;};
 const jan=await doc('Fictional January.csv',[line('A-1',1000),line('A-2',2000),line('BAD',500,{vat:'1.00'}),line('CN-1',-100),',,,,,,,3400,,3400,,,,']),feb=await doc('Fictional February.csv',[line('A-1',1000,{date:'2026-01-10'}),line('A-2',2500),line('B-1',300,{date:'2026-02-03'})]);
 const unused=await doc('Fictional March.csv',[line('M-1',10,{date:'2026-03-01'})]);
 const args=(D,m,extra={})=>({document_id:D,upload_format:'PCL-PURCHASES-1',header_row:1,vat_category:'16%',period_start:`2026-0${m}-01`,period_end:`2026-0${m}-28`,confirmed_client_id:C,allow_pending_credit_details:true,...extra});

 // 1. The rehearsal answers like the import and keeps nothing.
 const dry=await ctl('ASSISTANT',{...args(jan,1),action:'workbook_dry_run'});
 assert.equal(dry.rehearsal,true);assert.deepEqual([dry.sheets[0].new_count,dry.sheets[0].rejected_count,dry.sheets[0].pending_count],[2,2,1]);assert.equal(dry.sheets[0].batch_id,undefined);
 for(const table of ['workbook_rows','workbook_batches','workbook_rejections','workbook_import_requests','mapping_runs'])assert.equal(await n1(`select count(*)::int n from erp_private.${table}`),0,table+' is untouched');
 assert.equal(await n1(`select count(*)::int n from erp_private.document_access_events`),1,'reading the file is still recorded');
 await assert.rejects(ctl('ASSISTANT',{...args(jan,1,{confirmed_client_id:P}),action:'workbook_dry_run'}),/Confirm the legal client/);
 const real=await load('ASSISTANT',{...args(jan,1),action:'workbook_commit'});assert.deepEqual([real.new_count,real.rejected_count,real.pending_count],[2,2,1],'the import does what the rehearsal said');

 // 2. A second file with a line already imported, one that conflicts and one that is new: both values are shown.
 const second=(await ctl('ASSISTANT',{...args(feb,1),action:'workbook_dry_run'})).sheets[0];
 assert.deepEqual([second.new_count,second.duplicate_count,second.rejected_count],[0,1,2]);assert.equal(second.same_lines[0].invoice,'A-1');
 const clash=second.rejections.find(x=>x.existing);assert.equal(Number(clash.existing.net),2000);assert.equal(Number(clash.file.net),2500);assert.equal(clash.existing.month,'2026-01');
 const html=ui.rehearsalView({sheets:[second]});assert.match(html,/Nothing has been saved/);assert.match(html,/2,500\.00/);assert.match(html,/January 2026/);
 const other=await load('ASSISTANT',{...args(feb,2),action:'workbook_commit'});assert.equal(other.new_count,1);assert.equal(other.rejected_count,2,'an invoice of January is not taken again in February');

 // 3. The register: every source, its state and the months, with a missing month never shown as nil.
 const reg=await ctl('ASSISTANT',{action:'workbook_import_register',project_id:P});assert.equal(reg.year,'2026');assert.equal(reg.rows.length,2);
 const j=reg.rows.find(x=>x.file_name==='Fictional January.csv'),f2=reg.rows.find(x=>x.file_name==='Fictional February.csv');
 assert.deepEqual([j.state,j.active,j.refused_open,j.pending,j.net],['Lines refused',2,1,1,3000]);assert.equal(f2.refused_open,1,'A-1 is in Nexus with the same amount, so only the changed A-2 is open');
 assert.deepEqual(reg.unused.map(x=>[x.document_id,x.state]),[[unused,'Not imported']]);assert.equal(reg.months.length,12);assert.deepEqual(reg.months.slice(0,3).map(x=>x.state),['Check','Check','No source']);assert.equal(reg.months[0].unmapped,3000);
 assert.match(ui.monthsTable(reg.months),/This is not a nil month/);assert.match(ui.registerTable([...reg.unused,...reg.rows]),/Compare with the file/);

 // 4. A file against Nexus, from the stored file.
 const cmp=await ctl('ASSISTANT',{action:'workbook_source_compare',batch_id:j.batch_id});assert.equal(cmp.agrees,true);assert.equal(cmp.complete,false);assert.deepEqual([cmp.total.lines,cmp.groups.imported.lines,cmp.groups.refused.lines,cmp.groups.waiting.lines],[4,2,1,1]);
 assert.match(ui.compareView(cmp),/accounted for/);

 // 5. The stock code of the other method: named, proposed once, approved by a Partner, then mapped. The file's code stays on the line.
 const rows=()=>tx`select * from erp_private.workbook_rows order by normalized->>'invoice'`;
 let all=await rows();assert.equal(all.length,3);assert.equal(all[0].review_details.auto_map_note.code,'STOCK_METHOD_DIFFERS');assert.match(all[0].review_details.auto_map_note.reason,/10190/);
 const map=(role,p)=>as(role,a=>routingMapAction(tx,a,{client_id:C,...p})),waiting=()=>as('PARTNER',a=>firmRoutingAction(tx,a,{action:'routing_map_firm_waiting'}));
 // Lines checked before the rule had its own name carry an older note; they are found by the stock method on the invoice date.
 await tx`update erp_private.workbook_rows set review_details=jsonb_set(review_details,'{auto_map_note}',${tx.json({code:'MAPPING_REFUSED',reason:'Use the inventory account'})}::jsonb) where normalized->>'invoice' in ('A-1','B-1')`;all=await rows();
 const queue=await map('MANAGER',{action:'routing_map_suggestions'});assert.deepEqual(queue.translations.map(x=>[x.tb_code,x.to_code,x.rows,x.net]),[['50000','10190',3,3300]]);assert.match(translationPanel(queue),/Propose this change/);
 assert.equal((await waiting()).projects.length,0,'nothing is ready before the approval');
 await assert.rejects(map('ASSISTANT',{action:'routing_map_translate_propose',routing_code:'STOCK',tb_code:'50000'}),/Manager or Partner proposes/);
 assert.equal((await map('MANAGER',{action:'routing_map_translate_propose',routing_code:'STOCK',tb_code:'50000'})).saved,1);
 assert.equal((await n1(`select count(*)::int n from erp_private.workbook_rows where account_code is not null`)),0,'a proposal maps nothing');
 const draft=(await tx`select routing_id from erp_private.client_routing_map`)[0];

 // 6. One save for two VAT months. A code outside the standard change needs a reason; a refused month leaves the other one saved.
 const pick=r=>({row_id:r.row_id,revision:r.revision}),base={action:'workbook_map_periods',mapping_options_version:1,route:1,account_code:'10190',activity_id:W,inventory_use:'Goods for resale',stock_class:'General merchandise'};
 await as('MANAGER',a=>accountingAction(tx,a,{action:'accounting_stock_category_add',project_id:P,activity_id:W,inventory_use:'Goods for resale',stock_class:'General merchandise'}));
 const exp=(await tx`select code,category_code from erp_private.account_catalog where route=2 and status='Active' and not is_legacy order by code limit 1`)[0];
 const wrong=await acc('ASSISTANT',{action:'workbook_map_periods',mapping_options_version:1,route:2,category:exp.category_code,account_code:exp.code,rows:all.map(pick)});
 assert.equal(wrong.count,0);assert.ok(wrong.periods.every(x=>x.status==='Refused'&&/Say why/.test(x.reason)),JSON.stringify(wrong.periods));
 await assert.rejects(acc('ASSISTANT',{...base,route:3,rows:all.map(pick)}),/one month at a time/);await assert.rejects(acc('ASSISTANT',{...base,rows:all.map(pick),periods:['2026-09-01']}),/VAT months/);
 // Nobody can use the other code before the Partner approves it, by hand either: not from the screen, and not past it.
 const early=await acc('MANAGER',{...base,rows:all.map(pick)});assert.equal(early.count,0);assert.ok(early.periods.every(x=>/no approved change lets this client use 10190/.test(x.reason)),JSON.stringify(early.periods));
 await assert.rejects(tx`update erp_private.workbook_rows set route=1,category_code=(select category_code from erp_private.account_catalog where code='10190'),account_code='10190' where row_id=${all[0].row_id}`,/a Partner approves it first/);
 await assert.rejects(as('MANAGER',a=>improvementAction(tx,a,{action:'v3_client_account_mapping_add',client_id:C,source_account_code:'50000',source_account_name:'Purchases',erp_account_code:'10190',effective_from:'2026-01-01'})),/change of stock code/);
 const before=(await map('PARTNER',{action:'routing_map_suggestions'}));assert.match(translationPanel(before),/data-rm="approve"/);assert.deepEqual(before.translations[0].months.map(x=>[x.month,x.rows]),[['2026-01',2],['2026-02',1]]);assert.equal(before.translations[0].closed,0);
 assert.doesNotMatch(translationPanel(await map('MANAGER',{action:'routing_map_suggestions'})),/data-rm="approve"/);
 await map('PARTNER',{action:'routing_map_approve',routing_id:draft.routing_id,revision:1});assert.deepEqual((await waiting()).projects.map(x=>[x.project_id,x.rows]),[[P,3]]);
 const some=await acc('ASSISTANT',{...base,rows:all.map(pick),periods:['2026-02-01']});
 assert.deepEqual(some.periods.map(x=>[x.period,x.status,x.mapped]),[['2026-01-01','Left out',0],['2026-02-01','Mapped',1]],JSON.stringify(some.periods));
 all=await rows();const b1=all.find(x=>x.normalized.invoice==='B-1');assert.equal(b1.account_code,'10190');assert.equal(b1.normalized.tb_code,'50000','the uploaded code is kept');assert.equal(b1.review_details.code_override.basis,'Client stock method');assert.equal(b1.review_details.mapping_confirmation.routing_map_id,draft.routing_id,'the line names the approved change');
 const stale=await acc('ASSISTANT',{...base,rows:all.map(r=>({...pick(r),revision:r.normalized.invoice==='A-1'?999:r.revision}))});
 assert.deepEqual(stale.periods.map(x=>x.status),['Refused','Mapped'],JSON.stringify(stale.periods));assert.equal((await rows()).filter(x=>x.account_code).length,1,'the refused month left nothing behind');
 // With a reason the same rows can go to an expense account, and the reason is on the line.
 const a2=all.find(x=>x.normalized.invoice==='A-2');await acc('ASSISTANT',{action:'workbook_map_bulk',mapping_options_version:1,route:2,category:exp.category_code,account_code:exp.code,rows:[pick(a2)],override_reason:'Fictional: used in the shop, delivery note 12'});
 const o=(await rows()).find(x=>x.row_id===a2.row_id).review_details.code_override;assert.equal(o.basis,'Chosen by staff');assert.match(o.reason,/delivery note 12/);assert.equal(o.uploaded_tb_code,'50000');

 // 7. After the Partner approves the change, the line that still waits is ready and maps by itself.
 assert.deepEqual((await waiting()).projects.map(x=>[x.project_id,x.rows]),[[P,1]]);
 const auto=await as('ASSISTANT',a=>autoMapAction(tx,a,{action:'workbook_auto_map_purchases',project_id:P}));assert.equal(auto.mapped,1);assert.equal((await rows()).find(x=>x.normalized.invoice==='A-1').account_code,'10190');
 assert.equal((await map('MANAGER',{action:'routing_map_suggestions'})).translations.length,0);
 assert.equal(await n1(`select count(*)::int n from erp_private.ledger_journals`),0,'nothing was posted');

 // 8. A file kept under another person's task is still listed for an Assistant, without its name and never as complete when credits wait.
 await tx`update erp_private.documents set task_id=null where document_id=${jan}`;
 const seen=(await ctl('ASSISTANT',{action:'workbook_import_register',project_id:P})).rows.find(x=>x.batch_id===j.batch_id);assert.equal(seen.file_name,'File of another task');assert.equal(seen.pending,1);assert.doesNotMatch(ui.registerTable([seen],{only:'all'}),/Compare with the file/);
 await assert.rejects(ctl('ASSISTANT',{action:'workbook_source_compare',batch_id:j.batch_id}),/not available to your account/);
 // 9. Lines of a source that was removed are named with the reason before they come in again.
 await tx`update erp_private.workbook_batches set archived_at=now(),archived_by=${actors.MANAGER.staff_id},archive_reason='Fictional: wrong client file' where batch_id=${f2.batch_id}`;
 const again=await doc('Fictional February again.csv',[line('B-1',300,{date:'2026-02-03'})]),back=(await ctl('ASSISTANT',{...args(again,2),action:'workbook_dry_run'})).sheets[0];
 assert.equal(back.new_count,1);assert.deepEqual(back.removed_before.map(x=>[x.file_name,x.archive_reason,x.lines]),[['Fictional February.csv','Fictional: wrong client file',1]]);assert.match(ui.rehearsalView({sheets:[back]}),/wrong client file/);
 assert.equal((await ctl('MANAGER',{action:'workbook_import_register',project_id:P})).rows.find(x=>x.batch_id===f2.batch_id).state,'Removed');
 // 10. An import from a supplier without a KRA PIN comes in on its customs entry number, once, whatever invoice number a later file gives it.
 const entry='26ABCIM400000001',brought=(invoice,net,{pin='',customs=entry,date='2026-03-05'}={})=>['Import',pin,'Fictional Overseas Ltd',date,invoice,'Fictional goods',customs,net,(net*.16).toFixed(2),'','','','STOCK','50000'].join(',');
 const mar=await doc('Fictional imports.csv',[brought('INV-77',1000),brought('INV-78',700,{customs:''}),brought('INV-79',900,{customs:'26ABCIM400000002'}),brought('INV-80',400,{customs:'26ABCIM400000002'})]),first=await load('ASSISTANT',{...args(mar,3),action:'workbook_commit'});
 assert.deepEqual([first.new_count,first.rejected_count],[3,1]);assert.match((await tx`select reason from erp_private.workbook_rejections where batch_id=${first.batch_id}`)[0].reason,/customs entry number in column G/);
 const later=await doc('Fictional imports again.csv',[brought('INV-77',1000),brought(entry,1000),brought('INV-77',1000,{pin:'P000000001A'}),brought('INV-77',1200),brought('INV-81',50,{customs:'26ABCIM400000003'})]);
 const same=(await ctl('ASSISTANT',{...args(later,3),action:'workbook_dry_run'})).sheets[0];assert.deepEqual([same.new_count,same.duplicate_count,same.rejected_count],[1,2,2],JSON.stringify(same.rejections));assert.match(same.rejections.map(x=>x.reason).join(' '),/already imported for 2026-03 as invoice INV-77/);
 const april=(await ctl('ASSISTANT',{...args(later,4),action:'workbook_dry_run'})).sheets[0];assert.deepEqual([april.new_count,april.duplicate_count,april.rejected_count],[1,0,4],'an import of March is not taken again in April');
 // A removed upload frees its imports, unless a posting of them still stands.
 await tx`update erp_private.workbook_batches set archived_at=now(),archived_by=${actors.MANAGER.staff_id},archive_reason='Fictional: wrong month' where batch_id=${first.batch_id}`;
 const retry=await doc('Fictional imports corrected.csv',[brought('INV-77',1000)]),after=async()=>(await ctl('ASSISTANT',{...args(retry,3),action:'workbook_dry_run'})).sheets[0];assert.equal((await after()).new_count,1);
 const kept=(await tx`select row_id from erp_private.workbook_rows where batch_id=${first.batch_id} and normalized->>'invoice'='INV-77'`)[0].row_id,J=id();
 await db.exec(`set session_replication_role=replica;insert into erp_private.ledger_journals(journal_id,period_id,project_id,kind,journal_date,reference,prepared_by,last_prepared_by,status) values('${J}','${id()}','${P}','Purchases','2026-03-31','Fictional','${actors.MANAGER.staff_id}','${actors.MANAGER.staff_id}','Posted');insert into erp_private.ledger_sources(source_kind,source_key,journal_id,project_id) values('Workbook row','${kept}','${J}','${P}');set session_replication_role=origin`);
 const held=await after();assert.equal(held.new_count,0);assert.match(held.rejections[0].reason,/its posting stands/);
});
