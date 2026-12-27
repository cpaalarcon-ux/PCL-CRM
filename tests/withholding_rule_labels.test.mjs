import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {registryParameters} from '../supabase/functions/staff-workspace-v12/tax-registry.mjs';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const {taxConfigAction}=await import('../supabase/functions/staff-workspace-v12/tax-config-actions.ts');
globalThis.Deno=globalThis.Deno||{env:{get:k=>k==='SUPABASE_URL'?'https://yfjiculexbzpkvtapudk.supabase.co':''}};
const root=path.resolve(import.meta.dirname,'..');

test('pending legal review: pure rules',()=>{
 const rates=[{rate_key:'KE_A',legal_review_status:'Pending'},{rate_key:'KE_A',legal_review_status:'Pending'},{rate_key:'KE_B',legal_review_status:'Confirmed'},{rate_key:'KE_C'}];
 assert.equal(legalPendingRates(rates).length,2);
 const issues=legalReviewIssues(rates);assert.equal(issues.length,1);assert.match(issues[0],/KE_A.*cannot be submitted/);
 assert.deepEqual(legalReviewIssues([]),[]);
 assert.match(rateApprovalIssue({legal_review_status:'Pending',created_by:'a'},'b'),/pending legal review/);
 const good={legal_review_status:'Pending',status:'Draft',parameters:{rate:1},legal_citation:'Fictional Act section 1'};
 const partner={category_code:'PARTNER'},input={lead_name:'Fictional Lead',reference:'Memo 2026-11-07 fictional',confirmed:true};
 assert.equal(legalConfirmIssue(good,input,partner),null);
 assert.match(legalConfirmIssue(good,input,{category_code:'MANAGER'}),/Partner/);
 assert.match(legalConfirmIssue(good,{...input,reference:'short'},partner),/reference/);
 assert.match(legalConfirmIssue(good,{...input,lead_name:''},partner),/Tax Lead/);
 assert.match(legalConfirmIssue(good,{...input,confirmed:false},partner),/match/);
 assert.match(legalConfirmIssue({...good,parameters:{}},input,partner),/no figures/);
 assert.match(legalConfirmIssue({...good,legal_citation:''},input,partner),/citation/);
 assert.match(legalConfirmIssue({...good,legal_review_status:'Not required'},input,partner),/Pending/);
 assert(taxTypes.includes('Significant economic presence tax'));
 assert.throws(()=>validateCanonicalRate('KE_SEPT','Levy',{rate:1}),/Significant economic presence tax/);
 validateCanonicalRate('KE_SEPT','Significant economic presence tax',{rate:1});
});

test('payee residence and payment category are kept on withholding rules only',()=>{
 const labels={payee_residency:'Resident',payment_category:'PROF'};
 assert.deepEqual(registryParameters('Withholding tax',{rate:5,...labels}),{rate:5,...labels});
 assert.deepEqual(registryParameters('Withholding tax',{rate:5}),{rate:5},'a rule without the labels is unchanged');
 assert.deepEqual(registryParameters('Levy',{rate:5,...labels}),{rate:5});
 assert.throws(()=>registryParameters('Withholding tax',{rate:5,payee_residency:'Other'}),/Resident or Non-resident/);
});

test('withholding rules: a new dated version keeps who the rule applies to',async t=>{
 const db=new PGlite();t.after(()=>db.close());const id=()=>crypto.randomUUID(),F=id(),actors={};
 const tx=async(parts,...v)=>(await db.query(parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),''),v)).rows;tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'RLQA','Fictional rate firm')`;
 for(const role of ['PARTNER','MANAGER']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
 const act=(role,p)=>as(role,a=>taxConfigAction(tx,a,p));

 const labels={payee_residency:'Non-resident',payment_category:'PROF'},key='KE_WHT_FICTIONAL';
 const seeded=(await tx`select * from erp_private.tax_rates where rate_key='KE_WHT_PROF_NONRES' limit 1`)[0];assert.equal(seeded.parameters.payee_residency,'Non-resident','the shipped rule carries the label');
 // The isolated database only: an approved 2026 version of a fictional rule.
 await tx`insert into erp_private.tax_rates(rate_key,tax_type,label,effective_from,effective_to,parameters,source_url,source_note,legal_citation,created_by) values(${key},'Withholding tax','Fictional withholding','2026-01-01','2026-12-31',${tx.json({rate:20,...labels})},'https://www.kra.go.ke/fictional','Fictional Act section 1 for isolated test','Fictional Act section 1',${actors.MANAGER.staff_id})`;
 const rows=()=>tx`select * from erp_private.tax_rates where rate_key=${key} order by effective_from`;
 const first=(await rows())[0];await act('PARTNER',{action:'rate_approve',rate_id:first.rate_id,revision:first.revision,confirm_legal_basis:true});
 const save=(extra={})=>act('MANAGER',{action:'rate_save',rate_key:key,tax_type:'Withholding tax',label:'Fictional withholding',effective_from:'2027-01-01',effective_to:'2027-06-30',parameters:{rate:20},source_url:'https://www.kra.go.ke/fictional',source_note:'Fictional Act section 1 for isolated test',legal_citation:'Fictional Act section 1',...extra});

 // The form sends the rate only; the labels come from the approved version.
 await save();let draft=(await rows())[1];assert.deepEqual(draft.parameters,{rate:20,...labels});
 // A changed rate keeps them too, and the form cannot switch the residence of an existing rule.
 await save({rate_id:draft.rate_id,revision:draft.revision,parameters:{rate:15,payee_residency:'Resident'}});
 draft=(await rows())[1];assert.deepEqual(draft.parameters,{rate:15,...labels});
 // A draft saved before this fix has lost them: opening it and saving again puts them back.
 await tx`update erp_private.tax_rates set parameters=${tx.json({rate:20})} where rate_id=${draft.rate_id}`;
 draft=(await rows())[1];assert.deepEqual(draft.parameters,{rate:20});
 await save({rate_id:draft.rate_id,revision:draft.revision});
 assert.deepEqual((await rows())[1].parameters,{rate:20,...labels});
 assert.deepEqual((await rows())[0].parameters,{rate:20,...labels},'the approved version is untouched');
});
