/**
 * Fase A — backfill tenantId em associados, planos e índice CNPJ.
 *
 * Uso:
 *   node scripts/backfill-tenant-associates.mjs [--dry-run]
 *   node scripts/backfill-tenant-associates.mjs /caminho/serviceAccount.json
 *
 * Variáveis:
 *   FIREBASE_SERVICE_ACCOUNT_JSON | GOOGLE_APPLICATION_CREDENTIALS
 *   TENANT_ID (default: cdl-paulo-afonso)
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

async function backfillCollection(db, collectionName, stats) {
  const snap = await db.collection(collectionName).get();
  let batch = db.batch();
  let ops = 0;

  for (const doc of snap.docs) {
    const data = doc.data();
    if (data.tenantId === tenantId) {
      stats.skipped += 1;
      continue;
    }
    const patch = { tenantId, updated_at: admin.firestore.Timestamp.now() };
    if (dryRun) {
      stats.updated += 1;
      continue;
    }
    batch.update(doc.ref, patch);
    stats.updated += 1;
    ops += 1;
    if (ops >= 400) {
      await batch.commit();
      batch = db.batch();
      ops = 0;
    }
  }
  if (!dryRun && ops > 0) await batch.commit();
  stats.total = snap.size;
}

async function backfillCnpjIndex(db, stats) {
  const snap = await db.collection('associadosCnpjIndex').get();
  let batch = db.batch();
  let ops = 0;

  for (const doc of snap.docs) {
    const data = doc.data();
    if (data.tenantId === tenantId) {
      stats.skipped += 1;
      continue;
    }
    const patch = { tenantId, updatedAt: admin.firestore.Timestamp.now() };
    if (dryRun) {
      stats.updated += 1;
      continue;
    }
    batch.set(doc.ref, patch, { merge: true });
    stats.updated += 1;
    ops += 1;
    if (ops >= 400) {
      await batch.commit();
      batch = db.batch();
      ops = 0;
    }
  }
  if (!dryRun && ops > 0) await batch.commit();
  stats.total = snap.size;
}

async function main() {
  initAdmin();
  const db = admin.firestore();

  console.log(`Tenant: ${tenantId}${dryRun ? ' (dry-run)' : ''}`);

  const associados = { total: 0, updated: 0, skipped: 0 };
  const planos = { total: 0, updated: 0, skipped: 0 };
  const index = { total: 0, updated: 0, skipped: 0 };

  await backfillCollection(db, 'associados', associados);
  console.log(`associados: ${associados.updated} atualizado(s), ${associados.skipped} já ok, ${associados.total} total`);

  await backfillCollection(db, 'planos', planos);
  console.log(`planos: ${planos.updated} atualizado(s), ${planos.skipped} já ok, ${planos.total} total`);

  const solicitacoes = { total: 0, updated: 0, skipped: 0 };
  await backfillCollection(db, 'solicitacoesAssociacao', solicitacoes);
  console.log(
    `solicitacoesAssociacao: ${solicitacoes.updated} atualizado(s), ${solicitacoes.skipped} já ok, ${solicitacoes.total} total`,
  );

  await backfillCnpjIndex(db, index);
  console.log(`associadosCnpjIndex: ${index.updated} atualizado(s), ${index.skipped} já ok, ${index.total} total`);

  if (dryRun) {
    console.log('Dry-run concluído — nenhuma escrita realizada.');
  } else {
    console.log('Backfill tenantId concluído.');
  }
}

main().catch((err) => {
  console.error('Erro no backfill:', err);
  process.exit(1);
});
