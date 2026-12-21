// Tax & Returns working area, step 5 (17 Dec 2026): filing pack identity (internal reference, SHA-256 of the locked snapshot,
// watermark), history (amendment chain, sales/payroll amendments, statutory files marked replaced) and the Partner self-approval
// of a tax return under the Sole Practitioner Exemption.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {internalRef,packWatermark,statutoryHistory,amendmentChain} from '../supabase/functions/staff-workspace-v12/tax-return-form-rules.mjs';
import {SELF_APPROVAL_KINDS} from '../supabase/functions/staff-workspace-v12/self-approval-rules.mjs';
import {packHtml,historyHtml,packPrintHtml} from '../staff-tax-area.mjs';
const require=createRequire(import.meta.url),root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8');

test('filing pack rules: internal reference, watermark, replaced statutory files, amendment chain',()=>{
 assert.equal(internalRef({pin:'P051234567A',kind:'VAT',starts_on:'2026-10-01',amendment_no:0}),'RTN-P051234567A-VAT-2026-10-A0');
 assert.equal(internalRef({pin:null,kind:'Income tax',starts_on:'2026-01-01',amendment_no:2}),'RTN-NOPIN-INCOMETAX-2026-01-A2');
 assert.equal(packWatermark('Filed'),'');assert.match(packWatermark('Locked'),/NOT YET FILED/);assert.match(packWatermark('Draft'),/NOT FOR FILING/);
 const files=statutoryHistory([{export_id:'b',file_kind:'NSSF',month:'2026-10-01',generated_at:'2026-11-05'},{export_id:'a',file_kind:'NSSF',month:'2026-10-01',generated_at:'2026-11-02'},{export_id:'c',file_kind:'SHIF',month:'2026-10-01',generated_at:'2026-11-01'}]);
 assert.deepEqual(files.map(f=>[f.export_id,f.replaced]),[['c',false],['a',true],['b',false]]);
 const chain=amendmentChain([{case_id:'x1',amendment_no:1,amends_case_id:'x0',status:'Filed'},{case_id:'x0',amendment_no:0,status:'Filed'}]);
 assert.deepEqual(chain.map(c=>[c.label,c.superseded_by]),[['Original return',1],['Amendment 1',null]]);
 assert.equal(amendmentChain([{case_id:'x0',amendment_no:0,status:'Filed'},{case_id:'x1',amendment_no:1,amends_case_id:'x0',status:'Draft'}])[0].superseded_by,null,'a draft amendment does not supersede the filed return');
 assert.equal(SELF_APPROVAL_KINDS.TAX_RETURN,'Tax return');
});

test('screens: pack shows self-approval and watermark; history marks replaced files; print cover carries the watermark',()=>{
 const pack={internal_ref:'RTN-P051234567A-VAT-2026-10-A0',snapshot_sha256:'ab'.repeat(32),watermark:'APPROVED · NOT YET FILED ON iTax',client_name:'Fictional',kra_pin:'P051234567A',status:'Locked',prepared_by:'Fictional Partner',reviewed_by:'Fictional Partner',self_approval:{partner_name:'Fictional Partner',reason:'Only active Partner in the firm this month'}};
 const h=packHtml(pack,{caseId:'c1'});
 assert.match(h,/Partner self-approval/);assert.match(h,/Sole Practitioner Exemption/);assert.match(h,/RTN-P051234567A-VAT-2026-10-A0/);assert.match(h,/data-taxarea="pack-print" data-id="c1"/);assert.match(h,/NOT YET FILED/);
 const hist=historyHtml({chain:[{case_id:'x0',label:'Original return',status:'Filed',superseded_by:1}],source_amendments:[{kind:'Sales',outcome:'Replace',reason_type:'Wrong amounts',reason:'Fictional',status:'Complete',requested_at:'2026-11-10'}],statutory_files:[{file_kind:'NSSF',month:'2026-10-01',replaced:true,content_sha256:'cd'.repeat(32)}]});
 assert.match(hist,/amended by amendment 1/);assert.match(hist,/Replaced by a later file/);assert.match(hist,/Sales and payroll amendments/);
 const p=packPrintHtml({kind:'VAT',starts_on:'2026-10-01',ends_on:'2026-10-31',pack,summary:[{label:'Net VAT payable',value:150}]});
 assert.match(p,/class="wm">APPROVED/);assert.match(p,/not an official KRA return/);
 assert.doesNotMatch(packPrintHtml({pack:{...pack,watermark:''}}),/class="wm"/);
});

test('wiring: tax_review records the override for the preparer, never for Returned; tax_read and the form expose it',()=>{
 const src=rd('supabase/functions/staff-workspace-v12/tax-review-actions.ts');
 assert.match(src,/if\(own&&\(!selfReason\|\|status!=='Locked'\)\)fail\(403/);
 assert.match(src,/recordSelfApproval\(tx,a,'tax_cases',c\.case_id,selfReason\)/);
 assert.match(src,/self_approval_override_id=\$\{selfOverride\}/);
 assert.match(src,/self_approval_available/);
 const form=rd('supabase/functions/staff-workspace-v12/tax-return-form-actions.ts');
 assert.match(form,/sha256\(convert_to\(c\.review_snapshot::text,'UTF8'\)\)/);assert.match(form,/statutory_file_exports/);assert.match(form,/import_amendments/);
 const suite=rd('staff-suite.mjs');assert.match(suite,/Lock as Partner self-approval/);assert.match(suite,/self_approval_reason/);
});

test('paged saved filing packs do not return the full locked source snapshot',async()=>{
 const {taxAction}=await import('../supabase/functions/staff-workspace-v12/tax-review-actions.ts');
 const id=crypto.randomUUID(),project_id=crypto.randomUUID(),source=Array.from({length:52},(_,i)=>({row_id:String(i),dataset:i===50?'Non-eTIMS':'Sales'}));
 const c={case_id:id,project_id,status:'Locked',review_snapshot:{rows:source,result:{payable:8400}}};
 let allowed=true;
 const tx=async(parts)=>{
  const sql=parts.join('?');
  assert.doesNotMatch(sql,/for update|pg_advisory_xact_lock/i);
  if(sql.includes('from erp_private.tax_cases'))return [c];
  if(sql.includes('from erp_private.projects'))return allowed?[{project_id}]:[];
  return [];
 };
 const a={staff_id:crypto.randomUUID(),category_code:'ASSISTANT'};
 const read=page=>taxAction(tx,a,{action:'tax_read',case_id:id,source_page:page});
 const first=await read(0),second=await read(1),last=await read(2);
 assert.deepEqual(first.source_page,{page:0,page_size:25,total:52,has_more:true,has_non_etims:true});
 assert.deepEqual(last.source_page,{page:2,page_size:25,total:52,has_more:false,has_non_etims:true});
 assert.deepEqual([...first.rows,...second.rows,...last.rows].map(row=>row.row_id),source.map(row=>row.row_id));
 assert.equal(first.result.payable,8400);assert.equal(last.result.payable,8400);
 assert.equal(Object.hasOwn(first.case,'review_snapshot'),false);
 allowed=false;await assert.rejects(read(0),/outside your assigned work/);
});

test('database: a sole Partner locks their own return only with the policy on and a recorded override',async t=>{
 const {PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
 const db=new PGlite(),id=()=>crypto.randomUUID(),F=id(),C=id(),P=id(),actors={};t.after(()=>db.close());
 const tx=async(parts,...v)=>(await db.query(parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),''),v)).rows;tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';
 globalThis.Deno=globalThis.Deno||{env:{get:k=>k==='SUPABASE_URL'?'https://yfjiculexbzpkvtapudk.supabase.co':''}};
 const {taxReturnFormAction}=await import('../supabase/functions/staff-workspace-v12/tax-return-form-actions.ts');
 async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'SPQA','Fictional sole firm')`;
 for(const role of ['PARTNER','MANAGER']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional sole client',${actors.PARTNER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional sole project','TAX-COMP',${actors.PARTNER.staff_id})`;
 for(const role of Object.keys(actors))await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors[role].staff_id},${F},${role})`;
 // The computation snapshot has its own tests; here the lock itself is under test.
 await db.exec('alter table erp_private.tax_cases disable trigger zz_snapshot_gate');
 const OWN=id(),OTHER=id(),reason='Only active Partner, no second reviewer this month';
 await tx`insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,status,prepared_by,result) values(${OWN},${P},'VAT','2026-10-01','2026-10-31','Submitted',${actors.PARTNER.staff_id},'{}')`;
 await tx`insert into erp_private.tax_cases(case_id,project_id,kind,starts_on,ends_on,status,prepared_by,result) values(${OTHER},${P},'PAYE','2026-10-01','2026-10-31','Submitted',${actors.MANAGER.staff_id},'{}')`;
 const lock=(caseId,status='Locked')=>as('PARTNER',async a=>{const o=(await tx`select erp_private.record_self_approval_override('tax_cases',${caseId}::uuid,${reason}) id`)[0].id;
  await tx`update erp_private.tax_cases set status=${status},reviewed_by=${a.staff_id},reviewed_at=now(),review_note='Fictional review conclusion',review_snapshot='{"result":{}}'::jsonb,self_approval_override_id=${o} where case_id=${caseId}`;return o;});
 await assert.rejects(lock(OWN),/Sole Practitioner Exemption/,'policy off: no self-approval');
 await tx`update erp_private.system_settings set value='true',updated_by=${actors.PARTNER.staff_id} where key='SOLE_PRACTITIONER_EXEMPTION'`;
 assert.equal((await as('PARTNER',()=>tx`select erp_private.tax_return_self_approval_available() ok`))[0].ok,true);
 assert.equal((await as('MANAGER',()=>tx`select erp_private.tax_return_self_approval_available() ok`))[0].ok,false,'only a Partner');
 await assert.rejects(as('PARTNER',a=>tx`update erp_private.tax_cases set status='Locked',reviewed_by=${a.staff_id},reviewed_at=now(),review_note='Fictional review conclusion',review_snapshot='{"result":{}}'::jsonb where case_id=${OWN}`),/Another reviewer/,'no override: maker-checker holds');
 await assert.rejects(lock(OWN,'Returned'),/self-approval|Another reviewer/,'never returned to oneself');
 await assert.rejects(lock(OTHER),/did not prepare/,'someone else prepared it: ordinary review');
 const o=await lock(OWN);
 const r=(await tx`select c.status,c.self_approval_override_id,o.record_kind,o.table_name,o.record_label from erp_private.tax_cases c join erp_private.self_approval_overrides o on o.override_id=c.self_approval_override_id where c.case_id=${OWN}`)[0];
 assert.equal(r.status,'Locked');assert.equal(r.self_approval_override_id,o);assert.equal(r.record_kind,'TAX_RETURN');assert.equal(r.table_name,'tax_cases');assert.match(r.record_label,/VAT return 2026-10-01 to 2026-10-31/);
 // The working area reads the pack: reference, snapshot hash, self-approval and history.
 await tx`update erp_private.clients set kra_pin='P051234567A' where client_id=${C}`;
 const f=await as('PARTNER',a=>taxReturnFormAction(tx,a,{action:'tax_return_form_read',case_id:OWN}));
 assert.equal(f.pack.internal_ref,'RTN-P051234567A-VAT-2026-10-A0');assert.match(f.pack.snapshot_sha256,/^[0-9a-f]{64}$/);
 assert.equal(f.pack.self_approval.reason,reason);assert.match(f.pack.watermark,/NOT YET FILED/);
 assert.deepEqual(f.history.chain.map(c=>c.label),['Original return']);assert.deepEqual(f.history.statutory_files,[]);
 // A second active Partner in the firm ends the exemption.
 const b={staff_id:id(),auth_user_id:id()};await tx`insert into auth.users(id) values(${b.auth_user_id})`;
 await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${b.staff_id},${b.auth_user_id},'PARTNER2','partnertwo','Fictional Partner Two','PARTNER','Permanent','2027-12-31','Active',now()-interval '1 day')`;
 await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${b.staff_id},${F},'Assigned')`;
 assert.equal((await as('PARTNER',()=>tx`select erp_private.tax_return_self_approval_available() ok`))[0].ok,false);
});
