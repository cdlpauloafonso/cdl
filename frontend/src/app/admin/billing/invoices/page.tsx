'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  createInvoiceChargeViaAdminApi,
  enqueueInvoiceWhatsAppViaAdminApi,
  fetchBillingPreview,
  getAssociateCobrancasLink,
  generateInvoicesViaAdminApi,
  getInvoiceCollectionsTimeline,
  listInvoicesForAdmin,
  cancelInvoiceViaAdminApi,
  verifyInvoicePaymentViaAdminApi,
  markInvoicePaidViaAdminApi,
  runCollectionsJobViaAdminApi,
  sendOverdueEmailsViaAdminApi,
  type BillingPreviewResult,
  type BoletoNotifyScope,
  type InvoiceChargeResult,
  type ChargeProvider,
  type CollectionTimelineEntry,
  type MembershipInvoice,
  type MembershipInvoiceStatus,
  type PreviewBucket,
} from '@/lib/billing-admin-api';
import { InvoiceBoletoButtons } from '@/components/admin/billing/InvoiceBoletoButtons';
import { formatCentsBRL, INVOICE_STATUS_LABEL } from '@/lib/money-utils';
import { isApiConfiguredForClient, API_NOT_CONFIGURED_MESSAGE } from '@/lib/api-base';
import { openPdf } from '@/lib/open-pdf';

function competenceLabel(billingPeriod: string, dueDate: string): string {
  if (/^\d{4}-\d{2}$/.test(billingPeriod)) {
    const [year, month] = billingPeriod.split('-');
    return `${month}/${year}`;
  }
  const [year, month] = dueDate.slice(0, 10).split('-');
  if (year && month) return `${month}/${year}`;
  return billingPeriod;
}

function currentPeriod(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addDaysIso(iso: string, days: number): string {
  const date = new Date(`${iso}T12:00:00`);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function invoiceSelectable(
  invoice: MembershipInvoice,
  scope: BoletoNotifyScope,
  upcomingDays: number,
  today: string,
): boolean {
  if (invoice.status !== 'open' && invoice.status !== 'overdue') return false;
  const until = addDaysIso(today, upcomingDays);
  switch (scope) {
    case 'overdue':
      return invoice.dueDate < today;
    case 'upcoming':
      return invoice.dueDate >= today && invoice.dueDate <= until;
    case 'both':
      return invoice.dueDate <= until;
    case 'open':
      return true;
    default: {
      const exhaustive: never = scope;
      return exhaustive;
    }
  }
}

const PREVIEW_LABELS: Record<PreviewBucket, string> = {
  not_invoiced: 'Não faturada',
  open: 'Aberta',
  overdue: 'Vencida',
  paid: 'Paga',
  other: 'Outros',
};

const PREVIEW_ORDER: PreviewBucket[] = ['not_invoiced', 'open', 'overdue', 'paid', 'other'];

export default function AdminBillingInvoicesPage() {
  const [invoices, setInvoices] = useState<MembershipInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'todos' | MembershipInvoiceStatus>('todos');
  const [periodFilter, setPeriodFilter] = useState('');
  const [dueFrom, setDueFrom] = useState('');
  const [dueTo, setDueTo] = useState('');
  const [search, setSearch] = useState('');
  const [searchApplied, setSearchApplied] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [previewPeriod, setPreviewPeriod] = useState(currentPeriod);
  const [preview, setPreview] = useState<BillingPreviewResult | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [payingId, setPayingId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [payReason, setPayReason] = useState('');
  const [payModalId, setPayModalId] = useState<string | null>(null);
  const [chargingId, setChargingId] = useState<string | null>(null);
  const [chargeResult, setChargeResult] = useState<InvoiceChargeResult | null>(null);
  const [runningCollections, setRunningCollections] = useState(false);
  const [notifyScope, setNotifyScope] = useState<BoletoNotifyScope>('overdue');
  const [upcomingDays, setUpcomingDays] = useState(7);
  const [notifyChannel, setNotifyChannel] = useState<'email' | 'whatsapp' | 'both'>('whatsapp');
  const [notifying, setNotifying] = useState<'email' | 'whatsapp' | 'both' | null>(null);
  const [timelineInvoiceId, setTimelineInvoiceId] = useState<string | null>(null);
  const [timeline, setTimeline] = useState<CollectionTimelineEntry[]>([]);
  const [loadingTimeline, setLoadingTimeline] = useState(false);

  const load = useCallback(async () => {
    if (!isApiConfiguredForClient()) {
      setError(API_NOT_CONFIGURED_MESSAGE);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await listInvoicesForAdmin({
        status: statusFilter === 'todos' ? undefined : statusFilter,
        billingPeriod: periodFilter.trim() || undefined,
        dueFrom: dueFrom.trim() || undefined,
        dueTo: dueTo.trim() || undefined,
        search: searchApplied || undefined,
      });
      setInvoices(data);
      const today = todayIso();
      const allowed = new Set(
        data.filter((invoice) => invoiceSelectable(invoice, notifyScope, upcomingDays, today)).map((invoice) => invoice.id),
      );
      setSelectedIds((current) => current.filter((id) => allowed.has(id)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar faturas.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, periodFilter, dueFrom, dueTo, searchApplied, notifyScope, upcomingDays]);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearchApplied(search.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadPreview = useCallback(async () => {
    if (!isApiConfiguredForClient()) return;
    setLoadingPreview(true);
    try {
      const data = await fetchBillingPreview(previewPeriod.trim() || currentPeriod());
      setPreview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar prévia.');
      setPreview(null);
    } finally {
      setLoadingPreview(false);
    }
  }, [previewPeriod]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    void loadPreview();
  }, [loadPreview]);

  const totals = useMemo(() => {
    const open = invoices.filter((i) => i.status === 'open' || i.status === 'overdue');
    const paid = invoices.filter((i) => i.status === 'paid');
    return {
      openCents: open.reduce((s, i) => s + i.amountCents, 0),
      paidCents: paid.reduce((s, i) => s + i.amountCents, 0),
    };
  }, [invoices]);

  const selectableIds = useMemo(() => {
    const today = todayIso();
    return invoices
      .filter((invoice) => invoiceSelectable(invoice, notifyScope, upcomingDays, today))
      .map((invoice) => invoice.id);
  }, [invoices, notifyScope, upcomingDays]);

  const allSelectableChecked = selectableIds.length > 0 && selectableIds.every((id) => selectedIds.includes(id));

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    try {
      const period = previewPeriod.trim() || periodFilter.trim() || currentPeriod();
      setPreviewPeriod(period);
      setPeriodFilter(period);
      const result = await generateInvoicesViaAdminApi(period);
      const msg =
        result.errors.length > 0
          ? `${result.created} fatura(s) criada(s). Avisos: ${result.errors.join('; ')}`
          : `${result.created} fatura(s) criada(s), ${result.skipped} ignorada(s).`;
      alert(msg);
      await load();
      await loadPreview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar faturas.');
    } finally {
      setGenerating(false);
    }
  };

  const handleCharge = async (invoiceId: string, method: 'pix' | 'boleto', provider: ChargeProvider) => {
    setChargingId(invoiceId);
    setError(null);
    try {
      const result = await createInvoiceChargeViaAdminApi(invoiceId, method, provider);
      setChargeResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao emitir cobrança.');
    } finally {
      setChargingId(null);
    }
  };

  const handleRunCollections = async () => {
    setRunningCollections(true);
    setError(null);
    try {
      const result = await runCollectionsJobViaAdminApi();
      alert(
        `Régua executada: ${result.sent} enviado(s), ${result.skipped} ignorado(s), ${result.failed} falha(s).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao executar régua.');
    } finally {
      setRunningCollections(false);
    }
  };

  const openTimeline = async (invoiceId: string) => {
    setTimelineInvoiceId(invoiceId);
    setLoadingTimeline(true);
    setTimeline([]);
    try {
      const entries = await getInvoiceCollectionsTimeline(invoiceId);
      setTimeline(entries);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar régua.');
      setTimelineInvoiceId(null);
    } finally {
      setLoadingTimeline(false);
    }
  };

  const noticePayload = () => ({
    scope: notifyScope,
    upcomingDays,
    dueFrom: dueFrom.trim() || undefined,
    dueTo: dueTo.trim() || undefined,
    billingPeriod: periodFilter.trim() || undefined,
    invoiceIds: selectedIds,
  });

  const handleNotify = async () => {
    if (selectedIds.length === 0) {
      setError('Selecione ao menos um título para enviar.');
      return;
    }
    setNotifying(notifyChannel);
    setError(null);
    try {
      const payload = noticePayload();
      let emailNote = '';
      if (notifyChannel === 'email' || notifyChannel === 'both') {
        const result = await sendOverdueEmailsViaAdminApi(payload);
        const extra = result.errors.length > 0 ? ` ${result.errors.join(' | ')}` : '';
        emailNote = `E-mail: ${result.sent} enviado(s), ${result.skipped} sem e-mail, ${result.failed} falha(s).${extra}`;
      }
      if (notifyChannel === 'whatsapp' || notifyChannel === 'both') {
        const result = await enqueueInvoiceWhatsAppViaAdminApi(payload);
        alert(
          `${emailNote ? `${emailNote} ` : ''}Fila WhatsApp criada para ${result.queued} associado(s), com os títulos agrupados num link. ${result.skipped} ficaram de fora (sem telefone ou opt-out). O envio segue em Comunicação → WhatsApp.`,
        );
        window.location.assign(`/admin/comunicacao/whatsapp/detalhe?id=${encodeURIComponent(result.broadcastId)}`);
        return;
      }
      alert(emailNote);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar as cobranças.');
    } finally {
      setNotifying(null);
    }
  };

  const handleVerify = async (invoiceId: string) => {
    setVerifyingId(invoiceId);
    try {
      const result = await verifyInvoicePaymentViaAdminApi(invoiceId);
      alert(result.message);
      if (result.paid || result.writtenOff) await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao verificar o pagamento.');
    } finally {
      setVerifyingId(null);
    }
  };

  const handleCancel = async (invoiceId: string) => {
    const ok = window.confirm(
      'Cancelar este título? O boleto é baixado no Sicoob e deixa de poder ser pago.',
    );
    if (!ok) return;
    setCancellingId(invoiceId);
    try {
      await cancelInvoiceViaAdminApi(invoiceId);
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao cancelar o título.');
    } finally {
      setCancellingId(null);
    }
  };

  const handleMarkPaid = async () => {
    if (!payModalId) return;
    setPayingId(payModalId);
    try {
      await markInvoicePaidViaAdminApi(payModalId, { reason: payReason });
      setPayModalId(null);
      setPayReason('');
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao quitar fatura.');
    } finally {
      setPayingId(null);
    }
  };

  return (
    <div className="p-6">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Faturas de mensalidade</h1>
          <p className="mt-1 text-sm text-cdl-gray-text">
            Gestão manual — em aberto: {formatCentsBRL(totals.openCents)} · pagas (filtro):{' '}
            {formatCentsBRL(totals.paidCents)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleGenerate}
            disabled={generating || !isApiConfiguredForClient()}
            className="btn-primary disabled:opacity-50"
          >
            {generating ? 'Gerando…' : 'Gerar faturas do mês'}
          </button>
          <button
            type="button"
            onClick={() => void handleRunCollections()}
            disabled={runningCollections || !isApiConfiguredForClient()}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-50"
          >
            {runningCollections ? 'Executando régua…' : 'Rodar régua de cobrança'}
          </button>
        </div>
      </div>

      <div className="mb-6 rounded-lg border border-gray-200 bg-white p-4">
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-gray-600" htmlFor="preview-period">
              Prévia da competência
            </label>
            <input
              id="preview-period"
              type="text"
              inputMode="numeric"
              placeholder="YYYY-MM"
              value={previewPeriod}
              onChange={(e) => setPreviewPeriod(e.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
          </div>
          <button
            type="button"
            onClick={() => void loadPreview()}
            disabled={loadingPreview || !isApiConfiguredForClient()}
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm hover:bg-gray-50 disabled:opacity-50"
          >
            {loadingPreview ? 'Atualizando…' : 'Atualizar prévia'}
          </button>
        </div>
        {preview ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {PREVIEW_ORDER.map((bucket) => (
              <div key={bucket} className="rounded-md bg-gray-50 px-3 py-2">
                <p className="text-xs text-gray-500">{PREVIEW_LABELS[bucket]}</p>
                <p className="text-lg font-semibold text-gray-900">{preview.counts[bucket]}</p>
                <p className="text-xs text-cdl-gray-text">
                  {formatCentsBRL(preview.totalsCents[bucket])}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-gray-500">
            {loadingPreview ? 'Carregando prévia…' : 'Sem dados de prévia.'}
          </p>
        )}
      </div>

      <div className="mb-6 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-4">
        <label className="text-sm text-gray-700">
          Títulos
          <select
            value={notifyScope}
            onChange={(e) => setNotifyScope(e.target.value as BoletoNotifyScope)}
            className="mt-1 block rounded-lg border border-gray-300 px-3 py-2 text-sm"
          >
            <option value="overdue">Vencidos</option>
            <option value="upcoming">A vencer</option>
            <option value="both">Vencidos e a vencer</option>
            <option value="open">Todos em aberto</option>
          </select>
        </label>
        {notifyScope !== 'overdue' && notifyScope !== 'open' && (
          <label className="text-sm text-gray-700">
            Dias à frente
            <input
              type="number"
              min={1}
              max={90}
              value={upcomingDays}
              onChange={(e) => setUpcomingDays(Number(e.target.value) || 7)}
              className="mt-1 block w-24 rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
          </label>
        )}
        <fieldset className="text-sm text-gray-700">
          <legend className="mb-1">Canal</legend>
          <div className="flex flex-wrap gap-3 rounded-lg border border-gray-300 px-3 py-2">
            <label className="flex items-center gap-1">
              <input
                type="radio"
                name="notify-channel"
                checked={notifyChannel === 'whatsapp'}
                onChange={() => setNotifyChannel('whatsapp')}
              />
              WhatsApp
            </label>
            <label className="flex items-center gap-1">
              <input
                type="radio"
                name="notify-channel"
                checked={notifyChannel === 'email'}
                onChange={() => setNotifyChannel('email')}
              />
              E-mail
            </label>
            <label className="flex items-center gap-1">
              <input
                type="radio"
                name="notify-channel"
                checked={notifyChannel === 'both'}
                onChange={() => setNotifyChannel('both')}
              />
              Ambos
            </label>
          </div>
        </fieldset>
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
                : `Enviar ${selectedIds.length} selecionado(s)`}
        </button>
        <p className="max-w-md text-xs text-gray-500">
          Filtre o período, marque todos do filtro ou só alguns títulos. E-mail e fila de WhatsApp
          mandam o link de cobrança, um associado por mensagem.
        </p>
      </div>

      <div className="mb-6 flex flex-wrap items-end gap-3">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
        >
          <option value="todos">Todos os status</option>
          <option value="open">Em aberto</option>
          <option value="overdue">Vencidas</option>
          <option value="paid">Pagas</option>
          <option value="cancelled">Canceladas</option>
        </select>
        <label className="text-sm text-gray-700">
          Competência
          <input
            type="month"
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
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
        <button type="button" onClick={load} className="rounded-lg border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50">
          Atualizar
        </button>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      )}

      {loading ? (
        <p className="text-cdl-gray-text">Carregando faturas…</p>
      ) : invoices.length === 0 ? (
        <p className="text-cdl-gray-text">Nenhuma fatura encontrada.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b bg-gray-50 text-xs uppercase text-gray-500">
              <tr>
                <th className="px-4 py-3">
                  <input
                    type="checkbox"
                    checked={allSelectableChecked}
                    disabled={selectableIds.length === 0}
                    onChange={(e) => setSelectedIds(e.target.checked ? selectableIds : [])}
                    aria-label="Selecionar todos do filtro"
                    title="Selecionar todos do filtro"
                  />
                </th>
                <th className="px-4 py-3">Competência</th>
                <th className="px-4 py-3">Associado</th>
                <th className="px-4 py-3">Vencimento</th>
                <th className="px-4 py-3">Valor</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {invoices.map((inv) => {
                const selectable = selectableIds.includes(inv.id);
                return (
                <tr key={inv.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(inv.id)}
                      disabled={!selectable}
                      onChange={(e) =>
                        setSelectedIds((current) =>
                          e.target.checked ? [...current, inv.id] : current.filter((id) => id !== inv.id),
                        )
                      }
                      aria-label={`Selecionar título de ${inv.associateName || inv.associateId}`}
                    />
                  </td>
                  <td className="px-4 py-3 font-medium">
                    {competenceLabel(inv.billingPeriod, inv.dueDate)}
                    {inv.billingPeriod.startsWith('sicoob-') && (
                      <span className="mt-1 block text-xs font-normal text-gray-500">
                        Boleto {inv.billingPeriod.slice('sicoob-'.length)}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <Link
                      href={`/admin/associados/financeiro?id=${encodeURIComponent(inv.associateId)}`}
                      className="text-cdl-blue hover:underline"
                    >
                      {inv.associateName || inv.associateId}
                    </Link>
                    {inv.associateCnpj && (
                      <span className="mt-1 block text-xs text-gray-500">{inv.associateCnpj}</span>
                    )}
                    <button
                      type="button"
                      className="mt-1 block text-xs font-medium text-emerald-700 hover:underline"
                      onClick={() => {
                        void getAssociateCobrancasLink(inv.associateId)
                          .then((url) => window.open(url, '_blank', 'noopener,noreferrer'))
                          .catch((err: unknown) => alert(err instanceof Error ? err.message : 'Falha ao abrir cobranças.'));
                      }}
                    >
                      Abrir títulos
                    </button>
                  </td>
                  <td className="px-4 py-3">{inv.dueDate}</td>
                  <td className="px-4 py-3">{formatCentsBRL(inv.amountCents)}</td>
                  <td className="px-4 py-3">
                    <span
                      className={
                        inv.status === 'paid'
                          ? 'text-green-700'
                          : inv.status === 'overdue'
                            ? 'text-red-700'
                            : 'text-gray-700'
                      }
                    >
                      {INVOICE_STATUS_LABEL[inv.status] ?? inv.status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-2">
                      <InvoiceBoletoButtons
                        invoiceId={inv.id}
                        canSend={inv.status === 'open' || inv.status === 'overdue'}
                      />
                      <button
                        type="button"
                        onClick={() => void openTimeline(inv.id)}
                        className="text-sm font-medium text-gray-600 hover:underline"
                      >
                        Régua
                      </button>
                      {(inv.status === 'open' || inv.status === 'overdue') && (
                        <>
                          <span className="text-xs font-semibold uppercase text-cdl-gray-text">Sicoob:</span>
                          <button
                            type="button"
                            disabled={chargingId === inv.id}
                            onClick={() => handleCharge(inv.id, 'pix', 'sicoob')}
                            className="text-sm font-medium text-emerald-700 hover:underline disabled:opacity-50"
                          >
                            Pix
                          </button>
                          <button
                            type="button"
                            disabled={chargingId === inv.id}
                            onClick={() => handleCharge(inv.id, 'boleto', 'sicoob')}
                            className="text-sm font-medium text-emerald-700 hover:underline disabled:opacity-50"
                          >
                            Boleto
                          </button>
                          <span className="text-xs font-semibold uppercase text-cdl-gray-text">Asaas:</span>
                          <button
                            type="button"
                            disabled={chargingId === inv.id}
                            onClick={() => handleCharge(inv.id, 'pix', 'asaas')}
                            className="text-sm font-medium text-gray-500 hover:underline disabled:opacity-50"
                          >
                            Pix
                          </button>
                          <button
                            type="button"
                            disabled={chargingId === inv.id}
                            onClick={() => handleCharge(inv.id, 'boleto', 'asaas')}
                            className="text-sm font-medium text-gray-500 hover:underline disabled:opacity-50"
                          >
                            Boleto
                          </button>
                          <button
                            type="button"
                            onClick={() => setPayModalId(inv.id)}
                            className="text-sm font-medium text-cdl-blue hover:underline"
                          >
                            Marcar pago
                          </button>
                          <button
                            type="button"
                            disabled={verifyingId === inv.id}
                            onClick={() => void handleVerify(inv.id)}
                            className="text-sm font-medium text-cdl-blue hover:underline disabled:opacity-50"
                          >
                            {verifyingId === inv.id ? 'Verificando…' : 'Verificar'}
                          </button>
                          <button
                            type="button"
                            disabled={cancellingId === inv.id}
                            onClick={() => void handleCancel(inv.id)}
                            className="text-sm font-medium text-red-700 hover:underline disabled:opacity-50"
                          >
                            {cancellingId === inv.id ? 'Cancelando…' : 'Cancelar'}
                          </button>
                        </>
                      )}
                    </div>
                    {inv.status === 'paid' && inv.paidAt && (
                      <span className="text-xs text-gray-500">Pago em {inv.paidAt}</span>
                    )}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {chargeResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-lg">
            <h2 className="text-lg font-bold text-gray-900">
              Cobrança {chargeResult.provider === 'sicoob' ? 'Sicoob' : 'Asaas'}
            </h2>
            <p className="mt-2 text-sm text-cdl-gray-text">
              {chargeResult.method === 'pix' ? 'Pix' : 'Boleto'} · {formatCentsBRL(chargeResult.amountCents)}
            </p>
            {chargeResult.invoiceUrl && (
              <a
                href={chargeResult.invoiceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-block text-sm text-cdl-blue hover:underline"
              >
                Abrir fatura no Asaas
              </a>
            )}
            {chargeResult.boletoPdfUrl && (
              <button
                type="button"
                onClick={() => openPdf(chargeResult.boletoPdfUrl ?? '', 'boleto.pdf')}
                className="mt-3 inline-block text-sm text-cdl-blue hover:underline"
              >
                Abrir boleto (PDF)
              </button>
            )}
            {chargeResult.pix?.payload && (
              <div className="mt-4">
                {chargeResult.pix.encodedImage && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`data:image/png;base64,${chargeResult.pix.encodedImage}`}
                    alt="QR Code Pix"
                    className="mx-auto h-48 w-48"
                  />
                )}
                <textarea
                  readOnly
                  value={chargeResult.pix.payload}
                  rows={4}
                  className="mt-3 w-full rounded-lg border border-gray-300 p-2 text-xs"
                />
              </div>
            )}
            {chargeResult.pixCopyPaste && (
              <textarea
                readOnly
                value={chargeResult.pixCopyPaste}
                rows={4}
                className="mt-4 w-full rounded-lg border border-gray-300 p-2 text-xs"
              />
            )}
            {chargeResult.boleto?.identificationField && (
              <textarea
                readOnly
                value={chargeResult.boleto.identificationField}
                rows={3}
                className="mt-4 w-full rounded-lg border border-gray-300 p-2 text-xs"
              />
            )}
            {chargeResult.boletoLinhaDigitavel && (
              <textarea
                readOnly
                value={chargeResult.boletoLinhaDigitavel}
                rows={3}
                className="mt-4 w-full rounded-lg border border-gray-300 p-2 text-xs"
              />
            )}
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setChargeResult(null)}
                className="btn-primary"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {timelineInvoiceId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-lg">
            <h2 className="text-lg font-bold text-gray-900">Régua de cobrança</h2>
            {loadingTimeline ? (
              <p className="mt-4 text-sm text-gray-500">Carregando…</p>
            ) : timeline.length === 0 ? (
              <p className="mt-4 text-sm text-gray-500">Nenhum envio registrado para esta fatura.</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {timeline.map((entry) => (
                  <li key={entry.id} className="rounded-lg border border-gray-200 p-3 text-sm">
                    <div className="flex justify-between font-medium">
                      <span>{entry.milestoneCode}</span>
                      <span className="capitalize">{entry.status}</span>
                    </div>
                    <p className="mt-1 text-gray-600">
                      {entry.channel} · agendado {entry.scheduledFor}
                      {entry.sentAt ? ` · enviado ${entry.sentAt}` : ''}
                    </p>
                    {entry.skipReason && (
                      <p className="mt-1 text-xs text-amber-700">Motivo: {entry.skipReason}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setTimelineInvoiceId(null);
                  setTimeline([]);
                }}
                className="btn-primary"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {payModalId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-lg">
            <h2 className="text-lg font-bold text-gray-900">Baixa manual</h2>
            <p className="mt-2 text-sm text-cdl-gray-text">
              A quitação será registrada em auditoria com seu usuário admin. O boleto ou Pix em aberto também será baixado no banco, para não poder ser pago de novo.
            </p>
            <label className="mt-4 block text-sm font-medium text-gray-700">
              Motivo (opcional)
              <textarea
                value={payReason}
                onChange={(e) => setPayReason(e.target.value)}
                rows={3}
                className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </label>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPayModalId(null);
                  setPayReason('');
                }}
                className="rounded-lg border border-gray-300 px-4 py-2 text-sm"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleMarkPaid}
                disabled={payingId === payModalId}
                className="btn-primary disabled:opacity-50"
              >
                {payingId === payModalId ? 'Salvando…' : 'Confirmar pagamento'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
