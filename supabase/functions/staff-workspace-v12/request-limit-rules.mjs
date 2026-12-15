// Request rate limit for the staff workspace server.
// Before this, every request from every staff member counted against ONE shared bucket of 2,000 per 15 minutes. The ERP checks for
// messages, calls and presence every few seconds, so a normal office day used that up and then everyone was refused at once, with
// the sign-in wording "Too many attempts". Now each signed-in person has their own bucket, and requests with no sign-in are counted
// per network address. Sign-in, password-setup and recovery keep their own, much stricter limits.
export const REQUEST_LIMIT_PER_PERSON=3000;   // per 15 minutes: about 3 requests a second, far above normal use (~200 to 500)
export const REQUEST_LIMIT_ANONYMOUS=300;     // per 15 minutes, per network address, for requests without a sign-in
export const REQUEST_LIMIT_MESSAGE='You are sending requests faster than the ERP allows. Wait a few minutes, then try again. Your work is not lost.';

const decodeSub=jwt=>{
 try{
  const part=String(jwt).split('.')[1];if(!part)return null;
  const claims=JSON.parse(atob(part.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-part.length%4)%4)));
  return typeof claims?.sub==='string'&&/^[0-9a-f-]{36}$/i.test(claims.sub)?claims.sub:null;
 }catch{return null;}
};
// Which bucket a request counts against. The token is not verified here (that happens next, for every action); a forged token only
// moves its sender into a bucket of their own, it never uses up anyone else's.
export function requestBucket(headers){
 const get=name=>headers.get(name)||'';
 const sub=decodeSub(get('authorization').replace(/^Bearer\s+/i,''));
 if(sub)return {key:'request-user:'+sub,max:REQUEST_LIMIT_PER_PERSON};
 const ip=(get('cf-connecting-ip')||get('x-real-ip')||get('x-forwarded-for').split(',')[0]||'unknown').trim().slice(0,64);
 return {key:'request-ip:'+ip,max:REQUEST_LIMIT_ANONYMOUS};
}
