import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {holdsNoStock,stockAccountClosed,purchaseAccountsFor,SERVICE_PACKS,NO_STOCK_ALLOWED} from '../supabase/functions/staff-workspace-v12/no-stock-rules.mjs';
import {SERVICE_PACKS as BROWSER_PACKS,stockActivities} from '../staff-stock-policy.mjs';
import {setupSteps} from '../staff-setup-checklist.mjs';

const consult={pack_code:'Consultancy',effective_from:'2026-01-01'},shop={pack_code:'Wholesale',effective_from:'2026-06-01'};
const stock={code:'50000',route:1},inv={code:'10190',route:1},services={code:'50150',route:1},rent={code:'64010',route:2},laptop={code:'15006',route:3};

test('a client holds no stock only when every activity in force is a service pack',()=>{
 assert.equal(holdsNoStock([consult],'2026-03-01'),true);
 assert.equal(holdsNoStock([consult,shop],'2026-07-01'),false,'a client that also sells goods keeps the stock route');
 assert.equal(holdsNoStock([consult,shop],'2026-03-01'),true,'before the shop starts, it is still a service client');
 assert.equal(holdsNoStock([],'2026-03-01'),false,'a client with no activity is not judged');
 assert.equal(holdsNoStock([{pack_code:'Other',effective_from:'2026-01-01'}],'2026-03-01'),false);
});
test('stock purchases and inventory are closed for a service client; 50150, expenses and assets stay open',()=>{
 for(const a of [stock,inv])assert.equal(stockAccountClosed(a,[consult],'2026-03-01'),true,a.code);
 for(const a of [services,rent,laptop])assert.equal(stockAccountClosed(a,[consult],'2026-03-01'),false,a.code);
 assert.equal(stockAccountClosed(stock,[consult,shop],'2026-07-01'),false);
 assert.deepEqual(purchaseAccountsFor([stock,inv,services,rent,laptop],[consult],'2026-03-01').map(a=>a.code),['50150','64010','15006']);
 assert.equal(purchaseAccountsFor([stock,rent],[shop],'2026-07-01').length,2);
 assert.deepEqual(NO_STOCK_ALLOWED,['50150']);
});
test('the browser and the server use the same service packs, and the set-up checklist shows no stock step for a service client',()=>{
 assert.deepEqual(BROWSER_PACKS,SERVICE_PACKS);
 assert.deepEqual(stockActivities([consult,shop]),[shop]);
 const service=setupSteps({r:{client:{},activities:[consult]}}).find(s=>s.key==='stock');
 assert.equal(service.status,'done');assert.match(service.statusText,/No stock/);assert.deepEqual(service.btns,[]);
 const mixed=setupSteps({r:{client:{},activities:[consult,shop]}}).find(s=>s.key==='stock');
 assert.equal(mixed.status,'todo');assert.ok(mixed.btns.length);
 const migration=fs.readFileSync(new URL('../supabase/migrations/20261230100000_service_clients_no_stock.sql',import.meta.url),'utf8');
 assert.match(migration,/pack_code='Consultancy'/);assert.match(migration,/p_code<>'50150'/);
});

const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {improvementAction}=await import('../supabase/functions/staff-workspace-v12/improvement-actions.ts');
const {autoMapAction}=await import('../supabase/functions/staff-workspace-v12/auto-map.ts');
const {routingMapAction}=await import('../supabase/functions/staff-workspace-v12/routing-map-actions.ts');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),D=id(),B=id(),T=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}

test('the database closes the stock route for a service client, and automatic mapping leaves such rows for staff with the reason',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'VCNS','Fictional service firm')`;
 for(const role of ['PARTNER','MANAGER','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional Ushauri Consultants',${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional Ushauri project','TAX-COMP',${actors.MANAGER.staff_id})`;
 for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;
 const A=id();await tx`insert into erp_private.client_activities(activity_id,client_id,activity_code,is_primary,pack_code,activity_name,income_stream,effective_from,evidence,created_by) values(${A},${C},'consultancy',true,'Consultancy','Management consultancy','Business','2026-01-01','Fictional evidence',${actors.MANAGER.staff_id})`;
 await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P},${actors.ASSISTANT.staff_id},'Fictional document task')`;
 await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D},${C},${F},${P},${T},'Working Papers','Fictional.xlsx',${'qa/'+D},100,${'a'.repeat(64)},'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',${actors.ASSISTANT.staff_id})`;
 await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${B},${P},${D},'Purchases',1,'Purchases','2026-03-01','2026-03-31','{}',3,3,0,0,${actors.ASSISTANT.staff_id})`;
 let n=0;const put=async(key,routing,tb,date='2026-03-10')=>{n++;await tx`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized) values(${B},${P},${C},'Purchases',${n},${'NS-'+key},'{}',${tx.json({date,amount:1000,vat:160,invoice:'NS-'+key,party:'Fictional supplier',party_pin:'P000000021A',description:'Fictional item',vat_category:'16%',routing_code:routing,tb_code:tb})})`;return (await tx`select row_id from erp_private.workbook_rows where row_key=${'NS-'+key}`)[0].row_id;};

 // 1. A purchase row cannot be put on a stock account; 50150 and an expense can.
 const r1=await put('STOCK','STOCK','50000');
 await assert.rejects(tx`update erp_private.workbook_rows set route=1,category_code='STOCK',account_code='50000' where row_id=${r1}`,/service business with no stock on 2026-03-10, so account 50000/);
 await assert.rejects(tx`update erp_private.workbook_rows set route=1,category_code='ASSET',account_code='10190' where row_id=${r1}`,/account 10190/);
 await tx`update erp_private.workbook_rows set route=1,category_code='STOCK',account_code='50150' where row_id=${r1}`;
 const r2=await put('RENT','EXP02','64010');
 await tx`update erp_private.workbook_rows set route=2,category_code='EXP02',account_code='64010' where row_id=${r2}`;

 // 2. A Consultancy activity takes no stock policy.
 await assert.rejects(as('MANAGER',a=>improvementAction(tx,a,{action:'v3_stock_policy_add',client_id:C,activity_id:A,inventory_method:'Periodic',effective_from:'2026-01-02',count_frequency:'Monthly'})),/holds no stock/);

 // 3. The routing map neither offers nor accepts a stock account; 50150 is offered.
 const read=await as('MANAGER',a=>routingMapAction(tx,a,{action:'routing_map_read',client_id:C}));
 assert.equal(read.no_stock,true);assert.ok(!read.accounts.some(x=>x.code==='50000'||x.code==='10190'));assert.ok(read.accounts.some(x=>x.code==='50150'));
 await assert.rejects(as('MANAGER',a=>routingMapAction(tx,a,{action:'routing_map_propose',client_id:C,module:'Purchases',routing_code:'STOCK',item_code:'50000',erp_account_code:'50000',effective_from:'2026-01-01'})),/service business with no stock/);
 await assert.rejects(as('MANAGER',a=>tx`insert into erp_private.client_routing_map(client_id,module,routing_code,item_code,erp_account_code,effective_from,created_by) values(${C},'Purchases','STOCK','50000','50000','2026-01-01',${a.staff_id})`),/cannot point to stock account 50000/);
 const ok=await as('MANAGER',a=>routingMapAction(tx,a,{action:'routing_map_propose',client_id:C,module:'Purchases',routing_code:'STOCK',item_code:'50150',erp_account_code:'50150',effective_from:'2026-01-01'}));
 assert.equal(ok.saved,1);

 // 4. Automatic mapping leaves a stock row for staff with the reason, instead of suggesting a stock mapping.
 const r3=await put('AUTO','STOCK','50010');
 await as('MANAGER',a=>autoMapAction(tx,a,{action:'workbook_auto_map',project_id:P}));
 const left=(await tx`select account_code,review_details from erp_private.workbook_rows where row_id=${r3}`)[0];
 assert.equal(left.account_code,null);assert.equal(left.review_details.auto_map_note.code,'NO_STOCK_CLIENT');assert.match(left.review_details.auto_map_note.reason,/50150 Cost of services supplied/);

 // 5. Once the client also sells goods, the stock route opens from that date only.
 await tx`insert into erp_private.client_activities(client_id,activity_code,is_primary,pack_code,activity_name,income_stream,effective_from,evidence,created_by) values(${C},'wholesale',false,'Wholesale','Wholesale trade','Business','2026-06-01','Fictional evidence',${actors.MANAGER.staff_id})`;
 const r4=await put('LATER','STOCK','50000','2026-07-10');
 await tx`update erp_private.workbook_rows set route=1,category_code='STOCK',account_code='50000' where row_id=${r4}`;
 await assert.rejects(tx`update erp_private.workbook_rows set route=1,category_code='STOCK',account_code='50000' where row_id=${r3}`,/no stock on 2026-03-10/);
});
