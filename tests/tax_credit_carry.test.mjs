// The closing credit of the previous return opens the next one by itself (VAT month to month, income tax year to year); the period then reduces, increases or uses it all.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {creditCarry,creditMovement} from '../supabase/functions/staff-workspace-v12/credit-carry-rules.mjs';
import {incomeCalculation} from '../supabase/functions/staff-workspace-v12/suite-rules.mjs';
import {carryFields,movementPanel,pendingNote} from '../staff-credit-carry.mjs';
const move=(opening,net,carry)=>{const m=creditMovement({opening,net,carry});return [m.used,m.added,m.closing,m.effect];};
const prev=(x={})=>({ends_on:'2026-01-31',status:'Locked',credit:100,same_project:true,project_name:'',...x});

test('the period reduces, uses up or increases the credit',()=>{
 assert.deepEqual(move(100,-60),[40,0,60,'Reduced']);
 assert.deepEqual(move(100,0),[100,0,0,'Fully used']);
 assert.deepEqual(move(100,25.5),[100,0,0,'Fully used']);
 assert.deepEqual(move(100,-130.1),[0,30.1,130.1,'Increased']);
 assert.deepEqual(move(100,-100),[0,0,100,'Unchanged']);
 assert.deepEqual(move(0,-15),[0,15,15,'New credit']);
 assert.deepEqual(move(0,15),[0,0,0,'No credit']);
});
test('the credit comes forward unless a reason to leave it out is recorded',()=>{
 const run=(previous,inputs={},more={})=>creditCarry({kind:'VAT',startsOn:'2026-02-01',previous,inputs,...more});
 assert.deepEqual([run(prev()).opening,run(prev()).issues],[100,[]]);
 assert.equal(run(null).carry,null);
 const out=run(prev(),{credit_carry_excluded:true});assert.equal(out.opening,0);assert.match(out.issues.join(' '),/Explain why the credit/);
 const why=run(prev(),{credit_carry_excluded:true,credit_carry_reason:'Fictional refund claimed'});assert.deepEqual(why.issues,[]);
 const m=creditMovement({opening:why.opening,net:10,carry:why.carry});assert.deepEqual([m.left_out,m.closing],[100,0]);
 assert.match(run(prev({ends_on:'2025-12-31'})).issues.join(' '),/not contiguous/);
 assert.deepEqual(run(prev({ends_on:'2025-06-30',same_project:false,credit:0})).issues,[]);
 assert.match(run(prev(),{},{registerClaims:1}).issues.join(' '),/counted twice/);
});
test('an income tax overpayment opens the next financial year and needs its KRA evidence',()=>{
 const run=inputs=>creditCarry({kind:'Company',startsOn:'2026-07-01',previous:prev({ends_on:'2026-06-30'}),inputs});
 assert.match(run({}).issues.join(' '),/voucher number/);assert.deepEqual(run({credit_carry_basis:'OAV-FICTION-1'}).issues,[]);
 const calc=b=>incomeCalculation('Company',{accounting_profit:1000,credits:50,credit_brought_forward:b},{rate:30});
 assert.deepEqual([calc(100).payable,calc(100).overpayment,calc(100).credit_brought_forward],[150,0,100]);
 assert.deepEqual([calc(400).payable,calc(400).overpayment],[0,150]);
 assert.equal(creditCarry({kind:'Partnership',startsOn:'2026-07-01',previous:prev(),inputs:{}}).opening,0);
});
test('the screens show where the credit came from and escape stored text',()=>{
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),money=n=>'KES '+n,f=(n,l)=>`[${n}]`,table=(h,r)=>r.flat().join('|'),h={esc,money,field:f,area:f,check:f,num:f};
 const carry=creditCarry({kind:'VAT',startsOn:'2026-02-01',previous:prev({same_project:false,project_name:'<b>2025'}),inputs:{}}).carry;
 const v=carryFields({kind:'VAT',carry,...h});assert.match(v,/automatically: KES 100/);assert.match(v,/31 January 2026 \(&#60;b&#62;2025\)/);assert.doesNotMatch(v,/\[opening_credit\]|credit_carry_basis/);
 assert.match(carryFields({kind:'Company',carry,...h}),/credit_carry_basis/);assert.match(carryFields({kind:'VAT',carry:null,...h}),/\[opening_credit\]/);assert.equal(carryFields({kind:'Company',carry:null,...h}),'');
 assert.match(movementPanel({kind:'VAT',movement:creditMovement({opening:100,net:-60,carry}),esc,money,table}),/Reduced[\s\S]*KES -40[\s\S]*KES 60/);
 assert.equal(movementPanel({kind:'VAT',movement:creditMovement({opening:0,net:5}),esc,money,table}),'');assert.equal(pendingNote({kind:'VAT',pending:null,esc,money}),'');
});

test('the credit follows the client into a new project, for a preparer who cannot open last year\'s project',async t=>{
 const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
 const {taxAction}=await import('../supabase/functions/staff-workspace-v12/tax-review-actions.ts');
 const root=path.resolve(import.meta.dirname,'..'),db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),OLD=id(),NEW=id(),OTHER=id(),OC=id(),actors={};
 const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
 const as=async(role,fn)=>{const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}};
 const oldDeno=globalThis.Deno;globalThis.Deno={env:{get:()=>''}};t.after(()=>{globalThis.Deno=oldDeno;return db.close();});
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'RNQA','Fictional activity firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 for(const [c,n] of [[C,'Fictional carry client'],[OC,'Fictional other client']]){await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${c},${n},${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;}
 for(const [p,c,n] of [[OLD,C,'Fictional 2026 work'],[NEW,C,'Fictional 2027 work'],[OTHER,OC,'Fictional other work']])await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${p},${c},${F},${n},'TAX-COMP',${actors.MANAGER.staff_id})`;
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${NEW},${actors.ASSISTANT.staff_id},${F},'ASSISTANT')`;
 const add=async(project,kind,from,to,status,result={},amends=null)=>{const x=id();await tx`insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,prepared_by,status,result,amendment_no,reviewed_by,review_snapshot,filing_date,amends_case_id,amendment_reason) values(${x},${project},${kind},${from},${to},${actors.ASSISTANT.staff_id},${status},${tx.json(result)},${amends?1:0},${actors.MANAGER.staff_id},'{}','2027-01-15',${amends},${amends?'Fictional correction of the return':null})`;return x;};
 await db.exec('set session_replication_role=replica');
 await add(OLD,'VAT','2026-11-01','2026-11-30','Filed',{carry_forward:999});
 const dec=await add(OLD,'VAT','2026-12-01','2026-12-31','Filed',{carry_forward:500});await add(OLD,'VAT','2026-12-01','2026-12-31','Locked',{carry_forward:420.5},dec);
 await add(OTHER,'VAT','2026-12-01','2026-12-31','Filed',{carry_forward:77777});
 await add(OLD,'Company','2026-01-01','2026-12-31','Filed',{overpayment:1200});
 const jan=await add(NEW,'VAT','2027-01-01','2027-01-31','Draft'),year=await add(NEW,'Company','2027-01-01','2027-12-31','Draft'),old=await add(OTHER,'VAT','2027-01-01','2027-01-31','Draft');
 await db.exec('set session_replication_role=origin');
 assert.equal((await as('ASSISTANT',()=>tx`select 1 from erp_private.tax_cases where project_id=${OLD}`)).length,0,'the preparer cannot open last year\'s returns');
 const read=(role,case_id)=>as(role,()=>tx`select * from erp_private.tax_previous_credit(${case_id}::uuid)`);
 assert.deepEqual(await read('ASSISTANT',old),[],'nothing for a return the person cannot open');
 const revision=async x=>String((await tx`select revision from erp_private.tax_cases where case_id=${x}`)[0].revision);
 const run=async(action,case_id,inputs)=>as('ASSISTANT',async a=>taxAction(tx,a,{action,case_id,revision:await revision(case_id),inputs}));
 const one=await run('tax_preview',jan,{adjustments:120.5,adjustment_basis:'Fictional'});
 assert.deepEqual([one.credit_carry.opening,one.credit_carry.from_ends_on,one.credit_carry.from_project],[420.5,'2026-12-31','Fictional 2026 work'],'the latest version of December, from last year\'s project');
 assert.deepEqual([one.result.opening_credit,one.result.credit_movement.used,one.result.carry_forward],[420.5,120.5,300]);
 assert.equal((await run('tax_preview',jan,{opening_credit:9999})).result.opening_credit,420.5,'a typed amount never replaces the completed return');
 await run('tax_save',jan,{credit_carry_excluded:true,credit_carry_reason:'Fictional refund claimed',adjustments:10});
 let saved=await as('ASSISTANT',a=>taxAction(tx,a,{action:'tax_read',case_id:jan}));assert.deepEqual([saved.result.opening_credit,saved.result.payable,saved.result.credit_movement.left_out],[0,10,420.5]);
 await run('tax_save',jan,{credit_carry_excluded:false,credit_carry_reason:'left over',adjustments:10});
 assert.equal(Object.hasOwn((await tx`select inputs from erp_private.tax_cases where case_id=${jan}`)[0].inputs,'credit_carry_reason'),false);
 const annual=await run('tax_preview',year,{});assert.equal(annual.credit_carry.opening,1200);assert.match(annual.issues.join(' '),/voucher number/);
 // February: January is only submitted, so its credit is shown and not counted until it is locked.
 await db.exec('set session_replication_role=replica');await tx`update erp_private.tax_cases set status='Submitted',result=${tx.json({carry_forward:410.5})} where case_id=${jan}`;
 const feb=await add(NEW,'VAT','2027-02-01','2027-02-28','Draft');await db.exec('set session_replication_role=origin');
 let two=await run('tax_preview',feb,{});assert.equal(two.pending_credit.amount,410.5);assert.match(two.issues.join(' '),/not contiguous/);
 await db.exec('set session_replication_role=replica');await tx`update erp_private.tax_cases set status='Locked' where case_id=${jan}`;await db.exec('set session_replication_role=origin');
 two=await run('tax_preview',feb,{adjustments:500});assert.equal(two.pending_credit,null);assert.deepEqual([two.result.opening_credit,two.result.payable,two.result.credit_movement.effect],[410.5,89.5,'Fully used']);assert.doesNotMatch(two.issues.join(' '),/not contiguous/);
});
