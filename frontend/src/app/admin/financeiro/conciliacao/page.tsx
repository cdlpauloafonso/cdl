'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { listInvoicesForAdmin, type MembershipInvoice } from '@/lib/billing-admin-api';
import {
  assignManualReconciliationMatch,
  confirmReconciliationMatchApi,
  getReconciliationDetail,
  importReconciliationFile,
  importSicoobStatement,
  listReconciliationBatches,
  rejectReconciliationMatchApi,
  rerunReconciliationSuggestions,
  type ReconciliationBatch,
  type ReconciliationLine,
  type ReconciliationMatch,
} from '@/lib/finance-admin-api';
import { formatCentsBRL } from '@/lib/money-utils';
import { isApiConfiguredForClient, API_NOT_CONFIGURED_MESSAGE } from '@/lib/api-base';

const CONFIDENCE_LABEL: Record<string, string> = {
  high: 'Alta',
  medium: 'Média',
  low: 'Baixa',
  manual: 'Manual',
};

const STATUS_LABEL: Record<string, string> = {
  imported: 'Importado',
  matching: 'Conciliando',
  review: 'Em revisão',
  completed: 'Concluído',
  failed: 'Falhou',
};

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('Leitura inválida.'));
        return;
      }
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Erro ao ler arquivo.'));
    reader.readAsDataURL(file);
  });
}

export default function FinanceiroConciliacaoPage() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [batches, setBatches] = useState<ReconciliationBatch[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lines, setLines] = useState<ReconciliationLine[]>([]);
  const [matches, setMatches] = useState<ReconciliationMatch[]>([]);
  const [openInvoices, setOpenInvoices] = useState<MembershipInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [source, setSource] = useState<'ofx' | 'csv'>('ofx');
  const now = new Date();
  const [sicoobMes, setSicoobMes] = useState(now.getMonth() + 1);
  const [sicoobAno, setSicoobAno] = useState(now.getFullYear());
  const [importingSicoob, setImportingSicoob] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyMatchId, setBusyMatchId] = useState<string | null>(null);
  const [manualLineId, setManualLineId] = useState<string | null>(null);
  const [manualInvoiceId, setManualInvoiceId] = useState('');

  const loadBatches = useCallback(async () => {
    if (!isApiConfiguredForClient()) {
      setError(API_NOT_CONFIGURED_MESSAGE);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await listReconciliationBatches();
      setBatches(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar conciliações.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    setError(null);
    try {
      const [detail, invoicesOpen, invoicesOverdue] = await Promise.all([
        getReconciliationDetail(id),
        listInvoicesForAdmin({ status: 'open' }),
        listInvoicesForAdmin({ status: 'overdue' }),
      ]);
      setSelectedId(id);
      setLines(detail.lines);
      setMatches(detail.matches);
      setOpenInvoices([...invoicesOpen, ...invoicesOverdue]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar detalhe.');
    }
  }, []);

  useEffect(() => {
    void loadBatches();
  }, [loadBatches]);

  const matchesByLine = useMemo(() => {
    const map = new Map<string, ReconciliationMatch>();
    for (const m of matches) {
      if (m.status !== 'rejected') map.set(m.lineId, m);
    }
    return map;
  }, [matches]);

  const invoiceById = useMemo(() => {
    const map = new Map<string, MembershipInvoice>();
    for (const inv of openInvoices) map.set(inv.id, inv);
    return map;
  }, [openInvoices]);

  const handleImportSicoob = async () => {
    setImportingSicoob(true);
    setError(null);
    try {
      const { batch, suggestionCount } = await importSicoobStatement({
        mes: sicoobMes,
        ano: sicoobAno,
      });
      await loadBatches();
      await loadDetail(batch.id);
      alert(`Extrato Sicoob: ${batch.lineCount} linha(s), ${suggestionCount} sugestão(ões) de match.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao buscar extrato Sicoob.');
    } finally {
      setImportingSicoob(false);
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImporting(true);
    setError(null);
    try {
      const contentBase64 = await fileToBase64(file);
      const { batch, suggestionCount } = await importReconciliationFile({
        source,
        fileName: file.name,
        contentBase64,
      });
      await loadBatches();
      await loadDetail(batch.id);
      alert(
        `Importado: ${batch.lineCount} linha(s), ${suggestionCount} sugestão(ões) de match.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao importar.');
    } finally {
      setImporting(false);
    }
  };

  const handleConfirm = async (match: ReconciliationMatch) => {
    if (!selectedId) return;
    if (match.confidence === 'low') {
      const ok = confirm(
        'Confiança baixa — confirme apenas se tiver certeza de que o pagamento corresponde à fatura.',
      );
      if (!ok) return;
    }
    setBusyMatchId(match.id);
    try {
      await confirmReconciliationMatchApi(selectedId, match.id);
      await loadDetail(selectedId);
      await loadBatches();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao confirmar.');
    } finally {
      setBusyMatchId(null);
    }
  };

  const handleReject = async (match: ReconciliationMatch) => {
    if (!selectedId) return;
    setBusyMatchId(match.id);
    try {
      await rejectReconciliationMatchApi(selectedId, match.id);
      await loadDetail(selectedId);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao rejeitar.');
    } finally {
      setBusyMatchId(null);
    }
  };

  const handleManualAssign = async (lineId: string) => {
    if (!selectedId || !manualInvoiceId) return;
    try {
      await assignManualReconciliationMatch(selectedId, lineId, manualInvoiceId);
      setManualLineId(null);
      setManualInvoiceId('');
      await loadDetail(selectedId);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao vincular.');
    }
  };

  const handleRerunSuggestions = async () => {
    if (!selectedId) return;
    try {
      const count = await rerunReconciliationSuggestions(selectedId);
      await loadDetail(selectedId);
      alert(`${count} sugestão(ões) gerada(s).`);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao sugerir matches.');
    }
  };

  const selectedBatch = batches.find((b) => b.id === selectedId);

  return (
    <div className="p-6">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Conciliação bancária</h1>
          <p className="mt-1 text-sm text-cdl-gray-text">
            Importe o extrato OFX/CSV ou busque o mês direto no Sicoob e confirme a baixa das mensalidades.{' '}
            <Link href="/admin/billing/invoices" className="text-cdl-blue hover:underline">
              Ver faturas
            </Link>
          </p>
        </div>
      </div>

      <div className="mb-6 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-4">
        <div>
          <label className="block text-xs font-medium text-gray-600">Formato</label>
          <select
            value={source}
            onChange={(e) => setSource(e.target.value as 'ofx' | 'csv')}
            className="mt-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
          >
            <option value="ofx">OFX (extrato)</option>
            <option value="csv">CSV (planilha)</option>
          </select>
        </div>
        <input ref={fileRef} type="file" accept=".ofx,.csv,text/csv,application/x-ofx" className="hidden" onChange={handleImport} />
        <button
          type="button"
          disabled={importing || importingSicoob || !isApiConfiguredForClient()}
          onClick={() => fileRef.current?.click()}
          className="btn-primary disabled:opacity-50"
        >
          {importing ? 'Importando…' : 'Importar extrato'}
        </button>
        <div className="flex flex-wrap items-end gap-2 border-l border-gray-200 pl-3">
          <div>
            <label className="block text-xs font-medium text-gray-600">Mês Sicoob</label>
            <input
              type="number"
              min={1}
              max={12}
              value={sicoobMes}
              onChange={(e) => setSicoobMes(Number(e.target.value))}
              className="mt-1 w-20 rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600">Ano</label>
            <input
              type="number"
              min={2000}
              max={2100}
              value={sicoobAno}
              onChange={(e) => setSicoobAno(Number(e.target.value))}
              className="mt-1 w-24 rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
          </div>
          <button
            type="button"
            disabled={importing || importingSicoob || !isApiConfiguredForClient()}
            onClick={() => void handleImportSicoob()}
            className="rounded-lg border border-cdl-blue px-4 py-2 text-sm font-medium text-cdl-blue hover:bg-blue-50 disabled:opacity-50"
          >
            {importingSicoob ? 'Buscando…' : 'Buscar extrato Sicoob'}
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-gray-200 bg-white lg:col-span-1">
          <div className="border-b px-4 py-3 text-sm font-semibold text-gray-700">Importações</div>
          {loading ? (
            <p className="p-4 text-sm text-gray-500">Carregando…</p>
          ) : batches.length === 0 ? (
            <p className="p-4 text-sm text-gray-500">Nenhuma conciliação ainda.</p>
          ) : (
            <ul className="divide-y">
              {batches.map((b) => (
                <li key={b.id}>
                  <button
                    type="button"
                    onClick={() => void loadDetail(b.id)}
                    className={`w-full px-4 py-3 text-left text-sm hover:bg-gray-50 ${selectedId === b.id ? 'bg-blue-50' : ''}`}
                  >
                    <div className="font-medium text-gray-900">{b.fileName ?? b.id}</div>
                    <div className="mt-1 text-xs text-gray-500">
                      {b.source.toUpperCase()} · {STATUS_LABEL[b.status] ?? b.status} ·{' '}
                      {b.confirmedCount}/{b.lineCount} confirmado(s)
                    </div>
                    <div className="text-xs text-gray-400">{b.importedAt.slice(0, 10)}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-gray-200 bg-white lg:col-span-2">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <span className="text-sm font-semibold text-gray-700">
              {selectedBatch ? selectedBatch.fileName : 'Selecione uma importação'}
            </span>
            {selectedId && (
              <button
                type="button"
                onClick={() => void handleRerunSuggestions()}
                className="text-xs font-medium text-cdl-blue hover:underline"
              >
                Recalcular sugestões
              </button>
            )}
          </div>

          {!selectedId ? (
            <p className="p-4 text-sm text-gray-500">Importe um extrato ou selecione uma sessão.</p>
          ) : lines.length === 0 ? (
            <p className="p-4 text-sm text-gray-500">Sem linhas de crédito neste arquivo.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="border-b bg-gray-50 text-xs uppercase text-gray-500">
                  <tr>
                    <th className="px-4 py-3">Data</th>
                    <th className="px-4 py-3">Valor</th>
                    <th className="px-4 py-3">Descrição</th>
                    <th className="px-4 py-3">Match</th>
                    <th className="px-4 py-3">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {lines.map((line) => {
                    const match = matchesByLine.get(line.id);
                    const inv = match?.membershipInvoiceId
                      ? invoiceById.get(match.membershipInvoiceId)
                      : undefined;

                    return (
                      <tr key={line.id} className={line.matched ? 'bg-green-50/50' : undefined}>
                        <td className="px-4 py-3 whitespace-nowrap">{line.transactionDate}</td>
                        <td className="px-4 py-3 font-medium">{formatCentsBRL(line.amountCents)}</td>
                        <td className="max-w-xs truncate px-4 py-3" title={line.description}>
                          {line.description}
                        </td>
                        <td className="px-4 py-3">
                          {line.matched && match?.status === 'confirmed' ? (
                            <span className="text-green-700">Confirmado</span>
                          ) : match ? (
                            <span>
                              {inv?.associateName ?? inv?.associateId ?? match.membershipInvoiceId}
                              <br />
                              <span className="text-xs text-gray-500">
                                {CONFIDENCE_LABEL[match.confidence] ?? match.confidence} ·{' '}
                                {match.status}
                              </span>
                            </span>
                          ) : (
                            <span className="text-gray-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {line.matched ? (
                            <span className="text-xs text-gray-500">Conciliado</span>
                          ) : match?.status === 'suggested' ? (
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={busyMatchId === match.id}
                                onClick={() => void handleConfirm(match)}
                                className="text-sm font-medium text-green-700 hover:underline disabled:opacity-50"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                disabled={busyMatchId === match.id}
                                onClick={() => void handleReject(match)}
                                className="text-sm font-medium text-red-600 hover:underline disabled:opacity-50"
                              >
                                Rejeitar
                              </button>
                            </div>
                          ) : manualLineId === line.id ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                value={manualInvoiceId}
                                onChange={(e) => setManualInvoiceId(e.target.value)}
                                className="max-w-[180px] rounded border border-gray-300 px-2 py-1 text-xs"
                              >
                                <option value="">Fatura…</option>
                                {openInvoices.map((inv) => (
                                  <option key={inv.id} value={inv.id}>
                                    {inv.billingPeriod} · {formatCentsBRL(inv.amountCents)}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => void handleManualAssign(line.id)}
                                className="text-xs font-medium text-cdl-blue hover:underline"
                              >
                                Vincular
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setManualLineId(null);
                                  setManualInvoiceId('');
                                }}
                                className="text-xs text-gray-500"
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setManualLineId(line.id)}
                              className="text-sm font-medium text-cdl-blue hover:underline"
                            >
                              Vincular manual
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
