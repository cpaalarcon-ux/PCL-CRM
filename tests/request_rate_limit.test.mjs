// The server's request limit: one bucket per signed-in person, not one bucket shared by the whole firm.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {requestBucket,REQUEST_LIMIT_PER_PERSON,REQUEST_LIMIT_ANONYMOUS,REQUEST_LIMIT_MESSAGE,networkAddress,beforeSignInBucket,SIGN_IN_LIMIT_PER_ADDRESS,SIGN_IN_LIMIT_PER_LOGIN} from '../supabase/functions/staff-workspace-v12/request-limit-rules.mjs';
const jwt=sub=>'h.'+Buffer.from(JSON.stringify({sub})).toString('base64url')+'.s';
const H=o=>new Headers(o);

test('each signed-in person has their own request bucket',()=>{
 const a='11111111-2222-4333-8444-555555555555',b='66666666-7777-4888-8999-000000000000';
 assert.deepEqual(requestBucket(H({authorization:'Bearer '+jwt(a)})),{key:'request-user:'+a,max:REQUEST_LIMIT_PER_PERSON});
 assert.notEqual(requestBucket(H({authorization:'Bearer '+jwt(a)})).key,requestBucket(H({authorization:'Bearer '+jwt(b)})).key);
 assert.ok(REQUEST_LIMIT_PER_PERSON>=4*500,'room for a busy day: Messenger, calls and presence polling use roughly 200 to 500 per 15 minutes');
});

test('requests without a sign-in, or with a broken token, count per network address with a lower limit',()=>{
 assert.deepEqual(requestBucket(H({'cf-connecting-ip':'41.90.1.2'})),{key:'request-ip:41.90.1.2',max:REQUEST_LIMIT_ANONYMOUS});
 assert.equal(requestBucket(H({'x-forwarded-for':'41.90.1.3, 10.0.0.1'})).key,'request-ip:41.90.1.3');
 assert.equal(requestBucket(H({authorization:'Bearer not-a-token','x-forwarded-for':'41.90.1.4'})).key,'request-ip:41.90.1.4');
 assert.equal(requestBucket(H({authorization:'Bearer '+jwt('not-a-uuid')})).key,'request-ip:unknown');
});

test('the shared firm-wide bucket is gone and the message no longer reads like a failed sign-in',()=>{
 const index=fs.readFileSync(new URL('../supabase/functions/staff-workspace-v12/index.ts',import.meta.url),'utf8');
 assert.doesNotMatch(index,/request-global/);
 assert.match(index,/[ ,]rate=requestBucket\(req\.headers\);await limit\(rate\.key,rate\.max,sql,REQUEST_LIMIT_MESSAGE\)/);
 assert.match(index,/await limit\('login:'\+user\+'@'\+address,SIGN_IN_LIMIT_PER_ADDRESS\);\s*await limit\('login:'\+user,SIGN_IN_LIMIT_PER_LOGIN\)/,'sign-in keeps its strict limit');
 assert.doesNotMatch(REQUEST_LIMIT_MESSAGE,/attempts/i);
});

// A busy office in the real limiter query: ten staff, each with the ERP open for 15 minutes (Messenger list and call checks every
// 15 seconds, call checks every 3 seconds when the live connection drops, presence every minute) and chatting: about 500 requests each.
test('load: ten staff chatting for 15 minutes are never refused; one runaway browser only stops itself',async t=>{
 const {createRequire}=await import('node:module');
 const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('create schema erp_private;create table erp_private.auth_limits(bucket_hash text primary key,window_start timestamptz not null,attempts integer not null)');
 const index=fs.readFileSync(new URL('../supabase/functions/staff-workspace-v12/index.ts',import.meta.url),'utf8');
 const query=index.match(/await db`(insert into erp_private\.auth_limits[\s\S]*?returning attempts)`/)[1].replace('${hash}','$1');
 const hit=async(key,max)=>{const {rows:[r]}=await db.query(query,[key]);return r.attempts<=max;};
 const staff=Array.from({length:10},(_,i)=>`0000000${i}-2222-4333-8444-555555555555`);
 const PER_PERSON=500;
 let refusedNew=0,refusedOld=0;
 for(let n=0;n<PER_PERSON;n++)for(const sub of staff){
  const b=requestBucket(H({authorization:'Bearer '+jwt(sub)}));
  if(!await hit(b.key,b.max))refusedNew++;
  if(!await hit('request-global',2000))refusedOld++;
 }
 assert.equal(refusedNew,0,'no one is refused with a bucket per person');
 assert.equal(refusedOld,10*PER_PERSON-2000,'the old shared bucket refused everyone after the first 2,000 requests');
 // A runaway browser (stuck in a loop) uses up only its own bucket; a colleague keeps working.
 const loop=requestBucket(H({authorization:'Bearer '+jwt('99999999-2222-4333-8444-555555555555')}));
 let stopped=0;for(let n=0;n<REQUEST_LIMIT_PER_PERSON+50;n++)if(!await hit(loop.key,loop.max))stopped++;
 assert.equal(stopped,50);
 const colleague=requestBucket(H({authorization:'Bearer '+jwt(staff[0])}));
 assert.equal(await hit(colleague.key,colleague.max),true);
});

test('actions that work before sign-in always count against the network address',()=>{
 const h=H({authorization:'Bearer '+jwt('11111111-2222-4333-8444-555555555555'),'cf-connecting-ip':'41.90.1.2'}),counted=requestBucket(h).key;
 for(const action of ['login','setup','setup_status','request_partner_recovery','refresh_session'])
  assert.deepEqual(beforeSignInBucket(action,h,counted),{key:'request-ip:41.90.1.2',max:REQUEST_LIMIT_ANONYMOUS},action);
 assert.equal(beforeSignInBucket('workspace_landing',h,counted),null,'signed-in work is not counted twice');
 const anonymous=H({'cf-connecting-ip':'41.90.1.2'});
 assert.equal(beforeSignInBucket('login',anonymous,requestBucket(anonymous).key),null,'an anonymous request is counted once');
 const index=fs.readFileSync(new URL('../supabase/functions/staff-workspace-v12/index.ts',import.meta.url),'utf8');
 assert.ok(index.indexOf('beforeSignInBucket(p.action')<index.indexOf("p.action==='login')result="),'the check runs before any sign-in work');
});

test('one address cannot use up a colleague\'s sign-in attempts, and one IPv6 network counts as one address',()=>{
 assert.ok(SIGN_IN_LIMIT_PER_ADDRESS<=12);assert.ok(SIGN_IN_LIMIT_PER_LOGIN>=5*SIGN_IN_LIMIT_PER_ADDRESS&&SIGN_IN_LIMIT_PER_LOGIN<=100);
 const at=ip=>networkAddress(H({'cf-connecting-ip':ip}));
 assert.equal(at('2C0F:FE38:0001:0002:aaaa::1'),'2c0f:fe38:1:2::/64');
 assert.equal(at('2c0f:fe38:1:2:3:4:5:6'),at('2c0f:fe38:1:2::9'));
 assert.notEqual(at('2c0f:fe38:1:3::9'),at('2c0f:fe38:1:2::9'));
 assert.equal(at('2c0f::1'),'2c0f:0:0:0::/64');
 assert.equal(at('::ffff:41.90.1.2'),'::ffff:41.90.1.2');
});
