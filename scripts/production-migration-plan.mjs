import path from 'node:path';
import {pathToFileURL} from 'node:url';

// One recovery only: the exact and complete pending set that may include an older migration.
// The apply step in production-backend-deploy.yml also pins the contents and the production tip.
const APPROVED_RECOVERY = [
  '20270401200000_assistant_task_clock.sql',
  '20270405100000_activity_start_date_corrections.sql',
];

function migrationName(file) {
  return String(file).trim().split(/[\\/]/).at(-1);
}

export function productionMigrationPlan(lastApplied, pendingFiles) {
  const pending = [...new Set(pendingFiles.map(migrationName).filter(Boolean))].sort();
  const last = String(lastApplied || '').trim();
  if (last && !/^\d{14}$/.test(last)) throw new Error(`Invalid last applied production migration: ${last}`);
  if (!pending.length) return {includeAll:false, pending, outOfOrder:null};

  for (const file of pending) {
    if (!/^\d{14}_[A-Za-z0-9_]+\.sql$/.test(file)) {
      throw new Error(`Invalid pending migration name: ${file}`);
    }
  }

  if (!last) return {includeAll:false, pending, outOfOrder:null};

  const older = pending.filter(file => file.slice(0,14) <= last);
  if (!older.length) return {includeAll:false, pending, outOfOrder:null};

  if (older.length === 1 && older[0] === APPROVED_RECOVERY[0] && pending.join() === APPROVED_RECOVERY.join()) {
    return {includeAll:true, pending, outOfOrder:older[0]};
  }

  throw new Error(`${older.join(', ')} is older than the last applied production migration. Stop and reconcile by hand.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const last = process.env.LAST_APPLIED_MIGRATION || '';
    const pending = (process.env.PENDING_MIGRATIONS || '').split(/\s+/).filter(Boolean);
    const plan = productionMigrationPlan(last, pending);
    console.log(`include_all=${plan.includeAll}`);
    console.log(`allowed_out_of_order=${plan.outOfOrder || 'none'}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
