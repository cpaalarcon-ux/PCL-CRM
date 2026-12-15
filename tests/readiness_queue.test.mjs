import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import ExcelJS from 'exceljs';
import {readinessQueueAction,readinessWorkbook} from '../supabase/functions/staff-workspace-v12/readiness-queue-actions.ts';
import {proposalAction} from '../supabase/functions/staff-workspace-v12/proposal-actions.ts';

const filename='readiness.xlsx';
const mintype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const note='Checked against the referenced file.';
const newId=()=>crypto.randomUUID();

test('readiness workbook runs through scoped preview, independent approval and audit',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 const client=newId(),firm=newId(),held=newId(),excluded=newId(),actors={};
 let configuredExclusions='';
 globalThis.Deno={env:{get:key=>key==='PCL_READINESS_EXCLUDED_CLIENT_IDS'?configuredExclusions:undefined}};
 t.after(()=>{delete globalThis.Deno;});
 const tx=async(parts,...values)=>(await db.query(parts.reduce((sql,part,i)=>sql+part+(i<values.length?'$'+(i+1):''),''),values)).rows;
 tx.json=JSON.stringify;
 const as=async(role,run)=>{
  const actor=actors[role];
  await db.exec('begin');
  try{
   await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:actor.auth_user_id,session_id:actor.session})]);
   await db.exec('set local role erp_api');
   const result=await run(actor);
   await db.exec('commit');
   return result;
  }catch(error){await db.exec('rollback');throw error;}
 };
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
 create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);
 create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
 create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 const migrations=new URL('../supabase/migrations/',import.meta.url);
 for(const file of fs.readdirSync(migrations).sort()){
  await db.exec(fs.readFileSync(new URL(file,migrations),'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 }
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${firm},'READINESS','Fictional firm')`;
 for(const [role,category] of [['maker','SUPERVISOR'],['checker','MANAGER'],['approver','PARTNER']]){
  const actor=actors[role]={staff_id:newId(),auth_user_id:newId(),session:newId(),category_code:category};
  await tx`insert into auth.users values(${actor.auth_user_id})`;
  await tx`insert into auth.sessions values(${actor.session},${actor.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,access_status,sessions_invalid_before)
   values(${actor.staff_id},${actor.auth_user_id},${role},${role},${role},${category},'Permanent','Active',now()-interval '1 day')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${actor.session},${actor.staff_id},now()+interval '1 hour')`;
  await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${actor.staff_id},${firm},'Assigned')`;
 }
 const name='Fictional readiness client';
 for(const [id,company,pin] of [[client,name,'P051000001A'],[held,'Held readiness client','P051000002A'],[excluded,'Excluded readiness client','P051000003A']]){
  await tx`insert into erp_private.clients(client_id,company_name,kra_pin,record_status,owner_staff_id,year_end_month,year_end_day)
   values(${id},${company},${pin},'Existing',${actors.maker.staff_id},12,31)`;
  await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${id},${firm})`;
  const project=newId();
  await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id)
   values(${project},${id},${firm},'Fictional project','TAX-COMP',${actors.maker.staff_id})`;
  for(const actor of [actors.maker,actors.checker])await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job)
   values(${project},${actor.staff_id},${firm},${actor.category_code})`;
 }
 const queue=(role,action)=>as(role,a=>readinessQueueAction(tx,a,{action}));
 const upload=(role,bytes,mode='preview',token='')=>as(role,a=>{
  const form=new FormData();
  form.set('file',new File([bytes],filename,{type:mintype}));
  form.set('mode',mode);
  form.set('token',token);
  return readinessWorkbook(tx,a,form);
 });
 const decide=(role,id,action)=>as(role,a=>proposalAction(tx,a,{action:'client_proposal_'+action,proposal_id:id,note},()=>assert.fail('No client fields should be replayed')));
 const legacy=new ExcelJS.Workbook();
 const sheet=legacy.addWorksheet('Missing items');
 sheet.getRow(8).values=['Client','Work status','Area','Nexus status','Staff confirmation','Evidence ref supplied'];
 for(const company of [name,'Held readiness client','Excluded readiness client'])sheet.addRow([company,'Open','Financial year-end','Draft','30 June','PF-YE-01']);
 const oldBytes=await legacy.xlsx.writeBuffer();
 await assert.rejects(()=>upload('approver',oldBytes),/protection list to be configured/);
 configuredExclusions=[held,excluded].join(',');
 const preview=await upload('approver',oldBytes);
 assert.deepEqual(preview.rows.map(row=>row.status),['Refresh required','Held or excluded','Held or excluded']);
 const refreshed=await upload('maker',oldBytes,'refresh');
 const refreshedBytes=Buffer.from(refreshed.base64,'base64');
 const ready=await upload('maker',refreshedBytes);
 assert.equal(ready.ready,1);
 assert.match(ready.rows[0].oldValue,/31\/12/);
 assert.equal(ready.rows[0].proposed,'30 June');
 assert.equal(ready.rows[0].evidence,'PF-YE-01');
 const first=await upload('maker',refreshedBytes,'submit',ready.token);
 assert.equal(first.saved.length,1);
 const ref=first.saved[0].ref;
 assert.equal((await upload('maker',refreshedBytes)).rows[0].status,'Already awaiting review');
 await assert.rejects(()=>decide('maker',ref,'check'));
 await assert.rejects(()=>decide('approver',ref,'approve'),/check this proposal first/);
 await decide('checker',ref,'check');
 await assert.rejects(()=>decide('checker',ref,'approve'),/another Manager or Partner/);
 const approved=await decide('approver',ref,'approve');
 assert.equal(approved.applied.confirmation_ref,ref);
 assert.equal((await upload('maker',refreshedBytes)).rows[0].status,'Already approved');
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where record_key=${ref} and action='READINESS_CONFIRMATION_APPROVED'`)[0].n,1);
 assert.equal((await tx`select year_end_day from erp_private.clients where client_id=${client}`)[0].year_end_day,31);
 assert.equal((await tx`select count(*)::int n from erp_private.ledger_journals`)[0].n,0);
 const live=await queue('approver','client_readiness_queue');
 assert.equal(live.clients.filter(row=>row.held).length,2);
 assert.equal(live.clients.find(row=>row.id===client).items.find(item=>item.area==='year_end').confirmation,'Approved');
 await tx`update erp_private.clients set year_end_month=6,year_end_day=30 where client_id=${client}`;
 assert.equal((await upload('maker',refreshedBytes)).rows[0].status,'Stale record');
 await assert.rejects(()=>upload('maker',refreshedBytes,'submit',ready.token),/Preview it again/);
 const updated=await upload('maker',oldBytes,'refresh');
 const updatedBytes=Buffer.from(updated.base64,'base64');
 const newer=await upload('maker',updatedBytes);
 const second=(await upload('maker',updatedBytes,'submit',newer.token)).saved[0].ref;
 await tx`update erp_private.clients set year_end_month=9 where client_id=${client}`;
 await assert.rejects(()=>decide('checker',second,'check'),/readiness record changed/);
 sheet.addRow([name,'Open','KYC','Draft','Physical file checked','PF-KYC-01']);
 const prepared=await upload('maker',await legacy.xlsx.writeBuffer(),'refresh');
 const preparedBytes=Buffer.from(prepared.base64,'base64');
 assert.equal((await upload('maker',preparedBytes)).rows.find(row=>row.area==='kyc').status,'Ready');
 await tx`insert into erp_private.client_compliance(client_id,notes) values(${client},'Restricted fictional notes')`;
 const restricted=await upload('maker',preparedBytes);
 const kyc=restricted.rows.find(row=>row.area==='kyc');
 assert.equal(kyc.status,'Stale record');
 assert.match(kyc.oldValue,/Reviewer to confirm/);
 assert.doesNotMatch(JSON.stringify(restricted),/Restricted fictional notes/);
});
