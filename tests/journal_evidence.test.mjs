import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {mapAllAccounts,readyForLedger,checkJournal} from './helpers/client-mappings.mjs';
import {createRecordComments} from '../staff-record-comments.mjs';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]})),{JSDOM}=require(require.resolve('jsdom',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {ledgerAction}=await import('../supabase/functions/staff-workspace-v12/ledger-actions.ts');
const {journalEvidenceAction}=await import('../supabase/functions/staff-workspace-v12/journal-evidence-actions.ts');
const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const ledger=(role,p)=>as(role,a=>ledgerAction(tx,a,p,{download:async()=>({data:null})})),ev=(role,p)=>as(role,a=>journalEvidenceAction(tx,a,p));
// A journal that balances is posted only when something outside Nexus supports it: the case of two sales journals of KES 25,000 from a file with net sales only.
test('a journal from a net-only sales file waits for evidence, and the evidence has to agree',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'ACTQA','Fictional activity firm')`;
 for(const role of ['PARTNER','MANAGER','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional activity client',${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional activity project','TAX-COMP',${actors.MANAGER.staff_id})`;
 for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;
 await mapAllAccounts(tx,as,C);
 await tx`update erp_private.clients set legal_entity_type='Limited company',entity_evidence='Fictional verified incorporation',year_end_month=12,year_end_day=31 where client_id=${C}`;
 await readyForLedger(tx,C);
 const period=await ledger('MANAGER',{action:'ledger_period_create',project_id:P,starts_on:'2026-01-01',ends_on:'2026-12-31'}),base={project_id:P,period_id:period.period_id};
 const line=(code,debit,credit)=>({account_code:code,debit,credit,source_status:'Confirmed',source_reference:'Fictional source'}),jr=jid=>ledger('ASSISTANT',{...base,action:'ledger_journal_read',journal_id:jid});
 const send=async jid=>{let x=await jr(jid);if(x.journal.status!=='Submitted')await ledger('ASSISTANT',{...base,action:'ledger_journal_submit',journal_id:jid,revision:x.journal.revision});await checkJournal(tx,jid);};
 const post=async(jid,role='MANAGER')=>{const x=await jr(jid);return ledger(role,{...base,action:'ledger_journal_review',journal_id:jid,revision:x.journal.revision,status:'Posted',review_note:'Fictional independent review.'});};
 const op=await ledger('ASSISTANT',{...base,action:'ledger_journal_save',kind:'Opening',reference:'OPEN-2026',journal_date:'2026-01-01',evidence:'Fictional approved trial balance',lines:[line('10000',1000,0),line('30000',0,1000)]});await send(op.journal_id);await post(op.journal_id);
 const D=id(),T=id();await tx`insert into erp_private.tasks(task_id,project_id,assigned_to,task_name) values(${T},${P},${actors.ASSISTANT.staff_id},'Fictional sales task')`;await tx`insert into erp_private.documents(document_id,client_id,handling_firm_id,project_id,task_id,category,file_name,object_key,file_size_bytes,sha256,mime_type,uploaded_by) values(${D},${C},${F},${P},${T},'Working Papers','Sales net only.xlsx',${'qa/'+D},100,${'a'.repeat(64)},'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',${actors.ASSISTANT.staff_id})`;
 const summary=async(calc,starts,ends,months)=>{const i=id();await tx`insert into erp_private.period_imports(import_id,project_id,client_id,document_id,kind,source_type,coverage_mode,starts_on,ends_on,payload,source_hash,status,prepared_by) values(${i},${P},${C},${D},'Sales','ETIMS','HISTORICAL',${starts},${ends},${tx.json({...(calc?{vat_calculated:true,vat_basis:'Calculated from the category rate. The file has net sales only.'}:{}),groups:months.map(month=>({month,vat_category:'16%',net:21551.72,vat:3448.28,gross:25000,credit_net:0,credit_vat:0})),issues:[]})},${'h'+i},'Draft',${actors.ASSISTANT.staff_id})`;await tx`update erp_private.period_imports set status='Submitted' where import_id=${i}`;
  return (await ledger('ASSISTANT',{...base,action:'ledger_period_import_create',import_id:i})).journal_ids;};
 const rate=()=>tx`insert into erp_private.tax_rates(rate_key,tax_type,label,effective_from,effective_to,parameters,source_url,source_note,status,created_by,approved_by,approved_at) values('KE_VAT_STANDARD','VAT','Fictional standard rate','2026-01-01','2026-12-31','{"rate":0.16}'::jsonb,'https://example.invalid/fictional','Fictional source note','Approved',${actors.MANAGER.staff_id},${actors.PARTNER.staff_id},now())`;
 const [jan,feb]=await summary(true,'2026-01-01','2026-02-28',['2026-01','2026-02']);await send(jan);await send(feb);
 const status=async jid=>(await tx`select status from erp_private.ledger_journals where journal_id=${jid}`)[0].status;
 await t.test('no approved VAT rate, then no evidence: both are named and nothing is posted',async()=>{
  if(!(await tx`select 1 from erp_private.tax_rates where rate_key='KE_VAT_STANDARD' and status='Approved'`).length){await assert.rejects(()=>post(jan),/no approved VAT rate/);await rate();}
  await assert.rejects(()=>post(jan),/net sales only.*3,448\.28.*Record the invoices/s);assert.equal(await status(jan),'Submitted');
  assert.equal((await tx`select status from erp_private.period_imports`)[0].status,'Submitted','the summary is not confirmed by a refused posting');
  const r=await ev('MANAGER',{action:'ledger_evidence_read',journal_id:jan});
  assert.match(r.problem,/net sales only/);assert.deepEqual([r.debit,r.credit,r.net,r.vat],[25000,25000,21551.72,3448.28]);assert.equal(r.sources[0].file_name,'Sales net only.xlsx');assert.deepEqual(r.months.map(m=>m.month),['2026-01','2026-02']);
  assert.equal(r.checks.find(c=>c.label==='Evidence for the amounts').state,'stop');
 });
 const add=(role,x={})=>ev(role,{action:'ledger_evidence_add',journal_id:jan,evidence_type:'Sales invoices or eTIMS list',document_id:D,reference:'',note:'',items:[],...x});
 await t.test('evidence needs figures and a file or a place, and figures that differ keep the journal stopped',async()=>{
  await assert.rejects(()=>add('ASSISTANT'),/net sales and VAT/);await assert.rejects(()=>add('ASSISTANT',{document_id:'',reference:'short',items:[{journal_id:jan,net:1,vat:1}]}),/where the evidence is kept/);
  await assert.rejects(()=>add('ASSISTANT',{document_id:id(),items:[{journal_id:jan,net:1,vat:1}]}),/file of this client/);await assert.rejects(()=>add('ASSISTANT',{items:[{journal_id:op.journal_id,net:1,vat:1}]}),/same sales file/);
  await add('ASSISTANT',{items:[{journal_id:jan,net:'25,000',vat:'4,000'}]});
  await assert.rejects(()=>post(jan),/evidence shows net KES 25,000\.00 and VAT KES 4,000\.00.*correct the sales summary/s);
  const wrong=(await ev('ASSISTANT',{action:'ledger_evidence_read',journal_id:jan})).evidence[0];assert.equal(wrong.can_withdraw,true);
  await assert.rejects(()=>ev('ASSISTANT',{action:'ledger_evidence_withdraw',evidence_id:wrong.evidence_id,reason:'no'}),/10 characters/);
  await ev('ASSISTANT',{action:'ledger_evidence_withdraw',evidence_id:wrong.evidence_id,reason:'These figures belong to another month.'});await assert.rejects(()=>post(jan),/net sales only/);
 });
 await t.test('one document supports both months; the person who recorded it cannot post; another can, once',async()=>{
  assert.equal((await add('MANAGER',{items:[{journal_id:jan,net:21551.72,vat:3448.28},{journal_id:feb,net:'21551.72',vat:'3448.28'}]})).recorded,2);
  await assert.rejects(()=>post(jan),/You recorded the evidence/);
  await post(jan,'PARTNER');assert.equal(await status(jan),'Posted');
  const r=await ev('ASSISTANT',{action:'ledger_evidence_read',journal_id:jan});assert.equal(r.problem,null);assert.equal(r.can_record,false);assert.ok(r.trail.some(x=>x.step==='Evidence withdrawn'));assert.equal(r.trail.at(-1).step,'Posted');
  const kept=r.evidence.find(e=>!e.withdrawn_at);assert.equal(kept.can_withdraw,false);
  await assert.rejects(()=>ev('PARTNER',{action:'ledger_evidence_withdraw',evidence_id:kept.evidence_id,reason:'Trying after the posting.'}),/already|posted/i);
  await assert.rejects(()=>as('PARTNER',()=>tx`update erp_private.journal_evidence set net_cents=1,vat_cents=1`),/permission denied/);
  await post(feb,'PARTNER');
  const x=await jr(feb),rev=await ledger('MANAGER',{...base,action:'ledger_reverse',journal_id:feb,reference:'REV-FEB',journal_date:'2026-02-28',evidence:'Fictional reason for the reversal'});assert.ok(rev.journal_id,x.journal.status);
  await ledger('MANAGER',{...base,action:'ledger_journal_submit',journal_id:rev.journal_id,revision:(await jr(rev.journal_id)).journal.revision});await post(rev.journal_id,'PARTNER');assert.equal(await status(rev.journal_id),'Posted','a reversal rests on the original');
 });
 await t.test('a file that holds VAT, lines of a workbook and a hand-typed entry with a source are not held',async()=>{
  const [mar]=await summary(false,'2026-03-01','2026-03-31',['2026-03']);await send(mar);await post(mar);assert.equal(await status(mar),'Posted');
  const adj=await ledger('ASSISTANT',{...base,action:'ledger_journal_save',kind:'Adjustment',reference:'ADJ-1',journal_date:'2026-04-30',evidence:'Fictional approved source',lines:[line('10000',90,0),line('40000',0,90)]});await send(adj.journal_id);
  await ev('ASSISTANT',{action:'ledger_evidence_add',journal_id:adj.journal_id,evidence_type:'Contract or agreement',reference:'Signed contract, client file 12',items:[]});await post(adj.journal_id);
  const B=id(),R=id(),W=id();await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by) values(${B},${P},${D},'Purchases',1,'Purchases','2026-05-01','2026-05-31','{}',1,1,0,0,${actors.ASSISTANT.staff_id})`;
  await tx`insert into erp_private.workbook_rows(row_id,batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized) values(${R},${B},${P},${C},'Purchases',2,'k1','{}',${tx.json({date:'2026-05-05',amount:100,invoice:'E-1'})})`;
  await tx`insert into erp_private.ledger_journals(journal_id,period_id,project_id,kind,journal_date,reference,description,evidence,source_snapshot,generated,prepared_by,last_prepared_by) values(${W},${period.period_id},${P},'Purchases','2026-05-31','PUR-MAY','','',${tx.json({kind:'Workbook',rows:[{row_id:R}]})},true,${actors.ASSISTANT.staff_id},${actors.ASSISTANT.staff_id})`;
  await tx`insert into erp_private.ledger_sources(source_kind,source_key,journal_id,project_id,source_revision) values('Workbook row',${R},${W},${P},1)`;
  const r=await ev('ASSISTANT',{action:'ledger_evidence_read',journal_id:W});assert.equal(r.problem,null);assert.equal(r.sources[0].lines,1);assert.match(r.checks.find(c=>c.label==='Source lines reviewed').detail,/0 of 1 lines.*1 have an invoice number; 1 have no VAT/);
 });
});
test('the panel sits above the buttons of a journal and sends only the months that were filled in',async t=>{
 const dom=new JSDOM('<dialog><table></table><div class="actions"></div><section id="c"></section></dialog>'),{document}=dom.window;t.after(()=>dom.window.close());
 const esc=s=>String(s??'').replaceAll('<','&lt;').replaceAll('"','&quot;'),sent=[],flush=()=>new Promise(r=>setTimeout(r,5));
 const read={kind:'Sales',status:'Submitted',problem:'The file had <net> sales only.',posted:false,basis:'Net only',debit:25000,credit:25000,net:21551.72,vat:3448.28,sources:[{document_id:'d1',file_name:'Sales.xlsx',can_open:true}],checks:[{label:'Evidence for the amounts',state:'stop',detail:'x'}],evidence:[],trail:[{step:'Prepared',who:'Asha · PCL0099',at:'2026-12-01T08:00:00Z'}],can_record:true,types:['Other document'],documents:[{document_id:'d1',file_name:'Sales.xlsx',category:'Working Papers'}],months:[{journal_id:'j1',month:'2026-01',reference:'A'},{journal_id:'j2',month:'2026-02',reference:'B'}]};
 const request=async p=>{sent.push(p);return p.action==='ledger_evidence_read'?read:{comments:[]};};
 await createRecordComments({request,esc,shortDate:x=>String(x).slice(0,10),canAdd:()=>true}).mount(document.querySelector('#c'),'journal','j1');await flush();
 const box=document.querySelector('#journalEvidence');assert.equal(box.nextElementSibling.className,'actions');assert.match(box.textContent,/cannot be posted yet.*The file had <net> sales only/s);
 const f=box.querySelector('form');f.elements.evidence_type.value='Other document';f.elements.reference.value='KRA acknowledgement 123';f.querySelector('[data-evidence-net="j2"]').value='21,551.72';f.querySelector('[data-evidence-vat="j2"]').value='3448.28';
 f.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await flush();
 assert.deepEqual(sent.find(p=>p.action==='ledger_evidence_add').items,[{journal_id:'j2',net:'21,551.72',vat:'3448.28'}]);
});
