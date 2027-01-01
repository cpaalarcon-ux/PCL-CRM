import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),root=path.resolve(import.meta.dirname,'..');
const {PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const PDFLib=require(path.join(root,'supabase/functions/staff-workspace-v6/node_modules/pdf-lib'));
const v12='../supabase/functions/staff-workspace-v12/';
const {contactIndexAction}=await import(v12+'contact-index-actions.ts');
const {partyLogAction}=await import(v12+'party-log-actions.ts');
const {leadAction}=await import(v12+'lead-actions.ts');
const {suiteAction,setPdfLib}=await import(v12+'suite-actions.ts');
const {lettersAction,uploadLetterFile,verifyLetter}=await import(v12+'letters-actions.ts');
const id=()=>crypto.randomUUID(),SITE='https://nexus.example.com';
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date()),year=today.slice(0,4);
const sha=async b=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(x=>x.toString(16).padStart(2,'0')).join('');
async function pdf(textLine='Signed letter',change=()=>{}){const d=await PDFLib.PDFDocument.create();d.addPage([300,300]).drawText(textLine);change(d);return new Uint8Array(await d.save());}

test('contacts in one list, letters to a lead and the log of calls with leads',async t=>{
 setPdfLib(PDFLib);
 const db=new PGlite(),F=id(),F2=id(),C=id(),D=id(),P=id(),actors={},files=new Map();t.after(()=>db.close());
 const make=run=>{const tx=async(parts,...v)=>(await run(parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),''),v)).rows;tx.json=x=>JSON.stringify(x);tx.array=x=>'{'+x.join(',')+'}';return tx;};
 const tx=make((q,v)=>db.query(q,v));
 const as=async(who,fn)=>{const a=actors[who];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}};
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name,physical_address) values(${F},'LTRA','Fictional Letter Firm','Plot 1, Nairobi'),(${F2},'LTRB','Second Fictional Firm','Plot 2, Nairobi')`;
 const add=async(name,role,firms=[F,F2])=>{const a=actors[name]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role,full_name:'Fictional '+name};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${name},${name.toLowerCase()},${a.full_name},${role},'Permanent','2030-12-31','Active',now()-interval '1 day')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;for(const f of firms)await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${f},'Assigned')`;};
 await add('Partner','PARTNER');await add('Partner2','PARTNER');await add('Manager','MANAGER');await add('Manager2','MANAGER');await add('Supervisor','SUPERVISOR');await add('Assistant','ASSISTANT');await add('Other','ASSISTANT');await add('Outside','MANAGER',[F2]);await add('Intern','INTERN');await add('Admin','ADMIN');
 for(const [c,n] of [[C,'Fictional Letter Client'],[D,'Another Fictional Client']]){await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${c},${n},${actors.Manager.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;}
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional letter project','TAX-COMP',${actors.Manager.staff_id})`;
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors.Assistant.staff_id},${F},'ASSISTANT')`;
 const storage={async upload(k,b){if(files.has(k))return {error:{message:'exists'}};files.set(k,Uint8Array.from(b));return {error:null};},async download(k){return files.has(k)?{data:new Blob([files.get(k)])}:{error:{message:'missing'}};}};
 const call=(who,action,p={})=>as(who,a=>lettersAction(tx,a,{action:'correspondence_'+action,...p},{storage,site:SITE,release:'test'}));
 const row=async l=>(await tx`select * from erp_private.letters where letter_id=${l}`)[0],rev=async l=>String((await row(l)).revision);
 const base=()=>({request_id:id(),firm_id:F,recipient_kind:'Client',client_id:C,project_id:P,subject:'Confidential subject line',purpose:'Document request',body:'Please send the January records.',letter_date:today,signatory_id:actors.Partner.staff_id,confidentiality:'Routine'});
 const step=async(who,action,l,p={})=>call(who,action,{letter_id:l,revision:await rev(l),...p});
 const upload=async(who,l,bytes,over={})=>{const f=new FormData(),v={letter_id:l,revision:await rev(l),signed_on:today,check_reference:'on',check_signature:'on',check_qr:'on',...over};for(const [k,x] of Object.entries(v))if(x!==null)f.set(k,x);f.set('file',new File([bytes],over.name||'signed.pdf'));return as(who,a=>uploadLetterFile(tx,a,f,storage,'Fictional browser',[]));};
 const call2=(who,action,p={},can=async()=>true)=>as(who,a=>contactIndexAction(tx,a,{action:'contact_index_'+action,...p},can));
 const sector=(await tx`select name from erp_private.sectors order by name limit 1`)[0].name;
 let seq=0;const log=(who,action,p={},can=async()=>true)=>as(who,a=>partyLogAction(tx,a,{action:'party_log_'+action,...p},{can,number:async(_,f,k,d)=>`${k}/${d.slice(0,4)}/${++seq}`}));
 const contact=(who,p)=>as(who,a=>suiteAction(tx,a,{action:'contact_save',client_id:C,...p}));
 const lead=(who,p={})=>as(who,a=>leadAction(tx,a,{action:'lead_save',request_id:id(),firm_id:F,company_name:'Fictional Prospect Ltd',contact_name:'Fictional Prospect',email:'prospect@example.com',phone:'+254 700 111 222',lead_source:'Referral',stage:'New Lead',temperature:'Warm',branch_location:'Nairobi',primary_sector:sector,service_code:'TAX-COMP',...p}));
 const revOf=async(table,key,v)=>String((await db.query(`select revision from erp_private.${table} where ${key}=$1`,[v])).rows[0].revision);

 // Client contacts: one primary, checked details, and a twin on the same client is refused until the person says it is right.
 const c1=await contact('Manager',{full_name:'Fictional Director',email_address:'director@example.com',phone_number:'0700 222 333',job_title:'Director',is_primary:'on',preferred_channel:'Email',verified_on:today,verified_source:'Phone call',check_duplicate:true});
 await assert.rejects(()=>contact('Manager',{full_name:'Someone Else',email_address:'x@example.com',phone_number:'+254700222333',check_duplicate:true}),/Fictional Director already has this email or phone/);
 const c2=await contact('Manager',{full_name:'Fictional Accountant',email_address:'accounts@example.com',phone_number:'0700222333',is_primary:true,check_duplicate:true,confirm_duplicate:'on'});
 assert.deepEqual((await tx`select contact_id from erp_private.client_contacts where client_id=${C} and is_primary`).map(x=>x.contact_id),[c2.contact_id],'the newer primary replaces the older');
 await assert.rejects(()=>contact('Manager',{full_name:'Bad check',email_address:'bad@example.com',verified_on:today}),/how they were checked/);
 // An older caller sends only the older fields; the newer ones stay, and a changed phone ends the earlier check.
 await contact('Manager',{contact_id:c1.contact_id,revision:await revOf('client_contacts','contact_id',c1.contact_id),full_name:'Fictional Director',email_address:'director@example.com',phone_number:'0700222333'});
 let k=(await tx`select preferred_channel,verified_source from erp_private.client_contacts where contact_id=${c1.contact_id}`)[0];assert.deepEqual(k,{preferred_channel:'Email',verified_source:'Phone call'});
 await contact('Manager',{contact_id:c1.contact_id,revision:await revOf('client_contacts','contact_id',c1.contact_id),full_name:'Fictional Director',email_address:'director@example.com',phone_number:'0700222334'});
 assert.equal((await tx`select verified_on from erp_private.client_contacts where contact_id=${c1.contact_id}`)[0].verified_on,null);

 // The list: three sources in one place, each person sees what row security allows.
 const L1=(await lead('Manager')).lead_id;
 await as('Manager',a=>lettersAction(tx,a,{action:'correspondence_contact_save',firm_id:F,category:'Bank',organisation:'Fictional Bank Ltd',contact_name:'Fictional Banker',email:'bank@example.com',source:'Bank website',verified_on:today,reuse_purpose:'Account letters',lawful_basis:'Contract',notice_given:'Told by email',notice_on:today},{storage,site:SITE}));
 let all=await call2('Manager','list',{});assert.deepEqual([all.counts.client,all.counts.lead,all.counts.third,all.counts.all],[2,1,1,4]);
 assert.ok(!('place' in all.rows[0]));const byName=(await call2('Manager','list',{sort:'person',size:100})).rows.map(r=>r.person.toLowerCase());assert.deepEqual(byName,[...byName].sort());
 assert.equal((await call2('Manager','list',{export:true})).file.rows,4);await assert.rejects(()=>call2('Manager','list',{size:7}),/valid option/);
 assert.equal((await call2('Manager','list',{view:'lead'})).rows[0].person,'Fictional Prospect');
 assert.equal((await call2('Manager','list',{query:'0700 111 222'})).rows[0].id,L1,'a phone is found however it is written');
 assert.equal((await call2('Outside','list',{})).total,0,'another firm sees none of it');
 assert.deepEqual((await call2('Other','list',{})).rows.map(r=>r.source),['third'],'an Assistant without the client sees only the firm’s own directory');
 assert.equal((await call2('Assistant','list',{})).counts.client,2);
 assert.equal((await call2('Manager','list',{},async()=>false)).counts.all,2,'leads and third parties need their own access');
 await assert.rejects(()=>call2('Intern','list'),/not part of your role/);await assert.rejects(()=>call2('Admin','list'),/not part of your role/);
 await contact('Manager',{client_id:D,full_name:'Fictional Director',email_address:'DIRECTOR@example.com'});
 all=await call2('Manager','list',{view:'client'});assert.deepEqual(all.rows.filter(r=>r.shared).map(r=>r.email.toLowerCase()),['director@example.com','director@example.com'],'the same email on two clients is marked');

 // Archive and restore keep the record; a contact in use for routing stays.
 await assert.rejects(()=>call2('Assistant','archive',{contact_id:c2.contact_id,revision:'1'}),/Partner or Manager|Manager or Partner|permission|leader/i);
 await call2('Manager','archive',{contact_id:c2.contact_id,revision:await revOf('client_contacts','contact_id',c2.contact_id)});
 assert.equal((await call2('Manager','list',{view:'archived'})).rows[0].person,'Fictional Accountant');
 await assert.rejects(async()=>contact('Manager',{contact_id:c2.contact_id,revision:await revOf('client_contacts','contact_id',c2.contact_id),full_name:'Edited while archived'}));
 await call2('Manager','restore',{contact_id:c2.contact_id,revision:await revOf('client_contacts','contact_id',c2.contact_id)});
 await tx`update erp_private.clients set doc_request_contact_id=${c2.contact_id} where client_id=${C}`;
 await assert.rejects(async()=>call2('Manager','archive',{contact_id:c2.contact_id,revision:await revOf('client_contacts','contact_id',c2.contact_id)}),/receives document requests/);

 // A letter to a lead: no client is created, the lead's details are checked, and only those who may open the lead see the letter.
 const toLead={request_id:id(),firm_id:F,recipient_kind:'Prospective client',lead_id:L1,subject:'Proposal for tax services',purpose:'Proposal',body:'Thank you for your enquiry.',cc:'Fictional Director, Another Ltd',letter_date:today,signatory_id:actors.Partner.staff_id,confidentiality:'Routine'};
 const clientsBefore=(await tx`select count(*)::int n from erp_private.clients`)[0].n;
 const pl=await call('Manager','save',toLead);assert.match(pl.reference,/^LTRA\/COR\//);
 let r=await row(pl.letter_id);assert.deepEqual([r.lead_id,r.client_id,r.recipient_name,r.recipient_person,r.recipient_email,r.cc],[L1,null,'Fictional Prospect Ltd','Fictional Prospect','prospect@example.com','Fictional Director, Another Ltd']);
 assert.equal((await tx`select count(*)::int n from erp_private.clients`)[0].n,clientsBefore);
 await assert.rejects(()=>step('Manager','submit',pl.letter_id),/lead's contact details were checked/);
 await step('Manager','save',pl.letter_id,{...toLead,recipient_checked_on:today,recipient_check_note:'Phone call to the number on their website'});
 assert.ok((await call('Manager','draft_pdf',{letter_id:pl.letter_id})).file_name.endsWith('_draft.pdf'));
 await step('Manager','submit',pl.letter_id);
 assert.ok(!(await call('Manager','open',{letter_id:pl.letter_id})).reviewers.some(x=>x.staff_id===actors.Manager2.staff_id),'a Manager who cannot open the lead is not offered as its reviewer');
 assert.match((await call('Manager2','open',{letter_id:pl.letter_id})).letter_refused,/not available/);
 await assert.rejects(()=>call('Outside','save',{...toLead,request_id:id()}),/not available|row-level/);
 await assert.rejects(()=>call('Assistant','save',{...toLead,request_id:id()}),/not available|assigned clients only/);
 await assert.rejects(()=>as('Manager',a=>lettersAction(tx,a,{action:'correspondence_save',...toLead,request_id:id()},{storage,site:SITE,can:async()=>false})),/Leads are not open/);

 // A letter to a third party for a client names the authority to act before it is reviewed.
 const third={...base(),recipient_kind:'Third party for a client',recipient_category:'Bank',recipient_name:'Fictional Bank Ltd',recipient_email:'bank@example.com',recipient_checked_on:today,recipient_check_note:'Bank website',confidentiality:'Sensitive'};
 const tp=await call('Manager','save',third);await assert.rejects(()=>step('Manager','submit',tp.letter_id),/authority to act/);
 await step('Manager','save',tp.letter_id,{...third,authority_note:'Engagement letter EL-01, clause 4'});await step('Manager','submit',tp.letter_id);

 // The log of calls and messages with leads and third parties.
 const now=new Date(Date.now()+3*36e5-6e5).toISOString().slice(0,16),entry={request_id:id(),firm_id:F,party_kind:'Lead',lead_id:L1,channel:'Call',direction:'Incoming',happened_at:now,subject:'Asked for a quotation',summary:'Wants VAT and payroll.',letter_reference:pl.reference.toLowerCase(),followup_date:today,status:'Open'};
 const e1=await log('Manager','save',entry);assert.equal((await log('Manager','save',entry)).entry_id,e1.entry_id,'a retry adds nothing');
 let line=await log('Manager','list',{lead_id:L1});assert.equal(line.total,1);assert.equal(line.rows[0].letter_reference,pl.reference);assert.equal(line.letters[0].letter_id,pl.letter_id);
 for(const who of ['Manager2','Other','Outside'])assert.equal((await log(who,'list',{})).total,0,who);
 await assert.rejects(()=>log('Manager2','save',{...entry,request_id:id()}));
 await assert.rejects(()=>log('Manager','save',{...entry,request_id:id(),letter_reference:tp.reference}),/No official letter to this lead/);
 await assert.rejects(()=>log('Manager','save',{...entry,request_id:id(),channel:'Letter',direction:'Outgoing'}),/under Letters/);
 await assert.rejects(()=>log('Manager','save',{...entry,request_id:id(),happened_at:'2999-01-01T10:00'}),/past time/);
 await assert.rejects(()=>log('Manager','save',{...entry,entry_id:e1.entry_id,revision:'1',status:'Closed'}),/how this was resolved/);
 await log('Manager','save',{...entry,entry_id:e1.entry_id,revision:'1',status:'Closed',resolution:'Quotation sent.'});
 await assert.rejects(()=>tx`delete from erp_private.party_communications where entry_id=${e1.entry_id}`);
 await assert.rejects(()=>log('Admin','list'),/not part of your role/);

 // Conversion: an email or phone already on the client is the same contact, nothing is overwritten, and a difference waits.
 const convert=async(who,l,client)=>as(who,async a=>leadAction(tx,a,{action:'lead_convert',lead_id:l,client_id:client,revision:await revOf('leads','lead_id',l)}));
 const link=async l=>(await tx`select * from erp_private.lead_contact_links where lead_id=${l}`)[0];
 const people=async c=>(await tx`select full_name,email_address from erp_private.client_contacts where client_id=${c} and deleted_at is null order by full_name`);
 const same=(await lead('Manager',{company_name:'Same person Ltd',contact_name:'fictional  director',email:'director@example.com',phone:''})).lead_id,before=await people(C);
 await convert('Manager',same,C);assert.equal((await link(same)).state,'Linked');assert.equal((await link(same)).contact_id,c1.contact_id);assert.deepEqual(await people(C),before);
 const named=(await lead('Manager',{company_name:'Same name Ltd',contact_name:'Fictional Director',email:'other.person@example.com',phone:''})).lead_id;
 const told=await convert('Manager',named,C);assert.match(told.message,/To review/);assert.equal((await link(named)).state,'To review');assert.deepEqual(await people(C),before,'a name alone never decides');
 assert.equal((await call2('Manager','list',{view:'review'})).rows[0].id,named);
 await assert.rejects(()=>call2('Assistant','decide',{lead_id:named,decision:'keep'}));
 await assert.rejects(()=>call2('Manager','decide',{lead_id:named,decision:'lead'}),/how you checked/);
 await call2('Manager','decide',{lead_id:named,decision:'add'});assert.equal((await people(C)).length,before.length+1);
 await assert.rejects(()=>call2('Manager','decide',{lead_id:named,decision:'keep'}),/already been decided/);
 await convert('Manager',L1,D);assert.equal((await link(L1)).reason,'Added from the lead');assert.ok((await people(D)).some(x=>x.email_address==='prospect@example.com'));
 assert.equal((await call('Manager','open',{letter_id:pl.letter_id})).letter.recipient_name,'Fictional Prospect Ltd','the letter stays with the lead');
 const now_=await call('Manager','list',{client_id:D});assert.deepEqual(now_.rows.filter(x=>x.letter_id===pl.letter_id).map(x=>x.reference),[pl.reference],'the client the lead became shows the same letter, once');assert.equal((await call('Manager','open',{letter_id:pl.letter_id})).became.client_id,D);
 await assert.rejects(()=>call('Manager','save',{...toLead,request_id:id()}),/open lead|became a client/);
});
