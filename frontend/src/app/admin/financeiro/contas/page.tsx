'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  createFinanceAccountApi,
  listFinanceAccountsApi,
  type FinanceAccount,
} from '@/lib/finance-admin-api';

function money(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

const KIND_LABEL: Record<FinanceAccount['kind'], string> = {
  bank: 'Banco',
  cash: 'Caixa físico',
  wallet: 'Carteira digital',
};

export default function FinanceiroContasPage() {
  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<FinanceAccount['kind']>('bank');
  const [institution, setInstitution] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function reload() {
    setAccounts(await listFinanceAccountsApi());
  }

  useEffect(() => {
    void reload().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'Erro ao carregar contas.');
    });
  }, []);

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await createFinanceAccountApi({ name, kind, institution });
      setName('');
      setInstitution('');
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cadastrar conta.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="p-6">
      <Link href="/admin/financeiro" className="text-sm text-cdl-blue hover:underline">← Financeiro</Link>
      <h1 className="mt-3 text-2xl font-bold text-gray-900">Contas financeiras</h1>
      <p className="mt-1 text-sm text-gray-600">Banco, caixa físico e carteira digital, com saldo pelas baixas registradas.</p>

      <form onSubmit={(event) => void handleCreate(event)} className="mt-6 grid gap-3 rounded-xl border bg-white p-4 sm:grid-cols-4">
        <input required value={name} onChange={(e) => setName(e.target.value)} className="rounded-lg border px-3 py-2 text-sm" placeholder="Nome da conta" />
        <select value={kind} onChange={(e) => setKind(e.target.value as FinanceAccount['kind'])} className="rounded-lg border px-3 py-2 text-sm">
          <option value="bank">Banco</option>
          <option value="cash">Caixa físico</option>
          <option value="wallet">Carteira digital</option>
        </select>
        <input value={institution} onChange={(e) => setInstitution(e.target.value)} className="rounded-lg border px-3 py-2 text-sm" placeholder="Instituição" />
        <button type="submit" disabled={saving} className="rounded-lg bg-cdl-blue px-4 py-2 text-sm text-white disabled:opacity-50">
          {saving ? 'Salvando…' : 'Cadastrar conta'}
        </button>
      </form>

      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

      <div className="mt-6 overflow-x-auto rounded-xl border bg-white">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
            <tr>
              <th className="px-4 py-2">Conta</th>
              <th className="px-4 py-2">Tipo</th>
              <th className="px-4 py-2">Instituição</th>
              <th className="px-4 py-2">Saldo</th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((account) => (
              <tr key={account.id} className="border-t">
                <td className="px-4 py-2">{account.name}</td>
                <td className="px-4 py-2">{KIND_LABEL[account.kind]}</td>
                <td className="px-4 py-2">{account.institution || '—'}</td>
                <td className="px-4 py-2">{money(account.balanceCents ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
