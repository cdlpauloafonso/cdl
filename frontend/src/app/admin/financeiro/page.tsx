'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { getCashSummaryViaAdminApi, type CashSummary } from '@/lib/finance-admin-api';
import { formatCentsBRL } from '@/lib/money-utils';
import { isApiConfiguredForClient } from '@/lib/api-base';

const shortcuts = [
  {
    href: '/admin/financeiro/conciliacao',
    title: 'Conciliação bancária',
    description: 'Importar extrato OFX/CSV e conferir pagamentos de mensalidades.',
    ready: true,
  },
  {
    href: '/admin/billing/invoices',
    title: 'Mensalidades (a receber)',
    description: 'Faturas de associados — emissão, cobrança e baixa.',
    ready: true,
  },
  {
    href: '/admin/financeiro/caixa',
    title: 'Livro caixa',
    description: 'Entradas e saídas do caixa.',
    ready: true,
  },
  {
    href: '/admin/financeiro/a-pagar',
    title: 'Contas a pagar',
    description: 'Fornecedores e despesas.',
    ready: true,
  },
  {
    href: '/admin/financeiro/a-receber',
    title: 'Contas a receber',
    description: 'Receitas avulsas em aberto. Mensalidades ficam no Billing.',
    ready: true,
  },
  {
    href: '/admin/financeiro/contas',
    title: 'Contas bancárias',
    description: 'Cadastro de contas e saldos.',
    ready: true,
  },
  {
    href: '/admin/financeiro/relatorios',
    title: 'Relatórios',
    description: 'Fluxo de caixa e aging de recebíveis.',
    ready: true,
  },
];

export default function FinanceiroDashboardPage() {
  const [summary, setSummary] = useState<CashSummary | null>(null);

  useEffect(() => {
    if (!isApiConfiguredForClient()) return;
    getCashSummaryViaAdminApi()
      .then(setSummary)
      .catch(() => setSummary(null));
  }, []);

  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold text-gray-900">Financeiro</h1>
      <p className="mt-1 text-sm text-cdl-gray-text">
        Tesouraria, conciliação, contas a pagar/receber e caixa da instituição.
      </p>

      {summary && (
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-gray-200 bg-white p-4">
            <p className="text-xs font-medium uppercase text-gray-500">Entradas</p>
            <p className="mt-1 text-lg font-bold text-green-700">{formatCentsBRL(summary.entradasCents)}</p>
          </div>
          <div className="rounded-xl border border-gray-200 bg-white p-4">
            <p className="text-xs font-medium uppercase text-gray-500">Saídas</p>
            <p className="mt-1 text-lg font-bold text-red-700">{formatCentsBRL(summary.saidasCents)}</p>
          </div>
          <div className="rounded-xl border border-gray-200 bg-white p-4">
            <p className="text-xs font-medium uppercase text-gray-500">Saldo (caixa)</p>
            <p className="mt-1 text-lg font-bold text-gray-900">{formatCentsBRL(summary.saldoCents)}</p>
          </div>
        </div>
      )}

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {shortcuts.map((item) => (
          <Link
            key={item.href}
            href={item.ready ? item.href : '#'}
            className={`rounded-xl border p-5 transition-shadow ${
              item.ready
                ? 'border-gray-200 bg-white hover:border-cdl-blue hover:shadow-sm'
                : 'cursor-not-allowed border-dashed border-gray-200 bg-gray-50 opacity-70'
            }`}
            onClick={(e) => {
              if (!item.ready) e.preventDefault();
            }}
          >
            <h2 className="font-semibold text-gray-900">{item.title}</h2>
            <p className="mt-2 text-sm text-gray-600">{item.description}</p>
            {!item.ready && (
              <span className="mt-3 inline-block text-xs font-medium text-amber-700">Em breve</span>
            )}
          </Link>
        ))}
      </div>
    </div>
  );
}
