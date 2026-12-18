// A deployment identity is derived from the checked-out source, never a manually reused label.
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const file = new URL('../supabase/functions/staff-workspace-v12/release.json', import.meta.url);
export function releaseIdentity({environment='production', commit}={}) {
  const sha = commit || execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  if(!commit && process.env.CF_PAGES_COMMIT_SHA && process.env.CF_PAGES_COMMIT_SHA!==sha)throw Error('Cloudflare commit differs from the Git checkout.');
  if (!/^[0-9a-f]{40}$/.test(sha)) throw Error('Release requires a full Git commit SHA.');
  const source = JSON.parse(fs.readFileSync(file,'utf8'));
  // Keep the legacy staging build label for the existing shared staging site, which can be served from raw source.
  // The production build label is unambiguous; commit is also reported independently in both environments.
  const base = source.build.split('+')[0];
  return {build:environment==='production'?base+'+'+sha:base, version:source.version, commit:sha};
}
if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const environment=process.argv[2];
  if (!['production','staging'].includes(environment)) throw Error('Use production or staging.');
  const identity=releaseIdentity({environment});
  fs.writeFileSync(file,JSON.stringify(identity)+'\n');
  console.log('Deploying release '+identity.commit);
}
