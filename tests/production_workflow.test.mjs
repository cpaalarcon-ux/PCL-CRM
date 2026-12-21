import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {stripTypeScriptTypes} from 'node:module';
import {readLinkedMigrationHistory,verifyChangeDeskMigrations} from '../scripts/verify-change-desk-migrations.mjs';

const prod = fs.readFileSync(new URL('../.github/workflows/production-backend-deploy.yml', import.meta.url), 'utf8');
const staging = fs.readFileSync(new URL('../.github/workflows/staging-backend-deploy.yml', import.meta.url), 'utf8');
const hosted = fs.readFileSync(new URL('../.github/workflows/staging-hosted-uat.yml', import.meta.url), 'utf8');
const browser = fs.readFileSync(new URL('../.github/workflows/staging-browser-uat.yml', import.meta.url), 'utf8');
const migrationPlan = fs.readFileSync(new URL('../scripts/production-migration-plan.mjs', import.meta.url), 'utf8');
const REF = 'yfjiculexbzpkvtapudk';

test('production workflow needs a production environment, a typed confirmation and main only', () => {
  assert.match(prod, /DEPLOY TO PRODUCTION/);
  assert.match(prod, /workflow_dispatch/);
  assert.match(prod, /^  workflow_call:\s*$/m, 'the release orchestration calls it');
  assert.ok(!/\n\s*push:/.test(prod), 'no push trigger: production is started by a person or the release orchestration');
  assert.match(prod, /origin\/main/);
});

test('production uses the protected environment unless the routine path is chosen, and the routine path never migrates', () => {
  const env = prod.match(/^    environment: (.+)$/m)?.[1] || '';
  assert.equal(env, "${{ inputs.environment == 'production-routine' && 'production-routine' || 'production' }}",
    'manual runs and anything but production-routine fall back to the protected environment');
  assert.match(prod, /default: production\n/);
  const guard = prod.indexOf('Refuse migrations on the routine path');
  assert.ok(guard > prod.indexOf('Check pending migrations (dry run)') && guard < prod.indexOf('- name: Apply pending migrations'),
    'the routine path stops before any migration is applied');
  assert.match(prod, /if: inputs\.environment == 'production-routine'/);
});

test('production workflow takes its project from a variable and refuses the staging project', () => {
  assert.match(prod, /PROJECT_REF: \$\{\{ vars\.PROD_PROJECT_REF \}\}/);
  const uses = prod.split('\n').filter(l => l.includes(REF));
  assert.equal(uses.length, 1, 'the staging reference appears once, only to be refused');
  assert.ok(uses.some(l => l.startsWith('  STAGING_PROJECT_REF:')));
  assert.match(prod, /\[ "\$PROJECT_REF" != "\$STAGING_PROJECT_REF" \]/);
});

test('production uses its own secrets and staging never does', () => {
  assert.match(prod, /secrets\.PROD_SUPABASE_ACCESS_TOKEN/);
  assert.match(prod, /secrets\.PROD_SUPABASE_DB_PASSWORD/);
  assert.ok(!/secrets\.SUPABASE_(ACCESS_TOKEN|DB_PASSWORD)/.test(prod), 'production must not read the staging secrets');
  assert.ok(!/PROD_/.test(staging), 'the staging workflow must not read production values');
  assert.match(staging, new RegExp(`PROJECT_REF: ${REF}`));
});

test('production requires green staging checks, migration safety and the same function settings as staging', () => {
  assert.match(prod, /node scripts\/release-evidence\.mjs --commit "\$\(git rev-parse HEAD\)" --wait-seconds 0/);
  assert.ok(prod.indexOf('Require green staging checks on this exact commit') < prod.indexOf('Link the production project'));
  assert.match(prod, /tests\/release_evidence\.test\.mjs/);
  assert.match(prod, /tests\/published_staging_identity\.test\.mjs/);
  assert.match(prod, /db push --linked --dry-run/);
  assert.match(migrationPlan, /older than the last applied production migration/);
  assert.match(prod, /steps\.migration_plan\.outputs\.include_all/);
  assert.match(prod, /functions deploy staff-workspace-v12 --project-ref "\$PROJECT_REF" --no-verify-jwt/);
});

test('both required staging checks can be dispatched on the exact main release commit', () => {
  assert.match(prod, /--commit "\$\(git rev-parse HEAD\)"/);
  for (const workflow of [staging, browser]) {
    assert.match(workflow, /^  workflow_dispatch:\s*$/m);
  }
});

test('production sets its own site address and allowed origins and refuses staging ones', () => {
  assert.match(prod, /vars\.PROD_SITE_ORIGIN/);
  assert.match(prod, /vars\.PROD_ALLOWED_ORIGINS/);
  assert.match(prod, /supabase secrets set PCL_SITE_ORIGIN=/);
  assert.match(prod, /\*backend-staging-foundation\*/);
  const preflight = prod.indexOf('Validate production site addresses before deployment');
  assert.ok(preflight >= 0 && preflight < prod.indexOf('Link the production project'));
  assert.match(prod, /PROD_ALLOWED_ORIGINS must include PROD_SITE_ORIGIN/);
  assert.ok(prod.indexOf('secrets set PCL_SITE_ORIGIN') < prod.indexOf('functions deploy staff-workspace-v12'), 'settings are in place before the function goes live');
});
test('the production Edge Function entry point can be parsed', () => {
  const source = fs.readFileSync(new URL('../supabase/functions/staff-workspace-v12/index.ts', import.meta.url), 'utf8');
  execFileSync(process.execPath, ['--input-type=module', '--check'], {input: stripTypeScriptTypes(source), stdio: 'pipe'});
});

test('production only acknowledges Change Desk migrations with exact recorded fingerprints', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcl-change-desk-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const migrationDir = pathToFileURL(dir + path.sep);
  const verifyStep = 'node scripts/verify-change-desk-migrations.mjs';
  assert.ok(prod.includes(verifyStep));
  assert.ok(prod.indexOf(verifyStep) < prod.indexOf('db push --linked --dry-run'));
  assert.ok(!staging.includes(verifyStep));
  const recorded =
  [
  {
    "version": "20261209122241",
    "name": "f9e5b75f-7843-451d-8222-edc28e7534e2",
    "statement_count": 1,
    "sha256": "3019ecad80c377f11eb2936716e537540b9bea5148dccea308590a00af8676a9"
  },
  {
    "version": "20261209122340",
    "name": "03ebda82-0d68-4d19-a47b-272991a1d330",
    "statement_count": 1,
    "sha256": "44e5a9ca2f20a2d90aa76762eec89ec2e9251444f20618e733748ad859a2a0b7"
  },
  {
    "version": "20261209122418",
    "name": "cf9dbb9a-fe6c-4eb4-811d-1a90ffd599c3",
    "statement_count": 1,
    "sha256": "c49e457e273e124718e0a8e0e56d587d89950d8297d5b553ebb485c0976ff30b"
  },
  {
    "version": "20261209131929",
    "name": "d5826ecf-9e49-4b6f-892e-3be40c4bd562",
    "statement_count": 1,
    "sha256": "50a6b9a3d95d9cb9312b74563e79427420f5d221867524fb81d09909cd3da96e"
  }
  ];
  const projectRef = 'tafrrmcxrsorffkonrxq';
  const verify = (rows, ref=projectRef) => verifyChangeDeskMigrations({
    projectRef:ref, migrationDir,
    readHistory:async query => {
      assert.match(query, /supabase_migrations\.schema_migrations/);
      return rows;
    },
  });
  await assert.rejects(verify(recorded, REF), /belong to the PCL production/);
  await assert.rejects(verify(recorded.slice(1)), /not all recorded/);
  await assert.rejects(verify(recorded.map((row, i) => i===2?{...row,sha256:'changed'}:row)), /20261209122418 does not match/);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.deepEqual(await verify(recorded), recorded.map(row=>row.version));
  for (const file of fs.readdirSync(dir)) {
    assert.match(fs.readFileSync(path.join(dir,file),'utf8'), /RAISE EXCEPTION .* must already be applied/);
  }
});

test('the migration verifier uses the linked Postgres connection read-only', () => {
  const projectRef = 'tafrrmcxrsorffkonrxq';
  const poolerUrl = `postgresql://postgres.${projectRef}@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`;
  const query = 'select 1';
  const run = (exe, args, opts) => {
    assert.equal(exe, 'psql');
    assert.equal(args.at(-1), "BEGIN READ ONLY; SET LOCAL statement_timeout='30s'; select 1; COMMIT;");
    assert.equal(opts.env.PGUSER, `postgres.${projectRef}`);
    assert.equal(opts.env.PGSSLMODE, 'require');
    assert.ok(!args.includes('test-password'));
    return '[]';
  };
  const input = {projectRef,poolerUrl,query,run,password:'test-password'};
  assert.deepEqual(readLinkedMigrationHistory(input), []);
  assert.throws(()=>readLinkedMigrationHistory({...input,poolerUrl:poolerUrl.replace(projectRef,REF)}), /does not match/);
});

test('both required staging checks run on every push to main', () => {
  for (const workflow of [staging, browser]) {
    const push = workflow.split(/^  [a-z_]+:\s*$/m)[1] || '';
    assert.match(workflow, /^  push:\s*$/m);
    assert.match(push, /^      - main\s*$/m);
  }
});

test('staging checks also run before merging: pull requests into main', () => {
  const prBranches = w => (w.match(/^  pull_request:\s*\n((?:    .*\n|      .*\n)+)/m)?.[1] || '');
  assert.match(prBranches(browser), /^      - main\s*$/m);
  assert.match(prBranches(staging), /^      - main\s*$/m);
  assert.match(browser, /name: Automated regression tests/);
  assert.match(browser, /name: Staging browser UAT/);
  assert.match(staging, /name: Staging backend verification/);
  assert.match(staging, /name: Staging hosted UAT/);
});

test('staging deploys automatically but only from the staging branch, main or a pull request into main', () => {
  assert.match(staging, /^      - deploy\/staging-backend\s*$/m);
  assert.match(staging, /merge-base --is-ancestor HEAD origin\/backend\/staging-foundation/);
  assert.match(staging, /merge-base --is-ancestor HEAD origin\/main/);
  assert.match(staging, /!github\.event\.pull_request\.draft/);
  assert.ok(!/pull_request_target/.test(staging), 'fork pull requests never receive staging secrets');
});

test('the hosted check runs again after a successful staging deployment, on the deployed commit', () => {
  assert.match(hosted, /workflow_run:\s*\n\s*workflows: \['Staging backend deploy'\]/);
  assert.match(hosted, /github\.event\.workflow_run\.conclusion == 'success'/);
  assert.match(hosted, /ref: \$\{\{ github\.event\.workflow_run\.head_sha \|\| github\.sha \}\}/);
});

test('shared staging verifies immutable source and exact preview admission before mutations, then holds the lock through hosted UAT',()=>{
  const source=staging.indexOf('Verify candidate and immutable migration history');
  const admission=staging.indexOf('Require exact shared-staging admission before mutation');
  const isolation=staging.indexOf('Verify schema-change isolation policy');
  assert.ok(source>=0&&source<isolation&&isolation<admission&&admission<staging.indexOf('Link the staging project'));
  assert.match(staging,/group: staging-backend-deploy/);
  assert.match(hosted,/group: staging-backend-deploy/);
  assert.match(staging,/github\.ref == 'refs\/heads\/main'\n    runs-on/);
  assert.match(staging,/node scripts\/staging-admission\.mjs --page/);
  assert.ok(!hosted.match(/^      - main$/m),'required main hosted UAT belongs to backend deployment lock');
  assert.ok(staging.indexOf('Verify final published staging identity')>staging.indexOf('Hosted staging check'));
});
