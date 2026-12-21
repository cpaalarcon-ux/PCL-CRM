// Read-only admission control. Never moves the shared staging preview.
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {requireStagingPreviewRef,requirePublishedFrontendIdentity,requirePublishedStagingIdentity} from './published-staging-identity.mjs';
import {releaseIdentity} from './release-identity.mjs';
import {stagingTarget} from './pr627-staging.mjs';

const remoteRef=ref=>execFileSync('git',['ls-remote','--exit-code','origin',ref],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:15000});

export function approvedSharedPage({event,ref,baseRef,triggerBranch}) {
  const candidate=event==='pull_request'&&baseRef==='main'&&/^refs\/pull\/\d+\/merge$/.test(ref) ||
    ['push','workflow_dispatch'].includes(event)&&ref==='refs/heads/main';
  if(candidate) return 'https://uat-staging-candidate.pcl-crm.pages.dev/staff-pilot';
  if(['push','workflow_dispatch'].includes(event)&&[
    'refs/heads/deploy/staging-backend','refs/heads/backend/staging-foundation','refs/heads/uat/hosted'
  ].includes(ref) || event==='workflow_run'&&triggerBranch==='deploy/staging-backend')
    return 'https://backend-staging-foundation.pcl-crm.pages.dev/staff-pilot';
  throw Error('Unapproved shared staging event or branch');
}

export function admitSharedCandidate({event,ref,baseRef,expected,actual,readRef=remoteRef}) {
  if(!/^[0-9a-f]{40}$/.test(expected||'')||expected!==actual) throw Error('Shared staging checkout is not the exact expected commit');
  const page=approvedSharedPage({event,ref,baseRef});
  if(ref==='refs/heads/uat/hosted' || event==='workflow_run') throw Error('Diagnostics may not deploy shared staging');
  try {
    if(readRef(ref).trim()!==actual+'\t'+ref)throw Error('Different source');
  }catch{throw Error('Shared staging source is no longer the exact current candidate');}
  requireStagingPreviewRef({page,release:{commit:actual},candidateRequired:event==='pull_request'||ref==='refs/heads/main',readRef});
  return page;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const env=process.env;
  const args={event:env.GITHUB_EVENT_NAME,ref:env.GITHUB_REF,baseRef:env.GITHUB_BASE_REF,triggerBranch:env.TRIGGER_BRANCH};
  if(process.argv.includes('--page')){
    console.log(approvedSharedPage(args));
  }else{
    const candidate={...args,expected:env.GITHUB_SHA,actual:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()};
    const page=admitSharedCandidate(candidate);
    const release=releaseIdentity({environment:'staging'});
    if(process.argv.includes('--verify-published')){
      const target=stagingTarget({...env,UAT_PAGE_URL:page});
      if(target.isolated)throw Error('Shared release cannot use isolated staging proof');
      await requirePublishedStagingIdentity({page,api:target.api,key:target.key,release});
    }else await requirePublishedFrontendIdentity({page,release});
    admitSharedCandidate(candidate);
    console.log('Exact shared staging source, preview and published identity verified.');
  }
}
