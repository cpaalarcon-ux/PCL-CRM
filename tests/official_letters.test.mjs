import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),root=path.resolve(import.meta.dirname,'..');
const {PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const PDFLib=require(path.join(root,'supabase/functions/staff-workspace-v6/node_modules/pdf-lib'));
const v12='../supabase/functions/staff-workspace-v12/';
const {suiteAction,setPdfLib}=await import(v12+'suite-actions.ts');
const {lettersAction,uploadLetterFile,verifyLetter}=await import(v12+'letters-actions.ts');
const {checkFinalPdf}=await import(v12+'pdf-safety.mjs');
const {readClientActivityPage}=await import(v12+'workspace-read.ts');
const id=()=>crypto.randomUUID(),SITE='https://nexus.example.com';
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date()),year=today.slice(0,4);
const later=n=>new Date(Date.parse(today+'T00:00:00Z')+n*864e5).toISOString().slice(0,10);
const sha=async b=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(x=>x.toString(16).padStart(2,'0')).join('');
async function pdf(textLine='Signed letter',change=()=>{}){const d=await PDFLib.PDFDocument.create();d.addPage([300,300]).drawText(textLine);change(d);return new Uint8Array(await d.save());}

test('a file that can run something or carry another file is refused as a final letter',async()=>{
 assert.deepEqual(await checkFinalPdf(await pdf(),PDFLib),{pages:1,signatures:0,covers_all:false});
 await assert.rejects(async()=>checkFinalPdf(await pdf('x',d=>d.addJavaScript('a','app.alert(1)')),PDFLib),/script, an attachment/);
 const attached=await PDFLib.PDFDocument.create();attached.addPage();await attached.attach(new Uint8Array([1,2,3]),'x.bin');
 await assert.rejects(async()=>checkFinalPdf(new Uint8Array(await attached.save()),PDFLib),/script, an attachment/);
 await assert.rejects(()=>checkFinalPdf(new TextEncoder().encode('%PDF-1.4 broken'),PDFLib),/could not be read|no pages/);
});

test('official letters from draft to withdrawal',async t=>{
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
 await add('Partner','PARTNER');await add('Manager','MANAGER');await add('Manager2','MANAGER');await add('Supervisor','SUPERVISOR');await add('Assistant','ASSISTANT');await add('Other','ASSISTANT');await add('Outside','MANAGER',[F2]);await add('Intern','INTERN');await add('Admin','ADMIN');
 for(const [c,n] of [[C,'Fictional Letter Client'],[D,'Another Fictional Client']]){await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${c},${n},${actors.Manager.staff_id})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;}
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${C},${F},'Fictional letter project','TAX-COMP',${actors.Manager.staff_id})`;
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors.Assistant.staff_id},${F},'ASSISTANT')`;
 const storage={async upload(k,b){if(files.has(k))return {error:{message:'exists'}};files.set(k,Uint8Array.from(b));return {error:null};},async download(k){return files.has(k)?{data:new Blob([files.get(k)])}:{error:{message:'missing'}};}};
 const call=(who,action,p={})=>as(who,a=>lettersAction(tx,a,{action:'correspondence_'+action,...p},{storage,site:SITE,release:'test'}));
 const row=async l=>(await tx`select * from erp_private.letters where letter_id=${l}`)[0],rev=async l=>String((await row(l)).revision);
 const base=()=>({request_id:id(),firm_id:F,recipient_kind:'Client',client_id:C,project_id:P,subject:'Confidential subject line',purpose:'Document request',body:'Please send the January records.',letter_date:today,signatory_id:actors.Partner.staff_id,confidentiality:'Routine'});
 const step=async(who,action,l,p={})=>call(who,action,{letter_id:l,revision:await rev(l),...p});
 const upload=async(who,l,bytes,over={})=>{const f=new FormData(),v={letter_id:l,revision:await rev(l),signed_on:today,check_reference:'on',check_signature:'on',check_qr:'on',...over};for(const [k,x] of Object.entries(v))if(x!==null)f.set(k,x);f.set('file',new File([bytes],over.name||'signed.pdf'));return as(who,a=>uploadLetterFile(tx,a,f,storage,'Fictional browser',[]));};
 const verify=async(l,sha256)=>verifyLetter(tx,{code:(await row(l)).verify_code,sha256},'a'.repeat(64));
 const denied=async(who,l)=>{const before=(await tx`select count(*)::int n from erp_private.audit_events where action='LETTER_ACCESS_DENIED' and record_key=${l}`)[0].n;const r=await call(who,'open',{letter_id:l});assert.match(r.letter_refused,/not available/);assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action='LETTER_ACCESS_DENIED' and record_key=${l}`)[0].n,before+1,'the refused attempt is logged');};

 // Numbering: per firm and year, not shared with calls and notes; a letter may have no client.
 const one=await call('Assistant','save',base());assert.equal(one.reference,`LTRA/COR/${year}/00001`);
 const same=base();const a1=await call('Manager','save',same),a2=await call('Manager','save',same);assert.equal(a1.letter_id,a2.letter_id,'a retry returns the same letter');assert.equal(a1.reference,`LTRA/COR/${year}/00002`);
 const bank={request_id:id(),firm_id:F,recipient_kind:'Third party for the firm',recipient_category:'Bank',recipient_name:'Fictional Bank Ltd',recipient_email:'bank@example.com',recipient_checked_on:today,recipient_check_note:'Bank website',subject:'Account opening',purpose:'Banking',body:'Please open an account.',letter_date:today,signatory_id:actors.Partner.staff_id,confidentiality:'Routine'};
 const firmLetter=await call('Manager','save',bank);assert.equal((await row(firmLetter.letter_id)).client_id,null);
 const second=await call('Manager','save',{...bank,request_id:id(),firm_id:F2});assert.equal(second.reference,`LTRB/COR/${year}/00001`);
 await assert.rejects(()=>call('Assistant','save',{...bank,request_id:id()}),/assigned clients only/);
 await assert.rejects(()=>call('Assistant','save',{...base(),client_id:D,project_id:null}),/not linked|not available|row-level security/);
 await assert.rejects(()=>call('Intern','list'),/not part of your role/);await assert.rejects(()=>call('Admin','list'),/not part of your role/);
 await assert.rejects(()=>call('Manager','save',{...base(),signatory_id:actors.Manager.staff_id}),/signatory must be a Partner/);
 await assert.rejects(()=>as('Manager',a=>suiteAction(tx,a,{action:'communication_save',request_id:id(),client_id:C,firm_id:F,channel:'Letter',subject:'x',purpose:'x',details:'x',communication_date:today,signatory_id:a.staff_id,status:'Open'})),/Prepare outgoing letters/);

 // Access: other staff, other clients and other firms.
 const L=one.letter_id;await denied('Other',L);await denied('Outside',L);
 assert.equal((await call('Other','list')).total,0);assert.equal((await call('Assistant','list')).total,1);

 // A draft never verifies as issued; the QR leads to the public page and the code is not the record id.
 let seen=await call('Assistant','open',{letter_id:L});assert.ok(seen.letter.verify_url.startsWith(SITE+'/verify#'));assert.ok(!seen.letter.verify_url.includes(L));assert.equal('verify_code' in seen.letter,false);
 let pub=await verify(L);assert.equal(pub.status,'Draft');assert.equal(pub.reference,one.reference);
 assert.equal((await call('Assistant','draft_pdf',{letter_id:L})).file_name.endsWith('_draft.pdf'),true);
 assert.deepEqual(await verifyLetter(tx,{code:'f'.repeat(48)},'b'.repeat(64)),{status:'Unverified'},'an unknown code gives no other clue');assert.deepEqual(await verifyLetter(tx,{code:"' or 1=1"},'b'.repeat(64)),{status:'Unverified'});

 // Review: not the preparer, not the signatory, and a Manager when a Partner signs.
 await assert.rejects(()=>upload('Assistant',L,new Uint8Array(5)),/after the review/);
 await step('Assistant','submit',L,{reviewer_id:actors.Manager.staff_id});
 assert.ok((await tx`select 1 from erp_private.notifications where recipient_id=${actors.Manager.staff_id} and message like ${'%'+one.reference+'%'}`).length);
 await assert.rejects(()=>step('Partner','review',L,{decision:'Approve'}),/cannot be the person who prepared or signs/);
 // A Supervisor who is not on the project cannot open the letter; on the project they see it, but a letter a Partner signs needs a Manager or Partner.
 assert.match((await step('Supervisor','review',L,{decision:'Approve'})).letter_refused,/not available/);assert.equal((await row(L)).status,'In review');
 await tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) values(${P},${actors.Supervisor.staff_id},${F},'SUPERVISOR')`;
 await assert.rejects(()=>step('Supervisor','review',L,{decision:'Approve'}),/Manager or Partner reviews/);await assert.rejects(()=>step('Assistant','review',L,{decision:'Approve'}),/cannot be the person/);
 await step('Manager','review',L,{decision:'Return',note:'Add the period.'});assert.equal((await row(L)).status,'Draft');
 await step('Assistant','save',L,{...base(),body:'Please send the January records by Friday.'});await step('Assistant','submit',L);await step('Manager','review',L,{decision:'Approve'});
 await assert.rejects(()=>step('Assistant','save',L,base()),/Return the letter to draft/);

 // The signed PDF is required, checked, stored and hashed.
 await assert.rejects(()=>step('Partner','issue',L,{confirm:true,same_text:true}),/Upload the final signed PDF/);
 const signed=await pdf('Signed by the Partner');await assert.rejects(()=>upload('Assistant',L,signed,{check_qr:null}),/by scanning it/);await assert.rejects(()=>upload('Assistant',L,new TextEncoder().encode('not a pdf'),{}),/matching its file extension/);
 assert.equal((await upload('Other',L,signed)).letter_refused!==undefined,true);
 const up=await upload('Assistant',L,signed);assert.equal(up.sha256,await sha(signed));
 await assert.rejects(()=>step('Assistant','issue',L,{confirm:true,same_text:true}),/not authorised to issue/);
 const key=(await tx`select object_key from erp_private.letter_files where letter_id=${L}`)[0].object_key,good=files.get(key);files.set(key,await pdf('Swapped'));
 await assert.rejects(()=>step('Partner','issue',L,{confirm:true,same_text:true}),/not the file that was uploaded/);files.set(key,good);
 await step('Partner','issue',L,{confirm:true,same_text:true});
 let r=await row(L);assert.equal(r.status,'Issued');assert.equal(r.issued_sha256,await sha(signed));assert.equal(new Date(r.retention_until).getUTCFullYear(),Number(year)+7);
 await assert.rejects(()=>tx`update erp_private.letters set subject='Tampered' where letter_id=${L}`,/issued and is locked/);await assert.rejects(()=>upload('Manager',L,signed),/has been issued/);
 await assert.rejects(()=>tx`update erp_private.letter_files set sha256=${'0'.repeat(64)} where letter_id=${L}`);await assert.rejects(()=>tx`delete from erp_private.letters where letter_id=${L}`);

 // Public page: the approved minimum, never the recipient or the subject; an altered PDF is found out.
 pub=await verify(L,await sha(signed));assert.equal(pub.status,'Issued');assert.equal(pub.file,'Match');assert.equal(pub.signatory,'Fictional Partner');assert.equal(pub.designation,'Engagement Partner');assert.equal(pub.recipient_category,'Client');assert.equal(pub.issued_on,today);
 assert.ok(!/Fictional Letter Client|Confidential subject/.test(JSON.stringify(pub)));assert.deepEqual(Object.keys(pub).sort(),['designation','file','firm','issued_on','recipient_category','reference','signatory','status','version']);
 assert.equal((await verify(L,await sha(await pdf('Altered')))).file,'Integrity mismatch');
 assert.equal((await tx`select count(*)::int n from erp_private.letter_checks where letter_id=${L} and result='Integrity mismatch'`)[0].n,1);

 // The issued letter survives later changes to the firm, client and signatory.
 await tx`update erp_private.firms set legal_name='Renamed Firm',physical_address='Elsewhere' where firm_id=${F}`;await tx`update erp_private.clients set company_name='Renamed Client' where client_id=${C}`;await tx`update erp_private.staff_members set full_name='Renamed Partner' where staff_id=${actors.Partner.staff_id}`;
 const got=await call('Manager','file',{letter_id:L});assert.equal(got.sha256,await sha(signed));assert.equal(await sha(Uint8Array.from(atob(got.base64),c=>c.charCodeAt(0))),got.sha256);
 pub=await verify(L);assert.equal(pub.firm,'Fictional Letter Firm');assert.equal(pub.signatory,'Fictional Partner');assert.equal((await row(L)).recipient_name,'Fictional Letter Client');

 // Sent letters are closed to Assistants unless the channel is granted; sending needs permission and correct details.
 await denied('Assistant',L);
 const send=(who,p)=>call(who,'dispatch',{letter_id:L,request_id:id(),channel:'Email',destination:'client@example.com',sent_on:today,override_reason:'The client confirmed this address by phone.',...p});
 await assert.rejects(()=>send('Manager',{}),/not authorised to send letters by this channel/);
 const grant=(who,permission,p={})=>call('Partner','permission_add',{staff_id:actors[who].staff_id,firm_id:F,permission,reason:'Fictional reason',...p});
 await assert.rejects(()=>call('Manager','permission_add',{staff_id:actors.Manager.staff_id,firm_id:F,permission:'Send by email',reason:'Fictional reason'}),/Partner manages/);await assert.rejects(()=>grant('Assistant','Issue routine letters'),/cannot issue/);
 await grant('Manager','Send by email');await assert.rejects(()=>send('Manager',{override_reason:''}),/not the email address/);
 const sent=await send('Manager',{});assert.ok(sent.dispatch_id);await assert.rejects(()=>send('Manager',{override_reason:''}),/already sent/);
 await denied('Assistant',L);await grant('Assistant','View letters sent by email');assert.equal((await call('Assistant','open',{letter_id:L})).letter.letter_id,L);
 await assert.rejects(()=>call('Manager','dispatch_status',{letter_id:L,dispatch_id:sent.dispatch_id,revision:'1',status:'Delivered'}),/not evidence of delivery/);
 await call('Manager','dispatch_status',{letter_id:L,dispatch_id:sent.dispatch_id,revision:'1',status:'Failed'});assert.equal((await call('Manager','list',{view:'failed'})).total,1);await denied('Assistant',L);

 // WhatsApp: an opt-in names one firm; an opt-out to one firm stops all.
 const wa=(who='Partner')=>send(who,{channel:'WhatsApp',destination:'+254 700 000 001',no_long_numbers:true});await assert.rejects(()=>wa(),/no current WhatsApp opt-in/);
 const consent=(kind,firm)=>call('Manager','consent',{phone:'+254 700 000 001',kind,firm_id:firm,method:'Signed form',given_on:today,evidence:'Form 12'});
 await consent('Opt-in',F2);await assert.rejects(()=>wa(),/no current WhatsApp opt-in/);await consent('Opt-in',F);await wa();
 await as('Outside',a=>lettersAction(tx,a,{action:'correspondence_consent',phone:'254700000001',kind:'Opt-out',method:'Phone call',given_on:today,evidence:'Call note'},{storage,site:SITE}));await assert.rejects(()=>wa(),/no current WhatsApp opt-in/);

 // Certificate: prepared at issue from what was true then; exported for a named person to sign.
 const cert={letter_id:L,fault:'None known'};await assert.rejects(()=>call('Partner','certificate',cert),/names the person responsible/);await assert.rejects(()=>call('Manager','settings_save',{certificate_signatory_id:actors.Manager.staff_id,revision:'1'}),/changed|available/);
 await call('Partner','settings_save',{certificate_signatory_id:actors.Manager.staff_id,revision:'1'});await assert.rejects(()=>call('Manager2','certificate',cert),/named certificate signatory exports/);
 const c=await call('Manager','certificate',cert);assert.equal((await PDFLib.PDFDocument.load(c.base64)).getPageCount()>0,true);
 const kept=(await row(L)).certificate;assert.equal(kept.record.sha256,await sha(signed));assert.equal(kept.firm_name,'Fictional Letter Firm');assert.equal(kept.production.length,4);assert.ok(kept.production.every(x=>x.by&&x.at));assert.equal(kept.system.upload_device,'Fictional browser');

 // Replacement: same reference, next version; the first stays readable and shows as superseded only when the second is issued.
 const v2=await call('Manager','save',{...base(),replaces_id:L,body:'Corrected text.'});assert.equal(v2.reference,one.reference);assert.equal((await row(v2.letter_id)).version,2);await assert.rejects(()=>call('Manager','save',{...base(),replaces_id:L}),/already being prepared/);
 assert.equal((await verify(L)).status,'Issued');
 await step('Manager','submit',v2.letter_id);await assert.rejects(()=>step('Manager','review',v2.letter_id,{decision:'Approve'}),/cannot be the person/);await step('Manager2','review',v2.letter_id,{decision:'Approve'});
 await upload('Manager',v2.letter_id,await pdf('Version 2'));await assert.rejects(()=>step('Manager','issue',v2.letter_id,{confirm:true,same_text:true}),/letter you prepared/);await step('Manager2','issue',v2.letter_id,{confirm:true,same_text:true});
 assert.equal((await verify(L)).status,'Superseded');assert.equal((await verify(v2.letter_id)).version,2);assert.equal((await call('Manager','file',{letter_id:L})).sha256,await sha(signed),'the original is retained');
 await assert.rejects(()=>send('Partner',{}),/current can be sent/);

 // Withdrawal.
 await assert.rejects(()=>step('Manager','withdraw',v2.letter_id,{reason:'Wrong figures given.'}),/Partner withdraws/);await step('Manager2','withdraw',v2.letter_id,{reason:'Wrong figures given.'});
 assert.equal((await verify(v2.letter_id)).status,'Revoked');assert.ok((await call('Partner','file',{letter_id:v2.letter_id})).sha256);

 // Sensitive letters: a Partner issues, or a Manager a Partner has allowed; less is shown publicly. A Partner alone needs a reason, on record.
 const s1=(await call('Partner','save',{...base(),confidentiality:'Sensitive'})).letter_id;
 await assert.rejects(()=>step('Partner','waive_review',s1,{reason:'short'}),/at least 10/);await assert.rejects(()=>step('Manager','waive_review',s1,{reason:'No other person is available.'}),/Only a Partner may proceed/);
 await step('Partner','waive_review',s1,{reason:'No Manager is available today.'});await upload('Partner',s1,await pdf('Sensitive'));await assert.rejects(()=>step('Manager','issue',s1,{confirm:true,same_text:true}),/sensitive or legal/);await step('Partner','issue',s1,{confirm:true,same_text:true});
 pub=await verify(s1);assert.deepEqual(Object.keys(pub).sort(),['firm','issued_on','reference','status','version']);
 assert.equal((await call('Manager','list')).rows.find(x=>x.letter_id===s1).self_reviewed,true,'the register shows that no second person reviewed it');
 assert.equal((await tx`select count(*)::int n from erp_private.audit_events where action='LETTER_SELF_REVIEW' and record_key=${s1}`)[0].n,1);
 await assert.rejects(()=>step('Manager','hold',s1,{hold:'on',reason:'Court case'}),/Partner sets or lifts/);await step('Partner','hold',s1,{hold:'on',reason:'Court case'});assert.equal((await row(s1)).legal_hold,true);

 // A cancelled reference is not used again.
 await step('Manager','cancel',a1.letter_id,{reason:'Not needed any more.'});await assert.rejects(()=>step('Manager','submit',a1.letter_id),/Only a draft/);
 assert.equal((await verify(a1.letter_id)).status,'Cancelled','a cancelled registration was never issued');assert.equal((await call('Manager','save',{...base(),request_id:id()})).reference.slice(-5),'00005');

 // Directory: per firm, with basis and notice; duplicates are pointed out; another client's name is not revealed.
 const saved={firm_id:F,category:'Bank',organisation:'Saved Bank Ltd',email:'desk@example.com',phone:'+254 711 000 000',client_id:D,source:'Bank letterhead',reuse_purpose:'Bank confirmation requests',lawful_basis:'Legitimate interests',notice_given:'Notice sent by email',notice_on:today,verified_on:today};
 await assert.rejects(()=>call('Assistant','contact_save',saved));await assert.rejects(()=>call('Manager','contact_save',{...saved,lawful_basis:''}),/valid option/);
 const contact=(await call('Manager','contact_save',saved)).directory_id;await assert.rejects(()=>call('Manager','contact_save',saved),/already saved/);
 const list=await call('Assistant','contacts',{firm_id:F});assert.equal(list.contacts[0].organisation,'Saved Bank Ltd');assert.equal(list.contacts[0].client_id,null);assert.equal(String(list.contacts[0].next_check_on).slice(0,4),String(Number(year)+1));
 assert.equal((await call('Manager','contacts',{firm_id:F2})).contacts.length,0,'a directory belongs to one firm');
 const viaDirectory=await call('Assistant','save',{...base(),recipient_kind:'Third party for a client',directory_id:contact});assert.equal((await row(viaDirectory.letter_id)).recipient_name,'Saved Bank Ltd');
 await tx`update erp_private.letter_directory set organisation='Renamed Bank' where directory_id=${contact}`;assert.equal((await row(viaDirectory.letter_id)).recipient_name,'Saved Bank Ltd','the letter keeps the recipient it was written to');
 const keep=await call('Manager','save',{...bank,request_id:id(),recipient_name:'Kept Regulator',recipient_email:'reg@example.com',recipient_category:'Government or regulator',keep_contact:'save',reuse_purpose:'Annual filings',lawful_basis:'Legal obligation',notice_given:'Published notice',notice_on:today});assert.ok((await row(keep.letter_id)).directory_id);
 const oneOff=(await tx`select count(*)::int n from erp_private.letter_directory where organisation='Fictional Bank Ltd'`)[0].n;assert.equal(oneOff,0,'using a contact once does not save it');

 // Follow-up and the client's activity.
 const act=await as('Manager',()=>readClientActivityPage(tx,{client:C,page:0,communications:true,kyc:false,external:true}));assert.ok(act.rows.some(x=>x.kind==='Letter'));
 const counts=(await call('Partner','list')).counts;assert.equal(counts.drafts>0,true);
 // Every list opens the number on its button. Order and page size are optional, so a page opened earlier still gets its 25 newest.
 const {WORK_VIEWS,WORK_SORTS}=await import(v12+'work-list-rules.mjs'),plain=await call('Partner','list');assert.deepEqual([plain.page_size,plain.view,plain.sort],[25,'all','newest']);
 for(const who of ['Partner','Manager'])for(const view of WORK_VIEWS.letters){const r=await call(who,'list',{view,size:100});assert.equal(r.total,r.counts[view],who+' '+view);}
 for(const sort of WORK_SORTS.letters)assert.equal((await call('Partner','list',{sort,size:100})).rows.length,plain.total,sort);
 const order=async sort=>(await call('Partner','list',{sort,size:100})).rows,who=(await order('client')).map(r=>r.recipient_name.toLowerCase()),dates=(await order('oldest')).map(r=>String(r.letter_date));assert.deepEqual(who,[...who].sort());assert.deepEqual(dates,[...dates].sort());
 const due=(await order('due')).map(r=>r.response_on||!r.followup_date?'9':String(r.followup_date));assert.deepEqual(due,[...due].sort());
 await assert.rejects(()=>call('Partner','list',{sort:'x'}),/valid option/);await assert.rejects(()=>call('Partner','list',{size:7}),/valid option/);assert.equal(Number.isInteger(counts.overdue),true);

 {
 // Prepared in Word: the reviewer reads the draft PDF, and the review belongs to that file.
 const put=(who,part,v,bytes,name='file.pdf')=>{const f=new FormData();f.set('part',part);for(const [k,x] of Object.entries(v))if(x!==null&&x!==undefined)f.set(k,x);if(bytes)f.set('file',new File([bytes],name));return as(who,a=>uploadLetterFile(tx,a,f,storage,'Fictional browser',[]));};
 const word=(await call('Assistant','save',{...base(),body:''})).letter_id,draft=async(who,b)=>put(who,'draft',{letter_id:word,revision:await rev(word)},b);
 await assert.rejects(()=>step('Assistant','submit',word),/Upload the draft PDF, or type the letter text/);
 assert.match((await draft('Other',await pdf('Draft'))).letter_refused,/not available/);assert.match((await draft('Outside',await pdf('Draft'))).letter_refused,/not available/);await assert.rejects(async()=>draft('Intern',await pdf('Draft')),/not part of your role/);
 await assert.rejects(()=>draft('Assistant',new TextEncoder().encode('not a pdf')),/PDF|file/);await draft('Assistant',await pdf('Draft one'));
 const firstDraft=(await row(word)).draft_file_id;assert.match((await call('Assistant','file',{letter_id:word,which:'draft'})).file_name,/draft_for_review/);
 await step('Assistant','submit',word);await assert.rejects(async()=>draft('Assistant',await pdf('Changed')),/Return the letter to draft/);
 await assert.rejects(()=>step('Manager','review',word,{decision:'Approve'}),/Open the draft PDF/);await step('Manager','review',word,{decision:'Approve',read_draft:'on'});
 await assert.rejects(()=>as('Manager',()=>tx`update erp_private.letters set draft_file_id=null where letter_id=${word}`),/Return the letter to draft/);
 await step('Assistant','return',word);assert.equal((await row(word)).reviewed_by,null,'an amended letter needs a new review');const draftTwo=await pdf('Draft two');await draft('Assistant',draftTwo);assert.notEqual((await row(word)).draft_file_id,firstDraft);
 await step('Assistant','submit',word);await step('Manager','review',word,{decision:'Approve',read_draft:'on'});
 await upload('Assistant',word,await pdf('Final',d=>d.addPage()));await assert.rejects(()=>step('Partner','issue',word,{confirm:true}),/same text/);
 await assert.rejects(()=>step('Partner','issue',word,{confirm:true,same_text:true}),/reviewed draft has 1 page\(s\) and the signed PDF has 2/);
 await step('Partner','issue',word,{confirm:true,same_text:true,page_note:'The stamped annex was added.'});assert.equal((await row(word)).issued_details.reviewed.draft_sha256,await sha(draftTwo));

 // Delivered outside Nexus, with the proof attached to that sending.
 const hand={letter_id:word,channel:'Hand delivery',destination:'Fictional reception',sent_on:today,sent_time:'14:30',evidence:'Received by the front desk'};
 await assert.rejects(()=>call('Manager','dispatch',{...hand,request_id:id(),sent_time:'25:00'}),/hours and minutes/);
 const before=(await call('Manager','list')).counts.proof,byHand=(await call('Manager','dispatch',{...hand,request_id:id()})).dispatch_id,note=await pdf('Stamped copy'),proof=(who,b=note,name='stamped.pdf')=>put(who,'proof',{letter_id:word,dispatch_id:byHand,note:'Stamped copy'},b,name);
 const sending=(await call('Manager','open',{letter_id:word})).dispatches[0];assert.equal(sending.proof_missing,true);assert.equal(String(sending.sent_time).slice(0,5),'14:30');assert.equal((await call('Manager','list')).counts.proof,before+1);
 assert.ok((await call('Manager','list',{view:'proof'})).rows.some(x=>x.letter_id===word));
 const mark=async()=>call('Manager','dispatch_status',{letter_id:word,dispatch_id:byHand,revision:String((await call('Manager','open',{letter_id:word})).dispatches[0].revision),status:'Delivered',evidence:'Stamped copy'});
 await assert.rejects(mark,/Attach the proof first/);assert.match((await proof('Outside')).letter_refused,/not available/);assert.match((await proof('Other')).letter_refused,/not available/);await assert.rejects(()=>proof('Manager',new TextEncoder().encode('MZ run me'),'x.exe'));
 const kept1=await proof('Manager'),kept2=await proof('Manager');assert.equal(kept2.file_id,kept1.file_id,'the same file is stored once');assert.equal(kept2.repeated,true);await mark();
 const got=await call('Manager','proof',{letter_id:word,file_id:kept1.file_id});assert.equal(got.base64,Buffer.from(note).toString('base64'));assert.match((await call('Outside','proof',{letter_id:word,file_id:kept1.file_id})).letter_refused,/not available/);
 await assert.rejects(()=>call('Manager','proof',{letter_id:s1,file_id:kept1.file_id}),/not available/,'a file is opened only through its own letter');await assert.rejects(()=>as('Manager',()=>tx`update erp_private.letter_dispatch_files set note='x'`));
 // An Assistant a Partner allowed to send sees the issued letters they prepared, to record how they went out.
 await grant('Assistant','Send by other channels');assert.ok((await call('Assistant','open',{letter_id:word})).can.send.includes('Hand delivery'));

 // Filters, the exception lists and the download.
 assert.ok((await call('Manager','list',{client_id:C,project_id:P,channel:'Hand delivery',from:today,to:today,confidentiality:'Routine',staff_id:actors.Assistant.staff_id})).rows.some(x=>x.letter_id===word&&x.attachment==='Signed PDF'));
 assert.equal((await call('Manager','list',{client_id:D})).total,0);await assert.rejects(()=>call('Manager','list',{from:later(1),to:today}),/comes before/);
 const risky=await call('Manager','save',{...base(),subject:'=HYPERLINK("http://x")'});const csv=Buffer.from((await call('Manager','export',{query:'HYPERLINK'})).base64,'base64').toString();assert.equal(csv.trim().split('\r\n').length,2);assert.ok(csv.includes('"\'=HYPERLINK(""http://x"")"'));
 await assert.rejects(()=>call('Supervisor','export'),/Manager or Partner downloads/);assert.equal((await call('Outside','export')).base64.length<(await call('Manager','export')).base64.length,true);
 // A registration that stands still, and a sending without proof, remind the person once.
 const portal=(await call('Manager','dispatch',{...hand,channel:'Regulatory portal',destination:'Fictional portal',evidence:'Submission 12',request_id:id()})).dispatch_id;
 for(let k=0;k<2;k++)await tx`select erp_private.letter_watch(${later(8)}::date)`;
 const told=async(who,ref,words)=>(await tx`select count(*)::int n from erp_private.notifications where recipient_id=${actors[who].staff_id} and message like ${'%'+ref+' '+words+'%'}`)[0].n;
 assert.equal(await told('Manager',risky.reference,'was registered a week ago'),1);assert.equal(await told('Manager',(await row(word)).reference,'has no proof of delivery'),1);assert.ok(portal);

 // Letters from before 2027 keep their own reference and take no number.
 const old=()=>({request_id:id(),firm_id:F,recipient_kind:'Client',client_id:C,letter_date:'2025-05-02',original_reference:'FLF/12/2025',subject:'Old confirmation',confidentiality:'Routine',disposition:'Sent',original_kept:'Client file, cabinet 2'}),last=async()=>(await tx`select last_value from erp_private.number_sequences where firm_id=${F} and kind='COR' and year=${Number(year)}`)[0].last_value,numbered=await last();
 const scan=await pdf('Old letter'),h=await put('Manager','history',old(),scan);assert.ok(h.history_id);const twice={...old(),subject:'Old confirmation, second part'};assert.equal((await put('Manager','history',{...twice,original_reference:'FLF/13/2025'})).history_id,(await put('Manager','history',{...twice,original_reference:'FLF/13/2025'})).history_id);
 await assert.rejects(()=>put('Manager','history',old()),/already recorded/);await assert.rejects(()=>put('Manager','history',{...old(),confirm_duplicate:'on'}),/already recorded for this firm/,'the same reference and date is the same letter');await assert.rejects(()=>put('Manager','history',{...old(),original_reference:'FLF/99/2025',subject:'Other'},scan),/already stored/);
 await assert.rejects(()=>put('Manager','history',{...old(),letter_date:'2027-01-01'}),/before 1 January 2027/);await assert.rejects(()=>put('Manager','history',{...old(),subject:'Another',letter_date:'2026-05-02',original_reference:'LTRA/COR/2026/09999'}),/Nexus can still give this number/);
 for(const who of ['Supervisor','Assistant'])await assert.rejects(()=>put(who,'history',{...old(),original_reference:'X1',subject:'Other'}),/Manager or Partner/);await assert.rejects(()=>call('Assistant','history_list'),/Supervisors, Managers/);
 assert.equal((await call('Outside','history_list')).total,0);assert.equal((await call('Manager','history_list',{query:'flf/12'})).total,1);assert.equal((await call('Manager','history_file',{history_id:h.history_id})).base64,Buffer.from(scan).toString('base64'));await assert.rejects(()=>call('Outside','history_file',{history_id:h.history_id}),/not available/);
 assert.equal((await call('Manager','list',{query:'Old confirmation'})).earlier,2);await call('Manager','history_remove',{history_id:h.history_id,revision:'1',reason:'Recorded twice by mistake.'});assert.ok((await put('Manager','history',old(),scan)).history_id);assert.equal(await last(),numbered);
 }
});
