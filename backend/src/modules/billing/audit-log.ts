import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import type { AuditLogRecord } from './types.js';

export async function writeAuditLog(input: {
  tenantId: string;
  action: string;
  entityType: string;
  entityId: string;
  userId: string;
  userEmail?: string;
  metadata?: Record<string, unknown>;
}): Promise<string> {
  const row = await prisma.billingAuditLog.create({
    data: {
      tenantId: input.tenantId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      userId: input.userId,
      userEmail: input.userEmail,
      metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
    },
  });
  return row.id;
}

export async function listAuditLogsForEntity(
  tenantId: string,
  entityType: string,
  entityId: string,
  limit = 20,
): Promise<AuditLogRecord[]> {
  const rows = await prisma.billingAuditLog.findMany({
    where: { tenantId, entityType, entityId },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });

  return rows.map((row) => ({
    id: row.id,
    tenantId: row.tenantId,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    userId: row.userId ?? '',
    userEmail: row.userEmail,
    metadata: (row.metadata as Record<string, unknown> | null) ?? {},
  }));
}
