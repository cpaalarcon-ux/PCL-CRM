// Social inbox (14 Dec 2026): WhatsApp, Facebook and Instagram messages arrive by Meta webhook (stored as the database owner) and staff of
// the firm reply from the ERP inside Meta's 24-hour window. Tokens are sealed with the vault key; the API role can never read them.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..');
const id=()=>crypto.randomUUID(),db=new PGlite(),actors={},F=id(),F2=id(),C=id();
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
const KEY='ab'.repeat(32),env=name=>({PCL_CLIENT_VAULT_ACTIVE_KEY:'K1',PCL_CLIENT_VAULT_KEY_K1:KEY,META_APP_SECRET:'s'.repeat(32),META_WEBHOOK_VERIFY_TOKEN:'v'.repeat(32)})[name];

test('Social inbox: webhook stores messages, firm staff reply inside 24 hours, tokens stay sealed',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'SOC','Fictional social firm'),(${F2},'OTH','Fictional other firm')`;
 for(const role of ['PARTNER','MANAGER','ASSISTANT','INTERN','ADMIN','OUTSIDER']){
  const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role==='OUTSIDER'?'ASSISTANT':role};
  await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},${role==='INTERN'?'Internship':'Permanent'},'2027-12-31','Active',now()-interval '1 day')`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;
  await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${role==='OUTSIDER'?F2:F},'Assigned')`;
 }
 await tx`insert into erp_private.clients(client_id,company_name,kra_pin,owner_staff_id) values(${C},'Fictional Social Client Ltd','P051234567Y',${actors.PARTNER.staff_id})`;
 await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${C},${F})`;
 const {socialAction}=await import('../supabase/functions/staff-workspace-v12/social-actions.ts');
 const {socialStore}=await import('../supabase/functions/staff-workspace-v12/social-webhook.mjs');
 const {parseWebhook}=await import('../supabase/functions/staff-workspace-v12/social-rules.mjs');
 const calls=[];let reply={status:200,json:{messaging_product:'whatsapp',messages:[{id:'wamid.OUT1'}]}};
 const fetchImpl=async(url,init)=>{calls.push({url,init});return {status:reply.status,json:async()=>reply.json};};
 const act=(role,p)=>as(role,a=>socialAction(tx,a,p,{env,fetchImpl}));

 // Only a Partner connects an account; the token is required and is sealed before it reaches the database.
 await assert.rejects(()=>act('MANAGER',{action:'social_account_save',firm_id:F,channel:'WhatsApp',external_id:'1098765432',display_name:'PCL WhatsApp',access_token:'EAAG'+'x'.repeat(40)}),/Only a Partner/);
 await assert.rejects(()=>act('PARTNER',{action:'social_account_save',firm_id:F,channel:'WhatsApp',external_id:'1098765432',display_name:'PCL WhatsApp'}),/permanent access token/);
 await assert.rejects(()=>act('PARTNER',{action:'social_account_save',firm_id:F,channel:'WhatsApp',external_id:'12ab',display_name:'PCL WhatsApp',access_token:'EAAG'+'x'.repeat(40)}),/phone number ID/);
 const TOKEN='EAAG'+'z'.repeat(60);
 const saved=await act('PARTNER',{action:'social_account_save',firm_id:F,channel:'WhatsApp',external_id:'1098765432',business_account_id:'2233445566',display_name:'PCL WhatsApp',access_token:TOKEN});
 assert.ok(saved.account_id);
 const [raw]=await tx`select token_ciphertext,token_nonce,token_key_version from erp_private.social_accounts where account_id=${saved.account_id}`;
 assert.equal(raw.token_key_version,'K1');assert.ok(!raw.token_ciphertext.includes('zzzz'),'the token is stored encrypted');
 await assert.rejects(()=>as('PARTNER',()=>tx`select token_ciphertext from erp_private.social_accounts`),/permission denied/,'the API role cannot read token columns');
 const listed=await act('ASSISTANT',{action:'social_accounts_read'});
 assert.equal(listed.accounts.length,0,'firm membership alone does not expose account details');assert.equal(listed.can_manage,false);
 assert.equal((await act('OUTSIDER',{action:'social_accounts_read'})).accounts.length,0,'staff of another firm do not see the account');
 const fbSaved=await act('PARTNER',{action:'social_account_save',firm_id:F,channel:'Facebook',external_id:'5550001112',display_name:'PCL Page',access_token:'EAAP'+'p'.repeat(50)});

 // Webhook (database owner): a WhatsApp message and a Facebook message create conversations; a repeat delivery is ignored.
 tx.begin=async work=>{await db.exec('begin');try{const result=await work(tx);await db.exec('commit');return result;}catch(error){await db.exec('rollback');throw error;}};
 const store=socialStore(tx);
 const wa={object:'whatsapp_business_account',entry:[{id:'2233445566',changes:[{field:'messages',value:{messaging_product:'whatsapp',metadata:{phone_number_id:'1098765432'},
  contacts:[{wa_id:'254712345678',profile:{name:'Fictional Caller'}}],messages:[{from:'254712345678',id:'wamid.IN1',timestamp:String(Math.floor(Date.now()/1000)),type:'text',text:{body:'Hello, is my VAT return filed?'}}]}}]}]};
 const ids=[];for(const e of parseWebhook(wa)){const r=await store(e);if(r)ids.push(r);}
 assert.equal(ids.length,1);
 for(const e of parseWebhook(wa))assert.equal(await store(e),null,'a retried delivery is not stored twice');
 const fb={object:'page',entry:[{id:'5550001112',time:Date.now(),messaging:[{sender:{id:'7788990011'},recipient:{id:'5550001112'},timestamp:Date.now(),message:{mid:'m_FB1',text:'Hi from Facebook'}}]}]};
 for(const e of parseWebhook(fb))await store(e);
 const unknown={object:'instagram',entry:[{id:'9990001112',messaging:[{sender:{id:'1231231231'},recipient:{id:'9990001112'},timestamp:Date.now(),message:{mid:'m_IG1',text:'Not connected'}}]}]};
 for(const e of parseWebhook(unknown))assert.equal(await store(e),null,'messages for an account that is not connected are dropped');

 // New staff have no external-message access until a Partner creates an account-specific grant.
 assert.equal((await act('ASSISTANT',{action:'social_list'})).conversations.length,0,'firm membership alone does not grant social inbox access');
 const [waStored]=await tx`select conversation_id from erp_private.social_conversations where contact_id='254712345678'`;
 await assert.rejects(()=>act('ASSISTANT',{action:'social_send',conversation_id:waStored.conversation_id,body:'No grant'}),/not available|Reply access/);
 await assert.rejects(()=>act('MANAGER',{action:'social_access_set',account_id:saved.account_id,staff_id:actors.ASSISTANT.staff_id,can_read:true,can_reply:true,expires_on:'2027-12-01',reason:'Coverage for account messages'}),/Only a Partner/);
 await assert.rejects(()=>act('PARTNER',{action:'social_access_set',account_id:saved.account_id,staff_id:actors.OUTSIDER.staff_id,can_read:true,can_reply:true,expires_on:'2027-12-01',reason:'Cross firm grant attempt'}),/active Manager, Supervisor or Assistant staff assigned to this firm/);
 await act('PARTNER',{action:'social_access_set',account_id:saved.account_id,staff_id:actors.ASSISTANT.staff_id,can_read:true,can_reply:true,expires_on:'2027-12-01',reason:'Coverage for WhatsApp'});
 await act('PARTNER',{action:'social_access_set',account_id:saved.account_id,staff_id:actors.MANAGER.staff_id,can_read:true,can_reply:false,expires_on:'2027-12-01',reason:'Read only review cover'});
 const grantedAccounts=await act('ASSISTANT',{action:'social_accounts_read'});
 assert.equal(grantedAccounts.accounts.length,1,'the staff grant exposes only the assigned account');assert.equal(grantedAccounts.accounts[0].account_id,saved.account_id);assert.equal(grantedAccounts.accounts[0].has_token,true);assert.equal('token_ciphertext' in grantedAccounts.accounts[0],false);
 const access=await act('PARTNER',{action:'social_access_read',account_id:saved.account_id});
 assert.equal(access.staff.find(s=>s.staff_id===actors.ASSISTANT.staff_id).can_reply,true);
 assert.equal(access.staff.find(s=>s.staff_id===actors.MANAGER.staff_id).can_reply,false);
 await tx`update erp_private.social_staff_access set expires_on=(now() at time zone 'Africa/Nairobi')::date-1 where staff_id=${actors.ASSISTANT.staff_id} and account_id=${saved.account_id}`;
 assert.equal((await act('ASSISTANT',{action:'social_list'})).conversations.length,0,'an expired grant stops showing messages');
 await tx`update erp_private.social_staff_access set expires_on=(now() at time zone 'Africa/Nairobi')::date+300 where staff_id=${actors.ASSISTANT.staff_id} and account_id=${saved.account_id}`;
 // A WhatsApp grant exposes WhatsApp only. Facebook remains hidden until separately granted.
 let list=await act('ASSISTANT',{action:'social_list'});
 assert.equal(list.conversations.length,1);
 const waConv=list.conversations.find(c=>c.channel==='WhatsApp');
 assert.equal(waConv.contact_name,'Fictional Caller');assert.equal(waConv.unread,1);assert.equal(waConv.window.open,true);
 for(const role of ['INTERN','ADMIN','OUTSIDER'])assert.equal((await act(role,{action:'social_list'})).conversations.length,0,role+' sees no social messages');
 await assert.rejects(()=>act('OUTSIDER',{action:'social_messages',conversation_id:waConv.conversation_id}),/not available/);
 const fbConv=(await act('PARTNER',{action:'social_list'})).conversations.find(c=>c.channel==='Facebook');
 await assert.rejects(()=>act('ASSISTANT',{action:'social_messages',conversation_id:fbConv.conversation_id}),/not available/);

 // Opening clears unread; the reply goes to the WhatsApp Cloud API with the decrypted token and is recorded as Sent.
 const thread=await act('MANAGER',{action:'social_messages',conversation_id:waConv.conversation_id});
 assert.equal(thread.messages.length,1);assert.equal(thread.messages[0].body,'Hello, is my VAT return filed?');
 assert.equal(thread.conversation.can_reply,false,'read-only staff can inspect the thread but cannot reply');
 await assert.rejects(()=>act('MANAGER',{action:'social_send',conversation_id:waConv.conversation_id,body:'Not allowed'}),/Reply access/);
 assert.equal((await act('ASSISTANT',{action:'social_list'})).conversations.find(c=>c.channel==='WhatsApp').unread,0);
 await assert.rejects(()=>act('ASSISTANT',{action:'social_send',conversation_id:waConv.conversation_id,body:'   '}),/Write a reply/);
 const sent=await act('ASSISTANT',{action:'social_send',conversation_id:waConv.conversation_id,body:'Yes, it was filed today.'});
 assert.equal(sent.ok,true);
 assert.equal(calls.length,1);
 assert.match(calls[0].url,/^https:\/\/graph\.facebook\.com\/v\d+\.\d\/1098765432\/messages$/);
 assert.equal(calls[0].init.headers.Authorization,'Bearer '+TOKEN,'the sealed token is opened only for the call');
 assert.deepEqual(JSON.parse(calls[0].init.body),{messaging_product:'whatsapp',recipient_type:'individual',to:'254712345678',type:'text',text:{preview_url:false,body:'Yes, it was filed today.'}});
 // Delivery receipts move the status forward only.
 for(const s of ['delivered','sent','read'])for(const e of parseWebhook({object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:'1098765432'},statuses:[{id:'wamid.OUT1',status:s}]}}]}]}))await store(e);
 let msgs=(await act('PARTNER',{action:'social_messages',conversation_id:waConv.conversation_id})).messages;
 assert.deepEqual(msgs.map(m=>[m.direction,m.status,m.sent_by_name||null]),[['Inbound','Received',null],['Outbound','Read','Fictional ASSISTANT']]);

 // Meta refuses (expired token): the reply is kept as Failed with a message staff can act on.
 reply={status:401,json:{error:{code:190,message:'Error validating access token'}}};
 const refused=await act('ASSISTANT',{action:'social_send',conversation_id:waConv.conversation_id,body:'Second reply'});
 assert.equal(refused.ok,false);assert.match(refused.error,/expired or was revoked/);
 msgs=(await act('PARTNER',{action:'social_messages',conversation_id:waConv.conversation_id})).messages;
 assert.equal(msgs.at(-1).status,'Failed');

 // Facebook replies use the Page token on /me/messages.
 reply={status:200,json:{recipient_id:'7788990011',message_id:'m_FBOUT'}};
 await assert.rejects(()=>act('ASSISTANT',{action:'social_send',conversation_id:fbConv.conversation_id,body:'Not authorized'}),/not available|Reply access/);
 await act('PARTNER',{action:'social_access_set',account_id:fbSaved.account_id,staff_id:actors.ASSISTANT.staff_id,can_read:true,can_reply:true,expires_on:'2027-12-01',reason:'Coverage for Facebook Page'});
 list=await act('ASSISTANT',{action:'social_list'});assert.equal(list.conversations.length,2);
 assert.equal((await act('ASSISTANT',{action:'social_send',conversation_id:fbConv.conversation_id,body:'Thanks for writing'})).ok,true);
 assert.match(calls.at(-1).url,/\/me\/messages$/);
 assert.deepEqual(JSON.parse(calls.at(-1).init.body),{recipient:{id:'7788990011'},messaging_type:'RESPONSE',message:{text:'Thanks for writing'}});

 // After 24 hours the reply is refused before Meta is called.
 await tx`update erp_private.social_conversations set last_inbound_at=now()-interval '25 hours' where conversation_id=${waConv.conversation_id}`;
 const before=calls.length;
 await assert.rejects(()=>act('ASSISTANT',{action:'social_send',conversation_id:waConv.conversation_id,body:'Late reply'}),/24 hours/);
 assert.equal(calls.length,before);

 // Linking to a client: only a client the person may see. The link keeps who and when.
 await act('PARTNER',{action:'social_conversation_update',conversation_id:waConv.conversation_id,client_id:C,contact_name:'Fictional Director'});
 const linked=(await act('PARTNER',{action:'social_list'})).conversations.find(c=>c.conversation_id===waConv.conversation_id);
 assert.equal(linked.client_name,'Fictional Social Client Ltd');assert.equal(linked.contact_name,'Fictional Director');
 await assert.rejects(()=>act('OUTSIDER',{action:'social_conversation_update',conversation_id:waConv.conversation_id,client_id:null}),/not available|Reply access/);
 const grant=access.staff.find(s=>s.staff_id===actors.ASSISTANT.staff_id);
 await act('PARTNER',{action:'social_access_revoke',access_id:grant.access_id,reason:'Temporary cover ended'});
 assert.equal((await act('ASSISTANT',{action:'social_list'})).conversations.length,1,'revoking a grant removes that account immediately');
 await assert.rejects(()=>act('ASSISTANT',{action:'social_send',conversation_id:waConv.conversation_id,body:'After revoke'}),/not available|Reply access/);
 const fbAccess=await act('PARTNER',{action:'social_access_read',account_id:fbSaved.account_id});
 await act('PARTNER',{action:'social_access_revoke',access_id:fbAccess.staff.find(s=>s.staff_id===actors.ASSISTANT.staff_id).access_id,reason:'Temporary cover ended'});
 assert.equal((await act('ASSISTANT',{action:'social_list'})).conversations.length,0,'revoking all account grants removes inbox access immediately');

 // Changing the account ID without a new token is refused (the token is sealed to the account ID); a moved ID with chats is refused.
 const acc=(await act('PARTNER',{action:'social_accounts_read'})).accounts.find(a=>a.account_id===saved.account_id);
 await assert.rejects(()=>act('PARTNER',{action:'social_account_save',account_id:acc.account_id,revision:acc.revision,firm_id:F,channel:'WhatsApp',external_id:'1098765499',display_name:'PCL WhatsApp'}),/Paste the access token again/);
 await assert.rejects(()=>act('PARTNER',{action:'social_account_save',account_id:acc.account_id,revision:acc.revision,firm_id:F,channel:'WhatsApp',external_id:'1098765499',display_name:'PCL WhatsApp',access_token:'EAAG'+'q'.repeat(40)}),/already has conversations/);
 // Signed document receipt queues exactly one attachment and never grants
 // account access to other roles. A real actor retrieves the restricted item.
 const mediaEvent={type:'message',channel:'WhatsApp',account:'1098765432',contact:'254712345678',
  name:'Fictional Director',meta_id:'wamid.FILE1',kind:'document',body:'Fictional evidence',at:new Date().toISOString(),
  media:{id:'1234567890',filename:'fictional.pdf',mime:'application/pdf',sha256:'a'.repeat(64)}};
 const received=await store(mediaEvent);assert.ok(received);
 assert.equal(await store(mediaEvent),null);
 const [queued]=await tx`select count(*)::int n from erp_private.social_attachment_jobs where message_id=${received}`;
 assert.equal(queued.n,1);
 for(const role of ['ASSISTANT','INTERN','OUTSIDER','ADMIN']){
  assert.equal((await as(role,()=>tx`select message_id from erp_private.social_attachment_jobs`)).length,0);
  await assert.rejects(()=>as(role,()=>tx`select erp_private.social_attachment_for_import(${received}::uuid)`),/must retrieve|unavailable/);
 }
 await assert.rejects(()=>as('PARTNER',()=>tx`select media_id from erp_private.social_attachment_jobs`),/permission denied/);
 const item=id();
 await as('PARTNER',async()=>{
  const [job]=await tx`select erp_private.social_attachment_for_import(${received}::uuid) r`;
  assert.equal(job.r.client_id,C);assert.equal(job.r.media_id,'1234567890');
  await tx`select erp_private.incoming_register(${item},'WhatsApp','Fictional Director','+254712345678',now(),'WhatsApp attachment','Fictional evidence','fictional.pdf',${'incoming/'+item+'.pdf'},20,${'a'.repeat(64)},'application/pdf',false,${C})`;
  await tx`select erp_private.incoming_set_handling(${item}::uuid,'Restricted',false)`;
  await tx`select erp_private.social_attachment_finish(${received}::uuid,${item}::uuid)`;
 });
 const [done]=await as('PARTNER',()=>tx`select erp_private.social_attachment_for_import(${received}::uuid) r`);
 assert.equal(done.r.imported_item_id,item);
 // A WhatsApp username hides the phone number: the message still arrives, the reply goes to the user ID, and one person keeps one conversation.
 const hidden=(mid,user,extra={},contact={})=>({object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:'1098765432'},
  contacts:[{user_id:user,profile:{username:'fictional.user'},...contact}],messages:[{from_user_id:user,id:mid,timestamp:String(Math.floor(Date.now()/1000)),type:'text',text:{body:'Hello'},...extra}]}}]}]});
 const send=async body=>{const r=[];for(const e of parseWebhook(body))r.push(await store(e));return r;};
 const convs=()=>tx`select conversation_id,contact_id,contact_name,whatsapp_user_id from erp_private.social_conversations where contact_name='@fictional.user'`;
 assert.ok((await send(hidden('wamid.U1','KE.111')))[0]);
 const [u1]=await convs();assert.equal(u1.contact_id,'KE.111');
 reply={status:200,json:{messages:[{id:'wamid.OUTU'}]}};
 assert.equal((await act('PARTNER',{action:'social_send',conversation_id:u1.conversation_id,body:'Yes'})).ok,true);
 const viaId=JSON.parse(calls.at(-1).init.body);assert.equal(viaId.recipient,'KE.111');assert.equal("to" in viaId,false);
 await send(hidden('wamid.U2','KE.111',{from:'254733000111'}));
 assert.deepEqual((await convs()).map(x=>[x.conversation_id,x.contact_id]),[[u1.conversation_id,'254733000111']],'the phone number replaces the ID on the same conversation');
 await send(hidden('wamid.U3','KE.111'));assert.equal((await convs()).length,1,'a later message without the number stays in it');
 await send(hidden('wamid.S1','KE.222',{type:'system',text:undefined,system:{type:'user_changed_user_id',previous_user_id:'KE.111',user_id:'KE.222'}}));
 const after=await convs();assert.equal(after.length,1);assert.equal(after[0].whatsapp_user_id,'KE.222');
 // Someone already known by number alone, who then starts sending an ID, is not split either.
 await send(hidden('wamid.K1','KE.333',{from:'254712345678'}));await send(hidden('wamid.K2','KE.333'));
 assert.equal((await tx`select count(*)::int n from erp_private.social_conversations where contact_id='254712345678' or whatsapp_user_id='KE.333'`)[0].n,1);
 // Switching the account off stops replies and drops new messages for it.
 await act('PARTNER',{action:'social_account_save',account_id:acc.account_id,revision:acc.revision,firm_id:F,channel:'WhatsApp',external_id:'1098765432',display_name:'PCL WhatsApp',is_active:false});
 await tx`update erp_private.social_conversations set last_inbound_at=now() where conversation_id=${waConv.conversation_id}`;
 await assert.rejects(()=>act('PARTNER',{action:'social_send',conversation_id:waConv.conversation_id,body:'Off'}),/switched off/);
 assert.ok(fbSaved.account_id);
});
