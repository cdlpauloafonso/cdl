/** Formatação monetária (centavos). */
export function formatCentsBRL(amountCents: number): string {
  return (amountCents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export const INVOICE_STATUS_LABEL: Record<string, string> = {
  draft: 'Rascunho',
  open: 'Em aberto',
  paid: 'Paga',
  overdue: 'Vencida',
  cancelled: 'Cancelada',
  written_off: 'Baixada',
};

export const MEMBERSHIP_STATUS_LABEL: Record<string, string> = {
  pending: 'Pendente',
  active: 'Ativa',
  paused: 'Pausada',
  cancelled: 'Cancelada',
};
