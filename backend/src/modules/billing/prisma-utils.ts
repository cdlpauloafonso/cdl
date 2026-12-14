import { Prisma } from '@prisma/client';

/** Violação de constraint única (ex.: fatura duplicada, webhook já processado). */
export function isUniqueConstraintError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

/** Converte DateTime do Postgres para YYYY-MM-DD (compatível com o formato usado pelo Firestore legado). */
export function toDateOnlyString(date: Date | null | undefined): string | null {
  if (!date) return null;
  return date.toISOString().slice(0, 10);
}

export function parseDateOnly(value: string): Date {
  return new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
}
