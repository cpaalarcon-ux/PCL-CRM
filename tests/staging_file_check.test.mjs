import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {checkFiles} from '../scripts/staging-file-check.mjs';

const roles=['PARTNER','SUPERVISOR','MANAGER'],credentials=Object.fromEntries(roles.map(r=>[r,{login:'login-'+r,password:'secret-'+r}]));
// A small stand-in for the server: files are kept in memory, and storage can be broken in one way at a time.
function server(broken){
 const files=new Map(),json=(body,status=200)=>new Response(JSON.stringify(body),{status});
 return async(_url,{headers,body})=>{
  const role=(headers.Authorization||'').replace('Bearer ','');
  if(body instanceof FormData){
   if(broken==='upload')return json({error:'The attachment could not be stored.'},502);
   files.set(body.get('attachment_id'),await body.get('file').text());return json({attachment_id:body.get('attachment_id')});
  }
  const p=JSON.parse(body);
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
const run=async broken=>{const lines=[],ok=await checkFiles({api:'https://staging.invalid',key:'k',origin:'https://o',credentials,fetcher:server(broken),log:l=>lines.push(l)});return {ok,text:lines.join('\n')};};

test('the file check passes when upload, open, refusal and delete all work',async()=>{
 const r=await run();assert.equal(r.ok,true);assert.equal(r.text.match(/^PASS/gm).length,5);
});
test('the file check fails on each kind of storage or privacy fault, without printing credentials',async()=>{
 for(const fault of ['upload','content','privacy','delete']){const r=await run(fault);assert.equal(r.ok,false,fault);assert.match(r.text,/^FAIL/m);assert.doesNotMatch(r.text,/secret-|login-/);}
});
test('the workflow deploys nothing and uses only staging test accounts',()=>{
 const w=fs.readFileSync(new URL('../.github/workflows/staging-file-check.yml',import.meta.url),'utf8');
 assert.doesNotMatch(w,/PROD_|SUPABASE_ACCESS_TOKEN|DB_PASSWORD|supabase /);
 assert.match(w,/group: staging-backend-deploy/);assert.match(w,/head\.repo\.full_name == github\.repository/);
});
