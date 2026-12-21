// Validate release source and append-only migration history before deployment.
import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const sha = /^[0-9a-f]{40}$/;
const migration = /^supabase\/migrations\/(\d{14})_[A-Za-z0-9_]+\.sql$/;
const git = args => execFileSync('git', args, {
  encoding:'utf8', stdio:['ignore','pipe','pipe'], timeout:30000, maxBuffer:16*1024*1024
});

export function parseMigrationTree(entries) {
  const versions = new Map();
  for (const row of entries.split('\0').filter(Boolean)) {
    const match = row.match(/^(100644) blob ([0-9a-f]{40})\t(.+)$/);
    const file = match && match[3].match(migration);
    if (!file) throw Error('Invalid file or path in migration tree');
    const version = file[1];
    if (versions.has(version)) throw Error('Duplicate migration version: '+version);
    versions.set(version,{path:match[3],blob:match[2]});
  }
  if (!versions.size) throw Error('Migration history is missing');
  return versions;
}

export function verifyMigrationHistory(baseEntries, candidateEntries) {
  const base = parseMigrationTree(baseEntries), candidate = parseMigrationTree(candidateEntries);
  for (const [version, prior] of base) {
    const next = candidate.get(version);
    if (!next || next.path !== prior.path || next.blob !== prior.blob)
      throw Error('Prior migration must remain intact: '+version);
  }
  const latest = [...base.keys()].sort().at(-1);
  const additions = [...candidate.keys()].filter(version=>!base.has(version)).sort();
  if (additions.some(version=>version<=latest)) throw Error('New migrations must follow the baseline history');
  return {baseline:base.size,added:additions.length};
}

export function verifyCheckout({expected, event, base, source, parents, actual, baseIsAncestor}) {
  if (![expected,base,actual].every(x=>sha.test(x||'')) || actual!==expected || !baseIsAncestor)
    throw Error('Candidate checkout or migration baseline is not the exact expected history');
  if (event==='pull_request' && (!sha.test(source||'') || parents.length!==2 || parents[0]!==base || parents[1]!==source))
    throw Error('Pull request checkout does not have the exact expected base and source parents');
}

export function runIntegrity(env=process.env, readGit=git) {
  const actual=readGit(['rev-parse','HEAD']).trim();
  let base=env.BASE_SHA;
  if (!base && env.GITHUB_EVENT_NAME==='workflow_dispatch' && env.GITHUB_REF==='refs/heads/main')
    base=readGit(['rev-parse','HEAD^1']).trim();
  if (env.GITHUB_REF==='refs/heads/deploy/staging-backend'||env.GITHUB_REF==='refs/heads/backend/staging-foundation')
    base=readGit(['rev-parse','origin/main']).trim();
  if (!sha.test(base||'')) throw Error('An exact migration baseline is required');
  let baseIsAncestor=false;
  try { readGit(['merge-base','--is-ancestor',base,actual]);baseIsAncestor=true; } catch {}
  verifyCheckout({expected:env.GITHUB_SHA,event:env.GITHUB_EVENT_NAME,base,source:env.SOURCE_SHA,
    parents:readGit(['show','-s','--format=%P','HEAD']).trim().split(' ').filter(Boolean),actual,baseIsAncestor});
  const entries=commit=>readGit(['ls-tree','-r','-z',commit,'--','supabase/migrations/']);
  return verifyMigrationHistory(entries(base),entries(actual));
}

export function verifySchemaIsolation({event,isolated,added}) {
  if(!['true','false'].includes(isolated)||!Number.isSafeInteger(added)||added<0)
    throw Error('Staging target or migration inventory is unverified');
  if(event==='pull_request'&&added>0&&isolated!=='true')
    throw Error('Schema-changing pull requests require a separately approved isolated staging target');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv.includes('--verify-staging-target')){
    const value=process.env.MIGRATIONS_ADDED;
    const added=/^\d+$/.test(value||'')?Number(value):NaN;
    verifySchemaIsolation({event:process.env.GITHUB_EVENT_NAME,isolated:process.env.PCL_ISOLATED_STAGING,added});
    console.log('Schema-change staging isolation policy verified.');
  }else{
    const result=runIntegrity();
    if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,'new_migrations='+result.added+'\n');
    console.log('Exact candidate; prior migration files preserved; '+result.added+' forward migration(s).');
  }
}
