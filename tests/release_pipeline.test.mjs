import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {assessRisk, chooseEnvironment} from '../scripts/release-risk.mjs';
import {scanText, checkWorkflow, runChecks} from '../scripts/security-checks.mjs';
import {targets} from '../scripts/production-verify.mjs';

const wf = name => fs.readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8');
const orchestration = wf('release-orchestration.yml');
const checks = wf('release-checks.yml');
const verification = wf('production-verification.yml');

test('release risk: migrations, tax, payroll, finance, access and release machinery are high risk', () => {
  const cases = [
    ['supabase/migrations/20270201000000_x.sql', 'database migration'],
    ['staff-tax-config.mjs', 'tax'],
    ['staff-payroll.mjs', 'payroll'],
    ['staff-ledger.mjs', 'financial calculations'],
    ['staff-access-screen.mjs', 'authentication and access'],
    ['.github/workflows/production-backend-deploy.yml', 'release or deployment machinery'],
    ['environments/production.json', 'release or deployment machinery'],
    ['docs/development-testing-release-framework.md', 'release control policy'],
    ['scripts/release-evidence.mjs', 'release or deployment machinery'],
    ['scripts/candidate-integrity.mjs', 'release or deployment machinery'],
    ['scripts/staging-admission.mjs', 'release or deployment machinery'],
    ['docs/release-incident-and-recovery-runbook.md', 'release control policy'],
    ['staff-workspace-read-policy.mjs', 'workspace architecture and performance'],
    ['staff-kyc-grid.mjs', 'governance, audit and compliance'],
  ];
  for (const [file, why] of cases) {
    const r = assessRisk({files: [file]});
    assert.equal(r.risk, 'high', file);
    assert.ok(r.reasons.some(x => x.why === why), `${file} → ${why}`);
  }
});

test('release risk: changed lines inside the backend are read, not just file names', () => {
  const file = 'supabase/functions/staff-workspace-v12/index.ts';
  assert.equal(assessRisk({files: [file], lines: {[file]: ['const label = "Messenger";']}}).risk, 'routine');
  assert.equal(assessRisk({files: [file], lines: {[file]: ['const vat = amount * 0.16;']}}).risk, 'high');
  assert.equal(assessRisk({files: [file], lines: {[file]: ["if(a.category_code!=='PARTNER')deny();"]}}).risk, 'high');
  assert.equal(assessRisk({files: ['supabase/migrations/x.sql'], lines: {'supabase/migrations/x.sql': ['alter table erp_private.t add column c int;']}}).risk, 'high');
});

test('release risk: cosmetic changes are routine, and an unknown starting point is high risk', () => {
  assert.equal(assessRisk({files: ['README.md', 'staff-messenger.css'], lines: {}}).risk, 'routine');
  assert.equal(assessRisk({files: [], base: ''}).risk, 'high');
});

test('only routine releases with the switch on skip the Partner approval', () => {
  assert.equal(chooseEnvironment('routine', 'true'), 'production-routine');
  assert.equal(chooseEnvironment('routine', ''), 'production');
  assert.equal(chooseEnvironment('routine', 'yes'), 'production');
  assert.equal(chooseEnvironment('high', 'true'), 'production');
});

test('security checks catch credentials and unsafe workflows, and the repository is clean', () => {
  assert.equal(scanText('a', '-----BEGIN ' + 'PRIVATE KEY-----').length, 1); // split so this file does not trip the scan
  assert.equal(scanText('a', 'sb_secret_' + 'abcdefghijklmnopqrstuvwxyz').length, 1);
  assert.equal(scanText('a', 'sb_publishable_ibWMisivJ2reyfJl1eHP9A_HFuFY3Hc').length, 0, 'publishable keys are public by design');
  assert.ok(checkWorkflow('x.yml', 'on: pull_request_target\npermissions:\n  contents: read\n').some(f => /pull_request_target/.test(f)));
  assert.ok(checkWorkflow('x.yml', 'on: push\n').some(f => /permissions/.test(f)));
  assert.ok(checkWorkflow('production-backend-deploy.yml', 'permissions: {}\n      - uses: someone/action@v1\n').some(f => /not a GitHub-owned/.test(f)));
  assert.deepEqual(runChecks().findings, []);
});

test('pre-merge checks carry the exact names used for branch protection', () => {
  assert.match(checks, /^  pull_request:\s*$/m);
  assert.match(checks, /name: Security checks/);
  assert.match(checks, /name: Release risk assessment/);
  assert.match(checks, /node scripts\/security-checks\.mjs/);
  assert.match(checks, /node scripts\/release-risk\.mjs/);
});

test('release orchestration: staging green first, then backend, then frontend, then live verification and a report', () => {
  assert.match(orchestration, /^  push:\s*\n\s*branches:\s*\n\s*- main\s*$/m);
  assert.match(orchestration, /node scripts\/release-evidence\.mjs --commit "\$\(git rev-parse HEAD\)" --wait-seconds 5400/);
  assert.ok(orchestration.indexOf('Require the configured backend-first frontend deployment hook') < orchestration.indexOf('  backend:'));
  assert.match(orchestration, /Confirm the frontend release still matches main/);
  assert.doesNotMatch(orchestration, /Cloudflare Pages builds main automatically/);
  assert.match(orchestration, /Authenticated live access and business acceptance must be recorded separately/);
  assert.match(orchestration, /uses: \.\/\.github\/workflows\/production-backend-deploy\.yml/);
  assert.match(orchestration, /environment: \$\{\{ needs\.authorize\.outputs\.environment \}\}/);
  assert.match(orchestration, /frontend:\s*\n\s*name: Frontend deployment\s*\n\s*needs: backend/);
  assert.match(orchestration, /verify:\s*\n\s*name: Production verification\s*\n\s*needs: \[backend, frontend\]/);
  assert.match(orchestration, /uses: \.\/\.github\/workflows\/production-verification\.yml/);
  assert.match(orchestration, /name: Release completion report[\s\S]*if: always\(\)/);
  assert.match(orchestration, /RELEASE_ORCHESTRATION/);
  assert.match(orchestration, /cancel-in-progress: false/, 'a running production release is never cancelled');
  assert.ok(!/permissions:\s*write-all|contents: write/.test(orchestration), 'orchestration needs no write access');
});

test('production verification is read-only and refuses staging addresses', () => {
  assert.ok(!/secrets\./.test(verification), 'no secrets');
  assert.match(verification, /contents: read/);
  const t = targets('https://pclnexus.com');
  assert.equal(t.page, 'https://pclnexus.com/staff');
  assert.match(t.api, /^https:\/\/tafrrmcxrsorffkonrxq\.supabase\.co\//);
  assert.throws(() => targets('https://backend-staging-foundation.pcl-crm.pages.dev'), /staging/);
  assert.throws(() => targets('http://pclnexus.com'), /https/);
});
