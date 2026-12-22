import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {publishedMatches, requirePublishedStagingIdentity, waitForPublishedFrontendIdentity, stagingPreviewRef, requireStagingPreviewRef} from '../scripts/published-staging-identity.mjs';

const release={commit:'a'.repeat(40),build:'fictional.1'};
const html='<html data-build="'+release.build+'" data-release-commit="'+release.commit+'"><body>Fictional</body></html>';
const different={...release,commit:'b'.repeat(40)};
test('the published HTML, manifest and backend must all agree on the full commit and build',()=>{
  assert.ok(publishedMatches(html,release,release,release));
  assert.equal(publishedMatches(html,release,different,release),false);
  assert.equal(publishedMatches(html,different,release,release),false);
  assert.equal(publishedMatches(html.replace(release.commit,different.commit),release,release,release),false);
  assert.equal(publishedMatches(html,release,{...release,build:'other'},release),false);
  assert.equal(publishedMatches(html.replace('data-release-commit','data-other'),release,release,release),false);
  assert.equal(publishedMatches('<html><body>'+html+'</body></html>',release,release,release),false);
  assert.equal(publishedMatches(html,release,release,{...release,commit:'aaaaaaa'}),false);
});
test('published checks fetch real origin HTML and manifest plus backend release_info without redirect or cache reuse',async()=>{
  const requests=[];
  const page='https://staging.example.test/staff',api='https://api.example.test/endpoint';
  const fetchImpl=async(url,opts)=>{
    requests.push({url,opts});
    const body=url===page?html:JSON.stringify(release);
    return new Response(body,{status:200});
  };
  await requirePublishedStagingIdentity({page,api,key:'public-test-key',release,fetchImpl});
  assert.equal(requests.length,3);
  assert.ok(requests.every(r=>r.opts.cache==='no-store'&&r.opts.redirect==='error'));
  assert.ok(requests.some(r=>r.url==='https://staging.example.test/release-info.json'));
  const post=requests.find(r=>r.url===api);
  assert.equal(post.opts.method,'POST');
  assert.deepEqual(JSON.parse(post.opts.body),{action:'release_info'});
  assert.equal(post.opts.headers.Origin,'https://staging.example.test');
});
test('bad or missing published evidence and errors fail closed without disclosing response data',async()=>{
  const args={page:'https://staging.example.test/staff',api:'https://api.example.test/endpoint',key:'public-test-key',release};
  for(const fetchImpl of [
    async()=>new Response('sensitive details',{status:502}),
    async()=>{throw Error('untrusted detailed response')},
    async url=>new Response(url===args.page?html:JSON.stringify(different),{status:200})
  ]) await assert.rejects(requirePublishedStagingIdentity({...args,fetchImpl}), e=>e.message==='Published staging HTML, frontend manifest and backend must match the exact candidate');
  await assert.rejects(requirePublishedStagingIdentity({...args,page:'http://staging.example.test'}),/HTTPS origin/);
});
test('role UAT intercepts frontend assets only for isolated builds; published roles check live identity before sign-in and after testing',()=>{
  const source=fs.readFileSync(new URL('../scripts/hosted-role-access.mjs',import.meta.url),'utf8');
  const routes=[...source.matchAll(/[^\n]*context\.route\(origin\+'\/\*\*'/g)].map(m=>m[0]);
  assert.equal(routes.length,2);
  assert.ok(routes.every(r=>r.includes('if(isolated)')));
  assert.ok((source.match(/await requireBrowserIdentity\(page\)/g)||[]).length>=5);
  assert.ok(source.includes('if(!isolated){await requirePublishedCandidate()'));
  assert.ok(source.includes('exact published staging identity rechecked after five-role testing'));
});

test('shared candidate preview ref must match the exact SHA, and foundation is not a candidate substitute',()=>{
  const page='https://uat-staging-candidate.pcl-crm.pages.dev/staff-pilot';
  const ref='refs/heads/uat/staging-candidate';
  const input={page,release,candidateRequired:true};
  assert.equal(stagingPreviewRef(page,true),ref);
  assert.equal(stagingPreviewRef('https://backend-staging-foundation.pcl-crm.pages.dev/staff-pilot'), 'refs/heads/backend/staging-foundation');
  assert.throws(()=>stagingPreviewRef('https://backend-staging-foundation.pcl-crm.pages.dev/staff-pilot',true),/approved exact preview ref/);
  requireStagingPreviewRef({...input,readRef:r=>{assert.equal(r,ref);return release.commit+'\t'+ref+'\n';}});
  assert.throws(()=>requireStagingPreviewRef({...input,readRef:()=>different.commit+'\t'+ref}),/not the exact candidate/);
  assert.throws(()=>requireStagingPreviewRef({...input,readRef:()=>{throw Error('private details');}}),/not the exact candidate/);
});

test('preview waits for exact HTML and manifest only and stops on a changed pointer',async()=>{
 const page='https://staging.example.test/staff',stale={...release,commit:'b'.repeat(40)};
 let round=0,sleeps=0,refs=0;
 const fetchImpl=async url=>{
  const identity=round<2?stale:release;
  const body=url===page?html.replace(release.commit,identity.commit):JSON.stringify(identity);
  return new Response(body,{status:200});
 };
 await waitForPublishedFrontendIdentity({page,release,fetchImpl,attempts:4,sleep:async()=>{sleeps++;round++;},checkRef:()=>{refs++;}});
 assert.equal(sleeps,2);assert.equal(refs,4);
 await assert.rejects(waitForPublishedFrontendIdentity({page,release,fetchImpl:async()=>new Response('not ready',{status:404}),attempts:2,sleep:async()=>{}}),/did not publish/);
 await assert.rejects(waitForPublishedFrontendIdentity({page,release,fetchImpl,checkRef:()=>{throw Error('changed pointer');}}),/changed pointer/);
});
