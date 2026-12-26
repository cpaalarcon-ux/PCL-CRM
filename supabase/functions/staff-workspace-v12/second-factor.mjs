// Two-step sign-in (authenticator app) for Partners and Managers.
// Supabase Auth keeps the authenticator secret and checks each code. This module decides who needs the step, records the
// result on the staff session (erp_private.actor() refuses a session still marked Pending), and handles recovery.
import {fail,uuid} from './validation.mjs';

export const SECOND_FACTOR_ROLES=['PARTNER','MANAGER'];
const RECOVERY_CODES=10;
const ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 characters, no I, O, 0 or 1

// An enrolled phone is always asked for. Without one, Partners and Managers must enrol once the requirement is on.
export function signInStep({role,enrolled,required}){
 if(enrolled)return 'code';
 return required&&SECOND_FACTOR_ROLES.includes(role)?'enrol':null;
}
export function newRecoveryCode(random=n=>crypto.getRandomValues(new Uint8Array(n))){
 return Array.from(random(16),b=>ALPHABET[b%32]).join('').replace(/(.{4})(?=.)/g,'$1-');
}
const plainRecoveryCode=value=>{
 const code=typeof value==='string'?value.toUpperCase().replace(/[^A-Z0-9]/g,''):'';
 if(code.length!==16)fail(400,'Enter the full recovery code: four groups of four characters.');
 return code;
};
const authenticatorUri=(login,secret)=>`otpauth://totp/${encodeURIComponent('PCL Nexus:'+login)}?secret=${encodeURIComponent(secret)}&issuer=PCL%20Nexus&algorithm=SHA1&digits=6&period=30`;

// Supabase Auth calls. Enrolment and code checks run as the signed-in person; removal needs the server key.
export function authFactors({url,publicKey,admin,fetch:send=fetch}){
 async function call(path,jwt,body){
  const response=await send(url+'/auth/v1/factors'+path,{method:'POST',headers:{'Content-Type':'application/json',apikey:publicKey,Authorization:'Bearer '+jwt},body:JSON.stringify(body)});
  const result=await response.json().catch(()=>({}));
  if(response.ok)return result;
  const code=result.error_code||result.code;
  if(response.status===429)fail(429,'Too many attempts. Wait a few minutes before trying again.');
  if(['mfa_verification_failed','mfa_verification_rejected','mfa_challenge_expired'].includes(code))fail(400,'That code did not match. Check that your phone’s time is set automatically, then enter the newest code.');
  if(['mfa_totp_enroll_not_enabled','mfa_totp_verify_not_enabled'].includes(code))fail(503,'Authenticator codes are switched off in this environment. Tell your ERP Manager.');
  throw new Error('Second factor request failed');
 }
 return {
  enrol:async jwt=>{const f=await call('',jwt,{factor_type:'totp',friendly_name:'PCL Nexus authenticator',issuer:'PCL Nexus'});return {id:f.id,secret:f.totp.secret};},
  verify:async(jwt,factorId,code)=>{const c=await call(`/${factorId}/challenge`,jwt,{});return call(`/${factorId}/verify`,jwt,{challenge_id:c.id,code});},
  remove:async(userId,factorId)=>{const r=await admin.auth.admin.mfa.deleteFactor({id:factorId,userId});if(r.error)throw new Error('Second factor removal failed');},
 };
}

export function createSecondFactor({sql,auth,limit,logAdmin,sha,decode,sessionReply}){
 const factors=(db,userId)=>db`select id,status::text as status from auth.mfa_factors where user_id=${userId}::uuid and factor_type::text='totp' order by created_at`;
 const requiredSince=async db=>(await db`select required_since from erp_private.second_factor_policy`)[0]?.required_since||null;
 // The caller's own session, before the second factor is passed. identity() has already checked the token and idle limit.
 async function own(id,db=sql){
  const [me]=await db`select s.staff_id,s.login_id,s.category_code,s.auth_user_id,p.second_factor
   from erp_private.pilot_sessions p join erp_private.staff_members s using(staff_id)
   where p.session_id=${id.claims.session_id}::uuid and s.auth_user_id=${id.claims.sub}::uuid and p.revoked_at is null`;
  if(!me)fail(401,'Your session is inactive or expired. Sign in again.');
  return me;
 }
 // Runs work as a fully signed-in Partner or Manager. actor() enforces the session and second-factor rules.
 async function signedIn(id,work,roles=SECOND_FACTOR_ROLES){
  return sql.begin(async tx=>{
   await tx`select set_config('request.jwt.claims',${JSON.stringify(id.claims)},true)`;
   const [a]=await tx`select (erp_private.actor()).*`;
   if(!a?.staff_id)fail(401,'Your account is not active.');
   if(!roles.includes(a.category_code))fail(403,'This record or action is not available to your account.');
   return work(tx,a);
  });
 }
 async function replaceCodes(tx,staffId){
  const codes=Array.from({length:RECOVERY_CODES},()=>newRecoveryCode());
  await tx`delete from erp_private.second_factor_recovery_codes where staff_id=${staffId}`;
  for(const code of codes)await tx`insert into erp_private.second_factor_recovery_codes(code_hash,staff_id) values(${await sha(staffId+':'+plainRecoveryCode(code))},${staffId})`;
  return codes;
 }
 const revokeOthers=(tx,staffId,sessionId)=>tx`update erp_private.pilot_sessions set revoked_at=now() where staff_id=${staffId} and session_id<>${sessionId}::uuid and revoked_at is null`;

 async function stepFor(staff){
  const enrolled=(await factors(sql,staff.auth_user_id)).some(f=>f.status==='verified');
  return signInStep({role:staff.category_code,enrolled,required:!!await requiredSince(sql)});
 }
 async function start(id){
  const me=await own(id);
  if(me.second_factor!=='Pending'&&!SECOND_FACTOR_ROLES.includes(me.category_code))fail(403,'Two-step sign-in is for Partners and Managers at present.');
  await limit('second-factor-start:'+me.staff_id,10);
  const existing=await factors(sql,me.auth_user_id);
  if(existing.some(f=>f.status==='verified'))fail(409,'Two-step sign-in is already set up on this account.');
  for(const f of existing)await auth.remove(me.auth_user_id,f.id); // an earlier setup that was never finished
  const factor=await auth.enrol(id.jwt);
  return {secret:factor.secret,uri:authenticatorUri(me.login_id,factor.secret)};
 }
 async function verify(id,p){
  const code=String(p.code??'').replace(/\s/g,'');
  if(!/^\d{6}$/.test(code))fail(400,'Enter the 6-digit code from your authenticator app.');
  const me=await own(id);
  await limit('second-factor:'+me.staff_id,10);
  const existing=await factors(sql,me.auth_user_id),enrolled=existing.find(f=>f.status==='verified'),factor=enrolled||existing.at(-1);
  if(!factor)fail(409,'Set up your authenticator app first.');
  const session=await auth.verify(id.jwt,factor.id,code),claims=decode(session.access_token);
  if(claims.aal!=='aal2'||claims.sub!==id.claims.sub||claims.session_id!==id.claims.session_id)fail(401,'Your session could not be confirmed. Sign in again.');
  const recovery_codes=await sql.begin(async tx=>{
   const passed=await tx`update erp_private.pilot_sessions set second_factor='Passed',expires_at=to_timestamp(${claims.exp})
    where session_id=${claims.session_id}::uuid and staff_id=${me.staff_id} and revoked_at is null returning session_id`;
   if(!passed.length)fail(401,'Your session is inactive or expired. Sign in again.');
   if(enrolled)return null;
   await revokeOthers(tx,me.staff_id,claims.session_id);
   await logAdmin(tx,me.auth_user_id,'SECOND_FACTOR_ENROLLED',me.staff_id,{method:'authenticator_app'});
   return replaceCodes(tx,me.staff_id);
  });
  return {...sessionReply(session),...(recovery_codes?{recovery_codes}:{})};
 }
 // A lost phone: the password plus one unused recovery code removes the old phone. A new one must be enrolled before the workspace opens.
 async function recover(id,p){
  const code=plainRecoveryCode(p.recovery_code),me=await own(id);
  if(me.second_factor!=='Pending')fail(409,'Sign out, then sign in again to use a recovery code.');
  await limit('second-factor:'+me.staff_id,10);
  await sql.begin(async tx=>{
   const used=await tx`update erp_private.second_factor_recovery_codes set used_at=now()
    where code_hash=${await sha(me.staff_id+':'+code)} and staff_id=${me.staff_id} and used_at is null returning code_hash`;
   if(!used.length)fail(400,'That recovery code is not valid or was already used.');
   await revokeOthers(tx,me.staff_id,id.claims.session_id);
   await logAdmin(tx,me.auth_user_id,'SECOND_FACTOR_RECOVERY_USED',me.staff_id,{method:'recovery_code'});
   for(const f of await factors(tx,me.auth_user_id))await auth.remove(me.auth_user_id,f.id);
  });
  return {second_factor:{step:'enrol'}};
 }
 async function status(id){
  return signedIn(id,async(tx,a)=>{
   const enrolled=(await factors(tx,a.auth_user_id)).some(f=>f.status==='verified');
   const [codes]=await tx`select count(*)::int as n from erp_private.second_factor_recovery_codes where staff_id=${a.staff_id} and used_at is null`;
   const staff=a.category_code!=='PARTNER'?[]:await tx`select s.staff_id,s.full_name,s.category_code,
     exists(select 1 from auth.mfa_factors f where f.user_id=s.auth_user_id and f.factor_type::text='totp' and f.status::text='verified') as enrolled
    from erp_private.staff_members s where s.category_code=any(${SECOND_FACTOR_ROLES}::text[]) and s.deleted_at is null and s.access_status<>'Inactive'
    order by s.category_code desc,s.full_name`;
   return {staff_id:a.staff_id,enrolled,recovery_codes_left:codes.n,required_since:await requiredSince(tx),can_manage:a.category_code==='PARTNER',staff};
  });
 }
 const passedNow=async(tx,id,message)=>{
  const [p]=await tx`select second_factor from erp_private.pilot_sessions where session_id=${id.claims.session_id}::uuid`;
  if(p?.second_factor!=='Passed')fail(409,message);
 };
 async function newCodes(id){
  return signedIn(id,async(tx,a)=>{
   await passedNow(tx,id,'Set up two-step sign-in first.');
   await logAdmin(tx,a.auth_user_id,'SECOND_FACTOR_CODES_REPLACED',a.staff_id,{codes:RECOVERY_CODES});
   return {recovery_codes:await replaceCodes(tx,a.staff_id)};
  });
 }
 // A Partner clears another person's lost phone. `authorise` applies the area and function rights set for that Partner.
 async function reset(id,p,authorise){
  const staffId=uuid(p.staff_id);
  return signedIn(id,async(tx,a)=>{
   await authorise(tx,a);
   if(staffId===a.staff_id)fail(403,'Use one of your recovery codes to replace your own phone.');
   const [s]=await tx`select staff_id,auth_user_id from erp_private.staff_members where staff_id=${staffId} and deleted_at is null for update`;
   const existing=s?.auth_user_id?await factors(tx,s.auth_user_id):[];
   if(!existing.some(f=>f.status==='verified'))fail(409,'This person has not set up two-step sign-in.');
   await tx`update erp_private.staff_members set sessions_invalid_before=now() where staff_id=${staffId}`;
   await tx`update erp_private.pilot_sessions set revoked_at=now() where staff_id=${staffId} and revoked_at is null`;
   await tx`delete from erp_private.second_factor_recovery_codes where staff_id=${staffId}`;
   await logAdmin(tx,a.auth_user_id,'SECOND_FACTOR_RESET',staffId,{reset_by_staff_id:a.staff_id});
   for(const f of existing)await auth.remove(s.auth_user_id,f.id);
   return {ok:true};
  },['PARTNER']);
 }
 async function setPolicy(id,p,authorise){
  if(typeof p.required!=='boolean')fail(400,'Choose whether two-step sign-in is required.');
  return signedIn(id,async(tx,a)=>{
   await authorise(tx,a);
   // Only someone who has just proved their own phone works can change this, so a Partner cannot lock themselves out by turning it on.
   await passedNow(tx,id,'Set up two-step sign-in on your own account first.');
   const before=await requiredSince(tx);
   if(!!before!==p.required){
    if(p.required)await tx`insert into erp_private.second_factor_policy(changed_by) values(${a.staff_id})`;
    else await tx`delete from erp_private.second_factor_policy`;
    await logAdmin(tx,a.auth_user_id,p.required?'SECOND_FACTOR_REQUIRED':'SECOND_FACTOR_NOT_REQUIRED','second_factor_policy',{required:p.required,roles:SECOND_FACTOR_ROLES},{required:!!before});
   }
   return {required_since:await requiredSince(tx)};
  },['PARTNER']);
 }
 return {stepFor,start,verify,recover,status,newCodes,reset,setPolicy};
}
