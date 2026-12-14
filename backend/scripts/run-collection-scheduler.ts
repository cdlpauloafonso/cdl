/**
 * CLI — régua de inadimplência (Fase D).
 *
 * Uso:
 *   npx tsx scripts/run-collection-scheduler.ts
 *   npx tsx scripts/run-collection-scheduler.ts --dry-run
 *   npx tsx scripts/run-collection-scheduler.ts 2026-07-04
 */
import 'dotenv/config';
import { initFirebaseAdmin } from '../src/lib/firebase-admin.js';
import { runCollectionScheduler } from '../src/modules/collections/scheduler.js';
import { DEFAULT_TENANT_ID } from '../src/lib/tenant.js';

const dryRun = process.argv.includes('--dry-run');
const dateArg = process.argv.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a));
const tenantId = process.env.DEFAULT_TENANT_ID?.trim() || DEFAULT_TENANT_ID;

async function main() {
  initFirebaseAdmin();
  const runDate = dateArg ?? new Date().toISOString().slice(0, 10);

  console.log(`Régua de cobrança · tenant=${tenantId} · data=${runDate}${dryRun ? ' (dry-run)' : ''}`);

  if (dryRun) {
    console.log('Dry-run: nenhum e-mail será enviado. Remova --dry-run para executar.');
    return;
  }

  const result = await runCollectionScheduler(tenantId, runDate);
  console.log(JSON.stringify(result, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
