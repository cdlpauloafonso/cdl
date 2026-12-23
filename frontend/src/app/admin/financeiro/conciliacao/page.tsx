'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  assignManualReconciliationMatch,
  confirmReconciliationMatchApi,
  getReconciliationDetail,
  getReconciliationLinkOptions,
  type ReconciliationFinanceSummary,
  ignoreReconciliationLine,
  undoReconciliationLine,
  importReconciliationFile,
  importSicoobStatement,
  listCashCategoriesViaAdminApi,
  listReconciliationBatches,
  registerReconciliationCashEntry,
  rejectReconciliationMatchApi,
  rerunReconciliationSuggestions,
  type CashCategoryOption,
  type ReconciliationBatch,
  type ReconciliationCashSummary,
  type ReconciliationInvoiceSummary,
  type ReconciliationLine,
  type ReconciliationMatch,
} from '@/lib/finance-admin-api';
import { formatCentsBRL, INVOICE_STATUS_LABEL } from '@/lib/money-utils';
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

type LineFilter = 'todas' | 'pendentes' | 'sugeridas' | 'conciliadas';
type DirectionFilter = 'todas' | 'entradas' | 'saidas';

function isDebitLine(line: ReconciliationLine): boolean {
  return line.direction === 'debit';
}
type LinkTab = 'faturas' | 'lancamentos' | 'transacoes';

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

function formatDateBr(value: string): string {
  const iso = value.slice(0, 10);
  const [year, month, day] = iso.split('-');
  if (!year || !month || !day) return value;
  return `${day}/${month}/${year}`;
}

function competenceLabel(billingPeriod: string, dueDate: string): string {
  if (/^\d{4}-\d{2}$/.test(billingPeriod)) {
    const [year, month] = billingPeriod.split('-');
    return `${month}/${year}`;
  }
  const [year, month] = dueDate.slice(0, 10).split('-');
  if (year && month) return `${month}/${year}`;
  return 'Mensalidade';
}

function boletoLabel(billingPeriod: string): string | null {
  if (!billingPeriod.startsWith('sicoob-')) return null;
  return `Boleto ${billingPeriod.slice('sicoob-'.length)}`;
}

function invoiceTitle(invoice: ReconciliationInvoiceSummary): string {
  return invoice.associateName.trim() || 'Associado sem nome';
}

function guessPaymentMethod(description: string): 'pix' | 'cartao' | 'dinheiro' {
  const text = description.toLowerCase();
  if (text.includes('pix')) return 'pix';
  if (text.includes('visa') || text.includes('cart') || text.includes('sipag')) return 'cartao';
  return 'dinheiro';
}

function cashAmountCents(entry: ReconciliationCashSummary): number {
  return Math.round(entry.valor * 100);
}

export default function FinanceiroConciliacaoPage() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [batches, setBatches] = useState<ReconciliationBatch[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lines, setLines] = useState<ReconciliationLine[]>([]);
  const [matches, setMatches] = useState<ReconciliationMatch[]>([]);
  const [invoices, setInvoices] = useState<ReconciliationInvoiceSummary[]>([]);
  const [cashEntries, setCashEntries] = useState<ReconciliationCashSummary[]>([]);
  const [financeTransactions, setFinanceTransactions] = useState<ReconciliationFinanceSummary[]>([]);
  const [categories, setCategories] = useState<CashCategoryOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [source, setSource] = useState<'ofx' | 'csv'>('ofx');
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const [sicoobModo, setSicoobModo] = useState<'mes' | 'dia' | 'periodo'>('mes');
  const [sicoobMes, setSicoobMes] = useState(now.getMonth() + 1);
  const [sicoobAno, setSicoobAno] = useState(now.getFullYear());
  const [sicoobDia, setSicoobDia] = useState(todayIso);
  const [sicoobDe, setSicoobDe] = useState(todayIso);
  const [sicoobAte, setSicoobAte] = useState(todayIso);
  const [lineDateFrom, setLineDateFrom] = useState('');
  const [lineDateTo, setLineDateTo] = useState('');
  const [importingSicoob, setImportingSicoob] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [lineFilter, setLineFilter] = useState<LineFilter>('pendentes');
  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>('todas');
  const [linkLineId, setLinkLineId] = useState<string | null>(null);
  const [linkTab, setLinkTab] = useState<LinkTab>('faturas');
  const [linkSearch, setLinkSearch] = useState('');
  const [sameAmountOnly, setSameAmountOnly] = useState(true);
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<string[]>([]);
  const [registerLineId, setRegisterLineId] = useState<string | null>(null);
  const [registerCategory, setRegisterCategory] = useState('');
  const [registerDescription, setRegisterDescription] = useState('');
  const [registerMethod, setRegisterMethod] = useState<'pix' | 'cartao' | 'dinheiro'>('pix');
  const [ignoreLineId, setIgnoreLineId] = useState<string | null>(null);
  const [ignoreReason, setIgnoreReason] = useState('');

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
      const [detail, options, categoryList] = await Promise.all([
        getReconciliationDetail(id),
        getReconciliationLinkOptions(id),
        listCashCategoriesViaAdminApi().catch(() => [] as CashCategoryOption[]),
      ]);
      setSelectedId(id);
      setLines(detail.lines);
      setMatches(detail.matches);
      setInvoices(options.invoices);
      setCashEntries(options.cashEntries);
      setFinanceTransactions(options.financeTransactions);
      setCategories(categoryList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar detalhe.');
    }
  }, []);

  useEffect(() => {
    void loadBatches();
  }, [loadBatches]);

  const matchesByLine = useMemo(() => {
    const map = new Map<string, ReconciliationMatch>();
    for (const match of matches) {
      if (match.status !== 'rejected') map.set(match.lineId, match);
    }
    return map;
  }, [matches]);

  const visibleLines = useMemo(() => {
    return lines.filter((line) => {
      const match = matchesByLine.get(line.id);
      const lineDate = line.transactionDate.slice(0, 10);
      if (lineDateFrom && lineDate < lineDateFrom) return false;
      if (lineDateTo && lineDate > lineDateTo) return false;
      if (directionFilter === 'entradas' && isDebitLine(line)) return false;
      if (directionFilter === 'saidas' && !isDebitLine(line)) return false;
      if (lineFilter === 'pendentes') return !line.matched;
      if (lineFilter === 'sugeridas') return !line.matched && match?.status === 'suggested';
      if (lineFilter === 'conciliadas') return line.matched;
      return true;
    });
  }, [lines, matchesByLine, lineFilter, directionFilter, lineDateFrom, lineDateTo]);

  const linkLine = lines.find((line) => line.id === linkLineId) ?? null;
  const registerLine = lines.find((line) => line.id === registerLineId) ?? null;
  const ignoreLine = lines.find((line) => line.id === ignoreLineId) ?? null;

  const filteredInvoices = useMemo(() => {
    const query = linkSearch.trim().toLowerCase();
    return invoices.filter((invoice) => {
      if (sameAmountOnly && linkLine && invoice.amountCents !== linkLine.amountCents) return false;
      if (!query) return true;
      const haystack = [
        invoice.associateName,
        competenceLabel(invoice.billingPeriod, invoice.dueDate),
        boletoLabel(invoice.billingPeriod) ?? '',
        formatCentsBRL(invoice.amountCents),
        INVOICE_STATUS_LABEL[invoice.status] ?? invoice.status,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [invoices, linkSearch, sameAmountOnly, linkLine]);

  const filteredCashEntries = useMemo(() => {
    const query = linkSearch.trim().toLowerCase();
    return cashEntries.filter((entry) => {
      if (sameAmountOnly && linkLine && cashAmountCents(entry) !== linkLine.amountCents) return false;
      if (linkLine && entry.tipo !== (isDebitLine(linkLine) ? 'saida' : 'entrada')) return false;
      if (!query) return true;
      return `${entry.descricao} ${entry.categoria} ${entry.data}`.toLowerCase().includes(query);
    });
  }, [cashEntries, linkSearch, sameAmountOnly, linkLine]);

  const filteredFinanceTransactions = useMemo(() => {
    const query = linkSearch.trim().toLowerCase();
    return financeTransactions.filter((item) => {
      if (linkLine) {
        const debit = isDebitLine(linkLine);
        if (debit && item.type === 'income') return false;
        if (!debit && item.type === 'expense') return false;
      }
      if (
        sameAmountOnly &&
        linkLine &&
        ![item.totalAmountCents, item.paidAmountCents, item.remainingAmountCents].includes(linkLine.amountCents)
      ) {
        return false;
      }
      if (!query) return true;
      return `${item.code} ${item.description}`.toLowerCase().includes(query);
    });
  }, [financeTransactions, linkSearch, sameAmountOnly, linkLine]);

  const handleImportSicoob = async () => {
    if (sicoobModo === 'dia' && !sicoobDia) {
      setError('Informe o dia do extrato.');
      return;
    }
    if (sicoobModo === 'periodo' && (!sicoobDe || !sicoobAte)) {
      setError('Informe o período do extrato.');
      return;
    }
    if (sicoobModo === 'periodo' && sicoobDe > sicoobAte) {
      setError('A data inicial não pode ser depois da data final.');
      return;
    }
    setImportingSicoob(true);
    setError(null);
    try {
      const { batch, suggestionCount, reused, addedCount } = await importSicoobStatement(
        sicoobModo === 'mes'
          ? { mes: sicoobMes, ano: sicoobAno }
          : sicoobModo === 'dia'
            ? { dataInicio: sicoobDia, dataFim: sicoobDia }
            : { dataInicio: sicoobDe, dataFim: sicoobAte },
      );
      await loadBatches();
      await loadDetail(batch.id);
      setLineFilter('pendentes');
      alert(
        reused
          ? `Extrato atualizado: ${addedCount} linha(s) nova(s), ${batch.lineCount} no total, ${suggestionCount} sugestão(ões).`
          : `Extrato Sicoob: ${batch.lineCount} linha(s), ${suggestionCount} sugestão(ões).`,
      );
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
      setLineFilter('pendentes');
      alert(`Importado: ${batch.lineCount} linha(s), ${suggestionCount} sugestão(ões).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao importar.');
    } finally {
      setImporting(false);
    }
  };

  const refreshSelected = async () => {
    if (!selectedId) return;
    await loadDetail(selectedId);
    await loadBatches();
  };

  const handleConfirm = async (match: ReconciliationMatch) => {
    if (!selectedId) return;
    const grouped = match.invoices && match.invoices.length > 1 ? match.invoices : [];
    if (grouped.length > 1) {
      const names = grouped
        .map((invoice) => `${invoiceTitle(invoice)} · ${competenceLabel(invoice.billingPeriod, invoice.dueDate)} · ${formatCentsBRL(invoice.amountCents)}`)
        .join('\n');
      const ok = confirm(
        `Este Pix será vinculado a ${grouped.length} faturas e as que estiverem em aberto serão baixadas:\n\n${names}\n\nConfirmar?`,
      );
      if (!ok) return;
    } else if (match.confidence === 'low') {
      const ok = confirm(
        'A sugestão tem confiança baixa. Confirme só se o nome, o valor e a data baterem com a fatura.',
      );
      if (!ok) return;
    }
    setBusyId(match.id);
    try {
      await confirmReconciliationMatchApi(selectedId, match.id);
      await refreshSelected();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao confirmar.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (match: ReconciliationMatch) => {
    if (!selectedId) return;
    setBusyId(match.id);
    try {
      await rejectReconciliationMatchApi(selectedId, match.id);
      await loadDetail(selectedId);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao rejeitar.');
    } finally {
      setBusyId(null);
    }
  };

  const openLink = (lineId: string) => {
    const line = lines.find((item) => item.id === lineId);
    const hasExactAmount = line ? invoices.some((invoice) => invoice.amountCents === line.amountCents) : true;
    setLinkLineId(lineId);
    setLinkTab(line && isDebitLine(line) ? 'lancamentos' : 'faturas');
    setLinkSearch('');
    setSelectedInvoiceIds([]);
    setSameAmountOnly(hasExactAmount);
  };

  const toggleInvoice = (invoiceId: string) => {
    setSelectedInvoiceIds((current) =>
      current.includes(invoiceId) ? current.filter((id) => id !== invoiceId) : [...current, invoiceId],
    );
  };

  const handleLinkSelectedInvoices = async () => {
    if (!selectedId || !linkLineId || !linkLine) return;
    const selected = invoices.filter((invoice) => selectedInvoiceIds.includes(invoice.id));
    if (selected.length === 0) {
      alert('Marque as faturas que este Pix quitou.');
      return;
    }
    const associates = new Set(selected.map((invoice) => invoice.associateId || invoice.associateName || invoice.id));
    const total = selected.reduce((sum, invoice) => sum + invoice.amountCents, 0);
    if (associates.size > 1) {
      alert('Marque faturas do mesmo associado.');
      return;
    }
    if (total !== linkLine.amountCents) {
      alert('A soma das faturas marcadas precisa ser igual ao valor do Pix.');
      return;
    }
    const linesText = selected
      .map((invoice) => `${invoiceTitle(invoice)} · ${competenceLabel(invoice.billingPeriod, invoice.dueDate)} · ${formatCentsBRL(invoice.amountCents)}`)
      .join('\n');
    const ok = confirm(
      selected.length === 1
        ? `Vincular este Pix a:\n\n${linesText}\n\nConfirmar?`
        : `Este Pix quita ${selected.length} faturas. As que estiverem em aberto serão baixadas:\n\n${linesText}\n\nConfirmar?`,
    );
    if (!ok) return;

    setBusyId(linkLineId);
    try {
      await assignManualReconciliationMatch(selectedId, linkLineId, {
        membershipInvoiceIds: selected.map((invoice) => invoice.id),
      });
      setLinkLineId(null);
      setSelectedInvoiceIds([]);
      await refreshSelected();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao vincular fatura.');
    } finally {
      setBusyId(null);
    }
  };

  const handleLinkCash = async (cashEntryId: string) => {
    if (!selectedId || !linkLineId) return;
    setBusyId(linkLineId);
    try {
      await assignManualReconciliationMatch(selectedId, linkLineId, { cashEntryId });
      setLinkLineId(null);
      await refreshSelected();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao vincular lançamento.');
    } finally {
      setBusyId(null);
    }
  };

  const handleLinkFinance = async (item: ReconciliationFinanceSummary) => {
    if (!selectedId || !linkLineId || !linkLine) return;
    const sameAmount = [item.totalAmountCents, item.paidAmountCents, item.remainingAmountCents].includes(linkLine.amountCents);
    let differenceReason = '';
    if (!sameAmount) {
      differenceReason = window.prompt('O valor do extrato difere da transação. Informe juros, multa, desconto ou pagamento parcial:')?.trim() ?? '';
      if (differenceReason.length < 3) return;
    }
    setBusyId(linkLineId);
    try {
      await assignManualReconciliationMatch(selectedId, linkLineId, {
        financeTransactionId: item.id,
        differenceReason: differenceReason || undefined,
      });
      setLinkLineId(null);
      await refreshSelected();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao vincular transação.');
    } finally {
      setBusyId(null);
    }
  };

  const openRegister = (line: ReconciliationLine) => {
    setRegisterLineId(line.id);
    setRegisterCategory(categories[0]?.nome ?? '');
    setRegisterDescription(line.description);
    setRegisterMethod(guessPaymentMethod(line.description));
  };

  const handleRegister = async () => {
    if (!selectedId || !registerLineId) return;
    if (!registerCategory) {
      alert('Escolha a categoria do lançamento.');
      return;
    }
    setBusyId(registerLineId);
    try {
      await registerReconciliationCashEntry(selectedId, registerLineId, {
        categoria: registerCategory,
        descricao: registerDescription,
        metodoPagamento: registerMethod,
      });
      setRegisterLineId(null);
      await refreshSelected();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao registrar lançamento.');
    } finally {
      setBusyId(null);
    }
  };

  const openIgnore = (line: ReconciliationLine) => {
    setIgnoreLineId(line.id);
    setIgnoreReason('');
  };

  const handleIgnore = async () => {
    if (!selectedId || !ignoreLineId) return;
    if (ignoreReason.trim().length < 3) {
      alert('Informe o motivo para conferir a linha sem lançamento.');
      return;
    }
    setBusyId(ignoreLineId);
    try {
      await ignoreReconciliationLine(selectedId, ignoreLineId, ignoreReason);
      setIgnoreLineId(null);
      setIgnoreReason('');
      await refreshSelected();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao conferir a linha.');
    } finally {
      setBusyId(null);
    }
  };

  const handleUndo = async (line: ReconciliationLine) => {
    if (!selectedId) return;
    const ok = confirm(
      'Desfazer esta conferência? A linha volta para pendente. Fatura baixada por este vínculo volta a ficar em aberto. Fatura que já estava paga continua paga.',
    );
    if (!ok) return;
    setBusyId(line.id);
    try {
      await undoReconciliationLine(selectedId, line.id);
      await refreshSelected();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao desfazer a conferência.');
    } finally {
      setBusyId(null);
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

  const selectedBatch = batches.find((batch) => batch.id === selectedId);
  const pendingCount = lines.filter((line) => !line.matched).length;
  const suggestedCount = lines.filter((line) => !line.matched && matchesByLine.get(line.id)?.status === 'suggested').length;

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Conciliação bancária</h1>
        <p className="mt-1 text-sm text-cdl-gray-text">
          Cada linha do extrato mostra se o valor entrou ou saiu do banco. Crédito de mensalidade se confirma pelo nome do associado.
          Débito e demais lançamentos seguem para o livro-caixa.{' '}
          <Link href="/admin/billing/invoices" className="text-cdl-blue hover:underline">
            Ver faturas
          </Link>
        </p>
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
            <label className="block text-xs font-medium text-gray-600">Consulta Sicoob</label>
            <select
              value={sicoobModo}
              onChange={(e) => setSicoobModo(e.target.value as 'mes' | 'dia' | 'periodo')}
              className="mt-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
            >
              <option value="mes">Mês</option>
              <option value="dia">Dia</option>
              <option value="periodo">Período</option>
            </select>
          </div>
          {sicoobModo === 'mes' && (
            <>
              <div>
                <label className="block text-xs font-medium text-gray-600">Mês</label>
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
            </>
          )}
          {sicoobModo === 'dia' && (
            <div>
              <label className="block text-xs font-medium text-gray-600">Dia</label>
              <input
                type="date"
                value={sicoobDia}
                onChange={(e) => setSicoobDia(e.target.value)}
                className="mt-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
          )}
          {sicoobModo === 'periodo' && (
            <>
              <div>
                <label className="block text-xs font-medium text-gray-600">De</label>
                <input
                  type="date"
                  value={sicoobDe}
                  onChange={(e) => setSicoobDe(e.target.value)}
                  className="mt-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600">Até</label>
                <input
                  type="date"
                  value={sicoobAte}
                  onChange={(e) => setSicoobAte(e.target.value)}
                  className="mt-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
              </div>
            </>
          )}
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
              {batches.map((batch) => (
                <li key={batch.id}>
                  <button
                    type="button"
                    onClick={() => void loadDetail(batch.id)}
                    className={`w-full px-4 py-3 text-left text-sm hover:bg-gray-50 ${selectedId === batch.id ? 'bg-blue-50' : ''}`}
                  >
                    <div className="font-medium text-gray-900">{batch.fileName ?? batch.id}</div>
                    <div className="mt-1 text-xs text-gray-500">
                      {batch.source.toUpperCase()} · {STATUS_LABEL[batch.status] ?? batch.status} ·{' '}
                      {batch.confirmedCount}/{batch.lineCount} conferida(s)
                    </div>
                    <div className="text-xs text-gray-400">{formatDateBr(batch.importedAt)}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-gray-200 bg-white lg:col-span-2">
          <div className="flex flex-col gap-3 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-sm font-semibold text-gray-700">
                {selectedBatch ? selectedBatch.fileName : 'Selecione uma importação'}
              </div>
              {selectedId && (
                <p className="mt-1 text-xs text-gray-500">
                  {pendingCount} pendente(s) · {suggestedCount} com sugestão
                </p>
              )}
            </div>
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

          {selectedId && (
            <div className="flex flex-wrap gap-2 border-b px-4 py-3">
              {(
                [
                  ['pendentes', 'Pendentes'],
                  ['sugeridas', 'Com sugestão'],
                  ['conciliadas', 'Conferidas'],
                  ['todas', 'Todas'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setLineFilter(value)}
                  className={`rounded-full px-3 py-1 text-xs font-medium ${
                    lineFilter === value ? 'bg-cdl-blue text-white' : 'bg-gray-100 text-gray-700'
                  }`}
                >
                  {label}
                </button>
              ))}
              {(
                [
                  ['todas', 'Entradas e saídas'],
                  ['entradas', 'Entradas'],
                  ['saidas', 'Saídas'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setDirectionFilter(value)}
                  className={`rounded-full px-3 py-1 text-xs font-medium ${
                    directionFilter === value ? 'bg-gray-800 text-white' : 'bg-gray-100 text-gray-700'
                  }`}
                >
                  {label}
                </button>
              ))}
              <label className="ml-auto flex items-center gap-2 text-xs text-gray-600">
                De
                <input
                  type="date"
                  value={lineDateFrom}
                  onChange={(e) => setLineDateFrom(e.target.value)}
                  className="rounded border border-gray-300 px-2 py-1"
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-gray-600">
                Até
                <input
                  type="date"
                  value={lineDateTo}
                  onChange={(e) => setLineDateTo(e.target.value)}
                  className="rounded border border-gray-300 px-2 py-1"
                />
              </label>
            </div>
          )}

          {!selectedId ? (
            <p className="p-4 text-sm text-gray-500">Importe um extrato ou selecione uma sessão.</p>
          ) : lines.length === 0 ? (
            <p className="p-4 text-sm text-gray-500">Sem linhas neste arquivo.</p>
          ) : visibleLines.length === 0 ? (
            <p className="p-4 text-sm text-gray-500">Nenhuma linha neste filtro.</p>
          ) : (
            <ul className="divide-y">
              {visibleLines.map((line) => {
                const match = matchesByLine.get(line.id);
                const matchedInvoices = match?.invoices?.length ? match.invoices : match?.invoice ? [match.invoice] : [];
                const cashEntry = match?.cashEntry;
                const reference = line.bankReference || line.externalReference;

                return (
                  <li key={line.id} className={`px-4 py-4 ${line.matched ? 'bg-green-50/60' : ''}`}>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                          <span>{formatDateBr(line.transactionDate)}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 font-medium ${
                              isDebitLine(line) ? 'bg-rose-50 text-rose-800' : 'bg-emerald-50 text-emerald-800'
                            }`}
                          >
                            {isDebitLine(line) ? 'Saída' : 'Entrada'}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 font-medium ${
                              line.matched ? 'bg-green-100 text-green-800' : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {line.matched ? 'Conferida' : match?.status === 'suggested' ? 'Sugestão' : 'Pendente'}
                          </span>
                        </div>
                        <p className="mt-2 text-sm font-medium text-gray-900">{line.description}</p>
                        {reference && (
                          <p className="mt-1 text-xs text-gray-500">Referência do banco: {reference}</p>
                        )}
                      </div>
                      <div className={`shrink-0 text-base font-semibold ${isDebitLine(line) ? 'text-rose-800' : 'text-emerald-800'}`}>
                        {isDebitLine(line) ? '− ' : ''}
                        {formatCentsBRL(line.amountCents)}
                      </div>
                    </div>

                    {matchedInvoices.length > 0 && (
                      <div className="mt-3 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-sm text-gray-800">
                        <div className="font-medium">
                          {matchedInvoices.length > 1
                            ? `${invoiceTitle(matchedInvoices[0]!)} · ${matchedInvoices.length} mensalidades neste Pix`
                            : invoiceTitle(matchedInvoices[0]!)}
                        </div>
                        <ul className="mt-2 space-y-1">
                          {matchedInvoices.map((invoice) => (
                            <li key={invoice.id} className="text-xs text-gray-600">
                              Mensalidade {competenceLabel(invoice.billingPeriod, invoice.dueDate)}
                              {boletoLabel(invoice.billingPeriod) ? ` · ${boletoLabel(invoice.billingPeriod)}` : ''}
                              {' · '}
                              vence {formatDateBr(invoice.dueDate)}
                              {' · '}
                              {formatCentsBRL(invoice.amountCents)}
                              {' · '}
                              {INVOICE_STATUS_LABEL[invoice.status] ?? invoice.status}
                              {invoice.paidAt ? ` em ${formatDateBr(invoice.paidAt)}` : ''}
                            </li>
                          ))}
                        </ul>
                        {match && match.status === 'suggested' && (
                          <div className="mt-1 text-xs text-gray-500">
                            Confiança {CONFIDENCE_LABEL[match.confidence] ?? match.confidence}
                            {matchedInvoices.length > 1 ? ' · a baixa só acontece depois da confirmação' : ''}
                          </div>
                        )}
                        {matchedInvoices.some((invoice) => invoice.status === 'paid') && match?.status === 'suggested' && (
                          <p className="mt-1 text-xs text-gray-600">
                            Fatura já paga no sistema só é conferida. A baixa não se repete.
                          </p>
                        )}
                      </div>
                    )}

                    {line.matched && match?.reason && matchedInvoices.length === 0 && !cashEntry && (
                      <p className="mt-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
                        Conferida sem lançamento: {match.reason}
                      </p>
                    )}

                    {cashEntry && (
                      <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm">
                        <div className="font-medium text-gray-900">{cashEntry.descricao}</div>
                        <div className="mt-1 text-xs text-gray-600">
                          Livro-caixa · {cashEntry.categoria} · {cashEntry.data} ·{' '}
                          {cashEntry.valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                        </div>
                      </div>
                    )}

                    {line.matched && (
                      <div className="mt-3">
                        <button
                          type="button"
                          disabled={busyId === line.id}
                          onClick={() => void handleUndo(line)}
                          className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 disabled:opacity-50"
                        >
                          Desfazer conferência
                        </button>
                      </div>
                    )}

                    {!line.matched && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {match?.status === 'suggested' && (match.membershipInvoiceId || (match.invoices && match.invoices.length > 0)) && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === match.id}
                              onClick={() => void handleConfirm(match)}
                              className="rounded-lg bg-green-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
                            >
                              {matchedInvoices.length > 1 ? `Confirmar as ${matchedInvoices.length} faturas` : 'Confirmar esta fatura'}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === match.id}
                              onClick={() => void handleReject(match)}
                              className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 disabled:opacity-50"
                            >
                              Não é esta
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => openLink(line.id)}
                          className="rounded-lg border border-cdl-blue px-3 py-2 text-sm font-medium text-cdl-blue"
                        >
                          {isDebitLine(line) ? 'Vincular saída' : 'Vincular a um registro'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openRegister(line)}
                          className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700"
                        >
                          Registrar lançamento
                        </button>
                        <button
                          type="button"
                          onClick={() => openIgnore(line)}
                          className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700"
                        >
                          Conferir sem lançamento
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {linkLine && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 p-4 sm:items-center">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-hidden rounded-xl bg-white shadow-xl">
            <div className="border-b px-4 py-3">
              <h2 className="text-base font-semibold text-gray-900">Vincular linha do extrato</h2>
              <p className="mt-1 text-sm text-gray-600">
                {formatDateBr(linkLine.transactionDate)} · {isDebitLine(linkLine) ? 'Saída' : 'Entrada'} · {formatCentsBRL(linkLine.amountCents)}
              </p>
              <p className="mt-1 text-sm text-gray-800">{linkLine.description}</p>
            </div>
            <div className="flex gap-2 px-4 pt-3">
              {!isDebitLine(linkLine) && (
              <button
                type="button"
                onClick={() => setLinkTab('faturas')}
                className={`rounded-full px-3 py-1 text-xs font-medium ${linkTab === 'faturas' ? 'bg-cdl-blue text-white' : 'bg-gray-100'}`}
              >
                Faturas
              </button>
              )}
              <button
                type="button"
                onClick={() => setLinkTab('lancamentos')}
                className={`rounded-full px-3 py-1 text-xs font-medium ${linkTab === 'lancamentos' ? 'bg-cdl-blue text-white' : 'bg-gray-100'}`}
              >
                Livro-caixa
              </button>
              <button
                type="button"
                onClick={() => setLinkTab('transacoes')}
                className={`rounded-full px-3 py-1 text-xs font-medium ${linkTab === 'transacoes' ? 'bg-cdl-blue text-white' : 'bg-gray-100'}`}
              >
                Transações
              </button>
            </div>
            <div className="space-y-3 px-4 py-3">
              <label className="block text-sm">
                <span className="mb-1 block text-xs font-medium text-gray-600">Buscar por nome</span>
                <input
                  value={linkSearch}
                  onChange={(e) => setLinkSearch(e.target.value)}
                  placeholder="Nome do associado ou descrição"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={sameAmountOnly}
                  onChange={(e) => setSameAmountOnly(e.target.checked)}
                />
                Mostrar só o mesmo valor desta linha
              </label>
              {linkTab === 'faturas' && (
                <p className="text-xs text-gray-500">
                  Se o associado pagou várias mensalidades num Pix só, desmarque o filtro de valor, busque o nome e marque as faturas. A soma precisa fechar com {formatCentsBRL(linkLine.amountCents)}.
                </p>
              )}
            </div>
            <div className="max-h-[45vh] overflow-y-auto border-t">
              {linkTab === 'faturas' ? (
                filteredInvoices.length === 0 ? (
                  <p className="p-4 text-sm text-gray-500">Nenhuma fatura encontrada. Desmarque o filtro de valor ou busque outro nome.</p>
                ) : (
                  <ul className="divide-y">
                    {filteredInvoices.map((invoice) => {
                      const checked = selectedInvoiceIds.includes(invoice.id);
                      return (
                        <li key={invoice.id}>
                          <label className="flex cursor-pointer items-start gap-3 px-4 py-3 hover:bg-blue-50">
                            <input
                              type="checkbox"
                              className="mt-1"
                              checked={checked}
                              disabled={busyId === linkLine.id}
                              onChange={() => toggleInvoice(invoice.id)}
                            />
                            <span>
                              <span className="block font-medium text-gray-900">{invoiceTitle(invoice)}</span>
                              <span className="mt-1 block text-xs text-gray-600">
                                Mensalidade {competenceLabel(invoice.billingPeriod, invoice.dueDate)}
                                {boletoLabel(invoice.billingPeriod) ? ` · ${boletoLabel(invoice.billingPeriod)}` : ''}
                                {' · '}
                                vence {formatDateBr(invoice.dueDate)}
                                {' · '}
                                {formatCentsBRL(invoice.amountCents)}
                                {' · '}
                                {INVOICE_STATUS_LABEL[invoice.status] ?? invoice.status}
                              </span>
                              {invoice.status === 'paid' && (
                                <span className="mt-1 block text-xs text-gray-500">Já paga: o vínculo só confere o extrato.</span>
                              )}
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                )
              ) : linkTab === 'transacoes' ? (
                filteredFinanceTransactions.length === 0 ? (
                  <p className="p-4 text-sm text-gray-500">Nenhuma transação financeira encontrada. Desmarque o filtro de valor ou cadastre a transação no caixa.</p>
                ) : (
                  <ul className="divide-y">
                    {filteredFinanceTransactions.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          disabled={busyId === linkLine.id}
                          onClick={() => void handleLinkFinance(item)}
                          className="w-full px-4 py-3 text-left hover:bg-blue-50 disabled:opacity-50"
                        >
                          <div className="font-medium text-gray-900">{item.code} · {item.description}</div>
                          <div className="mt-1 text-xs text-gray-600">
                            {item.dueDate ?? 'sem vencimento'} · total {(item.totalAmountCents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                            {' · '}saldo {(item.remainingAmountCents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )
              ) : filteredCashEntries.length === 0 ? (
                <p className="p-4 text-sm text-gray-500">Nenhum lançamento com esse valor. Você pode registrar um novo.</p>
              ) : (
                <ul className="divide-y">
                  {filteredCashEntries.map((entry) => (
                    <li key={entry.id}>
                      <button
                        type="button"
                        disabled={busyId === linkLine.id}
                        onClick={() => void handleLinkCash(entry.id)}
                        className="w-full px-4 py-3 text-left hover:bg-blue-50 disabled:opacity-50"
                      >
                        <div className="font-medium text-gray-900">{entry.descricao}</div>
                        <div className="mt-1 text-xs text-gray-600">
                          {entry.categoria} · {entry.data} ·{' '}
                          {entry.valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex flex-col gap-2 border-t px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-gray-600">
                {linkTab === 'faturas'
                  ? `${selectedInvoiceIds.length} fatura(s) · soma ${formatCentsBRL(
                      invoices
                        .filter((invoice) => selectedInvoiceIds.includes(invoice.id))
                        .reduce((sum, invoice) => sum + invoice.amountCents, 0),
                    )} de ${formatCentsBRL(linkLine.amountCents)}`
                  : 'Escolha um lançamento já existente ou feche e registre um novo.'}
              </p>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setLinkLineId(null)} className="text-sm text-gray-600">
                  Fechar
                </button>
                {linkTab === 'faturas' && (
                  <button
                    type="button"
                    disabled={busyId === linkLine.id || selectedInvoiceIds.length === 0}
                    onClick={() => void handleLinkSelectedInvoices()}
                    className="rounded-lg bg-cdl-blue px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
                  >
                    Vincular e conferir
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {ignoreLine && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 p-4 sm:items-center">
          <div className="w-full max-w-lg rounded-xl bg-white p-4 shadow-xl">
            <h2 className="text-base font-semibold text-gray-900">Conferir sem lançamento</h2>
            <p className="mt-1 text-sm text-gray-600">
              {formatDateBr(ignoreLine.transactionDate)} · {isDebitLine(ignoreLine) ? 'Saída' : 'Entrada'} ·{' '}
              {formatCentsBRL(ignoreLine.amountCents)}
            </p>
            <p className="mt-1 text-sm text-gray-800">{ignoreLine.description}</p>
            <p className="mt-3 text-sm text-gray-600">
              Use quando a linha não é mensalidade e também não deve entrar no livro-caixa, como tarifa já lançada, transferência ou estorno.
            </p>
            <label className="mt-4 block text-sm">
              <span className="mb-1 block text-xs font-medium text-gray-600">Motivo</span>
              <input
                value={ignoreReason}
                onChange={(e) => setIgnoreReason(e.target.value)}
                placeholder="Ex.: tarifa bancária"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIgnoreLineId(null);
                  setIgnoreReason('');
                }}
                className="px-3 py-2 text-sm text-gray-600"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busyId === ignoreLine.id || ignoreReason.trim().length < 3}
                onClick={() => void handleIgnore()}
                className="btn-primary disabled:opacity-50"
              >
                Conferir linha
              </button>
            </div>
          </div>
        </div>
      )}

      {registerLine && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 p-4 sm:items-center">
          <div className="w-full max-w-lg rounded-xl bg-white p-4 shadow-xl">
            <h2 className="text-base font-semibold text-gray-900">Registrar lançamento</h2>
            <p className="mt-1 text-sm text-gray-600">
              {formatDateBr(registerLine.transactionDate)} · {formatCentsBRL(registerLine.amountCents)} ·{' '}
              {isDebitLine(registerLine) ? 'saída' : 'entrada'} no livro-caixa
            </p>
            <label className="mt-4 block text-sm">
              <span className="mb-1 block text-xs font-medium text-gray-600">Descrição</span>
              <input
                value={registerDescription}
                onChange={(e) => setRegisterDescription(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="mt-3 block text-sm">
              <span className="mb-1 block text-xs font-medium text-gray-600">Categoria</span>
              <select
                value={registerCategory}
                onChange={(e) => setRegisterCategory(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              >
                <option value="">Selecione</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.nome}>
                    {category.nome}
                  </option>
                ))}
              </select>
            </label>
            {categories.length === 0 && (
              <p className="mt-2 text-xs text-amber-800">
                Cadastre uma categoria no{' '}
                <Link href="/admin/financeiro/caixa/categorias" className="underline">
                  livro-caixa
                </Link>{' '}
                antes de registrar.
              </p>
            )}
            <label className="mt-3 block text-sm">
              <span className="mb-1 block text-xs font-medium text-gray-600">Forma de recebimento</span>
              <select
                value={registerMethod}
                onChange={(e) => setRegisterMethod(e.target.value as 'pix' | 'cartao' | 'dinheiro')}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              >
                <option value="pix">Pix</option>
                <option value="cartao">Cartão</option>
                <option value="dinheiro">Dinheiro</option>
              </select>
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setRegisterLineId(null)} className="px-3 py-2 text-sm text-gray-600">
                Cancelar
              </button>
              <button
                type="button"
                disabled={busyId === registerLine.id || !registerCategory}
                onClick={() => void handleRegister()}
                className="btn-primary disabled:opacity-50"
              >
                Salvar e conferir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
