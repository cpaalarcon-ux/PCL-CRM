// Approved Contacts sections must not read as changed because a release added columns, and must still read as changed when a person edits them.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const dir=path.resolve(import.meta.dirname,'..','supabase/migrations'),FIX='20270620100000_contacts_section_fingerprint.sql',CONTACTS='20270330100000_contacts_and_lead_letters.sql';
const BOOT=fs.readFileSync(path.resolve(import.meta.dirname,'setup_review_evidence_database.test.mjs'),'utf8').match(/await db\.exec\(`(create role anon;[\s\S]*?)`\);/)[1];
const sql=f=>fs.readFileSync(path.join(dir,f),'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');

test('a contacts approval survives the added columns, and a real edit still shows',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 const q=async(s,v=[])=>(await db.query(s,v)).rows,id=()=>crypto.randomUUID();
 const files=fs.readdirSync(dir).filter(f=>f.endsWith('.sql')).sort();
 await db.exec(BOOT);
 const S=id(),clients={old:id(),edited:id(),after:id(),pending:id(),none:id()},contact={};
 const digest=async k=>(await q("select erp_private.client_setup_section_digest($1,'contacts') d",[clients[k]]))[0].d;
 const changed=async k=>(await q("select (case status when 'Approved' then approved_digest else content_digest end) is distinct from erp_private.client_setup_section_digest(client_id,'contacts') c from erp_private.client_setup_sections where client_id=$1 and section_code='contacts'",[clients[k]]))[0].c;
 const section=async(k,status)=>{const d=await digest(k);await q("insert into erp_private.client_setup_sections(client_id,section_code,status,source_kind,content_digest,submitted_by,submitted_at) values($1,'contacts','Pending Review','Client document',$2,$3,now())",[clients[k],d,S]);
  if(status==='Approved')await q("update erp_private.client_setup_sections set status='Approved',approved_digest=content_digest,reviewed_by=$2,reviewed_at=now() where client_id=$1",[clients[k],S]);};
 // Everything before the contacts release: the sections are approved with the older, shorter contact rows.
 for(const f of files.filter(f=>f<CONTACTS))await db.exec(sql(f));
 const auth=id();await q('insert into auth.users(id) values($1)',[auth]);
 await q("insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values($1,$2,'QA1','qa1','Fictional Partner','PARTNER','Permanent',null,'Active','2000-01-01')",[S,auth]);
 let n=10;for(const k of Object.keys(clients)){
  await q("insert into erp_private.clients(client_id,company_name,kra_pin,primary_sector,branch_location,legal_entity_type,entity_evidence,year_end_month,year_end_day,owner_staff_id) values($1,$2,$3,'Wholesale & Retail','Nairobi','Limited company','Fictional registration reference',12,31,$4)",[clients[k],'FICTIONAL '+k.toUpperCase()+' LIMITED','P0510000'+(n++)+'C',S]);
  if(k!=='none'){contact[k]=id();await q("insert into erp_private.client_contacts(contact_id,client_id,full_name,job_title,email_address,phone_number,role_in_decision) values($1,$2,'Fictional Contact','Director','contact@example.test','+254700000000','Decision Maker')",[contact[k],clients[k]]);}
 }
 for(const k of ['old','edited','none'])await section(k,'Approved');
 await section('pending','Pending Review');
 // The contacts release and everything after it, up to the fix: the fault, as seen live.
 for(const f of files.filter(f=>f>=CONTACTS&&f<FIX))await db.exec(sql(f));
 assert.equal(await changed('old'),true,'the fault this fixes');assert.equal(await changed('pending'),true);assert.equal(await changed('none'),false);
 await section('after','Approved');assert.equal(await changed('after'),false);
 await q("update erp_private.client_contacts set job_title='Chairperson' where contact_id=$1",[contact.edited]);
 const other=async()=>q("select c.company_name,x.code,erp_private.client_setup_section_digest(c.client_id,x.code) d from erp_private.clients c cross join unnest(array['identity','registration','tax','ownership','activities','year_end','permanent_file','engagement']) x(code) order by 1,2");
 const stored=async()=>({s:await q('select * from erp_private.client_setup_sections order by section_id'),e:await q('select * from erp_private.client_setup_section_events order by event_id'),c:await q('select * from erp_private.client_contacts order by contact_id')});
 const before=await stored(),others=await other();
 await db.exec(sql(FIX));
 assert.deepEqual(await stored(),before,'no approval, event or contact is altered');assert.deepEqual(await other(),others,'every other section keeps its fingerprint');
 assert.equal(await changed('old'),false);assert.equal(await changed('pending'),false);assert.equal(await changed('none'),false);
 assert.equal(await changed('after'),false,'approved with the empty fields included, and still valid');
 assert.equal(await changed('edited'),true,'a real edit made before the fix still shows');
 // Every kind of real change shows, for both kinds of approval, and undoing it clears the mark.
 for(const k of ['old','after'])for(const [set,undo] of [["full_name='Someone Else'","full_name='Fictional Contact'"],["email_address='new@example.test'","email_address='contact@example.test'"],["phone_number='+254711111111'","phone_number='+254700000000'"],
  ['is_primary=true','is_primary=false'],["preferred_channel='Email'",'preferred_channel=null'],["verified_on=current_date,verified_source='Fictional call'",'verified_on=null,verified_source=null'],['deleted_at=now()','deleted_at=null']]){
  await q(`update erp_private.client_contacts set ${set} where contact_id=$1`,[contact[k]]);assert.equal(await changed(k),true,k+': '+set);
  await q(`update erp_private.client_contacts set ${undo} where contact_id=$1`,[contact[k]]);assert.equal(await changed(k),false,k+': '+undo);
 }
 await q("insert into erp_private.client_contacts(client_id,full_name,job_title,email_address,phone_number,role_in_decision) values($1,'Second Contact','Accountant','second@example.test','+254722222222','Decision Maker')",[clients.old]);
 assert.equal(await changed('old'),true,'an added contact shows');
 for(const f of files.filter(f=>f>FIX))await db.exec(sql(f));
 // The next release that adds a contact column must decide here whether it counts, or every approval reads as changed again.
 const cols=(await q("select column_name c from information_schema.columns where table_schema='erp_private' and table_name='client_contacts' order by 1")).map(r=>r.c);
 assert.deepEqual(cols,['client_id','contact_id','created_at','deleted_at','email_address','full_name','is_primary','job_title','phone_number','preferred_channel','revision','role_in_decision','updated_at','verified_on','verified_source'],'a new client_contacts column needs a decision in client_setup_section_digest');
});
