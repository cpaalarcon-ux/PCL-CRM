import test from 'node:test';
import assert from 'node:assert/strict';
import {productionMigrationPlan} from '../scripts/production-migration-plan.mjs';

const approved = '20261231130000_partner_self_approval_override.sql';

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

test('only the single staging-tested Partner override migration may be applied out of order', () => {
  assert.deepEqual(productionMigrationPlan('20270102100000', [`supabase/migrations/${approved}`]), {
    includeAll:true, pending:[approved], outOfOrder:approved,
  });
});

test('blocks other older migrations and any mixed batch that would broaden include-all', () => {
  assert.throws(() => productionMigrationPlan('20270102100000', ['20261231120000_partner_managed_social_access.sql']), /older than the last applied production migration/);
  assert.throws(() => productionMigrationPlan('20270102100000', [approved,'20270103100000_next.sql']), /older than the last applied production migration/);
});

test('rejects malformed migration names or remote versions', () => {
  assert.throws(() => productionMigrationPlan('20270102100000', ['not-a-migration.sql']), /Invalid pending migration name/);
  assert.throws(() => productionMigrationPlan('latest', []), /Invalid last applied production migration/);
});
