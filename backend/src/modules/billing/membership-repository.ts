import type { Membership as MembershipRow, MembershipStatus } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { getAdminFirestore } from '../../lib/firebase-admin.js';
import { getAssociadoById } from '../associates/repository.js';
import type { MembershipRecord } from './types.js';
import { parseDateOnly, toDateOnlyString } from './prisma-utils.js';

function toRecord(row: MembershipRow): MembershipRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    associateId: row.associateId,
    planId: row.planId,
    planName: row.planName,
    status: row.status,
    startedAt: toDateOnlyString(row.startedAt)!,
    endedAt: toDateOnlyString(row.endedAt),
    nextBillingPeriod: row.nextBillingPeriod,
    amountCents: row.amountCents,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
  };
}

export async function listMemberships(
  tenantId: string,
  filters?: { associateId?: string; status?: MembershipStatus },
): Promise<MembershipRecord[]> {
  const rows = await prisma.membership.findMany({
    where: {
      tenantId,
      ...(filters?.associateId ? { associateId: filters.associateId } : {}),
      ...(filters?.status ? { status: filters.status } : {}),
    },
    orderBy: { startedAt: 'desc' },
  });
  return rows.map(toRecord);
}

export async function getMembershipById(
  tenantId: string,
  id: string,
): Promise<MembershipRecord | null> {
  const row = await prisma.membership.findFirst({ where: { id, tenantId } });
  return row ? toRecord(row) : null;
}

export async function getActiveMembershipForAssociate(
  tenantId: string,
  associateId: string,
): Promise<MembershipRecord | null> {
  const list = await listMemberships(tenantId, { associateId, status: 'active' });
  return list[0] ?? null;
}

export async function createMembership(input: {
  tenantId: string;
  associateId: string;
  planId: string;
  planName?: string;
  amountCents: number;
  startedAt: string;
  status?: MembershipStatus;
  createdBy?: string;
}): Promise<MembershipRecord> {
  const associate = await getAssociadoById(input.tenantId, input.associateId);
  if (!associate) throw new Error('Associado não encontrado.');

  const existing = await getActiveMembershipForAssociate(input.tenantId, input.associateId);
  if (existing) {
    throw new Error('Associado já possui uma mensalidade ativa.');
  }

  // Catálogo de planos permanece no Firestore (fora do escopo desta migração).
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');
  const planSnap = await db.collection('planos').doc(input.planId).get();
  if (!planSnap.exists) throw new Error('Plano não encontrado.');

  const startedAt = input.startedAt.slice(0, 10);
  const nextBillingPeriod = startedAt.slice(0, 7);

  const row = await prisma.membership.create({
    data: {
      tenantId: input.tenantId,
      associateId: input.associateId,
      planId: input.planId,
      planName: input.planName ?? String(planSnap.data()?.nome ?? ''),
      status: input.status ?? 'active',
      startedAt: parseDateOnly(startedAt),
      nextBillingPeriod,
      amountCents: input.amountCents,
      createdBy: input.createdBy,
    },
  });
  return toRecord(row);
}

export async function updateMembership(
  tenantId: string,
  id: string,
  patch: Partial<
    Pick<
      MembershipRecord,
      'status' | 'endedAt' | 'nextBillingPeriod' | 'planId' | 'planName' | 'amountCents'
    >
  >,
  updatedBy?: string,
): Promise<MembershipRecord> {
  const current = await getMembershipById(tenantId, id);
  if (!current) throw new Error('Mensalidade não encontrada.');

  const row = await prisma.membership.update({
    where: { id },
    data: {
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.endedAt !== undefined
        ? { endedAt: patch.endedAt ? parseDateOnly(patch.endedAt) : null }
        : {}),
      ...(patch.nextBillingPeriod !== undefined
        ? { nextBillingPeriod: patch.nextBillingPeriod }
        : {}),
      ...(patch.planId !== undefined ? { planId: patch.planId } : {}),
      ...(patch.planName !== undefined ? { planName: patch.planName } : {}),
      ...(patch.amountCents !== undefined ? { amountCents: patch.amountCents } : {}),
      ...(updatedBy ? { updatedBy } : {}),
    },
  });
  return toRecord(row);
}
