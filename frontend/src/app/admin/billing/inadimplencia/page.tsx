'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  fetchBillingAging,
  runCollectionsJobViaAdminApi,
  type AgingResult,
} from '@/lib/billing-admin-api';
import { formatCentsBRL } from '@/lib/money-utils';
import { isApiConfiguredForClient, API_NOT_CONFIGURED_MESSAGE } from '@/lib/api-base';

function downloadAgingCsv(aging: AgingResult) {
  const header =
    'associateId,associateName,invoiceCount,totalCents,oldestDueDate,maxDaysOverdue';
  const lines = aging.rows.map((row) =>
    [
      row.associateId,
      JSON.stringify(row.associateName),
      row.invoiceCount,
      row.totalCents,
      row.oldestDueDate,
      row.maxDaysOverdue,
    ].join(','),
  );
  const blob = new Blob([[header, ...lines].join('\n')], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `inadimplencia-${aging.asOf}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function AdminBillingInadimplenciaPage() {
  const [aging, setAging] = useState<AgingResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [runningCollections, setRunningCollections] = useState(false);

  const load = useCallback(async () => {
    if (!isApiConfiguredForClient()) {
      setError(API_NOT_CONFIGURED_MESSAGE);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchBillingAging();
      setAging(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar inadimplência.');
      setAging(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRunCollections = async () => {
    setRunningCollections(true);
    setError(null);
    try {
      const result = await runCollectionsJobViaAdminApi();
      alert(
        `Régua executada: ${result.sent} enviado(s), ${result.skipped} ignorado(s), ${result.failed} falha(s).`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao executar régua.');
    } finally {
      setRunningCollections(false);
    }
  };

  return (
    <div className="p-6">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Inadimplência</h1>
          <p className="mt-1 text-sm text-cdl-gray-text">
            Totais em aberto e vencidos por associado (inclui faturas ainda no
            prazo)
            {aging ? ` · referência ${aging.asOf}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading || !isApiConfiguredForClient()}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-50"
          >
            Atualizar
          </button>
          <button
            type="button"
            onClick={() => aging && downloadAgingCsv(aging)}
            disabled={!aging || aging.rows.length === 0}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-50"
          >
            Exportar CSV
          </button>
          <button
            type="button"
            onClick={() => void handleRunCollections()}
            disabled={runningCollections || !isApiConfiguredForClient()}
            className="btn-primary disabled:opacity-50"
          >
            {runningCollections ? 'Executando régua…' : 'Rodar régua'}
          </button>
          <Link
            href="/admin/billing/invoices"
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50"
          >
            Ver faturas
          </Link>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {aging && (
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-gray-200 bg-white px-4 py-3">
            <p className="text-xs text-gray-500">Associados em atraso</p>
            <p className="text-xl font-semibold">{aging.associateCount}</p>
          </div>
          <div className="rounded-lg border border-gray-200 bg-white px-4 py-3">
            <p className="text-xs text-gray-500">Total em aberto / vencido</p>
            <p className="text-xl font-semibold">{formatCentsBRL(aging.totalCents)}</p>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b bg-gray-50 text-xs uppercase text-gray-500">
            <tr>
              <th className="px-4 py-3">Associado</th>
              <th className="px-4 py-3">Faturas</th>
              <th className="px-4 py-3">Total</th>
              <th className="px-4 py-3">Venc. mais antigo</th>
              <th className="px-4 py-3">Dias atraso</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-gray-500">
                  Carregando…
                </td>
              </tr>
            )}
            {!loading && aging && aging.rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-gray-500">
                  Nenhuma fatura em aberto ou vencida.
                </td>
              </tr>
            )}
            {!loading &&
              aging?.rows.map((row) => (
                <tr key={row.associateId} className="border-b last:border-0">
                  <td className="px-4 py-3">
                    <Link
                      href={`/admin/associados/financeiro?id=${encodeURIComponent(row.associateId)}`}
                      className="font-medium text-cdl-blue hover:underline"
                    >
                      {row.associateName}
                    </Link>
                  </td>
                  <td className="px-4 py-3">{row.invoiceCount}</td>
                  <td className="px-4 py-3">{formatCentsBRL(row.totalCents)}</td>
                  <td className="px-4 py-3">{row.oldestDueDate}</td>
                  <td className="px-4 py-3">{row.maxDaysOverdue}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
