import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {mapAllAccounts,readyForLedger,checkJournal} from './helpers/client-mappings.mjs';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {ledgerAction}=await import('../supabase/functions/staff-workspace-v12/ledger-actions.ts');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const ledger=(role,p)=>as(role,a=>ledgerAction(tx,a,p,{download:async()=>({data:null})}));
const {setPdfLib}=await import('../supabase/functions/staff-workspace-v12/suite-actions.ts');setPdfLib(createRequire(import.meta.url)(path.join(root,'supabase/functions/staff-workspace-v6/node_modules/pdf-lib')));

test('client tax report: created once with a reference, confirmed by someone else, and sent only after that',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'RNQA','Fictional activity firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional activity client',${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional activity project','TAX-COMP',${actors.MANAGER.staff_id})`;
 for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;
 await mapAllAccounts(tx,as,C);
 await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional verified incorporation',year_end_month=12,year_end_day=31 where client_id=${C}`;
 await readyForLedger(tx,C);
 const W=id(),R=id();
 await tx`insert into erp_private.client_activities(activity_id,client_id,activity_code,is_primary,pack_code,activity_name,income_stream,effective_from,evidence,created_by) values(${W},${C},'wholesale',true,'Wholesale','Wholesale trade','Business','2026-01-01','Fictional evidence',${actors.MANAGER.staff_id}),(${R},${C},'retail',false,'Retail','Retail trade','Business','2026-01-01','Fictional evidence',${actors.MANAGER.staff_id})`;

 await assert.rejects(()=>ledger('MANAGER',{action:'ledger_period_create',project_id:P,starts_on:'2024-01-01',ends_on:'2024-12-31'}),/periods ending 31 December 2025 onwards/);
 const period=await ledger('MANAGER',{action:'ledger_period_create',project_id:P,starts_on:'2026-01-01',ends_on:'2026-12-31'}),base={project_id:P,period_id:period.period_id}; const jr=async jid=>ledger('ASSISTANT',{...base,action:'ledger_journal_read',journal_id:jid});
 const post=async jid=>{let x=await jr(jid);await ledger('ASSISTANT',{...base,action:'ledger_journal_submit',journal_id:jid,revision:x.journal.revision});await checkJournal(tx,jid);x=await jr(jid);await ledger('MANAGER',{...base,action:'ledger_journal_review',journal_id:jid,revision:x.journal.revision,status:'Posted',review_note:'Fictional independent review.'});};
 const line=(code,debit,credit,activity_id)=>({account_code:code,debit,credit,activity_id,source_status:'Confirmed',source_reference:'Fictional source'});
 const opening=await ledger('ASSISTANT',{...base,action:'ledger_journal_save',kind:'Opening',reference:'OPEN-2026',journal_date:'2026-01-01',evidence:'Fictional approved TB',lines:[line('10000',1000,0),line('30000',0,1000)]});await post(opening.journal_id);
 const adj=await ledger('ASSISTANT',{...base,action:'ledger_journal_save',kind:'Adjustment',reference:'SALES-JAN',journal_date:'2026-01-31',evidence:'Fictional sales schedules',lines:[line('10000',900,0),line('40000',0,900,W)]});await post(adj.journal_id);
 await tx`update erp_private.clients set vat_categories_sold=array['16%'] where client_id=${C}`;
 const D=id();await db.exec('set session_replication_role=replica');
 await tx`insert into erp_private.period_imports(import_id,project_id,client_id,document_id,kind,source_type,coverage_mode,starts_on,ends_on,payload,source_hash,status,prepared_by) values(${id()},${P},${C},${D},'Sales','ETIMS','WEEKLY','2026-02-02','2026-02-08',${tx.json({groups:[{vat_category:'16%',net:700,vat:112}]})},'fictional-week','Confirmed',${actors.ASSISTANT.staff_id})`;
 await tx`insert into erp_private.stock_controls(project_id,activity_id,policy_id,stock_class,vat_category,starts_on,ends_on,result,snapshot,status,prepared_by,reviewed_by) values(${P},${W},${id()},'Fictional goods','16%','2026-02-02','2026-02-08','{}',${tx.json({result:{opening_value:500,closing_value:300,cost_of_sales:400}})},'Approved',${actors.ASSISTANT.staff_id},${actors.MANAGER.staff_id})`;
 await db.exec('set session_replication_role=origin');
 const ctr=(role,action,p={})=>ledger(role,{...base,action:'ledger_ctr_'+action,...p}),jan={basis:'month',on:'2026-01-31'},events=async()=>Number((await tx`select count(*) n from erp_private.ledger_report_pack_events where event='Confirmed'`)[0].n);
 // Reading registers nothing. The figures come from posted entries.
 const pre=await ctr('ASSISTANT','read',jan);assert.deepEqual([pre.window.starts_on,pre.window.as_of],['2026-01-01','2026-01-31']);assert.equal(pre.current,null);assert.equal(pre.register.length,0);
 const cells=(x,no,label)=>x.page.sections.find(s=>s.no===no).rows.find(r=>r.label===label).cells.map(c=>c.text);
 assert.equal(cells(pre,'01','Sales, excluding VAT')[4],'900');assert.match(pre.mark,/^DRAFT/);
 await assert.rejects(()=>ctr('INTERN','read',jan),/Interns can access assigned tasks|staff who prepare/);
 await assert.rejects(()=>ctr('ASSISTANT','read',{basis:'month',on:'2025-02-01'}),/financial year/);
 // A week reads the reviewed weekly update and the approved stock roll.
 const wk=await ctr('ASSISTANT','read',{basis:'week',on:'2026-02-04'});assert.deepEqual([wk.window.starts_on,wk.window.as_of],['2026-02-02','2026-02-08']);
 assert.deepEqual(cells(wk,'01','Add purchases'),['200','0','0','0','200']);assert.equal(cells(wk,'01','Gross profit')[4],'300');assert.equal(wk.provisional,true);
 // An invoice that is not in the ledger yet makes the report Provisional and says so.
 assert.doesNotMatch(wk.provisional_reasons.join(' '),/not posted yet/);
 const B=id(),RW=id();await db.exec('set session_replication_role=replica');
 await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${B},${P},${D},'Purchases',1,'Purchases','2026-01-01','2026-01-31','{}',1,1,0,0,${actors.ASSISTANT.staff_id})`;
 await tx`insert into erp_private.workbook_rows(row_id,batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized) values(${RW},${B},${P},${C},'Purchases',2,'FP-1','{}',${tx.json({date:'2026-01-15',invoice:'FP-1',party:'Fictional supplier',amount:100,vat:16})})`;
 await db.exec('set session_replication_role=origin');
 assert.match((await ctr('ASSISTANT','read',jan)).provisional_reasons.join(' '),/1 purchase or expense invoice\(s\) are not posted yet/);
 // The purchase check: unconfirmed VAT holds the final report until a reviewer decides it; an eTIMS-only description is a note, not a blocker.
 const gateNow=async()=>(await ledger('ASSISTANT',{...base,action:'ledger_report_gate',as_of:'2026-01-31',report_kind:'Year to date'})).gate,setRow=x=>as('ASSISTANT',()=>1).then(()=>tx`update erp_private.workbook_rows set normalized=${tx.json({date:'2026-01-15',invoice:'FP-1',party:'Fictional supplier',amount:100,...x})} where row_id=${RW}`);
 const purchases=g=>g.checks.find(c=>c.code==='PURCHASES');
 assert.equal(purchases(await gateNow()).ok,true);
 await db.exec('set session_replication_role=replica');await setRow({vat_category:'Unconfirmed',source_vat_category:'16%',description:'ETIMS/TIMS PURCHASES'});
 let held=await gateNow();assert.equal(purchases(held).ok,false);assert.match(purchases(held).detail,/1 purchase line has unconfirmed VAT \(1 with no VAT amount/);assert.ok(held.warnings.some(w=>w.code==='PURCHASE_TEXT'));
 await tx`insert into erp_private.tax_row_reviews(row_id,project_id,source_revision,decision,reason,reviewed_by,vat_rate_key) select row_id,project_id,revision,'Excluded','Fictional: no VAT claimed',${actors.MANAGER.staff_id},'KE_VAT_STANDARD' from erp_private.workbook_rows where row_id=${RW}`;
 assert.equal(purchases(await gateNow()).ok,true,'a reviewed line no longer holds the report');
 await tx`delete from erp_private.tax_row_reviews where row_id=${RW}`;await setRow({vat:16});await db.exec('set session_replication_role=origin');
 // Created once: the same figures give the same reference.
 const g1=await ctr('ASSISTANT','generate',jan);assert.match(g1.reference,/^CTR-[A-Z0-9]{6,20}-20260131-01$/);assert.ok(Buffer.from(g1.base64,'base64').toString('latin1').startsWith('%PDF'));assert.match(g1.file_name,/-DRAFT\.pdf$/);
 assert.equal((await ctr('ASSISTANT','generate',jan)).pack_id,g1.pack_id);
 const gw=await ctr('ASSISTANT','generate',{basis:'week',on:'2026-02-04'});assert.match(gw.reference,/-20260208-01$/);
 // Nothing is sent before a Manager or Partner who did not create it confirms.
 assert.ok((await ctr('ASSISTANT','file',{pack_id:g1.pack_id})).base64,'a draft can be printed');
 await assert.rejects(()=>ctr('ASSISTANT','send',{pack_id:g1.pack_id}),/confirms the report before it is sent/);
 await assert.rejects(()=>ctr('ASSISTANT','confirm',{pack_id:g1.pack_id}),/Manager or Partner/);await assert.rejects(()=>ctr('SUPERVISOR','confirm',{pack_id:g1.pack_id}),/Manager or Partner/);
 // A provisional report is never confirmed as final (27 Dec 2026): it can only be checked as provisional, and it keeps that mark.
 await assert.rejects(()=>ctr('MANAGER','confirm',{pack_id:g1.pack_id}),/cannot be confirmed as final/);
 const checked=await ctr('MANAGER','confirm',{pack_id:g1.pack_id,as_provisional:true});assert.deepEqual([checked.confirmed,checked.provisional],[true,true]);assert.match((await ctr('ASSISTANT','read',jan)).mark,/^PROVISIONAL$/);await assert.rejects(()=>ctr('PARTNER','confirm',{pack_id:g1.pack_id}),/Confirmed already/);
 const sent=await ctr('ASSISTANT','send',{pack_id:g1.pack_id});assert.equal(sent.confirmed,true);assert.doesNotMatch(sent.file_name,/DRAFT/);
 // Nobody confirms their own report while someone else can: not a Manager, and not the only Partner while a Manager is active.
 const gm=await ctr('MANAGER','generate',{basis:'month',on:'2026-02-28'});await assert.rejects(()=>ctr('MANAGER','confirm',{pack_id:gm.pack_id}),/Someone else confirms/);
 const own=(role,pack,sole,note)=>as(role,a=>tx`insert into erp_private.ledger_report_pack_events(pack_id,project_id,event,actor_id,sole_partner_approval,note) values(${pack},${P},'Confirmed',${a.staff_id},${sole},${note})`);
 await assert.rejects(()=>own('MANAGER',gm.pack_id,true,'A written fictional reason'),/Someone else confirms/);
 const gp=await ctr('PARTNER','generate',{basis:'quarter',on:'2026-03-31'});
 const claim={pack_id:gp.pack_id,sole_partner_approval:true,reason:'No other leader is in post.'};
 await assert.rejects(()=>ctr('PARTNER','confirm',claim),/Someone else confirms/);await assert.rejects(()=>own('PARTNER',gp.pack_id,true,'A written fictional reason'),/Someone else confirms/);
 // Being the only active leader is not enough: until the firm declares a sole practice, the Partner cannot confirm their own report.
 await tx`update erp_private.staff_members set access_status='Inactive' where staff_id=${actors.MANAGER.staff_id}`;
 const before=await events();
 await assert.rejects(()=>ctr('PARTNER','confirm',{pack_id:gp.pack_id}),/Someone else confirms/);await assert.rejects(()=>ctr('PARTNER','confirm',claim),/Someone else confirms/);
 await assert.rejects(()=>own('PARTNER',gp.pack_id,true,'A written fictional reason'),/Someone else confirms/);await assert.rejects(()=>own('PARTNER',gp.pack_id,false,null),/Someone else confirms/);
 assert.equal(await events(),before);
 const mine=(await ctr('PARTNER','read',{basis:'quarter',on:'2026-03-31'})).current;assert.equal(mine.can_confirm,false);assert.equal(mine.confirmed,false);
 // A different Manager or Partner can; the record never carries a sole-Partner flag.
 await tx`update erp_private.staff_members set access_status='Active' where staff_id=${actors.MANAGER.staff_id}`;
 await assert.rejects(()=>own('MANAGER',gp.pack_id,true,'A written fictional reason'),/only when a sole practitioner confirms/);
 assert.equal((await ctr('MANAGER','confirm',{pack_id:gp.pack_id,as_provisional:true})).confirmed,true);
 // In a declared sole practice the Partner confirms their own report with a recorded reason (27 Dec 2026).
 await as('PARTNER',a=>tx`insert into erp_private.firm_practice_declarations(firm_id,practitioners,reason,declared_by) values(${F},1,'Fictional sole practice',${a.staff_id})`);
 const gs=await ctr('PARTNER','generate',{basis:'month',on:'2026-04-30'});const mineNow=(await ctr('PARTNER','read',{basis:'month',on:'2026-04-30'})).current;assert.deepEqual([mineNow.can_confirm,mineNow.needs_reason],[true,true]);
 await assert.rejects(()=>ctr('PARTNER','confirm',{pack_id:gs.pack_id,as_provisional:true}),/20 characters/);
 assert.equal((await ctr('PARTNER','confirm',{pack_id:gs.pack_id,as_provisional:true,self_approval_reason:'I am the only practitioner in this firm.'})).confirmed,true);
 assert.deepEqual((await tx`select o.record_kind,e.sole_partner_approval sole from erp_private.ledger_report_pack_events e join erp_private.self_approval_overrides o on o.record_key=e.pack_id where e.pack_id=${gs.pack_id}`)[0],{record_kind:'CLIENT_TAX_REPORT',sole:true});
 const gn=await ctr('MANAGER','generate',{basis:'month',on:'2026-05-31'});await assert.rejects(()=>ctr('MANAGER','confirm',{pack_id:gn.pack_id,as_provisional:true,self_approval_reason:'I am the only practitioner in this firm.'}),/Someone else confirms/);
 // A confirmation belongs to the exact figures: after another posting the old report cannot be sent.
 const more=await ledger('ASSISTANT',{...base,action:'ledger_journal_save',kind:'Adjustment',reference:'SALES-JAN-2',journal_date:'2026-01-31',evidence:'Fictional late invoice',lines:[line('10000',100,0),line('40000',0,100,W)]});await post(more.journal_id);
 await assert.rejects(()=>ctr('ASSISTANT','send',{pack_id:g1.pack_id}),/figures changed/);
 const g2=await ctr('ASSISTANT','generate',jan);assert.match(g2.reference,/-20260131-02$/);assert.equal(g2.confirmed,false);
 // Lookup finds new references and Tax planning status references already printed. Old reports stay on record but cannot be signed or filed.
 const old=id();await tx`insert into erp_private.ledger_report_packs(pack_id,period_id,project_id,client_id,pack_kind,report_kind,as_of,file_format,file_name,status_word,fingerprint,is_final,report_reference,generated_by) values(${old},${period.period_id},${P},${C},'Tax planning status','Year to date','2026-01-31','pdf','old.pdf','Final',${'a'.repeat(64)},true,'TPS-FICTIONAL1-20260131-01',${actors.ASSISTANT.staff_id})`;
 const found=await ctr('SUPERVISOR','lookup',{reference:g1.reference.toLowerCase()});assert.equal(found.confirmed,true);assert.equal(found.pack_kind,'Client tax report');
 assert.equal((await ctr('SUPERVISOR','lookup',{reference:'TPS-FICTIONAL1-20260131-01'})).confirmed,false);await assert.rejects(()=>ctr('ASSISTANT','lookup',{reference:'nonsense'}),/looks like/);
 await assert.rejects(()=>as('MANAGER',a=>tx`insert into erp_private.ledger_report_pack_events(pack_id,project_id,event,actor_id) values(${g2.pack_id},${P},'Signed',${a.staff_id})`),/confirmed, not signed/);
 // The record is insert-only, and the report posted nothing itself.
 await assert.rejects(()=>as('MANAGER',()=>tx`update erp_private.ledger_report_pack_events set note='x' where pack_id=${g1.pack_id}`),/./);
 assert.equal(Number((await tx`select count(*) n from erp_private.ledger_journals where status='Posted'`)[0].n),3);
});
