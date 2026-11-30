// Leads are open to Assistants and Supervisors; converting a lead stays with Managers and Partners.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8'),fx='supabase/functions/staff-workspace-v12/';
import {defaultStaffAreas} from '../staff-access-control.mjs';
import {defaultActionRights} from '../staff-action-rights.mjs';
const id=()=>crypto.randomUUID(),db=new PGlite(),actors={},F=id();
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
test('Lead scoping: saved, checked, and conversion carries only an unverified registration number',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'AUDB','Fictional audit adjustments firm')`;
 for(const role of ['PARTNER','PARTNER2','MANAGER','MANAGER2','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace(/\d/,'')};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}

 const {leadAction}=await import('../supabase/functions/staff-workspace-v12/lead-actions.ts');
 tx.array=x=>'{'+x.map(v=>'"'+String(v).replace(/"/g,'\\"')+'"').join(',')+'}';tx.json=x=>JSON.stringify(x);
 const [svc]=await tx`select service_code from erp_private.services limit 1`;
 await tx`insert into erp_private.sectors(name) values('Retail') on conflict do nothing`;
 const base={action:'lead_save',request_id:id(),firm_id:F,company_name:'Fictional Scoping Ltd',primary_sector:'Retail',branch_location:'Nairobi',service_code:svc.service_code,lead_source:'Referral'};
 const saved=(await as('PARTNER',a=>leadAction(tx,a,{...base,expected_year_end:'6',entity_type:'Private company',registration_number:'pvt-ab12cd',directors:'Jane Doe\nJohn Roe',activity_code:'WHL',engagement_scope:'Monthly VAT and PAYE',proposed_fee:'45000',fee_frequency:'MONTHLY'})));
 const row=(await tx`select * from erp_private.leads where lead_id=${saved.lead_id}`)[0];
 assert.equal(row.expected_year_end,6);assert.equal(row.registration_number,'PVT-AB12CD');assert.deepEqual(row.directors,['Jane Doe','John Roe']);assert.equal(row.activity_code,'WHL');assert.equal(row.fee_frequency,'MONTHLY');assert.equal(String(row.proposed_fee),'45000.00');
 await assert.rejects(()=>as('PARTNER',a=>leadAction(tx,a,{...base,request_id:id(),company_name:'Fictional Bad Code Ltd',activity_code:'ZZZ'})),/not one of the firm/);
 await assert.rejects(()=>as('PARTNER',a=>leadAction(tx,a,{...base,request_id:id(),company_name:'Fictional Fee Ltd',proposed_fee:'100'})),/monthly, quarterly or annual/);
 const plain=await as('PARTNER',a=>leadAction(tx,a,{...base,request_id:id(),company_name:'Fictional Plain Ltd'}));
 assert.equal((await tx`select activity_code,directors from erp_private.leads where lead_id=${plain.lead_id}`)[0].activity_code,null);
 const rev=(await tx`select revision from erp_private.leads where lead_id=${saved.lead_id}`)[0].revision;
 await as('PARTNER',a=>leadAction(tx,a,{...base,lead_id:saved.lead_id,revision:rev,expected_year_end:'',activity_code:'CON',registration_number:'PVT-AB12CD'}));
 assert.equal((await tx`select expected_year_end,activity_code from erp_private.leads where lead_id=${saved.lead_id}`)[0].activity_code,'CON');
 const lead2=(await tx`select revision from erp_private.leads where lead_id=${saved.lead_id}`)[0].revision;
 const done=await as('PARTNER',a=>leadAction(tx,a,{action:'lead_convert',lead_id:saved.lead_id,revision:lead2}));
 const facts=await tx`select field_key,value,source_kind,status,source_reference from erp_private.client_field_facts where client_id=${done.client_id}`;
 assert.deepEqual(facts.map(f=>[f.field_key,f.value,f.source_kind,f.status]),[['registration_number','PVT-AB12CD','Client statement','Recorded']]);
 assert.match(facts[0].source_reference,/^Lead /);
 assert.equal((await tx`select count(*)::int n from erp_private.client_field_facts where field_key='year_end'`)[0].n,0,'the year end is never carried as a fact');
});
