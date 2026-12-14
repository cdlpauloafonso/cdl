/**
 * Job CLI — gera faturas mensais (Fase B).
 *
 * Uso:
 *   node scripts/generate-monthly-invoices.mjs [--dry-run] [YYYY-MM]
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
const periodArg = process.argv.find((a) => /^\d{4}-\d{2}$/.test(a));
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

function currentBillingPeriod() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function dueDateForBillingPeriod(billingPeriod) {
  const [y, m] = billingPeriod.split('-');
  return `${y}-${m}-10`;
}

function parsePrecoToCents(preco) {
  if (typeof preco === 'number' && preco > 0) return Math.round(preco * 100);
  const cleaned = String(preco ?? '0').replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
  const val = parseFloat(cleaned);
  return Number.isFinite(val) && val > 0 ? Math.round(val * 100) : 0;
}

async function main() {
  initAdmin();
  const db = admin.firestore();
  const billingPeriod = periodArg || currentBillingPeriod();
  const today = new Date().toISOString().slice(0, 10);
  const todayDate = new Date(`${today}T00:00:00.000Z`);

  console.log(`Gerando faturas · tenant=${tenantId} · competência=${billingPeriod}${dryRun ? ' (dry-run)' : ''}`);

  let created = 0;
  let skipped = 0;
  let overdue = 0;

  // Marcar vencidas
  if (dryRun) {
    overdue = await prisma.membershipInvoice.count({
      where: { tenantId, status: 'open', dueDate: { lt: todayDate } },
    });
  } else {
    const result = await prisma.membershipInvoice.updateMany({
      where: { tenantId, status: 'open', dueDate: { lt: todayDate } },
      data: { status: 'overdue' },
    });
    overdue = result.count;
  }

  const memberships = await prisma.membership.findMany({ where: { tenantId, status: 'active' } });

  for (const m of memberships) {
    const existing = await prisma.membershipInvoice.findUnique({
      where: { tenantId_membershipId_billingPeriod: { tenantId, membershipId: m.id, billingPeriod } },
    });

    if (existing) {
      skipped += 1;
      continue;
    }

    const planSnap = await db.collection('planos').doc(m.planId).get();
    const plan = planSnap.data() ?? {};
    const amountCents =
      m.amountCents > 0 ? m.amountCents : plan.amountCents > 0 ? plan.amountCents : parsePrecoToCents(plan.preco);

    if (amountCents <= 0) {
      console.warn(`Pulando ${m.id}: valor inválido`);
      skipped += 1;
      continue;
    }

    const associateSnap = await db.collection('associados').doc(m.associateId).get();
    const a = associateSnap.data() ?? {};

    if (dryRun) {
      console.log(`[dry-run] criaria fatura: membership=${m.id} valor=${amountCents}`);
      created += 1;
      continue;
    }

    await prisma.membershipInvoice.create({
      data: {
        tenantId,
        membershipId: m.id,
        associateId: m.associateId,
        associateName: a.empresa || a.razao_social || a.nome || '',
        billingPeriod,
        amountCents,
        dueDate: new Date(`${dueDateForBillingPeriod(billingPeriod)}T00:00:00.000Z`),
        status: 'open',
        description: `Mensalidade ${billingPeriod}`,
      },
    });

    await prisma.membership.update({
      where: { id: m.id },
      data: { nextBillingPeriod: billingPeriod },
    });

    created += 1;
  }

  console.log(`Concluído: ${created} criada(s), ${skipped} ignorada(s), ${overdue} marcada(s) como vencida(s).`);
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
