'use client';

import { useEffect, useState } from 'react';
import { getApiBaseUrl } from '@/lib/api-base';
import {
  cancelFinanceTransactionApi,
  getFinanceTransactionApi,
  registerFinancePaymentApi,
  reverseFinanceTransactionApi,
  type FinanceTransactionDetail,
} from '@/lib/finance-admin-api';

const STATUS_LABEL: Record<string, string> = {
  draft: 'Rascunho',
  pending: 'Pendente',
  partial: 'Parcial',
  paid: 'Pago',
  received: 'Recebido',
  overdue: 'Vencido',
  cancelled: 'Cancelado',
  reversed: 'Estornado',
  completed: 'Concluída',
};

const ACTION_LABEL: Record<string, string> = {
  created: 'Cadastro',
  payment: 'Baixa',
  cancelled: 'Cancelamento',
  reversed: 'Estorno',
  attachment: 'Anexo',
};

function todayInput(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

function money(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function moneyToCents(value: string): number {
  const text = value.trim();
  if (!text) return 0;
  const normalized = text.replace(/[R$\s]/g, '').replace(/\./g, '').replace(',', '.');
  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Informe o valor da baixa.');
  return Math.round(amount * 100);
}

export default function TransactionDetailModal({
  transactionId,
  onClose,
  onChanged,
}: {
  transactionId: string | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [detail, setDetail] = useState<FinanceTransactionDetail | null>(null);
  const [amount, setAmount] = useState('');
  const [paidAt, setPaidAt] = useState(todayInput());
  const [reason, setReason] = useState('');
  const [reverseReason, setReverseReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function reload(id: string) {
    const next = await getFinanceTransactionApi(id);
    setDetail(next);
    setAmount(next.remainingAmountCents > 0 ? (next.remainingAmountCents / 100).toFixed(2).replace('.', ',') : '');
  }

  useEffect(() => {
    if (!transactionId) {
      setDetail(null);
      return;
    }
    setError(null);
    setReason('');
    setReverseReason('');
    setPaidAt(todayInput());
    void reload(transactionId).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'Erro ao carregar transação.');
    });
  }, [transactionId]);

  if (!transactionId) return null;

  const canSettle =
    !!detail &&
    detail.remainingAmountCents > 0 &&
    detail.status !== 'cancelled' &&
    detail.status !== 'reversed' &&
    !(detail.scheduleKind === 'installment' && !detail.parentTransactionId);

  async function handlePay() {
    if (!detail) return;
    setSaving(true);
    setError(null);
    try {
      await registerFinancePaymentApi(detail.id, {
        amountCents: moneyToCents(amount),
        paidAt,
      });
      await reload(detail.id);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar baixa.');
    } finally {
      setSaving(false);
    }
  }

  async function handleCancel() {
    if (!detail) return;
    setSaving(true);
    setError(null);
    try {
      await cancelFinanceTransactionApi(detail.id, reason);
      await reload(detail.id);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cancelar.');
    } finally {
      setSaving(false);
    }
  }

  async function handleReverse() {
    if (!detail) return;
    setSaving(true);
    setError(null);
    try {
      await reverseFinanceTransactionApi(detail.id, reverseReason);
      await reload(detail.id);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao estornar.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-3 sm:items-center sm:p-4">
      <div className="my-4 w-full max-w-2xl rounded-xl bg-white p-4 sm:p-6">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-gray-900">{detail ? `${detail.code} · ${detail.description}` : 'Transação'}</h3>
            {detail && (
              <p className="text-sm text-gray-500">
                {STATUS_LABEL[detail.displayStatus] ?? detail.displayStatus} · saldo {money(detail.remainingAmountCents)}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className="text-sm text-gray-500">Fechar</button>
        </div>

        {detail && (
          <div className="space-y-4 text-sm">
            <div className="grid gap-2 sm:grid-cols-2">
              <p>Competência: {detail.competenceDate}</p>
              <p>Vencimento: {detail.dueDate ?? '—'}</p>
              <p>Pagamento: {detail.paymentDate ?? '—'}</p>
              <p>Total: {money(detail.totalAmountCents)}</p>
              <p>Pago: {money(detail.paidAmountCents)}</p>
              <p>Saldo: {money(detail.remainingAmountCents)}</p>
            </div>

            {detail.installments.length > 0 && (
              <div>
                <h4 className="font-medium text-gray-900">Parcelas</h4>
                <ul className="mt-2 space-y-1">
                  {detail.installments.map((item) => (
                    <li key={item.id}>
                      {item.code} · {item.dueDate ?? '—'} · {money(item.remainingAmountCents)} · {STATUS_LABEL[item.displayStatus] ?? item.displayStatus}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {canSettle && (
              <div className="rounded-lg border p-3">
                <h4 className="font-medium text-gray-900">Registrar baixa</h4>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <label>
                    Valor
                    <input value={amount} onChange={(e) => setAmount(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" />
                  </label>
                  <label>
                    Data
                    <input type="date" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" />
                  </label>
                </div>
                <button type="button" disabled={saving} onClick={() => void handlePay()} className="mt-3 rounded-lg bg-cdl-blue px-3 py-2 text-white disabled:opacity-50">
                  Confirmar baixa
                </button>
              </div>
            )}

            <div>
              <h4 className="font-medium text-gray-900">Pagamentos</h4>
              {detail.payments.length === 0 ? <p className="text-gray-500">Nenhuma baixa registrada.</p> : (
                <ul className="mt-2 space-y-1">
                  {detail.payments.map((payment) => (
                    <li key={payment.id}>{payment.paidAt ?? '—'} · {money(payment.amountCents)}</li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h4 className="font-medium text-gray-900">Anexos</h4>
              {detail.attachments.length === 0 ? <p className="text-gray-500">Nenhum anexo.</p> : (
                <ul className="mt-2 space-y-1">
                  {detail.attachments.map((attachment) => (
                    <li key={attachment.id}>
                      <a className="text-cdl-blue hover:underline" href={`${getApiBaseUrl()}${attachment.url}`} target="_blank" rel="noreferrer">
                        {attachment.fileName}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h4 className="font-medium text-gray-900">Histórico</h4>
              <ul className="mt-2 space-y-1">
                {detail.history.map((entry) => (
                  <li key={entry.id}>
                    {new Date(entry.createdAt).toLocaleString('pt-BR')} · {ACTION_LABEL[entry.action] ?? entry.action}
                    {entry.detail ? ` · ${entry.detail}` : ''}
                  </li>
                ))}
              </ul>
            </div>

            {detail.status !== 'cancelled' && detail.status !== 'reversed' && (
              <div className="rounded-lg border p-3">
                <h4 className="font-medium text-gray-900">Cancelar</h4>
                <input value={reason} onChange={(e) => setReason(e.target.value)} className="mt-2 w-full rounded-lg border px-3 py-2" placeholder="Motivo do cancelamento" />
                <button type="button" disabled={saving} onClick={() => void handleCancel()} className="mt-3 rounded-lg border border-red-200 px-3 py-2 text-red-700 disabled:opacity-50">
                  Cancelar transação
                </button>
              </div>
            )}

            {detail.status !== 'cancelled' && detail.status !== 'reversed' && (
              <div className="rounded-lg border p-3">
                <h4 className="font-medium text-gray-900">Estornar</h4>
                <input value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} className="mt-2 w-full rounded-lg border px-3 py-2" placeholder="Motivo do estorno" />
                <button type="button" disabled={saving} onClick={() => void handleReverse()} className="mt-3 rounded-lg border px-3 py-2 disabled:opacity-50">
                  Estornar transação
                </button>
              </div>
            )}
          </div>
        )}

        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      </div>
    </div>
  );
}
