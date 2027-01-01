// Fictional, production-shaped lead paging test. The query runs as an
// RLS-restricted invoker and filters before pagination.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readWorkspaceLeadPage} from '../supabase/functions/staff-workspace-v12/workspace-read.ts';
const F1='00000000-0000-4000-8000-000000000001',F2='00000000-0000-4000-8000-000000000002',C1='00000000-0000-4000-8000-000000000003',C2='00000000-0000-4000-8000-000000000004';
test('lead paging respects RLS, linked-client scope, literal search, firm and archive filters before limit',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create schema erp_private;
   create table erp_private.leads(lead_id uuid primary key default gen_random_uuid(),firm_id uuid not null,client_id uuid,company_name text,contact_name text,kra_pin text,public_source_reference text,public_source_url text,stage text,temperature text,followup_date date,created_at timestamptz,deleted_at timestamptz);
   create table erp_private.lead_archives(lead_id uuid primary key,archived_at timestamptz);
   insert into erp_private.leads(firm_id,client_id,company_name,contact_name,stage,created_at)
   select '${F1}',null,'Fictional lead '||n,'Contact '||n,'New Lead','2026-12-01'::timestamptz+n*interval '1 second' from generate_series(1,60) n;
   insert into erp_private.leads(firm_id,client_id,company_name,stage,created_at) values
    ('${F1}','${C1}','Authorized linked fictional','Converted',now()),
    ('${F1}','${C2}','Out of scope linked fictional','Converted',now()),
    ('${F2}',null,'Other firm fictional','New Lead',now()),
    ('${F1}',null,'Archive this fictional','New Lead',now()),
    ('${F1}',null,'Fictional literal 100%','Contacted',now());
   insert into erp_private.lead_archives select lead_id,now() from erp_private.leads where company_name='Archive this fictional';
   create role fixture_lead_reader;grant usage on schema erp_private to fixture_lead_reader;
   grant select on all tables in schema erp_private to fixture_lead_reader;
   alter table erp_private.leads enable row level security;
   create policy firm_scope on erp_private.leads for select using(firm_id='${F1}');
   set role fixture_lead_reader;`);
  const tx=async (strings,...params)=>{const sql=strings.reduce((s,v,i)=>s+(i?'$'+i:'')+v,'');return (await db.query(sql,params)).rows;};
  const options={page:0,stage:'Inbox',query:'',firmId:null,clientIds:[C1]};
  const first=await readWorkspaceLeadPage(tx,options),second=await readWorkspaceLeadPage(tx,{...options,page:1}),third=await readWorkspaceLeadPage(tx,{...options,page:2});
  assert.deepEqual([first.leads.length,second.leads.length,third.leads.length],[25,25,10]);
  assert.equal(new Set([...first.leads,...second.leads,...third.leads].map(x=>x.lead_id)).size,60);
  assert.equal(first.total,60);assert.equal(first.counts.Inbox,60);assert.equal(first.counts.Archived,1);assert.equal(first.counts.Converted,1);assert.equal(first.counts.All,62);
  assert.equal(first.has_more,true);assert.equal(third.has_more,false);
  // Views count inside the stage, and an order never changes who is listed.
  await db.exec("reset role;update erp_private.leads set followup_date=(now() at time zone 'Africa/Nairobi')::date-1,temperature='Hot' where contact_name='Contact 3';update erp_private.leads set followup_date=(now() at time zone 'Africa/Nairobi')::date+5 where contact_name='Contact 4';set role fixture_lead_reader");
  const due=await readWorkspaceLeadPage(tx,{...options,view:'due'});assert.deepEqual(due.views,{all:60,due:1,week:1,none:58,hot:1});assert.deepEqual(due.leads.map(x=>x.contact_name),['Contact 3']);assert.ok(!('place' in due.leads[0])&&!('due' in due.leads[0]));
  const early=await readWorkspaceLeadPage(tx,{...options,sort:'followup',size:100});assert.equal(early.leads.length,60);assert.deepEqual(early.leads.slice(0,2).map(x=>x.contact_name),['Contact 3','Contact 4']);
  const search=await readWorkspaceLeadPage(tx,{...options,query:'Contact 1'});assert.equal(search.total,11);assert.ok(search.leads.every(x=>x.contact_name.includes('Contact 1')));
  const literal=await readWorkspaceLeadPage(tx,{...options,stage:'All',query:'100%'});assert.equal(literal.total,1);
  const converted=await readWorkspaceLeadPage(tx,{...options,stage:'Converted'});assert.deepEqual(converted.leads.map(x=>x.client_id),[C1]);
  const archived=await readWorkspaceLeadPage(tx,{...options,stage:'Archived'});assert.equal(archived.total,1);assert.ok(archived.leads[0].archived_at);
  const foreign=await readWorkspaceLeadPage(tx,{...options,firmId:F2});assert.equal(foreign.total,0);
 }finally{await db.close();}
});
