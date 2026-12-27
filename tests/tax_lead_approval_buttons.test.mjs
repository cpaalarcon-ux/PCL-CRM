// Tax Leads see and can use the Approve and Record Tax Lead confirmation buttons; the preparer never can; Quick review follows the taxes named.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),mods={paths:[process.env.PCL_TEST_MODULES||process.cwd()]},{PGlite}=require(require.resolve('@electric-sql/pglite',mods)),{JSDOM}=require(require.resolve('jsdom',mods));
globalThis.Deno=globalThis.Deno||{env:{get:k=>k==='SUPABASE_URL'?'https://yfjiculexbzpkvtapudk.supabase.co':''}};
const {taxConfigAction}=await import('../supabase/functions/staff-workspace-v12/tax-config-actions.ts');
const {taxManagerAction}=await import('../supabase/functions/staff-workspace-v12/tax-manager-actions.ts');
const {settingsOwnerAction}=await import('../supabase/functions/staff-workspace-v12/settings-owner-actions.ts');
const {suiteRead}=await import('../supabase/functions/staff-workspace-v12/suite-actions.ts');
const {taxTypes}=await import('../supabase/functions/staff-workspace-v12/tax-registry.mjs');
const root=path.resolve(import.meta.dirname,'..');

test('screen: the buttons follow the server\'s list of taxes, never show to the preparer, and Partners keep them',async()=>{
 const dom=new JSDOM('<!doctype html><dialog id="editor"><div id="editorBody"></div></dialog>');globalThis.document=dom.window.document;
 const rate=(rate_id,tax_type,o={})=>({rate_id,rate_key:'KE_'+rate_id,tax_type,label:'Isolated '+rate_id,effective_from:'2026-01-01',effective_to:'2026-12-31',parameters:{rate:5},status:'Draft',created_by:'maker',legal_review_status:'Not required',revision:1,...o});
 const rates=[rate('vat','VAT'),rate('nssf','NSSF',{legal_review_status:'Pending'}),rate('levy','Levy'),rate('own','VAT',{created_by:'me'}),rate('ownpending','NSSF',{created_by:'me',legal_review_status:'Pending'})];
 const {createTaxConfigUI}=await import('../staff-tax-config.mjs');
 const shown=(category_code,types)=>{const buttons=[];const esc=x=>String(x??''),pass=()=>'';
  const ui=createTaxConfigUI({$:q=>document.querySelector(q),esc,field:pass,select:pass,form:x=>x,modal(){},request:async()=>({}),shortDate:esc,badge:esc,today:()=>'2026-06-01',area:pass,check:pass,render(){},
   button:(a,l,id)=>{if(['rate-approve','rate-legal'].includes(a))buttons.push(a+':'+id);return '';},table:(h,rows)=>JSON.stringify(rows),
   data:()=>({me:{category_code,staff_id:'me'},suite:{rates,...(types?{tax_rule_approver_types:types}:{})},clients:[],firms:[]})});
  ui.rates();return buttons.sort();};
 assert.deepEqual(shown('PARTNER'),['rate-approve:levy','rate-approve:vat','rate-legal:nssf']);
 assert.deepEqual(shown('MANAGER',taxTypes),['rate-approve:levy','rate-approve:vat','rate-legal:nssf'],'a Tax Lead for every tax');
 assert.deepEqual(shown('MANAGER',['VAT']),['rate-approve:vat'],'a Tax Lead for VAT only');
 assert.deepEqual(shown('MANAGER',[]),[],'a Manager who is not named');
 assert.deepEqual(shown('MANAGER'),[],'an older server answer never opens the buttons');
});
test('server: a Tax Lead approves the taxes they are named for, on the rules screen and in Quick review',async t=>{
 const db=new PGlite();t.after(()=>db.close());const id=()=>crypto.randomUUID(),F=id(),actors={};
 const tx=async(parts,...v)=>(await db.query(parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),''),v)).rows;tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'RLQA','Fictional rate firm')`;
 for(const role of ['PARTNER','MANAGER','MANAGER2']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace('2','')};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
 const act=(role,p)=>as(role,a=>taxConfigAction(tx,a,p));

 const config=(role,p)=>as(role,a=>taxConfigAction(tx,a,p)),lead=(o={})=>as('PARTNER',a=>taxManagerAction(tx,a,{action:'tax_manager_assign',project_id:'ALL',staff_id:actors.MANAGER2.staff_id,reason:'Named Tax Lead for the isolated check',...o}));
 const types=role=>as(role,async a=>{const r=await suiteRead(tx,null,[]);return r.tax_rule_approver_types;});
 const queue=role=>as(role,a=>settingsOwnerAction(tx,a,{action:'settings_approval_items_read',queue_keys:['approve_tax_rates']})).then(r=>r.groups[0].items);
 const save=(rate_key,tax_type,parameters,o={})=>config('PARTNER',{action:'rate_save',rate_key,tax_type,label:'Isolated '+rate_key,effective_from:'2040-01-01',effective_to:'2040-12-31',parameters,source_url:'https://www.kra.go.ke/isolated',source_note:'Isolated Act, section 1, for this check only',legal_citation:'Isolated Act, section 1',...o});
 const get=async key=>(await tx`select * from erp_private.tax_rates where rate_key=${key} and effective_from='2040-01-01'`)[0];
 await save('KE_VAT_STANDARD','VAT',{rate:16,treatment:'Standard'});
 await save('KE_NSSF','NSSF',{employee_rate:6,employer_rate:6,lower_limit:9000,upper_limit:108000},{legal_review_status:'Pending',legal_review_note:'Confirm the January figures first'});

 assert.deepEqual((await types('PARTNER')).sort(),[...taxTypes].sort());assert.deepEqual(await types('MANAGER2'),[],'not named yet');
 const vat=await get('KE_VAT_STANDARD'),nssf=await get('KE_NSSF');
 const item=async(role,r)=>(await queue(role)).find(x=>x.id===String(r.rate_id));
 assert.match((await item('MANAGER2',vat)).reason,/named as a Tax Lead/);

 // Named for VAT only: NSSF is blocked in Quick review instead of failing the whole batch later.
 const first=(await lead({tax_types:['VAT']})).assignment_id;
 assert.deepEqual(await types('MANAGER2'),['VAT']);assert.deepEqual(await types('MANAGER'),[],'the other Manager is unchanged');
 assert.equal((await item('MANAGER2',vat)).eligible,true);assert.match((await item('MANAGER2',nssf)).reason,/not named as a Tax Lead for this tax/);
 assert.equal((await item('PARTNER',vat)).eligible,false);assert.match((await item('PARTNER',vat)).reason,/prepared this tax rule/);
 const confirm=role=>config(role,{action:'rate_legal_confirm',rate_id:nssf.rate_id,revision:nssf.revision,lead_name:'Isolated Tax Lead',reference:'Isolated memo of 27 Dec 2026',legal_citation:'Isolated Act, section 1',confirmed:true});
 await assert.rejects(confirm('MANAGER2'),/Tax Lead for this tax/);
 await as('PARTNER',a=>taxManagerAction(tx,a,{action:'tax_manager_end',assignment_id:first,reason:'Isolated: widened to every tax'}));

 // Named for every tax: records the confirmation, then approves. The preparer still cannot do either.
 await lead();assert.equal((await types('MANAGER2')).length,taxTypes.length);
 await assert.rejects(confirm('PARTNER'),/prepared this tax rule cannot record/);await assert.rejects(confirm('MANAGER'),/Tax Lead for this tax/);
 await confirm('MANAGER2');const ready=await get('KE_NSSF');
 assert.deepEqual([ready.legal_review_status,ready.legal_reviewed_by,ready.legal_review_reference],['Confirmed',actors.MANAGER2.staff_id,'Isolated memo of 27 Dec 2026'],'who confirmed, and on what evidence, stays on the record');
 const approve=(role,r,o={confirm_legal_basis:true})=>config(role,{action:'rate_approve',rate_id:r.rate_id,revision:r.revision,...o});
 await assert.rejects(approve('PARTNER',ready),/prepared this tax rule cannot approve/);await assert.rejects(approve('MANAGER2',ready,{}),/Confirm the statutory rate/);
 await approve('MANAGER2',ready);const done=await get('KE_NSSF');assert.deepEqual([done.status,done.approved_by],['Approved',actors.MANAGER2.staff_id]);
});
