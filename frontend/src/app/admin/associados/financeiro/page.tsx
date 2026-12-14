'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  createMembershipViaAdminApi,
  getAssociateFinanceiro,
  markInvoicePaidViaAdminApi,
  type Membership,
  type MembershipInvoice,
} from '@/lib/billing-admin-api';
import { getPlanos, type Plano } from '@/lib/firestore-planos';
import { formatCentsBRL, INVOICE_STATUS_LABEL, MEMBERSHIP_STATUS_LABEL } from '@/lib/money-utils';
import { isApiConfiguredForClient, API_NOT_CONFIGURED_MESSAGE } from '@/lib/api-base';

function FinanceiroContent() {
  const searchParams = useSearchParams();
  const associateId = searchParams.get('id')?.trim() ?? '';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [associadoLabel, setAssociadoLabel] = useState('');
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [invoices, setInvoices] = useState<MembershipInvoice[]>([]);
  const [planos, setPlanos] = useState<Plano[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [creatingMembership, setCreatingMembership] = useState(false);
  const [payingId, setPayingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!associateId) {
      setError('Informe o associado (?id=...).');
      setLoading(false);
      return;
    }
    if (!isApiConfiguredForClient()) {
      setError(API_NOT_CONFIGURED_MESSAGE);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [fin, planosData] = await Promise.all([getAssociateFinanceiro(associateId), getPlanos()]);
      const a = fin.associado as { empresa?: string; nome?: string };
      setAssociadoLabel(a.empresa || a.nome || associateId);
      setMemberships(fin.memberships);
      setInvoices(fin.invoices);
      setPlanos(planosData.filter((p) => p.ativo));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar financeiro.');
    } finally {
      setLoading(false);
    }
  }, [associateId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreateMembership = async () => {
    if (!selectedPlanId) {
      alert('Selecione um plano.');
      return;
    }
    const plan = planos.find((p) => p.id === selectedPlanId);
    setCreatingMembership(true);
    try {
      await createMembershipViaAdminApi({
        associateId,
        planId: selectedPlanId,
        amountCents: plan?.amountCents,
      });
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao vincular plano.');
    } finally {
      setCreatingMembership(false);
    }
  };

  const handleMarkPaid = async (invoiceId: string) => {
    const reason = window.prompt('Motivo da baixa manual (opcional):') ?? '';
    setPayingId(invoiceId);
    try {
      await markInvoicePaidViaAdminApi(invoiceId, { reason });
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao quitar fatura.');
    } finally {
      setPayingId(null);
    }
  };

  if (!associateId) {
    return (
      <div className="p-6">
        <p className="text-cdl-gray-text">ID do associado não informado.</p>
        <Link href="/admin/associados" className="mt-4 inline-block text-cdl-blue hover:underline">
          Voltar à lista
        </Link>
      </div>
    );
  }

  return (
    <div className="p-6">
      <Link href="/admin/associados" className="text-sm text-cdl-blue hover:underline">
        ← Associados
      </Link>
      <Link
        href={`/admin/associados/editar?id=${encodeURIComponent(associateId)}`}
        className="ml-4 text-sm text-cdl-blue hover:underline"
      >
        Editar cadastro
      </Link>

      <h1 className="mt-4 text-2xl font-bold text-gray-900">Financeiro — {associadoLabel}</h1>
      <p className="mt-1 text-sm text-cdl-gray-text">Mensalidades e faturas do associado.</p>

      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      )}

      {loading ? (
        <p className="mt-8 text-cdl-gray-text">Carregando…</p>
      ) : (
        <>
          <section className="mt-8">
            <h2 className="text-lg font-semibold text-gray-900">Vínculo com plano</h2>
            {memberships.length === 0 ? (
              <div className="mt-4 rounded-xl border border-gray-200 bg-white p-4">
                <p className="text-sm text-cdl-gray-text">Nenhuma mensalidade ativa.</p>
                <div className="mt-4 flex flex-wrap items-end gap-3">
                  <label className="text-sm">
                    Plano
                    <select
                      value={selectedPlanId}
                      onChange={(e) => setSelectedPlanId(e.target.value)}
                      className="ml-2 rounded-lg border border-gray-300 px-3 py-2"
                    >
                      <option value="">Selecione…</option>
                      {planos.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nome} — {p.preco}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={handleCreateMembership}
                    disabled={creatingMembership}
                    className="btn-primary disabled:opacity-50"
                  >
                    {creatingMembership ? 'Vinculando…' : 'Ativar mensalidade'}
                  </button>
                </div>
              </div>
            ) : (
              <ul className="mt-4 space-y-2">
                {memberships.map((m) => (
                  <li key={m.id} className="rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm">
                    <span className="font-medium">{m.planName || m.planId}</span>
                    {' · '}
                    {MEMBERSHIP_STATUS_LABEL[m.status] ?? m.status}
                    {m.amountCents != null && m.amountCents > 0 && (
                      <> · {formatCentsBRL(m.amountCents)}</>
                    )}
                    {m.startedAt && <> · desde {m.startedAt}</>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="mt-10">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-gray-900">Faturas</h2>
              <Link href="/admin/billing/invoices" className="text-sm text-cdl-blue hover:underline">
                Ver todas
              </Link>
            </div>
            {invoices.length === 0 ? (
              <p className="mt-4 text-sm text-cdl-gray-text">Nenhuma fatura registrada.</p>
            ) : (
              <div className="mt-4 overflow-x-auto rounded-xl border border-gray-200 bg-white">
                <table className="min-w-full text-left text-sm">
                  <thead className="border-b bg-gray-50 text-xs uppercase text-gray-500">
                    <tr>
                      <th className="px-4 py-3">Competência</th>
                      <th className="px-4 py-3">Vencimento</th>
                      <th className="px-4 py-3">Valor</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3" />
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="px-4 py-3">{inv.billingPeriod}</td>
                        <td className="px-4 py-3">{inv.dueDate}</td>
                        <td className="px-4 py-3">{formatCentsBRL(inv.amountCents)}</td>
                        <td className="px-4 py-3">{INVOICE_STATUS_LABEL[inv.status] ?? inv.status}</td>
                        <td className="px-4 py-3">
                          {(inv.status === 'open' || inv.status === 'overdue') && (
                            <button
                              type="button"
                              disabled={payingId === inv.id}
                              onClick={() => handleMarkPaid(inv.id)}
                              className="text-cdl-blue hover:underline disabled:opacity-50"
                            >
                              Marcar pago
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

export default function AssociadoFinanceiroPage() {
  return (
    <Suspense fallback={<div className="p-6 text-cdl-gray-text">Carregando…</div>}>
      <FinanceiroContent />
    </Suspense>
  );
}
