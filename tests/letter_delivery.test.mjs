// Letters, phases 6 to 9: sending from Nexus, restricted links, WhatsApp rules, digital signatures, reminders and monitoring.
// Providers are played by a fake fetch: no test here contacts anyone.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';import {JSDOM} from 'jsdom';
const require=createRequire(import.meta.url),root=path.resolve(import.meta.dirname,'..');
const {PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const PDFLib=require(path.join(root,'supabase/functions/staff-workspace-v6/node_modules/pdf-lib'));
const v12='../supabase/functions/staff-workspace-v12/';
const {setPdfLib}=await import(v12+'suite-actions.ts');
const {lettersAction,uploadLetterFile,verifyLetter,deliverLetter,openLetterLink}=await import(v12+'letters-actions.ts');
const {communicationFollowupAction}=await import(v12+'communication-followup-actions.ts');
const {socialStore}=await import(v12+'social-webhook.mjs');
const {sealClientPassword}=await import(v12+'credential-vault-crypto.mjs');
const {checkFinalPdf}=await import(v12+'pdf-safety.mjs');
const D=await import(v12+'letter-delivery.mjs');
const id=()=>crypto.randomUUID(),SITE='https://nexus.example.com';
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
const later=n=>new Date(Date.parse(today+'T00:00:00Z')+n*864e5).toISOString().slice(0,10);
const sha=async b=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(x=>x.toString(16).padStart(2,'0')).join('');
async function pdf(textLine='Signed letter'){const d=await PDFLib.PDFDocument.create();d.addPage([300,300]).drawText(textLine);return new Uint8Array(await d.save());}
const answer=(status,body)=>({ok:status<300,status,json:async()=>body});
const MAIL={from:'x@firm.example',accountId:'a'.repeat(32),token:'fictional'};

test('a full account, ID or PIN number is noticed; dates, amounts and phone numbers are not',()=>{
 for(const x of ['Account 1234567890','card 4111 1111 1111 1111','PIN A123456789Z','ID 12345678'])assert.equal(D.longNumbers(x),true,x);
 for(const x of ['Paid on 28/12/2026 and 2026-12-28','KES 12,345,678.00','Call 0712 345 678','+254 712 345 678','Tel: 020 123 4567','Year 2026',null])assert.equal(D.longNumbers(x),false,String(x));
 assert.equal(D.waRecipient('0712 345 678'),'254712345678');assert.equal(D.waRecipient('KE.1349abc'),'KE.1349abc');assert.equal(D.waValid('12'),false);
 for(const x of ['STOP','stop.',' Unsubscribe ','Acha!'])assert.equal(D.isStop(x),true,x);for(const x of ['Please stop by the office','stop the payment',''])assert.equal(D.isStop(x),false,x);
 const seen=new Set();for(let i=0;i<200;i++){const k=D.newLink();assert.match(k.token,/^[0-9a-f]{48}$/);assert.match(k.code,/^\d{8}$/);seen.add(k.token);}assert.equal(seen.size,200);
});

test('email: only a clear answer counts as sent, and silence is uncertain',async()=>{
 const j={destination:'c@example.com',email_from:'letters@firm.example',email_reply_to:'office@firm.example',recipient:'Client',firm_name:'Firm A',reference:'FA/COR/2026/00001',as_link:false};
 const run=(fetcher,config=MAIL)=>D.sendLetterEmail(config,j,'',{base64:'eA==',name:'l.pdf'},fetcher);let sent;
 assert.deepEqual(await run(async(u,o)=>{sent=JSON.parse(o.body);return answer(200,{success:true,result:{message_id:'m1',delivered:['c@example.com']}});}),{status:'Sent',provider_id:'m1'});
 assert.equal(sent.from,'letters@firm.example');assert.equal(sent.reply_to,'office@firm.example');assert.equal(sent.attachments[0].type,'application/pdf');assert.ok(!/subject line/i.test(sent.text));
 assert.equal((await run(async()=>answer(200,{success:true,result:{message_id:'m2',queued:['c@example.com']}}))).status,'Accepted');
 assert.equal((await run(async()=>answer(200,{success:true,result:{permanent_bounces:['c@example.com']}}))).status,'Failed');
 assert.equal((await run(async()=>answer(200,{success:true,result:{}}))).status,'Unknown');
 assert.equal((await run(async()=>{throw Error('timeout');})).status,'Unknown');assert.equal((await run(async()=>answer(500,{}))).status,'Unknown');
 for(const [s,c] of [[429,10004],[403,10204],[403,10208],[400,10202]]){const r=await run(async()=>answer(s,{success:false,errors:[{code:c}]}));assert.equal(r.status,'Failed');assert.match(r.problem,/Nothing was sent/);}
 assert.equal((await run(async()=>assert.fail('not called'),null)).status,'Failed');
});

test('WhatsApp: a free message only inside the 24 hours, otherwise the approved template with every value filled',()=>{
 const j={destination:'254700000001',recipient:'Client',firm_name:'Firm A',reference:'FA/COR/2026/00001',help_phone:'+254 20 1',document_template:'letter_doc',link_template:'letter_link',template_language:'en',expires_at:'2027-01-05T09:00:00Z'};
 const doc=D.whatsappMessage(j,'','media1','l.pdf');assert.equal(doc.type,'template');assert.equal(doc.template.name,'letter_doc');assert.equal(doc.template.components[0].parameters[0].document.id,'media1');assert.equal(doc.template.components[1].parameters.length,(D.TEMPLATES.document.match(/\{\{\d\}\}/g)||[]).length);
 const link=D.whatsappMessage({...j,as_link:true},'https://x.example/letter#t');assert.equal(link.template.name,'letter_link');assert.equal(link.template.components[0].parameters.length,(D.TEMPLATES.link.match(/\{\{\d\}\}/g)||[]).length);
 const open=D.whatsappMessage({...j,window_open:true},'','media1','l.pdf');assert.equal(open.type,'document');assert.ok(!/\{\{/.test(open.document.caption));assert.match(open.document.caption,/\+254 20 1/);assert.match(open.document.caption,/STOP/);
 assert.equal(D.whatsappMessage({...j,destination:'KE.1349abc'},'','m','l.pdf').recipient,'KE.1349abc');
});

test('a digital signature must cover the whole file',async()=>{
 const make=async(extra='')=>{const d=await PDFLib.PDFDocument.create();d.addPage();const {PDFName,PDFHexString}=PDFLib,pad=n=>PDFLib.PDFNumber.of(n);
  const sig=(b,c,e)=>d.context.obj({Type:'Sig',Filter:'Adobe.PPKLite',Contents:PDFHexString.of('00ff'),ByteRange:[pad(0),pad(b),pad(c),pad(e)]});
  const ref=d.context.register(sig(100000,100010,100000));let bytes=await d.save({useObjectStreams:false});const n=bytes.length;
  d.context.assign(ref,sig(100,110,100000+0));bytes=await d.save({useObjectStreams:false});for(let k=0;k<3;k++){d.context.assign(ref,sig(100,110,bytes.length-110));bytes=await d.save({useObjectStreams:false});}
  return new Uint8Array([...bytes,...new TextEncoder().encode(extra)]);};
 assert.deepEqual(await checkFinalPdf(await make(),PDFLib),{pages:1,signatures:1,covers_all:true});
 assert.deepEqual(await checkFinalPdf(await make('\n% added later'),PDFLib),{pages:1,signatures:1,covers_all:false});
});

test('sending letters from Nexus, restricted links, reminders and monitoring',async t=>{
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


 const LINK=async(token,code,extra={})=>openLetterLink(tx,{token,code,...extra},'c'.repeat(64),storage);
 // A server step runs with no signed-in person, as in index.ts.
 let calls=[],reply=async()=>answer(200,{success:true,result:{message_id:'mail-'+calls.length,delivered:[calls.at(-1).body.to[0]]}});
 const VAULT='ab'.repeat(32),env=n=>({PCL_CLIENT_VAULT_KEY_V1:VAULT})[n];
 const fetcher=async(url,o)=>{calls.push({url,body:typeof o.body==='string'?JSON.parse(o.body):o.body,auth:o.headers.Authorization});return reply(url);};
 const deliver=(out,o={})=>deliverLetter(tx,out,{storage,mail:MAIL,env,fetcher,...o});
 const issued=async(p={},file='Signed')=>{const l=(await call('Assistant','save',{...base(),recipient_email:'client@example.com',recipient_phone:'0700 000 001',...p})).letter_id;await step('Assistant','submit',l);await step('Manager','review',l,{decision:'Approve'});await upload('Assistant',l,await pdf(file));await step('Partner','issue',l,{confirm:true,same_text:true});return l;};
 const send=(who,l,p={})=>call(who,'dispatch',{letter_id:l,request_id:id(),channel:'Email',sent_with:'Nexus',format:'Attachment',destination:'client@example.com',...p});
 const last=async l=>(await tx`select * from erp_private.letter_dispatches where letter_id=${l} order by created_at desc,dispatch_id limit 1`)[0];
 const L=await issued();

 // Off until a Partner switches it on, with a complete set-up.
 await assert.rejects(()=>send('Partner',L),/switched off for this firm/);
 await assert.rejects(()=>call('Manager','channels'),/Partner manages/);await assert.rejects(()=>call('Manager','channel_save',{firm_id:F}),/Partner manages/);
 await assert.rejects(()=>as('Manager',a=>tx`insert into erp_private.letter_channels(firm_id,updated_by) values(${F},${a.staff_id})`),/Only a Partner|row-level security/);
 await assert.rejects(()=>call('Partner','channel_save',{firm_id:F,email_on:'on'}),/sending address and the reply/);
 const channel={firm_id:F,email_on:'on',email_from:'letters@firm.example',email_reply_to:'office@firm.example'};await call('Partner','channel_save',channel);
 await assert.rejects(()=>send('Manager',L),/not authorised to send/);
 const grant=(who,permission)=>call('Partner','permission_add',{staff_id:actors[who].staff_id,firm_id:F,permission,reason:'Fictional reason'});await grant('Manager','Send by email');await grant('Manager','Send by WhatsApp');

 // Email: saved first, sent once, and the exact issued file.
 await assert.rejects(()=>send('Manager',L,{destination:'other@example.com'}),/not the email address/);
 const rid=id(),q=await send('Manager',L,{request_id:rid});assert.equal(q.status,'Queued');assert.equal(calls.length,0,'nothing goes out before the entry is saved');
 const done=await deliver(q);assert.equal(done.status,'Sent');assert.equal(calls.length,1);assert.equal(await sha(Uint8Array.from(atob(calls[0].body.attachments[0].content),c=>c.charCodeAt(0))),(await row(L)).issued_sha256);
 assert.equal((await last(L)).provider_id,'mail-1');assert.ok(!JSON.stringify(calls[0].body).includes('Confidential subject'),'the subject line stays out of the message');
 await deliver(q);await deliver(await send('Manager',L,{request_id:rid}));assert.equal(calls.length,1,'a repeated request does not send again');
 await assert.rejects(()=>send('Manager',L),/already sent/);
 await assert.rejects(()=>as('Manager',()=>tx`select erp_private.letter_send_result(${q.dispatch_id}::uuid,'Sent',null,null)`),/permission denied/);
 await assert.rejects(()=>as('Manager',()=>tx`update erp_private.letter_dispatches set provider_id='forged' where dispatch_id=${q.dispatch_id}`),/Only the delivery status/);

 // A refusal is Failed and may be tried again; silence is Unknown and needs a reason. Neither ever shows as delivered.
 const M=await issued();reply=async()=>answer(400,{success:false,errors:[{code:10202}]});
 assert.equal((await deliver(await send('Manager',M))).status,'Failed');assert.equal((await last(M)).status,'Failed');
 assert.ok((await tx`select 1 from erp_private.notifications where recipient_id=${actors.Manager.staff_id} and message like '%was not sent%'`).length);
 reply=async()=>{throw Error('no answer');};assert.equal((await deliver(await send('Manager',M))).status,'Unknown');await assert.rejects(()=>send('Manager',M),/no certain result/);
 assert.equal((await call('Manager','list',{view:'failed'})).total,1);
 const n=calls.length;assert.equal((await deliver(await send('Manager',M,{override_reason:'The client says nothing arrived.'}),{off:true})).status,'Failed','the test system never sends');assert.equal(calls.length,n);
 const key=(await tx`select object_key from erp_private.letter_files where letter_id=${M}`)[0].object_key,good=files.get(key);files.set(key,await pdf('Swapped'));
 assert.match((await deliver(await send('Manager',M,{override_reason:'The client says nothing arrived.'}))).problem,/no longer matches/);files.set(key,good);assert.equal(calls.length,n);
 // The server stopped half way: uncertain, and never tried again by itself.
 const halted=await send('Manager',M,{override_reason:'The client says nothing arrived.'});await tx`select erp_private.letter_send_claim(${halted.dispatch_id}::uuid)`;await db.exec("alter table erp_private.letter_dispatches disable trigger user");await tx`update erp_private.letter_dispatches set created_at=now()-interval '20 minutes' where dispatch_id=${halted.dispatch_id}`;await db.exec("alter table erp_private.letter_dispatches enable trigger user");
 await tx`select erp_private.letter_send_sweep()`;assert.equal((await tx`select status from erp_private.letter_dispatches where dispatch_id=${halted.dispatch_id}`)[0].status,'Unknown');assert.equal((await deliver(halted)).status,'Queued');assert.equal(calls.length,n);

 // Sensitive letters go as a restricted link: link and code apart, neither one stored.
 const S=(await call('Partner','save',{...base(),confidentiality:'Sensitive',recipient_email:'client@example.com'})).letter_id;await step('Partner','submit',S);await step('Manager','review',S,{decision:'Approve'});await upload('Partner',S,await pdf('Sensitive'));await step('Partner','issue',S,{confirm:true,same_text:true});
 await assert.rejects(()=>send('Partner',S),/restricted link, not as an attachment/);
 reply=async()=>answer(200,{success:true,result:{message_id:'mail-s',delivered:['client@example.com']}});
 const link=await deliver(await send('Partner',S,{format:'Link',link_days:7}));assert.match(link.access_code,/^\d{8}$/);assert.equal(link.send_url,undefined,'the link goes to the recipient, not to the screen');
 const mail=calls.at(-1).body,token=mail.text.match(/letter#([0-9a-f]{48})/)[1];assert.equal(mail.attachments,undefined);assert.ok(!mail.text.includes(link.access_code),'the code is never in the message');
 const kept=JSON.stringify([await tx`select * from erp_private.letter_links`,await tx`select * from erp_private.letter_dispatches`,await tx`select * from erp_private.audit_events where record_key=${S}`]);assert.ok(!kept.includes(token)&&!kept.includes(link.access_code));
 await assert.rejects(()=>as('Partner',()=>tx`select token_hash from erp_private.letter_links`),/permission denied/);
 assert.deepEqual(await LINK(token,'00000000'===link.access_code?'11111111':'00000000'),{state:'Wrong code'});assert.deepEqual(await LINK('f'.repeat(48),link.access_code),{state:'Unavailable'});assert.deepEqual(await LINK('x',link.access_code),{state:'Unavailable'});
 assert.equal((await last(S)).status,'Sent','a wrong code is not a delivery');
 const got=await LINK(token,link.access_code);assert.equal(await sha(Uint8Array.from(atob(got.base64),c=>c.charCodeAt(0))),(await row(S)).issued_sha256);assert.ok(!('link_id' in got)&&!('object_key' in got));
 assert.equal((await last(S)).status,'Read');assert.match((await last(S)).evidence,/restricted link with the access code/);
 assert.equal((await LINK(token,link.access_code,{acknowledge:true})).acknowledged,true);assert.equal((await last(S)).status,'Acknowledged');await LINK(token,link.access_code);assert.equal((await last(S)).status,'Acknowledged');
 // Five wrong codes close it, a staff member can end it, and it ends by date.
 const own=await call('Partner','dispatch',{letter_id:S,request_id:id(),channel:'Email',sent_with:'Staff',format:'Link',destination:'client@example.com',link_days:2,override_reason:'The first link was used up.'});assert.equal(own.status,'Awaiting dispatch');const t2=own.link_url.split('#')[1];
 const wrong=own.access_code==='00000000'?'11111111':'00000000';for(let i=0;i<4;i++)assert.equal((await LINK(t2,wrong)).state,'Wrong code');assert.equal((await LINK(t2,wrong)).state,'Unavailable');assert.equal((await LINK(t2,own.access_code)).state,'Unavailable','the right code no longer helps');
 const third=await call('Partner','dispatch',{letter_id:S,request_id:id(),channel:'Client portal',sent_with:'Staff',format:'Link',destination:'Client desk',link_days:2});const t3=third.link_url.split('#')[1];
 const k3=(await call('Partner','open',{letter_id:S})).links.find(k=>!k.closed_at&&k.wrong_codes===0&&!k.opens);await call('Partner','link_close',{letter_id:S,link_id:k3.link_id});assert.equal((await LINK(t3,third.access_code)).state,'Unavailable');
 await step('Partner','withdraw',S,{reason:'Wrong figures given.'});assert.deepEqual(await LINK(token,link.access_code),{state:'Not current'});
 await assert.rejects(()=>call('Partner','dispatch',{letter_id:S,request_id:id(),channel:'Email',sent_with:'Staff',format:'Link',destination:'client@example.com',override_reason:'Trying once more here.'}),/issued and current/);
 await denied('Other',S);const no=await call('Outside','dispatch',{letter_id:L,request_id:id(),channel:'Email',destination:'client@example.com'});assert.match(no.letter_refused,/not available/);assert.match((await call('Outside','link_close',{letter_id:S,link_id:k3.link_id})).letter_refused,/not available/);

 // Other channels need their evidence.
 await assert.rejects(()=>call('Manager','dispatch',{letter_id:L,request_id:id(),channel:'Courier',destination:'Reception',sent_on:today}),/tracking number/);await assert.rejects(()=>call('Manager','dispatch',{letter_id:L,request_id:id(),channel:'Regulatory portal',destination:'KRA',sent_on:today}),/submission or acknowledgement/);
 await call('Manager','dispatch',{letter_id:L,request_id:id(),channel:'Courier',destination:'Reception',sent_on:today,evidence:'Fictional Courier 123'});

 // WhatsApp: the whole checklist first, then opt-in per person and firm.
 const A=id(),EXT='1098765432',sealed=await sealClientPassword(VAULT,F,`META_TOKEN:WhatsApp:${EXT}`,'V1','fictional-meta-token-000000');
 await tx`insert into erp_private.social_accounts(account_id,firm_id,channel,external_id,display_name,is_active,token_nonce,token_ciphertext,token_key_version,token_set_at,token_set_by,created_by) values(${A},${F},'WhatsApp',${EXT},'Fictional line',true,${sealed.nonce},${sealed.ciphertext},'V1',now(),${actors.Partner.staff_id},${actors.Partner.staff_id})`;
 const full={...channel,whatsapp_on:'on',whatsapp_account_id:A,help_phone:'+254 20 000 0000',document_template:'letter_doc',link_template:'letter_link',template_language:'en',templates_approved_on:today,template_purpose:'Tell clients a letter was issued',confirm_texts:'on'};
 const cur=async()=>String((await tx`select revision from erp_private.letter_channels where firm_id=${F}`)[0].revision);
 for(const miss of ['whatsapp_account_id','help_phone','document_template','link_template','template_language','templates_approved_on','template_purpose','confirm_texts'])await assert.rejects(async()=>call('Partner','channel_save',{...full,[miss]:'',revision:await cur()}),/stays off until/,miss);
 const wa=(who,l,p={})=>send(who,l,{channel:'WhatsApp',destination:'0700 000 001',no_long_numbers:true,...p});
 await assert.rejects(()=>wa('Manager',L),/no current WhatsApp opt-in|switched off/);await call('Partner','channel_save',{...full,revision:await cur()});await assert.rejects(()=>wa('Manager',L),/no current WhatsApp opt-in/);
 const consent=(kind,phone='0700 000 001')=>call('Manager','consent',{phone,kind,firm_id:F,method:'Signed form',given_on:today,evidence:'Form 12'});await consent('Opt-in');
 await assert.rejects(()=>wa('Manager',L,{no_long_numbers:false}),/no full account/);const N=await issued({body:'Pay into account 1234567890.'});await assert.rejects(()=>wa('Manager',N),/full account, ID or PIN/);
 reply=async url=>url.endsWith('/media')?answer(200,{id:'media-1'}):answer(200,{messages:[{id:'wamid.LETTER1'}]});
 const w=await deliver(await wa('Manager',L));assert.equal(w.status,'Accepted','accepted by the provider is not delivered');assert.equal(calls.at(-1).body.type,'template');assert.equal(calls.at(-1).body.to,'254700000001');assert.equal(calls.at(-1).auth,'Bearer fictional-meta-token-000000');
 // WhatsApp's receipts move the status forward only; a receipt for another message changes nothing.
 const store=socialStore(tx),receipt=(status,meta_id='wamid.LETTER1')=>store({type:'status',channel:'WhatsApp',meta_id,status,error:null}),state=async()=>(await tx`select status,evidence from erp_private.letter_dispatches where dispatch_id=${w.dispatch_id}`)[0];
 await receipt('Read','wamid.OTHER');assert.equal((await state()).status,'Accepted');await receipt('Delivered');assert.equal((await state()).status,'Delivered');assert.match((await state()).evidence,/WhatsApp receipt/);await receipt('Sent');assert.equal((await state()).status,'Delivered');await receipt('Read');await receipt('Failed');assert.equal((await state()).status,'Read');
 // A person known only by username: the chat is linked to the client, and has its own opt-in.
 await store({type:'message',channel:'WhatsApp',account:EXT,contact:null,user:'KE.1349abc',name:'@client',meta_id:'wamid.IN1',kind:'text',body:'Hello',at:new Date().toISOString()});await tx`update erp_private.social_conversations set client_id=${C} where contact_id='KE.1349abc'`;
 const O=await issued();let seen=await call('Manager','open',{letter_id:O});assert.equal(seen.whatsapp_people.length,1,'a chat shows only to people who may read that inbox');seen=await call('Partner','open',{letter_id:O});assert.deepEqual(seen.whatsapp_people.map(x=>x.opt_in),['Opted in','No opt-in recorded']);assert.deepEqual(seen.nexus_sends,{Email:true,WhatsApp:true});
 await assert.rejects(()=>wa('Partner',O,{destination:'KE.1349abc'}),/no current WhatsApp opt-in/);await consent('Opt-in','KE.1349abc');reply=async url=>url.endsWith('/media')?answer(200,{id:'media-2'}):answer(200,{messages:[{id:'wamid.LETTER2'}]});
 await deliver(await wa('Partner',O,{destination:'KE.1349abc'}));assert.equal(calls.at(-1).body.recipient,'KE.1349abc');assert.equal(calls.at(-1).body.type,'document','inside 24 hours a normal message is allowed');
 // STOP to one firm stops every firm, once.
 const stop={type:'message',channel:'WhatsApp',account:EXT,contact:'254700000001',name:'Client',meta_id:'wamid.STOP',kind:'text',body:'Stop.',at:new Date().toISOString()};await store(stop);await store(stop);
 assert.equal((await tx`select count(*)::int n from erp_private.whatsapp_consents where evidence='Message wamid.STOP'`)[0].n,1);await assert.rejects(()=>wa('Manager',O,{override_reason:'The client asked for it.'}),/no current WhatsApp opt-in/);
 assert.equal((await as('Outside',()=>tx`select erp_private.whatsapp_opt_in_state('254700000001',${F2}::uuid) s`))[0].s,'Opted out');

 // How it was signed is kept. A certificate must really be in the file.
 const U=(await call('Assistant','save',base())).letter_id;await step('Assistant','submit',U);await step('Manager','review',U,{decision:'Approve'});await assert.rejects(async()=>upload('Assistant',U,await pdf(),{signing_method:'Digital certificate',signature_provider:'Fictional CA'}),/holds no digital signature/);
 await upload('Assistant',U,await pdf(),{signing_method:'Signed on paper'});assert.equal((await tx`select checks from erp_private.letter_files where letter_id=${U}`)[0].checks.signing.method,'Signed on paper');

 // Reminders: the preparer first, the signatory after a week, and nothing twice.
 const R=await issued();await tx`update erp_private.letters set followup_date=${today} where letter_id=${R}`;const told=async(who,like)=>(await tx`select count(*)::int n from erp_private.notifications where recipient_id=${actors[who].staff_id} and message like ${like}`)[0].n,ref=(await row(R)).reference;
 await tx`select erp_private.letter_watch(${today}::date)`;await tx`select erp_private.letter_watch(${today}::date)`;assert.equal(await told('Partner',`%${ref} is due for follow-up%`),1);assert.equal(await told('Partner',`%${ref} has had no response%`),0);
 await tx`select erp_private.letter_watch(${later(8)}::date)`;assert.equal(await told('Partner',`%${ref} has had no response%`),1);assert.equal(await told('Partner',`%${ref} was issued but has no sending record%`),1);assert.ok(!(await tx`select message from erp_private.notifications where message like '%Letter %'`).some(x=>/Confidential subject|Fictional Letter Client/.test(x.message)));
 await db.exec("alter table erp_private.letters disable trigger letter_guard");await tx`update erp_private.letters set followup_date=${later(-3)},issued_at=now()-interval '5 days' where letter_id=${R}`;await db.exec("alter table erp_private.letters enable trigger letter_guard");
 const mine=who=>as(who,a=>communicationFollowupAction(tx,a,{action:'communication_followup_list'},async()=>null,async()=>true));assert.equal(await told('Assistant',`%${ref} is due%`)+await told('Assistant',`%${ref} was issued%`),0,'an Assistant is not reminded of a letter they cannot open');
 assert.equal((await mine('Assistant')).items.length,0,'a sent letter is closed to an Assistant');const f=(await mine('Partner')).items.find(x=>x.kind==='letter');assert.equal(f.id,R);assert.equal(f.overdue,true);
 // Monitoring counts only what the reader may open.
 const m=await call('Manager','monitor'),a1=m.staff.find(x=>/ASSISTANT$/.test(x.name));assert.ok(a1.issued>=4);assert.ok(a1.overdue>=1);assert.ok(m.clients.find(x=>x.name==='Fictional Letter Client').sent>=2);
 assert.equal((await call('Outside','monitor')).staff.length,0);await assert.rejects(()=>call('Assistant','monitor'),/Supervisors, Managers/);
 const lst=await call('Manager','list',{view:'unsent'});assert.ok(lst.rows.some(x=>x.letter_id===R&&/ASSISTANT$/.test(x.owner)));assert.equal(lst.counts.unsent,lst.total);
 await step('Manager','response',R,{followup_date:later(-3),response_on:today,response_note:'Answered by phone'});assert.equal((await call('Manager','list',{view:'overdue'})).rows.some(x=>x.letter_id===R),false);
});

test('the public link page asks for the code, never uses markup from the server, and shares nothing with the staff app',async()=>{
 const page=fs.readFileSync(root+'/letter.html','utf8'),code=fs.readFileSync(root+'/letter.mjs','utf8'),headers=fs.readFileSync(root+'/_headers','utf8').split('\n\n').find(b=>b.startsWith('/letter*'));
 assert.ok(!/innerHTML/.test(code));assert.ok(!/staff-/.test(page+code.replace(/staff-workspace-v12/g,'')));for(const x of [/default-src 'none'/,/frame-ancestors 'none'/,/no-store/,/noindex/])assert.match(headers,x);
 const dom=new JSDOM(page.replace(/<script type.*<\/script>/,''),{url:'https://nexus.example.com/letter#'+'a'.repeat(48)}),doc=dom.window.document,{start,codeOf,tokenFrom}=await import('../letter.mjs');assert.equal(codeOf('1234 5678'),'12345678');assert.equal(tokenFrom('#<b>'),'');
 const real=globalThis.fetch,asked=[];let next={state:'Wrong code'};globalThis.fetch=async(u,o)=>{asked.push(JSON.parse(o.body));return {ok:true,json:async()=>next};};
 try{
  start(doc,dom.window.location);const go=async v=>{doc.getElementById('code').value=v;await doc.getElementById('open').onsubmit({preventDefault(){}});return doc.getElementById('message').textContent;};
  assert.match(await go('123'),/8 digits/);assert.equal(asked.length,0);assert.match(await go('1234 5678'),/not right/);assert.equal(asked[0].code,'12345678');assert.equal(doc.getElementById('done').hidden,true);
  next={state:'Open',reference:'FA/COR/2026/00001',firm:'<i>Firm</i>',verify_code:'b'.repeat(48),file_name:'l.pdf',base64:'JVBERg=='};assert.match(await go('12345678'),/Letter FA\/COR/);assert.equal(doc.querySelector('i'),null);assert.equal(doc.getElementById('done').hidden,false);assert.match(doc.getElementById('check').href,/verify#b{48}$/);
  next={acknowledged:true};await doc.getElementById('receipt').onclick();assert.equal(asked.at(-1).acknowledge,true);assert.match(doc.getElementById('message').textContent,/Thank you/);
 }finally{globalThis.fetch=real;}
});
