import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {checkServer} from '../scripts/staging-server-check.mjs';

const roles=['PARTNER','SUPERVISOR','MANAGER'],credentials=Object.fromEntries(roles.map(r=>[r,{login:'login-'+r,password:'secret-'+r}]));
// A small stand-in for the server: files and logins are kept in memory, and the server can be broken in one way at a time.
function server(broken){
 const files=new Map(),logins=new Map(),json=(body,status=200)=>new Response(JSON.stringify(body),{status});
 return async(_url,{headers,body})=>{
  const role=(headers.Authorization||'').replace('Bearer ','');
  if(body instanceof FormData){
   if(broken==='upload')return json({error:'The attachment could not be stored.'},502);
   files.set(body.get('attachment_id'),await body.get('file').text());return json({attachment_id:body.get('attachment_id')});
  }
  const p=JSON.parse(body);
  if(p.action==='workspace_landing')return json({firms:[{firm_id:'f1'}]});
  if(p.action==='staff_save'){logins.set(p.login_id,null);return json({staff_id:p.login_id});}
  if(p.action==='account_link')return json({setup_url:'https://o/staff#setup='+p.staff_id});
  if(p.action==='setup'){
   if(broken==='create'&&!logins.get(p.token)||broken==='reset'&&logins.get(p.token))return json({error:'Account setup failed'},500);
   logins.set(p.token,broken==='old password'&&logins.get(p.token)?[...logins.get(p.token),p.password]:[p.password]);return json({ok:true});
  }
  if(p.action==='staff_disable'){logins.set(p.staff_id,[]);return json({ok:true});}
  if(p.action==='login'&&logins.has(p.login_id))return (logins.get(p.login_id)||[]).includes(p.password)?json({access_token:p.login_id}):json({error:'Refused'},401);
  if(p.action==='login')return json({access_token:p.login_id.replace('login-','')});
  if(p.action==='workspace_context')return json({category_code:role,staff_id:role});
  if(p.action==='discussion_open')return json({channel:{channel_id:'c1'}});
  if(p.action==='discussion_attachment_download'){
   if(role==='MANAGER'&&broken!=='privacy')return json({error:'Unavailable'},403);
   return new Response(broken==='content'?'other':files.get(p.attachment_id));
  }
  if(p.action==='discussion_attachment_discard'){if(broken==='delete')return json({error:'Could not be removed'},502);files.delete(p.attachment_id);}
  return json({ok:true});
 };
}
const run=async broken=>{
 const lines=[],calls=[],answer=server(broken),fetcher=(url,options)=>{if(typeof options.body==='string')calls.push(JSON.parse(options.body));return answer(url,options);};
 const ok=await checkServer({api:'https://staging.invalid',key:'k',origin:'https://o',credentials,fetcher,log:l=>lines.push(l)});
 return {ok,calls,text:lines.join('\n')};
};

test('the check passes when files and staff logins all work',async()=>{
 const r=await run();assert.equal(r.ok,true);assert.equal(r.text.match(/^PASS/gm).length,8);
});
test('the check fails on each kind of fault, prints no credentials and always switches the fictional login off',async()=>{
 for(const fault of ['upload','content','privacy','delete','create','reset','old password']){const r=await run(fault);assert.equal(r.ok,false,fault);assert.match(r.text,/^FAIL/m);assert.doesNotMatch(r.text,/secret-|login-|uat-key-|Aa1-|#setup/);assert.equal(r.calls.filter(c=>c.action==='staff_disable').length,1,fault);}
});
test('the workflow deploys nothing and uses only staging test accounts',()=>{
 const w=fs.readFileSync(new URL('../.github/workflows/staging-server-check.yml',import.meta.url),'utf8');
 assert.doesNotMatch(w,/PROD_|SUPABASE_ACCESS_TOKEN|DB_PASSWORD|supabase /);
 assert.match(w,/group: staging-backend-deploy/);assert.match(w,/head\.repo\.full_name == github\.repository/);
});
