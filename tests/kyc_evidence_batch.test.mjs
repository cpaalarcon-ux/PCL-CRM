import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {checkEvidenceRows,headKey,readDate}=await import('../supabase/functions/staff-workspace-v12/kyc-evidence-batch-rules.mjs');
const {kycEvidenceBatchStage}=await import('../supabase/functions/staff-workspace-v12/kyc-evidence-batch-actions.ts');
const {engagementAction}=await import('../supabase/functions/staff-workspace-v12/engagement-actions.ts');
const {policyAction}=await import('../supabase/functions/staff-workspace-v12/policy-actions.ts');
const {default:ExcelJS}=await import('exceljs');
const HEADS=['Client name *','KRA PIN','Document type *','Form *','Document reference (number on the document) *','Date on document *','Expiry date','Physical location (cabinet / file) *','Copy type *','Sighted by (staff name) *','Sighted on *','Online source *','Online reference *','Checked by *','Checked on *','Notes'];
const KEYS=['client_name','kra_pin','document_type','form','document_reference','date_on_document','expiry_date','physical_location','copy_type','sighted_by','sighted_on','online_source','online_reference','checked_by','checked_on','notes'];
const row=o=>KEYS.map(k=>o[k]??null);
const RULES=[{rule_code:'KRA_PIN',label:'KRA PIN',accepted_forms:['upload','physical','online']},{rule_code:'BANK_MANDATE',label:'Bank account details and mandate',accepted_forms:['upload','physical']}];
const STAFF=[{staff_id:'s1',full_name:'Fictional Seller'},{staff_id:'s2',full_name:'Fictional Twin'},{staff_id:'s3',full_name:'Fictional Twin'}];
const ctx={rules:RULES,staff:STAFF,today:'2026-11-28'};
const phys={client_name:'Fictional One Ltd',document_type:'KRA_PIN',form:'physical',document_reference:'PIN-1',date_on_document:'04/03/2019',physical_location:'Cabinet 2 / A12',copy_type:'Original',sighted_by:'Fictional Seller',sighted_on:'20/11/2026'};
const rows=list=>list.map((o,i)=>({row:i+4,values:Object.fromEntries(KEYS.map(k=>[k,o[k]??'']))}));

test('evidence rules: headings, dates and each form are read and every problem names its row',()=>{
 assert.equal(headKey('Document reference (number on the document) *'),'document_reference');assert.equal(headKey('Client name *'),'client_name');assert.equal(headKey('Sighted by (staff name) *'),'sighted_by');
 assert.equal(readDate('04/03/2019'),'2019-03-04');assert.equal(readDate('2019-03-04'),'2019-03-04');assert.equal(readDate('31/02/2019'),null);assert.equal(readDate('4/3/19'),null);assert.equal(readDate(new Date('2026-11-20T00:00:00Z')),'2026-11-20');assert.equal(readDate(''),'');
 const ok=checkEvidenceRows(rows([phys,{client_name:'Fictional One Ltd',document_type:'KRA PIN',form:'Online',date_on_document:'2026-11-01',online_source:'iTax',online_reference:'TCC-9',checked_by:'fictional seller',checked_on:'2026-11-20'},{client_name:'(example) Fictional One Ltd',document_type:'nonsense'}]),ctx);
 assert.deepEqual(ok.errors,[]);assert.equal(ok.records.length,2);
 for(const n of ['Fictional Seller-PCL0013','Fictional Seller (PLC0013)','FICTIONAL SELLER - PCL0013'])assert.equal(checkEvidenceRows(rows([{...phys,sighted_by:n}]),ctx).records[0].by,'s1');assert.equal(ok.records[0].evidence_date,'2019-03-04');assert.equal(ok.records[0].by,'s1');assert.equal(ok.records[1].evidence_form,'online');
 const bad=JSON.stringify(checkEvidenceRows(rows([
  {...phys,client_name:''},{...phys,document_type:'MADE_UP'},{...phys,form:'upload'},{...phys,form:'online',document_type:'BANK_MANDATE'},{...phys,form:'maybe'},
  {...phys,date_on_document:'2027-01-01'},{...phys,date_on_document:'soon'},{...phys,expiry_date:'01/01/2018'},{...phys,document_reference:''},{...phys,physical_location:''},{...phys,copy_type:'Photocopy'},
  {...phys,sighted_by:'Nobody Here'},{...phys,sighted_by:'Fictional Twin'},{...phys,sighted_on:'01/01/2019'},{...phys,sighted_on:'30/12/2026'},{...phys,kra_pin:'123'},
  {client_name:'Fictional One Ltd',document_type:'KRA_PIN',form:'online',date_on_document:'2026-11-01'},phys,phys]),ctx).errors);
 for(const re of [/client name is blank/,/“MADE_UP” is not a KYC document type/,/cannot be loaded from Excel/,/cannot be evidenced by a online record/,/“maybe” is not physical or online/,/cannot be in the future/,/“soon” is not a date/,/before the date on the document/,/Document reference is blank/,/Physical location is blank/,/“Photocopy” is not Original/,/“Nobody Here” is not an active member of staff/,/matches 2 staff members/,/sighted before the date it carries/,/123 is not a valid KRA PIN/,/Online source is blank/,/listed twice/])assert.match(bad,re);
 assert.match(JSON.stringify(checkEvidenceRows([],ctx).errors),/no evidence rows/);
});

const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
tx.savepoint=async fn=>{await db.exec('savepoint rs');try{const r=await fn(tx);await db.exec('release savepoint rs');return r;}catch(e){await db.exec('rollback to savepoint rs');throw e;}};
const book=async sheets=>{const wb=new ExcelJS.Workbook();for(const [name,list] of Object.entries(sheets)){const ws=wb.addWorksheet(name);for(const r of list)ws.addRow(r);}return Buffer.from(await wb.xlsx.writeBuffer());};
const upload=async(sheets,mode)=>{const f=new FormData();f.set('file',new File([await book(sheets)],'evidence.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));if(mode)f.set('mode',mode);return f;};
const stage=(role,f)=>as(role,a=>kycEvidenceBatchStage(tx,a,f));
const sheet=list=>({'KYC Evidence':[['KYC EVIDENCE title'],['help text'],HEADS,row({client_name:'(example) Fictional One Ltd',document_type:'KRA_PIN',form:'physical'}),...list.map(row)]});
const profile={action:'compliance_save',entity_type:'Sole proprietor',risk_rating:'Low',pep_status:'Not a PEP',conflict_checked:true,sanctions_date:'2026-11-20',sanctions_result:'Fictional QA screening only',review_due:'2027-12-31',notes:'Fictional QA client'};
test('evidence loader: Manager or Partner previews, then records physical and online evidence for clients that already have a KYC profile',async()=>{
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'V3QA','Fictional V3 firm')`;
 for(const role of ['MANAGER','ASSISTANT','SUPERVISOR']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Firm')`;}
 const C1=id(),C2=id(),C3=id();
 for(const [cid,name,pin] of [[C1,'Fictional One Ltd','P000000021A'],[C2,'Fictional Two Ltd','P000000022B'],[C3,'Fictional Three Ltd','P000000029J']])await tx`insert into erp_private.clients(client_id,company_name,kra_pin,record_status,owner_staff_id,is_uat_fixture) values(${cid},${name},${pin},'Existing',${actors.MANAGER.staff_id},true)`.then(()=>tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${cid},${F})`);
 for(const cid of [C1,C2])await as('MANAGER',a=>engagementAction(tx,a,{...profile,client_id:cid}));
 const count=async()=>(await tx`select count(*)::int n from erp_private.client_kyc_evidence`)[0].n;
 const base={...phys,client_name:'Fictional One Ltd',kra_pin:'P000000021A',sighted_by:'Fictional ASSISTANT'},online={client_name:'Fictional Two Ltd',document_type:'KRA_PIN',form:'online',date_on_document:'2026-11-01',online_source:'iTax',online_reference:'TCC-9',checked_by:'Fictional ASSISTANT',checked_on:'2026-11-20'};
 const good=[{...base,sighted_by:'Fictional ASSISTANT'},{...base,document_type:'BANK_MANDATE',document_reference:'BM-7',kra_pin:''},online];
 // 1. Only a Manager or Partner loads; the workbook needs the sheet and its heading row.
 await assert.rejects(async()=>stage('ASSISTANT',await upload(sheet(good))),/Manager or Partner/);
 await assert.rejects(async()=>stage('MANAGER',await upload({'Other':[['x']]})),/KYC Evidence/);
 await assert.rejects(async()=>stage('MANAGER',await upload({'KYC Evidence':[['nothing here']]})),/heading row/);
 // 2. Problems stop the whole file: a client with no KYC profile, an unknown client, a PIN that disagrees, an unknown staff name.
 for(const [bad,re] of [[{...base,client_name:'Fictional Three Ltd',kra_pin:''},/no KYC profile yet/],[{...base,client_name:'Not On File Ltd',kra_pin:''},/not a client you can open/],[{...base,kra_pin:'P000000099Z'},/does not match the PIN on file/],[{...base,sighted_by:'Nobody Here'},/not an active member of staff/]]){
  const out=await stage('MANAGER',await upload(sheet([base,{...bad,document_reference:'PIN-X'}],'load')));assert.equal(out.status,'VALIDATION_FAILED');assert.match(JSON.stringify(out.errors),re);}
 assert.equal(await count(),0);
 // 3. Preview saves nothing and lists what would be recorded per client.
 const pre=await stage('MANAGER',await upload(sheet(good),'preview'));assert.equal(pre.status,'PREVIEW');assert.equal(pre.would_record,3);assert.equal(pre.clients.length,2);assert.equal(await count(),0);
 // 4. Load records them. The colleague who looked is named; the Manager who loaded is the recorder.
 const out=await stage('MANAGER',await upload(sheet(good),'load'));assert.equal(out.status,'LOADED');assert.equal(out.recorded,3);assert.match(out.batch_ref,/^KE-\d{8}-/);
 const ev=await tx`select document_type,evidence_form,document_reference,evidence_date::text d,sighted_by,sighted_at::text sa,checked_by,checked_at::text ca,recorded_by,physical_location,copy_type from erp_private.client_kyc_evidence order by document_reference`;
 const pin=ev.find(e=>e.document_reference==='PIN-1');assert.equal(pin.sighted_by,actors.ASSISTANT.staff_id);assert.equal(pin.recorded_by,actors.MANAGER.staff_id);assert.equal(pin.d,'2019-03-04');assert.equal(pin.sa,'2026-11-20');assert.equal(pin.copy_type,'Original');
 const on=ev.find(e=>e.evidence_form==='online');assert.equal(on.checked_by,actors.ASSISTANT.staff_id);assert.equal(on.ca,'2026-11-20');assert.equal(on.sighted_by,null);
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action='KYC_EVIDENCE_BATCH_LOADED'`)[0].n,1);
 // 5. The same file again records nothing new.
 const again=await stage('MANAGER',await upload(sheet(good),'load'));assert.equal(again.recorded,0);assert.equal(again.skipped_existing.length,3);assert.equal(again.batch_ref,null);assert.equal(await count(),3);
 // 5b. Large files are recorded one group of whole clients at a time. The same file is sent again until nothing remains; the batch reference ties the groups together.
 await as('MANAGER',a=>engagementAction(tx,a,{...profile,client_id:C3}));
 const more=[{...base,document_reference:'PIN-G1'},{...base,client_name:'Fictional Two Ltd',kra_pin:'P000000022B',document_reference:'PIN-G2'},{...base,client_name:'Fictional Three Ltd',kra_pin:'P000000029J',document_reference:'PIN-G3'}];
 const grp=async(extra)=>{const f=await upload(sheet(more),'load');for(const [k,v] of Object.entries(extra))f.set(k,v);return f;};
 const gp=await stage('MANAGER',await upload(sheet(more),'preview'));assert.equal(gp.would_record,3);assert.equal(gp.remaining,3);assert.equal(await count(),3);
 const g1=await stage('MANAGER',await grp({limit:'1'}));assert.equal(g1.status,'LOADED');assert.equal(g1.recorded,1);assert.equal(g1.remaining,2);assert.equal(g1.clients.length,1);assert.match(g1.batch_ref,/^KE-\d{8}-/);assert.equal(await count(),4);
 const g2=await stage('MANAGER',await grp({limit:'1',batch_ref:g1.batch_ref}));assert.equal(g2.recorded,1);assert.equal(g2.remaining,1);assert.equal(g2.batch_ref,g1.batch_ref);
 const g3=await stage('MANAGER',await grp({limit:'1',batch_ref:g1.batch_ref}));assert.equal(g3.recorded,1);assert.equal(g3.remaining,0);assert.equal(await count(),6);
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action='KYC_EVIDENCE_BATCH_LOADED' and after_values->>'batch_ref'=${g1.batch_ref}`)[0].n,3);
 const g4=await stage('MANAGER',await grp({limit:'1',batch_ref:g1.batch_ref}));assert.equal(g4.recorded,0);assert.equal(g4.remaining,0);assert.equal(await count(),6);
 // 6. The loader does not verify the KYC file.
 assert.equal((await tx`select count(*)::int n from erp_private.client_compliance where verified_by is not null`)[0].n,0);
});

test('evidence rules: the printed document date is optional; the date the firm saw it is used instead',()=>{
 const r=checkEvidenceRows(rows([{...phys,date_on_document:''},{client_name:'Fictional One Ltd',document_type:'KRA PIN',form:'Online',online_source:'iTax',online_reference:'TCC-9',checked_by:'fictional seller',checked_on:'2026-11-20'}]),ctx);
 assert.deepEqual(r.errors,[]);assert.equal(r.records[0].evidence_date,'2026-11-20');assert.equal(r.records[1].evidence_date,'2026-11-20');
 const given=checkEvidenceRows(rows([phys]),ctx);assert.equal(given.records[0].evidence_date,'2019-03-04');
 const e=checkEvidenceRows(rows([{...phys,date_on_document:'',expiry_date:'01/01/2020'}]),ctx);assert.match(JSON.stringify(e.errors),/expiry date is before the date the document was seen/);
 assert.match(JSON.stringify(checkEvidenceRows(rows([{...phys,date_on_document:'soon'}]),ctx).errors),/“soon” is not a date/);
});
