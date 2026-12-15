'use client';

import { useState } from 'react';
import {
  SPC_PAYMENT_STATUS_LABEL,
  SpcBalcaoSubnav,
} from '@/components/admin/spc/SpcBalcaoSubnav';
import { API_NOT_CONFIGURED_MESSAGE, isApiConfiguredForClient } from '@/lib/api-base';
import {
  fetchSpcConsultationsReport,
  formatCentsAsBrl,
  maskSpcDocument,
  type SpcConsultationSummary,
  type SpcConsultationsReportTotals,
  type SpcPaymentMethod,
  type SpcPaymentStatus,
} from '@/lib/spc-api';

function defaultRange(): { from: string; to: string } {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
  return { from: start.toISOString(), to: end.toISOString() };
}

const STATUS_ORDER: SpcPaymentStatus[] = ['pendente', 'pago', 'cortesia', 'cancelada'];

export default function AdminConsultasSpcRelatorioPage() {
  const initial = defaultRange();
  const [fromDate, setFromDate] = useState(initial.from.slice(0, 10));
  const [toDate, setToDate] = useState(initial.to.slice(0, 10));
  const [paymentStatus, setPaymentStatus] = useState<'todos' | SpcPaymentStatus>('todos');
  const [paymentMethod, setPaymentMethod] = useState<'todos' | SpcPaymentMethod>('todos');
  const [items, setItems] = useState<SpcConsultationSummary[]>([]);
  const [totals, setTotals] = useState<SpcConsultationsReportTotals | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function runReport() {
    if (!isApiConfiguredForClient()) {
      setError(API_NOT_CONFIGURED_MESSAGE);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const from = new Date(`${fromDate}T00:00:00.000-03:00`).toISOString();
      const to = new Date(`${toDate}T23:59:59.999-03:00`).toISOString();
      const result = await fetchSpcConsultationsReport({
        from,
        to,
        paymentStatus: paymentStatus === 'todos' ? undefined : paymentStatus,
        paymentMethod: paymentMethod === 'todos' ? undefined : paymentMethod,
      });
      setItems(result.items);
      setTotals(result.totals);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar relatório.');
      setItems([]);
      setTotals(null);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold text-gray-900">Consultas SPC — relatório</h1>
      <p className="mt-1 text-sm text-cdl-gray-text">
        Totais por período e status de pagamento (dados resumidos no banco).
      </p>
      <SpcBalcaoSubnav />

      <div className="mt-6 flex flex-wrap items-end gap-4 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
        <div>
          <label className="block text-xs font-medium text-gray-600" htmlFor="from">
            De
          </label>
          <input
            id="from"
            type="date"
            className="mt-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600" htmlFor="to">
            Até
          </label>
          <input
            id="to"
            type="date"
            className="mt-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600" htmlFor="ps">
            Status
          </label>
          <select
            id="ps"
            className="mt-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
            value={paymentStatus}
            onChange={(e) => setPaymentStatus(e.target.value as 'todos' | SpcPaymentStatus)}
          >
            <option value="todos">Todos</option>
            {STATUS_ORDER.map((s) => (
              <option key={s} value={s}>
                {SPC_PAYMENT_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600" htmlFor="pm">
            Forma pagamento
          </label>
          <select
            id="pm"
            className="mt-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value as 'todos' | SpcPaymentMethod)}
          >
            <option value="todos">Todas</option>
            <option value="pix">PIX</option>
            <option value="dinheiro">Dinheiro</option>
            <option value="cartao_maquina">Cartão</option>
          </select>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void runReport()}
          className="rounded-lg bg-[var(--cdl-blue)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {loading ? 'Gerando…' : 'Gerar relatório'}
        </button>
      </div>

      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {totals && (
        <>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-gray-200 bg-white p-4">
              <p className="text-xs font-medium uppercase text-gray-500">Consultas</p>
              <p className="mt-1 text-2xl font-bold text-gray-900">{totals.count}</p>
            </div>
            <div className="rounded-xl border border-gray-200 bg-white p-4">
              <p className="text-xs font-medium uppercase text-gray-500">Recebido</p>
              <p className="mt-1 text-2xl font-bold text-green-700">
                {formatCentsAsBrl(totals.receivedCentsSum)}
              </p>
            </div>
            <div className="rounded-xl border border-gray-200 bg-white p-4">
              <p className="text-xs font-medium uppercase text-gray-500">Custo SPC</p>
              <p className="mt-1 text-2xl font-bold text-gray-900">
                {formatCentsAsBrl(totals.spcCostCentsSum)}
              </p>
            </div>
          </div>

          <div className="mt-6 overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs font-semibold uppercase text-gray-500">
                <tr>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Qtd</th>
                  <th className="px-4 py-3">Recebido</th>
                  <th className="px-4 py-3">Custo SPC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {STATUS_ORDER.map((status) => {
                  const row = totals.byStatus[status];
                  return (
                    <tr key={status}>
                      <td className="px-4 py-3 font-medium">{SPC_PAYMENT_STATUS_LABEL[status]}</td>
                      <td className="px-4 py-3">{row.count}</td>
                      <td className="px-4 py-3">{formatCentsAsBrl(row.receivedCentsSum)}</td>
                      <td className="px-4 py-3">{formatCentsAsBrl(row.spcCostCentsSum)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="mt-8 overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50 text-left text-xs font-semibold uppercase text-gray-500">
                <tr>
                  <th className="px-4 py-3">Protocolo</th>
                  <th className="px-4 py-3">Produto</th>
                  <th className="px-4 py-3">Documento</th>
                  <th className="px-4 py-3">Valor</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-gray-500">
                      Nenhum registro no período.
                    </td>
                  </tr>
                ) : (
                  items.map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-3 font-medium">{row.protocolFormatted}</td>
                      <td className="px-4 py-3">{row.productNameSnapshot}</td>
                      <td className="px-4 py-3">
                        {maskSpcDocument(row.document, row.consumerType)}
                      </td>
                      <td className="px-4 py-3">{formatCentsAsBrl(row.salePriceCents)}</td>
                      <td className="px-4 py-3">{SPC_PAYMENT_STATUS_LABEL[row.paymentStatus]}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}