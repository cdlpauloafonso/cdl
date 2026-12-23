import admin from 'firebase-admin';
import { getAdminFirestore } from '../../lib/firebase-admin.js';
import type {
  FirestoreBankReconciliationDoc,
  FirestoreReconciliationLineDoc,
  FirestoreReconciliationMatchDoc,
  ParsedStatementLine,
  ReconciliationBatchStatus,
  ReconciliationSource,
} from './types.js';
import { omitUndefinedFields } from './firestore-doc.js';

const BATCHES = 'bankReconciliations';
const LINES = 'reconciliationLines';
const MATCHES = 'reconciliationMatches';

function mapBatch(id: string, data: FirebaseFirestore.DocumentData): FirestoreBankReconciliationDoc {
  return { id, ...data } as FirestoreBankReconciliationDoc;
}

function mapLine(id: string, data: FirebaseFirestore.DocumentData): FirestoreReconciliationLineDoc {
  return { id, ...data } as FirestoreReconciliationLineDoc;
}

function mapMatch(id: string, data: FirebaseFirestore.DocumentData): FirestoreReconciliationMatchDoc {
  return { id, ...data } as FirestoreReconciliationMatchDoc;
}

export async function createReconciliationBatch(input: {
  tenantId: string;
  source: ReconciliationSource;
  fileName?: string;
  bankCode?: string;
  financeAccountId: string;
  financeAccountName: string;
  importedBy: string;
  lines: ParsedStatementLine[];
}): Promise<{
  batch: FirestoreBankReconciliationDoc;
  lines: FirestoreReconciliationLineDoc[];
}> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const batchRef = db.collection(BATCHES).doc();
  const importedAt = new Date().toISOString();
  const batchDoc: Omit<FirestoreBankReconciliationDoc, 'id'> = {
    tenantId: input.tenantId,
    source: input.source,
    fileName: input.fileName,
    bankCode: input.bankCode,
    financeAccountId: input.financeAccountId,
    financeAccountName: input.financeAccountName,
    status: input.lines.length > 0 ? 'imported' : 'failed',
    lineCount: input.lines.length,
    matchedCount: 0,
    confirmedCount: 0,
    importedBy: input.importedBy,
    importedAt,
    created_at: admin.firestore.FieldValue.serverTimestamp(),
    updated_at: admin.firestore.FieldValue.serverTimestamp(),
  };

  const lineDocs: FirestoreReconciliationLineDoc[] = [];
  const batchWrite = db.batch();

  batchWrite.set(batchRef, omitUndefinedFields(batchDoc as Record<string, unknown>));

  for (const line of input.lines) {
    const lineRef = db.collection(LINES).doc();
    const lineDoc: Omit<FirestoreReconciliationLineDoc, 'id'> = {
      tenantId: input.tenantId,
      reconciliationId: batchRef.id,
      transactionDate: line.transactionDate,
      amountCents: line.amountCents,
      description: line.description,
      bankReference: line.bankReference,
      externalReference: line.externalReference,
      direction: line.direction === 'debit' ? 'debit' : 'credit',
      matched: false,
      created_at: admin.firestore.FieldValue.serverTimestamp(),
    };
    batchWrite.set(lineRef, omitUndefinedFields(lineDoc as Record<string, unknown>));
    lineDocs.push({ id: lineRef.id, ...lineDoc });
  }

  await batchWrite.commit();
  return { batch: { id: batchRef.id, ...batchDoc }, lines: lineDocs };
}

export async function findLatestBatchByFileName(
  tenantId: string,
  source: ReconciliationSource,
  fileName: string,
): Promise<FirestoreBankReconciliationDoc | null> {
  const batches = await listReconciliationBatches(tenantId);
  return batches.find((batch) => batch.source === source && batch.fileName === fileName) ?? null;
}

export async function appendReconciliationLines(input: {
  tenantId: string;
  reconciliationId: string;
  lines: ParsedStatementLine[];
}): Promise<FirestoreReconciliationLineDoc[]> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');
  if (input.lines.length === 0) return [];

  const lineDocs: FirestoreReconciliationLineDoc[] = [];
  const batchWrite = db.batch();
  for (const line of input.lines) {
    const lineRef = db.collection(LINES).doc();
    const lineDoc: Omit<FirestoreReconciliationLineDoc, 'id'> = {
      tenantId: input.tenantId,
      reconciliationId: input.reconciliationId,
      transactionDate: line.transactionDate,
      amountCents: line.amountCents,
      description: line.description,
      bankReference: line.bankReference,
      externalReference: line.externalReference,
      direction: line.direction === 'debit' ? 'debit' : 'credit',
      matched: false,
      created_at: admin.firestore.FieldValue.serverTimestamp(),
    };
    batchWrite.set(lineRef, omitUndefinedFields(lineDoc as Record<string, unknown>));
    lineDocs.push({ id: lineRef.id, ...lineDoc });
  }
  await batchWrite.commit();
  return lineDocs;
}

export async function setReconciliationBatchAccount(input: {
  tenantId: string;
  reconciliationId: string;
  financeAccountId: string;
  financeAccountName: string;
}): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');
  const batch = await getReconciliationBatch(input.tenantId, input.reconciliationId);
  if (!batch) throw new Error('Conciliação não encontrada.');
  await db.collection(BATCHES).doc(input.reconciliationId).update({
    financeAccountId: input.financeAccountId,
    financeAccountName: input.financeAccountName,
    updated_at: admin.firestore.FieldValue.serverTimestamp(),
  });
}

export async function touchReconciliationImport(input: {
  tenantId: string;
  reconciliationId: string;
  importedBy: string;
  lineCount: number;
}): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');
  const batch = await getReconciliationBatch(input.tenantId, input.reconciliationId);
  if (!batch) throw new Error('Conciliação não encontrada.');

  await db.collection(BATCHES).doc(input.reconciliationId).update({
    importedBy: input.importedBy,
    importedAt: new Date().toISOString(),
    lineCount: input.lineCount,
    updated_at: admin.firestore.FieldValue.serverTimestamp(),
  });
}

export async function listReconciliationBatches(
  tenantId: string,
): Promise<FirestoreBankReconciliationDoc[]> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db.collection(BATCHES).where('tenantId', '==', tenantId).get();
  return snap.docs
    .map((d) => mapBatch(d.id, d.data()))
    .sort((a, b) => String(b.importedAt).localeCompare(String(a.importedAt)));
}

export async function getReconciliationBatch(
  tenantId: string,
  reconciliationId: string,
): Promise<FirestoreBankReconciliationDoc | null> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db.collection(BATCHES).doc(reconciliationId).get();
  if (!snap.exists) return null;
  const doc = mapBatch(snap.id, snap.data()!);
  if (doc.tenantId !== tenantId) return null;
  return doc;
}

export async function listLinesForReconciliation(
  tenantId: string,
  reconciliationId: string,
): Promise<FirestoreReconciliationLineDoc[]> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db
    .collection(LINES)
    .where('tenantId', '==', tenantId)
    .where('reconciliationId', '==', reconciliationId)
    .get();

  return snap.docs
    .map((d) => mapLine(d.id, d.data()))
    .sort((a, b) => {
      const date = a.transactionDate.localeCompare(b.transactionDate);
      if (date !== 0) return date;
      return a.amountCents - b.amountCents;
    });
}

export async function listMatchesForReconciliation(
  tenantId: string,
  reconciliationId: string,
): Promise<FirestoreReconciliationMatchDoc[]> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db
    .collection(MATCHES)
    .where('tenantId', '==', tenantId)
    .where('reconciliationId', '==', reconciliationId)
    .get();

  return snap.docs.map((d) => mapMatch(d.id, d.data()));
}

export async function getLineById(
  tenantId: string,
  lineId: string,
): Promise<FirestoreReconciliationLineDoc | null> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db.collection(LINES).doc(lineId).get();
  if (!snap.exists) return null;
  const doc = mapLine(snap.id, snap.data()!);
  if (doc.tenantId !== tenantId) return null;
  return doc;
}

export async function getMatchById(
  tenantId: string,
  matchId: string,
): Promise<FirestoreReconciliationMatchDoc | null> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db.collection(MATCHES).doc(matchId).get();
  if (!snap.exists) return null;
  const doc = mapMatch(snap.id, snap.data()!);
  if (doc.tenantId !== tenantId) return null;
  return doc;
}

export async function saveSuggestedMatches(
  tenantId: string,
  reconciliationId: string,
  matches: Omit<FirestoreReconciliationMatchDoc, 'id' | 'created_at' | 'updated_at'>[],
): Promise<FirestoreReconciliationMatchDoc[]> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const batch = db.batch();
  const saved: FirestoreReconciliationMatchDoc[] = [];

  for (const m of matches) {
    const ref = db.collection(MATCHES).doc();
    const doc = {
      ...m,
      tenantId,
      reconciliationId,
      created_at: admin.firestore.FieldValue.serverTimestamp(),
      updated_at: admin.firestore.FieldValue.serverTimestamp(),
    };
    batch.set(ref, omitUndefinedFields(doc as Record<string, unknown>));
    saved.push({ id: ref.id, ...m });
  }

  batch.update(db.collection(BATCHES).doc(reconciliationId), {
    status: 'review' as ReconciliationBatchStatus,
    matchedCount: matches.length,
    updated_at: admin.firestore.FieldValue.serverTimestamp(),
  });

  await batch.commit();
  return saved;
}

export async function createManualMatch(input: {
  tenantId: string;
  reconciliationId: string;
  lineId: string;
  membershipInvoiceId?: string;
  membershipInvoiceIds?: string[];
  cashEntryId?: string;
  cashEntryCreated?: boolean;
  financeTransactionId?: string;
  differenceReason?: string;
  paymentChargeId?: string;
  reason?: string;
  userId: string;
  status?: 'suggested' | 'confirmed';
}): Promise<FirestoreReconciliationMatchDoc> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const status = input.status ?? 'suggested';
  const ref = db.collection(MATCHES).doc();
  const doc: Omit<FirestoreReconciliationMatchDoc, 'id'> = {
    tenantId: input.tenantId,
    reconciliationId: input.reconciliationId,
    lineId: input.lineId,
    membershipInvoiceId: input.membershipInvoiceId,
    membershipInvoiceIds: input.membershipInvoiceIds,
    cashEntryId: input.cashEntryId,
    cashEntryCreated: input.cashEntryCreated,
    financeTransactionId: input.financeTransactionId,
    differenceReason: input.differenceReason,
    paymentChargeId: input.paymentChargeId,
    reason: input.reason,
    confidence: 'manual',
    matchedBy: 'user',
    status,
    confirmedBy: status === 'confirmed' ? input.userId : undefined,
    confirmedAt: status === 'confirmed' ? new Date().toISOString() : undefined,
    created_at: admin.firestore.FieldValue.serverTimestamp(),
    updated_at: admin.firestore.FieldValue.serverTimestamp(),
  };
  await ref.set(omitUndefinedFields(doc as Record<string, unknown>));
  return { id: ref.id, ...doc };
}

export async function listConfirmedTargets(tenantId: string): Promise<{
  invoiceIds: Set<string>;
  cashEntryIds: Set<string>;
  financeTransactionIds: Set<string>;
}> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db.collection(MATCHES).where('tenantId', '==', tenantId).get();
  const invoiceIds = new Set<string>();
  const cashEntryIds = new Set<string>();
  const financeTransactionIds = new Set<string>();
  for (const doc of snap.docs) {
    const data = doc.data();
    if (data.status !== 'confirmed') continue;
    const invoiceId = String(data.membershipInvoiceId ?? '').trim();
    const grouped = Array.isArray(data.membershipInvoiceIds) ? data.membershipInvoiceIds : [];
    const cashEntryId = String(data.cashEntryId ?? '').trim();
    const financeTransactionId = String(data.financeTransactionId ?? '').trim();
    if (invoiceId) invoiceIds.add(invoiceId);
    for (const groupedId of grouped) {
      const id = String(groupedId ?? '').trim();
      if (id) invoiceIds.add(id);
    }
    if (cashEntryId) cashEntryIds.add(cashEntryId);
    if (financeTransactionId) financeTransactionIds.add(financeTransactionId);
  }
  return { invoiceIds, cashEntryIds, financeTransactionIds };
}

export async function deleteSuggestedMatchesForLine(
  tenantId: string,
  reconciliationId: string,
  lineId: string,
): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db
    .collection(MATCHES)
    .where('tenantId', '==', tenantId)
    .where('reconciliationId', '==', reconciliationId)
    .get();

  const batch = db.batch();
  let count = 0;
  for (const doc of snap.docs) {
    const data = doc.data();
    if (data.lineId === lineId && data.status === 'suggested') {
      batch.delete(doc.ref);
      count += 1;
    }
  }
  if (count > 0) await batch.commit();
}

export async function updateMatchStatus(
  tenantId: string,
  matchId: string,
  patch: Partial<FirestoreReconciliationMatchDoc>,
): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const match = await getMatchById(tenantId, matchId);
  if (!match) throw new Error('Match não encontrado.');

  await db
    .collection(MATCHES)
    .doc(matchId)
    .update(
      omitUndefinedFields({
        ...patch,
        updated_at: admin.firestore.FieldValue.serverTimestamp(),
      }),
    );
}

export async function markLineMatched(tenantId: string, lineId: string): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const line = await getLineById(tenantId, lineId);
  if (!line) throw new Error('Linha não encontrada.');

  await db.collection(LINES).doc(lineId).update({ matched: true });
}

export async function markLineUnmatched(tenantId: string, lineId: string): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const line = await getLineById(tenantId, lineId);
  if (!line) throw new Error('Linha não encontrada.');

  await db.collection(LINES).doc(lineId).update({ matched: false });
}

export async function refreshBatchCounts(tenantId: string, reconciliationId: string): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const matches = await listMatchesForReconciliation(tenantId, reconciliationId);
  const confirmed = matches.filter((m) => m.status === 'confirmed').length;
  const suggested = matches.filter((m) => m.status === 'suggested').length;
  const lines = await listLinesForReconciliation(tenantId, reconciliationId);

  let status: ReconciliationBatchStatus = 'review';
  if (confirmed > 0 && confirmed === lines.length) {
    status = 'completed';
  } else if (suggested === 0 && confirmed === 0) {
    status = 'imported';
  }

  await db.collection(BATCHES).doc(reconciliationId).update({
    matchedCount: matches.filter((m) => m.status !== 'rejected').length,
    confirmedCount: confirmed,
    status,
    updated_at: admin.firestore.FieldValue.serverTimestamp(),
  });
}

export async function deleteSuggestedMatchesForReconciliation(
  tenantId: string,
  reconciliationId: string,
): Promise<number> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db
    .collection(MATCHES)
    .where('tenantId', '==', tenantId)
    .where('reconciliationId', '==', reconciliationId)
    .get();

  const batch = db.batch();
  let count = 0;
  for (const d of snap.docs) {
    if (d.data().status === 'suggested') {
      batch.delete(d.ref);
      count += 1;
    }
  }
  if (count > 0) await batch.commit();
  return count;
}
