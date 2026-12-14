/**
 * Cria memberships a partir de associados ativos (plano por nome).
 *
 * Uso:
 *   node scripts/sync-memberships-from-associados.mjs [--dry-run]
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
const prismaRequire = createRequire(join(root, 'backend/node_modules/@prisma/client/package.json'));
const { PrismaClient } = prismaRequire('@prisma/client');
const prisma = new PrismaClient();

const dryRun = process.argv.includes('--dry-run');
const credFileArg = process.argv.find((a) => a.endsWith('.json') && !a.startsWith('--'));
const tenantId = process.env.TENANT_ID?.trim() || DEFAULT_TENANT_ID;

function initAdmin() {
  if (admin.apps.length) return;
  if (credFileArg && existsSync(credFileArg)) {
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(readFileSync(credFileArg, 'utf8'))) });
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
  if (typeof preco === 'number' && preco > 0) return Math.round(preco * 100);
  const cleaned = String(preco ?? '0').replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
  const val = parseFloat(cleaned);
  return Number.isFinite(val) && val > 0 ? Math.round(val * 100) : 0;
}

function norm(s) {
  return String(s ?? '').trim().toLowerCase();
}

async function main() {
  initAdmin();
  const db = admin.firestore();

  const planosSnap = await db.collection('planos').get();
  const planByName = new Map();
  for (const p of planosSnap.docs) {
    const nome = norm(p.data().nome);
    if (nome) planByName.set(nome, { id: p.id, ...p.data() });
  }

  const associadosSnap = await db.collection('associados').get();
  let created = 0;
  let skipped = 0;

  for (const aDoc of associadosSnap.docs) {
    const a = aDoc.data();
    const docTenant = a.tenantId || tenantId;
    if (docTenant !== tenantId) continue;

    const status = a.status ?? 'ativo';
    if (status !== 'ativo') {
      skipped += 1;
      continue;
    }

    const existing = await prisma.membership.findFirst({
      where: { tenantId, associateId: aDoc.id, status: 'active' },
    });
    if (existing) {
      skipped += 1;
      continue;
    }

    const planName = norm(a.plano);
    const plan = planByName.get(planName);
    if (!plan) {
      console.warn(`Sem plano para associado ${aDoc.id} (${a.plano})`);
      skipped += 1;
      continue;
    }

    const amountCents = plan.amountCents > 0 ? plan.amountCents : parsePrecoToCents(plan.preco);
    const startedAt = new Date().toISOString().slice(0, 10);

    if (dryRun) {
      console.log(`[dry-run] membership: ${aDoc.id} → plano ${plan.id} (${plan.nome})`);
      created += 1;
      continue;
    }

    await prisma.membership.create({
      data: {
        tenantId,
        associateId: aDoc.id,
        planId: plan.id,
        planName: plan.nome,
        status: 'active',
        startedAt: new Date(`${startedAt}T00:00:00.000Z`),
        nextBillingPeriod: startedAt.slice(0, 7),
        amountCents,
      },
    });
    created += 1;
  }

  console.log(`Sync memberships: ${created} criada(s), ${skipped} ignorada(s)${dryRun ? ' (dry-run)' : ''}.`);
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
