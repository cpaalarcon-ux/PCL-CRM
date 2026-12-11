// Data flags and the Manager year-end confirmation.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8'),fx='supabase/functions/staff-workspace-v12/';
import {defaultStaffAreas} from '../staff-access-control.mjs';
import {defaultActionRights} from '../staff-action-rights.mjs';
const id=()=>crypto.randomUUID(),db=new PGlite(),actors={},F=id();
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
test('Data flags and year-end confirmation: who may act, what is refused, what is kept',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'AUDB','Fictional audit adjustments firm')`;
 for(const role of ['PARTNER','PARTNER2','MANAGER','MANAGER2','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace(/\d/,'')};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 const {setupFlagsAction}=await import('../supabase/functions/staff-workspace-v12/setup-flags-actions.ts');
 tx.array=x=>'{'+x.map(v=>'"'+String(v).replace(/"/g,'\\"')+'"').join(',')+'}';tx.json=x=>JSON.stringify(x);
 await tx`insert into erp_private.sectors(name) values('Retail') on conflict do nothing`;
 const C1=id(),C2=id();
 for(const [c,n,pin] of [[C1,'Fictional Flag One Ltd','P000000031A'],[C2,'Fictional Flag Two Ltd','P000000032B']]){await tx`insert into erp_private.clients(client_id,company_name,kra_pin,primary_sector,branch_location,record_status,owner_staff_id) values(${c},${n},${pin},'Retail','Nairobi','Lead',${actors.MANAGER.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;}
 const act=(role,p)=>as(role,a=>setupFlagsAction(tx,a,p));
 await assert.rejects(()=>act('SUPERVISOR',{action:'flag_list'}),/Partner or Manager/);
 const f1=await act('MANAGER',{action:'flag_add',client_id:C1,flag_type:'PENDING_SCOPE',description:'Firm scope unclear: shared PIN'});
 assert.ok(f1.flag_id);assert.equal((await act('MANAGER',{action:'flag_add',client_id:C1,flag_type:'PENDING_SCOPE',description:'Firm scope unclear: shared PIN'})).already_open,true);
 await assert.rejects(()=>act('MANAGER',{action:'flag_add',flag_type:'PENDING_SCOPE',description:'No client given'}),/Choose the client/);
 await assert.rejects(()=>act('MANAGER',{action:'flag_add',client_id:C1,flag_type:'MADE_UP',description:'x y z'}),/Choose which kind/);
 const comp=await act('PARTNER',{action:'flag_add',flag_type:'PENDING_COMPLIANCE_CONFIRMATION',description:'NITA employee threshold: Compliance Lead to confirm'});assert.ok(comp.flag_id);
 const many=await act('PARTNER',{action:'flag_add_many',flag_type:'PENDING_ITAX_CHECK',description:'No tax data: check iTax',pins:'P000000031A, p000000032b\nP000000099Z\nnot-a-pin\nP000000031A'});
 assert.deepEqual([many.added,many.already_open,many.not_found,many.not_pins],[2,0,['P000000099Z'],['NOT-A-PIN']]);
 assert.equal((await act('PARTNER',{action:'flag_add_many',flag_type:'PENDING_ITAX_CHECK',description:'No tax data: check iTax',pins:'P000000031A'})).already_open,1);
 await assert.rejects(()=>act('PARTNER',{action:'flag_add_many',flag_type:'PENDING_COMPLIANCE_CONFIRMATION',description:'abc',pins:'P000000031A'}),/not against a list/);
 const open=await act('MANAGER',{action:'flag_list'});assert.equal(open.flags.length,4);assert.deepEqual(open.open_by_type.map(r=>[r.flag_type,r.n]),[['PENDING_COMPLIANCE_CONFIRMATION',1],['PENDING_ITAX_CHECK',2],['PENDING_SCOPE',1]]);
 await assert.rejects(()=>act('MANAGER',{action:'flag_resolve',flag_id:f1.flag_id,resolution_note:'ok'}),/at least 5/);
 await act('MANAGER',{action:'flag_resolve',flag_id:f1.flag_id,resolution_note:'Scope confirmed with the client'});
 await assert.rejects(()=>act('MANAGER',{action:'flag_resolve',flag_id:f1.flag_id,resolution_note:'Scope confirmed again'}),/already resolved/);
 assert.equal((await act('MANAGER',{action:'flag_list',status:'RESOLVED'})).flags.length,1);
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action in('DATA_FLAG_ADDED','DATA_FLAG_RESOLVED')`)[0].n,5);

 await assert.rejects(()=>act('SUPERVISOR',{action:'year_end_confirm',client_id:C1,year_end_month:6,source:'BRS',source_reference:'CR12 dated 2026-06-01'}),/Partner or Manager/);
 for(const [bad,re] of [[{year_end_month:13,source:'BRS',source_reference:'CR12 2026'},/year-end month/],[{year_end_month:6,source:'GUESS',source_reference:'CR12 2026'},/BRS, KRA or the client/],[{year_end_month:6,source:'BRS',source_reference:''},/not confirmed without one/],[{year_end_month:6,source:'KRA',source_reference:'abc'},/not confirmed without one/]])
  await assert.rejects(()=>act('MANAGER',{action:'year_end_confirm',client_id:C1,...bad}),re);
 assert.equal((await act('MANAGER',{action:'year_end_list',client_id:C1})).current,null);
 await act('MANAGER',{action:'year_end_confirm',client_id:C1,year_end_month:'12',source:'kra',source_reference:'iTax profile viewed 29/11/2026'});
 await act('PARTNER',{action:'year_end_confirm',client_id:C1,year_end_month:6,source:'CLIENT',source_reference:'Client letter dated 2026-11-20'});
 const ye=await act('MANAGER',{action:'year_end_list',client_id:C1});assert.equal(ye.history.length,2);assert.equal(ye.current.year_end_month,6);assert.equal(ye.current.source,'CLIENT');assert.equal(ye.current.confirmed_by_name,'Fictional PARTNER');
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action='YEAR_END_CONFIRMED'`)[0].n,2);

 const {clientGlanceAction}=await import('../supabase/functions/staff-workspace-v12/client-glance-actions.ts');
 const g=await as('MANAGER',a=>clientGlanceAction(tx,a,{action:'client_glance',client_id:C1}));
 assert.equal(g.can_manage,true);assert.equal(g.client.company_name,'Fictional Flag One Ltd');assert.equal(g.year_end.month,6);assert.equal(g.year_end.source,'CLIENT');assert.equal(g.year_end.confirmed_by_name,'Fictional PARTNER');
 assert.equal(g.minimum.year_end,'Done');assert.equal(g.minimum.identity,'Missing','no registration number or entity recorded');assert.equal(g.ready_for_activation,false);
 assert.deepEqual(g.flags.map(f=>f.flag_type),['PENDING_ITAX_CHECK']);assert.ok(g.next_actions.some(x=>x.kind==='flag'));assert.ok(g.next_actions.some(x=>x.key==='identity'));
 // Section A address of the iTax profile (11 Dec 2026): the glance read returns the recorded address facts for the Overview, and nothing else from the facts.
 for(const [k,v] of [['street_road','Moi Avenue'],['city_town','Bungoma'],['county','Bungoma'],['po_box','123'],['postal_code','50200'],['registration_number','CPR/2015/1']])await tx`insert into erp_private.client_field_facts(client_id,field_key,value,source_kind,source_reference,recorded_by) values(${C1},${k},${v},'Prior record','Fictional iTax profile',${actors.MANAGER.staff_id})`;
 const ga=await as('MANAGER',a=>clientGlanceAction(tx,a,{action:'client_glance',client_id:C1}));
 assert.deepEqual(Object.fromEntries(ga.address.map(f=>[f.field_key,f.value])),{street_road:'Moi Avenue',city_town:'Bungoma',county:'Bungoma',po_box:'123',postal_code:'50200'});
 assert.ok(ga.address.every(f=>f.status==='Recorded'));
 const g2=await as('MANAGER',a=>clientGlanceAction(tx,a,{action:'client_glance',client_id:C2}));assert.equal(g2.year_end,null);assert.equal(g2.minimum.year_end,'Missing');
 const gs=await as('SUPERVISOR',a=>clientGlanceAction(tx,a,{action:'client_glance',client_id:C1})).catch(e=>e);
 assert.ok(gs instanceof Error||gs.flags.length===0,'a Supervisor never sees the flags');
});
