'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import TransactionDetailModal from '@/components/admin/finance/TransactionDetailModal';
import { listFinanceTransactionsApi, type FinanceTransaction } from '@/lib/finance-admin-api';

function money(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export default function ContasAReceberPage() {
  const [items, setItems] = useState<FinanceTransaction[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    setItems(await listFinanceTransactionsApi({ type: 'income', openOnly: true }));
  }

  useEffect(() => {
    void reload().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'Erro ao carregar contas a receber.');
    });
  }, []);

  const total = items.reduce((sum, item) => sum + item.remainingAmountCents, 0);

  return (
    <div className="p-6">
      <Link href="/admin/financeiro" className="text-sm text-cdl-blue hover:underline">← Financeiro</Link>
      <h1 className="mt-3 text-2xl font-bold text-gray-900">Contas a receber</h1>
      <p className="mt-1 text-sm text-gray-600">
        Receitas avulsas em aberto. As mensalidades continuam em{' '}
        <Link href="/admin/billing/invoices" className="text-cdl-blue hover:underline">Mensalidades</Link>.
      </p>
      <p className="mt-4 text-sm font-medium text-gray-900">Em aberto: {money(total)}</p>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      <div className="mt-4 overflow-x-auto rounded-xl border bg-white">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
            <tr>
              <th className="px-4 py-2">Código</th>
              <th className="px-4 py-2">Descrição</th>
              <th className="px-4 py-2">Vencimento</th>
              <th className="px-4 py-2">Saldo</th>
              <th className="px-4 py-2">Status</th>
              <th className="px-4 py-2">Ações</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr><td className="px-4 py-4 text-gray-500" colSpan={6}>Nenhuma receita avulsa em aberto.</td></tr>
            ) : items.map((item) => (
              <tr key={item.id} className="border-t">
                <td className="px-4 py-2">{item.code}</td>
                <td className="px-4 py-2">{item.description}</td>
                <td className="px-4 py-2">{item.dueDate ?? '—'}</td>
                <td className="px-4 py-2">{money(item.remainingAmountCents)}</td>
                <td className="px-4 py-2">{item.displayStatus === 'overdue' ? 'Vencido' : item.displayStatus === 'partial' ? 'Parcial' : 'Pendente'}</td>
                <td className="px-4 py-2">
                  <button type="button" className="text-cdl-blue hover:underline" onClick={() => setSelectedId(item.id)}>Abrir</button>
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
