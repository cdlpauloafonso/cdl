import type {
  FinanceAccountKind,
  FinanceAttachmentKind,
  FinanceContactKind,
  FinanceMovementType,
  FinanceRecurrenceFrequency,
  FinanceScheduleKind,
  FinanceTransaction,
  FinanceTransactionStatus,
} from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { parseDateOnly, toDateOnlyString } from '../billing/prisma-utils.js';
import {
  createCashCategory,
  listCashCategories,
  listCashEntries,
} from './cash-book-repository.js';
import {
  addDaysIso,
  addMonthsIso,
  computeTransactionTotal,
  daysBetweenIso,
  displayTransactionStatus,
  recurrenceOccurrenceDates,
  remainingAmount,
  splitInstallments,
  statusAfterPayment,
  todayInBrazil,
  type FinanceDisplayStatus,
} from './transaction-money.js';

export type FinanceActor = { userId: string; userEmail?: string };

export type FinanceTransactionRecord = {
  id: string;
  code: string;
  type: FinanceMovementType;
  description: string;
  categoryId: string | null;
  subcategoryId: string | null;
  costCenterId: string | null;
  originalAmountCents: number;
  discountCents: number;
  surchargeCents: number;
  interestCents: number;
  fineCents: number;
  totalAmountCents: number;
  paidAmountCents: number;
  remainingAmountCents: number;
  currency: string;
  competenceDate: string;
  issueDate: string | null;
  dueDate: string | null;
  paymentDate: string | null;
  contactId: string | null;
  accountId: string | null;
  destinationAccountId: string | null;
  paymentMethod: string | null;
  status: FinanceTransactionStatus;
  displayStatus: FinanceDisplayStatus;
  scheduleKind: FinanceScheduleKind;
  installmentCount: number | null;
  installmentNumber: number | null;
  parentTransactionId: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateFinanceTransactionInput = {
  type: FinanceMovementType;
  description: string;
  categoryId?: string;
  subcategoryId?: string;
  costCenterId?: string;
  originalAmountCents: number;
  discountCents?: number;
  surchargeCents?: number;
  interestCents?: number;
  fineCents?: number;
  competenceDate: string;
  issueDate?: string;
  dueDate?: string;
  paymentDate?: string;
  paidAmountCents?: number;
  contactId?: string;
  accountId?: string;
  destinationAccountId?: string;
  paymentMethod?: string;
  status?: FinanceTransactionStatus;
  scheduleKind?: FinanceScheduleKind;
  installmentCount?: number;
  recurrenceFrequency?: FinanceRecurrenceFrequency;
  recurrenceEndDate?: string;
  notes?: string;
};

function toRecord(row: FinanceTransaction): FinanceTransactionRecord {
  const dueDate = toDateOnlyString(row.dueDate);
  return {
    id: row.id,
    code: row.code,
    type: row.type,
    description: row.description,
    categoryId: row.categoryId,
    subcategoryId: row.subcategoryId,
    costCenterId: row.costCenterId,
    originalAmountCents: row.originalAmountCents,
    discountCents: row.discountCents,
    surchargeCents: row.surchargeCents,
    interestCents: row.interestCents,
    fineCents: row.fineCents,
    totalAmountCents: row.totalAmountCents,
    paidAmountCents: row.paidAmountCents,
    remainingAmountCents: row.remainingAmountCents,
    currency: row.currency,
    competenceDate: toDateOnlyString(row.competenceDate)!,
    issueDate: toDateOnlyString(row.issueDate),
    dueDate,
    paymentDate: toDateOnlyString(row.paymentDate),
    contactId: row.contactId,
    accountId: row.accountId,
    destinationAccountId: row.destinationAccountId,
    paymentMethod: row.paymentMethod,
    status: row.status,
    displayStatus: displayTransactionStatus({
      status: row.status,
      dueDate,
      remainingAmountCents: row.remainingAmountCents,
    }),
    scheduleKind: row.scheduleKind,
    installmentCount: row.installmentCount,
    installmentNumber: row.installmentNumber,
    parentTransactionId: row.parentTransactionId,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function nextCode(tenantId: string): Promise<string> {
  const sequence = await prisma.financeSequence.upsert({
    where: { tenantId },
    create: { tenantId, nextCode: 2 },
    update: { nextCode: { increment: 1 } },
  });
  const current = sequence.nextCode - 1;
  return `TR-${String(current).padStart(6, '0')}`;
}

async function writeHistory(
  tenantId: string,
  transactionId: string,
  action: string,
  actor: FinanceActor,
  detail?: string,
) {
  await prisma.financeTransactionHistory.create({
    data: {
      tenantId,
      transactionId,
      action,
      userId: actor.userId,
      userEmail: actor.userEmail,
      detail,
    },
  });
}

export function normalizeFinanceCategoryName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
}

export function selectManagedFinanceCategories<T extends { id: string; name: string; parentId: string | null; active: boolean }>(
  cashNames: string[],
  financeCategories: T[],
): T[] {
  const managed = new Set(cashNames.map(normalizeFinanceCategoryName).filter(Boolean));
  const roots = financeCategories.filter(
    (category) => category.active && !category.parentId && managed.has(normalizeFinanceCategoryName(category.name)),
  );
  const rootIds = new Set(roots.map((category) => category.id));
  const children = financeCategories.filter(
    (category) => category.active && category.parentId && rootIds.has(category.parentId),
  );
  return [...roots, ...children].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export async function ensureFinanceDefaults(tenantId: string) {
  const accountCount = await prisma.financeAccount.count({ where: { tenantId } });
  if (accountCount === 0) {
    await prisma.financeAccount.create({ data: { tenantId, name: 'Caixa', kind: 'cash' } });
  }
}

async function findFinanceRootByName(tenantId: string, name: string) {
  const wanted = normalizeFinanceCategoryName(name);
  const roots = await prisma.financeCategory.findMany({
    where: { tenantId, parentId: null },
  });
  return roots.find((category) => normalizeFinanceCategoryName(category.name) === wanted) ?? null;
}

export async function ensureFinanceCategoryForCashName(tenantId: string, name: string) {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Nome da categoria é obrigatório.');
  const existing = await findFinanceRootByName(tenantId, trimmed);
  if (existing) {
    if (existing.active && existing.name === trimmed) return existing;
    return prisma.financeCategory.update({
      where: { id: existing.id },
      data: { active: true, name: trimmed },
    });
  }
  return prisma.financeCategory.create({
    data: { tenantId, name: trimmed },
  });
}

export async function syncManagedFinanceCategories(tenantId: string) {
  const cashCategories = await listCashCategories(tenantId);
  for (const cashCategory of cashCategories) {
    await ensureFinanceCategoryForCashName(tenantId, cashCategory.nome);
  }
  const financeCategories = await prisma.financeCategory.findMany({ where: { tenantId } });
  return selectManagedFinanceCategories(
    cashCategories.map((category) => category.nome),
    financeCategories,
  );
}

export async function listFinanceCategories(tenantId: string) {
  return syncManagedFinanceCategories(tenantId);
}

export async function renameManagedFinanceCategory(tenantId: string, previousNome: string, nextNome: string) {
  const previous = previousNome.trim();
  const next = nextNome.trim();
  if (!next) throw new Error('Nome da categoria é obrigatório.');
  if (normalizeFinanceCategoryName(previous) === normalizeFinanceCategoryName(next)) {
    const current = await findFinanceRootByName(tenantId, previous);
    if (current && current.name !== next) {
      return prisma.financeCategory.update({ where: { id: current.id }, data: { name: next, active: true } });
    }
    return current ?? ensureFinanceCategoryForCashName(tenantId, next);
  }
  const conflict = await findFinanceRootByName(tenantId, next);
  const current = await findFinanceRootByName(tenantId, previous);
  if (conflict && current && conflict.id !== current.id) {
    throw new Error('Já existe uma categoria financeira com esse nome.');
  }
  if (conflict && !current) {
    return prisma.financeCategory.update({
      where: { id: conflict.id },
      data: { name: next, active: true },
    });
  }
  if (!current) return ensureFinanceCategoryForCashName(tenantId, next);
  return prisma.financeCategory.update({
    where: { id: current.id },
    data: { name: next, active: true },
  });
}

export async function deactivateManagedFinanceCategory(tenantId: string, name: string) {
  const current = await findFinanceRootByName(tenantId, name);
  if (!current) return;
  await prisma.financeCategory.updateMany({
    where: { tenantId, OR: [{ id: current.id }, { parentId: current.id }] },
    data: { active: false },
  });
}

export async function createManagedFinanceCategory(tenantId: string, name: string) {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Nome da categoria é obrigatório.');
  const cashCategories = await listCashCategories(tenantId);
  const existingCash = cashCategories.find(
    (category) => normalizeFinanceCategoryName(category.nome) === normalizeFinanceCategoryName(trimmed),
  );
  if (!existingCash) {
    await createCashCategory(tenantId, { nome: trimmed });
  }
  return ensureFinanceCategoryForCashName(tenantId, existingCash?.nome ?? trimmed);
}

async function assertManagedCategory(
  tenantId: string,
  categoryId: string,
  subcategoryId: string | undefined,
  allowUnmanagedCategory: boolean,
) {
  const category = await prisma.financeCategory.findFirst({
    where: { id: categoryId, tenantId, active: true, parentId: null },
  });
  if (!category) throw new Error('Categoria inválida.');
  if (!allowUnmanagedCategory) {
    const cashCategories = await listCashCategories(tenantId);
    const managed = cashCategories.some(
      (item) => normalizeFinanceCategoryName(item.nome) === normalizeFinanceCategoryName(category.name),
    );
    if (!managed) throw new Error('Use uma categoria cadastrada na gestão de categorias.');
  }
  if (!subcategoryId) return;
  const subcategory = await prisma.financeCategory.findFirst({
    where: { id: subcategoryId, tenantId, active: true, parentId: category.id },
  });
  if (!subcategory) throw new Error('Subcategoria inválida.');
}

export async function createFinanceCategory(
  tenantId: string,
  input: { name: string; parentId?: string },
) {
  const name = input.name.trim();
  if (!name) throw new Error('Nome da categoria é obrigatório.');
  if (input.parentId) {
    const parent = await prisma.financeCategory.findFirst({ where: { id: input.parentId, tenantId, active: true } });
    if (!parent) throw new Error('Categoria principal não encontrada.');
    if (parent.parentId) throw new Error('Subcategoria não pode ter outra subcategoria.');
    const cashCategories = await listCashCategories(tenantId);
    const managed = cashCategories.some(
      (item) => normalizeFinanceCategoryName(item.nome) === normalizeFinanceCategoryName(parent.name),
    );
    if (!managed) throw new Error('A subcategoria precisa pertencer a uma categoria da gestão.');
  } else {
    return createManagedFinanceCategory(tenantId, name);
  }
  return prisma.financeCategory.create({
    data: { tenantId, name, parentId: input.parentId || null },
  });
}

export async function listFinanceAccounts(tenantId: string) {
  return prisma.financeAccount.findMany({
    where: { tenantId, active: true },
    orderBy: { name: 'asc' },
  });
}

export async function getFinanceAccount(tenantId: string, accountId: string) {
  return prisma.financeAccount.findFirst({
    where: { id: accountId, tenantId, active: true },
  });
}

export async function createFinanceAccount(
  tenantId: string,
  input: {
    name: string;
    kind: FinanceAccountKind;
    institution?: string;
    agency?: string;
    accountNumber?: string;
  },
) {
  const name = input.name.trim();
  if (!name) throw new Error('Nome da conta é obrigatório.');
  return prisma.financeAccount.create({
    data: {
      tenantId,
      name,
      kind: input.kind,
      institution: input.institution?.trim() || null,
      agency: input.agency?.trim() || null,
      accountNumber: input.accountNumber?.trim() || null,
    },
  });
}

export async function listFinanceCostCenters(tenantId: string) {
  return prisma.financeCostCenter.findMany({
    where: { tenantId, active: true },
    orderBy: { name: 'asc' },
  });
}

export async function createFinanceCostCenter(tenantId: string, name: string) {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Nome do centro de custo é obrigatório.');
  return prisma.financeCostCenter.create({ data: { tenantId, name: trimmed } });
}

export async function listFinanceContacts(tenantId: string, query?: string) {
  const q = query?.trim();
  return prisma.financeContact.findMany({
    where: {
      tenantId,
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { document: { contains: q } },
            ],
          }
        : {}),
    },
    orderBy: { name: 'asc' },
    take: 30,
  });
}

export async function createFinanceContact(
  tenantId: string,
  input: {
    kind: FinanceContactKind;
    name: string;
    document?: string;
    phone?: string;
    email?: string;
  },
) {
  const name = input.name.trim();
  if (!name) throw new Error('Nome do contato é obrigatório.');
  return prisma.financeContact.create({
    data: {
      tenantId,
      kind: input.kind,
      name,
      document: input.document?.trim() || null,
      phone: input.phone?.trim() || null,
      email: input.email?.trim() || null,
    },
  });
}

export async function listFinanceTransactions(
  tenantId: string,
  filters?: { type?: FinanceMovementType; openOnly?: boolean },
): Promise<FinanceTransactionRecord[]> {
  const rows = await prisma.financeTransaction.findMany({
    where: {
      tenantId,
      OR: [{ parentTransactionId: { not: null } }, { scheduleKind: { not: 'installment' } }],
      ...(filters?.type ? { type: filters.type } : {}),
      ...(filters?.openOnly
        ? { remainingAmountCents: { gt: 0 }, status: { notIn: ['cancelled', 'reversed', 'draft'] } }
        : {}),
    },
    orderBy: [{ competenceDate: 'desc' }, { createdAt: 'desc' }],
    take: 500,
  });
  return rows.map(toRecord);
}

export async function getFinanceTransaction(tenantId: string, id: string) {
  const row = await prisma.financeTransaction.findFirst({
    where: { id, tenantId },
    include: {
      payments: { orderBy: { paidAt: 'asc' } },
      attachments: { orderBy: { createdAt: 'desc' } },
      history: { orderBy: { createdAt: 'desc' }, take: 50 },
    },
  });
  if (!row) return null;
  const parentId = row.parentTransactionId ?? row.id;
  const children = await prisma.financeTransaction.findMany({
    where: { tenantId, parentTransactionId: parentId },
    orderBy: { installmentNumber: 'asc' },
  });
  return {
    ...toRecord(row),
    payments: row.payments.map((payment) => ({
      id: payment.id,
      amountCents: payment.amountCents,
      paidAt: toDateOnlyString(payment.paidAt),
      method: payment.method,
      notes: payment.notes,
    })),
    attachments: row.attachments.map((attachment) => ({
      id: attachment.id,
      kind: attachment.kind,
      fileName: attachment.fileName,
      mimeType: attachment.mimeType,
      url: attachment.url,
      createdAt: attachment.createdAt.toISOString(),
    })),
    history: row.history.map((entry) => ({
      id: entry.id,
      action: entry.action,
      userEmail: entry.userEmail,
      detail: entry.detail,
      createdAt: entry.createdAt.toISOString(),
    })),
    installments: children.map(toRecord),
  };
}

export async function createFinanceTransaction(
  tenantId: string,
  input: CreateFinanceTransactionInput,
  actor: FinanceActor,
  options?: { allowUnmanagedCategory?: boolean },
): Promise<FinanceTransactionRecord> {
  const description = input.description.trim();
  if (!description) throw new Error('Descrição é obrigatória.');
  if (!input.competenceDate) throw new Error('Data de competência é obrigatória.');
  if (!input.dueDate) throw new Error('Data de vencimento é obrigatória.');
  if (!input.accountId) throw new Error('Conta financeira é obrigatória.');
  if (input.type !== 'transfer' && !input.categoryId) throw new Error('Categoria é obrigatória.');
  if (input.type !== 'transfer' && input.categoryId) {
    await assertManagedCategory(
      tenantId,
      input.categoryId,
      input.subcategoryId,
      Boolean(options?.allowUnmanagedCategory),
    );
  }
  if (input.type === 'transfer') {
    if (!input.destinationAccountId) throw new Error('Conta de destino é obrigatória na transferência.');
    if (input.destinationAccountId === input.accountId) {
      throw new Error('Conta de origem e destino precisam ser diferentes.');
    }
  }

  const totalAmountCents = computeTransactionTotal(input);
  const scheduleKind = input.scheduleKind ?? 'single';
  const paidAmountCents = Math.max(0, Math.trunc(input.paidAmountCents ?? 0));
  const remaining = remainingAmount(totalAmountCents, paidAmountCents);
  const status =
    input.status === 'draft'
      ? 'draft'
      : statusAfterPayment({ type: input.type, totalAmountCents, paidAmountCents });

  if (scheduleKind === 'installment') {
    return createInstallmentPlan(tenantId, input, actor, totalAmountCents);
  }

  let recurrenceRuleId: string | undefined;
  if (scheduleKind === 'recurring') {
    if (!input.recurrenceFrequency) throw new Error('Informe a frequência da recorrência.');
    const rule = await prisma.financeRecurrenceRule.create({
      data: {
        tenantId,
        frequency: input.recurrenceFrequency,
        startDate: parseDateOnly(input.competenceDate),
        endDate: input.recurrenceEndDate ? parseDateOnly(input.recurrenceEndDate) : null,
      },
    });
    recurrenceRuleId = rule.id;
  }

  const row = await prisma.financeTransaction.create({
    data: {
      tenantId,
      code: await nextCode(tenantId),
      type: input.type,
      description,
      categoryId: input.categoryId || null,
      subcategoryId: input.subcategoryId || null,
      costCenterId: input.costCenterId || null,
      originalAmountCents: input.originalAmountCents,
      discountCents: input.discountCents ?? 0,
      surchargeCents: input.surchargeCents ?? 0,
      interestCents: input.interestCents ?? 0,
      fineCents: input.fineCents ?? 0,
      totalAmountCents,
      paidAmountCents,
      remainingAmountCents: remaining,
      competenceDate: parseDateOnly(input.competenceDate),
      issueDate: input.issueDate ? parseDateOnly(input.issueDate) : null,
      dueDate: input.dueDate ? parseDateOnly(input.dueDate) : null,
      paymentDate: input.paymentDate ? parseDateOnly(input.paymentDate) : paidAmountCents > 0 ? parseDateOnly(todayInBrazil()) : null,
      contactId: input.contactId || null,
      accountId: input.accountId,
      destinationAccountId: input.destinationAccountId || null,
      paymentMethod: input.paymentMethod || null,
      status,
      scheduleKind,
      recurrenceRuleId,
      notes: input.notes?.trim() || null,
      createdBy: actor.userId,
      createdByEmail: actor.userEmail,
      updatedBy: actor.userId,
      updatedByEmail: actor.userEmail,
    },
  });

  if (paidAmountCents > 0) {
    await prisma.financeTransactionPayment.create({
      data: {
        tenantId,
        transactionId: row.id,
        amountCents: paidAmountCents,
        paidAt: parseDateOnly(input.paymentDate || todayInBrazil()),
        method: input.paymentMethod || null,
        accountId: input.accountId,
        createdBy: actor.userId,
      },
    });
  }

  await writeHistory(tenantId, row.id, 'created', actor, row.code);

  if (scheduleKind === 'recurring' && input.recurrenceFrequency && recurrenceRuleId) {
    await createRecurringOccurrences({
      tenantId,
      actor,
      input,
      first: row,
      recurrenceRuleId,
      totalAmountCents,
    });
  }

  return toRecord(row);
}

async function createRecurringOccurrences(params: {
  tenantId: string;
  actor: FinanceActor;
  input: CreateFinanceTransactionInput;
  first: FinanceTransaction;
  recurrenceRuleId: string;
  totalAmountCents: number;
}) {
  const { tenantId, actor, input, first, recurrenceRuleId, totalAmountCents } = params;
  const dates = recurrenceOccurrenceDates({
    startDate: input.competenceDate,
    frequency: input.recurrenceFrequency!,
    endDate: input.recurrenceEndDate,
  });
  const dueOffset = daysBetweenIso(input.competenceDate, input.dueDate || input.competenceDate);
  for (const competenceDate of dates.slice(1)) {
    const dueDate = addDaysIso(competenceDate, dueOffset);
    const child = await prisma.financeTransaction.create({
      data: {
        tenantId,
        code: await nextCode(tenantId),
        type: input.type,
        description: input.description.trim(),
        categoryId: input.categoryId || null,
        subcategoryId: input.subcategoryId || null,
        costCenterId: input.costCenterId || null,
        originalAmountCents: input.originalAmountCents,
        discountCents: input.discountCents ?? 0,
        surchargeCents: input.surchargeCents ?? 0,
        interestCents: input.interestCents ?? 0,
        fineCents: input.fineCents ?? 0,
        totalAmountCents,
        paidAmountCents: 0,
        remainingAmountCents: totalAmountCents,
        competenceDate: parseDateOnly(competenceDate),
        dueDate: parseDateOnly(dueDate),
        contactId: input.contactId || null,
        accountId: input.accountId,
        destinationAccountId: input.destinationAccountId || null,
        paymentMethod: input.paymentMethod || null,
        status: 'pending',
        scheduleKind: 'recurring',
        recurrenceRuleId,
        notes: input.notes?.trim() || null,
        createdBy: actor.userId,
        createdByEmail: actor.userEmail,
        updatedBy: actor.userId,
        updatedByEmail: actor.userEmail,
      },
    });
    await writeHistory(tenantId, child.id, 'created', actor, `${child.code} recorrente de ${first.code}`);
  }
}

async function createInstallmentPlan(
  tenantId: string,
  input: CreateFinanceTransactionInput,
  actor: FinanceActor,
  totalAmountCents: number,
): Promise<FinanceTransactionRecord> {
  const count = input.installmentCount ?? 0;
  const parts = splitInstallments(totalAmountCents, count);
  const parent = await prisma.financeTransaction.create({
    data: {
      tenantId,
      code: await nextCode(tenantId),
      type: input.type,
      description: input.description.trim(),
      categoryId: input.categoryId || null,
      subcategoryId: input.subcategoryId || null,
      costCenterId: input.costCenterId || null,
      originalAmountCents: input.originalAmountCents,
      discountCents: input.discountCents ?? 0,
      surchargeCents: input.surchargeCents ?? 0,
      interestCents: input.interestCents ?? 0,
      fineCents: input.fineCents ?? 0,
      totalAmountCents,
      paidAmountCents: 0,
      remainingAmountCents: totalAmountCents,
      competenceDate: parseDateOnly(input.competenceDate),
      issueDate: input.issueDate ? parseDateOnly(input.issueDate) : null,
      dueDate: input.dueDate ? parseDateOnly(input.dueDate) : parseDateOnly(input.competenceDate),
      contactId: input.contactId || null,
      accountId: input.accountId,
      paymentMethod: input.paymentMethod || null,
      status: 'pending',
      scheduleKind: 'installment',
      installmentCount: count,
      notes: input.notes?.trim() || null,
      createdBy: actor.userId,
      createdByEmail: actor.userEmail,
      updatedBy: actor.userId,
      updatedByEmail: actor.userEmail,
    },
  });

  const firstDue = input.dueDate || input.competenceDate;
  for (let index = 0; index < parts.length; index += 1) {
    const due = addMonthsIso(firstDue, index);
    const child = await prisma.financeTransaction.create({
      data: {
        tenantId,
        code: await nextCode(tenantId),
        type: input.type,
        description: `${input.description.trim()} (${index + 1}/${count})`,
        categoryId: input.categoryId || null,
        subcategoryId: input.subcategoryId || null,
        costCenterId: input.costCenterId || null,
        originalAmountCents: parts[index],
        totalAmountCents: parts[index],
        paidAmountCents: 0,
        remainingAmountCents: parts[index],
        competenceDate: parseDateOnly(due),
        dueDate: parseDateOnly(due),
        contactId: input.contactId || null,
        accountId: input.accountId,
        paymentMethod: input.paymentMethod || null,
        status: 'pending',
        scheduleKind: 'installment',
        installmentCount: count,
        installmentNumber: index + 1,
        parentTransactionId: parent.id,
        createdBy: actor.userId,
        createdByEmail: actor.userEmail,
        updatedBy: actor.userId,
        updatedByEmail: actor.userEmail,
      },
    });
    await writeHistory(tenantId, child.id, 'created', actor, child.code);
  }

  await writeHistory(tenantId, parent.id, 'created', actor, `${parent.code} com ${count} parcelas`);
  return toRecord(parent);
}

export async function registerFinancePayment(
  tenantId: string,
  transactionId: string,
  input: { amountCents: number; paidAt: string; method?: string; notes?: string },
  actor: FinanceActor,
) {
  const row = await prisma.financeTransaction.findFirst({ where: { id: transactionId, tenantId } });
  if (!row) throw new Error('Transação não encontrada.');
  if (row.status === 'cancelled' || row.status === 'reversed') {
    throw new Error('Transação cancelada ou estornada não recebe baixa.');
  }
  if (row.scheduleKind === 'installment' && !row.parentTransactionId) {
    throw new Error('Baixe a parcela, não o parcelamento principal.');
  }
  const amountCents = Math.trunc(input.amountCents);
  if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error('Informe o valor da baixa.');
  const paidAmountCents = row.paidAmountCents + amountCents;
  const remaining = remainingAmount(row.totalAmountCents, paidAmountCents);
  const status = statusAfterPayment({
    type: row.type,
    totalAmountCents: row.totalAmountCents,
    paidAmountCents,
  });

  await prisma.financeTransactionPayment.create({
    data: {
      tenantId,
      transactionId,
      amountCents,
      paidAt: parseDateOnly(input.paidAt),
      method: input.method || row.paymentMethod,
      accountId: row.accountId,
      notes: input.notes?.trim() || null,
      createdBy: actor.userId,
    },
  });

  const updated = await prisma.financeTransaction.update({
    where: { id: row.id },
    data: {
      paidAmountCents,
      remainingAmountCents: remaining,
      status,
      paymentDate: parseDateOnly(input.paidAt),
      updatedBy: actor.userId,
      updatedByEmail: actor.userEmail,
    },
  });
  await writeHistory(tenantId, row.id, 'payment', actor, `${amountCents}`);
  if (row.parentTransactionId) {
    await syncInstallmentParent(tenantId, row.parentTransactionId, actor);
  }
  return toRecord(updated);
}

async function syncInstallmentParent(tenantId: string, parentId: string, actor: FinanceActor) {
  const parent = await prisma.financeTransaction.findFirst({ where: { id: parentId, tenantId } });
  if (!parent) return;
  const children = await prisma.financeTransaction.findMany({
    where: { tenantId, parentTransactionId: parentId, status: { notIn: ['cancelled', 'reversed'] } },
  });
  const paidAmountCents = children.reduce((sum, child) => sum + child.paidAmountCents, 0);
  const remaining = remainingAmount(parent.totalAmountCents, Math.min(paidAmountCents, parent.totalAmountCents));
  const status = statusAfterPayment({
    type: parent.type,
    totalAmountCents: parent.totalAmountCents,
    paidAmountCents: Math.min(paidAmountCents, parent.totalAmountCents),
  });
  await prisma.financeTransaction.update({
    where: { id: parent.id },
    data: {
      paidAmountCents: Math.min(paidAmountCents, parent.totalAmountCents),
      remainingAmountCents: remaining,
      status,
      paymentDate: remaining === 0 ? parseDateOnly(todayInBrazil()) : parent.paymentDate,
      updatedBy: actor.userId,
      updatedByEmail: actor.userEmail,
    },
  });
}

export async function cancelFinanceTransaction(
  tenantId: string,
  transactionId: string,
  reason: string,
  actor: FinanceActor,
) {
  const trimmed = reason.trim();
  if (trimmed.length < 3) throw new Error('Informe o motivo do cancelamento.');
  const row = await prisma.financeTransaction.findFirst({ where: { id: transactionId, tenantId } });
  if (!row) throw new Error('Transação não encontrada.');
  const updated = await prisma.financeTransaction.update({
    where: { id: row.id },
    data: {
      status: 'cancelled',
      cancelReason: trimmed,
      updatedBy: actor.userId,
      updatedByEmail: actor.userEmail,
    },
  });
  await prisma.financeTransaction.updateMany({
    where: { tenantId, parentTransactionId: row.id, status: { not: 'cancelled' } },
    data: { status: 'cancelled', cancelReason: trimmed, updatedBy: actor.userId, updatedByEmail: actor.userEmail },
  });
  await writeHistory(tenantId, row.id, 'cancelled', actor, trimmed);
  return toRecord(updated);
}

export async function markFinanceTransactionReconciled(
  tenantId: string,
  transactionId: string,
  reconciledAt: string,
) {
  const row = await prisma.financeTransaction.findFirst({ where: { id: transactionId, tenantId } });
  if (!row) throw new Error('Transação não encontrada.');
  if (row.status === 'cancelled' || row.status === 'reversed' || row.status === 'draft') {
    throw new Error('Essa transação não pode ser conciliada.');
  }
  await prisma.financeTransaction.update({
    where: { id: row.id },
    data: { reconciledAt: parseDateOnly(reconciledAt.slice(0, 10)) },
  });
  return toRecord(row);
}

export async function clearFinanceTransactionReconciled(tenantId: string, transactionId: string) {
  const row = await prisma.financeTransaction.findFirst({ where: { id: transactionId, tenantId } });
  if (!row) return;
  await prisma.financeTransaction.update({
    where: { id: row.id },
    data: { reconciledAt: null },
  });
}

export async function reverseFinanceTransaction(
  tenantId: string,
  transactionId: string,
  reason: string,
  actor: FinanceActor,
) {
  const trimmed = reason.trim();
  if (trimmed.length < 3) throw new Error('Informe o motivo do estorno.');
  const row = await prisma.financeTransaction.findFirst({ where: { id: transactionId, tenantId } });
  if (!row) throw new Error('Transação não encontrada.');
  if (row.status === 'cancelled' || row.status === 'reversed') {
    throw new Error('Transação cancelada ou já estornada.');
  }
  const updated = await prisma.financeTransaction.update({
    where: { id: row.id },
    data: {
      status: 'reversed',
      cancelReason: trimmed,
      updatedBy: actor.userId,
      updatedByEmail: actor.userEmail,
    },
  });
  await prisma.financeTransaction.updateMany({
    where: { tenantId, parentTransactionId: row.id, status: { notIn: ['cancelled', 'reversed'] } },
    data: { status: 'reversed', cancelReason: trimmed, updatedBy: actor.userId, updatedByEmail: actor.userEmail },
  });
  await writeHistory(tenantId, row.id, 'reversed', actor, trimmed);
  if (row.parentTransactionId) {
    await syncInstallmentParent(tenantId, row.parentTransactionId, actor);
  }
  return toRecord(updated);
}

export async function addFinanceAttachment(
  tenantId: string,
  transactionId: string,
  input: { kind: FinanceAttachmentKind; fileName: string; mimeType: string; url: string },
  actor: FinanceActor,
) {
  const row = await prisma.financeTransaction.findFirst({ where: { id: transactionId, tenantId } });
  if (!row) throw new Error('Transação não encontrada.');
  const attachment = await prisma.financeTransactionAttachment.create({
    data: {
      tenantId,
      transactionId,
      kind: input.kind,
      fileName: input.fileName,
      mimeType: input.mimeType,
      url: input.url,
      createdBy: actor.userId,
    },
  });
  await writeHistory(tenantId, transactionId, 'attachment', actor, input.fileName);
  return attachment;
}

function isActiveMoneyRow(status: FinanceTransactionStatus): boolean {
  return status !== 'cancelled' && status !== 'reversed' && status !== 'draft';
}

export async function listFinanceAccountBalances(tenantId: string) {
  await ensureFinanceDefaults(tenantId);
  const [accounts, rows] = await Promise.all([
    listFinanceAccounts(tenantId),
    prisma.financeTransaction.findMany({
      where: {
        tenantId,
        OR: [{ parentTransactionId: { not: null } }, { scheduleKind: { not: 'installment' } }],
      },
    }),
  ]);
  return accounts.map((account) => {
    let balanceCents = 0;
    for (const row of rows) {
      if (!isActiveMoneyRow(row.status) || row.paidAmountCents <= 0) continue;
      if (row.type === 'income' && row.accountId === account.id) balanceCents += row.paidAmountCents;
      if (row.type === 'expense' && row.accountId === account.id) balanceCents -= row.paidAmountCents;
      if (row.type === 'transfer' && row.accountId === account.id) balanceCents -= row.paidAmountCents;
      if (row.type === 'transfer' && row.destinationAccountId === account.id) balanceCents += row.paidAmountCents;
    }
    return { ...account, balanceCents };
  });
}

export async function getFinanceReports(tenantId: string, from?: string, to?: string) {
  const rows = await listFinanceTransactions(tenantId);
  const start = from?.slice(0, 10);
  const end = to?.slice(0, 10);
  const inRange = (value: string | null) => {
    if (!value) return false;
    if (start && value < start) return false;
    if (end && value > end) return false;
    return true;
  };
  const active = rows.filter((row) => isActiveMoneyRow(row.status) && row.type !== 'transfer');
  const competenceIncome = active
    .filter((row) => row.type === 'income' && inRange(row.competenceDate))
    .reduce((sum, row) => sum + row.totalAmountCents, 0);
  const competenceExpense = active
    .filter((row) => row.type === 'expense' && inRange(row.competenceDate))
    .reduce((sum, row) => sum + row.totalAmountCents, 0);
  const cashIn = active
    .filter((row) => row.type === 'income' && inRange(row.paymentDate))
    .reduce((sum, row) => sum + row.paidAmountCents, 0);
  const cashOut = active
    .filter((row) => row.type === 'expense' && inRange(row.paymentDate))
    .reduce((sum, row) => sum + row.paidAmountCents, 0);
  const overdue = active.filter((row) => row.displayStatus === 'overdue');
  const open = active.filter((row) => row.remainingAmountCents > 0);
  return {
    competenceIncomeCents: competenceIncome,
    competenceExpenseCents: competenceExpense,
    competenceResultCents: competenceIncome - competenceExpense,
    cashInCents: cashIn,
    cashOutCents: cashOut,
    cashResultCents: cashIn - cashOut,
    overdueCount: overdue.length,
    overdueCents: overdue.reduce((sum, row) => sum + row.remainingAmountCents, 0),
    openCount: open.length,
    openCents: open.reduce((sum, row) => sum + row.remainingAmountCents, 0),
    overdue,
  };
}

function legacyDateToIso(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const [day, month, year] = value.split('/');
  if (!day || !month || !year) throw new Error(`Data legada inválida: ${value}`);
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

export async function migrateLegacyCashEntries(tenantId: string, actor: FinanceActor) {
  await ensureFinanceDefaults(tenantId);
  const [entries, categories, accounts, existing] = await Promise.all([
    listCashEntries(tenantId),
    listFinanceCategories(tenantId),
    listFinanceAccounts(tenantId),
    prisma.financeTransaction.findMany({
      where: { tenantId, notes: { startsWith: 'legacyCashId:' } },
      select: { notes: true },
    }),
  ]);
  const migrated = new Set(existing.map((row) => row.notes));
  const cashAccount = accounts.find((account) => account.kind === 'cash') ?? accounts[0];
  if (!cashAccount) throw new Error('Cadastre uma conta financeira antes de migrar.');
  let created = 0;
  let skipped = 0;
  let failed = 0;
  for (const entry of entries) {
    const marker = `legacyCashId:${entry.id}`;
    if (migrated.has(marker)) {
      skipped += 1;
      continue;
    }
    try {
    let category = categories.find((item) => item.name === entry.categoria && !item.parentId)
      ?? categories.find((item) => item.name === entry.categoria);
    if (!category) {
      category = await createFinanceCategory(tenantId, { name: entry.categoria });
      categories.push(category);
    }
    const isoDate = legacyDateToIso(entry.data);
    const amountCents = Math.round(entry.valor * 100);
    const settled = entry.status === 'confirmado';
    await createFinanceTransaction(
      tenantId,
      {
        type: entry.tipo === 'entrada' ? 'income' : 'expense',
        description: entry.descricao,
        categoryId: category.id,
        originalAmountCents: amountCents,
        competenceDate: isoDate,
        dueDate: isoDate,
        paymentDate: settled ? isoDate : undefined,
        paidAmountCents: settled ? amountCents : 0,
        accountId: cashAccount.id,
        paymentMethod: entry.metodo_pagamento,
        notes: marker,
      },
      actor,
      { allowUnmanagedCategory: true },
    );
    created += 1;
    } catch {
      failed += 1;
    }
  }
  return { created, skipped, failed, total: entries.length };
}
