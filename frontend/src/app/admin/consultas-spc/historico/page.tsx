'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  SPC_PAYMENT_STATUS_LABEL,
  SpcBalcaoSubnav,
} from '@/components/admin/spc/SpcBalcaoSubnav';
import { API_NOT_CONFIGURED_MESSAGE, isApiConfiguredForClient } from '@/lib/api-base';
import { SpcPendingPaymentActions } from '@/components/admin/spc/SpcPendingPaymentActions';
import {
  formatCentsAsBrl,
  listSpcConsultations,
  maskSpcDocument,
  type SpcConsultationSummary,
  type SpcPaymentStatus,
} from '@/lib/spc-api';

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  } catch {
    return iso;
  }
}

export default function AdminConsultasSpcHistoricoPage() {
  const [rows, setRows] = useState<SpcConsultationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<'todos' | SpcPaymentStatus>('todos');
  const [rowActionError, setRowActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isApiConfiguredForClient()) {
      setError(API_NOT_CONFIGURED_MESSAGE);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await listSpcConsultations({
        take: 100,
        paymentStatus: paymentStatus === 'todos' ? undefined : paymentStatus,
      });
      setRows(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar histórico.');
    } finally {
      setLoading(false);
    }
  }, [paymentStatus]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold text-gray-900">Consultas SPC — histórico</h1>
      <p className="mt-1 text-sm text-cdl-gray-text">
        Resumos persistidos (sem payload SPC). Para ver o resultado completo, use a tela de nova consulta na
        mesma sessão em que consultou.
      </p>
      <SpcBalcaoSubnav />

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <label className="text-sm text-gray-700" htmlFor="status-filter">
          Status
        </label>
        <select
          id="status-filter"
          className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
          value={paymentStatus}
          onChange={(e) => setPaymentStatus(e.target.value as 'todos' | SpcPaymentStatus)}
        >
          <option value="todos">Todos</option>
          <option value="pendente">Pendente</option>
          <option value="pago">Pago</option>
          <option value="cortesia">Cortesia</option>
          <option value="cancelada">Cancelada</option>
        </select>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium hover:bg-gray-50"
        >
          Atualizar
        </button>
        <Link href="/admin/consultas-spc" className="text-sm font-medium text-[var(--cdl-blue)] hover:underline">
          Nova consulta
        </Link>
      </div>

      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="mt-6 overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-gray-200 text-sm">
          <thead className="bg-gray-50 text-left text-xs font-semibold uppercase text-gray-500">
            <tr>
              <th className="px-4 py-3">Quando</th>
              <th className="px-4 py-3">Protocolo</th>
              <th className="px-4 py-3">Produto</th>
              <th className="px-4 py-3">Documento</th>
              <th className="px-4 py-3">Valor</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-gray-500">
                  Carregando…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-gray-500">
                  Nenhuma consulta encontrada.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="hover:bg-gray-50/80">
                  <td className="whitespace-nowrap px-4 py-3 text-gray-700">
                    {formatDateTime(row.createdAt)}
                  </td>
                  <td className="px-4 py-3 font-medium text-gray-900">{row.protocolFormatted}</td>
                  <td className="px-4 py-3 text-gray-700">{row.productNameSnapshot}</td>
                  <td className="px-4 py-3 text-gray-700">
                    {maskSpcDocument(row.document, row.consumerType)}
                  </td>
                  <td className="px-4 py-3 text-gray-900">{formatCentsAsBrl(row.salePriceCents)}</td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-800">
                      {SPC_PAYMENT_STATUS_LABEL[row.paymentStatus]}
                    </span>
                  </td>
                  <td className="min-w-[280px] px-4 py-3 align-top">
                    <SpcPendingPaymentActions
                      consultation={row}
                      variant="inline"
                      onUpdated={(updated) => {
                        setRows((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
                        setRowActionError(null);
                      }}
                      onError={(msg) => setRowActionError(msg || null)}
                    />
                    {row.paymentStatus === 'pendente' && rowActionError && (
                      <p className="mt-1 text-xs text-red-700">{rowActionError}</p>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}