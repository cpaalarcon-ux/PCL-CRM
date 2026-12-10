// The server's request limit: one bucket per signed-in person, not one bucket shared by the whole firm.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {requestBucket,REQUEST_LIMIT_PER_PERSON,REQUEST_LIMIT_ANONYMOUS,REQUEST_LIMIT_MESSAGE} from '../supabase/functions/staff-workspace-v12/request-limit-rules.mjs';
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
 assert.match(index,/const rate=requestBucket\(req\.headers\);await limit\(rate\.key,rate\.max,sql,REQUEST_LIMIT_MESSAGE\)/);
 assert.match(index,/await limit\('login:'\+user,12\)/,'sign-in keeps its strict limit');
 assert.doesNotMatch(REQUEST_LIMIT_MESSAGE,/attempts/i);
});
