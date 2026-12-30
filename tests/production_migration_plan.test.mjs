import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {productionMigrationPlan} from '../scripts/production-migration-plan.mjs';

const approved = '20270401200000_assistant_task_clock.sql';
const next = '20270405100000_activity_start_date_corrections.sql';

test('no pending migrations use the normal production push', () => {
  assert.deepEqual(productionMigrationPlan('20270102100000', []), {
    includeAll:false, pending:[], outOfOrder:null,
  });
});

test('forward migrations use the normal production push', () => {
  assert.deepEqual(productionMigrationPlan('20270102100000', ['supabase/migrations/20270103100000_next.sql']), {
    includeAll:false, pending:['20270103100000_next.sql'], outOfOrder:null,
  });
});

test('only the exact reviewed pair may be applied with one older migration', () => {
  assert.deepEqual(productionMigrationPlan('20270402100000', [next, approved]), {
    includeAll:true, pending:[approved, next], outOfOrder:approved,
  });
});

test('blocks other older migrations and any set that differs from the reviewed pair', () => {
  const blocked = /older than the last applied production migration/;
  assert.throws(() => productionMigrationPlan('20270402100000', ['20270401110000_other.sql']), blocked);
  assert.throws(() => productionMigrationPlan('20270402100000', [approved]), blocked);
  assert.throws(() => productionMigrationPlan('20270402100000', [approved, next, '20270406100000_more.sql']), blocked);
  assert.throws(() => productionMigrationPlan('20270405100000', [approved, next]), blocked);
});

test('the apply step pins the contents of the same reviewed pair', () => {
  const workflow = readFileSync('.github/workflows/production-backend-deploy.yml', 'utf8');
  for (const file of [approved, next]) {
    const hash = execFileSync('git', ['hash-object', `supabase/migrations/${file}`], {encoding:'utf8'}).trim();
    assert.ok(workflow.includes(`'${file}':'${hash}'`), file);
  }
});

test('rejects malformed migration names or remote versions', () => {
  assert.throws(() => productionMigrationPlan('20270102100000', ['not-a-migration.sql']), /Invalid pending migration name/);
  assert.throws(() => productionMigrationPlan('latest', []), /Invalid last applied production migration/);
});
