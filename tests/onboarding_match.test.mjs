// Bulk client onboarding and draft projects (27 Dec 2026): matching, filling only what is empty, differences, draft projects without duplicates, and the outstanding list.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
globalThis.Deno=globalThis.Deno||{env:{get:()=>''}};
const fx='../supabase/functions/staff-workspace-v12/';
const {matchRow,planRow,projectNeeds,duplicateProject,columnFor,nameLikeness}=await import(fx+'onboarding-match-rules.mjs');
const {outstandingItems}=await import(fx+'onboarding-register-rules.mjs'),{expandRun}=await import(fx+'bulk-setup-rules.mjs');
const {onboardingMatchStage,onboardingMatchAction}=await import(fx+'onboarding-match-actions.ts'),{bulkSetupAction}=await import(fx+'bulk-setup-actions.ts'),{clientMasterAction}=await import(fx+'client-master-actions.ts');
const {rightsForRequest,defaultActionRights}=await import('../staff-action-rights.mjs');
const {default:ExcelJS}=await import('exceljs');
const ui=await import('../staff-onboarding-match.mjs'),bulkUi=await import('../staff-bulk-setup.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
let sp=0;tx.savepoint=async fn=>{const n='sp'+(++sp);await db.exec('savepoint '+n);try{const r=await fn(tx);await db.exec('release savepoint '+n);return r;}catch(e){await db.exec('rollback to savepoint '+n);await db.exec('release savepoint '+n);throw e;}};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const act=(role,p)=>as(role,a=>onboardingMatchAction(tx,a,p)),bs=(role,p)=>as(role,a=>bulkSetupAction(tx,a,p));
const book=async rows=>{const wb=new ExcelJS.Workbook(),ws=wb.addWorksheet('Clients');for(const r of rows)ws.addRow(r);return Buffer.from(await wb.xlsx.writeBuffer());};
const send=(role,bytes,mode,extra={})=>{const f=new FormData();f.set('mode',mode);f.set('source_kind','Prior record');f.set('file',new File([bytes],'onboarding.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));for(const [k,v] of Object.entries(extra))f.set(k,v);return as(role,a=>onboardingMatchStage(tx,a,f));};
const one=async(q,...v)=>(await db.query(q,v)).rows[0];

test('matching: the PIN decides, and anything less certain is held',()=>{
 const cs=[{client_id:'a',company_name:'Fictional Alpha Hardware Ltd',kra_pin:'P000000001A'},{client_id:'b',company_name:'Fictional Beta Stores',kra_pin:null},{client_id:'c',company_name:'Fictional Gamma Farm',kra_pin:'P000000003C'}];
 assert.equal(matchRow({name:'Alpha Hardware Limited',pin:'p000000001a'},cs).client_id,'a');
 assert.match(matchRow({name:'Alpha Building',pin:'P000000001A'},cs).reason,/PIN decides/);
 const wrong=matchRow({name:'Gamma Farm',pin:'P000000001A'},cs);assert.equal(wrong.status,'Held');assert.deepEqual(wrong.candidates,['a','c']);
 const exact=matchRow({name:'Fictional Beta Stores',pin:''},cs);assert.equal(exact.status,'Held','an exact name is still not enough');assert.deepEqual(exact.candidates,['b']);
 assert.match(matchRow({name:'Beta Stores',pin:'P000000009Z'},cs).reason,/no PIN on its record/);assert.match(matchRow({name:'Gamma Farm',pin:'P000000009Z'},cs).reason,/different PIN/);
 assert.equal(matchRow({name:'Delta Transporters',pin:'P000000009Z'},cs).status,'No client');assert.match(matchRow({name:'Beta Stores',pin:'12'},cs).reason,/not a KRA PIN/);assert.equal(matchRow({name:'',pin:''},cs).status,'No client');
 assert.equal(nameLikeness('Uwezo & Sons Ltd','UWEZO AND SONS LIMITED'),1);assert.equal(nameLikeness('Kenya Traders Ltd','Kenya Agencies Ltd')<0.5,true);
 assert.deepEqual(['Client Name *','PIN','Financial year end','Contact phone evidence','ID or passport number','Anything'].map(columnFor),['company_name','kra_pin','year_end','contact_phone_evidence',null,null]);
});

test('fields: only an empty field with evidence is filled; a different value is kept beside the one on file',()=>{
 const client={kra_pin:'P000000001A',primary_sector:null,branch_location:'Kisii',year_end_month:12,year_end_day:31},facts={contact_phone:{value:'0712 345 678',status:'Verified'},county:{value:'Bungoma',status:'Recorded'}};
 const p=planRow({values:{evidence:'CR12, file 4',primary_sector:'Hotel',branch_location:'Nairobi',contact_phone:'+254712345678',county:'Kisii',year_end:'30 June',contact_email:'nope',incorporation_date:'03/02/2015'},client,facts,sectors:['Hospitality & Tourism','Construction']});
 assert.deepEqual(p.fill.map(i=>[i.field_key,i.file_value]).sort(),[['incorporation_date','2015-02-03'],['primary_sector','Hospitality & Tourism']]);
 assert.deepEqual(p.conflicts.map(i=>[i.field_key,i.current_value,i.current_source]).sort(),[['branch_location','Kisii','Client record'],['county','Bungoma','Recorded fact'],['year_end','12-31','Client record']]);
 assert.equal(p.same,1,'the same phone written differently');assert.deepEqual(p.left.map(i=>[i.field_key,i.outcome]),[['contact_email','Not valid']]);
 assert.equal(planRow({values:{city_town:'Bungoma'},client,facts,sectors:[]}).left[0].outcome,'No evidence');
 assert.equal(planRow({values:{city_town:'Bungoma',city_town_evidence:'iTax profile, 2 Dec 2026'},client,facts,sectors:[]}).fill[0].evidence,'iTax profile, 2 Dec 2026');
});

test('draft projects and the outstanding list: pure rules',()=>{
 assert.deepEqual(projectNeeds({client:{legal_structure:'x',legal_entity_type:'y',entity_evidence:'Certificate 123',year_end_month:12,year_end_day:31},chart:true}),[]);
 assert.equal(projectNeeds({client:{},chart:false}).length,5);
 assert.equal(duplicateProject([{status:'Archived'}],'Tax'),null);assert.match(duplicateProject([{status:'Active',project_name:null,firm_name:'F'}],'Tax'),/Already has an active Tax project at F/);
 const r={operation:'PROJECT_DRAFT',service_code:'TAX-COMP',starts_on:'2027-01-01',ends_on:'2027-12-31',responsible_staff:id(),reviewer_staff:id(),rows:[{client_id:id()}]};
 assert.equal(expandRun(r).rows.length,1);assert.match(expandRun({...r,ends_on:'2026-01-01'}).problem,/cannot end/);assert.match(expandRun({...r,reviewer_staff:r.responsible_staff}).problem,/different person/);assert.match(expandRun({...r,service_code:''}).problem,/service/);
 const c={legal_structure:'x',legal_entity_type:'y',year_end_month:12,year_end_day:31,linked:true,chart:'Approved',needs:[],projects:[{status:'Active'}]};
 assert.deepEqual(outstandingItems(c),[]);assert.match(outstandingItems({...c,provisional:true})[0].detail,/Make the chart final/);
 assert.deepEqual(outstandingItems({...c,projects:null},{seesProjects:false}),[],'staff who cannot see every project are not told there is none');
});

test('screens: text is escaped, uncertain rows come first and only allowed decisions are offered',()=>{
 const row={row:2,name:'<b>A',pin:null,status:'Matched',client:'A',filled:[],conflicts:[],left:[],same:0,candidates:[]};
 const pv=ui.previewHtml({summary:{rows:2,matched:1,held:1,no_client:0,filled:0,conflicts:0},notes:['<i>x'],rows:[row,{...row,row:3,status:'Held',client:null,candidates:['<u>B']}]});
 assert.doesNotMatch(pv,/<b>A|<i>x|<u>B/);assert.ok(pv.indexOf('data-status="Held"')<pv.indexOf('data-status="Matched"'));
 const item={item_id:'i',company_name:'A',field:'KRA PIN',current_value:'1',current_source:'Client record',file_value:'2',outcome:'Conflict',can_use_file:false};
 const b=ui.batchHtml({batch:{},rows:[],items:[item,{...item,item_id:'j',can_use_file:true}]});assert.equal(b.match(/Use the workbook’s value/g).length,1);
 const items=[{client_id:'a',company_name:'<b>A',group:'Project',item:'No project',detail:'d',who:'w',overdue:true},{client_id:'b',company_name:'B',group:'Tax and KYC',item:'KYC',detail:'d',who:'w'}];
 assert.equal(ui.filterItems(items,{overdue:true}).length,1);assert.equal(ui.filterItems(items,{group:'Project',search:'b'}).length,1);assert.doesNotMatch(ui.registerHtml({note:'',clients:2,items}),/<b>A/);
 const p=bulkUi.buildPayload({operation:'PROJECT_DRAFT',service_code:'TAX-COMP',starts_on:'2027-01-01',ends_on:'2027-12-31',selected:[{client_id:'a'}]});assert.deepEqual([p.service_code,p.starts_on,p.rows.length],['TAX-COMP','2027-01-01',1]);
 const imp=fs.readFileSync(root+'/staff-improvements.mjs','utf8'),pilot=fs.readFileSync(root+'/staff-pilot.mjs','utf8');
 assert.match(imp,/a==='onboarding-match'\)await onboarding\.open\(\)/);assert.match(imp,/a==='outstanding-items'\)await onboarding\.register\(\)/);assert.match(pilot,/data-v3="onboarding-match"/);assert.match(pilot,/data-v3="outstanding-items"/);
 for(const [action,op] of [['bulk_setup_match_preview','view'],['bulk_setup_match_upload','create'],['bulk_setup_match_confirm','review'],['bulk_setup_match_decide','review'],['client_setup_outstanding_read','view']])assert.match(JSON.stringify(rightsForRequest({action},'clients')),new RegExp(op),action);
 assert.ok(defaultActionRights('MANAGER').length);
});

test('from the workbook to a draft project, end to end',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'ONBQA','Fictional onboarding firm')`;
 for(const role of ['PARTNER','MANAGER','MANAGER2','SUPERVISOR','ASSISTANT']){const cat=role.replace('2',''),a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:cat};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${cat},'Permanent','2028-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id) values(${a.staff_id},${F})`;}
 const [A,B,C]=[id(),id(),id()],M=actors.MANAGER.staff_id;
 for(const [c,name,pin] of [[A,'UAT FICTIONAL SHOP ALPHA LIMITED','P000000001A'],[B,'UAT FICTIONAL SHOP BETA LIMITED',null],[C,'UAT FICTIONAL FARM GAMMA LIMITED','P000000003C']]){
  await tx`insert into erp_private.clients(client_id,company_name,kra_pin,owner_staff_id,legal_entity_type,legal_structure,legal_subtype,entity_evidence,year_end_month,year_end_day) values(${c},${name},${pin},${M},'Limited company','Limited Company','Private Limited Company','Fictional verified incorporation',12,31)`;
  await tx`update erp_private.clients set is_uat_fixture=true where client_id=${c}`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;
  await tx`insert into erp_private.client_activities(client_id,activity_code,is_primary,pack_code,activity_name,income_stream,effective_from,evidence,created_by) values(${c},'retail',true,'Retail','Retail shop','Business','2026-01-01','Fictional evidence',${M})`;
 }
 await as('MANAGER',a=>clientMasterAction(tx,a,{action:'client_master_record',client_id:A,field_key:'contact_phone',value:'0700000001',source_kind:'Prior record',source_reference:'Old file'}));
 const count=async t=>(await one(`select count(*)::int n from erp_private.${t}`)).n;

 // 1. The preview writes nothing, and says what is matched, held, filled and different.
 const rows=[['Client Name','KRA PIN','Evidence','Contact phone','Contact email','Registered address','Branch','National ID','Mood'],
  ['Shop Alpha Ltd','P000000001A','iTax profile of 2 Dec 2026','0700000009','alpha@example.com','Fictional Street 1','Bungoma','12345678','Happy'],
  ['UAT FICTIONAL SHOP BETA LIMITED','P000000002B','CR12 in file 12','0700000002','','','','',''],
  ['Shop Alpha Ltd','P000000001A','iTax','','x@example.com','','','',''],
  ['Fictional Farm Gamma','','','0700000003','','','','',''],
  ['Nobody Transporters','P000000009Z','CR12','0700000004','','','','','']];
 const bytes=await book(rows);
 await assert.rejects(()=>send('ASSISTANT',bytes,'preview'),/Manager or Partner/);
 const pv=await send('MANAGER',bytes,'preview');
 assert.deepEqual(pv.summary,{rows:5,matched:1,held:2,no_client:2,filled:3,same:0,conflicts:1,left_out:0});
 assert.match(pv.notes.join(' '),/ID and passport numbers are not kept in the ERP: National ID/);assert.match(pv.notes.join(' '),/Columns not used: Mood/);
 assert.match(pv.rows[2].reason,/already on row 2/);assert.equal(await count('onboarding_match_batches'),0);
 await assert.rejects(()=>send('MANAGER',bytes,'save',{file_sha256:'0'.repeat(64)}),/not the file you previewed/);

 // 2. Saving fills only the empty fields, as recorded facts that somebody else verifies, and keeps the difference.
 const saved=await send('MANAGER',bytes,'save',{file_sha256:pv.file_sha256});assert.equal(saved.status,'SAVED');
 const fact=async(c,k)=>(await db.query(`select value,status,source_kind,source_reference,recorded_by from erp_private.client_field_facts where client_id=$1 and field_key=$2 and status<>'Superseded'`,[c,k])).rows[0];
 assert.equal((await fact(A,'contact_phone')).value,'0700000001','never overwritten');
 const mail=await fact(A,'contact_email');assert.deepEqual([mail.value,mail.status,mail.source_kind],['alpha@example.com','Recorded','Prior record']);assert.match(mail.source_reference,/iTax profile of 2 Dec 2026 \(onboarding\.xlsx, row 2\)/);
 assert.equal((await one('select branch_location b from erp_private.clients where client_id=$1',A)).b,'Bungoma');
 assert.equal((await one('select kra_pin p from erp_private.clients where client_id=$1',B)).p,null,'a held row changes nothing');
 assert.equal((await one(`select count(*)::int n from erp_private.onboarding_match_rows where file_values::text like '%12345678%' or sheet_name like '%12345678%'`)).n,0,'the ID number is not stored');
 let view=await act('MANAGER2',{action:'bulk_setup_match_read',batch_id:saved.batch_id});
 const diff=view.items.find(i=>i.outcome==='Conflict'),beta=view.rows.find(r=>r.row_no===3),gamma=view.rows.find(r=>r.row_no===5);
 assert.deepEqual([diff.current_value,diff.file_value,diff.can_use_file],['0700000001','0700000009',true]);assert.deepEqual(beta.candidates.map(c=>c.client_id)[0],B);

 // 3. Uploading the same file again repeats nothing.
 const again=await send('MANAGER',bytes,'preview');assert.match(again.notes[0],/already uploaded as OM-/);assert.deepEqual([again.summary.filled,again.summary.held],[0,0]);
 const before=await count('client_field_facts');await send('MANAGER',bytes,'save',{file_sha256:again.file_sha256});assert.equal(await count('client_field_facts'),before);
 assert.equal((await one(`select count(*)::int n from erp_private.onboarding_match_items where outcome='Conflict'`)).n,1,'one open difference, not two');

 // 4. A person decides the uncertain rows and the difference, each with a reason, once.
 await assert.rejects(()=>act('SUPERVISOR',{action:'bulk_setup_match_confirm',row_id:beta.row_id,client_id:B,note:'Seen the certificate'}),/Manager or Partner/);
 await assert.rejects(()=>act('MANAGER',{action:'bulk_setup_match_confirm',row_id:beta.row_id,client_id:B,note:'ok'}),/how you know/);
 view=await act('MANAGER',{action:'bulk_setup_match_confirm',row_id:beta.row_id,client_id:B,note:'Seen the PIN certificate'});
 assert.equal((await one('select kra_pin p from erp_private.clients where client_id=$1',B)).p,'P000000002B','the missing PIN is added once a person confirms the client');assert.equal((await fact(B,'contact_phone')).value,'0700000002');
 await assert.rejects(()=>act('MANAGER',{action:'bulk_setup_match_confirm',row_id:beta.row_id,client_id:B,note:'Once more please'}),/already been decided/);
 view=await act('MANAGER',{action:'bulk_setup_match_confirm',row_id:gamma.row_id,client_id:null,note:'A different farm in Kisii'});assert.equal(view.rows.find(r=>r.row_no===5).status,'Not this client');assert.equal(await fact(C,'contact_phone'),undefined);
 await assert.rejects(()=>act('MANAGER2',{action:'bulk_setup_match_decide',item_id:diff.item_id,decision:'Use the file',reason:'x'}),/Say why/);
 view=await act('MANAGER2',{action:'bulk_setup_match_decide',item_id:diff.item_id,decision:'Use the file',reason:'The client changed the number'});
 const phone=await fact(A,'contact_phone');assert.deepEqual([phone.value,phone.status,phone.recorded_by],['0700000009','Recorded',actors.MANAGER2.staff_id]);
 assert.equal((await one(`select superseded_reason r from erp_private.client_field_facts where client_id=$1 and field_key='contact_phone' and status='Superseded'`,A)).r,'The client changed the number');
 await assert.rejects(()=>act('MANAGER',{action:'bulk_setup_match_decide',item_id:diff.item_id,decision:'Keep current',reason:'Second thoughts'}),/already been decided/);

 // 5. The records cannot be rewritten, even directly.
 await assert.rejects(()=>db.query('delete from erp_private.onboarding_match_items'),/audit trail/);
 await assert.rejects(()=>as('MANAGER',()=>tx`update erp_private.onboarding_match_batches set file_name='x'`),/permission denied/);
 await assert.rejects(()=>db.query(`update erp_private.onboarding_match_rows set sheet_name='Changed'`),/own name|only once/);
 assert.equal((await as('ASSISTANT',()=>tx`select * from erp_private.onboarding_match_rows`)).length,0);

 // 6. Draft projects: the preview lists everything that is missing, and nothing is made.
 const draft={operation:'PROJECT_DRAFT',service_code:'TAX-COMP',starts_on:'2027-01-01',ends_on:'2027-12-31',responsible_staff:actors.ASSISTANT.staff_id,reviewer_staff:actors.MANAGER2.staff_id,rows:[A,B,C].map(c=>({client_id:c}))};
 await tx`update erp_private.clients set entity_evidence='' where client_id=${C}`;
 let p=await bs('MANAGER',{action:'bulk_setup_preview',...draft});assert.equal(p.summary.ready,0);
 assert.match(p.results.find(r=>r.client_id===C).reason,/no evidence recorded for the legal entity; no chart of accounts prepared/);
 assert.equal((await bs('PARTNER',{action:'bulk_setup_apply',confirm:true,operation:'CHART_PROPOSE',effective_from:'2026-01-01',rows:[A,B].map(c=>({client_id:c}))})).summary.applied,2);
 p=await bs('MANAGER',{action:'bulk_setup_preview',...draft});assert.match(p.results.find(r=>r.client_id===A).reason,/waiting for approval/);
 // A provisional chart is enough for a draft project.
 const day=n=>new Date(Date.now()+n*86400000).toLocaleDateString('en-CA',{timeZone:'Africa/Nairobi'});
 assert.equal((await bs('MANAGER',{action:'bulk_setup_apply',confirm:true,operation:'CHART_PROVISIONAL',provisional_reason:'The stock settings are still being collected',follow_up_on:day(30),books_pack_reviewed:true,rows:[A,B].map(c=>({client_id:c}))})).summary.applied,2);
 p=await bs('MANAGER',{action:'bulk_setup_preview',...draft});assert.equal(p.summary.ready,2,JSON.stringify(p.summary.exceptions));
 const note=p.results.find(r=>r.client_id===A).note;for(const x of [/Eligible/,/No tax work scheduled until the tax profile is verified/,/chart is provisional, follow up by/,/Verified KYC file/])assert.match(note,x);
 assert.equal(await count('projects'),0,'the preview makes no project');
 const made=await bs('MANAGER',{action:'bulk_setup_apply',confirm:true,...draft});assert.deepEqual([made.summary.applied,made.summary.skipped],[2,1],JSON.stringify(made.summary));
 const pr=(await db.query('select * from erp_private.projects order by project_name')).rows;assert.equal(pr.length,2);assert.ok(pr.every(x=>x.status==='Draft'&&x.tax_master&&x.service_code==='TAX-COMP'));assert.equal(await count('tasks'),0,'a draft releases no tasks');
 assert.equal((await one('select operation o from erp_private.bulk_setup_runs order by created_at desc limit 1')).o,'PROJECT_DRAFT');

 // 7. No second project: not by running it again, and not through a service template.
 const twice=await bs('MANAGER2',{action:'bulk_setup_apply',confirm:true,...draft});assert.equal(twice.summary.applied,0);assert.match(twice.results.find(r=>r.client_id===A).reason,/Already has a draft .* project/);assert.equal(await count('projects'),2);
 const tpl=(await one(`select t.template_id from erp_private.service_templates t join erp_private.service_template_services s using(template_id) where s.service_code='TAX-COMP' order by t.version desc limit 1`))?.template_id;assert.ok(tpl);
 await db.exec('set session_replication_role=replica');await tx`update erp_private.service_templates set status='Approved',approved_by=${M},approved_at=now() where template_id=${tpl}`;await db.exec('reset session_replication_role');
 const service={action:'bulk_setup_apply',confirm:true,operation:'ENGAGEMENT',template_id:tpl,service_code:'TAX-COMP',period_start:'2027-01-01',period_end:'2027-12-31',scope:'Monthly tax work for 2027',responsible_staff:actors.ASSISTANT.staff_id,reviewer_staff:actors.MANAGER2.staff_id,rows:[{client_id:A}]},eng=await bs('MANAGER',service);
 assert.equal(await count('projects'),2,'the template uses the existing project or stops');assert.match(eng.results[0].reason||'',/recurring schedule/);
 await tx`update erp_private.project_schedules set enabled=false where project_id=${pr[0].project_id}`;
 const onIt=await bs('MANAGER',service);assert.equal(onIt.summary.applied,1,JSON.stringify(onIt.summary));assert.equal(await count('projects'),2);
 assert.equal((await one('select project_id p from erp_private.engagement_setups where client_id=$1',A)).p,pr[0].project_id,'the service goes on the open project');

 // 8. The outstanding list is read from the records, for the clients each person may open.
 const reg=await act('MANAGER',{action:'client_setup_outstanding_read'}),of=c=>reg.items.filter(i=>i.client_id===c).map(i=>i.item);
 for(const x of ['Verified KYC file','Verified tax profile','Stock categories','Draft project not active'])assert.ok(of(A).includes(x),x+': '+of(A));assert.ok(of(A).some(x=>/recorded details? to verify/.test(x)));
 assert.ok(of(C).includes('No project'));assert.ok(of(C).includes('Legal identity evidence'));assert.ok(of(C).includes('Chart of accounts'));assert.equal(reg.held.length,0);assert.equal(reg.items.find(i=>i.client_id===A).follow_up_on,day(30));
 const sup=await act('SUPERVISOR',{action:'client_setup_outstanding_read'});assert.deepEqual(sup.held,[]);assert.ok(sup.clients<=3);
 const asst=await act('ASSISTANT',{action:'client_setup_outstanding_read'});assert.ok(!asst.items.some(i=>i.group==='Project'));
});
