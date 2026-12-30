// Build .107: client profile page with six tabs, opened from the client card and by link.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {clientProfile,PROFILE_TABS} from '../staff-client-profile.mjs';import {workspaceRoute} from '../staff-task-workspace.mjs';import {clientCard} from '../staff-client-cards.mjs';
import {PGlite} from '@electric-sql/pglite';
import {readClientProfilePage} from '../supabase/functions/staff-workspace-v12/client-profile-pages.ts';
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const base={me:{category_code:'MANAGER'},clients:[{client_id:'c1',company_name:'Fictional Alpha Ltd',kra_pin:'A123456789Z',primary_sector:'Retail',branch_location:'Nairobi',legal_structure:'Company',details_visible:true,owner_staff_id:'s1'},{client_id:'c2',company_name:'Fictional Beta',details_visible:false}],
 projects:[{project_id:'p1',client_id:'c1',project_name:'Fictional tax compliance',status:'Active'},{project_id:'p2',client_id:'c2',project_name:'Other client project'}],
 tasks:[{task_id:'t1',project_id:'p1',task_name:'VAT return Nov',status:'In Progress',due_at:'2026-11-20T00:00:00Z',assigned_to:'s1'},{task_id:'t2',project_id:'p2',task_name:'Other client task',status:'Pending'},{task_id:'t3',project_id:'p1',task_name:'Old task',status:'Completed'}],
 documents:[{document_id:'d1',client_id:'c1',file_name:'cert.pdf',category:'KYC',uploaded_at:'2026-11-01T00:00:00Z'},{document_id:'d2',client_id:'c2',file_name:'secret.pdf'}],
 suite:{contacts:[{client_id:'c1',full_name:'Wanjiru Kamau',job_title:'MD',role_in_decision:'Decision Maker',email_address:'w@example.com',phone_number:'+254700000201'}],compliance:[{client_id:'c1',verified_at:'2026-11-05T00:00:00Z'}],kyc_evidence:[{client_id:'c1',document_type:'Certificate of Incorporation',evidence_form:'Physical document sighted',covered_items:['Registration / identity']}],
  communications:[{client_id:'c1',communication_date:'2026-11-06',channel:'Call',subject:'Asked for bank statements'},{client_id:'c1',communication_date:'2026-11-07',channel:'Internal note',subject:'Chase Friday'},{client_id:'c2',communication_date:'2026-11-07',channel:'Call',subject:'Other client call'}],
  kyc_changes:[{client_id:'c1',recorded_at:'2026-11-04T00:00:00Z',change_reason:'Updated director list'}],tax_profiles:[{client_id:'c1',status:'Verified',effective_from:'2026-01-01',effective_to:null,entity_type:'Company',regime:'Standard'}]}};
const ctx=(over={})=>({data:base,clientId:'c1',esc,shortDate:x=>String(x).slice(0,10),badge:s=>`<span class="badge">${esc(s)}</span>`,staffName:id=>'Fictional '+id,structureLabel:c=>c.legal_structure||'',leader:true,...over});
test('the tabs, Overview first, and each section shows only this client’s records',()=>{
 assert.deepEqual(PROFILE_TABS.map(x=>x[1]),['Overview','Client details','Contacts','KYC documents','AML scope','Understanding the client','Client set-up','Tax profile','Projects & tasks','Communications & changes']);
 let h=clientProfile(ctx());for(const l of ['Overview','Know your client','Set-up','Work','Activity'])assert.match(h,new RegExp('>'+l+'<'));assert.match(h,/id="clientIdentityCard"/);assert.match(h,/id="clientDueCard"/);assert.match(h,/data-tab="glance"/,'At a glance is painted on Overview');assert.match(h,/A123456789Z/);assert.match(h,/aria-selected="true"[^>]*data-cprofile-tab="overview"/);
 assert.doesNotMatch(h,/clientReturnsHost|clientItaxHost|Directors, partners and owners/);
 h=clientProfile(ctx({tab:'contacts'}));assert.match(h,/Directors, partners and owners/);assert.match(h,/Wanjiru Kamau/);assert.match(h,/data-suite="compliance"/);
 h=clientProfile(ctx({tab:'projects'}));assert.match(h,/Fictional tax compliance/);assert.match(h,/VAT return Nov/);assert.doesNotMatch(h,/Other client/);assert.doesNotMatch(h,/Old task/,'completed tasks are not listed as open');assert.match(h,/data-open-project="p1"/);assert.match(h,/data-open-task="t1"/);
 h=clientProfile(ctx({tab:'documents'}));assert.match(h,/KYC verified/);assert.match(h,/Certificate of Incorporation/);assert.match(h,/cert\.pdf/);assert.doesNotMatch(h,/secret\.pdf/);
 h=clientProfile(ctx({tab:'activity'}));assert.match(h,/Asked for bank statements/);assert.match(h,/Updated director list/);assert.doesNotMatch(h,/Other client call/);assert.ok(h.indexOf('Chase Friday')<h.indexOf('Asked for bank statements'),'newest first');assert.match(h,/Internal/);
 h=clientProfile(ctx({tab:'tax'}));assert.match(h,/clientReturnsHost/);assert.match(h,/clientItaxHost/);assert.match(h,/Verified/);assert.match(h,/data-suite="tax-profile"/);
});
test('KRA access opens only for clients permitted by the credential vault',()=>{
 const data={...base,client_vault_access:['c1']};
 const allowed=clientProfile(ctx({data,leader:false,tab:'credentials'}));
 assert.match(allowed,/aria-selected="true"[^>]*data-cprofile-group="setup"/);assert.match(allowed,/data-cprofile-tab="credentials" class="on"/);
 assert.match(allowed,/data-tab="credentials" data-id="c1"/);
 assert.doesNotMatch(clientProfile(ctx({data,clientId:'c2',tab:'credentials'})),/data-cprofile-tab="credentials"|data-tab="credentials"/);
 assert.doesNotMatch(clientProfile(ctx({tab:'credentials'})),/data-cprofile-tab="credentials"|data-tab="credentials"/);
});
test('rights stay as they were: non-leaders get no edit buttons, hidden client details stay hidden, unknown clients are refused',()=>{
 const h=clientProfile(ctx({leader:false,tab:'contacts'}));assert.doesNotMatch(h,/data-suite=/);
 assert.doesNotMatch(clientProfile(ctx({leader:false})),/data-client=|data-setup-guide/);
 const hid=clientProfile(ctx({clientId:'c2'}));assert.match(hid,/Client details open once work/);assert.doesNotMatch(hid,/Not recorded/);
 assert.match(clientProfile(ctx({clientId:'nope'})),/Client unavailable/);
});
test('the route, the card link and the page wiring open the profile',()=>{
 assert.deepEqual(workspaceRoute('#client=c1'),{view:'clientfile',id:'c1'});
 const card=clientCard({client:base.clients[0],progress:{profileOk:true,missing:[],kycOk:true,kycMissing:[],taxOk:true,activitiesOk:true,openingDone:true},esc,structureLabel:c=>c.legal_structure,leader:true,searchText:'x',detailsVisible:true});
 assert.match(card,/data-client-open="c1"/);
 const app=fs.readFileSync(new URL('../staff-pilot.mjs',import.meta.url),'utf8');
 assert.match(app,/clientfile:renderClientProfile/);assert.match(app,/navigateWorkspace\('clientfile'/);assert.match(app,/data-cprofile-tab|dataset\.cprofileTab/);
});

test('client register pages keep exact counts and mask file identifiers when file access is unavailable',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`create schema erp_private;
  create table erp_private.clients(client_id text primary key,doc_request_contact_id text,report_delivery_contact_id text,deleted_at date);
  create function erp_private.client_allowed(text) returns boolean language sql as $$ select $1='fictional' $$;
  create table erp_private.client_contacts(contact_id text primary key,client_id text,full_name text,job_title text,role_in_decision text,email_address text,deleted_at date);
  create table erp_private.client_kyc_evidence(evidence_id text primary key,client_id text,document_id text,document_type text,evidence_form text,physical_location text,online_reference text,document_reference text,created_at date,deleted_at date);
  create table erp_private.documents(document_id text primary key,client_id text,doc_ref text,file_name text,category text,project_id text,deleted_at date,archived_at date);
  insert into erp_private.clients values('fictional','contact1',null,null),('outside',null,null,null);
  insert into erp_private.client_contacts select 'contact'||n,'fictional','Fictional %_ '||lpad(n::text,2,'0'),null,null,'fixture@example.invalid',null from generate_series(1,30) n;
  insert into erp_private.client_contacts values('foreign','outside','Fictional %_ foreign',null,null,null,null);
  insert into erp_private.client_kyc_evidence values('proof','fictional','file','Fictional evidence','upload',null,null,'UAT',current_date,null);
  insert into erp_private.documents values('file','fictional','UAT-DOC','Fictional file.pdf','Permanent File',null,null,null);
 `);
 function tx(parts,...values){
  function build(args){
   return parts.reduce((sql,part,index)=>{
    if(index===0)return part;
    const value=values[index-1];
    if(value?.build)return sql+value.build(args)+part;
    args.push(value);
    return sql+'$'+args.length+part;
   },'');
  }
  return {build,then(resolve,reject){const args=[],sql=build(args);return db.query(sql,args).then(result=>result.rows).then(resolve,reject);}};
 }
 const options={client:'fictional',register:'contacts',query:'%_',options:false,fileAccess:false,kycAccess:false};
 const first=await readClientProfilePage(tx,{...options,page:0}),second=await readClientProfilePage(tx,{...options,page:1});
 assert.equal(first.total,30);assert.equal(second.total,30);
 assert.equal(first.rows.length,25);assert.equal(second.rows.length,5);
 assert.equal(new Set([...first.rows,...second.rows].map(row=>row.contact_id)).size,30);
 assert.deepEqual(first.routing.map(row=>row.contact_id),['contact1']);
 const evidence={...options,register:'evidence',query:'UAT',page:0};
 const masked=await readClientProfilePage(tx,evidence),authorized=await readClientProfilePage(tx,{...evidence,fileAccess:true});
 assert.equal(masked.rows[0].document_id,null);assert.equal(masked.rows[0].file_name,null);
 assert.equal(authorized.rows[0].document_id,'file');assert.equal(authorized.rows[0].file_name,'Fictional file.pdf');
 await assert.rejects(()=>readClientProfilePage(tx,{...options,client:'outside',page:0}),/client is unavailable/);
});
