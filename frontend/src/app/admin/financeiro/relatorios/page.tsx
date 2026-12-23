'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { getFinanceReportApi, type FinanceReport } from '@/lib/finance-admin-api';

function money(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function monthStart(): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  return `${today.slice(0, 8)}01`;
}

function todayInput(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

export default function RelatoriosFinanceirosPage() {
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(todayInput());
  const [report, setReport] = useState<FinanceReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function reload(nextFrom = from, nextTo = to) {
    setReport(await getFinanceReportApi(nextFrom, nextTo));
  }

  useEffect(() => {
    void reload().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'Erro ao carregar relatórios.');
    });
  }, []);

  return (
    <div className="p-6">
      <Link href="/admin/financeiro" className="text-sm text-cdl-blue hover:underline">← Financeiro</Link>
      <h1 className="mt-3 text-2xl font-bold text-gray-900">Relatórios financeiros</h1>
      <p className="mt-1 text-sm text-gray-600">Resultado por competência, fluxo de caixa pela data de pagamento e títulos vencidos.</p>

      <form
        className="mt-6 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void reload().catch((err: unknown) => {
            setError(err instanceof Error ? err.message : 'Erro ao carregar relatórios.');
          });
        }}
      >
        <label className="text-sm">De<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 block rounded-lg border px-3 py-2" /></label>
        <label className="text-sm">Até<input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 block rounded-lg border px-3 py-2" /></label>
        <button type="submit" className="rounded-lg bg-cdl-blue px-4 py-2 text-sm text-white">Atualizar</button>
      </form>

      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

      {report && (
        <>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <article className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase text-gray-500">Receitas por competência</p>
              <p className="mt-1 text-lg font-semibold text-green-700">{money(report.competenceIncomeCents)}</p>
            </article>
            <article className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase text-gray-500">Despesas por competência</p>
              <p className="mt-1 text-lg font-semibold text-red-700">{money(report.competenceExpenseCents)}</p>
            </article>
            <article className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase text-gray-500">Resultado por competência</p>
              <p className="mt-1 text-lg font-semibold">{money(report.competenceResultCents)}</p>
            </article>
            <article className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase text-gray-500">Entradas no caixa</p>
              <p className="mt-1 text-lg font-semibold text-green-700">{money(report.cashInCents)}</p>
            </article>
            <article className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase text-gray-500">Saídas no caixa</p>
              <p className="mt-1 text-lg font-semibold text-red-700">{money(report.cashOutCents)}</p>
            </article>
            <article className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase text-gray-500">Saldo em aberto</p>
              <p className="mt-1 text-lg font-semibold">{money(report.openCents)}</p>
              <p className="text-xs text-gray-500">{report.openCount} títulos · {report.overdueCount} vencidos ({money(report.overdueCents)})</p>
            </article>
          </div>

          <div className="mt-6 overflow-x-auto rounded-xl border bg-white">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-4 py-2">Vencidos</th>
                  <th className="px-4 py-2">Vencimento</th>
                  <th className="px-4 py-2">Saldo</th>
                </tr>
              </thead>
              <tbody>
                {report.overdue.length === 0 ? (
                  <tr><td className="px-4 py-4 text-gray-500" colSpan={3}>Nenhum título vencido.</td></tr>
                ) : report.overdue.map((item) => (
                  <tr key={item.id} className="border-t">
                    <td className="px-4 py-2">{item.code} · {item.description}</td>
                    <td className="px-4 py-2">{item.dueDate ?? '—'}</td>
                    <td className="px-4 py-2">{money(item.remainingAmountCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
