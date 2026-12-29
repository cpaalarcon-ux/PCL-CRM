// Client Inbox, second part (29 Dec 2026): WhatsApp templates after 24 hours, files opened from the chat, replies sent from Meta's own apps,
// and chats on the client timeline. All data is fictional; Meta is a stand-in.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {parseWebhook} from '../supabase/functions/staff-workspace-v12/social-rules.mjs';
import {readTemplate,checkValues,renderTemplate,templateRequest,SAMPLE_TEMPLATE} from '../supabase/functions/staff-workspace-v12/social-templates.mjs';
import {retrieveWhatsAppMedia,playedType} from '../supabase/functions/staff-workspace-v12/whatsapp-media.mjs';
import {checkReceivedFile} from '../supabase/functions/staff-workspace-v12/received-file-safety.mjs';
import {createSocial,templatePreview} from '../staff-messenger-social.mjs';import {timelineView,queueView} from '../staff-incoming.mjs';
const root=path.resolve(import.meta.dirname,'..'),require=createRequire(import.meta.url),edge=createRequire(root+'/supabase/functions/staff-workspace-v6/package.json');
const {PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]})),{JSDOM}=require('jsdom');
const meta=(name,body,extra={})=>({name,language:'en',status:'APPROVED',category:'UTILITY',parameter_format:'POSITIONAL',components:[{type:'BODY',text:body}],...extra});

test('templates: what Nexus can send, the blanks and the request',()=>{
 const t=readTemplate(meta('client_chat_follow_up',SAMPLE_TEMPLATE.body));
 assert.deepEqual(t.variables,['1','2','3']);assert.equal(t.problem,null);
 assert.match(readTemplate(meta('promo','Hi',{category:'MARKETING'})).problem,/Only Utility/);
 assert.match(readTemplate(meta('doc','Hi',{components:[{type:'HEADER',format:'DOCUMENT'},{type:'BODY',text:'Hi'}]})).problem,/file or picture/);
 assert.match(readTemplate(meta('btn','Hi',{components:[{type:'BODY',text:'Hi'},{type:'BUTTONS',buttons:[{type:'URL',url:'https://x.example/{{1}}'}]}]})).problem,/button/);
 assert.equal(readTemplate({name:'Bad Name',language:'en'}),null);
 assert.match(checkValues(t,['Jane','PCL']).error,/every blank/);assert.match(checkValues(t,['Jane','PCL','PIN A012345678Z']).error,/PIN numbers/);
 const {values}=checkValues(t,[' Jane\n Doe ','PCL','VAT']);assert.equal(values[0],'Jane Doe');
 assert.match(renderTemplate(t,values),/^Hello Jane Doe, this is PCL about your earlier message on VAT\./);
 assert.equal(templatePreview(t,['Jane']).includes('this is ____'),true);
 const req=templateRequest({external_id:'1098765432',contact_id:'254712345678',template:t,values});
 assert.deepEqual(req.body.template,{name:'client_chat_follow_up',language:{code:'en'},components:[{type:'body',parameters:[{type:'text',text:'Jane Doe'},{type:'text',text:'PCL'},{type:'text',text:'VAT'}]}]});
 const named=readTemplate(meta('n','Hi {{first_name}}',{parameter_format:'NAMED'}));
 assert.equal(templateRequest({external_id:'1',contact_id:'KE.1',template:named,values:['A']}).body.template.components[0].parameters[0].parameter_name,'first_name');
 assert.equal(templateRequest({external_id:'1',contact_id:'KE.1',template:named,values:['A']}).body.recipient,'KE.1');
 // A value that looks like a blank is not filled in again.
 assert.equal(renderTemplate(readTemplate(meta('two','{{1}} and {{2}}.')),['{{2}}','B']),'{{2}} and B.');
});

test('echoes: the WhatsApp Business app, edits, deletions and Instagram',()=>{
 const wa=parseWebhook({object:'whatsapp_business_account',entry:[{changes:[{field:'smb_message_echoes',value:{metadata:{phone_number_id:'1098765432'},message_echoes:[
  {from:'254700000009',to:'254712345678',id:'e1',timestamp:'1765700000',type:'text',text:{body:'From the phone'}},
  {from:'254700000009',to:'254712345678',id:'e2',type:'edit',edit:{original_message_id:'e1',message:{type:'text',text:{body:'Corrected'}}}},
  {from:'254700000009',to:'254712345678',id:'e3',type:'revoke',revoke:{original_message_id:'e1'}},{id:'e4',type:'text'}]}}]}]});
 assert.deepEqual(wa.map(e=>[e.type,e.contact,e.body]),[['echo','254712345678','From the phone'],['echo','254712345678','Edited: Corrected'],['echo','254712345678','[An earlier message was deleted in the WhatsApp Business app]']]);
 const v=parseWebhook({object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:'1098765432'},messages:[{from:'254712345678',id:'v1',type:'audio',audio:{id:'99887766',mime_type:'audio/ogg; codecs=opus',sha256:'x'}}]}}]}]});
 assert.equal(v[0].media.id,'99887766');
});

const sha=async b=>Buffer.from(await crypto.subtle.digest('SHA-256',b)).toString('hex');
test('files: voice notes play, disguised files and files that can run something are refused',async()=>{
 const voice=new TextEncoder().encode('OggS fictional voice'),row={media_id:'67890',external_id:'12345',file_name:'',expected_sha256:await sha(voice)};
 const from=(bytes,mime,hash)=>{let n=0;return async()=>n++?new Response(bytes):Response.json({id:'67890',mime_type:mime,file_size:bytes.length,sha256:hash,url:'https://lookaside.fbsbx.com/m'});};
 const opts={token:'fictional',env:()=>undefined};
 const got=await retrieveWhatsAppMedia(row,{...opts,play:true,fetchImpl:from(voice,'audio/ogg; codecs=opus',row.expected_sha256)});assert.equal(got.mime,'audio/ogg');
 await assert.rejects(retrieveWhatsAppMedia(row,{...opts,fetchImpl:from(voice,'audio/ogg',row.expected_sha256)}),/unsupported/,'a voice note is not kept as a document');
 const fake=new TextEncoder().encode('MZ program'),h=await sha(fake);
 await assert.rejects(retrieveWhatsAppMedia({...row,expected_sha256:h},{...opts,play:true,fetchImpl:from(fake,'audio/ogg',h)}),/do not match/);
 assert.equal(playedType('text/html',voice),false);
 const zip=edge('jszip'),pdf=edge('pdf-lib'),libs={pdf,zip},X='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',W='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
 const make=async files=>{const z=new zip();for(const [k,v] of Object.entries(files))z.file(k,v);return z.generateAsync({type:'uint8array',compression:'DEFLATE'});};
 const ok=(bytes,mime)=>checkReceivedFile({bytes,mime},libs);
 assert.deepEqual(await ok(await make({'[Content_Types].xml':'<Types/>','xl/workbook.xml':'<w/>'}),X),{checked:true});
 await assert.rejects(ok(await make({'[Content_Types].xml':'<Types/>','xl/workbook.xml':'<w/>','xl/vbaProject.bin':'x'}),X),/macro/);
 await assert.rejects(ok(await make({'[Content_Types].xml':'<Types/>','word/document.xml':'<w/>','word/_rels/settings.xml.rels':'<Relationship Type="x/attachedTemplate" Target="http://e.invalid/a.dotm" TargetMode="External"/>'}),W),/macro/);
 await assert.rejects(ok(await make({'a.pdf':'x','run.exe':'x'}),'application/zip'),/ZIP/);assert.equal((await ok(await make({'a.pdf':'x'}),'application/zip')).checked,true);
 await assert.rejects(ok(new TextEncoder().encode('PK\u0003\u0004 broken'),X),/damaged/);
 const doc=await pdf.PDFDocument.create();doc.addPage();assert.equal((await ok(await doc.save(),'application/pdf')).checked,true);
 doc.addJavaScript('x','app.alert(1)');await assert.rejects(ok(await doc.save(),'application/pdf'),/script/);
});

const id=()=>crypto.randomUUID(),db=new PGlite(),actors={},F=id(),C=id();
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const env=name=>({PCL_CLIENT_VAULT_ACTIVE_KEY:'K1',PCL_CLIENT_VAULT_KEY_K1:'ab'.repeat(32)})[name];

test('database: opt-in, STOP, one template a day, files by role, echoes and the timeline',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'SOC','Fictional social firm')`;
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT']){
  const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role};
  await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2027-12-31','Active',now()-interval '1 day')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;
  await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;
 }
 await tx`insert into erp_private.clients(client_id,company_name,kra_pin,owner_staff_id) values(${C},'Fictional Social Client Ltd','P051234567Y',${actors.PARTNER.staff_id})`;
 await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 const {socialAction}=await import('../supabase/functions/staff-workspace-v12/social-actions.ts'),{incomingAction}=await import('../supabase/functions/staff-workspace-v12/incoming-actions.ts'),{socialStore}=await import('../supabase/functions/staff-workspace-v12/social-webhook.mjs');
 const calls=[];let answer=()=>({status:200,json:{messages:[{id:'wamid.'+calls.length}]}});
 const fetchImpl=async(url,init)=>{calls.push({url,init});const r=answer(url);return {status:r.status,json:async()=>r.json};};
 const act=(role,p)=>as(role,a=>socialAction(tx,a,p,{env,fetchImpl}));
 const {account_id}=await act('PARTNER',{action:'social_account_save',firm_id:F,channel:'WhatsApp',external_id:'1098765432',business_account_id:'2233445566',display_name:'PCL WhatsApp',access_token:'EAAG'+'z'.repeat(60)});
 const fb=await act('PARTNER',{action:'social_account_save',firm_id:F,channel:'Facebook',external_id:'5550001112',display_name:'PCL Page',access_token:'EAAP'+'p'.repeat(50)});
 for(const role of ['MANAGER','SUPERVISOR','ASSISTANT'])await act('PARTNER',{action:'social_access_set',account_id,staff_id:actors[role].staff_id,can_read:true,can_reply:true,expires_on:'2027-12-01',reason:'Fictional chat cover'});
 tx.begin=async work=>{await db.exec('begin');try{const r=await work(tx);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}};
 const store=socialStore(tx),inbound=(meta_id,kind,body,extra={})=>store({type:'message',channel:'WhatsApp',account:'1098765432',contact:'254712345678',user:'KE.111',name:'Jane',meta_id,kind,body,at:new Date().toISOString(),...extra});
 await inbound('in1','text','Hello');
 const conv=(await tx`select conversation_id from erp_private.social_conversations where contact_id='254712345678'`)[0].conversation_id;

 // The Partner reads the list from Meta, across pages, and switches one on. Nobody else can.
 const pages=[{data:[meta('client_chat_follow_up',SAMPLE_TEMPLATE.body)],paging:{next:'https://graph.facebook.com/next',cursors:{after:'A1'}}},{data:[meta('promo','Offer',{category:'MARKETING'}),meta('waiting','Hi',{status:'PENDING'})]}];
 answer=url=>({status:200,json:/after=A1/.test(url)?pages[1]:pages[0]});
 await assert.rejects(()=>act('MANAGER',{action:'social_templates_refresh',account_id}),/Only a Partner/);
 let list=(await act('PARTNER',{action:'social_templates_refresh',account_id})).templates;
 assert.equal(list.length,3);assert.ok(list.every(x=>!x.is_on),'nothing is on until a Partner says so');
 const tpl=list.find(x=>x.name==='client_chat_follow_up');
 for(const name of ['promo','waiting'])await assert.rejects(()=>act('PARTNER',{action:'social_template_switch',account_id,template_id:list.find(x=>x.name===name).template_id,is_on:true}),/Only a Utility template/);
 await act('PARTNER',{action:'social_template_switch',account_id,template_id:tpl.template_id,is_on:true});
 await assert.rejects(()=>as('PARTNER',()=>tx`update erp_private.social_templates set is_on=true`),/permission denied/);

 // Inside the window a template is refused; after it, only for a person who opted in.
 answer=()=>({status:200,json:{messages:[{id:'wamid.T'+calls.length}]}});
 const send=(role='ASSISTANT')=>act(role,{action:'social_template_send',conversation_id:conv,template_id:tpl.template_id,values:['Jane','PCL','VAT']});
 assert.equal((await act('ASSISTANT',{action:'social_messages',conversation_id:conv})).restart,null);
 await assert.rejects(()=>send(),/last 24 hours/);
 const late=()=>tx`update erp_private.social_conversations set last_inbound_at=now()-interval '25 hours' where conversation_id=${conv}`;await late();
 assert.equal((await act('ASSISTANT',{action:'social_messages',conversation_id:conv})).restart.opt_in,'No opt-in recorded');
 const before=calls.length;await assert.rejects(()=>send(),/no current WhatsApp opt-in/);assert.equal(calls.length,before);
 const optIn=role=>act(role,{action:'social_opt_in_add',conversation_id:conv,method:'Signed form',given_on:'2026-12-01',evidence:'Page 4 of the form'});
 await assert.rejects(()=>optIn('ASSISTANT'),/Supervisor, Manager or Partner/);await optIn('SUPERVISOR');
 assert.equal((await send()).ok,true);assert.equal(JSON.parse(calls.at(-1).init.body).type,'template');
 const sent=(await act('ASSISTANT',{action:'social_messages',conversation_id:conv})).messages.at(-1);assert.equal(sent.kind,'template');assert.match(sent.body,/^Hello Jane, this is PCL/);
 await assert.rejects(()=>send(),/already sent to this person/);
 await tx`update erp_private.social_messages set sent_at=now()-interval '2 days' where kind='template'`;
 // No answer from Meta is kept as Unknown, and is not sent again the same day.
 answer=()=>{throw Error('timeout');};const lost=await send();assert.equal(lost.ok,false);assert.match(lost.error,/may or may not/);
 assert.equal((await act('ASSISTANT',{action:'social_messages',conversation_id:conv})).messages.at(-1).status,'Unknown');
 await assert.rejects(()=>send(),/already sent to this person/);await tx`update erp_private.social_messages set sent_at=now()-interval '2 days' where kind='template'`;
 // STOP, from either identity, ends it; the letters module sees the same record.
 answer=()=>({status:200,json:{messages:[{id:'wamid.X'+calls.length}]}});
 await inbound('in2','text','STOP');await late();await assert.rejects(()=>send(),/no current WhatsApp opt-in/);
 assert.equal((await act('MANAGER',{action:'social_messages',conversation_id:conv})).restart.opt_in,'Opted out');
 await optIn('MANAGER');assert.equal((await send()).ok,true,'a later opt-in counts again');
 // Meta changed the text: the template goes off until the Partner looks at it.
 answer=()=>({status:200,json:{data:[meta('client_chat_follow_up','New words {{1}} here.')]}});
 list=(await act('PARTNER',{action:'social_templates_refresh',account_id})).templates;
 assert.equal(list.find(x=>x.name==='client_chat_follow_up').is_on,false);assert.equal(list.find(x=>x.name==='promo').meta_status,'REMOVED');
 answer=()=>({status:400,json:{error:{code:200}}});await assert.rejects(()=>act('PARTNER',{action:'social_templates_refresh',account_id}),/whatsapp_business_management/);

 // Files: a voice note opens for anyone who reads the chat; a photo only for a Manager or Partner; every opening is recorded.
 const voice=await inbound('v1','audio','[Voice note or audio]',{media:{id:'11111111',mime:'audio/ogg',sha256:''}}),photo=await inbound('p1','image','[Photo]',{media:{id:'22222222',mime:'image/jpeg',sha256:''}});
 const open=(role,m)=>as(role,()=>tx`select erp_private.social_media_open(${m}::uuid) r`);
 assert.equal((await open('ASSISTANT',voice))[0].r.media_id,'11111111');await assert.rejects(()=>open('ASSISTANT',photo),/Manager or Partner/);await open('MANAGER',photo);
 assert.equal((await tx`select count(*)::int n from erp_private.social_media_opens`)[0].n,2);
 const files=(await act('ASSISTANT',{action:'social_messages',conversation_id:conv})).messages.filter(m=>m.file);
 assert.deepEqual(files.map(m=>[m.kind,m.file.may_open]).sort(),[['audio',true],['image',false]]);assert.doesNotMatch(JSON.stringify(files),/11111111|22222222/,'media IDs stay on the server');
 await tx`update erp_private.social_messages set sent_at=now()-interval '8 days' where message_id=${voice}`;await assert.rejects(()=>open('PARTNER',voice),/7 days/);
 const queue=await as('MANAGER',a=>incomingAction(tx,a,{action:'incoming_list',archived:false}));assert.deepEqual(queue.whatsapp.map(x=>x.message_id),[photo],'voice notes are not evidence to file');

 // Replies from Meta's own apps appear once; the echo of a Nexus reply does not repeat it, and settles one that Meta never confirmed.
 const echo=(channel,account,contact,meta_id,body)=>store({type:'echo',channel,account,contact,user:null,meta_id,kind:'text',body,at:new Date().toISOString()});
 await echo('WhatsApp','1098765432','254712345678','e1','From the phone');await echo('WhatsApp','1098765432','254712345678','e1','From the phone');
 const thread=(await act('PARTNER',{action:'social_messages',conversation_id:conv})).messages.filter(m=>m.sent_from==='Meta app');assert.deepEqual(thread.map(m=>[m.direction,m.body,m.sent_by_name]),[['Outbound','From the phone',null]]);
 await store({type:'message',channel:'Facebook',account:'5550001112',contact:'7788990011',name:'',meta_id:'f1',kind:'text',body:'Hi',at:new Date().toISOString()});
 const page=(await tx`select conversation_id from erp_private.social_conversations where account_id=${fb.account_id}`)[0].conversation_id;
 answer=()=>({status:200,json:{message_id:'m_1'}});await act('PARTNER',{action:'social_send',conversation_id:page,body:'One'});await echo('Facebook','5550001112','7788990011','m_1','One');
 answer=()=>{throw Error('timeout');};await act('PARTNER',{action:'social_send',conversation_id:page,body:'Two'});await echo('Facebook','5550001112','7788990011','m_2','Two');
 assert.deepEqual((await act('PARTNER',{action:'social_messages',conversation_id:page})).messages.filter(m=>m.direction==='Outbound').map(m=>[m.body,m.status,m.sent_from]).sort(),[['One','Sent','Nexus'],['Two','Sent','Nexus']]);

 // Timeline: counts for the linked client, never the words, and only for staff with access to the account.
 await act('PARTNER',{action:'social_conversation_update',conversation_id:conv,client_id:C,contact_name:'Jane'});
 const line=role=>as(role,a=>incomingAction(tx,a,{action:'client_timeline',client_id:C}));
 const chat=(await line('PARTNER')).events.filter(e=>e.kind==='Chat');assert.ok(chat.length);assert.match(chat[0].status,/received, .* sent · PCL WhatsApp/);assert.doesNotMatch(JSON.stringify(chat),/From the phone|Hello/);
 await tx`update erp_private.social_staff_access set revoked_at=now(),revoked_by=${actors.PARTNER.staff_id},revoke_reason='Fictional end' where staff_id=${actors.PARTNER.staff_id}`;
 await tx`insert into erp_private.staff_right_restrictions(staff_id,right_code,reason,created_by) values(${actors.MANAGER.staff_id},'social.view','Fictional restriction',${actors.PARTNER.staff_id})`;
 assert.equal((await line('MANAGER').catch(()=>({events:[]}))).events.filter(e=>e.kind==='Chat').length,0);
 assert.match(timelineView({events:chat,button:()=>''}),/Chat with Jane/);
 assert.match(queueView({r:{items:[],whatsapp:[{message_id:'x',created_at:'2026-12-01',available_until:'2026-12-08T00:00:00Z'}]},me:{category_code:'MANAGER'},button:(a,l)=>l}),/no longer keeps it/);
});

test('screen: opt-in, template form, files and Meta-app replies; typing survives a refresh',async()=>{
 const dom=new JSDOM('<div id="host"></div>',{url:'https://nexus.example'}),old={document:globalThis.document,FormData:globalThis.FormData};
 globalThis.document=dom.window.document;globalThis.FormData=dom.window.FormData;const made=URL.createObjectURL;URL.createObjectURL=()=>'blob:fictional';
 try{
  const host=dom.window.document.querySelector('#host'),sent=[],shut=new Date(Date.now()-3600000).toISOString(),soon=new Date(Date.now()+86400000).toISOString();
  const thread={conversation:{conversation_id:'c1',channel:'WhatsApp',contact_id:'254712345678',contact_name:'<b>Jane</b>',account_name:'PCL',account_active:true,can_reply:true,window:{open:false,closes_at:shut}},
   restart:{opt_in:'No opt-in recorded',may_record:true,templates:[{template_id:'t1',name:'client_chat_follow_up',language:'en',header:'',body:'Hello {{1}}.',footer:'',variables:['1']}]},
   messages:[{message_id:'m1',direction:'Inbound',kind:'audio',body:'[Voice note or audio]',sent_at:shut,file:{name:'',available_until:soon,may_open:true}},{message_id:'m2',direction:'Inbound',kind:'document',body:'',sent_at:shut,file:{name:'<img>.pdf',available_until:soon,may_open:true}},
    {message_id:'m3',direction:'Outbound',kind:'text',body:'Phone',status:'Sent',sent_from:'Meta app',sent_at:shut}]};
  const ui=createSocial({esc:s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),notice(){},data:()=>({me:{category_code:'MANAGER'},clients:[]}),onBack(){},request:async p=>{sent.push(p);return p.action==='social_list'?{conversations:[],has_access:true}:p.action==='social_messages'?structuredClone(thread):p.action==='social_template_send'?{ok:true}:{};}});
  ui.bind(dom.window.document);ui.paint(host);await ui.open('c1');
  assert.equal(host.querySelector('#socialOptIn'),null,'the form opens only when asked for');host.querySelector('[data-social="restart"]').click();assert.ok(host.querySelector('#socialOptIn'));assert.match(host.textContent,/Firm, sent outside Nexus/);assert.equal(host.querySelector('#socialMessages img'),null,'a file name is text, never markup');assert.match(host.textContent,/not a virus scan/);
  thread.restart.opt_in='Opted in';await ui.refresh();
  const input=host.querySelector('[data-social-blank]');input.focus();input.value='Ann';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  assert.equal(host.querySelector('#socialPreview').textContent,'Hello Ann.');
  thread.messages.push({message_id:'m4',direction:'Inbound',kind:'text',body:'New',sent_at:shut});await ui.refresh();
  assert.equal(host.querySelector('[data-social-blank]').value,'Ann');assert.equal(dom.window.document.activeElement,host.querySelector('[data-social-blank]'));
  host.querySelector('[data-social="file-open"][data-id="m1"]').click();await new Promise(r=>setTimeout(r,20));assert.ok(host.querySelector('audio[controls]'));
  const same=host.querySelector('audio');await ui.refresh();assert.equal(host.querySelector('audio'),same,'an unchanged chat is left alone');
  host.querySelector('#socialTemplate').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,20));
  assert.deepEqual(sent.find(p=>p.action==='social_template_send'),{action:'social_template_send',conversation_id:'c1',template_id:'t1',values:['Ann']});
  thread.restart.opt_in='Opted out';await ui.refresh();assert.equal(host.querySelector('#socialTemplate'),null);assert.match(host.textContent,/asked to stop/);
 }finally{Object.assign(globalThis,old);URL.createObjectURL=made;}
});

test('recordings are allowed to play by the page rules',()=>{assert.match(fs.readFileSync(root+'/_headers','utf8'),/media-src 'self' blob:/);});
