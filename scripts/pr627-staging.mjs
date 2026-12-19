import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {build,loadEnvironment} from './build-site.mjs';

export const sharedRef='yfjiculexbzpkvtapudk';
export const branchRef='hvtgweqbkhkqfzcujvfe';
export const origin='http://127.0.0.1:4180';
const releaseBase='66522ea4f6460d261e813eb59f57b63607739d22';

export function usesIsolatedStaging(event,env=process.env){
 if(event.pull_request)return event.pull_request.number===627&&event.pull_request.base.ref==='main'
  &&event.pull_request.head.repo.full_name===event.pull_request.base.repo.full_name;
 if((event.workflow_run?.head_branch||env.GITHUB_REF_NAME)!=='main')return false;
 const [parents,subject]=execFileSync('git',['show','-s','--format=%P%n%s','HEAD'],{encoding:'utf8'}).trim().split('\n');
 return parents.split(' ').length===2&&parents.split(' ')[0]===releaseBase&&subject.endsWith('(#627)');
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
   const config=await fetch(`https://api.supabase.com/v1/branches/${branchRef}`,{
    headers:{Authorization:`Bearer ${process.env.SUPABASE_ACCESS_TOKEN}`}
   });
   let database;
   if(config.ok)database=await config.json();
   else if(config.status===403){
    const password=randomBytes(30).toString('base64url');
    console.log(`::add-mask::${password}`);
    const reset=await fetch(`https://api.supabase.com/v1/projects/${branchRef}/database/password`,{
     method:'PATCH',headers:{Authorization:`Bearer ${process.env.SUPABASE_ACCESS_TOKEN}`,'Content-Type':'application/json'},
     body:JSON.stringify({password})
    });
    if(!reset.ok)throw Error(`Could not set an isolated staging database password (HTTP ${reset.status})`);
    database={ref:branchRef,db_pass:password};
   }else throw Error(`Could not retrieve isolated branch connection details (HTTP ${config.status})`);
   if(database.ref!==branchRef||!database.db_pass)throw Error('Isolated staging database connection is missing');
   const pooler=await fetch(`https://api.supabase.com/v1/projects/${branchRef}/config/database/pooler`,{
    headers:{Authorization:`Bearer ${process.env.SUPABASE_ACCESS_TOKEN}`}
   });
   const pools=pooler.ok?await pooler.json():[];
   const primary=pools.find(x=>x.database_type==='PRIMARY'&&x.db_host?.endsWith('.pooler.supabase.com')&&['postgres',`postgres.${branchRef}`].includes(x.db_user));
   const db=new URL(primary?`postgresql://postgres.${branchRef}@${primary.db_host}:5432/postgres`:`postgresql://postgres@db.${branchRef}.supabase.co:5432/postgres`);
   db.password=encodeURIComponent(database.db_pass);
   db.searchParams.set('sslmode','require');
   const admin=keys.find(k=>k.name==='service_role')?.api_key||keys.find(k=>k.type==='secret'&&k.api_key?.startsWith('sb_secret_'))?.api_key;
   if(!admin)throw Error('Isolated staging Auth admin credential not found');
   console.log(`::add-mask::${db.href}\n::add-mask::${admin}`);
   if(db.password)console.log(`::add-mask::${decodeURIComponent(db.password)}`);
   fs.appendFileSync(process.env.GITHUB_ENV,`PCL_STAGING_DB_URL=${db.href}\nPCL_STAGING_AUTH_ADMIN=${admin}\n`);
  }
 }
}
