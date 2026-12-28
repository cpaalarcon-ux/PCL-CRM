// Firm-wide purchase mappings (27 Dec 2026): one approval serves every client; the client's own record or an exception always wins.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {mapAllAccounts} from './helpers/client-mappings.mjs';
import {approveChart} from './helpers/chart-and-posting.mjs';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {improvementAction}=await import('../supabase/functions/staff-workspace-v12/improvement-actions.ts');
const {accountingAction}=await import('../supabase/functions/staff-workspace-v12/accounting-actions.ts');
const {autoMapAction}=await import('../supabase/functions/staff-workspace-v12/auto-map.ts');
const {routingMapAction}=await import('../supabase/functions/staff-workspace-v12/routing-map-actions.ts');
const {firmRoutingAction}=await import('../supabase/functions/staff-workspace-v12/firm-routing-actions.ts');
const {routingConfirmed}=await import('../supabase/functions/staff-workspace-v12/routing-map-rules.mjs');
const {firmRows,firmPairRows,mapWaitingLines}=await import('../staff-routing-map.mjs');
const {ROUTING_METHOD}=await import('../supabase/functions/staff-workspace-v12/auto-map.ts');
const {assertSupportedPeriod}=await import('../supabase/functions/staff-workspace-v12/supported-period.ts');
const {loadCrosswalk,revenueAccount}=await import('../supabase/functions/staff-workspace-v12/sales-crosswalk.ts');
const {firstSupportedStart}=await import('../supabase/functions/staff-workspace-v12/ledger-rules.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),D=id(),B=id(),T=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const call=(role,p)=>as(role,a=>improvementAction(tx,a,p)),map=(role,p)=>as(role,a=>accountingAction(tx,a,p)),auto=(role,p)=>as(role,a=>autoMapAction(tx,a,{project_id:P,...p}));

test('one Partner approval of a pair maps every client that has the account; own mappings and exceptions win; the proposer never approves',async t=>{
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
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P},${actors.ASSISTANT.staff_id},'Fictional document task')`;
 await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D},${C},${F},${P},${T},'Working Papers','Fictional.xlsx',${'qa/'+D},100,${'a'.repeat(64)},'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',${actors.ASSISTANT.staff_id})`;
 await tx`insert into erp_private.accounting_policies(client_id,inventory_method,notes,configured_by) values(${C},'Periodic','Fictional periodic policy',${actors.MANAGER.staff_id})`;
 await call('MANAGER',{action:'v3_stock_policy_add',client_id:C,activity_id:W,inventory_method:'Periodic',effective_from:'2026-01-02',count_frequency:'Monthly'});
 await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${B},${P},${D},'Purchases',1,'Purchases','2026-09-01','2026-09-30','{}',5,5,0,0,${actors.ASSISTANT.staff_id})`;
 const C2=id(),P2=id(),B2=id(),D2=id();
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,legal_entity_type,entity_evidence) values(${C2},'Fictional second client',${actors.MANAGER.staff_id},'Limited company','Fictional evidence')`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C2},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P2},${C2},${F},'Fictional second project','TAX-COMP',${actors.MANAGER.staff_id})`;
 for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P2},${actors[role].staff_id},${F},${role})`;
 await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D2},${C2},${F},${P2},'Working Papers','Fictional2.xlsx',${'qa/'+D2},100,${'b'.repeat(64)},'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',${actors.ASSISTANT.staff_id})`;
 await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${B2},${P2},${D2},'Purchases',1,'Purchases','2026-09-01','2026-09-30','{}',5,5,0,0,${actors.ASSISTANT.staff_id})`;
 const [a1,a2]=await tx`select code,category_code from erp_private.account_catalog where route=2 and status='Active' and not is_legacy order by code limit 2`;
 await approveChart(tx,{C:C2,prepared:actors.MANAGER.staff_id,reviewed:actors.PARTNER.staff_id,exclude:[a2.code]});
 let n=0;const mk=(key,x,[p,c,b],date='2026-09-10')=>tx`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized) values(${b},${p},${c},'Purchases',${++n},${'FM-'+key},'{}',${tx.json({date,amount:1000,vat:160,invoice:'FM-'+key,party:'Fictional supplier',party_pin:'P000000001A',description:'Fictional goods',vat_category:'16%',routing_code:x.category_code,tb_code:x.code})})`;
 const one=[P,C,B],two=[P2,C2,B2],get=key=>tx`select * from erp_private.workbook_rows where row_key=${'FM-'+key}`.then(r=>r[0]);
 await mk('A',a1,one);await mk('B',a1,two);await mk('C',a2,two);await mk('OLD',a1,two,'2025-12-20');await mk('ODD',{category_code:'XRT1',code:a1.code},two);
 const fr=(role,p)=>as(role,a=>firmRoutingAction(tx,a,p)),autoP=(role,pid)=>as(role,a=>autoMapAction(tx,a,{action:'workbook_auto_map_purchases',project_id:pid}));
 // Since 28 Dec 2026 a standard pair maps from the approved charts alone. The approved pairs stay and come first, so the lines are put back to waiting to test them.
 assert.deepEqual([(await autoP('ASSISTANT',P)).mapped,(await autoP('ASSISTANT',P2)).mapped],[1,1],'standard pairs map from the charts; a code outside the chart does not');
 assert.equal((await get('B')).review_details.mapping_confirmation.routing_map_scope,'Chart');
 await db.exec(`update erp_private.workbook_rows set route=null,category_code=null,account_code=null,review_details='{"auto_map_note":{"code":"SUGGESTED_AWAITING_APPROVAL"}}'`);
 let r=await fr('MANAGER',{action:'routing_map_firm_read'});
 const pair=r.pairs.find(x=>x.item_code===a1.code&&x.routing_code===a1.category_code);assert.deepEqual([pair.rows,pair.clients,pair.follows_chart,pair.state],[3,2,true,null]);
 assert.equal(r.pairs.find(x=>x.routing_code==='XRT1').follows_chart,false,'a code that is not in the chart is not offered firm-wide');
 assert.match(firmPairRows(r.pairs),/type="checkbox"/);assert.match(firmPairRows([r.pairs.find(x=>x.routing_code==='XRT1')]),/Does not match the chart/);
 const pairs=[a1,a2].map(x=>({routing_code:x.category_code,item_code:x.code}));
 await assert.rejects(()=>fr('ASSISTANT',{action:'routing_map_firm_propose',pairs,effective_from:'2026-01-01'}),/Manager or Partner/);
 await assert.rejects(()=>fr('MANAGER',{action:'routing_map_firm_propose',pairs:[{routing_code:'XRT1',item_code:a1.code}],effective_from:'2026-01-01'}),/approve the pair for the one client/);
 assert.equal((await fr('MANAGER',{action:'routing_map_firm_propose',pairs,effective_from:'2026-01-01'})).saved,2);
 await assert.rejects(()=>fr('MANAGER',{action:'routing_map_firm_propose',pairs,effective_from:'2026-01-01'}),/already covers/);
 r=await fr('PARTNER',{action:'routing_map_firm_read'});assert.equal(r.ready_rows,4,'the charts already cover these lines; the draft adds nothing');
 const items=r.maps.map(m=>({routing_id:m.routing_id,revision:m.revision}));assert.equal(items.length,2);
 await assert.rejects(()=>fr('MANAGER',{action:'routing_map_firm_approve',items}),/Partner approves/);
 await assert.rejects(()=>as('MANAGER',a=>tx`update erp_private.firm_routing_map set status='Active',approved_by=${a.staff_id},approved_at=now() where routing_id=${items[0].routing_id}`),/did not propose|violates check/,'the database refuses it too');
 assert.match(firmRows(r.maps,{me:r.me}),/data-fr="approve"/);assert.doesNotMatch(firmRows(r.maps,{me:{category_code:'PARTNER',staff_id:actors.MANAGER.staff_id}}),/data-fr="approve"/);
 const ok=await fr('PARTNER',{action:'routing_map_firm_approve',items});assert.equal(ok.approved,2);
 assert.deepEqual(ok.projects.map(x=>x.rows).sort(),[1,3],'the client chart is checked when it maps; the odd code is not counted as ready');
 // The screen maps straight after the approval, with the approver's own rights.
 const done=await mapWaitingLines(b=>as('PARTNER',a=>autoMapAction(tx,a,b)),ok.projects);assert.deepEqual([done.mapped,done.failed.length],[2,0]);
 const A=await get('A'),Bq=await get('B');assert.equal(A.account_code,a1.code);assert.equal(Bq.account_code,a1.code);assert.equal(Bq.review_details.mapping_confirmation.method,ROUTING_METHOD);assert.equal(Bq.review_details.mapping_confirmation.routing_map_scope,'Firm');assert.equal(Bq.review_details.mapping_confirmation.awaiting_review,true);
 assert.equal((await get('C')).account_code,null);assert.equal((await get('C')).review_details.auto_map_note.code,'NOT_IN_CHART','the client chart is still checked');
 assert.equal((await get('OLD')).account_code,null);assert.equal((await get('OLD')).review_details.auto_map_note.code,'NO_APPROVED_CHART','a line before the client chart starts is not mapped');assert.equal((await get('ODD')).account_code,null);
 assert.deepEqual(await fr('PARTNER',{action:'routing_map_firm_waiting'}),{ok:true,projects:[]});
 const maps=c=>as('ASSISTANT',()=>tx`select * from erp_private.client_purchase_routing(${c}::uuid)`),confirmed=async(row,c)=>routingConfirmed(row.review_details.mapping_confirmation,row.account_code,row.normalized.date,await maps(c));
 assert.equal(await confirmed(Bq,C2),true,'a journal accepts a line mapped firm-wide');
 // An exception with a reason keeps the firm-wide mapping away from one client only; a Partner lifts it.
 await assert.rejects(()=>fr('MANAGER',{action:'routing_map_firm_except',client_id:C2,routing_code:a1.category_code,item_code:a1.code,effective_from:'2026-09-01',reason:'short'}),/at least 10/);
 await fr('MANAGER',{action:'routing_map_firm_except',client_id:C2,routing_code:a1.category_code,item_code:a1.code,effective_from:'2026-09-01',reason:'This client books these goods to its own account'});
 assert.equal(await confirmed(Bq,C2),false);assert.equal(await confirmed(A,C),true);
 await mk('EARLY',a1,two,'2026-08-20');await mk('B2',a1,two);assert.equal((await autoP('ASSISTANT',P2)).mapped,1);assert.equal((await get('EARLY')).account_code,a1.code);assert.equal((await get('B2')).account_code,null);
 const seen=await fr('ASSISTANT',{action:'routing_map_firm_client',client_id:C2});assert.equal(seen.exceptions.length,1);assert.equal(seen.can_except,false);
 await assert.rejects(()=>fr('MANAGER',{action:'routing_map_firm_except_end',client_id:C2,exception_id:seen.exceptions[0].exception_id,reason:'It may be used again now'}),/A Partner/);
 await fr('PARTNER',{action:'routing_map_firm_except_end',client_id:C2,exception_id:seen.exceptions[0].exception_id,reason:'It may be used again now'});
 assert.equal((await autoP('ASSISTANT',P2)).mapped,1);
 // The client's own mapping wins from its start date, even when it points to another account, and a line confirmed firm-wide stays confirmed only for the same account.
 const own=(await as('MANAGER',a=>tx`insert into erp_private.client_routing_map(client_id,module,routing_code,item_code,erp_account_code,effective_from,created_by) values(${C},'Purchases',${a1.category_code},${a1.code},${a2.code},'2026-09-15',${a.staff_id}) returning routing_id`))[0].routing_id;
 await as('PARTNER',a=>tx`update erp_private.client_routing_map set status='Active',approved_by=${a.staff_id},approved_at=now() where routing_id=${own}`);
 await mk('OWN',a1,one,'2026-09-20');await mk('FIRM',a1,one,'2026-09-12');assert.equal((await autoP('ASSISTANT',P)).mapped,2);
 assert.equal((await get('OWN')).account_code,a2.code);assert.equal((await get('FIRM')).account_code,a1.code);
 // Withdrawing the client's own approved mapping does not quietly bring the firm-wide one back.
 await as('PARTNER',a=>tx`update erp_private.client_routing_map set status='Inactive',closed_by=${a.staff_id},closed_at=now(),closed_reason='Wrong for this client' where routing_id=${own}`);
 assert.equal((await maps(C)).some(m=>m.item_code===a1.code),false);
 // Never edited; ended or withdrawn with a reason; the register lists it.
 const live=(await fr('PARTNER',{action:'routing_map_firm_read'})).maps.find(m=>m.item_code===a1.code);
 await assert.rejects(()=>as('PARTNER',()=>tx`update erp_private.firm_routing_map set effective_from='2025-01-01' where routing_id=${live.routing_id}`),/cannot be edited/);
 await assert.rejects(()=>tx`delete from erp_private.firm_routing_map`,/./);
 assert.equal((await as('PARTNER',()=>tx`select erp_private.settings_register() r`))[0].r.filter(x=>x.extra?.client_name==='Every client').length,2);
 await fr('MANAGER',{action:'routing_map_firm_end',routing_id:live.routing_id,revision:live.revision,effective_to:'2026-09-30',reason:'A new account applies from October'});
 await mk('OCT',a1,two,'2026-10-02');assert.equal((await autoP('ASSISTANT',P2)).mapped,0);
 // A client the person cannot open shows nothing.
 const ghost=id();await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${ghost},'Fictional closed file',${actors.PARTNER.staff_id})`;
 assert.deepEqual(await maps(ghost),[]);await assert.rejects(()=>fr('ASSISTANT',{action:'routing_map_firm_client',client_id:ghost}),/unavailable/);
});
