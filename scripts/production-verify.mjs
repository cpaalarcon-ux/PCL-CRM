#!/usr/bin/env node
// Live production verification for PCL Nexus. Read-only: it signs in as nobody and changes nothing.
// 1. The live staff page carries this commit's build label (waits for the Cloudflare Pages build).
// 2. The live production server answers release_info with the same build label.
// 3. An anonymous call to a protected action is refused.
// 4. The page and server are the production ones, never staging.
// Settings (all optional): PROD_SITE_ORIGIN (default https://pclnexus.com), VERIFY_WAIT_SECONDS (default 900).
import fs from 'node:fs';
import {releaseIdentity} from './release-identity.mjs';

const read = rel => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const prod = JSON.parse(read('environments/production.json'));
const staging = JSON.parse(read('environments/staging.json'));
const release = releaseIdentity();
const expected = release.build;

export function targets(siteOrigin = 'https://pclnexus.com') {
  const origin = siteOrigin.replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9.-]+$/.test(origin)) throw Error('PROD_SITE_ORIGIN must be an https address with no path.');
  if (origin.includes('backend-staging-foundation') || origin.includes(staging.project_ref)) throw Error('A staging address was given for production.');
  if (prod.project_ref === staging.project_ref) throw Error('environments/production.json points at staging.');
  return {origin, page: origin + '/staff', api: `https://${prod.project_ref}.supabase.co/functions/v1/staff-workspace-v12`, key: prod.publishable_key};
}

async function main() {
  const t = targets(process.env.PROD_SITE_ORIGIN || undefined);
  const waitSeconds = Number(process.env.VERIFY_WAIT_SECONDS || 900);
  const results = []; let failed = false;
  const record = (name, ok, detail = '') => { results.push({name, ok, detail}); if (!ok) failed = true; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); };
  const call = async payload => {
    const r = await fetch(t.api, {method: 'POST', headers: {'Content-Type': 'application/json', apikey: t.key, Origin: t.origin}, body: JSON.stringify(payload)});
    return {status: r.status, body: await r.json().catch(() => ({}))};
  };

  let build = null, commit = null, manifest = null, status = 0, html = '';
  for (let waited = 0; waited <= waitSeconds; waited += 30) {
    try { const r = await fetch(t.page, {cache: 'no-store'}); status = r.status; html = await r.text(); build = html.match(/data-build="([^"]+)"/)?.[1] || null; commit=html.match(/data-release-commit="([0-9a-f]{40})"/)?.[1]||null; const m=await fetch(t.origin+'/release-info.json',{cache:'no-store'}); manifest=m.ok?await m.json():null; }
    catch (e) { status = 0; build = null; commit=null; manifest=null; }
    if (build === expected && commit===release.commit && manifest?.commit===release.commit && manifest?.build===expected) break;
    console.log(`Waiting for the live page: HTTP ${status}, build ${build}, expected ${expected}`);
    if (waited < waitSeconds) await new Promise(r => setTimeout(r, 30000));
  }
  record('Live page loads', status === 200, `HTTP ${status} ${t.page}`);
  record('Live page build matches this release', build === expected && commit===release.commit && manifest?.commit===release.commit && manifest?.build===expected, `page ${build}, expected ${expected}`);
  record('Live page uses the production project only', !html.includes(staging.project_ref) && !html.includes(staging.publishable_key));

  const info = await call({action: 'release_info'});
  record('Live server build matches this release', info.status === 200 && info.body.build === expected && info.body.commit===release.commit,
    info.status === 200 ? `server ${info.body.build || 'unknown'}${info.body.commit ? ' · commit ' + info.body.commit.slice(0, 7) : ''}` : `HTTP ${info.status}`);
  const anon = await call({action: 'workspace'});
  record('Anonymous protected call is refused', [401, 403].includes(anon.status), `HTTP ${anon.status}`);

  const lines = ['### Production verification', `- Site: ${t.page}`, `- Expected build: \`${expected}\``,
    '| Check | Result | Detail |', '|---|---|---|', ...results.map(r => `| ${r.name} | ${r.ok ? '✅' : '❌'} | ${r.detail} |`)];
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
  if (failed) process.exit(1);
}

if (process.argv[1] && new URL(import.meta.url).pathname === fs.realpathSync(process.argv[1])) main().catch(e => { console.error(e.message); process.exit(1); });
