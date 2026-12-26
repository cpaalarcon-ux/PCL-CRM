import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {build,loadEnvironment} from './build-site.mjs';
import {releaseIdentity} from './release-identity.mjs';
import {waitForPublishedFrontendIdentity,requireStagingPreviewRef} from './published-staging-identity.mjs';

export const sharedRef='yfjiculexbzpkvtapudk';
export const branchRef='hvtgweqbkhkqfzcujvfe';
export const origin='http://127.0.0.1:4180';
// Pull requests that run on the isolated staging project, and the main commit each one merges onto.
const followupBranch='fix/pr627-staging-communications';
const followupBase='dcc4784fab40bdc80a5792ddbdeb185856ad76d7';
const followupTitle=/^Fix staging identity and Manager Communications \(#\d+\)$/;
const isolatedReleases=new Map([[627,'66522ea4f6460d261e813eb59f57b63607739d22'],[632,'7897ba88431a12cdbbd0896ec66a93d8d39e30ad'],[633,'d1884ee828f5e2ddf81d958e6cf3ded279610c70']]);

export function publishedYearReadbackCandidate(event){
 const pr=event.pull_request;
 if(pr?.number!==630)return false;
 if(pr.base.ref!=='main'||pr.base.repo?.full_name!=='cpaalarcon-ux/PCL-CRM'||
    pr.head.repo?.full_name!==pr.base.repo.full_name||pr.head.ref!=='claude/project-thread-579nfw'||
    pr.base.sha!=='fd60019fb713a7558c96663025657c89ab70561d')
  throw Error('The #630 published year-readback candidate must be reverified.');
 return true;
}
const validatedStackedBranches=new Map([
 [642,['claude/project-thread-579nfw','codex/staging-coordination-vat-workpapers']],
 [643,['codex/staging-coordination-vat-workpapers','codex/critical-system-reliability']],
 [644,['codex/critical-system-reliability','codex/operational-control-centre']]
]);
export function approvedStackedCandidate(event){
 const pr=event.pull_request,expected=validatedStackedBranches.get(pr?.number);
 // Once a stacked PR is retargeted to main it is an ordinary main candidate.
 if(!expected||pr.base.ref==='main')return false;
 if(pr.base.ref!==expected[0]||pr.head.ref!==expected[1]||pr.base.repo?.full_name!=='cpaalarcon-ux/PCL-CRM'||pr.head.repo?.full_name!==pr.base.repo.full_name||!(/^[a-f0-9]{40}$/.test(pr.base.sha)))throw Error('The stacked published staging candidate must be reverified.');
 return true;
}
export function usesIsolatedStaging(event,env=process.env){
 if(event.pull_request){
  const pr=event.pull_request;
  // The approved 2029 save belongs to the original shared fictional fixture.
  // #630 final acceptance must read that actual record, not seed a replacement
  // on the isolated branch. Require the exact trusted PR and original base.
  if(publishedYearReadbackCandidate(event)||approvedStackedCandidate(event))return false;
  const trusted=pr.base.ref==='main'&&pr.head.repo?.full_name===pr.base.repo.full_name;
  if(trusted&&pr.head.ref===followupBranch){
   if(pr.base.sha!==followupBase)throw Error('The #627 follow-up must be rebased and reverified against the current main.');
   return true;
  }
  return trusted&&isolatedReleases.has(pr.number);
 }
 if((event.workflow_run?.head_branch||env.GITHUB_REF_NAME)!=='main')return false;
 const [parents,subject]=execFileSync('git',['show','-s','--format=%P%n%s','HEAD'],{encoding:'utf8'}).trim().split('\n');
 const [base,head]=parents.split(' ');
 if(!head||parents.split(' ').length!==2)return false;
 if(followupTitle.test(subject)){
  if(base!==followupBase)throw Error('The #627 follow-up was merged against an unverified base.');
  return true;
 }
 return [...isolatedReleases].some(([number,releaseBase])=>base===releaseBase&&subject.endsWith(`(#${number})`));
}

export function stagingTarget(env=process.env){
 const isolated=env.PCL_ISOLATED_STAGING==='true';
 const file=isolated?env.PCL_STAGING_ENV_FILE:'';
 if(isolated&&!file)throw Error('Isolated staging build configuration is missing');
 const cfg=loadEnvironment('staging',file);
 if(cfg.project_ref!==(isolated?branchRef:sharedRef))throw Error('Unexpected staging project');
 const page=isolated?`${origin}/staff-pilot`:env.UAT_PAGE_URL||'https://backend-staging-foundation.pcl-crm.pages.dev/staff-pilot';
 if(!isolated&&!new URL(page).origin.endsWith('.pcl-crm.pages.dev'))throw Error('Expected the staging Pages site');
 return {isolated,file,page,key:cfg.publishable_key,api:`https://${cfg.project_ref}.supabase.co/functions/v1/staff-workspace-v12`};
}

export async function serveIsolatedBuild(){
 const target=stagingTarget();
 if(!target.isolated)throw Error('This server is for isolated staging only');
 const dist=build({env:'staging',file:target.file,out:'dist-isolated-uat'}).out;
 const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp'};
 const server=http.createServer((req,res)=>{
  let file=path.resolve(dist,'.'+new URL(req.url,origin).pathname);
  if(!path.extname(file))file+='.html';
  if(!file.startsWith(dist+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});
  fs.createReadStream(file).pipe(res);
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(4180,'127.0.0.1',resolve);});
 return server;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const event=JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));
 const isolated=usesIsolatedStaging(event);
 // Fail before linking or migrating shared staging if its dedicated preview
 // is not already the exact checkout. Hosted tests subsequently require the
 // live backend identity too; never accept the foundation or a local build.
 if(!isolated&&process.argv.includes('--deploy')){
  if(process.env.PROJECT_REF!==sharedRef)throw Error('Unexpected shared staging target');
  const page='https://uat-staging-candidate.pcl-crm.pages.dev/staff-pilot';
  const release=releaseIdentity({environment:'staging'});
  const opts={page,release,candidateRequired:true};
  await waitForPublishedFrontendIdentity({...opts,checkRef:()=>requireStagingPreviewRef(opts)});
  console.log('Exact shared staging preview verified before database link.');
 }
 fs.appendFileSync(process.env.GITHUB_ENV,`PCL_ISOLATED_STAGING=${isolated}\n`);
 fs.appendFileSync(process.env.GITHUB_OUTPUT,`isolated=${isolated}\n`);
 if(isolated){
  const response=await fetch(`https://api.supabase.com/v1/projects/${branchRef}/api-keys?reveal=true`,{
   headers:{Authorization:`Bearer ${process.env.SUPABASE_ACCESS_TOKEN}`}
  });
  if(!response.ok)throw Error(`Could not read isolated staging API keys (HTTP ${response.status})`);
  const keys=await response.json();
  const publishable=keys.find(k=>k.type==='publishable'&&k.api_key?.startsWith('sb_publishable_'))?.api_key;
  const file=path.join(process.env.RUNNER_TEMP,'pcl-isolated-staging.json');
  if(!publishable)throw Error('Isolated staging publishable key not found');
  fs.writeFileSync(file,JSON.stringify({name:'staging',project_ref:branchRef,publishable_key:publishable}));
  fs.appendFileSync(process.env.GITHUB_ENV,`PROJECT_REF=${branchRef}\nPCL_STAGING_ENV_FILE=${file}\nPCL_STAGING_PUBLIC_KEY=${publishable}\n`);
  if(process.argv.includes('--deploy')){
   const admin=keys.find(k=>k.name==='service_role')?.api_key||keys.find(k=>k.type==='secret'&&k.api_key?.startsWith('sb_secret_'))?.api_key;
   if(!admin)throw Error('Isolated staging Auth admin credential not found');
   console.log(`::add-mask::${admin}`);
   fs.appendFileSync(process.env.GITHUB_ENV,`PCL_STAGING_AUTH_ADMIN=${admin}\n`);
  }
 }
}
