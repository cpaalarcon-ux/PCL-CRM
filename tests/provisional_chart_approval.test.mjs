// Bulk provisional approval of client charts (27 Dec 2026): the outstanding list, the individual audit trail, making final, withdrawing, and the report gate.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
globalThis.Deno=globalThis.Deno||{env:{get:()=>''}};
const {bulkSetupAction}=await import('../supabase/functions/staff-workspace-v12/bulk-setup-actions.ts');
const {clientChartAction}=await import('../supabase/functions/staff-workspace-v12/client-chart.ts');
const {reportGate}=await import('../supabase/functions/staff-workspace-v12/report-gate-rules.mjs');
const {expandRun}=await import('../supabase/functions/staff-workspace-v12/bulk-setup-rules.mjs');
const ui=await import('../staff-bulk-setup.mjs'),{chartProvisionalHtml}=await import('../staff-books-pack.mjs');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
let sp=0;tx.savepoint=async fn=>{const n='sp'+(++sp);await db.exec('savepoint '+n);try{const r=await fn(tx);await db.exec('release savepoint '+n);return r;}catch(e){await db.exec('rollback to savepoint '+n);await db.exec('release savepoint '+n);throw e;}};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const bs=(role,p)=>as(role,a=>bulkSetupAction(tx,a,p)),chart=(role,p)=>as(role,a=>clientChartAction(tx,a,p));
const day=n=>new Date(Date.now()+n*86400000).toLocaleDateString('en-CA',{timeZone:'Africa/Nairobi'});
const REASON='The clients need their opening balances loaded while the stock settings are collected';

test('rules: the two chart runs need a real reason, a date and a check',()=>{
 const rows=[{client_id:id()}];
 assert.match(expandRun({operation:'CHART_PROVISIONAL',provisional_reason:'too short',follow_up_on:'2027-01-20',rows}).problem,/20 to 1,000/);
 assert.match(expandRun({operation:'CHART_PROVISIONAL',provisional_reason:REASON,follow_up_on:'soon',rows}).problem,/date to follow up/);
 assert.match(expandRun({operation:'CHART_PROVISIONAL',provisional_reason:REASON,follow_up_on:'2027-01-20',self_approval_reason:'short',rows}).problem,/./);
 assert.match(expandRun({operation:'CHART_FINALISE',review_note:'ok',rows}).problem,/what you checked/);
 assert.equal(expandRun({operation:'CHART_PROVISIONAL',provisional_reason:REASON,follow_up_on:'2027-01-20',rows}).rows.length,1);
});

test('tracking approved charts: the form, the date filter and the rules',()=>{
 const cs=[{client_id:'a',company_name:'A',chart_untracked_approved_on:'2026-12-11'},{client_id:'b',company_name:'B',chart_untracked_approved_on:'2026-12-27'},{client_id:'c',company_name:'C',chart_untracked_approved_on:null}],ids=l=>l.map(c=>c.client_id);
 assert.deepEqual(ids(ui.clientsFor(cs,'CHART_TRACK')),['a','b']);assert.deepEqual(ids(ui.clientsFor(cs,'CHART_TRACK','2026-12-27')),['b']);
 assert.match(ui.clientRows(ui.clientsFor(cs,'CHART_TRACK')),/Chart approved on 2026-12-11/);
 const p=ui.buildPayload({operation:'CHART_TRACK',selected:[{client_id:id()}],provisional_reason:REASON,follow_up_on:'2027-01-20'});assert.equal(expandRun(p).rows.length,1);
 assert.match(expandRun({...p,provisional_reason:'short'}).problem,/20 to 1,000/);assert.match(expandRun({...p,follow_up_on:''}).problem,/date to follow up/);
});

test('report gate: a provisional chart is its own check and never hides or fails the month-end close',()=>{
 const g=reportGate({closeGaps:['CHART_PROVISIONAL: approved on 1 Jan 2027. Still outstanding: Verified KYC file.']});
 assert.equal(g.checks.find(c=>c.code==='MONTH_CLOSE').ok,true);const c=g.checks.find(x=>x.code==='CHART_FINAL');assert.equal(c.ok,false);assert.match(c.detail,/Verified KYC file/);assert.doesNotMatch(c.detail,/CHART_PROVISIONAL/);
 assert.equal(reportGate({closeGaps:[]}).checks.some(x=>x.code==='CHART_FINAL'),false);
 assert.match(reportGate({closeGaps:['January 2027: not opened']}).checks.find(x=>x.code==='MONTH_CLOSE').detail,/January 2027/);
});

test('screen: only waiting clients are listed, text is escaped, and the request has one shape',()=>{
 const cs=[{client_id:'a',company_name:'A',chart_waiting:{prepared_by_me:true}},{client_id:'b',company_name:'B',chart_provisional:true},{client_id:'c',company_name:'C'}];
 assert.deepEqual(ui.clientsFor(cs,'CHART_PROVISIONAL').map(c=>c.client_id),['a']);assert.deepEqual(ui.clientsFor(cs,'CHART_FINALISE').map(c=>c.client_id),['b']);assert.equal(ui.clientsFor(cs,'KYC_VERIFY').length,3);
 assert.match(ui.clientRows(cs.slice(0,1)),/You prepared this chart/);
 const p=ui.buildPayload({operation:'CHART_PROVISIONAL',selected:cs.slice(0,1),provisional_reason:REASON,follow_up_on:'2027-01-20',books_pack_reviewed:true});
 assert.deepEqual([p.provisional_reason,p.follow_up_on,p.books_pack_reviewed,'self_approval_reason' in p],[REASON,'2027-01-20',true,false]);
 const html=ui.provisionalHtml({note:'n',rows:[{version_id:'v',company_name:'<b>X',status:'Open',outstanding:[{code:'KYC',label:'Verified KYC file',detail:''},{code:'TAX_PROFILE',label:'Verified tax profile',detail:''}],now_outstanding:[{code:'KYC',label:'Verified KYC file',detail:'d'}],follow_up_on:'2027-01-01',overdue:true,effective_from:'2026-01-01',events:[{event_type:'APPROVED_PROVISIONALLY',note:'<i>',actor_name:'M',created_at:'2026-12-27'}]}]});
 assert.match(html,/1 outstanding/);assert.match(html,/Follow-up overdue/);assert.match(html,/Done since approval: Verified tax profile/);assert.doesNotMatch(html,/<b>X|<i>/);
 const box=chartProvisionalHtml({status:'Open',follow_up_on:'2027-01-01',now_outstanding:[]},[],{esc:s=>String(s),shortDate:s=>s,leader:true});assert.match(box,/Make it final/);
 assert.equal(chartProvisionalHtml(null,[],{esc:s=>s,shortDate:s=>s}),'');
});

test('provisional approval from end to end, with an individual audit trail',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'PRVQA','Fictional provisional firm')`;
 for(const role of ['PARTNER','MANAGER','MANAGER2','ASSISTANT']){const cat=role.replace('2','');const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:cat};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${cat},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 const [A,B,C]=[id(),id(),id()],P=actors.PARTNER.staff_id,M=actors.MANAGER.staff_id,acts={};
 for(const [c,name] of [[A,'UAT FICTIONAL SHOP ALPHA LIMITED'],[B,'UAT FICTIONAL SHOP BETA LIMITED'],[C,'UAT FICTIONAL SHOP GAMMA LIMITED']]){
  await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,legal_entity_type,legal_structure,legal_subtype,entity_evidence,year_end_month,year_end_day) values(${c},${name},${M},'Limited company','Limited Company','Private Limited Company','Fictional verified incorporation',12,31)`;
  await tx`update erp_private.clients set is_uat_fixture=true where client_id=${c}`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;
  acts[c]=(await tx`insert into erp_private.client_activities(client_id,activity_code,is_primary,pack_code,activity_name,income_stream,effective_from,evidence,created_by) values(${c},'retail',true,'Retail','Retail shop','Business','2026-01-01','Fictional evidence',${M}) returning activity_id`)[0].activity_id;
 }
 const rows=ids=>ids.map(c=>({client_id:c})),one=async(q,...v)=>(await db.query(q,v)).rows[0];
 assert.equal((await bs('PARTNER',{action:'bulk_setup_apply',confirm:true,operation:'CHART_PROPOSE',effective_from:'2026-01-01',rows:rows([A,B,C])})).summary.applied,3);

 // The ordinary bulk approval refuses these charts because the stock settings are missing.
 const ordinary=await bs('MANAGER',{action:'bulk_setup_preview',operation:'CHART_APPROVE',review_note:'Checked against the file',rows:rows([A])});
 assert.equal(ordinary.summary.ready,0);assert.match(ordinary.summary.exceptions[0].reason,/Stock settings are incomplete/);

 const prov={operation:'CHART_PROVISIONAL',provisional_reason:REASON,follow_up_on:day(30),books_pack_reviewed:true,rows:rows([A,B])};
 // The preview shows each client's own list and writes nothing. The preparer cannot approve; an Assistant cannot open it.
 const pv=await bs('MANAGER',{action:'bulk_setup_preview',...prov});
 assert.equal(pv.summary.ready,2,JSON.stringify(pv.summary.exceptions));for(const label of ['Stock update method','Stock categories','VAT categories sold','Verified tax profile','Verified KYC file'])assert.match(pv.results[0].note,new RegExp(label));assert.doesNotMatch(pv.results[0].note,/Legal identity/);
 assert.equal((await one('select count(*)::int n from erp_private.client_chart_provisional')).n,0);
 const own=await bs('PARTNER',{action:'bulk_setup_preview',...prov});assert.equal(own.summary.ready,0);assert.match(own.summary.exceptions[0].reason,/different Manager or Partner/);
 await assert.rejects(()=>bs('ASSISTANT',{action:'bulk_setup_preview',...prov}),/Manager or Partner/);
 await assert.rejects(()=>bs('MANAGER',{action:'bulk_setup_apply',confirm:true,...prov,books_pack_reviewed:false}),/Books set-up pack/);
 const far=await bs('MANAGER',{action:'bulk_setup_preview',...prov,follow_up_on:day(120)});assert.match(far.summary.exceptions[0].reason,/90 days/);

 const done=await bs('MANAGER',{action:'bulk_setup_apply',confirm:true,...prov});assert.equal(done.summary.applied,2);
 const recs=(await db.query('select * from erp_private.client_chart_provisional')).rows;assert.equal(recs.length,2);assert.ok(recs.every(r=>r.status==='Open'&&r.approved_by===M&&r.outstanding.length===5));
 assert.equal((await one(`select count(*)::int n from erp_private.client_chart_provisional_events where event_type='APPROVED_PROVISIONALLY'`)).n,2,'one event for each client');
 assert.equal((await one('select status from erp_private.client_chart_versions where client_id=$1',A)).status,'Approved','the chart is in use');
 // The Partner override still works, and is recorded as such.
 const self=await bs('PARTNER',{action:'bulk_setup_apply',confirm:true,...prov,rows:rows([C]),self_approval_reason:'No other Manager or Partner is available this week'});assert.equal(self.summary.applied,1,JSON.stringify(self.summary));
 const vOf=async c=>(await one(`select version_id from erp_private.client_chart_versions where client_id=$1 order by created_at desc limit 1`,c)).version_id,[vA,vB,vC]=[await vOf(A),await vOf(B),await vOf(C)];
 assert.match((await one('select own_work_reason r from erp_private.client_chart_provisional_events where version_id=$1',vC)).r,/No other Manager/);

 // Nobody can write to the records directly, or change them.
 await assert.rejects(()=>as('MANAGER',()=>tx`update erp_private.client_chart_provisional set status='Final'`),/permission denied/);
 await assert.rejects(()=>as('MANAGER',()=>tx`insert into erp_private.client_chart_provisional_events(version_id,client_id,event_type,actor_staff_id,note,outstanding) values(${vA},${A},'MADE_FINAL',${M},'Made up event','[]')`),/permission denied/);
 await assert.rejects(()=>db.query('delete from erp_private.client_chart_provisional_events'),/audit trail/);
 await assert.rejects(()=>db.query(`update erp_private.client_chart_provisional set reason='Something else entirely'`),/audit trail/);
 await assert.rejects(()=>as('MANAGER',()=>tx`select erp_private.chart_provisional_record(${vA}::uuid,'A second record later on',${day(5)}::date)`),/only with the approval itself/);
 await assert.rejects(()=>as('MANAGER',()=>tx`update erp_private.client_chart_versions set status='Withdrawn' where version_id=${vA}`),/Only a draft chart/);

 // The report gate names it for this client's project; it is not final while anything is outstanding.
 const PR=id();await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id,status) values(${PR},${A},${F},'Fictional engagement','TAX-COMP',${M},'Draft')`;
 const gaps=async()=>(await as('MANAGER',()=>tx`select erp_private.month_close_gaps(${PR}::uuid,'2026-01-01'::date,'2026-01-31'::date) g`))[0].g;
 assert.match((await gaps()).join(),/CHART_PROVISIONAL: .*Verified KYC file/);
 const fin={operation:'CHART_FINALISE',review_note:'Checked the records of each client',rows:rows([A,B])};
 const early=await bs('MANAGER2',{action:'bulk_setup_preview',...fin});assert.equal(early.summary.ready,0);assert.match(early.summary.exceptions[0].reason,/Still outstanding: .*Verified KYC file/);

 // The requirements of A are completed on their own screens (written directly here).
 await db.exec('set session_replication_role=replica');
 await tx`insert into erp_private.stock_policy_versions(client_id,activity_id,inventory_method,valuation_basis,effective_from,count_frequency,evidence,configured_by) select ${A},${acts[A]},'Periodic','Cost','2026-01-01','Monthly','Fictional',${M}`.catch(async()=>{const d=(await db.query(`select pg_get_constraintdef(oid) d from pg_constraint where conrelid='erp_private.stock_policy_versions'::regclass and contype='c'`)).rows;throw Error(JSON.stringify(d));});
 await tx`insert into erp_private.stock_categories(client_id,activity_id,inventory_use,stock_class,created_by) values(${A},${acts[A]},'Goods for resale','General goods',${M})`;
 await tx`update erp_private.clients set vat_categories_sold='{16%}' where client_id=${A}`;
 await tx`insert into erp_private.client_tax_profiles(client_id,entity_type,residency,regime,obligations,effective_from,effective_to,notes,status,created_by,verified_by,verified_at) values(${A},'Company','Resident','Standard',ARRAY['VAT','PAYE'],'2026-01-01','2027-12-31','Fictional','Verified',${P},${M},now())`;
 await tx`insert into erp_private.client_compliance(client_id,verified_by,verified_at,review_due) values(${A},${M},now(),${day(300)}) on conflict(client_id) do update set verified_by=excluded.verified_by,verified_at=excluded.verified_at,review_due=excluded.review_due`;
 await db.exec('reset session_replication_role');
 const list=await bs('MANAGER2',{action:'bulk_setup_provisional_read'}),rA=list.rows.find(r=>r.client_id===A);
 assert.equal(list.rows.length,3);assert.equal(rA.outstanding.length,5);assert.deepEqual(rA.now_outstanding,[]);assert.equal(rA.overdue,false);assert.equal(rA.events.length,1);
 assert.match((await gaps()).join(),/can make it final/,'still blocked until somebody makes it final');
 const ownFinal=await bs('PARTNER',{action:'bulk_setup_preview',...fin,rows:rows([A])});assert.match(ownFinal.summary.exceptions[0].reason,/You prepared this chart/);
 const made=await bs('MANAGER2',{action:'bulk_setup_apply',confirm:true,...fin});assert.deepEqual([made.summary.applied,made.summary.skipped],[1,1]);
 assert.deepEqual(await gaps(),[]);
 const read=await chart('MANAGER',{action:'v3_client_chart_read',client_id:A});assert.equal(read.provisional.status,'Final');assert.deepEqual(read.provisional_events.map(e=>e.event_type).sort(),['APPROVED_PROVISIONALLY','MADE_FINAL']);
 await assert.rejects(()=>chart('MANAGER2',{action:'v3_client_chart_withdraw',version_id:vA,note:'It is already final'}),/already closed/);

 // Withdrawing: refused once in use; otherwise the version is kept as Withdrawn and a new chart can be prepared.
 await assert.rejects(()=>chart('MANAGER',{action:'v3_client_chart_withdraw',version_id:vB,note:'short'}),/at least 10/);
 await db.exec('set session_replication_role=replica');const code=(await one('select accounts[1] c from erp_private.client_chart_versions where version_id=$1',vB)).c;
 const map=(await tx`insert into erp_private.client_account_mappings(client_id,source_account_code,source_account_name,erp_account_code,effective_from,created_by,status) values(${B},'X1','Fictional',${code},'2026-01-01',${M},'Draft') returning mapping_id`)[0].mapping_id;await db.exec('reset session_replication_role');
 await assert.rejects(()=>chart('MANAGER',{action:'v3_client_chart_withdraw',version_id:vB,note:'The client gave us the wrong activity'}),/already in use/);
 await db.exec('set session_replication_role=replica');await tx`delete from erp_private.client_account_mappings where mapping_id=${map}`;await db.exec('reset session_replication_role');
 assert.equal((await chart('MANAGER',{action:'v3_client_chart_withdraw',version_id:vB,note:'The client gave us the wrong activity'})).status,'Withdrawn');
 assert.equal((await one('select status from erp_private.client_chart_versions where version_id=$1',vB)).status,'Withdrawn');
 assert.equal((await chart('MANAGER2',{action:'v3_client_chart_withdraw',version_id:vC,note:'Self-approved chart withdrawn here'})).status,'Withdrawn','a self-approved provisional chart can be withdrawn too');
 assert.equal((await chart('PARTNER',{action:'v3_client_chart_propose',client_id:B,effective_from:'2026-01-01'})).status,'Draft');

 // One chart approved alone with stock settings missing is tracked in the same way.
 const d=await one(`select version_id,revision from erp_private.client_chart_versions where client_id=$1 and status='Draft'`,B);
 const alone=await chart('MANAGER',{action:'v3_client_chart_review',version_id:d.version_id,revision:String(d.revision),status:'Approved',review_note:'Reviewed on its own screen',stock_gap_reason:'Waiting for the client'});assert.equal(alone.provisional,true);
 assert.equal((await one('select status from erp_private.client_chart_provisional where version_id=$1',d.version_id)).status,'Open');

 // A chart approved before provisional approval existed: approved in the ordinary way, with details missing and no provisional record.
 const T=id();await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,legal_entity_type,legal_structure,legal_subtype,entity_evidence,year_end_month,year_end_day,is_uat_fixture) values(${T},'UAT FICTIONAL SHOP DELTA LIMITED',${M},'Limited company','Limited Company','Private Limited Company','Fictional verified incorporation',12,31,true)`;
 await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${T},${F})`;
 await tx`insert into erp_private.client_activities(client_id,activity_code,is_primary,pack_code,activity_name,income_stream,effective_from,evidence,created_by) values(${T},'retail',true,'Retail','Retail shop','Business','2026-01-01','Fictional evidence',${M})`;
 await bs('PARTNER',{action:'bulk_setup_apply',confirm:true,operation:'CHART_PROPOSE',effective_from:'2026-01-01',rows:rows([T])});
 await db.exec('set session_replication_role=replica');await db.query(`update erp_private.client_chart_versions set status='Approved',reviewed_by=$2,reviewed_at='2026-12-27 20:40+00',review_note='Provisional chart approval, stock details to follow' where client_id=$1`,[T,M]);await db.exec('reset session_replication_role');
 const track={operation:'CHART_TRACK',provisional_reason:'Approved by hand before provisional approval existed',follow_up_on:day(30),rows:rows([T,B])};
 const listed=async()=>(await bs('MANAGER2',{action:'bulk_setup_options'})).clients.find(c=>c.client_id===T).chart_untracked_approved_on;
 assert.equal(await listed(),'2026-12-27');
 const tp=await bs('MANAGER2',{action:'bulk_setup_preview',...track});assert.equal(tp.summary.ready,1);assert.match(tp.results[0].note,/Stock update method.*Verified KYC file/);assert.match(tp.summary.exceptions[0].reason,/already has a provisional record/);
 assert.equal((await one('select count(*)::int n from erp_private.client_chart_provisional where client_id=$1',T)).n,0,'the preview writes nothing');
 await assert.rejects(()=>bs('ASSISTANT',{action:'bulk_setup_preview',...track}),/Manager or Partner/);
 assert.match((await bs('MANAGER2',{action:'bulk_setup_preview',...track,follow_up_on:day(120)})).summary.exceptions[0].reason,/90 days/);
 const before=await one('select * from erp_private.client_chart_versions where client_id=$1',T);
 assert.equal((await bs('MANAGER2',{action:'bulk_setup_apply',confirm:true,...track})).summary.applied,1);
 assert.deepEqual(await one('select * from erp_private.client_chart_versions where client_id=$1',T),before,'the approval itself is unchanged');
 const rec=await one('select * from erp_private.client_chart_provisional where client_id=$1',T);
 assert.equal(rec.approved_by,M);assert.equal(new Date(rec.approved_at).toISOString(),'2026-12-27T20:40:00.000Z');assert.equal(rec.status,'Open');
 const evs=(await db.query('select event_type,actor_staff_id from erp_private.client_chart_provisional_events where client_id=$1',[T])).rows;assert.deepEqual(evs,[{event_type:'TRACKED_LATER',actor_staff_id:actors.MANAGER2.staff_id}]);
 assert.equal(await listed(),null);
 assert.match((await bs('MANAGER2',{action:'bulk_setup_preview',operation:'CHART_FINALISE',review_note:'Checked the records of each client',rows:rows([T])})).summary.exceptions[0].reason,/Still outstanding/);
});
