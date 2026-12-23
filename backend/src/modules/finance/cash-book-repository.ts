import admin from 'firebase-admin';
import { getAdminFirestore } from '../../lib/firebase-admin.js';

const CATEGORIES = 'categorias_livro_caixa';
const ENTRIES = 'transacoes_livro_caixa';

export type CashCategoryDoc = {
  id: string;
  nome: string;
  descricao?: string;
  tenantId?: string;
  created_at?: unknown;
  updated_at?: unknown;
};

export type CashEntryDoc = {
  id: string;
  data: string;
  descricao: string;
  categoria: string;
  tipo: 'entrada' | 'saida';
  valor: number;
  metodo_pagamento: 'pix' | 'cartao' | 'dinheiro';
  status: 'confirmado' | 'pendente';
  tenantId?: string;
  created_at?: unknown;
  updated_at?: unknown;
};

function timestampToIso(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    const toDate = (value as { toDate?: () => Date }).toDate;
    if (typeof toDate === 'function') return toDate.call(value).toISOString();
  }
  if (typeof value === 'object' && value !== null && '_seconds' in value) {
    const seconds = Number((value as { _seconds?: number })._seconds);
    if (Number.isFinite(seconds)) return new Date(seconds * 1000).toISOString();
  }
  return null;
}

function mapCat(id: string, data: FirebaseFirestore.DocumentData): CashCategoryDoc {
  return {
    id,
    ...data,
    created_at: timestampToIso(data.created_at),
    updated_at: timestampToIso(data.updated_at),
  } as CashCategoryDoc;
}

function mapEntry(id: string, data: FirebaseFirestore.DocumentData): CashEntryDoc {
  return {
    id,
    ...data,
    created_at: timestampToIso(data.created_at),
    updated_at: timestampToIso(data.updated_at),
  } as CashEntryDoc;
}

async function assertCategoryTenant(tenantId: string, id: string): Promise<CashCategoryDoc> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');
  const snap = await db.collection(CATEGORIES).doc(id).get();
  if (!snap.exists) throw new Error('Categoria não encontrada.');
  const existing = mapCat(snap.id, snap.data()!);
  if (existing.tenantId && existing.tenantId !== tenantId) {
    throw new Error('Categoria não encontrada.');
  }
  return existing;
}

export async function listCashCategories(tenantId: string): Promise<CashCategoryDoc[]> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db.collection(CATEGORIES).get();
  return snap.docs
    .map((d) => mapCat(d.id, d.data()))
    .filter((c) => !c.tenantId || c.tenantId === tenantId)
    .sort((a, b) => a.nome.localeCompare(b.nome));
}

export async function createCashCategory(
  tenantId: string,
  input: { nome: string; descricao?: string },
): Promise<CashCategoryDoc> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const ref = db.collection(CATEGORIES).doc();
  const doc = {
    nome: input.nome.trim(),
    descricao: input.descricao?.trim() || '',
    tenantId,
    created_at: admin.firestore.FieldValue.serverTimestamp(),
    updated_at: admin.firestore.FieldValue.serverTimestamp(),
  };
  await ref.set(doc);
  return { id: ref.id, ...doc, nome: doc.nome, descricao: doc.descricao };
}

export async function updateCashCategory(
  tenantId: string,
  id: string,
  input: { nome: string; descricao?: string },
): Promise<CashCategoryDoc & { previousNome: string }> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');
  const nome = input.nome.trim();
  if (!nome) throw new Error('nome é obrigatório.');
  const previous = await assertCategoryTenant(tenantId, id);
  const descricao = input.descricao?.trim() || '';
  await db.collection(CATEGORIES).doc(id).update({
    nome,
    descricao,
    tenantId,
    updated_at: admin.firestore.FieldValue.serverTimestamp(),
  });
  return { id, nome, descricao, tenantId, previousNome: previous.nome };
}

export async function deleteCashCategory(tenantId: string, id: string): Promise<CashCategoryDoc> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');
  const existing = await assertCategoryTenant(tenantId, id);
  await db.collection(CATEGORIES).doc(id).delete();
  return existing;
}

export async function renameCashEntryCategories(
  tenantId: string,
  previousNome: string,
  nextNome: string,
): Promise<void> {
  const previous = previousNome.trim();
  const next = nextNome.trim();
  if (!previous || !next || previous === next) return;
  const entries = await listCashEntries(tenantId);
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');
  const matches = entries.filter((entry) => entry.categoria === previous);
  await Promise.all(
    matches.map((entry) =>
      db.collection(ENTRIES).doc(entry.id).update({
        categoria: next,
        updated_at: admin.firestore.FieldValue.serverTimestamp(),
      }),
    ),
  );
}

export async function listCashEntries(tenantId: string): Promise<CashEntryDoc[]> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db.collection(ENTRIES).get();
  return snap.docs
    .map((d) => mapEntry(d.id, d.data()))
    .filter((e) => !e.tenantId || e.tenantId === tenantId)
    .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')));
}

export async function createCashEntry(
  tenantId: string,
  input: Omit<CashEntryDoc, 'id' | 'tenantId' | 'created_at' | 'updated_at'>,
): Promise<CashEntryDoc> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  validateEntry(input);

  const ref = db.collection(ENTRIES).doc();
  const doc = {
    ...input,
    tenantId,
    created_at: admin.firestore.FieldValue.serverTimestamp(),
    updated_at: admin.firestore.FieldValue.serverTimestamp(),
  };
  await ref.set(doc);
  return { id: ref.id, ...doc };
}

export async function updateCashEntry(
  tenantId: string,
  id: string,
  patch: Partial<Omit<CashEntryDoc, 'id' | 'tenantId' | 'created_at'>>,
): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db.collection(ENTRIES).doc(id).get();
  if (!snap.exists) throw new Error('Lançamento não encontrado.');
  const existing = mapEntry(snap.id, snap.data()!);
  if (existing.tenantId && existing.tenantId !== tenantId) {
    throw new Error('Lançamento não encontrado.');
  }

  if (patch.valor !== undefined || patch.tipo !== undefined || patch.data !== undefined) {
    validateEntry({ ...existing, ...patch });
  }

  await db
    .collection(ENTRIES)
    .doc(id)
    .update({ ...patch, updated_at: admin.firestore.FieldValue.serverTimestamp() });
}

export async function deleteCashEntry(tenantId: string, id: string): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db.collection(ENTRIES).doc(id).get();
  if (!snap.exists) throw new Error('Lançamento não encontrado.');
  const existing = mapEntry(snap.id, snap.data()!);
  if (existing.tenantId && existing.tenantId !== tenantId) {
    throw new Error('Lançamento não encontrado.');
  }

  await db.collection(ENTRIES).doc(id).delete();
}

export async function getCashSummary(tenantId: string): Promise<{
  entradasCents: number;
  saidasCents: number;
  saldoCents: number;
  pendentes: number;
}> {
  const entries = await listCashEntries(tenantId);
  let entradas = 0;
  let saidas = 0;
  let pendentes = 0;

  for (const e of entries) {
    if (e.status !== 'confirmado') {
      pendentes += 1;
      continue;
    }
    const cents = Math.round(e.valor * 100);
    if (e.tipo === 'entrada') entradas += cents;
    else saidas += cents;
  }

  return {
    entradasCents: entradas,
    saidasCents: saidas,
    saldoCents: entradas - saidas,
    pendentes,
  };
}

function validateEntry(input: {
  data: string;
  descricao: string;
  categoria: string;
  tipo: string;
  valor: number;
  metodo_pagamento: string;
  status: string;
}): void {
  if (!input.descricao?.trim()) throw new Error('Descrição é obrigatória.');
  if (!input.categoria?.trim()) throw new Error('Categoria é obrigatória.');
  if (typeof input.valor !== 'number' || input.valor <= 0) {
    throw new Error('Valor deve ser um número positivo.');
  }
  if (!['entrada', 'saida'].includes(input.tipo)) throw new Error('Tipo inválido.');
  if (!['pix', 'cartao', 'dinheiro'].includes(input.metodo_pagamento)) {
    throw new Error('Método de pagamento inválido.');
  }
  if (!['confirmado', 'pendente'].includes(input.status)) throw new Error('Status inválido.');
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(input.data)) {
    throw new Error('Data deve estar no formato DD/MM/YYYY.');
  }
}
