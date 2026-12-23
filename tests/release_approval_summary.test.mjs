import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {renderSummary, PRE_MERGE_CHECKS, latestChecks} from '../scripts/release-approval-summary.mjs';

const ok = name => ({name, conclusion: 'success', started_at: '2026-12-23T10:00:00Z', html_url: 'https://github.com/x/y/runs/1'});
const head = 'a'.repeat(40), base = 'b'.repeat(40);

test('the approver sees the exact commit, the PRs, the risk and the approval link', () => {
  const md = renderSummary({repo: 'o/r', head, base, risk: 'high', reasons: 'tax; database migration', environment: 'production',
    runUrl: 'https://github.com/o/r/actions/runs/9', pulls: [{number: 630, title: 'Apportion input VAT', html_url: 'https://github.com/o/r/pull/630', user: 'kebeno', checks: PRE_MERGE_CHECKS.map(ok)}],
    releaseChecks: [ok('Release checks'), ok('Staging browser UAT')]});
  assert.match(md, /Release commit:\*\* `aaaaaaa`/);
  assert.match(md, /compare\/b{40}\.\.\.a{40}/);
  assert.match(md, /\[#630 Apportion input VAT\]\(https:\/\/github\.com\/o\/r\/pull\/630\) by kebeno/);
  assert.match(md, /\*\*high\*\* \(tax; database migration\)/);
  assert.match(md, /\[Review deployments on this run\]\(https:\/\/github\.com\/o\/r\/actions\/runs\/9\)/);
  assert.match(md, /Nothing flagged by the checks/);
  assert.match(md, /Tax Lead, accounting and security reviews/);
});

test('failed or missing pre-merge checks are called out, using the latest run of each check', () => {
  const checks = [...PRE_MERGE_CHECKS.filter(n => n !== 'Staging hosted UAT').map(ok),
    {name: 'Security checks', conclusion: 'failure', started_at: '2026-12-23T11:00:00Z'}];
  const md = renderSummary({repo: 'o/r', head, base, risk: 'routine', pulls: [{number: 1, title: 't', html_url: 'u', user: 'u', checks}],
    releaseChecks: [{name: 'Staging hosted check', conclusion: 'failure'}]});
  assert.match(md, /❌ PR #1: Security checks failure/);
  assert.match(md, /❌ PR #1: Staging hosted UAT missing/);
  assert.match(md, /❌ Release commit: Staging hosted check failure/);
  assert.equal(latestChecks(checks).get('Security checks').conclusion, 'failure');
});

test('the release orchestration writes the summary read-only and never lets it block the release', () => {
  const wf = fs.readFileSync(new URL('../.github/workflows/release-orchestration.yml', import.meta.url), 'utf8');
  const step = wf.slice(wf.indexOf('Write the release approval summary'), wf.indexOf('Confirm this is still the newest release'));
  assert.match(step, /continue-on-error: true/);
  assert.match(step, /node scripts\/release-approval-summary\.mjs/);
  assert.ok(wf.indexOf('Write the release approval summary') < wf.indexOf('uses: ./.github/workflows/production-backend-deploy.yml'));
  assert.ok(!/(contents|pull-requests|checks|actions): write/.test(wf));
});
