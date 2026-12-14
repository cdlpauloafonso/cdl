import type { PlanPeriodicity } from './types.js';

/** Converte preço legado (string "R$ 150,00" ou número em reais) para centavos. */
export function parsePrecoToCents(preco: string | number | undefined | null): number {
  if (preco == null || preco === '') return 0;
  if (typeof preco === 'number') {
    if (!Number.isFinite(preco) || preco < 0) return 0;
    return Math.round(preco * 100);
  }
  const cleaned = String(preco)
    .replace(/[^\d,.-]/g, '')
    .replace(/\./g, '')
    .replace(',', '.');
  const val = parseFloat(cleaned);
  if (!Number.isFinite(val) || val < 0) return 0;
  return Math.round(val * 100);
}

/** Normaliza periodicidade legada (texto livre) para enum. */
export function normalizePlanPeriodicity(raw: string | undefined | null): PlanPeriodicity {
  const s = (raw ?? '').toLowerCase().trim();
  if (s.includes('anual') || s.includes('ano') || s.includes('year')) return 'yearly';
  if (s.includes('trim')) return 'quarterly';
  return 'monthly';
}

/** Formata centavos para exibição legada (string reais). */
export function formatCentsAsPrecoBr(amountCents: number): string {
  const reais = amountCents / 100;
  return reais.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
