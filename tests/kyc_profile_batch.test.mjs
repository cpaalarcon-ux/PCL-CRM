import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {checkProfileRows,profileKey,reviewDue,addMonths,entityFor}=await import('../supabase/functions/staff-workspace-v12/kyc-profile-batch-rules.mjs');
const {kycProfileBatchStage}=await import('../supabase/functions/staff-workspace-v12/kyc-profile-batch-actions.ts');
const {engagementAction}=await import('../supabase/functions/staff-workspace-v12/engagement-actions.ts');
const {default:ExcelJS}=await import('exceljs');
const HEADS=['No','Client name','KRA PIN','Legal structure (ERP)','Risk rating *','PEP status *','PEP: who, and the relationship','Conflict and independence review done *','Screening date *','Screening result and source *','Prepared by (staff)'];
const KEYS=[null,'name','pin','structure','risk','pep','pep_note','conflict','date','result','by'];
const STAFF=[{staff_id:'s1',full_name:'Fictional Seller'},{staff_id:'s2',full_name:'Fictional Twin'},{staff_id:'s3',full_name:'Fictional Twin'}];
const ctx={staff:STAFF,today:'2026-11-29'};
const good={name:'Fictional One Ltd',pin:'P000000021A',structure:'Limited Company',risk:'Low',pep:'Not a PEP',conflict:'Yes',date:'20/11/2026',result:'Physical documents prepared by Fictional Seller',by:'Fictional Seller-PCL0013'};
const rows=list=>list.map((o,i)=>({row:i+5,values:o}));
test('profile rules: headings, review dates, and every problem names its row',()=>{
 assert.equal(profileKey('Risk rating *'),'risk');assert.equal(profileKey('PEP: who, and the relationship'),'pep_note');assert.equal(profileKey('Conflict and independence review done *'),'conflict');assert.equal(profileKey('Screening result and source *'),'result');assert.equal(profileKey('Prepared by (staff)'),'by');assert.equal(profileKey('Year-end month *'),null);
 assert.equal(reviewDue('2026-11-20','Low','Not a PEP'),'2028-11-20');assert.equal(reviewDue('2026-11-20','Medium','Not a PEP'),'2027-11-20');assert.equal(reviewDue('2026-11-20','Low','PEP'),'2027-11-20');assert.equal(addMonths('2026-02-28',12),'2027-02-28');assert.equal(addMonths('2028-02-29',12),'2029-02-28');
 assert.equal(entityFor('Limited Company'),'Company');assert.equal(entityFor('Individual'),'Sole proprietor');assert.equal(entityFor('Trust'),'Other');
 const ok=checkProfileRows(rows([good,{...good,name:'Fictional Two Ltd',pin:'P000000022B',risk:'medium',pep:'pep',pep_note:'Owners deal with politicians when handling tenders',date:new Date('2026-11-20T00:00:00Z'),by:'FICTIONAL SELLER (PLC0013)'},{name:'Fictional Three Ltd',pin:'P000000029J'}]),ctx);
 assert.deepEqual(ok.errors,[]);assert.equal(ok.records.length,2);assert.equal(ok.not_ready,1);assert.equal(ok.records[0].by,'s1');assert.equal(ok.records[0].review_due,'2028-11-20');assert.equal(ok.records[1].review_due,'2027-11-20');assert.equal(ok.records[1].pep_status,'PEP');assert.equal(ok.records[1].risk,'Medium');
 const bad=JSON.stringify(checkProfileRows(rows([
  {...good,pin:'123'},{...good,pin:'P000000022B',risk:''},{...good,pin:'P000000023C',risk:'Severe'},{...good,pin:'P000000024D',pep:''},{...good,pin:'P000000025E',pep:'PEP',pep_note:'short'},{...good,pin:'P000000026F',conflict:'maybe'},
  {...good,pin:'P000000027G',date:'2027-01-01'},{...good,pin:'P000000028H',date:'soon'},{...good,pin:'P000000029J',result:''},{...good,pin:'P000000030K',by:''},{...good,pin:'P000000031L',by:'Nobody Here'},{...good,pin:'P000000032M',by:'Fictional Twin'},good,good]),ctx).errors);
 for(const re of [/123 is not a valid KRA PIN/,/the risk rating is blank/,/“Severe” is not Low, Medium or High/,/the PEP status is blank/,/at least 10 characters/,/“maybe” is not Yes or No/,/cannot be in the future/,/“soon” is not a date/,/screening result and source is blank/,/say which colleague did the screening/,/“Nobody Here” is not an active member of staff/,/matches 2 staff members/,/is listed twice/])assert.match(bad,re);
 assert.match(JSON.stringify(checkProfileRows([],ctx).errors),/no client rows/);
});

const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
tx.savepoint=async fn=>{await db.exec('savepoint rs');try{const r=await fn(tx);await db.exec('release savepoint rs');return r;}catch(e){await db.exec('rollback to savepoint rs');throw e;}};
const book=async(sheets)=>{const wb=new ExcelJS.Workbook();for(const [name,list] of Object.entries(sheets)){const ws=wb.addWorksheet(name);for(const r of list)ws.addRow(r);}return Buffer.from(await wb.xlsx.writeBuffer());};
const upload=async(sheets,mode)=>{const f=new FormData();f.set('file',new File([await book(sheets)],'clients.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));if(mode)f.set('mode',mode);return f;};
const stage=(role,f)=>as(role,a=>kycProfileBatchStage(tx,a,f));
const line=o=>KEYS.map(k=>k?o[k]??null:null);
const sheet=list=>({Clients:[['PCL Nexus title'],['help'],[],HEADS,...list.map(line)]});
test('profile loader: Manager or Partner previews, then records profiles; existing profiles and unfilled rows are left alone',async()=>{
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'V3QA','Fictional V3 firm')`;
 for(const role of ['MANAGER','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Firm')`;}
 const C1=id(),C2=id(),C3=id(),C4=id(),C5=id(),C6=id();
 for(const [cid,name,pin] of [[C1,'Fictional One Ltd','P000000021A'],[C2,'Fictional Two Ltd','P000000022B'],[C3,'Fictional Three Ltd','P000000029J'],[C4,'Fictional Four Ltd','P000000040K'],[C5,'Fictional Five Ltd','P000000050L'],[C6,'Fictional Six Ltd','P000000060M']])await tx`insert into erp_private.clients(client_id,company_name,kra_pin,record_status,owner_staff_id,is_uat_fixture) values(${cid},${name},${pin},'Existing',${actors.MANAGER.staff_id},true)`.then(()=>tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${cid},${F})`);
 await tx`update erp_private.clients set incorporation_date='2015-06-01',is_pie=false,audit_requested=true where client_id=${C1}`;
 await as('MANAGER',a=>engagementAction(tx,a,{action:'compliance_save',client_id:C2,entity_type:'Company',risk_rating:'High',pep_status:'Not a PEP',conflict_checked:true,sanctions_date:'2026-01-05',sanctions_result:'Existing entry',review_due:'2027-01-05'}));
 const count=async()=>(await tx`select count(*)::int n from erp_private.client_compliance`)[0].n;
 const one={name:'Fictional One Ltd',pin:'P000000021A',structure:'Limited Company',risk:'Medium',pep:'PEP',pep_note:'Owners deal with politicians when handling tenders',conflict:'Yes',date:'20/11/2026',result:'Physical documents prepared by Fictional ASSISTANT',by:'Fictional ASSISTANT-PCL0013'};
 const existing={...one,name:'Fictional Two Ltd',pin:'P000000022B',risk:'Low',pep:'',pep_note:'',by:''},unfilled={name:'Fictional Three Ltd',pin:'P000000029J',structure:'Limited Company'};
 const four={...one,name:'Fictional Four Ltd',pin:'P000000040K',risk:'Low',pep:'Not a PEP',pep_note:''};
 const file=[one,existing,unfilled,four];
 await assert.rejects(async()=>stage('ASSISTANT',await upload(sheet(file))),/Manager or Partner/);
 await assert.rejects(async()=>stage('MANAGER',await upload({Other:[['x']]})),/“Clients”/);
 await assert.rejects(async()=>stage('MANAGER',await upload({Clients:[['nothing']]})),/heading row/);
 for(const [bad,re] of [[{...one,name:'Someone Else Ltd'},/not Someone Else Ltd/],[{...one,pin:'P000000099Z',name:'Nobody'},/not a client you can open/],[{...one,by:'Nobody Here'},/not an active member of staff/],[{...one,pep:''},/PEP status is blank/]]){
  const out=await stage('MANAGER',await upload(sheet([bad]),'load'));assert.equal(out.status,'VALIDATION_FAILED');assert.match(JSON.stringify(out.errors),re);}
 assert.equal(await count(),1);
 // A Manager can only see their own reports in the staff list, so a peer Manager must be matched through the name list the loader is given.
 {const peer={staff_id:id(),auth_user_id:id()};await tx`insert into auth.users(id) values(${peer.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${peer.staff_id},${peer.auth_user_id},'PEERM','peerm','PEER MANAGER','MANAGER','Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${peer.staff_id},${F},'Firm')`;
  const seen=await as('MANAGER',async()=>tx`select staff_id from erp_private.staff_members where staff_id=${peer.staff_id}`);assert.equal(seen.length,0,'the signed-in Manager cannot read the peer Manager directly');
  const viaPeer=await stage('MANAGER',await upload(sheet([{...one,by:'PEER MANAGER (PCL0099)'}]),'preview'));assert.equal(viaPeer.status,'PREVIEW');assert.equal(viaPeer.would_record,1);
  const names=await as('ASSISTANT',async()=>tx`select * from erp_private.active_staff_names()`);assert.equal(names.length,0,'an Assistant gets no staff names');}
 const pre=await stage('MANAGER',await upload(sheet(file),'preview'));assert.equal(pre.status,'PREVIEW');assert.equal(pre.would_record,2);assert.equal(pre.not_ready,1);assert.equal(pre.skipped_existing.length,1);assert.equal(await count(),1);
 assert.equal(pre.clients.find(c=>c.pin==='P000000021A').review_due,'2027-11-20');assert.equal(pre.clients.find(c=>c.pin==='P000000040K').review_due,'2028-11-20');
 const out=await stage('MANAGER',await upload(sheet(file),'load'));assert.equal(out.status,'LOADED');assert.equal(out.recorded,2);assert.match(out.batch_ref,/^KP-\d{8}-/);assert.equal(await count(),3);
 const k=(await tx`select * from erp_private.client_compliance where client_id=${C1}`)[0];
 assert.equal(k.pep_status,'PEP');assert.equal(k.is_pep,true);assert.equal(k.risk_rating,'Medium');assert.equal(k.entity_type,'Other');assert.equal(String(k.sanctions_date).slice(0,10)==='2026-11-20'||k.sanctions_date.toISOString?.().slice(0,10)==='2026-11-20',true);
 assert.equal(k.pep_screened_by,actors.ASSISTANT.staff_id);assert.equal(k.last_edited_by,actors.MANAGER.staff_id);assert.equal(k.verified_by,null);assert.equal(k.conflict_checked,true);assert.match(k.notes,/batch KP-/);
 assert.equal(new Date(k.pep_screened_on).toISOString().slice(0,10),'2026-11-20');assert.equal(new Date(k.review_due).toISOString().slice(0,10),'2027-11-20');
 const c1=(await tx`select incorporation_date,is_pie,audit_requested from erp_private.clients where client_id=${C1}`)[0];assert.equal(new Date(c1.incorporation_date).toISOString().slice(0,10),'2015-06-01');assert.equal(c1.audit_requested,true);
 assert.equal((await tx`select risk_rating from erp_private.client_compliance where client_id=${C2}`)[0].risk_rating,'High');
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action='KYC_PROFILE_BATCH_LOADED'`)[0].n,1);
 const again=await stage('MANAGER',await upload(sheet(file),'load'));assert.equal(again.recorded,0);assert.equal(again.skipped_existing.length,3);assert.equal(await count(),3);
 // Large files are recorded one group at a time: the same file is sent again until nothing remains, and the batch reference ties the groups together.
 const five={...one,name:'Fictional Five Ltd',pin:'P000000050L',risk:'Low',pep:'Not a PEP',pep_note:''},six={...one,name:'Fictional Six Ltd',pin:'P000000060M',risk:'Low',pep:'Not a PEP',pep_note:''};
 const groupUpload=async(extra)=>{const f=await upload(sheet([five,six]),'load');for(const [k,v] of Object.entries(extra))f.set(k,v);return f;};
 const pv=await stage('MANAGER',await upload(sheet([five,six]),'preview'));assert.equal(pv.would_record,2);assert.equal(pv.remaining,2);assert.equal(await count(),3);
 const g1=await stage('MANAGER',await groupUpload({limit:'1'}));assert.equal(g1.status,'LOADED');assert.equal(g1.recorded,1);assert.equal(g1.remaining,1);assert.match(g1.batch_ref,/^KP-\d{8}-/);assert.equal(await count(),4);
 const g2=await stage('MANAGER',await groupUpload({limit:'1',batch_ref:g1.batch_ref}));assert.equal(g2.recorded,1);assert.equal(g2.remaining,0);assert.equal(g2.batch_ref,g1.batch_ref);assert.equal(await count(),5);
 const g3=await stage('MANAGER',await groupUpload({limit:'1',batch_ref:g1.batch_ref}));assert.equal(g3.recorded,0);assert.equal(g3.remaining,0);
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action='KYC_PROFILE_BATCH_LOADED' and after_values->>'batch_ref'=${g1.batch_ref}`)[0].n,2);
 assert.equal((await tx`select count(*)::int n from erp_private.client_compliance where notes like ${'%batch '+g1.batch_ref+'%'}`)[0].n,2);
});
