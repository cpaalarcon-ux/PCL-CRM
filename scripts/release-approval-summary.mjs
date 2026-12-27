#!/usr/bin/env node
// Release approval summary. Written to the release run's summary page by the Release orchestration before the
// protected production deployment waits for approval, so the approver reads, on the same page as the
// "Review deployments" button:
//   - the exact commit to be released and the commit now in production;
//   - every pull request in the release, with links;
//   - the risk assessment and its reasons (tax, finance, payroll, migrations, access, release machinery);
//   - each pull request's pre-merge checks (including Staging hosted UAT for the five staff roles and speed limits);
//   - every check on the release commit, with failed or missing ones called out.
// Read-only: it uses the run's own read token and changes nothing.
// Env: REPO, HEAD_SHA, BASE_SHA (may be empty), RISK, REASONS, TARGET_ENVIRONMENT, RUN_URL, GITHUB_TOKEN.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const PRE_MERGE_CHECKS = ['Automated regression tests', 'Security checks', 'Staging browser UAT', 'Release risk assessment',
  'Staging backend verification', 'Staging hosted UAT'];

const icon = c => c === 'success' ? '✅' : c === 'skipped' || c === 'neutral' ? '➖' : c ? '❌' : '⏳';

// Latest run per check name.
export function latestChecks(runs = []) {
  const byName = new Map();
  for (const r of runs) {
    const prev = byName.get(r.name);
    if (!prev || String(r.started_at || '') > String(prev.started_at || '')) byName.set(r.name, r);
  }
  return byName;
}

export function renderSummary({repo, head, base, risk, reasons, environment, runUrl, pulls = [], releaseChecks = []}) {
  const short = s => s ? '`' + s.slice(0, 7) + '`' : 'none recorded';
  const lines = [
    '## Release approval summary',
    `- **Release commit:** ${short(head)} ([view](https://github.com/${repo}/commit/${head}))`,
    `- **Now in production:** ${short(base)}${base ? ` ([changes](https://github.com/${repo}/compare/${base}...${head}))` : ''}`,
    `- **Risk:** **${risk || 'not assessed'}**${reasons && reasons !== 'none' ? ' (' + reasons + ')' : ''}`,
    `- **Environment:** \`${environment || 'production'}\`${(environment || 'production') === 'production' ? ' (approval required)' : ' (automatic)'}`,
    runUrl ? `- **Approve or reject:** [Review deployments on this run](${runUrl})` : '',
    '',
    `### Pull requests in this release (${pulls.length})`,
  ].filter(l => l !== '');
  if (!pulls.length) lines.push('_No merged pull request found in the range: check the compare link above._');
  const problems = [];
  for (const pr of pulls) {
    const checks = latestChecks(pr.checks);
    const row = PRE_MERGE_CHECKS.map(name => {
      const c = checks.get(name);
      if (!c || c.conclusion !== 'success') problems.push(`PR #${pr.number}: ${name} ${c ? c.conclusion || c.status : 'missing'}`);
      return c?.html_url ? `[${icon(c?.conclusion)} ${name}](${c.html_url})` : `${icon(c?.conclusion)} ${name}`;
    }).join(' · ');
    lines.push(`- [#${pr.number} ${pr.title}](${pr.html_url}) by ${pr.user}`, `  - ${row}`);
  }
  lines.push('', '### Checks on the release commit', '| Check | Result |', '|---|---|');
  for (const [name, c] of [...latestChecks(releaseChecks)].sort(([a], [b]) => a.localeCompare(b))) {
    if (/^(Production|Frontend deployment|Release completion report)/.test(name)) continue;
    if (c.conclusion && !['success', 'skipped', 'neutral'].includes(c.conclusion)) problems.push(`Release commit: ${name} ${c.conclusion}`);
    lines.push(`| ${c.html_url ? `[${name}](${c.html_url})` : name} | ${icon(c.conclusion)} ${c.conclusion || c.status} |`);
  }
  lines.push('', '### Needs attention before approving');
  if (problems.length) for (const p of problems) lines.push(`- ❌ ${p}`);
  else lines.push('- Nothing flagged by the checks.');
  if (risk === 'high') lines.push('- High risk: confirm the Tax Lead, accounting and security reviews named in the pull requests are complete.');
  return lines.join('\n') + '\n';
}

async function api(url, token) {
  const r = await fetch('https://api.github.com/' + url, {headers: {Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json'}});
  if (!r.ok) throw Error(`GitHub API ${url}: HTTP ${r.status}`);
  return r.json();
}

async function main() {
  const {REPO: repo, HEAD_SHA: head, BASE_SHA: base = '', GITHUB_TOKEN: token} = process.env;
  const commits = base
    ? execFileSync('git', ['log', '--format=%H', `${base}..${head}`], {encoding: 'utf8'}).split('\n').filter(Boolean).slice(0, 200)
    : [head];
  const seen = new Map();
  for (const sha of commits) {
    for (const pr of await api(`repos/${repo}/commits/${sha}/pulls`, token).catch(() => [])) {
      if (pr.merged_at && pr.base?.ref === 'main' && !seen.has(pr.number)) seen.set(pr.number, pr);
    }
  }
  const pulls = [];
  for (const pr of [...seen.values()].sort((a, b) => a.number - b.number)) {
    const checks = (await api(`repos/${repo}/commits/${pr.head.sha}/check-runs?per_page=100`, token).catch(() => ({check_runs: []}))).check_runs;
    pulls.push({number: pr.number, title: pr.title, html_url: pr.html_url, user: pr.user?.login || 'unknown', checks});
  }
  const releaseChecks = (await api(`repos/${repo}/commits/${head}/check-runs?per_page=100`, token)).check_runs;
  const md = renderSummary({repo, head, base, risk: process.env.RISK, reasons: process.env.REASONS,
    environment: process.env.TARGET_ENVIRONMENT, runUrl: process.env.RUN_URL, pulls, releaseChecks});
  console.log(md);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e.message); process.exit(1); });
