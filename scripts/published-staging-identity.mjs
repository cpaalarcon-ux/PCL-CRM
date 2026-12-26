import {execFileSync} from 'node:child_process';

// Shared staging must serve the candidate from the published origin, not a locally fulfilled route.
// Isolated local builds have their own identity proof and are not evidence of a published deployment.
export function publishedFrontendMatches(html, manifest, release) {
  const tag = typeof html === 'string' ? html.match(/<html\b[^>]*>/i)?.[0] || '' : '';
  const page = {
    build: tag.match(/\sdata-build="([^"]+)"/)?.[1],
    commit: tag.match(/\sdata-release-commit="([a-f0-9]{40})"/)?.[1]
  };
  return /^[0-9a-f]{40}$/.test(release?.commit || '') && typeof release?.build === 'string' &&
    [page, manifest].every(identity => identity?.commit === release.commit && identity?.build === release.build);
}

export function publishedMatches(html, manifest, backend, release) {
  return publishedFrontendMatches(html,manifest,release) && backend?.commit===release.commit && backend?.build===release.build;
}

export async function requirePublishedFrontendIdentity({page,release,fetchImpl=fetch}) {
  const origin=new URL(page).origin;
  if(!origin.startsWith('https://')) throw Error('Published staging requires an HTTPS origin');
  const common={cache:'no-store',redirect:'error'};
  try {
    const [html,manifest]=await Promise.all([page,origin+'/release-info.json'].map(url=>fetchImpl(url,{...common,signal:AbortSignal.timeout(15000)})));
    if(![html,manifest].every(r=>r.ok&&r.status===200)||!publishedFrontendMatches(await html.text(),await manifest.json(),release))throw Error('Identity mismatch');
  } catch { throw Error('Exact published staging frontend is not ready; shared deployment refused'); }
}

// Cloudflare builds are asynchronous. Wait for the actual HTTPS HTML and manifest, never a cached label.
export async function waitForPublishedFrontendIdentity({page,release,fetchImpl=fetch,attempts=30,intervalMs=10000,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),checkRef=()=>{}}){
 if(!Number.isInteger(attempts)||attempts<1||attempts>60)throw Error('Invalid staging preview wait limit');
 for(let attempt=1;attempt<=attempts;attempt++){
  checkRef();
  let ready=false;
  try {await requirePublishedFrontendIdentity({page,release,fetchImpl});ready=true;} catch {/* published candidate not ready yet */}
  if(ready){checkRef();return;}
  if(attempt<attempts)await sleep(intervalMs);
 }
 throw Error('Cloudflare staging preview did not publish the exact candidate within the allowed time; no backend deployment was made.');
}

export async function requirePublishedStagingIdentity({page,api,key,release,fetchImpl=fetch}) {
  const origin = new URL(page).origin;
  if (!origin.startsWith('https://')) throw Error('Published staging requires an HTTPS origin');
  const common = {cache:'no-store',redirect:'error'};
  try {
    const [html,manifest,backend] = await Promise.all([
      fetchImpl(page,{...common,signal:AbortSignal.timeout(15000)}),
      fetchImpl(origin+'/release-info.json',{...common,signal:AbortSignal.timeout(15000)}),
      fetchImpl(api,{...common,signal:AbortSignal.timeout(15000),method:'POST',
        headers:{'Content-Type':'application/json',apikey:key,Origin:origin},
        body:JSON.stringify({action:'release_info'})})
    ]);
    if (![html,manifest,backend].every(response=>response.ok && response.status===200) ||
        !publishedMatches(await html.text(),await manifest.json(),await backend.json(),release))
      throw Error('Identity mismatch');
  } catch {
    // Never propagate response bodies, request URLs, or credentials into public CI logs.
    throw Error('Published staging HTML, frontend manifest and backend must match the exact candidate');
  }
}

export function stagingPreviewRef(page, candidateRequired = false) {
  const host = new URL(page).hostname;
  if (host === 'uat-staging-candidate.pcl-crm.pages.dev') return 'refs/heads/uat/staging-candidate';
  if (!candidateRequired && host === 'backend-staging-foundation.pcl-crm.pages.dev')
    return 'refs/heads/backend/staging-foundation';
  throw Error('Shared staging must use its approved exact preview ref');
}
export function requireStagingPreviewRef({page,release,candidateRequired=false,readRef=ref=>
  execFileSync('git',['ls-remote','--exit-code','origin',ref],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:15000})}) {
  const ref=stagingPreviewRef(page,candidateRequired);
  try {
    const rows=readRef(ref).trim().split('\n');
    if(rows.length!==1||rows[0]!==release.commit+'\t'+ref||!/^[0-9a-f]{40}$/.test(release.commit))
      throw Error('Different ref');
  } catch { throw Error('Shared staging preview ref is not the exact candidate'); }
}
