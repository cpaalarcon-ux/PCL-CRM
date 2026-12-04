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

test('structured disclosure forms: declared from fields, text written by the server, approval unchanged, form data frozen',async t=>{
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
 const dis=(y,c)=>y.disclosures.find(d=>d.code===c);
 // the forms are offered with their fields
 let y=await yr('ASSISTANT',{action:'ledger_wording_read'});
 assert.ok(dis(y,'DIVIDENDS').form.fields.some(f=>f.key==='paid'));assert.ok(dis(y,'COMMITMENTS').form.fields.some(f=>f.type==='rows'));assert.equal(dis(y,'PRINCIPAL_ACTIVITY').form,null);
 assert.equal(dis(y,'DIVIDENDS').optional,true);assert.ok(!y.problems.some(p=>/"Dividends" has not been declared/.test(p)),'an optional disclosure that is not declared does not hold the pack back');assert.equal(dis(y,'SHARE_CAPITAL').optional,false);assert.ok(y.problems.some(p=>/"Share capital" has not been declared/.test(p)),'share capital is required for a company, so the pack is held back until it is declared');
 // the server checks the fields
 await assert.rejects(()=>yr('ASSISTANT',{action:'ledger_disclosure_declare',code:'DIVIDENDS',state:'Text',fields:{}}),/Enter an amount paid or proposed/);
 await assert.rejects(()=>yr('ASSISTANT',{action:'ledger_disclosure_declare',code:'DIVIDENDS',state:'Text',fields:{paid:'-5'}}),/zero or more/);
 await assert.rejects(()=>yr('ASSISTANT',{action:'ledger_disclosure_declare',code:'DIVIDENDS',state:'Text',fields:{paid:'5000',hidden:'x'}}),/not a field/);
 await assert.rejects(()=>yr('ASSISTANT',{action:'ledger_disclosure_declare',code:'SHARE_CAPITAL',state:'Text',fields:{share_class:'Ordinary',authorised:'100',issued:'200',par:'10',paid_up:'Fully paid'}}),/cannot be more than the authorised/);
 await assert.rejects(()=>yr('ASSISTANT',{action:'ledger_disclosure_declare',code:'PRINCIPAL_ACTIVITY',state:'Text',fields:{x:1}}),/no form/);
 await assert.rejects(()=>yr('ASSISTANT',{action:'ledger_disclosure_declare',code:'EVENTS_AFTER',state:'Text',fields:{rows:[{date:'2027-02-01',description:'A customer closed',kind:'Wrong'}]}}),/choose one of the options/);
 // a declaration from a form: the text is the server's
 const d=await yr('ASSISTANT',{action:'ledger_disclosure_declare',code:'DIVIDENDS',state:'Text',fields:{paid:'5000',proposed:'1000',per_share:'10'},body:'Ignored text typed by hand.'});assert.equal(d.version,1);
 y=await yr('MANAGER',{action:'ledger_wording_read'});const row=dis(y,'DIVIDENDS');
 assert.equal(row.state,'Waiting for approval');assert.equal(row.draft.form_data.paid,5000);assert.match(row.draft.body,/Dividends of KES 5,000 were paid/);assert.doesNotMatch(row.draft.body,/Ignored/);
 assert.ok(y.problems.some(p=>/"Dividends" is declared and waits/.test(p)),'once declared it must be approved');
 await assert.rejects(()=>yr('ASSISTANT',{action:'ledger_disclosure_review',disclosure_id:d.disclosure_id,decision:'Approved'}),/Manager or Partner/);
 await yr('MANAGER',{action:'ledger_disclosure_review',disclosure_id:d.disclosure_id,decision:'Approved'});
 y=await yr('MANAGER',{action:'ledger_wording_read'});
 assert.equal(dis(y,'DIVIDENDS').state,'Approved');
 const sec=y.sections.find(s=>s.key==='DIVIDENDS');assert.match(sec.text,/KES 5,000/);assert.equal(sec.group,'Other disclosures');
 // the stored form is frozen once declared
 await assert.rejects(()=>db.query(`update erp_private.period_disclosures set form_data='{"paid":1}' where disclosure_id=$1`,[d.disclosure_id]),/cannot be edited/);
 // a structured commitments table and related parties
 const c=await yr('ASSISTANT',{action:'ledger_disclosure_declare',code:'COMMITMENTS',state:'Text',fields:{rows:[{kind:'Operating lease payments',within_1y:'120000',y1_5:'300000'},{}]}});
 y=await yr('MANAGER',{action:'ledger_wording_read'});assert.match(dis(y,'COMMITMENTS').draft.body,/total KES 420,000/);assert.deepEqual(dis(y,'COMMITMENTS').draft.form_data.rows.length,1);
 // hand-written text still works for the same disclosure
 const c2=await yr('MANAGER',{action:'ledger_disclosure_declare',code:'COMMITMENTS',state:'Text',body:'The entity has no capital commitments at the reporting date.'});assert.equal(c2.version,2);
 y=await yr('MANAGER',{action:'ledger_wording_read'});assert.equal(dis(y,'COMMITMENTS').draft.form_data,null);
 // nothing to report is still allowed where it was, and dividends now accept it
 const n=await yr('ASSISTANT',{action:'ledger_disclosure_declare',code:'DIVIDENDS',state:'Nothing to report'});assert.equal(n.version,2);
 // the order accepts the new disclosures
 assert.deepEqual((await yr('MANAGER',{action:'ledger_disclosure_order',codes:['DIVIDENDS','COMMITMENTS']})).order,['DIVIDENDS','COMMITMENTS']);
});
