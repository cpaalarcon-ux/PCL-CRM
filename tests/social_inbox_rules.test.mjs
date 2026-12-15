// Social inbox rules: Meta webhook signature and handshake, payload parsing, reply window, Graph API request, and the wiring.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createHmac} from 'node:crypto';import {JSDOM} from 'jsdom';
import {validSignature,verifyHandshake,parseWebhook,replyWindow,checkReplyText,sendRequest,readSendResult,socialPushPayload,graphVersion,DEFAULT_GRAPH_VERSION} from '../supabase/functions/staff-workspace-v12/social-rules.mjs';
import {handleMetaWebhook,META_WEBHOOK_PATH} from '../supabase/functions/staff-workspace-v12/social-webhook.mjs';
import {contactLabel,windowNote,filterConversations,socialAllowed,createSocial} from '../staff-messenger-social.mjs';
import {areaForStaffAction} from '../supabase/functions/staff-workspace-v12/staff-access-control.mjs';
import {rightsForRequest,defaultActionRights} from '../supabase/functions/staff-workspace-v12/staff-action-rights.mjs';
const root=path.resolve(import.meta.dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const SECRET='app-secret-'.padEnd(32,'x'),VERIFY='verify-token-'.padEnd(32,'y');
const sign=body=>'sha256='+createHmac('sha256',SECRET).update(body).digest('hex');

test('webhook signature and handshake',async()=>{
 const body='{"object":"page","entry":[]}';
 assert.equal(await validSignature(SECRET,body,sign(body)),true);
 assert.equal(await validSignature(SECRET,body+' ',sign(body)),false,'a changed body fails');
 assert.equal(await validSignature(SECRET,body,'sha1=abc'),false);
 assert.equal(await validSignature('',body,sign(body)),false,'no secret, nothing is accepted');
 const q=s=>new URLSearchParams(s);
 assert.equal(verifyHandshake(q(`hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=12345`),VERIFY),'12345');
 assert.equal(verifyHandshake(q(`hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=12345`),VERIFY),null);
 assert.equal(verifyHandshake(q(`hub.mode=subscribe&hub.verify_token=short&hub.challenge=1`),'short'),null,'a weak verify token is never accepted');
});

test('webhook parsing: WhatsApp messages, media, statuses; Facebook and Instagram DMs; echoes skipped',()=>{
 const wa=parseWebhook({object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:'1098765432'},contacts:[{wa_id:'254700000001',profile:{name:'Fictional A'}}],
  messages:[{from:'254700000001',id:'wamid.1',timestamp:'1765700000',type:'text',text:{body:'Hi'}},{from:'254700000001',id:'wamid.2',timestamp:'1765700001',type:'image',image:{caption:'Receipt'}},{from:'254700000001',id:'wamid.3',type:'audio',audio:{}}],
  statuses:[{id:'wamid.OUT',status:'failed',errors:[{code:131047,title:'Re-engagement message'}]},{id:'wamid.X',status:'weird'}]}}]}]});
 assert.deepEqual(wa.map(e=>[e.type,e.kind||e.status,e.body??e.error,e.name??null]),[['message','text','Hi','Fictional A'],['message','image','Receipt','Fictional A'],['message','audio','[Voice note or audio]','Fictional A'],['status','Failed','Re-engagement message',null]]);
 assert.equal(wa[0].at,new Date(1765700000*1000).toISOString());
 const fb=parseWebhook({object:'page',entry:[{id:'5550001112',messaging:[{sender:{id:'7788990011'},recipient:{id:'5550001112'},timestamp:1765700000000,message:{mid:'m1',text:'Hello'}},
  {sender:{id:'5550001112'},recipient:{id:'7788990011'},message:{mid:'m2',text:'echo',is_echo:true}},{sender:{id:'7788990011'},delivery:{mids:['m3']}}]}]});
 assert.deepEqual(fb.map(e=>[e.channel,e.account,e.contact,e.body]),[['Facebook','5550001112','7788990011','Hello']]);
 const ig=parseWebhook({object:'instagram',entry:[{id:'17841400000000',messaging:[{sender:{id:'12345678901'},recipient:{id:'17841400000000'},timestamp:1765700000000,message:{mid:'ig1',attachments:[{type:'image'}]}}]}]});
 assert.deepEqual(ig.map(e=>[e.channel,e.kind,e.body]),[['Instagram','image','[Photo]']]);
 assert.deepEqual(parseWebhook(null),[]);assert.deepEqual(parseWebhook({object:'user',entry:[{}]}),[]);
});

test('reply window, text limits and the Graph API request',()=>{
 const now=Date.parse('2026-12-14T10:00:00Z');
 assert.equal(replyWindow('2026-12-13T10:30:00Z',now).open,true);
 assert.equal(replyWindow('2026-12-13T09:59:00Z',now).open,false);
 assert.equal(replyWindow(null,now).open,false);
 assert.equal(checkReplyText('WhatsApp','  '),'Write a reply first.');
 assert.match(checkReplyText('Instagram','é'.repeat(501)),/1000 bytes/,'Instagram counts bytes');
 assert.equal(checkReplyText('Facebook','x'.repeat(2000)),null);
 assert.equal(graphVersion('v99.0'),'v99.0');assert.equal(graphVersion('latest'),DEFAULT_GRAPH_VERSION);
 assert.equal(sendRequest({channel:'WhatsApp',external_id:'1098765432',contact_id:'254700000001',text:'Hi'}).url,`https://graph.facebook.com/${DEFAULT_GRAPH_VERSION}/1098765432/messages`);
 assert.equal(sendRequest({channel:'Instagram',external_id:'1784',contact_id:'1234567',text:'Hi',version:'v26.0'}).url,'https://graph.facebook.com/v26.0/me/messages');
 assert.deepEqual(readSendResult(200,{messages:[{id:'wamid.Z'}]}),{ok:true,meta_id:'wamid.Z'});
 assert.deepEqual(readSendResult(200,{message_id:'m_1'}),{ok:true,meta_id:'m_1'});
 assert.match(readSendResult(400,{error:{code:131047}}).error,/24 hours/);
 assert.match(readSendResult(403,{error:{code:10}}).error,/permission/);
 assert.match(readSendResult(500,null).error,/did not accept/);
 const pushed=socialPushPayload({channel:'WhatsApp',contact_id:'254700000001',contact_name:'',body:'Hello there',conversation_id:'0e9d1c3a-0000-4000-8000-000000000001',app_path:'/staff'});
 assert.deepEqual(pushed,{title:'WhatsApp: +254700000001',body:'Hello there',channel_id:null,social_id:'0e9d1c3a-0000-4000-8000-000000000001',url:'/staff?social=0e9d1c3a-0000-4000-8000-000000000001',tag:'pcl-social-0e9d1c3a-0000-4000-8000-000000000001',mention:false});
});

test('webhook handler: handshake, signature gate, stores events, answers 200',async()=>{
 const stored=[],opts={appSecret:SECRET,verifyToken:VERIFY,store:async e=>{stored.push(e);return e.type==='message'?'id-'+stored.length:null;},notify:async ids=>{opts.notified=ids;}};
 const base='https://x.supabase.co/functions/v1/staff-workspace-v12/meta-webhook';
 assert.ok(META_WEBHOOK_PATH.test(new URL(base).pathname));assert.ok(!META_WEBHOOK_PATH.test('/functions/v1/staff-workspace-v12'));
 let r=await handleMetaWebhook(new Request(`${base}?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=abc`),opts);
 assert.equal(r.status,200);assert.equal(await r.text(),'abc');
 r=await handleMetaWebhook(new Request(`${base}?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=abc`),opts);assert.equal(r.status,403);
 const body=JSON.stringify({object:'page',entry:[{id:'5550001112',messaging:[{sender:{id:'7788990011'},timestamp:1,message:{mid:'m1',text:'Hi'}}]}]});
 r=await handleMetaWebhook(new Request(base,{method:'POST',body,headers:{'x-hub-signature-256':'sha256='+'0'.repeat(64)}}),opts);
 assert.equal(r.status,401);assert.equal(stored.length,0,'nothing is stored from an unsigned post');
 r=await handleMetaWebhook(new Request(base,{method:'POST',body,headers:{'x-hub-signature-256':sign(body)}}),opts);
 assert.equal(r.status,200);assert.equal(await r.text(),'EVENT_RECEIVED');assert.equal(stored.length,1);assert.deepEqual(opts.notified,['id-1']);
 r=await handleMetaWebhook(new Request(base,{method:'POST',body,headers:{'x-hub-signature-256':sign(body)}}),{...opts,appSecret:''});
 assert.equal(r.status,503,'without the app secret the webhook refuses everything');
});

test('Social tab helpers and wiring',()=>{
 assert.equal(contactLabel({channel:'WhatsApp',contact_id:'254700000001'}),'+254700000001');
 assert.equal(contactLabel({channel:'Instagram',contact_id:'12345678901'}),'Instagram user …8901');
 assert.equal(contactLabel({channel:'Facebook',contact_id:'1',contact_name:' Jane '}),'Jane');
 assert.match(windowNote({closes_at:new Date(Date.now()+90*60000).toISOString()}),/closes in 1 h/);
 assert.match(windowNote({closes_at:new Date(Date.now()-1).toISOString()}),/More than 24 hours/);
 const list=[{channel:'WhatsApp',contact_id:'1',contact_name:'Ann',unread:2,last_body:'vat'},{channel:'Facebook',contact_id:'2',contact_name:'Bob',unread:0,last_body:'paye',client_name:'Fictional Ltd'}];
 assert.deepEqual(filterConversations(list,'Unread','').map(c=>c.contact_name),['Ann']);
 assert.deepEqual(filterConversations(list,'All','fictional').map(c=>c.contact_name),['Bob']);
 assert.equal(socialAllowed('INTERN'),false);assert.equal(socialAllowed('ADMIN'),false);assert.equal(socialAllowed('ASSISTANT'),true);
 for(const a of ['social_list','social_send','social_account_save','social_access_read','social_access_set','social_access_revoke'])assert.equal(areaForStaffAction(a),'communications');
 assert.deepEqual(rightsForRequest({action:'social_send'},'communications'),['social.view','social.create']);
 assert.ok(defaultActionRights('PARTNER').includes('social.connect'));assert.ok(!defaultActionRights('MANAGER').includes('social.connect'));
 assert.deepEqual(rightsForRequest({action:'social_access_set'},'communications'),['socialaccess.view','socialaccess.grant']);
 assert.ok(defaultActionRights('PARTNER').includes('socialaccess.grant'));assert.ok(!defaultActionRights('ASSISTANT').includes('socialaccess.grant'));
 assert.equal(read('staff-action-rights.mjs'),read('supabase/functions/staff-workspace-v12/staff-action-rights.mjs'),'browser and Edge copies stay identical');
 const index=read('supabase/functions/staff-workspace-v12/index.ts');
 assert.match(index,/const social=await socialAction\(tx,a,p\);if\(social!==undefined\)return social;/);
 assert.ok(index.indexOf('META_WEBHOOK_PATH.test')<index.indexOf("const origin=req.headers.get('origin')"),'the webhook is routed before the staff sign-in and origin checks');
 const ui=read('staff-messenger-social.mjs');
 assert.doesNotMatch(ui,/token_ciphertext|META_APP_SECRET/,'no secret reaches browser code');
 assert.match(ui,/Manage staff access/,'Partners can open the staff allowlist');
 assert.match(ui,/Read-only access/,'read-only staff are shown that replying is disabled');
 assert.doesNotMatch(read('staff-messenger.mjs'),/data-id="social">Social/,'client messages are separate from internal staff chat');
 assert.match(read('staff-messenger.mjs'),/staff-messenger-social\.mjs\?v=20261215-account-form-stability/,'the account form fix bypasses the cached module');
 assert.match(read('staff-suite.mjs'),/Client Inbox/,'staff can open a dedicated client inbox under Communications');
 assert.match(read('staff-settings-layout.mjs'),/appsChannelsCard:'integrations'/,'Apps & Channels has its own Settings entry');
 const sql=read('supabase/migrations/20261230150000_social_inbox_meta.sql');
 assert.doesNotMatch(sql,/GRANT SELECT ON erp_private\.social_accounts TO erp_api/,'token columns are never granted to the API role');
 const acl=read('supabase/migrations/20261231120000_partner_managed_social_access.sql');
 assert.match(acl,/social_staff_allowed/,'message access is checked by the database allowlist');
 assert.match(acl,/social_can_reply\(c\.firm_id\)/,'sending and conversation edits require reply access');
 assert.match(acl,/Only a Partner can manage Social inbox access/,'only Partners can grant and revoke access');
 assert.match(acl,/expires_on >= \(now\(\) AT TIME ZONE 'Africa\/Nairobi'\)::date/,'expired grants stop working in the database');
 const accountAcl=read('supabase/migrations/20270101090000_account_scoped_social_access.sql');
 assert.match(accountAcl,/social_account_allowed\(account_id,false\)/,'conversation access is enforced per connected account');
 assert.match(accountAcl,/social_staff_allowed\(s\.staff_id,a\.account_id,false\)/,'push notifications are scoped to authorized accounts');
 assert.match(accountAcl,/social_can_reply\(uuid\) FROM PUBLIC,anon,authenticated,service_role,erp_api/,'the unsafe firm-wide authorization helper is no longer callable by the API');
 assert.match(accountAcl,/social_access_set\(p_firm uuid/,'the Partner access form keeps the existing database function signature');
 assert.match(accountAcl,/WHERE account_id=p_firm/,'the Partner access form saves per-account grants');
});

test('an account form stays steady through refreshes and clears old credentials on channel change',async()=>{
 const dom=new JSDOM('<div id="layout"></div>'),doc=dom.window.document,layout=doc.querySelector('#layout');
 const request=async({action})=>action==='social_accounts_read'
  ? {accounts:[],can_manage:true,setup:{webhook:true,vault:true}}
  : action==='social_list' ? {conversations:[],can_manage:true,has_access:true,setup:{webhook:true,vault:true}}
   : {};
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const ui=createSocial({esc,request,notice:()=>{},data:()=>({me:{category_code:'PARTNER'},firms:[{firm_id:'acpa-id',firm_code:'ACPA',legal_name:'Alarcon Certified Public Accountants'}]}),onBack:()=>{}});
 ui.paint(layout);ui.bind(doc);await ui.openAccounts();
 layout.querySelector('[data-social="account-new"]').click();
 const form=layout.querySelector('#socialAccount');
 form.elements.display_name.value='ACPA WhatsApp';form.elements.external_id.value='1431351410069902';
 form.elements.business_account_id.value='1505224308117692';form.elements.access_token.value='test-system-user-token';
 form.elements.display_name.focus();
 await ui.refresh();await ui.refresh();
 assert.equal(layout.querySelector('#socialAccount'),form,'background refreshes do not replace the active form');
 assert.equal(doc.activeElement,form.elements.display_name,'typing focus remains in place');
 assert.equal(form.elements.display_name.value,'ACPA WhatsApp');
 assert.equal(form.elements.external_id.value,'1431351410069902');
 assert.equal(form.elements.business_account_id.value,'1505224308117692');
 assert.equal(form.elements.access_token.value,'test-system-user-token');
 assert.equal(form.elements.access_token.getAttribute('value'),null,'the token stays out of rendered markup');

 form.elements.channel.value='Facebook';form.elements.channel.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
 const switched=layout.querySelector('#socialAccount');
 assert.equal(switched.elements.channel.value,'Facebook');
 assert.equal(switched.elements.display_name.value,'','a channel change clears channel-specific account details');
 assert.equal(switched.elements.external_id.value,'');
 assert.equal(switched.elements.business_account_id.value,'');
 assert.equal(switched.elements.access_token.value,'','a token for the old channel is discarded');
});

