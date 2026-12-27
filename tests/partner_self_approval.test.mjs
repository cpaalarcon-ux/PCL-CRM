import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {readyForLedger} from './helpers/client-mappings.mjs';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
globalThis.Deno=globalThis.Deno||{env:{get:()=>''}};
const {ledgerAction}=await import('../supabase/functions/staff-workspace-v12/ledger-actions.ts');
const {improvementAction}=await import('../supabase/functions/staff-workspace-v12/improvement-actions.ts');
const {clientChartAction}=await import('../supabase/functions/staff-workspace-v12/client-chart.ts');
const {taxConfigAction}=await import('../supabase/functions/staff-workspace-v12/tax-config-actions.ts');
const {bulkSetupAction}=await import('../supabase/functions/staff-workspace-v12/bulk-setup-actions.ts');
const {selfApprovalReason}=await import('../supabase/functions/staff-workspace-v12/self-approval-rules.mjs');
const {buildPayload,selfApprovalsHtml}=await import('../staff-bulk-setup.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
let sp=0;tx.savepoint=async fn=>{const n='sp'+(++sp);await db.exec('savepoint '+n);try{const r=await fn(tx);await db.exec('release savepoint '+n);return r;}catch(e){await db.exec('rollback to savepoint '+n);await db.exec('release savepoint '+n);throw e;}};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const storage={download:async()=>({data:null,error:new Error('not used')})};
const ledger=(role,p)=>as(role,a=>ledgerAction(tx,a,p,storage)),setup=(role,p)=>as(role,a=>improvementAction(tx,a,p,storage));
const chart=(role,p)=>as(role,a=>clientChartAction(tx,a,p)),taxc=(role,p)=>as(role,a=>taxConfigAction(tx,a,p)),bulk=(role,p)=>as(role,a=>bulkSetupAction(tx,a,p));
const REASON='Sole Partner on this client this week; Liz is on leave and no Manager is free.';
const {periodImportAction}=await import('../supabase/functions/staff-workspace-v12/period-import-actions.ts');
const overrides=async()=>(await tx`select * from erp_private.self_approval_overrides order by created_at`);

test('the reason rule: at least 20 characters',()=>{
 assert.match(selfApprovalReason('too short'),/at least 20/);
 assert.equal(selfApprovalReason(REASON),'');
 assert.deepEqual(buildPayload({operation:'CHART_APPROVE',review_note:'Checked the charts',books_pack_reviewed:true,selected:[]}),{operation:'CHART_APPROVE',review_note:'Checked the charts',books_pack_reviewed:true,rows:[]},'no override field unless a reason is typed');
 assert.equal(buildPayload({operation:'CHART_APPROVE',review_note:'x',self_approval_reason:'  '+REASON+' ',selected:[]}).self_approval_reason,REASON);
 const html=selfApprovalsHtml({note:'Quality review list',overrides:[{created_at:'2026-12-15T09:00:00Z',company_name:'Fictional <b>Ltd</b>',kind_label:'Opening TB',record_label:'Opening TB OTB-2026-000012',partner_name:'Fictional Partner',reason:REASON}]});
 assert.match(html,/Fictional &lt;b&gt;Ltd&lt;\/b&gt;/);assert.match(html,/OTB-2026-000012/);
});

test('a Partner approves their own opening TB, chart and tax profile only with a recorded override; everyone else keeps maker-checker',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'SELFQA','Fictional self-approval firm')`;
 for(const role of ['PARTNER','PARTNER2','MANAGER']){const cat=role.replace('2','');const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:cat};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${cat},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional self-approval client',${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional self-approval project','TAX-COMP',${actors.MANAGER.staff_id})`;
 for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role.replace('2','')})`;
 await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional verified incorporation',year_end_month=12,year_end_day=31 where client_id=${C}`;
 await readyForLedger(tx,C);

 // ---------------------------------------------------------------- Opening TB prepared by the Partner, including its account mappings
 const period=await ledger('PARTNER',{action:'ledger_period_create',project_id:P,starts_on:'2026-01-01',ends_on:'2026-12-31'}),base={project_id:P,period_id:period.period_id};
 for(const [code,name] of [['10000','Cash at bank'],['30000','Share capital']])await setup('PARTNER',{action:'v3_client_account_mapping_add',client_id:C,source_account_code:'SRC-'+code,source_account_name:name,erp_account_code:code,effective_from:'2026-01-01'});
 const entry=(code,debit,credit)=>({account_code:code,debit,credit,source_status:'Confirmed',source_reference:'Fictional prior-year closing TB'});
 const opening=await ledger('PARTNER',{...base,action:'ledger_journal_save',kind:'Opening',reference:'OPEN-2026',journal_date:'2026-01-01',evidence:'Fictional approved bank and capital schedules',lines:[entry('10000',100000,0),entry('30000',0,100000)]});
 let j=await ledger('PARTNER',{...base,action:'ledger_journal_read',journal_id:opening.journal_id});
 await ledger('PARTNER',{...base,action:'ledger_journal_submit',journal_id:opening.journal_id,revision:j.journal.revision});
 j=await ledger('PARTNER',{...base,action:'ledger_journal_read',journal_id:opening.journal_id});
 const review=(role,extra={})=>ledger(role,{...base,action:'ledger_journal_review',journal_id:opening.journal_id,revision:j.journal.revision,status:'Posted',review_note:'Opening balances agreed to the signed prior-year accounts.',confirm_opening_review:true,...extra});
 await assert.rejects(()=>review('PARTNER'),/Partner override/,'without a reason the preparer is pointed to the override, not let through');
 await assert.rejects(()=>review('PARTNER',{self_approval_reason:'busy'}),/at least 20 characters/);
 await assert.rejects(()=>review('PARTNER',{status:'Returned',self_approval_reason:REASON}),/Partner override|different Manager/,'the override only approves, it never stands in for a return');
 await assert.rejects(()=>review('PARTNER2',{self_approval_reason:REASON}),/did not prepare/,'a reviewer who did not prepare it uses the ordinary review');
 assert.equal((await overrides()).length,0,'a refused attempt leaves no override behind');
 // The database refuses the self-posting on its own, even with an override recorded in an earlier transaction.
 const stale=await as('PARTNER',async()=>(await tx`select erp_private.record_self_approval_override('ledger_journals',${opening.journal_id}::uuid,${REASON}) id`)[0].id);
 await assert.rejects(()=>as('PARTNER',async a=>tx`update erp_private.ledger_journals set status='Posted',reviewed_by=${a.staff_id},review_note='Direct self post attempt',self_approval_override_id=${stale} where journal_id=${opening.journal_id}`),/no matching Partner override|different Manager or Partner/);
 await assert.rejects(()=>as('PARTNER',async a=>tx`update erp_private.ledger_journals set status='Posted',reviewed_by=${a.staff_id},review_note='Direct self post attempt' where journal_id=${opening.journal_id}`),/different Manager or Partner/);
 await assert.rejects(()=>as('MANAGER',async()=>tx`select erp_private.record_self_approval_override('ledger_journals',${opening.journal_id}::uuid,${REASON})`),/Only a Partner/);
 await assert.rejects(()=>as('PARTNER',async()=>tx`insert into erp_private.self_approval_overrides(record_kind,table_name,record_key,client_id,record_label,partner_staff_id,reason) values('OPENING_TB','ledger_journals',${opening.journal_id},${C},'x',${actors.PARTNER.staff_id},${REASON})`),/permission denied/,'nobody writes the override table directly');
 const posted=await review('PARTNER',{self_approval_reason:REASON});
 assert.equal(posted.activated_mapping_count,2,'the Partner\'s own Draft mappings are activated by the same override');
 const pj=(await tx`select status,reviewed_by,prepared_by,self_approval_override_id from erp_private.ledger_journals where journal_id=${opening.journal_id}`)[0];
 assert.equal(pj.status,'Posted');assert.equal(pj.reviewed_by,pj.prepared_by);assert.ok(pj.self_approval_override_id,'the journal carries the self-approval flag');
 const ov=(await tx`select * from erp_private.self_approval_overrides where override_id=${pj.self_approval_override_id}`)[0];
 assert.equal(ov.record_kind,'OPENING_TB');assert.equal(ov.partner_staff_id,actors.PARTNER.staff_id);assert.equal(ov.reason,REASON);assert.equal(ov.client_id,C);
 const maps=await tx`select status,approved_by,created_by,self_approval_override_id from erp_private.client_account_mappings where client_id=${C} and source_account_code like 'SRC-%'`;
 assert.ok(maps.every(m=>m.status==='Active'&&m.self_approval_override_id===pj.self_approval_override_id&&m.approved_by===m.created_by));
 await assert.rejects(()=>as('PARTNER',async()=>tx`update erp_private.self_approval_overrides set reason='changed later on purpose for test' where override_id=${ov.override_id}`),/permission denied|cannot be changed/,'a recorded override cannot be edited');
 assert.ok((await tx`select 1 from erp_private.audit_events where table_name='self_approval_overrides' and record_key=${ov.override_id}`).length,'the override is in the audit trail');

 // ---------------------------------------------------------------- Client chart of accounts prepared by the Partner
 const C2=id();
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,legal_entity_type,entity_evidence,year_end_month,year_end_day) values(${C2},'Fictional self-approval chart client',${actors.MANAGER.staff_id},'Limited company','Fictional verified incorporation',12,31)`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C2},${F})`;
 const codes=(await tx`select code from erp_private.account_catalog where status='Active' and not is_legacy order by code`).map(x=>x.code);
 const prep=async(role,cid)=>as(role,async a=>(await tx`insert into erp_private.client_chart_versions(client_id,effective_from,entity_type,packs,accounts,prepared_by) values(${cid},'2026-01-01','Limited company',${'{Consultancy}'},${'{'+codes.join(',')+'}'},${a.staff_id}) returning version_id,revision`)[0]);
 const d=await prep('PARTNER',C2);
 const approve=(role,extra={})=>chart(role,{action:'v3_client_chart_review',version_id:d.version_id,revision:String(d.revision),status:'Approved',review_note:'Chart fits the entity and activities.',books_pack_reviewed:true,...extra});
 await assert.rejects(()=>approve('PARTNER'),/Partner override/);
 await assert.rejects(()=>as('PARTNER',async a=>tx`update erp_private.client_chart_versions set status='Approved',reviewed_by=${a.staff_id},reviewed_at=now(),review_note='Direct self approval attempt' where version_id=${d.version_id}`),/different Manager or Partner/,'the database still refuses a plain self-approval');
 const ca=await approve('PARTNER',{self_approval_reason:REASON});
 assert.equal(ca.status,'Approved');
 const cv=(await tx`select status,reviewed_by,prepared_by,self_approval_override_id from erp_private.client_chart_versions where version_id=${d.version_id}`)[0];
 assert.equal(cv.reviewed_by,cv.prepared_by);assert.ok(cv.self_approval_override_id);
 const read=await chart('PARTNER',{action:'v3_client_chart_read',client_id:C2});
 const shown=read.versions.find(v=>v.version_id===d.version_id);assert.equal(shown.self_approval_reason,REASON,'the chart history shows the override and its reason');
 // A Manager who prepared a chart still cannot approve it, with or without a reason.
 const C3=id();
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,legal_entity_type,entity_evidence,year_end_month,year_end_day) values(${C3},'Fictional manager chart client',${actors.MANAGER.staff_id},'Limited company','Fictional verified incorporation',12,31)`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C3},${F})`;
 const m=await prep('MANAGER',C3);
 await assert.rejects(()=>chart('MANAGER',{action:'v3_client_chart_review',version_id:m.version_id,revision:String(m.revision),status:'Approved',review_note:'Manager self approval attempt',books_pack_reviewed:true,self_approval_reason:REASON}),/Only a Partner/);

 // ---------------------------------------------------------------- Bulk chart approval: the reason applies only to the Partner's own charts
 const C4=id();
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,legal_entity_type,entity_evidence,year_end_month,year_end_day) values(${C4},'Fictional bulk self chart client',${actors.MANAGER.staff_id},'Limited company','Fictional verified incorporation',12,31)`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C4},${F})`;
 await prep('PARTNER',C4);
 const run={operation:'CHART_APPROVE',review_note:'Bulk review of the charts listed.',books_pack_reviewed:true,rows:[{client_id:C3},{client_id:C4}]};
 const plain=await bulk('PARTNER',{action:'bulk_setup_preview',...run});
 assert.equal(plain.summary.ready,1,'without a reason only the chart someone else prepared is ready');assert.match(plain.summary.exceptions[0].reason,/Partner override/);
 await assert.rejects(()=>bulk('PARTNER',{action:'bulk_setup_preview',...run,self_approval_reason:'short'}),/at least 20/);
 const before=(await overrides()).length;
 const pv=await bulk('PARTNER',{action:'bulk_setup_preview',...run,self_approval_reason:REASON});
 assert.equal(pv.summary.ready,2);assert.ok(pv.results.some(r=>/Partner self-approval/.test(r.note||'')));
 assert.equal((await overrides()).length,before,'a preview records nothing');
 const ap=await bulk('PARTNER',{action:'bulk_setup_apply',confirm:true,...run,self_approval_reason:REASON});
 assert.equal(ap.summary.applied,2);
 const flags=await tx`select client_id,self_approval_override_id from erp_private.client_chart_versions where client_id in (${C3},${C4}) and status='Approved'`;
 assert.equal(flags.find(x=>x.client_id===C3).self_approval_override_id,null,'the chart the Manager prepared is an ordinary independent review');
 assert.ok(flags.find(x=>x.client_id===C4).self_approval_override_id,'the Partner\'s own chart is flagged');

 // ---------------------------------------------------------------- Tax profile prepared by the Partner (database rule)
 const prof=await as('PARTNER',async a=>(await tx`insert into erp_private.client_tax_profiles(client_id,entity_type,residency,regime,obligations,effective_from,effective_to,notes,created_by) values(${C},'Company','Resident','Standard',${'{Company}'},'2026-01-01','2026-12-31','Fictional profile',${a.staff_id}) returning profile_id,revision`)[0]);
 const verifySql=(oid)=>as('PARTNER',async a=>{const o=oid==='new'?(await tx`select erp_private.record_self_approval_override('client_tax_profiles',${prof.profile_id}::uuid,${REASON}) id`)[0].id:oid;await tx`update erp_private.client_tax_profiles set status='Verified',verified_by=${a.staff_id},verified_at=now(),obligations_reviewed_by=${a.staff_id},obligations_reviewed_at=now(),self_approval_override_id=${o} where profile_id=${prof.profile_id}`;});
 await assert.rejects(()=>verifySql(null),/cannot verify it/);
 await assert.rejects(()=>taxc('PARTNER',{action:'tax_profile_verify',profile_id:prof.profile_id,revision:String(prof.revision),confirm_obligations:true}),/Partner override/);
 await verifySql('new');
 assert.ok((await tx`select self_approval_override_id from erp_private.client_tax_profiles where profile_id=${prof.profile_id}`)[0].self_approval_override_id);

 // ---------------------------------------------------------------- Quality review list
 const list=await bulk('MANAGER',{action:'bulk_setup_self_approvals_read'});
 assert.deepEqual(list.overrides.map(x=>x.record_kind).sort(),['CLIENT_CHART','CLIENT_CHART','OPENING_TB','OPENING_TB','TAX_PROFILE'],'the earlier direct RPC call is also listed: every recorded override shows');
 assert.ok(list.overrides.every(x=>x.partner_name==='Fictional PARTNER'&&x.reason===REASON));
 assert.equal((await bulk('PARTNER',{action:'bulk_setup_self_approvals_read',record_kind:'OPENING_TB'})).overrides.length,2);

 // ---------------------------------------------------------------- Sole practice: ordinary journals, source summaries and reports (27 Dec 2026)
 const own=async(kind,ref)=>{const x=await ledger('PARTNER',{...base,action:'ledger_journal_save',kind,reference:ref,journal_date:'2026-03-31',evidence:'Fictional supporting schedule',lines:[entry('10000',500,0),entry('30000',0,500)]});let q=await ledger('PARTNER',{...base,action:'ledger_journal_read',journal_id:x.journal_id});await ledger('PARTNER',{...base,action:'ledger_journal_submit',journal_id:x.journal_id,revision:q.journal.revision});q=await ledger('PARTNER',{...base,action:'ledger_journal_read',journal_id:x.journal_id});return q.journal;};
 const postOwn=(q,extra={})=>ledger('PARTNER',{...base,action:'ledger_journal_review',journal_id:q.journal_id,revision:q.revision,status:'Posted',review_note:'Agreed to the schedule on file.',self_approval_reason:REASON,...extra});
 const declare=n=>as('PARTNER',a=>tx`insert into erp_private.firm_practice_declarations(firm_id,practitioners,reason,declared_by) values(${F},${n},'Fictional declaration for the test',${a.staff_id})`);
 const q1=await own('Adjustment','SOLE-1');await assert.rejects(()=>postOwn(q1),/different Manager or Partner/,'nothing declared: a second person is needed');
 await declare(2);await assert.rejects(()=>postOwn(q1),/different Manager or Partner/);
 await assert.rejects(()=>as('PARTNER',()=>tx`select erp_private.record_self_approval_override('ledger_journals',${q1.journal_id}::uuid,${REASON})`),/sole practice/);
 await tx`update erp_private.staff_members set access_status='Inactive' where staff_id=${actors.PARTNER2.staff_id}`;
 await declare(1);await assert.rejects(()=>postOwn(q1,{self_approval_reason:'busy'}),/at least 20/);await assert.rejects(()=>postOwn(q1,{status:'Returned'}),/different Manager|override/);
 await postOwn(q1);const kept=(await tx`select status,self_approval_override_id o from erp_private.ledger_journals where journal_id=${q1.journal_id}`)[0];assert.equal(kept.status,'Posted');assert.ok(kept.o);
 // A Manager never approves their own work, even there.
 await assert.rejects(()=>as('MANAGER',()=>tx`select erp_private.record_self_approval_override('ledger_journals',${q1.journal_id}::uuid,${REASON})`),/Only a Partner/);
 // A report prepared by the Partner.
 const sent=await ledger('PARTNER',{...base,action:'ledger_report_submit',report_kind:'Quarter',as_of:'2026-03-31',prepared_note:'Fictional quarter report'}),rr=(await tx`select revision from erp_private.ledger_report_reviews where review_id=${sent.review_id}`)[0].revision;
 const okReport=(extra={})=>ledger('PARTNER',{...base,action:'ledger_report_review',review_id:sent.review_id,revision:rr,status:'Approved',review_note:'Agreed to the trial balance.',...extra});
 await assert.rejects(()=>okReport(),/20 characters/);assert.equal((await okReport({self_approval_reason:REASON})).status,'Approved');
 assert.equal((await ledger('PARTNER',{...base,action:'ledger_report_gate',report_kind:'Quarter',as_of:'2026-03-31'})).gate.checks.find(c=>c.code==='SIGN_OFF').ok,true,'a recorded sole practitioner approval signs the report off');
 // A source summary prepared by the Partner.
 const imp=id();const sdoc=id();await db.exec('set session_replication_role=replica');await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${sdoc},${C},${F},${P},'Import Sources','Fictional.csv',${'qa/'+sdoc},100,${'b'.repeat(64)},'text/csv',${actors.PARTNER.staff_id})`;await tx`insert into erp_private.period_imports(import_id,project_id,client_id,document_id,kind,source_type,coverage_mode,starts_on,ends_on,payload,source_hash,status,prepared_by) values(${imp},${P},${C},${sdoc},'Sales','ETIMS','MONTH_FINAL','2026-02-01','2026-02-28',${tx.json({groups:[{vat_category:'16%',net:700,vat:112}]})},'fictional-month','Submitted',${actors.PARTNER.staff_id})`;await db.exec('set session_replication_role=origin');
 const irev=(await tx`select revision from erp_private.period_imports where import_id=${imp}`)[0].revision,confirmOwn=(extra={})=>as('PARTNER',a=>periodImportAction(tx,a,{action:'period_import_review',project_id:P,import_id:imp,revision:irev,status:'Confirmed',review_note:'Agreed to the eTIMS totals.',...extra},null));
 await assert.rejects(()=>confirmOwn(),/different Supervisor, Manager or Partner/);await confirmOwn({self_approval_reason:REASON});
 assert.ok((await tx`select self_approval_override_id o from erp_private.period_imports where import_id=${imp} and status='Confirmed'`)[0].o);
 assert.equal((await as('PARTNER',()=>tx`select erp_private.tax_return_self_approval_available() ok`))[0].ok,true,'a declared sole practice may also lock its own return');
 const kinds=(await bulk('MANAGER',{action:'bulk_setup_self_approvals_read'})).overrides.map(x=>x.kind_label);for(const k of ['Journal','Report','Source summary'])assert.ok(kinds.includes(k),k);
 // Declared a partnership again: no self-approval of any kind.
 await declare(2);const q2=await own('Adjustment','PART-1');await assert.rejects(()=>postOwn(q2),/different Manager or Partner/);assert.equal((await as('PARTNER',()=>tx`select erp_private.tax_return_self_approval_available() ok`))[0].ok,false);
});
