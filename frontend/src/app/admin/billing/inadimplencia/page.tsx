'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  enqueueInvoiceWhatsAppViaAdminApi,
  fetchBillingAging,
  runCollectionsJobViaAdminApi,
  sendOverdueEmailsViaAdminApi,
  type AgingResult,
  type BoletoNotifyScope,
} from '@/lib/billing-admin-api';
import { formatCentsBRL } from '@/lib/money-utils';
import { isApiConfiguredForClient, API_NOT_CONFIGURED_MESSAGE } from '@/lib/api-base';

type NotifyChannel = 'email' | 'whatsapp' | 'both';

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
  const [dueFrom, setDueFrom] = useState('');
  const [dueTo, setDueTo] = useState('');
  const [billingPeriod, setBillingPeriod] = useState('');
  const [search, setSearch] = useState('');
  const [searchApplied, setSearchApplied] = useState('');
  const [scope, setScope] = useState<BoletoNotifyScope>('overdue');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [notifyChannel, setNotifyChannel] = useState<NotifyChannel>('whatsapp');
  const [notifying, setNotifying] = useState<NotifyChannel | null>(null);

  const load = useCallback(async () => {
    if (!isApiConfiguredForClient()) {
      setError(API_NOT_CONFIGURED_MESSAGE);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchBillingAging(undefined, {
        dueFrom: dueFrom.trim() || undefined,
        dueTo: dueTo.trim() || undefined,
        billingPeriod: billingPeriod.trim() || undefined,
        search: searchApplied || undefined,
        scope,
      });
      setAging(data);
      const allowed = new Set(data.rows.map((row) => row.associateId));
      setSelectedIds((current) => current.filter((id) => allowed.has(id)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar inadimplência.');
      setAging(null);
    } finally {
      setLoading(false);
    }
  }, [dueFrom, dueTo, billingPeriod, searchApplied, scope]);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearchApplied(search.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    void load();
  }, [load]);

  const rowIds = useMemo(() => aging?.rows.map((row) => row.associateId) ?? [], [aging]);
  const allSelected = rowIds.length > 0 && rowIds.every((id) => selectedIds.includes(id));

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

  const handleNotify = async () => {
    if (selectedIds.length === 0) {
      setError('Selecione ao menos um associado para enviar a cobrança.');
      return;
    }
    setNotifying(notifyChannel);
    setError(null);
    const payload = {
      scope,
      dueFrom: dueFrom.trim() || undefined,
      dueTo: dueTo.trim() || undefined,
      billingPeriod: billingPeriod.trim() || undefined,
      associateIds: selectedIds,
    };
    try {
      let emailNote = '';
      if (notifyChannel === 'email' || notifyChannel === 'both') {
        const result = await sendOverdueEmailsViaAdminApi(payload);
        const extra = result.errors.length > 0 ? ` ${result.errors.join(' | ')}` : '';
        emailNote = `E-mail: ${result.sent} enviado(s), ${result.skipped} sem e-mail, ${result.failed} falha(s).${extra}`;
      }
      if (notifyChannel === 'whatsapp' || notifyChannel === 'both') {
        const result = await enqueueInvoiceWhatsAppViaAdminApi(payload);
        alert(
          `${emailNote ? `${emailNote} ` : ''}Fila WhatsApp criada para ${result.queued} associado(s). ${result.skipped} ficaram de fora (sem telefone ou opt-out). O envio segue em Comunicação → WhatsApp.`,
        );
        window.location.assign(`/admin/comunicacao/whatsapp/detalhe?id=${encodeURIComponent(result.broadcastId)}`);
        return;
      }
      alert(emailNote);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar a cobrança.');
    } finally {
      setNotifying(null);
    }
  };

  return (
    <div className="p-6">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Inadimplência</h1>
          <p className="mt-1 text-sm text-cdl-gray-text">
            Totais em aberto e vencidos por associado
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

      <div className="mb-6 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-4">
        <label className="text-sm text-gray-700">
          Situação
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value as BoletoNotifyScope)}
            className="mt-1 block rounded-lg border border-gray-300 px-3 py-2 text-sm"
          >
            <option value="overdue">Somente vencidos</option>
            <option value="upcoming">Somente a vencer</option>
            <option value="open">Todos em aberto</option>
          </select>
        </label>
        <label className="text-sm text-gray-700">
          Competência
          <input
            type="month"
            value={billingPeriod}
            onChange={(e) => setBillingPeriod(e.target.value)}
            className="mt-1 block rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="text-sm text-gray-700">
          Nome ou CNPJ
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Associado ou CNPJ"
            className="mt-1 block w-56 rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="text-sm text-gray-700">
          Vencimento de
          <input
            type="date"
            value={dueFrom}
            onChange={(e) => setDueFrom(e.target.value)}
            className="mt-1 block rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="text-sm text-gray-700">
          até
          <input
            type="date"
            value={dueTo}
            onChange={(e) => setDueTo(e.target.value)}
            className="mt-1 block rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
        </label>
        <fieldset className="text-sm text-gray-700">
          <legend className="mb-1">Canal</legend>
          <div className="flex flex-wrap gap-3 rounded-lg border border-gray-300 px-3 py-2">
            <label className="flex items-center gap-1">
              <input
                type="radio"
                name="inadimplencia-channel"
                checked={notifyChannel === 'whatsapp'}
                onChange={() => setNotifyChannel('whatsapp')}
              />
              WhatsApp
            </label>
            <label className="flex items-center gap-1">
              <input
                type="radio"
                name="inadimplencia-channel"
                checked={notifyChannel === 'email'}
                onChange={() => setNotifyChannel('email')}
              />
              E-mail
            </label>
            <label className="flex items-center gap-1">
              <input
                type="radio"
                name="inadimplencia-channel"
                checked={notifyChannel === 'both'}
                onChange={() => setNotifyChannel('both')}
              />
              Ambos
            </label>
          </div>
        </fieldset>
        <button
          type="button"
          onClick={() => setSelectedIds(rowIds)}
          disabled={rowIds.length === 0}
          className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-50"
        >
          Selecionar todos do filtro
        </button>
        <button
          type="button"
          onClick={() => void handleNotify()}
          disabled={notifying !== null || selectedIds.length === 0 || !isApiConfiguredForClient()}
          className="rounded-lg border border-emerald-300 px-4 py-2 text-sm font-medium text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
        >
          {notifying === 'email'
            ? 'Enviando e-mail…'
            : notifying === 'whatsapp'
              ? 'Criando fila…'
              : notifying === 'both'
                ? 'Enviando…'
                : `Enviar cobrança (${selectedIds.length})`}
        </button>
        <p className="max-w-md text-xs text-gray-500">
          A cobrança vai para os associados marcados, com os títulos do período. WhatsApp entra na
          fila; e-mail sai na hora. O operador escolhe um canal ou os dois.
        </p>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {aging && (
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-gray-200 bg-white px-4 py-3">
            <p className="text-xs text-gray-500">Associados no filtro</p>
            <p className="text-xl font-semibold">{aging.associateCount}</p>
          </div>
          <div className="rounded-lg border border-gray-200 bg-white px-4 py-3">
            <p className="text-xs text-gray-500">Total do filtro</p>
            <p className="text-xl font-semibold">{formatCentsBRL(aging.totalCents)}</p>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b bg-gray-50 text-xs uppercase text-gray-500">
            <tr>
              <th className="px-4 py-3">
                <input
                  type="checkbox"
                  checked={allSelected}
                  disabled={rowIds.length === 0}
                  onChange={(e) => setSelectedIds(e.target.checked ? rowIds : [])}
                  aria-label="Selecionar todos do filtro"
                />
              </th>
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
                <td colSpan={6} className="px-4 py-6 text-center text-gray-500">
                  Carregando…
                </td>
              </tr>
            )}
            {!loading && aging && aging.rows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-gray-500">
                  Nenhuma fatura neste filtro.
                </td>
              </tr>
            )}
            {!loading &&
              aging?.rows.map((row) => (
                <tr key={row.associateId} className="border-b last:border-0">
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(row.associateId)}
                      onChange={(e) =>
                        setSelectedIds((current) =>
                          e.target.checked
                            ? [...current, row.associateId]
                            : current.filter((id) => id !== row.associateId),
                        )
                      }
                      aria-label={`Selecionar ${row.associateName}`}
                    />
                  </td>
                  <td className="px-4 py-3">
                    <Link
                      href={`/admin/associados/financeiro?id=${encodeURIComponent(row.associateId)}`}
                      className="font-medium text-cdl-blue hover:underline"
                    >
                      {row.associateName}
                    </Link>
                    {row.associateCnpj && (
                      <span className="mt-1 block text-xs text-gray-500">{row.associateCnpj}</span>
                    )}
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
