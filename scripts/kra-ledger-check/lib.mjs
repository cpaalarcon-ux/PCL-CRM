export const API=process.env.M_API||'http://localhost:8000',KEY=process.env.M_KEY||'a',ORIGIN=process.env.M_ORIGIN||'http://localhost';
const cred=r=>({login:process.env[`UAT_${r}_LOGIN`]||r.toLowerCase(),password:process.env[`UAT_${r}_PASSWORD`]||'local-pass'});
export const S={},results=[];
export async function post(role,payload){const f=payload instanceof FormData;const h={apikey:KEY,'x-erp-activity-age-ms':'0',Origin:ORIGIN,...(f?{}:{'Content-Type':'application/json'}),...(role?{Authorization:'Bearer '+S[role].token}:{})};
 let r;for(let n=0;;n++){r=await fetch(API,{method:'POST',headers:h,body:f?payload:JSON.stringify(payload)});if(r.status!==429||n>5)break;await new Promise(d=>setTimeout(d,15000));}const b=await r.json().catch(()=>({}));return {status:r.status,body:b};}
export async function call(role,action,p={}){const r=await post(role,{action,...p});if(r.status!==200)throw Error(`${role} ${action}: ${r.status} ${r.body.error||JSON.stringify(r.body).slice(0,300)}`);return r.body;}
export async function refuse(name,role,action,p,re){const r=await post(role,{action,...p});rec(name,r.status>=400&&r.status<500&&re.test(r.body.error||''),r.body.error||'HTTP '+r.status);}
export const rec=(name,ok,detail='')=>{results.push({name,ok:!!ok,detail});console.log(`${ok?'PASS':'FAIL'} ${name}${detail?' | '+detail:''}`);};
export async function signIn(roles){for(const r of roles){const c=cred(r),s=await post(null,{action:'login',login_id:c.login,password:c.password});if(s.status!==200)throw Error('sign in '+r+' '+s.body.error);S[r]={token:s.body.access_token};S[r].me=(await call(r,'workspace')).me;}}
