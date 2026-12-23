'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import TransactionDetailModal from '@/components/admin/finance/TransactionDetailModal';
import { listFinanceTransactionsApi, type FinanceTransaction } from '@/lib/finance-admin-api';
import { listInvoicesForAdmin, type MembershipInvoice } from '@/lib/billing-admin-api';

function money(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

export default function ContasAReceberPage() {
  const [items, setItems] = useState<FinanceTransaction[]>([]);
  const [invoices, setInvoices] = useState<MembershipInvoice[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    const [transactions, openInvoices, overdueInvoices] = await Promise.all([
      listFinanceTransactionsApi({ type: 'income', openOnly: true }),
      listInvoicesForAdmin({ status: 'open' }),
      listInvoicesForAdmin({ status: 'overdue' }),
    ]);
    setItems(transactions);
    setInvoices([...overdueInvoices, ...openInvoices]);
  }

  useEffect(() => {
    void reload().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'Erro ao carregar contas a receber.');
    });
  }, []);

  const today = todayIso();
  const transactionTotal = items.reduce((sum, item) => sum + item.remainingAmountCents, 0);
  const invoiceTotal = invoices.reduce((sum, invoice) => sum + invoice.amountCents, 0);
  const rows = useMemo(() => {
    const transactionRows = items.map((item) => ({
      key: `tx-${item.id}`,
      origin: 'Receita avulsa',
      code: item.code,
      description: item.description,
      dueDate: item.dueDate ?? '—',
      amountCents: item.remainingAmountCents,
      status: item.displayStatus === 'overdue' ? 'Vencido' : item.displayStatus === 'partial' ? 'Parcial' : 'Pendente',
      transactionId: item.id,
    }));
    const invoiceRows = invoices.map((invoice) => ({
      key: `inv-${invoice.id}`,
      origin: 'Mensalidade',
      code: invoice.billingPeriod,
      description: invoice.associateName?.trim() || invoice.description || 'Associado sem nome',
      dueDate: invoice.dueDate,
      amountCents: invoice.amountCents,
      status: invoice.status === 'overdue' || invoice.dueDate < today ? 'Vencido' : 'Em aberto',
      transactionId: null as string | null,
    }));
    return [...invoiceRows, ...transactionRows].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [items, invoices, today]);

  return (
    <div className="p-6">
      <Link href="/admin/financeiro" className="text-sm text-cdl-blue hover:underline">← Financeiro</Link>
      <h1 className="mt-3 text-2xl font-bold text-gray-900">Contas a receber</h1>
      <p className="mt-1 text-sm text-gray-600">
        Mensalidades em aberto e receitas avulsas. A baixa da mensalidade continua em{' '}
        <Link href="/admin/billing/invoices" className="text-cdl-blue hover:underline">Mensalidades</Link>.
      </p>
      <div className="mt-4 flex flex-wrap gap-4 text-sm font-medium text-gray-900">
        <p>Em aberto: {money(transactionTotal + invoiceTotal)}</p>
        <p>Mensalidades: {money(invoiceTotal)}</p>
        <p>Receitas avulsas: {money(transactionTotal)}</p>
      </div>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      <div className="mt-4 overflow-x-auto rounded-xl border bg-white">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
            <tr>
              <th className="px-4 py-2">Origem</th>
              <th className="px-4 py-2">Código</th>
              <th className="px-4 py-2">Descrição</th>
              <th className="px-4 py-2">Vencimento</th>
              <th className="px-4 py-2">Saldo</th>
              <th className="px-4 py-2">Status</th>
              <th className="px-4 py-2">Ações</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td className="px-4 py-4 text-gray-500" colSpan={7}>Nenhuma conta a receber em aberto.</td></tr>
            ) : rows.map((row) => (
              <tr key={row.key} className="border-t">
                <td className="px-4 py-2">{row.origin}</td>
                <td className="px-4 py-2">{row.code}</td>
                <td className="px-4 py-2">{row.description}</td>
                <td className="px-4 py-2">{row.dueDate}</td>
                <td className="px-4 py-2">{money(row.amountCents)}</td>
                <td className="px-4 py-2">{row.status}</td>
                <td className="px-4 py-2">
                  {row.transactionId ? (
                    <button type="button" className="text-cdl-blue hover:underline" onClick={() => setSelectedId(row.transactionId)}>Abrir</button>
                  ) : (
                    <Link href="/admin/billing/invoices" className="text-cdl-blue hover:underline">Ver fatura</Link>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <TransactionDetailModal
        transactionId={selectedId}
        onClose={() => setSelectedId(null)}
        onChanged={() => void reload()}
      />
    </div>
  );
}
