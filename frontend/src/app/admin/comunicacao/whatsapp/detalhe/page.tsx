'use client';

import { useEffect, useState, useCallback, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  getBroadcast,
  listBroadcastRecipients,
  startBroadcast,
  pauseBroadcast,
  cancelBroadcast,
  type WhatsAppBroadcast,
  type BroadcastMessageBlock,
  type BroadcastRecipient,
  type BroadcastStatus,
} from '@/lib/whatsapp-broadcast-admin-api';

const STATUS_LABEL: Record<BroadcastStatus, string> = {
  draft: 'Rascunho',
  sending: 'Enviando',
  paused: 'Pausada',
  completed: 'Concluída',
  cancelled: 'Cancelada',
};

const BLOCK_ICON: Record<BroadcastMessageBlock['type'], string> = {
  text: '📝',
  image: '🖼️',
  video: '🎬',
  audio: '🎵',
  document: '📎',
};

function BlockSummary({ block }: { block: BroadcastMessageBlock }) {
  if (block.type === 'text') {
    return <p className="whitespace-pre-wrap text-sm text-gray-700">{block.text}</p>;
  }
  if (block.type === 'document') {
    return (
      <p className="text-sm text-gray-700">
        <a href={block.url} target="_blank" rel="noopener noreferrer" className="text-cdl-blue hover:underline">
          {block.fileName}
        </a>
      </p>
    );
  }
  return (
    <div className="text-sm text-gray-700">
      <a href={block.url} target="_blank" rel="noopener noreferrer" className="text-cdl-blue hover:underline">
        {block.url}
      </a>
      {'caption' in block && block.caption && (
        <p className="mt-1 text-gray-600">Legenda: {block.caption}</p>
      )}
    </div>
  );
}

const RECIPIENT_LABEL: Record<BroadcastRecipient['status'], string> = {
  pending: 'Pendente',
  sent: 'Enviada',
  failed: 'Falhou',
};

const RECIPIENT_CLASS: Record<BroadcastRecipient['status'], string> = {
  pending: 'bg-gray-100 text-gray-700',
  sent: 'bg-emerald-100 text-emerald-800',
  failed: 'bg-red-100 text-red-800',
};

function BroadcastDetail({ id }: { id: string }) {
  const [broadcast, setBroadcast] = useState<WhatsAppBroadcast | null>(null);
  const [recipients, setRecipients] = useState<BroadcastRecipient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [b, r] = await Promise.all([getBroadcast(id), listBroadcastRecipients(id)]);
      setBroadcast(b);
      setRecipients(r);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar campanha.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // Enquanto está enviando, atualiza sozinho a cada 10s para acompanhar o progresso.
  useEffect(() => {
    if (broadcast?.status !== 'sending') return;
    const interval = setInterval(load, 10_000);
    return () => clearInterval(interval);
  }, [broadcast?.status, load]);

  async function handleAction(action: 'start' | 'pause' | 'cancel') {
    setActionBusy(true);
    setError('');
    try {
      if (action === 'start') await startBroadcast(id);
      if (action === 'pause') await pauseBroadcast(id);
      if (action === 'cancel') {
        if (!confirm('Cancelar esta campanha? Destinatários pendentes não receberão a mensagem.')) {
          setActionBusy(false);
          return;
        }
        await cancelBroadcast(id);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao executar ação.');
    } finally {
      setActionBusy(false);
    }
  }

  if (loading) return <p className="text-cdl-gray-text">Carregando...</p>;
  if (!broadcast) return <p className="text-red-700">{error || 'Campanha não encontrada.'}</p>;

  const progressPct = broadcast.totalRecipients
    ? Math.round(((broadcast.sentCount + broadcast.failedCount) / broadcast.totalRecipients) * 100)
    : 0;

  return (
    <div className="max-w-4xl">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link href="/admin/comunicacao/whatsapp" className="text-xs text-cdl-blue hover:underline">
            ← Campanhas WhatsApp
          </Link>
          <h1 className="mt-1 text-2xl font-bold text-gray-900">{broadcast.name}</h1>
        </div>
        <div className="flex gap-2">
          {(broadcast.status === 'draft' || broadcast.status === 'paused') && (
            <button
              type="button"
              onClick={() => handleAction('start')}
              disabled={actionBusy}
              className="btn-primary text-sm disabled:opacity-50"
            >
              {broadcast.status === 'paused' ? 'Retomar envio' : 'Iniciar envio'}
            </button>
          )}
          {broadcast.status === 'sending' && (
            <button
              type="button"
              onClick={() => handleAction('pause')}
              disabled={actionBusy}
              className="btn-secondary text-sm disabled:opacity-50"
            >
              Pausar
            </button>
          )}
          {(broadcast.status === 'sending' || broadcast.status === 'paused') && (
            <button
              type="button"
              onClick={() => handleAction('cancel')}
              disabled={actionBusy}
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-100 disabled:opacity-50"
            >
              Cancelar
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">
          {error}
        </div>
      )}

      <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-700">
            {STATUS_LABEL[broadcast.status]}
          </span>
          <span className="text-sm text-gray-600">
            {broadcast.sentCount + broadcast.failedCount} / {broadcast.totalRecipients} processadas
          </span>
          <span className="text-sm text-emerald-700">{broadcast.sentCount} enviadas</span>
          {broadcast.failedCount > 0 && (
            <span className="text-sm text-red-700">{broadcast.failedCount} falharam</span>
          )}
        </div>
        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-gray-100">
          <div className="h-full rounded-full bg-cdl-blue transition-all" style={{ width: `${progressPct}%` }} />
        </div>
        <div className="mt-3 space-y-2">
          {broadcast.messageBlocks.map((block, i) => (
            <div key={i} className="flex gap-2 rounded-lg bg-gray-50 p-3">
              <span aria-hidden>{BLOCK_ICON[block.type]}</span>
              <div className="min-w-0 flex-1 break-words">
                <BlockSummary block={block} />
              </div>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-gray-500">
          Intervalo entre mensagens: {broadcast.delayMinSec}–{broadcast.delayMaxSec}s · Público:{' '}
          {broadcast.audienceSource === 'associados' ? 'Associados' : 'Importação CSV'}
        </p>
      </section>

      <section className="mt-6 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <h3 className="px-5 pt-5 text-sm font-semibold uppercase tracking-wide text-gray-500">
          Destinatários
        </h3>
        <div className="mt-3 max-h-[480px] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-5 py-2">Nome</th>
                <th className="px-5 py-2">Contato</th>
                <th className="px-5 py-2">Status</th>
                <th className="px-5 py-2">Detalhe</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {recipients.map((r) => (
                <tr key={r.id}>
                  <td className="px-5 py-2 text-gray-800">{r.displayName}</td>
                  <td className="px-5 py-2 text-gray-600">{r.contactId}</td>
                  <td className="px-5 py-2">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${RECIPIENT_CLASS[r.status]}`}
                    >
                      {RECIPIENT_LABEL[r.status]}
                    </span>
                  </td>
                  <td className="px-5 py-2 text-xs text-red-600">{r.error ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function BroadcastDetailResolved() {
  const searchParams = useSearchParams();
  const id = searchParams.get('id');
  if (!id) return <p className="text-red-700">Campanha não informada.</p>;
  return <BroadcastDetail id={id} />;
}

export default function WhatsAppBroadcastDetailPage() {
  return (
    <Suspense fallback={<p className="text-cdl-gray-text">Carregando...</p>}>
      <BroadcastDetailResolved />
    </Suspense>
  );
}
