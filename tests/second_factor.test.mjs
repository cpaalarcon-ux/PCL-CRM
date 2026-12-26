import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {JSDOM} from 'jsdom';
import {authFactors,createSecondFactor,newRecoveryCode,signInStep} from '../supabase/functions/staff-workspace-v12/second-factor.mjs';
import {createStaffSession} from '../staff-session.mjs';

const root=new URL('../',import.meta.url),id=()=>crypto.randomUUID();
const sha=async s=>crypto.createHash('sha256').update(s).digest('hex');
const jwt=claims=>'x.'+Buffer.from(JSON.stringify(claims)).toString('base64')+'.x';
const decode=token=>JSON.parse(Buffer.from(token.split('.')[1],'base64').toString());
const GOOD='123456';

test('who is asked for a second step',()=>{
 for(const role of ['PARTNER','MANAGER']){
  assert.equal(signInStep({role,enrolled:false,required:false}),null);
  assert.equal(signInStep({role,enrolled:false,required:true}),'enrol');
  assert.equal(signInStep({role,enrolled:true,required:false}),'code','an enrolled phone is always asked for');
 }
 for(const role of ['SUPERVISOR','ASSISTANT','INTERN'])assert.equal(signInStep({role,enrolled:false,required:true}),null,role+' keeps password sign-in');
 assert.match(newRecoveryCode(),/^([A-HJ-NP-Z2-9]{4}-){3}[A-HJ-NP-Z2-9]{4}$/);
});

test('two-step sign-in end to end against the real database rules',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 const tag=async(parts,...v)=>(await db.query(parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),''),v)).rows;
 tag.json=x=>JSON.stringify(x);
 const sql=Object.assign((...a)=>tag(...a),{json:tag.json,begin:async work=>{await db.exec('begin');try{const r=await work(tag);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}});
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);
  create table auth.mfa_factors(id uuid primary key,user_id uuid,factor_type text,status text,created_at timestamptz default clock_timestamp());
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 const dir=new URL('supabase/migrations/',root);
 for(const f of fs.readdirSync(dir).sort())await db.exec(fs.readFileSync(new URL(f,dir),'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 const F=id();await tag`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'TWOSTEP','Fictional firm')`;
 const people={};
 for(const role of ['PARTNER','MANAGER','ASSISTANT']){
  const a=people[role]={staff_id:id(),auth_user_id:id(),category_code:role};
  await tag`insert into auth.users(id) values(${a.auth_user_id})`;
  await tag`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before)
   values(${a.staff_id},${a.auth_user_id},${'QA-'+role},${'qa.'+role.toLowerCase()},${'Fictional '+role},${role},'Permanent','2035-12-31','Active',now()-interval '30 days')`;
  await tag`insert into erp_private.staff_firm_access(staff_id,firm_id) values(${a.staff_id},${F})`;
 }
 // Stands in for Supabase Auth: one good code, and the session's level rises only when it is given.
 const auth={
  enrol:async token=>{const f=id();await tag`insert into auth.mfa_factors(id,user_id,factor_type,status) values(${f},${decode(token).sub},'totp','unverified')`;return {id:f,secret:'JBSWY3DPEHPK3PXP'};},
  verify:async(token,factor,code)=>{if(code!==GOOD)throw Object.assign(Error('That code did not match.'),{status:400});await tag`update auth.mfa_factors set status='verified' where id=${factor}`;return {access_token:jwt({...decode(token),aal:'aal2'}),refresh_token:'r2'};},
  remove:async(user,factor)=>{await tag`delete from auth.mfa_factors where id=${factor} and user_id=${user}`;},
 };
 const attempts={},audit=[];
 const S=createSecondFactor({sql,auth,sha,decode,
  limit:async(key,max)=>{attempts[key]=(attempts[key]||0)+1;if(attempts[key]>max)throw Object.assign(Error('Too many attempts.'),{status:429});},
  logAdmin:async(tx,who,action,key,detail)=>{audit.push([action,JSON.stringify(detail)]);await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${who},current_user,'staff_access',${action},${key},${tx.json(detail)})`;},
  sessionReply:s=>({access_token:s.access_token,refresh_token:s.refresh_token,session_id:decode(s.access_token).session_id,expires_at:decode(s.access_token).exp})});
 const signIn=async role=>{
  const a=people[role],session=id(),claims={sub:a.auth_user_id,session_id:session,aal:'aal1',exp:Math.floor(Date.now()/1000)+3600};
  await tag`insert into auth.sessions(id,user_id) values(${session},${a.auth_user_id})`;
  const step=await S.stepFor(a);
  await tag`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at,second_factor) values(${session},${a.staff_id},now()+interval '1 hour',${step?'Pending':'Not needed'})`;
  return {step,id:{jwt:jwt(claims),claims}};
 };
 const opens=async s=>{await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify(s.id.claims)]);await db.exec('set local role erp_api');return !!(await db.query('select (erp_private.actor()).staff_id as x')).rows[0]?.x;}finally{await db.exec('rollback');}};
 const refused=(promise,status,pattern)=>assert.rejects(promise,e=>{assert.equal(e.status,status,e.stack);if(pattern)assert.match(e.message,pattern);return true;});

 // At release nothing changes for anyone.
 let manager=await signIn('MANAGER'),partner=await signIn('PARTNER'),assistant=await signIn('ASSISTANT');
 for(const s of [manager,partner,assistant]){assert.equal(s.step,null);assert.equal(await opens(s),true);}
 // It cannot be made compulsory by a Partner who has not proved their own phone, nor by anyone else.
 await refused(S.setPolicy(partner.id,{required:true},async()=>{}),409,/own account first/);
 await refused(S.setPolicy(manager.id,{required:true},async()=>{}),403);
 await refused(S.start(assistant.id),403);await refused(S.status(assistant.id),403);

 // The Partner enrols from the workspace.
 const setup=await S.start(partner.id);
 assert.match(setup.uri,/^otpauth:\/\/totp\/PCL%20Nexus%3Aqa\.partner\?secret=JBSWY3DPEHPK3PXP&issuer=PCL%20Nexus/);
 await S.start(partner.id);assert.equal((await tag`select count(*)::int n from auth.mfa_factors`)[0].n,1,'an abandoned setup is replaced');
 await refused(S.verify(partner.id,{code:'12345'}),400);await refused(S.verify(partner.id,{code:'000000'}),400);
 const enrolled=await S.verify(partner.id,{code:'123 456'});
 assert.equal(enrolled.recovery_codes.length,10);assert.equal(new Set(enrolled.recovery_codes).size,10);
 assert.equal(enrolled.session_id,partner.id.claims.session_id);assert.equal(await opens(partner),true);
 await refused(S.start(partner.id),409,/already set up/);
 const stored=JSON.stringify(await tag`select * from erp_private.second_factor_recovery_codes`);
 for(const code of enrolled.recovery_codes)assert.ok(!stored.includes(code)&&!stored.includes(code.replaceAll('-','')),'only fingerprints are stored');

 // From now on the Partner is asked for a code, and the password alone opens nothing.
 let next=await signIn('PARTNER');assert.equal(next.step,'code');assert.equal(await opens(next),false,'a password alone does not open the workspace');
 for(const blocked of [()=>S.status(next.id),()=>S.newCodes(next.id),()=>S.setPolicy(next.id,{required:true},async()=>{}),()=>S.reset(next.id,{staff_id:people.MANAGER.staff_id},async()=>{})])await refused(blocked(),401);
 await refused(S.start(next.id),409,/already set up/);
 assert.equal((await S.verify(next.id,{code:GOOD})).recovery_codes,undefined);assert.equal(await opens(next),true);
 // The access API role cannot read or change any of this directly.
 for(const q of ['select * from erp_private.second_factor_policy','select * from erp_private.second_factor_recovery_codes',"update erp_private.pilot_sessions set second_factor='Passed'"]){await db.exec('begin;set local role erp_api');await assert.rejects(db.query(q),/permission denied/);await db.exec('rollback');}

 // Turning it on: people already signed in keep their session for up to 12 hours; new sign-ins must enrol.
 await S.setPolicy(next.id,{required:true},async()=>{});await S.setPolicy(next.id,{required:true},async()=>{});
 assert.equal(await opens(manager),true,'current work is not cut off');
 await tag`update erp_private.second_factor_policy set required_since=now()-interval '13 hours'`;
 await tag`update erp_private.pilot_sessions set issued_at=now()-interval '14 hours' where session_id=${manager.id.claims.session_id}`;
 assert.equal(await opens(manager),false,'the old session ends after 12 hours');assert.equal(await opens(assistant),true);
 manager=await signIn('MANAGER');assert.equal(manager.step,'enrol');assert.equal(await opens(manager),false);
 assert.equal((await signIn('ASSISTANT')).step,null);
 await S.start(manager.id);const codes=(await S.verify(manager.id,{code:GOOD})).recovery_codes;assert.equal(await opens(manager),true);

 // Lost phone, with a recovery code: works once, only after the password, and only leads to a new enrolment.
 const other=manager;manager=await signIn('MANAGER');
 await refused(S.recover(manager.id,{recovery_code:'AAAA-AAAA-AAAA-AAAA'}),400,/not valid/);
 await refused(S.recover(manager.id,{recovery_code:enrolled.recovery_codes[0]}),400,/not valid/);
 assert.deepEqual(await S.recover(manager.id,{recovery_code:codes[0].toLowerCase()}),{second_factor:{step:'enrol'}});
 assert.equal(await opens(manager),false,'a recovery code alone does not open the workspace');assert.equal(await opens(other),false,'other sessions are signed out');
 await S.start(manager.id);const fresh=(await S.verify(manager.id,{code:GOOD})).recovery_codes;assert.equal(await opens(manager),true);
 await refused(S.recover(manager.id,{recovery_code:fresh[0]}),409);
 const again=await signIn('MANAGER');await refused(S.recover(again.id,{recovery_code:codes[1]}),400,/not valid/);

 // If removing the old phone fails, the recovery code is not used up.
 const remove=auth.remove;auth.remove=async()=>{throw Error('Auth unavailable');};
 await assert.rejects(S.recover(again.id,{recovery_code:fresh[0]}),/Auth unavailable/);auth.remove=remove;
 assert.equal((await tag`select count(*)::int n from erp_private.second_factor_recovery_codes where staff_id=${people.MANAGER.staff_id} and used_at is null`)[0].n,10);

 // Lost phone and codes: a Partner resets it. Managers cannot, and nobody resets their own.
 await refused(S.reset(manager.id,{staff_id:people.PARTNER.staff_id},async()=>{}),403);
 await refused(S.reset(next.id,{staff_id:people.PARTNER.staff_id},async()=>{}),403,/recovery codes/);
 await refused(S.reset(next.id,{staff_id:people.MANAGER.staff_id},async()=>{throw Object.assign(Error('off'),{status:403});}),403);
 assert.equal(await opens(manager),true);
 await S.reset(next.id,{staff_id:people.MANAGER.staff_id},async()=>{});
 assert.equal(await opens(manager),false);assert.equal((await signIn('MANAGER')).step,'enrol');
 const status=await S.status(next.id);
 assert.deepEqual(status.staff.map(x=>[x.category_code,x.enrolled]),[['PARTNER',true],['MANAGER',false]]);assert.equal(status.recovery_codes_left,10);
 const replaced=(await S.newCodes(next.id)).recovery_codes;assert.ok(!replaced.includes(enrolled.recovery_codes[0]));

 // Guessing is limited, across sign-ins, and the audit trail never holds a code.
 for(const key of Object.keys(attempts))delete attempts[key];
 for(let i=0;i<10;i++)await refused(S.verify((await signIn('PARTNER')).id,{code:'000000'}),400);
 await refused(S.verify((await signIn('PARTNER')).id,{code:GOOD}),429);
 assert.deepEqual([...new Set(audit.map(x=>x[0]))],['SECOND_FACTOR_ENROLLED','SECOND_FACTOR_REQUIRED','SECOND_FACTOR_RECOVERY_USED','SECOND_FACTOR_RESET','SECOND_FACTOR_CODES_REPLACED']);
 for(const code of [...enrolled.recovery_codes,...codes,...fresh,...replaced,GOOD])assert.ok(!JSON.stringify(audit).includes(code));
 await S.setPolicy(next.id,{required:false},async()=>{});assert.equal((await signIn('MANAGER')).step,null);
});

test('Supabase Auth calls: a wrong code is explained, other failures stay generic',async()=>{
 const calls=[],replies=[[200,{id:'factor',totp:{secret:'S'}}],[200,{id:'challenge'}],[422,{error_code:'mfa_verification_failed'}],[500,{msg:'internal detail'}]];
 const auth=authFactors({url:'https://auth.test',publicKey:'public',admin:null,fetch:async(url,o)=>{calls.push([url,JSON.parse(o.body),o.headers.Authorization]);const [status,body]=replies.shift();return Response.json(body,{status});}});
 assert.deepEqual(await auth.enrol('token'),{id:'factor',secret:'S'});
 await assert.rejects(auth.verify('token','factor',GOOD),e=>e.status===400&&/did not match/.test(e.message));
 assert.deepEqual(calls.map(c=>c[0]),['https://auth.test/auth/v1/factors','https://auth.test/auth/v1/factors/factor/challenge','https://auth.test/auth/v1/factors/factor/verify']);
 assert.deepEqual(calls[2][1],{challenge_id:'challenge',code:GOOD});assert.ok(calls.every(c=>c[2]==='Bearer token'));
 await assert.rejects(auth.enrol('token'),e=>e.status===undefined&&!/internal detail/.test(e.message));
});

test('renewed tokens stay on the same session',()=>{
 const store={},storage={getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v;},removeItem:k=>{delete store[k];}};
 const s=createStaffSession({storage,send:async()=>({})}),bundle={access_token:'a',refresh_token:'r',session_id:'one',expires_at:9e9};
 s.start(bundle);s.renew({...bundle,access_token:'b'});assert.equal(JSON.parse(store['pcl-staff-session-v2']).access_token,'b');
 assert.throws(()=>s.renew({...bundle,session_id:'two'}),/could not be renewed/);
});

test('the sign-in page saves a session only after the code, and shows recovery codes once',async t=>{
 const dom=new JSDOM(fs.readFileSync(new URL('staff-pilot.html',root),'utf8'),{url:'https://example.test/staff-pilot'});t.after(()=>dom.window.close());
 for(const key of ['document','FormData'])globalThis[key]=dom.window[key];
 const {completeSecondFactor}=await import('../staff-second-factor.mjs');
 const host=document.querySelector('#secondFactor'),notices=[],calls=[];
 const settle=()=>new Promise(r=>setTimeout(r,5));
 const submit=async(name,value)=>{host.querySelector(`[name=${name}]`).value=value;host.querySelector('form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await settle();};
 const replies={second_factor_start:()=>({secret:'JBSWY3DPEHPK3PXP',uri:'otpauth://totp/x?secret=JBSWY3DPEHPK3PXP'}),second_factor_recover:()=>({second_factor:{step:'enrol'}}),
  second_factor_verify:p=>{if(p.code!==GOOD)throw Object.assign(Error('That code did not match.'),{status:400});return {access_token:'level2',recovery_codes:['ABCD-EFGH-JKLM-NPQR']};},logout:()=>({})};
 const run=step=>{const state={};completeSecondFactor({host,step,session:{access_token:'level1'},notice:(...a)=>notices.push(a),send:async(p,o)=>{calls.push([p.action,o.headers.Authorization]);return replies[p.action](p);}}).then(r=>{state.done=true;state.result=r;});return state;};
 const flow=run('code');
 host.querySelector('[data-lost-phone]').click();await submit('recovery_code','ABCD');
 assert.ok(host.querySelector('.second-factor-qr svg'));assert.match(host.textContent,/JBSW Y3DP/);
 await submit('code','000000');assert.deepEqual(notices.at(-1),['That code did not match.',true]);assert.equal(flow.done,undefined);
 await submit('code',GOOD);assert.match(host.textContent,/ABCD-EFGH-JKLM-NPQR/);assert.equal(flow.done,undefined,'waits until the codes are saved');
 const done=host.querySelector('[data-codes-done]'),saved=host.querySelector('[data-codes-saved]');assert.equal(done.disabled,true);
 saved.checked=true;saved.dispatchEvent(new dom.window.Event('change'));done.click();await settle();
 assert.deepEqual(flow.result,{access_token:'level2'});assert.equal(host.hidden,true);assert.equal(host.textContent,'');
 const stopped=run('code');host.querySelector('[data-second-factor-cancel]').click();await settle();
 assert.equal(stopped.result,null);assert.deepEqual(calls.at(-1),['logout','Bearer level1']);
});

test('the Access & rights panel sets up a phone, then lets a Partner require it and reset a lost phone',async t=>{
 const dom=new JSDOM('<section id="host"></section>',{url:'https://example.test/'});t.after(()=>dom.window.close());
 for(const key of ['document','FormData'])globalThis[key]=dom.window[key];
 const {mountSecondFactorPanel,secondFactorHost}=await import('../staff-second-factor.mjs');
 assert.equal(secondFactorHost('ASSISTANT'),'');assert.match(secondFactorHost('MANAGER'),/secondFactorHost/);
 const host=document.querySelector('#host'),calls=[],renewed=[],settle=()=>new Promise(r=>setTimeout(r,5)),click=async s=>{host.querySelector(s).click();await settle();};
 const state={staff_id:'p',enrolled:false,recovery_codes_left:0,required_since:null,can_manage:true,staff:[{staff_id:'p',full_name:'Fictional Partner',category_code:'PARTNER',enrolled:false},{staff_id:'m',full_name:'Fictional <b>Manager</b>',category_code:'MANAGER',enrolled:true}]};
 const request=async p=>{calls.push(p);
  if(p.action==='second_factor_status')return structuredClone(state);
  if(p.action==='second_factor_start')return {secret:'JBSWY3DPEHPK3PXP',uri:'otpauth://totp/x'};
  if(p.action==='second_factor_verify'){state.enrolled=state.staff[0].enrolled=true;state.recovery_codes_left=10;return {access_token:'level2',recovery_codes:['ABCD-EFGH-JKLM-NPQR']};}
  if(p.action==='second_factor_policy'){state.required_since=p.required?'2027-01-05T08:00:00Z':null;return {};}
  if(p.action==='second_factor_reset')state.staff[1].enrolled=false;return {ok:true};};
 await mountSecondFactorPanel(host,{request,renewSession:s=>renewed.push(s)});
 assert.ok(!host.querySelector('td b'),'names are escaped');
 await click('[data-set-up]');host.querySelector('[name=code]').value=GOOD;host.querySelector('form').dispatchEvent(new dom.window.Event('submit',{cancelable:true}));await settle();
 assert.deepEqual(renewed,[{access_token:'level2'}]);assert.match(host.textContent,/ABCD-EFGH/);
 host.querySelector('[data-codes-saved]').checked=true;host.querySelector('[data-codes-saved]').dispatchEvent(new dom.window.Event('change'));await click('[data-codes-done]');
 assert.doesNotMatch(host.textContent,/ABCD-EFGH/);assert.match(host.textContent,/Recovery codes left: 10/);
 await click('[data-policy]');assert.ok(!calls.some(c=>c.action==='second_factor_policy'),'asks once more first');
 await click('[data-yes]');assert.match(host.textContent,/since 5 Jan 2027/);
 assert.equal(host.querySelectorAll('[data-reset]').length,1,'nobody resets their own phone');
 await click('[data-reset]');await click('[data-yes]');assert.deepEqual(calls.filter(c=>c.action==='second_factor_reset'),[{action:'second_factor_reset',staff_id:'m'}]);
});
