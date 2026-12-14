'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  listBroadcasts,
  deleteBroadcast,
  type WhatsAppBroadcast,
  type BroadcastStatus,
} from '@/lib/whatsapp-broadcast-admin-api';

const STATUS_LABEL: Record<BroadcastStatus, string> = {
  draft: 'Rascunho',
  sending: 'Enviando',
  paused: 'Pausada',
  completed: 'Concluída',
  cancelled: 'Cancelada',
};

const STATUS_CLASS: Record<BroadcastStatus, string> = {
  draft: 'bg-gray-100 text-gray-700',
  sending: 'bg-emerald-100 text-emerald-800',
  paused: 'bg-amber-100 text-amber-900',
  completed: 'bg-blue-100 text-blue-800',
  cancelled: 'bg-red-100 text-red-800',
};

export default function WhatsAppBroadcastsPage() {
  const [list, setList] = useState<WhatsAppBroadcast[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    try {
      setList(await listBroadcasts());
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar campanhas.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function remove(id: string) {
    if (!confirm('Excluir este rascunho de campanha?')) return;
    try {
      await deleteBroadcast(id);
      setList((prev) => prev.filter((b) => b.id !== id));
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao excluir.');
    }
  }

  return (
    <div className="w-full max-w-full overflow-x-hidden">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Campanhas WhatsApp</h1>
          <p className="mt-1 text-sm text-cdl-gray-text">
            Disparo em massa via ComunicaChat — comunicados, avisos e informativos para
            associados. Separado da régua automática de cobrança.
          </p>
        </div>
        <Link href="/admin/comunicacao/whatsapp/nova" className="btn-primary w-full sm:w-auto">
          Nova campanha
        </Link>
      </div>

      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="mt-6 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        {loading ? (
          <p className="p-5 text-sm text-cdl-gray-text">Carregando...</p>
        ) : list.length === 0 ? (
          <p className="p-5 text-sm text-cdl-gray-text">Nenhuma campanha criada ainda.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-4 py-3">Nome</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Destinatários</th>
                <th className="px-4 py-3">Enviadas</th>
                <th className="px-4 py-3">Falhas</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {list.map((b) => (
                <tr key={b.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <Link
                      href={`/admin/comunicacao/whatsapp/detalhe?id=${b.id}`}
                      className="font-medium text-cdl-blue hover:underline"
                    >
                      {b.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_CLASS[b.status]}`}
                    >
                      {STATUS_LABEL[b.status]}
                    </span>
                  </td>
                  <td className="px-4 py-3 tabular-nums text-gray-700">{b.totalRecipients}</td>
                  <td className="px-4 py-3 tabular-nums text-gray-700">{b.sentCount}</td>
                  <td className="px-4 py-3 tabular-nums text-gray-700">{b.failedCount}</td>
                  <td className="px-4 py-3 text-right">
                    {b.status === 'draft' && (
                      <button
                        type="button"
                        onClick={() => remove(b.id)}
                        className="text-xs font-medium text-red-600 hover:underline"
                      >
                        Excluir
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
