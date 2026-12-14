/**
 * Fase A — enriquece `planos` com campos AssociatePlan (amountCents, periodicity).
 * Mantém campos legados nome, preco, periodicidade para o frontend atual.
 *
 * Uso:
 *   node scripts/migrate-planos-associate-plan.mjs [--dry-run]
 */

import { createRequire } from 'module';
import { existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const DEFAULT_TENANT_ID = 'cdl-paulo-afonso';
const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const require = createRequire(join(root, 'frontend/node_modules/firebase-admin/package.json'));
const admin = require('firebase-admin');

const dryRun = process.argv.includes('--dry-run');
const credFileArg = process.argv.find((a) => a.endsWith('.json') && !a.startsWith('--'));
const tenantId = process.env.TENANT_ID?.trim() || DEFAULT_TENANT_ID;

function initAdmin() {
  if (admin.apps.length) return;
  if (credFileArg && existsSync(credFileArg)) {
    const key = JSON.parse(readFileSync(credFileArg, 'utf8'));
    admin.initializeApp({ credential: admin.credential.cert(key) });
    return;
  }
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (raw) {
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
    return;
  }
  admin.initializeApp();
}

function parsePrecoToCents(preco) {
  if (preco == null || preco === '') return 0;
  if (typeof preco === 'number') {
    if (!Number.isFinite(preco) || preco < 0) return 0;
    return Math.round(preco * 100);
  }
  const cleaned = String(preco)
    .replace(/[^\d,.-]/g, '')
    .replace(/\./g, '')
    .replace(',', '.');
  const val = parseFloat(cleaned);
  if (!Number.isFinite(val) || val < 0) return 0;
  return Math.round(val * 100);
}

function normalizePlanPeriodicity(raw) {
  const s = (raw ?? '').toLowerCase().trim();
  if (s.includes('anual') || s.includes('ano') || s.includes('year')) return 'yearly';
  if (s.includes('trim')) return 'quarterly';
  return 'monthly';
}

async function main() {
  initAdmin();
  const db = admin.firestore();
  const snap = await db.collection('planos').get();

  let updated = 0;
  let skipped = 0;
  let batch = db.batch();
  let ops = 0;

  for (const doc of snap.docs) {
    const data = doc.data();
    const amountCents = parsePrecoToCents(data.preco);
    const periodicity = normalizePlanPeriodicity(data.periodicidade);
    const needsTenant = data.tenantId !== tenantId;
    const needsAmount = data.amountCents !== amountCents;
    const needsPeriodicity = data.periodicity !== periodicity;

    if (!needsTenant && !needsAmount && !needsPeriodicity) {
      skipped += 1;
      continue;
    }

    const patch = {
      ...(needsTenant ? { tenantId } : {}),
      ...(needsAmount ? { amountCents } : {}),
      ...(needsPeriodicity ? { periodicity } : {}),
      updated_at: admin.firestore.Timestamp.now(),
    };

    if (dryRun) {
      console.log(`[dry-run] ${doc.id}:`, patch);
      updated += 1;
      continue;
    }

    batch.update(doc.ref, patch);
    updated += 1;
    ops += 1;
    if (ops >= 400) {
      await batch.commit();
      batch = db.batch();
      ops = 0;
    }
  }

  if (!dryRun && ops > 0) await batch.commit();

  console.log(
    `planos: ${updated} migrado(s), ${skipped} já ok, ${snap.size} total${dryRun ? ' (dry-run)' : ''}`,
  );
}

main().catch((err) => {
  console.error('Erro na migração de planos:', err);
  process.exit(1);
});
