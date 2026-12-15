/**
 * Catálogo de produtos SPC balcão — Firestore `spcBalconyProducts`.
 * Cada documento usa id automático do Firestore e campo `tenantId` (mesmo padrão do livro-caixa).
 */
import admin from 'firebase-admin';
import { z } from 'zod';
import { getAdminFirestore } from '../firebase-admin.js';

const COLLECTION = 'spcBalconyProducts';

export const SPC_SALE_BELOW_COST = 'SPC_SALE_BELOW_COST' as const;

export type SpcConsumerType = 'F' | 'J';

export type SpcBalconyOptionalInsumo = {
  codigo: number;
  nome: string;
  salePriceCents: number;
  costCents: number;
};

export type SpcBalconyProduct = {
  id: string;
  tenantId: string;
  productCode: string;
  name: string;
  consumerTypes: SpcConsumerType[];
  salePriceCents: number;
  costCents: number;
  optionalInsumos: SpcBalconyOptionalInsumo[];
  active: boolean;
  createdAt: string | null;
  updatedAt: string | null;
};

const consumerTypeSchema = z.enum(['F', 'J']);

const centsSchema = z.number().int().min(0);

export const optionalInsumoSchema = z
  .object({
    codigo: z.number().int(),
    nome: z.string().trim().min(1),
    salePriceCents: centsSchema,
    costCents: centsSchema,
  })
  .superRefine((val, ctx) => {
    if (val.salePriceCents < val.costCents) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: SPC_SALE_BELOW_COST,
        path: ['salePriceCents'],
      });
    }
  });

export const balconyProductCreateSchema = z
  .object({
    productCode: z.string().trim().min(1),
    name: z.string().trim().min(1),
    consumerTypes: z.array(consumerTypeSchema).min(1),
    salePriceCents: centsSchema,
    costCents: centsSchema,
    optionalInsumos: z.array(optionalInsumoSchema).default([]),
    active: z.boolean().default(true),
  })
  .superRefine((val, ctx) => {
    if (val.salePriceCents < val.costCents) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: SPC_SALE_BELOW_COST,
        path: ['salePriceCents'],
      });
    }
  });

export const balconyProductPatchSchema = z
  .object({
    productCode: z.string().trim().min(1).optional(),
    name: z.string().trim().min(1).optional(),
    consumerTypes: z.array(consumerTypeSchema).min(1).optional(),
    salePriceCents: centsSchema.optional(),
    costCents: centsSchema.optional(),
    optionalInsumos: z.array(optionalInsumoSchema).optional(),
    active: z.boolean().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, { message: 'PATCH_REQUIRES_FIELDS' });

export type BalconyProductCreateInput = z.infer<typeof balconyProductCreateSchema>;
export type BalconyProductPatchInput = z.infer<typeof balconyProductPatchSchema>;

export function assertSaleNotBelowCost(salePriceCents: number, costCents: number): void {
  if (salePriceCents < costCents) {
    throw new Error(SPC_SALE_BELOW_COST);
  }
}

function timestampToIso(value: unknown): string | null {
  if (value && typeof value === 'object' && 'toDate' in value && typeof value.toDate === 'function') {
    const d = (value as admin.firestore.Timestamp).toDate();
    return d.toISOString();
  }
  return null;
}

function mapDoc(id: string, data: FirebaseFirestore.DocumentData): SpcBalconyProduct {
  const consumerTypes = Array.isArray(data.consumerTypes)
    ? (data.consumerTypes.filter((t): t is SpcConsumerType => t === 'F' || t === 'J') as SpcConsumerType[])
    : [];

  const optionalInsumos: SpcBalconyOptionalInsumo[] = Array.isArray(data.optionalInsumos)
    ? data.optionalInsumos
        .filter(
          (row): row is SpcBalconyOptionalInsumo =>
            row &&
            typeof row === 'object' &&
            typeof row.codigo === 'number' &&
            typeof row.nome === 'string' &&
            typeof row.salePriceCents === 'number' &&
            typeof row.costCents === 'number'
        )
        .map((row) => ({
          codigo: row.codigo,
          nome: row.nome,
          salePriceCents: row.salePriceCents,
          costCents: row.costCents,
        }))
    : [];

  return {
    id,
    tenantId: typeof data.tenantId === 'string' ? data.tenantId : '',
    productCode: typeof data.productCode === 'string' ? data.productCode : '',
    name: typeof data.name === 'string' ? data.name : '',
    consumerTypes,
    salePriceCents: typeof data.salePriceCents === 'number' ? data.salePriceCents : 0,
    costCents: typeof data.costCents === 'number' ? data.costCents : 0,
    optionalInsumos,
    active: typeof data.active === 'boolean' ? data.active : true,
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function sortProducts(a: SpcBalconyProduct, b: SpcBalconyProduct): number {
  const nameCmp = a.name.localeCompare(b.name, 'pt-BR');
  if (nameCmp !== 0) return nameCmp;
  return a.productCode.localeCompare(b.productCode, 'pt-BR');
}

export async function getBalconyProduct(
  tenantId: string,
  id: string
): Promise<SpcBalconyProduct | null> {
  const db = getAdminFirestore();
  if (!db) throw new Error('FIREBASE_ADMIN_NOT_CONFIGURED');

  const trimmedId = id.trim();
  if (!trimmedId) return null;

  const snap = await db.collection(COLLECTION).doc(trimmedId).get();
  if (!snap.exists) return null;

  const product = mapDoc(snap.id, snap.data() ?? {});
  if (product.tenantId !== tenantId) return null;
  return product;
}

export async function listBalconyProducts(
  tenantId: string,
  options?: { activeOnly?: boolean }
): Promise<SpcBalconyProduct[]> {
  const db = getAdminFirestore();
  if (!db) throw new Error('FIREBASE_ADMIN_NOT_CONFIGURED');

  const snap = await db.collection(COLLECTION).get();
  let items = snap.docs
    .map((d) => mapDoc(d.id, d.data()))
    .filter((p) => p.tenantId === tenantId);

  if (options?.activeOnly) {
    items = items.filter((p) => p.active);
  }

  return items.sort(sortProducts);
}

export async function createBalconyProduct(
  tenantId: string,
  input: BalconyProductCreateInput
): Promise<SpcBalconyProduct> {
  const db = getAdminFirestore();
  if (!db) throw new Error('FIREBASE_ADMIN_NOT_CONFIGURED');

  const ref = db.collection(COLLECTION).doc();
  const payload = {
    tenantId,
    productCode: input.productCode.trim(),
    name: input.name.trim(),
    consumerTypes: [...new Set(input.consumerTypes)],
    salePriceCents: input.salePriceCents,
    costCents: input.costCents,
    optionalInsumos: input.optionalInsumos,
    active: input.active,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };

  await ref.set(payload);

  const written = await ref.get();
  return mapDoc(written.id, written.data() ?? {});
}

export async function updateBalconyProduct(
  tenantId: string,
  id: string,
  patch: BalconyProductPatchInput
): Promise<SpcBalconyProduct> {
  const db = getAdminFirestore();
  if (!db) throw new Error('FIREBASE_ADMIN_NOT_CONFIGURED');

  const ref = db.collection(COLLECTION).doc(id);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new Error('BALCONY_PRODUCT_NOT_FOUND');
  }

  const existing = mapDoc(snap.id, snap.data()!);
  if (existing.tenantId !== tenantId) {
    throw new Error('BALCONY_PRODUCT_NOT_FOUND');
  }

  const merged: SpcBalconyProduct = {
    ...existing,
    ...(patch.productCode !== undefined ? { productCode: patch.productCode.trim() } : {}),
    ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
    ...(patch.consumerTypes !== undefined ? { consumerTypes: [...new Set(patch.consumerTypes)] } : {}),
    ...(patch.salePriceCents !== undefined ? { salePriceCents: patch.salePriceCents } : {}),
    ...(patch.costCents !== undefined ? { costCents: patch.costCents } : {}),
    ...(patch.optionalInsumos !== undefined ? { optionalInsumos: patch.optionalInsumos } : {}),
    ...(patch.active !== undefined ? { active: patch.active } : {}),
  };

  assertSaleNotBelowCost(merged.salePriceCents, merged.costCents);

  const data: Record<string, unknown> = {
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };
  if (patch.productCode !== undefined) data.productCode = merged.productCode;
  if (patch.name !== undefined) data.name = merged.name;
  if (patch.consumerTypes !== undefined) data.consumerTypes = merged.consumerTypes;
  if (patch.salePriceCents !== undefined) data.salePriceCents = merged.salePriceCents;
  if (patch.costCents !== undefined) data.costCents = merged.costCents;
  if (patch.optionalInsumos !== undefined) data.optionalInsumos = merged.optionalInsumos;
  if (patch.active !== undefined) data.active = merged.active;

  await ref.set(data, { merge: true });

  const updated = await ref.get();
  return mapDoc(updated.id, updated.data() ?? {});
}

export function zodErrorMessage(error: z.ZodError): string {
  const first = error.issues[0];
  return first?.message ?? 'VALIDATION_ERROR';
}