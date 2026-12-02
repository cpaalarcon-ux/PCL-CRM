import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
globalThis.Deno=globalThis.Deno||{env:{get:()=>''}};
const W=await import('../supabase/functions/staff-workspace-v12/wording-actions.ts');
const M=await import('../supabase/functions/staff-workspace-v12/annual-pack-wording.mjs');
const root=path.resolve(import.meta.dirname,'..');
const db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),CL=id(),P=id(),actors={};
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}

let per;const ED='Third Edition (2025)',FW='IFRS for SMEs Accounting Standard';
const stub=(refs=['REVENUE','PPE'])=>async()=>({statements:{notes:{items:refs.map(ref=>({ref}))}},client:{name:'Fictional Mlima Traders',legal_form:'Company'},reporting:{framework:FW,edition:ED,rounding:'Whole shillings',early_application_note:'Early application of the Third Edition (2025).'},as_of:'2026-12-31'});
const lib=(role,p)=>as(role,a=>W.wordingLibraryAction(tx,a,{framework:FW,edition:ED,...p}));
const yr=(role,p,refs)=>as(role,a=>W.wordingAction(tx,a,per,p,stub(refs),'2026-12-31'));
const total=M.WORDING_DEFAULTS.reduce((n,d)=>n+M.variantKeys(d.code).length,0);

test('income tax note: written against the statements, refused when it does not agree, stale when the statements move',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'VCQA','Fictional stock firm')`;
 for(const role of ['PARTNER','MANAGER','ASSISTANT']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 const p2=actors.PARTNER2={staff_id:id(),auth_user_id:id(),session:id(),category_code:'PARTNER'};await tx`insert into auth.users(id) values(${p2.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${p2.session},${p2.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${p2.staff_id},${p2.auth_user_id},'PARTNER2','partner2','Fictional PARTNER2','PARTNER','Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${p2.session},${p2.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${p2.staff_id},${F},'Assigned')`;
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id,legal_entity_type) values(${CL},'Fictional Mlima Traders',${actors.MANAGER.staff_id},'Limited company')`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${CL},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${CL},${F},'Fictional Mlima project','TAX-COMP',${actors.MANAGER.staff_id})`;
 for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role==='PARTNER2'?'PARTNER':role})`;
 per=(await tx`insert into erp_private.ledger_periods(project_id,client_id,handling_firm_id,starts_on,ends_on,entity_type,entity_evidence,created_by) values(${P},${CL},${F},'2026-01-01','2026-12-31','Limited company','Fictional evidence',${actors.MANAGER.staff_id}) returning *`)[0];
 const stm=(o={})=>async()=>({statements:{notes:{items:[{ref:'TAX'}]},presentation:{unit_label:'KES'},profit_or_loss:{rows:[{kind:'line',code:'PL.TAX',current:o.tax??36000},{kind:'total',label:'Profit for the year',current:o.profit??64000}]},financial_position:{rows:[{code:'SFP.DEFTAX',current:6000}]}},client:{name:'Fictional Mlima Traders',legal_form:'Company'},as_of:'2026-12-31',reporting:{framework:FW,edition:ED,rounding:'Whole shillings',early_application_note:'Early application.'}});
 const yt=(role,p,o)=>as(role,a=>W.wordingAction(tx,a,per,p,stm(o),'2026-12-31'));
 const dis=(y,c)=>y.disclosures.find(d=>d.code===c);
 const fields={rate:'30',current_tax:'30000',deferred_charge:'6000',rows:[{description:'Expenses not allowed for tax',amount:'20000'}],temporary:[{description:'Capital allowances ahead of depreciation',closing:'20000',opening:'0'}]};
 let y=await yt('ASSISTANT',{action:'ledger_wording_read'});assert.ok(dis(y,'TAX_NOTE'),'offered when the year has a tax note');assert.equal(dis(y,'TAX_NOTE').optional,false,'required whenever the statements have a tax note');assert.ok(y.problems.some(p=>/Income tax: charge, reconciliation and deferred tax.* has not been declared/.test(p)),'an undeclared tax note holds the pack back');
 await assert.rejects(()=>yt('ASSISTANT',{action:'ledger_disclosure_declare',code:'TAX_NOTE',state:'Nothing to report'}),/needs a statement/);
 await assert.rejects(()=>yt('ASSISTANT',{action:'ledger_disclosure_declare',code:'TAX_NOTE',state:'Text',fields:{...fields,current_tax:'29000'}}),/does not agree with the income tax expense/);
 await assert.rejects(()=>yt('ASSISTANT',{action:'ledger_disclosure_declare',code:'TAX_NOTE',state:'Text',fields:{...fields,rows:[]}}),/reconciliation does not close/);
 const d=await yt('ASSISTANT',{action:'ledger_disclosure_declare',code:'TAX_NOTE',state:'Text',fields});
 y=await yt('MANAGER',{action:'ledger_wording_read'});const row=dis(y,'TAX_NOTE');
 assert.equal(row.draft.form_data.tied_to.pbt_kes,100000);assert.match(row.draft.body,/Income tax expense for the year: KES 36,000/);
 await yt('MANAGER',{action:'ledger_disclosure_review',disclosure_id:d.disclosure_id,decision:'Approved'});
 y=await yt('MANAGER',{action:'ledger_wording_read'});assert.match(y.sections.find(s=>s.key==='TAX_NOTE').text,/KES 36,000/);assert.ok(!y.problems.some(p=>/Income tax: charge/.test(p)));
 assert.equal(y.checklist.items.find(i=>i.code==='TAX_NOTE').status,'Met','the checklist shows the approved tax note');assert.equal(y.checklist.items.find(i=>i.code==='POL_TAX').status,'Not met');
 // the statements move: the approved note is not read as approved any more
 y=await yt('MANAGER',{action:'ledger_wording_read'},{tax:40000,profit:60000});
 assert.ok(y.problems.some(p=>/approved against figures that have since changed/.test(p)));assert.equal(y.sections.find(s=>s.key==='TAX_NOTE').text,null);assert.equal(y.complete,false);assert.equal(y.checklist.items.find(i=>i.code==='TAX_NOTE').status,'Not met','a stale note is not counted as met');
 // and the same figures again are accepted
 y=await yt('MANAGER',{action:'ledger_wording_read'});assert.ok(!y.problems.some(p=>/since changed/.test(p)));
 // the database freezes the form, and the order accepts the new code
 await assert.rejects(()=>db.query(`update erp_private.period_disclosures set form_data='{}' where disclosure_id=$1`,[d.disclosure_id]),/cannot be edited/);
 assert.deepEqual((await yt('MANAGER',{action:'ledger_disclosure_order',codes:['TAX_NOTE']})).order,['TAX_NOTE']);
});
