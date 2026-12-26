import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const script=fileURLToPath(new URL('../scripts/seed-pr642-intern-staging.mjs',import.meta.url));
const repo={full_name:'cpaalarcon-ux/PCL-CRM'}, ref='yfjiculexbzpkvtapudk';
const foundation='fd60019fb713a7558c96663025657c89ab70561d';
const candidate=(number,base,head,sha=foundation)=>({pull_request:{number,base:{ref:base,repo,sha},head:{ref:head,repo}}});
const candidates=[
 candidate(630,'main','claude/project-thread-579nfw'),
 candidate(642,'claude/project-thread-579nfw','codex/staging-coordination-vat-workpapers'),
 candidate(643,'codex/staging-coordination-vat-workpapers','codex/critical-system-reliability'),
 candidate(644,'codex/critical-system-reliability','codex/operational-control-centre')
];
const complete={task_count:1,document_count:1,object_count:1,verified_count:1};
function run(event,proof=complete,projectRef=ref){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcl-intern-gate-'));
 try{
  fs.mkdirSync(path.join(dir,'supabase','.temp'),{recursive:true});
  fs.writeFileSync(path.join(dir,'supabase','.temp','project-ref'),ref);
  const eventPath=path.join(dir,'event.json');fs.writeFileSync(eventPath,JSON.stringify(event));
  // Intercept every network call. Any API-key retrieval or mutating SQL must fail.
  const mock=`let calls=0; globalThis.fetch=async (url,options)=>{
    if(url!=='https://api.supabase.com/v1/projects/${ref}/database/query')throw Error('unexpected non-query network call');
    const sql=JSON.parse(options.body).query;
    if(!/^(select|with)\\s/i.test(sql)||/\\b(insert|update|delete|truncate|drop|alter)\\b/i.test(sql))throw Error('unexpected mutation');
    const rows=++calls===3?[${JSON.stringify(proof)}]:[{n:1}];
    return {ok:true,json:async()=>rows};
  }`;
  return spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(mock),script],{cwd:dir,env:{...process.env,GITHUB_EVENT_PATH:eventPath,PROJECT_REF:projectRef,PCL_ISOLATED_STAGING:'false',SUPABASE_ACCESS_TOKEN:'mock-only',UAT_INTERN_LOGIN:'EP020',UAT_MANAGER_LOGIN:'EP002'},encoding:'utf8'});
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
test('every explicitly approved shared candidate reuses the complete Intern fixture without writes',()=>{
 for(const candidate of candidates){const r=run(candidate);assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/read-only reuse/);}
});
test('foundation and follow-on candidates cannot seed a missing or partial fixture',()=>{
 for(const candidate of [candidates[0],candidates[2],candidates[3]])for(const proof of [{task_count:0,document_count:0,object_count:0,verified_count:0},{...complete,verified_count:0}]){
  const r=run(candidate,proof);assert.notEqual(r.status,0);assert.match(r.stderr,/stop without writes/);assert.doesNotMatch(r.stderr,/unexpected mutation|unexpected non-query/);
 }
 const r=run(candidates[1],{...complete,verified_count:0});assert.notEqual(r.status,0);assert.match(r.stderr,/stop without writes/);
});
test('unapproved refs, forks and wrong project cannot invoke shared fixture verification',()=>{
 const pr=candidates[0].pull_request;
 for(const ev of [{pull_request:{...pr,head:{...pr.head,ref:'wrong'}}},{pull_request:{...pr,base:{...pr.base,sha:'b'.repeat(40)}}},{pull_request:{...pr,head:{...pr.head,repo:{full_name:'fork/repo'}}}},{pull_request:{...pr,number:631}}]){
  const r=run(ev);assert.notEqual(r.status,0);assert.match(r.stderr,/reverified|Refusing to seed/);
 }
 const wrong=run(candidates[0],complete,'wrong-staging-project');assert.notEqual(wrong.status,0);assert.match(wrong.stderr,/Refusing to seed/);
});
